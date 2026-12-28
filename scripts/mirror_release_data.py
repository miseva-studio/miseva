#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""觅映 Miseva · 纯净镜像数据打包 / 备份 / 还原工具（纯标准库）。

场景：AutoDL 保存镜像时系统盘（/opt/aistudio、/root 等）会被打进镜像，数据盘 /root/autodl-tmp 不会。
如果作者自己的 app.db / .enc_key / 已配对设备 留在 /opt/aistudio/data，保存镜像后会泄露给所有镜像使用者。
本脚本提供安全的三步流程：

  1) apply-for-image-save --live-dir /opt/aistudio/data --backup-root /root/autodl-tmp --wipe-projects --yes-i-have-backup
       备份作者真实数据到数据盘（SQLite 在线一致性备份 + 完整性校验）→ 原地净化系统盘数据 → 打印下一步指引
  2) 去 AutoDL 控制台【保存镜像】
  3) restore-from /root/autodl-tmp/miseva_release_backup_<时间戳> --live-dir /opt/aistudio/data
       把作者全部账号 / 密钥 / 个人项目恢复回来

子命令：
  backup           只备份（不修改源目录）
  clean-copy       复制源目录到新的空目录并净化副本（绝不修改源）
  apply-for-image-save  备份 → 原地净化（强防呆：必须 --yes-i-have-backup 且备份校验通过）
  restore-from     从备份恢复（失败自动回滚）

绝对安全约束：
- clean-copy 绝不允许 target 为活动线上目录（/opt/aistudio/data 或 source 本身或非空目录）
- 原地净化只允许在 apply-for-image-save 中、且完整备份 + integrity_check=ok + 显式 --yes-i-have-backup 之后执行
- 所有删除/清空路径 resolve() 后必须位于目标数据目录内
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import socket
import sqlite3
import sys
import time
import urllib.request

DEFAULT_LIVE_DIR = "/opt/aistudio/data"
DEFAULT_BACKUP_ROOT = "/root/autodl-tmp"

# 个人创作 / 媒体数据表（--wipe-projects 时清空内容；只清存在的表）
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
SECRET_FILES = ["instance_id", ".enc_key", "desktop_admin.key", "web_admin.hash"]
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


def sanitize_dir(target_dir: str, wipe_projects: bool = False) -> dict:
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
                        cols = [c[1] for c in con.execute('PRAGMA table_info("%s")' % t)]
                        rowid_col = "rowid"
                        if not cols:
                            continue
                        has_rowid = True
                        try:
                            con.execute('SELECT rowid FROM "%s" LIMIT 1' % t).fetchone()
                        except Exception:
                            has_rowid = False
                        q = 'SELECT %s %s FROM "%s"' % ("rowid," if has_rowid else "", ",".join('"%s"' % c for c in cols), t)
                        for r in list(con.execute(q)):
                            if has_rowid:
                                rid = r[0]
                                vals = r[1:]
                            else:
                                rid = None
                                vals = r
                            for ci, v in enumerate(vals):
                                if not isinstance(v, str) or "enc:v1:" not in v:
                                    continue
                                if v.strip().startswith("enc:v1:"):
                                    nv = ""
                                else:
                                    nv = _ENC_RE.sub("", v)
                                try:
                                    if has_rowid:
                                        con.execute('UPDATE "%s" SET "%s"=? WHERE rowid=?' % (t, cols[ci]), (nv, rid))
                                    else:
                                        con.execute('UPDATE "%s" SET "%s"=?' % (t, cols[ci]), (nv,))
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
                            if key in ("mobile_auth_mode", "app", "backup", "network", "comfyui", "video", "qwen4", "mobile_app_update"):
                                pass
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
    if os.path.isdir(bdir) and wipe_projects:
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


def clean_copy(source_dir: str, target_dir: str, wipe_projects: bool = False) -> dict:
    source_dir = os.path.abspath(source_dir)
    target_dir = os.path.abspath(target_dir)
    if not os.path.isdir(source_dir):
        raise MirrorError("源数据目录不存在：" + source_dir)
    _assert_safe_target(target_dir, source_dir)
    os.makedirs(target_dir, exist_ok=True)
    _copy_tree(source_dir, target_dir)
    stats = sanitize_dir(target_dir, wipe_projects=wipe_projects)
    return {"source_dir": source_dir, "target_dir": target_dir, "wipe_projects": bool(wipe_projects), **stats}


def _comfy_busy() -> bool:
    if os.environ.get("MISEVA_SKIP_QUEUE_CHECK", "").strip() in ("1", "true", "yes"):
        return False
    try:
        with urllib.request.urlopen("http://127.0.0.1:6008/queue", timeout=1.5) as r:
            j = json.loads(r.read().decode("utf-8", "ignore"))
        return bool(j.get("queue_running") or j.get("queue_pending"))
    except Exception:
        return False


def apply_for_image_save(live_dir: str, backup_root: str, wipe_projects: bool, yes_i_have_backup: bool) -> dict:
    live_dir = os.path.abspath(live_dir)
    backup_root = os.path.abspath(backup_root)
    if not yes_i_have_backup:
        raise MirrorError("拒绝执行：原地净化会清空线上作者数据（已先备份），必须显式传入 --yes-i-have-backup 确认")
    if not _is_live_dir(live_dir):
        # 允许测试用临时 live-dir（非 /opt/aistudio/data），但必须是已存在的独立目录
        if not os.path.isdir(live_dir):
            raise MirrorError("live-dir 不存在：" + live_dir)
    if _comfy_busy():
        raise MirrorError("ComfyUI 队列非空（正在生成任务），请等任务完成后再执行；未修改任何数据")
    bdir = os.path.join(backup_root, "miseva_release_backup_" + _now_ts())
    if os.path.exists(bdir):
        raise MirrorError("备份目录已存在：" + bdir)
    info = backup_data(live_dir, bdir)
    if not _integrity_ok(os.path.join(bdir, "app.db")):
        raise MirrorError("备份校验失败，已中止（未修改 live-dir）")
    stats = sanitize_dir(live_dir, wipe_projects=wipe_projects)
    return {"backup_dir": bdir, "manifest": info, "clean": stats, "live_dir": live_dir,
            "next": "现在去 AutoDL 控制台点击【保存镜像】。镜像保存完成后，回来运行："
                    " python3 scripts/mirror_release_data.py restore-from %s --live-dir %s" % (bdir, live_dir)}


def restore_from(backup_dir: str, live_dir: str) -> dict:
    backup_dir = os.path.abspath(backup_dir)
    live_dir = os.path.abspath(live_dir)
    mf = os.path.join(backup_dir, "manifest.json")
    dbp = os.path.join(backup_dir, "app.db")
    if not os.path.isfile(mf):
        raise MirrorError("备份目录缺少 manifest.json：" + backup_dir)
    if not os.path.isfile(dbp) or not _integrity_ok(dbp):
        raise MirrorError("备份 app.db 不存在或 integrity_check 未通过")
    try:
        manifest = json.load(open(mf, encoding="utf-8"))
    except Exception as e:
        raise MirrorError("manifest.json 无法解析：%s" % e)
    if manifest.get("app_db_sha256") and _sha256_file(dbp) != manifest.get("app_db_sha256"):
        raise MirrorError("备份 app.db 的 sha256 与 manifest 不一致，拒绝恢复")
    parent = os.path.dirname(live_dir) or "."
    os.makedirs(parent, exist_ok=True)
    fallback = live_dir + ".pre_restore_" + _now_ts()
    moved = False
    try:
        if os.path.exists(live_dir):
            shutil.move(live_dir, fallback)
            moved = True
        os.makedirs(live_dir, exist_ok=True)
        for name in os.listdir(backup_dir):
            if name == "manifest.json":
                continue
            s = os.path.join(backup_dir, name)
            d = os.path.join(live_dir, name)
            if os.path.isdir(s) and not os.path.islink(s):
                shutil.copytree(s, d, symlinks=True)
            else:
                shutil.copy2(s, d)
        for fn, mode in ((".enc_key", 0o600), ("desktop_admin.key", 0o600), ("web_admin.hash", 0o600)):
            p = os.path.join(live_dir, fn)
            if os.path.isfile(p):
                try:
                    os.chmod(p, mode)
                except Exception:
                    pass
        if not _integrity_ok(os.path.join(live_dir, "app.db")):
            raise MirrorError("恢复后 app.db integrity_check 未通过")
        return {"live_dir": live_dir, "restored_from": backup_dir, "fallback_dir": fallback if moved else "",
                "next": "作者数据已完整还原，可重启主服务（supervisorctl restart aistudio）恢复使用；"
                        "确认无误后可删除兜底目录：%s" % (fallback if moved else "（无）")}
    except Exception:
        # 任何一步失败：回滚到恢复前的底备目录
        try:
            if moved and os.path.isdir(fallback):
                if os.path.exists(live_dir):
                    shutil.rmtree(live_dir, ignore_errors=True)
                shutil.move(fallback, live_dir)
        except Exception:
            pass
        raise


def main(argv=None):
    ap = argparse.ArgumentParser(description="觅映 Miseva 纯净镜像数据打包 / 备份 / 还原")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("backup", help="在线一致性备份数据目录")
    p.add_argument("--live-dir", default=DEFAULT_LIVE_DIR)
    p.add_argument("--backup-dir", required=True)

    p = sub.add_parser("clean-copy", help="复制到新的空目录并净化副本（不改源）")
    p.add_argument("--source-dir", required=True)
    p.add_argument("--target-dir", required=True)
    p.add_argument("--wipe-projects", action="store_true")

    p = sub.add_parser("apply-for-image-save", help="备份→原地净化（保存镜像前执行）")
    p.add_argument("--live-dir", default=DEFAULT_LIVE_DIR)
    p.add_argument("--backup-root", default=DEFAULT_BACKUP_ROOT)
    p.add_argument("--wipe-projects", action="store_true")
    p.add_argument("--yes-i-have-backup", action="store_true")

    p = sub.add_parser("restore-from", help="从备份恢复作者数据")
    p.add_argument("backup_dir")
    p.add_argument("--live-dir", default=DEFAULT_LIVE_DIR)

    args = ap.parse_args(argv)
    try:
        if args.cmd == "backup":
            out = backup_data(args.live_dir, args.backup_dir)
        elif args.cmd == "clean-copy":
            out = clean_copy(args.source_dir, args.target_dir, wipe_projects=args.wipe_projects)
        elif args.cmd == "apply-for-image-save":
            out = apply_for_image_save(args.live_dir, args.backup_root, args.wipe_projects, args.yes_i_have_backup)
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


if __name__ == "__main__":
    sys.exit(main())
