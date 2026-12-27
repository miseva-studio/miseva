"""分镜时间线画布后端：按画布层级读写项目分镜，与项目系统 / 四层画布互通。

- GET  /api/canvases/{cid}/timeline   读取画布范围对应的分镜、绑定素材、项目素材库、提示词模板
- PUT  /api/canvases/{cid}/timeline   整体同步（新增 / 删除 / 重排 / 时长 / 文案 / 绑定素材 / 转场 / 锁定 / 参考镜头）

数据完全落在既有表上（不新增表）：
- shots：idx / title / scene / shot_size / duration / description / dialogue / camera / prompt / slots / params
- params.tl 新增时间线专用信息：resolution / transition / locked / reference / template
- slots 沿用项目系统约定（img 9 槽 / aud 3 槽 / vid 3 槽），绑定素材即写入 slots，项目系统立即可见
- 同步更新项目四层画布里对应的分镜节点（nh_<shotId>）字段与已删除节点
"""
import json

from fastapi import APIRouter, HTTPException, Request

from .. import assets_lib, db

router = APIRouter()

DUR_MIN, DUR_MAX = 1.5, 5.0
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


def _num(v, default=3.0):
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
        return 3.0


def _clamp_duration(v):
    return min(DUR_MAX, max(DUR_MIN, _one_decimal(v)))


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


def _scope_shots(scope):
    if scope["type"] == "segment" and scope.get("segment_id"):
        return db.query("SELECT * FROM shots WHERE segment_id=? ORDER BY idx, rowid", (scope["segment_id"],)) or []
    if scope["type"] == "script" and scope.get("script_id"):
        return db.query("SELECT * FROM shots WHERE script_id=? ORDER BY idx, rowid", (scope["script_id"],)) or []
    if scope.get("project_id"):
        return db.query("SELECT * FROM shots WHERE project_id=? ORDER BY script_id, idx, rowid", (scope["project_id"],)) or []
    return []


def _status_norm(raw):
    s = str(raw or "").strip().lower()
    if s in ("done", "success", "succeeded"):
        return "success"
    if s in ("generating", "running", "pending_gen", "queued"):
        return "generating"
    if s in ("failed", "error"):
        return "failed"
    return "pending"


def _shot_view(sh, amap):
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
    res = str(tl.get("resolution") or p.get("resolution") or "16:9")
    if res not in RESOLUTION_IDS:
        res = "16:9"
    tr = str(tl.get("transition") or "cut")
    if tr not in TRANSITIONS:
        tr = "cut"
    return {
        "id": sh["id"], "idx": int(sh.get("idx") or 0),
        "title": sh.get("title") or "",
        "duration": _one_decimal(_num(sh.get("duration"), 3.0)),
        "status": _status_norm(sh.get("status")), "statusRaw": str(sh.get("status") or ""),
        "description": sh.get("description") or "",
        "camera": sh.get("camera") or "",
        "scene": sh.get("scene") or "",
        "shotSize": sh.get("shot_size") or "",
        "dialogue": sh.get("dialogue") or "",
        "prompt": sh.get("prompt") or "",
        "scriptId": sh.get("script_id") or "",
        "segmentId": sh.get("segment_id") or "",
        "thumb": thumb, "assetId": aid,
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
    ids = set()
    for sh in raw_shots:
        sl = _parse_slots(sh.get("slots"))
        for b in ("img", "aud", "vid"):
            ids.update([x for x in sl.get(b) if x])
        if sh.get("asset_id"):
            ids.add(str(sh.get("asset_id")))
    amap = _assets_by_ids(list(ids), pid)
    shots = [_shot_view(sh, amap) for sh in raw_shots]
    return {
        "canvasId": cid,
        "title": row.get("title") or "",
        "projectId": pid,
        "projectName": _project_name(pid),
        "scope": scope["type"],
        "scriptId": scope.get("script_id") or "",
        "segmentId": scope.get("segment_id") or "",
        "scriptTitle": scope.get("script_title") or "",
        "segmentTitle": scope.get("segment_title") or "",
        "shots": shots,
        "assets": _assets_groups(pid),
        "promptTemplates": PROMPT_TEMPLATES,
        "resolutions": RESOLUTIONS,
        "limits": {"durationMin": DUR_MIN, "durationMax": DUR_MAX},
        "updatedAt": row.get("updated_at") or 0,
    }


@router.get("/api/canvases/{cid}/timeline")
def get_timeline(cid: str, project_id: str = ""):
    row = db.one("SELECT * FROM canvases WHERE id=?", (cid,)) or {}
    scope = _resolve_scope(cid, row, project_id)
    return _payload(cid, scope, row)


def _sync_canvas_nodes(pid, updated, deleted_ids):
    """同步项目四层画布里的分镜节点字段；删除镜头时清掉对应 nh_<shotId> 节点与连线。"""
    if not pid:
        return
    try:
        rows = db.query("SELECT id,data FROM canvases WHERE project_id=?", (pid,)) or []
    except Exception:
        return
    del_node_ids = {"nh_" + str(x) for x in (deleted_ids or set())}
    for r in rows:
        try:
            d = json.loads(r.get("data") or "{}")
        except Exception:
            continue
        if not isinstance(d, dict):
            continue
        nodes = d.get("nodes") if isinstance(d.get("nodes"), list) else []
        edges = d.get("edges") if isinstance(d.get("edges"), list) else []
        changed = False
        if del_node_ids:
            kn = [n for n in nodes if not (isinstance(n, dict) and n.get("id") in del_node_ids)]
            if len(kn) != len(nodes):
                nodes, changed = kn, True
            ke = [e for e in edges if not (isinstance(e, dict) and (e.get("from") in del_node_ids or e.get("to") in del_node_ids))]
            if len(ke) != len(edges):
                edges, changed = ke, True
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
                    changed = True
        if changed:
            d["nodes"] = nodes
            d["edges"] = edges
            try:
                db.execute("UPDATE canvases SET data=?, updated_at=? WHERE id=?",
                           (json.dumps(d, ensure_ascii=False), db.now(), r["id"]))
            except Exception:
                pass


@router.put("/api/canvases/{cid}/timeline")
async def save_timeline(cid: str, req: Request):
    """整体同步时间线：以传入 shots 顺序为准，做新增 / 更新 / 删除 / 重排。返回最新时间线数据。"""
    try:
        b = await req.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    items = b.get("shots") if isinstance(b, dict) else None
    if not isinstance(items, list):
        raise HTTPException(400, "缺少 shots 列表")
    row = db.one("SELECT * FROM canvases WHERE id=?", (cid,)) or {}
    scope = _resolve_scope(cid, row, str((b or {}).get("project_id") or ""))
    pid = scope.get("project_id") or ""
    if not pid:
        raise HTTPException(400, "无法确定所属项目（画布缺少 project_id / 来源）")

    existing = _scope_shots(scope)
    emap = {r["id"]: r for r in existing}
    incoming = []
    for it in items:
        if not isinstance(it, dict):
            continue
        sid = str(it.get("id") or "").strip()
        if sid and sid not in emap:
            sid = ""  # 不在当前范围的 id 当新镜头处理（不跨范围改写）
        incoming.append((sid, it))
    keep_ids = {sid for sid, _ in incoming if sid}
    deleted_ids = set(emap.keys()) - keep_ids
    deleted_rows = [emap[x] for x in deleted_ids]

    # 收集引用素材 id 一次查询
    ref_ids = []
    for sid, it in incoming:
        if isinstance(it.get("refs"), list):
            ref_ids.extend([str(x) for x in it["refs"] if x])
        else:
            old = emap.get(sid)
            if old:
                sl = _parse_slots(old.get("slots"))
                for k in ("img", "aud", "vid"):
                    ref_ids.extend([x for x in sl.get(k) if x])
        aid = str(it.get("assetId") or "").strip()
        if aid:
            ref_ids.append(aid)

    def _pick_script_id(payload_script):
        s = str(payload_script or "").strip()
        if s:
            return s
        if scope.get("script_id"):
            return scope["script_id"]
        first = db.one("SELECT id FROM scripts WHERE project_id=? ORDER BY created_at, rowid LIMIT 1", (pid,)) or {}
        return str(first.get("id") or "")

    # 预检新镜头是否需要项目剧本
    need_new = any(not sid for sid, _ in incoming)
    if need_new and not _pick_script_id(""):
        raise HTTPException(400, "项目还没有剧本，请先在短剧工作室创建剧本后再新建镜头")

    amap = _assets_by_ids(ref_ids, pid)
    updates = {}   # id -> fields for canvas node sync
    seq_by_script = {}
    first_ref_set = False
    now_ts = db.now()

    with db.tx() as c:
        if deleted_ids:
            for i in range(0, len(deleted_ids), 300):
                chunk = list(deleted_ids)[i:i + 300]
                q = ",".join("?" for _ in chunk)
                for tbl in ("shot_takes", "shot_keyframes", "shot_prompt_versions"):
                    try:
                        c.execute("DELETE FROM %s WHERE shot_id IN (%s)" % (tbl, q), tuple(chunk))
                    except Exception:
                        pass
                c.execute("DELETE FROM shots WHERE id IN (%s)" % q, tuple(chunk))

        for pos, (sid, it) in enumerate(incoming):
            old = emap.get(sid) if sid else None
            old_params = db.jload(old.get("params"), {}) if old else {}
            old_params = old_params if isinstance(old_params, dict) else {}
            old_tl = old_params.get("tl") if isinstance(old_params.get("tl"), dict) else {}

            # 基础字段（仅更新传入的字段；旧值兜底）
            title = str(it["title"] if "title" in it else ((old or {}).get("title") or ""))[:120]
            desc = str(it["description"] if "description" in it else ((old or {}).get("description") or ""))[:8000]
            camera = str(it["camera"] if "camera" in it else ((old or {}).get("camera") or ""))[:1000]
            scene = str(it["scene"] if "scene" in it else ((old or {}).get("scene") or ""))[:200]
            shot_size = str(it["shotSize"] if "shotSize" in it else (it.get("shot_size") if "shot_size" in it else ((old or {}).get("shot_size") or "")))[:80]
            dialogue = str(it["dialogue"] if "dialogue" in it else ((old or {}).get("dialogue") or ""))[:4000]
            prompt = str(it["prompt"] if "prompt" in it else ((old or {}).get("prompt") or ""))

            # 时长：已有镜头 + 传入值未变化 → 保留原值（不强行改写历史 6s/12s 数据）；有变化或新镜头 → 强制 1.5~5s
            old_dur = _one_decimal(_num((old or {}).get("duration"), 3.0)) if old else None
            if "duration" in it and it.get("duration") not in (None, ""):
                want = _one_decimal(_num(it.get("duration"), 3.0))
                if old and abs(want - old_dur) < 1e-6:
                    dur_val = old_dur
                else:
                    dur_val = _clamp_duration(want)
            elif old:
                dur_val = old_dur
            else:
                dur_val = 3.0
            dur_str = _dur_text(dur_val)

            # 时间线扩展信息
            tl_in = it.get("tl") if isinstance(it.get("tl"), dict) else {}
            res = str(tl_in.get("resolution") if "resolution" in tl_in else it.get("resolution") if "resolution" in it else (old_tl.get("resolution") or old_params.get("resolution") or "16:9"))
            if res not in RESOLUTION_IDS:
                res = "16:9"
            tr = str(tl_in.get("transition") if "transition" in tl_in else it.get("transition") if "transition" in it else (old_tl.get("transition") or "cut"))
            if tr not in TRANSITIONS:
                tr = "cut"
            locked = bool(tl_in.get("locked", it.get("locked", old_tl.get("locked", False))))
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
            params["tl"] = {"resolution": res, "transition": tr, "locked": locked, "reference": reference, "template": template}
            params_str = json.dumps(params, ensure_ascii=False)

            if old:
                script_id = str(old.get("script_id") or scope.get("script_id") or "")
                segment_id = str(old.get("segment_id") or "")
                key = script_id
                seq_by_script[key] = seq_by_script.get(key, 0) + 1
                idx_val = pos + 1 if scope["type"] != "project" else seq_by_script[key]
                c.execute(
                    "UPDATE shots SET idx=?, title=?, scene=?, shot_size=?, duration=?, description=?, dialogue=?, camera=?, prompt=?, params=?, slots=? WHERE id=?",
                    (idx_val, title, scene, shot_size, dur_str, desc, dialogue, camera, prompt, params_str, slots_str, old["id"]))
                updates[old["id"]] = {"idx": idx_val, "title": title, "description": desc, "prompt": prompt,
                                      "scene": scene, "shot_size": shot_size, "dialogue": dialogue}
            else:
                script_id = _pick_script_id(it.get("scriptId") or it.get("script_id") or "")
                segment_id = str(it.get("segmentId") or it.get("segment_id") or scope.get("segment_id") or "")
                key = script_id
                seq_by_script[key] = seq_by_script.get(key, 0) + 1
                idx_val = pos + 1 if scope["type"] != "project" else seq_by_script[key]
                nid = db.uid()
                c.execute(
                    "INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,scene,shot_size,duration,description,dialogue,camera,prompt,status,created_at,params,slots) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (nid, pid, script_id, segment_id, idx_val, title, scene, shot_size, dur_str, desc, dialogue,
                     camera, prompt, "idle", now_ts, params_str, slots_str))
                updates[nid] = {"idx": idx_val, "title": title, "description": desc, "prompt": prompt,
                                "scene": scene, "shot_size": shot_size, "dialogue": dialogue}

    # 同步白板画布里的分镜节点（字段 / 删除）
    try:
        _sync_canvas_nodes(pid, updates, deleted_ids)
    except Exception:
        pass
    # 知识库 / 项目系统联动
    try:
        from .. import kb_sync
        seen_sc = {str(u.get("script_id") or scope.get("script_id") or "") for u in existing}
        for sid_, it_ in incoming:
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
