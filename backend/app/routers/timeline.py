"""分镜时间线画布后端：按画布层级读写项目分镜，与项目系统 / 四层画布互通。

- GET  /api/canvases/{cid}/timeline   读取画布范围对应的分镜、绑定素材、项目素材库、提示词模板
- PUT  /api/canvases/{cid}/timeline   显式同步（新增 / 更新 / 显式删除 / 分组内重排 / 时长 / 文案 / 绑定素材 / 转场 / 锁定 / 参考镜头）
- POST /api/canvases/{cid}/timeline/trash/{tid}/restore   从删除备份恢复镜头（含成片 takes / 关键帧 / 提示词版本）

数据完全落在既有表上（不新增表）：
- shots：idx / title / scene / shot_size / duration / description / dialogue / camera / prompt / slots / params
- params.tl 新增时间线专用信息：resolution / transition / locked / reference / template
- slots 沿用项目系统约定（img 9 槽 / aud 3 槽 / vid 3 槽），绑定素材即写入 slots，项目系统立即可见
- 同步更新项目四层画布里对应的分镜节点（nh_<shotId>）字段；新建镜头在目标 cv_seg 画布创建节点与连线
- 删除镜头：先完整备份 shots / shot_takes / shot_keyframes / shot_prompt_versions 到 canvas_snapshots（kind=trash），
  再执行删除，可在时间线快照弹窗的「删除备份」中恢复
- 时长不设业务区间（仅技术保护 0.1～3600s），常用 10～15s
"""
import hashlib
import json
import time

from fastapi import APIRouter, HTTPException, Request

from .. import assets_lib, db

router = APIRouter()

# 时长不设上限（仅技术性保护），默认 10s，常用 10～15s
DUR_MIN, DUR_MAX = 0.1, 3600.0
DUR_DEFAULT = 10.0
DUR_RECOMMENDED = (10, 15)
TRASH_KEEP = 30
TRANSITIONS = ("cut", "fade")
TRANSITION_LABEL = {"cut": "硬切", "fade": "淡入淡出"}

RESOLUTIONS = [
    {"id": "16:9", "label": "16:9 · 1920×1080", "width": 1920, "height": 1080},
    {"id": "9:16", "label": "9:16 · 1080×1920", "width": 1080, "height": 1920},
    {"id": "1:1", "label": "1:1 · 1080×1080", "width": 1080, "height": 1080},
    {"id": "4:3", "label": "4:3 · 1440×1080", "width": 1440, "height": 1080},
    {"id": "21:9", "label": "21:9 · 2560×1080", "width": 2560, "height": 1080},
]
RESOLUTION_IDS = {r["id"] for r in RESOLUTIONS}

PROMPT_TEMPLATES = [
    {"id": "tpl-push-in", "group": "运镜", "title": "缓慢推近", "desc": "由中景推向主体近景，情绪逐步集中",
     "text": "镜头缓慢推近，焦点落在主体面部，背景轻微虚化，情绪逐步收紧。"},
    {"id": "tpl-pull-out", "group": "运镜", "title": "缓慢拉远", "desc": "从主体拉出环境，交代空间关系",
     "text": "镜头缓慢拉远，从主体过渡到周围环境，交代人物与空间的关系。"},
    {"id": "tpl-orbit", "group": "运镜", "title": "环绕运镜", "desc": "围绕主体半圈移动，突出张力",
     "text": "镜头围绕主体缓慢环绕半圈，人物保持在画面中心，背景产生轻微视差。"},
    {"id": "tpl-follow", "group": "运镜", "title": "跟随移动", "desc": "跟在主体身后或侧前方移动",
     "text": "镜头稳定跟随主体移动，人物保持画面三分之一处，动作方向一致。"},
    {"id": "tpl-static", "group": "运镜", "title": "固定机位", "desc": "画面稳定，强调表演与构图",
     "text": "固定机位，不起伏不移动，依靠人物走位与表情推进节奏。"},
    {"id": "tpl-low-angle", "group": "构图", "title": "低角度仰拍", "desc": "增强主体气场与压迫感",
     "text": "低角度仰拍，主体位于画面上方，背景留出天空或建筑线条，增强气场。"},
    {"id": "tpl-over-shoulder", "group": "构图", "title": "过肩视角", "desc": "对话场景常用，交代双方关系",
     "text": "过肩视角，前景带入一方肩膀，焦点落在对面的说话人脸上。"},
    {"id": "tpl-closeup", "group": "构图", "title": "情绪特写", "desc": "放大微表情与眼神",
     "text": "面部特写，重点呈现眼神、呼吸与细微表情变化，背景虚化成色块。"},
    {"id": "tpl-empty", "group": "构图", "title": "环境空镜", "desc": "用于段落过渡与情绪留白",
     "text": "无人空镜，画面只保留环境细节与光影变化，用于节奏留白与转场承接。"},
    {"id": "tpl-rain-night", "group": "光影", "title": "雨夜霓虹", "desc": "湿润地面与冷暖色反光",
     "text": "雨夜城市，地面湿润反光，霓虹灯形成冷暖对比，空气中有细密雨丝。"},
    {"id": "tpl-golden", "group": "光影", "title": "黄金时刻", "desc": "日出日落暖光，柔和长阴影",
     "text": "日落前后的暖色侧逆光，光线柔和，人物边缘带有金色轮廓，阴影拉长。"},
    {"id": "tpl-backlight", "group": "光影", "title": "逆光轮廓", "desc": "突出剪影与发丝光",
     "text": "强逆光构图，主体呈半剪影，发丝与轮廓有清晰光边，背景过曝形成光晕。"},
    {"id": "tpl-soft-window", "group": "光影", "title": "窗边柔光", "desc": "室内自然光，干净安静",
     "text": "室内窗边自然光，柔和侧光打在人物脸上，背景简洁低饱和，氛围安静。"},
    {"id": "tpl-cold-blue", "group": "氛围", "title": "冷调悬疑", "desc": "青蓝色调与低照度",
     "text": "整体偏冷青蓝色调，低照度环境，明暗对比较大，保留少量高光点缀。"},
    {"id": "tpl-warm-life", "group": "氛围", "title": "暖调生活感", "desc": "烟火气与温暖质感",
     "text": "暖色调生活场景，光线柔和自然，色彩偏琥珀与米白，带轻微胶片颗粒。"},
    {"id": "tpl-handheld", "group": "氛围", "title": "手持纪实", "desc": "轻微晃动，临场感强",
     "text": "手持摄影，画面有轻微呼吸感晃动，构图自然不刻意，突出真实临场感。"},
]


def _num(v, default=10.0):
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v if v is not None else "").strip().lower().replace("秒", "").replace("s", "").strip()
    try:
        return float(s)
    except Exception:
        return default


def _one_decimal(v):
    try:
        return round(float(v) + 1e-9, 1)
    except Exception:
        return DUR_DEFAULT


def _clamp_duration(v):
    """时长不设业务区间：仅保证为正数且不超过 1 小时（技术保护），步进 0.1s。"""
    n = _one_decimal(v)
    if n < DUR_MIN:
        n = DUR_MIN
    if n > DUR_MAX:
        n = DUR_MAX
    return n


def _dur_text(v):
    f = _one_decimal(v)
    return str(int(f)) if abs(f - int(f)) < 1e-6 else ("%.1f" % f)


def _parse_slots(raw):
    d = raw if isinstance(raw, dict) else db.jload(raw, {})
    d = d if isinstance(d, dict) else {}
    def arr(k, n):
        v = d.get(k) if isinstance(d.get(k), list) else []
        out = [str(x or "") for x in v[:n]]
        out += [""] * max(0, n - len(out))
        return out
    return {"img": arr("img", 9), "aud": arr("aud", 3), "vid": arr("vid", 3)}


def _dump_slots(sl):
    return json.dumps({"img": (sl.get("img") or [])[:9], "aud": (sl.get("aud") or [])[:3],
                       "vid": (sl.get("vid") or [])[:3]}, ensure_ascii=False)


def _asset_bucket(kind, fallback="img"):
    k = str(kind or "").strip().lower()
    if k in ("audio", "aud", "snd", "music", "voice"):
        return "aud"
    if k in ("video", "vid", "mv"):
        return "vid"
    if k in ("chr", "scn", "prp", "vfx", "image", "img", "other"):
        return "img"
    return fallback


def _assets_by_ids(ids, project_id=""):
    ids = [str(x) for x in (ids or []) if x]
    out = {}
    if not ids:
        return out
    rows = []
    for i in range(0, len(ids), 300):
        chunk = ids[i:i + 300]
        q = ",".join("?" for _ in chunk)
        rows.extend(db.query("SELECT * FROM assets WHERE id IN (%s)" % q, tuple(chunk)) or [])
    for r in rows:
        try:
            assets_lib.enrich_asset(r)
        except Exception:
            r["url"] = "/media/" + str(r.get("path") or "")
            r["exists"] = True
        out[r["id"]] = r
    return out


def _slots_refs(slots, amap):
    out, seen = [], set()
    for bucket in ("img", "aud", "vid"):
        for aid in slots.get(bucket) or []:
            if not aid or aid in seen:
                continue
            seen.add(aid)
            a = amap.get(aid) or {}
            media = "audio" if bucket == "aud" else ("video" if bucket == "vid" else "image")
            out.append({"assetId": aid, "name": a.get("name") or aid, "kind": a.get("kind") or "",
                        "url": a.get("url") or "", "media": media})
    return out


def _build_slots(asset_ids, amap):
    img, aud, vid = [], [], []
    for aid in (asset_ids or []):
        s = str(aid or "").strip()
        if not s:
            continue
        a = amap.get(s) or {}
        b = _asset_bucket(a.get("kind"), "img")
        if b == "aud":
            if len(aud) < 3 and s not in aud:
                aud.append(s)
        elif b == "vid":
            if len(vid) < 3 and s not in vid:
                vid.append(s)
        else:
            if len(img) < 9 and s not in img:
                img.append(s)
    return {"img": img + [""] * (9 - len(img)), "aud": aud + [""] * (3 - len(aud)), "vid": vid + [""] * (3 - len(vid))}


def _resolve_scope(cid, row=None, project_id=""):
    """解析画布 id → 范围（项目 / 单集 / 分段）。兼容四层固定 id 与普通画布 source_type。"""
    row = row or {}
    st = str(row.get("source_type") or "").strip().lower()
    si = str(row.get("source_id") or "").strip()
    pid = str(row.get("project_id") or project_id or "").strip()
    if cid.startswith("cv_seg_"):
        st, si = "segment", cid[len("cv_seg_"):]
    elif cid.startswith("cv_ep_"):
        st, si = "script", cid[len("cv_ep_"):]
    elif cid.startswith("cv_root_") or cid.startswith("cv_tree_"):
        st, si = "project", pid or cid.split("_", 2)[-1]
        pid = pid or si
    if st == "segment" and si:
        seg = db.one("SELECT * FROM script_segments WHERE id=?", (si,)) or {}
        sid = str(seg.get("script_id") or "")
        pid = pid or str(seg.get("project_id") or "")
        sc = db.one("SELECT * FROM scripts WHERE id=?", (sid,)) if sid else None
        return {"type": "segment", "id": si, "project_id": pid, "script_id": sid, "segment_id": si,
                "script_title": (sc or {}).get("title") or "", "segment_title": seg.get("title") or "",
                "segment_idx": seg.get("idx") or 0}
    if st == "script" and si:
        sc = db.one("SELECT * FROM scripts WHERE id=?", (si,)) or {}
        pid = pid or str(sc.get("project_id") or "")
        return {"type": "script", "id": si, "project_id": pid, "script_id": si, "segment_id": "",
                "script_title": sc.get("title") or "", "segment_title": "", "segment_idx": 0}
    if not pid and st == "project":
        pid = si
    return {"type": "project", "id": pid, "project_id": pid, "script_id": "", "segment_id": "",
            "script_title": "", "segment_title": "", "segment_idx": 0}


def _script_segments(sid):
    if not sid:
        return []
    return db.query("SELECT id, script_id, idx, title FROM script_segments WHERE script_id=? ORDER BY idx, rowid", (sid,)) or []


def _project_scripts(pid):
    if not pid:
        return []
    return db.query("SELECT id, title FROM scripts WHERE project_id=? ORDER BY created_at, rowid", (pid,)) or []


def _scope_shots(scope):
    if scope["type"] == "segment" and scope.get("segment_id"):
        return db.query("SELECT * FROM shots WHERE segment_id=? ORDER BY idx, rowid", (scope["segment_id"],)) or []
    if scope["type"] == "script" and scope.get("script_id"):
        return db.query("SELECT * FROM shots WHERE script_id=? ORDER BY idx, rowid", (scope["script_id"],)) or []
    if scope.get("project_id"):
        return db.query("SELECT * FROM shots WHERE project_id=? ORDER BY script_id, idx, rowid", (scope["project_id"],)) or []
    return []


def _group_by_segments(segs, rows):
    """按分段分组排序：分段顺序 → 各段内原顺序 → 未知段 → 未分配（放最后）。"""
    buckets = {}
    for r in rows:
        buckets.setdefault(str(r.get("segment_id") or ""), []).append(r)
    out = []
    used = set()
    for g in segs:
        gid = g["id"]
        out.extend(buckets.get(gid, []))
        used.add(gid)
    for k in sorted(buckets.keys()):
        if k and k not in used:
            out.extend(buckets[k])
    out.extend(buckets.get("", []))
    return out


def _ordered_shots(scope, rows):
    rows = list(rows or [])
    if scope["type"] == "segment":
        return rows
    if scope["type"] == "script":
        return _group_by_segments(_script_segments(scope.get("script_id") or ""), rows)
    if scope["type"] == "project":
        out = []
        scripts = _project_scripts(scope.get("project_id") or "")
        known = set()
        for sc in scripts:
            known.add(sc["id"])
            srows = [r for r in rows if str(r.get("script_id") or "") == sc["id"]]
            out.extend(_group_by_segments(_script_segments(sc["id"]), srows))
        rest = [r for r in rows if str(r.get("script_id") or "") not in known]
        out.extend(_group_by_segments([], rest))
        return out
    return rows


def _segments_meta(scope):
    def item(g, script_id, script_title):
        return {"id": g["id"], "idx": int(g.get("idx") or 0), "title": g.get("title") or "",
                "scriptId": script_id, "scriptTitle": script_title}
    if scope["type"] == "segment":
        return []
    if scope["type"] == "script":
        sid = scope.get("script_id") or ""
        sc = db.one("SELECT title FROM scripts WHERE id=?", (sid,)) or {}
        return [item(g, sid, sc.get("title") or "") for g in _script_segments(sid)]
    if scope["type"] == "project":
        out = []
        for sc in _project_scripts(scope.get("project_id") or ""):
            for g in _script_segments(sc["id"]):
                out.append(item(g, sc["id"], sc.get("title") or ""))
        return out
    return []


def _scripts_meta(scope):
    if scope["type"] != "project":
        return []
    return [{"id": s["id"], "title": s.get("title") or ""} for s in _project_scripts(scope.get("project_id") or "")]


def _scope_version(scope, rows=None):
    rows = rows if rows is not None else _scope_shots(scope)
    raw = [[r.get("id"), r.get("idx"), r.get("segment_id"), r.get("title"), r.get("duration"),
            r.get("description"), r.get("dialogue"), r.get("prompt"), r.get("status"),
            r.get("params"), r.get("slots")] for r in rows]
    return hashlib.md5(json.dumps(raw, ensure_ascii=False, default=str).encode("utf-8")).hexdigest()[:16]


def _status_norm(raw):
    s = str(raw or "").strip().lower()
    if s in ("done", "success", "succeeded"):
        return "success"
    if s in ("generating", "running", "pending_gen", "queued"):
        return "generating"
    if s in ("failed", "error"):
        return "failed"
    return "pending"


def _takes_by_shot(ids):
    ids = [str(x) for x in (ids or []) if x]
    out = {}
    if not ids:
        return out
    for i in range(0, len(ids), 300):
        chunk = ids[i:i + 300]
        q = ",".join("?" for _ in chunk)
        try:
            rows = db.query("SELECT * FROM shot_takes WHERE shot_id IN (%s)" % q, tuple(chunk)) or []
        except Exception:
            rows = []
        for r in rows:
            out.setdefault(r["shot_id"], []).append(r)
    return out


def _pick_take(takes):
    """成片选择：已完成 take 中优先 chosen（精选），其次最新一条。"""
    done = [t for t in (takes or []) if str(t.get("status") or "").lower() in ("done", "success", "succeeded")]
    if not done:
        return None
    done.sort(key=lambda t: (1 if int(t.get("chosen") or 0) == 1 else 0,
                             int(t.get("number") or 0), int(t.get("created_at") or 0)))
    return done[-1]


def _take_url(t, amap):
    u = str(t.get("url") or "").strip()
    if u:
        return u
    f = str(t.get("file") or "").strip()
    if f:
        return "/media/" + f.lstrip("/")
    aid = str(t.get("asset_id") or "").strip()
    if aid:
        a = amap.get(aid) or {}
        return a.get("url") or ""
    return ""


def _shot_view(sh, amap, take=None, take_count=0):
    p = db.jload(sh.get("params"), {}) or {}
    p = p if isinstance(p, dict) else {}
    tl = p.get("tl") if isinstance(p.get("tl"), dict) else {}
    slots = _parse_slots(sh.get("slots"))
    refs = _slots_refs(slots, amap)
    aid = str(sh.get("asset_id") or "")
    thumb = ""
    if aid and aid in amap:
        thumb = amap[aid].get("url") or ""
    if not thumb:
        for r in refs:
            if r.get("media") == "image" and r.get("url"):
                thumb = r["url"]
                break
    preview_video = _take_url(take, amap) if take else ""
    res = str(tl.get("resolution") or p.get("resolution") or "16:9")
    if res not in RESOLUTION_IDS:
        res = "16:9"
    tr = str(tl.get("transition") or "cut")
    if tr not in TRANSITIONS:
        tr = "cut"
    return {
        "id": sh["id"], "idx": int(sh.get("idx") or 0),
        "title": sh.get("title") or "",
        "duration": _one_decimal(_num(sh.get("duration"), DUR_DEFAULT)),
        "status": _status_norm(sh.get("status")), "statusRaw": str(sh.get("status") or ""),
        "description": sh.get("description") or "",
        "camera": sh.get("camera") or "",
        "scene": sh.get("scene") or "",
        "shotSize": sh.get("shot_size") or "",
        "dialogue": sh.get("dialogue") or "",
        "prompt": sh.get("prompt") or "",
        "scriptId": sh.get("script_id") or "",
        "segmentId": sh.get("segment_id") or "",
        "thumb": thumb, "previewVideo": preview_video, "takeCount": int(take_count or 0),
        "assetId": aid,
        "refs": refs,
        "slots": slots,
        "tl": {
            "resolution": res,
            "transition": tr,
            "locked": bool(tl.get("locked")),
            "reference": bool(tl.get("reference")),
            "template": str(tl.get("template") or "")[:80],
        },
    }


def _assets_groups(pid):
    if pid:
        rows = db.query("SELECT * FROM assets WHERE project_id=? OR IFNULL(project_id,'')='' ORDER BY created_at DESC LIMIT 400", (pid,)) or []
    else:
        rows = db.query("SELECT * FROM assets ORDER BY created_at DESC LIMIT 200") or []
    out = {"characters": [], "scenes": [], "props": []}
    for r in rows:
        try:
            assets_lib.enrich_asset(r)
        except Exception:
            continue
        ex = bool(r.get("exists"))
        item = {"id": r["id"], "name": r.get("name") or "", "kind": r.get("kind") or "",
                "url": (r.get("url") or "") if ex else "", "prompt": r.get("prompt") or "", "exists": ex}
        k = str(r.get("kind") or "").strip().upper()
        if k in ("CHR", "CHAR", "CHARACTER", "角色"):
            out["characters"].append(item)
        elif k in ("SCN", "SCENE", "场景"):
            out["scenes"].append(item)
        elif k in ("PRP", "PROP", "道具"):
            out["props"].append(item)
    return out


def _project_name(pid):
    if not pid:
        return ""
    r = db.one("SELECT name FROM projects WHERE id=?", (pid,)) or {}
    return r.get("name") or ""


def _payload(cid, scope, row=None):
    row = row or db.one("SELECT * FROM canvases WHERE id=?", (cid,)) or {}
    pid = scope.get("project_id") or ""
    raw_shots = _scope_shots(scope)
    ordered = _ordered_shots(scope, raw_shots)
    ids = set()
    for sh in raw_shots:
        sl = _parse_slots(sh.get("slots"))
        for b in ("img", "aud", "vid"):
            ids.update([x for x in sl.get(b) if x])
        if sh.get("asset_id"):
            ids.add(str(sh.get("asset_id")))
    amap = _assets_by_ids(list(ids), pid)
    take_map = _takes_by_shot([sh["id"] for sh in raw_shots])
    shots = [_shot_view(sh, amap, _pick_take(take_map.get(sh["id"])), len(take_map.get(sh["id"]) or [])) for sh in ordered]
    seg_meta = _segments_meta(scope)
    seg_owner = {}
    for s in shots:
        if s.get("segmentId"):
            seg_owner[s["segmentId"]] = s.get("id")
    for g in seg_meta:
        g["shotId"] = seg_owner.get(g["id"], "")
    return {
        "canvasId": cid,
        "title": row.get("title") or "",
        "projectId": pid,
        "projectName": _project_name(pid),
        "scope": scope["type"],
        "editable": scope["type"] != "project",
        "scriptId": scope.get("script_id") or "",
        "segmentId": scope.get("segment_id") or "",
        "scriptTitle": scope.get("script_title") or "",
        "segmentTitle": scope.get("segment_title") or "",
        "segments": seg_meta,
        "scripts": _scripts_meta(scope),
        "shots": shots,
        "assets": _assets_groups(pid),
        "promptTemplates": PROMPT_TEMPLATES,
        "resolutions": RESOLUTIONS,
        "version": _scope_version(scope, raw_shots),
        "limits": {"durationMin": DUR_MIN, "durationMax": DUR_MAX,
                   "recommendedMin": DUR_RECOMMENDED[0], "recommendedMax": DUR_RECOMMENDED[1]},
        "updatedAt": row.get("updated_at") or 0,
    }


@router.get("/api/canvases/{cid}/timeline")
def get_timeline(cid: str, project_id: str = ""):
    row = db.one("SELECT * FROM canvases WHERE id=?", (cid,)) or {}
    scope = _resolve_scope(cid, row, project_id)
    return _payload(cid, scope, row)


def _old_locked(shot_row):
    p = db.jload((shot_row or {}).get("params"), {}) if shot_row else {}
    tl = p.get("tl") if isinstance(p, dict) and isinstance(p.get("tl"), dict) else {}
    return bool(tl.get("locked"))


def _shot_node_from_row(shot, nodes, amap):
    sid = shot["id"]
    idx = int(shot.get("idx") or 0)
    aid = str(shot.get("asset_id") or "")
    thumb = ""
    if aid and amap and aid in amap:
        thumb = amap[aid].get("url") or ""
    if not thumb:
        sl = _parse_slots(shot.get("slots"))
        for x in sl.get("img") or []:
            a = (amap or {}).get(x) or {}
            if a.get("url"):
                thumb = a["url"]
                break
    ys = [int(n.get("y") or 0) for n in nodes if isinstance(n, dict) and n.get("type") == "shot"]
    y = (max(ys) + 560) if ys else 40
    title = shot.get("title") or ""
    return {
        "id": "nh_" + sid, "type": "shot", "name": "片段 %02d%s" % (idx, (" · " + title) if title else ""),
        "x": 960, "y": y, "shotId": sid, "scriptId": shot.get("script_id") or "",
        "segmentId": shot.get("segment_id") or "", "idx": idx, "title": title,
        "scene": shot.get("scene") or "", "shotSize": shot.get("shot_size") or "",
        "prompt": shot.get("prompt") or "", "description": shot.get("description") or "",
        "dialogue": shot.get("dialogue") or "", "assetId": aid, "thumb": thumb,
        "source": "studio", "planLocked": True, "auto": True,
    }


def _sync_canvas_nodes(pid, updated, deleted_ids, created=None, moved=None, amap=None):
    """同步项目四层画布里的分镜节点：删除/迁移移除节点与连线；更新字段；新建镜头在目标 cv_seg 创建节点与连线。"""
    if not pid:
        return
    try:
        rows = db.query("SELECT id,data FROM canvases WHERE project_id=?", (pid,)) or []
    except Exception:
        return
    move_ids = {str(m.get("id")) for m in (moved or []) if m.get("id")}
    remove_node_ids = {"nh_" + str(x) for x in (deleted_ids or set())} | {"nh_" + x for x in move_ids}
    canvases = {}
    for r in rows:
        try:
            d = json.loads(r.get("data") or "{}")
        except Exception:
            continue
        if isinstance(d, dict):
            canvases[r["id"]] = d
    changed = set()
    for cid, d in canvases.items():
        nodes = d.get("nodes") if isinstance(d.get("nodes"), list) else []
        edges = d.get("edges") if isinstance(d.get("edges"), list) else []
        ch = False
        if remove_node_ids:
            kn = [n for n in nodes if not (isinstance(n, dict) and n.get("id") in remove_node_ids)]
            if len(kn) != len(nodes):
                nodes, ch = kn, True
            ke = [e for e in edges if not (isinstance(e, dict) and (e.get("from") in remove_node_ids or e.get("to") in remove_node_ids))]
            if len(ke) != len(edges):
                edges, ch = ke, True
        for n in nodes:
            if not isinstance(n, dict) or n.get("type") != "shot":
                continue
            sid = n.get("shotId")
            u = updated.get(sid)
            if not u:
                continue
            for nk, sk in (("idx", "idx"), ("title", "title"), ("description", "description"),
                           ("prompt", "prompt"), ("scene", "scene"), ("shotSize", "shot_size"), ("dialogue", "dialogue")):
                if sk in u and n.get(nk) != u[sk]:
                    n[nk] = u[sk]
                    ch = True
        if ch:
            d["nodes"] = nodes
            d["edges"] = edges
            canvases[cid] = d
            changed.add(cid)
    # 新建 / 迁移到新分段：在目标 cv_seg 画布创建 nh_<shotId> 节点与连线
    adds = [s for s in (created or []) if isinstance(s, dict)]
    for m in (moved or []):
        row = m.get("row")
        if isinstance(row, dict):
            adds.append(row)
    for shot in adds:
        seg = str(shot.get("segment_id") or "")
        if not seg:
            continue
        cid = "cv_seg_" + seg
        d = canvases.get(cid)
        if d is None:
            continue
        nodes = d.get("nodes") if isinstance(d.get("nodes"), list) else []
        edges = d.get("edges") if isinstance(d.get("edges"), list) else []
        nid = "nh_" + str(shot["id"])
        if any(isinstance(n, dict) and n.get("id") == nid for n in nodes):
            continue
        nodes.append(_shot_node_from_row(shot, nodes, amap))
        sg = "sg_" + seg
        if any(isinstance(n, dict) and n.get("id") == sg for n in nodes):
            eid = "e_" + sg + "_" + nid
            if not any(isinstance(e, dict) and e.get("id") == eid for e in edges):
                edges.append({"id": eid, "from": sg, "to": nid})
        d["nodes"] = nodes
        d["edges"] = edges
        canvases[cid] = d
        changed.add(cid)
    for cid in changed:
        try:
            db.execute("UPDATE canvases SET data=?, updated_at=? WHERE id=?",
                       (json.dumps(canvases[cid], ensure_ascii=False), db.now(), cid))
        except Exception:
            pass


def _rows_in(c, sql, args):
    try:
        cur = c.execute(sql, args)
        return [dict(x) for x in cur.fetchall()]
    except Exception:
        return []


def _backup_and_delete(c, cid, pid, rows, now_ts):
    """删除前完整备份 shots 及其 takes / 关键帧 / 提示词版本到 canvas_snapshots(kind=trash)，再执行物理删除。"""
    if not rows:
        return
    ids = [r["id"] for r in rows]
    takes, keys, vers = [], [], []
    for i in range(0, len(ids), 300):
        chunk = ids[i:i + 300]
        q = ",".join("?" for _ in chunk)
        takes.extend(_rows_in(c, "SELECT * FROM shot_takes WHERE shot_id IN (%s)" % q, tuple(chunk)))
        keys.extend(_rows_in(c, "SELECT * FROM shot_keyframes WHERE shot_id IN (%s)" % q, tuple(chunk)))
        vers.extend(_rows_in(c, "SELECT * FROM shot_prompt_versions WHERE shot_id IN (%s)" % q, tuple(chunk)))
    snap_id = db.uid()
    data = {
        "kind": "trash", "deleted_at": now_ts, "canvas_id": cid, "project_id": pid,
        "shots": [dict(r) for r in rows],
        "shot_takes": takes, "shot_keyframes": keys, "shot_prompt_versions": vers,
        "nodes": [], "edges": [],
    }
    title = "删除备份 · %d 镜 · %s" % (len(rows), time.strftime("%m-%d %H:%M"))
    c.execute("INSERT INTO canvas_snapshots(id,canvas_id,title,data,created_at) VALUES(?,?,?,?,?)",
              (snap_id, cid, title, json.dumps(data, ensure_ascii=False), now_ts))
    # 删除备份单独限制保留条数
    snaps = _rows_in(c, "SELECT id,data FROM canvas_snapshots WHERE canvas_id=? ORDER BY created_at DESC, rowid DESC", (cid,))
    trash_ids = []
    for s in snaps:
        try:
            sd = json.loads(s.get("data") or "{}")
        except Exception:
            sd = {}
        if isinstance(sd, dict) and sd.get("kind") == "trash":
            trash_ids.append(s["id"])
    for tid in trash_ids[TRASH_KEEP:]:
        c.execute("DELETE FROM canvas_snapshots WHERE id=?", (tid,))
    for i in range(0, len(ids), 300):
        chunk = ids[i:i + 300]
        q = ",".join("?" for _ in chunk)
        for tbl in ("shot_takes", "shot_keyframes", "shot_prompt_versions"):
            try:
                c.execute("DELETE FROM %s WHERE shot_id IN (%s)" % (tbl, q), tuple(chunk))
            except Exception:
                pass
        c.execute("DELETE FROM shots WHERE id IN (%s)" % q, tuple(chunk))


@router.put("/api/canvases/{cid}/timeline")
async def save_timeline(cid: str, req: Request):
    """显式同步时间线：只更新 / 新建传入的镜头，只删除 deleted_ids 中明确指定且属于当前范围的镜头（绝不按差集推断删除）。"""
    try:
        b = await req.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(b, dict):
        raise HTTPException(400, "请求体不是合法 JSON")
    items = b.get("shots")
    if not isinstance(items, list):
        raise HTTPException(400, "缺少 shots 列表")
    row = db.one("SELECT * FROM canvases WHERE id=?", (cid,)) or {}
    scope = _resolve_scope(cid, row, str(b.get("project_id") or ""))
    pid = scope.get("project_id") or ""
    if not pid:
        raise HTTPException(400, "无法确定所属项目（画布缺少 project_id / 来源）")
    if scope["type"] == "project":
        raise HTTPException(400, "项目总览时间线为只读汇总：请进入单集 / 分段画布编辑")
    allow_recreate = bool(b.get("allow_recreate"))

    existing = _scope_shots(scope)
    emap = {r["id"]: r for r in existing}

    # 乐观锁：客户端带 base_version 且与当前不一致时返回 409（不静默覆盖其他窗口的修改）
    base_version = str(b.get("base_version") or "").strip()
    if base_version and not b.get("force"):
        cur_v = _scope_version(scope, existing)
        if base_version != cur_v:
            raise HTTPException(409, "时间线已在其他窗口更新，请刷新后重试")

    # 显式删除（只处理 deleted_ids 中且属于当前范围、未锁定的镜头）
    deleted_ids = set()
    for x in (b.get("deleted_ids") or []):
        sid = str(x or "").strip()
        if sid in emap and not _old_locked(emap[sid]):
            deleted_ids.add(sid)

    # 解析传入镜头
    incoming = []   # (existing_id, it, existing_row)
    seen = set()
    for it in items:
        if not isinstance(it, dict):
            continue
        sid = str(it.get("id") or "").strip()
        if sid and sid in deleted_ids:
            continue
        if sid and sid in emap:
            if sid in seen:
                continue
            seen.add(sid)
            incoming.append((sid, it, emap[sid]))
        elif sid and not allow_recreate:
            # 不属于当前范围 / 已不存在：不跨范围改写
            continue
        else:
            incoming.append(("", it, None))

    def _pick_script_id(payload_script):
        s = str(payload_script or "").strip()
        if s:
            return s
        if scope.get("script_id"):
            return scope["script_id"]
        first = db.one("SELECT id FROM scripts WHERE project_id=? ORDER BY created_at, rowid LIMIT 1", (pid,)) or {}
        return str(first.get("id") or "")

    need_new = any(not sid for sid, _, _ in incoming)
    if need_new and not _pick_script_id(""):
        raise HTTPException(400, "项目还没有剧本，请先在短剧工作室创建剧本后再新建镜头")

    segs_all = _script_segments(scope["script_id"]) if scope["type"] == "script" else []
    seg_ids = {g["id"] for g in segs_all}

    # 分段占用表（1 分段 = 1 分镜，这是项目系统的唯一索引约束）：先排除删除项与即将迁出的镜头
    work_by_sid = {sid: (it, old) for sid, it, old in incoming}
    final_owner = {}
    for r in existing:
        if r["id"] in deleted_ids:
            continue
        old_seg = str(r.get("segment_id") or "")
        pair = work_by_sid.get(r["id"])
        if pair is not None and ("segmentId" in pair[0] or "segment_id" in pair[0]):
            if scope["type"] == "script":
                want = str(pair[0].get("segmentId") if "segmentId" in pair[0] else pair[0].get("segment_id") or "").strip()
                if want and want not in seg_ids:
                    want = old_seg
            else:
                want = scope.get("segment_id") or ""
            if want != old_seg:
                continue  # 迁出本段，不占用原段
        if old_seg:
            final_owner[old_seg] = r["id"]

    # 组装 work 项（分配目标分段 / 新 id；校验 1 分段 1 分镜）
    work = []
    for sid, it, old in incoming:
        seg_explicit = ("segmentId" in it or "segment_id" in it)
        if scope["type"] == "segment":
            cur_seg = scope.get("segment_id") or ""
            target_seg = cur_seg
            old_seg = cur_seg
            changed_seg = False
            if old is None and final_owner.get(cur_seg):
                raise HTTPException(400, "本分段已有分镜（每个分段对应 1 个分镜），不能重复新建")
        else:
            old_seg = str((old or {}).get("segment_id") or "")
            if old is not None:
                if seg_explicit:
                    want = str(it.get("segmentId") if "segmentId" in it else it.get("segment_id") or "").strip()
                    if want and want not in seg_ids:
                        want = old_seg
                    target_seg = want
                else:
                    target_seg = old_seg
                changed_seg = target_seg != old_seg
            else:
                if seg_explicit:
                    want = str(it.get("segmentId") if "segmentId" in it else it.get("segment_id") or "").strip()
                    if want and want not in seg_ids:
                        raise HTTPException(400, "目标分段不存在或不属于本集")
                    target_seg = want
                else:
                    target_seg = ""
                    for g in segs_all:
                        if not final_owner.get(g["id"]):
                            target_seg = g["id"]
                            break
                    if not target_seg:
                        raise HTTPException(400, "本集每个分段都已有分镜（每个分段对应 1 个分镜）：请先在短剧工作室新增分段后再新建镜头")
                changed_seg = False
        nid = sid or db.uid()
        if (old is None) or changed_seg:
            if target_seg:
                owner = final_owner.get(target_seg)
                if owner and owner != nid:
                    raise HTTPException(400, "该分段已有分镜（每个分段对应 1 个分镜），请选择其他分段或未分配")
                final_owner[target_seg] = nid
        work.append({
            "old": old, "id": nid, "it": it, "new": old is None,
            "old_seg": old_seg, "seg": target_seg, "changed_seg": changed_seg,
        })

    # 收集引用素材 id 一次查询
    ref_ids = []
    for w in work:
        it = w["it"]
        if isinstance(it.get("refs"), list):
            ref_ids.extend([str((x.get("assetId") if isinstance(x, dict) else x) or "") for x in it["refs"]])
        elif w["old"]:
            sl = _parse_slots(w["old"].get("slots"))
            for k in ("img", "aud", "vid"):
                ref_ids.extend([x for x in sl.get(k) if x])
        aid = str(it.get("assetId") or "").strip()
        if aid:
            ref_ids.append(aid)
    amap = _assets_by_ids(ref_ids, pid)

    def group_of_old(r):
        if scope["type"] == "segment":
            return "__seg__"
        return str(r.get("segment_id") or "")

    def group_of_work(w):
        if scope["type"] == "segment":
            return "__seg__"
        return w["seg"]

    # 分组：existing（未删除）按组；work 按目标组
    groups = {}
    for r in existing:
        if r["id"] in deleted_ids:
            continue
        groups.setdefault(group_of_old(r), {"existing": [], "work": []})["existing"].append(r)
    for w in work:
        groups.setdefault(group_of_work(w), {"existing": [], "work": []})["work"].append(w)

    # 组内 idx 分配：锁定镜头保持原位；其余按传入顺序流动；未传入的既有镜头接在末尾（不删除）
    work_ids = {w["id"] for w in work}
    idx_assign = {}      # shot id -> idx
    untouched_idx = {}   # 未传入既有镜头 -> idx（需要更新序号时）
    for gk, g in groups.items():
        flow = []
        locked_rows = []
        for w in g["work"]:
            old = w["old"]
            if old is not None:
                old_l = _old_locked(old)
                tl_in = w["it"].get("tl") if isinstance(w["it"].get("tl"), dict) else {}
                want_l = bool(tl_in.get("locked", w["it"].get("locked", old_l)))
                if old_l and want_l and not w["changed_seg"]:
                    locked_rows.append(old)
                    continue
            flow.append(("work", w))
        untouched = []
        for r in g["existing"]:
            if r["id"] in work_ids:
                continue
            if _old_locked(r):
                locked_rows.append(r)
            else:
                untouched.append(r)
        untouched.sort(key=lambda r: (int(r.get("idx") or 0), r["id"]))
        for r in untouched:
            flow.append(("row", r))
        n = len(locked_rows) + len(flow)
        taken = {}
        for r in sorted(locked_rows, key=lambda r: (int(r.get("idx") or 0), r["id"])):
            pos = int(r.get("idx") or 0)
            if pos < 1:
                pos = 1
            while pos in taken:
                pos += 1
            if pos > n:
                pos = 1
                while pos in taken:
                    pos += 1
            taken[pos] = r
        fi = 0
        for pos in range(1, n + 1):
            if pos in taken:
                r = taken[pos]
                if r["id"] in work_ids:
                    idx_assign[r["id"]] = pos
                elif int(r.get("idx") or 0) != pos:
                    untouched_idx[r["id"]] = pos
                continue
            if fi < len(flow):
                kind, obj = flow[fi]
                fi += 1
                if kind == "work":
                    idx_assign[obj["id"]] = pos
                else:
                    if int(obj.get("idx") or 0) != pos:
                        untouched_idx[obj["id"]] = pos

    updates = {}
    moved = []
    created_ids = []
    first_ref_set = False
    now_ts = db.now()

    with db.tx() as c:
        # 1) 显式删除（先完整备份）
        if deleted_ids:
            deleted_rows = [emap[x] for x in deleted_ids]
            _backup_and_delete(c, cid, pid, deleted_rows, now_ts)

        # 2) 更新 / 新建
        for w in work:
            old = w["old"]
            it = w["it"]
            old_params = db.jload(old.get("params"), {}) if old else {}
            old_params = old_params if isinstance(old_params, dict) else {}
            old_tl = old_params.get("tl") if isinstance(old_params.get("tl"), dict) else {}
            tl_in = it.get("tl") if isinstance(it.get("tl"), dict) else {}

            title = str(it["title"] if "title" in it else ((old or {}).get("title") or ""))[:120]
            desc = str(it["description"] if "description" in it else ((old or {}).get("description") or ""))[:8000]
            camera = str(it["camera"] if "camera" in it else ((old or {}).get("camera") or ""))[:1000]
            scene = str(it["scene"] if "scene" in it else ((old or {}).get("scene") or ""))[:200]
            shot_size = str(it["shotSize"] if "shotSize" in it else (it.get("shot_size") if "shot_size" in it else ((old or {}).get("shot_size") or "")))[:80]
            dialogue = str(it["dialogue"] if "dialogue" in it else ((old or {}).get("dialogue") or ""))[:4000]

            old_desc = str((old or {}).get("description") or "")
            old_prompt = str((old or {}).get("prompt") or "")
            prompt = str(it["prompt"] if "prompt" in it else old_prompt)
            # 画面描述 → 提示词跟随：原 prompt 为空或与旧描述一致，且本次改了描述而没有单独改 prompt
            if old and "description" in it and desc != old_desc:
                sent_same_prompt = ("prompt" not in it) or (str(it.get("prompt") or "") == old_prompt)
                if sent_same_prompt and (not old_prompt.strip() or old_prompt.strip() == old_desc.strip()):
                    prompt = desc

            # 时长：不设业务区间；已有镜头未改动保留原值；锁定的镜头拒绝改时长
            locked_now = bool(tl_in.get("locked", it.get("locked", old_tl.get("locked", False))))
            old_locked = bool(old_tl.get("locked"))
            old_dur = _one_decimal(_num((old or {}).get("duration"), DUR_DEFAULT)) if old else None
            if "duration" in it and it.get("duration") not in (None, ""):
                want = _one_decimal(_num(it.get("duration"), DUR_DEFAULT))
                if old and old_locked and locked_now:
                    dur_val = old_dur
                elif old and abs(want - old_dur) < 1e-6:
                    dur_val = old_dur
                else:
                    dur_val = _clamp_duration(want)
            elif old:
                dur_val = old_dur
            else:
                dur_val = DUR_DEFAULT
            dur_str = _dur_text(dur_val)

            # 时间线扩展信息
            res = str(tl_in.get("resolution") if "resolution" in tl_in else it.get("resolution") if "resolution" in it else (old_tl.get("resolution") or old_params.get("resolution") or "16:9"))
            if res not in RESOLUTION_IDS:
                res = "16:9"
            tr = str(tl_in.get("transition") if "transition" in tl_in else it.get("transition") if "transition" in it else (old_tl.get("transition") or "cut"))
            if tr not in TRANSITIONS:
                tr = "cut"
            want_ref = bool(tl_in.get("reference", it.get("reference", old_tl.get("reference", False))))
            reference = bool(want_ref and not first_ref_set)
            if reference:
                first_ref_set = True
            template = str(tl_in.get("template", it.get("template", old_tl.get("template", ""))))[:80]

            # slots：传了 refs 就按素材类型重建；没传保持不变
            if "refs" in it and isinstance(it.get("refs"), list):
                ref_ids_in = [str((x.get("assetId") if isinstance(x, dict) else x) or "").strip() for x in it.get("refs") or []]
                slots_obj = _build_slots([x for x in ref_ids_in if x], amap)
                slots_str = _dump_slots(slots_obj)
            elif old:
                slots_str = old.get("slots") or "{}"
            else:
                slots_str = _dump_slots(_build_slots([], amap))

            params = dict(old_params)
            params["tl"] = {"resolution": res, "transition": tr, "locked": locked_now, "reference": reference, "template": template}
            params_str = json.dumps(params, ensure_ascii=False)
            idx_val = idx_assign.get(w["id"], 1)

            if old is not None:
                script_id = str(old.get("script_id") or scope.get("script_id") or "")
                segment_id = w["seg"] if scope["type"] == "script" else str(old.get("segment_id") or scope.get("segment_id") or "")
                c.execute(
                    "UPDATE shots SET idx=?, segment_id=?, title=?, scene=?, shot_size=?, duration=?, description=?, dialogue=?, camera=?, prompt=?, params=?, slots=? WHERE id=?",
                    (idx_val, segment_id, title, scene, shot_size, dur_str, desc, dialogue, camera, prompt, params_str, slots_str, old["id"]))
                updates[old["id"]] = {"idx": idx_val, "title": title, "description": desc, "prompt": prompt,
                                      "scene": scene, "shot_size": shot_size, "dialogue": dialogue}
                if w["changed_seg"]:
                    moved.append({"id": old["id"], "from": w["old_seg"], "to": segment_id})
            else:
                script_id = _pick_script_id(it.get("scriptId") or it.get("script_id") or "")
                segment_id = w["seg"] if scope["type"] == "script" else str(scope.get("segment_id") or it.get("segmentId") or it.get("segment_id") or "")
                c.execute(
                    "INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,scene,shot_size,duration,description,dialogue,camera,prompt,status,created_at,params,slots) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (w["id"], pid, script_id, segment_id, idx_val, title, scene, shot_size, dur_str, desc, dialogue,
                     camera, prompt, "idle", now_ts, params_str, slots_str))
                created_ids.append(w["id"])
                updates[w["id"]] = {"idx": idx_val, "title": title, "description": desc, "prompt": prompt,
                                    "scene": scene, "shot_size": shot_size, "dialogue": dialogue}

        # 3) 未传入的既有镜头：只同步序号变化，不动内容
        for sid, pos in untouched_idx.items():
            try:
                c.execute("UPDATE shots SET idx=? WHERE id=?", (pos, sid))
                updates.setdefault(sid, {})["idx"] = pos
            except Exception:
                pass

    # 4) 同步白板画布里的分镜节点（字段 / 删除 / 新建 / 迁移）
    try:
        created_rows = [db.one("SELECT * FROM shots WHERE id=?", (nid,)) for nid in created_ids]
        created_rows = [r for r in created_rows if r]
        moved_rows = []
        for m in moved:
            r = db.one("SELECT * FROM shots WHERE id=?", (m["id"],))
            if r:
                moved_rows.append({"id": m["id"], "from": m["from"], "to": m["to"], "row": r})
        _sync_canvas_nodes(pid, updates, deleted_ids, created=created_rows, moved=moved_rows, amap=amap)
    except Exception:
        pass

    # 5) 知识库 / 项目系统联动
    try:
        from .. import kb_sync
        seen_sc = {str(u.get("script_id") or scope.get("script_id") or "") for u in existing}
        for w in work:
            it_ = w["it"]
            if it_.get("scriptId") or it_.get("script_id"):
                seen_sc.add(str(it_.get("scriptId") or it_.get("script_id")))
        if scope.get("script_id"):
            seen_sc.add(scope["script_id"])
        for scid in [x for x in seen_sc if x]:
            kb_sync.sync_storyboard(pid, scid)
    except Exception:
        pass

    row2 = db.one("SELECT * FROM canvases WHERE id=?", (cid,)) or row
    return _payload(cid, scope, row2)


@router.post("/api/canvases/{cid}/timeline/trash/{tid}/restore")
async def restore_timeline_trash(cid: str, tid: str):
    """从删除备份恢复镜头（shots + shot_takes + shot_keyframes + shot_prompt_versions），并补回 cv_seg 节点。"""
    r = db.one("SELECT * FROM canvas_snapshots WHERE id=? AND canvas_id=?", (tid, cid))
    if not r:
        raise HTTPException(404, "删除备份不存在")
    d = db.jload(r.get("data"), {}) or {}
    if not isinstance(d, dict) or d.get("kind") != "trash":
        raise HTTPException(400, "该快照不是删除备份")
    shots = [x for x in (d.get("shots") or []) if isinstance(x, dict) and x.get("id")]
    tables = [("shots", shots), ("shot_takes", d.get("shot_takes") or []),
              ("shot_keyframes", d.get("shot_keyframes") or []),
              ("shot_prompt_versions", d.get("shot_prompt_versions") or [])]
    with db.tx() as c:
        for tbl, rows in tables:
            for row in rows:
                if not isinstance(row, dict) or not row:
                    continue
                cols = list(row.keys())
                q = ",".join("?" for _ in cols)
                try:
                    c.execute("INSERT OR IGNORE INTO %s (%s) VALUES (%s)" % (tbl, ",".join(cols), q),
                              tuple(row[k] for k in cols))
                except Exception:
                    pass
    restored_ids = [str(s["id"]) for s in shots]
    try:
        amap = _assets_by_ids([str(s.get("asset_id") or "") for s in shots if s.get("asset_id")] +
                              [x for s in shots for x in (_parse_slots(s.get("slots")).get("img") or []) if x])
        rows_db = [db.one("SELECT * FROM shots WHERE id=?", (sid,)) for sid in restored_ids]
        rows_db = [x for x in rows_db if x]
        pid = str((rows_db[0].get("project_id") if rows_db else "") or (db.one("SELECT project_id FROM canvases WHERE id=?", (cid,)) or {}).get("project_id") or "")
        _sync_canvas_nodes(pid, {}, set(), created=rows_db, amap=amap)
    except Exception:
        pass
    row = db.one("SELECT * FROM canvases WHERE id=?", (cid,)) or {}
    scope = _resolve_scope(cid, row, "")
    out = _payload(cid, scope, row)
    out["restoredIds"] = restored_ids
    return out
