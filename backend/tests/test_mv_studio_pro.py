
import asyncio
import json
import os
import subprocess

import pytest


def _mk_tone(path, dur=36):
    # 三段不同能量的正弦组合：0-12s 弱，12-26s 强，26-36s 中弱
    expr = "0.12*sin(2*PI*220*t) + 0.08*sin(2*PI*330*t)"
    cmd = [
        "/usr/bin/ffmpeg", "-y", "-v", "error", "-f", "lavfi",
        "-i", "aevalsrc='" + expr + "':s=44100:d=" + str(dur),
        "-ac", "2", "-c:a", "pcm_s16le", path,
    ]
    # 分段拼接制造明显能量差，方便验证智能卡点
    subprocess.run(["/usr/bin/ffmpeg", "-y", "-v", "error",
                    "-f", "lavfi", "-i", "sine=f=220:d=12:r=44100",
                    "-f", "lavfi", "-i", "sine=f=440:d=14:r=44100",
                    "-f", "lavfi", "-i", "sine=f=330:d=10:r=44100",
                    "-filter_complex", "[0:a]volume=0.15[a0];[1:a]volume=0.75[a1];[2:a]volume=0.2[a2];[a0][a1][a2]concat=n=3:v=0:a=1[out]",
                    "-map", "[out]", "-c:a", "pcm_s16le", path], check=True, capture_output=True)


def _register_asset(aid, kind, path):
    from app import db
    rel = os.path.relpath(path, db.DATA_DIR) if str(path).startswith(str(db.DATA_DIR)) else None
    from app.config import ASSET_DIR
    rel = os.path.relpath(path, ASSET_DIR)
    db.execute("INSERT INTO assets(id,project_id,kind,name,path,prompt,meta,created_at) VALUES(?,?,?,?,?,?,?,?)",
               (aid, None, kind, "测试歌曲.mp3", rel, "", "{}", db.now()))
    return "/media/" + rel


def test_01_waveform_and_smart_segments(client):
    from app.config import ASSET_DIR
    from app import mv_studio
    os.makedirs(os.path.join(ASSET_DIR, "test_audio"), exist_ok=True)
    wav = os.path.join(ASSET_DIR, "test_audio", "song_a.wav")
    _mk_tone(wav, 36)
    _register_asset("aud_test_1", "AUD", wav)

    auds = mv_studio.list_audio_assets()
    assert any(a["id"] == "aud_test_1" for a in auds), "大写 AUD 音频必须能被 MV 曲库查到"

    wf = mv_studio.waveform_data("aud_test_1")
    assert wf["ok"] and len(wf["peaks"]) == 800
    assert 34.5 < wf["duration"] < 37.5

    r_smart = mv_studio.analyze_music("aud_test_1", target_len=9, mode="smart")
    assert r_smart["ok"] and r_smart["count"] >= 2
    segs = r_smart["segments"]
    assert abs(segs[0]["start"] - 0.0) < 0.05
    for i in range(len(segs) - 1):
        assert segs[i]["end"] <= segs[i + 1]["start"] + 0.05
        assert segs[i + 1]["start"] - segs[i]["start"] >= 2.5
    # 第一段（低能量）角色/能量应低于副歌段能量
    assert segs[0]["energy"] < max(s["energy"] for s in segs)

    r_even = mv_studio.analyze_music("aud_test_1", target_len=12, mode="even")
    assert r_even["count"] == 3


def test_02_api_contract_and_create(client, monkeypatch):
    from app.config import ASSET_DIR
    from app import mv_studio, db
    # 权限测试口径：空 JSON 必须 400
    assert client.post("/api/mv/analyze", json={}).status_code == 400
    assert client.post("/api/mv/projects", json={}).status_code == 400
    assert client.post("/api/mv/prompt", json={}).status_code == 400

    r = client.post("/api/mv/projects", json={
        "project_id": "", "asset_id": "aud_test_1", "name": "测试 MV",
        "concept": "雨夜霓虹都市独行", "style": "赛博电影冷色调", "target_len": 9, "mode": "smart",
        "ratio": "16:9", "out_mode": "first_frame", "lyrics": "夜色淹没街道\n灯光照亮孤单",
    }).json()
    assert r["ok"] and r["count"] >= 2
    pid, sid = r["project_id"], r["script_id"]

    st = client.get("/api/mv/projects/" + pid).json()
    assert st["ok"] and st["exists"] and st["count"] == r["count"]
    assert st["workflowId"] == "cinecore-v24"
    assert st["audio_url"].startswith("/media/")
    assert st["shots"][0]["role"]
    assert st["shots"][0]["params"]["workflowId"] == "cinecore-v24"

    # 单段编辑持久化
    sh0 = st["shots"][0]
    r_up = client.post("/api/mv/shot/update", json={"shot_id": sh0["id"], "start": 0.0, "end": 10.5, "zh": "雨夜街头独行", "prompt": "cinematic rain street, neon reflections, slow dolly in"}).json()
    assert r_up["ok"]
    st2 = client.get("/api/mv/projects/" + pid).json()
    assert abs(st2["shots"][0]["end"] - 10.5) < 0.01
    assert st2["shots"][0]["zh"] == "雨夜街头独行"

    # mock LLM 测结构化分镜解析与落库
    async def fake_chat(system, user, max_tokens=6000, temperature=0.7):
        n = st2["count"]
        return json.dumps({
            "bible": "冷蓝霓虹雨夜，黑衣短发女主在城市街头追寻光点",
            "segments": [
                {"idx": i + 1, "role": "副歌" if i % 2 else "主歌", "mood": "孤独", "zh": "画面构想%d" % (i + 1), "prompt": "A cinematic shot %d of a lone woman in neon rain, slow push in, anamorphic lens flare, moody blue tones" % (i + 1)}
                for i in range(n)
            ],
        }, ensure_ascii=False)
    monkeypatch.setattr(mv_studio, "_chat", fake_chat)
    pr = client.post("/api/mv/prompt", json={"project_id": pid}).json()
    assert pr["ok"] and pr["updated"] == st2["count"]
    st3 = client.get("/api/mv/projects/" + pid).json()
    assert st3["bible"].startswith("冷蓝霓虹雨夜")
    assert st3["shots"][0]["prompt"].startswith("A cinematic shot 1")
    assert st3["shots"][0]["zh"] == "画面构想1"
    # 确认没新建表且原 shots 表结构没变
    cols = [(row["name"] if isinstance(row, dict) else row[1]) for row in db.query("PRAGMA table_info(shots)") or []]
    assert "prompt" in cols and "params" in cols and "slots" in cols



def test_03_precise_mix_render(client):
    from app.config import ASSET_DIR
    from app import mv_studio, db

    st = client.get("/api/mv/projects", json={}) if False else None
    # 找到测试 MV 项目
    rows = db.query("SELECT id FROM projects ORDER BY created_at DESC LIMIT 5")
    pid = None
    for row in rows:
        meta = db.get_setting("mv_" + row["id"])
        if meta and meta.get("title") == "测试 MV":
            pid = row["id"]
            break
    assert pid
    mvst = client.get("/api/mv/projects/" + pid).json()
    shots = mvst["shots"][:2]
    assert len(shots) == 2

    # 造两段 3 秒的测试视频（小于音乐段落时长，验证 -stream_loop 循环补齐 + 小数秒精确裁切）
    fps = []
    for idx, (col, fmt) in enumerate([("red", "16:9"), ("green", "9:16")]):
        vp = os.path.join(ASSET_DIR, "test_audio", "clip_%d.mp4" % idx)
        subprocess.run([
            "/usr/bin/ffmpeg", "-y", "-v", "error", "-f", "lavfi",
            "-i", "testsrc2=s=640x360:d=3:r=24", "-f", "lavfi", "-i", "sine=f=%d:d=3" % (440 + idx * 200),
            "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", vp,
        ], check=True, capture_output=True)
        tid = "take_test_%d" % idx
        db.execute("INSERT INTO shot_takes(id,shot_id,project_id,number,asset_id,file,url,status,chosen,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                   (tid, shots[idx]["id"], pid, 1, "", vp, "/media/" + os.path.relpath(vp, ASSET_DIR), "done", 1, db.now(), db.now()))

    # 精确指定时间窗 [1.234, 8.789] 和 [10.000, 15.678]（总长 7.555 + 5.678 = 13.233 秒）
    s0, s1 = shots[0], shots[1]
    client.post("/api/mv/shot/update", json={"shot_id": s0["id"], "start": 1.234, "end": 8.789})
    client.post("/api/mv/shot/update", json={"shot_id": s1["id"], "start": 10.0, "end": 15.678})

    res = mv_studio.render_mv_sync(pid, {"shot_ids": [s0["id"], s1["id"]], "ratio": "16:9", "allow_partial": False})
    assert res["url"].startswith("/media/") and res["count"] == 2
    assert abs(res["duration"] - 13.233) < 0.25, "混音成片总时长应精确对齐 (13.233s)，实际 %s" % res["duration"]
    out_fp = os.path.join(ASSET_DIR, res["path"])
    assert os.path.isfile(out_fp)
    pr = subprocess.run(["/usr/bin/ffprobe", "-v", "error", "-show_streams", "-of", "json", out_fp], capture_output=True, text=True)
    streams = json.loads(pr.stdout)["streams"]
    kinds = {s["codec_type"]: s for s in streams}
    assert kinds["video"]["codec_name"] == "h264" and kinds["video"]["width"] == 1280
    assert kinds["audio"]["codec_name"] == "aac"
    # 成片已登记进素材库
    assert db.one("SELECT id FROM assets WHERE id=?", (res["asset_id"],))
    st_after = client.get("/api/mv/projects/" + pid).json()
    assert st_after["last_render"]["url"] == res["url"]
