import hashlib

from app import miseva_core as core
from app.miseva_core import runtime


def test_core_status_ok_and_manifest_current():
    s = core.status(force=True)
    assert s["ok"] is True, s
    assert s["name"] == "Miseva Core"
    assert s["version"] == core.CORE_VERSION and s["abi"] == core.CORE_ABI
    assert s["build"].startswith("miseva-core-")
    assert s["files"] >= 10 and s["verified"] == s["files"]
    m = runtime.load_manifest()
    assert m and m["build"] == s["build"] and len(m["files"]) == s["files"]
    # manifest 必须覆盖核心模块
    paths = {e["path"] for e in m["files"]}
    for need in ("rules.py", "writing_spec.py", "preset_engine.py", "recipe_engine.py", "write_skills.py",
                 "skill_engine.py", "autocheck.py", "autofix.py", "story_bible.py", "miseva_core/runtime.py"):
        assert need in paths, need


def test_core_run_spec_and_recipe_and_preset():
    info = core.run("spec.info")
    assert info["version"] and info["max_prompt_chars"] > 0
    rule = core.run("spec.multishot_rule", {"duration": 10})
    assert "强制" in rule["rule"] and "[Shot" in rule["rule"]
    assert core.run("spec.clip_prompt", {"text": "abcdef", "limit": 3})["text"] == "abc"
    rt = core.run("recipe.route", {"text": "雨夜街头，林夏撑着旧伞站在路灯下等待。"})
    assert isinstance(rt, dict) and rt.get("routing") == "auto"
    neg = core.run("preset.negative_prompts", {"rules": {"enabled_presets": [], "presets": []}})
    assert neg["negative"] == ""
    assert core.run("preset.score_prompt", {"text": "很短的提示词", "issues": []})["score"] <= 100


def test_core_unknown_op():
    try:
        core.run("nope.op")
        assert False, "should raise"
    except core.CoreError as e:
        assert "未知内核操作" in str(e)


def test_verify_manifest_detects_missing_and_tampered(tmp_path):
    a = tmp_path / "a.py"
    a.write_text("print('hi')\n", encoding="utf-8")
    entry = {"path": "a.py", "bytes": a.stat().st_size, "sha256": hashlib.sha256(a.read_bytes()).hexdigest()}
    manifest = {"version": "1.0.0", "abi": 1, "files": [entry]}
    ok = runtime.verify_manifest(manifest, tmp_path)
    assert ok["ok"] and ok["verified"] == 1 and not ok["missing"] and not ok["mismatched"]
    a.write_text("print('tampered')\n", encoding="utf-8")
    bad = runtime.verify_manifest(manifest, tmp_path)
    assert not bad["ok"] and bad["mismatched"] == ["a.py"]
    a.unlink()
    miss = runtime.verify_manifest(manifest, tmp_path)
    assert not miss["ok"] and miss["missing"] == ["a.py"]


def test_core_endpoints(client):
    r = client.get("/api/core/status")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["name"] == "Miseva Core" and body["version"] == core.CORE_VERSION
    r2 = client.get("/api/system/status")
    assert r2.status_code == 200
    sysbody = r2.json()
    assert sysbody["core"]["name"] == "Miseva Core" and sysbody["core"]["ok"] is True
