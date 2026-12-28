import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { toast, uiConfirm } from '../ui.js'

/* 设置 · 手机连接：生成配对二维码 / 短码（300 秒一次性）、查看并管理已连接设备 */
const ROLES = [
  ['owner', '机主', '全部权限；系统重启 / 恢复备份等高危操作需二次确认'],
  ['operator', '操作员', '可对话、改剧本、提交生成、审片；不能改设置 / 服务商 / 运维'],
  ['viewer', '查看者', '仅浏览与审片批注、星标，不能提交生成或修改内容'],
]
const ROLE_LABEL = { owner: '机主', operator: '操作员', viewer: '查看者', web: '桌面网页' }
const PLATFORM_LABEL = { android: 'Android', ios: 'iOS', web: '网页' }

const fmtTime = (sec) => {
  const n = Number(sec) || 0
  if (!n) return '—'
  try { return new Date(n * 1000).toLocaleString() } catch (e) { return '—' }
}
const fmtBytes = (b) => {
  const n = Number(b) || 0
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB'
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB'
  if (n >= 1024) return Math.round(n / 1024) + ' KB'
  return n + ' B'
}
const makeQrSvg = (text) => {
  if (!text) return ''
  try {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    return qr.createSvgTag({ cellSize: 5, margin: 1, scalable: true })
  } catch (e) {
    return ''
  }
}

export default function MobilePairPanel() {
  const [key, setKey] = useState('')
  const [mode, setMode] = useState('')
  const [instName, setInstName] = useState('觅映')
  const [apps, setApps] = useState([])
  const [needLogin, setNeedLogin] = useState(false)
  const [loginPwd, setLoginPwd] = useState('')
  const [devices, setDevices] = useState([])
  const [role, setRole] = useState('operator')
  const [codeInfo, setCodeInfo] = useState(null)
  const [remain, setRemain] = useState(0)
  const [paired, setPaired] = useState(false)
  const [pairedName, setPairedName] = useState('')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(null)
  const keyRef = useRef('')
  keyRef.current = key

  const rawFetch = useCallback(async (url, opts = {}) => {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) }
    if (keyRef.current) headers['X-Miseva-Admin-Key'] = keyRef.current
    try {
      const tk = localStorage.getItem('miseva_auth_token')
      if (tk) headers['Authorization'] = 'Bearer ' + tk
    } catch (e) {}
    const r = await fetch(url, { cache: 'no-store', ...opts, headers })
    let data = null
    try { data = await r.json() } catch (e) { data = null }
    if (!r.ok) {
      const msg = (data && data.detail) || r.statusText || ('HTTP ' + r.status)
      const e = new Error(msg)
      e.status = r.status
      throw e
    }
    return data
  }, [])

  const loadDevices = useCallback(async () => {
    try {
      const d = await rawFetch('/api/auth/devices')
      setDevices((d && d.items) || [])
      if (d && d.auth_mode) setMode(d.auth_mode)
      if (d && d.instance_name) setInstName(d.instance_name)
      setErr('')
    } catch (e) {
      setErr(e.message || String(e))
    }
  }, [rawFetch])

  const boot = useCallback(async () => {
    try {
      const k = await rawFetch('/api/auth/desktop-key')
      setKey(k.key || '')
      setMode(k.auth_mode || '')
      setInstName(k.instance_name || '觅映')
      setApps(Array.isArray(k.apps) ? k.apps : [])
      setNeedLogin(false)
      setTimeout(() => { loadDevices() }, 0)
    } catch (e) {
      if (e.status === 401 || e.status === 403) setNeedLogin(true)
      else setErr(e.message || String(e))
    }
  }, [rawFetch, loadDevices])

  useEffect(() => { boot() }, [boot])

  // 倒计时
  useEffect(() => {
    if (!codeInfo || paired) return undefined
    const tick = () => {
      const left = Math.max(0, Math.ceil((codeInfo.expiresAt - Date.now()) / 1000))
      setRemain(left)
    }
    tick()
    const t = setInterval(tick, 500)
    return () => clearInterval(t)
  }, [codeInfo, paired])

  // 每 2 秒轮询配对状态
  useEffect(() => {
    if (!codeInfo || paired) return undefined
    if (remain <= 0) return undefined
    const t = setInterval(async () => {
      try {
        const r = await rawFetch('/api/auth/pair-status', { method: 'POST', body: JSON.stringify({ pair_code: codeInfo.pair_code }) })
        if (r && r.paired) {
          setPaired(true)
          setPairedName(r.device_name || '新设备')
          loadDevices()
        }
      } catch (e) {}
    }, 2000)
    return () => clearInterval(t)
  }, [codeInfo, paired, remain, rawFetch, loadDevices])

  const generate = async () => {
    if (busy) return
    setBusy('gen')
    setPaired(false)
    setPairedName('')
    try {
      const j = await rawFetch('/api/auth/pair-code', { method: 'POST', body: JSON.stringify({ role }) })
      const origin = window.location.origin
      const uri = `miseva://pair?u=${encodeURIComponent(origin)}&c=${encodeURIComponent(j.pair_code)}&n=${encodeURIComponent(j.instance_name || instName || '觅映')}`
      setCodeInfo({ ...j, uri, expiresAt: Date.now() + (Number(j.expires_in) || 300) * 1000 })
      setRemain(Number(j.expires_in) || 300)
      setErr('')
    } catch (e) {
      toast('生成配对码失败：' + (e.message || e))
    } finally {
      setBusy('')
    }
  }

  const qrSvg = useMemo(() => makeQrSvg(codeInfo ? codeInfo.uri : ''), [codeInfo])
  const dlUrl = (a) => (typeof window !== 'undefined' ? window.location.origin : '') + (a && a.url ? a.url : '')
  const dlQrSvg = useMemo(() => (apps.length ? makeQrSvg(dlUrl(apps[0])) : ''), [apps])

  const revoke = async (d) => {
    if (busy) return
    const ok = await uiConfirm(`解除与「${d.name || '未命名设备'}」的绑定？\n解绑后该手机将立即退出，需要重新扫码才能使用。`, '解除绑定')
    if (!ok) return
    setBusy('revoke')
    try {
      await rawFetch(`/api/auth/devices/${encodeURIComponent(d.id)}/revoke`, { method: 'POST', body: '{}' })
      toast('已解除绑定')
      loadDevices()
    } catch (e) {
      toast('解绑失败：' + (e.message || e))
    } finally {
      setBusy('')
    }
  }

  const saveEdit = async () => {
    if (!editing || busy) return
    setBusy('patch')
    try {
      await rawFetch(`/api/auth/devices/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editing.name, role: editing.role }),
      })
      toast('已保存')
      setEditing(null)
      loadDevices()
    } catch (e) {
      toast('保存失败：' + (e.message || e))
    } finally {
      setBusy('')
    }
  }

  const loginWeb = async () => {
    if (!loginPwd.trim() || busy) return
    setBusy('login')
    try {
      const r = await fetch('/api/auth/login-web', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPwd.trim() }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.detail || ('HTTP ' + r.status))
      localStorage.setItem('miseva_auth_token', j.device_token || '')
      setLoginPwd('')
      toast('已登录桌面管理令牌')
      boot()
    } catch (e) {
      toast('登录失败：' + (e.message || e))
    } finally {
      setBusy('')
    }
  }

  const active = devices.filter(d => !d.revoked_at)
  const revoked = devices.filter(d => d.revoked_at)
  const expired = !!codeInfo && remain <= 0 && !paired
  const progress = codeInfo ? Math.max(0, Math.min(100, (remain / (Number(codeInfo.expires_in) || 300)) * 100)) : 0
  const shortFmt = codeInfo ? String(codeInfo.short_code || '').replace(/(.{4})/g, '$1 ').trim() : ''

  return (
    <div className="mp-wrap">
      <style>{`
        .mp-wrap{display:flex;flex-direction:column;gap:14px;color:#e8eefc}
        .mp-card{background:rgba(22,28,40,.86);border:1px solid rgba(110,160,255,.16);border-radius:14px;padding:16px}
        .mp-card h3{margin:0 0 6px;font-size:15px;color:#eaf2ff}
        .mp-hint{font-size:12px;color:#8fa3c8;line-height:1.6}
        .mp-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
        .mp-chip{display:inline-flex;align-items:center;gap:6px;padding:2px 10px;border-radius:999px;font-size:12px;border:1px solid rgba(110,160,255,.25);background:rgba(40,70,130,.25);color:#bfe0ff}
        .mp-chip.ok{border-color:rgba(60,220,170,.35);background:rgba(30,110,90,.25);color:#9af5d6}
        .mp-chip.warn{border-color:rgba(255,190,80,.35);background:rgba(120,80,20,.25);color:#ffd699}
        .mp-roles{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
        .mp-role{cursor:pointer;padding:8px 12px;border-radius:10px;border:1px solid rgba(110,160,255,.2);background:rgba(20,28,44,.8);color:#c7d6f2;font-size:13px}
        .mp-role.on{border-color:#4aa8ff;background:rgba(40,100,190,.35);color:#fff}
        .mp-role small{display:block;font-size:11px;color:#8fa3c8;margin-top:2px;max-width:220px;white-space:normal}
        .mp-btn{cursor:pointer;border:none;border-radius:10px;padding:9px 16px;font-size:13px;background:#2f6bff;color:#fff;transition:.15s}
        .mp-btn:hover{background:#3d78ff}
        .mp-btn:disabled{opacity:.5;cursor:not-allowed}
        .mp-btn.ghost{background:rgba(255,255,255,.06);color:#cfe0ff;border:1px solid rgba(110,160,255,.25)}
        .mp-btn.danger{background:rgba(210,60,70,.25);color:#ffb3ba;border:1px solid rgba(255,90,100,.35)}
        .mp-btn.sm{padding:5px 10px;font-size:12px;border-radius:8px}
        .mp-pair{display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start;margin-top:12px}
        .mp-qr{width:212px;height:212px;background:#fff;border-radius:12px;padding:8px;box-sizing:border-box;display:flex;align-items:center;justify-content:center}
        .mp-qr svg{width:100%;height:100%;display:block}
        .mp-qr.off{opacity:.18;filter:grayscale(1)}
        .mp-qr-meta{flex:1;min-width:220px;display:flex;flex-direction:column;gap:10px}
        .mp-short{font-family:ui-monospace,Consolas,monospace;font-size:28px;letter-spacing:4px;color:#9ff0ff;font-weight:700}
        .mp-bar{height:6px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden}
        .mp-bar i{display:block;height:100%;background:linear-gradient(90deg,#2f6bff,#7ee0ff);transition:width .5s linear}
        .mp-list{display:flex;flex-direction:column;gap:8px;margin-top:10px}
        .mp-dev{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:rgba(14,20,32,.7);border:1px solid rgba(110,160,255,.12)}
        .mp-dev .nm{font-size:13px;color:#eaf2ff;font-weight:600}
        .mp-dev .sub{font-size:11px;color:#8fa3c8}
        .mp-dev .ops{margin-left:auto;display:flex;gap:6px}
        .mp-dev.rev{opacity:.55}
        .mp-input{background:rgba(10,16,28,.85);border:1px solid rgba(110,160,255,.25);border-radius:8px;padding:7px 10px;color:#e8eefc;font-size:13px;min-width:120px}
        .mp-empty{font-size:12px;color:#8fa3c8;padding:8px 0}
      `}</style>

      <div className="mp-card">
        <h3>手机连接</h3>
        <div className="mp-row" style={{ marginBottom: 8 }}>
          <span className="mp-chip">实例：{instName}</span>
          <span className={'mp-chip ' + (mode === 'strict' ? 'warn' : 'ok')}>{mode === 'strict' ? '严格鉴权已开启' : '兼容模式（推荐，不影响现有桌面功能）'}</span>
        </div>
        <div className="mp-hint">
          用觅映 APP 扫描下方二维码即可配对（一次有效，300 秒过期）；无法扫码时在 APP 里输入 8 位短码。
          二维码地址取当前页面公网入口 <code>{typeof window !== 'undefined' ? window.location.origin : ''}</code>，手机数据只走这个地址。
        </div>
        {err ? <div className="mp-hint" style={{ color: '#ff9aa5', marginTop: 8 }}>{err}</div> : null}
        {needLogin ? (
          <div style={{ marginTop: 12 }}>
            <div className="mp-hint" style={{ marginBottom: 6 }}>当前实例已开启严格鉴权，请输入桌面管理口令登录（口令保存在服务器 <code>data/desktop_admin.key</code>）：</div>
            <div className="mp-row">
              <input className="mp-input" type="password" value={loginPwd} onChange={e => setLoginPwd(e.target.value)} placeholder="桌面管理口令" />
              <button className="mp-btn" disabled={!!busy || !loginPwd.trim()} onClick={loginWeb}>登录</button>
            </div>
          </div>
        ) : (
          <>
            <div className="mp-hint" style={{ marginTop: 12 }}>权限角色（库里还没有机主设备时首个配对码强制为机主）：</div>
            <div className="mp-roles">
              {ROLES.map(([v, lb, desc]) => (
                <div key={v} className={'mp-role' + (role === v ? ' on' : '')} onClick={() => setRole(v)}>
                  {lb}<small>{desc}</small>
                </div>
              ))}
            </div>
            <div className="mp-row" style={{ marginTop: 12 }}>
              <button className="mp-btn" disabled={!!busy} onClick={generate}>{codeInfo ? '重新生成配对码' : '生成配对二维码'}</button>
              {paired ? <span className="mp-chip ok">已连接：{pairedName}</span> : null}
            </div>
            {codeInfo ? (
              <div className="mp-pair">
                <div className={'mp-qr' + (expired ? ' off' : '')} dangerouslySetInnerHTML={{ __html: qrSvg }} />
                <div className="mp-qr-meta">
                  {paired ? (
                    <div className="mp-chip ok" style={{ fontSize: 14, padding: '6px 12px' }}>✓ 已连接：{pairedName}</div>
                  ) : expired ? (
                    <div className="mp-chip warn">二维码已过期，请重新生成</div>
                  ) : (
                    <>
                      <div className="mp-hint">手机扫码，或手动输入短码：</div>
                      <div className="mp-short">{shortFmt}</div>
                      <div className="mp-bar"><i style={{ width: progress + '%' }} /></div>
                      <div className="mp-hint">剩余 {remain} 秒 · 一次有效 · 角色：{ROLE_LABEL[codeInfo.role] || codeInfo.role}</div>
                    </>
                  )}
                  <div className="mp-hint" style={{ wordBreak: 'break-all', opacity: .7 }}>{codeInfo.uri}</div>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="mp-card">
        <h3>下载手机 APP（Android）</h3>
        {apps.length === 0 ? (
          <div className="mp-hint">暂无可下载的 APK。将构建好的安装包放到服务器 <code>data/assets/mobile/</code> 目录后刷新本页即可显示下载二维码。</div>
        ) : (
          <div className="mp-pair">
            <div className="mp-qr" dangerouslySetInnerHTML={{ __html: dlQrSvg }} />
            <div className="mp-qr-meta">
              <div className="mp-hint">用手机浏览器 / 微信 / 系统相机扫码即可下载安装（Android）。安装时请允许「未知来源」。iOS 需在 macOS 上构建后提供。</div>
              {apps.map(a => (
                <div key={a.name}>
                  <div className="mp-row" style={{ marginBottom: 4 }}>
                    <span className="mp-short" style={{ fontSize: 15, letterSpacing: 0, wordBreak: 'break-all' }}>{a.name}</span>
                  </div>
                  <div className="mp-hint">{fmtBytes(a.size)} · 构建于 {fmtTime(a.built_at)}</div>
                  <div className="mp-row" style={{ marginTop: 8 }}>
                    <a className="mp-btn" href={dlUrl(a)} target="_blank" rel="noreferrer" download style={{ textDecoration: 'none', display: 'inline-block' }}>下载到本机</a>
                    <button className="mp-btn ghost" onClick={async () => {
                      try { await navigator.clipboard.writeText(dlUrl(a)); toast('下载链接已复制') } catch (e) { toast('复制失败，请手动复制下方链接') }
                    }}>复制下载链接</button>
                  </div>
                  <div className="mp-hint" style={{ wordBreak: 'break-all', opacity: .7, marginTop: 8 }}>{dlUrl(a)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mp-card">
        <h3>已连接的设备</h3>
        <div className="mp-row" style={{ justifyContent: 'space-between' }}>
          <div className="mp-hint">共 {active.length} 台在用{revoked.length ? ` · ${revoked.length} 台已解绑` : ''}</div>
          <button className="mp-btn ghost sm" disabled={!!busy || needLogin} onClick={loadDevices}>刷新</button>
        </div>
        {!active.length && !revoked.length ? <div className="mp-empty">还没有手机连接过。点上方「生成配对二维码」，用觅映 APP 扫码即可。</div> : null}
        <div className="mp-list">
          {active.map(d => (
            <div className="mp-dev" key={d.id}>
              {editing && editing.id === d.id ? (
                <>
                  <input className="mp-input" value={editing.name} onChange={e => setEditing(s => ({ ...s, name: e.target.value }))} placeholder="设备备注" />
                  <select className="mp-input" value={editing.role} onChange={e => setEditing(s => ({ ...s, role: e.target.value }))}>
                    <option value="owner">机主</option>
                    <option value="operator">操作员</option>
                    <option value="viewer">查看者</option>
                  </select>
                  <span className="ops">
                    <button className="mp-btn sm" disabled={!!busy} onClick={saveEdit}>保存</button>
                    <button className="mp-btn ghost sm" onClick={() => setEditing(null)}>取消</button>
                  </span>
                </>
              ) : (
                <>
                  <div>
                    <div className="nm">{d.name || '未命名设备'} {d.is_current ? <span className="mp-chip" style={{ marginLeft: 6 }}>当前</span> : null}</div>
                    <div className="sub">
                      {ROLE_LABEL[d.role] || d.role} · {PLATFORM_LABEL[d.platform] || d.platform || '—'} · 最近活跃 {fmtTime(d.last_seen_at)}
                      {d.last_ip ? ` · ${d.last_ip}` : ''}
                    </div>
                  </div>
                  <span className="ops">
                    <button className="mp-btn ghost sm" onClick={() => setEditing({ id: d.id, name: d.name || '', role: d.role || 'operator' })}>改备注/角色</button>
                    <button className="mp-btn danger sm" disabled={!!busy} onClick={() => revoke(d)}>解除绑定</button>
                  </span>
                </>
              )}
            </div>
          ))}
          {revoked.map(d => (
            <div className="mp-dev rev" key={d.id}>
              <div>
                <div className="nm">{d.name || '未命名设备'}</div>
                <div className="sub">已解绑 · {ROLE_LABEL[d.role] || d.role} · {PLATFORM_LABEL[d.platform] || d.platform || '—'}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <SecurityCard mode={mode} needLogin={needLogin} onChanged={(m) => {
        setMode(m)
        try { window.dispatchEvent(new Event('miseva-auth-mode-changed')) } catch (e) {}
        loadDevices()
      }} />
    </div>
  )
}

/* 安全模式卡片：strict 强制鉴权切换 + 管理员口令设置（仅机主 / 已登录网页管理员） */
function SecurityCard({ mode, needLogin, onChanged }) {
  const [sec, setSec] = useState(null)
  const [busy, setBusy] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [oldPw, setOldPw] = useState('')

  const authFetch = useCallback(async (url, opts = {}) => {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) }
    try {
      const tk = localStorage.getItem('miseva_auth_token')
      if (tk) headers['Authorization'] = 'Bearer ' + tk
    } catch (e) {}
    const r = await fetch(url, { cache: 'no-store', credentials: 'same-origin', ...opts, headers })
    let data = null
    try { data = await r.json() } catch (e) { data = null }
    if (!r.ok) throw new Error((data && data.detail) || r.statusText || ('HTTP ' + r.status))
    return data
  }, [])

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/auth/security', { cache: 'no-store', credentials: 'same-origin' })
      if (r.ok) setSec(await r.json())
    } catch (e) {}
  }, [])
  useEffect(() => { load() }, [load, mode])

  const savePw = async () => {
    if (busy) return
    if (pw.trim().length < 8) { toast('管理员口令至少 8 位'); return }
    if (pw !== pw2) { toast('两次输入的新口令不一致'); return }
    setBusy('pw')
    try {
      await authFetch('/api/auth/security/password', { method: 'POST', body: JSON.stringify({ password: pw.trim(), old_password: oldPw }) })
      toast('管理员口令已保存')
      setPw(''); setPw2(''); setOldPw('')
      await load()
    } catch (e) { toast('保存失败：' + (e.message || e)) } finally { setBusy('') }
  }

  const switchMode = async (target) => {
    if (busy) return
    if (target === 'strict') {
      const ok = await uiConfirm(
        '切换后：所有电脑浏览器首次打开都需要输入管理员口令登录；手机 APP 仍需扫码配对 Token。请确认你记得口令（忘记可在服务器终端运行 python3 scripts/reset_web_password.py 重置）。',
        '确认开启'
      )
      if (!ok) return
    } else {
      const ok = await uiConfirm('切回后：本机同源桌面网页不再需要输入口令（手机 APP 仍校验 Token）。', '切回兼容模式')
      if (!ok) return
    }
    setBusy('mode')
    try {
      const r = await authFetch('/api/auth/security/mode', { method: 'POST', body: JSON.stringify({ mode: target }) })
      if (r && r.device_token) {
        try { localStorage.setItem('miseva_auth_token', r.device_token) } catch (e) {}
      }
      toast(target === 'strict' ? '已开启强制鉴权（当前浏览器已保持登录）' : '已切回兼容模式')
      await load()
      onChanged && onChanged(target)
    } catch (e) { toast('切换失败：' + (e.message || e)) } finally { setBusy('') }
  }

  const curMode = (sec && sec.auth_mode) || mode || 'compat'
  const hasPw = !!(sec && sec.has_password)
  return (
    <div className="mp-card" style={{ marginTop: 14 }}>
      <h3>安全模式</h3>
      <div className="mp-row" style={{ marginBottom: 8 }}>
        <span className={"mp-chip " + (curMode === 'strict' ? 'warn' : 'ok')}>
          {curMode === 'strict' ? '强制鉴权模式（strict）' : '兼容模式（compat）'}
        </span>
        <span className="mp-chip">{hasPw ? '已设置管理员口令' : '尚未设置管理员口令'}</span>
      </div>
      <div className="mp-hint">
        {curMode === 'strict'
          ? 'strict：所有 /api 接口要求有效 Token；浏览器通过管理员口令登录后，后端会签发 HttpOnly 会话 Cookie（同源图片/视频/SSE 自动携带）。推荐对外分享镜像前开启。'
          : 'compat：本机同源桌面网页免登录；手机 APP 仍强制 Token 校验。首次开启 strict 前请先设置管理员口令（≥ 8 位）。'}
      </div>
      {needLogin ? <div className="mp-hint" style={{ marginTop: 8 }}>请先在上方登录后再修改安全设置。</div> : null}
      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="mp-row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {hasPw ? <input className="mp-input" type="password" value={oldPw} onChange={e => setOldPw(e.target.value)} placeholder="原管理员口令" /> : null}
          <input className="mp-input" type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder="新管理员口令（≥8 位）" />
          <input className="mp-input" type="password" value={pw2} onChange={e => setPw2(e.target.value)} placeholder="再次输入新口令" />
          <button className="mp-btn" disabled={!!busy || needLogin} onClick={savePw}>{busy === 'pw' ? '保存中…' : (hasPw ? '修改口令' : '设置口令')}</button>
        </div>
        <div className="mp-row" style={{ gap: 8 }}>
          {curMode !== 'strict' ? (
            <button className="mp-btn" disabled={!!busy || needLogin || !hasPw} onClick={() => switchMode('strict')} title={!hasPw ? '请先设置管理员口令' : ''}>{busy === 'mode' ? '切换中…' : (hasPw ? '开启强制鉴权（strict）' : '先设置口令后再开启 strict')}</button>
          ) : (
            <button className="mp-btn ghost" disabled={!!busy || needLogin} onClick={() => switchMode('compat')}>{busy === 'mode' ? '切换中…' : '切回兼容模式（compat）'}</button>
          )}
          <button className="mp-btn ghost sm" disabled={!!busy} onClick={load}>刷新状态</button>
        </div>
      </div>
    </div>
  )
}
