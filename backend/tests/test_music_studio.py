"""AI 音乐工作室后端单元与接口测试（全程隔离 AISTUDIO_DATA，不触碰正式数据）。"""
import asyncio
import time

import numpy as np
import pytest

from app import music_engine as me


# ---------------- 乐理与和弦 ----------------

def test_key_and_chord_resolution():
    assert me.note_pc("C") == 0
    assert me.note_pc("A") == 9
    assert me.note_pc("F#") == 6
    assert me.resolve_prog_chords("p6415", "A", "minor") == ["Am", "F", "C", "G"]
    chords_c = me.resolve_prog_chords("p4536251", "C", "major")
    assert len(chords_c) == 7 and chords_c[0] == "F" and chords_c[3] == "Am"


def test_arrangement_structure_and_scale_compliance():
    arr = me.make_arrangement("guofeng")
    assert arr["genre"] == "guofeng"
    assert len(arr["sections"]) >= 6
    assert len(arr["melody"]) > 10
    pcs = set(me.scale_pcs(arr["key"], arr["scale"]))
    for n in arr["melody"]:
        assert n["midi"] % 12 in pcs, f"音符 {n} 不在调内"
    pos = me.section_positions(arr)
    assert pos[-1]["end_step"] == sum(b["bars"] * me.steps_per_bar(arr["time_sig"]) for b in arr["sections"])


def test_melody_regenerate_single_section_keeps_others():
    arr = me.make_arrangement("pop")
    other_id = arr["sections"][1]["id"]
    before_other = [n for n in arr["melody"] if n["sec"] == other_id]
    sec_id = arr["sections"][3]["id"]
    new_mel = me.generate_melody(arr, section_id=sec_id, seed=7)
    after_other = [n for n in new_mel if n["sec"] == other_id]
    assert before_other == after_other
    assert any(n["sec"] == sec_id for n in new_mel)


# ---------------- 合成渲染与 MIDI ----------------

def test_render_arrangement_produces_audible_stereo():
    arr = me.make_arrangement("pop")
    # 缩小到 2 个短段落加速测试
    arr["sections"] = [
        {"id": "a", "name": "前奏", "type": "intro", "bars": 1, "tracks": ["piano", "bass"], "drums": 0, "density": 0.6},
        {"id": "b", "name": "副歌", "type": "chorus", "bars": 1, "tracks": ["piano", "strings", "bass", "drums"], "drums": 0.9, "density": 0.9},
    ]
    arr["melody"] = me.generate_melody(arr)
    stereo = me.render_arrangement(arr)
    assert stereo.ndim == 2 and stereo.shape[1] == 2
    assert stereo.shape[0] > me.SR * 4
    assert not np.isnan(stereo).any()
    rms = float(np.sqrt(np.mean(stereo ** 2)))
    assert rms > 0.01, f"渲染结果近乎静音 RMS={rms}"
    assert np.max(np.abs(stereo)) <= 1.001


def test_build_midi_standard_smf():
    arr = me.make_arrangement("pop")
    raw = me.build_midi_bytes(arr)
    assert raw[:4] == b"MThd"
    assert b"MTrk" in raw[14:60]
    assert len(raw) > 500


# ---------------- 后期 DSP 与混音 ----------------

def _sine_stereo(freq=440.0, sec=4.0, sr=me.SR):
    t = np.arange(int(sec * sr)) / sr
    m = np.sin(2 * np.pi * freq * t).astype(np.float32)
    return np.stack([m, m], axis=1)


def test_dsp_trim_tempo_karaoke_concat():
    y = _sine_stereo()
    out_trim = me.apply_edits_to_stereo(y, me.SR, {"trim": {"start": 1.0, "end": 2.5}})
    assert abs(len(out_trim) - int(1.5 * me.SR)) < 10

    out_fast = me.apply_edits_to_stereo(y, me.SR, {"tempo": {"factor": 1.5, "keep_pitch": True}})
    expected = len(y) / 1.5
    assert abs(len(out_fast) - expected) / expected < 0.08

    # 左右完全相同的单声道信号经中置消除应接近静音
    out_k = me.apply_edits_to_stereo(y, me.SR, {"karaoke": True})
    assert np.max(np.abs(out_k)) < 1e-4

    mixed = me.render_mixdown_stereo([{"y": y, "offset": 0, "gain_db": 0}, {"y": y, "offset": 2.0, "gain_db": 0}], mode="overlay")
    assert abs(len(mixed) - (4.0 + 2.0) * me.SR) < int(1.2 * me.SR)

    concat = me.render_mixdown_stereo([{"y": y}, {"y": y}], mode="concat", crossfade=1.0)
    assert abs(len(concat) - (8.0 - 1.0) * me.SR) < int(0.3 * me.SR)


def test_ace_params_and_space_guard():
    p = me.build_ace_params("主歌歌词", "pop, piano", 60, bpm=88, key_scale="C major", language="中文")
    gs = {g["target"]: g["value"] for g in p["graphSets"]}
    assert gs["94:lyrics"] == "主歌歌词"
    assert gs["94:language"] == "zh"
    assert p["seconds"] == 60 and p["prompt"] == "pop, piano"
    # 超长时长截断保护
    p2 = me.build_ace_params("", "ambient", 9999, instrumental=True)
    assert p2["seconds"] == 240 and p2["graphSets"][0]["value"] == "[Instrumental]"


# ---------------- REST 接口与后台任务闭环 ----------------

def _poll_task(client, tid, timeout=45):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        r = client.get(f"/api/music/tasks/{tid}")
        assert r.status_code == 200
        last = r.json()
        if last["status"] in ("done", "failed"):
            return last
        time.sleep(0.25)
    return last


def test_music_api_overview_and_400_validation(client):
    r = client.get("/api/music/overview")
    assert r.status_code == 200
    d = r.json()
    assert len(d["genres"]) == 12
    assert len(d["instruments"]) == 10
    assert d["synth_engine"]["ready"] is True

    # 必填校验返回 400
    assert client.post("/api/music/lyrics", json={"action": "write"}).status_code == 400
    assert client.post("/api/music/lyrics", json={"action": "polish", "text": ""}).status_code == 400
    assert client.post("/api/music/synth", json={}).status_code == 400
    assert client.post("/api/music/edit", json={}).status_code == 400
    assert client.post("/api/music/mixdown", json={"tracks": []}).status_code == 400
    assert client.post("/api/music/midi", json={}).status_code == 400


def test_music_lyrics_with_mocked_llm(client, monkeypatch):
    async def fake_lyrics_ai(action, text="", theme="", genre="pop", language="中文", provider_id=None, rhyme_scheme="", extra=""):
        return {"ok": True, "result": "[Verse 1]\n月光洒在老街\n" + (theme or text), "provider_label": "测试模型", "action": action}
    monkeypatch.setattr(me, "lyrics_ai", fake_lyrics_ai)
    r = client.post("/api/music/lyrics", json={"action": "write", "theme": "老街月色"})
    assert r.status_code == 200 and "[Verse 1]" in r.json()["result"]


def test_music_models_download_space_protection(client, monkeypatch):
    # 模拟磁盘空间不足，绝不能触发真实下载
    monkeypatch.setattr(me, "check_download_space", lambda target_root=None: {
        "ok_space": False, "avail_gb": 3.6, "required_gb": 11.4, "total_size_gb": 9.35, "use_symlink": False, "write_root": "/opt/ComfyUI/models"
    })
    r = client.post("/api/music/models/download", json={})
    assert r.status_code == 400
    assert "空间不足" in r.json()["detail"]


def test_ai_song_unready_returns_400(client, monkeypatch):
    async def fake_status():
        return {"runnable": False, "missing_models": ["diffusion_models/acestep/acestep_v1.5_turbo.safetensors"], "disk_avail_gb": 3.6}
    monkeypatch.setattr(me, "ace_engine_status", fake_status)
    r = client.post("/api/music/ai-song", json={"lyrics": "[Verse] 测试歌词", "tags": "pop", "seconds": 20})
    assert r.status_code == 400
    assert "尚未就绪" in r.json()["detail"]


def test_end_to_end_synth_edit_mix_and_midi(client):
    arr = me.make_arrangement("folk")
    arr["sections"] = [
        {"id": "s1", "name": "主歌", "type": "verse", "bars": 2, "tracks": ["guitar", "bass", "drums"], "drums": 0.5, "density": 0.5},
    ]
    arr["melody"] = me.generate_melody(arr)
    from app import common
    from app.routers import music as mr
    r = client.post("/api/music/synth", json={"name": "pytest_派发测试", "arrangement": arr, "format": "wav"})
    assert r.status_code == 200 and r.json().get("task_id")
    tid = common.create_task(None, "music_synth", {"kind": "music_synth", "name": "pytest_测试民谣"})
    asyncio.run(mr._job_synth(tid, "pytest_测试民谣", arr, "wav"))
    res = _poll_task(client, tid)
    assert res["status"] == "done", res.get("error")
    asset = res["audio"]
    assert asset and asset["kind"] == "AUD" and asset["url"].startswith("/media/")
    assert asset["duration"] > 2.0
    # 音频文件可以真实下载读取
    ar = client.get(asset["url"])
    assert ar.status_code == 200 and len(ar.content) > 10000

    # MIDI 导出与下载
    rm = client.post("/api/music/midi", json={"arrangement": arr})
    assert rm.status_code == 200 and rm.json()["bytes"] > 100
    mresp = client.get(rm.json()["url"])
    assert mresp.status_code == 200 and mresp.content[:4] == b"MThd"

    # 后期裁剪 1 秒 + EQ + 混响 + 导出
    edits_body = {"trim": {"start": 0, "end": 1.5}, "eq": {"low": 2, "mid": -1, "high": 1}, "reverb": {"amount": 0.15, "room": 0.4}, "normalize": True}
    re = client.post("/api/music/edit", json={"asset_id": asset["id"], "name": "pytest_后期片段", "format": "wav", "edits": edits_body})
    assert re.status_code == 200 and re.json().get("task_id")
    from app import db
    from app import config as cfg
    import os
    full_row = db.one("SELECT name,path FROM assets WHERE id=?", (asset["id"],))
    full_p = os.path.join(cfg.ASSET_DIR, full_row["path"])
    tid2 = common.create_task(None, "music_edit", {"kind": "music_edit", "name": "pytest_后期片段"})
    asyncio.run(mr._job_edit(tid2, full_p, full_row["name"], asset["id"], "pytest_后期片段", edits_body, "wav"))
    er = _poll_task(client, tid2)
    assert er["status"] == "done", er.get("error")
    edited = er["audio"]
    assert edited["id"] != asset["id"]
    assert abs(edited["duration"] - 1.5) < 0.05

    # 多轨混音（原曲 + 裁剪片段叠加）
    mtracks = [{"asset_id": asset["id"], "offset": 0, "gain_db": -3}, {"asset_id": edited["id"], "offset": 1.0, "gain_db": -6}]
    master_b = {"reverb": 0.1, "fade_in": 0.1, "fade_out": 0.3, "normalize": True}
    rx = client.post("/api/music/mixdown", json={"name": "pytest_混音", "mode": "overlay", "format": "wav", "tracks": mtracks, "master": master_b})
    assert rx.status_code == 200 and rx.json().get("task_id")
    resolved = [{"path": os.path.join(cfg.ASSET_DIR, db.one("SELECT path FROM assets WHERE id=?", (t["asset_id"],))["path"]), **t} for t in mtracks]
    tid3 = common.create_task(None, "music_mixdown", {"kind": "music_mixdown", "name": "pytest_混音"})
    asyncio.run(mr._job_mix(tid3, "pytest_混音", "overlay", 1.2, master_b, resolved, "wav"))
    xr = _poll_task(client, tid3)
    assert xr["status"] == "done", xr.get("error")

    # 曲目库应能查到这些 AUD 资产（source 标签正确）
    rt = client.get("/api/music/tracks")
    assert rt.status_code == 200
    names = [i["name"] for i in rt.json()["items"]]
    assert any("pytest_测试民谣" in n for n in names)

    # 草稿自动保存与恢复
    sv = client.post("/api/music/draft", json={"draft": {"lyrics": "测试歌词草稿", "genre": "folk"}})
    assert sv.status_code == 200
    gd = client.get("/api/music/draft")
    assert gd.status_code == 200 and gd.json()["draft"]["genre"] == "folk"


def test_guzheng_odd_period_and_all_keys_render():
    """回归：古筝奇数周期缓冲长度越界修复 + 国风曲风在 12 个调主音下全部可渲染与导出 MIDI。"""
    from app import music_engine as me
    # 全音域拨弦（覆盖奇偶 period）
    for midi in range(40, 92):
        wav = me.synth_note_cached("guzheng", midi, 0.8, 0.8)
        assert wav is not None and len(wav) > 0
    keys = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
    for k in keys:
        arr = me.make_arrangement("guofeng", key=k)
        # 截取前两段快速验证整链不越界
        keep = arr["sections"][:2]
        sids = {s["id"] for s in keep}
        arr["sections"] = keep
        arr["melody"] = [m for m in arr.get("melody", []) if m.get("sec") in sids]
        audio = me.render_arrangement(arr, sr=16000)
        assert audio.shape[0] > 1000
        mb = me.build_midi_bytes(arr)
        assert mb[:4] == b"MThd" and len(mb) > 100
