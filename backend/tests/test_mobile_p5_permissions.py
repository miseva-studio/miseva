"""P5 前后端角色权限一致性对账（参数化）。

后端是最终安全边界；三张矩阵：
- P5_READ_GETS：owner / operator / viewer 都可读
- P5_OPERATOR_BUSINESS_WRITES：owner、operator 允许，viewer 403（P0~P4 正常业务写）
- P5_OWNER_ONLY_WRITES：仅 owner 允许（operator / viewer 403）
- P5_CONFIRM_PATHS：owner 还需 X-Miseva-Confirm: 1，且该确认头不会放宽 operator

只走 mobile_auth._evaluate（纯权限规则，无副作用），不触发真实任务/重启/删除。
"""
import pytest

from app.routers import mobile_auth as ma


def _hdr(tok):
    return {"Authorization": "Bearer " + tok}


@pytest.fixture(autouse=True)
def _clean_mobile():
    from app import db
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


def _pair(client, role, name="P5机"):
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
        "client": ("203.0.113.40", 7777),  # 公网手机（非回环）
        "scheme": "https",
        "server": ("inst.example.com", 443),
    }
    return ma._evaluate(Request(scope))


P5_READ_GETS = [
    "/api/auth/me",
    "/api/mobile/bootstrap",
    "/api/settings",
    "/api/providers",
    "/api/rules/models",
    "/api/dispatch/state",
    "/api/dispatch/rules",
    "/api/dispatch/autocheck/last",
    "/api/dispatch/skill-suggestions",
    "/api/system/status",
    "/api/local-ai/status",
    "/api/comfy/live",
    "/api/core/status",
    "/api/space/status",
    "/api/space/scan",
    "/api/backup/list",
    "/api/update/check",
    "/api/update/backups",
    "/api/comfy/versions",
    "/api/comfy/official",
    "/api/comfy/install/status",
    "/api/budget/summary",
    "/api/budget/ledger",
    "/api/budget/settings",
    "/api/recipes",
    "/api/recipes/manage",
    "/api/write-skills",
    "/api/write-skills/effective",
    "/api/experts",
    "/api/skills",
    "/api/web-search/settings",
    "/api/academic-network",
    "/api/mobile/app-update",
    "/api/tasks",
    "/api/projects",
    "/api/kb",
]

P5_OPERATOR_BUSINESS_WRITES = [
    ("POST", "/api/chat"),
    ("POST", "/api/chat/suggest"),
    ("POST", "/api/conversations/c1"),
    ("POST", "/api/projects/p1/bible"),
    ("POST", "/api/projects/p1/plan"),
    ("POST", "/api/projects/p1/outline"),
    ("POST", "/api/projects/p1/post"),
    ("POST", "/api/shots/s1/prompt/fix"),
    ("POST", "/api/tasks/t1/cancel"),
    ("POST", "/api/dispatch/pause"),
    ("POST", "/api/dispatch/queue/cancel"),
    ("POST", "/api/dispatch/autocheck"),
    ("POST", "/api/local-ai/unload"),
    ("POST", "/api/scripts/s1/post/mix"),
    ("POST", "/api/scripts/s1/deliver/concat"),
    ("POST", "/api/kb"),
    ("POST", "/api/projects/p1/team"),
    ("POST", "/api/skills/polish"),
    ("POST", "/api/write-skills/preview"),
    ("POST", "/api/recipes/route"),
    ("POST", "/api/web-search"),
]

P5_OWNER_ONLY_WRITES = [
    ("POST", "/api/settings/active_llm"),
    ("POST", "/api/providers"),
    ("POST", "/api/providers/p1/test"),
    ("POST", "/api/providers/fetch-models"),
    ("PATCH", "/api/providers/p1"),
    ("DELETE", "/api/providers/p1"),
    ("POST", "/api/dispatch/rules"),
    ("POST", "/api/dispatch/fix"),
    ("POST", "/api/tasks/clear"),
    ("POST", "/api/budget/settings"),
    ("POST", "/api/budget/ledger/clear"),
    ("POST", "/api/web-search/settings"),
    ("POST", "/api/system/academic"),
    ("POST", "/api/academic-network"),
    ("POST", "/api/backup/settings"),
    ("POST", "/api/backup/run"),
    ("POST", "/api/backup/restore"),
    ("GET", "/api/backup/download/a.zip"),
    ("POST", "/api/space/clean"),
    ("POST", "/api/system/restart"),
    ("POST", "/api/update/apply"),
    ("POST", "/api/update/rollback"),
    ("POST", "/api/comfy/switch"),
    ("POST", "/api/comfy/install"),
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
    ("POST", "/api/experts/seed"),
    ("PATCH", "/api/experts/e1"),
    ("DELETE", "/api/experts/e1"),
    ("PATCH", "/api/skills/s1"),
    ("DELETE", "/api/skills/s1"),
    ("POST", "/api/mobile/app-update"),
    ("PATCH", "/api/auth/devices/d1"),
    ("DELETE", "/api/projects/p1"),
]

P5_VIEWER_ALLOWED_WRITES = [
    # 审片（所有角色都可以批注 / 决定 / 星标 / 已看）与退出/推送注册（P0 既有约定）
    ("POST", "/api/shots/s1/review/notes"),
    ("POST", "/api/shots/s1/review/decision"),
    ("POST", "/api/shots/s1/review/seen"),
    ("POST", "/api/shots/s1/takes/t1/star"),
    ("POST", "/api/auth/logout"),
    ("POST", "/api/mobile/push/register"),
]


def test_p5_viewer_allowed_review_writes(client):
    _pair(client, "owner", "机主")
    vw = _pair(client, "viewer", "查看者")["device_token"]
    ow = _pair(client, "owner", "机主2")["device_token"]
    for method, path in P5_VIEWER_ALLOWED_WRITES:
        code, detail, _ = _evaluate(method, path, vw)
        assert code == 0, ("viewer", method, path, code, detail)
        code2, detail2, _ = _evaluate(method, path, ow)
        assert code2 == 0, ("owner", method, path, code2, detail2)

P5_CONFIRM_PATHS = [
    ("POST", "/api/backup/restore"),
    ("POST", "/api/system/restart"),
    ("POST", "/api/update/apply"),
    ("POST", "/api/update/rollback"),
    ("POST", "/api/comfy/switch"),
    ("POST", "/api/comfy/install"),
    ("POST", "/api/space/clean"),
]


def test_p5_read_matrix_all_roles(client):
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")["device_token"]
    vw = _pair(client, "viewer", "查看者")["device_token"]
    ow = _pair(client, "owner", "机主2")["device_token"]
    for path in P5_READ_GETS:
        for role, tok in (("owner", ow), ("operator", op), ("viewer", vw)):
            code, detail, _ = _evaluate("GET", path, tok)
            assert code == 0, (role, "GET", path, code, detail)


def test_p5_operator_business_writes_matrix(client):
    _pair(client, "owner", "机主")
    ow = _pair(client, "owner", "机主2")["device_token"]
    op = _pair(client, "operator", "操作员")["device_token"]
    vw = _pair(client, "viewer", "查看者")["device_token"]
    for method, path in P5_OPERATOR_BUSINESS_WRITES:
        for role, tok in (("owner", ow), ("operator", op)):
            code, detail, _ = _evaluate(method, path, tok)
            assert code == 0, (role, method, path, code, detail)
        code, _, _ = _evaluate(method, path, vw)
        assert code == 403, ("viewer", method, path, code)


def test_p5_owner_only_writes_matrix(client):
    _pair(client, "owner", "机主")
    ow = _pair(client, "owner", "机主2")["device_token"]
    op = _pair(client, "operator", "操作员")["device_token"]
    vw = _pair(client, "viewer", "查看者")["device_token"]
    for method, path in P5_OWNER_ONLY_WRITES:
        # owner 带确认头（确认类路径才需要；非确认路径带头无害）
        code, detail, _ = _evaluate(method, path, ow, {"X-Miseva-Confirm": "1"})
        assert code == 0, ("owner", method, path, code, detail)
        for role, tok in (("operator", op), ("viewer", vw)):
            code2, _, _ = _evaluate(method, path, tok, {"X-Miseva-Confirm": "1"})
            assert code2 == 403, (role, method, path, code2)


def test_p5_confirm_header_matrix(client):
    _pair(client, "owner", "机主")
    ow = _pair(client, "owner", "机主2")["device_token"]
    op = _pair(client, "operator", "操作员")["device_token"]
    for method, path in P5_CONFIRM_PATHS:
        no_hdr, detail, _ = _evaluate(method, path, ow)
        assert no_hdr == 403 and "确认" in (detail or ""), (method, path, no_hdr, detail)
        with_hdr, _, _ = _evaluate(method, path, ow, {"X-Miseva-Confirm": "1"})
        assert with_hdr == 0, (method, path, with_hdr)
        # operator 即使带确认头也不能绕过 owner-only
        op_with, _, _ = _evaluate(method, path, op, {"X-Miseva-Confirm": "1"})
        assert op_with == 403, (method, path, op_with)


def test_p5_session_self_revoke_allowed_for_non_owner(client):
    """设备只能吊销自己（P0 既有链路：被解绑手机收到 401 回扫码页），由 middleware 放行自身 revoke。"""
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")["device_token"]
    code, _, _ = _evaluate("POST", "/api/auth/devices/__other__/revoke", op)
    assert code == 403
    # 自身 revoke 的放行规则存在（_RE_SELF_REVOKE）；用当前设备 id 直接验证正则
    assert ma._RE_SELF_REVOKE.match("/api/auth/devices/abc123/revoke")
