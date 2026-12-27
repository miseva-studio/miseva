import sqlite3


def test_secret_roundtrip():
    from app import db
    enc = db.enc_secret("sk-test-123456")
    assert enc.startswith("enc:v1:")
    assert db.enc_secret(enc) == enc  # 幂等
    assert db.dec_secret(enc) == "sk-test-123456"
    assert db.dec_secret("plain") == "plain"
    assert db.mask_key("sk-test-123456") == "sk-***3456"


def test_provider_key_encrypted_at_rest(client):
    r = client.post("/api/providers", json={"name": "TestProv", "base_url": "https://example.com/v1", "api_key": "sk-plain-9999", "models": ["m1"]})
    assert r.status_code == 200
    pid = r.json()["id"]
    from app import db
    row = db.one("SELECT api_key FROM providers WHERE id=?", (pid,))
    assert row["api_key"].startswith("enc:v1:")
    r = client.get("/api/providers")
    got = [p for p in r.json() if p["id"] == pid][0]
    assert got["api_key"] == "sk-***9999"


def test_upload_image_size_limit(client):
    r = client.post("/api/uploads/image", json={"data": "data:image/png;base64," + "A" * (18 * 1024 * 1024)})
    assert r.status_code == 413


def test_fetch_models_no_key_reuse_across_hosts(client, monkeypatch):
    from app.routers import providers as prov
    monkeypatch.setattr(prov, "_host_is_private", lambda h: False)
    r = client.post("/api/providers", json={"name": "ProvA", "base_url": "https://example.com/v1", "api_key": "sk-SECRET-1234", "models": ["m1"]})
    pid = r.json()["id"]
    # 跨主机且不填 api_key：拒绝并复用旧密钥
    r2 = client.post("/api/providers/fetch-models", json={"id": pid, "base_url": "https://evil.example.net/v1", "api_key": ""})
    assert r2.status_code == 400
    assert "API Key" in r2.json().get("detail", "")
    # 同主机不填 api_key：允许复用已保存密钥（用假响应避免真实外网请求）
    seen = {}

    class _Resp:
        status_code = 200
        text = ""

        def json(self):
            return {"data": [{"id": "m1"}, {"id": "m2"}]}

    async def _fake_get(self, url, headers=None, **kw):
        seen["url"] = url
        seen["auth"] = (headers or {}).get("Authorization")
        return _Resp()

    monkeypatch.setattr(prov.httpx.AsyncClient, "get", _fake_get)
    r3 = client.post("/api/providers/fetch-models", json={"id": pid, "base_url": "https://example.com/v1", "api_key": ""})
    assert r3.status_code == 200 and r3.json()["ok"] is True
    assert seen["auth"] == "Bearer sk-SECRET-1234" and "example.com" in seen["url"]
    client.delete("/api/providers/" + pid)


def test_fetch_models_blocks_internal_and_http(client):
    # 内网 / 本机地址不允许访问
    r = client.post("/api/providers/fetch-models", json={"base_url": "http://127.0.0.1:9/v1", "api_key": "sk-x"})
    assert r.status_code == 400
    r2 = client.post("/api/providers/fetch-models", json={"base_url": "http://10.0.0.8:8000/v1", "api_key": "sk-x"})
    assert r2.status_code == 400
    # 公网地址必须 https
    r3 = client.post("/api/providers/fetch-models", json={"base_url": "http://example.com/v1", "api_key": "sk-x"})
    assert r3.status_code == 400


def test_upload_cleanup_scans_db_and_quarantines(client):
    import json, os, time
    from app import db
    from app.routers import uploads as up
    os.makedirs(up.UPLOAD_DIR, exist_ok=True)
    os.makedirs(up.UPLOAD_TRASH_DIR, exist_ok=True)
    for fn in ("keep_canvas.png", "keep_take.png", "keep_client.png", "orphan_cleanup.png"):
        fp = os.path.join(up.UPLOAD_DIR, fn)
        if os.path.exists(fp):
            os.remove(fp)
        with open(fp, "wb") as f:
            f.write(b"x")
        tp = os.path.join(up.UPLOAD_TRASH_DIR, fn)
        if os.path.exists(tp):
            os.remove(tp)
    now = db.now()
    db.execute("INSERT INTO canvases(id,project_id,title,source_type,source_id,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
               ("cv_cleanup_test", "p_cleanup", "cleanup", "", "",
                json.dumps({"nodes": [{"id": "n1", "type": "image", "url": "/media/uploads/keep_canvas.png"}], "edges": []}), now, now))
    db.execute("INSERT INTO shot_takes(id,shot_id,project_id,number,asset_id,file,url,source,duration,status,chosen,starred,shelved,prompt,created_at,updated_at) "
               "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
               ("tk_cleanup_test", "sh_cleanup", "p_cleanup", 1, "", "", "/media/uploads/keep_take.png", "local", 1, "done", 1, 0, 0, "", now, now))
    try:
        r = client.post("/api/uploads/cleanup", json={"keep": ["/media/uploads/keep_client.png"]})
        assert r.status_code == 200
        d = r.json()
        # 数据库引用（画布节点、成片记录）一律保留；前端 keep 仍作为补充保留
        assert os.path.isfile(os.path.join(up.UPLOAD_DIR, "keep_canvas.png"))
        assert os.path.isfile(os.path.join(up.UPLOAD_DIR, "keep_take.png"))
        assert os.path.isfile(os.path.join(up.UPLOAD_DIR, "keep_client.png"))
        # 未引用文件不再物理删除：移入回收目录保留
        assert not os.path.exists(os.path.join(up.UPLOAD_DIR, "orphan_cleanup.png"))
        assert os.path.isfile(os.path.join(up.UPLOAD_TRASH_DIR, "orphan_cleanup.png"))
        assert d["ok"] is True and d["removed"] >= 1 and d["quarantined"] >= 1
    finally:
        db.execute("DELETE FROM canvases WHERE id=?", ("cv_cleanup_test",))
        db.execute("DELETE FROM shot_takes WHERE id=?", ("tk_cleanup_test",))


def test_comfy_live_stale_clears(monkeypatch):
    import time
    from app import comfy

    class _Resp:
        status_code = 200

        def json(self):
            return {"queue_running": [], "queue_pending": []}

    monkeypatch.setattr(comfy.httpx, "get", lambda *a, **k: _Resp())
    comfy._LIVE.update({"n": 1, "active": True, "image": "data:image/jpeg;base64,xx", "progress": 1, "progress_max": 2, "updated": time.time() - 100})
    st = comfy.live_state()
    assert st["active"] is False and st["image"] == "" and st["progress"] == 0


def test_system_status_short_cache(client, monkeypatch):
    import asyncio
    from app.routers import system as sysmod

    sysmod._SYS_STATUS_CACHE["data"] = None
    sysmod._SYS_STATUS_CACHE["ts"] = 0.0
    calls = {"n": 0}

    async def _fake_online():
        calls["n"] += 1
        return False, "http://127.0.0.1:8188"

    monkeypatch.setattr(sysmod, "_comfy_online", _fake_online)
    r1 = client.get("/api/system/status")
    r2 = client.get("/api/system/status?t=123")
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json().get("comfy", {}).get("online") is False
    assert calls["n"] == 1  # 1.5 秒内并发/连续请求复用缓存
    assert "used_pct" in (r1.json().get("mem") or {})
    sysmod._SYS_STATUS_CACHE["data"] = None
    sysmod._SYS_STATUS_CACHE["ts"] = 0.0


def test_update_check_cache_and_force(client, monkeypatch):
    import asyncio
    from app import db
    from app.routers import system as sm
    db.execute("DELETE FROM settings WHERE key='update_cache'")
    old = db.get_setting("app", {}) or {}
    base = dict(old)
    base["version"] = "1.1"
    base["update_manifest"] = "https://example.com/update-manifest.json"
    base["update_public_dir"] = ""
    db.set_setting("app", base)
    calls = {"n": 0}

    async def _fake_compute(app_s, cur, url):
        calls["n"] += 1
        return {"current": cur, "latest": "9.9", "has_update": True, "error": "", "checked_at": 1,
                "history": [], "manifest": url, "sources": [], "notes": "", "url": "", "sha256": "",
                "title": "", "source": "", "pkg_file": "", "public_dir": ""}

    monkeypatch.setattr(sm, "_compute_update_check", _fake_compute)
    try:
        r1 = client.get("/api/update/check")
        r2 = client.get("/api/update/check")
        assert r1.status_code == 200 and r2.status_code == 200
        assert r1.json().get("has_update") is True and r2.json().get("latest") == "9.9"
        assert calls["n"] == 1  # 第二次命中缓存
        r3 = client.get("/api/update/check?force=1")
        assert r3.status_code == 200 and calls["n"] == 2  # 手动检查强制刷新
    finally:
        db.execute("DELETE FROM settings WHERE key='update_cache'")
        db.set_setting("app", old)
