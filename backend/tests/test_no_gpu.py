"""无卡模式（AutoDL 未挂载 GPU）：状态接口打 no_gpu 标记，本机 Whisper / local-ai 等 GPU 能力不可用且不启动。"""


def test_system_status_no_gpu_flag(client, monkeypatch):
    from app import config as cfg
    monkeypatch.setattr(cfg, "gpu_available", lambda: False)
    r = client.get("/api/system/status")
    assert r.status_code == 200
    assert r.json().get("no_gpu") is True
    monkeypatch.setattr(cfg, "gpu_available", lambda: True)
    assert client.get("/api/system/status").json().get("no_gpu") is False


def test_local_asr_disabled_without_gpu(client, monkeypatch, tmp_path):
    from app import config as cfg, local_asr
    (tmp_path / "medium.pt").write_bytes(b"x" * 16)
    monkeypatch.setenv("MISEVA_WHISPER_DIR", str(tmp_path))
    monkeypatch.setattr(cfg, "gpu_available", lambda: False)
    st = local_asr.status()
    assert st["gpu"] is False and st["available"] is False
    r = client.get("/api/asr/status")
    assert r.status_code == 200
    j = r.json()
    assert j["local"]["available"] is False and j["engine"] != "local"
    r2 = client.post("/api/asr/engine", json={"engine": "local", "local_model": "medium"})
    assert r2.status_code == 400
    try:
        local_asr.transcribe("/tmp/whatever.wav", "medium")
        raised = False
    except RuntimeError as e:
        raised = "无卡" in str(e)
    assert raised
