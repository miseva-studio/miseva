"""P6：strict 强制鉴权（浏览器口令 + Cookie 会话 + CSRF + 限流 + 模式切换）与纯净镜像数据脚本测试。

所有会动到数据目录的测试都在 pytest 临时目录 / 副本上进行；
唯一涉及 /opt/aistudio/data 的测试只验证“脚本拒绝执行且目录未被改动”。
"""
import importlib.util
import json
import os
import pathlib
import sqlite3
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]  # 仓库根（/root/miseva-studio）
MIRROR_PY = ROOT / "scripts" / "mirror_release_data.py"


def _load_mirror():
    spec = importlib.util.spec_from_file_location("mirror_release_data", str(MIRROR_PY))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture()
def restore_auth_env():
    """保存/恢复手机鉴权相关环境，避免污染其它测试（线上模式保持原值）。"""
    from app import db
    from app.routers import mobile_auth as ma
    old_mode = db.get_setting("mobile_auth_mode", None)
    pw_path = os.path.join(ma.cfg.DATA_DIR, ma.WEB_PW_FILE)
    old_pw = None
    if os.path.isfile(pw_path):
        old_pw = open(pw_path, "rb").read()
    ma._LOGIN_FAIL.clear()
    ma._RL.clear()
    for t in ("app_devices", "app_pair_codes", "app_notifications"):
        try:
            db.execute("DELETE FROM " + t)
        except Exception:
            pass
    try:
        yield
    finally:
        try:
            if old_mode is None:
                db.execute("DELETE FROM settings WHERE key=?", ("mobile_auth_mode",))
            else:
                db.set_setting("mobile_auth_mode", old_mode)
        except Exception:
            pass
        try:
            if old_pw is None:
                if os.path.isfile(pw_path):
                    os.remove(pw_path)
            else:
                open(pw_path, "wb").write(old_pw)
        except Exception:
            pass
        for t in ("app_devices", "app_pair_codes", "app_notifications"):
            try:
                db.execute("DELETE FROM " + t)
            except Exception:
                pass
        ma._LOGIN_FAIL.clear()
        ma._RL.clear()


def test_strict_auth_login_cookie_csrf_logout(client, restore_auth_env):
    from app import db
    from app.routers import mobile_auth as ma
    client.cookies.clear()
    try:
        # 1) compat 下未设口令时不允许切 strict
        db.execute("DELETE FROM settings WHERE key=?", ("mobile_auth_mode",))
        pw_path = os.path.join(ma.cfg.DATA_DIR, ma.WEB_PW_FILE)
        if os.path.isfile(pw_path):
            os.remove(pw_path)
        r = client.post("/api/auth/security/mode", json={"mode": "strict"})
        assert r.status_code == 400 and "口令" in r.text

        # 2) 设置管理员口令（compat + 回环/同源桌面允许首次设置）
        r = client.post("/api/auth/security/password", json={"password": "Passw0rd!234"})
        assert r.status_code == 200, r.text
        # 口令文件存在且为 0600，且不是明文
        assert os.path.isfile(pw_path)
        assert "Passw0rd!234" not in open(pw_path, encoding="utf-8").read()
        assert (os.stat(pw_path).st_mode & 0o777) == 0o600

        # 3) 切到 strict：返回新签发的网页会话 Token（当前浏览器不会被踢出）
        r = client.post("/api/auth/security/mode", json={"mode": "strict"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("auth_mode") == "strict" and ma.auth_mode() == "strict"
        token = body.get("device_token") or ""
        assert token.startswith("mva_")

        # 4) 未登录（清 Cookie，无 Header）→ 401 JSON {"detail":"请先登录"}
        client.cookies.clear()
        r = client.get("/api/projects")
        assert r.status_code == 401
        assert r.headers.get("content-type", "").startswith("application/json")
        assert r.json().get("detail") == "请先登录"
        # 静态 SPA / 健康检查 / 登录信息探测仍可用
        assert client.get("/api/health").status_code == 200
        sec = client.get("/api/auth/security")
        assert sec.status_code == 200 and sec.json().get("auth_mode") == "strict" and sec.json().get("logged_in") is False

        # 5) 错误口令：401，连续失败触发限流 429
        ma._LOGIN_FAIL.clear()
        for i in range(10):
            rr = client.post("/api/auth/login-web", json={"password": "wrong-password"})
            assert rr.status_code == 401, (i, rr.status_code, rr.text)
        rr = client.post("/api/auth/login-web", json={"password": "wrong-password"})
        assert rr.status_code == 429

        # 6) 正确口令：返回 Token 且 Set-Cookie（HttpOnly, SameSite=Lax）
        ma._LOGIN_FAIL.clear()
        r = client.post("/api/auth/login-web", json={"password": "Passw0rd!234"})
        assert r.status_code == 200, r.text
        tok = r.json().get("device_token")
        assert tok and tok.startswith("mva_")
        set_cookie = r.headers.get("set-cookie", "")
        assert ma.WEB_COOKIE in set_cookie and "httponly" in set_cookie.lower() and "samesite=lax" in set_cookie.lower()

        # 7) 仅 Cookie（无 Authorization 头）访问画布/业务 GET 正常
        assert client.get("/api/projects").status_code == 200
        assert client.get("/api/settings").status_code == 200
        assert client.get("/api/canvases").status_code in (200, 404, 405)
        assert client.get("/api/auth/security").json().get("logged_in") is True

        # 8) Cookie 写请求：同源 Origin 放行；跨站 Origin 403（CSRF）
        r = client.post("/api/projects", json={"name": "P6 严格鉴权测试项目"}, headers={"Origin": "http://testserver"})
        assert r.status_code == 200, r.text
        pid = r.json().get("id")
        r2 = client.post("/api/projects", json={"name": "CSRF 恶意请求"}, headers={"Origin": "https://evil.example.com"})
        assert r2.status_code == 403 and "CSRF" in r2.text
        try:
            if pid:
                client.delete("/api/projects/%s" % pid)
        except Exception:
            pass

        # 9) 仅 Header（清 Cookie 后用 Bearer Token）同样可用
        client.cookies.clear()
        r = client.get("/api/projects", headers={"Authorization": "Bearer " + tok})
        assert r.status_code == 200

        # 10) 退出登录：吊销当前 web 会话并清 Cookie → 再访问 401
        client.cookies.set(ma.WEB_COOKIE, tok)
        r = client.post("/api/auth/logout", headers={"Origin": "http://testserver"})
        assert r.status_code == 200
        client.cookies.clear()
        assert client.get("/api/projects").status_code == 401

        # 11) 切回 compat（已登录 owner 设备 Token）
        r = client.post("/api/auth/security/mode", json={"mode": "compat"}, headers={"Authorization": "Bearer " + tok})
        # 上面的 logout 已吊销该 Token；这里重新登录获取有效会话再切回
        if r.status_code == 401:
            client.cookies.clear()
            r = client.post("/api/auth/login-web", json={"password": "Passw0rd!234"})
            tok2 = r.json().get("device_token")
            r = client.post("/api/auth/security/mode", json={"mode": "compat"}, headers={"Authorization": "Bearer " + tok2})
        assert r.status_code == 200, r.text
        assert r.json().get("auth_mode") == "compat" and ma.auth_mode() == "compat"
    finally:
        client.cookies.clear()


def test_strict_cookie_edit_requires_old_password(client, restore_auth_env):
    from app import db
    from app.routers import mobile_auth as ma
    client.cookies.clear()
    try:
        db.execute("DELETE FROM settings WHERE key=?", ("mobile_auth_mode",))
        pw_path = os.path.join(ma.cfg.DATA_DIR, ma.WEB_PW_FILE)
        if os.path.isfile(pw_path):
            os.remove(pw_path)
        assert client.post("/api/auth/security/password", json={"password": "FirstPass123"}).status_code == 200
        # 已存在口令时，修改必须带原口令
        assert client.post("/api/auth/security/password", json={"password": "SecondPass123"}).status_code == 400
        assert client.post("/api/auth/security/password", json={"password": "SecondPass123", "old_password": "wrong"}).status_code == 400
        assert client.post("/api/auth/security/password", json={"password": "SecondPass123", "old_password": "FirstPass123"}).status_code == 200
        assert ma.verify_web_password("SecondPass123") is True
        assert ma.verify_web_password("FirstPass123") is False
        assert client.post("/api/auth/security/password", json={"password": "short"}).status_code == 400
    finally:
        client.cookies.clear()


def test_download_path_traversal_blocked(client):
    for url in (
        "/api/backup/download/..%2f..%2fetc%2fpasswd",
        "/api/backup/download/%2e%2e%2f%2e%2e%2fetc%2fpasswd",
        "/api/backup/download/..\\..\\etc\\passwd",
    ):
        r = client.get(url)
        assert r.status_code in (400, 403, 404), (url, r.status_code, r.text[:120])
        assert b"root:" not in r.content
    for url in ("/media/mobile/..%2f..%2fapp.db", "/media/mobile/%2e%2e/%2e%2e/app.db"):
        r = client.get(url)
        assert r.status_code in (400, 403, 404), (url, r.status_code)
        assert b"SQLite format" not in r.content


# ---------------- 纯净镜像数据脚本 ----------------
def _make_fake_data(d):
    """构造带“作者私密数据”的模拟数据目录。"""
    os.makedirs(os.path.join(d, "assets", "mobile"), exist_ok=True)
    os.makedirs(os.path.join(d, "assets", "common"), exist_ok=True)
    os.makedirs(os.path.join(d, "fonts"), exist_ok=True)
    os.makedirs(os.path.join(d, "backups"), exist_ok=True)
    open(os.path.join(d, "assets", "common", "private.png"), "wb").write(b"PRIVATE-IMG")
    open(os.path.join(d, "assets", "mobile", "miseva-latest.apk"), "wb").write(b"APK-BYTES")
    open(os.path.join(d, "fonts", "simhei.ttf"), "wb").write(b"FONT")
    open(os.path.join(d, "backups", "old-backup.tgz"), "wb").write(b"BACKUP")
    for fn, content in (("instance_id", "AUTHOR_INSTANCE"), (".enc_key", "AUTHOR_ENC_KEY"), ("desktop_admin.key", "AUTHOR_DESK_KEY"), ("web_admin.hash", '{"salt":"a","hash":"b"}'), ("discovery_local.json", '{"secret":"x"}')):
        with open(os.path.join(d, fn), "w") as f:
            f.write(content)
    os.chmod(os.path.join(d, ".enc_key"), 0o600)
    con = sqlite3.connect(os.path.join(d, "app.db"))
    con.executescript("""
    CREATE TABLE providers(id TEXT PRIMARY KEY, name TEXT, kind TEXT, base_url TEXT, api_key TEXT, models TEXT, enabled INTEGER, created_at INTEGER, thinking TEXT DEFAULT '');
    CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE projects(id TEXT PRIMARY KEY, name TEXT, description TEXT, created_at INTEGER, updated_at INTEGER);
    CREATE TABLE shots(id TEXT PRIMARY KEY, project_id TEXT, prompt TEXT);
    CREATE TABLE assets(id TEXT PRIMARY KEY, project_id TEXT, kind TEXT, name TEXT, path TEXT);
    CREATE TABLE tasks(id TEXT PRIMARY KEY, project_id TEXT, type TEXT, status TEXT);
    CREATE TABLE app_devices(id TEXT PRIMARY KEY, instance_id TEXT, token_hash TEXT, name TEXT, platform TEXT, role TEXT, scopes_json TEXT, push_token TEXT, push_channel TEXT, created_at INTEGER, last_seen_at INTEGER, last_ip TEXT, revoked_at INTEGER);
    CREATE TABLE app_pair_codes(id TEXT PRIMARY KEY, code_hash TEXT, short_code_hash TEXT, role TEXT, created_by TEXT, expires_at INTEGER, used_at INTEGER, attempts INTEGER, device_id TEXT, created_at INTEGER);
    CREATE TABLE app_notifications(id TEXT PRIMARY KEY, device_id TEXT, kind TEXT, title TEXT, body TEXT, payload_json TEXT, read_at INTEGER, created_at INTEGER);
    CREATE TABLE conversations(id TEXT PRIMARY KEY, project_id TEXT, title TEXT);
    CREATE TABLE messages(id TEXT PRIMARY KEY, conversation_id TEXT, content TEXT);
    """)
    with con:
        con.execute("INSERT INTO providers VALUES('p-local','本机写作','llm','http://127.0.0.1:6010/v1','enc:v1:AAAA','[\"qwen3-4b\"]',1,1,'')")
        con.execute("INSERT INTO providers VALUES('p-remote','DeepSeek','llm','https://api.deepseek.com/v1','enc:v1:BBBB','[\"deepseek-chat\"]',1,2,'')")
        con.execute("INSERT INTO settings VALUES('app', ?)", (json.dumps({"name": "觅映", "version": "2.0", "update_manifest": "https://github.com/miseva-studio/miseva/releases/latest/download/update-manifest.json"}),))
        con.execute("INSERT INTO settings VALUES('mobile_auth_mode', ?)", (json.dumps("strict"),))
        con.execute("INSERT INTO settings VALUES('active_llm', ?)", (json.dumps({"provider_id": "p-remote", "model": "deepseek-chat"}),))
        con.execute("INSERT INTO settings VALUES('active_image', ?)", (json.dumps({"provider_id": "p-local", "model": "qwen3-4b"}),))
        con.execute("INSERT INTO settings VALUES('network', ?)", (json.dumps({"github_proxy": "https://gh-proxy.com/", "api_key": "sk-plain-should-be-cleared", "hf_endpoint": "https://hf-mirror.com"}),))
        con.execute("INSERT INTO settings VALUES('web_search', ?)", (json.dumps({"provider": "custom", "base_url": "https://search.example.com?q={query}", "api_key": "enc:v1:CCCC", "token": "plain-token-should-clear"}),))
        con.execute("INSERT INTO projects VALUES('proj1','作者私密剧本项目','desc',1,2)")
        con.execute("INSERT INTO shots VALUES('s1','proj1','作者的镜头提示词')")
        con.execute("INSERT INTO assets VALUES('a1','proj1','image','私密素材','common/private.png')")
        con.execute("INSERT INTO tasks VALUES('t1','proj1','video','done')")
        con.execute("INSERT INTO conversations VALUES('c1','proj1','作者对话')")
        con.execute("INSERT INTO messages VALUES('m1','c1','私密聊天内容')")
        con.execute("INSERT INTO app_devices VALUES('dev1','AUTHOR_INSTANCE','hash1','作者手机','android','owner','{}','','',1,1,'1.2.3.4',0)")
        con.execute("INSERT INTO app_pair_codes VALUES('pc1','h','s','owner','desktop',9999999999,0,0,'',1)")
        con.execute("INSERT INTO app_notifications VALUES('n1','dev1','info','t','b','{}',0,1)")
    con.commit()
    con.close()


def _db_dump(db_path, tables=None):
    con = sqlite3.connect(db_path)
    out = {}
    try:
        names = tables or [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        for t in names:
            try:
                out[t] = [tuple(r) for r in con.execute('SELECT * FROM "%s" ORDER BY rowid' % t)]
            except Exception:
                out[t] = []
    finally:
        con.close()
    return out


def test_clean_copy_sanitizes_secrets_and_keeps_local_provider(tmp_path):
    mod = _load_mirror()
    src = tmp_path / "src_data"
    dst = tmp_path / "clean_data"
    _make_fake_data(str(src))
    stats = mod.clean_copy(str(src), str(dst), wipe_projects=True)
    assert stats["enc_left"] == 0
    assert (dst / "app.db").is_file()
    # 账号/配对码/通知清空；个人项目数据清空
    con = sqlite3.connect(str(dst / "app.db"))
    try:
        for t in ("app_devices", "app_pair_codes", "app_notifications", "projects", "shots", "assets", "tasks", "conversations", "messages"):
            assert con.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0] == 0, t
        rows = list(con.execute("SELECT id, base_url, api_key FROM providers"))
        assert [r[0] for r in rows] == ["p-local"], "非本机 provider 应被删除，本机 provider 保留"
        assert (rows[0][2] or "") == "", "本机 provider 的旧密文 api_key 应被清空"
        # 全库无 enc:v1: 残留
        left = 0
        for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
            cols = [c[1] for c in con.execute('PRAGMA table_info("%s")' % t)]
            for r in con.execute('SELECT %s FROM "%s"' % (",".join('"%s"' % c for c in cols), t)):
                for v in r:
                    if isinstance(v, str) and "enc:v1:" in v:
                        left += 1
        assert left == 0
        # 默认接口引用已清理：active_llm 指向被删的 p-remote → 清空
        al = json.loads(con.execute("SELECT value FROM settings WHERE key='active_llm'").fetchone()[0])
        assert al.get("provider_id") == "" and al.get("model") == ""
        # settings 中明文敏感值被清空、非敏感配置保留
        net = json.loads(con.execute("SELECT value FROM settings WHERE key='network'").fetchone()[0])
        assert net.get("api_key") == "" and net.get("hf_endpoint") == "https://hf-mirror.com"
        ws = json.loads(con.execute("SELECT value FROM settings WHERE key='web_search'").fetchone()[0])
        assert ws.get("api_key") == "" and ws.get("token") == "" and "q={query}" in ws.get("base_url", "")
    finally:
        con.close()
    # 敏感文件删除、媒体清空但安装包/字体保留、备份清空
    for fn in ("instance_id", ".enc_key", "desktop_admin.key", "web_admin.hash", "discovery_local.json"):
        assert not (dst / fn).exists(), fn
    con3 = sqlite3.connect(str(dst / "app.db"))
    assert json.loads(con3.execute("SELECT value FROM settings WHERE key='mobile_auth_mode'").fetchone()[0]) == "compat"
    con3.close()
    assert (dst / "assets" / "mobile" / "miseva-latest.apk").is_file()
    assert (dst / "fonts" / "simhei.ttf").is_file()
    assert not (dst / "assets" / "common" / "private.png").exists()
    assert not (dst / "backups" / "old-backup.tgz").exists()
    # 源目录完全未被修改
    assert (src / ".enc_key").is_file() and (src / "instance_id").is_file()
    assert (src / "assets" / "common" / "private.png").is_file()


def test_clean_copy_refuses_live_dir_and_leaves_it_untouched(tmp_path):
    mod = _load_mirror()
    src = tmp_path / "src_data"
    _make_fake_data(str(src))
    live = mod.DEFAULT_LIVE_DIR
    before = None
    if os.path.isdir(live):
        dbp = os.path.join(live, "app.db")
        before = os.path.getmtime(dbp) if os.path.isfile(dbp) else None
    with pytest.raises(mod.MirrorError):
        mod.clean_copy(str(src), live, wipe_projects=True)
    if before is not None:
        assert os.path.getmtime(os.path.join(live, "app.db")) == before
    # 非空目录也被拒绝
    nonempty = tmp_path / "nonempty"
    nonempty.mkdir()
    (nonempty / "x.txt").write_text("x")
    with pytest.raises(mod.MirrorError):
        mod.clean_copy(str(src), str(nonempty))


def _run_fresh_boot(data_dir: str) -> dict:
    """子进程隔离子环境：用净化后的目录启动真实 app，验证首启自动生成新密钥/新实例、首个配对是 owner。"""
    backend = str(ROOT / "backend")
    script = r'''
import json, os, sys
sys.path.insert(0, %r)
from fastapi.testclient import TestClient
from app import db
from app.main import app
db.init()
c = TestClient(app)
out = {}
r = c.get("/api/providers"); out["providers"] = r.status_code
r = c.get("/api/projects"); out["projects"] = (r.status_code, r.json() if r.status_code == 200 else None)
r = c.post("/api/auth/pair-code", json={"role": "viewer"}); out["pair"] = (r.status_code, r.json() if r.status_code == 200 else None)
print("BOOT_RESULT=" + json.dumps(out, ensure_ascii=False))
''' % backend
    env = dict(os.environ)
    env["AISTUDIO_DATA"] = data_dir
    env["AISTUDIO_HOME"] = "/opt/aistudio"
    env["MISEVA_AUTH_MODE"] = ""
    env["PYTHONPATH"] = backend
    p = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, timeout=120, env=env, cwd=backend)
    assert p.returncode == 0, (p.stdout[-2000:], p.stderr[-2000:])
    line = [l for l in p.stdout.splitlines() if l.startswith("BOOT_RESULT=")]
    assert line, p.stdout[-2000:]
    return json.loads(line[-1][len("BOOT_RESULT="):])


def test_clean_copy_fresh_boot_regenerates_secrets_and_first_pair_is_owner(tmp_path):
    mod = _load_mirror()
    src = tmp_path / "src_data"
    dst = tmp_path / "clean_data"
    _make_fake_data(str(src))
    mod.clean_copy(str(src), str(dst), wipe_projects=True)
    res = _run_fresh_boot(str(dst))
    assert res["providers"] == 200
    assert res["projects"][0] == 200 and res["projects"][1] == []
    assert res["pair"][0] == 200 and res["pair"][1].get("role") == "owner", "干净镜像首个配对码必须自动是机主"
    key = dst / ".enc_key"
    inst = dst / "instance_id"
    assert key.is_file() and (os.stat(str(key)).st_mode & 0o777) == 0o600
    assert inst.is_file() and inst.read_text().strip() != "AUTHOR_INSTANCE"
    assert key.read_text().strip() != "AUTHOR_ENC_KEY"


def test_backup_apply_restore_roundtrip_keeps_all_author_data(tmp_path, monkeypatch):
    mod = _load_mirror()
    live = tmp_path / "live_data"
    b_root = tmp_path / "backup_root"
    b_root.mkdir()
    sk_dir = tmp_path / "secure-keys"
    sk_dir.mkdir()
    (sk_dir / "miseva-release.jks").write_bytes(b"JKS-KEYSTORE-BYTES")
    (sk_dir / "key.properties").write_bytes(b"storePassword=topsecret")
    kp_file = tmp_path / "android" / "key.properties"
    kp_file.parent.mkdir()
    kp_file.write_bytes(b"keyAlias=miseva\nstorePassword=topsecret")

    _make_fake_data(str(live))
    monkeypatch.setenv("MISEVA_SKIP_QUEUE_CHECK", "1")
    before_dump = _db_dump(str(live / "app.db"))
    before_files = {fn: open(os.path.join(str(live), fn), "rb").read()
                    for fn in (".enc_key", "instance_id", "desktop_admin.key", "web_admin.hash", "discovery_local.json")}
    before_media = (live / "assets" / "common" / "private.png").read_bytes()
    pw = "StrongBackupPw123"

    # 未传确认标志必须拒绝且不改动
    with pytest.raises(mod.MirrorError):
        mod.apply_for_image_save(str(live), str(b_root), True, False, password=pw, service=mod.NullService())
    assert (live / ".enc_key").is_file() and (live / "instance_id").read_text() == "AUTHOR_INSTANCE"

    # 正式执行：强加密备份 → 停服原地净化（清理签名私钥，不留明文备份）
    res = mod.apply_for_image_save(
        str(live), str(b_root), True, True, password=pw, service=mod.NullService(),
        secure_keys_dir=str(sk_dir), key_properties=str(kp_file),
    )
    bdir = res["backup_dir"]
    assert os.path.isfile(os.path.join(bdir, "manifest.json"))
    assert os.path.isfile(os.path.join(bdir, "backup.tar.gz.enc"))
    # 备份目录里绝不能出现明文数据库或密钥文件
    all_bfiles = []
    for root, _ds, fns in os.walk(bdir):
        for fn in fns:
            all_bfiles.append(fn)
    assert set(all_bfiles) == {"manifest.json", "backup.tar.gz.enc"}, all_bfiles
    assert os.path.isfile(os.path.join(bdir, "backup.tar.gz.enc")) and os.path.getsize(os.path.join(bdir, "backup.tar.gz.enc")) > 200
    # live 目录内秘密文件、个人数据、签名私钥全部清除
    for fn in before_files:
        assert not os.path.exists(os.path.join(str(live), fn)), fn
    assert not (sk_dir / "miseva-release.jks").exists() and not (sk_dir / "key.properties").exists()
    assert not kp_file.exists()
    con = sqlite3.connect(str(live / "app.db"))
    try:
        assert con.execute("SELECT COUNT(*) FROM projects").fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM app_devices").fetchone()[0] == 0
        assert json.loads(con.execute("SELECT value FROM settings WHERE key='mobile_auth_mode'").fetchone()[0]) == "compat"
    finally:
        con.close()
    # 净化后数据目录里的秘密文件已被彻底删除
    assert not os.path.exists(os.path.join(str(live), ".enc_key"))
    assert res["manifest"]["archive_sha256"]

    # 错误密码还原失败，且 live 保持净化状态、无残留临时明文目录
    with pytest.raises(mod.MirrorError):
        mod.restore_from(bdir, str(live), password="WrongPassword999", service=mod.NullService(),
                         secure_keys_dir=str(sk_dir), key_properties=str(kp_file))
    leftovers_bad = [n for n in os.listdir(str(tmp_path)) if "restore_tmp" in n or "pre_restore_hold" in n]
    assert leftovers_bad == []

    # 正确密码还原
    out = mod.restore_from(bdir, str(live), password=pw, service=mod.NullService(),
                           secure_keys_dir=str(sk_dir), key_properties=str(kp_file))
    assert out["live_dir"] == str(live) and out["ok"] is True
    after_dump = _db_dump(str(live / "app.db"))
    assert after_dump == before_dump, "还原后数据库必须与净化前逐行一致"
    for fn, content in before_files.items():
        assert open(os.path.join(str(live), fn), "rb").read() == content, fn
    assert (live / "assets" / "common" / "private.png").read_bytes() == before_media
    assert (sk_dir / "miseva-release.jks").read_bytes() == b"JKS-KEYSTORE-BYTES"
    assert kp_file.read_bytes() == b"keyAlias=miseva\nstorePassword=topsecret"
    assert (os.stat(str(live / ".enc_key")).st_mode & 0o777) == 0o600
    # 明文兜底 / 临时解压目录必须全部清理干净
    all_names = os.listdir(str(tmp_path))
    assert not [n for n in all_names if "restore_tmp" in n or "pre_restore_hold" in n or ".old_" in n or "clean_build" in n], all_names
