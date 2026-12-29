"""P4 权限矩阵 / 确认头 / 清理引用保护 / APP 在线更新配置 回归。

不触发真实高危动作：权限判定主要走 mobile_auth._evaluate（纯规则无副作用），
路由级只调用轻量只读或可回退的配置接口。
"""
import os
import time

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


def _pair(client, role, name="P4机"):
    from app import db
    r = client.post("/api/auth/pair-code", json={"role": role})
    assert r.status_code == 200, r.text
    code = r.json()["pair_code"]
    r2 = client.post("/api/auth/pair", json={"pair_code": code, "device_name": name, "platform": "android"})
    assert r2.status_code == 200, r2.text
    j = r2.json()
    # 配对码一律发放机主；权限矩阵回归按旧角色写入 DB 模拟遗留设备
    if role and role != j.get("role"):
        db.execute("UPDATE app_devices SET role=? WHERE id=?", (role, j["device_id"]))
        j["role"] = role
    return j


def _evaluate(method, path, token=None, extra_headers=None):
    from starlette.requests import Request
    from app.routers import mobile_auth as ma
    hdrs = []
    if token:
        hdrs.append((b"authorization", ("Bearer " + token).encode()))
    for k, v in (extra_headers or {}).items():
        hdrs.append((k.lower().encode(), str(v).encode()))
    scope = {
        "type": "http",
        "method": method,
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "headers": hdrs,
        "client": ("203.0.113.30", 6666),  # 非回环（模拟公网手机）
        "scheme": "https",
        "server": ("inst.example.com", 443),
    }
    return ma._evaluate(Request(scope))


P4_CONFIRM_OWNER_PATHS = [
    ("POST", "/api/backup/restore"),
    ("POST", "/api/system/restart"),
    ("POST", "/api/update/apply"),
    ("POST", "/api/update/rollback"),
    ("POST", "/api/comfy/switch"),
    ("POST", "/api/comfy/install"),
    ("POST", "/api/space/clean"),
]

P4_OWNER_ONLY = [
    ("POST", "/api/settings/active_llm"),
    ("POST", "/api/providers"),
    ("PATCH", "/api/providers/p1"),
    ("DELETE", "/api/providers/p1"),
    ("POST", "/api/backup/settings"),
    ("POST", "/api/backup/run"),
    ("POST", "/api/system/restart"),
    ("POST", "/api/space/clean"),
    ("POST", "/api/update/apply"),
    ("POST", "/api/comfy/switch"),
    ("POST", "/api/comfy/install"),
    ("POST", "/api/dispatch/rules"),
    ("POST", "/api/budget/settings"),
    ("POST", "/api/budget/ledger/clear"),
    ("POST", "/api/web-search/settings"),
    ("POST", "/api/system/academic"),
    ("POST", "/api/academic-network"),
    ("POST", "/api/recipes/manage/save"),
    ("POST", "/api/recipes/manage/delete"),
    ("POST", "/api/recipes/manage/enabled"),
    ("POST", "/api/recipes/manage/import"),
    ("POST", "/api/recipes/manage/restore"),
    ("POST", "/api/recipes/compat"),
    ("POST", "/api/write-skills"),
    ("POST", "/api/write-skills/override"),
    ("POST", "/api/write-skills/import"),
    ("DELETE", "/api/write-skills/x"),
    ("POST", "/api/experts"),
    ("PATCH", "/api/experts/e1"),
    ("DELETE", "/api/experts/e1"),
    ("POST", "/api/experts/seed"),
    ("PATCH", "/api/skills/s1"),
    ("DELETE", "/api/skills/s1"),
    ("POST", "/api/mobile/app-update"),
    ("GET", "/api/backup/download/a.zip"),
]

P4_OPERATOR_GETS = [
    "/api/dispatch/state",
    "/api/dispatch/rules",
    "/api/dispatch/autocheck/last",
    "/api/dispatch/skill-suggestions",
    "/api/system/status",
    "/api/local-ai/status",
    "/api/comfy/live",
    "/api/core/status",
    "/api/services",
    "/api/space/status",
    "/api/space/scan",
    "/api/backup/settings",
    "/api/backup/list",
    "/api/update/check",
    "/api/update/backups",
    "/api/comfy/versions",
    "/api/comfy/official",
    "/api/comfy/install/status",
    "/api/providers",
    "/api/settings",
    "/api/rules/models",
    "/api/rules/preview",
    "/api/recipes",
    "/api/recipes/manage",
    "/api/recipes/compat",
    "/api/write-skills",
    "/api/write-skills/effective",
    "/api/experts",
    "/api/skills",
    "/api/budget/summary",
    "/api/budget/settings",
    "/api/budget/ledger",
    "/api/web-search/settings",
    "/api/academic-network",
    "/api/mobile/app-update",
]


def test_operator_reads_allowed_and_p4_writes_owner_only(client):
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")
    tok = op["device_token"]
    for path in P4_OPERATOR_GETS:
        code, detail, _ = _evaluate("GET", path, tok)
        assert code == 0, ("GET", path, code, detail)
    for method, path in P4_OWNER_ONLY:
        code, detail, _ = _evaluate(method, path, tok)
        assert code == 403, (method, path, code, detail)
    # operator 仍允许普通业务写（暂停派发 / 取消排队）
    for method, path in [("POST", "/api/dispatch/pause"), ("POST", "/api/dispatch/queue/cancel")]:
        code, detail, _ = _evaluate(method, path, tok)
        assert code == 0, (method, path, code, detail)


def test_viewer_blocked_on_p4_writes_but_reads_allowed(client):
    _pair(client, "owner", "机主")
    vw = _pair(client, "viewer", "查看者")
    tok = vw["device_token"]
    for path in P4_OPERATOR_GETS:
        code, detail, _ = _evaluate("GET", path, tok)
        assert code == 0, ("GET", path, code, detail)
    for method, path in P4_OWNER_ONLY[:15]:
        code, detail, _ = _evaluate(method, path, tok)
        assert code == 403, (method, path, code, detail)


def test_owner_confirm_header_and_operator_blocked_even_with_header(client):
    _pair(client, "owner", "机主")
    ow = _pair(client, "owner", "机主2")
    op = _pair(client, "operator", "操作员")
    otok, optok = ow["device_token"], op["device_token"]
    for method, path in P4_CONFIRM_OWNER_PATHS:
        code, detail, _ = _evaluate(method, path, otok)
        assert code == 403 and "确认" in (detail or ""), (method, path, code, detail)
        code2, _, _ = _evaluate(method, path, otok, {"X-Miseva-Confirm": "1"})
        assert code2 == 0, (method, path, code2)
        # operator 即使带确认头也必须被拒绝
        code3, _, _ = _evaluate(method, path, optok, {"X-Miseva-Confirm": "1"})
        assert code3 == 403, (method, path, code3)


def test_min_app_version_and_app_update_config(client):
    from app import db
    from app.routers import mobile_auth as ma
    _pair(client, "owner", "机主")
    ow = _pair(client, "owner", "机主2")
    op = _pair(client, "operator", "操作员")
    vw = _pair(client, "viewer", "查看者")
    old = db.get_setting("mobile_app_update", None)
    try:
        # 默认最低版本 0.0.0
        db.execute("DELETE FROM settings WHERE key=?", ("mobile_app_update",))
        me = client.get("/api/auth/me", headers=_hdr(ow["device_token"]))
        assert me.status_code == 200
        assert me.json().get("min_app_version") == "0.0.0"
        bs = client.get("/api/mobile/bootstrap", headers=_hdr(ow["device_token"]))
        assert bs.status_code == 200
        assert bs.json().get("min_app_version") == "0.0.0"
        assert "app_update_url" in bs.json()

        # owner 保存
        r = client.post("/api/mobile/app-update", headers=_hdr(ow["device_token"]),
                        json={"manifest_url": "https://example.com/app/version.json", "min_app_version": "1.0.0"})
        assert r.status_code == 200, r.text
        assert r.json().get("min_app_version") == "1.0.0"
        me2 = client.get("/api/auth/me", headers=_hdr(vw["device_token"]))
        assert me2.json().get("min_app_version") == "1.0.0"
        assert me2.json().get("app_update_url") == "https://example.com/app/version.json"
        bs2 = client.get("/api/mobile/bootstrap", headers=_hdr(vw["device_token"]))
        assert bs2.json().get("min_app_version") == "1.0.0"
        assert bs2.json().get("app_update_url") == "https://example.com/app/version.json"

        # 校验拦截
        bad = client.post("/api/mobile/app-update", headers=_hdr(ow["device_token"]), json={"manifest_url": "http://insecure/x.json"})
        assert bad.status_code == 400
        bad2 = client.post("/api/mobile/app-update", headers=_hdr(ow["device_token"]), json={"min_app_version": "abc"})
        assert bad2.status_code == 400
        # 站内相对路径（跟随当前实例地址，实例重启换域名后自动指向新地址）
        rel = client.post("/api/mobile/app-update", headers=_hdr(ow["device_token"]),
                          json={"manifest_url": "/media/mobile/version.json"})
        assert rel.status_code == 200, rel.text
        assert client.get("/api/auth/me", headers=_hdr(vw["device_token"])).json().get("app_update_url") == "/media/mobile/version.json"
        # 恢复为绝对地址，后续断言不受影响
        client.post("/api/mobile/app-update", headers=_hdr(ow["device_token"]),
                    json={"manifest_url": "https://example.com/app/version.json"})
        # operator / viewer 写 403（中间件）
        for tok in (op["device_token"], vw["device_token"]):
            d = client.post("/api/mobile/app-update", headers=_hdr(tok), json={"min_app_version": "9.9.9"})
            assert d.status_code == 403, d.text[:120]
        # 登录设备可读
        rd = client.get("/api/mobile/app-update", headers=_hdr(op["device_token"]))
        assert rd.status_code == 200 and rd.json().get("min_app_version") == "1.0.0"
    finally:
        try:
            if old is None:
                db.execute("DELETE FROM settings WHERE key=?", ("mobile_app_update",))
            else:
                db.set_setting("mobile_app_update", old)
        except Exception:
            pass


def test_space_clean_protects_all_canvas_and_db_references(client, tmp_path):
    """核心回归：画布 B 从未在客户端加载过，只清理画布 A 的候选时，B 引用的文件绝不被删除。"""
    from app import db, space
    from app import config as cfg

    asset_dir = os.path.realpath(cfg.ASSET_DIR)
    os.makedirs(asset_dir, exist_ok=True)
    old = time.time() - 7200

    def mk(name):
        p = os.path.join(asset_dir, name)
        with open(p, "wb") as f:
            f.write(b"x" * 2048)
        os.utime(p, (old, old))
        return p

    f_a = mk("p4_canvas_a_ref.png")
    f_b = mk("p4_canvas_b_ref.png")
    f_s = mk("p4_settings_ref.png")
    f_shot = mk("p4_shot_params_ref.png")
    f_orphan = mk("p4_orphan_file.png")
    ca, cb, cs = "p4_cv_a", "p4_cv_b", "p4_snap"
    keys = ("p4_test_ref_proj", "p4_test_ref_shot")
    try:
        # 画布 A：仅 A 引用 f_a
        db.execute("INSERT OR REPLACE INTO canvases(id,project_id,title,data,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                   (ca, "", "A", '{"nodes":[{"id":"n1","url":"/media/p4_canvas_a_ref.png","type":"image"}]}', 1, 1))
        # 画布 B：引用 f_b（模拟从未在客户端加载过）
        db.execute("INSERT OR REPLACE INTO canvases(id,project_id,title,data,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                   (cb, "", "B", '{"nodes":[{"id":"n2","data":{"assetUrl":"/api/media/asset/p4_canvas_b_ref.png","path":"assets/p4_canvas_b_ref.png"}}]}', 1, 1))
        # 画布快照（嵌套 JSON 字符串）引用 f_s
        db.execute("INSERT OR REPLACE INTO canvas_snapshots(id,canvas_id,title,data,created_at) VALUES(?,?,?,?,?)",
                   (cs, ca, "snap", '{"board":{"nodes":[{"src":"/media/p4_settings_ref.png"}]}}', 1))
        # 分镜 params JSON 引用 f_shot
        db.execute("INSERT OR REPLACE INTO shots(id,project_id,script_id,idx,params) VALUES(?,?,?,?,?)",
                   ("p4_test_ref_shot", "", "", 1, '{"tl":{"src":"/media/p4_shot_params_ref.png"}}'))
        # 设置里引用 f_s
        db.set_setting("p4_test_ref_slot", {"cover": "/media/p4_settings_ref.png"})

        sc = space.scan()
        orphan_rels = {c["rel"] for c in sc["candidates"] if c["kind"] == "orphan"}
        assert "assets/p4_orphan_file.png" in orphan_rels
        for f in (f_a, f_b, f_s, f_shot):
            rel = "assets/" + os.path.basename(f)
            assert rel not in orphan_rels, ("被引用文件不应成为清理候选", rel)

        # 只传画布 A 的候选清单 + 故意把 B 的路径塞进 items：B 也不能被删
        res = space.clean(kinds=["orphan"], items=["assets/p4_canvas_a_ref.png", "assets/p4_canvas_b_ref.png", "assets/p4_orphan_file.png"])
        assert res["ok"] is True
        assert os.path.isfile(f_a) and os.path.isfile(f_b) and os.path.isfile(f_s) and os.path.isfile(f_shot)
        assert not os.path.exists(f_orphan)
    finally:
        try:
            db.execute("DELETE FROM canvases WHERE id IN (?,?)", (ca, cb))
            db.execute("DELETE FROM canvas_snapshots WHERE id=?", (cs,))
            db.execute("DELETE FROM shots WHERE id=?", ("p4_test_ref_shot",))
            db.execute("DELETE FROM settings WHERE key=?", ("p4_test_ref_slot",))
        except Exception:
            pass
        for f in (f_a, f_b, f_s, f_shot):
            try:
                os.remove(f)
            except Exception:
                pass


def test_space_clean_empty_request_does_not_delete(client, tmp_path):
    from app import space
    from app import config as cfg
    asset_dir = os.path.realpath(cfg.ASSET_DIR)
    os.makedirs(asset_dir, exist_ok=True)
    old = time.time() - 7200
    p = os.path.join(asset_dir, "p4_empty_guard.png")
    with open(p, "wb") as f:
        f.write(b"x" * 16)
    os.utime(p, (old, old))
    try:
        r = space.clean(kinds=None, items=None)
        assert r["removed"] == 0 and os.path.isfile(p)
    finally:
        try:
            os.remove(p)
        except Exception:
            pass
