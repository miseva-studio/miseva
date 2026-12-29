"""移动端聚合接口与鉴权媒体流接口（只读聚合 + Range 媒体代理）。"""
import mimetypes
import os
import re
import time
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse, StreamingResponse

from .. import config as cfg, db
from . import mobile_auth as ma
from . import system as sys_router
from . import director as director_router

router = APIRouter()

_REVIEW_STATES = ("pending", "accepted", "rework")
_GPU_CACHE = {"ts": 0.0, "data": None}


def _p(obj, default=None):
    try:
        v = db.jload(obj, default if default is not None else {})
    except Exception:
        v = default if default is not None else {}
    return v


def _shot_params(shot: dict) -> dict:
    v = _p(shot.get("params"), {})
    return v if isinstance(v, dict) else {}


def _review_state(params: dict) -> str:
    v = str((params or {}).get("review") or "pending")
    return v if v in _REVIEW_STATES else "pending"


def _chosen_map(project_id: str = ""):
    """shot_id -> 最新已采用 take（兼容 chosenTakeId）。"""
    sql = "SELECT * FROM shot_takes WHERE chosen=1"
    args = ()
    if project_id:
        sql += " AND project_id=?"
        args = (project_id,)
    sql += " ORDER BY updated_at DESC, number DESC"
    out = {}
    for r in db.query(sql, args) or []:
        sid = r.get("shot_id") or ""
        if sid and sid not in out:
            out[sid] = r
    return out


def _pending_review_shots(project_id: str = ""):
    """待审镜头（有已采用成片且 review=pending），按项目 / idx 排序。"""
    chosen = _chosen_map(project_id)
    sql = "SELECT * FROM shots"
    args = ()
    if project_id:
        sql += " WHERE project_id=?"
        args = (project_id,)
    sql += " ORDER BY project_id, idx, created_at"
    out = []
    for s in db.query(sql, args) or []:
        p = _shot_params(s)
        state = _review_state(p)
        if state != "pending":
            continue
        ch = chosen.get(s.get("id"))
        if not ch:
            continue
        out.append((s, p, state, ch))
    return out


def _day_start() -> int:
    lt = time.localtime()
    return int(time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1)))


@router.get("/api/mobile/app-update")
def mobile_app_update_get():
    """APP 在线更新配置（任意已登录设备可读）。"""
    return {"ok": True, **ma.mobile_app_update()}


@router.post("/api/mobile/app-update")
async def mobile_app_update_set(req: Request):
    """设置 APP 更新源地址 / 最低兼容版本（仅 owner，已在 mobile_auth 权限矩阵收紧）。"""
    b = await req.json()
    b = b if isinstance(b, dict) else {}
    cur = ma.mobile_app_update()
    manifest_url = str(b.get("manifest_url", cur.get("manifest_url") or "") or "").strip()
    if manifest_url and not (manifest_url.startswith("/") or re.match(r"^https://", manifest_url)):
        raise HTTPException(400, "更新源地址必须为 https 链接，或以 / 开头的站内路径（如 /media/mobile/version.json，自动跟随当前实例地址）")
    mv = str(b.get("min_app_version", cur.get("min_app_version") or "0.0.0") or "0.0.0").strip()
    if not re.match(r"^\d+(?:\.\d+){0,3}$", mv):
        raise HTTPException(400, "最低版本格式不正确，示例：1.0.0")
    ios_url = str(b.get("ios_url", cur.get("ios_url") or "") or "").strip()
    if ios_url and not re.match(r"^(?:https?://|itms-apps://)", ios_url):
        raise HTTPException(400, "iOS 更新地址格式不正确（需 http/https/itms-apps 链接）")
    db.set_setting("mobile_app_update", {"manifest_url": manifest_url, "min_app_version": mv, "ios_url": ios_url})
    return {"ok": True, **ma.mobile_app_update()}


@router.get("/api/mobile/bootstrap")
async def mobile_bootstrap(response: Response):
    response.headers["Cache-Control"] = "no-store"
    ensure = ma.ensure_tables
    ensure()
    st = {}
    try:
        st = await sys_router.system_status(Response())
    except Exception:
        st = {}
    now_t = time.time()
    gpu = st.get("gpu") or {}
    if _GPU_CACHE["data"] is not None and now_t - _GPU_CACHE["ts"] < 3.0:
        gpu = _GPU_CACHE["data"]
    else:
        _GPU_CACHE["data"] = gpu
        _GPU_CACHE["ts"] = now_t
    mem = st.get("mem") or {}
    disk = st.get("disk") or {}
    comfy_s = st.get("comfy") or {}
    queue = st.get("queue") or {}
    app_s = db.get_setting("app", {}) or {}
    paused = False
    try:
        from .. import dispatch as dispatch_mod
        paused = bool((dispatch_mod.snapshot() or {}).get("paused"))
    except Exception:
        paused = False

    def _n(sql, args=()):
        try:
            return int((db.one(sql, args) or {}).get("n") or 0)
        except Exception:
            return 0

    day0 = _day_start()
    tasks_summary = {
        "running": _n("SELECT COUNT(*) n FROM tasks WHERE status='running'"),
        "pending": _n("SELECT COUNT(*) n FROM tasks WHERE status='pending'"),
        "failed_recent": _n("SELECT COUNT(*) n FROM tasks WHERE status='failed' AND updated_at>=?", (int(now_t) - 86400,)),
        "done_today": _n("SELECT COUNT(*) n FROM tasks WHERE status='done' AND updated_at>=?", (day0,)),
    }
    try:
        review_pending = len(_pending_review_shots())
    except Exception:
        review_pending = 0

    projects = []
    try:
        rows = db.query("SELECT id, name, cover, description, updated_at, created_at FROM projects ORDER BY updated_at DESC, created_at DESC LIMIT 6") or []
        for r in rows:
            pid = r["id"]
            desc = str(r.get("description") or "")
            kind = "mv" if desc.strip().upper().startswith("MV") else "drama"
            adopted = _n("SELECT COUNT(DISTINCT shot_id) n FROM shot_takes WHERE project_id=? AND chosen=1", (pid,))
            projects.append({
                "id": pid,
                "name": r.get("name") or "",
                "cover": r.get("cover") or "",
                "kind": kind,
                "type": "MV" if kind == "mv" else "短剧",
                "description": desc[:120],
                "shot_count": _n("SELECT COUNT(*) n FROM shots WHERE project_id=?", (pid,)),
                "segment_count": _n("SELECT COUNT(*) n FROM script_segments WHERE project_id=?", (pid,)),
                "adopted_count": adopted,
                "updated_at": int(r.get("updated_at") or 0),
                "created_at": int(r.get("created_at") or 0),
            })
    except Exception:
        projects = []

    assets = []
    try:
        rows = db.query(
            "SELECT id, project_id, kind, name, path, meta, created_at FROM assets "
            "WHERE kind IN ('image','video','IMG','VID') AND COALESCE(path,'')!='' "
            "ORDER BY created_at DESC, rowid DESC LIMIT 60"
        ) or []
        for r in rows:
            # 资产表里 kind 可能是大写（角色/场景/道具卡），只取真正的图片 / 视频
            if str(r.get("kind") or "") not in ("image", "video", "IMG", "VID"):
                continue
            meta = _p(r.get("meta"), {})
            is_video = str(r.get("kind") or "").lower() in ("video", "vid") or str(r.get("path") or "").lower().endswith((".mp4", ".webm", ".mov"))
            assets.append({
                "id": r["id"],
                "project_id": r.get("project_id") or "",
                "kind": "video" if is_video else "image",
                "name": r.get("name") or "",
                "url": "/api/media/asset/%s" % r["id"],
                "width": int(meta.get("width") or 0) if isinstance(meta, dict) else 0,
                "height": int(meta.get("height") or 0) if isinstance(meta, dict) else 0,
                "created_at": int(r.get("created_at") or 0),
            })
            if len(assets) >= 12:
                break
    except Exception:
        assets = []

    return {
        "instance": {
            "name": app_s.get("name") or ma.instance_name(),
            "instance_id": ma.instance_id(),
            "version": app_s.get("version") or "",
        },
        "system": {
            "gpu_name": (gpu or {}).get("name") or "",
            "vram_used_mb": int((gpu or {}).get("used_mb") or (gpu or {}).get("vram_used_mb") or 0),
            "vram_total_mb": int((gpu or {}).get("total_mb") or (gpu or {}).get("vram_total_mb") or 0),
            "cpu_percent": float((st.get("cpu") or {}).get("percent") or 0),
            "mem_percent": float((mem or {}).get("percent") or 0),
            "disk_free_gb": float((disk or {}).get("free_gb") or 0),
            "no_gpu": bool(st.get("no_gpu")),
        },
        "comfy": {
            "online": bool(comfy_s.get("online")),
            "running": int(queue.get("running") or 0),
            "pending": int(queue.get("pending") or 0),
            "source": queue.get("source") or "",
        },
        "dispatch": {"paused": paused},
        "min_app_version": ma.min_app_version(),
        "app_update_url": (ma.mobile_app_update().get("manifest_url") or ""),
        "tasks_summary": tasks_summary,
        "review_pending": review_pending,
        "recent_projects": projects,
        "recent_assets": assets,
        "push_configured": False,
        "ts": int(now_t),
    }


@router.get("/api/mobile/project-summary/{pid}")
def mobile_project_summary(pid: str):
    p = db.one("SELECT id, name FROM projects WHERE id=?", (pid,))
    if not p:
        raise HTTPException(404, "项目不存在")
    scripts = db.query("SELECT id, content FROM scripts WHERE project_id=?", (pid,)) or []
    word_count = sum(len(re.sub(r"\s+", "", str(s.get("content") or ""))) for s in scripts)
    shots = db.query("SELECT id, params FROM shots WHERE project_id=?", (pid,)) or []
    chosen = _chosen_map(pid)
    adopted_shots = sum(1 for sid in chosen.keys() if any(s["id"] == sid for s in shots))
    try:
        pending = len(_pending_review_shots(pid))
    except Exception:
        pending = 0
    plan_out = {}
    try:
        from .. import plan_store
        first_sid = scripts[0]["id"] if scripts else ""
        eff = plan_store.effective(pid, first_sid) or {}
        if isinstance(eff, dict):
            keys = ("workType", "format", "aspect", "aspects", "videoModel", "promptModel", "styleNote",
                    "aesthetic", "action", "seam", "promptStyle", "language", "region")
            plan_out = {k: eff.get(k) for k in keys if k in eff}
            for k in ("styleNote", "aesthetic", "promptStyle", "promptBrief"):
                if isinstance(plan_out.get(k), str) and len(plan_out[k]) > 240:
                    plan_out[k] = plan_out[k][:240] + "…"
    except Exception:
        plan_out = {}
    return {
        "project_id": pid,
        "name": p.get("name") or "",
        "shot_count": len(shots),
        "segment_count": int((db.one("SELECT COUNT(*) n FROM script_segments WHERE project_id=?", (pid,)) or {}).get("n") or 0),
        "script_count": len(scripts),
        "word_count": word_count,
        "adopted_count": adopted_shots,
        "review_pending": pending,
        "plan": plan_out,
    }


@router.get("/api/mobile/review-queue")
def mobile_review_queue(project_id: str = "", limit: int = 50, offset: int = 0):
    try:
        limit = max(1, min(100, int(limit)))
    except Exception:
        limit = 50
    try:
        offset = max(0, int(offset))
    except Exception:
        offset = 0
    rows = _pending_review_shots(project_id)
    total = len(rows)
    out = []
    for s, p, state, ch in rows[offset:offset + limit]:
        dur = ch.get("duration") or 0
        try:
            dur = float(dur or 0)
        except Exception:
            dur = 0.0
        turl = ch.get("url") or ""
        if not turl and ch.get("file"):
            turl = "/media/" + str(ch.get("file")).lstrip("/")
        prompt = str(s.get("prompt") or s.get("description") or "")
        out.append({
            "id": s.get("id"),
            "project_id": s.get("project_id") or "",
            "script_id": s.get("script_id") or "",
            "segment_id": s.get("segment_id") or "",
            "shot_no": int(s.get("idx") or 0),
            "title": s.get("title") or "",
            "prompt_summary": prompt[:90],
            "thumb": "/api/media/shot-thumb/%s" % s.get("id"),
            "take_id": ch.get("id") or "",
            "take_number": int(ch.get("number") or 0),
            "take_duration": round(dur, 2),
            "take_url": turl,
            "review_state": state,
            "review_at": int(p.get("reviewAt") or 0),
        })
    return {"items": out, "total": total, "limit": limit, "offset": offset, "has_more": (offset + limit) < total}


# ---------------- 媒体流 ----------------
def _media_roots():
    """允许的媒体根目录白名单：数据目录下的上传 / 素材 / 生成产物目录与缩略图缓存（不含数据根目录，防读到密钥 / 数据库）。"""
    roots = []
    asset = Path(cfg.ASSET_DIR).resolve()
    if asset.is_dir():
        roots.append(asset)
    thumbs = (Path(cfg.DATA_DIR).resolve() / "thumbs")
    if thumbs.is_dir():
        roots.append(thumbs)
    return roots


def _resolve_media(raw) -> Path | None:
    """把库里记录的媒体路径（相对 ASSET_DIR / /media/xxx / 绝对路径）解析到允许的媒体根目录内。"""
    raw = str(raw or "").strip()
    if not raw or raw.startswith(("http://", "https://", "data:", "blob:")):
        return None
    cands = []
    if raw.startswith("/media/"):
        cands.append(os.path.join(cfg.ASSET_DIR, raw[len("/media/"):]))
    elif os.path.isabs(raw):
        cands.append(raw)
    else:
        cands.append(os.path.join(cfg.ASSET_DIR, raw))
        cands.append(os.path.join(cfg.DATA_DIR, raw))
    roots = _media_roots()
    for c in cands:
        try:
            p = Path(c).resolve()
        except Exception:
            continue
        if not p.is_file():
            continue
        for root in roots:
            try:
                p.relative_to(root)
                return p
            except ValueError:
                continue
    return None


@router.get("/api/media/asset/{aid}")
def media_asset(aid: str, request: Request):
    row = db.one("SELECT * FROM assets WHERE id=?", (aid,))
    if not row:
        raise HTTPException(404, "素材不存在")
    raw = row.get("path") or ""
    if not raw:
        meta = _p(row.get("meta"), {})
        for k in ("path", "file", "url"):
            if isinstance(meta, dict) and meta.get(k):
                raw = meta.get(k)
                break
    fp = _resolve_media(raw)
    if not fp:
        raise HTTPException(404, "素材文件不存在")
    mt = mimetypes.guess_type(str(fp))[0] or "application/octet-stream"
    return FileResponse(str(fp), media_type=mt, headers={"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=300"})


@router.get("/api/media/shot-thumb/{sid}")
def media_shot_thumb(sid: str, take_id: str = "", t: float = 0.0):
    shot = db.one("SELECT id FROM shots WHERE id=?", (sid,))
    if not shot:
        raise HTTPException(404, "镜头不存在")
    # 复用既有抽帧缓存实现（FileResponse / 404 / Cache-Control 语义一致）
    return director_router.shot_thumb(sid, "", take_id, t)


def _bad_rel(v: str) -> bool:
    v = str(v or "")
    if not v:
        return False
    if "\x00" in v or "\\" in v:
        return True
    if v.startswith("/") or re.match(r"^[A-Za-z]:", v):
        return True
    if ".." in v.split("/"):
        return True
    return False


@router.get("/api/media/comfy-view")
async def media_comfy_view(request: Request, filename: str = "", type: str = "output", subfolder: str = ""):
    """代理 ComfyUI /view（手机只连主站 6006）。透传 Range 与 206。"""
    if not filename or not filename.strip():
        raise HTTPException(400, "缺少 filename")
    fn = str(filename).strip()
    sub = str(subfolder or "").strip()
    if _bad_rel(fn) or _bad_rel(sub):
        raise HTTPException(400, "非法文件路径")
    sub = sub.rstrip("/")
    tp = str(type or "output").strip().lower()
    if tp not in ("output", "input", "temp"):
        tp = "output"
    base = cfg.COMFY_URL
    try:
        cs = db.get_setting("comfyui", {}) or {}
        if cs.get("url"):
            base = cs.get("url")
    except Exception:
        pass
    base = str(base or cfg.COMFY_URL).rstrip("/")
    headers = {}
    rng = request.headers.get("range")
    if rng:
        headers["Range"] = rng
    client = httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=8.0))
    try:
        up_req = client.build_request("GET", base + "/view", params={"filename": fn, "type": tp, "subfolder": sub}, headers=headers)
        up = await client.send(up_req, stream=True)
    except Exception:
        await client.aclose()
        raise HTTPException(502, "ComfyUI 暂不可达")
    if up.status_code >= 400:
        code = 404 if up.status_code == 404 else 502
        await up.aclose()
        await client.aclose()
        raise HTTPException(code, "媒体文件不存在")
    out_headers = {"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=300"}
    for k in ("content-length", "content-range", "content-type"):
        if k in up.headers:
            out_headers[k] = up.headers[k]

    async def _iter():
        try:
            async for chunk in up.aiter_raw():
                yield chunk
        finally:
            try:
                await up.aclose()
            except Exception:
                pass
            try:
                await client.aclose()
            except Exception:
                pass

    return StreamingResponse(_iter(), status_code=up.status_code, headers=out_headers,
                             media_type=up.headers.get("content-type") or "application/octet-stream")


@router.post("/api/mobile/push/register")
async def mobile_push_register(request: Request):
    dev = getattr(request.state, "device", None)
    if not dev:
        raise HTTPException(401, "需要设备令牌")
    try:
        b = await request.json()
    except Exception:
        b = {}
    b = b if isinstance(b, dict) else {}
    token = str(b.get("push_token") or "")[:400]
    channel = str(b.get("channel") or "")[:32]
    db.execute("UPDATE app_devices SET push_token=?, push_channel=? WHERE id=?", (token, channel, dev["id"]))
    return {"ok": True, "push_configured": False}
