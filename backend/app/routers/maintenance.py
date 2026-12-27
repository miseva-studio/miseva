"""运维路由：备份 / 升级回滚 / 存储清理 / 预算与费用 / ComfyUI 实时预览。"""
import os

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from .. import backup as bk, budget, config as cfg, db, space
from .. import comfy as comfy_mod

router = APIRouter()


# ---------------- 数据备份 ----------------
@router.get("/api/backup/settings")
def backup_settings():
    return bk.get_settings()


@router.post("/api/backup/settings")
async def backup_settings_set(req: Request):
    b = {}
    try:
        b = await req.json()
    except Exception:
        pass
    return bk.save_settings(b if isinstance(b, dict) else {})


@router.get("/api/backup/list")
def backup_list():
    return bk.list_backups()


@router.post("/api/backup/run")
async def backup_run(req: Request):
    b = {}
    try:
        b = await req.json()
    except Exception:
        pass
    b = b if isinstance(b, dict) else {}
    try:
        include_media = b.get("include_media")
        include_key = b.get("include_key")
        r = bk.run_backup(include_media=(bool(include_media) if include_media is not None else None),
                          include_key=(bool(include_key) if include_key is not None else None),
                          note=str(b.get("note") or ""))
        return r
    except Exception as e:
        raise HTTPException(500, "备份失败：" + str(e)[:200])


@router.get("/api/backup/download/{name}")
def backup_download(name: str):
    try:
        fp = bk._safe_pkg(name)
    except Exception as e:
        raise HTTPException(400, str(e)[:160])
    return FileResponse(fp, media_type="application/octet-stream", filename=os.path.basename(fp))


@router.post("/api/backup/restore")
async def backup_restore(req: Request):
    b = {}
    try:
        b = await req.json()
    except Exception:
        pass
    name = str((b or {}).get("name") or "").strip()
    if not name:
        raise HTTPException(400, "缺少备份包名称")
    try:
        return bk.restore_data_backup(name)
    except Exception as e:
        raise HTTPException(400, "恢复失败：" + str(e)[:200])


# ---------------- 升级回滚 ----------------
@router.get("/api/update/backups")
def update_backups():
    return {"items": bk.list_upgrade_backups()}


@router.post("/api/update/rollback")
async def update_rollback(req: Request):
    b = {}
    try:
        b = await req.json()
    except Exception:
        pass
    b = b if isinstance(b, dict) else {}
    try:
        return bk.rollback(id=str(b.get("id") or ""), apply=True, no_restart=bool(b.get("no_restart")))
    except Exception as e:
        raise HTTPException(400, "回滚失败：" + str(e)[:200])


# ---------------- 存储清理 ----------------
@router.get("/api/space/status")
def space_status():
    return space.status()


@router.get("/api/space/scan")
def space_scan():
    return space.scan()


@router.post("/api/space/clean")
async def space_clean(req: Request):
    b = {}
    try:
        b = await req.json()
    except Exception:
        pass
    b = b if isinstance(b, dict) else {}
    kinds = b.get("kinds") if isinstance(b.get("kinds"), list) else None
    items = b.get("items") if isinstance(b.get("items"), list) else None
    return space.clean(kinds=kinds, items=items)


# ---------------- 预算与费用 ----------------
@router.get("/api/budget/summary")
def budget_summary():
    return budget.summary()


@router.get("/api/budget/settings")
def budget_settings():
    return budget.get_settings()


@router.post("/api/budget/settings")
async def budget_settings_set(req: Request):
    b = {}
    try:
        b = await req.json()
    except Exception:
        pass
    return budget.save_settings(b if isinstance(b, dict) else {})


@router.get("/api/budget/ledger")
def budget_ledger(limit: int = 120):
    return {"items": budget.ledger(limit)}


@router.post("/api/budget/ledger/clear")
async def budget_ledger_clear(req: Request):
    b = {}
    try:
        b = await req.json()
    except Exception:
        pass
    b = b if isinstance(b, dict) else {}
    return budget.clear_ledger(b.get("before_ts"))


# ---------------- ComfyUI 实时预览（生成中 latent 预览 + 进度） ----------------
@router.get("/api/comfy/live")
def comfy_live():
    return comfy_mod.live_state()


@router.post("/api/comfy/free-memory")
async def comfy_free_memory():
    """请求 ComfyUI /free 释放已加载模型与缓存内存（不重启 ComfyUI）。"""
    cfg_s = db.get_setting("comfyui", {}) or {}
    url = (cfg_s.get("url") or cfg.COMFY_URL).rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(url + "/free", json={"unload_models": True, "free_memory": True})
        if r.status_code >= 400:
            raise HTTPException(502, "ComfyUI 返回 HTTP %d" % r.status_code)
        return {"ok": True}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, "释放失败：" + str(e)[:160])


# ---------------- 只读数据一致性巡检（孤儿引用统计） ----------------
def _cnt(sql):
    try:
        return int((db.one(sql) or {}).get("n") or 0)
    except Exception:
        return 0


@router.get("/api/maintenance/orphans")
def maintenance_orphans():
    etc = {
        "shots_bad_project": "SELECT COUNT(*) n FROM shots WHERE COALESCE(project_id,'')!='' AND project_id NOT IN (SELECT id FROM projects)",
        "shots_bad_script": "SELECT COUNT(*) n FROM shots WHERE COALESCE(script_id,'')!='' AND script_id NOT IN (SELECT id FROM scripts)",
        "takes_bad_shot": "SELECT COUNT(*) n FROM shot_takes WHERE shot_id NOT IN (SELECT id FROM shots)",
        "assets_bad_project": "SELECT COUNT(*) n FROM assets WHERE COALESCE(project_id,'')!='' AND project_id NOT IN (SELECT id FROM projects)",
        "canvases_bad_project": "SELECT COUNT(*) n FROM canvases WHERE COALESCE(project_id,'')!='' AND project_id NOT IN (SELECT id FROM projects)",
        "segments_bad_script": "SELECT COUNT(*) n FROM script_segments WHERE COALESCE(script_id,'')!='' AND script_id NOT IN (SELECT id FROM scripts)",
    }
    out = {k: _cnt(sql) for k, sql in etc.items()}
    out["ok"] = all(v == 0 for v in out.values())
    out["checkedAt"] = db.now()
    return out
