import React, { useEffect, useRef, useState } from 'react'

/* 纯无彩色（黑白灰）背景特效方案 + 临时切换按钮（选定后移除切换按钮并固定默认款） */
export const BG_OPTIONS = [
  { id: 'dust', name: '星尘薄雾' },
  { id: 'contour', name: '拓扑波纹' },
  { id: 'beam', name: '光影斜束' },
  { id: 'ripple', name: '网格涟漪' },
  { id: 'none', name: '纯净无背景' },
]
const VALID_IDS = BG_OPTIONS.map(o => o.id)
const STORE_KEY = 'aistudio_bg_variant'
const CHANGE_EVT = 'ambient-bg-change'

function getSavedVariant() {
  try {
    const u = new URLSearchParams(window.location.search).get('bg') || new URLSearchParams((window.location.hash.split('?')[1] || '')).get('bg')
    if (u && VALID_IDS.includes(u)) return u
    const s = localStorage.getItem(STORE_KEY)
    if (s && VALID_IDS.includes(s)) return s
  } catch (e) {}
  return 'dust'
}

/* 1. 星尘薄雾：极细灰白浮尘缓慢漂浮、明暗呼吸（纯黑白灰） */
function makeDust() {
  let pts = []
  return {
    init(W, H) {
      const n = Math.min(110, Math.max(45, Math.floor(W * H / 16000)))
      pts = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 1.3, vx: (Math.random() - 0.5) * 0.12, vy: -0.04 - Math.random() * 0.12, ph: Math.random() * 6.28, sp: 0.6 + Math.random() * 0.9 }))
    },
    draw(ctx, W, H, t, light) {
      for (const p of pts) {
        p.x += p.vx; p.y += p.vy
        if (p.y < -8) { p.y = H + 8; p.x = Math.random() * W }
        if (p.x < -8) p.x = W + 8
        if (p.x > W + 8) p.x = -8
        const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 0.001 * p.sp + p.ph))
        ctx.fillStyle = light ? `rgba(60,70,90,${(0.13 * tw).toFixed(3)})` : `rgba(235,240,250,${(0.26 * tw).toFixed(3)})`
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill()
      }
    },
  }
}

/* 2. 拓扑波纹：细腻等高线线条缓慢流动（纯灰线） */
function makeContour() {
  return {
    init() {},
    draw(ctx, W, H, t, light) {
      const T = t * 0.00028
      const rows = 14
      for (let i = 0; i < rows; i++) {
        const f = i / (rows - 1)
        const baseY = H * (0.06 + f * 0.88)
        ctx.beginPath()
        for (let x = 0; x <= W; x += 14) {
          const nx = x / W
          const y = baseY
            + Math.sin(nx * 4.5 + T * (1.2 + f * 0.5) + i * 0.55) * (18 + 22 * Math.sin(f * Math.PI))
            + Math.cos(nx * 9.2 - T * 1.4 + i * 0.35) * 8
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
        }
        const edgeFade = Math.sin(f * Math.PI) * 0.6 + 0.4
        const a = light ? 0.11 * edgeFade : 0.085 * edgeFade
        ctx.strokeStyle = light ? `rgba(50,60,80,${a.toFixed(3)})` : `rgba(220,228,245,${a.toFixed(3)})`
        ctx.lineWidth = 1
        ctx.stroke()
      }
    },
  }
}

/* 3. 光影斜束：柔和灰白光束缓慢扫掠呼吸（无彩色光感） */
function makeBeam() {
  return {
    init() {},
    draw(ctx, W, H, t, light) {
      const T = t * 0.00018
      for (let i = 0; i < 3; i++) {
        const cx = W * (0.2 + i * 0.3) + Math.sin(T * (1 + i * 0.3) + i * 2.1) * W * 0.16
        const wBeam = W * (0.11 + i * 0.03)
        const g = ctx.createLinearGradient(cx - wBeam, 0, cx + wBeam, H * 0.7)
        const peak = (light ? 0.055 : 0.05) * (0.7 + 0.3 * Math.sin(T * 2 + i * 1.7))
        if (light) {
          g.addColorStop(0, 'rgba(90,100,120,0)')
          g.addColorStop(0.5, `rgba(90,100,120,${peak.toFixed(3)})`)
          g.addColorStop(1, 'rgba(90,100,120,0)')
        } else {
          g.addColorStop(0, 'rgba(235,240,255,0)')
          g.addColorStop(0.5, `rgba(235,240,255,${peak.toFixed(3)})`)
          g.addColorStop(1, 'rgba(235,240,255,0)')
        }
        ctx.save()
        ctx.translate(cx, H * 0.3)
        ctx.rotate(-0.32 + Math.sin(T + i) * 0.04)
        ctx.translate(-cx, -H * 0.3)
        ctx.fillStyle = g
        ctx.fillRect(cx - wBeam * 2, -H * 0.3, wBeam * 4, H * 1.8)
        ctx.restore()
      }
    },
  }
}

/* 4. 网格涟漪：极淡灰白细方格 + 中性白光环缓慢扩散 */
function makeRipple() {
  let rings = []
  let last = 0
  return {
    init(W, H) { rings = [{ x: W * 0.5, y: H * 0.3, born: performance.now() - 1200 }] },
    draw(ctx, W, H, t, light) {
      const step = 44
      ctx.strokeStyle = light ? 'rgba(50,60,80,0.055)' : 'rgba(220,228,245,0.04)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = (W / 2) % step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H) }
      for (let y = (H / 2) % step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y) }
      ctx.stroke()

      if (t - last > 3400 && rings.length < 4) {
        last = t
        rings.push({ x: W * (0.2 + Math.random() * 0.6), y: H * (0.15 + Math.random() * 0.65), born: t })
      }
      rings = rings.filter(r => t - r.born < 7000)
      for (const r of rings) {
        const age = (t - r.born) / 1000
        const rad = 20 + age * 58
        const fade = Math.max(0, 1 - age / 7)
        const a = (light ? 0.12 : 0.14) * fade
        ctx.strokeStyle = light ? `rgba(45,55,75,${a.toFixed(3)})` : `rgba(235,240,250,${a.toFixed(3)})`
        ctx.lineWidth = 1.2
        ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, 6.283); ctx.stroke()
        ctx.strokeStyle = light ? `rgba(45,55,75,${(a * 0.4).toFixed(3)})` : `rgba(235,240,250,${(a * 0.4).toFixed(3)})`
        ctx.beginPath(); ctx.arc(r.x, r.y, rad * 0.78, 0, 6.283); ctx.stroke()
      }
    },
  }
}

const MAKERS = { dust: makeDust, contour: makeContour, beam: makeBeam, ripple: makeRipple }

function BgSwitcher() {
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState(getSavedVariant)
  const wrapRef = useRef(null)
  useEffect(() => {
    const onC = (e) => { if (e.detail) setCur(e.detail) }
    window.addEventListener(CHANGE_EVT, onC)
    const onDoc = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => { window.removeEventListener(CHANGE_EVT, onC); document.removeEventListener('mousedown', onDoc) }
  }, [])
  const pick = (id) => {
    try { localStorage.setItem(STORE_KEY, id) } catch (e) {}
    window.dispatchEvent(new CustomEvent(CHANGE_EVT, { detail: id }))
    setCur(id)
    setOpen(false)
  }
  const curName = (BG_OPTIONS.find(o => o.id === cur) || BG_OPTIONS[0]).name
  return (
    <div ref={wrapRef} className="bg-switcher">
      {open && (
        <div className="bg-switcher-menu">
          <div className="bg-switcher-title">背景特效 · 临时切换</div>
          {BG_OPTIONS.map(o => (
            <button key={o.id} type="button" className={'bg-switcher-item' + (cur === o.id ? ' on' : '')} onClick={() => pick(o.id)}>
              <span>{o.name}</span><i />
            </button>
          ))}
        </div>
      )}
      <button type="button" className={'bg-switcher-btn' + (open ? ' open' : '')} onClick={() => setOpen(v => !v)} title="切换背景特效方案（临时按钮）">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></svg>
        <span>背景 · {curName}</span>
        <em>▾</em>
      </button>
    </div>
  )
}

export default function AmbientBg({ switcher = false, fixedVariant = '' }) {
  const ref = useRef(null)
  const locked = VALID_IDS.includes(fixedVariant)
  const [variant, setVariant] = useState(() => (locked ? fixedVariant : getSavedVariant()))
  useEffect(() => { if (locked) setVariant(fixedVariant) }, [fixedVariant, locked])
  useEffect(() => {
    if (locked) return undefined
    const onChange = (e) => { if (e.detail && VALID_IDS.includes(e.detail)) setVariant(e.detail) }
    window.addEventListener(CHANGE_EVT, onChange)
    const onStorage = (e) => { if (e.key === STORE_KEY && e.newValue && VALID_IDS.includes(e.newValue)) setVariant(e.newValue) }
    window.addEventListener('storage', onStorage)
    return () => { window.removeEventListener(CHANGE_EVT, onChange); window.removeEventListener('storage', onStorage) }
  }, [locked])

  useEffect(() => {
    if (variant === 'none') return undefined
    const canvas = ref.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    let w = 1, h = 1, raf = 0, running = true
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const mode = (MAKERS[variant] || makeDust)()
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      w = Math.max(1, rect.width); h = Math.max(1, rect.height || 760)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      mode.init(w, h)
    }
    resize()
    const draw = (t) => {
      ctx.clearRect(0, 0, w, h)
      mode.draw(ctx, w, h, t, document.body.classList.contains('light'))
      if (!reduce) raf = requestAnimationFrame(draw)
    }
    if (reduce) mode.draw(ctx, w, h, 2000, document.body.classList.contains('light'))
    else raf = requestAnimationFrame(draw)
    const ro = window.ResizeObserver ? new ResizeObserver(resize) : null
    if (ro) ro.observe(canvas)
    const onVis = () => {
      if (document.hidden) { running = false; cancelAnimationFrame(raf) }
      else if (!reduce) { running = true; cancelAnimationFrame(raf); raf = requestAnimationFrame(draw) }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      running = false
      cancelAnimationFrame(raf)
      if (ro) ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [variant])

  return (
    <>
      {variant !== 'none' && <canvas ref={ref} data-bg-variant={variant} className="particle-bg ambient-bg-mono" aria-hidden="true" />}
      {switcher && !locked && <BgSwitcher />}
    </>
  )
}
