"""MV 工作室专业版服务层（独立增强模块）。

设计原则：
- 不新建任何数据库表、不改既有表结构：MV 配置扩展存 settings 的 mv_{pid} JSON，段落扩展字段存 shots.params JSON；
- 段落即项目 shots 行，首帧图资产 id 写入 slots.img[0]，与导演台 takes_generate 的 _image_refs 完全对齐；
- 所有阻塞性 ffmpeg / 子进程操作放在线程执行（协程内统一 asyncio.to_thread），绝不阻塞事件循环；
- 成片采用精确混音对齐：逐段视频循环/裁切到 mvEnd-mvStart 精确时长，音轨直接切原曲 [mvStart, mvEnd] 区间铺底。
"""
import asyncio
import base64
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import time
from array import array

from fastapi import HTTPException

from . import db, llm
from .config import ASSET_DIR

FFMPEG = "/usr/bin/ffmpeg"
FFPROBE = "/usr/bin/ffprobe"
from .common import add_asset

SR = 8000  # 波形与能量包络分析采样率
_WAVE_CACHE = {}
_WAVE_CACHE_ORDER = []


class _Req:
    """调用 takes_generate 的内部 Request 替身。"""

    def __init__(self, body):
        self._body = body or {}

    async def json(self):
        return self._body


def _rel_url(path_or_rel):
    """把 assets.path（相对 ASSET_DIR）或 take.file/url（绝对或相对）转成可访问的 /media/... URL。"""
    p = str(path_or_rel or "").strip()
    if not p:
        return ""
    if p.startswith("http://") or p.startswith("https://") or p.startswith("data:"):
        return p
    if p.startswith("/media/"):
        return p
    if os.path.isabs(p):
        try:
            rel = os.path.relpath(p, ASSET_DIR)
            if not rel.startswith(".."):
                return "/media/" + rel.replace(os.sep, "/")
        except Exception:
            pass
        return p
    return "/media/" + p.lstrip("/")


def _local_file(path_or_rel):
    """把 url / file / 相对 path 转回服务器本地绝对文件路径。"""
    p = str(path_or_rel or "").strip()
    if not p:
        return ""
    if p.startswith("file://"):
        p = p[7:]
    if p.startswith("/media/"):
        return os.path.join(ASSET_DIR, p[len("/media/"):])
    if os.path.isabs(p):
        return p
    return os.path.join(ASSET_DIR, p)


def _probe(path):
    try:
        out = subprocess.run(
            [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
            capture_output=True, text=True, timeout=20,
        )
        return float((out.stdout or "").strip() or 0)
    except Exception:
        return 0.0


def _audio_row(asset_id):
    row = db.one("SELECT * FROM assets WHERE id=?", (asset_id,)) if asset_id else None
    if not row or not row.get("path"):
        raise HTTPException(404, "音频素材不存在或路径为空")
    full = os.path.join(ASSET_DIR, row["path"])
    if not os.path.isfile(full):
        raise HTTPException(400, "音频文件已丢失：" + (row.get("name") or asset_id))
    return row, full


def list_audio_assets():
    """兼容历史上大小写不同的 kind（AUD / audio / MUSIC），统一返回可播放 URL 的音乐列表。"""
    rows = db.query("SELECT * FROM assets WHERE kind IN ('AUD','audio','MUSIC','music') AND path IS NOT NULL AND path != '' ORDER BY created_at DESC LIMIT 300") or []
    out, seen = [], set()
    for r in rows:
        p = r.get("path") or ""
        full = os.path.join(ASSET_DIR, p)
        if not os.path.isfile(full) or p in seen:
            continue
        seen.add(p)
        out.append({"id": r["id"], "name": r.get("name") or os.path.basename(p), "path": p, "url": "/media/" + p, "duration": _probe(full)})
    return out


def _decode_pcm(path):
    proc = subprocess.run(
        [FFMPEG, "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
        capture_output=True, timeout=120,
    )
    raw = proc.stdout or b""
    if len(raw) < 2:
        raise HTTPException(400, "音频解码失败或内容为空")
    if len(raw) % 2:
        raw = raw[:-1]
    arr = array("h")
    arr.frombytes(raw)
    return arr


def _compute_wave(path, buckets=720):
    key = (path, buckets)
    if key in _WAVE_CACHE:
        return _WAVE_CACHE[key]
    arr = _decode_pcm(path)
    n = len(arr)
    if n == 0:
        raise HTTPException(400, "音频时长为 0")
    dur = n / float(SR)
    buckets = max(64, min(2400, int(buckets)))
    step = n / float(buckets)
    peaks, rms_list = [], []
    max_peak = 1e-6
    for i in range(buckets):
        a = int(i * step)
        b = max(a + 1, int((i + 1) * step))
        b = min(n, b)
        seg = arr[a:b]
        if not seg:
            peaks.append(0.0)
            rms_list.append(0.0)
            continue
        pk = max(max(seg), -min(seg)) / 32768.0
        sq = 0.0
        # 抽样计算 RMS，长歌也能毫秒级完成
        stride = max(1, len(seg) // 160)
        sample = seg[::stride]
        for v in sample:
            sq += (v / 32768.0) ** 2
        rm = math.sqrt(sq / max(1, len(sample)))
        peaks.append(pk)
        rms_list.append(rm)
        if pk > max_peak:
            max_peak = pk
    # 95 分位归一让视觉波形饱满而不过曝
    srt = sorted(peaks)
    p95 = srt[int(len(srt) * 0.95)] or max_peak
    norm = max(0.08, min(max_peak, p95 * 1.25))
    peaks = [round(min(1.0, x / norm), 4) for x in peaks]
    mx_rm = max(rms_list) or 1.0
    rms_norm = [round(x / mx_rm, 4) for x in rms_list]
    result = {"peaks": peaks, "energy": rms_norm, "duration": round(dur, 3), "buckets": buckets}
    if len(_WAVE_CACHE_ORDER) >= 12:
        old = _WAVE_CACHE_ORDER.pop(0)
        _WAVE_CACHE.pop(old, None)
    _WAVE_CACHE[key] = result
    _WAVE_CACHE_ORDER.append(key)
    return result


def waveform_data(asset_id):
    row, full = _audio_row(asset_id)
    w = _compute_wave(full, 800)
    return {"ok": True, "asset_id": asset_id, "name": row.get("name"), "duration": w["duration"], "peaks": w["peaks"]}


def _smooth(vals, win=7):
    n = len(vals)
    if n <= win or win <= 1:
        return list(vals)
    half = win // 2
    out = []
    for i in range(n):
        seg = vals[max(0, i - half):min(n, i + half + 1)]
        out.append(sum(seg) / len(seg))
    return out


def _guess_role(idx, count, energy):
    if idx == 0:
        return "前奏开场" if energy < 0.5 else "高能开场"
    if idx == count - 1:
        return "尾奏余韵" if energy < 0.55 else "终章定格"
    if energy >= 0.68:
        return "副歌高潮"
    if energy < 0.36:
        return "情绪铺垫"
    return "主歌推进"


def _segments_from_cuts(cuts, duration):
    cuts = sorted(set(round(max(0.0, min(duration, float(c))), 2) for c in cuts if c is not None))
    pts = [0.0] + [c for c in cuts if 1.5 < c < duration - 1.5] + [round(duration, 2)]
    segs = []
    for i in range(len(pts) - 1):
        st, en = pts[i], pts[i + 1]
        if en - st >= 1.0:
            segs.append({"idx": len(segs) + 1, "start": st, "end": en, "duration": round(en - st, 2)})
    return segs


def analyze_music(asset_id, target_len=12.0, mode="smart"):
    """返回歌曲真实波形、能量曲线与智能卡点分段（smart=能量谷值卡点 / silence=静音切点 / even=均分）。"""
    row, full = _audio_row(asset_id)
    w = _compute_wave(full, 800)
    duration = float(w["duration"] or _probe(full))
    target_len = max(3.0, min(40.0, float(target_len or 12.0)))
    mode = (mode or "smart").strip().lower()
    method = mode

    if mode == "silence":
        from . import mv
        base = mv.analyze_audio(asset_id)
        segs = base["segments"]
        method = "silence"
    elif mode == "even":
        n = max(1, int(round(duration / target_len)))
        step = duration / n
        segs = _segments_from_cuts([i * step for i in range(1, n)], duration)
    else:
        # smart：理论切点 ±28% 窗口内寻找平滑能量局部低谷（乐句呼吸点），避免重拍硬切与过碎段落
        energy = _smooth(w["energy"], 9)
        buckets = len(energy)
        dt = duration / max(1, buckets)
        n_seg = max(1, int(round(duration / target_len)))
        ideal = duration / n_seg
        cuts = []
        for k in range(1, n_seg):
            t = k * ideal
            lo = t - ideal * 0.28
            hi = t + ideal * 0.28
            prev_min = (cuts[-1] + max(3.5, ideal * 0.5)) if cuts else 2.0
            lo = max(lo, prev_min)
            hi = min(hi, duration - 3.5)
            if hi <= lo:
                if lo < duration - 2.5:
                    cuts.append(round(lo, 2))
                continue
            best_t, best_v = None, None
            bi = max(0, int(lo / dt))
            bj = min(buckets - 1, int(hi / dt))
            for b in range(bi, bj + 1):
                # 邻域极小值优先，否则窗口全局最小
                v = energy[b]
                if best_v is None or v < best_v:
                    best_v, best_t = v, b * dt
            if best_t is not None and best_t - (cuts[-1] if cuts else 0) >= 2.5 and duration - best_t >= 3.0:
                cuts.append(round(best_t, 2))
        segs = _segments_from_cuts(cuts, duration)
        method = "smart-energy-valley"

    # 附加段落能量与启发式角色
    energy = w["energy"]
    buckets = len(energy)
    for i, s in enumerate(segs):
        b0 = int((s["start"] / duration) * buckets) if duration else 0
        b1 = max(b0 + 1, int((s["end"] / duration) * buckets)) if duration else 1
        vals = energy[max(0, b0):min(buckets, b1)] or [0.5]
        e = round(sum(vals) / len(vals), 3)
        s["energy"] = e
        s["role"] = _guess_role(i, len(segs), e)
        s["mood"] = ""
        s["zh"] = ""
    return {
        "ok": True,
        "asset_id": asset_id,
        "name": row.get("name"),
        "url": "/media/" + row["path"],
        "duration": round(duration, 3),
        "segments": segs,
        "count": len(segs),
        "peaks": w["peaks"],
        "method": method,
        "target_len": target_len,
    }


# ---------------- 元数据与状态读取 ----------------

META_KEYS = (
    "bible", "lyrics", "ratio", "endpoint", "workflowId", "gen_seconds", "ref_asset_id",
    "img_mode", "img_local_model", "img_provider_id", "img_model", "denoise", "use_ref_image",
    "concept", "style", "title", "audio_name", "duration", "target_len", "mode", "ref_desc",
)


def get_meta(pid):
    meta = db.get_setting("mv_" + str(pid), None)
    return meta if isinstance(meta, dict) else {}


def save_meta(pid, patch):
    meta = get_meta(pid)
    for k in META_KEYS:
        if k in patch and patch[k] is not None:
            meta[k] = patch[k]
    meta["updated_at"] = db.now()
    db.set_setting("mv_" + str(pid), meta)
    return meta


def _slots_of(row):
    s = row.get("slots")
    if isinstance(s, str):
        return db.jload(s, {}) or {}
    return s or {}


def _params_of(row):
    p = row.get("params")
    if isinstance(p, str):
        return db.jload(p, {}) or {}
    return p or {}


def _take_url(t):
    u = t.get("url") or ""
    if u and (u.startswith("/media/") or u.startswith("http")):
        return u
    if t.get("file"):
        return _rel_url(t["file"])
    return _rel_url(u)


def mv_status(pid):
    if not db.one("SELECT id FROM projects WHERE id=?", (pid,)):
        raise RuntimeError("项目不存在")
    st = get_meta(pid)
    if not st:
        return {"ok": True, "exists": False, "project_id": pid, "mv": {}, "script": None, "items": [], "shots": [], "count": 0,
                "style": "", "concept": "", "bible": "", "lyrics": "", "ratio": "16:9", "endpoint": "local", "workflowId": "cinecore-v24",
                "gen_seconds": 10, "last_render": None, "render_history": [], "audios": list_audio_assets()}
    script_id = st.get("script_id") or ""
    script = db.one("SELECT id, title, project_id, updated_at FROM scripts WHERE id=?", (script_id,)) if script_id else None
    rows = db.query("SELECT * FROM shots WHERE script_id=? ORDER BY idx, rowid", (script_id,)) or [] if script_id else []
    asset_cache = {}

    def asset_path(aid):
        if not aid:
            return ""
        if aid not in asset_cache:
            r = db.one("SELECT path FROM assets WHERE id=?", (aid,))
            asset_cache[aid] = (r.get("path") if r else "") or ""
        return asset_cache[aid]

    items = []
    frames_done = videos_done = adopted_count = running_cnt = 0
    script_ids = [r["id"] for r in rows]
    takes_map = {}
    if script_ids:
        trows = db.query(
            "SELECT id, shot_id, number, status, url, file, duration, chosen, starred, error, created_at FROM shot_takes "
            "WHERE shot_id IN (%s) ORDER BY number DESC" % ",".join("?" * len(script_ids)),
            tuple(script_ids),
        ) or []
        for t in trows:
            takes_map.setdefault(t["shot_id"], []).append(t)

    for i, r in enumerate(rows):
        p = _params_of(r)
        sl = _slots_of(r)
        img_arr = sl.get("img") or []
        img_aid = next((x for x in img_arr if x), "")
        ap = asset_path(img_aid)
        image_url = _rel_url(ap) if ap else ""
        if image_url:
            frames_done += 1
        tks = takes_map.get(r["id"], [])[:16]
        tlist = []
        for t in tks:
            tu = _take_url(t)
            st_t = t.get("status") or ""
            if st_t not in ("done", "failed") and (t.get("status") or "").lower() not in ("cancelled", "canceled"):
                if st_t != "done" and tu == "":
                    running_cnt += 0  # 精确统计见下方 status 判定
            tlist.append({
                "id": t["id"], "number": t.get("number"), "status": st_t, "url": tu,
                "chosen": t.get("chosen") or 0, "starred": t.get("starred") or 0,
                "duration": t.get("duration") or 0, "error": (t.get("error") or "")[:240],
            })
        done_tks = [t for t in tlist if t["status"] == "done" and t["url"]]
        chosen_tid = p.get("chosenTakeId") or ""
        chosen_t = next((t for t in done_tks if t["id"] == chosen_tid), None) \
            or next((t for t in done_tks if t["chosen"]), None) \
            or (done_tks[0] if done_tks else None)
        # 若已有选择或已完成视频则优先播放成片；否则若有在跑任务也可透传最新一条
        video_url = chosen_t["url"] if chosen_t else (tlist[0]["url"] if tlist and tlist[0]["url"] and p.get("mvPreviewVideo") else "")
        if chosen_t:
            videos_done += 1
            if chosen_t["chosen"] or (chosen_tid and chosen_t["id"] == chosen_tid):
                adopted_count += 1
        has_running = any(t["status"] not in ("done", "failed") and str(t["status"]).lower() not in ("cancelled", "canceled") and not t["url"] for t in tlist)
        start = float(p.get("mvStart") or 0)
        end = float(p.get("mvEnd") or (start + float(r.get("duration") or 0)))
        seg_info = {
            "id": r["id"], "idx": r.get("idx") or (i + 1), "title": r.get("title") or ("段落 %02d" % (i + 1)),
            "duration": round(end - start, 2) if end > start else r.get("duration"),
            "start": round(start, 2), "end": round(end, 2),
            "status": r.get("status") or "idle", "prompt": r.get("prompt") or "",
            "zh": p.get("mvZh") or "", "role": p.get("mvRole") or "", "mood": p.get("mvMood") or "",
            "energy": p.get("mvEnergy") or 0,
            "image_url": image_url, "img_asset_id": img_aid,
            "video_url": video_url, "has_done_video": bool(done_tks), "has_running_video": has_running,
            "takes": tlist, "chosen_take_id": chosen_t["id"] if chosen_t else "",
            "params": {k: p.get(k) for k in ("workflow", "workflowId", "endpoint", "ratio", "gen_seconds", "chosenTakeId")},
        }
        items.append(seg_info)

    audio_aid = st.get("asset_id") or ""
    audio_path = asset_path(audio_aid)
    audio_url = _rel_url(audio_path) if audio_path else ""
    # 各任务最近一次未完成的 MV 流水线/渲染任务
    active_jobs = db.query(
        "SELECT id, type, status, progress, result, created_at FROM tasks WHERE project_id=? AND type IN ('mv_pipeline','mv_videos','mv_render','mv_frames') AND status IN ('pending','running') ORDER BY created_at DESC LIMIT 10",
        (pid,),
    ) or []
    jobs = []
    for j in active_jobs:
        info = db.jload(j.get("result"), {}) or {}
        jobs.append({"id": j["id"], "type": j["type"], "status": j["status"], "progress": j.get("progress") or 0, "info": info})

    return {
        "ok": True,
        "exists": True,
        "mv": st,
        "script": script,
        "project_id": pid,
        "title": st.get("title") or "",
        "asset_id": audio_aid,
        "audio_name": st.get("audio_name") or "",
        "audio_url": audio_url,
        "duration": st.get("duration") or 0,
        "segments": st.get("segments") or [],
        "script_id": script_id,
        "style": st.get("style") or "",
        "concept": st.get("concept") or "",
        "bible": st.get("bible") or "",
        "lyrics": st.get("lyrics") or "",
        "ratio": st.get("ratio") or "16:9",
        "endpoint": st.get("endpoint") or "local",
        "workflowId": st.get("workflowId") or "cinecore-v24",
        "gen_seconds": st.get("gen_seconds") or 10,
        "ref_asset_id": st.get("ref_asset_id") or "",
        "ref_desc": st.get("ref_desc") or "",
        "ref_image_url": _rel_url(asset_path(st.get("ref_asset_id"))) if st.get("ref_asset_id") else "",
        "img_cfg": {k: st.get(k) for k in ("img_mode", "img_local_model", "img_provider_id", "img_model", "denoise", "use_ref_image")},
        "last_render": st.get("last_render") or None,
        "render_history": (st.get("render_history") or [])[:8],
        "items": items,
        "shots": items,
        "count": len(items),
        "progress": {
            "total": len(items), "frames": frames_done, "videos": videos_done,
            "adopted": adopted_count, "active_jobs": jobs,
        },
        "audios": list_audio_assets(),
    }


# ---------------- LLM 视觉圣经与分镜提示词 ----------------

def _extract_json(text):
    s = (text or "").strip()
    if not s:
        return None
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", s)
    if m:
        s = m.group(1).strip()
    # 直接尝试整体解析
    try:
        return json.loads(s)
    except Exception:
        pass
    # 提取第一个 { 到最后一个 }（容错首尾寒暄）
    a, b = s.find("{"), s.rfind("}")
    if 0 <= a < b:
        try:
            return json.loads(s[a:b + 1])
        except Exception:
            return None
    return None


async def _chat(system, user, max_tokens=6000, temperature=0.75):
    provider, model = llm.resolve_llm()
    if not provider or not model:
        raise HTTPException(400, "未配置可用的 LLM 文本接口，请先前往「接口与模型设置」配置文本模型")
    msg = await llm.chat_once_raw(provider, model, [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ], temperature=temperature, max_tokens=max_tokens)
    if isinstance(msg, dict):
        return str(msg.get("content") or "").strip()
    return str(msg or "").strip()


async def generate_prompts(pid, script_id="", shot_ids=None, extra_direction=""):
    st = get_meta(pid)
    if script_id:
        st["script_id"] = script_id
    script_id = st.get("script_id") or script_id
    if not script_id:
        raise HTTPException(400, "尚未生成 MV 段落")
    rows = db.query("SELECT * FROM shots WHERE script_id=? ORDER BY idx, rowid", (script_id,)) or []
    if not rows:
        raise HTTPException(400, "尚未生成 MV 段落")

    targets = set(shot_ids or [])
    target_rows = [r for r in rows if (not targets or r["id"] in targets)]
    if not target_rows:
        return {"ok": True, "updated": 0, "items": mv_status(pid)["items"]}

    bible_txt = st.get("bible") or ""
    # 若已有 bible 与段落，单段/部分重生成时只返回目标段 JSON 对象列表；全量则生成 bible + 所有段
    is_partial = bool(targets and len(target_rows) < len(rows))
    ctx_lines = []
    for r in rows:
        p = _params_of(r)
        st_s = float(p.get("mvStart") or 0)
        en_s = float(p.get("mvEnd") or (st_s + float(r.get("duration") or 0)))
        zh_now = p.get("mvZh") or ""
        role_now = p.get("mvRole") or ""
        if r["id"] in {t["id"] for t in target_rows} or not is_partial:
            ctx_lines.append("%d. [idx=%s] %.1f秒~%.1f秒（时长%.1f秒，音乐能量%.2f）%s：%s" % (
                r.get("idx") or 0, r.get("id"), st_s, en_s, en_s - st_s, float(p.get("mvEnergy") or 0),
                ("现有定位:" + role_now) if (is_partial and role_now) else "",
                ("现有构想:" + zh_now) if (is_partial and zh_now) else "（待全新构思）",
            ))
        else:
            ctx_lines.append("%d. [已确定保持不动] %.1f秒~%.1f秒 %s | 英文提示词摘要: %s" % (
                r.get("idx") or 0, st_s, en_s, role_now, (r.get("prompt") or "")[:160]
            ))

    ref_note = ""
    if st.get("ref_asset_id"):
        ref_note = "已绑定主角参考图用于首帧图生图锁形象：每段 prompt 仍需写明统一的角色外貌、发型与服装描述，强调面部特征一致，并在 prompt 末尾自然融入角色锚定描述（不要写 <Picture 1> 标签）。"
        if st.get("ref_desc"):
            ref_note += " 主角特征补充：" + st["ref_desc"]

    sys_msg = (
        "你是国际顶级的音乐 MV 导演与视觉总监。你只输出合法 JSON，不输出任何 Markdown 围栏之外的解释文字。"
        "每个 prompt 必须是纯英文、60~115 词、画面感极强的电影级描述，包含主体与动作细节、环境场景、光影色调、镜头景别与运动方式、情绪氛围。"
        "纯音乐 MV 视觉：不要写人物唱歌对口型或台词，不要写 <Picture 1> 等占位标签，不要写音频/音效字段。全片主角外貌发型服装描述必须严格统一。"
    )
    user_msg = (
        "请为这支歌曲 MV 创作统一视觉圣经与分镜画面。\n"
        "【歌曲信息】曲名：%s；总时长：%.1f 秒；音乐/主题风格：%s；整体概念：%s；画幅：%s\n"
        "【已有视觉圣经】%s\n"
        "【歌词文本（若有，请按意境与时间段情绪匹配）】%s\n"
        "【导演附加要求】%s\n"
        "%s\n"
        "【段落时间轴（%s）】\n%s\n\n"
        "输出 JSON 格式：\n"
        "{\n"
        '  "bible": "一段精炼的中文视觉圣经（80字内，明确主角形象、服装、主场景世界、核心色调与视觉母题）",\n'
        '  "segments": [\n'
        '    {"idx": 段落原idx数字, "role": "中文段落角色如 主歌一/预副歌/副歌/桥段/尾奏", "mood": "2~6字情绪标签", "zh": "50字以内生动中文画面构想，让不懂英文的创作者一眼看懂这段拍什么", "prompt": "English cinematic prompt..."}\n'
        "  ]\n"
        "}"
    ) % (
        st.get("audio_name") or st.get("title") or "Untitled", float(st.get("duration") or 0),
        st.get("style") or "电影感、情绪流行", st.get("concept") or "用视觉讲故事的叙事 MV",
        st.get("ratio") or "16:9",
        bible_txt or "（尚未建立，请本次创作并补全）",
        (st.get("lyrics") or "未提供，按音乐情绪弧线自由发挥")[:1800],
        extra_direction or "画面高级、有电影叙事感、避免单调站桩与重复构图，运镜丰富（推进/横移/环绕/特写/大远景交替），适合单镜头一个核心视觉动作。",
        ref_note,
        "本次只需重新生成被标记的段落，其余段落仅作上下文参考且不要出现在 segments 里" if is_partial else "本次需生成全部列出的段落",
        "\n".join(ctx_lines),
    )
    raw = await _chat(sys_msg, user_msg, max_tokens=max(4000, min(16000, 900 * len(target_rows) + 1200)), temperature=0.72)
    data = _extract_json(raw)
    if not data or not isinstance(data.get("segments"), list):
        raise HTTPException(502, "AI 返回的分镜格式解析失败，请点击重试（未覆盖原有提示词）")

    by_idx = {}
    for s in data["segments"]:
        if isinstance(s, dict) and isinstance(s.get("prompt"), str) and len(s["prompt"].strip()) >= 20:
            try:
                by_idx[int(s.get("idx"))] = s
            except Exception:
                pass

    updated = 0
    for r in target_rows:
        idx = int(r.get("idx") or 0)
        s = by_idx.get(idx)
        if not s:
            continue
        p = _params_of(r)
        prompt = s["prompt"].strip()
        # 统一角色/风格锚定：确保英文 prompt 不含占位标签
        prompt = re.sub(r"<(?:Picture|Image)\s+\d+>", "", prompt).strip()
        p["mvZh"] = str(s.get("zh") or p.get("mvZh") or "").strip()[:200]
        p["mvRole"] = str(s.get("role") or p.get("mvRole") or "").strip()[:40]
        p["mvMood"] = str(s.get("mood") or p.get("mvMood") or "").strip()[:30]
        title = (p["mvRole"] or "镜头").strip()
        db.execute(
            "UPDATE shots SET prompt=?, title=?, params=? WHERE id=?",
            (prompt, ("%02d · %s" % (idx, title)) if idx else title, json.dumps(p, ensure_ascii=False), r["id"]),
        )
        updated += 1

    if data.get("bible") and isinstance(data["bible"], str) and data["bible"].strip():
        save_meta(pid, {"bible": data["bible"].strip()})
    return {"ok": True, "updated": updated, "bible": get_meta(pid).get("bible", ""), "items": mv_status(pid)["items"]}


async def refine_shot(shot_id, instruction=""):
    r = db.one("SELECT * FROM shots WHERE id=?", (shot_id,))
    if not r:
        raise HTTPException(404, "段落不存在")
    p = _params_of(r)
    pid = r["project_id"]
    st = get_meta(pid)
    sys_msg = "你是电影级 MV 分镜导演。只输出合法 JSON：{\"zh\":\"50字内中文画面构想\",\"mood\":\"情绪标签\",\"prompt\":\"60~110词纯英文电影画面提示词\"}，不要输出任何其他文字，不要 <Picture> 标签。"
    user_msg = (
        "MV 视觉圣经：%s\n整体风格：%s | 概念：%s\n本段为第 %s 段（%.1f~%.1f秒）。\n"
        "当前中文构想：%s\n当前英文提示词：%s\n"
        "本次修改/重生成要求：%s\n请给出改进后的版本。"
    ) % (
        st.get("bible") or "统一主角与电影质感", st.get("style") or "", st.get("concept") or "",
        r.get("idx"), float(p.get("mvStart") or 0), float(p.get("mvEnd") or 0),
        p.get("mvZh") or "（无）", (r.get("prompt") or "")[:1200],
        instruction or "让画面更有电影视觉张力、更具动势与光影层次，保持与全片统一主角设定一致",
    )
    raw = await _chat(sys_msg, user_msg, max_tokens=2000, temperature=0.7)
    data = _extract_json(raw) or {}
    prompt = (data.get("prompt") or "").strip()
    if len(prompt) < 15:
        raise HTTPException(502, "AI 未返回有效提示词，请重试")
    p["mvZh"] = str(data.get("zh") or p.get("mvZh") or "")[:200]
    p["mvMood"] = str(data.get("mood") or p.get("mvMood") or "")[:30]
    db.execute("UPDATE shots SET prompt=?, params=? WHERE id=?", (re.sub(r"<(?:Picture|Image)\s+\d+>", "", prompt).strip(), json.dumps(p, ensure_ascii=False), shot_id))
    return {"ok": True, "prompt": prompt, "zh": p["mvZh"], "mood": p["mvMood"]}


# ---------------- 单段编辑 / 起始图绑定 ----------------

def update_shot(body):
    sid = body.get("shot_id") or body.get("id")
    r = db.one("SELECT * FROM shots WHERE id=?", (sid,)) if sid else None
    if not r:
        raise HTTPException(404, "段落不存在")
    p = _params_of(r)
    sl = _slots_of(r)

    start = float(body.get("start") if body.get("start") is not None else p.get("mvStart") or 0)
    end = float(body.get("end") if body.get("end") is not None else p.get("mvEnd") or (start + float(r.get("duration") or 10)))
    if end - start < 0.5:
        raise HTTPException(400, "段落结束时间必须大于开始时间（至少 0.5 秒）")
    p["mvStart"], p["mvEnd"] = round(start, 3), round(end, 3)
    dur = round(end - start, 2)

    if "prompt" in body and body["prompt"] is not None:
        prompt = str(body["prompt"]).strip()
    else:
        prompt = r.get("prompt") or ""
    if "zh" in body and body["zh"] is not None:
        p["mvZh"] = str(body["zh"]).strip()[:300]
    if "role" in body and body["role"] is not None:
        p["mvRole"] = str(body["role"]).strip()[:40]
    if "mood" in body and body["mood"] is not None:
        p["mvMood"] = str(body["mood"]).strip()[:40]
    for k, pk in (("workflowId", "workflowId"), ("workflowId", "workflow"), ("endpoint", "endpoint"), ("ratio", "ratio"), ("gen_seconds", "gen_seconds")):
        if pk in body and body[pk] is not None:
            p[pk] = body[pk]
    if "workflowId" in body and body["workflowId"]:
        p["workflow"] = body["workflowId"]

    img_asset_id = body.get("img_asset_id")
    if img_asset_id is not None:
        imgs = list(sl.get("img") or [""] * 9)
        while len(imgs) < 9:
            imgs.append("")
        imgs[0] = str(img_asset_id or "")
        sl["img"] = imgs
        db.execute("UPDATE shots SET slots=? WHERE id=?", (json.dumps(sl, ensure_ascii=False), sid))

    title = str(body.get("title") or r.get("title") or "")
    if p.get("mvRole"):
        title = "%02d · %s" % (int(r.get("idx") or 1), p["mvRole"])

    db.execute(
        "UPDATE shots SET prompt=?, title=?, duration=?, params=? WHERE id=?",
        (prompt, title, str(dur), json.dumps(p, ensure_ascii=False), sid),
    )

    # 同步 MV meta.segments 与时长，确保重新载入一致
    pid = r["project_id"]
    st = get_meta(pid)
    if st:
        segs = st.get("segments") or []
        for sg in segs:
            if abs(float(sg.get("start", -99)) - float(p.get("mvStartPrev", start))) < 0.05 or int(sg.get("idx") or -1) == int(r.get("idx") or -2):
                sg["start"], sg["end"], sg["duration"] = p["mvStart"], p["mvEnd"], dur
                if p.get("mvRole"):
                    sg["role"] = p["mvRole"]
                break
        st["segments"] = segs
        db.set_setting("mv_" + str(pid), st)
    return {"ok": True, "shot_id": sid}


# ---------------- 尾帧抽取（尾帧接龙模式） ----------------

def extract_last_frame_to_slot(prev_shot_id, target_shot_id):
    """取上一段已完成视频的最后一帧，生成图片资产并绑定到目标段 slots.img[0]。"""
    ptakes = db.query("SELECT * FROM shot_takes WHERE shot_id=? AND status='done' ORDER BY chosen DESC, number DESC", (prev_shot_id,)) or []
    src = ""
    for t in ptakes:
        fp = _local_file(t.get("file") or t.get("url"))
        if fp and os.path.isfile(fp):
            src = fp
            break
    if not src:
        return False
    trow = db.one("SELECT project_id FROM shots WHERE id=?", (target_shot_id,)) or {}
    pid = trow.get("project_id") or ""
    out_dir = os.path.join(ASSET_DIR, pid or "mv", "mv_tails")
    os.makedirs(out_dir, exist_ok=True)
    fname = "tail_%s_%d.jpg" % (target_shot_id[:8], int(time.time()))
    dest = os.path.join(out_dir, fname)
    proc = subprocess.run(
        [FFMPEG, "-y", "-v", "error", "-sseof", "-0.15", "-i", src, "-frames:v", "1", "-q:v", "2", dest],
        capture_output=True, timeout=45,
    )
    if proc.returncode != 0 or not os.path.isfile(dest):
        # 兜底：用第 0 帧或正数 seek
        subprocess.run([FFMPEG, "-y", "-v", "error", "-i", src, "-frames:v", "1", "-q:v", "2", dest], capture_output=True, timeout=45)
    if not os.path.isfile(dest):
        return False
    rel = os.path.relpath(dest, ASSET_DIR).replace(os.sep, "/")
    aid = add_asset(pid, "image", "尾帧接龙_" + fname, rel, prompt="MV 尾帧自动衔接", meta={"mv_tail": True})
    t = db.one("SELECT slots FROM shots WHERE id=?", (target_shot_id,))
    sl = _slots_of(t or {})
    imgs = list(sl.get("img") or [""] * 9)
    while len(imgs) < 9:
        imgs.append("")
    imgs[0] = aid
    sl["img"] = imgs
    db.execute("UPDATE shots SET slots=? WHERE id=?", (json.dumps(sl, ensure_ascii=False), target_shot_id))
    return True


# ---------------- 后台任务进度记录 ----------------

def _job_progress(tid, status=None, progress=None, info=None, error=None):
    cur = db.one("SELECT status, result FROM tasks WHERE id=?", (tid,)) or {}
    if cur.get("status") in ("cancelled", "canceled") and status not in ("cancelled", "canceled"):
        return False
    fields, vals = [], []
    if status:
        fields.append("status=?")
        vals.append(status)
    if progress is not None:
        fields.append("progress=?")
        vals.append(int(progress))
    if info is not None or error is not None:
        merged = db.jload(cur.get("result"), {}) or {}
        if isinstance(info, dict):
            merged.update(info)
        if error:
            merged["error"] = error
        fields.append("result=?")
        vals.append(json.dumps(merged, ensure_ascii=False))
    fields.append("updated_at=?")
    vals.append(db.now())
    vals.append(tid)
    db.execute("UPDATE tasks SET " + ", ".join(fields) + " WHERE id=?", tuple(vals))
    return True


def _shot_rows(pid, script_id="", shot_ids=None):
    st = get_meta(pid)
    sid = script_id or st.get("script_id") or ""
    rows = db.query("SELECT * FROM shots WHERE script_id=? ORDER BY idx, rowid", (sid,)) or [] if sid else []
    if shot_ids:
        wanted = set(shot_ids)
        rows = [r for r in rows if r["id"] in wanted]
    return st, rows


def _img_opts_from(meta, body, ratio):
    opts = {}
    mode = body.get("img_mode") or (body.get("img") or {}).get("mode") or meta.get("img_mode") or ""
    if mode in ("local", "api", "auto", ""):
        opts["mode"] = mode or "auto"
    ilm = body.get("img_local_model") or meta.get("img_local_model") or ""
    ipid = body.get("img_provider_id") or meta.get("img_provider_id") or ""
    imd = body.get("img_model") or meta.get("img_model") or ""
    if opts["mode"] == "local":
        opts["local_model"] = ilm or "qwen"
    elif opts["mode"] == "api" and (ipid or imd):
        opts["provider_id"] = ipid
        opts["model"] = imd
    elif ipid and imd:
        opts["provider_id"] = ipid
        opts["model"] = imd
    opts["aspect"] = ratio if ratio in ("16:9", "9:16") else "16:9"
    opts["denoise"] = float(body.get("denoise") or meta.get("denoise") or 0.72)
    return opts


def _ref_dataurl(ref_aid):
    if not ref_aid:
        return None
    r = db.one("SELECT path FROM assets WHERE id=?", (ref_aid,))
    if not r or not r.get("path"):
        return None
    fp = os.path.join(ASSET_DIR, r["path"])
    if not os.path.isfile(fp):
        return None
    ext = os.path.splitext(fp)[1].lower()
    mime = "image/jpeg" if ext in (".jpg", ".jpeg") else ("image/webp" if ext == ".webp" else "image/png")
    with open(fp, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    return "data:%s;base64,%s" % (mime, b64)


async def _gen_one_frame(row, meta, body, ratio):
    """为单段生成首帧图并绑定到 slots.img[0]，返回 (asset_id, image_url)。"""
    from .routers.images import _run_image_task
    from .common import create_task

    pid = row["project_id"]
    p = _params_of(row)
    prompt = (row.get("prompt") or "").strip()
    if not prompt:
        raise HTTPException(400, "第 %s 段还没有提示词，请先生成或填写分镜提示词" % (row.get("idx") or ""))
    style = meta.get("style") or ""
    bible = meta.get("bible") or ""
    img_prompt = prompt
    if bible:
        img_prompt = "Character & visual consistency anchor: %s\n\nScene: %s" % (bible[:300], prompt)
    if style:
        img_prompt += "\nVisual style: " + style[:160]
    img_prompt += ", cinematic film still, ultra detailed, dramatic lighting, masterful composition"

    opts = _img_opts_from(meta, body, ratio)
    use_ref = body.get("use_ref_image")
    if use_ref is None:
        use_ref = meta.get("use_ref_image", True)
    ref_aid = body.get("ref_asset_id") or meta.get("ref_asset_id") or ""
    ref_url = _ref_dataurl(ref_aid) if use_ref else None
    if ref_url:
        opts["images"] = [ref_url]
        if row.get("title") is not None:
            opts["denoise"] = float(body.get("denoise") or meta.get("denoise") or 0.72)

    sub_tid = create_task(pid, "image", {"mv_frame": True, "shot_id": row["id"], "prompt": img_prompt[:400]})
    await _run_image_task(sub_tid, pid, img_prompt, opts)
    sub = db.one("SELECT status, result FROM tasks WHERE id=?", (sub_tid,)) or {}
    res = db.jload(sub.get("result"), {}) or {}
    aid = res.get("asset_id")
    rel = res.get("path")
    if sub.get("status") != "done" or not aid:
        raise HTTPException(502, "首帧图生成失败：" + str(sub.get("error") or (res or {}).get("error") or "未返回图片"))
    sl = _slots_of(row)
    imgs = list(sl.get("img") or [""] * 9)
    while len(imgs) < 9:
        imgs.append("")
    imgs[0] = aid
    sl["img"] = imgs
    p["startImageAssetId"] = aid
    db.execute("UPDATE shots SET slots=?, params=? WHERE id=?", (json.dumps(sl, ensure_ascii=False), json.dumps(p, ensure_ascii=False), row["id"]))
    url = _rel_url(rel) if rel else ("/media/" + (asset_path_of(aid) or ""))
    return aid, url


def asset_path_of(aid):
    r = db.one("SELECT path FROM assets WHERE id=?", (aid,)) if aid else None
    return (r.get("path") if r else "") or ""


async def frames_job(tid, pid, body):
    try:
        _job_progress(tid, status="running", progress=2, info={"stage": "frames", "message": "准备生成首帧画面…", "done": 0, "failed": 0})
        meta = get_meta(pid)
        ratio = body.get("ratio") or meta.get("ratio") or "16:9"
        shot_ids = body.get("shot_ids") or None
        only_missing = bool(body.get("only_missing", True))
        st, rows = _shot_rows(pid, body.get("script_id") or "", shot_ids)
        if only_missing:
            rows = [r for r in rows if not (_slots_of(r).get("img") and any(_slots_of(r).get("img")))]
        total = len(rows)
        if not total:
            _job_progress(tid, status="done", progress=100, info={"stage": "frames", "done": 0, "failed": 0, "message": "所选段落均已有首帧图（如需重做请关闭「仅补缺失」）"})
            return
        done = failed = 0
        errors = []
        # 并发度限制为 2，避免压垮本地 GPU 或 API 限流
        sem = asyncio.Semaphore(2)

        async def worker(r):
            nonlocal done, failed
            if _is_cancelled(tid):
                return
            async with sem:
                _job_progress(tid, info={"stage": "frames", "message": "正在绘制首帧：%s" % (r.get("title") or r.get("idx"))})
                try:
                    await _gen_one_frame(r, meta, body, ratio)
                    done += 1
                except Exception as e:
                    failed += 1
                    errors.append("%s: %s" % (r.get("idx"), str(e)[:140]))
                prog = int(5 + 90 * (done + failed) / max(1, total))
                _job_progress(tid, progress=prog, info={"stage": "frames", "done": done, "failed": failed, "total": total})

        await asyncio.gather(*(worker(r) for r in rows))
        if _is_cancelled(tid):
            return
        final_st = "done" if done > 0 else "failed"
        _job_progress(tid, status=final_st, progress=100, info={
            "stage": "frames", "done": done, "failed": failed, "total": total,
            "errors": errors[:8], "message": "首帧生成完成：成功 %d，失败 %d" % (done, failed) if done else "首帧全部失败：" + (errors[0] if errors else "未知原因"),
        })
    except Exception as e:
        _job_progress(tid, status="failed", info={"message": "首帧任务异常：" + str(e)[:200]})


def _is_cancelled(tid):
    r = db.one("SELECT status FROM tasks WHERE id=?", (tid,)) or {}
    return r.get("status") in ("cancelled", "canceled")


async def submit_videos(pid, body):
    from .routers import director
    st, rows = _shot_rows(pid, body.get("script_id") or "", body.get("shot_ids") or None)
    endpoint = body.get("endpoint") or st.get("endpoint") or "local"
    default_wf = body.get("workflowId") or st.get("workflowId") or "cinecore-v24"
    ratio = body.get("ratio") or st.get("ratio") or "16:9"
    gen_sec = int(body.get("gen_seconds") or st.get("gen_seconds") or 10)
    gen_sec = max(3, min(30, gen_sec))
    force = bool(body.get("force", False))
    only_missing = bool(body.get("only_missing", True))
    submitted, skipped, errors = 0, 0, []

    # 尾帧接龙：若有上一段已完成视频且本段还没有首帧图，先自动接尾帧
    all_rows = db.query("SELECT * FROM shots WHERE script_id=? ORDER BY idx, rowid", (st.get("script_id") or "",)) or []
    pos_map = {r["id"]: idx for idx, r in enumerate(all_rows)}

    for r in rows:
        p = _params_of(r)
        prompt = (r.get("prompt") or "").strip()
        if not prompt:
            errors.append("第 %s 段缺少提示词" % (r.get("idx") or ""))
            skipped += 1
            continue
        if only_missing and not force:
            done_tk = db.one("SELECT id FROM shot_takes WHERE shot_id=? AND status='done' LIMIT 1", (r["id"],))
            run_tk = db.one("SELECT id FROM shot_takes WHERE shot_id=? AND status NOT IN ('done','failed') LIMIT 1", (r["id"],))
            if done_tk or run_tk:
                skipped += 1
                continue
        out_mode = body.get("out_mode") or (body.get("mode") if body.get("mode") in ("first_frame", "t2v", "tail_chain") else "") or "first_frame"
        if out_mode == "tail_chain" and pos_map.get(r["id"], 0) > 0:
            prev_r = all_rows[pos_map[r["id"]] - 1]
            has_img = any((_slots_of(r).get("img") or []))
            if not has_img:
                await asyncio.to_thread(extract_last_frame_to_slot, prev_r["id"], r["id"])
        wf = p.get("workflowId") or p.get("workflow") or default_wf
        # 纯文生模式不依赖图片，首帧 I2V 模式由 slots.img[0] 传入参考
        s_update = dict(p)
        s_update.update({"workflowId": wf, "workflow": wf, "endpoint": endpoint, "ratio": ratio})
        db.execute("UPDATE shots SET params=? WHERE id=?", (json.dumps(s_update, ensure_ascii=False), r["id"]))
        dur = int(round(min(30, max(3, float(gen_sec)))))
        req_body = {
            "count": 1, "endpoint": endpoint, "workflowId": wf, "prompt": prompt,
            "params": {"duration": dur, "ratio": ratio, "resolution": body.get("resolution") or "720p"},
        }
        if body.get("provider_id"):
            req_body["provider_id"] = body.get("provider_id")
        if body.get("model"):
            req_body["model"] = body.get("model")
        try:
            await director.takes_generate(r["id"], _Req(req_body))
            submitted += 1
        except HTTPException as e:
            errors.append("第 %s 段提交失败：%s" % (r.get("idx") or "", str(e.detail)[:120]))
            skipped += 1
        except Exception as e:
            errors.append("第 %s 段提交异常：%s" % (r.get("idx") or "", str(e)[:120]))
            skipped += 1
        await asyncio.sleep(0.25)
    return {"ok": True, "submitted": submitted, "skipped": skipped, "errors": errors[:12]}


async def videos_job(tid, pid, body):
    try:
        _job_progress(tid, status="running", progress=10, info={"stage": "videos", "message": "正在提交图生视频任务…"})
        res = await submit_videos(pid, body)
        ok = res["submitted"] > 0 or res["skipped"] > 0
        _job_progress(tid, status="done" if ok else "failed", progress=100, info={
            "stage": "videos", "submitted": res["submitted"], "skipped": res["skipped"], "errors": res["errors"],
            "message": "已提交 %d 段视频生成（跳过已完成/进行中 %d 段）" % (res["submitted"], res["skipped"]) if ok else ("视频提交失败：" + (res["errors"][0] if res["errors"] else "无可用段落")),
        })
    except Exception as e:
        _job_progress(tid, status="failed", info={"message": "批量视频任务异常：" + str(e)[:200]})


async def _wait_shots_videos(tid, shot_ids, timeout_min=90, progress_cb=None):
    """轮询目标 shot 的 take 完成情况。返回 (done_shot_ids, failed_shot_ids)。"""
    deadline = time.time() + max(1, int(timeout_min)) * 60
    wanted = list(shot_ids or [])
    done_ids, failed_ids = set(), set()
    while time.time() < deadline:
        if _is_cancelled(tid):
            return list(done_ids), list(failed_ids)
        still = []
        done_ids, failed_ids = set(), set()
        for sid in wanted:
            # 取该段在流水线启动后最新的 take；只要有 done take 且用户允许采用即可视为完成
            tk = db.one("SELECT id, status FROM shot_takes WHERE shot_id=? ORDER BY created_at DESC, number DESC LIMIT 1", (sid,))
            if not tk:
                still.append(sid)
                continue
            st = tk.get("status") or ""
            if st == "done":
                done_ids.add(sid)
            elif str(st).lower() in ("failed", "error", "cancelled", "canceled"):
                failed_ids.add(sid)
            else:
                still.append(sid)
        if progress_cb:
            progress_cb(len(done_ids), len(failed_ids), len(still))
        if not still:
            break
        await asyncio.sleep(8)
    return list(done_ids), list(failed_ids)


async def pipeline_job(tid, pid, body):
    """一键全流程：提示词(可选) → 首帧定画面 → 图生视频 → 自动精确混音合成成片。"""
    try:
        meta = get_meta(pid)
        out_mode = body.get("out_mode") or (body.get("mode") if body.get("mode") in ("first_frame", "t2v", "tail_chain") else "") or "first_frame"
        ratio = body.get("ratio") or meta.get("ratio") or "16:9"
        _job_progress(tid, status="running", progress=2, info={"stage": "prompt", "message": "检查分镜提示词…"})
        st, rows = _shot_rows(pid, body.get("script_id") or "", body.get("shot_ids") or None)
        if not rows:
            raise RuntimeError("没有可生成的 MV 分镜段落")
        shot_ids = [r["id"] for r in rows]

        # 1. 补齐缺失提示词（如果全空或用户勾选自动生成）
        missing_prompt = [r["id"] for r in rows if not (r.get("prompt") or "").strip()]
        if body.get("auto_prompt", True) and (missing_prompt or body.get("force_prompt")):
            _job_progress(tid, progress=5, info={"stage": "prompt", "message": "AI 正在设计整曲视觉圣经与分镜提示词…"})
            target_pids = missing_prompt if (missing_prompt and not body.get("force_prompt")) else shot_ids
            await generate_prompts(pid, script_id=st.get("script_id") or "", shot_ids=target_pids, extra_direction=body.get("direction") or "")

        # 2. 首帧定画面（t2v 纯文生模式跳过）
        if out_mode != "t2v":
            if out_mode == "tail_chain":
                # 尾帧接龙：第一段用首帧图（或参考图），后续段首帧随上段出片后抽取
                first_row = rows[0]
                has_first_img = any((_slots_of(first_row).get("img") or []))
                if not has_first_img or body.get("regen_first_frame"):
                    _job_progress(tid, progress=12, info={"stage": "frames", "message": "正在生成开场首帧图…"})
                    await _gen_one_frame(first_row, meta, body, ratio)
                # 串行逐段：出视频 -> 等本段完成 -> 抽尾帧给下一段
                done_cnt = 0
                for i, r in enumerate(rows):
                    if _is_cancelled(tid):
                        return
                    _job_progress(tid, progress=int(12 + 73 * i / max(1, len(rows))), info={"stage": "videos", "message": "尾帧接龙出片中 %d/%d：%s" % (i + 1, len(rows), r.get("title") or "")})
                    sb = dict(body)
                    sb["shot_ids"] = [r["id"]]
                    sb["only_missing"] = False if body.get("force") else True
                    sb["mode"] = "first_frame"
                    vr = await submit_videos(pid, sb)
                    if vr["submitted"] == 0 and vr["skipped"] == 0:
                        continue
                    done_set, _ = await _wait_shots_videos(tid, [r["id"]], timeout_min=body.get("timeout_min") or 90)
                    if done_set:
                        done_cnt += 1
                        if i + 1 < len(rows):
                            await asyncio.to_thread(extract_last_frame_to_slot, r["id"], rows[i + 1]["id"])
                _job_progress(tid, progress=85, info={"stage": "render", "message": "首帧与视频完成，准备混音合成…"})
            else:
                # first_frame：先生成所有缺失首帧图
                fbody = dict(body)
                fbody["shot_ids"] = shot_ids
                fbody["only_missing"] = not body.get("force_frames", False)
                st_tmp, frows = _shot_rows(pid, st.get("script_id") or "", shot_ids)
                todo_f = [r for r in frows if fbody["only_missing"] is False or not any((_slots_of(r).get("img") or []))]
                if todo_f:
                    sem = asyncio.Semaphore(2)
                    fdone = [0]
                    ftotal = len(todo_f)

                    async def fwork(r):
                        async with sem:
                            if _is_cancelled(tid):
                                return
                            _job_progress(tid, info={"stage": "frames", "message": "首帧绘制中（%d/%d 已完成）…" % (fdone[0], ftotal)})
                            try:
                                await _gen_one_frame(r, meta, fbody, ratio)
                            except Exception as e:
                                fbody.setdefault("_errors", []).append(str(e)[:120])
                            fdone[0] += 1
                            _job_progress(tid, progress=int(10 + 30 * fdone[0] / max(1, ftotal)), info={"stage": "frames", "frames_done": fdone[0], "frames_total": ftotal})

                    await asyncio.gather(*(fwork(r) for r in todo_f))
                if _is_cancelled(tid):
                    return
                _job_progress(tid, progress=42, info={"stage": "videos", "message": "首帧已就绪，提交全部段落图生视频…"})
                vbody = dict(body)
                vbody["shot_ids"] = shot_ids
                vbody["only_missing"] = not body.get("force_videos", False)
                vr = await submit_videos(pid, vbody)
                _job_progress(tid, progress=45, info={"stage": "videos", "submitted": vr["submitted"], "skipped": vr["skipped"], "errors": vr["errors"]})

                def _pcb(d, f, rem):
                    pct = 45 + int(40 * (d + f) / max(1, len(shot_ids)))
                    _job_progress(tid, progress=pct, info={"stage": "videos", "videos_done": d, "videos_failed": f, "videos_waiting": rem, "message": "视频生成中：已完成 %d，排队/生成中 %d%s" % (d, rem, ("，失败 " + str(f)) if f else "")})

                await _wait_shots_videos(tid, shot_ids, timeout_min=body.get("timeout_min") or 90, progress_cb=_pcb)
        else:
            _job_progress(tid, progress=45, info={"stage": "videos", "message": "纯文生视频提交中…"})
            vbody = dict(body)
            vbody["shot_ids"] = shot_ids
            await submit_videos(pid, vbody)

            def _pcb2(d, f, rem):
                _job_progress(tid, progress=45 + int(40 * (d + f) / max(1, len(shot_ids))), info={"stage": "videos", "videos_done": d, "videos_failed": f, "message": "文生视频生成中：已完成 %d，等待 %d" % (d, rem)})

            await _wait_shots_videos(tid, shot_ids, timeout_min=body.get("timeout_min") or 90, progress_cb=_pcb2)

        if _is_cancelled(tid):
            return

        # 3. 自动精确混音合成（若用户未关闭 auto_render）
        if body.get("auto_render", True):
            _job_progress(tid, progress=88, info={"stage": "render", "message": "正在按音乐节拍点精确裁切并对齐原声混音…"})
            rbody = dict(body)
            rbody["shot_ids"] = shot_ids
            rbody["script_id"] = st.get("script_id") or ""
            rbody["allow_partial"] = True  # 个别段失败时先合成已完成段小样
            rres = await asyncio.to_thread(render_mv_sync, pid, rbody)
            _job_progress(tid, status="done", progress=100, info={
                "stage": "done", "render": rres, "url": rres["url"], "duration": rres["duration"],
                "message": "完整 MV 已合成出炉！时长 %.1f 秒" % rres.get("duration", 0),
            })
        else:
            _job_progress(tid, status="done", progress=100, info={"stage": "done", "message": "所选生成流程已完成"})
    except Exception as e:
        _job_progress(tid, status="failed", info={"stage": "error", "message": "一键全流程中断：" + str(e)[:200]})


async def render_job(tid, pid, body):
    try:
        _job_progress(tid, status="running", progress=10, info={"stage": "render", "message": "正在准备素材与音轨…"})

        def _cb(pct, msg):
            _job_progress(tid, progress=int(10 + pct * 0.85), info={"stage": "render", "message": msg})

        res = await asyncio.to_thread(_render_impl, pid, body, _cb)
        _job_progress(tid, status="done", progress=100, info={
            "stage": "done", "render": res, "url": res["url"], "duration": res["duration"],
            "message": "MV 成片已合成：%.1f 秒" % res.get("duration", 0),
        })
    except HTTPException as e:
        _job_progress(tid, status="failed", info={"stage": "error", "message": str(e.detail)})
    except Exception as e:
        _job_progress(tid, status="failed", info={"stage": "error", "message": "成片渲染失败：" + str(e)[:200]})


def render_mv_sync(pid, body):
    return _render_impl(pid, body, None)


def _pick_video_for_shot(sid, p, take_map):
    chosen_id = take_map.get(sid) or p.get("chosenTakeId") or ""
    rows = db.query("SELECT * FROM shot_takes WHERE shot_id=? ORDER BY number DESC", (sid,)) or []
    done_rows = []
    for t in rows:
        if (t.get("status") or "") != "done":
            continue
        fp = _local_file(t.get("file") or t.get("url"))
        if fp and os.path.isfile(fp):
            done_rows.append((t, fp))
    if chosen_id:
        for t, fp in done_rows:
            if t["id"] == chosen_id:
                return fp, t["id"]
    for t, fp in done_rows:
        if t.get("chosen"):
            return fp, t["id"]
    return done_rows[0] if done_rows else ("", "")


def _render_impl(pid, body, cb=None):
    meta = get_meta(pid)
    audio_aid = body.get("asset_id") or meta.get("asset_id") or ""
    arow, song_path = _audio_row(audio_aid)
    st, rows = _shot_rows(pid, body.get("script_id") or "", body.get("shot_ids") or None)
    if not rows:
        raise HTTPException(404, "没有可渲染的 MV 段落")

    ratio = body.get("ratio") or meta.get("ratio") or "16:9"
    W, H = (720, 1280) if ratio == "9:16" else (1280, 720)
    if str(body.get("quality") or "") == "1080p":
        W, H = (1080, 1920) if ratio == "9:16" else (1920, 1080)

    take_map = body.get("take_map") if isinstance(body.get("take_map"), dict) else {}
    allow_partial = bool(body.get("allow_partial", False))

    prepared = []
    missing = []
    for i, r in enumerate(rows):
        p = _params_of(r)
        start = float(p.get("mvStart") if p.get("mvStart") is not None else i * 10)
        end = float(p.get("mvEnd") if p.get("mvEnd") is not None else (start + float(r.get("duration") or 10)))
        dur = round(max(0.5, end - start), 3)
        fp, tid_used = _pick_video_for_shot(r["id"], p, take_map)
        if not fp:
            missing.append(r.get("idx") or (i + 1))
            continue
        prepared.append({"shot": r, "video": fp, "start": max(0.0, start), "end": max(0.5, end), "dur": dur})

    if missing and not allow_partial:
        raise HTTPException(400, "以下段落还没有可用成片视频：第 %s 段。可先出片或勾选「仅合成已完成片段小样」。" % "、".join(str(x) for x in missing[:12]))
    if not prepared:
        raise HTTPException(400, "尚无任何已完成且文件存在的视频片段，无法合成 MV。")

    tmpdir = tempfile.mkdtemp(prefix="mv_render_")
    try:
        out_dir = os.path.join(ASSET_DIR, pid, "mv_renders")
        os.makedirs(out_dir, exist_ok=True)
        ts = int(time.time())
        fname = "MV_%s_%s.mp4" % (time.strftime("%Y%m%d_%H%M", time.localtime()), str(pid)[:5])
        # 避免同一分钟内覆盖
        out_path = os.path.join(out_dir, "MV_%d_%s.mp4" % (ts, str(pid)[:5]))
        seg_files = []
        for idx, it in enumerate(prepared):
            seg_out = os.path.join(tmpdir, "seg_%03d.mp4" % idx)
            st_s, en_s, d = it["start"], it["end"], it["dur"]
            vfc = (
                "[0:v]fps=30,scale=%d:%d:force_original_aspect_ratio=decrease,"
                "pad=%d:%d:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,"
                "trim=duration=%.3f,setpts=PTS-STARTPTS[v];"
                "[1:a]atrim=start=%.3f:end=%.3f,asetpts=PTS-STARTPTS,aresample=48000,"
                "aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=%.3f[a]"
            ) % (W, H, W, H, d, st_s, en_s, d)
            cmd = [
                FFMPEG, "-y", "-v", "error",
                "-stream_loop", "-1", "-i", it["video"],
                "-i", song_path,
                "-filter_complex", vfc,
                "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-preset", "ultrafast", "-crf", "20",
                "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
                "-t", "%.3f" % d, "-video_track_timescale", "15360",
                seg_out,
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
            if proc.returncode != 0 or not os.path.isfile(seg_out):
                raise HTTPException(500, "第 %d 段视频处理失败：%s" % (idx + 1, (proc.stderr or "")[-260:]))
            seg_files.append(seg_out)
            if cb:
                cb(int(75 * (idx + 1) / max(1, len(prepared))), "正在精确对齐第 %d/%d 段画面与原曲时间码…" % (idx + 1, len(prepared)))

        total_dur = round(sum(x["dur"] for x in prepared), 3)
        fade_d = min(2.5, max(0.5, total_dur * 0.15))
        fade_st = max(0.0, total_dur - fade_d)

        list_txt = os.path.join(tmpdir, "concat.txt")
        with open(list_txt, "w", encoding="utf-8") as f:
            for sf in seg_files:
                f.write("file '%s'\n" % sf.replace("'", "'\\''"))

        # 二次编码统一时间基与片尾淡出 + faststart（网页在线流畅播放）
        if len(seg_files) == 1:
            concat_cmd = [
                FFMPEG, "-y", "-v", "error", "-i", seg_files[0],
                "-af", "afade=t=out:st=%.3f:d=%.3f" % (fade_st, fade_d),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", out_path,
            ]
        else:
            concat_cmd = [
                FFMPEG, "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list_txt,
                "-af", "afade=t=out:st=%.3f:d=%.3f" % (fade_st, fade_d),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", out_path,
            ]
        if cb:
            cb(85, "正在拼接片段并编码 H.264 高清成片…")
        proc = subprocess.run(concat_cmd, capture_output=True, text=True, timeout=900)
        if proc.returncode != 0 or not os.path.isfile(out_path):
            raise HTTPException(500, "MV 拼接编码失败：" + (proc.stderr or "")[-260:])

        real_dur = round(_probe(out_path), 2)
        rel = os.path.relpath(out_path, ASSET_DIR).replace(os.sep, "/")
        url = "/media/" + rel
        title_base = meta.get("title") or arow.get("name") or "歌曲 MV"
        pure_fname = "mv_final_%s.mp4" % time.strftime("%Y%m%d_%H%M%S", time.localtime(ts))
        nice_name = "%s_MV成片_%s" % (os.path.splitext(title_base)[0][:24], time.strftime("%H%M%S", time.localtime(ts)))
        if not os.path.exists(os.path.join(out_dir, pure_fname)):
            try:
                os.rename(out_path, os.path.join(out_dir, pure_fname))
                rel = os.path.relpath(os.path.join(out_dir, pure_fname), ASSET_DIR).replace(os.sep, "/")
                url = "/media/" + rel
            except Exception:
                pass
        aid = add_asset(pid, "video", nice_name, rel, prompt="MV 工作室精确混音合成", meta={"mv": True, "segments": len(prepared), "duration": real_dur})
        render_info = {
            "url": url, "path": rel, "asset_id": aid, "name": nice_name,
            "duration": real_dur, "expected_duration": total_dur, "count": len(prepared),
            "skipped_segments": missing, "ratio": ratio, "at": db.now(),
        }
        if meta:
            hist = meta.get("render_history") or []
            meta["last_render"] = render_info
            meta["render_history"] = [render_info] + [h for h in hist if h.get("url") != url]
            meta["render_history"] = meta["render_history"][:8]
            db.set_setting("mv_" + str(pid), meta)
        if cb:
            cb(100, "MV 成片渲染完成")
        return render_info
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
