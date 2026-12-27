import json

from app import db


def _seed(client):
    p = client.post("/api/projects", json={"name": "时间线测试项目"}).json()
    pid = p["id"]
    u = db.uid(6)
    sc, seg = "sc_" + u, "seg_" + u
    chr_, scn, aud = "achr_" + u, "ascn_" + u, "aaud_" + u
    sh1, sh2, shseg = "sh1_" + u, "sh2_" + u, "shseg_" + u
    cv_ep, cv_seg = "cv_ep_" + sc, "cv_seg_" + seg
    db.execute("INSERT INTO scripts(id,project_id,title,content,created_at,updated_at) VALUES(?,?,?,?,?,?)",
               (sc, pid, "第1集", "雨夜重逢", db.now(), db.now()))
    db.execute("INSERT INTO script_segments(id,project_id,script_id,idx,title,duration,content,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
               (seg, pid, sc, 1, "第一段", "4", "内容", "done", db.now()))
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
               (sh2, pid, sc, "", 2, "镜头二", "3", "对视", "固定", "done", "{}", "{}", db.now()))
    db.execute("INSERT INTO shots(id,project_id,script_id,segment_id,idx,title,duration,description,camera,status,slots,params,created_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (shseg, pid, sc, seg, 1, "分段镜头", "4", "分段", "", "idle", "{}", "{}", db.now()))
    nodes = [{"id": "nh_" + sh1, "type": "shot", "shotId": sh1, "idx": 1, "title": "镜头一", "description": "雨夜街头"},
             {"id": "nh_" + sh2, "type": "shot", "shotId": sh2, "idx": 2, "title": "镜头二", "description": "对视"},
             {"id": "nh_" + shseg, "type": "shot", "shotId": shseg, "idx": 3, "title": "分段镜头", "description": "分段"}]
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               (cv_ep, pid, "第1集 · 画布", "script", sc, json.dumps({"nodes": nodes, "edges": []}, ensure_ascii=False), db.now(), db.now()))
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               (cv_seg, pid, "第1段 · 分段画布", "segment", seg, json.dumps({"nodes": [], "edges": []}), db.now(), db.now()))
    return {"pid": pid, "sc": sc, "seg": seg, "chr": chr_, "scn": scn, "aud": aud,
            "sh1": sh1, "sh2": sh2, "shseg": shseg, "cv_ep": cv_ep, "cv_seg": cv_seg}


def test_timeline_get_scope_and_assets(client):
    x = _seed(client)
    r = client.get("/api/canvases/" + x["cv_ep"] + "/timeline")
    assert r.status_code == 200
    d = r.json()
    assert d["scope"] == "script" and d["projectId"] == x["pid"] and d["scriptTitle"] == "第1集"
    ids = [s["id"] for s in d["shots"]]
    assert set(ids) == {x["sh1"], x["sh2"], x["shseg"]} and ids[0] == x["sh1"]
    by = {s["id"]: s for s in d["shots"]}
    sh1 = by[x["sh1"]]
    assert sh1["duration"] == 6.0 and sh1["status"] == "pending"
    assert sh1["refs"][0]["assetId"] == x["chr"] and sh1["tl"]["resolution"] == "16:9"
    assert by[x["sh2"]]["status"] == "success"
    assert any(a["id"] == x["chr"] for a in d["assets"]["characters"])
    assert any(a["id"] == x["scn"] for a in d["assets"]["scenes"]) and len(d["assets"]["props"]) == 0
    assert any(t["group"] == "运镜" for t in d["promptTemplates"])
    assert d["limits"] == {"durationMin": 1.5, "durationMax": 5.0}
    r2 = client.get("/api/canvases/" + x["cv_seg"] + "/timeline")
    assert [s["id"] for s in r2.json()["shots"]] == [x["shseg"]]


def test_timeline_put_crud_reorder_bind_and_canvas_sync(client):
    x = _seed(client)
    body = {"project_id": x["pid"], "shots": [
        {"id": x["sh2"], "title": "镜头二改", "duration": 3, "refs": [x["scn"], x["aud"]],
         "tl": {"resolution": "9:16", "transition": "fade", "locked": True, "reference": True}},
        {"id": x["sh1"], "title": "镜头一", "duration": 6, "refs": [x["chr"]],
         "tl": {"resolution": "16:9", "transition": "cut", "locked": False, "reference": False}},
        {"title": "新建镜头", "duration": 9, "description": "新画面", "camera": "环绕", "refs": [x["chr"]],
         "tl": {"resolution": "1:1", "transition": "fade", "locked": False, "reference": True}},
    ]}
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline", json=body)
    assert r.status_code == 200, r.text
    out = r.json()["shots"]
    assert len(out) == 3
    assert out[0]["id"] == x["sh2"] and out[0]["idx"] == 1 and out[0]["tl"]["transition"] == "fade"
    assert out[0]["tl"]["locked"] is True and out[0]["tl"]["reference"] is True
    assert out[1]["id"] == x["sh1"] and out[1]["duration"] == 6.0 and out[1]["idx"] == 2
    assert out[2]["title"] == "新建镜头" and out[2]["duration"] == 5.0 and out[2]["idx"] == 3
    assert out[2]["tl"]["reference"] is False  # 参考镜头单选
    sl = out[0]["slots"]
    assert sl["img"][0] == x["scn"] and sl["aud"][0] == x["aud"]
    assert out[2]["refs"][0]["assetId"] == x["chr"]
    assert db.one("SELECT id FROM shots WHERE id=?", (x["shseg"],)) is None
    row = db.one("SELECT * FROM shots WHERE id=?", (out[2]["id"],))
    assert row and row["project_id"] == x["pid"] and row["script_id"] == x["sc"] and row["duration"] == "5"
    p = db.jload(row["params"], {})
    assert p["tl"]["resolution"] == "1:1" and p["tl"]["transition"] == "fade"
    # 四层画布节点同步：字段/序号更新 + 被删镜头节点与连线清理
    cv = db.one("SELECT data FROM canvases WHERE id=?", (x["cv_ep"],))
    nodes = json.loads(cv["data"])["nodes"]
    m = {n.get("shotId"): n for n in nodes if n.get("type") == "shot"}
    assert m[x["sh2"]]["title"] == "镜头二改" and m[x["sh2"]]["idx"] == 1
    assert m[x["sh1"]]["idx"] == 2
    assert x["shseg"] not in m


def test_timeline_snapshot_roundtrip(client):
    x = _seed(client)
    tl = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()
    snap = {"shots": tl["shots"], "view": {"pps": 96}}
    r = client.post("/api/canvases/" + x["cv_ep"] + "/snapshots", json={"title": "时间线快照", "nodes": [], "edges": [], "timeline": snap})
    assert r.status_code == 200 and r.json()["shots_count"] == 3
    sid = r.json()["id"]
    lst = client.get("/api/canvases/" + x["cv_ep"] + "/snapshots").json()
    assert lst and lst[0]["kind"] == "timeline" and lst[0]["shots_count"] == 3
    one = client.get("/api/canvas-snapshots/" + sid).json()
    assert one["timeline"]["shots"][0]["id"] == x["sh1"]
    client.delete("/api/canvas-snapshots/" + sid)


def test_timeline_duration_clamp_on_new_only(client):
    x = _seed(client)
    d = client.get("/api/canvases/" + x["cv_ep"] + "/timeline").json()
    shots = []
    for s in d["shots"]:
        if s["id"] == x["sh2"]:
            s["duration"] = 0.5
        shots.append({"id": s["id"], "title": s["title"], "duration": s["duration"],
                      "refs": [r["assetId"] for r in s["refs"]], "tl": s["tl"]})
    r = client.put("/api/canvases/" + x["cv_ep"] + "/timeline", json={"shots": shots})
    out = r.json()["shots"]
    by = {s["id"]: s for s in out}
    assert by[x["sh2"]]["duration"] == 1.5
    assert by[x["sh1"]]["duration"] == 6.0  # 未改动的历史时长保留
