"""Miseva Core 运行时：内核版本、清单校验与统一调用入口。

内核 = app/ 下约定的一组核心规则模块（文件与 SHA256 记录在 manifest.json），
由 deploy/gen_core_manifest.py 生成清单；check_all.sh / make_release.py 会自动刷新。
修改核心规则只需重新生成清单，不需要重做内核。
"""
import hashlib
import json
import time
from pathlib import Path

CORE_NAME = "Miseva Core"
CORE_VERSION = "1.0.0"
CORE_ABI = 1

# 内核覆盖的文件/目录（相对 backend/app）
CORE_SURFACE = (
    "rules.py",
    "writing_spec.py",
    "autocheck.py",
    "autofix.py",
    "write_skills.py",
    "preset_engine.py",
    "preset_pack.py",
    "recipe_engine.py",
    "skill_engine.py",
    "story_bible.py",
    "director_models.json",
    "recipe_data",
    "miseva_core/__init__.py",
    "miseva_core/runtime.py",
)

APP_DIR = Path(__file__).resolve().parent.parent
MANIFEST_PATH = Path(__file__).resolve().parent / "manifest.json"
_STATUS_TTL_SEC = 30.0
_cache = {"ts": 0.0, "data": None}


class CoreError(ValueError):
    """内核调用错误（未知操作或参数不合法）。"""


def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def load_manifest():
    try:
        with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
            m = json.load(f)
        return m if isinstance(m, dict) else None
    except Exception:
        return None


def verify_manifest(manifest, base_dir=None):
    """按清单校验文件大小与 SHA256；返回 {ok, files, verified, missing, mismatched}。"""
    base = Path(base_dir) if base_dir else APP_DIR
    files = manifest.get("files") if isinstance(manifest, dict) else None
    files = files if isinstance(files, list) else []
    missing, mismatched = [], []
    for e in files:
        if not isinstance(e, dict) or not e.get("path"):
            continue
        rel = str(e["path"])
        p = base / rel
        if not p.is_file():
            missing.append(rel)
            continue
        try:
            size = p.stat().st_size
            sha = _sha256_file(p)
        except Exception:
            mismatched.append(rel)
            continue
        if size != int(e.get("bytes") or 0) or sha != str(e.get("sha256") or ""):
            mismatched.append(rel)
    ok = bool(files) and not missing and not mismatched
    return {"ok": ok, "files": len(files), "verified": len(files) - len(missing) - len(mismatched),
            "missing": missing, "mismatched": mismatched}


def status(force=False):
    """内核自检状态（30 秒缓存，避免系统状态轮询反复计算哈希）。"""
    now = time.time()
    if not force and _cache["data"] is not None and now - _cache["ts"] < _STATUS_TTL_SEC:
        return dict(_cache["data"])
    m = load_manifest()
    out = {"ok": False, "name": CORE_NAME, "version": CORE_VERSION, "abi": CORE_ABI,
           "build": "", "files": 0, "verified": 0, "missing": [], "mismatched": [],
           "manifest": bool(m), "generatedAt": "", "checkedAt": int(now * 1000),
           "message": ""}
    if not m:
        out["message"] = "内核清单缺失（请运行 deploy/gen_core_manifest.py）"
    else:
        v = verify_manifest(m)
        mv = str(m.get("version") or "")
        ma = m.get("abi")
        out.update(build=str(m.get("build") or ""), files=v["files"], verified=v["verified"],
                   missing=v["missing"], mismatched=v["mismatched"],
                   generatedAt=str(m.get("generatedAt") or ""))
        if v["missing"]:
            out["message"] = "内核文件缺失：%s" % "、".join(v["missing"][:5])
        elif v["mismatched"]:
            out["message"] = "内核文件与清单不一致：%s（改过核心规则请重新生成清单）" % "、".join(v["mismatched"][:5])
        elif mv != CORE_VERSION or ma != CORE_ABI:
            out["message"] = ("内核版本/ABI 与清单不一致（清单 v%s/abi %s，代码 v%s/abi %s）"
                              % (mv, ma, CORE_VERSION, CORE_ABI))
        elif not v["ok"]:
            out["message"] = "内核清单为空或不可用"
        else:
            out["ok"] = True
            out["message"] = "内核校验通过"
    _cache.update(ts=now, data=out)
    return dict(out)


def summary():
    """给 /api/system/status 的精简内核摘要。"""
    s = status()
    return {k: s.get(k) for k in ("ok", "name", "version", "abi", "build", "files", "verified", "message", "checkedAt")}


def run(op, payload=None):
    """统一调用入口：后端 / 脚本 / 测试都通过 core.run(op, payload) 使用核心规则。"""
    payload = dict(payload) if isinstance(payload, dict) else {}
    if op == "core.status":
        return status(force=bool(payload.get("force")))
    if op == "core.info":
        return {"name": CORE_NAME, "version": CORE_VERSION, "abi": CORE_ABI, "surface": list(CORE_SURFACE)}
    if op == "spec.info":
        from .. import writing_spec
        return writing_spec.spec_info()
    if op == "spec.multishot_rule":
        from .. import writing_spec
        return {"rule": writing_spec.multishot_rule(payload.get("duration", payload.get("dur")))}
    if op == "spec.clip_prompt":
        from .. import writing_spec
        return {"text": writing_spec.clip_prompt(payload.get("text") or "", payload.get("limit"))}
    if op == "rules.catalog":
        from .. import rules
        return rules._rule_catalog()
    if op == "recipe.route":
        from .. import recipe_engine
        keys = ("text", "dialogue", "relation_text", "mode", "fight", "off", "dims", "skip_ids", "skip_labels")
        return recipe_engine.route(**{k: payload[k] for k in keys if k in payload})
    if op == "preset.check_text":
        from .. import preset_engine
        return preset_engine.check_text(rules=payload.get("rules"), scope=payload.get("scope") or "prompt",
                                        text=payload.get("text") or "", ctx=payload.get("ctx"))
    if op == "preset.negative_prompts":
        from .. import preset_engine
        return {"negative": preset_engine.negative_prompts(rules=payload.get("rules"))}
    if op == "preset.score_prompt":
        from .. import preset_engine
        return {"score": preset_engine.score_prompt(payload.get("text") or "", payload.get("issues") or [], payload.get("ctx"))}
    raise CoreError("未知内核操作：%s" % op)
