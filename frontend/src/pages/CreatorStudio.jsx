import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { get, post, del, fmtSize, fmtTime, downloadUrl } from '../components/creator/CreatorApi.js'
import { KeySettingsModal, AssetPickerModal } from '../components/creator/CreatorModals.jsx'
import { DigitalPanel, MotionPanel, Model3DPanel, DEFAULT_PARAMS, estimate3D } from '../components/creator/CreatorPanels.jsx'
import GlbViewer from '../components/creator/GlbViewer.jsx'

const META = {
  digital: {
    title: 'AI 数字人工作室',
    sub: '人物立绘 + 配音音频 · 高精度口型同步与情绪表情驱动 · 一键生成角色口播镜头',
    iconCls: 'xst-dh', keyTarget: 'kling', keyLabel: '可灵引擎',
    cta: '🚀 生成数字人视频', featureName: '数字人',
  },
  motion: {
    title: '动作模仿工作室',
    sub: '一张角色定妆照 + 一段参考动作视频 · 高保真复刻动作走位与表情，武打镜头利器',
    iconCls: 'xst-mo', keyTarget: 'kling', keyLabel: '可灵引擎',
    cta: '🚀 生成动作模仿视频', featureName: '动作模仿',
  },
  '3d': {
    title: 'AI 3D 模型工坊',
    sub: '文生 / 图生 / 多视图 · H3.5 旗舰与低模拓扑双管线 · 在线三维预览与道具资产导出',
    iconCls: 'xst-m3', keyTarget: 'tripo', keyLabel: 'Tripo 引擎',
    cta: '🚀 生成 3D 模型', featureName: '3D 生成',
  },
}

export default function CreatorStudio({ feature = 'digital', pid, query, openWizard }) {
  const meta = META[feature] || META.digital
  const [paramsMap, setParamsMap] = useState(() => ({
    digital: { ...DEFAULT_PARAMS.digital },
    motion: { ...DEFAULT_PARAMS.motion },
    '3d': { ...DEFAULT_PARAMS['3d'] },
  }))
  const params = paramsMap[feature] || paramsMap.digital
  const setParams = (fn) => setParamsMap(m => ({ ...m, [feature]: typeof fn === 'function' ? fn(m[feature]) : fn }))

  const [cfg, setCfg] = useState(null)
  const [items, setItems] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [rightTab, setRightTab] = useState('preview') // preview | gallery
  const [showKeyModal, setShowKeyModal] = useState(false)
  const [keyModalTab, setKeyModalTab] = useState('kling')
  const [picker, setPicker] = useState(null) // {kind, onPick, title}
  const [toastMsg, setToastMsg] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [delConfirm, setDelConfirm] = useState('')
  const toastTimer = useRef(null)
  const selectedIdRef = useRef('')

  const toast = useCallback((msg) => {
    setToastMsg(String(msg || ''))
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(''), 4200)
  }, [])

  const openKeyModal = useCallback((tab) => {
    setKeyModalTab(tab || meta.keyTarget)
    setShowKeyModal(true)
  }, [meta.keyTarget])

  const openPicker = useCallback((kind, onPick) => {
    setPicker({ kind, onPick, title: kind === 'audio' ? '从素材库选择配音音频' : '从素材库选择参考图片' })
  }, [])

  const loadCfg = useCallback(async () => {
    try { setCfg(await get('/api/creator/config')) } catch (e) { /* 静默 */ }
  }, [])

  const loadHistory = useCallback(async (autoSelectFirst = false) => {
    try {
      const j = await get('/api/creator/history?feature=' + encodeURIComponent(feature) + '&limit=48')
      const list = (j && j.items) || []
      setItems(list)
      if (autoSelectFirst && list.length && !selectedIdRef.current) {
        setSelectedId(list[0].id)
        selectedIdRef.current = list[0].id
      }
    } catch (e) { /* 首次静默 */ }
  }, [feature])

  // 切换工作台类型时重置选中并拉取对应历史
  useEffect(() => {
    selectedIdRef.current = ''
    setSelectedId('')
    setRightTab('preview')
    loadHistory(true)
    loadCfg()
  }, [feature, loadHistory, loadCfg])

  // 承接首页跳转带来的 ?prompt=... 预填
  useEffect(() => {
    if (!query) return
    try {
      const qs = new URLSearchParams(query)
      const promptText = qs.get('prompt')
      if (promptText) {
        setParamsMap(m => ({ ...m, [feature]: { ...m[feature], prompt: m[feature].prompt || promptText } }))
      }
    } catch (e) { /* ignore */ }
  }, [query, feature])

  const runningCount = items.filter(i => i.status === 'running' || i.status === 'pending').length

  // 有进行中任务时 4s 轮询，空闲时 25s 低频同步
  useEffect(() => {
    const iv = setInterval(() => { loadHistory(false) }, runningCount > 0 ? 4000 : 25000)
    return () => clearInterval(iv)
  }, [runningCount > 0, loadHistory])

  const selected = useMemo(() => items.find(i => i.id === selectedId) || items[0] || null, [items, selectedId])
  const curReady = feature === '3d' ? !!cfg?.tripo?.ready : !!cfg?.kling?.ready

  const submit = async () => {
    // 根据当前面板基本校验给出即时反馈
    const body = { ...params, feature, project_id: pid || '' }
    if (feature === 'digital' && body.audio_source === 'upload') body.text = ''
    if (feature === 'motion') {
      if (!body.video_url) { toast('请先上传动作参考视频或填入公网视频 URL'); return }
    }
    setSubmitting(true)
    try {
      const r = await post('/api/creator/generate', body)
      toast(meta.featureName + '任务已提交！已加入系统底部任务队列，可在右侧实时查看进度')
      selectedIdRef.current = r.task_id
      setSelectedId(r.task_id)
      setRightTab('preview')
      await loadHistory(false)
    } catch (e) {
      toast(String(e.message || '提交失败').replace(/\n/g, ' '))
      // 缺密钥类错误弹出配置窗方便直接处理
      if (/密钥|API Key|Key 尚未配置/.test(String(e.message || ''))) {
        openKeyModal(meta.keyTarget)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const reuseItem = (it) => {
    const res = it.result || {}
    // 从历史作品一键回填可用参数（保留已有图片 URL 预览）
    setParamsMap(m => {
      const base = { ...m[feature] }
      if (res.prompt) base.prompt = res.prompt
      if (res.model) base.model = res.model
      if (res.mode) {
        if (feature === '3d') base.mode = res.mode
        else base.mode = res.mode
      }
      return { ...m, [feature]: base }
    })
    toast('已回填该作品的主要生成参数，可微调后再次生成')
    setRightTab('preview')
  }

  const removeItem = async (it) => {
    if (delConfirm !== it.id) {
      setDelConfirm(it.id)
      setTimeout(() => setDelConfirm(c => (c === it.id ? '' : c)), 3000)
      return
    }
    try {
      await del('/api/creator/history/' + encodeURIComponent(it.id))
      setDelConfirm('')
      toast('已删除作品记录与本地文件')
      loadHistory(false)
    } catch (e) { toast('删除失败：' + e.message) }
  }

  const statusText = (s) => ({ pending: '排队中', running: '生成中', done: '已完成', failed: '失败', cancelled: '已停止' }[s] || s)

  return (
    <div className={'xst-page ogp-page ' + meta.iconCls}>
      {/* 84px 统一横幅（直接复用全局 ogp-hero 规范） */}
      <div className="ogp-hero xst-hero">
        <div className="ogp-hero-left">
          <h1 className="ogp-title-lg">{meta.title}</h1>
          <p className="ogp-sub">{meta.sub}</p>
        </div>
        <div className="ogp-hero-right">
          {runningCount > 0 && <span className="xst-live-pill">● {runningCount} 个任务正在云端生成</span>}
          <button type="button" className="ogp-ready-btn xst-hero-status-btn" onClick={() => openKeyModal(meta.keyTarget)} title="查看或修改密钥配置">
            <i className={'xst-dot ' + (curReady ? 'ok' : 'off')} />
            {curReady ? meta.keyLabel + '已就绪' : meta.keyLabel + '未配置'}
          </button>
          <button type="button" className="ogp-ready-btn xst-hero-btn" onClick={() => openKeyModal()}>⚙ 密钥配置</button>
        </div>
      </div>

      {/* 主体双栏：左参数配置独立滚动，右作品预览/作品库独立滚动，整屏填满底部不镂空 */}
      <div className="xst-body">
        <div className="xst-left">
          <div className="xst-left-scroll">
          {feature === 'digital' && (
            <DigitalPanel params={params} setParams={setParams} openKeyModal={openKeyModal} openPicker={openPicker} toast={toast} ttsCfg={cfg?.tts} />
          )}
          {feature === 'motion' && (
            <MotionPanel params={params} setParams={setParams} openKeyModal={openKeyModal} toast={toast} />
          )}
          {feature === '3d' && (
            <Model3DPanel params={params} setParams={setParams} openKeyModal={openKeyModal} openPicker={openPicker} toast={toast} defaultModel={cfg?.tripo?.model} />
          )}
          </div>
          <div className="xst-submit-bar">
            <div className="xst-submit-note">
              {!curReady ? (
                <span onClick={() => openKeyModal(meta.keyTarget)} className="xst-link-warn">尚未配置 {meta.keyLabel} 密钥，点击配置 →</span>
              ) : (
                <span>{feature === '3d' ? '提交后预计 ' + estimate3D(params).eta + ' · 云端扣费生成前请确认参数' : '云端 API 按量计费 · 提交即同步系统底部任务栏，可随时取消'}</span>
              )}
            </div>
            <button type="button" className="xst-submit-btn" disabled={submitting} onClick={submit}>
              {submitting ? '正在提交任务…' : meta.cta}
            </button>
          </div>
        </div>

        <div className="xst-right">
          <div className="xst-viewbar">
            <div className="xst-seg">
              <button type="button" className={'xst-seg-btn' + (rightTab === 'preview' ? ' active' : '')} onClick={() => setRightTab('preview')}>✨ 实时预览</button>
              <button type="button" className={'xst-seg-btn' + (rightTab === 'gallery' ? ' active' : '')} onClick={() => setRightTab('gallery')}>🗂 作品库 <span className="xst-count-badge">{items.length}</span></button>
            </div>
            <div className="xst-viewbar-right">
              {selected && selected.status === 'done' && (
                <button type="button" className="xst-mini-btn accent" onClick={() => downloadUrl(selected.result?.url || selected.result?.model_url, (selected.title || '作品') + (feature === '3d' ? '.glb' : '.mp4'))}>
                  ⬇ 下载{feature === '3d' ? ' GLB 模型' : '视频'}
                </button>
              )}
              <button type="button" className="xst-mini-btn" onClick={() => { loadHistory(false); loadCfg() }} title="刷新作品列表">↻ 刷新</button>
            </div>
          </div>

          {rightTab === 'preview' ? (
            <div className="xst-stage-wrap">
              {!selected ? (
                <div className="xst-empty-stage">
                  <div className="xst-empty-badge">{feature === 'digital' ? '🧑' : feature === 'motion' ? '🤸' : '🧊'}</div>
                  <h3>{feature === 'digital' ? '让人物开口说话，精准对口型' : feature === 'motion' ? '让静态角色复刻整段动作' : '从文字、单图或多视图生成 3D 道具'}</h3>
                  <p>左侧完善素材与参数后点击生成，任务提交即可离开页面，模型与视频会自动下载保存在服务器本地。</p>
                  <div className="xst-flow-steps">
                    {[['01', '准备素材', feature === '3d' ? '文字描述或上传参考图' : '上传人物图与驱动源'], ['02', '云端生成', '国内官方 API 直连免翻墙'], ['03', '永久落盘', '本机预览、下载与导出']].map(([n, t, s]) => (
                      <div key={n} className="xst-flow-card"><b>{n}</b><strong>{t}</strong><span>{s}</span></div>
                    ))}
                  </div>
                  <div className="xst-engine-cards">
                    <div className={'xst-eng-card' + (curReady ? ' ok' : '')}>
                      <div className="xst-eng-ic">{feature === '3d' ? '🧊' : '🎬'}</div>
                      <div><b>{meta.keyLabel}</b><span>{curReady ? '密钥已加密保存，可直接发起生成' : '尚未配置密钥（配置后即可使用）'}</span></div>
                      <button type="button" className="xst-mini-btn" onClick={() => openKeyModal(meta.keyTarget)}>{curReady ? '管理' : '去配置'}</button>
                    </div>
                    {feature === 'digital' && (
                      <div className={'xst-eng-card' + (cfg?.tts?.ready ? ' ok' : '')}>
                        <div className="xst-eng-ic">🎙</div>
                        <div><b>文本语音配音 TTS</b><span>{cfg?.tts?.ready ? '已配置，可输入台词自动配音' : '选填 · 也可直接上传本地音频文件'}</span></div>
                        <button type="button" className="xst-mini-btn" onClick={() => openKeyModal('tts')}>配置</button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (selected.status === 'running' || selected.status === 'pending') ? (
                <div className="xst-running-stage">
                  <div className="xst-orb-wrap"><div className="xst-orb-ring" /><div className="xst-orb-pct">{selected.progress}%</div></div>
                  <h3>{selected.title}</h3>
                  <p className="xst-stage-desc">{selected.stage || (selected.status === 'pending' ? '任务排队中，即将开始…' : '云端正在生成，请稍候…')}</p>
                  <div className="xst-prog big"><i style={{ width: Math.max(4, selected.progress) + '%' }} /></div>
                  <div className="xst-running-foot">
                    <span>任务 ID：{selected.id} · 已自动写入系统任务中心（底部状态栏同步可见）</span>
                  </div>
                  <button type="button" className="xst-mini-btn" onClick={() => post('/api/tasks/' + selected.id + '/cancel').then(() => { toast('已发送取消指令'); loadHistory(false) }).catch(e => toast('取消失败：' + e.message))}>⏹ 停止此任务</button>
                </div>
              ) : selected.status === 'failed' ? (
                <div className="xst-error-stage">
                  <div style={{ fontSize: 44, marginBottom: 10 }}>⚠️</div>
                  <h3>本次生成未完成</h3>
                  <div className="xst-err-box">{selected.error || '未知错误'}</div>
                  <p className="xst-mini-tip">提示：失败的任务通常因图片未检测到清晰人脸、视频超时长/非直链、参数与模型版本不兼容或账户余额不足导致。未进入云端生成阶段不会扣除积分。</p>
                  <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                    <button type="button" className="xst-btn primary" onClick={() => reuseItem(selected)}>复用参数调整后再试</button>
                    <button type="button" className="xst-btn" onClick={() => openKeyModal(meta.keyTarget)}>检查密钥与余额</button>
                  </div>
                </div>
              ) : (
                <div className="xst-result-stage">
                  <div className={'xst-result-media' + (feature === '3d' ? ' is3d' : '')}>
                    {feature === '3d' ? (
                      (selected.result?.model_url || selected.result?.url) ? (
                        <GlbViewer url={selected.result.model_url || selected.result.url} />
                      ) : selected.result?.cover_url ? <img className="xst-cover-full" src={selected.result.cover_url} alt={selected.title} /> : null
                    ) : (
                      <video src={selected.result?.url} controls autoPlay loop playsInline key={selected.result?.url} />
                    )}
                  </div>
                  <div className="xst-result-meta">
                    <div className="xst-rm-left">
                      <b>{selected.title}</b>
                      <div className="xst-rm-tags">
                        <span className="xst-tag ok">✓ 已保存本机</span>
                        {selected.result?.size ? <span className="xst-tag">大小 {fmtSize(selected.result.size)}</span> : null}
                        {selected.result?.duration ? <span className="xst-tag">时长 {Number(selected.result.duration).toFixed(1)} 秒</span> : null}
                        {selected.result?.mode ? <span className="xst-tag">清晰度 {String(selected.result.mode).toUpperCase()}</span> : null}
                        {selected.result?.credits != null && selected.result.credits !== '' && feature === '3d' && <span className="xst-tag">消耗 {selected.result.credits} 积分{selected.result.cost_cny ? '（¥' + selected.result.cost_cny + '）' : ''}</span>}
                        {feature !== '3d' && <span className="xst-tag">已同步入素材库 · 可直接拖入画布/导演台</span>}
                        <span className="xst-tag muted">{fmtTime(selected.created_at)}</span>
                      </div>
                    </div>
                    <div className="xst-rm-right">
                      {selected.result?.cover_url && <button type="button" className="xst-mini-btn" onClick={() => downloadUrl(selected.result.cover_url, selected.title + '_封面.png')}>⬇ 封面图</button>}
                      <button type="button" className="xst-btn primary sm" onClick={() => downloadUrl(selected.result?.url || selected.result?.model_url, (selected.title || '作品') + (feature === '3d' ? '.glb' : '.mp4'))}>⬇ 下载文件</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="xst-gallery-wrap">
              {!items.length ? (
                <div className="xst-empty-sm" style={{ paddingTop: 60 }}>还没有{meta.featureName}作品，左侧提交第一个任务后将出现在这里</div>
              ) : (
                <div className="xst-gal-grid">
                  {items.map(it => {
                    const r = it.result || {}
                    return (
                      <div key={it.id} className={'xst-gal-card' + (selected && selected.id === it.id ? ' active' : '')}>
                        <div className="xst-gal-cover" onClick={() => { selectedIdRef.current = it.id; setSelectedId(it.id); setRightTab('preview') }}>
                          {it.status === 'done' ? (
                            feature === '3d' ? (
                              r.cover_url ? <img src={r.cover_url} alt={it.title} loading="lazy" /> : <div className="xst-gal-ph">🧊<small>GLB 模型已就绪</small></div>
                            ) : (
                              <video src={r.url} preload="metadata" muted onMouseEnter={e => e.currentTarget.play().catch(() => {})} onMouseLeave={e => { e.currentTarget.pause(); e.currentTarget.currentTime = 0 }} />
                            )
                          ) : (
                            <div className="xst-gal-ph">{it.status === 'failed' ? '⚠️' : it.status === 'cancelled' ? '⏹' : '⏳'}<small>{statusText(it.status)}{it.status === 'running' ? ' ' + it.progress + '%' : ''}</small></div>
                          )}
                          <span className={'xst-gal-badge ' + it.status}>{statusText(it.status)}</span>
                          {it.status === 'running' && <div className="xst-gal-bar"><i style={{ width: (it.progress || 5) + '%' }} /></div>}
                        </div>
                        <div className="xst-gal-body">
                          <div className="xst-gal-title" title={it.title}>{it.title}</div>
                          <div className="xst-gal-time">{fmtTime(it.created_at)}{it.status === 'failed' ? ' · 生成失败' : ''}</div>
                          <div className="xst-gal-actions">
                            {it.status === 'done' && <button type="button" className="xst-mini-btn" onClick={() => { selectedIdRef.current = it.id; setSelectedId(it.id); setRightTab('preview') }}>预览</button>}
                            {it.status === 'done' && <button type="button" className="xst-mini-btn" onClick={() => downloadUrl(r.url || r.model_url, it.title + (feature === '3d' ? '.glb' : '.mp4'))}>下载</button>}
                            {it.status === 'failed' && <button type="button" className="xst-mini-btn" onClick={() => reuseItem(it)}>重试参数</button>}
                            {(it.status === 'failed' || it.status === 'cancelled') && <button type="button" className="xst-mini-btn" onClick={() => openKeyModal(meta.keyTarget)} title="查看失败详情并处理">详情</button>}
                            <button type="button" className={'xst-mini-btn danger' + (delConfirm === it.id ? ' confirm' : '')} onClick={() => removeItem(it)}>{delConfirm === it.id ? '确认删除?' : '删除'}</button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {showKeyModal && <KeySettingsModal onClose={() => setShowKeyModal(false)} initialTab={keyModalTab} onSaved={next => { setCfg(next); loadHistory(false) }} showToast={toast} />}
      {picker && <AssetPickerModal kind={picker.kind} title={picker.title} onClose={() => setPicker(null)} onPick={it => picker.onPick(it)} />}
      {toastMsg && <div className="xst-toast">{toastMsg}</div>}
    </div>
  )
}
