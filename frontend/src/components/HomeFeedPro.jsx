import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FEED_TABS } from '../homeConstants.js'
import { post, patch, del } from '../api.js'
import { uiTypeConfirm } from '../ui.js'

export const LAYOUT_OPTIONS = [
  { key: 'cinema', label: 'A · 电影海报巨幕', short: '电影巨幕', desc: '毛玻璃氛围底 + 沉浸横版海报' },
  { key: 'bento', label: 'B · Bento 焦点看板', short: 'Bento 看板', desc: '主推大横幅 + 实时数据概览' },
  { key: 'gallery', label: 'C · 3D 立体书廊', short: '3D 书廊', desc: '深空聚光舞台 + 悬浮立体质感' },
  { key: 'classic', label: '经典原版（未改版）', short: '经典原版', desc: '恢复原来的书封翻页样式' },
]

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

function Switcher({ layout, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  const cur = LAYOUT_OPTIONS.find(o => o.key === layout) || LAYOUT_OPTIONS[0]
  return (
    <div className={'fx-switcher' + (open ? ' open' : '')} ref={ref}>
      <button type="button" className="fx-sw-btn" onClick={() => setOpen(o => !o)} title="切换首页下方区域的视觉方案">
        <span className="fx-sw-spark">✦</span><span>{cur.short}</span><span className="fx-sw-caret">▾</span>
      </button>
      {open && (
        <div className="fx-sw-menu">
          <div className="fx-sw-title">选择视觉方案（自动记忆）</div>
          {LAYOUT_OPTIONS.map(o => (
            <button type="button" key={o.key} className={'fx-sw-item' + (layout === o.key ? ' active' : '')}
              onClick={() => { onChange(o.key); setOpen(false) }}>
              <div className="fx-sw-item-t">{o.label}{layout === o.key && <b>✓</b>}</div>
              <div className="fx-sw-item-s">{o.desc}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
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

function NewCardBody({ layout, onClick }) {
  if (layout === 'bento') {
    return (
      <div className="fx-bento-new-inner">
        <div className="fx-bn-badge">CREATE NEW</div>
        <div className="fx-bn-plus">＋</div>
        <div className="fx-bn-title">新建项目</div>
        <div className="fx-bn-sub">开启下一段故事</div>
        <div className="fx-bn-tags"><span>原文</span><span>编剧</span><span>MV</span><span>续卷</span></div>
      </div>
    )
  }
  return (
    <div className={'fx-new-inner ' + layout}>
      <div className="fx-new-orbit"><i /><b>＋</b></div>
      <div className="fx-new-title">新建项目</div>
      <div className="fx-new-sub">上传原文 · AI 编剧 · 整曲 MV · 续卷交接</div>
      <div className="fx-new-pills"><span>原文</span><span>编剧</span><span>MV</span></div>
    </div>
  )
}

export default function HomeFeedPro({ layout, onLayoutChange, ...P }) {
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

  const renderMediaGrid = () => (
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
      {!filtered.length && (
        <div className="fx-empty">
          <div className="fx-empty-ic">✦</div>
          <div className="fx-empty-t">还没有作品</div>
          <div className="fx-empty-s">在上方输入框写下第一句提示词，点发送按钮生成</div>
        </div>
      )}
    </div>
  )

  /* ---------------- 方案 A：电影海报巨幕 ---------------- */
  if (layout === 'cinema') {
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
              <span className="fx-search-ic">⌕</span>
              <input className="fx-search" placeholder={isProj ? '搜索项目名称…' : '搜索作品 / 提示词…'} value={q} onChange={e => setQ(e.target.value)} />
            </div>
            <Switcher layout={layout} onChange={onLayoutChange} />
          </div>
        </div>

        <div className="fx-section-bar">
          <div className="fx-sec-title"><i />{isProj ? '最近项目' : '最近作品'}<span className="fx-count">{list.length}</span></div>
          <div className="fx-sec-hint">悬停卡片查看光影 · 点击右上角 ⋯ 管理封面与置顶</div>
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
                      <div className="fx-cine-cover ph vbook"><i className="fx-vbook-frame"><VerticalTitle name={p.name} /></i><span>MISEVA</span></div>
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
                <NewCardBody layout="cinema" />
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

  /* ---------------- 方案 B：Bento 焦点看板 ---------------- */
  if (layout === 'bento') {
    return (
      <div className="fx-root fx-bento">
        <input ref={upRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onCoverFile} />
        <div className="fx-bento-head">
          <div className="fx-bento-brand">
            <span className="fx-bento-dot" />
            <div><b>创作资产中枢</b><small>ASSET COMMAND</small></div>
          </div>
          <div className="fx-stats">
            <div className="fx-stat"><b>{projects.length}</b><span>项目</span></div>
            <div className="fx-stat"><b>{sumField('scripts')}</b><span>集数</span></div>
            <div className="fx-stat"><b>{sumField('shots')}</b><span>镜头</span></div>
            <div className="fx-stat"><b>{sumField('assets')}</b><span>素材</span></div>
          </div>
          <div className="fx-tools-r">
            <div className="fx-search-wrap">
              <span className="fx-search-ic">⌕</span>
              <input className="fx-search" placeholder={isProj ? '搜索项目…' : '搜索作品…'} value={q} onChange={e => setQ(e.target.value)} />
            </div>
            <Switcher layout={layout} onChange={onLayoutChange} />
          </div>
        </div>
        <div className="fx-bento-tabrow">
          <div className="fx-tabs line">
            {FEED_TABS.map(([k, label]) => (
              <button type="button" key={k} className={'fx-tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{label}<span className="fx-tab-cnt">{k === 'projects' ? projects.length : ''}</span></button>
            ))}
          </div>
        </div>

        {isProj ? (
          <div className="fx-bento-grid">
            {projList.map((p, idx) => (
              <div key={p.id} className={'fx-bcard' + (idx === 0 ? ' hero' : '')} onClick={() => openProject(p)}>
                {p.cover && <div className="fx-bcard-bg" style={{ backgroundImage: `url("${p.cover}")` }} />}
                {idx === 0 ? (
                  <>
                    <div className="fx-bhero-cover-wrap">
                      {p.cover ? <img className="fx-bhero-cover" src={p.cover} alt="" /> : <div className="fx-cine-cover ph vbook"><i className="fx-vbook-frame"><VerticalTitle name={p.name} /></i><span>MISEVA</span></div>}
                    </div>
                    <div className="fx-bhero-body">
                      <div className="fx-bhero-topline">
                        <span className="fx-kind-badge">{p.kind === 'novel' ? '小说改编' : '精选剧本'}</span>
                        {p.pinned ? <span className="fx-pin-badge">📌 已置顶</span> : null}
                        <span className="fx-bhero-focus">FOCUS 01</span>
                      </div>
                      <div className="fx-bhero-name">{p.name || '未命名项目'}</div>
                      <div className="fx-bhero-nums">
                        <div><b>{p.scripts || 0}</b><span>剧集</span></div>
                        <i />
                        <div><b>{p.shots || 0}</b><span>分镜镜头</span></div>
                        <i />
                        <div><b>{p.assets || 0}</b><span>素材资产</span></div>
                      </div>
                      <div className="fx-bhero-cta">继续创作 · 进入导演台 <span>→</span></div>
                    </div>
                    <CardMenu p={p} menuId={menuId} setMenuId={setMenuId} onPickCover={pickCover} onTogglePin={togglePin} onClearCover={clearCover} onDelete={delProject} />
                  </>
                ) : (
                  <>
                    <div className="fx-bcard-cover">
                      {p.cover ? <img src={p.cover} alt="" loading="lazy" /> : <div className="fx-bcard-cover-ph">{(p.name || '剧').slice(0, 2)}</div>}
                    </div>
                    <div className="fx-bcard-body">
                      <div className="fx-bcard-tags"><span>{p.kind === 'novel' ? '小说' : '剧本'}</span>{p.pinned && <em>📌</em>}</div>
                      <div className="fx-bcard-name">{p.name || '未命名项目'}</div>
                      <MetaPills p={p} />
                    </div>
                    <CardMenu p={p} menuId={menuId} setMenuId={setMenuId} onPickCover={pickCover} onTogglePin={togglePin} onClearCover={clearCover} onDelete={delProject} />
                  </>
                )}
              </div>
            ))}
            {openWizard && !kw && (
              <div className={'fx-bcard-new' + (projList.length < 2 ? ' tall' : '')} onClick={openWizard} title="新建项目">
                <NewCardBody layout="bento" />
              </div>
            )}
            {!projList.length && (
              <div className="fx-empty wide"><div className="fx-empty-t">{kw ? '没有匹配的项目' : '还没有项目'}</div><div className="fx-empty-s">点击「新建项目」快速开启创作</div></div>
            )}
          </div>
        ) : renderMediaGrid()}
      </div>
    )
  }

  /* ---------------- 方案 C：3D 立体书廊 ---------------- */
  return (
    <div className="fx-root fx-gallery">
      <input ref={upRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onCoverFile} />
      <div className="fx-gal-glow" />
      <div className="fx-toolbar">
        <div className="fx-tabs glass">
          {FEED_TABS.map(([k, label]) => (
            <button type="button" key={k} className={'fx-tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        <div className="fx-tools-r">
          <div className="fx-search-wrap">
            <span className="fx-search-ic">⌕</span>
            <input className="fx-search" placeholder={isProj ? '搜索项目…' : '搜索作品…'} value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <Switcher layout={layout} onChange={onLayoutChange} />
        </div>
      </div>

      {isProj ? (
        <>
          <div className="fx-gal-intro">
            <span>SPATIAL ARCHIVE</span>
            <b>最近项目展廊</b>
            <em>共 {list.length} 个作品 · 悬停转正欣赏封面</em>
          </div>
          <div className="fx-gal-shelf">
            {projList.map(p => (
              <div className="fx-gal-item" key={p.id} onClick={() => openProject(p)}>
                <div className="fx-gal-bookbox">
                  <div className={'fx-gal-book' + (p.cover ? ' has-cover' : '')}>
                    <div className="fx-gal-spine" />
                    <div className="fx-gal-pages" />
                    <div className="fx-gal-face">
                      {p.cover ? <img src={p.cover} alt={p.name || ''} loading="lazy" /> : <div className="fx-gal-nocover vbook"><i className="fx-vbook-frame"><VerticalTitle name={p.name} /></i><span>MISEVA</span></div>}
                      <div className="fx-gal-sheen" />
                    </div>
                    <span className="fx-gal-kind">{p.kind === 'novel' ? '小说' : '剧本'}</span>
                  </div>
                  <div className="fx-gal-shadow" />
                </div>
                <div className="fx-gal-card-tools" onClick={e => e.stopPropagation()}>
                  <CardMenu p={p} menuId={menuId} setMenuId={setMenuId} onPickCover={pickCover} onTogglePin={togglePin} onClearCover={clearCover} onDelete={delProject} />
                </div>
                {p.pinned ? <div className="fx-gal-pin">📌</div> : null}
                <div className="fx-gal-caption">
                  <div className="fx-gal-name">{p.name || '未命名项目'}</div>
                  <MetaPills p={p} />
                </div>
              </div>
            ))}
            {openWizard && !kw && (
              <div className="fx-gal-item fx-gal-new-item" onClick={openWizard}>
                <div className="fx-gal-newbox"><NewCardBody layout="gallery" /></div>
                <div className="fx-gal-caption center"><div className="fx-gal-name">开启新创作</div><div className="fx-new-hint">4 种启动模式</div></div>
              </div>
            )}
          </div>
          {!projList.length && (
            <div className="fx-empty wide"><div className="fx-empty-t">{kw ? '没有匹配的项目' : '展廊还是空的'}</div><div className="fx-empty-s">新建一个项目，让它出现在展廊中央</div></div>
          )}
        </>
      ) : renderMediaGrid()}
    </div>
  )
}
