import React, { useEffect, useRef, useState } from 'react'
import useImageStudio from '../hooks/useImageStudio.js'
import ImageStudioMain from '../components/ImageStudioMain.jsx'
import ImageStudioRecords from '../components/ImageStudioRecords.jsx'

export default function Images({ pid, settings, ensureProject, now }) {
  const img = useImageStudio({ pid, settings, ensureProject, now })
  const { activeModel, mode, setMode, toast, localOptions, apiOptions, localModel, setLocalModel, activeApi, setApiPick } = img
  const [modelOpen, setModelOpen] = useState(false)
  const wrapRef = useRef(null)
  useEffect(() => {
    if (!modelOpen) return
    const h = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setModelOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [modelOpen])
  const goCfg = () => { setModelOpen(false); location.hash = '#/settings?tab=image' }

  const rootRef = useRef(null)
  const scrollToSel = (sel) => {
    const el = rootRef.current && rootRef.current.querySelector(sel)
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  return (
    <div className="page img-studio ogp-page imgpro-page" ref={rootRef}>
      {toast && <div className="toast">{toast}</div>}

      <section className="ogp-hero imgpro-hero">
        <div className="ogp-hero-left">
          <div className="ogp-eyebrow">🖼️ AI IMAGE STUDIO · 多模型图像生成工作台</div>
          <h1 className="ogp-title-lg">图片工坊</h1>
          <p className="ogp-sub">文生图、图生图与参考图一致性创作，本地显卡免费推理与云端 API 随心切换。</p>
          <div className="ogp-pills">
            <button type="button" className="ogp-pill clickable" onClick={() => scrollToSel('.is-top')}>① 选通道与模型</button>
            <button type="button" className="ogp-pill clickable" onClick={() => scrollToSel('.is-slots')}>② 参考图与提示词</button>
            <button type="button" className="ogp-pill clickable" onClick={() => scrollToSel('.is-footer')}>③ 生成并挑片</button>
          </div>
        </div>
        <div className="ogp-hero-right imgpro-model-badge-wrap">
          <div className="imgpro-cur-label">当前出图引擎</div>
          <div className="imgpro-cur-model">{activeModel}</div>
          <div className={'imgpro-cur-tag ' + (mode === 'local' ? 'local' : 'api')}>{mode === 'local' ? '● 本地显卡 · 免费' : '☁ 云端 API · 按量计费'}</div>
        </div>
      </section>

      {/* 顶行：通道 + 模型 */}
      <div className="is-top imgpro-top">
        <div className="is-modes">
          <button className={'is-mode' + (mode === 'local' ? ' active' : '')} onClick={() => { setMode('local'); setModelOpen(false) }}>
            <span className="is-mode-ic">▣</span> 本地显卡推理 <em className="is-tag free">免费</em>
          </button>
          <button className={'is-mode' + (mode === 'api' ? ' active' : '')} onClick={() => { setMode('api'); setModelOpen(false) }}>
            <span className="is-mode-ic">☁</span> API 调用 <em className="is-tag api">计费</em>
          </button>
        </div>
        <div className="is-model-wrap" ref={wrapRef}>
          <div className={'is-model' + (modelOpen ? ' open' : '')} onClick={() => setModelOpen(v => !v)} title="切换图片模型">
            {activeModel} <span className="caret">{modelOpen ? '▴' : '▾'}</span>
          </div>
          {modelOpen && (
            <div className="is-model-pop" onClick={e => e.stopPropagation()}>
              {mode === 'local' ? (
                <>
                  <div className="is-mp-t">本机模型（ComfyUI）</div>
                  <div className="is-mp-list">
                    {localOptions.length ? localOptions.map(o => (
                      <div key={o.id} className={'is-mp-item' + (localModel === o.id ? ' on' : '')} onClick={() => { setLocalModel(o.id); setModelOpen(false) }} title={o.desc || o.name}>
                        <span className="is-mp-n">{o.name}</span>
                        <em>{o.group === 'qwen' ? 'Qwen-Image' : 'Checkpoint'}</em>
                        {localModel === o.id && <b>✓</b>}
                      </div>
                    )) : <div className="is-mp-empty">暂无本机模型</div>}
                  </div>
                  <div className="is-mp-foot" onClick={goCfg}>管理本地出图设置 →</div>
                </>
              ) : (
                <>
                  <div className="is-mp-t">API 图片模型（按量计费）</div>
                  <div className="is-mp-list">
                    {apiOptions.length ? apiOptions.map(o => {
                      const on = !!(activeApi && activeApi.provider_id === o.provider_id && activeApi.model === o.model)
                      return (
                        <div key={o.provider_id + ':' + o.model} className={'is-mp-item' + (on ? ' on' : '')} onClick={() => { setApiPick(o); setModelOpen(false) }} title={`${o.provider_name} · ${o.model}`}>
                          <span className="is-mp-n">{o.provider_name || 'API 接口'}</span>
                          <em>{o.model}</em>
                          {on && <b>✓</b>}
                        </div>
                      )
                    }) : (
                      <div className="is-mp-empty">
                        还没有配置图片 API：可添加即梦 Seedream 5.5、通义千问图像、GPT-Image 等
                        <div style={{ marginTop: 8 }}><button className="btn small primary" onClick={goCfg}>去配置 →</button></div>
                      </div>
                    )}
                  </div>
                  <div className="is-mp-foot" onClick={goCfg}>管理图片接口（即梦 5.5 / 通义 / GPT-Image…）→</div>
                </>
              )}
            </div>
          )}
        </div>
        <span className="hint is-channel">{mode === 'local' ? `ComfyUI ${settings?.comfyui?.url || ''}` : '使用所选 API 图片模型，按量计费'}</span>
      </div>

      <div className="is-body">
        <ImageStudioMain {...img} />
        <ImageStudioRecords {...img} />
      </div>
    </div>
  )
}
