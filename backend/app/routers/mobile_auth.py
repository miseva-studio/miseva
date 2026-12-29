"""移动端配对 / 设备 Token 鉴权 / 角色权限中间件。

安全约定：
- 明文 Token 与配对码绝不入库，只存 SHA-256 hex；明文设备 Token 仅配对成功时返回一次。
- 带 Token 请求但校验失败（不存在 / 已吊销 / 格式错误）一律 401，绝不降级匿名放行。
- `compat`（默认）：不带 Token 的旧请求维持原有行为；但设备管理 / 生成配对码 / 备份下载
  需要本机回环、同源桌面页面或桌面管理口令 / 机主 Token。
- `strict`：除白名单（/api/health、/api/auth/pair、/api/auth/login-web）外必须带有效 Token。
"""
import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import uuid
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .. import config as cfg, db
from .. import discovery as disc

router = APIRouter()

ROLES = ("owner", "operator", "viewer")
PAIR_TTL = 300
DISCOVERY_TEST_TIMEOUT = 12.0
SHORT_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

MOBILE_SCHEMA = """
CREATE TABLE IF NOT EXISTS app_devices (
    id TEXT PRIMARY KEY,
    instance_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'operator',
    scopes_json TEXT NOT NULL DEFAULT '{}',
    push_token TEXT NOT NULL DEFAULT '',
    push_channel TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL DEFAULT 0,
    last_ip TEXT NOT NULL DEFAULT '',
    revoked_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_app_devices_hash ON app_devices(token_hash);

CREATE TABLE IF NOT EXISTS app_pair_codes (
    id TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL UNIQUE,
    short_code_hash TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'operator',
    created_by TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL,
    used_at INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    device_id TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_notifications (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL DEFAULT '{}',
    read_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
"""

_READY = {"done": False}
_READY_LOCK = threading.Lock()


def ensure_tables():
    """幂等建表（db.init 也会执行；这里兜底直接调用路由 / 中间件时的表缺失）。"""
    if _READY["done"]:
        return
    with _READY_LOCK:
        if _READY["done"]:
            return
        try:
            c = db.conn()
            c.executescript(MOBILE_SCHEMA)
            c.commit()
            _READY["done"] = True
        except Exception:
            pass


def _h(s: str) -> str:
    return hashlib.sha256((s or "").encode("utf-8")).hexdigest()


# ---------------- 实例标识 / 桌面管理口令（数据目录文件，不入 Git） ----------------
_file_lock = threading.Lock()


def _data_path(name: str) -> str:
    d = cfg.DATA_DIR
    try:
        os.makedirs(d, exist_ok=True)
    except Exception:
        pass
    return os.path.join(d, name)


def _read_or_create_secret(name: str, gen):
    p = _data_path(name)
    try:
        v = open(p, "r", encoding="utf-8").read().strip()
        if v:
            return v
    except Exception:
        pass
    with _file_lock:
        try:
            v = open(p, "r", encoding="utf-8").read().strip()
            if v:
                return v
        except Exception:
            pass
        v = gen()
        try:
            with open(p, "w", encoding="utf-8") as f:
                f.write(v)
            try:
                os.chmod(p, 0o600)
            except Exception:
                pass
        except Exception:
            pass
        return v


def instance_id() -> str:
    return _read_or_create_secret("instance_id", lambda: uuid.uuid4().hex)


def desktop_admin_key() -> str:
    return _read_or_create_secret("desktop_admin.key", lambda: secrets.token_urlsafe(24))


def instance_name() -> str:
    try:
        return str((db.get_setting("app", {}) or {}).get("name") or "觅映")
    except Exception:
        return "觅映"


def auth_mode() -> str:
    env = (os.environ.get("MISEVA_AUTH_MODE") or "").strip().lower()
    if env in ("compat", "strict"):
        return env
    try:
        v = str(db.get_setting("mobile_auth_mode", "compat") or "compat").strip().lower()
    except Exception:
        v = "compat"
    return "strict" if v == "strict" else "compat"


# ---------------- IP 限流（进程内滑动窗口） ----------------
_RL = {}
_RL_LOCK = threading.Lock()


def _rate_ok(bucket: str, ip: str, limit: int, window: int = 60) -> bool:
    now = time.time()
    key = (bucket, ip or "")
    with _RL_LOCK:
        arr = [t for t in _RL.get(key, []) if now - t < window]
        if len(arr) >= limit:
            _RL[key] = arr
            return False
        arr.append(now)
        _RL[key] = arr
    return True


def _ip_is_private(host: str) -> bool:
    h = (host or "").strip().strip("[]").lower()
    if h in ("localhost", "0.0.0.0", "::1", "testclient") or h.startswith("127.") or h.startswith("::ffff:127."):
        return True
    return bool(re.match(r"^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)", h))


def _client_ip(request: Request) -> str:
    """限流与审计用的客户端 IP。

    仅当直连来源是本机回环或内网代理地址时，才采信反向代理追加的 X-Forwarded-For；
    公网直连客户端伪造的 XFF 一律忽略，防止绕过登录/配对限流。
    """
    try:
        direct = ((request.client.host if request.client else "") or "").strip()
    except Exception:
        direct = ""
    trusted = direct in ("", "testclient", "localhost", "::1") or _ip_is_private(direct)
    if trusted:
        xff = (request.headers.get("x-forwarded-for") or "").strip()
        if xff:
            parts = [x.strip() for x in xff.split(",") if x.strip()]
            for cand in reversed(parts):
                if not _ip_is_private(cand):
                    return cand[:64]
            return parts[0][:64] if parts else direct[:64]
        real = (request.headers.get("x-real-ip") or "").strip()
        if real and _ip_is_private(direct):
            return real[:64]
    return direct[:64]


def _is_loopback(request: Request) -> bool:
    try:
        host = (request.client.host if request.client else "") or ""
    except Exception:
        host = ""
    return host in ("127.0.0.1", "::1", "localhost", "testclient")


def _same_origin_referer(request: Request) -> bool:
    """桌面页面同源判定。

    直连时 Referer 的 host 与 Host 头一致；但反代（如 AutoDL 公网映射）会改写 Host，
    此时要求浏览器自动附带的 Sec-Fetch-Site: same-origin（跨站页面无法伪造）且 Referer 非空。
    """
    ref = (request.headers.get("referer") or "").strip()
    if not ref:
        return False
    try:
        rp = urlparse(ref)
    except Exception:
        return False
    if not rp.netloc:
        return False
    want = [(request.headers.get("host") or "").strip().lower(),
            (request.headers.get("x-forwarded-host") or "").strip().lower()]
    for h in want:
        if h and rp.netloc.lower() == h:
            return True
    sfs = (request.headers.get("sec-fetch-site") or "").strip().lower()
    return sfs == "same-origin"


def _fetch_site_ok(request: Request) -> bool:
    sfs = (request.headers.get("sec-fetch-site") or "").strip().lower()
    return sfs in ("", "same-origin", "same-site", "none")


def _admin_key_ok(request: Request) -> bool:
    key = (request.headers.get("x-miseva-admin-key") or "").strip()
    if not key:
        try:
            key = (request.cookies.get("miseva_admin_key") or "").strip()
        except Exception:
            key = ""
    if not key:
        return False
    try:
        return hmac.compare_digest(key, desktop_admin_key())
    except Exception:
        return False


def _desktop_trusted(request: Request) -> bool:
    if _is_loopback(request):
        return True
    if _admin_key_ok(request):
        return True
    return bool(_same_origin_referer(request) and _fetch_site_ok(request))


# ---------------- 权限矩阵 ----------------
CONFIRM_PATHS = (
    "/api/backup/restore",
    "/api/system/restart",
    "/api/update/apply",
    "/api/update/rollback",
    "/api/comfy/switch",
    "/api/comfy/install",
    "/api/space/clean",
)

_OWNER_ONLY = [
    (("DELETE",), re.compile(r"^/api/projects/[^/]+$")),
    (("POST",), re.compile(r"^/api/budget/ledger/clear$")),
    (("POST",), re.compile(r"^/api/shots/[^/]+/takes/cleanup$")),
    (("POST", "PATCH", "PUT", "DELETE"), re.compile(r"^/api/settings(?:/|$)")),
    (("POST", "PATCH", "PUT", "DELETE"), re.compile(r"^/api/providers(?:/|$)")),
    (("POST",), re.compile(r"^/api/dispatch/rules$")),
    (("POST",), re.compile(r"^/api/dispatch/fix$")),
    (("POST",), re.compile(r"^/api/tasks/clear$")),
    (("GET",), re.compile(r"^/api/backup/download/")),
    (("POST", "PATCH", "PUT", "DELETE"), re.compile(r"^/api/backup/(?:settings|run|restore)$")),
    (("POST",), re.compile(r"^/api/space/clean$")),
    (("POST",), re.compile(r"^/api/system/restart$")),
    (("POST",), re.compile(r"^/api/system/academic$")),
    (("POST",), re.compile(r"^/api/academic-network$")),
    (("POST",), re.compile(r"^/api/update/(?:apply|rollback)$")),
    (("POST",), re.compile(r"^/api/comfy/(?:switch|install)$")),
    (("POST",), re.compile(r"^/api/web-search/settings$")),
    (("POST",), re.compile(r"^/api/budget/settings$")),
    (("POST",), re.compile(r"^/api/recipes/(?:manage/(?:save|delete|enabled|restore|import)|compat)$")),
    (("POST",), re.compile(r"^/api/write-skills$")),
    (("POST",), re.compile(r"^/api/write-skills/(?:override|import)$")),
    (("DELETE",), re.compile(r"^/api/write-skills/")),
    (("POST", "PATCH", "PUT", "DELETE"), re.compile(r"^/api/experts(?:/|$)")),
    (("PATCH", "PUT", "DELETE"), re.compile(r"^/api/skills(?:/|$)")),
    (("POST", "PATCH", "PUT"), re.compile(r"^/api/mobile/app-update$")),
    (("POST", "PATCH", "PUT"), re.compile(r"^/api/auth/security/(?:password|mode)$")),
    (("POST",), re.compile(r"^/api/auth/discovery$")),
]

WEB_COOKIE = "miseva_web_session"
# 在线展示窗口（60 秒内有请求视为“在线”；离线设备仍保留在列表中，可随时解绑）
DEVICE_ONLINE_WINDOW = 60
# 手机设备令牌闲置过期窗口：连续 90 天完全未使用才吊销（活跃用户每 15s 心跳刷新，不受影响）
TOKEN_IDLE_TTL = 90 * 86400
WEB_PW_FILE = "web_admin.hash"
_PW_ITERATIONS = 200_000

_VIEWER_ALLOW = [
    (("POST",), re.compile(r"^/api/shots/[^/]+/review/(?:notes|decision|seen)$")),
    (("POST",), re.compile(r"^/api/shots/[^/]+/takes/[^/]+/star$")),
    (("POST",), re.compile(r"^/api/auth/logout$")),
    (("POST",), re.compile(r"^/api/mobile/push/register$")),
]

_RE_COMPAT_ADMIN = re.compile(r"^/api/auth/(?:devices(?:/.*)?|pair-code|desktop-key|discovery)$")
_RE_DEVICES = re.compile(r"^/api/auth/devices(?:/|$)")
_RE_SELF_REVOKE = re.compile(r"^/api/auth/devices/([^/]+)/revoke$")
_WHITELIST = ("/api/health", "/api/auth/pair", "/api/auth/login-web")
# 网页登录会话 Cookie（仅当请求没有 Authorization / 设备 Token 头时才回退使用）
_COOKIE_AUTH_ONLY_PATHS = ("/api/auth/security",)


def _owner_only(method: str, path: str) -> bool:
    for methods, rx in _OWNER_ONLY:
        if method in methods and rx.match(path):
            return True
    return False


def _viewer_allowed(method: str, path: str, scopes: dict) -> bool:
    for methods, rx in _VIEWER_ALLOW:
        if method in methods and rx.match(path):
            return True
    if path == "/api/chat" and method == "POST" and isinstance(scopes, dict) and scopes.get("chat"):
        return True
    return False


# ---------------- 网页管理员口令（只存 PBKDF2 加盐哈希） ----------------
def _web_pw_path() -> str:
    return _data_path(WEB_PW_FILE)


def _hash_pw(password: str, salt: bytes, iterations: int = _PW_ITERATIONS) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations).hex()


def web_password_set() -> bool:
    try:
        with open(_web_pw_path(), "r", encoding="utf-8") as f:
            j = json.loads(f.read())
        return isinstance(j, dict) and bool(j.get("salt")) and bool(j.get("hash"))
    except Exception:
        return False


def set_web_password(password: str) -> None:
    pw = str(password or "")
    if len(pw) < 8:
        raise ValueError("管理员口令至少 8 位")
    salt = secrets.token_bytes(16)
    iterations = _PW_ITERATIONS
    rec = {"algo": "pbkdf2_sha256", "iterations": iterations, "salt": salt.hex(), "hash": _hash_pw(pw, salt, iterations)}
    p = _web_pw_path()
    with _file_lock:
        tmp = p + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(json.dumps(rec))
        try:
            os.chmod(tmp, 0o600)
        except Exception:
            pass
        os.replace(tmp, p)


def verify_web_password(password: str) -> bool:
    try:
        with open(_web_pw_path(), "r", encoding="utf-8") as f:
            j = json.loads(f.read())
        salt = bytes.fromhex(j.get("salt") or "")
        iters = int(j.get("iterations") or _PW_ITERATIONS)
        want = str(j.get("hash") or "")
        got = _hash_pw(str(password or ""), salt, iters)
        return bool(want) and hmac.compare_digest(got, want)
    except Exception:
        return False


def _cookie_csrf_ok(request: Request) -> bool:
    """Cookie 鉴权的写请求防 CSRF：Origin/Referer 必须与当前 Host 同源，且是 same-origin 导航。"""
    sfs = (request.headers.get("sec-fetch-site") or "").strip().lower()
    if sfs == "cross-site":
        return False
    hosts = {(request.headers.get("host") or "").strip().lower(),
             (request.headers.get("x-forwarded-host") or "").strip().lower()}
    hosts.discard("")
    origin = (request.headers.get("origin") or "").strip()
    if origin:
        try:
            oh = urlparse(origin).netloc.lower()
        except Exception:
            return False
        if oh == "null" or (hosts and oh not in hosts):
            return False
        return True
    ref = (request.headers.get("referer") or "").strip()
    if ref:
        try:
            rh = urlparse(ref).netloc.lower()
        except Exception:
            return False
        if hosts and rh not in hosts:
            return sfs == "same-origin"
        return True
    # 无 Origin/Referer：非浏览器客户端（如 curl/TestClient）或浏览器 GET；写请求只拒绝显式跨站
    return True


# ---------------- Token 校验 ----------------
def _token_from_request(request: Request):
    """返回 (token, present, from_cookie)。Authorization 头存在但格式不对时 present=True, token=''。"""
    auth = request.headers.get("authorization")
    if auth is not None and auth.strip():
        parts = auth.strip().split(None, 1)
        if len(parts) == 2 and parts[0].lower() == "bearer":
            return parts[1].strip(), True, False
        return "", True, False
    dev = request.headers.get("x-miseva-device-token")
    if dev is not None and dev.strip():
        return dev.strip(), True, False
    try:
        ck = (request.cookies.get(WEB_COOKIE) or "").strip()
    except Exception:
        ck = ""
    if ck:
        return ck, True, True
    return "", False, False


def validate_token(token: str):
    if not token:
        return None
    ensure_tables()
    try:
        row = db.one("SELECT * FROM app_devices WHERE token_hash=?", (_h(token),))
    except Exception:
        return None
    if not row or int(row.get("revoked_at") or 0) != 0:
        return None
    try:
        last_seen = int(row.get("last_seen_at") or 0)
        if str(row.get("platform") or "") != "web" and last_seen > 0 and (db.now() - last_seen) > TOKEN_IDLE_TTL:
            # 连续 90 天未活动的手机令牌自动作废，避免遗弃设备长期持有权限
            db.execute("UPDATE app_devices SET revoked_at=? WHERE id=?", (db.now(), row.get("id")))
            return None
    except Exception:
        pass
    role = str(row.get("role") or "operator")
    if role not in ROLES:
        role = "viewer"
    try:
        scopes = db.jload(row.get("scopes_json"), {}) or {}
    except Exception:
        scopes = {}
    if not isinstance(scopes, dict):
        scopes = {}
    return {"id": row.get("id"), "role": role, "scopes": scopes, "name": row.get("name") or "",
            "platform": row.get("platform") or "", "row": row}


def _is_public_media_path(path: str) -> bool:
    if ".." in (path or "").split("/") or "\\" in (path or ""):
        return False
    return (path or "").startswith("/media/mobile/")


def _evaluate(request: Request):
    """返回 (status, detail, device)。status=0 表示放行。"""
    method = (request.method or "GET").upper()
    path = request.url.path or ""
    is_media = path.startswith("/media/")
    if method == "OPTIONS" or (not path.startswith("/api/") and not is_media):
        return 0, "", None
    if is_media:
        # APP 安装包与在线更新清单始终公开（便于换机/未登录下载新版本）
        if _is_public_media_path(path):
            return 0, "", None
        # 私有媒体（剧本画面、参考图、成片等）：strict 下必须持有效 Token（Bearer 或同源会话 Cookie）；
        # compat 下匿名仍可访问，但携带伪造 Token 时同样拒绝。
        tok_m, has_tok_m, from_ck_m = _token_from_request(request)
        dev_m = validate_token(tok_m) if has_tok_m else None
        if has_tok_m and not dev_m:
            if from_ck_m and auth_mode() == "compat":
                dev_m = None
            else:
                return 401, "媒体访问令牌无效或已过期", None
        if auth_mode() == "strict" and dev_m is None:
            return 401, "请先登录", None
        return 0, "", dev_m
    token, has_token, from_cookie = _token_from_request(request)
    device = None
    if has_token:
        device = validate_token(token)
        if not device:
            if from_cookie:
                # compat 下忽略失效的旧 Cookie，避免升级/切模式后旧浏览器被残留 Cookie 锁死；strict 下 401
                if auth_mode() == "compat":
                    device = None
                    has_token = False
                else:
                    return 401, "请先登录", None
            else:
                return 401, "设备令牌无效或已吊销，请重新配对", None
    if device is not None and from_cookie:
        # Cookie 鉴权的写请求防 CSRF（跨站页面无法伪造同源 Origin / Sec-Fetch-Site）
        if method not in ("GET", "HEAD", "OPTIONS") and not _cookie_csrf_ok(request):
            return 403, "跨站请求被拒绝（CSRF 保护）", device
    if path in _WHITELIST:
        return 0, "", device
    if method == "GET" and path in _COOKIE_AUTH_ONLY_PATHS:
        return 0, "", device
    mode = auth_mode()
    if device is None:
        if mode == "strict":
            return 401, "请先登录", None
        # compat：保护新增的管理类接口
        if _RE_COMPAT_ADMIN.match(path) and not _desktop_trusted(request):
            return 401, "该操作需要桌面管理口令或机主设备令牌", None
        if path.startswith("/api/backup/download/"):
            if not (_is_loopback(request) or (_same_origin_referer(request) and _admin_key_ok(request))):
                return 401, "下载备份需要桌面管理口令或机主设备令牌", None
        return 0, "", None
    role = device["role"]
    if _RE_DEVICES.match(path):
        if role != "owner":
            m = _RE_SELF_REVOKE.match(path)
            if method == "POST" and m and m.group(1) == device["id"]:
                return 0, "", device
            return 403, "当前设备角色无权执行此操作", device
        return 0, "", device
    if path == "/api/auth/pair-code" and method == "POST" and role != "owner":
        return 403, "当前设备角色无权执行此操作", device
    # 机主专属（含 GET 的备份下载）
    if _owner_only(method, path) and role != "owner":
        return 403, "当前设备角色无权执行此操作", device
    if method not in ("GET", "HEAD"):
        if role == "owner":
            if path in CONFIRM_PATHS and (request.headers.get("x-miseva-confirm") or "").strip() != "1":
                return 403, "高危操作需要二次确认（缺少 X-Miseva-Confirm 请求头）", device
        elif role == "operator":
            if _owner_only(method, path):
                return 403, "当前设备角色无权执行此操作", device
        else:
            if not _viewer_allowed(method, path, device.get("scopes") or {}):
                return 403, "当前设备角色无权执行此操作", device
    return 0, "", device


class MisevaAuthMiddleware:
    """纯 ASGI 中间件（不缓冲响应体，SSE 流式不受影响）。"""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            return await self.app(scope, receive, send)
        request = Request(scope)
        try:
            code, detail, device = _evaluate(request)
        except Exception:
            # 评估异常时：compat 放行（保持旧行为），strict 拒绝
            try:
                mode = auth_mode()
            except Exception:
                mode = "compat"
            if mode == "strict":
                code, detail, device = 500, "鉴权服务异常", None
            else:
                code, detail, device = 0, "", None
        if code:
            resp = JSONResponse({"detail": detail}, status_code=code)
            return await resp(scope, receive, send)
        try:
            disc.note_origin_from_request(request)
        except Exception:
            pass
        if device is not None:
            st = scope.setdefault("state", {})
            st["device"] = device
            # 在线状态：任意带设备 Token 的请求都会刷新 last_seen_at（15s 节流），供“当前连接的手机”实时显示
            try:
                row = device.get("row") or {}
                now = db.now()
                if now - int(row.get("last_seen_at") or 0) >= 15:
                    db.execute("UPDATE app_devices SET last_seen_at=?, last_ip=? WHERE id=?",
                               (now, _client_ip(request), device["id"]))
                    row["last_seen_at"] = now
            except Exception:
                pass
        return await self.app(scope, receive, send)


def install(app):
    """在 main.py 里 CORS 之前调用，确保 401/403 响应也带 CORS 头。"""
    ensure_tables()
    app.add_middleware(MisevaAuthMiddleware)


# ---------------- 配对 / 设备管理接口 ----------------
def _require_device(request: Request) -> dict:
    dev = getattr(request.state, "device", None)
    if not dev:
        raise HTTPException(401, "需要设备令牌")
    return dev


async def _json_body(request: Request) -> dict:
    try:
        b = await request.json()
    except Exception:
        b = {}
    return b if isinstance(b, dict) else {}


def _device_public(row: dict, current_id: str = "") -> dict:
    try:
        scopes = db.jload(row.get("scopes_json"), {}) or {}
    except Exception:
        scopes = {}
    last_seen = int(row.get("last_seen_at") or 0)
    return {
        "id": row.get("id") or "",
        "name": row.get("name") or "",
        "platform": row.get("platform") or "",
        "role": row.get("role") or "operator",
        "scopes": scopes if isinstance(scopes, dict) else {},
        "push_channel": row.get("push_channel") or "",
        "created_at": int(row.get("created_at") or 0),
        "last_seen_at": last_seen,
        "last_ip": row.get("last_ip") or "",
        "revoked_at": int(row.get("revoked_at") or 0),
        "is_current": bool(current_id and row.get("id") == current_id),
        "online": bool(last_seen and (db.now() - last_seen) <= DEVICE_ONLINE_WINDOW),
    }


@router.post("/api/auth/pair-code")
async def pair_code(request: Request):
    ensure_tables()
    ip = _client_ip(request)
    if not _rate_ok("paircode", ip, 10):
        raise HTTPException(429, "生成配对码过于频繁，请稍后再试")
    b = await _json_body(request)
    # 只保留机主角色：所有配对码一律为机主（不再区分操作员/查看者）
    role = "owner"
    code = secrets.token_urlsafe(32)
    short = "".join(secrets.choice(SHORT_ALPHABET) for _ in range(8))
    now = db.now()
    try:
        db.execute("DELETE FROM app_pair_codes WHERE created_at < ?", (now - 86400,))
    except Exception:
        pass
    db.execute(
        "INSERT INTO app_pair_codes(id,code_hash,short_code_hash,role,created_by,expires_at,used_at,attempts,device_id,created_at) "
        "VALUES(?,?,?,?,?,?,0,0,'',?)",
        ("pc_" + uuid.uuid4().hex[:16], _h(code), _h(short), role, "desktop", now + PAIR_TTL, now),
    )
    return {
        "pair_code": code,
        "short_code": short,
        "role": role,
        "expires_in": PAIR_TTL,
        "instance_name": instance_name(),
        "instance_id": instance_id(),
    }


@router.post("/api/auth/pair")
async def pair(request: Request):
    ensure_tables()
    ip = _client_ip(request)
    if not _rate_ok("pair", ip, 20):
        raise HTTPException(429, "尝试过于频繁，请稍后再试")
    b = await _json_body(request)
    pair_val = str(b.get("pair_code") or "").strip()
    short_val = re.sub(r"\s+", "", str(b.get("short_code") or "")).upper()
    device_name = str(b.get("device_name") or "").strip()[:60] or "手机"
    platform = str(b.get("platform") or "").strip().lower()
    if platform not in ("ios", "android"):
        raise HTTPException(400, "platform 必须是 ios 或 android")
    if not pair_val and not short_val:
        raise HTTPException(400, "缺少配对码")
    now = db.now()
    row = None
    if pair_val:
        row = db.one("SELECT * FROM app_pair_codes WHERE code_hash=?", (_h(pair_val),))
    if not row and short_val:
        row = db.one("SELECT * FROM app_pair_codes WHERE short_code_hash=?", (_h(short_val),))
    if not row:
        # 安全修复：猜错码只按来源 IP 限流（上方 _rate_ok("pair", ip, 20)），
        # 绝不影响他人刚生成的未使用配对码，避免恶意连坐作废配对码造成拒绝服务。
        raise HTTPException(400, "配对码错误或已过期")
    if int(row.get("used_at") or 0) != 0:
        raise HTTPException(400, "配对码已使用，请重新生成")
    if int(row.get("attempts") or 0) >= 5:
        raise HTTPException(400, "配对尝试次数过多，请重新生成")
    if int(row.get("expires_at") or 0) < now:
        raise HTTPException(400, "配对码已过期，请重新生成")
    dev_id = "dev_" + uuid.uuid4().hex[:16]
    token = "mva_" + secrets.token_urlsafe(32)
    role = str(row.get("role") or "operator")
    if role not in ROLES:
        role = "operator"
    with db.tx() as c:
        cur = c.execute(
            "UPDATE app_pair_codes SET used_at=?, attempts=attempts+1, device_id=? "
            "WHERE id=? AND used_at=0 AND attempts<5 AND expires_at>=?",
            (now, dev_id, row["id"], now),
        )
        if cur.rowcount != 1:
            raise HTTPException(409, "配对码已被使用或已失效")
        c.execute(
            "INSERT INTO app_devices(id,instance_id,token_hash,name,platform,role,scopes_json,push_token,push_channel,created_at,last_seen_at,last_ip,revoked_at) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0)",
            (dev_id, instance_id(), _h(token), device_name, platform, role, "{}",
             str(b.get("push_token") or "")[:400], "", now, now, ip),
        )
    return {
        "device_id": dev_id,
        "device_token": token,
        "role": role,
        "instance_id": instance_id(),
        "instance_name": instance_name(),
    }


@router.post("/api/auth/pair-status")
async def pair_status(request: Request):
    ensure_tables()
    ip = _client_ip(request)
    if not _rate_ok("pairstatus", ip, 120):
        raise HTTPException(429, "请求过于频繁")
    b = await _json_body(request)
    pair_val = str(b.get("pair_code") or "").strip()
    short_val = re.sub(r"\s+", "", str(b.get("short_code") or "")).upper()
    row = None
    if pair_val:
        row = db.one("SELECT * FROM app_pair_codes WHERE code_hash=?", (_h(pair_val),))
    if not row and short_val:
        row = db.one("SELECT * FROM app_pair_codes WHERE short_code_hash=?", (_h(short_val),))
    if not row:
        return {"paired": False, "expired": True, "device_name": ""}
    if int(row.get("used_at") or 0) and row.get("device_id"):
        try:
            d = db.one("SELECT name FROM app_devices WHERE id=?", (row.get("device_id"),))
        except Exception:
            d = None
        return {"paired": True, "device_name": (d or {}).get("name") or "", "expired": False}
    remain = max(0, int(row.get("expires_at") or 0) - db.now())
    return {"paired": False, "expired": remain <= 0, "expires_in": remain, "device_name": ""}


def mobile_app_update() -> dict:
    """APP 在线更新配置（owner 可写，登录设备可读）。"""
    try:
        v = db.get_setting("mobile_app_update", {}) or {}
    except Exception:
        v = {}
    if not isinstance(v, dict):
        v = {}
    return {
        "manifest_url": str(v.get("manifest_url") or "").strip(),
        "min_app_version": str(v.get("min_app_version") or "0.0.0").strip() or "0.0.0",
        "ios_url": str(v.get("ios_url") or "").strip(),
    }


def min_app_version() -> str:
    return mobile_app_update()["min_app_version"]


@router.get("/api/auth/me")
def auth_me(request: Request):
    dev = _require_device(request)
    row = dev.get("row") or {}
    now = db.now()
    try:
        if now - int(row.get("last_seen_at") or 0) >= 60:
            ip = _client_ip(request)
            db.execute("UPDATE app_devices SET last_seen_at=?, last_ip=? WHERE id=?", (now, ip, dev["id"]))
            row["last_seen_at"] = now
    except Exception:
        pass
    out = {
        "device_id": dev["id"],
        "name": dev.get("name") or "",
        "role": dev.get("role") or "operator",
        "scopes": dev.get("scopes") or {},
        "platform": dev.get("platform") or "",
        "instance_id": instance_id(),
        "instance_name": instance_name(),
        "auth_mode": auth_mode(),
        "min_app_version": min_app_version(),
        "app_update_url": mobile_app_update().get("manifest_url") or "",
    }
    if dev.get("role") == "owner" or dev.get("platform") == "web":
        try:
            out["discovery"] = disc.discovery_for_owner()
        except Exception:
            pass
    return out


_LOGIN_FAIL = {}
_LOGIN_FAIL_LOCK = threading.Lock()


def _login_fail_count(ip: str) -> int:
    now = time.time()
    with _LOGIN_FAIL_LOCK:
        arr = [t for t in _LOGIN_FAIL.get(ip or "", []) if now - t < 60]
        _LOGIN_FAIL[ip or ""] = arr
        return len(arr)


def _login_fail_add(ip: str) -> None:
    now = time.time()
    with _LOGIN_FAIL_LOCK:
        arr = [t for t in _LOGIN_FAIL.get(ip or "", []) if now - t < 60]
        arr.append(now)
        _LOGIN_FAIL[ip or ""] = arr


def _login_fail_clear(ip: str) -> None:
    with _LOGIN_FAIL_LOCK:
        _LOGIN_FAIL.pop(ip or "", None)


@router.post("/api/auth/logout")
def auth_logout(request: Request, response: Response):
    dev = _require_device(request)
    db.execute("DELETE FROM app_devices WHERE id=?", (dev["id"],))
    try:
        response.delete_cookie(WEB_COOKIE, path="/")
    except Exception:
        pass
    return {"ok": True}


def _current_device(request: Request):
    return getattr(request.state, "device", None)


def _require_admin_ctx(request: Request):
    """仅 owner 设备 / 网页会话可操作；compat 下允许同源桌面页面（尚未登录）完成首次口令设置/切模式。"""
    dev = _current_device(request)
    if dev:
        if dev.get("role") == "owner":
            return dev
        raise HTTPException(403, "仅机主可操作")
    if auth_mode() == "compat" and _desktop_trusted(request):
        return None
    raise HTTPException(403, "仅限已登录的机主或同源桌面页面")


def _issue_web_session(request: Request, response: Response, name: str = "桌面网页") -> dict:
    now = db.now()
    ip = _client_ip(request)
    dev_id = "dev_" + uuid.uuid4().hex[:16]
    token = "mva_" + secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO app_devices(id,instance_id,token_hash,name,platform,role,scopes_json,push_token,push_channel,created_at,last_seen_at,last_ip,revoked_at) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0)",
        (dev_id, instance_id(), _h(token), str(name or "桌面网页")[:60], "web", "owner", "{}", "", "", now, now, ip),
    )
    try:
        response.set_cookie(key=WEB_COOKIE, value=token, httponly=True, samesite="lax", max_age=30 * 86400, path="/")
    except Exception:
        pass
    return {"device_token": token, "device_id": dev_id, "role": "owner",
            "instance_id": instance_id(), "instance_name": instance_name()}


@router.get("/api/auth/security")
def auth_security(request: Request):
    """网页登录 Gate 探测：strict 未登录也可读（仅返回模式/是否已设口令/当前是否已登录）。"""
    dev = _current_device(request)
    return {
        "auth_mode": auth_mode(),
        "has_password": web_password_set(),
        "logged_in": bool(dev),
        "role": (dev or {}).get("role") or "",
        "is_web": bool(dev and dev.get("platform") == "web"),
    }


@router.post("/api/auth/security/password")
async def auth_security_set_password(request: Request):
    _require_admin_ctx(request)
    b = await _json_body(request)
    pw = str(b.get("password") or "")
    old = str(b.get("old_password") or "")
    if len(pw.strip()) < 8:
        raise HTTPException(400, "管理员口令至少 8 位")
    if web_password_set() and not verify_web_password(old):
        # 首次设置（尚未存在口令）不要求原口令；已存在时修改必须校验原口令
        raise HTTPException(400, "原管理员口令不正确")
    try:
        set_web_password(pw.strip())
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "has_password": True}


@router.post("/api/auth/security/mode")
async def auth_security_set_mode(request: Request, response: Response):
    dev = _require_admin_ctx(request)
    b = await _json_body(request)
    mode = str(b.get("mode") or "").strip().lower()
    if mode not in ("compat", "strict"):
        raise HTTPException(400, "mode 只能是 compat 或 strict")
    out = {"ok": True, "auth_mode": mode}
    if mode == "strict":
        if not web_password_set():
            raise HTTPException(400, "请先设置管理员口令（至少 8 位）再开启强制鉴权")
        db.set_setting("mobile_auth_mode", "strict")
        # 立即为当前浏览器签发/保留网页会话，避免操作者自己立刻被踢出锁在门外
        if not (dev and dev.get("platform") == "web"):
            out.update(_issue_web_session(request, response, "安全模式切换会话"))
    else:
        db.set_setting("mobile_auth_mode", "compat")
    out["auth_mode"] = auth_mode()
    return out


@router.post("/api/auth/login-web")
async def login_web(request: Request, response: Response):
    ensure_tables()
    ip = _client_ip(request)
    if not _rate_ok("loginweb", ip, 40):
        raise HTTPException(429, "尝试过于频繁，请稍后再试")
    if _login_fail_count(ip) >= 10 or _login_fail_count("__global__") >= 80:
        raise HTTPException(429, "口令错误次数过多，请 1 分钟后再试")
    b = await _json_body(request)
    key = str(b.get("password") or b.get("key") or "").strip()
    ok = False
    try:
        if key:
            if web_password_set():
                ok = verify_web_password(key)
            else:
                # 兼容旧行为：未设置独立口令时，仍可使用本机桌面管理口令登录
                ok = hmac.compare_digest(key, desktop_admin_key())
    except Exception:
        ok = False
    if not ok:
        _login_fail_add(ip)
        _login_fail_add("__global__")
        raise HTTPException(401, "桌面管理口令不正确")
    _login_fail_clear(ip)
    # 同一浏览器重复登录：吊销旧的 web 会话，避免无限增长
    try:
        db.execute("DELETE FROM app_devices WHERE platform='web' AND name=? AND revoked_at=0 AND last_ip=?",
                   (str(b.get("device_name") or "桌面网页")[:60], ip))
    except Exception:
        pass
    return _issue_web_session(request, response, str(b.get("device_name") or "桌面网页"))


def _app_downloads():
    """手机 APP 安装包（仅扫描 data/assets/mobile 下的 .apk，经 /media 静态目录供下载）。"""
    out = []
    d = os.path.join(cfg.DATA_DIR, "assets", "mobile")
    try:
        if os.path.isdir(d):
            for fn in os.listdir(d):
                if not fn.lower().endswith(".apk"):
                    continue
                fp = os.path.join(d, fn)
                try:
                    st = os.stat(fp)
                except Exception:
                    continue
                if not os.path.isfile(fp):
                    continue
                out.append({
                    "platform": "android",
                    "name": fn,
                    "url": "/media/mobile/" + fn,
                    "size": int(st.st_size),
                    "built_at": int(st.st_mtime),
                })
    except Exception:
        pass
    out.sort(key=lambda x: x.get("built_at") or 0, reverse=True)
    return out


@router.get("/api/auth/desktop-key")
def auth_desktop_key(request: Request):
    """桌面设置页读取自己的管理口令（仅本机回环 / 同源页面 / 机主 Token）。中间件已做主要拦截，这里再兜底一次。"""
    ensure_tables()
    dev = getattr(request.state, "device", None)
    has_web_cookie = bool((request.cookies.get(WEB_COOKIE) or "").strip())
    if dev and dev.get("platform") != "web" and not _is_loopback(request) and not has_web_cookie:
        # 手机端设备令牌（即使 role=owner）不允许换取永不轮换的桌面管理口令
        raise HTTPException(403, "手机设备令牌不能读取桌面管理口令，请在电脑浏览器登录后操作")
    if not (dev and dev.get("role") == "owner" and dev.get("platform") == "web") and not (
        _is_loopback(request) or (_same_origin_referer(request) and _fetch_site_ok(request))
    ):
        raise HTTPException(403, "仅限本机或同源桌面页面访问")
    return {"key": desktop_admin_key(), "auth_mode": auth_mode(), "instance_id": instance_id(),
            "instance_name": instance_name(), "apps": _app_downloads()}


@router.get("/api/auth/devices")
def list_devices(request: Request):
    ensure_tables()
    dev = getattr(request.state, "device", None)
    cur_id = (dev or {}).get("id") or ""
    # 返回全部已绑定且未吊销的手机（带 online 标记），离线设备同样保留以便随时解绑吊销 Token
    rows = db.query(
        "SELECT * FROM app_devices WHERE revoked_at=0 AND COALESCE(platform,'')<>'web' "
        "ORDER BY last_seen_at DESC"
    ) or []
    return {
        "items": [_device_public(r, cur_id) for r in rows],
        "current_device_id": cur_id,
        "instance_id": instance_id(),
        "instance_name": instance_name(),
        "auth_mode": auth_mode(),
    }


@router.patch("/api/auth/devices/{did}")
async def patch_device(did: str, request: Request):
    ensure_tables()
    row = db.one("SELECT * FROM app_devices WHERE id=?", (did,))
    if not row:
        raise HTTPException(404, "设备不存在")
    b = await _json_body(request)
    if "role" in b and b.get("role") is not None:
        role = str(b.get("role") or "").strip().lower()
        if role not in ROLES:
            raise HTTPException(400, "角色只能是 owner / operator / viewer")
        if row.get("role") == "owner" and role != "owner" and not row.get("revoked_at"):
            owners = int((db.one("SELECT COUNT(*) n FROM app_devices WHERE role='owner' AND revoked_at=0") or {}).get("n") or 0)
            if owners <= 1:
                raise HTTPException(400, "不能降级最后一个未吊销的机主设备")
        db.execute("UPDATE app_devices SET role=? WHERE id=?", (role, did))
    if "name" in b and b.get("name") is not None:
        db.execute("UPDATE app_devices SET name=? WHERE id=?", (str(b.get("name") or "").strip()[:60], did))
    row = db.one("SELECT * FROM app_devices WHERE id=?", (did,))
    dev = getattr(request.state, "device", None)
    return _device_public(row, (dev or {}).get("id") or "")


@router.post("/api/auth/devices/{did}/revoke")
def revoke_device(did: str, request: Request):
    ensure_tables()
    row = db.one("SELECT * FROM app_devices WHERE id=?", (did,))
    if not row:
        raise HTTPException(404, "设备不存在")
    dev = getattr(request.state, "device", None)
    cur_id = (dev or {}).get("id") or ""
    if cur_id == did:
        # 解绑即删除记录（不留“已解绑”残留），旧 Token 查不到设备即返回 401
        db.execute("DELETE FROM app_devices WHERE id=?", (did,))
        return {"ok": True}
    if row.get("role") == "owner" and not row.get("revoked_at"):
        owners = int((db.one("SELECT COUNT(*) n FROM app_devices WHERE role='owner' AND revoked_at=0") or {}).get("n") or 0)
        if owners <= 1:
            raise HTTPException(400, "不能吊销最后一个未吊销的机主设备")
    db.execute("DELETE FROM app_devices WHERE id=?", (did,))
    return {"ok": True}



def _require_discovery_admin(request: Request):
    dev = getattr(request.state, "device", None)
    if dev and (dev.get("role") == "owner" or dev.get("platform") == "web"):
        return dev
    if _is_loopback(request) or (_same_origin_referer(request) and _fetch_site_ok(request)):
        return None
    raise HTTPException(403, "仅限机主或桌面同源页面管理自动寻址")


@router.get("/api/auth/discovery")
def discovery_get(request: Request):
    _require_discovery_admin(request)
    return disc.public_status()


@router.post("/api/auth/discovery")
async def discovery_save(request: Request):
    _require_discovery_admin(request)
    b = await _json_body(request)
    try:
        disc.save_settings(str(b.get("fc_url") or ""), str(b.get("oss_base_url") or ""),
                           b.get("report_token") if "report_token" in b else None)
    except ValueError as e:
        raise HTTPException(400, str(e))
    do_test = bool(b.get("test"))
    out = disc.public_status()
    if do_test and out.get("configured"):
        # 若本次请求来自公网入口，顺手记录该公网地址后再测试上报
        org = disc.origin_from_request(request)
        if org:
            st = disc.local_state()
            st["public_origin"] = org
            disc._save_local(st)
        try:
            # 放到线程池执行，不阻塞 asyncio 事件循环；12 秒硬超时保证界面与全站 API 始终可用
            out["test_result"] = await asyncio.wait_for(
                run_in_threadpool(disc.report_now, True),
                timeout=DISCOVERY_TEST_TIMEOUT,
            )
        except asyncio.TimeoutError:
            out["test_result"] = {
                "ok": False,
                "message": "上报超过 %d 秒未响应，已自动取消等待（服务未卡死）。请确认①填的是 FC 触发器公网地址，而不是 OSS 地址。" % int(DISCOVERY_TEST_TIMEOUT),
                "origin": "",
            }
    return out
