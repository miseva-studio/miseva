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
    for _ in range(5):
        r = client.post("/api/auth/pair", json={"short_code": "ZZZZZZZZ", "device_name": "x", "platform": "android"})
        assert r.status_code == 400
    # 安全修复：他人猜错短码绝不连坐作废真实配对码，正确配对码依然可用
    r2 = client.post("/api/auth/pair", json={"pair_code": c["pair_code"], "device_name": "x", "platform": "android"})
    assert r2.status_code == 200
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


def test_devices_list_includes_offline_with_online_flag(client):
    """离线设备仍保留在设备列表（online=False）且可正常吊销，避免离线手机无法解绑。"""
    from app import db
    d1, _ = _pair(client, "owner", name="在线机")
    d2, _ = _pair(client, "owner", name="离线机")
    h = _hdr(d1["device_token"])
    db.execute("UPDATE app_devices SET last_seen_at=? WHERE id=?", (db.now() - 3600, d2["device_id"]))
    items = client.get("/api/auth/devices", headers=h).json()["items"]
    assert {it["id"] for it in items} == {d1["device_id"], d2["device_id"]}
    by_id = {it["id"]: it for it in items}
    assert by_id[d1["device_id"]]["online"] is True
    assert by_id[d2["device_id"]]["online"] is False
    # 离线设备可被 owner 吊销解绑
    rv = client.post("/api/auth/devices/" + d2["device_id"] + "/revoke", headers=h)
    assert rv.status_code == 200
    items2 = client.get("/api/auth/devices", headers=h).json()["items"]
    assert [it["id"] for it in items2] == [d1["device_id"]]


def test_remote_phone_token_cannot_fetch_desktop_key(client):
    from fastapi.testclient import TestClient
    d, _ = _pair(client, "owner", name="手机令牌机")
    pub = TestClient(client.app, client=("203.0.113.50", 5555))
    r = pub.get("/api/auth/desktop-key", headers=_hdr(d["device_token"]))
    assert r.status_code == 403
    assert "手机" in r.json().get("detail", "")


def test_strict_media_requires_token_except_apk(client, monkeypatch):
    import os
    from fastapi.testclient import TestClient
    from app import config as cfg
    d, _ = _pair(client, "owner", name="媒体机")
    monkeypatch.setenv("MISEVA_AUTH_MODE", "strict")
    os.makedirs(cfg.ASSET_DIR, exist_ok=True)
    secret_p = os.path.join(cfg.ASSET_DIR, "strict_secret_probe.txt")
    with open(secret_p, "w") as f:
        f.write("SECRET_MEDIA_CONTENT")
    mobile_dir = os.path.join(cfg.ASSET_DIR, "mobile")
    os.makedirs(mobile_dir, exist_ok=True)
    apk_p = os.path.join(mobile_dir, "probe.apk")
    with open(apk_p, "wb") as f:
        f.write(b"APK-DATA")
    try:
        pub = TestClient(client.app, client=("203.0.113.60", 5555))
        r_anon = pub.get("/media/strict_secret_probe.txt")
        assert r_anon.status_code == 401
        r_tok = pub.get("/media/strict_secret_probe.txt", headers=_hdr(d["device_token"]))
        assert r_tok.status_code == 200 and r_tok.text == "SECRET_MEDIA_CONTENT"
        assert r_tok.headers.get("cache-control", "").startswith("private")
        # APK 更新通道保持公开可读
        assert pub.get("/media/mobile/probe.apk").status_code == 200
        # compat 下私有媒体不拦截
        monkeypatch.setenv("MISEVA_AUTH_MODE", "compat")
        assert pub.get("/media/strict_secret_probe.txt").status_code == 200
    finally:
        for fp in (secret_p, apk_p):
            try:
                os.remove(fp)
            except Exception:
                pass


def test_forged_xff_cannot_bypass_login_rate_limit(client):
    from fastapi.testclient import TestClient
    from app.routers import mobile_auth as ma
    ma._LOGIN_FAIL.clear()
    try:
        st = TestClient(client.app, client=("203.0.113.70", 5555))
        codes = []
        for i in range(12):
            # 直连来源是公网 IP（非可信代理），每次伪造不同 XFF 第一段
            r = st.post("/api/auth/login-web", json={"password": "wrong-pw-%d" % i},
                        headers={"X-Forwarded-For": "8.8.8.%d" % (i + 1)})
            codes.append(r.status_code)
        assert codes[-1] == 429, codes
    finally:
        ma._LOGIN_FAIL.clear()


def test_discovery_endpoints_owner_gated_and_persist(client, monkeypatch):
    from fastapi.testclient import TestClient
    from app.routers import mobile_auth as ma
    d, _ = _pair(client, "owner", name="寻址机主")
    # 未配置时 auth_me discovery.configured=False
    me = client.get("/api/auth/me", headers=_hdr(d["device_token"])).json()
    assert me.get("discovery", {}).get("configured") is False
    # 本机回环可读写配置（跳过实际上报，只测开关与持久化）
    r = client.post("/api/auth/discovery", json={"fc_url": "", "oss_base_url": "", "test": False})
    assert r.status_code == 200 and r.json()["configured"] is False
    # 非本机无凭证访问被拒
    pub = TestClient(client.app, client=("203.0.113.80", 5555))
    assert pub.get("/api/auth/discovery").status_code in (401, 403)
    assert pub.post("/api/auth/discovery", json={"fc_url": "", "oss_base_url": ""}).status_code in (401, 403)
    # 保存无效 URL 返回 400
    bad = client.post("/api/auth/discovery", json={"fc_url": "http://evil.invalid", "oss_base_url": "ftp://x"})
    assert bad.status_code == 400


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


def test_discovery_record_report_no_lock_self_deadlock():
    import threading
    import time
    from app import discovery as d
    t = threading.Thread(target=lambda: d._record_report(True, "ok", "https://a.example", int(time.time())))
    t.start()
    t.join(timeout=3.0)
    assert not t.is_alive(), "_record_report 发生锁重入死锁"


def test_discovery_save_rejects_misplaced_oss_urls(client):
    r1 = client.post("/api/auth/discovery", json={
        "fc_url": "https://oss-cn-hangzhou.aliyuncs.com",
        "oss_base_url": "https://mybucket.oss-cn-hangzhou.aliyuncs.com",
        "test": False,
    })
    assert r1.status_code == 400 and "FC" in r1.text
    r2 = client.post("/api/auth/discovery", json={
        "fc_url": "https://abc.cn-hangzhou.fcapp.run",
        "oss_base_url": "https://oss-cn-hangzhou.aliyuncs.com",
        "test": False,
    })
    assert r2.status_code == 400 and "桶名" in r2.text
    # 被拒绝后不应把错误配置写进库
    s = client.get("/api/auth/discovery").json()
    assert s["fc_url"] == ""


def test_discovery_test_report_timeout_keeps_api_responsive(client, monkeypatch):
    import time
    from app.routers import mobile_auth as ma
    from app import discovery as d
    monkeypatch.setattr(ma, "DISCOVERY_TEST_TIMEOUT", 0.4)
    def _slow(force=True):
        time.sleep(3.0)
        return {"ok": True}
    monkeypatch.setattr(d, "report_now", _slow)
    t0 = time.time()
    r = client.post("/api/auth/discovery", json={
        "fc_url": "https://abc.cn-hangzhou.fcapp.run",
        "oss_base_url": "https://mybucket.oss-cn-hangzhou.aliyuncs.com",
        "test": True,
    })
    dt = time.time() - t0
    assert r.status_code == 200
    tr = r.json().get("test_result") or {}
    assert tr.get("ok") is False and "未响应" in tr.get("message", "")
    assert dt < 2.0, "测试上报超时后应快速返回，不能拖住接口"
    t1 = time.time()
    h = client.get("/api/health")
    assert h.status_code == 200 and (time.time() - t1) < 1.0
    # 清理测试写入的配置
    client.post("/api/auth/discovery", json={"fc_url": "", "oss_base_url": "", "test": False})
