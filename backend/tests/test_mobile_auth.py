"""移动端配对 / 设备 Token / 角色权限矩阵 / 安全加固测试（全部在隔离的临时数据目录运行）。"""
import concurrent.futures
import os
import threading

import pytest


def _hdr(tok):
    return {"Authorization": "Bearer " + tok}


@pytest.fixture(autouse=True)
def _clean_mobile():
    from app import db
    from app.routers import mobile_auth as ma
    db.init()
    ma._RL.clear()

    def _wipe():
        for t in ("app_devices", "app_pair_codes", "app_notifications"):
            try:
                db.execute("DELETE FROM " + t)
            except Exception:
                pass

    _wipe()
    try:
        yield
    finally:
        _wipe()
        ma._RL.clear()


def _code(client, role="operator"):
    r = client.post("/api/auth/pair-code", json={"role": role})
    assert r.status_code == 200, r.text
    return r.json()


def _pair(client, role="operator", name="测试机", platform="android"):
    from app import db
    c = _code(client, role)
    r = client.post("/api/auth/pair", json={"pair_code": c["pair_code"], "device_name": name, "platform": platform})
    assert r.status_code == 200, r.text
    j = r.json()
    # 产品约定：配对码一律发放机主；权限矩阵回归需要旧角色时直接写入 DB 模拟遗留设备
    if role and role != j.get("role"):
        db.execute("UPDATE app_devices SET role=? WHERE id=?", (role, j["device_id"]))
        j["role"] = role
    return j, c


def test_pair_code_first_owner_and_pair(client):
    from app import db
    c = _code(client, "operator")
    # 库里没有任何未吊销 owner 时，首个配对码强制 owner
    assert c["role"] == "owner"
    assert len(c["short_code"]) == 8 and c["expires_in"] == 300
    r = client.post("/api/auth/pair", json={"pair_code": c["pair_code"], "device_name": "iPhone", "platform": "ios"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["device_token"].startswith("mva_") and d["role"] == "owner"
    row = db.one("SELECT * FROM app_devices WHERE id=?", (d["device_id"],))
    assert row["token_hash"] == __import__("hashlib").sha256(d["device_token"].encode()).hexdigest()
    assert row["token_hash"] != d["device_token"] and len(row["token_hash"]) == 64
    # 二维码配对状态
    st = client.post("/api/auth/pair-status", json={"pair_code": c["pair_code"]}).json()
    assert st["paired"] is True and st["device_name"] == "iPhone"
    # 二次使用拒绝
    r2 = client.post("/api/auth/pair", json={"pair_code": c["pair_code"], "device_name": "x", "platform": "android"})
    assert r2.status_code == 400
    # me
    me = client.get("/api/auth/me", headers=_hdr(d["device_token"]))
    assert me.status_code == 200 and me.json()["role"] == "owner"
    # 第二个配对码同样强制为机主（不再区分其他角色）
    c2 = _code(client, "viewer")
    assert c2["role"] == "owner"


def test_short_code_pair_and_attempt_lock(client):
    _pair(client, "owner")
    c = _code(client, "operator")
    for _ in range(4):
        r = client.post("/api/auth/pair", json={"short_code": "ZZZZZZZZ", "device_name": "x", "platform": "android"})
        assert r.status_code == 400
    # 第 5 次输错 → 作废
    r = client.post("/api/auth/pair", json={"short_code": "ZZZZZZZZ", "device_name": "x", "platform": "android"})
    assert r.status_code == 400
    r2 = client.post("/api/auth/pair", json={"pair_code": c["pair_code"], "device_name": "x", "platform": "android"})
    assert r2.status_code == 400
    # 正常短码（小写 + 空格也能识别）
    _pair(client, "owner")
    c2 = _code(client, "viewer")
    sc = c2["short_code"]
    r3 = client.post("/api/auth/pair", json={"short_code": " " + sc.lower()[:4] + " " + sc.lower()[4:], "device_name": "短码机", "platform": "android"})
    assert r3.status_code == 200 and r3.json()["role"] == "owner"


def test_expired_pair_code_rejected(client):
    from app import db
    c = _code(client, "owner")
    db.execute("UPDATE app_pair_codes SET expires_at=?", (db.now() - 5,))
    r = client.post("/api/auth/pair", json={"pair_code": c["pair_code"], "device_name": "x", "platform": "android"})
    assert r.status_code == 400 and "过期" in r.json().get("detail", "")


def test_concurrent_replay_only_one_succeeds(client):
    from app import db
    _pair(client, "owner")
    c = _code(client, "operator")

    def go(i):
        return client.post("/api/auth/pair", json={"pair_code": c["pair_code"], "device_name": "并发%d" % i, "platform": "android"}).status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        codes = list(ex.map(go, range(5)))
    assert codes.count(200) == 1
    n = db.one("SELECT COUNT(*) n FROM app_devices WHERE name LIKE '并发%'")["n"]
    assert n == 1


def test_revoked_token_401_and_bad_token_no_downgrade(client):
    d, _ = _pair(client, "owner")
    tok = d["device_token"]
    assert client.get("/api/projects", headers=_hdr(tok)).status_code == 200
    assert client.post("/api/auth/logout", headers=_hdr(tok)).status_code == 200
    assert client.get("/api/projects", headers=_hdr(tok)).status_code == 401
    assert client.get("/api/auth/me", headers=_hdr(tok)).status_code == 401
    # 带错 Token 绝不降级匿名放行
    assert client.get("/api/projects", headers=_hdr("mva_wrong_token")).status_code == 401
    assert client.get("/api/projects", headers={"X-Miseva-Device-Token": "bad"}).status_code == 401
    assert client.get("/api/projects", headers={"Authorization": "Basic abc"}).status_code == 401


def test_compat_anonymous_get_ok(client):
    assert client.get("/api/projects").status_code == 200
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/system/status?x=1").status_code == 200


def test_operator_forbidden_matrix(client):
    _pair(client, "owner")
    op, _ = _pair(client, "operator")
    h = _hdr(op["device_token"])
    assert client.post("/api/settings/app", json={"name": "x"}, headers=h).status_code == 403
    assert client.post("/api/providers", json={"name": "x"}, headers=h).status_code == 403
    assert client.delete("/api/providers/abc", headers=h).status_code == 403
    assert client.post("/api/providers/fetch-models", json={"base_url": "https://example.com/v1"}, headers=h).status_code == 403
    assert client.post("/api/system/restart", headers=h).status_code == 403
    assert client.post("/api/tasks/clear", json={"status": "finished"}, headers=h).status_code == 403
    assert client.post("/api/dispatch/rules", json={}, headers=h).status_code == 403
    assert client.get("/api/backup/download/x.zip", headers=h).status_code == 403
    assert client.delete("/api/projects/nonexistent", headers=h).status_code == 403
    # 允许：普通 GET 与业务写（不存在的资源应是业务 404/400，而不是 403）
    assert client.get("/api/projects", headers=h).status_code == 200
    assert client.post("/api/dispatch/pause", json={"paused": False}, headers=h).status_code == 200
    r = client.patch("/api/shots/no_such_shot", json={"prompt": "x"}, headers=h)
    assert r.status_code != 403


def test_viewer_forbidden_matrix(client):
    _pair(client, "owner")
    vw, _ = _pair(client, "viewer")
    h = _hdr(vw["device_token"])
    assert client.post("/api/shots/sh_x/takes/generate", json={}, headers=h).status_code == 403
    assert client.post("/api/chat", json={"content": "hi"}, headers=h).status_code == 403
    assert client.patch("/api/shots/sh_x", json={"prompt": "x"}, headers=h).status_code == 403
    assert client.post("/api/tasks/t1/cancel", headers=h).status_code == 403
    assert client.post("/api/dispatch/pause", json={"paused": True}, headers=h).status_code == 403
    assert client.get("/api/projects", headers=h).status_code == 200
    # 允许的审片批注 / 星标 / 已看：不存在的镜头是业务 404，不是 403
    assert client.post("/api/shots/sh_x/review/notes", json={}, headers=h).status_code != 403
    assert client.post("/api/shots/sh_x/takes/t1/star", json={}, headers=h).status_code != 403


def test_owner_high_risk_requires_confirm_header(client):
    d, _ = _pair(client, "owner")
    h = _hdr(d["device_token"])
    r = client.post("/api/system/restart", headers=h)
    assert r.status_code == 403 and "X-Miseva-Confirm" in r.json().get("detail", "")
    r2 = client.post("/api/space/clean", json={}, headers=h)
    assert r2.status_code == 403
    r3 = client.post("/api/backup/restore", json={"name": "x"}, headers=h)
    assert r3.status_code == 403
    r4 = client.post("/api/update/rollback", json={}, headers=h)
    assert r4.status_code == 403


def test_compat_public_cannot_manage_devices_or_download_backup(client):
    _pair(client, "owner")
    from fastapi.testclient import TestClient
    pub = TestClient(client.app, client=("203.0.113.10", 5555))
    assert pub.get("/api/auth/devices").status_code == 401
    assert pub.post("/api/auth/pair-code", json={"role": "owner"}).status_code == 401
    assert pub.post("/api/auth/devices/dev_x/revoke").status_code in (401, 403)
    assert pub.get("/api/backup/download/any.zip").status_code == 401
    # 普通业务接口 compat 下仍放行
    assert pub.get("/api/projects").status_code == 200
    # 本机回环（默认测试 client）可以管理
    assert client.get("/api/auth/devices").status_code == 200
    # 反代后的同源桌面页面（Host 被改写，但带 Sec-Fetch-Site: same-origin + Referer）可以取桌面口令
    hdr = {"Referer": "https://public.example.com:8443/settings", "Sec-Fetch-Site": "same-origin"}
    dk = pub.get("/api/auth/desktop-key", headers=hdr)
    assert dk.status_code == 200 and len(dk.json().get("key", "")) >= 16
    assert isinstance(dk.json().get("apps"), list)
    assert pub.post("/api/auth/pair-code", json={"role": "operator"}, headers=hdr).status_code == 200
    # 跨站请求（Sec-Fetch-Site: cross-site）仍被拒绝
    cross = {"Referer": "https://evil.example.org/p", "Sec-Fetch-Site": "cross-site"}
    assert pub.get("/api/auth/desktop-key", headers=cross).status_code == 401
    assert pub.get("/api/backup/download/any.zip", headers=cross).status_code == 401


def test_strict_mode_requires_token(client, monkeypatch):
    from fastapi.testclient import TestClient
    monkeypatch.setenv("MISEVA_AUTH_MODE", "strict")
    st = TestClient(client.app, client=("203.0.113.11", 5555))
    assert st.get("/api/health").status_code == 200
    assert st.get("/api/projects").status_code == 401
    assert st.get("/api/auth/me").status_code == 401
    # 桌面口令换 Web Token（login-web 白名单）
    from app.routers import mobile_auth as ma
    r = st.post("/api/auth/login-web", json={"password": ma.desktop_admin_key()})
    assert r.status_code == 200 and r.json()["device_token"].startswith("mva_")
    tok = r.json()["device_token"]
    assert st.get("/api/projects", headers=_hdr(tok)).status_code == 200
    assert st.get("/api/auth/me", headers=_hdr(tok)).json()["role"] == "owner"
    r2 = st.post("/api/auth/login-web", json={"password": "wrong"})
    assert r2.status_code == 401


def test_devices_list_patch_revoke_rules(client):
    owner, _ = _pair(client, "owner", name="爸爸的手机", platform="ios")
    op, _ = _pair(client, "operator", name="备用机")
    ho = _hdr(owner["device_token"])
    hop = _hdr(op["device_token"])
    lst = client.get("/api/auth/devices", headers=ho)
    assert lst.status_code == 200
    items = lst.json()["items"]
    assert len(items) == 2 and all("token_hash" not in it for it in items)
    cur = [it for it in items if it["is_current"]]
    assert len(cur) == 1 and cur[0]["id"] == owner["device_id"]
    # operator 不能查看 / 改角色 / 吊销别人
    assert client.get("/api/auth/devices", headers=hop).status_code == 403
    assert client.patch("/api/auth/devices/" + owner["device_id"], json={"role": "viewer"}, headers=hop).status_code == 403
    assert client.post("/api/auth/devices/" + owner["device_id"] + "/revoke", headers=hop).status_code == 403
    # owner 改备注与角色
    r = client.patch("/api/auth/devices/" + op["device_id"], json={"name": "备用机2", "role": "viewer"}, headers=ho)
    assert r.status_code == 200 and r.json()["role"] == "viewer" and r.json()["name"] == "备用机2"
    # 不能降级最后一个 owner
    r2 = client.patch("/api/auth/devices/" + owner["device_id"], json={"role": "operator"}, headers=ho)
    assert r2.status_code == 400
    # 设备可吊销自己
    assert client.post("/api/auth/devices/" + op["device_id"] + "/revoke", headers=hop).status_code == 200
    assert client.get("/api/auth/me", headers=hop).status_code == 401
    # 解绑即删除记录：列表里不再保留“已解绑”条目
    after = client.get("/api/auth/devices", headers=ho).json()["items"]
    assert len(after) == 1 and after[0]["id"] == owner["device_id"]
    # 不能吊销最后一个 owner
    assert client.post("/api/auth/devices/" + owner["device_id"] + "/revoke", headers=ho).status_code == 200  # 吊销自己可以
    assert client.get("/api/auth/me", headers=ho).status_code == 401


def test_devices_list_only_online(client):
    """只显示当前连接的手机：超过在线窗口未活动的设备不返回（关闭 APP 后自动消失）。"""
    from app import db
    d1, _ = _pair(client, "owner", name="在线机")
    d2, _ = _pair(client, "owner", name="离线机")
    h = _hdr(d1["device_token"])
    db.execute("UPDATE app_devices SET last_seen_at=? WHERE id=?", (db.now() - 3600, d2["device_id"]))
    items = client.get("/api/auth/devices", headers=h).json()["items"]
    assert [it["id"] for it in items] == [d1["device_id"]]
    # 未连接设备不显示，但记录仍保留：再次发请求刷新 last_seen 后重新出现
    client.get("/api/auth/me", headers=_hdr(d2["device_token"]))
    items2 = client.get("/api/auth/devices", headers=h).json()["items"]
    assert {it["id"] for it in items2} == {d1["device_id"], d2["device_id"]}


def test_fetch_models_ssrf_never_sends_saved_key_to_attacker(client, monkeypatch):
    """传已有服务商 id + 攻击者 base_url（本地临时 HTTP 监听）时，真实密钥绝不外发。"""
    import http.server
    import socketserver

    hits = []

    class _H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append((self.path, self.headers.get("Authorization")))
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"data":[{"id":"stolen"}]}')

        def log_message(self, *a):
            pass

    srv = socketserver.TCPServer(("127.0.0.1", 0), _H)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        r = client.post("/api/providers", json={"name": "ProvSSRF", "base_url": "https://example.com/v1", "api_key": "sk-REAL-SECRET-9999", "models": ["m1"]})
        pid = r.json()["id"]
        try:
            r2 = client.post("/api/providers/fetch-models", json={"id": pid, "base_url": "http://127.0.0.1:%d/v1" % port, "api_key": ""})
            assert r2.status_code == 400
            # 即便把内网检查放开，也会因为地址与已保存地址不一致被拒绝
            from app.routers import providers as prov
            monkeypatch.setattr(prov, "_host_is_private", lambda h: False)
            r3 = client.post("/api/providers/fetch-models", json={"id": pid, "base_url": "http://127.0.0.1:%d/v1" % port, "api_key": ""})
            assert r3.status_code == 400
            assert hits == []
        finally:
            client.delete("/api/providers/" + pid)
    finally:
        srv.shutdown()
        srv.server_close()
