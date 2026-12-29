import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import CanvasNewFx from './CanvasNewFx.jsx'
import SkillsPanel from './SkillsPanel.jsx'
import AmbientBg from './AmbientBg.jsx'
import { cvOpen, cvNodes } from '../canvasStore.js'
import '../homeShowcase.css'
import '../canvasHomeHeroPro.css'


/* 画布工具栏通用弹层容器：与首页接口弹窗一致的「鼠标移开延迟隐藏」+ 视口空间自适应上下弹出（fixed 定位防父级裁切） */
function SmartPop({ id, menu, setMenu, onToggle, btnClass, btnTitle, btnContent, children }) {
  const wrapRef = useRef(null)
  const btnRef = useRef(null)
  const leaveRef = useRef(null)
  const [pos, setPos] = useState(null)
  const open = menu === id

  const clearLeave = () => { if (leaveRef.current) { clearTimeout(leaveRef.current); leaveRef.current = null } }
  const delayClose = () => { clearLeave(); leaveRef.current = setTimeout(() => { setMenu(null); leaveRef.current = null }, 260) }
  useEffect(() => () => clearLeave(), [])

  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined }
    const compute = () => {
      const wrap = wrapRef.current, btn = btnRef.current
      if (!wrap || !btn) return
      const layer = wrap.querySelector(':scope > .smart-pop-layer')
      const el = layer ? layer.firstElementChild : null
      if (!layer || !el) return
      const need = Math.max(el.offsetHeight, el.scrollHeight)
      const width = el.offsetWidth || 380
      const r = btn.getBoundingClientRect()
      const vh = window.innerHeight, vw = window.innerWidth
      const gap = 8, pad = 12
      const footer = document.querySelector('footer.footer')
      const footerTop = (footer && footer.getBoundingClientRect().bottom >= vh - 4) ? footer.getBoundingClientRect().top : vh
      const safeBottom = Math.min(vh, footerTop)
      const below = safeBottom - r.bottom - 10
      const above = r.top - pad
      const goUp = (below < need || below < 205) && above > below
      const avail = goUp ? above : below
      const overflow = need > avail
      const style = {
        position: 'fixed',
        top: goUp ? 'auto' : Math.round(r.bottom + gap) + 'px',
        bottom: goUp ? Math.round(vh - r.top + gap) + 'px' : 'auto',
        left: 'auto',
        right: 'auto',
        maxHeight: Math.round(Math.max(160, Math.min(need, avail))) + 'px',
        overflowY: overflow ? 'auto' : 'visible',
        visibility: 'visible',
        zIndex: 2200,
      }
      style.width = Math.round(width) + 'px'
      if (id === 'model') {
        style.right = Math.max(pad, Math.round(vw - r.right)) + 'px'
      } else {
        style.left = Math.max(pad, Math.min(Math.round(r.left), Math.round(vw - width - pad))) + 'px'
      }
      setPos(prev => {
        if (!prev || Object.keys(prev).length !== Object.keys(style).length) return style
        for (const k of Object.keys(style)) if (prev[k] !== style[k]) return style
        return prev
      })
    }
    compute()
    const wrap = wrapRef.current
    const layer = wrap ? wrap.querySelector(':scope > .smart-pop-layer') : null
    const panelEl = layer ? layer.firstElementChild : null
    const ro = new ResizeObserver(compute)
    if (panelEl) ro.observe(panelEl)
    const closeOnViewportChange = () => setMenu(null)
    window.addEventListener('resize', closeOnViewportChange)
    window.addEventListener('scroll', closeOnViewportChange, true)
    return () => { ro.disconnect(); window.removeEventListener('resize', closeOnViewportChange); window.removeEventListener('scroll', closeOnViewportChange, true) }
  }, [open, menu])

  const panel = open
    ? <div className="smart-pop-layer" style={pos || { visibility: 'hidden' }} onMouseEnter={clearLeave}>{children}</div>
    : null

  return (
    <div ref={wrapRef} className="cvs-pop-wrap" onMouseEnter={clearLeave} onMouseLeave={delayClose}>
      <button ref={btnRef} type="button" className={btnClass} title={btnTitle} onClick={onToggle}>{btnContent}</button>
      {panel}
    </div>
  )
}

function FeatIcon({ name }) {
  const p = { width: 21, height: 21, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }
  switch (name) {
    case 'split': return <svg {...p}><rect x="3" y="4" width="8" height="16" rx="1.8" /><rect x="13" y="4" width="8" height="16" rx="1.8" /><path d="M7 8v8M17 8v8" strokeOpacity=".55" /></svg>
    case 'nodes': return <svg {...p}><rect x="3" y="4" width="6" height="5.5" rx="1.5" /><rect x="15" y="14.5" width="6" height="5.5" rx="1.5" /><rect x="15" y="3" width="6" height="5" rx="1.5" /><path d="M9 6.8h6M6 9.5v7.8a2 2 0 002 2h7" /></svg>
    case 'cube': return <svg {...p}><path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z" /><path d="M4.3 7.5L12 12l7.7-4.5M12 12v9" /></svg>
    case 'camera': return <svg {...p}><rect x="2.5" y="6.5" width="14" height="11" rx="2.2" /><path d="M16.5 10.5l5-2.8v8.6l-5-2.8" /><circle cx="7" cy="10.5" r="1.4" /></svg>
    case 'panorama': return <svg {...p}><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 15l3.5-4.5 3 3.5 2.5-3 3 4" /><path d="M8 2.5h8M8 21.5h8" /></svg>
    case 'mask': return <svg {...p}><circle cx="10.5" cy="10.5" r="6.5" strokeDasharray="3 2.5" /><circle cx="14.5" cy="13.5" r="6.5" /><path d="M18 3l3 3M21 3l-3 3" opacity="0" /></svg>
    case 'film': return <svg {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" /><path d="M10.5 10l3.5 2-3.5 2z" fill="currentColor" stroke="none" /></svg>
    default: return <svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
  }
}

export default function CanvasHome(P) {
  const [view, setView] = useState(null)
  useEffect(() => {
    if (!view) return
    const h = (e) => { if (e.key === 'Escape') setView(null) }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [view])
  const { Arrow, FEATURES, expertSkills, loadCanvasSkills, skillsBusy, skillsErr, assets, canvases, curAgent, delCanvas, expanded, fileRef, insertText, menu, newCanvas, onPick, ratio, refs, renameCanvas, send, setExpanded, setMenu, setRatio, setRefs, setText, subjects, taRef, text, wrapRef, skillQ, setSkillQ, shownSkills, atCat, setAtCat, atItems, createSubject } = P
  const [renaming, setRenaming] = useState(null)
  const [renameText, setRenameText] = useState('')
  const mine = Array.isArray(canvases) ? canvases.slice().sort((a, b) => (b.at || 0) - (a.at || 0)) : []
  const nodeCountOf = (c) => (typeof c.nodesCount === 'number' ? c.nodesCount : cvNodes(c.id).length)
  const fmtAt = (t) => {
    if (!t) return ''
    const d = new Date(t)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }
  const submitRename = (id) => { if (renameCanvas) renameCanvas(id, renameText); setRenaming(null) }
  const [manualH, setManualH] = useState(null)
  const dragRef = useRef(null)
  useEffect(() => {
    const el = taRef.current
    if (!el) return
    if (!expanded) { el.style.removeProperty('height'); el.style.removeProperty('min-height'); el.style.removeProperty('max-height'); return }
    const calcMaxH = () => {
      const cs = window.getComputedStyle(el)
      let lh = parseFloat(cs.lineHeight)
      if (!lh || Number.isNaN(lh)) lh = 26
      const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      const linesCap = Math.ceil(lh * 15 + pad)
      const foot = document.querySelector('footer.footer')
      const vh = window.innerHeight
      const safeBottom = foot ? Math.min(vh, foot.getBoundingClientRect().top) : vh
      const avail = Math.floor(safeBottom - el.getBoundingClientRect().top - 92)
      return Math.max(120, Math.min(linesCap, avail))
    }
    const applyH = () => {
      // 先临时还原 auto 高度以测量文字真实高度，避免把已撑开的高度误当成内容高度
      el.style.setProperty('height', 'auto', 'important')
      el.style.setProperty('max-height', 'none', 'important')
      const sh = el.scrollHeight
      const maxH = calcMaxH()
      if (manualH) {
        const h = Math.min(maxH, Math.max(120, manualH))
        el.style.setProperty('height', h + 'px', 'important')
        el.style.setProperty('max-height', maxH + 'px', 'important')
        el.style.overflowY = sh > h + 2 ? 'auto' : 'hidden'
        return
      }
      const target = Math.min(maxH, Math.max(150, sh))
      el.style.setProperty('height', target + 'px', 'important')
      el.style.setProperty('max-height', maxH + 'px', 'important')
      el.style.overflowY = sh > target + 2 ? 'auto' : 'hidden'
    }
    applyH()
    let lastW = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lastW) { lastW = el.clientWidth; applyH() }
    })
    ro.observe(el)
    window.addEventListener('resize', applyH)
    return () => { ro.disconnect(); window.removeEventListener('resize', applyH) }
  }, [text, expanded, manualH])
  useEffect(() => () => {
    if (dragRef.current) {
      window.removeEventListener('mousemove', dragRef.current.move)
      window.removeEventListener('mouseup', dragRef.current.up)
    }
  }, [])
  const startGripDrag = (e) => {
    if (!taRef.current) return
    e.preventDefault()
    if (taRef.current) taRef.current.classList.add('is-dragging')
    const startY = e.clientY
    const startH = taRef.current.getBoundingClientRect().height
    const foot = document.querySelector('footer.footer')
    const safeBottom = foot ? Math.min(window.innerHeight, foot.getBoundingClientRect().top) : window.innerHeight
    const maxH = Math.max(120, Math.floor(safeBottom - taRef.current.getBoundingClientRect().top - 92))
    const move = (ev) => {
      const nh = Math.max(110, Math.min(maxH, Math.round(startH + ev.clientY - startY)))
      setManualH(nh)
    }
    const up = () => {
      if (taRef.current) taRef.current.classList.remove('is-dragging')
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      dragRef.current = null
      document.body.style.userSelect = ''
    }
    document.body.style.userSelect = 'none'
    dragRef.current = { move, up }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  return (
    <div className="page cvs-page">
      <AmbientBg fixedVariant="ripple" />
      <div className="cvs-wrap">
        <div className="hero-stage cvs-hero-stage">
          <div className="hero-aurora" aria-hidden="true" />
          <div className="hero-kicker"><i />MISEVA CANVAS STUDIO</div>
          <div className="hero-greet"><span className="hg-grad">把灵感铺开，让画面自己生长</span></div>

          <div className="mode-switch">
            <button className="ms-btn" onClick={() => { location.hash = '#/home' }}>生成</button>
            <button className="ms-btn active"><span className="ms-dot" />画布</button>
          </div>
          <div className="cvs-hero-sub">无限画布 · 多模态素材 · Agent 协作</div>
        </div>

        {/* 顶部：仅新建画布大卡（保留 CanvasNewFx 鼠标移动流光动画） */}
        <div className="cvs-board">
          <div className="cvs-new" onClick={newCanvas} title="新建画布">
            <div className="cvs-dots" />
            <CanvasNewFx />
            <div className="cvs-new-inner">
              <div className="cvs-plus">＋</div>
              <div className="cvs-new-copy">
                <div className="cvs-new-t">新建画布</div>
                <div className="cvs-new-sub">节点自由编排 · 分镜串联 · 多模态 AI 协作</div>
              </div>
            </div>
          </div>
        </div>

        {/* 居中输入框 */}
        <div className="cvs-composer-wrap">
          <div className={'cvs-composer' + (expanded ? ' open' : '')} ref={wrapRef} onClick={() => { if (!expanded) setExpanded(true) }}>
            <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { onPick(e.target.files); e.target.value = '' }} />
            <div className="cvs-input-row">
              <button type="button" className="cvs-upload-btn" title="添加参考图（图生图 / 参考素材）" onClick={e => { e.stopPropagation(); fileRef.current?.click() }}>＋</button>
              <div className="cvs-ta-col">
                {refs.length > 0 && (
                  <div className="cvs-refs">
                    {refs.map((r, i) => (
                      <div className="cvs-ref" key={i} title={r.name}>
                        <img src={r.url} />
                        <button onClick={e => { e.stopPropagation(); setRefs(refs.filter((_, x) => x !== i)) }}>×</button>
                      </div>
                    ))}
                  </div>
                )}
                <textarea ref={taRef} value={text} rows={1}
                  placeholder="输入想法、剧本或上传参考，支持 / 使用技能、@ 添加主体，和 Agent 一起创作"
                  onFocus={() => setExpanded(true)}
                  onChange={e => setText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send()
                    if (e.key === 'Escape') { setExpanded(false); setMenu(null) }
                    if (e.key === '/' && !text) { e.preventDefault(); setMenu('skill') }
                    if (e.key === '@') { setMenu('at') }
                    if (e.key === 'Backspace' && !text && menu) setMenu(null)
                  }} />
              </div>
            </div>
            <div className="cvs-tools">
                <SmartPop id="skill" menu={menu} setMenu={setMenu}
                  btnClass={'cvs-tool' + (menu === 'skill' ? ' on' : '')}
                  onToggle={() => { const next = menu === 'skill' ? null : 'skill'; setMenu(next); if (next) loadCanvasSkills && loadCanvasSkills() }}
                  btnContent="✂ 技能">
                  <SkillsPanel
                    insert={insertText}
                    nav={(v) => { location.hash = '#/' + v }}
                    setPop={(v) => setMenu(v)}
                    setSkillQ={setSkillQ}
                    shownSkills={shownSkills}
                    skillQ={skillQ}
                    loadExpertSkills={loadCanvasSkills}
                    skillsBusy={skillsBusy}
                    skillsErr={skillsErr}
                  />
                </SmartPop>
                <SmartPop id="at" menu={menu} setMenu={setMenu}
                  btnClass={'cvs-tool' + (menu === 'at' ? ' on' : '')}
                  onToggle={() => setMenu(menu === 'at' ? null : 'at')}
                  btnContent="@ 主体">
                  <div className="ct-menu at-panel" onMouseDown={e => e.stopPropagation()}>
                    <div className="at-tabs">
                      {['全部', '角色', '场景', '道具', '产品', '风格', '其他'].map(c => (
                        <button key={c} className={'at-tab' + (atCat === c ? ' active' : '')} onClick={() => setAtCat(c)}>{c}</button>
                      ))}
                    </div>
                    <div className="at-list">
                      {atItems.length ? atItems.map((it) => (
                        <div key={it.id} className="at-item" onClick={() => insertText('@' + it.name + ' ')}>
                          <span className="at-thumb">{it.thumb ? <img src={it.thumb} /> : (it.ic || '🖼')}</span>
                          <span className="at-name">{it.name}</span>
                          <span className="at-cat">{it.cat}</span>
                        </div>
                      )) : <div className="agent-pop-empty">这个分类下还没有主体</div>}
                    </div>
                    <div className="at-create" onClick={createSubject}><span className="at-plus">＋</span> 创建主体</div>
                  </div>
                </SmartPop>
                <div className="cvs-tools-right">
                  <SmartPop id="model" menu={menu} setMenu={setMenu}
                    btnClass="cvs-model"
                    btnTitle="Agent 统一调用「接口配置 → AGENT 模式通用接口」（仅支持 API 模型）"
                    onToggle={() => setMenu(menu === 'model' ? null : 'model')}
                    btnContent={<><span className="cvs-model-dot" /> {curAgent ? curAgent.model : '未配置 AGENT 接口'} <span className="ct-caret">▾</span></>}>
                    <div className="am-menu am-fixed">
                      <div className="am-title">AGENT 模式通用接口</div>
                      {curAgent ? (
                        <div className="am-item active">
                          <span className="am-item-ic">✧</span>
                          <span className="am-item-name">{curAgent.model}</span>
                          <span className="am-item-sub">{curAgent.provider_name}</span>
                          <span className="am-check">✓</span>
                        </div>
                      ) : <div className="am-empty">还没有设置 AGENT 模式通用接口，Agent 模式暂不可用。</div>}
                      <div className="am-foot">所有 Agent / 助手 / 剧本医生 / 短剧助手统一且只能调用此 API 接口（不能使用本机 / 内网模型）</div>
                      <button className="btn small primary" style={{ margin: '8px 10px' }} onClick={() => { setMenu(null); location.hash = '#/settings' }}>去接口配置设置 →</button>
                    </div>
                  </SmartPop>
                  <button className={'cvs-send ag-send ag-send-round ' + (!text.trim() && !refs.length ? 'is-off' : 'is-ready')} disabled={!text.trim() && !refs.length} onClick={send} title="发送给 Agent"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="ag-svg"><path d="M12 19V5"/><path d="M5.5 11.5 12 5l6.5 6.5"/></svg></button>
                </div>
              </div>
            {expanded && (
              <div className="cvs-ta-grip" title="按住往下拖动拉高输入框（双击恢复随文字自动增高）"
                onMouseDown={startGripDrag} onDoubleClick={() => setManualH(null)}>
                <span />
              </div>
            )}
          </div>
        </div>

        <section className="cvs-sec">
          <div className="cvs-sec-h">画布特色功能 <span className="cv-show-sub">画布内置能力一览 · 新建画布后可直接使用</span></div>
          <div className="cvs-feats-grid">
            {FEATURES.map(f => (
              <div key={f.t} className="cv-show-feat">
                <div className="cv-feat-top">
                  <div className="cv-feat-ic"><FeatIcon name={f.ic} /></div>
                  <span className="cv-feat-tag">{f.tag}</span>
                </div>
                <div className="cv-feat-name">{f.t}</div>
                <div className="cv-feat-desc">{f.s}</div>
                <div className="cv-feat-where"><b>使用入口</b><span>{f.where}</span></div>
              </div>
            ))}
          </div>
        </section>

        <section className="cvs-sec cvs-sec-mine">
          <div className="cvs-sec-h">我的画布 <span className="cvs-cnt">{mine.length}</span></div>
          {mine.length ? (
            <div className="cvs-mine">
              {mine.map(c => (
                <div className="cvs-mine-card" key={c.id} title="点击打开这个画布"
                  onClick={() => { if (renaming !== c.id) cvOpen(c.id) }}>
                  {renaming === c.id ? (
                    <input className="cvs-mine-in" autoFocus value={renameText}
                      onChange={e => setRenameText(e.target.value)}
                      onClick={e => e.stopPropagation()}
                      onBlur={() => submitRename(c.id)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') { e.preventDefault(); submitRename(c.id) }
                        if (e.key === 'Escape') { e.preventDefault(); setRenaming(null) }
                      }} />
                  ) : (
                    <div className="cvs-mine-t">{c.title || '未命名画布'}</div>
                  )}
                  <div className="cvs-mine-s">{nodeCountOf(c)} 个节点 · {fmtAt(c.at)}</div>
                  <div className="cvs-mine-acts">
                    <button onClick={e => { e.stopPropagation(); setRenaming(c.id); setRenameText(c.title || '') }}>重命名</button>
                    <button onClick={e => delCanvas(e, c.id)}>删除</button>
                  </div>
                </div>
              ))}
            </div>
          ) : <div className="cvs-empty-line">还没有画布，点上面的「新建画布」开始。</div>}
        </section>

        <section className="cvs-sec cvs-sec-works">
          <div className="cvs-sec-h">画布作品 <span className="cvs-cnt">{assets.length}</span></div>
          {assets.length ? (
            <div className="cvs-works">
              {assets.map(a => (
                <div className="cvs-work" key={a.id} onClick={() => setView(a)}>
                  {(a.kind || 'image') === 'image' && a.url && <img src={a.url} loading="lazy" />}
                  {a.kind === 'video' && a.url && <video src={a.url} muted preload="metadata" />}
                  {a.kind === 'audio' && <div className="cvs-work-aud"><i>♪</i><span>{a.name || a.prompt || '音频'}</span></div>}
                  <div className="cvs-work-t">{a.prompt || a.name || '作品'}</div>
                </div>
              ))}
            </div>
          ) : <div className="cvs-empty-line">生成作品后会出现在这里。</div>}
        </section>
      </div>

      {view && (
        <div className="cvs-viewer" onClick={() => setView(null)}>
          <button className="cvs-viewer-x" onClick={e => { e.stopPropagation(); setView(null) }} title="关闭">×</button>
          <div className="cvs-viewer-body" onClick={e => e.stopPropagation()}>
            {(view.kind || 'image') === 'image' && <img src={view.url} alt={view.prompt || view.name || ''} />}
            {view.kind === 'video' && <video src={view.url} controls autoPlay playsInline />}
            {view.kind === 'audio' && <audio src={view.url} controls autoPlay />}
            <div className="cvs-viewer-t">{view.prompt || view.name || '作品'}</div>
          </div>
        </div>
      )}
    </div>
  )
}
