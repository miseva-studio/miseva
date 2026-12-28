#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 APP 在线更新用的 version.json（纯标准库，字段与 APP 端 AppUpdateManifest.parse 对齐）。

用法：
  python3 mobile/tool/make_version_manifest.py \
      --apk build/app/outputs/flutter-apk/app-release.apk \
      --apk-url https://example.com/miseva/miseva-latest.apk \
      --notes "1. 修复...\\n2. 新增..." \
      --min-app-version 1.0.0 \
      --out version.json

不传 --version-name/--version-code 时自动从 mobile/pubspec.yaml 的 version:（x.y.z+N）解析。
输出的 JSON 同时包含 apkSize 与 sizeBytes（APP 端优先读 apkSize）。
"""
import argparse
import hashlib
import json
import os
import re
import sys

ROOT_MOBILE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def parse_pubspec_version(path: str):
    try:
        txt = open(path, encoding="utf-8").read()
    except Exception:
        return "", 0
    m = re.search(r"^version:\s*([0-9]+\.[0-9]+\.[0-9]+)(?:\+([0-9]+))?", txt, re.M)
    if not m:
        return "", 0
    return m.group(1), int(m.group(2) or 0)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def build_manifest(apk: str, apk_url: str, version_name: str = "", version_code: int = 0,
                   notes: str = "", min_app_version: str = "1.0.0", ios_url: str = "",
                   sha256: str = "", apk_size: int = 0) -> dict:
    if not version_name or not version_code:
        pv, pc = parse_pubspec_version(os.path.join(ROOT_MOBILE, "pubspec.yaml"))
        version_name = version_name or pv
        version_code = version_code or pc
    if not os.path.isfile(apk):
        raise SystemExit("APK 文件不存在：" + apk)
    size = int(apk_size or os.path.getsize(apk))
    digest = (sha256 or sha256_file(apk)).lower()
    return {
        "versionName": version_name or "0.0.0",
        "versionCode": int(version_code or 0),
        "apkUrl": apk_url,
        "apkSize": size,
        "sizeBytes": size,
        "sha256": digest,
        "releaseNotes": notes or "",
        "minAppVersion": min_app_version or "0.0.0",
        "iosUrl": ios_url or "",
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="生成觅映 APP version.json")
    ap.add_argument("--apk", required=True)
    ap.add_argument("--apk-url", required=True)
    ap.add_argument("--version-name", default="")
    ap.add_argument("--version-code", type=int, default=0)
    ap.add_argument("--notes", default="")
    ap.add_argument("--min-app-version", default="1.0.0")
    ap.add_argument("--ios-url", default="")
    ap.add_argument("--out", default="version.json")
    a = ap.parse_args(argv)
    m = build_manifest(a.apk, a.apk_url, a.version_name, a.version_code, a.notes, a.min_app_version, a.ios_url)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(m, f, ensure_ascii=False, indent=2)
    print(json.dumps(m, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
