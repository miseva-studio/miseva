"""P3 权限矩阵回归：operator 可正常做助手 / Bible / 后期 / 交付拼接 / 知识库 / 团队写作，
viewer 一律 403；高危运维/设置/密钥/备份/重启保持收紧。

- 不发起真实 LLM/TTS/混音/拼接：权限判定主要走 mobile_auth._evaluate（纯规则，无副作用）；
  路由级仅使用会被业务校验拒绝（400/404/422）或纯只读的请求。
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


def _pair(client, role, name="P3机"):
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
        "client": ("203.0.113.20", 5555),  # 非回环（模拟公网手机）
        "scheme": "https",
        "server": ("inst.example.com", 443),
    }
    return ma._evaluate(Request(scope))


P3_WRITES = [
    ("POST", "/api/chat"),
    ("POST", "/api/chat/suggest"),
    ("POST", "/api/chat/task"),
    ("POST", "/api/chat/save-to-kb"),
    ("POST", "/api/conversations/c1"),
    ("PATCH", "/api/conversations/c1"),
    ("DELETE", "/api/messages/m1"),
    ("POST", "/api/projects/p1/bible"),
    ("POST", "/api/projects/p1/bible/scan"),
    ("POST", "/api/projects/p1/bible/check"),
    ("POST", "/api/projects/p1/bible/extract"),
    ("POST", "/api/projects/p1/bible/extract/stop"),
    ("POST", "/api/projects/p1/bible/impact"),
    ("POST", "/api/projects/p1/bible/impact/apply"),
    ("POST", "/api/projects/p1/bible/impact/dismiss"),
    ("POST", "/api/projects/p1/bible/handoff"),
    ("PUT", "/api/projects/p1/bible/handoff"),
    ("POST", "/api/projects/p1/plan"),
    ("POST", "/api/projects/p1/plan/episode"),
    ("DELETE", "/api/projects/p1/plan/episode/s1"),
    ("POST", "/api/projects/p1/plan/restore"),
    ("POST", "/api/projects/p1/outline"),
    ("POST", "/api/projects/p1/post"),
    ("POST", "/api/projects/p1/post/apply"),
    ("POST", "/api/projects/p1/post/voice-ref"),
    ("POST", "/api/projects/p1/post/voice-ref/upload"),
    ("POST", "/api/projects/p1/post/audio/generate"),
    ("POST", "/api/projects/p1/post/derive-sound"),
    ("POST", "/api/shots/s1/post"),
    ("POST", "/api/shots/s1/post/voice/generate"),
    ("POST", "/api/shots/s1/post/voice/upload"),
    ("POST", "/api/shots/s1/post/voice"),
    ("POST", "/api/shots/s1/post/transcribe"),
    ("POST", "/api/shots/s1/post/derive-sound"),
    ("POST", "/api/shots/s1/post/audio/generate"),
    ("POST", "/api/scripts/s1/post/batch"),
    ("POST", "/api/scripts/s1/post/mix"),
    ("POST", "/api/scripts/s1/deliver/concat"),
    ("POST", "/api/kb"),
    ("PATCH", "/api/kb/k1"),
    ("POST", "/api/kb/k1/folders"),
    ("PATCH", "/api/kb/folders/f1"),
    ("POST", "/api/kb/k1/docs"),
    ("POST", "/api/kb/k1/docs/upload"),
    ("PATCH", "/api/kb/docs/d1"),
    ("POST", "/api/kb/docs/d1/rollback"),
    ("POST", "/api/kb/docs/d1/reindex"),
    ("POST", "/api/kb/k1/bind"),
    ("POST", "/api/kb/k1/unbind"),
    ("POST", "/api/projects/p1/kb-sync"),
    ("POST", "/api/projects/p1/team"),
    ("POST", "/api/team/t1/submit"),
    ("POST", "/api/team/t1/review"),
    ("POST", "/api/team/t1/cancel"),
    ("POST", "/api/team/t1/import"),
    ("POST", "/api/team/t1/files"),
]

P3_GETS = [
    "/api/projects/p1/conversations",
    "/api/conversations/c1/messages",
    "/api/experts",
    "/api/skills",
    "/api/projects/p1/bible",
    "/api/projects/p1/bible/history",
    "/api/projects/p1/bible/diff",
    "/api/projects/p1/bible/impact",
    "/api/projects/p1/bible/extract/info",
    "/api/projects/p1/bible/handoff",
    "/api/projects/p1/plan",
    "/api/projects/p1/plan/effective",
    "/api/projects/p1/plan/versions",
    "/api/projects/p1/outline",
    "/api/post/tts-workflows",
    "/api/post/audio-workflows",
    "/api/post/subtitle/fonts",
    "/api/projects/p1/post",
    "/api/scripts/s1/post",
    "/api/scripts/s1/post/srt",
    "/api/shots/s1/post",
    "/api/projects/p1/delivery/audit",
    "/api/projects/p1/readiness",
    "/api/projects/p1/delivery/timeline",
    "/api/projects/p1/delivery/export",
    "/api/projects/p1/team",
    "/api/team/t1",
    "/api/team/t1/export",
    "/api/kb",
    "/api/kb/k1/tree",
    "/api/kb/k1/items",
    "/api/kb/docs/d1",
    "/api/kb/docs/d1/versions",
    "/api/kb/docs/d1/download",
]


def test_operator_rule_matrix_allows_p3_writes_and_reads(client):
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")
    tok = op["device_token"]
    for method, path in P3_WRITES:
        code, detail, _ = _evaluate(method, path, tok)
        assert code == 0, (method, path, code, detail)
    for path in P3_GETS:
        code, detail, _ = _evaluate("GET", path, tok)
        assert code == 0, ("GET", path, code, detail)


def test_viewer_rule_matrix_blocks_p3_writes_allows_gets(client):
    _pair(client, "owner", "机主")
    vw = _pair(client, "viewer", "查看者")
    tok = vw["device_token"]
    for method, path in P3_WRITES:
        code, detail, _ = _evaluate(method, path, tok)
        assert code == 403, (method, path, code, detail)
    for path in P3_GETS:
        code, detail, _ = _evaluate("GET", path, tok)
        assert code == 0, ("GET", path, code, detail)


def test_owner_only_and_high_risk_unchanged(client):
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")
    tok = op["device_token"]
    for method, path in [
        ("POST", "/api/settings/app"),
        ("POST", "/api/providers"),
        ("DELETE", "/api/providers/x"),
        ("POST", "/api/system/restart"),
        ("POST", "/api/space/clean"),
        ("POST", "/api/backup/restore"),
        ("POST", "/api/update/apply"),
        ("POST", "/api/comfy/switch"),
        ("GET", "/api/backup/download/a.zip"),
    ]:
        code, _, _ = _evaluate(method, path, tok)
        assert code == 403, (method, path, code)
    # 机主高危仍要求 X-Miseva-Confirm
    owner = _pair(client, "viewer", "另一台")  # 不是机主
    _ = owner
    # 取第一台 owner token 不方便（已配对），直接用新 owner 设备测确认头
    ow = _pair(client, "owner", "机主2")
    code, _, _ = _evaluate("POST", "/api/system/restart", ow["device_token"])
    assert code == 403
    code2, _, _ = _evaluate("POST", "/api/system/restart", ow["device_token"], {"X-Miseva-Confirm": "1"})
    assert code2 == 0


def test_operator_safe_route_calls_not_blocked(client):
    """真实路由调用（均会被业务校验拒绝 / 纯只读，不会触发 LLM/TTS/混音/扣费）。"""
    _pair(client, "owner", "机主")
    op = _pair(client, "operator", "操作员")
    h = _hdr(op["device_token"])
    # 只读业务 GET
    for path in ["/api/kb", "/api/post/tts-workflows", "/api/post/subtitle/fonts", "/api/experts"]:
        r = client.get(path, headers=h)
        assert r.status_code == 200, (path, r.status_code, r.text[:120])
    # 不存在的项目 / 镜头 / 任务 → 业务 404/400，不是 403
    r = client.get("/api/projects/__nope__/readiness", headers=h)
    assert r.status_code == 404
    r = client.get("/api/projects/__nope__/delivery/audit", headers=h)
    assert r.status_code == 404
    r = client.post("/api/scripts/__nope__/post/mix", headers=h, json={})
    assert r.status_code == 404
    r = client.post("/api/scripts/__nope__/deliver/concat", headers=h, json={})
    assert r.status_code == 404
    r = client.post("/api/shots/__nope__/post/voice/generate", headers=h, json={})
    assert r.status_code == 404
    r = client.put("/api/projects/__nope__/bible/handoff", headers=h, json={"text": "x"})
    assert r.status_code == 404
    r = client.post("/api/projects/__nope__/plan", headers=h, json={})
    assert r.status_code == 404
    r = client.post("/api/team/__nope__/review", headers=h, json={"decision": "accepted"})
    assert r.status_code == 404
    # chat/suggest 无会话 → 返回空建议（不调用模型）
    r = client.post("/api/chat/suggest", headers=h, json={"conversation_id": "__nope__"})
    assert r.status_code == 200 and r.json().get("suggestions") == []
    # 新建知识库 + 空文档被业务拒绝（400），说明 operator 未被中间件拦截
    r = client.post("/api/kb", headers=h, json={"name": "P3权限测试库"})
    assert r.status_code == 200
    kid = r.json()["id"]
    try:
        r2 = client.post("/api/kb/%s/docs" % kid, headers=h, json={})
        assert r2.status_code == 400, r2.text[:160]
        r3 = client.post("/api/kb/%s/docs/upload" % kid, headers=h, json={})
        assert r3.status_code == 400, r3.text[:160]
        r4 = client.delete("/api/kb/%s" % kid, params={"confirm_name": "P3权限测试库"}, headers=h)
        assert r4.status_code == 200, r4.text[:160]
    finally:
        try:
            client.delete("/api/kb/%s" % kid, params={"confirm_name": "P3权限测试库"}, headers=h)
        except Exception:
            pass


def test_viewer_blocked_on_route_level(client):
    _pair(client, "owner", "机主")
    vw = _pair(client, "viewer", "查看者")
    h = _hdr(vw["device_token"])
    # 关键写/生成入口：中间件直接 403，绝不触达 handler（不会烧模型/跑 GPU）
    for method, path in [
        ("POST", "/api/chat"),
        ("POST", "/api/chat/suggest"),
        ("POST", "/api/chat/task"),
        ("POST", "/api/kb"),
        ("POST", "/api/projects/__nope__/bible"),
        ("POST", "/api/shots/__nope__/post/voice/generate"),
        ("POST", "/api/scripts/__nope__/post/mix"),
        ("POST", "/api/scripts/__nope__/deliver/concat"),
        ("POST", "/api/projects/__nope__/team"),
        ("PUT", "/api/projects/__nope__/bible/handoff"),
    ]:
        r = client.request(method, path, headers=h, json={})
        assert r.status_code == 403, (method, path, r.status_code, r.text[:120])
    # viewer 只读 GET 正常
    r = client.get("/api/kb", headers=h)
    assert r.status_code == 200
    r = client.get("/api/post/tts-workflows", headers=h)
    assert r.status_code == 200
