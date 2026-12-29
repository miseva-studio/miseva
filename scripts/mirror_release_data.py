#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""觅映 Miseva · 纯净镜像强加密备份 / 停服原地净化 / 还原工具。

安全架构（解决旧版“未加密备份打进镜像 / 热库移动目录 / 签名私钥泄露”三大致命缺陷）：
1. 备份全程 AES-256-CBC（PBKDF2-HMAC-SHA256 20 万次迭代）流式加密落盘，绝不落盘未加密 app.db / 密钥；
   密码只通过环境变量传给 openssl（不出现在命令行参数 / 进程列表中），仅 stdout 打印一次，不写任何文件。
2. 默认备份目录改到 /opt/aistudio/release_backups（不再默认写到会被旧版本误打包或未加密的目录）；
   纯净镜像过程自动清理旧版遗留的未加密 miseva_release_backup_* 与 *.pre_restore_* 备份目录（仅认本脚本 schema）。
3. 原地净化前先停止 aistudio 主服务，防止运行中的后端往已挪走的旧 inode 继续写库、或净化后立刻重新生成密钥；
   净化完成后主服务保持停止（AutoDL 保存镜像后买家首次开机由 start.sh 自动拉起并生成全新密钥）；
   restore-from 自动停止服务 → 解密还原并校验 → 恢复签名私钥 → 重启 aistudio 并健康检查，失败自动回滚。
4. 同时备份并在保存镜像前清除作者签名私钥（/root/secure-keys 与 mobile/android/key.properties），
   防止正式 APK 签名私钥被打进公开镜像导致供应链投毒；净化完成不遗留明文副本。

子命令（在服务器终端执行，建议用 tmux 或确保终端不中断）：
  apply-for-image-save --yes-i-have-backup     # 强加密备份 → 停服原地净化（默认清个人项目/媒体/数据库备份）
  restore-from <备份目录>                       # 保存完镜像后执行：解密还原作者全部数据 + 私钥并重启服务
  clean-copy --source-dir A --target-dir B     # 只生成净化副本（绝不修改源目录）

密码传入优先级：函数 password 参数 > 环境变量 MISEVA_BACKUP_PASSWORD > 终端隐藏输入（getpass）。
"""
import argparse
import fcntl
import getpass
import hashlib
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tarfile
import time
import urllib.request

DEFAULT_LIVE_DIR = "/opt/aistudio/data"
DEFAULT_BACKUP_ROOT = "/opt/aistudio/release_backups"
DEFAULT_SECURE_KEYS_DIR = "/root/secure-keys"
DEFAULT_KEY_PROPERTIES = "/root/miseva-studio/mobile/android/key.properties"
SUPERVISOR_INI = os.environ.get("MISEVA_SUPERVISOR_INI") or "/opt/aistudio/deploy/supervisor.ini"
HEALTH_URL = os.environ.get("MISEVA_HEALTH_URL") or "http://127.0.0.1:6006/api/health"
BACKUP_SCHEMA = "miseva-mirror-backup/v2-enc"

PERSONAL_TABLES = [
    "projects", "scripts", "script_segments", "script_history",
    "shots", "shot_takes", "shot_keyframes", "shot_prompt_versions",
    "assets", "canvases", "canvas_snapshots", "segment_archives",
    "conversations", "messages", "tasks", "team_tasks", "spend_ledger", "bible_episodes",
    "kb_doc_versions", "kb_docs", "kb_folders", "kb_bases",
]
# 无论是否 --wipe-projects 都必须清空的账号/绑定表
SECRET_TABLES = ["app_devices", "app_pair_codes", "app_notifications"]
# 净化后必须删除的数据目录文件（新实例首次启动自动重建）
SECRET_FILES = ["instance_id", ".enc_key", "desktop_admin.key", "web_admin.hash", "discovery_local.json"]
# 媒体数据目录下需保留的目录（安装包，供桌面二维码下载；不是个人数据）
KEEP_ASSET_DIRS = {"mobile"}
_SENSITIVE_KEY_RE = re.compile(r"(api[_-]?key|secret|token|password|passwd|authorization)", re.I)
_ENC_RE = re.compile(r"enc:v1:[A-Za-z0-9_\-+/=]+")


class MirrorError(RuntimeError):
    pass


def _now_ts() -> str:
    return time.strftime("%Y%m%d-%H%M%S")


def _dir_size(path: str) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for fn in files:
            try:
                total += os.path.getsize(os.path.join(root, fn))
            except Exception:
                pass
    return total


def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _integrity_ok(db_path: str) -> bool:
    try:
        con = sqlite3.connect(db_path)
        try:
            row = con.execute("PRAGMA integrity_check").fetchone()
            return bool(row and str(row[0]).lower() == "ok")
        finally:
            con.close()
    except Exception:
        return False


def _table_names(con: sqlite3.Connection):
    try:
        return [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
    except Exception:
        return []


def _inside(target: str, base: str) -> bool:
    try:
        t = os.path.realpath(target)
        b = os.path.realpath(base)
        return t == b or t.startswith(b + os.sep)
    except Exception:
        return False


def _is_live_dir(path: str) -> bool:
    try:
        if os.path.realpath(path) == os.path.realpath(DEFAULT_LIVE_DIR):
            return True
    except Exception:
        pass
    return False


def _assert_safe_target(target_dir: str, source_dir: str):
    if not target_dir:
        raise MirrorError("缺少目标目录")
    if _is_live_dir(target_dir):
        raise MirrorError("拒绝执行：target-dir 不能是线上活动数据目录 " + DEFAULT_LIVE_DIR)
    if os.path.realpath(target_dir) == os.path.realpath(source_dir):
        raise MirrorError("拒绝执行：target-dir 不能等于 source-dir")
    if _inside(source_dir, target_dir):
        raise MirrorError("拒绝执行：target-dir 不能包含 source-dir")
    if os.path.exists(target_dir):
        try:
            if os.listdir(target_dir):
                raise MirrorError("拒绝执行：target-dir 必须为空的新目录：" + target_dir)
        except MirrorError:
            raise
        except Exception:
            pass


def _copy_tree(src: str, dst: str):
    os.makedirs(dst, exist_ok=True)
    for name in os.listdir(src):
        s = os.path.join(src, name)
        d = os.path.join(dst, name)
        if os.path.islink(s):
            try:
                os.symlink(os.readlink(s), d)
            except Exception:
                pass
        elif os.path.isdir(s):
            shutil.copytree(s, d, symlinks=True)
        else:
            shutil.copy2(s, d)


def _sqlite_backup(src_db: str, dst_db: str):
    os.makedirs(os.path.dirname(dst_db), exist_ok=True)
    src = sqlite3.connect(src_db)
    try:
        dst = sqlite3.connect(dst_db)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
    try:
        os.chmod(dst_db, 0o600)
    except Exception:
        pass


def backup_data(live_dir: str, backup_dir: str) -> dict:
    live_dir = os.path.abspath(live_dir)
    backup_dir = os.path.abspath(backup_dir)
    if not os.path.isdir(live_dir):
        raise MirrorError("源数据目录不存在：" + live_dir)
    if os.path.realpath(backup_dir) == os.path.realpath(live_dir) or _inside(backup_dir, live_dir):
        raise MirrorError("备份目录不能位于源数据目录内部")
    if _inside(live_dir, backup_dir):
        raise MirrorError("备份目录不能包含源数据目录")
    need = _dir_size(live_dir) + 32 * 1024 * 1024
    try:
        free = shutil.disk_usage(backup_dir if os.path.exists(backup_dir) else os.path.dirname(backup_dir) or "/").free
    except Exception:
        free = 0
    if free and free < need:
        raise MirrorError("备份盘剩余空间不足：需要约 %d MB，剩余 %d MB" % (need // 1048576, free // 1048576))
    if os.path.exists(backup_dir):
        if os.listdir(backup_dir):
            raise MirrorError("备份目录已存在且非空（拒绝盲目覆盖）：" + backup_dir)
    os.makedirs(backup_dir, exist_ok=True)
    file_count = 0
    total_bytes = 0
    for root, dirs, files in os.walk(live_dir):
        rel_root = os.path.relpath(root, live_dir)
        for fn in files:
            s = os.path.join(root, fn)
            rel = os.path.normpath(os.path.join(rel_root, fn))
            if fn in ("app.db-wal", "app.db-shm"):
                continue
            d = os.path.join(backup_dir, rel)
            if _inside(d, live_dir):
                raise MirrorError("非法备份路径：" + d)
            os.makedirs(os.path.dirname(d), exist_ok=True)
            if rel == "app.db":
                _sqlite_backup(s, d)
            elif os.path.islink(s):
                try:
                    os.symlink(os.readlink(s), d)
                except Exception:
                    pass
                continue
            else:
                shutil.copy2(s, d)
            try:
                total_bytes += os.path.getsize(d)
                file_count += 1
            except Exception:
                pass
    dbp = os.path.join(backup_dir, "app.db")
    if not os.path.isfile(dbp) or not _integrity_ok(dbp):
        raise MirrorError("备份失败：app.db 不存在或 integrity_check 未通过")
    manifest = {
        "schema": "miseva-mirror-backup/v1",
        "created_at": int(time.time()),
        "created_at_text": _now_ts(),
        "source_dir": live_dir,
        "file_count": file_count,
        "total_bytes": total_bytes,
        "app_db_sha256": _sha256_file(dbp),
        "app_db_integrity": "ok",
    }
    with open(os.path.join(backup_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    return {"backup_dir": backup_dir, **manifest}


def _clear_media(data_dir: str) -> int:
    """清空 data/assets 下的个人媒体（保留 assets/mobile 安装包目录与 fonts 等非媒体目录）。"""
    removed = 0
    assets = os.path.realpath(os.path.join(data_dir, "assets"))
    if not os.path.isdir(assets):
        return 0
    for name in list(os.listdir(assets)):
        if name in KEEP_ASSET_DIRS:
            continue
        p = os.path.realpath(os.path.join(assets, name))
        if not _inside(p, assets) or p == assets:
            continue
        try:
            if os.path.isdir(p) and not os.path.islink(p):
                shutil.rmtree(p)
                removed += 1
            elif os.path.isfile(p) or os.path.islink(p):
                os.remove(p)
                removed += 1
        except Exception:
            pass
    return removed


def _sanitize_sensitive_settings_value(v, removed: list, path=""):
    """递归清理 settings JSON 里的明文 api_key/secret/token/password 值（不动非敏感配置）。"""
    if isinstance(v, dict):
        out = {}
        for k, val in v.items():
            kk = str(k)
            if isinstance(val, str) and _SENSITIVE_KEY_RE.search(kk) and val.strip() and not val.startswith("enc:v1:"):
                removed.append(path + "." + kk if path else kk)
                out[k] = ""
            else:
                out[k] = _sanitize_sensitive_settings_value(val, removed, (path + "." + kk) if path else kk)
        return out
    if isinstance(v, list):
        return [_sanitize_sensitive_settings_value(x, removed, path) for x in v]
    return v


def sanitize_dir(target_dir: str, wipe_projects: bool = True) -> dict:
    """在 target_dir 上执行净化（调用方必须先保证 target_dir 是副本或已完成安全备份）。"""
    target_dir = os.path.abspath(target_dir)
    if not os.path.isdir(target_dir):
        raise MirrorError("数据目录不存在：" + target_dir)
    db_path = os.path.join(target_dir, "app.db")
    stats = {"enc_cleared": 0, "tables_wiped": [], "providers_cleared": 0, "providers_deleted": 0,
             "settings_sensitive_cleared": 0, "media_removed": 0, "files_removed": [], "device_rows_cleared": 0}
    if os.path.isfile(db_path):
        con = sqlite3.connect(db_path)
        try:
            con.execute("PRAGMA foreign_keys=OFF")
            tables = _table_names(con)
            with con:
                # 1) 帐号 / 配对码 / 通知表清空
                for t in SECRET_TABLES:
                    if t in tables:
                        try:
                            cur = con.execute('DELETE FROM "%s"' % t)
                            stats["device_rows_cleared"] += int(cur.rowcount or 0)
                        except Exception:
                            pass
                # 2) --wipe-projects 清空个人创作表
                if wipe_projects:
                    for t in PERSONAL_TABLES:
                        if t in tables:
                            try:
                                con.execute('DELETE FROM "%s"' % t)
                                stats["tables_wiped"].append(t)
                            except Exception:
                                pass
                # 3) providers：删除非本机 provider（含外部密钥）；本机 provider 保留但密钥由下方 enc 扫描清空
                if "providers" in tables:
                    try:
                        cols = [c[1] for c in con.execute("PRAGMA table_info(providers)")]
                        if "base_url" in cols:
                            rows = list(con.execute("SELECT rowid, base_url FROM providers"))
                            for rowid, bu in rows:
                                s = str(bu or "")
                                if "127.0.0.1" not in s and "localhost" not in s:
                                    con.execute("DELETE FROM providers WHERE rowid=?", (rowid,))
                                    stats["providers_deleted"] += 1
                    except Exception:
                        pass
                # 4) 默认接口 settings 中指向已删除 provider 的引用清空
                if "settings" in tables:
                    try:
                        row = con.execute("SELECT value FROM settings WHERE key='app'").fetchone()
                        _ = row
                    except Exception:
                        pass
                    try:
                        valid_ids = {str(r[0]) for r in con.execute("SELECT id FROM providers")} if "providers" in tables else set()
                        for key in ("active_llm", "active_image", "active_video", "backup_llm", "purposes"):
                            r = con.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
                            if not r:
                                continue
                            try:
                                val = json.loads(r[0] or "{}")
                            except Exception:
                                continue
                            changed = False

                            def _clean_ref(obj):
                                nonlocal changed
                                if isinstance(obj, dict):
                                    if "provider_id" in obj and str(obj.get("provider_id") or "") not in valid_ids:
                                        obj["provider_id"] = ""
                                        obj["model"] = ""
                                        changed = True
                                    for vv in obj.values():
                                        _clean_ref(vv)
                                elif isinstance(obj, list):
                                    for vv in obj:
                                        _clean_ref(vv)

                            _clean_ref(val)
                            if changed:
                                con.execute("UPDATE settings SET value=? WHERE key=?", (json.dumps(val, ensure_ascii=False), key))
                    except Exception:
                        pass
                # 5) 全库扫描所有 TEXT 列的 enc:v1: 密文：整值密文清空；JSON 内嵌用正则剔除
                for t in tables:
                    try:
                        tinfo = list(con.execute('PRAGMA table_info("%s")' % t))
                        cols = [c[1] for c in tinfo]
                        if not cols:
                            continue
                        has_rowid = True
                        try:
                            con.execute('SELECT rowid FROM "%s" LIMIT 1' % t).fetchone()
                        except Exception:
                            has_rowid = False
                        pk_cols = [c[1] for c in sorted([c for c in tinfo if c[5]], key=lambda c: c[5])]
                        key_cols = ["rowid"] if has_rowid else pk_cols
                        if not key_cols:
                            continue  # 无主键且非 rowid 表：不做无 WHERE 批量更新，交由下方 enc_left 校验拦截
                        nonkey_idx = [i for i, c in enumerate(cols) if c not in key_cols]
                        key_in_sel = len(key_cols)
                        q = 'SELECT %s FROM "%s"' % (",".join('"%s"' % c if c != "rowid" else "rowid" for c in key_cols + [cols[i] for i in nonkey_idx]), t)
                        for r in list(con.execute(q)):
                            if has_rowid:
                                rid_vals = r[0:key_in_sel]
                                vals = r[key_in_sel:]
                            else:
                                rid_vals = r[0:key_in_sel]
                                vals = r[key_in_sel:]
                            # vals 与 [cols[i] for i in nonkey_idx] 一一对应
                            target_cols = [cols[i] for i in nonkey_idx]
                            for ci, v in enumerate(vals):
                                if not isinstance(v, str) or "enc:v1:" not in v:
                                    continue
                                if v.strip().startswith("enc:v1:"):
                                    nv = ""
                                else:
                                    nv = _ENC_RE.sub("", v)
                                try:
                                    set_sql = 'UPDATE "%s" SET "%s"=?' % (t, target_cols[ci])
                                    where_sql = " AND ".join(('%s=?' % ("rowid" if (has_rowid and kc == "rowid") else '"%s"' % kc)) for kc in key_cols)
                                    args = [nv] + list(rid_vals)
                                    con.execute(set_sql + " WHERE " + where_sql, args)
                                    stats["enc_cleared"] += 1
                                except Exception:
                                    pass
                    except Exception:
                        pass
                # 6) settings 中明文敏感值清理
                if "settings" in tables:
                    try:
                        rows = list(con.execute("SELECT key, value FROM settings"))
                        for key, val in rows:
                            if key == "mobile_auth_mode":
                                # 强制镜像出厂回到 compat：买家首次开机可直接设口令 / 配对，避免删口令后 strict 锁死
                                con.execute("UPDATE settings SET value=? WHERE key='mobile_auth_mode'", (json.dumps("compat"),))
                                continue
                            if not isinstance(val, str) or not val.strip():
                                continue
                            try:
                                parsed = json.loads(val)
                            except Exception:
                                parsed = None
                            if parsed is None:
                                continue
                            removed_keys = []
                            cleaned = _sanitize_sensitive_settings_value(parsed, removed_keys)
                            if removed_keys:
                                con.execute("UPDATE settings SET value=? WHERE key=?", (json.dumps(cleaned, ensure_ascii=False), key))
                                stats["settings_sensitive_cleared"] += len(removed_keys)
                    except Exception:
                        pass
            # 双重确认：全库 enc:v1: 残留必须为 0
            left = 0
            con2 = sqlite3.connect(db_path)
            try:
                for t in _table_names(con2):
                    try:
                        cols = [c[1] for c in con2.execute('PRAGMA table_info("%s")' % t)]
                        if not cols:
                            continue
                        for r in con2.execute('SELECT %s FROM "%s"' % (",".join('"%s"' % c for c in cols), t)):
                            for v in r:
                                if isinstance(v, str) and "enc:v1:" in v:
                                    left += 1
                    except Exception:
                        pass
            finally:
                con2.close()
            stats["enc_left"] = left
        finally:
            con.close()
        if stats.get("enc_left", 0) != 0:
            raise MirrorError("净化失败：数据库中仍有 %d 处 enc:v1: 密文残留，拒绝删除 .enc_key" % stats["enc_left"])
    # 7) 删除秘密文件（先确认无 enc 残留才删 .enc_key）
    for fn in SECRET_FILES:
        p = os.path.join(target_dir, fn)
        if os.path.exists(p):
            try:
                os.remove(p)
                stats["files_removed"].append(fn)
            except Exception:
                pass
    # 8) 清空个人媒体（保留 assets/mobile 安装包）
    if wipe_projects:
        stats["media_removed"] = _clear_media(target_dir)
    # 9) 清空备份目录（不把作者备份带进镜像）
    bdir = os.path.join(target_dir, "backups")
    if os.path.isdir(bdir):
        for name in os.listdir(bdir):
            p = os.path.realpath(os.path.join(bdir, name))
            if not _inside(p, bdir):
                continue
            try:
                if os.path.isdir(p) and not os.path.islink(p):
                    shutil.rmtree(p)
                else:
                    os.remove(p)
            except Exception:
                pass
    return stats


def clean_copy(source_dir: str, target_dir: str, wipe_projects: bool = True) -> dict:
    source_dir = os.path.abspath(source_dir)
    target_dir = os.path.abspath(target_dir)
    if not os.path.isdir(source_dir):
        raise MirrorError("源数据目录不存在：" + source_dir)
    _assert_safe_target(target_dir, source_dir)
    os.makedirs(target_dir, exist_ok=True)
    _copy_tree(source_dir, target_dir)
    for junk in (".mirror.lock",):
        jp = os.path.join(target_dir, junk)
        if os.path.isfile(jp):
            try:
                os.remove(jp)
            except Exception:
                pass
    stats = sanitize_dir(target_dir, wipe_projects=wipe_projects)
    return {"source_dir": source_dir, "target_dir": target_dir, "wipe_projects": bool(wipe_projects), **stats}




def _resolve_password(password: str = None, prompt: str = "请输入备份加密密码: ") -> str:
    pw = password or os.environ.get("MISEVA_BACKUP_PASSWORD") or ""
    if not pw:
        if sys.stdin and sys.stdin.isatty():
            pw = getpass.getpass(prompt)
        else:
            raise MirrorError("缺少备份密码：请通过环境变量 MISEVA_BACKUP_PASSWORD 传入或在交互式终端执行")
    global _last_used_password
    _last_used_password = pw
    if len(pw) < 8:
        raise MirrorError("备份密码长度至少 8 位")
    return pw


def _openssl_args(decrypt: bool, path: str) -> list:
    # 密码只放环境变量 MISEVA_BAK_PASS，绝不出现在命令行 argv（防 ps 泄露）
    base = ["openssl", "enc", "-aes-256-cbc", "-salt", "-pbkdf2", "-iter", "200000", "-pass", "env:MISEVA_BAK_PASS"]
    if decrypt:
        return base + ["-d", "-in", path]
    return base + ["-out", path]


def _run_openssl_env(password: str) -> dict:
    env = dict(os.environ)
    env["MISEVA_BAK_PASS"] = password
    return env


class SupervisorService:
    """真实 supervisor 控制器（只操作 aistudio 主后端，不动 ComfyUI）。"""

    def __init__(self, ini: str = SUPERVISOR_INI):
        self.ini = ini
        self.ctl = shutil.which("supervisorctl") or ("/root/miniconda3/bin/supervisorctl" if os.path.exists("/root/miniconda3/bin/supervisorctl") else "supervisorctl")

    def _call(self, action: str) -> tuple:
        try:
            p = subprocess.run([self.ctl, "-c", self.ini, action, "aistudio"], capture_output=True, text=True, timeout=45)
            return p.returncode, ((p.stdout or "") + (p.stderr or "")).strip()
        except Exception as e:
            return -1, str(e)

    def stop(self) -> None:
        rc, out = self._call("stop")
        # rc!=0 且提示 already stopped / no such process 时视为已停止
        low = out.lower()
        if rc != 0 and not any(k in low for k in ("not running", "already stopped", "no such process", "stopped")):
            # 如果 supervisor 守护进程本身没起来，认为服务已停止
            code, pout = self._call("status")
            if "aistudio" in pout and "RUNNING" in pout:
                raise MirrorError("停止 aistudio 失败：%s" % out[:200])

    def start(self) -> None:
        rc, out = self._call("start")
        if rc != 0 and "already started" not in out.lower() and "running" not in out.lower():
            # supervisor 未启动时兜底走部署启动脚本
            sh = "/opt/aistudio/deploy/start.sh"
            if os.path.isfile(sh) and self.ini == SUPERVISOR_INI:
                subprocess.Popen(["bash", sh], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            else:
                raise MirrorError("启动 aistudio 失败：%s" % out[:200])
        if not self.wait_healthy(90):
            raise MirrorError("aistudio 启动后健康检查超时")

    def wait_healthy(self, timeout_sec: int = 90) -> bool:
        end = time.time() + timeout_sec
        while time.time() < end:
            try:
                with urllib.request.urlopen(HEALTH_URL, timeout=2.5) as r:
                    if int(getattr(r, "status", 200)) == 200:
                        return True
            except Exception:
                pass
            time.sleep(2)
        return False


class NullService:
    """测试或显式跳过停服（MISEVA_SKIP_SERVICE_CONTROL=1）时的无操作控制器。"""

    def stop(self) -> None:
        pass

    def start(self) -> None:
        pass

    def wait_healthy(self, timeout_sec: int = 90) -> bool:
        return True


def _service(service=None):
    if service is not None:
        return service
    if os.environ.get("MISEVA_SKIP_SERVICE_CONTROL", "").strip() in ("1", "true", "yes"):
        return NullService()
    return SupervisorService()


def _comfy_busy() -> bool:
    if os.environ.get("MISEVA_SKIP_QUEUE_CHECK", "").strip() in ("1", "true", "yes"):
        return False
    try:
        with urllib.request.urlopen("http://127.0.0.1:6008/queue", timeout=1.5) as r:
            j = json.loads(r.read().decode("utf-8", "ignore"))
        return bool(j.get("queue_running") or j.get("queue_pending"))
    except Exception:
        return False


def _safe_tar_filter(member: tarfile.TarInfo, target_root: str):
    """防止 tar 路径穿越或危险设备节点。"""
    name = member.name
    if name.startswith("/") or ".." in name.split("/"):
        raise MirrorError("备份归档包含非法路径：" + name)
    if member.ischr() or member.isblk() or member.isfifo() or member.isdev():
        return None
    if member.issym():
        link = member.linkname
        # 仅允许相对不逃逸的软链
        combined = os.path.normpath(os.path.join(os.path.dirname(name), link))
        if combined.startswith("..") or os.path.isabs(link):
            return None
    return member


def _extract_encrypted(enc_path: str, dest_dir: str, password: str) -> int:
    env = _run_openssl_env(password)
    proc = subprocess.Popen(_openssl_args(True, enc_path), stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    count = 0
    try:
        try:
            with tarfile.open(fileobj=proc.stdout, mode="r|*") as tf:
                for m in tf:
                    safe = _safe_tar_filter(m, dest_dir)
                    if safe is None:
                        continue
                    tf.extract(safe, path=dest_dir, set_attrs=True, filter="data")
                    count += 1
        except (tarfile.TarError, OSError, EOFError) as te:
            proc.kill()
            proc.wait(timeout=10)
            raise MirrorError("备份解密失败（密码错误或归档损坏）：%s" % str(te)[:120])
        err = proc.stderr.read().decode("utf-8", "replace") if proc.stderr else ""
        rc = proc.wait(timeout=120)
        if rc != 0:
            raise MirrorError("备份解密失败（密码错误或归档损坏）：" + (err.strip().splitlines()[-1] if err.strip() else ("exit %d" % rc)))
    finally:
        try:
            proc.stdout.close()
        except Exception:
            pass
        if proc.poll() is None:
            proc.kill()
    return count


def _verify_encrypted_archive(enc_path: str, password: str) -> dict:
    """流式解密到内存 tar 解析器校验完整性与 app.db 魔数，绝不落盘明文。"""
    env = _run_openssl_env(password)
    proc = subprocess.Popen(_openssl_args(True, enc_path), stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    info = {"members": 0, "has_app_db": False, "app_db_header_ok": False, "has_secure_keys": False}
    try:
      try:
            with tarfile.open(fileobj=proc.stdout, mode="r|*") as tf:
                for m in tf:
                    if not m.isfile():
                        continue
                    info["members"] += 1
                    if m.name == "data/app.db":
                        info["has_app_db"] = True
                        f = tf.extractfile(m)
                        head = f.read(16) if f else b""
                        info["app_db_header_ok"] = head.startswith(b"SQLite format 3")
                    elif m.name.startswith("secure_keys/"):
                        info["has_secure_keys"] = True
      except (tarfile.TarError, OSError, EOFError) as te:
        proc.kill()
        proc.wait(timeout=10)
        raise MirrorError("加密备份自校验读取失败：" + str(te)[:120])
        err = proc.stderr.read().decode("utf-8", "replace") if proc.stderr else ""
        rc = proc.wait(timeout=300)
        if rc != 0:
            raise MirrorError("加密备份自校验失败：" + (err.strip().splitlines()[-1] if err.strip() else str(rc)))
    finally:
        try:
            proc.stdout.close()
        except Exception:
            pass
        if proc.poll() is None:
            proc.kill()
    if not info["has_app_db"] or not info["app_db_header_ok"]:
        raise MirrorError("加密备份自校验未找到有效的 data/app.db，已中止")
    return info


def _remove_tree_safe(path: str, base: str) -> None:
    rp = os.path.realpath(path)
    rb = os.path.realpath(base)
    if rp == rb or not rp.startswith(rb + os.sep):
        raise MirrorError("拒绝删除越界路径：" + path)
    if os.path.isdir(rp) and not os.path.islink(rp):
        shutil.rmtree(rp)
    elif os.path.lexists(rp):
        os.remove(rp)


def _cleanup_legacy_plaintext(live_dir: str) -> list:
    """仅清理旧版本脚本遗留的未加密备份目录（严格匹配 schema 后才删）。"""
    removed = []
    parent = os.path.dirname(os.path.abspath(live_dir))
    for cand_root, prefix in (("/root/autodl-tmp", "miseva_release_backup_"), (parent, "")):
        if not os.path.isdir(cand_root):
            continue
        try:
            names = os.listdir(cand_root)
        except Exception:
            continue
        for name in names:
            full = os.path.join(cand_root, name)
            if not os.path.isdir(full):
                continue
            is_old_backup = prefix and name.startswith(prefix)
            is_pre_restore = (cand_root == parent and (name.startswith(os.path.basename(live_dir) + ".pre_restore_") or name.startswith(os.path.basename(live_dir) + ".old_")))
            if not (is_old_backup or is_pre_restore):
                continue
            mf = os.path.join(full, "manifest.json")
            schema = ""
            try:
                if os.path.isfile(mf):
                    schema = str(json.load(open(mf, encoding="utf-8")).get("schema") or "")
            except Exception:
                pass
            if is_old_backup and not schema.startswith("miseva-mirror-backup"):
                continue
            try:
                shutil.rmtree(full)
                removed.append(full)
            except Exception:
                pass
    return removed


def _acquire_lock(live_dir: str):
    lock_path = os.path.join(os.path.dirname(os.path.abspath(live_dir)), ".miseva_mirror_op.lock")
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except Exception:
        os.close(fd)
        raise MirrorError("已有另一个镜像备份/还原操作正在进行（文件锁占用），已拒绝并发执行")
    return fd


def _release_lock(fd) -> None:
    try:
        fcntl.flock(fd, fcntl.LOCK_UN)
        os.close(fd)
    except Exception:
        pass


def backup_data(live_dir: str, backup_dir: str, password: str = None, service=None,
                secure_keys_dir: str = None, key_properties: str = None) -> dict:
    """服务已停（或显式跳过）后做流式 AES-256 加密 tar.gz 备份，并自校验可解密。"""
    pw = _resolve_password(password, "请设置本次备份加密密码（至少 8 位，保存镜像后还原唯一凭证）: ")
    live_dir = os.path.abspath(live_dir)
    backup_dir = os.path.abspath(backup_dir)
    if not os.path.isdir(live_dir):
        raise MirrorError("源数据目录不存在：" + live_dir)
    if os.path.realpath(backup_dir) == os.path.realpath(live_dir) or _inside(backup_dir, live_dir):
        raise MirrorError("备份目录不能位于源数据目录内部")

    # 默认仅在真实生产数据目录上自动打包 /root/secure-keys 与 key.properties，测试目录绝不触碰真实私钥
    is_prod = os.path.realpath(live_dir) == os.path.realpath(DEFAULT_LIVE_DIR)
    sk_dir = secure_keys_dir if secure_keys_dir is not None else (DEFAULT_SECURE_KEYS_DIR if is_prod else None)
    kp_file = key_properties if key_properties is not None else (DEFAULT_KEY_PROPERTIES if is_prod else None)

    need = _dir_size(live_dir) + 32 * 1024 * 1024
    parent_exists = backup_dir
    while not os.path.exists(parent_exists):
        parent_exists = os.path.dirname(parent_exists) or "/"
    free = shutil.disk_usage(parent_exists).free
    if free and free < need:
        raise MirrorError("备份盘剩余空间不足：需要约 %d MB，剩余 %d MB" % (need // 1048576, free // 1048576))
    if os.path.exists(backup_dir) and os.listdir(backup_dir):
        raise MirrorError("备份目录已存在且非空（拒绝覆盖）：" + backup_dir)
    os.makedirs(backup_dir, exist_ok=True)
    os.chmod(backup_dir, 0o700)

    # 停服状态下先做一次 WAL checkpoint，保证 tar 内 app.db 自包含完整数据
    db_path = os.path.join(live_dir, "app.db")
    if os.path.isfile(db_path):
        con = sqlite3.connect(db_path)
        try:
            con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        except Exception:
            pass
        finally:
            con.close()

    enc_path = os.path.join(backup_dir, "backup.tar.gz.enc")
    env = _run_openssl_env(pw)
    proc = subprocess.Popen(_openssl_args(False, enc_path), stdin=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    file_count = 0
    total_bytes = 0
    try:
        with tarfile.open(fileobj=proc.stdin, mode="w|gz", compresslevel=6) as tf:
            for root, dirs, files in os.walk(live_dir):
                rel_root = os.path.relpath(root, live_dir)
                # 排除备份目录自身与脚本运行期临时目录/锁文件
                dirs[:] = [d for d in dirs if not (os.path.realpath(os.path.join(root, d)) == os.path.realpath(backup_dir))]
                for fn in sorted(files):
                    if fn in ("app.db-wal", "app.db-shm") or fn == ".mirror.lock":
                        continue
                    s = os.path.join(root, fn)
                    rel = os.path.normpath(os.path.join(rel_root, fn))
                    arc = os.path.join("data", rel).replace(os.sep, "/")
                    ti = tf.gettarinfo(s, arcname=arc)
                    if ti.isfile():
                        with open(s, "rb") as f:
                            tf.addfile(ti, f)
                        total_bytes += os.path.getsize(s)
                        file_count += 1
                    elif ti.isdir():
                        tf.addfile(ti)
                    elif ti.issym() and ti.linkname and not os.path.isabs(ti.linkname):
                        tf.addfile(ti)
            if sk_dir and os.path.isdir(sk_dir):
                for root, _dirs, files in os.walk(sk_dir):
                    for fn in files:
                        s = os.path.join(root, fn)
                        if not os.path.isfile(s) or os.path.islink(s):
                            continue
                        rel = os.path.relpath(s, sk_dir)
                        ti = tf.gettarinfo(s, arcname=("secure_keys/" + rel).replace(os.sep, "/"))
                        with open(s, "rb") as f:
                            tf.addfile(ti, f)
                        ti.mode = 0o600
            if kp_file and os.path.isfile(kp_file) and not os.path.islink(kp_file):
                ti = tf.gettarinfo(kp_file, arcname="key_properties")
                with open(kp_file, "rb") as f:
                    tf.addfile(ti, f)
        if proc.stdin:
            proc.stdin.close()
        err = proc.stderr.read().decode("utf-8", "replace") if proc.stderr else ""
        rc = proc.wait(timeout=600)
        if rc != 0:
            raise MirrorError("openssl 加密失败：" + err[-200:])
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass
        if os.path.isfile(enc_path):
            try:
                os.remove(enc_path)
            except Exception:
                pass
        raise

    try:
        os.chmod(enc_path, 0o600)
    except Exception:
        pass
    ver = _verify_encrypted_archive(enc_path, pw)
    manifest = {
        "schema": BACKUP_SCHEMA,
        "cipher": "aes-256-cbc/pbkdf2-sha256/iter200000",
        "archive": "backup.tar.gz.enc",
        "created_at": int(time.time()),
        "created_at_text": _now_ts(),
        "source_dir": live_dir,
        "file_count": file_count,
        "total_bytes": total_bytes,
        "archive_size": os.path.getsize(enc_path),
        "archive_sha256": _sha256_file(enc_path),
        "includes_secure_keys": bool(ver.get("has_secure_keys")),
        "includes_key_properties": bool(kp_file and os.path.isfile(kp_file)),
    }
    with open(os.path.join(backup_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    return {"backup_dir": backup_dir, **manifest}


def _wipe_signing_keys(sk_dir: str, kp_file: str) -> list:
    removed = []
    if sk_dir and os.path.isdir(sk_dir):
        for name in os.listdir(sk_dir):
            p = os.path.join(sk_dir, name)
            try:
                if os.path.isfile(p) or os.path.islink(p):
                    os.remove(p)
                    removed.append(p)
                elif os.path.isdir(p):
                    shutil.rmtree(p)
                    removed.append(p)
            except Exception:
                pass
    if kp_file and os.path.lexists(kp_file):
        try:
            os.remove(kp_file)
            removed.append(kp_file)
        except Exception:
            pass
    return removed


def _restore_signing_from_extract(extract_root: str, sk_dir: str, kp_file: str) -> None:
    sk_src = os.path.join(extract_root, "secure_keys")
    if sk_dir and os.path.isdir(sk_src):
        os.makedirs(sk_dir, exist_ok=True)
        os.chmod(sk_dir, 0o700)
        for root, _dirs, files in os.walk(sk_src):
            for fn in files:
                s = os.path.join(root, fn)
                rel = os.path.relpath(s, sk_src)
                d = os.path.join(sk_dir, rel)
                os.makedirs(os.path.dirname(d), exist_ok=True)
                shutil.copy2(s, d)
                try:
                    os.chmod(d, 0o600)
                except Exception:
                    pass
    kp_src = os.path.join(extract_root, "key_properties")
    if kp_file and os.path.isfile(kp_src):
        os.makedirs(os.path.dirname(kp_file), exist_ok=True)
        shutil.copy2(kp_src, kp_file)
        try:
            os.chmod(kp_file, 0o600)
        except Exception:
            pass


def _apply_clean_and_verify(live_dir: str, wipe_projects: bool) -> dict:
    """服务已停止：先 clean_copy 到同盘新目录 → 原子换入 → 彻底删除旧明文目录。"""
    parent = os.path.dirname(live_dir)
    base = os.path.basename(live_dir)
    clean_tmp = os.path.join(parent, ".%s.clean_build_%d" % (base, os.getpid()))
    hold_old = os.path.join(parent, ".%s.old_%d" % (base, os.getpid()))
    if os.path.exists(clean_tmp):
        shutil.rmtree(clean_tmp)
    try:
        stats = clean_copy(live_dir, clean_tmp, wipe_projects=wipe_projects)
        os.rename(live_dir, hold_old)
        try:
            os.rename(clean_tmp, live_dir)
        except Exception:
            os.rename(hold_old, live_dir)
            raise
        # 立即彻底删除旧明文目录（含原始 .enc_key / app.db / discovery_local.json）
        shutil.rmtree(hold_old)
        # 权限收敛
        for fn in ("app.db",):
            p = os.path.join(live_dir, fn)
            if os.path.isfile(p):
                try:
                    os.chmod(p, 0o600)
                except Exception:
                    pass
        return stats
    finally:
        if os.path.exists(clean_tmp):
            shutil.rmtree(clean_tmp, ignore_errors=True)
        if os.path.exists(hold_old) and not os.path.exists(live_dir):
            os.rename(hold_old, live_dir)


def apply_for_image_save(live_dir: str, backup_root: str = DEFAULT_BACKUP_ROOT, wipe_projects: bool = True,
                         yes_i_have_backup: bool = False, password: str = None, service=None,
                         secure_keys_dir: str = None, key_properties: str = None) -> dict:
    live_dir = os.path.abspath(live_dir)
    backup_root = os.path.abspath(backup_root)
    if not yes_i_have_backup:
        raise MirrorError("拒绝执行：原地净化会清空线上作者数据（已先强加密备份），必须显式传入 --yes-i-have-backup 确认")
    if not os.path.isdir(live_dir):
        raise MirrorError("live-dir 不存在：" + live_dir)
    if _comfy_busy():
        raise MirrorError("ComfyUI 队列非空（正在生成任务），请等任务完成后再执行；未修改任何数据")
    lock_fd = _acquire_lock(live_dir)
    svc = _service(service)
    is_prod = os.path.realpath(live_dir) == os.path.realpath(DEFAULT_LIVE_DIR)
    sk_dir = secure_keys_dir if secure_keys_dir is not None else (DEFAULT_SECURE_KEYS_DIR if is_prod else None)
    kp_file = key_properties if key_properties is not None else (DEFAULT_KEY_PROPERTIES if is_prod else None)
    try:
        # 先停止主服务，确保备份无热写、净化后不会立即重新生成密钥
        svc.stop()
        bdir = os.path.join(backup_root, "miseva_release_backup_" + _now_ts())
        if os.path.exists(bdir):
            bdir = os.path.join(backup_root, "miseva_release_backup_%s_%d" % (_now_ts(), int(time.time() * 1000) % 1000))
        info = backup_data(live_dir, bdir, password=password, service=svc, secure_keys_dir=sk_dir, key_properties=kp_file)
        stats = _apply_clean_and_verify(live_dir, wipe_projects=bool(wipe_projects))
        wiped_keys = _wipe_signing_keys(sk_dir, kp_file)
        legacy_removed = _cleanup_legacy_plaintext(live_dir) if is_prod else []
        # 主服务保持停止：防止立即重新生成 instance_id / desktop_admin.key / .enc_key 被打进公开镜像
        out = {
            "ok": True,
            "backup_dir": bdir,
            "archive": os.path.join(bdir, "backup.tar.gz.enc"),
            "manifest": info,
            "clean": stats,
            "signing_files_removed": wiped_keys,
            "legacy_plaintext_removed": legacy_removed,
            "live_dir": live_dir,
            "service_state": "aistudio 保持停止（防密钥重生），买家首次开机将自动启动",
            "next": (
                "现在去 AutoDL 控制台点击【保存镜像】。请务必将上面打印的一次性加密密码抄到本地电脑（密码不在任何文件中）！\n"
                "镜像保存完成后，在本机终端执行还原（会自动重启服务）：\n"
                "  export MISEVA_BACKUP_PASSWORD='<你抄下的密码>' && /root/miniconda3/bin/python %s restore-from %s --live-dir %s && unset MISEVA_BACKUP_PASSWORD"
            ) % (os.path.abspath(__file__), bdir, live_dir),
        }
        return out
    except Exception:
        # 净化失败尝试把主服务拉回来，避免作者实例停服卡死
        try:
            svc.start()
        except Exception:
            pass
        raise
    finally:
        _release_lock(lock_fd)


def restore_from(backup_dir: str, live_dir: str, password: str = None, service=None,
                 secure_keys_dir: str = None, key_properties: str = None) -> dict:
    backup_dir = os.path.abspath(backup_dir)
    live_dir = os.path.abspath(live_dir)
    mf = os.path.join(backup_dir, "manifest.json")
    enc_path = os.path.join(backup_dir, "backup.tar.gz.enc")
    if not os.path.isfile(mf):
        raise MirrorError("备份目录缺少 manifest.json：" + backup_dir)
    if not os.path.isfile(enc_path):
        raise MirrorError("备份目录缺少加密归档 backup.tar.gz.enc（不支持明文旧备份，请使用新版备份目录）：" + backup_dir)
    try:
        m = json.load(open(mf, encoding="utf-8"))
    except Exception:
        raise MirrorError("manifest.json 读取失败")
    if m.get("schema") != BACKUP_SCHEMA:
        raise MirrorError("备份 schema 不受支持：" + str(m.get("schema")))
    if m.get("archive_sha256") and _sha256_file(enc_path) != m["archive_sha256"]:
        raise MirrorError("加密归档 sha256 校验不一致，文件可能被截断或篡改，已中止")
    pw = _resolve_password(password, "请输入备份加密密码: ")
    lock_fd = _acquire_lock(live_dir)
    svc = _service(service)
    parent = os.path.dirname(live_dir)
    base = os.path.basename(live_dir)
    extract_tmp = os.path.join(parent, ".%s.restore_tmp_%d" % (base, os.getpid()))
    hold_old = os.path.join(parent, ".%s.pre_restore_hold_%d" % (base, os.getpid()))
    is_prod = os.path.realpath(live_dir) == os.path.realpath(DEFAULT_LIVE_DIR)
    sk_dir = secure_keys_dir if secure_keys_dir is not None else (DEFAULT_SECURE_KEYS_DIR if is_prod else None)
    kp_file = key_properties if key_properties is not None else (DEFAULT_KEY_PROPERTIES if is_prod else None)
    try:
        svc.stop()
        if os.path.exists(extract_tmp):
            shutil.rmtree(extract_tmp)
        os.makedirs(extract_tmp, mode=0o700)
        _extract_encrypted(enc_path, extract_tmp, pw)
        ext_data = os.path.join(extract_tmp, "data")
        ext_db = os.path.join(ext_data, "app.db")
        if not os.path.isfile(ext_db) or not _integrity_ok(ext_db):
            raise MirrorError("解密后的 app.db 完整性校验失败，已中止还原（未覆盖线上目录）")

        swapped = False
        try:
            if os.path.exists(hold_old):
                shutil.rmtree(hold_old)
            if os.path.exists(live_dir):
                os.rename(live_dir, hold_old)
            os.rename(ext_data, live_dir)
            swapped = True
            _restore_signing_from_extract(extract_tmp, sk_dir, kp_file)
            # 清理明文临时解压目录与旧目录
            shutil.rmtree(extract_tmp, ignore_errors=True)
            if os.path.isdir(hold_old):
                shutil.rmtree(hold_old)
            svc.start()
            if not svc.wait_healthy(60):
                raise MirrorError("服务重启后健康检查未通过")
        except Exception:
            if swapped:
                # 回滚旧目录（若旧目录还在）并拉起服务
                try:
                    if os.path.exists(hold_old):
                        if os.path.exists(live_dir):
                            shutil.rmtree(live_dir)
                        os.rename(hold_old, live_dir)
                except Exception:
                    pass
            try:
                svc.start()
            except Exception:
                pass
            raise
        return {
            "ok": True,
            "backup_dir": backup_dir,
            "live_dir": live_dir,
            "service": "aistudio 已重启并通过健康检查",
            "note": "作者数据与签名密钥已还原，明文临时目录与兜底目录已全部清理",
        }
    finally:
        if os.path.exists(extract_tmp):
            shutil.rmtree(extract_tmp, ignore_errors=True)
        if os.path.exists(hold_old) and not os.path.exists(live_dir):
            try:
                os.rename(hold_old, live_dir)
            except Exception:
                pass
        _release_lock(lock_fd)


def main(argv=None):
    ap = argparse.ArgumentParser(description="觅映 Miseva 纯净镜像强加密备份 / 停服净化 / 还原")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("backup", help="加密备份数据目录（不停服时建议先确认无写入）")
    p.add_argument("--live-dir", default=DEFAULT_LIVE_DIR)
    p.add_argument("--backup-dir", required=True)

    p = sub.add_parser("clean-copy", help="复制到新的空目录并净化副本（不改源）")
    p.add_argument("--source-dir", required=True)
    p.add_argument("--target-dir", required=True)
    p.add_argument("--wipe-projects", action="store_true", default=True)
    p.add_argument("--keep-projects", action="store_true", help="保留个人项目（仍清密钥/账号）")

    p = sub.add_parser("apply-for-image-save", help="强加密备份 → 停主服务原地净化（保存镜像前执行）")
    p.add_argument("--live-dir", default=DEFAULT_LIVE_DIR)
    p.add_argument("--backup-root", default=DEFAULT_BACKUP_ROOT)
    p.add_argument("--keep-projects", action="store_true", help="默认清空个人项目与媒体；仅确有需要时加此开关保留")
    p.add_argument("--yes-i-have-backup", action="store_true")

    p = sub.add_parser("restore-from", help="从强加密备份还原作者数据并重启服务")
    p.add_argument("backup_dir")
    p.add_argument("--live-dir", default=DEFAULT_LIVE_DIR)

    args = ap.parse_args(argv)
    try:
        if args.cmd == "backup":
            svc = _service()
            out = backup_data(args.live_dir, args.backup_dir, service=svc)
        elif args.cmd == "clean-copy":
            out = clean_copy(args.source_dir, args.target_dir, wipe_projects=not args.keep_projects)
        elif args.cmd == "apply-for-image-save":
            out = apply_for_image_save(args.live_dir, args.backup_root, not args.keep_projects, args.yes_i_have_backup)
            # 密码只在终端 stdout 打印这一次（绝不写入 manifest 或任何文件）
            print("=" * 64)
            print("【一次性备份密码 —— 请立即抄写到本地密码管理器，关闭终端后将无法找回】")
            print(_last_used_password or "（见上方环境变量 MISEVA_BACKUP_PASSWORD）")
            print("=" * 64)
        elif args.cmd == "restore-from":
            out = restore_from(args.backup_dir, args.live_dir)
        else:
            raise MirrorError("未知命令")
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0
    except MirrorError as e:
        print("ERROR: " + str(e), file=sys.stderr)
        return 2
    except Exception as e:
        print("ERROR: " + repr(e), file=sys.stderr)
        return 1


_last_used_password = ""


if __name__ == "__main__":
    sys.exit(main())
