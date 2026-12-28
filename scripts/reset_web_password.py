#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""觅映 Miseva · 重置网页管理员口令（strict 模式忘记口令时在服务器终端运行）。

用法（在服务器终端执行一次）：
    python3 scripts/reset_web_password.py                 # 重置为随机强口令，仅终端打印一次
    python3 scripts/reset_web_password.py --password 'xxxx'  # 指定口令（>=8 位，不推荐留在命令历史）

口令以 PBKDF2-HMAC-SHA256 加盐哈希保存在 $DATA_DIR/web_admin.hash（权限 0600），不打印到日志、不入库。
"""
import argparse
import hashlib
import json
import os
import secrets
import string
import sys

DATA_DIR = os.environ.get("AISTUDIO_DATA") or "/opt/aistudio/data"
ITERATIONS = 200_000


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--password", default="", help="指定新口令（留空则生成随机 12 位）")
    ap.add_argument("--data-dir", default=DATA_DIR)
    args = ap.parse_args()
    pw = args.password.strip()
    if not pw:
        alphabet = string.ascii_letters + string.digits
        pw = "".join(secrets.choice(alphabet) for _ in range(12))
    if len(pw) < 8:
        print("ERROR: 口令至少 8 位", file=sys.stderr)
        return 2
    salt = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt, ITERATIONS).hex()
    os.makedirs(args.data_dir, exist_ok=True)
    p = os.path.join(args.data_dir, "web_admin.hash")
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(json.dumps({"algo": "pbkdf2_sha256", "iterations": ITERATIONS, "salt": salt.hex(), "hash": h}))
    try:
        os.chmod(tmp, 0o600)
    except Exception:
        pass
    os.replace(tmp, p)
    print("已重置网页管理员口令（哈希保存于 %s，权限 0600）" % p)
    if not args.password:
        print("一次性新口令（只显示这一次，请立即抄下/存入密码管理器）：")
        print("    " + pw)
    else:
        print("已使用你通过 --password 指定的口令。")
    print("提示：清除 shell 历史里可能留下的明文命令：history -c 或删除对应 ~/.bash_history 行。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
