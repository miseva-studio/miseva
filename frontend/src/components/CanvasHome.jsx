import React, { useEffect, useState } from 'react'
import CanvasNewFx from './CanvasNewFx.jsx'
import { useAutoGrow } from '../autoGrow.js'
import { cvOpen, cvNodes } from '../canvasStore.js'
import '../homeShowcase.css'
import '../canvasHomeHeroPro.css'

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
  const { Arrow, FEATURES, expertSkills, loadCanvasSkills, skillsBusy, skillsErr, assets, canvases, curAgent, delCanvas, expanded, fileRef, insertText, menu, newCanvas, onPick, ratio, refs, renameCanvas, send, setExpanded, setMenu, setRatio, setRefs, setText, subjects, taRef, text, wrapRef } = P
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
  useAutoGrow(taRef, text, 15, expanded)
  return (
    <div className="page cvs-page">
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
            {refs.length > 0 && (
              <div className="cvs-refs">
                {refs.map((r, i) => (
                  <div className="cvs-ref" key={i} title={r.name}>
                    <img src={r.url} />
                    <button onClick={() => setRefs(refs.filter((_, x) => x !== i))}>×</button>
                  </div>
                ))}
              </div>
            )}
            <div className="cvs-input-row">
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
              <button className={'cvs-send small ag-send ag-send-round ' + (!text.trim() && !refs.length ? 'is-off' : 'is-ready')} disabled={!text.trim() && !refs.length} onClick={send} title="发送给 Agent"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="ag-svg"><path d="M12 19V5"/><path d="M5.5 11.5 12 5l6.5 6.5"/></svg></button>
            </div>
            <div className="cvs-tools" onMouseLeave={() => { if (menu) setMenu(null) }}>
                <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { onPick(e.target.files); e.target.value = '' }} />
                <button className="cvs-tool" title="添加参考图" onClick={() => fileRef.current?.click()}>＋</button>
                <div className="cvs-pop-wrap">
                  <button className={'cvs-tool' + (menu === 'set' ? ' on' : '')} onClick={() => setMenu(menu === 'set' ? null : 'set')}>⚙ 创作设置</button>
                  {menu === 'set' && (
                    <div className="cvs-menu">
                      <div className="cvs-menu-t">画幅比例</div>
                      {['16:9', '9:16', '1:1', '4:3'].map(r => (
                        <div key={r} className={'cvs-mi' + (ratio === r ? ' active' : '')} onClick={() => { setRatio(r); setMenu(null) }}>{r}{ratio === r && <span>✓</span>}</div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="cvs-pop-wrap">
                  <button className={'cvs-tool' + (menu === 'skill' ? ' on' : '')} onClick={() => { const next = menu === 'skill' ? null : 'skill'; setMenu(next); if (next && loadCanvasSkills) loadCanvasSkills() }}>✂ 技能</button>
                  {menu === 'skill' && (
                    <div className="cvs-menu cvs-menu-sk">
                      <div className="cvs-menu-t">专家技能（来自 专家SKILL）</div>
                      {(expertSkills || []).map(s => (
                        <div key={s.id} className="cvs-mi cvs-mi-sk" title={s.desc || ''} onClick={() => {
                          try { if (s.expert_id) localStorage.setItem('aistudio_chat_expert', s.expert_id) } catch (e) {}
                          insertText(s.text)
                        }}>
                          <span className="cvs-mi-name">{s.ic} {s.name}</span>
                          {s.expert_name && <em className="cvs-mi-tag">{s.expert_name}</em>}
                        </div>
                      ))}
                      {!(expertSkills || []).length && (skillsBusy
                        ? <div className="cvs-mi dim">正在读取专家技能…</div>
                        : <div className="cvs-mi dim cvs-mi-empty">
                            <span>{skillsErr || '还没有专家技能'}</span>
                            <a className="cvs-link" onClick={() => { setMenu(null); location.hash = '#/skillpack' }}>去专家SKILL添加 →</a>
                          </div>)}
                    </div>
                  )}
                </div>
                <div className="cvs-pop-wrap">
                  <button className={'cvs-tool' + (menu === 'at' ? ' on' : '')} onClick={() => setMenu(menu === 'at' ? null : 'at')}>@ 主体</button>
                  {menu === 'at' && (
                    <div className="cvs-menu">
                      <div className="cvs-menu-t">@ 主体</div>
                      {subjects.length ? subjects.map(s => (
                        <div key={s.id} className="cvs-mi" onClick={() => insertText('@' + s.name + ' ')}>
                          {s.thumb ? <img src={s.thumb} /> : '🖼'} {s.name}
                        </div>
                      )) : <div className="cvs-mi dim">暂无主体，可在首页 @ 主体里创建</div>}
                    </div>
                  )}
                </div>
                <div className="cvs-tools-right">
                  <div className="cvs-pop-wrap">
                    <button className="cvs-model" onClick={() => setMenu(menu === 'model' ? null : 'model')} title="Agent 统一调用「接口配置 → AGENT 模式通用接口」（仅支持 API 模型）">
                      <span className="cvs-model-dot" /> {curAgent ? curAgent.model : '未配置 AGENT 接口'} <span className="ct-caret">▾</span>
                    </button>
                    {menu === 'model' && (
                      <div className="cvs-menu right">
                        <div className="cvs-menu-t">AGENT 模式通用接口（仅 API）</div>
                        {curAgent ? (
                          <div className="cvs-mi active">{curAgent.model} · {curAgent.provider_name}<span>✓</span></div>
                        ) : <div className="cvs-mi dim">未设置 AGENT 模式通用接口</div>}
                        <div className="cvs-mi" onClick={() => { setMenu(null); location.hash = '#/settings' }}>去接口配置设置 →</div>
                      </div>
                    )}
                  </div>
                  <button className={'cvs-send ag-send ag-send-round ' + (!text.trim() && !refs.length ? 'is-off' : 'is-ready')} disabled={!text.trim() && !refs.length} onClick={send} title="发送给 Agent"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="ag-svg"><path d="M12 19V5"/><path d="M5.5 11.5 12 5l6.5 6.5"/></svg></button>
                </div>
              </div>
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

        <section className="cvs-sec">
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

        <section className="cvs-sec">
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
