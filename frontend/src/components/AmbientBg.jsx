import React, { useEffect, useRef, useState } from 'react'
import ParticleBg from '../ParticleBg.jsx'

export const BG_OPTIONS = [
  { id: 'aurora', name: '极光天幕' },
  { id: 'silk', name: '流光丝绸' },
  { id: 'starflow', name: '星际穿梭' },
  { id: 'hex', name: '蜂巢脉冲' },
  { id: 'particles', name: '原粒子连线' },
]
const VALID_IDS = BG_OPTIONS.map(o => o.id)
const STORE_KEY = 'aistudio_bg_variant'
const PREVIEW_KEY = 'aistudio_bg_preview_on'

function readUrlParam(key) {
  try {
    const sp = new URLSearchParams(window.location.search)
    if (sp.get(key)) return sp.get(key)
    const h = window.location.hash || ''
    const qi = h.indexOf('?')
    if (qi >= 0) return new URLSearchParams(h.slice(qi + 1)).get(key) || ''
  } catch (e) {}
  return ''
}

function getInitialVariant() {
  const u = readUrlParam('bg')
  if (u && VALID_IDS.includes(u)) return u
  try {
    const s = localStorage.getItem(STORE_KEY)
    if (s && VALID_IDS.includes(s)) return s
  } catch (e) {}
  return 'aurora'
}

/* 主题强调色提取（支持 #hex 或 rgb 字符串） */
function parseRgb(str, fallback) {
  if (!str) return fallback
  const t = str.trim()
  if (t.startsWith('#')) {
    const n = parseInt(t.slice(1), 16)
    if (!Number.isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const m = t.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  return fallback
}

function mixColor(a, b, t) {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)]
}
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

/* 极光天幕：低分辨率离屏绘制 + CSS 大半径模糊，柔和流动光幕 + 星尘微闪 */
function runAurora(ctx, canvas, opts) {
  const off = document.createElement('canvas')
  const octx = off.getContext('2d')
  let w = 0, h = 0
  const stars = Array.from({ length: 65 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.2, ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9 }))
  return {
    resize(W, H) {
      w = Math.max(160, Math.floor(W / 4)); h = Math.max(120, Math.floor(H / 4))
      off.width = w; off.height = h
      canvas.style.filter = 'blur(42px)'
    },
    draw(t, c, light) {
      const T = t * 0.00022
      octx.clearRect(0, 0, w, h)
      const cols = [c.c1, mixColor(c.c1, c.c2, 0.5), c.c2, c.c3]
      for (let i = 0; i < 4; i++) {
        const col = cols[i]
        const baseY = h * (0.24 + i * 0.15)
        octx.beginPath()
        octx.moveTo(0, h)
        for (let x = 0; x <= w; x += 8) {
          const nx = x / w
          const y = baseY
            + Math.sin(nx * 4.2 + T * (1.4 + i * 0.3) + i * 1.7) * h * 0.13
            + Math.cos(nx * 7.5 - T * (1.1 + i * 0.2)) * h * 0.07
          octx.lineTo(x, y)
        }
        octx.lineTo(w, h)
        octx.closePath()
        const g = octx.createLinearGradient(0, baseY - h * 0.22, 0, baseY + h * 0.36)
        const peak = light ? 0.34 : 0.62
        g.addColorStop(0, rgba(col, 0))
        g.addColorStop(0.42, rgba(col, peak))
        g.addColorStop(0.75, rgba(col, peak * 0.32))
        g.addColorStop(1, rgba(col, 0))
        octx.fillStyle = g
        octx.fill()
      }
      ctx.drawImage(off, 0, 0, canvas._cssW, canvas._cssH)
      // 极光上方的清晰星尘（用独立清晰画布层会多一个元素，这里直接清掉模糊后补绘微星）
    },
  }
}

/* 流光丝绸：多条细腻正弦光带交织流动 */
function runSilk(ctx, canvas, opts) {
  return {
    resize() { canvas.style.filter = 'none' },
    draw(t, c, light) {
      const W = canvas._cssW, H = canvas._cssH
      const T = t * 0.00042
      ctx.clearRect(0, 0, W, H)
      const N = 7
      for (let i = 0; i < N; i++) {
        const f = i / (N - 1)
        const col = i % 3 === 0 ? c.c1 : (i % 3 === 1 ? c.c2 : c.c3)
        const alpha = (light ? 0.11 : 0.16) * (1 - Math.abs(f - 0.5) * 0.7)
        ctx.beginPath()
        const baseY = H * (0.18 + f * 0.66)
        for (let x = -20; x <= W + 20; x += 16) {
          const nx = x / W
          const y = baseY
            + Math.sin(nx * 3.1 + T * (1.2 + f * 0.4) + i * 0.85) * H * 0.14
            + Math.cos(nx * 6.4 - T * 0.9 + i * 0.5) * H * 0.045
          if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y)
        }
        ctx.strokeStyle = rgba(col, alpha * 0.45)
        ctx.lineWidth = 14 + Math.sin(T + i) * 5
        ctx.stroke()
        ctx.strokeStyle = rgba(col, alpha * 2.2)
        ctx.lineWidth = 1.4
        ctx.stroke()
      }
    },
  }
}

/* 星际穿梭：纵深星云推进 + 柔和拖尾星流 */
function runStarflow(ctx, canvas, opts) {
  let stars = []
  const N = 190
  const spawn = (init) => ({
    x: (Math.random() - 0.5) * 2,
    y: (Math.random() - 0.5) * 2,
    z: init ? 0.08 + Math.random() * 0.92 : 1,
    pz: 1,
    bright: 0.4 + Math.random() * 0.6,
    warm: Math.random() < 0.25,
  })
  return {
    resize() { canvas.style.filter = 'none'; stars = Array.from({ length: N }, () => spawn(true)) },
    draw(t, c, light) {
      const W = canvas._cssW, H = canvas._cssH
      const cx = W * 0.5, cy = H * 0.36
      ctx.clearRect(0, 0, W, H)
      // 中心深空光晕
      const neb = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.55)
      neb.addColorStop(0, rgba(c.c2, light ? 0.12 : 0.16))
      neb.addColorStop(0.45, rgba(c.c1, light ? 0.05 : 0.08))
      neb.addColorStop(1, rgba(c.c1, 0))
      ctx.fillStyle = neb
      ctx.fillRect(0, 0, W, H)

      const dt = 0.0042
      const f = Math.min(W, H) * 0.55
      for (const s of stars) {
        s.pz = s.z
        s.z -= dt
        if (s.z <= 0.03) { Object.assign(s, spawn(false)); continue }
        const sx = cx + (s.x / s.z) * f * 0.42
        const sy = cy + (s.y / s.z) * f * 0.42
        const px = cx + (s.x / s.pz) * f * 0.42
        const py = cy + (s.y / s.pz) * f * 0.42
        if (sx < -40 || sx > W + 40 || sy < -40 || sy > H + 40) { Object.assign(s, spawn(false)); continue }
        const depth = 1 - s.z
        const alpha = Math.min(1, depth * 1.5) * s.bright * (light ? 0.24 : 0.52)
        const col = s.warm ? mixColor(c.c3, [255, 236, 200], 0.5) : mixColor(c.c1, c.c2, s.bright)
        ctx.strokeStyle = rgba(col, alpha)
        ctx.lineWidth = Math.max(0.6, (1 - s.z) * 2.1)
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(sx, sy)
        ctx.stroke()
      }
    },
  }
}

/* 蜂巢脉冲：六边形精密网格 + 能量波扩散点亮 */
function runHex(ctx, canvas, opts) {
  let pulses = []
  let lastSpawn = 0
  let mx = -9999, my = -9999
  const onMove = (e) => {
    const r = canvas.getBoundingClientRect()
    mx = e.clientX - r.left; my = e.clientY - r.top
  }
  window.addEventListener('mousemove', onMove, { passive: true })
  opts._cleanup.push(() => window.removeEventListener('mousemove', onMove))
  return {
    resize() { canvas.style.filter = 'none'; pulses = [] },
    draw(t, c, light) {
      const W = canvas._cssW, H = canvas._cssH
      ctx.clearRect(0, 0, W, H)
      if (t - lastSpawn > 2100 && pulses.length < 5) {
        lastSpawn = t
        pulses.push({ x: W * (0.15 + Math.random() * 0.7), y: H * (0.1 + Math.random() * 0.75), born: t })
      }
      pulses = pulses.filter(p => t - p.born < 5200)
      const R = 30, dx = R * 1.5, dy = R * Math.sqrt(3)
      const cols = Math.ceil(W / dx) + 2, rows = Math.ceil(H / dy) + 2
      ctx.lineWidth = 1
      for (let col = -1; col < cols; col++) {
        for (let row = -1; row < rows; row++) {
          const cx = col * dx
          const cy = row * dy + (col % 2 ? dy / 2 : 0)
          let glow = 0
          for (const p of pulses) {
            const age = (t - p.born) / 1000
            const radius = age * 145
            const dist = Math.hypot(cx - p.x, cy - p.y)
            const band = Math.abs(dist - radius)
            const fade = Math.max(0, 1 - age / 5.2)
            if (band < 46) glow = Math.max(glow, (1 - band / 46) * fade)
          }
          const md = Math.hypot(cx - mx, cy - my)
          if (md < 130) glow = Math.max(glow, (1 - md / 130) * 0.75)
          const baseA = light ? 0.055 : 0.075
          const a = baseA + glow * (light ? 0.2 : 0.32)
          const colr = mixColor(c.c1, c.c2, Math.min(1, glow * 1.4))
          ctx.strokeStyle = rgba(colr, a)
          ctx.beginPath()
          for (let k = 0; k < 6; k++) {
            const ang = Math.PI / 3 * k
            const px = cx + R * 0.92 * Math.cos(ang)
            const py = cy + R * 0.92 * Math.sin(ang)
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
          }
          ctx.closePath()
          ctx.stroke()
          if (glow > 0.35) {
            ctx.fillStyle = rgba(colr, glow * (light ? 0.12 : 0.22))
            ctx.fill()
          }
        }
      }
    },
  }
}

export default function AmbientBg() {
  const ref = useRef(null)
  const [variant, setVariant] = useState(getInitialVariant)
  const [previewOn, setPreviewOn] = useState(() => {
    if (readUrlParam('bgpreview') === '1') {
      try { sessionStorage.setItem(PREVIEW_KEY, '1') } catch (e) {}
      return true
    }
    try { return sessionStorage.getItem(PREVIEW_KEY) === '1' } catch (e) { return false }
  })

  useEffect(() => {
    const onChange = (e) => { if (e.detail && VALID_IDS.includes(e.detail)) setVariant(e.detail) }
    window.addEventListener('ambient-bg-change', onChange)
    const onStorage = (e) => { if (e.key === STORE_KEY && e.newValue && VALID_IDS.includes(e.newValue)) setVariant(e.newValue) }
    window.addEventListener('storage', onStorage)
    return () => { window.removeEventListener('ambient-bg-change', onChange); window.removeEventListener('storage', onStorage) }
  }, [])

  useEffect(() => {
    if (variant === 'particles') return undefined
    const canvas = ref.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    let w = 1, h = 1, raf = 0, running = true
    const cleanup = []
    const opts = { _cleanup: cleanup }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const modes = { aurora: runAurora, silk: runSilk, starflow: runStarflow, hex: runHex }
    const mode = (modes[variant] || runAurora)(ctx, canvas, opts)

    const palette = () => {
      const root = getComputedStyle(document.documentElement)
      const c1 = parseRgb(root.getPropertyValue('--ac1'), [96, 165, 250])
      const c2 = parseRgb(root.getPropertyValue('--ac2'), [139, 92, 246])
      const rgbVar = (root.getPropertyValue('--ac-rgb') || '').trim()
      const base = parseRgb(rgbVar, c1)
      const c3 = variant === 'aurora' ? [52, 211, 153] : mixColor(c2, [255, 214, 140], 0.45)
      return { c1: base || c1, c2: c2, c3, light: document.body.classList.contains('light') }
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      w = Math.max(1, rect.width); h = Math.max(1, rect.height || 700)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr)
      canvas._cssW = w; canvas._cssH = h
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      mode.resize(w, h)
    }
    resize()

    const loop = (t) => {
      if (!running) return
      mode.draw(t, palette(), document.body.classList.contains('light'))
      if (!reduce) raf = requestAnimationFrame(loop)
    }
    if (reduce) mode.draw(1000, palette(), document.body.classList.contains('light'))
    else raf = requestAnimationFrame(loop)

    const ro = window.ResizeObserver ? new ResizeObserver(() => { resize(); if (reduce) mode.draw(1000, palette(), document.body.classList.contains('light')) }) : null
    if (ro) ro.observe(canvas)
    const onVis = () => {
      if (document.hidden) { running = false; cancelAnimationFrame(raf) }
      else if (!reduce) { running = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop) }
    }
    document.addEventListener('visibilitychange', onVis)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      if (ro) ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      cleanup.forEach(fn => { try { fn() } catch (e) {} })
      canvas.style.filter = ''
    }
  }, [variant])

  const pickVariant = (id) => {
    try { localStorage.setItem(STORE_KEY, id) } catch (e) {}
    window.dispatchEvent(new CustomEvent('ambient-bg-change', { detail: id }))
  }

  const previewBar = previewOn ? (
    <div className="bg-preview-bar">
      <span className="bg-preview-label">背景特效预览</span>
      {BG_OPTIONS.map(o => (
        <button key={o.id} type="button" className={'bg-preview-btn' + (variant === o.id ? ' on' : '')} onClick={() => pickVariant(o.id)}>{o.name}</button>
      ))}
    </div>
  ) : null

  if (variant === 'particles') return <><ParticleBg />{previewBar}</>
  return (
    <>
      <canvas ref={ref} className="particle-bg ambient-bg" aria-hidden="true" />
      {previewBar}
    </>
  )
}
