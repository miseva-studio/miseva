"""觅映多实例自动寻址（阿里云 OSS 静态地址簿 + 函数计算 FC 安全写入）。

设计要点：
- 每个实例首次启动在本地 DATA_DIR/discovery_local.json 生成独立 secret 与不可猜测的 object_key（权限 0600）；
  纯净镜像脚本必须删除该文件，确保买家实例各自重新生成，绝不共用作者密钥/路径。
- 上报给 FC 的负载包含 {instance_id, object_key, origin, ts, sig}，FC 只负责写 OSS，不持有 secret。
- 签名规范（Python 后端与 Dart APP 完全一致）：
    verify_key = HMAC_SHA256(key=utf8(secret), msg=b"miseva-ep-verify-v1").hexdigest()   # 64 位 hex 字符串
    sig        = HMAC_SHA256(key=utf8(verify_key), msg=utf8(f"{instance_id}|{origin}|{ts}")).hexdigest()
- 仅在用户配置了 fc_url 与 oss_base_url 后启用；未配置时完全静默，不影响任何现有接口。
"""
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import ssl
import threading
import time
import urllib.error
import urllib.request

from . import config as cfg, db

LOG = logging.getLogger("aistudio.discovery")

LOCAL_FILE = "discovery_local.json"
SETTING_KEY = "miseva_discovery"
VERIFY_DOMAIN = b"miseva-ep-verify-v1"
OBJECT_KEY_RE = re.compile(r"^endpoints/[A-Za-z0-9_-]{16,64}\.json$")
REPORT_INTERVAL_SEC = 6 * 3600

_lock = threading.RLock()
_report_inflight = False
_report_inflight_at = 0.0
_last_mem_origin = ""
_last_attempt_ts = 0.0


def _local_path() -> str:
    return os.path.join(cfg.DATA_DIR, LOCAL_FILE)


def local_state() -> dict:
    """读取或原子生成本实例独立寻址密钥与随机对象路径（0600）。"""
    p = _local_path()
    with _lock:
        try:
            with open(p, "r", encoding="utf-8") as f:
                st = json.loads(f.read())
            if isinstance(st, dict) and st.get("secret") and OBJECT_KEY_RE.match(str(st.get("object_key") or "")):
                return st
        except Exception:
            pass
        st = {
            "secret": secrets.token_urlsafe(32),
            "object_key": "endpoints/" + secrets.token_hex(16) + ".json",
            "created_at": int(time.time()),
            "last_report_ok": 0,
            "last_report_msg": "",
            "last_origin": "",
        }
        os.makedirs(os.path.dirname(p), exist_ok=True)
        tmp = p + ".tmp.%d.%d" % (os.getpid(), threading.get_ident())
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(st, f)
        try:
            os.chmod(tmp, 0o600)
        except Exception:
            pass
        os.replace(tmp, p)
        return st


def _save_local(st: dict) -> None:
    p = _local_path()
    tmp = p + ".tmp.%d.%d" % (os.getpid(), threading.get_ident())
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f)
    try:
        os.chmod(tmp, 0o600)
    except Exception:
        pass
    os.replace(tmp, p)


def verify_key_hex() -> str:
    st = local_state()
    return hmac.new(str(st["secret"]).encode("utf-8"), VERIFY_DOMAIN, hashlib.sha256).hexdigest()


def sign_payload(instance_id: str, origin: str, ts: int) -> str:
    vk = verify_key_hex()
    origin = (origin or "").rstrip("/")
    msg = "%s|%s|%d" % (instance_id, origin, int(ts))
    return hmac.new(vk.encode("utf-8"), msg.encode("utf-8"), hashlib.sha256).hexdigest()


def settings() -> dict:
    try:
        v = db.get_setting(SETTING_KEY, {}) or {}
    except Exception:
        v = {}
    if not isinstance(v, dict):
        v = {}
    return {
        "fc_url": str(v.get("fc_url") or "").strip(),
        "oss_base_url": str(v.get("oss_base_url") or "").strip().rstrip("/"),
        "report_token": str(v.get("report_token") or "").strip(),
    }


def is_configured() -> bool:
    s = settings()
    return bool(s["fc_url"] and s["oss_base_url"])


def oss_json_url() -> str:
    s = settings()
    if not s["oss_base_url"]:
        return ""
    st = local_state()
    return s["oss_base_url"] + "/" + str(st["object_key"])


def discovery_for_owner() -> dict:
    """通过 /api/auth/me 下发给已配对机主手机的寻址参数。"""
    if not is_configured():
        return {"configured": False, "oss_json_url": "", "verify_key": ""}
    return {
        "configured": True,
        "oss_json_url": oss_json_url(),
        "verify_key": verify_key_hex(),
    }


def _valid_public_https_url(url: str, allow_local_http: bool = False) -> bool:
    if not url or len(url) > 500 or any(ch in url for ch in (" ", "\n", "\r", "\t")):
        return False
    if allow_local_http and re.match(r"^http://(127\.0\.0\.1|localhost)(:\d+)?(/|$)", url):
        return True
    return url.startswith("https://")


def save_settings(fc_url: str, oss_base_url: str, report_token: str = None) -> dict:
    cur = settings()
    fc_url = (fc_url or "").strip().rstrip("/") if not (fc_url or "").strip().endswith(".fc.aliyuncs.com") else (fc_url or "").strip()
    # 保留完整 FC 路径（触发器路径不能去掉尾斜杠以外的内容；统一去掉尾部空白即可）
    fc_url = (fc_url or "").strip()
    oss_base_url = (oss_base_url or "").strip().rstrip("/")
    if fc_url and not _valid_public_https_url(fc_url, allow_local_http=True):
        raise ValueError("FC 上报地址必须以 https:// 开头（本机联调可用 http://127.0.0.1）")
    if oss_base_url and not _valid_public_https_url(oss_base_url, allow_local_http=True):
        raise ValueError("OSS 地址必须以 https:// 开头（本机联调可用 http://127.0.0.1）")
    fc_host = ""
    oss_host = ""
    if fc_url:
        m = re.match(r"^https?://([^/:?#]+)", fc_url, re.I)
        fc_host = m.group(1).lower() if m else ""
    if oss_base_url:
        m = re.match(r"^https?://([^/:?#]+)", oss_base_url, re.I)
        oss_host = m.group(1).lower() if m else ""
    if fc_host and (fc_host.startswith("oss-") or ".oss-cn-" in fc_host or (oss_host and fc_host == oss_host)):
        raise ValueError("① 填成了 OSS 的地址，不是函数计算 FC 触发器地址！请去阿里云「函数计算 FC → 函数 → 触发器」复制 HTTP 触发器的公网地址（形如 https://xxx.cn-hangzhou.fcapp.run）")
    if oss_host and re.match(r"^oss-[a-z0-9-]+(-internal)?\.aliyuncs\.com$", oss_host):
        raise ValueError("② OSS 地址缺少桶名前缀：请填 https://你的桶名.oss-cn-地域.aliyuncs.com，不能只填纯地域 Endpoint")
    out = {
        "fc_url": fc_url,
        "oss_base_url": oss_base_url,
        "report_token": cur.get("report_token") or "" if report_token is None else str(report_token or "").strip(),
    }
    db.set_setting(SETTING_KEY, out)
    return out


def _is_bad_host(host: str) -> bool:
    h = (host or "").split(":")[0].strip("[]").lower()
    if not h or h in ("localhost", "0.0.0.0", "::1") or h.startswith("127."):
        return True
    if re.match(r"^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)\d+\.\d+$", h):
        return True
    return False


def origin_from_request(request) -> str:
    """从外部 HTTPS 请求推断本实例公网 origin（优先浏览器 Origin，其次反代转发头）。"""
    cands = []
    o = (request.headers.get("origin") or "").strip()
    if o:
        cands.append(o)
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").split(",")[0].strip().lower()
    fhost = (request.headers.get("x-forwarded-host") or "").split(",")[0].strip()
    host = (request.headers.get("host") or "").strip()
    for h in (fhost, host):
        if h:
            cands.append("%s://%s" % (proto, h))
    for u in cands:
        try:
            m = re.match(r"^https://([^/]+)(/.*)?$", u)
            if not m:
                continue
            netloc = m.group(1)
            if _is_bad_host(netloc):
                continue
            return "https://" + netloc
        except Exception:
            continue
    return ""


def _http_post_json(url: str, payload: dict, headers: dict = None, timeout: float = 8.0) -> tuple:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    hdrs = {"Content-Type": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=body, headers=hdrs, method="POST")
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            txt = resp.read(65536).decode("utf-8", "replace")
            return int(getattr(resp, "status", 200) or 200), txt
    except urllib.error.HTTPError as e:
        try:
            txt = e.read(4096).decode("utf-8", "replace")
        except Exception:
            txt = str(e)
        return int(e.code or 0), txt


def report_now(force: bool = True) -> dict:
    """立即向 FC 上报一次当前公网地址，并把结果写入本地状态。返回 {ok, message, origin}。"""
    global _report_inflight, _report_inflight_at
    with _lock:
        now_in = time.time()
        if _report_inflight and (now_in - _report_inflight_at) < 40.0:
            return {"ok": False, "message": "已有上报任务正在进行，请稍候（最多 40 秒自动释放）", "origin": ""}
        _report_inflight = True
        _report_inflight_at = now_in
    try:
        s = settings()
        if not s["fc_url"] or not s["oss_base_url"]:
            return {"ok": False, "message": "尚未配置 FC 上报地址或 OSS 地址", "origin": ""}
        st = local_state()
        origin = str(st.get("public_origin") or "").strip().rstrip("/")
        if not origin or not origin.startswith("https://"):
            return {"ok": False, "message": "暂未探测到公网 HTTPS 地址，请先用公网链接在浏览器打开一次本系统", "origin": origin}
        ts = int(time.time())
        iid = instance_id_str()
        sig = sign_payload(iid, origin, ts)
        payload = {"instance_id": iid, "object_key": st["object_key"], "origin": origin, "ts": ts, "sig": sig}
        headers = {}
        if s.get("report_token"):
            headers["x-report-token"] = s["report_token"]
        try:
            code, txt = _http_post_json(s["fc_url"], payload, headers=headers, timeout=8.0)
        except Exception as e:
            msg = "上报请求失败：%s" % (str(e)[:180])
            _record_report(False, msg, origin, 0)
            return {"ok": False, "message": msg, "origin": origin}
        if 200 <= code < 300:
            _record_report(True, "上报成功", origin, int(time.time()))
            return {"ok": True, "message": "上报成功，OSS 地址簿已更新", "origin": origin, "oss_json_url": oss_json_url()}
        msg = "FC 返回 HTTP %s：%s" % (code, (txt or "")[:160].replace("\n", " "))
        _record_report(False, msg, origin, 0)
        return {"ok": False, "message": msg, "origin": origin}
    finally:
        with _lock:
            _report_inflight = False


def _record_report(ok: bool, msg: str, origin: str, ok_ts: int) -> None:
    # 注意：不要在持有 _lock 时调用同样会加 _lock 的 local_state()（非重入锁会自我死锁）
    st = local_state()
    with _lock:
        try:
            st["last_report_msg"] = str(msg or "")[:300]
            st["last_origin"] = origin
            if ok:
                st["last_report_ok"] = ok_ts or int(time.time())
            _save_local(st)
        except Exception:
            pass


def instance_id_str() -> str:
    p = os.path.join(cfg.DATA_DIR, "instance_id")
    try:
        with open(p, "r", encoding="utf-8") as f:
            v = f.read().strip()
            if v:
                return v
    except Exception:
        pass
    v = uuid_hex()
    try:
        with open(p, "w", encoding="utf-8") as f:
            f.write(v)
        os.chmod(p, 0o600)
    except Exception:
        pass
    return v


def uuid_hex() -> str:
    return secrets.token_hex(16)


def note_origin_from_request(request) -> None:
    """中间件轻量钩子：记录公网 origin；配置开启且地址变化/超时后后台异步上报一次。"""
    global _last_mem_origin, _last_attempt_ts
    try:
        s = settings()
        if not s["fc_url"] or not s["oss_base_url"]:
            return  # 未配置寻址：零开销静默待机
        origin = origin_from_request(request)
        if not origin or origin == _last_mem_origin:
            # 仍然检查 6 小时兜底刷新（防止重启后内存标记丢失）
            pass
        if origin:
            _last_mem_origin = origin
        else:
            st = local_state()
            origin = str(st.get("public_origin") or "").strip()
            if not origin:
                return
        st = local_state()
        if st.get("public_origin") != origin:
            st["public_origin"] = origin
            try:
                _save_local(st)
            except Exception:
                pass
        last_ok = int(st.get("last_report_ok") or 0)
        last_origin = str(st.get("last_origin") or "")
        now_t = time.time()
        if last_origin == origin and (now_t - last_ok) < REPORT_INTERVAL_SEC:
            return
        if now_t - _last_attempt_ts < 20:
            return
        _last_attempt_ts = now_t
        threading.Thread(target=report_now, kwargs={"force": True}, daemon=True).start()
    except Exception:
        LOG.debug("discovery note origin skipped", exc_info=True)


def public_status() -> dict:
    st = local_state()
    s = settings()
    return {
        "ok": True,
        "configured": bool(s["fc_url"] and s["oss_base_url"]),
        "fc_url": s["fc_url"],
        "oss_base_url": s["oss_base_url"],
        "oss_json_url": oss_json_url() if s["oss_base_url"] else "",
        "object_key": st["object_key"],
        "instance_id": instance_id_str(),
        "public_origin": st.get("public_origin") or "",
        "last_report_ok": int(st.get("last_report_ok") or 0),
        "last_report_msg": st.get("last_report_msg") or "",
    }
