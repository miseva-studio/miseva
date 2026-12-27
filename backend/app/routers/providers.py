"""模型服务商与密钥管理路由。"""
import asyncio, ipaddress, json, re, socket, time
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException, Request

from .. import config as cfg, db, llm, video_ai

router = APIRouter()


def _url_host(u):
    try:
        p = urlparse((u or "").strip())
        scheme = (p.scheme or "").lower()
        host = (p.hostname or "").lower()
        port = p.port or (443 if scheme == "https" else 80)
        return scheme, host, port
    except Exception:
        return "", "", 0


def _host_is_private(host):
    """目标主机是否为本机 / 内网 / 保留地址（含域名解析结果）。解析失败时按不可信处理。"""
    h = (host or "").strip().lower().strip("[]")
    if not h:
        return True
    if h == "localhost" or h.endswith(".localhost") or h.endswith(".local"):
        return True
    try:
        ips = [ipaddress.ip_address(h)]
    except Exception:
        try:
            ips = [ipaddress.ip_address(x[4][0]) for x in socket.getaddrinfo(h, None)]
        except Exception:
            return True
    for ip in ips:
        try:
            if (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved
                    or ip.is_multicast or ip.is_unspecified):
                return True
        except Exception:
            return True
    return False


def _ensure_local_providers():
    try:
        def upsert(name, models, thinking):
            rows = db.query("SELECT * FROM providers")
            exist = None
            for r in rows:
                if r.get("name") == name:
                    exist = r
                    break
            if not exist:
                for r in rows:
                    bu = r.get("base_url") or ""
                    rm = db.jload(r.get("models"), [])
                    if (":%d" % cfg.LOCAL_AI_PORT) in bu and any(m in rm for m in models):
                        exist = r
                        break
            ekey = db.enc_secret("local")
            if exist:
                db.execute("UPDATE providers SET base_url=?, models=?, api_key=?, thinking=?, enabled=1, test_ok='ok' WHERE id=?",
                           (cfg.LOCAL_AI_URL, json.dumps(models, ensure_ascii=False), ekey, thinking, exist["id"]))
            else:
                db.execute("INSERT INTO providers(id,name,kind,base_url,api_key,models,enabled,created_at,thinking,test_ok,test_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                           (db.uid(), name, "llm", cfg.LOCAL_AI_URL, ekey, json.dumps(models, ensure_ascii=False), 1, db.now(), thinking, "ok", db.now()))
        upsert("本机写作 · Qwen3-4B", ["qwen3-4b"], "off")
        upsert("本机识图 · Qwen3-VL-4B", ["qwen3-vl-4b"], "")
        upsert("Qwen4 写作脑（本机受管）", ["qwen4-local"], "")
    except Exception:
        pass




@router.get("/api/providers")
def list_providers():
    _ensure_local_providers()
    rows = db.query("SELECT * FROM providers ORDER BY created_at")
    for r in rows:
        r["models"] = db.jload(r.get("models"), [])
        r["api_key"] = db.mask_key(db.dec_secret(r.get("api_key"))) if r.get("api_key") else ""
    return rows


@router.post("/api/providers")
async def upsert_provider(req: Request):
    b = await req.json()
    pid = b.get("id") or db.uid()
    old = db.one("SELECT * FROM providers WHERE id=?", (pid,))
    api_key = b.get("api_key") or ""
    if old and ("***" in api_key or api_key == ""):
        api_key = old["api_key"]
    api_key = db.enc_secret(api_key)
    models = b.get("models") or []
    if isinstance(models, str):
        models = [m.strip() for m in re.split(r"[,\n]", models) if m.strip()]
    db.execute(
        "INSERT INTO providers(id,name,kind,base_url,api_key,models,enabled,created_at,thinking) VALUES(?,?,?,?,?,?,?,?,?) "
        "ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,base_url=excluded.base_url,"
        "api_key=excluded.api_key,models=excluded.models,enabled=excluded.enabled,thinking=excluded.thinking",
        (pid, b.get("name", ""), b.get("kind", "llm"), b.get("base_url", ""), api_key,
         json.dumps(models, ensure_ascii=False), int(b.get("enabled", 1)), old["created_at"] if old else db.now(),
         b.get("thinking", (old["thinking"] if old else "")) or ""),
    )
    return {"id": pid}


@router.delete("/api/providers/{pid}")
def delete_provider(pid: str):
    db.execute("DELETE FROM providers WHERE id=?", (pid,))
    return {"ok": True}


@router.post("/api/providers/{pid}/chat-test")
async def provider_chat_test(pid: str):
    p = llm.get_provider(pid)
    if not p:
        raise HTTPException(404, "not found")
    if (p.get("kind") or "llm") != "llm":
        return {"ok": False, "detail": "非对话接口不支持对话测试，请使用「检测密钥」"}
    model = (p.get("models") or [""])[0]
    if not model:
        return {"ok": False, "detail": "未填写模型名"}
    t0 = time.time()
    try:
        _mt = 256 if "qwen4" in model.lower() else 16
        text = await llm.chat_once(p, model, [{"role": "user", "content": "只回复两个字：正常"}], temperature=0, max_tokens=_mt)
        db.execute("UPDATE providers SET test_ok=?, test_at=? WHERE id=?", ("ok", db.now(), pid))
        return {"ok": True, "latency_ms": int((time.time() - t0) * 1000), "reply": (text or "").strip()[:60], "model": model}
    except Exception as e:
        db.execute("UPDATE providers SET test_ok=?, test_at=? WHERE id=?", ("fail", db.now(), pid))
        return {"ok": False, "detail": str(e)[:200]}


@router.post("/api/providers/fetch-models")
async def fetch_models(req: Request):
    b = await req.json()
    req_base = (b.get("base_url") or "").strip().rstrip("/")
    old = llm.get_provider(b["id"]) if b.get("id") else None
    if old:
        # 传了已有服务商 id：强制从数据库读取已保存的 base_url 与密钥，禁止把真实密钥发往调用者指定的陌生地址
        saved_base = (old.get("base_url") or "").strip().rstrip("/")
        if not saved_base:
            raise HTTPException(400, "该服务商尚未保存接口地址，请先填写并保存后再拉取模型")
        if req_base:
            _rs, rh, _rp = _url_host(req_base)
            _ss, sh, _sp = _url_host(saved_base)
            if not rh or rh != sh:
                raise HTTPException(400, "目标地址与服务商已保存地址不一致，请重新填写 API Key 后再拉取模型")
        base = saved_base
    else:
        base = req_base
    if not base:
        raise HTTPException(400, "请先填写接口地址")
    scheme, host, port = _url_host(base)
    if scheme not in ("http", "https") or not host:
        raise HTTPException(400, "接口地址格式不正确（仅支持 http / https）")
    saved_scheme, saved_host, _sp = _url_host((old or {}).get("base_url") or "")
    same_saved_host = bool(old and saved_host and host == saved_host)
    # 复用已保存密钥：仅在已保存地址上复用（且不允许从 https 降级到 http）
    key_reusable = bool(same_saved_host and not (saved_scheme == "https" and scheme != "https"))
    key = (b.get("api_key") or "").strip()
    if not key and old:
        if not key_reusable:
            raise HTTPException(400, "目标地址与服务商已保存地址不一致，请重新填写 API Key 后再拉取模型")
        key = old.get("api_key") or ""
    internal = await asyncio.to_thread(_host_is_private, host)
    local_ok = bool(port == cfg.LOCAL_AI_PORT and host in ("127.0.0.1", "localhost", "::1"))
    if internal and not (same_saved_host or local_ok):
        raise HTTPException(400, "出于安全考虑，不允许访问内网 / 本机地址（已配置的服务商除外）")
    if not internal and scheme != "https":
        raise HTTPException(400, "公网接口地址仅允许使用 https")
    if base.endswith("/chat/completions"):
        base = base[: -len("/chat/completions")]
    # Anthropic / Gemini 原生协议：走各自的模型列表接口
    try:
        _style = llm.api_style({"base_url": base}, "")
    except Exception:
        _style = "openai"
    if _style in ("anthropic", "gemini"):
        try:
            ids = await llm.list_remote_models(base, key)
            return {"ok": True, "models": ids[:200]}
        except Exception as e:
            return {"ok": False, "detail": str(e)[:200]}
    url = base if base.endswith("/models") else (base + "/models" if re.search(r"/v\d+[a-z0-9]*$", base) or base.endswith("/api/paas/v4") else base + "/v1/models")
    try:
        async with httpx.AsyncClient(timeout=25, follow_redirects=False) as client:
            r = await client.get(url, headers={"Authorization": f"Bearer {key}"})
            if r.status_code >= 400:
                return {"ok": False, "detail": f"HTTP {r.status_code}: {r.text[:160]}"}
            data = r.json()
            ids = [m.get("id") for m in (data.get("data") or []) if isinstance(m, dict) and m.get("id")]
            return {"ok": True, "models": ids[:200]}
    except Exception as e:
        return {"ok": False, "detail": str(e)[:200]}


@router.post("/api/providers/{pid}/test")
async def test_provider(pid: str):
    p = llm.get_provider(pid)
    if not p:
        raise HTTPException(404, "not found")
    try:
        kind = p.get("kind") or "llm"
        if kind in ("video", "audio") or video_ai.detect_style(p, (p.get("models") or [""])[0]) != "unknown":
            ok, status, detail = await video_ai.test_provider(p)
            db.execute("UPDATE providers SET test_ok=?, test_at=? WHERE id=?", ("ok" if ok else "fail", db.now(), pid))
            return {"ok": ok, "status": status, "detail": detail}
        status, text = await llm.test_provider(p)
        ok = 200 <= status < 400
        db.execute("UPDATE providers SET test_ok=?, test_at=? WHERE id=?", ("ok" if ok else "fail", db.now(), pid))
        return {"ok": ok, "status": status, "detail": text}
    except Exception as e:
        db.execute("UPDATE providers SET test_ok=?, test_at=? WHERE id=?", ("fail", db.now(), pid))
        return {"ok": False, "detail": str(e)}


