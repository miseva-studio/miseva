#!/usr/bin/env python3
"""生成 / 校验 Miseva Core 内核清单（backend/app/miseva_core/manifest.json）。

用法：
  python3 deploy/gen_core_manifest.py                 # 重新生成清单（默认 --root /opt/aistudio）
  python3 deploy/gen_core_manifest.py --check         # 只校验，不一致时退出码 1，不写文件
  python3 deploy/gen_core_manifest.py --root <dir>    # 指定应用根目录（含 backend/app）

修改内核规则（rules / writing_spec / preset_engine / recipe_engine / write_skills 等）后
运行一次即可；check_all.sh 与 make_release.py 会自动调用，不需要重做内核。
"""
import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

SKIP_PARTS = {"__pycache__", ".pytest_cache", ".git"}


def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _load_runtime(root):
    backend = str(Path(root) / "backend")
    if backend not in sys.path:
        sys.path.insert(0, backend)
    from app.miseva_core import runtime  # 仅依赖标准库，导入安全
    return runtime


def collect_entries(root, surface):
    app_dir = Path(root) / "backend" / "app"
    files = []
    for item in surface:
        p = app_dir / item
        if p.is_dir():
            for f in sorted(p.rglob("*")):
                if f.is_file() and not (set(f.parts) & SKIP_PARTS) and not f.name.endswith((".pyc", ".pyo")):
                    files.append(f)
        elif p.is_file():
            files.append(p)
        else:
            raise FileNotFoundError("内核文件缺失：%s" % p)
    files = sorted(set(files), key=lambda x: str(x.relative_to(app_dir)))
    entries = []
    for f in files:
        entries.append({
            "path": str(f.relative_to(app_dir)).replace("\\", "/"),
            "bytes": f.stat().st_size,
            "sha256": _sha256_file(f),
        })
    return entries


def build_manifest(root):
    runtime = _load_runtime(root)
    entries = collect_entries(root, runtime.CORE_SURFACE)
    digest = hashlib.sha256("\n".join("%s:%s" % (e["path"], e["sha256"]) for e in entries).encode("utf-8")).hexdigest()
    return {
        "name": runtime.CORE_NAME,
        "version": runtime.CORE_VERSION,
        "abi": runtime.CORE_ABI,
        "build": "miseva-core-" + digest[:12],
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "surface": list(runtime.CORE_SURFACE),
        "files": entries,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="生成/校验 Miseva Core 内核清单")
    ap.add_argument("--root", default=os.environ.get("AISTUDIO_HOME", "/opt/aistudio"), help="应用根目录（默认 /opt/aistudio）")
    ap.add_argument("--out", default="", help="清单输出路径（默认 <root>/backend/app/miseva_core/manifest.json）")
    ap.add_argument("--check", action="store_true", help="只校验清单与文件是否一致，不写入")
    args = ap.parse_args(argv)

    root = os.path.abspath(args.root)
    out = Path(args.out) if args.out else Path(root) / "backend" / "app" / "miseva_core" / "manifest.json"
    manifest = build_manifest(root)

    if args.check:
        runtime = _load_runtime(root)
        cur = runtime.load_manifest()
        if not cur:
            print("FAIL 内核清单缺失：%s" % out)
            return 1
        a = [(e.get("path"), e.get("bytes"), e.get("sha256")) for e in (cur.get("files") or [])]
        b = [(e["path"], e["bytes"], e["sha256"]) for e in manifest["files"]]
        same = (a == b and cur.get("version") == manifest["version"] and cur.get("abi") == manifest["abi"]
                and cur.get("build") == manifest["build"])
        if same:
            print("OK 内核清单一致：%s v%s build=%s（%d 个文件）" % (manifest["name"], manifest["version"],
                                                              manifest["build"], len(manifest["files"])))
            return 0
        print("FAIL 内核清单与代码不一致：请运行 deploy/gen_core_manifest.py 重新生成")
        return 1

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = str(out) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, out)
    print("OK 已生成内核清单：%s v%s abi=%s build=%s（%d 个文件）" % (
        manifest["name"], manifest["version"], manifest["abi"], manifest["build"], len(manifest["files"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
