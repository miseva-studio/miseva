import React, { useEffect, useMemo, useState } from 'react'
import { get } from '../api.js'
import VideoStudioWorkbench from '../components/VideoStudioWorkbench.jsx'

const MODES = [
  { key: 'all', label: '全部' },
  { key: 't2v', label: '文生视频' },
  { key: 'i2v', label: '图生首帧' },
  { key: 'fl2v', label: '首尾帧' },
  { key: 'multi', label: '多参考图' },
  { key: 'motion', label: '动作与数字人' },
]

const modeKeyOf = (w) => {
  const label = w.modeLabel || ''
  const desc = (w.name || '') + ' ' + (w.description || '')
  const imgs = (w.required && w.required.images) || 0
  if (/数字人|动作迁移|动作替换/.test(label + desc)) return 'motion'
  if (/首尾帧/.test(label)) return 'fl2v'
  if (/多参考/.test(label) || imgs >= 2) return 'multi'
  if (imgs === 0 && /文生/.test(label)) return 't2v'
  return 'i2v'
}
const MODE_STYLE = {
  t2v: { bg: 'rgba(139,92,246,.16)', bd: 'rgba(139,92,246,.35)', c: '#c4b5fd', ic: '✨' },
  i2v: { bg: 'rgba(56,189,248,.14)', bd: 'rgba(56,189,248,.32)', c: '#7dd3fc', ic: '🖼️' },
  fl2v: { bg: 'rgba(244,114,182,.14)', bd: 'rgba(244,114,182,.32)', c: '#f9a8d4', ic: '🎞️' },
  multi: { bg: 'rgba(251,191,36,.14)', bd: 'rgba(251,191,36,.32)', c: '#fcd34d', ic: '🧩' },
  motion: { bg: 'rgba(52,211,153,.14)', bd: 'rgba(52,211,153,.32)', c: '#6ee7b7', ic: '🏃' },
}

export default function Video({ query, ensureProject, now, pid, settings }) {
  const [cat, setCat] = useState(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [selId, setSelId] = useState('')
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('all')
  const [onlyReady, setOnlyReady] = useState(false)

  const loadCat = async () => {
    setLoading(true); setErr('')
    try {
      const c = await get('/api/video-studio/catalog')
      setCat(c || { workflows: [] })
    } catch (e) { setErr(e.message || '加载失败') }
    setLoading(false)
  }
  useEffect(() => { loadCat() }, [])
  useEffect(() => {
    const qs = new URLSearchParams(query || '')
    const want = qs.get('select')
    if (want && cat && (cat.workflows || []).some(w => w.id === want)) setSelId(want)
  }, [query, cat])

  const wfs = cat?.workflows || []
  const sel = wfs.find(w => w.id === selId) || null
  const counts = useMemo(() => {
    const m = { all: wfs.length }
    MODES.slice(1).forEach(x => { m[x.key] = wfs.filter(w => modeKeyOf(w) === x.key).length })
    return m
  }, [wfs])

  const filtered = wfs.filter(w => {
    if (onlyReady && !w.runnable) return false
    if (mode !== 'all' && modeKeyOf(w) !== mode) return false
    if (q.trim()) {
      const s = (w.name || '') + ' ' + (w.description || '') + ' ' + (w.modeLabel || '')
      if (!s.toLowerCase().includes(q.trim().toLowerCase())) return false
    }
    return true
  })

  if (sel) {
    return (
      <div className="ogp-page vspro-wb">
        <VideoStudioWorkbench
          key={sel.id}
          wf={sel}
          workflows={wfs}
          gpu={cat?.gpu}
          gpuPlan={cat?.gpuPlan}
          upscaleCap={cat?.upscale}
          onSwitch={(id) => setSelId(id)}
          onBack={() => setSelId('')}
          ensureProject={ensureProject}
          now={now}
          pid={pid}
          settings={settings}
        />
      </div>
    )
  }

  const ready = wfs.filter(w => w.runnable).length
  return (
    <div className="ogp-page vspro-page">
      <section className="ogp-hero vspro-hero">
        <div className="ogp-hero-left">
          <div className="ogp-eyebrow">🎬 AI VIDEO STUDIO · 多模型视频生成工作台</div>
          <h1 className="ogp-title-lg">视频工坊</h1>
          <p className="ogp-sub">从文生视频、首帧图生、首尾帧到多参考角色一致性，选一套工作流进入专属参数工作台。</p>
          <div className="ogp-pills">
            <span className="ogp-pill">参数按工作流自动适配</span>
            <span className="ogp-pill">支持音画同步模型</span>
            <span className="ogp-pill">首尾帧衔接续拍</span>
            <span className="ogp-pill">本机 ComfyUI 直跑</span>
          </div>
        </div>
        <div className="ogp-hero-right">
          <div className="ogp-stat-group">
            <div className="ogp-stat"><b>{loading && !wfs.length ? '—' : wfs.length}</b><span>工作流总数</span></div>
            <div className="ogp-stat ok"><b>{loading && !wfs.length ? '—' : ready}</b><span>可直接运行</span></div>
          </div>
          <button type="button" className={'ogp-ready-btn' + (onlyReady ? ' on' : '')} onClick={() => setOnlyReady(v => !v)}>
            {onlyReady ? '✓ 只看可运行（已开）' : '筛选仅看可运行'}
          </button>
        </div>
      </section>

      <div className="vspro-toolbar">
        <div className="vspro-modes">
          {MODES.map(m => (
            <button type="button" key={m.key} className={'vspro-mode-btn' + (mode === m.key ? ' active' : '')} onClick={() => setMode(m.key)}>
              {m.label}<span className="vspro-cnt">{counts[m.key] || 0}</span>
            </button>
          ))}
        </div>
        <div className="vspro-search-wrap">
          <span className="vspro-search-ic">🔍</span>
          <input className="vspro-search" value={q} onChange={e => setQ(e.target.value)} placeholder="搜索视频工作流名称、能力或模式…" />
          {q && <button type="button" className="vspro-search-x" onClick={() => setQ('')}>×</button>}
        </div>
      </div>

      {err && <div className="err-line">{err}</div>}
      {loading && !wfs.length && (
        <div className="vspro-grid">
          {[0, 1, 2, 3].map(i => (
            <div className="vspro-card vspro-skel" key={i}>
              <div className="vs-skel-line w40" />
              <div className="vs-skel-line w75" />
              <div className="vs-skel-line w90" />
              <div className="vs-skel-line w55" />
            </div>
          ))}
        </div>
      )}

      <div className="vspro-grid">
        {filtered.map(w => {
          const sl = w.slots || {}
          const req = w.required || {}
          const mk = modeKeyOf(w)
          const ms = MODE_STYLE[mk] || MODE_STYLE.i2v
          const miss = (w.missingNodes || []).length + (w.missingModels || []).length
          return (
            <div className="vspro-card" key={w.id} onClick={() => setSelId(w.id)}>
              <div className="vspro-card-glow" style={{ background: `radial-gradient(circle at 90% 0%, ${ms.c}26, transparent 65%)` }} />
              <div className="vspro-card-top">
                <span className="vspro-mode-tag" style={{ background: ms.bg, borderColor: ms.bd, color: ms.c }}>{ms.ic} {w.modeLabel || '视频工作流'}</span>
                {w.durationMin ? <span className="vspro-dur">{w.durationMin}–{w.durationMax}s</span> : null}
                <span className={'vspro-status ' + (w.runnable ? 'ok' : 'miss')}>{w.runnable ? '● 可运行' : `缺 ${miss} 项依赖`}</span>
              </div>
              <div className="vspro-name">{w.name}</div>
              {w.description && <div className="vspro-desc">{w.description}</div>}
              <div className="vspro-foot">
                <div className="vspro-slots">
                  {(sl.images || sl.audios || sl.videos || req.images || req.audios || req.videos) ? (
                    <>
                      {(sl.images || req.images) ? <span>图 {sl.images || req.images}</span> : null}
                      {(sl.audios || req.audios) ? <span>音 {sl.audios || req.audios}</span> : null}
                      {(sl.videos || req.videos) ? <span>视 {sl.videos || req.videos}</span> : null}
                    </>
                  ) : <span className="vspro-txt-only">纯文字直出视频</span>}
                </div>
                <span className="vspro-go">进入工作台 →</span>
              </div>
            </div>
          )
        })}
        {!filtered.length && !loading && (
          <div className="vspro-empty">
            <div className="vspro-empty-ic">🎬</div>
            <div>{wfs.length ? '没有符合当前筛选条件的工作流' : '暂无视频工作流'}</div>
            {wfs.length > 0 && <button type="button" className="ogp-ready-btn" onClick={() => { setQ(''); setMode('all'); setOnlyReady(false) }}>清除筛选条件</button>}
          </div>
        )}
      </div>
    </div>
  )
}
