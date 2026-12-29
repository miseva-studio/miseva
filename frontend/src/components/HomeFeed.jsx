import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FEED_TABS } from '../homeConstants.js'
import { post, patch, del } from '../api.js'
import { uiTypeConfirm } from '../ui.js'
import '../homeFeedPro.css'

function readCover(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onerror = () => reject(new Error('读取图片失败'))
    fr.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('图片解析失败'))
      img.onload = () => {
        const max = 1200
        let w = img.width, h = img.height
        if (Math.max(w, h) > max) { const k = max / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k) }
        const cv = document.createElement('canvas')
        cv.width = w; cv.height = h
        cv.getContext('2d').drawImage(img, 0, 0, w, h)
        resolve(cv.toDataURL('image/jpeg', 0.9))
      }
      img.src = fr.result
    }
    fr.readAsDataURL(file)
  })
}

/* 右上角更多菜单（Portal 到 body，fixed 定位不被卡片圆角裁切；接口逻辑与原版一致） */
function CardMenu({ p, menuId, setMenuId, onPickCover, onTogglePin, onClearCover, onDelete }) {
  const open = menuId === p.id
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const btnRef = useRef(null)
  const openMenu = (e) => {
    e.stopPropagation()
    if (open) { setMenuId(''); return }
    const r = e.currentTarget.getBoundingClientRect()
    setPos({ top: Math.min(r.bottom + 6, window.innerHeight - 185), left: Math.min(r.right - 152, window.innerWidth - 164) })
    setMenuId(p.id)
  }
  return (
    <>
      <button type="button" ref={btnRef} className={'fx-menu-btn fx-menu-btn-ui' + (open ? ' on' : '')} title="更多操作" onClick={openMenu}>⋯</button>
      {open && createPortal(
        <div className="fx-menu" style={{ top: pos.top, left: pos.left }} onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
          <button type="button" className="fx-mi" onClick={e => { e.stopPropagation(); onTogglePin(p) }}>{p.pinned ? '取消置顶' : '置顶项目'}</button>
          <button type="button" className="fx-mi" onClick={e => { e.stopPropagation(); onPickCover(e, p) }}>{p.cover ? '修改封面' : '上传封面'}</button>
          {p.cover && <button type="button" className="fx-mi danger" onClick={e => { e.stopPropagation(); onClearCover(p) }}>删除封面</button>}
          <button type="button" className="fx-mi danger" onClick={e => { e.stopPropagation(); onDelete(p) }}>{p.kind === 'novel' ? '删除小说' : '删除剧本'}</button>
        </div>, document.body
      )}
    </>
  )
}

function MetaPills({ p }) {
  const items = []
  if (p.scripts) items.push(<span key="s"><b>{p.scripts}</b> 集</span>)
  if (p.shots) items.push(<span key="j"><b>{p.shots}</b> 镜头</span>)
  if (p.assets) items.push(<span key="a"><b>{p.assets}</b> 素材</span>)
  if (!items.length) items.push(<span key="empty">待创作</span>)
  return <div className="fx-meta-pills">{items}</div>
}

function VerticalTitle({ name }) {
  const raw = String(name || '未命名项目').split(/[（(]/)[0].trim() || '未命名项目'
  const chars = raw.slice(0, 8).split('')
  return <div className="fx-vchars">{chars.map((ch, i) => <span key={i}>{ch}</span>)}</div>
}


/* ---------------- 非项目 Tab 预览占位（纯前端展示，不写数据库；有真实作品自动替换） ---------------- */
const PH_SCENES = [
  { c1: '#1e3a8a', c2: '#38bdf8', sun: '#fde68a', m1: '#1e3a8a', m2: '#172554', title: '山水侠客 · 概念分镜', size: '1920×1080' },
  { c1: '#4c1d95', c2: '#ec4899', sun: '#fbcfe8', m1: '#3b0764', m2: '#1e1b4b', title: '暮色仙城 · 氛围主视觉', size: '2048×1152' },
  { c1: '#7c2d12', c2: '#f59e0b', sun: '#fef3c7', m1: '#9a3412', m2: '#431407', title: '大漠孤城 · 史诗广角', size: '1920×1080' },
  { c1: '#0f766e', c2: '#2dd4bf', sun: '#ecfeff', m1: '#115e59', m2: '#042f2e', title: '青绿竹林 · 光影空镜', size: '1536×864' },
  { c1: '#312e81', c2: '#818cf8', sun: '#e0e7ff', m1: '#3730a3', m2: '#0f172a', title: '星夜剑冢 · 特效镜头', size: '1920×1080' },
  { c1: '#581c87', c2: '#c084fc', sun: '#fae8ff', m1: '#6b21a8', m2: '#1e1b4b', title: '霓裳幻境 · 角色海报', size: '1080×1440' },
  { c1: '#1e293b', c2: '#64748b', sun: '#f8fafc', m1: '#334155', m2: '#0f172a', title: '雪落长街 · 电影质感', size: '1920×1080' },
  { c1: '#0e7490', c2: '#67e8f9', sun: '#ffffff', m1: '#155e75', m2: '#083344', title: '云海仙山 · 全景俯瞰', size: '1920×1080' },
]
const PH_VIDEOS = [
  { c1: '#1e3a8a', c2: '#38bdf8', dur: '00:05', tag: '打斗分镜', title: '示例 · 长街对决运镜片段 01' },
  { c1: '#4c1d95', c2: '#ec4899', dur: '00:04', tag: '缓推特写', title: '示例 · 角色回眸眼神特写 02' },
  { c1: '#7c2d12', c2: '#f59e0b', dur: '00:06', tag: '横移跟拍', title: '示例 · 竹林穿行跟拍镜头 03' },
  { c1: '#0f766e', c2: '#2dd4bf', dur: '00:05', tag: '环绕运镜', title: '示例 · 围绕主体小幅环绕 04' },
  { c1: '#312e81', c2: '#818cf8', dur: '00:03', tag: '剑气特效', title: '示例 · 剑气破空特效短镜 05' },
  { c1: '#1e293b', c2: '#94a3b8', dur: '00:08', tag: '固定对话', title: '示例 · 固定机位对话镜头 06' },
  { c1: '#0e7490', c2: '#67e8f9', dur: '00:04', tag: '缓拉全景', title: '示例 · 云海仙境缓拉全景 07' },
  { c1: '#581c87', c2: '#c084fc', dur: '00:05', tag: '动作复刻', title: '示例 · 动作模仿武打片段 08' },
]
const PH_AUDIOS = [
  { title: '示例 · 主题曲古风男声小样', sub: '武侠风 · BPM 92 · 男声独唱', dur: '03:24', c1: '#6c7cff', c2: '#a855f7', active: 14 },
  { title: '示例 · 客栈打斗紧张配乐', sub: '纯音乐 · 弦乐鼓点 · 紧张推进', dur: '01:48', c1: '#f59e0b', c2: '#ef4444', active: 9 },
  { title: '示例 · 女主角色配音旁白', sub: '画外音 · 温柔清冷音色 · 第 1 集', dur: '00:32', c1: '#38bdf8', c2: '#818cf8', active: 22 },
  { title: '示例 · 片尾情绪升华插曲', sub: '钢琴弦乐 · 悲怆大气 · 完整版', dur: '04:05', c1: '#ec4899', c2: '#8b5cf6', active: 18 },
  { title: '示例 · 动作音效合辑（剑鸣）', sub: '音效包 · 金属出鞘 · 12 段', dur: '00:45', c1: '#14b8a6', c2: '#38bdf8', active: 7 },
  { title: '示例 · 雨夜氛围环境音', sub: '环境声 · 屋檐雨滴 · 循环底噪', dur: '05:00', c1: '#64748b', c2: '#334155', active: 12 },
]

function SceneArt({ c1, c2, sun = '#fff', uid }) {
  return (
    <svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" style={{ width: '100%', height: '100%', display: 'block' }}>
      <defs>
        <linearGradient id={`sky-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c1} />
          <stop offset="100%" stopColor={c2} />
        </linearGradient>
        <radialGradient id={`glow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={sun} stopOpacity="0.85" />
          <stop offset="100%" stopColor={sun} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="240" fill={`url(#sky-${uid})`} />
      <circle cx="272" cy="78" r="74" fill={`url(#glow-${uid})`} />
      <circle cx="272" cy="78" r="28" fill={sun} opacity="0.92" />
      <path d="M0 155 L70 102 L135 148 L205 88 L285 152 L345 112 L400 150 L400 240 L0 240 Z" fill={c1} opacity="0.55" />
      <path d="M0 186 L58 142 L120 176 L186 130 L262 182 L330 148 L400 188 L400 240 L0 240 Z" fill={c1} opacity="0.8" />
      <path d="M0 212 Q60 186 130 204 T280 198 T400 210 L400 240 L0 240 Z" fill="#0b1020" opacity="0.55" />
    </svg>
  )
}

function WaveBars({ seed = 1 }) {
  const bars = []
  for (let i = 0; i < 34; i++) {
    const h = 8 + Math.abs(Math.sin(i * 1.7 + seed) * Math.cos(i * 0.6)) * 26
    bars.push(<i key={i} style={{ height: Math.round(h) + 'px' }} />)
  }
  return <div className="fx-wave">{bars}</div>
}

function renderPlaceholders(tab) {
  if (tab === 'image') {
    return (
      <div className="fx-media-grid">
        {PH_SCENES.map((s, idx) => (
          <div className="fx-media-card fx-ph-card" key={idx}>
            <div className="fx-media-art fx-ph-art">
              <SceneArt c1={s.c1} c2={s.c2} sun={s.sun} uid={`i${idx}`} />
              <span className="fx-ph-badge">图片占位</span>
              <span className="fx-ph-size">{s.size}</span>
            </div>
            <div className="fx-media-cap"><span>{s.title}</span><i>✦</i></div>
          </div>
        ))}
      </div>
    )
  }
  if (tab === 'video') {
    return (
      <div className="fx-media-grid">
        {PH_VIDEOS.map((v, idx) => (
          <div className="fx-media-card fx-ph-card" key={idx}>
            <div className="fx-media-art fx-ph-art">
              <SceneArt c1={v.c1} c2={v.c2} uid={`v${idx}`} />
              <div className="fx-ph-vignette" />
              <span className="fx-ph-badge">视频占位</span>
              <span className="fx-ph-tag">{v.tag}</span>
              <div className="fx-ph-play"><span>▶</span></div>
              <div className="fx-ph-bar"><i style={{ width: `${28 + idx * 9}%` }} /></div>
              <span className="fx-ph-time">{v.dur}</span>
            </div>
            <div className="fx-media-cap"><span>{v.title}</span><i>▶</i></div>
          </div>
        ))}
      </div>
    )
  }
  return (
    <div className="fx-audio-ph-grid">
      {PH_AUDIOS.map((a, idx) => (
        <div className="fx-audio-ph-card" key={idx}>
          <div className="fx-audio-cover" style={{ background: `linear-gradient(135deg, ${a.c1}, ${a.c2})` }}>
            <span>♪</span>
          </div>
          <div className="fx-audio-main">
            <div className="fx-audio-top">
              <div className="fx-audio-title">{a.title}</div>
              <span className="fx-ph-mini">音频占位</span>
            </div>
            <div className="fx-audio-sub">{a.sub}</div>
            <div className="fx-audio-bottom">
              <span className="fx-audio-play" style={{ background: `linear-gradient(135deg, ${a.c1}, ${a.c2})` }}>▶</span>
              <WaveBars seed={idx + 1} />
              <span className="fx-audio-dur">{a.dur}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
renderPlaceholders.tab = 'image'

export default function HomeFeed(P) {
  const { filtered, q, setQ, setTab, tab, projects = [], pid, setProject, now, openWizard } = P
  const [busy, setBusy] = useState('')
  const [menuId, setMenuId] = useState('')
  const upRef = useRef(null)
  const upPid = useRef('')

  useEffect(() => {
    if (!menuId) return
    const h = (e) => { if (!(e.target.closest && e.target.closest('.fx-menu, .fx-menu-btn-ui'))) setMenuId('') }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [menuId])

  const isProj = tab === 'projects'
  const kw = q.trim().toLowerCase()
  const projList = isProj ? projects.filter(p => !kw || (p.name || '').toLowerCase().includes(kw)) : []
  const list = isProj ? projList : filtered

  const sumField = (f) => projects.reduce((acc, p) => acc + (Number(p[f]) || 0), 0)

  const pickCover = (e, p) => {
    e.stopPropagation()
    setMenuId('')
    upPid.current = p.id
    upRef.current?.click()
  }
  const onCoverFile = async (e) => {
    const f = (e.target.files || [])[0]
    e.target.value = ''
    if (!f || !upPid.current) return
    setBusy(upPid.current)
    try {
      const data = await readCover(f)
      const r = await post('/api/uploads/image', { data, name: f.name || 'cover.jpg' })
      if (r && r.url) {
        await patch('/api/projects/' + encodeURIComponent(upPid.current), { cover: r.url })
        now && now()
      }
    } catch (err) {}
    setBusy('')
  }
  const togglePin = async (p) => {
    setMenuId('')
    try { await patch('/api/projects/' + encodeURIComponent(p.id), { pinned: p.pinned ? 0 : 1 }); now && now() } catch (err) {}
  }
  const clearCover = async (p) => {
    setMenuId('')
    try { await patch('/api/projects/' + encodeURIComponent(p.id), { cover: '' }); now && now() } catch (err) {}
  }
  const openProject = (p) => {
    if (setProject) setProject(p.id)
    location.hash = '#/project?mod=script'
  }
  const delProject = async (p) => {
    setMenuId('')
    const label = p.kind === 'novel' ? '删除小说' : '删除剧本'
    const pname = p.name || '未命名项目'
    const ok = await uiTypeConfirm(`确定彻底${label}「${pname}」吗？关联项目库（文档 / 文件夹 / 历史版本）、剧本 / 分镜 / 素材文件 / 画布 / 任务，以及该项目和关联项目库的全部会话记录与消息将一并删除，不可恢复。`, pname, label)
    if (!ok) return
    try {
      const r = await del(`/api/projects/${encodeURIComponent(p.id)}?confirm_name=${encodeURIComponent(pname)}`)
      const killed = (r && r.deleted_kb_ids) || []
      try {
        const curKb = localStorage.getItem('aistudio_chat_kb') || ''
        if (curKb && killed.includes(curKb)) localStorage.removeItem('aistudio_chat_kb')
      } catch (e) {}
      if (pid === p.id && setProject) setProject('')
      now && now()
    } catch (err) { alert('删除失败：' + (err.message || err)) }
  }

  const renderMediaGrid = () => {
    const hasReal = filtered.length > 0
    if (hasReal) {
      return (
        <div className="fx-media-grid">
          {filtered.map(a => (
            <div className="fx-media-card" key={a.id} onClick={() => window.open(a.url, '_blank')}>
              <div className="fx-media-art">
                {(a.kind || 'image') === 'image' && <img src={a.url} loading="lazy" alt="" />}
                {a.kind === 'video' && <video src={a.url} muted preload="metadata" />}
                {a.kind === 'audio' && <div className="fx-media-audio">♪</div>}
              </div>
              <div className="fx-media-cap"><span>{a.prompt || a.name || '作品'}</span><i>↗</i></div>
            </div>
          ))}
        </div>
      )
    }
    return renderPlaceholders(tab)
  }

  return (
    <div className="fx-root fx-cinema">
      <input ref={upRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onCoverFile} />
      <div className="fx-toolbar">
        <div className="fx-tabs">
          {FEED_TABS.map(([k, label]) => (
            <button type="button" key={k} className={'fx-tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        <div className="fx-tools-r">
          <div className="fx-search-wrap">
            <span className="fx-search-ic"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg></span>
            <input className="fx-search" placeholder={isProj ? '搜索项目名称…' : '搜索作品 / 提示词…'} value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="fx-section-bar">
        <div className="fx-sec-title"><i />{isProj ? '最近项目' : '最近作品'}<span className="fx-count">{!isProj && !filtered.length ? '预览' : list.length}</span></div>
        {!isProj && !filtered.length ? <div className="fx-sec-hint">当前展示预览占位效果 · 生成作品后会自动替换为真实作品</div> : null}
      </div>

      {isProj ? (
        <div className="fx-cinema-grid">
          {projList.map(p => (
            <div className="fx-cine-card" key={p.id} onClick={() => openProject(p)}>
              {p.cover && <div className="fx-cine-bg" style={{ backgroundImage: `url("${p.cover}")` }} />}
              <div className="fx-cine-shade" />
              <div className="fx-cine-top">
                <div className="fx-cine-badges">
                  <span className="fx-kind-badge">{p.kind === 'novel' ? '小说 IP' : '剧本项目'}</span>
                  {p.pinned ? <span className="fx-pin-badge">置顶</span> : null}
                </div>
                <CardMenu p={p} menuId={menuId} setMenuId={setMenuId} onPickCover={pickCover} onTogglePin={togglePin} onClearCover={clearCover} onDelete={delProject} />
              </div>
              <div className="fx-cine-body">
                <div className="fx-cine-stage">
                  {busy === p.id ? (
                    <div className="fx-cine-cover-ph">上传中…</div>
                  ) : p.cover ? (
                    <img className="fx-cine-cover" src={p.cover} alt={p.name || ''} loading="lazy" />
                  ) : (
                    <div className="fx-3d-bookbox">
                      <div className="fx-3d-halo" />
                      <div className="fx-3d-shadow" />
                      <div className="fx-3d-book">
                        <div className="fx-3d-spine" />
                        <div className="fx-3d-pages" />
                        <div className="fx-3d-face">
                          <div className="fx-3d-nocover">
                            <i className="fx-vbook-frame"><VerticalTitle name={p.name} /></i>
                            <span>MISEVA</span>
                          </div>
                          <div className="fx-3d-sheen" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div className="fx-cine-info">
                  <div className="fx-cine-name" title={p.name}>{p.name || '未命名项目'}</div>
                  <MetaPills p={p} />
                  <span className="fx-cine-enter">进入项目 <b>→</b></span>
                </div>
              </div>
            </div>
          ))}
          {openWizard && !kw && (
            <div className="fx-cine-new" onClick={openWizard} title="新建项目">
              <div className="fx-new-inner cinema">
                <div className="fx-new-orbit"><i /><b>＋</b></div>
                <div className="fx-new-title">新建项目</div>
                <div className="fx-new-sub">上传原文 · AI 编剧 · 整曲 MV · 续卷交接</div>
                <div className="fx-new-pills"><span>原文</span><span>编剧</span><span>MV</span></div>
              </div>
            </div>
          )}
          {!projList.length && (
            <div className="fx-empty wide"><div className="fx-empty-t">{kw ? '没有匹配的项目' : '还没有项目'}</div><div className="fx-empty-s">换个关键词试试，或点击下方新建项目</div></div>
          )}
        </div>
      ) : renderMediaGrid()}
    </div>
  )
}
