import React, { useEffect, useMemo, useRef, useState } from 'react'
import { post } from '../api.js'
import { toast } from '../ui.js'
import { playTone, previewChord, previewNotesSequence, previewInstrument } from './musicAudio.js'

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const SUFFIXES = ['', 'm', '7', 'maj7', 'm7', 'sus4', 'sus2', 'add9', 'dim']

const TYPE_COLORS = {
  intro: 'linear-gradient(135deg,#1d4ed8,#3b82f6)',
  verse: 'linear-gradient(135deg,#6d28d9,#8b5cf6)',
  prechorus: 'linear-gradient(135deg,#0e7490,#06b6d4)',
  chorus: 'linear-gradient(135deg,#be185d,#f43f5e 55%,#f59e0b)',
  interlude: 'linear-gradient(135deg,#0f766e,#14b8a6)',
  bridge: 'linear-gradient(135deg,#4d7c0f,#84cc16)',
  outro: 'linear-gradient(135deg,#334155,#64748b)',
}
const NEW_SEC_OPTS = [
  { type: 'verse', name: '主歌' }, { type: 'prechorus', name: '预副歌' }, { type: 'chorus', name: '副歌' },
  { type: 'bridge', name: '桥段' }, { type: 'interlude', name: '间奏' }, { type: 'intro', name: '前奏' }, { type: 'outro', name: '尾奏' },
]

function spbOf(arr) {
  const ts = Number(arr?.time_sig || 4)
  return ts === 3 || ts === 6 ? 6 : ts === 12 ? 12 : ts === 2 ? 4 : 8
}

/* ---------------- Step 3 主组件 ---------------- */
export default function StepCompose({ arr, setArr, instruments, progressions, chordPresetsGen, onReloadArrangement, onOpenSynthAndPlay }) {
  const [sub, setSub] = useState('harmony')
  const [selSecId, setSelSecId] = useState('')
  const [editingChord, setEditingChord] = useState(null) // 索引
  const [pvPlaying, setPvPlaying] = useState(false)


  useEffect(() => {
    if (!selSecId || !(arr.sections || []).some(s => s.id === selSecId)) {
      const firstVerse = (arr.sections || []).find(s => s.type === 'verse') || arr.sections?.[0]
      setSelSecId(firstVerse ? firstVerse.id : '')
    }
  }, [arr.sections, selSecId])

  const selSec = useMemo(() => (arr.sections || []).find(s => s.id === selSecId) || arr.sections?.[0], [arr.sections, selSecId])
  const instMap = useMemo(() => Object.fromEntries((instruments || []).map(i => [i.id, i])), [instruments])
  const stepSec = 60 / Number(arr.bpm || 92) / 2
  const totalBars = (arr.sections || []).reduce((acc, s) => acc + Number(s.bars || 4), 0)
  const totalSec = Math.round(totalBars * spbOf(arr) * stepSec)

  // 和弦编辑辅助
  const updateChordsAll = (list) => {
    setArr(a => ({
      ...a,
      chords: list,
      sections: (a.sections || []).map(s => ({ ...s, chords: list })),
    }))
  }

  const setChordAt = (i, val) => {
    const cur = [...(arr.chords || [])]
    cur[i] = val
    updateChordsAll(cur)
  }

  const moveSection = (idx, dir) => {
    setArr(a => {
      const secs = [...(a.sections || [])]
      const j = idx + dir
      if (j < 0 || j >= secs.length) return a
      const tmp = secs[idx]; secs[idx] = secs[j]; secs[j] = tmp
      return { ...a, sections: secs }
    })
  }

  const updateSec = (id, patch) => {
    setArr(a => ({ ...a, sections: (a.sections || []).map(s => s.id === id ? { ...s, ...patch } : s) }))
  }

  const addSection = (preset) => {
    const id = 's_' + Math.random().toString(36).slice(2, 8)
    const baseTracks = (arr.sections || []).map(s => s.tracks || []).reduce((a, b) => (b.length > a.length ? b : a), [])
    const ns = {
      id, name: preset.name, type: preset.type, bars: preset.type === 'chorus' ? 8 : 4,
      tracks: [...baseTracks], density: preset.type === 'chorus' ? 0.9 : 0.55,
      drums: preset.type === 'intro' || preset.type === 'outro' ? 0 : 0.7,
      chords: [...(arr.chords || [])],
    }
    setArr(a => ({ ...a, sections: [...(a.sections || []), ns] }))
    setSelSecId(id)
  }

  const updateMix = (instId, patch) => {
    setArr(a => {
      const prev = (a.track_mix && a.track_mix[instId]) || { vol: 0.75, pan: 0, mute: false }
      return { ...a, track_mix: { ...(a.track_mix || {}), [instId]: { ...prev, ...patch } } }
    })
  }

  return (
    <div>
      <div className="ams-stage-head">
        <div>
          <div className="ams-stage-title">🎹 作曲编曲工作台</div>
          <div className="ams-stage-desc">编排和弦走向、曲式段落与钢琴卷帘旋律；主奏乐器演奏你写的旋律，其余乐器自动织体伴奏。</div>
        </div>
        <div className="ams-subtabs">
          <button type="button" className={'ams-subtab' + (sub === 'harmony' ? ' active' : '')} onClick={() => setSub('harmony')}>🎼 和声与曲式</button>
          <button type="button" className={'ams-subtab' + (sub === 'roll' ? ' active' : '')} onClick={() => setSub('roll')}>🎹 钢琴卷帘作曲</button>
          <button type="button" className={'ams-subtab' + (sub === 'mixer' ? ' active' : '')} onClick={() => setSub('mixer')}>🎚️ 分轨调音台</button>
        </div>
      </div>

      {sub === 'harmony' && (
        <div>
          <div className="ams-card">
            <div className="ams-card-tt">
              <span>和弦进行器（点击和弦符号可更换或试听）</span>
              <button type="button" className="ams-btn ams-btn-sm" onClick={() => {
                const next = [...(arr.chords || []), 'C']
                updateChordsAll(next)
              }}>+ 添加一个和弦</button>
            </div>
            <div className="ams-chord-strip">
              {(arr.chords || []).map((c, i) => (
                <div key={i} className="ams-chord-box">
                  <div className="ams-chord-sym" onClick={() => { previewChord(c); setEditingChord(i) }}>{c}</div>
                  <div className="ams-chord-ops">
                    <button type="button" title="试听此和弦" onClick={() => previewChord(c)}>▶</button>
                    <button type="button" title="更换和弦" onClick={() => setEditingChord(i)}>改</button>
                    <button type="button" title="左移" onClick={() => {
                      if (i === 0) return
                      const cur = [...arr.chords]; const t = cur[i - 1]; cur[i - 1] = cur[i]; cur[i] = t; updateChordsAll(cur)
                    }}>←</button>
                    <button type="button" title="删除" onClick={() => { if (arr.chords.length > 1) updateChordsAll(arr.chords.filter((_, k) => k !== i)) }}>×</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="ams-label mt10">经典进行模板一键套用（按当前调与调式自动换算）：</div>
            <div className="ams-pill-group">
              {(progressions || []).map(p => (
                <button key={p.id} type="button" className={'ams-tag-chip'} title={p.tags} onClick={() => {
                  if (chordPresetsGen) chordPresetsGen(p.id)
                  else onReloadArrangement({ progression_id: p.id, keepStructure: true })
                }}>{p.name}</button>
              ))}
            </div>
          </div>

          <div className="ams-card mt12">
            <div className="ams-card-tt">
              <span>曲式段落时间线 · 共 {arr.sections?.length || 0} 段 / {totalBars} 小节 / 约 {Math.floor(totalSec / 60)}分{String(totalSec % 60).padStart(2, '0')}秒</span>
              <div className="ams-row">
                <button type="button" className="ams-btn ams-btn-sm" onClick={() => setSub('roll')}>去写这段旋律 →</button>
              </div>
            </div>
            <div className="ams-struct-track">
              {(arr.sections || []).map((s, idx) => (
                <div key={s.id} className={'ams-sec-block' + (selSec?.id === s.id ? ' sel' : '')}
                  style={{ background: TYPE_COLORS[s.type] || TYPE_COLORS.verse, flexGrow: Number(s.bars) || 4 }}
                  onClick={() => setSelSecId(s.id)}>
                  <div className="ams-sec-ops">
                    <button type="button" title="前移" onClick={(e) => { e.stopPropagation(); moveSection(idx, -1) }}>◀</button>
                    <button type="button" title="后移" onClick={(e) => { e.stopPropagation(); moveSection(idx, 1) }}>▶</button>
                    <button type="button" title="删除此段" onClick={(e) => {
                      e.stopPropagation()
                      if ((arr.sections || []).length <= 1) { toast('至少保留一个段落'); return }
                      setArr(a => ({ ...a, sections: a.sections.filter(x => x.id !== s.id), melody: (a.melody || []).filter(n => n.sec !== s.id) }))
                    }}>×</button>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 13, marginTop: 2 }}>{s.name}</div>
                  <div style={{ fontSize: 11, opacity: 0.9, marginTop: 4 }}>{s.bars} 小节 · 旋律密度 {Math.round((s.density || 0.5) * 100)}%</div>
                  <div style={{ fontSize: 10.5, opacity: 0.85, marginTop: 3 }}>鼓组 {(Number(s.drums || 0) * 100).toFixed(0)}% · {(s.tracks || []).length} 件配器</div>
                </div>
              ))}
              <div className="ams-card" style={{ flex: '0 0 128px', padding: 10, display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center' }}>
                <div className="ams-hint" style={{ fontSize: 11, marginBottom: 2 }}>+ 添加段落：</div>
                {NEW_SEC_OPTS.map(o => (
                  <button key={o.type} type="button" className="ams-btn ams-btn-sm" style={{ justifyContent: 'center' }} onClick={() => addSection(o)}>{o.name}</button>
                ))}
              </div>
            </div>

            {selSec && (
              <div className="ams-card mt10" style={{ background: 'var(--ams-card3)' }}>
                <div className="ams-grid-3" style={{ gap: 16 }}>
                  <div>
                    <div className="ams-label">选中段落名称与小节数</div>
                    <div className="ams-row">
                      <input type="text" value={selSec.name} style={{ width: 120 }} onChange={e => updateSec(selSec.id, { name: e.target.value })} />
                      <button type="button" className="ams-btn ams-btn-sm" onClick={() => updateSec(selSec.id, { bars: Math.max(1, Number(selSec.bars) - 1) })}>-</button>
                      <b style={{ minWidth: 44, textAlign: 'center' }}>{selSec.bars} 小节</b>
                      <button type="button" className="ams-btn ams-btn-sm" onClick={() => updateSec(selSec.id, { bars: Math.min(64, Number(selSec.bars) + 1) })}>+</button>
                    </div>
                    <div className="ams-label mt8">鼓组强度 {(Number(selSec.drums || 0) * 100).toFixed(0)}%（0 为无鼓纯器乐）</div>
                    <input type="range" min="0" max="1" step="0.05" value={selSec.drums ?? 0.5} style={{ width: '100%' }} onChange={e => updateSec(selSec.id, { drums: Number(e.target.value) })} />
                  </div>
                  <div>
                    <div className="ams-label">本段伴奏启用乐器（独奏旋律乐器自动只弹旋律）</div>
                    <div className="ams-pill-group">
                      {(instruments || []).map(inst => {
                        const on = (selSec.tracks || []).includes(inst.id)
                        return (
                          <button key={inst.id} type="button" className={'ams-pill' + (on ? ' on' : '')} onClick={() => {
                            const cur = selSec.tracks || []
                            const next = on ? cur.filter(x => x !== inst.id) : [...cur, inst.id]
                            updateSec(selSec.id, { tracks: next, drums: inst.id === 'drums' ? (on ? 0 : 0.6) : selSec.drums })
                          }}>{inst.icon} {inst.name}</button>
                        )
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="ams-label">旋律织体密度 {Math.round((selSec.density || 0.6) * 100)}%</div>
                    <input type="range" min="0.2" max="1" step="0.05" value={selSec.density || 0.6} style={{ width: '100%' }} onChange={e => updateSec(selSec.id, { density: Number(e.target.value) })} />
                    <div className="ams-row mt10">
                      <button type="button" className="ams-btn ams-btn-sm" onClick={() => { setSub('roll') }}>🎹 在钢琴卷帘中编辑「{selSec.name}」</button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {sub === 'roll' && (
        <PianoRollWrapper arr={arr} setArr={setArr} selSec={selSec} onSelectSec={setSelSecId} />
      )}

      {sub === 'mixer' && (
        <div>
          <div className="ams-card">
            <div className="ams-card-tt">
              <span>分轨混音台（竖向推子调音量，声像旋钮调左右，M 静音）</span>
              <div className="ams-row">
                <label className="ams-hint">主奏旋律乐器：</label>
                <select value={arr.melody_inst || 'piano'} onChange={e => setArr(a => ({ ...a, melody_inst: e.target.value }))}>
                  {(instruments || []).filter(i => i.id !== 'drums' && i.id !== 'bass').map(i => <option key={i.id} value={i.id}>{i.icon} {i.name}</option>)}
                </select>
              </div>
            </div>
            <div className="ams-mixer-rack">
              <div className="ams-strip solo-lead">
                <div style={{ fontSize: 20 }}>🎼</div>
                <div style={{ fontWeight: 800, fontSize: 12, marginTop: 3 }}>主奏旋律</div>
                <div className="ams-hint" style={{ fontSize: 10.5 }}>{instMap[arr.melody_inst]?.name || '钢琴'}（卷帘音符）</div>
                <div className="ams-fader-box">
                  <input className="ams-fader" type="range" min="0" max="1.4" step="0.02"
                    value={(arr.track_mix?.[arr.melody_inst]?.vol ?? 0.78)}
                    onChange={e => updateMix(arr.melody_inst, { vol: Number(e.target.value) })} />
                </div>
                <div style={{ fontSize: 11, color: '#fbbf24', fontWeight: 700 }}>{Math.round((arr.track_mix?.[arr.melody_inst]?.vol ?? 0.78) * 100)}%</div>
                <div className="ams-label" style={{ justifyContent: 'center', fontSize: 10 }}>声像 {Number(arr.track_mix?.[arr.melody_inst]?.pan || 0).toFixed(1)}</div>
                <input type="range" min="-1" max="1" step="0.1" style={{ width: '90%' }}
                  value={arr.track_mix?.[arr.melody_inst]?.pan ?? 0}
                  onChange={e => updateMix(arr.melody_inst, { pan: Number(e.target.value) })} />
                <div className="ams-row mt6" style={{ justifyContent: 'center' }}>
                  <button type="button" className={'ams-btn ams-btn-sm' + (arr.track_mix?.[arr.melody_inst]?.mute ? ' ams-btn-danger' : '')}
                    onClick={() => updateMix(arr.melody_inst, { mute: !arr.track_mix?.[arr.melody_inst]?.mute })}>{arr.track_mix?.[arr.melody_inst]?.mute ? '已静音' : 'M'}</button>
                </div>
              </div>
              {(instruments || []).map(inst => {
                const tm = arr.track_mix?.[inst.id] || { vol: 0.7, pan: 0, mute: false }
                return (
                  <div key={inst.id} className="ams-strip">
                    <div style={{ fontSize: 20 }}>{inst.icon}</div>
                    <div style={{ fontWeight: 700, fontSize: 12, marginTop: 3 }}>{inst.name}</div>
                    <div className="ams-hint" style={{ fontSize: 10.5 }}>{inst.id === arr.melody_inst ? '本曲为主奏轨' : (inst.role === 'drums' ? '节奏打击轨' : inst.role === 'bass' ? '低频贝斯轨' : inst.role === 'pad' ? '铺底声场轨' : '和声伴奏轨')}</div>
                    <div className="ams-fader-box">
                      <input className="ams-fader" type="range" min="0" max="1.4" step="0.02" value={tm.vol} onChange={e => updateMix(inst.id, { vol: Number(e.target.value) })} />
                    </div>
                    <div style={{ fontSize: 11, color: '#22d3ee', fontWeight: 700 }}>{Math.round(tm.vol * 100)}%</div>
                    <div className="ams-label" style={{ justifyContent: 'center', fontSize: 10 }}>声像 {Number(tm.pan || 0).toFixed(1)}</div>
                    <input type="range" min="-1" max="1" step="0.1" style={{ width: '90%' }} value={tm.pan ?? 0} onChange={e => updateMix(inst.id, { pan: Number(e.target.value) })} />
                    <div className="ams-row mt6" style={{ justifyContent: 'center', gap: 4 }}>
                      <button type="button" className={'ams-btn ams-btn-sm' + (tm.mute ? ' ams-btn-danger' : '')}
                        onClick={() => updateMix(inst.id, { mute: !tm.mute })}>{tm.mute ? '已静音' : 'M'}</button>
                      <button type="button" className="ams-btn ams-btn-sm" title="试听音色" onClick={() => previewInstrument(inst.id)}>🔊</button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="ams-card mt12">
            <div className="ams-spread">
              <div>
                <div style={{ fontWeight: 700 }}>试听完整编曲 & 导出工程</div>
                <div className="ams-hint mt6">点「合成整首编曲试听」将由本机多乐器引擎把以上和声、曲式、钢琴卷帘旋律一次性渲染成真实音频，可在第 4 步或第 5 步使用。</div>
              </div>
              <div className="ams-row">
                <button type="button" className="ams-btn" onClick={async () => {
                  try {
                    const r = await post('/api/music/midi', { arrangement: arr })
                    const a = document.createElement('a'); a.href = r.url; a.download = r.filename || 'melody.mid'; document.body.appendChild(a); a.click(); a.remove()
                    toast('MIDI 文件已导出，可导入 Cubase / FL Studio / Logic')
                  } catch (e) { toast(e.message) }
                }}>🎼 导出标准 MIDI (.mid)</button>
                <button type="button" className="ams-btn ams-btn-pri" onClick={onOpenSynthAndPlay}>🎵 合成整首编曲试听</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingChord !== null && (
        <div className="ams-modal-mask" onClick={() => setEditingChord(null)}>
          <div className="ams-modal" onClick={e => e.stopPropagation()}>
            <div className="ams-card-tt">
              <span>选择和弦（当前第 {editingChord + 1} 个）· 点任意和弦即可替换</span>
              <button type="button" className="ams-btn ams-btn-sm" onClick={() => setEditingChord(null)}>关闭</button>
            </div>
            {NOTE_NAMES.map(root => (
              <div key={root} className="ams-row mt8" style={{ flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: 4 }}>
                <div style={{ width: 30, fontWeight: 800, color: '#a5b4fc', flexShrink: 0 }}>{root}</div>
                {SUFFIXES.map(sfx => {
                  const sym = root + sfx
                  return (
                    <button key={sym} type="button" className="ams-chord-pick" style={{ minWidth: 56, padding: '6px 8px' }}
                      onClick={() => { setChordAt(editingChord, sym); previewChord(sym); setEditingChord(null) }}>
                      {sym}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function PianoRollWrapper({ arr, setArr, selSec, onSelectSec }) {
  const [cellW, setCellW] = useState(16)
  const [noteDur, setNoteDur] = useState(2)
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)

  const TOP_MIDI = 84
  const BOT_MIDI = 45
  const ROW_H = 16
  const spb = spbOf(arr)
  const totalSteps = selSec ? Math.max(1, Number(selSec.bars || 4)) * spb : 32
  const rows = TOP_MIDI - BOT_MIDI + 1
  const canvasH = rows * ROW_H
  const canvasW = totalSteps * cellW

  const scalePCs = useMemo(() => {
    const map = { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 }
    const scales = {
      major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], pentatonic_major: [0, 2, 4, 7, 9],
      pentatonic_minor: [0, 3, 5, 7, 10], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10],
    }
    const root = map[arr?.key] ?? 9
    return new Set((scales[arr?.scale] || scales.minor).map(iv => (root + iv) % 12))
  }, [arr?.key, arr?.scale])

  useEffect(() => {
    const m = () => {
      const el = wrapRef.current?.querySelector('.ams-pr-canvas-box')?.parentElement?.parentElement
      const avail = el ? el.clientWidth - 4 : 1000
      setCellW(Math.max(11, Math.min(30, Math.floor(avail / totalSteps))))
    }
    const t = setTimeout(m, 30)
    window.addEventListener('resize', m)
    return () => { clearTimeout(t); window.removeEventListener('resize', m) }
  }, [totalSteps, selSec?.id])

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = canvasW * dpr
    c.height = canvasH * dpr
    const ctx = c.getContext('2d')
    ctx.scale(dpr, dpr)
    for (let r = 0; r < rows; r++) {
      const midi = TOP_MIDI - r
      const inS = scalePCs.has(midi % 12)
      const blk = [1, 3, 6, 8, 10].includes(midi % 12)
      ctx.fillStyle = inS ? (blk ? 'rgba(31,40,72,0.95)' : 'rgba(42,54,92,0.92)') : (blk ? 'rgba(11,15,26,0.95)' : 'rgba(17,22,38,0.92)')
      ctx.fillRect(0, r * ROW_H, canvasW, ROW_H)
      ctx.fillStyle = 'rgba(130,150,220,0.08)'
      ctx.fillRect(0, (r + 1) * ROW_H - 1, canvasW, 1)
    }
    for (let s = 0; s <= totalSteps; s++) {
      const x = s * cellW
      ctx.strokeStyle = s % spb === 0 ? 'rgba(150,165,255,0.48)' : s % 2 === 0 ? 'rgba(150,165,255,0.18)' : 'rgba(150,165,255,0.06)'
      ctx.lineWidth = s % spb === 0 ? 1.4 : 1
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvasH); ctx.stroke()
    }
    const notes = (arr.melody || []).filter(n => n.sec === selSec?.id)
    const col = arr.melody_inst === 'flute' ? '#34d399' : arr.melody_inst === 'lead' ? '#eab308' : '#7c8cff'
    for (const n of notes) {
      const idx = Number(n.step)
      const r = TOP_MIDI - Number(n.midi)
      if (idx < 0 || idx >= totalSteps || r < 0 || r >= rows) continue
      const x = idx * cellW + 1, y = r * ROW_H + 2, w = Math.max(5, Number(n.dur || 1) * cellW - 2)
      const grad = ctx.createLinearGradient(x, y, x + w, y)
      grad.addColorStop(0, col); grad.addColorStop(1, '#38bdf8')
      ctx.fillStyle = grad
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(x, y, w, ROW_H - 4, 4); else ctx.rect(x, y, w, ROW_H - 4)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1; ctx.stroke()
    }
  }, [arr.melody, selSec?.id, totalSteps, cellW, canvasW, canvasH, scalePCs, arr.melody_inst])

  const onCanvasClick = (e) => {
    if (!selSec) return
    const rect = canvasRef.current.getBoundingClientRect()
    const col = Math.floor((e.clientX - rect.left) / cellW)
    const midi = TOP_MIDI - Math.floor((e.clientY - rect.top) / ROW_H)
    if (col < 0 || col >= totalSteps || midi < BOT_MIDI || midi > TOP_MIDI) return
    const hit = (arr.melody || []).find(n => n.sec === selSec.id && col >= n.step && col < (n.step + Number(n.dur || 1)) && Number(n.midi) === midi)
    playTone(midi, 0.42, arr.melody_inst || 'piano', 0.2)
    if (hit) setArr(a => ({ ...a, melody: (a.melody || []).filter(n => n !== hit) }))
    else setArr(a => ({ ...a, melody: [...(a.melody || []), { sec: selSec.id, step: col, dur: Math.min(noteDur, totalSteps - col), midi, vel: 0.82 }] }))
  }

  const regen = async () => {
    if (!selSec) return
    setBusy(true)
    try {
      const r = await post('/api/music/melody/generate', { arrangement: arr, section_id: selSec.id })
      setArr(a => ({ ...a, melody: r.melody || [] }))
      toast('已重新谱写「' + selSec.name + '」的旋律')
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const previewSec = () => {
    if (!selSec) return
    const notes = (arr.melody || []).filter(n => n.sec === selSec.id).map(n => ({ ...n }))
    if (!notes.length) { toast('本段还没有旋律音符，点空白格或 AI 谱写一个吧'); return }
    setPlaying(true)
    previewNotesSequence(notes, arr.bpm, arr.melody_inst || 'piano', () => setPlaying(false))
  }

  if (!selSec) return <div className="ams-card">请先添加曲式段落</div>
  const secCount = (arr.melody || []).filter(n => n.sec === selSec.id).length

  return (
    <div className="ams-card" ref={wrapRef}>
      <div className="ams-row" style={{ justifyContent: 'space-between', gap: 10 }}>
        <div className="ams-pill-group">
          {(arr.sections || []).map(s => (
            <button key={s.id} type="button" className={'ams-pill' + (s.id === selSec.id ? ' on' : '')} onClick={() => onSelectSec(s.id)}>{s.name}</button>
          ))}
        </div>
        <div className="ams-row">
          <span className="ams-hint">时值：</span>
          {[[1, '八分'], [2, '四分'], [4, '二分'], [spb, '整小节']].map(([v, l]) => (
            <button key={v} type="button" className={'ams-pill' + (noteDur === v ? ' on' : '')} onClick={() => setNoteDur(v)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="ams-spread mt8" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="ams-hint">点<b>空白格</b>写音符、点<b>已有音符</b>擦除；左列钢琴键可点击试音。暗底行为调外音。本段已写 <b>{secCount}</b> 个音符。</div>
        <div className="ams-row">
          <button type="button" className="ams-btn ams-btn-sm" disabled={busy} onClick={regen}>{busy ? '谱写中…' : '✨ AI 谱写本段'}</button>
          <button type="button" className="ams-btn ams-btn-sm" onClick={previewSec}>{playing ? '🔊 试听中（再点重播）' : '▶ 试听本段旋律'}</button>
          <button type="button" className="ams-btn ams-btn-sm ams-btn-danger" onClick={() => setArr(a => ({ ...a, melody: (a.melody || []).filter(n => n.sec !== selSec.id) }))}>清空本段</button>
        </div>
      </div>
      <div className="ams-pr-shell">
        <div className="ams-pr-scroll" style={{ maxHeight: 405 }}>
          <div className="ams-pr-inner" style={{ width: 82 + canvasW }}>
            <div className="ams-pr-keys" style={{ height: canvasH }}>
              {Array.from({ length: rows }, (_, r) => {
                const m = TOP_MIDI - r
                const blk = [1, 3, 6, 8, 10].includes(m % 12)
                const isOct = m % 12 === 0
                return (
                  <div key={m} className={'ams-pr-key ' + (blk ? 'black' : 'white')} style={{ height: ROW_H }} onClick={() => playTone(m, 0.45, arr.melody_inst || 'piano', 0.2)}>
                    <span>{isOct ? NOTE_NAMES[0] + (Math.floor(m / 12) - 1) : NOTE_NAMES[m % 12]}</span>
                    <span style={{ opacity: 0.5, fontSize: 9 }}>{m}</span>
                  </div>
                )
              })}
            </div>
            <div className="ams-pr-canvas-box" style={{ width: canvasW, height: canvasH }}>
              <canvas ref={canvasRef} style={{ width: canvasW, height: canvasH, display: 'block', cursor: 'crosshair' }} onClick={onCanvasClick} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
