import React, { useEffect, useRef, useState } from 'react'
import { ACCENT_THEMES } from '../theme.js'

export default function AccentPicker({ accent, setAccent }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const cur = ACCENT_THEMES.find(t => t.id === accent) || ACCENT_THEMES[0]

  useEffect(() => {
    if (!open) return
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  return (
    <div data-no-theme="1" className={'apick-wrap' + (open ? ' open' : '')} ref={wrapRef}>
      {open && (
        <div className="apick-list">
          <div className="apick-list-head">
            <span>🎨 主题搭配</span>
            <em>7 款配色</em>
          </div>
          <div className="apick-items">
            {ACCENT_THEMES.map(t => {
              const on = t.id === cur.id
              return (
                <button
                  type="button"
                  key={t.id}
                  className={'apick-item' + (on ? ' on' : '')}
                  onClick={() => { setAccent(t.id); setOpen(false) }}
                  title={`${t.name} · ${t.desc}`}
                >
                  <span className="apick-sw" style={{ background: `linear-gradient(135deg, ${t.c1}, ${t.c2})` }} />
                  <span className="apick-meta">
                    <b>{t.name}</b>
                    <small>{t.desc}</small>
                  </span>
                  <span className={'apick-check' + (on ? ' on' : '')}>{on ? '✓' : ''}</span>
                </button>
              )
            })}
          </div>
          <div className="apick-foot">深浅模式通用 · 画布页自动保持原配色</div>
        </div>
      )}
      <button type="button" className="apick-trigger" onClick={() => setOpen(v => !v)} title="切换整站主题配色搭配" aria-expanded={open}>
        <span className="apick-ic" style={{ background: `linear-gradient(135deg, ${cur.c1}, ${cur.c2})` }}>🎨</span>
        <span className="apick-tt">
          <small>主题搭配</small>
          <b>{cur.name}</b>
        </span>
        <span className="apick-dots">
          {ACCENT_THEMES.slice(0, 4).map(d => <i key={d.id} style={{ background: d.dot }} />)}
        </span>
        <span className="apick-caret">{open ? '▾' : '▴'}</span>
      </button>
    </div>
  )
}
