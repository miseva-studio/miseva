"""P6：version.json 生成脚本自检（字段与 APP 端解析对齐、sha256/size 与实际文件一致）。"""
import importlib.util
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
TOOL = ROOT / "mobile" / "tool" / "make_version_manifest.py"


def _load():
    spec = importlib.util.spec_from_file_location("make_version_manifest", str(TOOL))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_make_version_manifest_fields_and_sha(tmp_path):
    mod = _load()
    apk = tmp_path / "miseva-latest.apk"
    apk.write_bytes(b"FAKE-APK-CONTENT-" * 100)
    import hashlib
    want_sha = hashlib.sha256(apk.read_bytes()).hexdigest()
    out = tmp_path / "version.json"
    rc = mod.main(["--apk", str(apk), "--apk-url", "https://cdn.example.com/miseva/miseva-latest.apk",
                   "--notes", "1. 修复问题\n2. 新增功能", "--min-app-version", "1.0.0", "--out", str(out)])
    assert rc == 0
    j = json.loads(out.read_text(encoding="utf-8"))
    # 与 APP 端解析代码一致的键名
    for k in ("versionName", "versionCode", "apkUrl", "apkSize", "sha256", "releaseNotes", "minAppVersion", "iosUrl"):
        assert k in j, k
    assert j["sha256"] == want_sha
    assert j["apkSize"] == apk.stat().st_size
    assert j["sizeBytes"] == j["apkSize"]
    assert j["apkUrl"] == "https://cdn.example.com/miseva/miseva-latest.apk"
    # 默认应从 mobile/pubspec.yaml 解析版本（与 pubspec version: 一致）
    import re
    m = re.search(r"^version:\s*([0-9]+\.[0-9]+\.[0-9]+)\+([0-9]+)", (ROOT / "mobile" / "pubspec.yaml").read_text(encoding="utf-8"), re.M)
    assert m, "pubspec.yaml 应有 version: x.y.z+N"
    assert j["versionName"] == m.group(1) and j["versionCode"] == int(m.group(2))
    assert "修复" in j["releaseNotes"]
    # 显式覆盖版本号
    rc2 = mod.main(["--apk", str(apk), "--apk-url", "https://x/y.apk", "--version-name", "2.0.0", "--version-code", "9", "--out", str(tmp_path / "v2.json")])
    assert rc2 == 0
    j2 = json.loads((tmp_path / "v2.json").read_text(encoding="utf-8"))
    assert j2["versionName"] == "2.0.0" and j2["versionCode"] == 9
