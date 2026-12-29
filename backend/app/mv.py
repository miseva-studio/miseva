"""MV（整曲音乐视频）工作室后端：音频分析分段 → 在当前项目里落成普通 MV 段落 → 批量生成镜头提示词。

不另起炉灶：MV 段落就是项目里的普通镜头段（同一个 project / script / shots），
每段自动挂上整曲音频到资产卡 aud[0]；直接进导演台、短剧工作室、后期工作台、交付中心与剪辑导出。
"""
import json
import math
import os
import re
import subprocess
import time

from . import config as cfg, db

FFMPEG = "/usr/bin/ffmpeg"
FFPROBE = "/usr/bin/ffprobe"


def _audio(asset_id):
    a = db.one("SELECT id, name, path, project_id FROM assets WHERE id=?", (asset_id,))
    if not a or not str(a.get("path") or "").strip():
        raise RuntimeError("音频素材不存在或没有文件")
    p = os.path.join(cfg.ASSET_DIR, a["path"])
    if not os.path.isfile(p):
        p2 = str(a["path"])
        if os.path.isabs(p2) and os.path.isfile(p2):
            p = p2
        else:
            raise RuntimeError("音频文件不在本机")
    return p, a


def probe_duration(path):
    try:
        pr = subprocess.run([FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
                            capture_output=True, text=True, timeout=40)
        return round(float((pr.stdout or "0").strip() or 0), 3)
    except Exception:
        return 0.0


def analyze_audio(asset_id):
    """分析音频时长与自然切点（静音段端点），过长/过碎时按 ~18s 回退等分。"""
    path, a = _audio(asset_id)
    dur = probe_duration(path)
    if dur <= 1.0:
        raise RuntimeError("音频时长无效，无法分析")
    pts = []
    method = "even"
    try:
        pr = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-i", path, "-af", "silencedetect=noise=-32dB:d=0.35", "-f", "null", "-"],
                            capture_output=True, text=True, timeout=420)
        log = pr.stderr or ""
        pts = sorted(set(round(float(m.group(1)), 2) for m in re.finditer(r"silence_end:\s*([\d.]+)", log)
                           if 6 < float(m.group(1)) < dur - 6))
    except Exception:
        pts = []
    segs = []
    if len(pts) >= 2:
        b = [0.0] + pts + [dur]
        merged = []
        for i in range(len(b) - 1):
            s, e = b[i], b[i + 1]
            if merged and (e - merged[-1][0]) < 8:
                merged[-1] = (merged[-1][0], e)
            else:
                merged.append((s, e))
        segs2 = []
        for s, e in merged:
            if e - s > 36:
                k = int(math.ceil((e - s) / 24.0))
                step = (e - s) / k
                for j in range(k):
                    segs2.append((s + j * step, s + (j + 1) * step))
            else:
                segs2.append((s, e))
        segs = segs2
        method = "silence"
    if len(segs) < 2 or len(segs) > 24:
        k = max(1, int(math.ceil(dur / 18.0)))
        step = dur / k
        segs = [(i * step, (i + 1) * step) for i in range(k)]
        method = "even"
    out = [{"idx": i, "start": round(s, 2), "end": round(e, 2), "duration": round(max(1.0, e - s), 2)}
           for i, (s, e) in enumerate(segs, start=1)]
    return {"ok": True, "asset_id": asset_id, "name": a.get("name") or "", "duration": round(dur, 2),
            "segments": out, "count": len(out), "method": method}


def _fmt_t(sec):
    sec = max(0.0, float(sec or 0))
    return "%02d:%05.2f" % (int(sec // 60), sec % 60)


def create_mv(pid, body):
    """在当前项目（或新建项目）里创建 MV 分段：新 script + 每段一个 shots 行，自动挂上整曲音频。

    升级点：支持智能音乐能量卡点 / 前端自定义波形切点、结构标签、首帧 I2V 默认工作流、画幅与通道参数持久化。
    """
    from . import mv_studio
    body = body if isinstance(body, dict) else {}
    pid = str(body.get("project_id") or pid or "").strip()
    asset_id = str(body.get("asset_id") or "").strip()
    if not asset_id:
        raise RuntimeError("请先选择一首音频素材")
    path, a = _audio(asset_id)
    dur = probe_duration(path)
    if dur <= 1.0:
        raise RuntimeError("音频时长无效")

    target_len = float(body.get("target_len") or 12.0)
    seg_mode = str(body.get("mode") or "smart").strip()
    raw_segs = body.get("segments") if isinstance(body.get("segments"), list) and body.get("segments") else None
    if not raw_segs:
        raw_segs = mv_studio.analyze_music(asset_id, target_len=target_len, mode=seg_mode)["segments"]

    clean = []
    for s in raw_segs[:60]:
        try:
            st = max(0.0, float(s.get("start") or 0))
            en = min(dur, max(st + 0.8, float(s.get("end") or 0)))
        except Exception:
            continue
        if en - st < 0.6:
            continue
        clean.append({
            "idx": 0, "start": round(st, 2), "end": round(en, 2), "duration": round(en - st, 2),
            "role": str(s.get("role") or "")[:40], "mood": str(s.get("mood") or "")[:30],
            "energy": float(s.get("energy") or 0), "zh": str(s.get("zh") or "")[:200],
        })
    if not clean:
        raise RuntimeError("没有有效的音乐段落")
    for i, s in enumerate(clean, start=1):
        s["idx"] = i

    out_mode = str(body.get("out_mode") or "first_frame")
    endpoint = str(body.get("endpoint") or "local")
    wf = str(body.get("workflowId") or ("pika-h3-flex-t2v" if out_mode == "t2v" else "cinecore-v24"))
    ratio = str(body.get("ratio") or "16:9")
    if ratio not in ("16:9", "9:16"):
        ratio = "16:9"
    gen_seconds = int(body.get("gen_seconds") or 10)

    now = db.now()
    name = str(body.get("name") or body.get("title") or (a.get("name") or "MV") + " · MV").strip()[:60]
    concept = str(body.get("concept") or "").strip()[:600]
    style = str(body.get("style") or "").strip()[:200]
    proj = db.one("SELECT * FROM projects WHERE id=?", (pid,)) if pid else None
    if not proj:
        pid = db.uid()
        db.execute("INSERT INTO projects(id,name,description,cover,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                   (pid, name, "MV · 整曲音乐视频", "", now, now))
    sid = db.uid()
    stitle = "MV · " + (concept[:16] if concept else (a.get("name") or "整曲")[:16])
    db.execute("INSERT INTO scripts(id,project_id,title,content,created_at,updated_at) VALUES(?,?,?,?,?,?)", (sid, pid, stitle, "", now, now))
    slots = {"img": [""] * 9, "aud": [asset_id, "", ""], "vid": ["", "", ""]}
    out_shots = []
    for s in clean:
        shid = db.uid()
        role_txt = s["role"] or ("段落 %02d" % s["idx"])
        params = {
            "mv": True, "mvStart": s["start"], "mvEnd": s["end"],
            "workflow": wf, "workflowId": wf, "endpoint": endpoint, "ratio": ratio, "gen_seconds": gen_seconds,
            "mvRole": role_txt, "mvMood": s["mood"], "mvEnergy": s["energy"], "mvZh": s["zh"],
        }
        desc = ("MV 第 %02d 段 · %s–%s · %s；%s" % (s["idx"], _fmt_t(s["start"]), _fmt_t(s["end"]),
                ("主题：" + concept) if concept else "整曲音乐视频", ("风格：" + style) if style else "电影感")).strip("；")
        sh_title = "%02d · %s" % (s["idx"], role_txt)
        db.execute("INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,duration,description,status,params,slots,prompt,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   (shid, pid, sid, "", s["idx"], sh_title, str(s["duration"]), desc, "idle",
                    json.dumps(params, ensure_ascii=False), json.dumps(slots, ensure_ascii=False), str(s.get("prompt") or "")[:4000], now))
        out_shots.append({"id": shid, "idx": s["idx"], "title": sh_title, "duration": s["duration"]})

    meta = {
        "asset_id": asset_id, "audio_name": a.get("name") or "", "duration": round(dur, 2),
        "segments": clean, "style": style, "concept": concept, "title": name, "script_id": sid,
        "bible": str(body.get("bible") or "")[:1000], "lyrics": str(body.get("lyrics") or "")[:8000],
        "ratio": ratio, "endpoint": endpoint, "workflowId": wf, "out_mode": out_mode,
        "gen_seconds": gen_seconds, "ref_asset_id": str(body.get("ref_asset_id") or ""),
        "ref_desc": str(body.get("ref_desc") or "")[:300],
        "img_mode": str(body.get("img_mode") or ""), "img_local_model": str(body.get("img_local_model") or ""),
        "img_provider_id": str(body.get("img_provider_id") or ""), "img_model": str(body.get("img_model") or ""),
        "denoise": float(body.get("denoise") or 0.72), "use_ref_image": bool(body.get("use_ref_image", True)),
        "target_len": target_len, "mode": seg_mode,
        "at": int(time.time() * 1000),
    }
    db.set_setting("mv_" + pid, meta)
    return {"ok": True, "project_id": pid, "script_id": sid, "count": len(out_shots), "shots": out_shots,
            "segments": clean, "audio": {"asset_id": asset_id, "name": a.get("name") or "", "duration": round(dur, 2)}}


def mv_status(pid):
    from . import mv_studio
    return mv_studio.mv_status(pid)


async def generate_prompts(pid, script_id="", shot_ids=None, direction=""):
    """为 MV 段落生成带全局视觉圣经与上下文联动的中英文分镜（支持整曲或指定段落重生成）。"""
    from . import mv_studio
    return await mv_studio.generate_prompts(pid, script_id=script_id, shot_ids=shot_ids, extra_direction=direction)
