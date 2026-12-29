import React, { useEffect, useMemo, useRef, useState } from 'react'
import { get } from '../api.js'
import { toast } from '../ui.js'

const fmtS = (s) => {
  s = Math.max(0, Number(s) || 0)
  const m = Math.floor(s / 60)
  const sec = s - m * 60
  return `${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`
}

export default function StepMaster({ tracks, selId, setSelId, playUrl, currentPlay, onGoMV, runEditAndWait, runMixAndWait }) {
  const [sub, setSub] = useState('edit')
  const track = useMemo(() => tracks.find(t => t.id === selId) || tracks[0] || null, [tracks, selId])

  const [edits, setEdits] = useState(null)
  const [peaks, setPeaks] = useState([])
  const [dur, setDur] = useState(0)
  const [busy, setBusy] = useState(false)
  const [versions, setVersions] = useState([])
  const [latestOut, setLatestOut] = useState(null)
  const waveWrapRef = useRef(null)
  const canvasRef = useRef(null)
  const dragRef = useRef({ active: false, s: 0, e: 0, moved: false })
  const [selRange, setSelRange] = useState([0, 0])
  const audioRef = useRef(null)

  useEffect(() => {
    if (!track) return
    const d = Number(track.duration || 60)
    setDur(d)
    setEdits({
      trim: { start: 0, end: d },
      tempo: { factor: 1, keep_pitch: true },
      pitch: { semitones: 0 },
      gain_db: 0,
      eq: { low: 0, mid: 0, high: 0 },
      fade: { in_sec: 0, out_sec: 1.0 },
      reverb: { amount: 0.12, room: 0.45 },
      normalize: true, reverse: false, karaoke: false,
    })
    setSelRange([0, d])
    setVersions([track])
    get('/api/mv/waveform?asset_id=' + encodeURIComponent(track.id)).then(r => {
      setPeaks(r.peaks || [])
      if (r.duration) {
        setDur(r.duration)
        setEdits(ed => ({ ...ed, trim: { start: 0, end: r.duration } }))
        setSelRange([0, r.duration])
      }
    }).catch(() => setPeaks([]))
  }, [track?.id])

  // 画波形
  useEffect(() => {
    const c = canvasRef.current
    if (!c || !track) return
    const w = waveWrapRef.current?.clientWidth || 900
    const h = 168
    const dpr = window.devicePixelRatio || 1
    c.width = w * dpr; c.height = h * dpr
    c.style.width = w + 'px'; c.style.height = h + 'px'
    const ctx = c.getContext('2d')
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, w, h)
    // 中线
    ctx.strokeStyle = 'rgba(140,155,255,0.14)'
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke()

    const start = edits?.trim?.start || 0
    const end = edits?.trim?.end || dur || 1
    const n = peaks.length || 0
    const barW = w / Math.max(n, 1)
    for (let i = 0; i < n; i++) {
      const tSec = (i / n) * (dur || 1)
      const inSel = tSec >= start && tSec <= end
      const v = Math.max(0.03, Math.min(1, peaks[i]))
      const bh = Math.max(2, v * (h - 26))
      ctx.fillStyle = inSel ? (i % 2 ? 'rgba(103,232,249,0.85)' : 'rgba(129,140,248,0.92)') : 'rgba(90,105,150,0.38)'
      ctx.fillRect(i * barW, (h - bh) / 2, Math.max(1, barW - 1), bh)
    }
    // 遮罩区间外
    const x1 = dur > 0 ? (start / dur) * w : 0
    const x2 = dur > 0 ? (end / dur) * w : w
    ctx.fillStyle = 'rgba(5,8,20,0.55)'
    ctx.fillRect(0, 0, x1, h); ctx.fillRect(x2, 0, Math.max(0, w - x2), h)
    // 裁剪边界线
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(x1, 0); ctx.lineTo(x1, h); ctx.moveTo(x2, 0); ctx.lineTo(x2, h); ctx.stroke()
    // 标尺秒数
    ctx.fillStyle = 'rgba(180,195,240,0.65)'; ctx.font = '10px sans-serif'
    const stepTick = dur > 120 ? 20 : dur > 40 ? 10 : 5
    for (let s = 0; s <= dur; s += stepTick) {
      const x = (s / dur) * w
      ctx.fillText(s + 's', x + 3, 12)
    }
  }, [peaks, edits?.trim?.start, edits?.trim?.end, dur, track?.id])

  const secFromMouse = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return Math.max(0, Math.min(dur || 1, ((e.clientX - r.left) / r.width) * (dur || 1)))
  }
  const onDown = (e) => {
    if (!edits || !dur) return
    const s = secFromMouse(e)
    dragRef.current = { active: true, s, e: s, moved: false }
    setSelRange([s, s])
  }
  const onMove = (e) => {
    if (!dragRef.current.active) return
    const cur = secFromMouse(e)
    const d = dragRef.current
    if (Math.abs(cur - d.s) > 0.2) d.moved = true
    const st = Math.min(d.s, cur), en = Math.max(d.s, cur)
    setSelRange([st, en])
  }
  const onUp = (e) => {
    if (!dragRef.current.active) return
    const d = dragRef.current
    const cur = secFromMouse(e)
    d.active = false
    if (d.moved) {
      const st = +Math.min(d.s, cur).toFixed(2)
      const en = +Math.max(d.s, cur).toFixed(2)
      setEdits(ed => ({ ...ed, trim: { start: st, end: en } }))
      setSelRange([st, en])
    } else {
      // 单击：从点击处试听全曲
      playUrl(track.url, track.name, { startAt: cur, endAt: edits?.trim?.end || dur })
    }
  }

  useEffect(() => {
    return () => { try { if (audioRef.current) audioRef.current.pause() } catch (e) {} }
  }, [])

  const playRange = (startAt, endAt) => {
    if (!track) return
    const a = new Audio(track.url)
    audioRef.current = a
    const h = () => {
      if (a.currentTime >= endAt) { a.pause(); a.removeEventListener('timeupdate', h) }
    }
    a.addEventListener('loadedmetadata', () => { a.currentTime = Math.max(0, startAt) })
    a.addEventListener('timeupdate', h)
    a.play().catch(() => toast('浏览器阻止了自动播放，请再点一次'))
  }

  const applyEdit = async () => {
    if (!track || !edits) return
    if (edits.trim.end - edits.trim.start < 0.1) { toast('裁剪结束时间必须大于开始时间'); return }
    setBusy(true)
    try {
      const nm = (track.name || '音轨').replace(/\.[^.]+$/, '') + '_精修'
      const asset = await runEditAndWait({
        asset_id: track.id, name: nm, format: editFmt,
        edits: {
          trim: edits.trim, tempo: edits.tempo, pitch: edits.pitch, gain_db: edits.gain_db,
          eq: edits.eq, fade: edits.fade, reverb: edits.reverb,
          normalize: edits.normalize, reverse: edits.reverse, karaoke: edits.karaoke,
        },
      })
      toast('✅ 后期成品已生成，可 A/B 对比试听')
      setLatestOut(asset)
      setVersions(vs => [asset, ...vs])
      setSelId(asset.id)
    } catch (e) { toast('后期处理失败：' + e.message) }
    setBusy(false)
  }

  // 多轨混音 state
  const [mixMode, setMixMode] = useState('overlay')
  const [mixRows, setMixRows] = useState([])
  const [mixMaster, setMixMaster] = useState({ eq_low: 0, eq_mid: 0, eq_high: 0, reverb: 0.1, fade_in: 0.2, fade_out: 1.2, normalize: true })
  const [mixName, setMixName] = useState('多轨混音作品')
  const [mixBusy, setMixBusy] = useState(false)
  const [mixOut, setMixOut] = useState(null)
  const [mixFmt, setMixFmt] = useState('mp3')
  const [editFmt, setEditFmt] = useState('mp3')
  const [mixCross, setMixCross] = useState(1.2)

  useEffect(() => {
    if (tracks.length && !mixRows.length) {
      setMixRows([
        { asset_id: tracks[0].id, offset: 0, gain_db: 0, pan: 0, mute: false },
        ...(tracks[1] ? [{ asset_id: tracks[1].id, offset: 0, gain_db: -3, pan: 0, mute: false }] : []),
      ])
    }
  }, [tracks])

  const applyMix = async () => {
    setMixBusy(true)
    try {
      const asset = await runMixAndWait({ name: mixName, mode: mixMode, tracks: mixRows, crossfade: mixCross, master: { ...mixMaster, trim: null }, format: mixFmt })
      toast('✅ 混音成品已导出')
      setMixOut(asset)
    } catch (e) { toast('混音失败：' + e.message) }
    setMixBusy(false)
  }

  return (
    <div>
      <div className="ams-stage-head">
        <div>
          <div className="ams-stage-title">🎚️ 后期剪辑与混音母带</div>
          <div className="ams-stage-desc">非破坏性编辑：每次处理都会生成一个新音频文件，原曲永不覆盖，可随时切回任意版本继续修改。</div>
        </div>
        <div className="ams-subtabs">
          <button type="button" className={'ams-subtab' + (sub === 'edit' ? ' active' : '')} onClick={() => setSub('edit')}>✂️ 单轨精修与母带</button>
          <button type="button" className={'ams-subtab' + (sub === 'mix' ? ' active' : '')} onClick={() => setSub('mix')}>🎛️ 多轨叠加 / 拼接混音</button>
        </div>
      </div>

      {tracks.length === 0 ? (
        <div className="ams-card" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ fontSize: 32 }}>🎧</div>
          <div style={{ fontWeight: 700, fontSize: 15, marginTop: 8 }}>还没有可编辑的音轨</div>
          <div className="ams-hint mt6">请先到「④ 引擎出歌」合成编曲或上传一首本地音乐，再来这里做专业后期。</div>
        </div>
      ) : sub === 'edit' && track && edits && (
        <div>
          <div className="ams-card">
            <div className="ams-spread" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="ams-row">
                <span className="ams-hint">当前音源：</span>
                <select value={track.id} onChange={e => setSelId(e.target.value)} style={{ maxWidth: 300 }}>
                  {tracks.map(t => <option key={t.id} value={t.id}>{t.name}（{Math.round(t.duration)}s）</option>)}
                </select>
                <span className="ams-badge">总长 {dur.toFixed(1)}s</span>
                {selRange[1] - selRange[0] > 0 && (
                  <span className="ams-badge ams-badge-amber">已选 {selRange[0].toFixed(1)}s ~ {selRange[1].toFixed(1)}s</span>
                )}
              </div>
              <div className="ams-row">
                <button type="button" className="ams-btn ams-btn-sm" onClick={() => playRange(edits.trim.start, edits.trim.end)}>▶ 试听选区</button>
                <button type="button" className="ams-btn ams-btn-sm" onClick={() => playRange(0, dur)}>▶ 播放全曲</button>
                <button type="button" className="ams-btn ams-btn-sm" onClick={() => { setEdits(ed => ({ ...ed, trim: { start: 0, end: dur } })); setSelRange([0, dur]) }}>重置选区为全曲</button>
              </div>
            </div>
            <div className="ams-wave-canvas-wrap mt10" ref={waveWrapRef} style={{ cursor: 'crosshair' }}
              onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={() => { if (dragRef.current.active) onUp() }}>
              <canvas ref={canvasRef} />
            </div>
            <div className="ams-spread mt8">
              <span className="ams-hint">在波形上<b>按住左键拖拽</b>即可框选保留区间（亮青色部分）；单击波形可从该秒数开始试听。</span>
              <div className="ams-row">
                <span className="ams-hint">起止秒数：</span>
                <input type="number" step="0.1" min="0" value={edits.trim.start} style={{ width: 86 }} onChange={e => setEdits(ed => ({ ...ed, trim: { ...ed.trim, start: Math.max(0, Number(e.target.value)) } }))} />
                <span>~</span>
                <input type="number" step="0.1" min="0" value={edits.trim.end} style={{ width: 86 }} onChange={e => setEdits(ed => ({ ...ed, trim: { ...ed.trim, end: Number(e.target.value) } }))} />
              </div>
            </div>
          </div>

          <div className="ams-grid-3 mt12">
            <div className="ams-card">
              <div className="ams-card-tt">⏱️ 速度、移调与时间效果</div>
              <div className="ams-slider-line">
                <span>变速不变调</span>
                <input type="range" min="0.5" max="1.8" step="0.05" value={edits.tempo.factor} onChange={e => setEdits(ed => ({ ...ed, tempo: { ...ed.tempo, factor: Number(e.target.value) } }))} />
                <span>{edits.tempo.factor.toFixed(2)}x</span>
              </div>
              <div className="ams-slider-line">
                <span>变调（半音）</span>
                <input type="range" min="-12" max="12" step="1" value={edits.pitch.semitones} onChange={e => setEdits(ed => ({ ...ed, pitch: { semitones: Number(e.target.value) } }))} />
                <span>{edits.pitch.semitones > 0 ? '+' : ''}{edits.pitch.semitones} 半音</span>
              </div>
              <div className="ams-slider-line">
                <span>淡入秒数</span>
                <input type="range" min="0" max="10" step="0.2" value={edits.fade.in_sec} onChange={e => setEdits(ed => ({ ...ed, fade: { ...ed.fade, in_sec: Number(e.target.value) } }))} />
                <span>{edits.fade.in_sec}s</span>
              </div>
              <div className="ams-slider-line">
                <span>淡出秒数</span>
                <input type="range" min="0" max="15" step="0.2" value={edits.fade.out_sec} onChange={e => setEdits(ed => ({ ...ed, fade: { ...ed.fade, out_sec: Number(e.target.value) } }))} />
                <span>{edits.fade.out_sec}s</span>
              </div>
              <div className="ams-row mt12" style={{ gap: 12 }}>
                <label className="ams-row ams-hint" style={{ cursor: 'pointer' }}><input type="checkbox" checked={edits.reverse} onChange={e => setEdits(ed => ({ ...ed, reverse: e.target.checked }))} /> 倒放效果</label>
                <label className="ams-row ams-hint" style={{ cursor: 'pointer' }}><input type="checkbox" checked={edits.karaoke} onChange={e => setEdits(ed => ({ ...ed, karaoke: e.target.checked }))} /> 消人声(K歌伴奏近似)</label>
              </div>
              <div className="ams-hint mt10">提示：变调 ±12 半音相当于升降一个八度；升降 ±2~3 半音可用于把歌曲改成更适合自己嗓音的调。</div>
            </div>

            <div className="ams-card">
              <div className="ams-card-tt">🎛️ 均衡 EQ / 卷积混响 / 响度</div>
              <div className="ams-slider-line">
                <span>低频 EQ</span>
                <input type="range" min="-12" max="12" step="0.5" value={edits.eq.low} onChange={e => setEdits(ed => ({ ...ed, eq: { ...ed.eq, low: Number(e.target.value) } }))} />
                <span>{edits.eq.low} dB</span>
              </div>
              <div className="ams-slider-line">
                <span>中频 EQ</span>
                <input type="range" min="-12" max="12" step="0.5" value={edits.eq.mid} onChange={e => setEdits(ed => ({ ...ed, eq: { ...ed.eq, mid: Number(e.target.value) } }))} />
                <span>{edits.eq.mid} dB</span>
              </div>
              <div className="ams-slider-line">
                <span>高频 EQ</span>
                <input type="range" min="-12" max="12" step="0.5" value={edits.eq.high} onChange={e => setEdits(ed => ({ ...ed, eq: { ...ed.eq, high: Number(e.target.value) } }))} />
                <span>{edits.eq.high} dB</span>
              </div>
              <div className="ams-slider-line">
                <span>混响湿声</span>
                <input type="range" min="0" max="0.65" step="0.02" value={edits.reverb.amount} onChange={e => setEdits(ed => ({ ...ed, reverb: { ...ed.reverb, amount: Number(e.target.value) } }))} />
                <span>{Math.round(edits.reverb.amount * 100)}%</span>
              </div>
              <div className="ams-slider-line">
                <span>房间大小</span>
                <input type="range" min="0.1" max="1" step="0.05" value={edits.reverb.room} onChange={e => setEdits(ed => ({ ...ed, reverb: { ...ed.reverb, room: Number(e.target.value) } }))} />
                <span>{Math.round(edits.reverb.room * 100)}%</span>
              </div>
              <div className="ams-slider-line">
                <span>增益 dB</span>
                <input type="range" min="-12" max="12" step="0.5" value={edits.gain_db} onChange={e => setEdits(ed => ({ ...ed, gain_db: Number(e.target.value) }))} />
                <span>{edits.gain_db} dB</span>
              </div>
              <label className="ams-row ams-hint mt10" style={{ cursor: 'pointer' }}><input type="checkbox" checked={edits.normalize} onChange={e => setEdits(ed => ({ ...ed, normalize: e.target.checked }))} /> 峰值响度归一化到 -1dB（防削波爆音，推荐）</label>
            </div>

            <div className="ams-card">
              <div className="ams-card-tt">📦 导出设置与版本链</div>
              <div className="ams-label">导出格式（320kbps 高音质 / 无损）</div>
              <div className="ams-pill-group">
                {[['mp3', 'MP3 320k'], ['wav', 'WAV 无损'], ['flac', 'FLAC 无损']].map(([v, l]) => (
                  <button key={v} type="button" className={'ams-pill' + (editFmt === v ? ' on' : '')} onClick={() => setEditFmt(v)}>{l}</button>
                ))}
              </div>
              <button type="button" className="ams-btn ams-btn-pri mt12" style={{ width: '100%', justifyContent: 'center', padding: 11 }} disabled={busy} onClick={applyEdit}>
                {busy ? '正在处理音频…' : '🔥 应用以上效果生成成品'}
              </button>
              <div className="ams-label mt12">处理版本链（点击切换基准音源）：</div>
              <div style={{ maxHeight: 122, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {versions.map(v => (
                  <button key={v.id} type="button" className={'ams-btn ams-btn-sm' + (v.id === track.id ? ' ams-pill on' : '')}
                    style={{ justifyContent: 'space-between' }} onClick={() => setSelId(v.id)}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 185 }}>{v.name}</span>
                    <span style={{ opacity: 0.7 }}>{Math.round(v.duration || 0)}s</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {latestOut && (
            <div className="ams-card mt12">
              <div className="ams-grid-2">
                <div>
                  <div className="ams-label" style={{ marginTop: 0 }}>A · 参考原音源</div>
                  <audio controls src={track.url} style={{ width: '100%', height: 36 }} />
                </div>
                <div>
                  <div className="ams-label" style={{ marginTop: 0, color: '#22d3ee' }}>B · 最新精修成品（{latestOut.duration}s）</div>
                  <audio controls src={latestOut.url} style={{ width: '100%', height: 36 }} />
                  <div className="ams-row mt8">
                    <button type="button" className="ams-btn ams-btn-sm ams-btn-cyan" onClick={() => onGoMV(latestOut.id)}>🎬 用成品去 MV 工作室</button>
                    <a className="ams-btn ams-btn-sm" href={latestOut.url} download={latestOut.name}>⬇ 下载成品</a>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {sub === 'mix' && tracks.length > 0 && (
        <div className="ams-grid-2" style={{ gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)' }}>
          <div className="ams-card">
            <div className="ams-spread" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="ams-pill-group">
                <button type="button" className={'ams-pill' + (mixMode === 'overlay' ? ' on' : '')} onClick={() => setMixMode('overlay')}>多轨叠加混音（同时发声）</button>
                <button type="button" className={'ams-pill' + (mixMode === 'concat' ? ' on' : '')} onClick={() => setMixMode('concat')}>首尾拼接串烧（连成一首）</button>
              </div>
              <button type="button" className="ams-btn ams-btn-sm" onClick={() => setMixRows(rs => [...rs, { asset_id: tracks[0].id, offset: 0, gain_db: 0, pan: 0, mute: false }])}>+ 加一条音轨</button>
            </div>
            <div className="ams-row mt12 ams-hint" style={{ padding: '0 8px', fontSize: 11 }}>
              <span style={{ flex: 1.5 }}>选择曲目</span>
              <span style={{ width: 84 }}>{mixMode === 'overlay' ? '起始偏移(秒)' : '(拼接忽略)'}</span>
              <span style={{ width: 90 }}>增益(dB)</span>
              <span style={{ width: 90 }}>声像</span>
            </div>
            {mixRows.map((r, i) => (
              <div className="ams-mix-track-row" key={i}>
                <select value={r.asset_id} onChange={e => setMixRows(rs => rs.map((x, k) => k === i ? { ...x, asset_id: e.target.value } : x))}>
                  {tracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <input type="number" step="0.5" min="0" disabled={mixMode === 'concat'} value={r.offset} onChange={e => setMixRows(rs => rs.map((x, k) => k === i ? { ...x, offset: Number(e.target.value) } : x))} />
                <input type="number" step="1" min="-40" max="12" value={r.gain_db} onChange={e => setMixRows(rs => rs.map((x, k) => k === i ? { ...x, gain_db: Number(e.target.value) } : x))} />
                <input type="range" min="-1" max="1" step="0.1" disabled={mixMode === 'concat'} value={r.pan} onChange={e => setMixRows(rs => rs.map((x, k) => k === i ? { ...x, pan: Number(e.target.value) } : x))} />
                <button type="button" className={'ams-btn ams-btn-sm' + (r.mute ? ' ams-btn-danger' : '')} onClick={() => setMixRows(rs => rs.map((x, k) => k === i ? { ...x, mute: !x.mute } : x))}>{r.mute ? '静音' : '开'}</button>
                <button type="button" className="ams-btn ams-btn-sm" onClick={() => setMixRows(rs => rs.filter((_, k) => k !== i))}>×</button>
              </div>
            ))}
            {mixMode === 'concat' && (
              <div className="ams-label mt10">相邻段落交叉淡化秒数（避免硬切咔哒声）：{mixCross}s
                <input type="range" min="0" max="5" step="0.2" value={mixCross} onChange={e => setMixCross(Number(e.target.value))} />
              </div>
            )}
          </div>

          <div className="ams-card">
            <div className="ams-card-tt">母带总线与导出</div>
            <input type="text" value={mixName} onChange={e => setMixName(e.target.value)} placeholder="混音作品名" style={{ width: '100%' }} />
            <div className="ams-slider-line"><span>总线低频</span><input type="range" min="-8" max="8" step="0.5" value={mixMaster.eq_low} onChange={e => setMixMaster(m => ({ ...m, eq_low: Number(e.target.value) }))} /><span>{mixMaster.eq_low}dB</span></div>
            <div className="ams-slider-line"><span>总线高频</span><input type="range" min="-8" max="8" step="0.5" value={mixMaster.eq_high} onChange={e => setMixMaster(m => ({ ...m, eq_high: Number(e.target.value) }))} /><span>{mixMaster.eq_high}dB</span></div>
            <div className="ams-slider-line"><span>空间混响</span><input type="range" min="0" max="0.5" step="0.02" value={mixMaster.reverb} onChange={e => setMixMaster(m => ({ ...m, reverb: Number(e.target.value) }))} /><span>{Math.round(mixMaster.reverb * 100)}%</span></div>
            <div className="ams-pill-group mt10">
              {['mp3', 'wav', 'flac'].map(f => <button key={f} type="button" className={'ams-pill' + (mixFmt === f ? ' on' : '')} onClick={() => setMixFmt(f)}>{f.toUpperCase()}</button>)}
            </div>
            <button type="button" className="ams-btn ams-btn-pri mt12" style={{ width: '100%', justifyContent: 'center' }} disabled={mixBusy} onClick={applyMix}>{mixBusy ? '混音渲染中…' : '🎚️ 导出多轨混音成品'}</button>
            {mixOut && (
              <div className="mt12">
                <div className="ams-hint" style={{ color: '#22d3ee', marginBottom: 6 }}>✅ {mixOut.name}（{mixOut.duration}s）</div>
                <audio controls src={mixOut.url} style={{ width: '100%', height: 36 }} />
                <div className="ams-row mt8">
                  <button type="button" className="ams-btn ams-btn-sm ams-btn-cyan" onClick={() => onGoMV(mixOut.id)}>🎬 去做 MV</button>
                  <a className="ams-btn ams-btn-sm" href={mixOut.url} download={mixOut.name}>⬇ 下载</a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
