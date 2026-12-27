import React, { useMemo, useState } from 'react'
import TIcon from './timelineIcons.jsx'
import { assetMedia } from './timelineModel.js'

/* 分镜时间线画布 · 左侧素材面板（可折叠 / 可拖拽改宽度；仅展示与拖拽引用，不做上传存储） */
const GROUPS = [
  { key: 'characters', label: '角色素材' },
  { key: 'scenes', label: '场景参考' },
  { key: 'props', label: '道具' },
  { key: 'templates', label: '提示词模板' },
]

export default function TimelineAssetPanel({ assets, templates, collapsed, width, onToggle, onResizeStart, onPreview }) {
  const [q, setQ] = useState('')
  const [fold, setFold] = useState({})
  const kw = q.trim().toLowerCase()

  const data = useMemo(() => {
    const f = (arr) => (arr || []).filter(a => !kw || `${a.name || ''} ${a.prompt || ''} ${a.kind || ''}`.toLowerCase().includes(kw))
    return {
      characters: f(assets && assets.characters),
      scenes: f(assets && assets.scenes),
      props: f(assets && assets.props),
      templates: (templates || []).filter(t => !kw || `${t.title || ''} ${t.group || ''} ${t.text || ''}`.toLowerCase().includes(kw)),
    }
  }, [assets, templates, kw])

  const dragAsset = (e, asset) => {
    const payload = { type: 'asset', asset: { assetId: asset.id, id: asset.id, name: asset.name || '', kind: asset.kind || '', url: asset.url || '', media: assetMedia(asset.kind), prompt: asset.prompt || '', label: asset.kind || '' } }
    try {
      e.dataTransfer.setData('application/x-miseva-timeline', JSON.stringify(payload))
      e.dataTransfer.setData('text/plain', asset.name || '素材')
      e.dataTransfer.effectAllowed = 'copy'
    } catch (err) {}
  }
  const dragTemplate = (e, tpl) => {
    const payload = { type: 'template', template: { id: tpl.id, group: tpl.group, title: tpl.title, text: tpl.text } }
    try {
      e.dataTransfer.setData('application/x-miseva-timeline', JSON.stringify(payload))
      e.dataTransfer.setData('text/plain', tpl.title || '模板')
      e.dataTransfer.effectAllowed = 'copy'
    } catch (err) {}
  }

  if (collapsed) {
    return (
      <aside className="stl-assets collapsed" aria-label="素材面板（已收起）">
        <button className="stl-assets-expand" onClick={onToggle} title="展开素材面板">
          <TIcon name="chevronRight" />
          <span>素材</span>
        </button>
      </aside>
    )
  }

  return (
    <aside className="stl-assets" style={{ width: width + 'px' }} aria-label="素材面板">
      <div className="stl-ap-head">
        <span className="stl-ap-title"><TIcon name="folder" size={15} />素材面板</span>
        <button className="stl-iconbtn" onClick={onToggle} title="收起素材面板" aria-label="收起素材面板">
          <TIcon name="chevronLeft" size={15} />
        </button>
      </div>
      <div className="stl-ap-search">
        <TIcon name="search" size={14} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索角色 / 场景 / 道具 / 模板…" aria-label="搜索素材" />
        {q && <button className="stl-ap-clear" title="清空" onClick={() => setQ('')}><TIcon name="close" size={12} /></button>}
      </div>
      <div className="stl-ap-body">
        {GROUPS.map(g => {
          const items = data[g.key] || []
          const closed = !!fold[g.key]
          return (
            <section className="stl-ap-group" key={g.key}>
              <button className="stl-ap-gh" onClick={() => setFold(f => ({ ...f, [g.key]: !f[g.key] }))} aria-expanded={!closed}>
                <span className="stl-ap-gt">{g.label}</span>
                <em>{items.length}</em>
                <TIcon name="chevronRight" size={12} className={closed ? '' : 'stl-open'} />
              </button>
              {!closed && items.length > 0 && (g.key === 'templates' ? (
                <div className="stl-ap-tpls">
                  {items.map(t => (
                    <div key={t.id} className="stl-tpl" draggable onDragStart={e => dragTemplate(e, t)}
                      onClick={() => onPreview && onPreview({ type: 'template', item: t })}
                      title={`${t.desc || t.text || ''}\n拖到镜头卡片套用模板`}>
                      <div className="stl-tpl-h"><span className="stl-tpl-g">{t.group || '模板'}</span><b>{t.title}</b></div>
                      <div className="stl-tpl-t">{t.text}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="stl-ap-grid">
                  {items.map(a => {
                    const media = assetMedia(a.kind)
                    return (
                      <div key={a.id} className="stl-asset" draggable onDragStart={e => dragAsset(e, a)}
                        onClick={() => onPreview && onPreview({ type: 'asset', item: a })}
                        title={`${a.name || '未命名素材'}\n拖到镜头卡片绑定引用`}>
                        <div className="stl-asset-th">
                          {a.url ? <img src={a.url} alt="" draggable={false} onError={e => { e.currentTarget.style.visibility = 'hidden' }} /> : <TIcon name={media === 'audio' ? 'audio' : 'image'} size={22} />}
                          {media !== 'image' && <span className="stl-asset-mk"><TIcon name={media === 'audio' ? 'audio' : 'film'} size={11} /></span>}
                        </div>
                        <div className="stl-asset-nm" title={a.name || ''}>{a.name || '未命名'}</div>
                      </div>
                    )
                  })}
                </div>
              ))}
              {!closed && !items.length && <div className="stl-ap-empty">{kw ? '没有匹配的内容' : '暂无内容'}</div>}
            </section>
          )
        })}
        <div className="stl-ap-tip">把素材拖到镜头卡片即可绑定引用；提示词模板拖到卡片会写入画面描述并记录模板。</div>
      </div>
      <div className="stl-ap-resizer" title="拖拽调整素材面板宽度" onMouseDown={onResizeStart} />
    </aside>
  )
}
