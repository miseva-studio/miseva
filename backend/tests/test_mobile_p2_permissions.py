"""P2 权限矩阵回归：operator 可提交创作/素材/MV 请求，viewer 全部 403；高危接口保持收紧。

所有请求都用「会被业务校验直接拒绝（400/404/422）」的载荷或纯校验接口，
确保不会真正触发 ComfyUI 生成、云端扣费任务或修改真实数据。
"""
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


def _pair(client, role, name="P2机"):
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


# (method, path, json/kwargs, 期望的非 403 状态码集合)
_SAFE_CALLS = [
    ("POST", "/api/images/generate", {"json": {"prompt": ""}}, {400}),
    ("POST", "/api/videos/generate", {"json": {}}, {400}),
    ("POST", "/api/workflows/__no_such_wf__/run", {"json": {}}, {400, 404}),
    ("POST", "/api/video-studio/prompt/check", {"json": {"prompt": "", "workflowId": ""}}, {200}),
    ("POST", "/api/video-studio/upload", {}, {400, 422}),
    ("POST", "/api/assets/upload", {}, {400, 422}),
    ("POST", "/api/assets/quote", {"json": {}}, {400}),
    ("PATCH", "/api/assets/__no_such_asset__", {"json": {}}, {400, 404}),
    ("POST", "/api/assets/__no_such_asset__/variant", {"json": {}}, {404}),
    ("POST", "/api/mv/analyze", {"json": {}}, {400}),
    ("POST", "/api/mv/projects", {"json": {}}, {400}),
    ("POST", "/api/mv/prompt", {"json": {}}, {400}),
    ("POST", "/api/uploads/audio", {}, {400, 422}),
    ("POST", "/api/projects/__no_such_pid__/assets/extract", {"json": {}}, {400, 404}),
    ("POST", "/api/skills/polish", {"json": {"text": "", "kind": "skill_desc"}}, {200, 400}),
    ("POST", "/api/web-search", {"json": {"query": ""}}, {400}),
]


def test_operator_can_reach_p2_generation_and_assets_endpoints(client):
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")
    h = _hdr(op["device_token"])
    for method, path, kw, expect in _SAFE_CALLS:
        r = client.request(method, path, headers=h, **kw)
        assert r.status_code in expect, (method, path, r.status_code, r.text[:160])
        assert r.status_code != 403, (method, path)


def test_viewer_is_forbidden_for_all_p2_writes(client):
    _pair(client, "owner", "机主")
    vw = _pair(client, "viewer", "查看者")
    h = _hdr(vw["device_token"])
    for method, path, kw, _expect in _SAFE_CALLS:
        r = client.request(method, path, headers=h, **kw)
        assert r.status_code == 403, (method, path, r.status_code, r.text[:120])


def test_operator_owner_only_ops_still_blocked(client):
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")
    h = _hdr(op["device_token"])
    # 高危/运维/设置仍然只能机主
    for method, path in [
        ("POST", "/api/system/restart"),
        ("POST", "/api/space/clean"),
        ("POST", "/api/backup/restore"),
        ("POST", "/api/settings/app"),
        ("POST", "/api/providers"),
        ("DELETE", "/api/providers/none"),
    ]:
        r = client.request(method, path, headers=h, json={})
        assert r.status_code == 403, (method, path, r.status_code)


def test_viewer_business_get_still_ok(client):
    _pair(client, "owner", "机主")
    vw = _pair(client, "viewer", "查看者")
    h = _hdr(vw["device_token"])
    for path in ["/api/images/models", "/api/workflows", "/api/assets", "/api/videos/models"]:
        r = client.get(path, headers=h)
        assert r.status_code == 200, (path, r.status_code)
