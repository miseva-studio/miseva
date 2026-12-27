import json

from app import db


def _seed(client):
    p = client.post("/api/projects", json={"name": "时间线测试项目"}).json()
    pid = p["id"]
    u = db.uid(6)
    sc, seg, seg2, seg3 = "sc_" + u, "seg_" + u, "seg2_" + u, "seg3_" + u
    chr_, scn, aud = "achr_" + u, "ascn_" + u, "aaud_" + u
    sh1, sh2, shseg, shseg2 = "sh1_" + u, "sh2_" + u, "shseg_" + u, "shseg2_" + u
    take2, takeseg = "tk2_" + u, "tkseg_" + u
    cv_ep, cv_seg, cv_seg2, cv_seg3, cv_root = "cv_ep_" + sc, "cv_seg_" + seg, "cv_seg_" + seg2, "cv_seg_" + seg3, "cv_root_" + pid
    db.execute("INSERT INTO scripts(id,project_id,title,content,created_at,updated_at) VALUES(?,?,?,?,?,?)",
               (sc, pid, "第1集", "雨夜重逢", db.now(), db.now()))
    db.execute("INSERT INTO script_segments(id,project_id,script_id,idx,title,duration,content,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
               (seg, pid, sc, 1, "第一段", "4", "内容", "done", db.now()))
    db.execute("INSERT INTO script_segments(id,project_id,script_id,idx,title,duration,content,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
               (seg2, pid, sc, 2, "第二段", "5", "内容2", "done", db.now()))
    db.execute("INSERT INTO script_segments(id,project_id,script_id,idx,title,duration,content,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
               (seg3, pid, sc, 3, "第三段", "0", "内容3", "待制作", db.now()))
    db.execute("INSERT INTO assets(id,project_id,kind,name,path,created_at) VALUES(?,?,?,?,?,?)",
               (chr_, pid, "CHR", "林夏", "timeline_test/chr.png", db.now()))
    db.execute("INSERT INTO assets(id,project_id,kind,name,path,created_at) VALUES(?,?,?,?,?,?)",
               (scn, pid, "SCN", "雨夜街头", "timeline_test/scn.png", db.now()))
    db.execute("INSERT INTO assets(id,project_id,kind,name,path,created_at) VALUES(?,?,?,?,?,?)",
               (aud, pid, "audio", "雨声", "timeline_test/aud.wav", db.now()))
    db.execute("INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,duration,description,camera,status,slots,params,created_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (sh1, pid, sc, "", 1, "镜头一", "6", "雨夜街头", "推近", "idle",
                json.dumps({"img": [chr_, "", "", "", "", "", "", "", ""], "aud": ["", "", ""], "vid": ["", "", ""]}),
                json.dumps({"tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}), db.now()))
    db.execute("INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,duration,description,camera,status,slots,params,created_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (sh2, pid, sc, "", 2, "镜头二", "3", "对视", "固定", "done", "{}",
                json.dumps({"tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}), db.now()))
    db.execute("INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,duration,description,camera,status,slots,params,created_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (shseg, pid, sc, seg, 1, "分段镜头", "4", "分段", "", "idle", "{}", "{}", db.now()))
    db.execute("INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,duration,description,camera,status,slots,params,created_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (shseg2, pid, sc, seg2, 1, "第二段镜头", "5", "第二段画面", "", "idle", "{}", "{}", db.now()))
    # 成片 takes：sh2 有已完成的精选成片；shseg 有带 take 的镜头（用于删除备份恢复）
    db.execute("INSERT INTO shot_takes(id,shot_id,project_id,number,asset_id,file,url,source,duration,status,chosen,starred,shelved,prompt,created_at,updated_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (take2, sh2, pid, 1, "", "", "/media/timeline_test/take2.mp4", "local", 5, "done", 1, 0, 0, "", db.now(), db.now()))
    db.execute("INSERT INTO shot_takes(id,shot_id,project_id,number,asset_id,file,url,source,duration,status,chosen,starred,shelved,prompt,created_at,updated_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (takeseg, shseg, pid, 1, "", "", "/media/timeline_test/takeseg.mp4", "local", 4, "done", 1, 0, 0, "", db.now(), db.now()))
    nodes_ep = [{"id": "ns_" + sc, "type": "script", "scriptId": sc, "title": "第1集"},
                {"id": "sf_" + seg, "type": "folder", "folderKind": "segment", "segmentId": seg},
                {"id": "sf_" + seg2, "type": "folder", "folderKind": "segment", "segmentId": seg2},
                {"id": "sf_" + seg3, "type": "folder", "folderKind": "segment", "segmentId": seg3},
                {"id": "nh_" + sh1, "type": "shot", "shotId": sh1, "idx": 1, "title": "镜头一", "description": "雨夜街头"},
                {"id": "nh_" + sh2, "type": "shot", "shotId": sh2, "idx": 2, "title": "镜头二", "description": "对视"}]
    nodes_seg = [{"id": "sg_" + seg, "type": "text", "segmentId": seg, "name": "第1段 · 段落正文", "text": "内容"},
                 {"id": "nh_" + shseg, "type": "shot", "shotId": shseg, "segmentId": seg, "idx": 1, "title": "分段镜头", "description": "分段"}]
    edges_seg = [{"id": "e_sg_" + seg + "_nh_" + shseg, "from": "sg_" + seg, "to": "nh_" + shseg}]
    nodes_seg2 = [{"id": "sg_" + seg2, "type": "text", "segmentId": seg2, "name": "第2段 · 段落正文", "text": "内容2"}]
    nodes_seg3 = [{"id": "sg_" + seg3, "type": "text", "segmentId": seg3, "name": "第3段 · 段落正文", "text": "内容3"}]
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               (cv_ep, pid, "第1集 · 画布", "script", sc, json.dumps({"nodes": nodes_ep, "edges": []}, ensure_ascii=False), db.now(), db.now()))
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               (cv_seg, pid, "第1段 · 分段画布", "segment", seg, json.dumps({"nodes": nodes_seg, "edges": edges_seg}, ensure_ascii=False), db.now(), db.now()))
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               (cv_seg2, pid, "第2段 · 分段画布", "segment", seg2, json.dumps({"nodes": nodes_seg2, "edges": []}, ensure_ascii=False), db.now(), db.now()))
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               (cv_seg3, pid, "第3段 · 分段画布", "segment", seg3, json.dumps({"nodes": nodes_seg3, "edges": []}, ensure_ascii=False), db.now(), db.now()))
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               (cv_root, pid, "项目 · 画布", "project", pid, json.dumps({"nodes": [], "edges": []}), db.now(), db.now()))
    return {"pid": pid, "sc": sc, "seg": seg, "seg2": seg2, "seg3": seg3, "chr": chr_, "scn": scn, "aud": aud,
            "sh1": sh1, "sh2": sh2, "shseg": shseg, "shseg2": shseg2,
            "take2": take2, "takeseg": takeseg,
            "cv_ep": cv_ep, "cv_seg": cv_seg, "cv_seg2": cv_seg2, "cv_seg3": cv_seg3, "cv_root": cv_root}


def _canvas_nodes(cid):
    cv = db.one("SELECT data FROM canvases WHERE id=?", (cid,)) or {}
    try:
        return json.loads(cv.get("data") or "{}")
    except Exception:
        return {}


def test_timeline_get_scope_and_takes(client):
    x = _seed(client)
    r = client.get("/api/canvases/" + x["cv_ep"] + "/timeline")
    assert r.status_code == 200
    d = r.json()
    assert d["scope"] == "script" and d["projectId"] == x["pid"] and d["scriptTitle"] == "第1集"
    assert d["editable"] is True
    # 按分段分组：第一段 → 第二段 → 未分配
    ids = [s["id"] for s in d["shots"]]
    assert ids == [x["shseg"], x["shseg2"], x["sh1"], x["sh2"]]
    assert [g["id"] for g in d["segments"]] == [x["seg"], x["seg2"], x["seg3"]]
    seg_by = {g["id"]: g for g in d["segments"]}
    assert seg_by[x["seg"]]["shotId"] == x["shseg"] and seg_by[x["seg3"]]["shotId"] == ""
    by = {s["id"]: s for s in d["shots"]}
    sh1 = by[x["sh1"]]
    assert sh1["duration"] == 6.0 and sh1["status"] == "pending"
    assert sh1["refs"][0]["assetId"] == x["chr"] and sh1["tl"]["resolution"] == "16:9"
    assert by[x["sh2"]]["status"] == "success"
    # 成片缩略图/预览：查询 shot_takes
    assert by[x["sh2"]]["previewVideo"] == "/media/timeline_test/take2.mp4"
    assert by[x["sh2"]]["takeCount"] == 1
    assert by[x["sh1"]]["previewVideo"] == "" and by[x["sh1"]]["takeCount"] == 0
    assert any(a["id"] == x["chr"] for a in d["assets"]["characters"])
    assert any(a["id"] == x["scn"] for a in d["assets"]["scenes"]) and len(d["assets"]["props"]) == 0
    assert any(t["group"] == "运镜" for t in d["promptTemplates"])
    assert d["limits"]["durationMin"] == 0.1 and d["limits"]["durationMax"] == 3600.0
    assert d["limits"]["recommendedMin"] == 10 and d["limits"]["recommendedMax"] == 15
    assert isinstance(d["version"], str) and d["version"]
    r2 = client.get("/api/canvases/" + x["cv_seg"] + "/timeline")
    assert [s["id"] for s in r2.json()["shots"]] == [x["shseg"]]


def test_timeline_put_explicit_update_never_diff_deletes(client):
    x = _seed(client)
    v1 = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()["version"]
    body = {"project_id": x["pid"], "base_version": v1, "shots": [
        {"id": x["sh2"], "title": "镜头二改", "duration": 8,
         "refs": [x["scn"], x["aud"]],
         "tl": {"resolution": "9:16", "transition": "fade", "locked": False, "reference": True}},
    ]}
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    by = {s["id"]: s for s in out["shots"]}
    # 未传入的镜头一个都不能被差集删除
    assert set(by.keys()) == {x["sh1"], x["sh2"], x["shseg"], x["shseg2"]}
    assert by[x["sh2"]]["title"] == "镜头二改" and by[x["sh2"]]["duration"] == 8.0
    assert by[x["sh2"]]["tl"]["transition"] == "fade" and by[x["sh2"]]["tl"]["reference"] is True
    assert by[x["sh2"]]["slots"]["img"][0] == x["scn"] and by[x["sh2"]]["slots"]["aud"][0] == x["aud"]
    # 不跨段重排：分段镜头各自保持 idx=1，未被改动
    assert by[x["shseg"]]["idx"] == 1 and by[x["shseg2"]]["idx"] == 1
    assert db.one("SELECT idx FROM shots WHERE id=?", (x["shseg"],))["idx"] == 1
    assert out["version"] != v1


def test_timeline_put_explicit_delete_and_backup_restore(client):
    x = _seed(client)
    v1 = client.get("/api/canvases/" + x["cv_seg"] + "/timeline").json()["version"]
    # 显式删除：deleted_ids 才删除；备份完整保存 takes 等
    r = client.put("/api/canvases/" + x["cv_seg"] + "/timeline",
                   json={"project_id": x["pid"], "base_version": v1, "shots": [], "deleted_ids": [x["shseg"]]})
    assert r.status_code == 200, r.text
    assert r.json()["shots"] == []
    assert db.one("SELECT id FROM shots WHERE id=?", (x["shseg"],)) is None
    assert db.one("SELECT id FROM shot_takes WHERE id=?", (x["takeseg"],)) is None
    # 画布节点被清理
    nodes = _canvas_nodes(x["cv_seg"]).get("nodes") or []
    assert not any(n.get("id") == "nh_" + x["shseg"] for n in nodes)
    # 删除备份可查询，且不属于自由画布/时间线快照
    trash = client.get("/api/canvases/" + x["cv_seg"] + "/snapshots?kind=trash").json()
    assert len(trash) == 1 and trash[0]["kind"] == "trash"
    assert client.get("/api/canvases/" + x["cv_seg"] + "/snapshots").json() == []
    assert client.get("/api/canvases/" + x["cv_seg"] + "/snapshots?kind=timeline").json() == []
    # 恢复删除备份：shots + takes 一起回来，并补回画布节点
    rid = trash[0]["id"]
    rr = client.post("/api/canvases/" + x["cv_seg"] + "/timeline/trash/" + rid + "/restore")
    assert rr.status_code == 200, rr.text
    assert [s["id"] for s in rr.json()["shots"]] == [x["shseg"]]
    row = db.one("SELECT * FROM shots WHERE id=?", (x["shseg"],))
    assert row and row["segment_id"] == x["seg"]
    assert db.one("SELECT id FROM shot_takes WHERE id=?", (x["takeseg"],)) is not None
    nodes = _canvas_nodes(x["cv_seg"]).get("nodes") or []
    assert any(n.get("id") == "nh_" + x["shseg"] for n in nodes)


def test_timeline_put_new_shot_creates_seg_canvas_node(client):
    x = _seed(client)
    v1 = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()["version"]
    body = {"project_id": x["pid"], "base_version": v1, "shots": [
        {"title": "新建镜头", "duration": 12, "description": "新画面", "camera": "环绕", "refs": [x["chr"]],
         "segmentId": x["seg3"], "tl": {"resolution": "1:1", "transition": "fade", "locked": False, "reference": True}},
    ]}
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline", json=body)
    assert r.status_code == 200, r.text
    by = {s["title"]: s for s in r.json()["shots"]}
    created = by["新建镜头"]
    # 时长不限制（12s 原样保留，不是 5s）；归属到指定空分段
    assert created["duration"] == 12.0
    assert created["segmentId"] == x["seg3"] and created["idx"] == 1
    assert created["refs"][0]["assetId"] == x["chr"]
    row = db.one("SELECT * FROM shots WHERE id=?", (created["id"],))
    assert row["project_id"] == x["pid"] and row["script_id"] == x["sc"] and row["segment_id"] == x["seg3"]
    assert row["duration"] == "12"
    p = db.jload(row["params"], {})
    assert p["tl"]["resolution"] == "1:1" and p["tl"]["transition"] == "fade"
    # cv_seg3 自由画布上出现 nh_<newId> 节点与 sg_ 连线
    seg_data = _canvas_nodes(x["cv_seg3"])
    assert any(n.get("id") == "nh_" + created["id"] for n in seg_data["nodes"])
    assert any(e.get("from") == "sg_" + x["seg3"] and e.get("to") == "nh_" + created["id"] for e in seg_data["edges"])
    # 其它分段不受影响
    assert db.one("SELECT idx FROM shots WHERE id=?", (x["shseg"],))["idx"] == 1
    # 锁定的 1 分段 1 分镜约束：分段已被占用时显式指定会 400；全部分段已占时新建（未指定分段）也 400
    r2 = client.put("/api/canvases/" + x["cv_ep"] + "/timeline", json={
        "project_id": x["pid"], "shots": [{"title": "冲突镜头", "duration": 10, "segmentId": x["seg"]}]})
    assert r2.status_code == 400
    r3 = client.put("/api/canvases/" + x["cv_ep"] + "/timeline", json={
        "project_id": x["pid"], "shots": [{"title": "无段可放", "duration": 10}]})
    assert r3.status_code == 400


def test_timeline_put_seg_canvas_prompt_sync_and_no_duration_limit(client):
    x = _seed(client)
    v1 = client.get("/api/canvases/" + x["cv_seg"] + "/timeline").json()["version"]
    # 旧 prompt 为空；只改 description 且 prompt 原样回传 → prompt 跟随 description；时长 8.5 原样保存
    body = {"project_id": x["pid"], "base_version": v1, "shots": [
        {"id": x["shseg"], "description": "新的画面描述", "prompt": "", "duration": 8.5,
         "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}},
    ]}
    r = client.put("/api/canvases/" + x["cv_seg"] + "/timeline", json=body)
    assert r.status_code == 200, r.text
    out = r.json()["shots"]
    assert [s["id"] for s in out][0] == x["shseg"]
    assert out[0]["prompt"] == "新的画面描述"
    assert out[0]["duration"] == 8.5
    # 画布节点字段（prompt / description）同步
    nodes = _canvas_nodes(x["cv_seg"])["nodes"]
    n = [z for z in nodes if z.get("id") == "nh_" + x["shseg"]][0]
    assert n["prompt"] == "新的画面描述" and n["description"] == "新的画面描述"
    # 空分段 cv_seg3 新建 25s 长镜头：不夹紧，创建节点
    v3 = client.get("/api/canvases/" + x["cv_seg3"] + "/timeline").json()["version"]
    r3 = client.put("/api/canvases/" + x["cv_seg3"] + "/timeline", json={
        "project_id": x["pid"], "base_version": v3, "shots": [
            {"title": "长镜头", "duration": 25, "description": "长镜头画面",
             "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r3.status_code == 200, r3.text
    by = {s["title"]: s for s in r3.json()["shots"]}
    assert by["长镜头"]["duration"] == 25.0 and by["长镜头"]["segmentId"] == x["seg3"]
    assert any(z.get("id") == "nh_" + by["长镜头"]["id"] for z in _canvas_nodes(x["cv_seg3"])["nodes"])
    # 已有分镜的分段不能重复新建
    r4 = client.put("/api/canvases/" + x["cv_seg"] + "/timeline", json={
        "project_id": x["pid"], "shots": [{"title": "重复", "duration": 10}]})
    assert r4.status_code == 400


def test_timeline_put_duration_unrestricted(client):
    x = _seed(client)
    v1 = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()["version"]
    body = {"project_id": x["pid"], "base_version": v1, "shots": [
        {"id": x["sh1"], "duration": 0.5, "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}},
        {"id": x["sh2"], "duration": 30, "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}},
    ]}
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline", json=body)
    assert r.status_code == 200, r.text
    by = {s["id"]: s for s in r.json()["shots"]}
    assert by[x["sh1"]]["duration"] == 0.5
    assert by[x["sh2"]]["duration"] == 30.0
    # 未改动的历史 4s / 5s 保留
    assert by[x["shseg"]]["duration"] == 4.0 and by[x["shseg2"]]["duration"] == 5.0


def test_timeline_put_optimistic_lock_conflict(client):
    x = _seed(client)
    d = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()
    v1 = d["version"]
    shots = [{"id": s["id"], "title": s["title"], "duration": s["duration"],
              "refs": [r["assetId"] for r in s["refs"]], "tl": s["tl"]} for s in d["shots"]]
    # A 新建镜头成功
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                   json={"project_id": x["pid"], "base_version": v1,
                         "shots": shots + [{"title": "A 新镜头", "duration": 10, "segmentId": x["seg3"],
                                            "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r.status_code == 200
    # B 仍用旧版本修改另一镜头 → 409，不覆盖 A 的新镜头
    r2 = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                    json={"project_id": x["pid"], "base_version": v1,
                          "shots": [{"id": x["sh1"], "title": "B 改标题", "duration": 6,
                                     "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r2.status_code == 409
    assert db.one("SELECT id FROM shots WHERE title=?", ("A 新镜头",)) is not None
    assert db.one("SELECT title FROM shots WHERE id=?", (x["sh1"],))["title"] == "镜头一"
    # force 可强制覆盖；之后用新版本号可正常保存
    r3 = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                    json={"project_id": x["pid"], "base_version": v1, "force": True,
                          "shots": [{"id": x["sh1"], "title": "B 改标题", "duration": 6,
                                     "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r3.status_code == 200
    v2 = r3.json()["version"]
    r4 = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                    json={"project_id": x["pid"], "base_version": v2,
                          "shots": [{"id": x["sh1"], "title": "B 再改", "duration": 6,
                                     "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r4.status_code == 200


def test_timeline_locked_shot_rejects_duration_change_and_delete(client):
    x = _seed(client)
    d = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()
    v = d["version"]
    # 锁定 sh1
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                   json={"project_id": x["pid"], "base_version": v, "shots": [
                       {"id": x["sh1"], "title": "镜头一", "duration": 6,
                        "tl": {"resolution": "16:9", "transition": "cut", "locked": True, "reference": False}}]})
    assert r.status_code == 200
    v = r.json()["version"]
    assert {s["id"]: s for s in r.json()["shots"]}[x["sh1"]]["tl"]["locked"] is True
    # 锁定状态下改时长 + 尝试删除：均不生效
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                   json={"project_id": x["pid"], "base_version": v, "deleted_ids": [x["sh1"]], "shots": [
                       {"id": x["sh1"], "title": "镜头一", "duration": 30,
                        "tl": {"resolution": "16:9", "transition": "cut", "locked": True, "reference": False}}]})
    assert r.status_code == 200
    row = db.one("SELECT * FROM shots WHERE id=?", (x["sh1"],))
    assert row is not None and row["duration"] == "6"
    # 显式解锁后可改时长
    v = r.json()["version"]
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                   json={"project_id": x["pid"], "base_version": v, "shots": [
                       {"id": x["sh1"], "title": "镜头一", "duration": 20,
                        "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r.status_code == 200
    assert db.one("SELECT duration FROM shots WHERE id=?", (x["sh1"],))["duration"] == "20"


def test_timeline_move_shot_to_another_segment_migrates_node(client):
    x = _seed(client)
    d = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()
    v = d["version"]
    # 把未分配的 sh1 分配到空分段 seg3
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                   json={"project_id": x["pid"], "base_version": v, "shots": [
                       {"id": x["sh1"], "title": "镜头一", "duration": 6, "segmentId": x["seg3"],
                        "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r.status_code == 200, r.text
    by = {s["id"]: s for s in r.json()["shots"]}
    assert by[x["sh1"]]["segmentId"] == x["seg3"]
    assert by[x["sh1"]]["idx"] == 1  # 空分段，首镜
    assert db.one("SELECT segment_id FROM shots WHERE id=?", (x["sh1"],))["segment_id"] == x["seg3"]
    seg3_nodes = _canvas_nodes(x["cv_seg3"])["nodes"]
    assert any(n.get("id") == "nh_" + x["sh1"] for n in seg3_nodes)
    assert any(e.get("from") == "sg_" + x["seg3"] and e.get("to") == "nh_" + x["sh1"]
               for e in _canvas_nodes(x["cv_seg3"])["edges"])
    # 分配到已被占用的分段（seg2 已有 shseg2）→ 400
    r2 = client.put("/api/canvases/" + x["cv_ep"] + "/timeline",
                    json={"project_id": x["pid"], "shots": [
                        {"id": x["sh2"], "title": "镜头二", "duration": 3, "segmentId": x["seg2"],
                         "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}}]})
    assert r2.status_code == 400


def test_timeline_project_scope_is_readonly(client):
    x = _seed(client)
    r = client.get("/api/canvases/" + x["cv_root"] + "/timeline")
    assert r.status_code == 200
    d = r.json()
    assert d["scope"] == "project" and d["editable"] is False
    assert len(d["shots"]) == 4 and len(d["segments"]) == 3
    assert [s["id"] for s in d["shots"]][0] == x["shseg"]
    r2 = client.put("/api/canvases/" + x["cv_root"] + "/timeline", json={"shots": []})
    assert r2.status_code == 400


def test_snapshot_kind_isolation_and_quota(client):
    x = _seed(client)
    cid = x["cv_ep"]
    # 自由画布快照（含节点）
    rb = client.post("/api/canvases/" + cid + "/snapshots",
                     json={"title": "自由画布快照", "nodes": [{"id": "n1"}, {"id": "n2"}], "edges": [{"id": "e1"}]})
    assert rb.status_code == 200 and rb.json()["kind"] == "board"
    board_id = rb.json()["id"]
    # 时间线快照（nodes 为空）
    tl = client.get("/api/canvases/" + cid + "/timeline").json()
    rt = client.post("/api/canvases/" + cid + "/snapshots",
                     json={"title": "时间线快照", "nodes": [], "edges": [], "timeline": {"shots": tl["shots"], "view": {"pps": 96}}})
    assert rt.status_code == 200 and rt.json()["kind"] == "timeline" and rt.json()["shots_count"] == 4
    # 默认（board）列表不包含时间线快照，避免恢复时把自由画布清空
    lst = client.get("/api/canvases/" + cid + "/snapshots").json()
    assert [s["id"] for s in lst] == [board_id] and lst[0]["kind"] == "board"
    lst_tl = client.get("/api/canvases/" + cid + "/snapshots?kind=timeline").json()
    assert len(lst_tl) == 1 and lst_tl[0]["kind"] == "timeline" and lst_tl[0]["shots_count"] == 4
    one = client.get("/api/canvas-snapshots/" + board_id).json()
    assert one["kind"] == "board" and len(one["nodes"]) == 2 and one["timeline"] is None
    one_tl = client.get("/api/canvas-snapshots/" + rt.json()["id"]).json()
    assert one_tl["timeline"]["shots"][0]["id"] == x["shseg"]
    # 配额分开：再存 22 个自由画布快照 → board 只留 20 条，时间线快照仍在
    for i in range(22):
        client.post("/api/canvases/" + cid + "/snapshots",
                    json={"title": "board %d" % i, "nodes": [{"id": "n%d" % i}], "edges": []})
    boards = client.get("/api/canvases/" + cid + "/snapshots").json()
    assert len(boards) == 20 and all(s["kind"] == "board" for s in boards)
    still = client.get("/api/canvases/" + cid + "/snapshots?kind=timeline").json()
    assert len(still) == 1 and still[0]["id"] == rt.json()["id"]
