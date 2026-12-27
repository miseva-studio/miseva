import json
import os
import tarfile
import time

from app import backup as bk


def _data_pkg(res):
    return [x for x in (res.get("created") or []) if x.get("kind") == "data"][0]["name"]


def test_backup_excludes_key_by_default_and_optional_key(client):
    # 先建一个带密钥的 provider，确保 .enc_key 存在
    r = client.post("/api/providers", json={"name": "BkProv", "base_url": "https://example.com/v1",
                                            "api_key": "sk-backup-test", "models": ["m"]})
    assert r.status_code == 200
    assert os.path.isfile(os.path.join(os.path.dirname(bk.db.KEY_FILE), ".enc_key")) or os.path.isfile(bk.db.KEY_FILE)

    # 默认设置 includeKey=False → 备份包不含 .enc_key
    rs = client.post("/api/backup/settings", json={"includeKey": False})
    assert rs.status_code == 200 and rs.json().get("includeKey") is False
    r1 = client.post("/api/backup/run", json={})
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    n1 = _data_pkg(d1)
    with tarfile.open(bk._data_pkg_path(n1), "r:gz") as tf:
        names = tf.getnames()
        meta = json.loads(tf.extractfile("meta.json").read().decode("utf-8"))
    assert ".enc_key" not in names
    assert meta.get("includes_key") is False
    # 不含密钥的备份恢复：不覆盖本机密钥，key_restored=False
    rr = bk.restore_data_backup(n1, no_restart=True)
    assert rr.get("ok") is True and rr.get("key_restored") is False
    assert os.path.isfile(bk.db.KEY_FILE)

    # 显式 include_key=True → 包含 .enc_key（换机恢复用）
    time.sleep(1.05)
    r2 = bk.run_backup(include_media=False, include_key=True, note="with-key")
    n2 = _data_pkg(r2)
    with tarfile.open(bk._data_pkg_path(n2), "r:gz") as tf:
        names2 = tf.getnames()
        meta2 = json.loads(tf.extractfile("meta.json").read().decode("utf-8"))
    assert ".enc_key" in names2
    assert meta2.get("includes_key") is True

    # 设置 includeKey=True 后默认手工备份带密钥；自动备份（auto=True）永远不带密钥
    client.post("/api/backup/settings", json={"includeKey": True})
    assert bk.get_settings().get("includeKey") is True
    time.sleep(1.05)
    r3 = bk.run_backup(include_media=False, auto=True, note="auto")
    n3 = _data_pkg(r3)
    with tarfile.open(bk._data_pkg_path(n3), "r:gz") as tf:
        assert ".enc_key" not in tf.getnames()
    client.post("/api/backup/settings", json={"includeKey": False})


def test_backup_list_has_mirror_field(client):
    r = client.get("/api/backup/list")
    assert r.status_code == 200
    j = r.json()
    assert "mirror_dir" in j and "settings" in j
    assert "includeKey" in j["settings"]


def test_backup_mirror_copy(client, monkeypatch, tmp_path):
    md = str(tmp_path / "mirror")
    monkeypatch.setenv("AISTUDIO_BACKUP_MIRROR", md)
    time.sleep(1.05)
    r = client.post("/api/backup/run", json={})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j.get("mirror_dir") == md
    names = [x["name"] for x in j.get("created") or [] if x.get("kind") == "data"]
    assert names and os.path.isfile(os.path.join(md, names[0]))


def test_orphan_check_endpoint(client):
    r = client.get("/api/maintenance/orphans")
    assert r.status_code == 200
    j = r.json()
    for k in ("shots_bad_project", "shots_bad_script", "takes_bad_shot", "assets_bad_project",
              "canvases_bad_project", "segments_bad_script"):
        assert isinstance(j.get(k), int)
    assert isinstance(j.get("ok"), bool)
