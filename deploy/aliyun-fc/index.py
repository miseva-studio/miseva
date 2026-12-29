# -*- coding: utf-8 -*-
"""觅映 Miseva · 阿里云函数计算（FC）地址上报写入器（纯标准库，零第三方依赖）。

部署参数（在阿里云函数计算环境变量里配置）：
  OSS_BUCKET     你的 OSS Bucket 名称（例如 miseva-endpoints-xxxx）
  OSS_ENDPOINT   OSS 地域 Endpoint（同地域推荐内网域名，例如 oss-cn-hangzhou-internal.aliyuncs.com）
  REPORT_TOKEN   可选：自定义上报口令。默认留空不启用；若填写，需同步在后端 miseva_discovery 设置 report_token。

权限：函数绑定 RAM 角色，仅授予 OSS PutObject 权限（acs:oss:*:*:<bucket>/endpoints/*）。
函数本身不持有任何实例的 HMAC 密钥；每个实例用自己独立的 key 签名，手机 APP 端验签。
"""
import base64
import email.utils
import hashlib
import hmac
import json
import os
import re
import time
import urllib.error
import urllib.request

OBJECT_KEY_RE = re.compile(r"^endpoints/[A-Za-z0-9_-]{16,64}\.json$")
INSTANCE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
ORIGIN_RE = re.compile(r"^https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?$")
SIG_RE = re.compile(r"^[0-9a-f]{64}$")


def _resp(code: int, obj: dict) -> dict:
    body = json.dumps(obj, ensure_ascii=False)
    return {
        "statusCode": code,
        "status": code,
        "headers": {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*",
        },
        "body": body,
        "isBase64Encoded": False,
    }


def _parse_event(event):
    if isinstance(event, bytes):
        raw = event.decode("utf-8", "replace")
    elif isinstance(event, str):
        raw = event
    elif isinstance(event, dict):
        raw = json.dumps(event, default=lambda o: o.decode("utf-8", "replace") if isinstance(o, (bytes, bytearray)) else str(o))
    else:
        raw = "{}"
    try:
        ev = json.loads(raw)
    except Exception:
        ev = {}
    if not isinstance(ev, dict):
        return {}, {}
    headers = {str(k).lower(): str(v) for k, v in (ev.get("headers") or {}).items()} if isinstance(ev.get("headers"), dict) else {}
    body = ev.get("body")
    if body is None and "instance_id" in ev:
        # 兼容直接传 JSON 测试事件
        return {}, ev
    if isinstance(body, (bytes, bytearray)):
        body = body.decode("utf-8", "replace")
    else:
        body = "" if body is None else str(body)
    if ev.get("isBase64Encoded"):
        try:
            body = base64.b64decode(body).decode("utf-8", "replace")
        except Exception:
            return headers, {}
    if len(body.encode("utf-8")) > 4096:
        return headers, {"__too_large__": True}
    try:
        data = json.loads(body)
    except Exception:
        data = {}
    return headers, data if isinstance(data, dict) else {}


def _oss_put_object(object_key: str, content_bytes: bytes) -> tuple:
    bucket = os.environ.get("OSS_BUCKET", "").strip()
    endpoint = os.environ.get("OSS_ENDPOINT", "").strip()
    endpoint = endpoint.replace("https://", "").replace("http://", "").strip().strip("/")
    ak = os.environ.get("ALIBABA_CLOUD_ACCESS_KEY_ID", "").strip()
    sk = os.environ.get("ALIBABA_CLOUD_ACCESS_KEY_SECRET", "").strip()
    token = os.environ.get("ALIBABA_CLOUD_SECURITY_TOKEN", "").strip() or os.environ.get("ALIBABA_CLOUD_STS_TOKEN", "").strip()
    if not bucket or not endpoint or not ak or not sk:
        return 500, "函数缺少 OSS_BUCKET / OSS_ENDPOINT 环境变量，或未绑定 RAM 角色（缺少临时访问凭证）"

    content_type = "application/json"
    date = email.utils.formatdate(time.time(), usegmt=True)
    resource = "/%s/%s" % (bucket, object_key)
    canon_headers = ""
    if token:
        canon_headers += "x-oss-security-token:%s\n" % token
    string_to_sign = "PUT\n\n%s\n%s\n%s%s" % (content_type, date, canon_headers, resource)
    signature = base64.b64encode(hmac.new(sk.encode("utf-8"), string_to_sign.encode("utf-8"), hashlib.sha1).digest()).decode("ascii")

    host = "%s.%s" % (bucket, endpoint)
    url = "https://%s/%s" % (host, object_key)
    headers = {
        "Host": host,
        "Date": date,
        "Content-Type": content_type,
        "Authorization": "OSS %s:%s" % (ak, signature),
    }
    if token:
        headers["x-oss-security-token"] = token
    req = urllib.request.Request(url, data=content_bytes, headers=headers, method="PUT")
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return int(getattr(r, "status", 200) or 200), ""
    except urllib.error.HTTPError as e:
        try:
            txt = e.read(1024).decode("utf-8", "replace")
        except Exception:
            txt = str(e)
        return int(e.code or 502), "OSS 写入失败 HTTP %s: %s" % (e.code, txt[:200])
    except Exception as e:
        return 502, "OSS 请求异常：%s" % str(e)[:200]


def handler(event, context):
    headers, data = _parse_event(event)
    if data.get("__too_large__"):
        return _resp(413, {"ok": False, "error": "请求体过大"})
    want_token = os.environ.get("REPORT_TOKEN", "").strip()
    if want_token and not hmac.compare_digest(str(headers.get("x-report-token") or ""), want_token):
        return _resp(401, {"ok": False, "error": "x-report-token 校验失败"})

    instance_id = str(data.get("instance_id") or "")
    object_key = str(data.get("object_key") or "")
    origin = str(data.get("origin") or "").rstrip("/")
    sig = str(data.get("sig") or "").lower()
    ts = data.get("ts")

    if not INSTANCE_ID_RE.match(instance_id):
        return _resp(400, {"ok": False, "error": "instance_id 格式不合法"})
    if not OBJECT_KEY_RE.match(object_key):
        return _resp(400, {"ok": False, "error": "object_key 格式不合法"})
    if not ORIGIN_RE.match(origin) or len(origin) > 300 or ".." in origin:
        return _resp(400, {"ok": False, "error": "origin 必须是不带路径的合法 https 地址"})
    host_only = origin[len("https://"):].split(":")[0].lower()
    if host_only.startswith("127.") or host_only in ("localhost", "0.0.0.0") or host_only.startswith(("10.", "192.168.")):
        return _resp(400, {"ok": False, "error": "origin 不能是内网或回环地址"})
    if not isinstance(ts, (int, float)) or isinstance(ts, bool):
        return _resp(400, {"ok": False, "error": "ts 必须为整数秒时间戳"})
    ts = int(ts)
    now = int(time.time())
    if abs(now - ts) > 900:
        return _resp(400, {"ok": False, "error": "ts 时间偏差过大（允许 ±15 分钟），请校准实例系统时间"})
    if not SIG_RE.match(sig):
        return _resp(400, {"ok": False, "error": "sig 格式不合法"})

    record = {"instance_id": instance_id, "origin": origin, "ts": ts, "sig": sig}
    raw_bytes = json.dumps(record, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    code, err = _oss_put_object(object_key, raw_bytes)
    if code not in (200, 201):
        return _resp(502, {"ok": False, "error": err or ("OSS status %s" % code)})
    return _resp(200, {"ok": True, "key": object_key, "origin": origin})
