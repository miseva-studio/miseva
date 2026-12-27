"""移动端聚合接口 / 鉴权媒体流（含 Range）测试。"""
import os

import pytest


def test_bootstrap_and_project_summary(client):
    r = client.get("/api/mobile/bootstrap")
    assert r.status_code == 200
    d = r.json()
    for k in ("instance", "system", "comfy", "dispatch", "tasks_summary", "review_pending",
              "recent_projects", "recent_assets", "push_configured"):
        assert k in d, k
    assert d["push_configured"] is False
    assert "online" in d["comfy"] and "paused" in d["dispatch"]
    for k in ("gpu_name", "vram_used_mb", "vram_total_mb", "cpu_percent", "mem_percent", "disk_free_gb"):
        assert k in d["system"]
    assert isinstance(d["recent_projects"], list) and isinstance(d["recent_assets"], list)
    # 临时项目摘要
    from app import db
    pid = "p_mobile_test"
    db.execute("INSERT OR REPLACE INTO projects(id,name,description,created_at,updated_at) VALUES(?,?,?,?,?)", (pid, "移动测试", "", db.now(), db.now()))
    try:
        r2 = client.get("/api/mobile/project-summary/" + pid)
        assert r2.status_code == 200
        s = r2.json()
        assert s["project_id"] == pid and s["shot_count"] == 0 and s["segment_count"] == 0
    finally:
        db.execute("DELETE FROM projects WHERE id=?", (pid,))
    assert client.get("/api/mobile/project-summary/nope_missing").status_code == 404


def test_review_queue_pagination(client):
    from app import db
    now = db.now()
    pid = "p_rq_test"
    db.execute("INSERT OR REPLACE INTO projects(id,name,description,created_at,updated_at) VALUES(?,?,?,?,?)", (pid, "审片队列", "", now, now))
    ids = []
    try:
        for i in range(3):
            sid = "sh_rq_%d" % i
            tid = "tk_rq_%d" % i
            ids.append((sid, tid))
            db.execute("INSERT OR REPLACE INTO shots(id,project_id,script_id,segment_id,idx,title,prompt,status,params,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                       (sid, pid, "", "seg_rq_1" if i == 0 else "", i, "镜头%d" % i, "prompt %d" % i, "idle", '{"review":"pending"}', now))
            db.execute("INSERT OR REPLACE INTO shot_takes(id,shot_id,project_id,number,file,url,duration,status,chosen,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                       (tid, sid, pid, 1, "x/%s.mp4" % tid, "/media/x/%s.mp4" % tid, 4.5, "done", 1, now, now))
        r = client.get("/api/mobile/review-queue?project_id=%s&limit=2&offset=0" % pid)
        assert r.status_code == 200
        d = r.json()
        assert d["total"] == 3 and len(d["items"]) == 2 and d["has_more"] is True
        it = d["items"][0]
        for k in ("id", "shot_no", "title", "prompt_summary", "thumb", "take_duration", "review_state"):
            assert k in it, k
        assert it["thumb"] == "/api/media/shot-thumb/" + it["id"]
        r2 = client.get("/api/mobile/review-queue?project_id=%s&limit=2&offset=2" % pid).json()
        assert len(r2["items"]) == 1 and r2["has_more"] is False
    finally:
        for sid, tid in ids:
            db.execute("DELETE FROM shots WHERE id=?", (sid,))
            db.execute("DELETE FROM shot_takes WHERE id=?", (tid,))
        db.execute("DELETE FROM projects WHERE id=?", (pid,))


def test_media_asset_range_and_traversal(client):
    from app import config as cfg, db
    os.makedirs(cfg.ASSET_DIR, exist_ok=True)
    fp = os.path.join(cfg.ASSET_DIR, "range_test_mobile.bin")
    payload = bytes(range(256)) * 10
    with open(fp, "wb") as f:
        f.write(payload)
    aid = "a_range_test"
    now = db.now()
    db.execute("INSERT OR REPLACE INTO assets(id,project_id,kind,name,path,prompt,meta,created_at) VALUES(?,?,?,?,?,?,?,?)",
               (aid, "", "image", "range", "range_test_mobile.bin", "", "{}", now))
    try:
        r = client.get("/api/media/asset/" + aid)
        assert r.status_code == 200 and r.content == payload
        r2 = client.get("/api/media/asset/" + aid, headers={"Range": "bytes=100-199"})
        assert r2.status_code == 206
        assert r2.headers.get("content-range") == "bytes 100-199/%d" % len(payload)
        assert r2.content == payload[100:200]
        r3 = client.get("/api/media/asset/" + aid, headers={"Range": "bytes=2460-"})
        assert r3.status_code == 206 and r3.headers.get("content-range") == "bytes 2460-2559/2560"
        assert r3.content == payload[2460:]
        # 路径穿越 / 越界一律 400 或 404
        for bad in ("../app.db", "/etc/passwd", os.path.join(cfg.DATA_DIR, "app.db"), "..\\app.db", "a/../../app.db"):
            db.execute("UPDATE assets SET path=? WHERE id=?", (bad, aid))
            rr = client.get("/api/media/asset/" + aid)
            assert rr.status_code in (400, 403, 404), (bad, rr.status_code)
        assert client.get("/api/media/asset/no_such_asset").status_code == 404
    finally:
        db.execute("DELETE FROM assets WHERE id=?", (aid,))
        try:
            os.remove(fp)
        except Exception:
            pass


def test_media_comfy_view_validation(client):
    assert client.get("/api/media/comfy-view").status_code == 400
    for q in ("filename=../etc/passwd", "filename=/etc/passwd", "filename=a.png&subfolder=../../x",
              "filename=a.png&subfolder=/abs", "filename=..%5Cwin.png"):
        r = client.get("/api/media/comfy-view?" + q)
        assert r.status_code == 400, (q, r.status_code)


def test_media_shot_thumb_requires_shot(client):
    assert client.get("/api/media/shot-thumb/no_such_shot").status_code == 404


def test_push_register_requires_token(client):
    from app.routers import mobile_auth as ma
    import hashlib, secrets, time
    from app import db
    ma._RL.clear()
    db.execute("DELETE FROM app_devices")
    token = "mva_push_test_" + secrets.token_hex(4)
    now = db.now()
    db.execute("INSERT INTO app_devices(id,instance_id,token_hash,name,platform,role,scopes_json,created_at,last_seen_at,last_ip,revoked_at) VALUES(?,?,?,?,?,?,?,?,?,?,0)",
               ("dev_push_t", ma.instance_id(), hashlib.sha256(token.encode()).hexdigest(), "推送机", "android", "operator", "{}", now, now, "127.0.0.1"))
    try:
        assert client.post("/api/mobile/push/register", json={"push_token": "t", "channel": "fcm"}).status_code == 401
        r = client.post("/api/mobile/push/register", json={"push_token": "ptok1", "channel": "fcm"}, headers={"Authorization": "Bearer " + token})
        assert r.status_code == 200 and r.json()["ok"] is True
        row = db.one("SELECT push_token, push_channel FROM app_devices WHERE id='dev_push_t'")
        assert row["push_token"] == "ptok1" and row["push_channel"] == "fcm"
    finally:
        db.execute("DELETE FROM app_devices WHERE id='dev_push_t'")
