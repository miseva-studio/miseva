"""云端生成引擎适配层（路线 A：国内直连官方 API + 本地轻量预处理）。

涵盖：
- Tripo v3 3D 生成（文生 / 图生 / 多视图）：模型参数矩阵、积分成本预估、文件上传、提交与轮询、余额查询。
- 可灵数字人（image2video）与动作模仿（motion-control）：JWT 签名、Base64 编码、提交与轮询、参数自动纠错。
- OpenAI 兼容语音合成 TTS（火山方舟 / 硅基流动 / 阿里云百炼等）+ ffmpeg 音频合规转码。
- 本地参考视频公网外链解析：公网 URL 直传 / HMAC 签名临时外链 / 阿里云 OSS 预签名上传（纯标准库实现）。

本模块全部为无状态函数（配置字典显式传入），方便在 pytest 中通过 Mock httpx 离线测试，绝不触碰真实计费接口。
"""
import base64
import hashlib
import hmac
import json
import mimetypes
import os
import re
import shutil
import subprocess
import time
import urllib.parse
from email.utils import formatdate

import httpx

# ---------------- 常量 ----------------
TRIPO_DEFAULT_BASE = "https://openapi.tripo3d.com/v3"
KLING_DEFAULT_BASE = "https://api-beijing.klingai.com"

TRIPO_MODELS = [
    {"id": "v3.5-20261108", "label": "H3.5 旗舰（推荐）", "desc": "最高 200 万面 · 8K 纹理 · 超清几何 · 不支持四边面/智能低模", "series": "H"},
    {"id": "v3.1-20260211", "label": "H3.1 高精度", "desc": "支持四边面拓扑 / 智能低模（游戏管线友好）", "series": "H"},
    {"id": "v3.0-20250812", "label": "H3.0 稳定版", "desc": "上一代稳定模型 · 支持四边面", "series": "H"},
    {"id": "P2-20260801", "label": "P2 低模旗舰", "desc": "新一代游戏低模 · 支持四边面 · 48~50000 面", "series": "P"},
    {"id": "P1-20260311", "label": "P1 低模极速", "desc": "50~20,000 面 · 移动端 / 快速原型", "series": "P"},
]
TRIPO_MODEL_IDS = {m["id"] for m in TRIPO_MODELS}


def _clean_base(url, default):
    s = (url or "").strip().rstrip("/") or default
    return s


def _bearer_key(creds):
    key = (creds.get("api_key") or creds.get("key") or "").strip()
    if key.lower().startswith("bearer "):
        key = key[7:].strip()
    return key


# ============================================================
# Tripo v3
# ============================================================
def is_h35(model):
    return str(model or "").startswith("v3.5")


def supports_quad(model):
    m = str(model or "")
    return m.startswith(("v3.1", "v3.0", "P2"))


def supports_smart_low_poly(model):
    m = str(model or "")
    return m.startswith(("v3.1", "v3.0"))


def estimate_tripo_credits(opts):
    """根据官方积分表估算 3D 任务消耗积分。返回 (积分, 预估人民币)。"""
    model = opts.get("model") or "v3.5-20261108"
    tex_on = bool(opts.get("texture", True) or opts.get("pbr", True))
    parts = bool(opts.get("generate_parts"))
    tq = opts.get("texture_quality") or "standard"
    gq = opts.get("geometry_quality") or "standard"
    if parts and not tex_on:
        base = 30.0
    elif not tex_on:
        base = 30.0
    elif tq == "extreme" and is_h35(model):
        base = 60.0
    elif tq == "detailed":
        base = 50.0
    else:
        base = 40.0
    extra = 0.0
    if gq == "detailed" and is_h35(model):
        extra += 15.0
    if parts:
        extra += 30.0
    credits = base + extra
    return credits, round(credits * 0.07, 2)


def build_tripo_body(opts, input_refs=None):
    """按 Tripo v3 规范构建请求体，严格过滤模型不支持的参数避免 400/1004 拒单。

    input_refs: image 模式为 file_token/url 字符串；multiview 模式为 dict {front,left,back,right}。
    """
    model = opts.get("model") or "v3.5-20261108"
    if model not in TRIPO_MODEL_IDS:
        model = "v3.5-20261108"
    mode = opts.get("mode") or "text"

    body = {"model": model}
    prompt = (opts.get("prompt") or "").strip()
    if mode == "text":
        if not prompt:
            raise ValueError("文生 3D 必须填写模型描述提示词")
        body["prompt"] = prompt[:1024]
    elif prompt:
        body["prompt"] = prompt[:1024]

    if mode == "image":
        if not input_refs:
            raise ValueError("图生 3D 必须提供参考图")
        body["input"] = input_refs
    elif mode == "multiview":
        if not isinstance(input_refs, dict) or not input_refs.get("front"):
            raise ValueError("多视图生成必须提供「正面」参考图（至少 2 个视角）")
        items = []
        for k in ("front", "left", "back", "right"):
            v = input_refs.get(k)
            if v:
                items.append({k: v})
        if len(items) < 2:
            raise ValueError("多视图生成至少需要 2 个不同视角的图片")
        body["inputs"] = items

    neg = (opts.get("negative_prompt") or "").strip()
    if neg:
        body["negative_prompt"] = neg[:1024]

    generate_parts = bool(opts.get("generate_parts", False))
    quad = bool(opts.get("quad", False)) and supports_quad(model)
    slp = bool(opts.get("smart_low_poly", False)) and supports_smart_low_poly(model)
    if slp and quad:
        quad = False  # 智能低模与四边面互斥时优先智能低模

    # generate_parts 与 texture / pbr 互斥
    texture = False if generate_parts else bool(opts.get("texture", True))
    pbr = False if generate_parts else bool(opts.get("pbr", True))
    body["texture"] = texture
    body["pbr"] = pbr

    if texture or pbr:
        tq = opts.get("texture_quality") or "standard"
        if tq not in ("fast", "standard", "detailed", "extreme"):
            tq = "standard"
        if not is_h35(model) and tq in ("fast", "extreme"):
            tq = "standard" if tq == "fast" else "detailed"
        body["texture_quality"] = tq

    if is_h35(model):
        gq = opts.get("geometry_quality") or "standard"
        body["geometry_quality"] = "detailed" if gq == "detailed" else "standard"
        if opts.get("upscale"):
            body["upscale"] = True

    if generate_parts:
        body["generate_parts"] = True
    if quad:
        body["quad"] = True
    if slp:
        body["smart_low_poly"] = True
        fl = int(opts.get("face_limit") or 8000)
        body["face_limit"] = max(500, min(20000, fl))
    elif quad:
        fl = opts.get("face_limit")
        if fl:
            body["face_limit"] = max(2000, min(150000, int(fl)))
    elif opts.get("face_limit") and (model.startswith("P")):
        fl = int(opts.get("face_limit"))
        body["face_limit"] = max(50, min(50000, fl))
    return body


def tripo_headers(creds):
    key = _bearer_key(creds)
    if not key:
        raise ValueError("尚未配置 Tripo API Key，请点击右上角「密钥配置」填写后再生成")
    return {"Authorization": f"Bearer {key}"}


def tripo_upload_file(file_path, creds, timeout=120.0):
    """上传本地图片到 Tripo /files 获取 file_token（multipart 字段名为 file）。"""
    base = _clean_base(creds.get("base_url"), TRIPO_DEFAULT_BASE)
    with open(file_path, "rb") as f:
        files = {"file": (os.path.basename(file_path), f, mimetypes.guess_type(file_path)[0] or "image/png")}
        r = httpx.post(f"{base}/files", headers=tripo_headers(creds), files=files, timeout=timeout)
    try:
        j = r.json()
    except Exception:
        raise RuntimeError(f"Tripo 文件上传返回异常 (HTTP {r.status_code})")
    if r.status_code >= 400 or j.get("code", 0) != 0:
        raise RuntimeError(_tripo_err(j, r.status_code, "文件上传失败"))
    data = j.get("data") or {}
    tok = data.get("file_token") or data.get("token")
    if not tok:
        raise RuntimeError("Tripo 文件上传成功但未返回 file_token")
    return tok


def tripo_submit(mode, opts, image_inputs, creds):
    """提交 3D 生成任务，返回上游 task_id。image_inputs: list[path] 按模式排列或 dict。"""
    base = _clean_base(creds.get("base_url"), TRIPO_DEFAULT_BASE)
    refs = None
    if mode == "image":
        src = image_inputs.get("front") if isinstance(image_inputs, dict) else image_inputs
        refs = _tripo_resolve_image(src, creds)
    elif mode == "multiview":
        refs = {}
        src_map = image_inputs or {}
        for k in ("front", "left", "back", "right"):
            if src_map.get(k):
                refs[k] = _tripo_resolve_image(src_map[k], creds)
    body = build_tripo_body({**opts, "mode": mode}, refs)
    endpoint = {
        "text": "/generation/text-to-model",
        "image": "/generation/image-to-model",
        "multiview": "/generation/multiview-to-model",
    }.get(mode)
    if not endpoint:
        raise ValueError("不支持的 3D 生成模式: " + str(mode))
    r = httpx.post(f"{base}{endpoint}", headers={**tripo_headers(creds), "Content-Type": "application/json"},
                   json=body, timeout=60.0)
    try:
        j = r.json()
    except Exception:
        raise RuntimeError(f"Tripo 创建任务失败 (HTTP {r.status_code})")
    if r.status_code >= 400 or j.get("code", 0) != 0:
        raise RuntimeError(_tripo_err(j, r.status_code, "3D 任务提交失败"))
    tid = ((j.get("data") or {}).get("task_id")) or j.get("task_id")
    if not tid:
        raise RuntimeError("Tripo 未返回 task_id：" + json.dumps(j, ensure_ascii=False)[:200])
    return tid


def _tripo_resolve_image(src, creds):
    """支持公网 URL 直传或本地路径上传换取 file_token。"""
    s = str(src or "").strip()
    if not s:
        return ""
    if s.startswith("http://") or s.startswith("https://"):
        return s
    if s.startswith("file_"):
        return s
    if not os.path.isfile(s):
        raise ValueError(f"找不到参考图文件：{s}")
    return tripo_upload_file(s, creds)


def tripo_poll(task_id, creds, timeout=30.0):
    """轮询 Tripo 任务，返回规范化 dict：{status, progress, model_url, preview_url, credits, cost_cny, error, raw}。"""
    base = _clean_base(creds.get("base_url"), TRIPO_DEFAULT_BASE)
    r = httpx.get(f"{base}/tasks/{task_id}", headers=tripo_headers(creds), timeout=timeout)
    try:
        j = r.json()
    except Exception:
        raise RuntimeError(f"Tripo 查询任务失败 (HTTP {r.status_code})")
    if r.status_code >= 400 or j.get("code", 0) != 0:
        raise RuntimeError(_tripo_err(j, r.status_code, "3D 任务查询失败"))
    d = j.get("data") or {}
    st = str(d.get("status") or "queued")
    out = d.get("output") or {}
    model_url = out.get("model_url") or out.get("pbr_model") or out.get("model")
    prev_url = out.get("rendered_image_url") or out.get("generated_image_url")
    err = d.get("error_message") or d.get("message") or ""
    if d.get("error_code") and err:
        err = f"{err} (code {d.get('error_code')})"
    elif not err and st == "failed":
        err = "Tripo 生成失败（可能为内容审核或参数不兼容）"
    if d.get("files_expired") and st == "success" and not model_url:
        st = "failed"
        err = "云端资产已超过 7 天保留期被清理"
    credits = d.get("credits_consumed")
    cost_cny = d.get("cost_amount")
    if cost_cny is None and isinstance(credits, (int, float)):
        cost_cny = f"{round(credits * 0.07, 2):.2f}"
    return {
        "status": st,
        "progress": int(d.get("progress") or (100 if st == "success" else 0)),
        "model_url": model_url,
        "preview_url": prev_url,
        "credits": credits,
        "cost_cny": cost_cny,
        "error": err,
        "raw": d,
    }


def tripo_balance(creds):
    """只读查询 Tripo 账户余额（不扣费，用于测试连接）。"""
    base = _clean_base(creds.get("base_url"), TRIPO_DEFAULT_BASE)
    r = httpx.get(f"{base}/account/balance", headers=tripo_headers(creds), timeout=20.0)
    try:
        j = r.json()
    except Exception:
        return False, f"服务返回异常 (HTTP {r.status_code})", {}
    if r.status_code >= 400 or j.get("code", 0) != 0:
        return False, _tripo_err(j, r.status_code, "鉴权失败"), {}
    d = j.get("data") or {}
    bal = d.get("balance", d.get("credits"))
    return True, f"连接成功，当前余额 {bal if bal is not None else '已就绪'} 积分", d


def _tripo_err(j, status_code, fallback):
    msg = j.get("message") or j.get("msg") or fallback
    sug = j.get("suggestion") or ""
    code = j.get("code")
    low = str(msg).lower()
    hint = ""
    if code == 2010 or "insufficient" in low or "balance" in low and "not" in low:
        hint = "（Tripo 积分余额不足，请到 Tripo 控制台充值或切换低纹理档位）"
    elif status_code in (401, 403) or code in (1001, 2) and "auth" in low:
        hint = "（API Key 无效或已过期，请检查密钥）"
    elif code in (1004,) or status_code == 400:
        hint = "（参数或组合不符合该模型规范）"
    return f"{fallback}：{msg}{sug and ' · ' + sug}{hint} [code={code}, HTTP {status_code}]"


# ============================================================
# 可灵（Kling）数字人 & 动作模仿
# ============================================================
def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def kling_token(creds):
    """可灵鉴权：AK+SK 时用 HS256 签发自带 30 分钟有效期的 JWT；单 API Key 时直接作为 Bearer token。"""
    ak = (creds.get("access_key") or "").strip()
    sk = (creds.get("secret_key") or "").strip()
    if ak and sk:
        now = int(time.time())
        header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
        payload = _b64url(json.dumps({"iss": ak, "exp": now + 1800, "nbf": now - 5}, separators=(",", ":")).encode())
        signing_input = f"{header}.{payload}"
        sig = _b64url(hmac.new(sk.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256).digest())
        return f"{signing_input}.{sig}"
    key = (creds.get("api_key") or "").strip()
    if key.lower().startswith("bearer "):
        key = key[7:].strip()
    if not key:
        raise ValueError("尚未配置可灵密钥，请点击右上角「密钥配置」填写 AccessKey/SecretKey 或 API Key")
    return key


def kling_headers(creds):
    return {"Authorization": f"Bearer {kling_token(creds)}", "Content-Type": "application/json"}


def file_to_b64(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


def kling_submit_avatar(opts, image_b64_or_url, audio_b64_or_url, creds):
    """提交数字人任务（POST /v1/videos/avatar/image2video）。

    音频 Base64 默认纯编码字符串；若上游明确报音频解码/格式错误则自动带 data: 前缀重试一次。
    """
    base = _clean_base(creds.get("base_url"), KLING_DEFAULT_BASE)
    body = {
        "image": image_b64_or_url,
        "sound_file": audio_b64_or_url,
        "mode": opts.get("mode") if opts.get("mode") in ("std", "pro") else "std",
        "watermark_info": {"enabled": bool(opts.get("watermark", False))},
    }
    prompt = (opts.get("prompt") or "").strip()
    if prompt:
        body["prompt"] = prompt[:2500]
    else:
        body["prompt"] = "人物自然说话，口型与声音精准同步，表情自然，上半身轻微自然律动"

    j, code = _kling_post(f"{base}/v1/videos/avatar/image2video", body, creds)
    if code != 0:
        msg = str(j.get("message") or "").lower()
        if not str(audio_b64_or_url).startswith("data:") and any(k in msg for k in ("audio", "sound", "base64", "decode", "format", "mp3")):
            audio2 = "data:audio/mpeg;base64," + str(audio_b64_or_url).split(",")[-1]
            body2 = dict(body, sound_file=audio2)
            j2, code2 = _kling_post(f"{base}/v1/videos/avatar/image2video", body2, creds)
            if code2 == 0:
                j, code = j2, code2
        if code != 0:
            raise RuntimeError(_kling_err(j, code, "数字人任务提交失败"))
    tid = (j.get("data") or {}).get("task_id")
    if not tid:
        raise RuntimeError("可灵数字人接口未返回 task_id")
    return tid


def kling_submit_motion(opts, image_b64_or_url, video_url, creds):
    """提交动作模仿（动作控制）任务（POST /v1/videos/motion-control）。"""
    base = _clean_base(creds.get("base_url"), KLING_DEFAULT_BASE)
    orient = opts.get("character_orientation") if opts.get("character_orientation") in ("image", "video") else "image"
    body = {
        "model_name": opts.get("model_name") or "kling-v2-6",
        "image_url": image_b64_or_url,
        "video_url": video_url,
        "mode": opts.get("mode") if opts.get("mode") in ("std", "pro") else "std",
        "character_orientation": orient,
        "keep_original_sound": "no" if str(opts.get("keep_original_sound", "yes")) in ("no", "False", "false", "0") else "yes",
        "watermark_info": {"enabled": bool(opts.get("watermark", False))},
    }
    prompt = (opts.get("prompt") or "").strip()
    if prompt:
        body["prompt"] = prompt[:2500]
    j, code = _kling_post(f"{base}/v1/videos/motion-control", body, creds)
    if code != 0:
        raise RuntimeError(_kling_err(j, code, "动作模仿任务提交失败"))
    tid = (j.get("data") or {}).get("task_id")
    if not tid:
        raise RuntimeError("可灵动作模仿接口未返回 task_id")
    return tid


def _kling_post(url, body, creds, timeout=120.0):
    r = httpx.post(url, headers=kling_headers(creds), json=body, timeout=timeout)
    try:
        j = r.json()
    except Exception:
        return {"message": f"可灵接口返回非 JSON (HTTP {r.status_code})"}, -1
    code = j.get("code")
    if r.status_code == 401 and code is None:
        code = 1001
        j["message"] = "Authorization failed（密钥鉴权失败，请检查 AK/SK 或 API Key 是否正确）"
    return j, code if isinstance(code, int) else (-1 if r.status_code >= 400 else 0)


def kling_poll(kind, task_id, creds):
    """查询可灵任务状态。kind: 'avatar' 或 'motion'。

    返回 {status: submitted/processing/succeed/failed, video_url, error, progress_est, credits, duration}
    """
    base = _clean_base(creds.get("base_url"), KLING_DEFAULT_BASE)
    path = "/v1/videos/avatar/image2video" if kind == "avatar" else "/v1/videos/motion-control"
    r = httpx.get(f"{base}{path}/{task_id}", headers=kling_headers(creds), timeout=30.0)
    j = None
    try:
        j = r.json()
    except Exception:
        pass
    # 动作控制查询路径若上游部署差异导致 404，降级查列表接口兜底
    if kind == "motion" and (r.status_code == 404 or (isinstance(j, dict) and j.get("code") in (404, 10004))):
        r2 = httpx.get(f"{base}{path}?pageNum=1&pageSize=50", headers=kling_headers(creds), timeout=30.0)
        j2 = r2.json()
        items = ((j2.get("data") or {}).get("list")) or []
        matched = next((it for it in items if str(it.get("task_id")) == str(task_id)), None)
        if matched is not None:
            j = {"code": j2.get("code", 0), "message": j2.get("message", ""), "data": matched}
    if not isinstance(j, dict):
        raise RuntimeError(f"可灵任务查询返回异常 (HTTP {r.status_code})")
    if j.get("code") != 0:
        raise RuntimeError(_kling_err(j, j.get("code"), "可灵任务查询失败"))
    d = j.get("data") or {}
    st = str(d.get("task_status") or d.get("status") or "processing")
    if st not in ("submitted", "processing", "succeed", "failed"):
        st = "processing"
    vids = ((d.get("task_result") or {}).get("videos")) or []
    vurl = (vids[0] or {}).get("url") if vids and isinstance(vids[0], dict) else ""
    dur = (vids[0] or {}).get("duration") if vids and isinstance(vids[0], dict) else None
    msg = d.get("task_status_msg") or ""
    if st == "failed" and not msg:
        msg = "可灵生成失败（常见于人物检测不通过、图片比例不符或视频时长超限）"
    credits = d.get("final_unit_deduction")
    return {
        "status": st,
        "video_url": vurl or "",
        "error": msg,
        "credits": credits,
        "duration": dur,
    }


def kling_test_connection(creds):
    """只读方式验证可灵密钥：查询一个不存在的任务 ID，鉴权失败会返回 401/code=1001，密钥有效则返回任务不存在业务码。

    绝不创建计费任务！
    """
    base = _clean_base(creds.get("base_url"), KLING_DEFAULT_BASE)
    try:
        hdrs = kling_headers(creds)
    except Exception as e:
        return False, str(e)
    try:
        r = httpx.get(f"{base}/v1/videos/avatar/image2video/probe_nonexistent_000000", headers=hdrs, timeout=20.0)
    except Exception as e:
        return False, f"无法连接可灵服务器：{str(e)[:150]}"
    try:
        j = r.json()
    except Exception:
        j = {}
    code = j.get("code")
    msg = str(j.get("message") or "")
    if r.status_code in (401, 403) or code == 1001 or "unauthorized" in msg.lower() or "invalid token" in msg.lower() or "authorization" in msg.lower() and "empty" in msg.lower():
        return False, f"密钥鉴权未通过（HTTP {r.status_code}）：{msg or '请检查 AccessKey / SecretKey 或 API Key'}"
    if code == 0 or code in (1201, 1200, 1002, 1003, 1004, 12001) or r.status_code in (200, 400, 404):
        return True, "密钥鉴权验证通过（已验证接口签名与权限，未消耗任何算力积分）"
    # 返回了其他业务码（如参数错误而非鉴权错误），同样说明鉴权已通过
    if msg and not any(w in msg.lower() for w in ("auth", "token", "signature", "permission denied")):
        return True, f"密钥鉴权验证通过（服务端响应：{msg[:60]}）"
    return False, f"鉴权状态未确认（HTTP {r.status_code}, code={code}, {msg[:80]}）"


def _kling_err(j, code, fallback):
    msg = j.get("message") or fallback
    low = str(msg).lower()
    hint = ""
    if code in (1001, 1002, 1003) or "authorization" in low or "token" in low and "invalid" in low:
        hint = "（可灵密钥无效或签名错误，请检查 AK/SK 是否成对填写）"
    elif code in (1102, 1103) or "balance" in low or "insufficient" in low or "余额" in msg:
        hint = "（可灵账户算力余额不足，请到可灵开放平台充值）"
    elif "elements" in low or "no available" in low:
        hint = "（图片中未检测到清晰人物，请换用正面清晰、占比合适的人物图）"
    elif "duration" in low or "length" in low:
        hint = "（音频或视频时长超出限制）"
    return f"{fallback}：{msg}{hint} (code={code})"


# ============================================================
# OpenAI 兼容 TTS 语音合成 + 音频合规
# ============================================================
def synthesize_tts(text, tts_cfg):
    """调用 OpenAI 兼容 /audio/speech 接口合成语音并返回 wav/mp3 本地临时文件路径（调用方负责落盘与清理）。"""
    base = (tts_cfg.get("base_url") or "").strip().rstrip("/")
    key = (tts_cfg.get("api_key") or "").strip()
    model = (tts_cfg.get("model") or "").strip()
    voice = (tts_cfg.get("voice") or "").strip()
    if not base or not key or not model or not voice:
        raise ValueError("语音合成服务未配置完整（需 Base URL、API Key、模型名、音色名）")
    if not text or not text.strip():
        raise ValueError("配音文本不能为空")
    url = base if base.endswith("/audio/speech") else base + "/audio/speech"
    body = {
        "model": model,
        "voice": voice,
        "input": text.strip()[:3000],
        "response_format": "mp3",
    }
    speed = tts_cfg.get("speed")
    try:
        sp = float(speed)
        if 0.5 <= sp <= 2.0:
            body["speed"] = sp
    except Exception:
        pass
    r = httpx.post(url, headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                   json=body, timeout=120.0)
    if r.status_code >= 400:
        detail = r.text[:300]
        raise RuntimeError(f"语音合成失败 (HTTP {r.status_code})：{detail}")
    if len(r.content) < 256:
        raise RuntimeError("语音合成返回的音频数据为空")
    tmp_dir = tts_cfg.get("_work_dir") or "/tmp"
    os.makedirs(tmp_dir, exist_ok=True)
    out = os.path.join(tmp_dir, f"tts_{int(time.time() * 1000)}_{os.getpid()}.mp3")
    with open(out, "wb") as f:
        f.write(r.content)
    return out


# ============================================================
# 媒体探测、合规转码与路径解析
# ============================================================
def media_local_path(url, asset_dir):
    """把 /media/xxx 形式的站内 URL 映射为磁盘绝对路径（防目录穿越）；其他路径原样返回。"""
    s = str(url or "").strip()
    if s.startswith("/media/"):
        rel = urllib.parse.unquote(s[len("/media/"):])
        base = os.path.realpath(asset_dir)
        p = os.path.realpath(os.path.join(base, rel))
        if not (p == base or p.startswith(base + os.sep)):
            raise ValueError("非法的媒体文件路径")
        if not os.path.isfile(p):
            raise ValueError(f"媒体文件不存在：{url}")
        return p
    return s


def probe_media(path):
    """用 ffprobe 返回 {'duration': 秒, 'width': int, 'height': int}。"""
    try:
        r = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=width,height",
             "-of", "json", path],
            capture_output=True, text=True, timeout=30)
        j = json.loads(r.stdout or "{}")
        dur = float((j.get("format") or {}).get("duration") or 0)
        w = h = 0
        for st in j.get("streams") or []:
            if st.get("width"):
                w, h = int(st["width"]), int(st.get("height") or 0)
                break
        return {"duration": round(dur, 2), "width": w, "height": h}
    except Exception:
        return {"duration": 0.0, "width": 0, "height": 0}


def ensure_audio_compliant(src_path, work_dir, max_bytes=5 * 1024 * 1024, max_sec=300):
    """确保音频满足可灵要求（mp3/wav/m4a/aac、≤5MB、2~300 秒），不满足则用 ffmpeg 转码压缩。"""
    ext = os.path.splitext(src_path)[1].lower()
    size = os.path.getsize(src_path)
    info = probe_media(src_path)
    dur = info.get("duration") or 0
    if ext in (".mp3", ".wav", ".m4a", ".aac") and size <= max_bytes and (dur == 0 or dur <= max_sec):
        return src_path, False
    os.makedirs(work_dir, exist_ok=True)
    dst = os.path.join(work_dir, f"aud_{int(time.time() * 1000)}.mp3")
    cmd = ["ffmpeg", "-y", "-i", src_path]
    if dur > max_sec:
        cmd += ["-t", str(max_sec)]
    cmd += ["-vn", "-ar", "44100", "-ac", "1", "-b:a", "64k", "-codec:a", "libmp3lame", dst]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if r.returncode != 0 or not os.path.isfile(dst):
        raise ValueError("音频转码失败，请上传清晰的 MP3/WAV/M4A 音频")
    if os.path.getsize(dst) > max_bytes:
        raise ValueError("音频过长压缩后仍超过 5MB，请裁剪音频至 5 分钟以内")
    return dst, True


def ensure_video_compliant(src_path, work_dir, max_sec):
    """动作模仿参考视频时长若超过 character_orientation 上限（image 10s / video 30s），自动转码精确截断。"""
    info = probe_media(src_path)
    dur = info.get("duration") or 0
    if dur == 0 or dur <= max_sec:
        return src_path, False, dur
    os.makedirs(work_dir, exist_ok=True)
    dst = os.path.join(work_dir, f"vid_{int(time.time() * 1000)}.mp4")
    cmd = ["ffmpeg", "-y", "-i", src_path, "-t", str(max_sec),
           "-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-preset", "veryfast",
           "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", dst]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
    if r.returncode != 0 or not os.path.isfile(dst):
        raise ValueError("动作参考视频超长时间裁剪失败")
    return dst, True, max_sec


# ============================================================
# 阿里云 OSS 临时文件托管（纯标准库 HMAC-SHA1 签名，无需第三方包）
# ============================================================
def oss_upload_temp(local_path, oss_cfg, key_prefix="miseva-tmp/motion/"):
    """上传本地文件到用户自有阿里云 OSS Bucket，并返回 3 小时有效的预签名下载 URL 与 object_key。"""
    ak = (oss_cfg.get("access_key") or "").strip()
    sk = (oss_cfg.get("secret_key") or "").strip()
    bucket = (oss_cfg.get("bucket") or "").strip()
    endpoint = (oss_cfg.get("endpoint") or "").strip()
    if not (ak and sk and bucket and endpoint):
        raise ValueError("OSS 配置不完整（需要 Endpoint、Bucket、AccessKey ID、AccessKey Secret）")
    endpoint_host = endpoint.replace("http://", "").replace("https://", "").strip("/")
    protocol = "https" if endpoint.startswith("https://") else "https"
    object_key = key_prefix + f"{int(time.time())}_{os.path.basename(local_path)}"
    url_path = urllib.parse.quote(object_key)
    host = f"{bucket}.{endpoint_host}"

    ctype = mimetypes.guess_type(local_path)[0] or "application/octet-stream"
    date_str = formatdate(usegmt=True)
    res = f"/{bucket}/{object_key}"
    string_to_sign = f"PUT\n\n{ctype}\n{date_str}\n{res}"
    sig = base64.b64encode(hmac.new(sk.encode(), string_to_sign.encode(), hashlib.sha1).digest()).decode()
    put_url = f"{protocol}://{host}/{url_path}"
    with open(local_path, "rb") as f:
        data = f.read()
    r = httpx.put(put_url, content=data, headers={"Content-Type": ctype, "Date": date_str, "Authorization": f"OSS {ak}:{sig}"}, timeout=300.0)
    if r.status_code >= 300:
        raise RuntimeError(f"上传到阿里云 OSS 失败 (HTTP {r.status_code})：{r.text[:200]}")

    exp_ts = int(time.time()) + 3 * 3600
    sign_get = f"GET\n\n\n{exp_ts}\n{res}"
    sig_get = urllib.parse.quote(base64.b64encode(hmac.new(sk.encode(), sign_get.encode(), hashlib.sha1).digest()).decode(), safe="")
    public_url = f"{protocol}://{host}/{url_path}?OSSAccessKeyId={urllib.parse.quote(ak, safe='')}&Expires={exp_ts}&Signature={sig_get}"
    return public_url, object_key, (bucket, ak, sk, endpoint_host, protocol)


def oss_delete_temp(object_key, info):
    """任务结束后尽力清理 OSS 临时视频（不抛错）。"""
    try:
        bucket, ak, sk, endpoint_host, protocol = info
        res = f"/{bucket}/{object_key}"
        date_str = formatdate(usegmt=True)
        sts = f"DELETE\n\n\n{date_str}\n{res}"
        sig = base64.b64encode(hmac.new(sk.encode(), sts.encode(), hashlib.sha1).digest()).decode()
        url = f"{protocol}://{bucket}.{endpoint_host}/{urllib.parse.quote(object_key)}"
        httpx.delete(url, headers={"Date": date_str, "Authorization": f"OSS {ak}:{sig}"}, timeout=30.0)
    except Exception:
        pass


# ============================================================
# 签名临时公网外链（挂在非 /api 非 /media 路径，配合公网域名使用）
# ============================================================
def make_share_token(filename, secret, ttl=3 * 3600):
    exp = int(time.time()) + int(ttl)
    safe = os.path.basename(filename)
    sig = hmac.new(secret.encode(), f"{safe}|{exp}".encode(), hashlib.sha256).hexdigest()[:32]
    return f"{exp}.{sig}.{safe}"


def verify_share_token(token, secret):
    """校验通过返回安全文件名；失败或过期返回 None。"""
    try:
        parts = str(token or "").split(".")
        if len(parts) < 3:
            return None
        exp_s, sig, safe = parts[0], parts[1], ".".join(parts[2:])
        if not re.match(r"^[A-Za-z0-9_.\-]+$", safe) or safe.startswith(".") or ".." in safe:
            return None
        if int(exp_s) < int(time.time()):
            return None
        want = hmac.new(secret.encode(), f"{safe}|{exp_s}".encode(), hashlib.sha256).hexdigest()[:32]
        if not hmac.compare_digest(sig, want):
            return None
        return safe
    except Exception:
        return None
