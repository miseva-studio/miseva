"""MV 工作室路由（专业版）：波形分析 / 卡点分段 / MV 分镜 / 首帧与视频生成 / 一键全流程 / 精确混音成片。"""
import asyncio

from fastapi import APIRouter, HTTPException, Request

from .. import db, mv, mv_studio
from ..common import create_task

router = APIRouter()


async def _json_body(req: Request):
    try:
        b = await req.json()
    except Exception:
        b = {}
    return b if isinstance(b, dict) else {}


@router.post("/api/mv/analyze")
async def mv_analyze(req: Request):
    b = await _json_body(req)
    asset_id = str(b.get("asset_id") or "").strip()
    if not asset_id:
        raise HTTPException(400, "请选择音频素材")
    try:
        # 默认返回智能能量卡点 + 真实波形；传 legacy=true 可退回原版静音分段
        if b.get("legacy"):
            return mv.analyze_audio(asset_id)
        return mv_studio.analyze_music(asset_id, target_len=float(b.get("target_len") or 12.0), mode=str(b.get("mode") or "smart"))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, "音频分析失败：" + str(e)[:200])


@router.get("/api/mv/audios")
def mv_audios():
    return {"ok": True, "items": mv_studio.list_audio_assets()}


@router.get("/api/mv/waveform")
def mv_waveform(asset_id: str = ""):
    if not asset_id:
        raise HTTPException(400, "缺少 asset_id")
    try:
        return mv_studio.waveform_data(asset_id)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, "波形分析失败：" + str(e)[:200])


@router.post("/api/mv/projects")
async def mv_create(req: Request):
    b = await _json_body(req)
    try:
        return mv.create_mv(str(b.get("project_id") or ""), b)
    except HTTPException:
        raise
    except Exception as e:
        msg = str(e)
        if isinstance(e, Exception) and "音频素材" in msg or "音频时长" in msg:
            raise HTTPException(400, msg[:220])
        raise HTTPException(400, "创建 MV 段落失败：" + msg[:220])


@router.get("/api/mv/projects/{pid}")
def mv_get(pid: str):
    try:
        return mv.mv_status(pid)
    except Exception as e:
        raise HTTPException(404, str(e)[:160])


@router.post("/api/mv/prompt")
async def mv_prompt(req: Request):
    b = await _json_body(req)
    pid = str(b.get("project_id") or "").strip()
    if not pid:
        raise HTTPException(400, "缺少 project_id")
    shot_ids = b.get("shot_ids") if isinstance(b.get("shot_ids"), list) and b.get("shot_ids") else None
    try:
        return await mv.generate_prompts(pid, str(b.get("script_id") or ""), shot_ids=shot_ids, direction=str(b.get("direction") or ""))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, "生成 MV 提示词失败：" + str(e)[:220])


@router.post("/api/mv/meta")
async def mv_meta_save(req: Request):
    b = await _json_body(req)
    pid = str(b.get("project_id") or "").strip()
    if not pid:
        raise HTTPException(400, "缺少 project_id")
    meta = mv_studio.save_meta(pid, b)
    return {"ok": True, "meta": {k: meta.get(k) for k in mv_studio.META_KEYS}}


@router.post("/api/mv/shot/update")
async def mv_shot_update(req: Request):
    b = await _json_body(req)
    try:
        return mv_studio.update_shot(b)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(400, "保存段落失败：" + str(e)[:200])


@router.post("/api/mv/shot/refine")
async def mv_shot_refine(req: Request):
    b = await _json_body(req)
    sid = str(b.get("shot_id") or "").strip()
    if not sid:
        raise HTTPException(400, "缺少 shot_id")
    return await mv_studio.refine_shot(sid, str(b.get("instruction") or ""))


def _spawn_job(pid, kind, body, coro_factory):
    if not pid:
        raise HTTPException(400, "缺少 project_id")
    tid = create_task(pid, kind, {"mv_job": kind, "summary": body.get("out_mode") or body.get("mode") or ""})
    asyncio.get_running_loop().create_task(coro_factory(tid, pid, body))
    return {"ok": True, "task_id": tid}


@router.post("/api/mv/frames")
async def mv_frames(req: Request):
    b = await _json_body(req)
    pid = str(b.get("project_id") or "").strip()
    return _spawn_job(pid, "mv_frames", b, mv_studio.frames_job)


@router.post("/api/mv/videos")
async def mv_videos(req: Request):
    b = await _json_body(req)
    pid = str(b.get("project_id") or "").strip()
    return _spawn_job(pid, "mv_videos", b, mv_studio.videos_job)


@router.post("/api/mv/pipeline")
async def mv_pipeline(req: Request):
    b = await _json_body(req)
    pid = str(b.get("project_id") or "").strip()
    return _spawn_job(pid, "mv_pipeline", b, mv_studio.pipeline_job)


@router.post("/api/mv/render")
async def mv_render(req: Request):
    b = await _json_body(req)
    pid = str(b.get("project_id") or "").strip()
    return _spawn_job(pid, "mv_render", b, mv_studio.render_job)


@router.post("/api/mv/cancel")
async def mv_cancel(req: Request):
    b = await _json_body(req)
    tid = str(b.get("task_id") or "").strip()
    if tid:
        db.execute("UPDATE tasks SET status='cancelled', updated_at=? WHERE id=? AND status IN ('pending','running')", (db.now(), tid))
    return {"ok": True}
