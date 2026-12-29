import React, { useCallback, useEffect, useState } from 'react'

/**
 * 网页登录 Gate（strict 强制鉴权模式）：
 * - 挂在 App 根部最上层，只在 strict 且未登录时显示遮罩；不改动画布/页面内部组件结构
 * - 登录成功：后端同时返回 device_token 并种 HttpOnly 会话 Cookie（同源 img/video/SSE 自动可用）
 * - 任何 /api 请求 401 时由 api.js 派发 miseva-auth-required 事件，这里统一弹出登录框
 */
export default function WebAuthGate() {
  const [visible, setVisible] = useState(false)
  const [mode, setMode] = useState('compat')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [remember, setRemember] = useState(true)

  const probe = useCallback(async () => {
    try {
      const r = await fetch('/api/auth/security', { cache: 'no-store', credentials: 'same-origin' })
      if (!r.ok) return
      const j = await r.json()
      setMode(j.auth_mode || 'compat')
      if (j.auth_mode === 'strict' && !j.logged_in) setVisible(true)
      if (j.logged_in) setVisible(false)
    } catch (e) {}
  }, [])

  useEffect(() => {
    probe()
    const onNeed = () => { setErr(''); setVisible(true) }
    const onMode = () => { probe() }
    window.addEventListener('miseva-auth-required', onNeed)
    window.addEventListener('miseva-auth-mode-changed', onMode)
    return () => {
      window.removeEventListener('miseva-auth-required', onNeed)
      window.removeEventListener('miseva-auth-mode-changed', onMode)
    }
  }, [probe])

  const submit = async (e) => {
    e && e.preventDefault()
    if (busy) return
    if (!pw.trim()) { setErr('请输入管理员口令'); return }
    setBusy(true); setErr('')
    try {
      const r = await fetch('/api/auth/login-web', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw, device_name: remember ? '桌面网页（记住此设备）' : '桌面网页' }),
      })
      let j = {}
      try { j = await r.json() } catch (e2) {}
      if (!r.ok) throw new Error(j.detail || ('登录失败：HTTP ' + r.status))
      if (j.device_token) {
        try { localStorage.setItem('miseva_auth_token', j.device_token) } catch (e3) {}
      }
      setBusy(false)
      setVisible(false)
      // 重新加载当前页面数据（最简单可靠，登录态已由 Token + HttpOnly Cookie 持久化）
      window.location.reload()
    } catch (e1) {
      setErr(e1.message || '登录失败')
      setBusy(false)
    }
  }

  if (!visible) return null
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 99999, display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(6,10,18,0.86)', backdropFilter: 'blur(6px)',
    }}>
      <form onSubmit={submit} style={{
        width: 'min(380px, 92vw)', background: '#121a2b', border: '1px solid rgba(110,160,255,0.28)',
        borderRadius: 18, padding: '26px 24px 22px', boxShadow: '0 24px 70px rgba(0,0,0,0.55)', color: '#e8eefc',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <div style={{
            width: 34, height: 34, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'linear-gradient(135deg,#2f6bff,#7ee0ff)', color: '#fff', fontWeight: 900, fontSize: 19,
          }}>M</div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>觅映 · 管理员登录</div>
            <div style={{ fontSize: 11.5, color: '#8fa3c8', marginTop: 2 }}>当前实例已开启「强制鉴权模式（strict）」</div>
          </div>
        </div>
        <div style={{ fontSize: 12, color: '#8fa3c8', lineHeight: 1.6, margin: '10px 0 12px' }}>
          请输入管理员口令登录此浏览器。首次开启 strict 时设置的口令即为此处口令。
        </div>
        <input
          type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)}
          placeholder="管理员口令" disabled={busy}
          style={{
            width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 10,
            border: '1px solid rgba(110,160,255,0.30)', background: '#0b1220', color: '#e8eefc', fontSize: 14, outline: 'none',
          }}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#8fa3c8', margin: '10px 2px 0' }}>
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> 记住此设备（30 天内免登录）
        </label>
        {err ? <div style={{ color: '#ff5a64', fontSize: 12.5, marginTop: 10 }}>{err}</div> : null}
        <button
          type="submit" disabled={busy}
          style={{
            width: '100%', marginTop: 14, padding: '11px 12px', borderRadius: 11, border: 'none', cursor: busy ? 'default' : 'pointer',
            background: busy ? '#33507f' : 'linear-gradient(135deg,#2f6bff,#4fa8ff)', color: '#fff', fontWeight: 700, fontSize: 14.5,
          }}
        >{busy ? '登录中…' : '登录'}</button>
        <div style={{ fontSize: 11, color: '#6f83a8', marginTop: 10, lineHeight: 1.5 }}>
          忘记口令？在服务器终端执行复位脚本：
          <code style={{ color: '#7ee0ff', marginLeft: 4 }}>python3 /root/miseva-studio/scripts/reset_web_password.py</code>（会打印一次性新口令）
        </div>
      </form>
    </div>
  )
}
