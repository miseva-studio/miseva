"""数字人 / 动作模仿 / 3D 生成 —— 云端引擎工作台路由（路线 A）。

- 密钥 Fernet 加密存储于 settings，接口只回掩码与配置状态，绝不回显明文。
- 后台任务写入系统统一 tasks 表（type 为 digital / motion / model3d），自动接入底部任务抽屉、任务中心与取消机制。
- 产物立即下载落盘到 ASSET_DIR（云端链接 7 天 / 30 天过期，本地永久保留）；视频同步入素材库，3D 封面渲染图入素材库。
"""
import asyncio
import json
import logging
import mimetypes
import os
import re
import shutil
import time
import uuid

import httpx
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image

from .. import config as cfg, creator_cloud as cc, db
from ..common import _is_cancelled, add_asset, create_task, update_task

LOG = logging.getLogger("aistudio.creator")
router = APIRouter()

_CFG_KEY = "creator_studio_v1"
INPUT_DIR = os.path.join(cfg.ASSET_DIR, "creator_inputs")
OUT_ROOT = os.path.join(cfg.ASSET_DIR, "creator_outputs")
MODEL_DIR = os.path.join(cfg.ASSET_DIR, "models3d")
for _d in (INPUT_DIR, OUT_ROOT, MODEL_DIR):
    os.makedirs(_d, exist_ok=True)

FEATURE_TO_TTYPE = {"digital": "digital", "motion": "motion", "3d": "model3d"}
TTYPE_TO_FEATURE = {v: k for k, v in FEATURE_TO_TTYPE.items()}

_SECRET_FIELDS = {
    "kling": ("access_key", "secret_key", "api_key"),
    "tripo": ("api_key",),
    "tts": ("api_key",),
    "oss": ("access_key", "secret_key"),
}

_DEFAULT_CFG = {
    "kling": {"base_url": cc.KLING_DEFAULT_BASE, "access_key": "", "secret_key": "", "api_key": ""},
    "tripo": {"base_url": cc.TRIPO_DEFAULT_BASE, "api_key": "", "model": "v3.5-20261108"},
    "tts": {
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "api_key": "", "model": "", "voice": "", "speed": 1.0,
    },
    "public_origin": "",
    "oss": {"endpoint": "oss-cn-hangzhou.aliyuncs.com", "bucket": "", "access_key": "", "secret_key": ""},
}


# ---------------- 配置读写与脱敏 ----------------
def _load_raw_cfg():
    saved = db.get_setting(_CFG_KEY, {}) or {}
    out = {}
    for k, default_sub in _DEFAULT_CFG.items():
        merged = dict(default_sub)
        if isinstance(saved.get(k), dict):
            merged.update({kk: vv for kk, vv in saved[k].items() if kk in merged})
        out[k] = merged
    out["public_origin"] = str(saved.get("public_origin") or "").strip().rstrip("/")
    return out


def _load_decrypted_creds(group):
    raw = _load_raw_cfg()[group]
    sub = {}
    for k, v in raw.items():
        if k in _SECRET_FIELDS.get(group, ()):
            sub[k] = db.dec_secret(v)
        else:
            sub[k] = v
    return sub


def _mask_secret(s):
    s = db.dec_secret(s or "")
    if not s:
        return ""
    if len(s) <= 6:
        return "*" * len(s)
    return s[:3] + "*" * 8 + s[-4:]


def _public_cfg():
    raw = _load_raw_cfg()
    out = {"public_origin": raw["public_origin"]}
    for group, sub in raw.items():
        if group == "public_origin":
            continue
        d = {}
        for k, v in sub.items():
            if k in _SECRET_FIELDS.get(group, ()):
                plain = db.dec_secret(v or "")
                d[k + "_set"] = bool(plain)
                d[k + "_mask"] = _mask_secret(v) if plain else ""
            else:
                d[k] = v
        # 汇总配置状态布尔值
        if group == "kling":
            d["ready"] = bool(db.dec_secret(sub.get("api_key")) or (db.dec_secret(sub.get("access_key")) and db.dec_secret(sub.get("secret_key"))))
        elif group == "tripo":
            d["ready"] = bool(db.dec_secret(sub.get("api_key")))
        elif group == "tts":
            d["ready"] = bool(db.dec_secret(sub.get("api_key")) and sub.get("model") and sub.get("voice") and sub.get("base_url"))
        elif group == "oss":
            d["ready"] = bool(db.dec_secret(sub.get("access_key")) and db.dec_secret(sub.get("secret_key")) and sub.get("bucket") and sub.get("endpoint"))
        out[group] = d
    out["oss_configured"] = out["oss"]["ready"]
    return out


@router.get("/api/creator/config")
def get_creator_config():
    return _public_cfg()


@router.post("/api/creator/config")
async def save_creator_config(body: dict):
    raw = _load_raw_cfg()
    for group, fields in _SECRET_FIELDS.items():
        incoming = body.get(group)
        if not isinstance(incoming, dict):
            continue
        for k in raw[group]:
            if k not in incoming or incoming[k] is None:
                continue
            val = incoming[k]
            if isinstance(val, (int, float)):
                raw[group][k] = val
                continue
            val = str(val).strip()
            if k in fields:
                # 留空表示保持不变；传非空明文则加密覆盖
                if val:
                    raw[group][k] = db.enc_secret(val)
            else:
                raw[group][k] = val
    if "public_origin" in body and body["public_origin"] is not None:
        origin = str(body["public_origin"]).strip().rstrip("/")
        if origin and not origin.startswith("http"):
            raise HTTPException(400, "公网访问地址需以 http:// 或 https:// 开头")
        if origin and re.search(r"(127\.0\.0\.1|localhost|0\.0\.0\.0)", origin):
            raise HTTPException(400, "公网访问地址不能填写本机回环地址（127.0.0.1 / localhost），外部云端引擎无法访问该地址")
        raw["public_origin"] = origin
    db.set_setting(_CFG_KEY, raw)
    return _public_cfg()


@router.post("/api/creator/test")
def test_creator_connection(body: dict):
    """只读测试连接（Tripo 查余额 / 可灵探测鉴权，均不产生计费任务）。支持临时草稿 key 测试。"""
    target = (body or {}).get("target") or "kling"
    draft = (body or {}).get("draft") or {}
    group = {"kling": "kling", "tripo": "tripo", "tts": "tts"}.get(target)
    if not group:
        raise HTTPException(400, "未知的测试目标")

    creds = _load_decrypted_creds(group)
    # 支持用户在弹窗里刚输入未保存的草稿 Key 直接测试
    for k, v in draft.items():
        if isinstance(v, str) and v.strip() and k not in ("model", "voice", "speed", "base_url"):
            creds[k] = v.strip()
    for k in ("base_url", "model", "voice"):
        if draft.get(k):
            creds[k] = str(draft[k]).strip()
    if draft.get("speed") is not None and str(draft.get("speed")).strip():
        try:
            creds["speed"] = float(draft["speed"])
        except Exception:
            pass

    if group == "tripo":
        try:
            ok, msg, data = cc.tripo_balance(creds)
            return {"ok": ok, "message": msg}
        except ValueError as e:
            return {"ok": False, "message": str(e)}
        except Exception as e:
            return {"ok": False, "message": "Tripo 连接异常：" + str(e)[:140]}
    if group == "kling":
        try:
            ok, msg = cc.kling_test_connection(creds)
            return {"ok": ok, "message": msg}
        except ValueError as e:
            return {"ok": False, "message": str(e)}
        except Exception as e:
            return {"ok": False, "message": "可灵连接异常：" + str(e)[:140]}
    if group == "tts":
        # TTS 不发起真实合成以免产生计费与等待，只做配置完整性与端点可达性校验
        if not (creds.get("base_url") and creds.get("api_key") and creds.get("model") and creds.get("voice")):
            return {"ok": False, "message": "请完整填写 Base URL、API Key、模型名称与音色（Voice）后再测试"}
        try:
            base = creds["base_url"].rstrip("/")
            r = httpx.get(base + "/models", headers={"Authorization": "Bearer " + creds["api_key"]}, timeout=12.0)
            if r.status_code == 401 or r.status_code == 403:
                return {"ok": False, "message": "TTS 接口鉴权失败 (HTTP %s)，请检查 API Key 是否有权限" % r.status_code}
            return {"ok": True, "message": "TTS 服务地址可达，接口与密钥格式校验通过（未触发语音合成扣费）"}
        except Exception as e:
            return {"ok": False, "message": "TTS 服务连接失败：" + str(e)[:120]}
    return {"ok": False, "message": "不支持的测试目标"}


# ---------------- 素材与配音 ----------------
_UPLOAD_RULES = {
    "image": ({".jpg", ".jpeg", ".png", ".webp"}, 20 * 1024 * 1024),
    "audio": ({".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}, 50 * 1024 * 1024),
    "video": ({".mp4", ".mov", ".webm", ".mkv", ".avi"}, 200 * 1024 * 1024),
}


def _detect_upload_kind(filename, content_type):
    ext = os.path.splitext(filename or "")[1].lower()
    for kind, (exts, _) in _UPLOAD_RULES.items():
        if ext in exts:
            return kind, ext
    ct = (content_type or "").split(";")[0].strip().lower()
    if ct.startswith("image/"):
        return "image", ".jpg"
    if ct.startswith("audio/"):
        return "audio", ".mp3"
    if ct.startswith("video/"):
        return "video", ".mp4"
    raise HTTPException(400, "不支持的文件格式，请上传 JPG/PNG/WebP 图片、MP3/WAV/M4A 音频或 MP4/MOV 视频")


@router.post("/api/creator/upload")
async def creator_upload(file: UploadFile = File(...), kind: str = Form("auto")):
    orig = os.path.basename(file.filename or "file")
    detected_kind, ext = _detect_upload_kind(orig, file.content_type)
    if kind in _UPLOAD_RULES and kind != detected_kind:
        raise HTTPException(400, f"此处需要上传{_upload_label(kind)}文件，当前选择是{_upload_label(detected_kind)}")
    max_size = _UPLOAD_RULES[detected_kind][1]
    raw = await file.read()
    if not raw:
        raise HTTPException(400, "文件内容为空")
    if len(raw) > max_size:
        raise HTTPException(400, f"文件过大，{_upload_label(detected_kind)}最大支持 {max_size // 1024 // 1024}MB")
    fn = f"{int(time.time())}_{uuid.uuid4().hex[:8]}{ext}"
    fp = os.path.join(INPUT_DIR, fn)
    with open(fp, "wb") as f:
        f.write(raw)
    return {"url": "/media/creator_inputs/" + fn, "name": orig, "size": len(raw), "kind": detected_kind}


def _upload_label(kind):
    return {"image": "图片", "audio": "音频", "video": "视频"}.get(kind, "素材")


def _tts_to_store(text, tts_cfg, project_id=None):
    work_dir = os.path.join(INPUT_DIR, "tts_work")
    os.makedirs(work_dir, exist_ok=True)
    tts_cfg = dict(tts_cfg, _work_dir=work_dir)
    tmp_audio = cc.synthesize_tts(text, tts_cfg)
    try:
        ok_path, _ = cc.ensure_audio_compliant(tmp_audio, INPUT_DIR)
        if os.path.dirname(ok_path) != INPUT_DIR:
            final = os.path.join(INPUT_DIR, os.path.basename(ok_path))
            shutil.move(ok_path, final)
            ok_path = final
        else:
            final = ok_path
        # 最终文件名统一规整
        dest = os.path.join(INPUT_DIR, f"tts_{int(time.time())}_{uuid.uuid4().hex[:6]}.mp3")
        shutil.move(ok_path, dest)
        rel = os.path.relpath(dest, cfg.ASSET_DIR)
        info = cc.probe_media(dest)
        size = os.path.getsize(dest)
        try:
            add_asset(project_id or None, "audio", f"配音_{(text or '')[:14]}", rel, prompt=text[:200],
                      meta={"source": "creator_tts", "size": size})
        except Exception:
            pass
        return {"url": "/media/" + rel, "size": size, "duration": info.get("duration") or 0}
    finally:
        for p in (tmp_audio,):
            try:
                if os.path.isfile(p):
                    os.remove(p)
            except Exception:
                pass


@router.post("/api/creator/tts")
def create_tts_audio(body: dict):
    text = (body or {}).get("text") or ""
    if not text.strip():
        raise HTTPException(400, "请输入配音文本")
    tts_cfg = _load_decrypted_creds("tts")
    if not _public_cfg()["tts"]["ready"]:
        raise HTTPException(400, "语音合成（TTS）服务尚未配置。请点右上角「密钥配置 → 配音语音」填写语音合成接口；也可以直接上传本地音频文件。")
    try:
        return _tts_to_store(text.strip(), tts_cfg, (body or {}).get("project_id"))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, str(e)[:400])


# ---------------- 图像与视频合规预处理 ----------------
def _prepare_avatar_image(local_path):
    """确保人物图满足可灵规范：短边 >= 300px、宽高比在 1:2.5~2.5:1 内、≤9MB（超出自动白边补齐或缩放）。"""
    im = Image.open(local_path).convert("RGB")
    w, h = im.size
    changed = False
    min_side = min(w, h)
    if min_side < 300:
        scale = 480.0 / max(1, min_side)
        im = im.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
        w, h = im.size
        changed = True
    ratio = w / max(1, h)
    if ratio > 2.2 or ratio < (1 / 2.2):
        target_ratio = 2.2 if ratio > 2.2 else (1 / 2.2)
        if target_ratio > 1:
            nw, nh = int(h * target_ratio), h
        else:
            nw, nh = w, int(w / target_ratio)
        canvas = Image.new("RGB", (nw, nh), (255, 255, 255))
        canvas.paste(im, ((nw - w) // 2, (nh - h) // 2))
        im = canvas
        changed = True
    dst = os.path.join(INPUT_DIR, f"img_prep_{int(time.time() * 1000)}_{uuid.uuid4().hex[:5]}.jpg")
    im.save(dst, format="JPEG", quality=92, optimize=True)
    while os.path.getsize(dst) > 9 * 1024 * 1024 and im.size[0] > 800:
        im = im.resize((int(im.size[0] * 0.8), int(im.size[1] * 0.8)), Image.LANCZOS)
        im.save(dst, format="JPEG", quality=88, optimize=True)
    if os.path.abspath(dst) != os.path.abspath(local_path):
        return dst, True
    return local_path, changed


def _image_ref_for_kling(image_url):
    """本地图预处理并转纯 Base64（无前缀）；公网图片 URL 直接透传。"""
    s = str(image_url or "").strip()
    if not s:
        raise ValueError("请先上传或选择人物参考图")
    if s.startswith("http://") or s.startswith("https://"):
        return s
    lp = cc.media_local_path(s, cfg.ASSET_DIR)
    prepped, _ = _prepare_avatar_image(lp)
    return cc.file_to_b64(prepped)


def _public_video_url_for_kling(local_path, params, cfg_raw):
    """为可灵解析公网可访问的动作参考视频 URL。返回 (url, cleanup_callable_or_None)。"""
    origin = (params.get("public_origin_override") or cfg_raw.get("public_origin") or "").strip().rstrip("/")
    if origin and not re.search(r"(127\.0\.0\.1|localhost|0\.0\.0\.0)", origin):
        fname = os.path.basename(local_path)
        fdir = os.path.dirname(os.path.realpath(local_path))
        input_real = os.path.realpath(INPUT_DIR)
        if fdir == input_real:
            secret = _share_secret()
            token = cc.make_share_token(fname, secret, ttl=3 * 3600)
            return f"{origin}/cloud-share/{token}", None

    # OSS 临时上传托管
    oss_creds = _load_decrypted_creds("oss")
    oss_pub = _public_cfg()["oss"]
    if oss_pub.get("ready"):
        url, okey, info = cc.oss_upload_temp(local_path, oss_creds)
        return url, lambda: cc.oss_delete_temp(okey, info)

    raise ValueError(
        "本地动作视频需要公网链接才能被云端引擎读取。请任选一种方式：\n"
        "1) 在参考视频处直接粘贴公网视频 URL（最简单）；\n"
        "2) 点右上角「密钥配置 → 公网与托管」填写本系统的公网域名（如内网穿透域名）；\n"
        "3) 配置阿里云 OSS 自动临时托管（上传至你自己的 OSS，生成完成后自动删除临时文件）。"
    )


def _share_secret():
    s = db.get_setting("creator_share_secret", "")
    if not s:
        s = uuid.uuid4().hex + uuid.uuid4().hex
        db.set_setting("creator_share_secret", s)
    return s


@router.get("/cloud-share/{token}")
def serve_signed_share(token: str):
    """供云端引擎回源拉取动作参考视频的 HMAC 签名临时外链（默认 3 小时过期，仅限 creator_inputs 目录）。"""
    safe = cc.verify_share_token(token, _share_secret())
    if not safe:
        raise HTTPException(403, "链接签名无效或已过期")
    fp = os.path.realpath(os.path.join(INPUT_DIR, safe))
    base = os.path.realpath(INPUT_DIR)
    if not fp.startswith(base + os.sep) or not os.path.isfile(fp):
        raise HTTPException(404, "文件不存在")
    return FileResponse(fp, media_type=mimetypes.guess_type(fp)[0] or "video/mp4")


# ---------------- 生成提交与后台 Worker ----------------
@router.post("/api/creator/generate")
async def creator_generate(body: dict):
    feature = (body or {}).get("feature") or ""
    if feature not in FEATURE_TO_TTYPE:
        raise HTTPException(400, "未知的生成类型")
    public_cfg = _public_cfg()
    project_id = str(body.get("project_id") or "").strip() or None

    # 提交前校验（零扣费拦截无效参数）
    opts = dict(body)
    opts.pop("feature", None)
    title = (opts.get("title") or "").strip()

    if feature == "digital":
        if not public_cfg["kling"]["ready"]:
            raise HTTPException(400, "可灵密钥尚未配置，请点击右上角「密钥配置」填写后再生成")
        if not opts.get("image_url"):
            raise HTTPException(400, "请上传一张清晰的人物参考图（正面半身/全身、人物占比高、无遮挡）")
        if not opts.get("audio_url") and not (opts.get("text") or "").strip():
            raise HTTPException(400, "请上传配音音频，或在文本配音中输入台词（需先配置 TTS 语音服务）")
        if not opts.get("audio_url") and not public_cfg["tts"]["ready"]:
            raise HTTPException(400, "使用文本自动配音需要先在「密钥配置 → 配音语音」配置 TTS 接口，或直接上传 MP3/WAV 音频文件")
        if not title:
            title = "数字人 · " + ((opts.get("text") or "").strip()[:14] or "人物口播")
    elif feature == "motion":
        if not public_cfg["kling"]["ready"]:
            raise HTTPException(400, "可灵密钥尚未配置，请点击右上角「密钥配置」填写后再生成")
        if not opts.get("image_url"):
            raise HTTPException(400, "请上传要驱动的人物形象图")
        if not opts.get("video_url"):
            raise HTTPException(400, "请上传动作参考视频或粘贴公网视频 URL")
        orient = opts.get("character_orientation") or "image"
        max_sec = 10 if orient == "image" else 30
        # 本地视频提前校验公网可达方案，避免进入队列后才失败
        vu = str(opts["video_url"]).strip()
        if not vu.startswith("http://") and not vu.startswith("https://"):
            origin_ok = bool(public_cfg.get("public_origin") and not re.search(r"(127\.0\.0\.1|localhost)", public_cfg["public_origin"]))
            oss_ok = bool(public_cfg.get("oss_configured"))
            if not (origin_ok or oss_ok):
                raise HTTPException(400, f"本地动作视频需公网可访问。请直接填写公网视频 URL，或在「密钥配置 → 公网与托管」配置公网域名 / 阿里云 OSS。\n当前参数下人物朝向时长上限为 {max_sec} 秒。")
        if not title:
            title = "动作模仿 · " + ("原片朝向" if orient == "video" else "人物图朝向")
    elif feature == "3d":
        if not public_cfg["tripo"]["ready"]:
            raise HTTPException(400, "Tripo API Key 尚未配置，请点击右上角「密钥配置」填写后再生成")
        mode = opts.get("mode") or "text"
        if mode == "text" and not (opts.get("prompt") or "").strip():
            raise HTTPException(400, "请输入 3D 物体的文字描述（如：一把带木纹和铁箍的中世纪长剑）")
        if mode == "image" and not opts.get("image_url"):
            raise HTTPException(400, "请上传一张用于生成 3D 模型的参考图（纯白背景、主体完整无遮挡最佳）")
        if mode == "multiview":
            views = opts.get("views") or {}
            if not views.get("front"):
                raise HTTPException(400, "多视图模式必须上传「正面」图")
            cnt = sum(1 for k in ("front", "left", "back", "right") if views.get(k))
            if cnt < 2:
                raise HTTPException(400, "多视图模式至少需要 2 个视角的图片（含正面）")
        if not title:
            base_txt = (opts.get("prompt") or "").strip() or "3D 模型"
            title = f"3D · {base_txt[:14]} ({ {'text':'文生','image':'图生','multiview':'多视图'}.get(mode, mode) })"

    ttype = FEATURE_TO_TTYPE[feature]
    tid = create_task(project_id, ttype, {"feature": feature, "name": title, "kind": feature, **{k: v for k, v in opts.items() if k not in ("video_b64",)}})
    asyncio.create_task(_run_generation(tid, feature, opts, title, project_id))
    return {"task_id": tid, "title": title}


async def _run_generation(tid, feature, opts, title, project_id):
    """后台协程执行器：子线程跑阻塞 HTTP 请求，不阻塞主服务事件循环。"""
    temp_files = []
    cleanup_cb = None
    try:
        update_task(tid, status="running", progress=2, result=json.dumps({"stage": "准备素材与参数合规处理…", "name": title}, ensure_ascii=False))
        if feature == "digital":
            kc = _load_decrypted_creds("kling")
            image_ref = await asyncio.to_thread(_image_ref_for_kling, opts.get("image_url"))
            audio_url = (opts.get("audio_url") or "").strip()
            if not audio_url and (opts.get("text") or "").strip():
                update_task(tid, progress=5, result=json.dumps({"stage": "正在合成语音配音…", "name": title}, ensure_ascii=False))
                tts_res = await asyncio.to_thread(_tts_to_store, opts["text"].strip(), _load_decrypted_creds("tts"), project_id)
                audio_url = tts_res["url"]

            au = audio_url
            if au.startswith("http://") or au.startswith("https://"):
                audio_ref = au
            else:
                lp = cc.media_local_path(au, cfg.ASSET_DIR)
                comp_path, converted = await asyncio.to_thread(cc.ensure_audio_compliant, lp, INPUT_DIR)
                audio_ref = await asyncio.to_thread(cc.file_to_b64, comp_path)

            update_task(tid, progress=8, result=json.dumps({"stage": "正在提交可灵数字人任务…", "name": title}, ensure_ascii=False))
            up_tid = await asyncio.to_thread(cc.kling_submit_avatar, opts, image_ref, audio_ref, kc)

            # 轮询
            t0 = time.time()
            last_result_note = "云端排队生成中…"
            while True:
                if _is_cancelled(tid):
                    update_task(tid, status="cancelled", error="用户手动停止")
                    return
                await asyncio.sleep(6)
                try:
                    pr = await asyncio.to_thread(cc.kling_poll, "avatar", up_tid, kc)
                except Exception as pe:
                    if time.time() - t0 > 120 and "401" not in str(pe):
                        raise
                    continue
                elapsed = time.time() - t0
                if pr["status"] in ("submitted", "processing"):
                    est = min(90, int(10 + elapsed / 150.0 * 80))
                    last_result_note = f"可灵云端生成中（已耗时 {int(elapsed)} 秒）…"
                    update_task(tid, progress=est, result=json.dumps({"stage": last_result_note, "upstream_task_id": up_tid}, ensure_ascii=False))
                    continue
                if pr["status"] == "failed":
                    raise RuntimeError(pr["error"] or "可灵数字人生成失败")
                break

            vurl = pr.get("video_url")
            if not vurl:
                raise RuntimeError("任务成功但未返回视频地址")
            update_task(tid, progress=93, result=json.dumps({"stage": "正在下载成片并归档到本地与素材库…"}, ensure_ascii=False))
            os.makedirs(os.path.join(OUT_ROOT, "digital"), exist_ok=True)
            rel = f"creator_outputs/digital/{tid}.mp4"
            dest = os.path.join(cfg.ASSET_DIR, rel)
            await asyncio.to_thread(_download_file, vurl, dest)
            info = cc.probe_media(dest)
            aid = add_asset(project_id, "video", title[:50], rel, prompt=opts.get("prompt") or "",
                            meta={"feature": "digital", "task_id": tid, "duration": info.get("duration") or pr.get("duration"), "source": "kling_avatar"})
            res = {
                "feature": "digital", "name": title, "url": "/media/" + rel, "asset_id": aid,
                "duration": info.get("duration") or pr.get("duration"), "size": os.path.getsize(dest),
                "credits": pr.get("credits"), "mode": opts.get("mode") or "std",
            }
            update_task(tid, status="done", progress=100, result=json.dumps(res, ensure_ascii=False))
            LOG.info("数字人任务 %s 完成 -> %s", tid, rel)
            return

        if feature == "motion":
            kc = _load_decrypted_creds("kling")
            image_ref = await asyncio.to_thread(_image_ref_for_kling, opts.get("image_url"))
            orient = opts.get("character_orientation") if opts.get("character_orientation") in ("image", "video") else "image"
            max_sec = 10 if orient == "image" else 30
            vu = str(opts.get("video_url") or "").strip()
            if vu.startswith("http://") or vu.startswith("https://"):
                video_public = vu
            else:
                lp = cc.media_local_path(vu, cfg.ASSET_DIR)
                comp_path, truncated, real_dur = await asyncio.to_thread(cc.ensure_video_compliant, lp, INPUT_DIR, max_sec)
                # 裁剪产物统一落入 INPUT_DIR 以便签名外链或 OSS 上传
                final_in = comp_path
                if os.path.dirname(os.path.realpath(comp_path)) != os.path.realpath(INPUT_DIR):
                    final_in = os.path.join(INPUT_DIR, os.path.basename(comp_path))
                    shutil.move(comp_path, final_in)
                    temp_files.append(final_in)
                elif truncated:
                    temp_files.append(comp_path)
                video_public, cleanup_cb = await asyncio.to_thread(_public_video_url_for_kling, final_in, opts, _load_raw_cfg())

            update_task(tid, progress=8, result=json.dumps({"stage": "正在提交可灵动作模仿任务…", "name": title}, ensure_ascii=False))
            up_tid = await asyncio.to_thread(cc.kling_submit_motion, opts, image_ref, video_public, kc)
            t0 = time.time()
            while True:
                if _is_cancelled(tid):
                    update_task(tid, status="cancelled", error="用户手动停止")
                    return
                await asyncio.sleep(6)
                try:
                    pr = await asyncio.to_thread(cc.kling_poll, "motion", up_tid, kc)
                except Exception as pe:
                    if time.time() - t0 > 120 and "401" not in str(pe):
                        raise
                    continue
                elapsed = time.time() - t0
                if pr["status"] in ("submitted", "processing"):
                    est = min(90, int(10 + elapsed / 180.0 * 80))
                    update_task(tid, progress=est, result=json.dumps({"stage": f"可灵云端动作生成中（已耗时 {int(elapsed)} 秒）…", "upstream_task_id": up_tid}, ensure_ascii=False))
                    continue
                if pr["status"] == "failed":
                    raise RuntimeError(pr["error"] or "可灵动作模仿生成失败")
                break

            vurl = pr.get("video_url")
            if not vurl:
                raise RuntimeError("任务成功但未返回视频地址")
            update_task(tid, progress=93, result=json.dumps({"stage": "正在下载动作视频并归档…"}, ensure_ascii=False))
            os.makedirs(os.path.join(OUT_ROOT, "motion"), exist_ok=True)
            rel = f"creator_outputs/motion/{tid}.mp4"
            dest = os.path.join(cfg.ASSET_DIR, rel)
            await asyncio.to_thread(_download_file, vurl, dest)
            info = cc.probe_media(dest)
            aid = add_asset(project_id, "video", title[:50], rel, prompt=opts.get("prompt") or "",
                            meta={"feature": "motion", "task_id": tid, "duration": info.get("duration") or pr.get("duration"), "source": "kling_motion"})
            res = {
                "feature": "motion", "name": title, "url": "/media/" + rel, "asset_id": aid,
                "duration": info.get("duration") or pr.get("duration"), "size": os.path.getsize(dest),
                "credits": pr.get("credits"), "mode": opts.get("mode") or "std",
            }
            update_task(tid, status="done", progress=100, result=json.dumps(res, ensure_ascii=False))
            LOG.info("动作模仿任务 %s 完成 -> %s", tid, rel)
            return

        if feature == "3d":
            tc = _load_decrypted_creds("tripo")
            mode = opts.get("mode") or "text"
            input_map = None
            if mode == "image":
                input_map = cc.media_local_path(opts.get("image_url"), cfg.ASSET_DIR) if not str(opts.get("image_url")).startswith("http") else opts.get("image_url")
            elif mode == "multiview":
                views = opts.get("views") or {}
                input_map = {}
                for k in ("front", "left", "back", "right"):
                    v = views.get(k)
                    if v:
                        input_map[k] = cc.media_local_path(v, cfg.ASSET_DIR) if not str(v).startswith("http") else v

            est_cr, est_cny = cc.estimate_tripo_credits(opts)
            update_task(tid, progress=4, result=json.dumps({"stage": f"正在上传素材并提交 Tripo 任务（预计 {est_cr:.0f} 积分）…", "name": title}, ensure_ascii=False))
            up_tid = await asyncio.to_thread(cc.tripo_submit, mode, opts, input_map, tc)

            t0 = time.time()
            while True:
                if _is_cancelled(tid):
                    update_task(tid, status="cancelled", error="用户手动停止")
                    return
                await asyncio.sleep(4)
                try:
                    pr = await asyncio.to_thread(cc.tripo_poll, up_tid, tc)
                except Exception as pe:
                    if time.time() - t0 > 120 and "401" not in str(pe):
                        raise
                    continue
                st = pr["status"]
                if st in ("queued", "running", "unknown"):
                    up_prog = pr.get("progress") or 0
                    mapped = max(6, min(90, int(up_prog * 0.9))) if st == "running" else min(12, 6 + int((time.time() - t0) / 30))
                    update_task(tid, progress=mapped, result=json.dumps({"stage": ("排队等待中…" if st == "queued" else f"3D 建模与纹理生成中（{up_prog}%）"), "upstream_task_id": up_tid, "est_credits": est_cr}, ensure_ascii=False))
                    continue
                if st != "success":
                    raise RuntimeError(pr["error"] or f"Tripo 任务状态异常：{st}")
                break

            murl = pr.get("model_url")
            if not murl:
                raise RuntimeError("Tripo 任务完成但未返回模型下载地址（模型在云端仅保留 7 天）")
            update_task(tid, progress=93, result=json.dumps({"stage": "正在下载 GLB 模型与渲染封面到本地…"}, ensure_ascii=False))
            ext = os.path.splitext(os.path.basename(murl.split("?")[0]))[1].lower()
            if ext not in (".glb", ".gltf", ".fbx", ".obj", ".stl"):
                ext = ".glb"
            mrel = f"models3d/{tid}{ext}"
            mdest = os.path.join(cfg.ASSET_DIR, mrel)
            await asyncio.to_thread(_download_file, murl, mdest, 600.0)

            cover_rel = ""
            if pr.get("preview_url"):
                try:
                    pext = os.path.splitext(os.path.basename(pr["preview_url"].split("?")[0]))[1].lower()
                    if pext not in (".png", ".jpg", ".jpeg", ".webp"):
                        pext = ".png"
                    cover_rel = f"models3d/{tid}_cover{pext}"
                    await asyncio.to_thread(_download_file, pr["preview_url"], os.path.join(cfg.ASSET_DIR, cover_rel), 120.0)
                    add_asset(project_id, "image", (title + " 渲染预览")[:50], cover_rel, prompt=opts.get("prompt") or "",
                              meta={"feature": "model3d_cover", "task_id": tid, "source": "tripo"})
                except Exception as ce:
                    LOG.warning("3D 封面下载失败（不影响模型）: %s", ce)
                    cover_rel = ""

            res = {
                "feature": "3d", "name": title, "url": "/media/" + mrel, "model_url": "/media/" + mrel,
                "cover_url": ("/media/" + cover_rel) if cover_rel else "",
                "size": os.path.getsize(mdest), "credits": pr.get("credits"), "cost_cny": pr.get("cost_cny"),
                "model": opts.get("model"), "mode": mode, "prompt": opts.get("prompt") or "",
            }
            update_task(tid, status="done", progress=100, result=json.dumps(res, ensure_ascii=False))
            LOG.info("3D 任务 %s 完成 -> %s (消耗 %s 积分)", tid, mrel, pr.get("credits"))
            return
    except Exception as e:
        msg = str(e) or e.__class__.__name__
        LOG.warning("创作任务 %s (%s) 失败: %s", tid, feature, msg)
        update_task(tid, status="failed", error=msg[:600])
    finally:
        if cleanup_cb:
            try:
                await asyncio.to_thread(cleanup_cb)
            except Exception:
                pass
        for p in temp_files:
            try:
                if os.path.isfile(p) and os.path.basename(p).startswith(("vid_", "aud_", "img_prep_")):
                    os.remove(p)
            except Exception:
                pass


def _download_file(url, dest, timeout=300.0):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with httpx.stream("GET", url, timeout=timeout, follow_redirects=True) as r:
        if r.status_code >= 400:
            raise RuntimeError(f"下载生成产物失败 (HTTP {r.status_code})")
        tmp = dest + ".part"
        with open(tmp, "wb") as f:
            for chunk in r.iter_bytes(chunk_size=1024 * 256):
                f.write(chunk)
    os.replace(tmp, dest)


# ---------------- 历史作品库 ----------------
def _fmt_task_row(r):
    feat = TTYPE_TO_FEATURE.get(r.get("type"), r.get("type"))
    try:
        res = json.loads(r.get("result") or "{}")
    except Exception:
        res = {}
    if not isinstance(res, dict):
        res = {}
    title = res.get("name")
    if not title:
        try:
            title = (json.loads(r.get("payload") or "{}") or {}).get("name")
        except Exception:
            title = None
    return {
        "id": r.get("id"), "feature": feat, "type": r.get("type"), "title": title or (feat + " 作品"),
        "status": r.get("status"), "progress": r.get("progress") or 0, "error": r.get("error") or "",
        "created_at": r.get("created_at"), "updated_at": r.get("updated_at"), "result": res,
        "stage": (res.get("stage") or ""),
    }


@router.get("/api/creator/history")
def creator_history(feature: str = "digital", limit: int = 40):
    ttype = FEATURE_TO_TTYPE.get(feature, feature)
    rows = db.query("SELECT * FROM tasks WHERE type=? ORDER BY created_at DESC LIMIT ?", (ttype, max(1, min(200, int(limit)))))
    return {"items": [_fmt_task_row(r) for r in (rows or [])]}


@router.delete("/api/creator/history/{tid}")
def delete_creator_item(tid: str):
    r = db.one("SELECT * FROM tasks WHERE id=?", (tid,))
    if not r or r.get("type") not in TTYPE_TO_FEATURE:
        raise HTTPException(404, "记录不存在")
    if r.get("status") in ("pending", "running"):
        raise HTTPException(400, "任务正在进行中，请先点击停止再删除")
    try:
        res = json.loads(r.get("result") or "{}") or {}
        for key in ("model_url", "cover_url", "url"):
            u = res.get(key) or ""
            if u.startswith("/media/creator_outputs/") or u.startswith("/media/models3d/"):
                fp = cc.media_local_path(u, cfg.ASSET_DIR)
                if os.path.isfile(fp):
                    os.remove(fp)
    except Exception:
        pass
    db.execute("DELETE FROM tasks WHERE id=?", (tid,))
    return {"ok": True}
