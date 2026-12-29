import React, { useEffect, useRef, useState } from 'react'
import { get, post } from '../api.js'
import ProviderManager from './ProviderManager.jsx'

const LS_KEYS = { tts: 'aistudio_audio_wf_tts', music: 'aistudio_audio_wf_music', amb: 'aistudio_audio_wf_amb' }
const lsGet = (k) => { try { return localStorage.getItem(k) || '' } catch (e) { return '' } }
const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch (e) {} }

/* 接口配置 · 06 音频与配乐（结构对齐视频生成页，接真实本机/云端音频能力） */
export default function ApiConfigAudio(P) {
  const { aWfs = [], sys, providers = [], reloadProviders, reloadSettings, settings, setSub } = P
  const [audioIf, setAudioIf] = useState('tts')
  const [msg, setMsg] = useState('')
  const [testBusy, setTestBusy] = useState(false)
  const [asr, setAsr] = useState(null)
  const [asrBusy, setAsrBusy] = useState(false)
  const [ttsWfs, setTtsWfs] = useState([])
  const [postWfs, setPostWfs] = useState({ music: [], ambience: [] })
  const [pref, setPref] = useState(() => ({ tts: lsGet(LS_KEYS.tts), music: lsGet(LS_KEYS.music), amb: lsGet(LS_KEYS.amb) }))
  const [ace, setAce] = useState(null)
  const [aceRoot, setAceRoot] = useState('')
  const [aceBusy, setAceBusy] = useState(false)
  const [aceTask, setAceTask] = useState(null)
  const [openWf, setOpenWf] = useState('')
  const [viewWf, setViewWf] = useState('')
  const timerRef = useRef(null)

  const loadAsr = () => get('/api/asr/status').then(setAsr).catch(() => {})
  const loadAce = () => get('/api/music/models/status').then(r => { setAce(r?.engine || null); return r?.engine }).catch(() => null)

  useEffect(() => {
    loadAsr()
    get('/api/post/tts-workflows').then(r => setTtsWfs((r && r.workflows) || [])).catch(() => {})
    get('/api/post/audio-workflows').then(r => setPostWfs({ music: (r && r.music) || [], ambience: (r && r.ambience) || [] })).catch(() => {})
    loadAce()
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [])

  useEffect(() => { setMsg('') }, [audioIf])

  const comfyOnline = !!sys?.comfy?.online
  const gpuTxt = sys?.gpu?.name ? `${sys.gpu.name} ${sys.gpu.total_gb}G` : '未检测到可用显卡'
  const okCount = aWfs.filter(w => w.runnable).length

  const isTts = (w) => /tts|clone|voice/i.test((w.id || '') + ' ' + (w.name || ''))
  const isSfx = (w) => (w.category || '') === 'sfx' || /sfx|音效|环境/i.test((w.id || '') + ' ' + (w.name || ''))
  const kindLabel = (w) => isTts(w) ? '配音克隆' : isSfx(w) ? '环境音效' : '配乐'
  const wfMissCount = (w) => ((w.missingNodes && w.missingNodes.length) || 0) + ((w.missingModels && w.missingModels.length) || 0)

  const ttsList = ttsWfs.length ? ttsWfs : aWfs.filter(isTts)
  const musicList = postWfs.music.length ? postWfs.music : aWfs.filter(w => kindLabel(w) === '配乐')
  const ambList = postWfs.ambience.length ? postWfs.ambience : aWfs.filter(isSfx)

  const pickDefault = (list, saved) => {
    if (saved && list.some(w => w.id === saved)) return saved
    const ok = list.find(w => w.runnable) || list[0]
    return ok ? ok.id : ''
  }
  const curTts = pickDefault(ttsList, pref.tts)
  const curMusic = pickDefault(musicList, pref.music)
  const curAmb = pickDefault(ambList, pref.amb)
  const findWf = (list, id) => list.find(w => w.id === id) || null

  const setPrefVal = (k, val) => {
    lsSet(LS_KEYS[k], val)
    setPref(p => ({ ...p, [k]: val }))
    setMsg('已保存默认工作流偏好：后期工作台会默认选中它（你在后期里手动改选不受影响）')
  }

  const testAudio = async () => {
    setTestBusy(true)
    setMsg('正在测试本机音频与 ComfyUI 服务…')
    try {
      const st = await get('/api/system/status')
      const on = !!st?.comfy?.online
      const ttsOk = ttsList.filter(w => w.runnable).length
      const g = st?.gpu?.name ? `${st.gpu.name}（显存已用 ${st.gpu.used_gb ?? '-'}G / ${st.gpu.total_gb ?? '-'}G）` : '未检测到显卡'
      setMsg(on
        ? `本机 ComfyUI 在线${st?.comfy?.version ? ' v' + st.comfy.version : ''} · ${g} · 配音工作流可用 ${ttsOk}/${ttsList.length} 套 · 音频总工作流可运行 ${okCount}/${aWfs.length} 套`
        : '本机 ComfyUI 未启动，生成时会自动拉起（约 15–40 秒）；音频工作流请在下方查看缺项并补齐')
    } catch (e) {
      setMsg('测试失败：' + (e.message || e))
    } finally { setTestBusy(false) }
  }

  const switchAsr = async (engine, localModel) => {
    setAsrBusy(true)
    try {
      const body = engine === 'local'
        ? { engine: 'local', local_model: localModel || asr?.local?.selected || asr?.local?.model || '' }
        : { engine: 'api' }
      const r = await post('/api/asr/engine', body)
      setAsr(r)
      if (reloadSettings) await reloadSettings()
      setMsg(engine === 'local'
        ? `已切换为「本机 Whisper」语音转写（档位：${r?.local?.model || body.local_model || '默认'}），离线免费、不消耗 API 额度`
        : `已切换为「API 语音转写接口」（${r?.api?.provider || ''} · ${r?.api?.model || ''}），后期工作台转写字幕立即生效`)
    } catch (e) {
      setMsg('切换语音转写引擎失败：' + (e.message || e))
    } finally { setAsrBusy(false) }
  }

  const downloadAce = async () => {
    const total = ace?.total_size_gb || 9.34
    const avail = ace?.disk_avail_gb
    const ok = window.confirm(
      `确认下载安装 ACE-Step 1.5 模型权重（约 ${total} GB）？\n\n` +
      `当前模型盘可用空间：${avail !== undefined ? avail + ' GB' : '未知'}\n` +
      `下载位置：${aceRoot.trim() || (ace?.models_dir || '默认 ComfyUI 模型目录')}\n` +
      '下载在后台自动执行（会自动下载到目标目录并软链接到 ComfyUI 模型目录），期间可以继续使用工作台。'
    )
    if (!ok) return
    setAceBusy(true)
    try {
      const r = await post('/api/music/models/download', aceRoot.trim() ? { target_root: aceRoot.trim() } : {})
      setAceTask({ id: r.task_id, startedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }) })
      setMsg(`已提交后台模型下载安装任务（任务 ID：${r.task_id}），可在页面右上角「任务」图标查看下载进度`)
      if (timerRef.current) clearInterval(timerRef.current)
      let n = 0
      timerRef.current = setInterval(async () => {
        n += 1
        const eng = await loadAce()
        if ((eng && eng.runnable) || n >= 90) clearInterval(timerRef.current)
      }, 10000)
    } catch (e) {
      setMsg('提交模型下载失败：' + (e.message || e))
    } finally { setAceBusy(false) }
  }

  const activeV = settings?.active_asr || {}
  const curDetailWf = (() => {
    const pool = audioIf === 'tts' ? ttsList : audioIf === 'sfx' ? [...musicList, ...ambList] : aWfs
    return pool.find(w => w.id === viewWf) || pool.find(w => w.id === (audioIf === 'tts' ? curTts : curMusic)) || pool[0] || null
  })()

  const wfStatusText = (w) => {
    if (w.runnable) return '依赖完整，可直接运行'
    const mn = (w.missingNodes || []).length
    const mm = (w.missingModels || []).length
    if (mn || mm) return `缺少 ${mn ? mn + ' 个节点' : ''}${mn && mm ? '、' : ''}${mm ? mm + ' 个模型' : ''}`
    return '缺少运行依赖'
  }

  return (
    <div className="ac-audio-page">
      {/* 1. 顶部默认音频服务大卡（与视频页 vid-default 同款） */}
      <div className="vid-default">
        <div className="vid-def-main">
          <div className="vid-def-l">
            <div className="vid-def-small">默认本机音频服务</div>
            <div className="vid-def-name">本机 ComfyUI 音频（IndexTTS 2.5 · Stable Audio 3 · ACE-Step） <span className="ac-tag local">本机能力</span></div>
            <div className="vid-def-sub">本机 = 工作台所在主机 · 当前实例 · 配音克隆、配乐、环境音效都在本机显卡运行，无需密钥、不按次计费</div>
            <div className="vid-def-tags">
              <span>○ 本机，无需密钥</span>
              <span className={comfyOnline ? 'ok' : 'warn'}>● {comfyOnline ? 'ComfyUI 在线' : '未启动 · 用时自动拉起'}</span>
              <span>· {gpuTxt}</span>
              <span>· 音频工作流 {okCount} / {aWfs.length} 可运行</span>
            </div>
          </div>
          <div className="vid-def-ops">
            <button className="btn" onClick={() => setSub && setSub('local')}>本机服务设置</button>
            <button className="btn primary" disabled={testBusy} onClick={testAudio}>{testBusy ? '测试中…' : '测试连接'}</button>
          </div>
        </div>
        <div className="vid-def-note">用途分工：台词配音、片段配乐与环境音在项目「后期工作台」逐句/按集生成；带歌词的人声整曲在「音乐工作室」生成；成片台词字幕转写在后期「语音转写字幕」中执行。</div>
      </div>

      {msg && <div className="ac-msg" style={{ marginBottom: 12 }}>{msg}</div>}

      {/* 2. 语音转写（ASR）实用配置块 */}
      <div className="vid-block">
        <div className="vid-block-head">
          <b>语音转写字幕（ASR）引擎</b>
          <span>{asr?.configured ? `● 当前生效：${asr.engine === 'local' ? '本机 Whisper' : 'API · ' + (asr.api?.provider || '')}` : '○ 尚未就绪 · 请选下方引擎或配置 API'}</span>
        </div>
        <div className="vid-interp-row">
          <div className="vid-interp-tabs">
            <button className={'vid-interp-tab' + (asr?.engine === 'local' ? ' active' : '')} disabled={!asr?.local?.available || asrBusy} onClick={() => switchAsr('local')}>本机 Whisper · 离线免费</button>
            <button className={'vid-interp-tab' + (asr?.engine === 'api' ? ' active' : '')} disabled={!asr?.api?.configured || asrBusy} onClick={() => switchAsr('api')}>API 接口 · 云端转写</button>
          </div>
          {asr?.local?.available && (asr?.local?.models || []).length > 0 && (
            <div className="vid-interp-x">
              <label>本机模型档位</label>
              <select value={asr?.local?.selected || asr?.local?.model || ''} disabled={asrBusy} onChange={e => switchAsr('local', e.target.value)}>
                {(asr.local.models || []).map(m => <option key={m.id} value={m.id}>{m.name}{m.size_mb ? `（${m.size_mb}MB）` : ''}</option>)}
              </select>
            </div>
          )}
          <div className="vid-interp-desc">
            {asr?.engine === 'local'
              ? `正在使用本机 Whisper 离线转写${asr?.local?.model ? '（模型档位 ' + asr.local.model + '）' : ''}：直接用本机 GPU/CPU 把镜头音轨转成带时间轴的字幕，免费且数据不出本机。`
              : asr?.engine === 'api'
                ? `正在使用 API 语音转写接口：${asr.api.provider} · ${asr.api.model}（POST /audio/transcriptions），适合无本机 Whisper 模型或批量转写场景。`
                : (asr?.hint || '正在读取语音转写引擎状态…')}
            {asr && !asr?.api?.configured && (
              <div style={{ marginTop: 6 }}>
                <button className="btn small" onClick={() => { setAudioIf('cloud'); setMsg('在下方选择「OpenAI 兼容 · 语音转文字」或「硅基流动 · 语音转文字」预设，填入 Key 并点「保存并设为语音转写接口」即可开通云端转写') }}>去配置 API 语音转写 →</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. 后期默认工作流偏好 */}
      <div className="vid-block">
        <div className="vid-block-head">
          <b>后期默认音频工作流</b>
          <span>自动带入项目后期工作台 · 不影响临时切换</span>
        </div>
        <div className="aud-grid3">
          {[
            { k: 'tts', title: '默认 AI 配音（台词克隆）', list: ttsList, val: curTts },
            { k: 'music', title: '默认配乐工作流', list: musicList, val: curMusic },
            { k: 'amb', title: '默认环境音效工作流', list: ambList, val: curAmb },
          ].map(cfg => {
            const cur = findWf(cfg.list, cfg.val)
            return (
              <div className="aud-pref-card" key={cfg.k}>
                <label>{cfg.title}</label>
                <select value={cfg.val} onChange={e => setPrefVal(cfg.k, e.target.value)}>
                  {!cfg.list.length && <option value="">暂无工作流</option>}
                  {cfg.list.map(w => <option key={w.id} value={w.id}>{w.name}{w.runnable ? '' : '（缺依赖）'}</option>)}
                </select>
                <div className="aud-pref-meta">
                  {cur ? (
                    <>
                      <span style={{ color: cur.runnable ? '#5eead4' : '#fbbf24' }}>{cur.runnable ? '● 可运行' : '⚠ 缺依赖，生成前需补齐'}</span>
                      {(cur.durationMin || cur.durationMax) ? ` · 时长 ${cur.durationMin || 1}~${cur.durationMax || 60}s` : ''}
                      {cur.defaultSeconds ? ` · 默认 ${cur.defaultSeconds}s` : ''}
                    </>
                  ) : '未检测到可用工作流'}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* 4. 左右分栏：可选音频接口 / 能力（与视频页 vid-split 一致） */}
      <div className="vid-split">
        <aside className="vid-list">
          <div className="vid-list-head">音频接口与能力 <span>4 项</span></div>
          <button className={'vid-item' + (audioIf === 'tts' ? ' active' : '')} onClick={() => setAudioIf('tts')}>
            <span className="vid-item-l">
              <b>{audioIf === 'tts' ? '默认 ' : ''}本机 AI 配音（声音克隆）</b>
              <em>{ttsList.filter(w => w.runnable).length}/{ttsList.length} 套 IndexTTS 2.5 工作流可运行</em>
            </span>
            <span className="vid-item-r">
              <span className="ac-tag local">本机能力</span>
              <i className={'ac-dot ' + (ttsList.some(w => w.runnable) ? 'ac-dot-good' : 'ac-dot-bad')} />
            </span>
          </button>
          <button className={'vid-item' + (audioIf === 'sfx' ? ' active' : '')} onClick={() => setAudioIf('sfx')}>
            <span className="vid-item-l">
              <b>配乐与环境音效</b>
              <em>{aWfs.filter(w => !isTts(w) && w.runnable).length}/{aWfs.filter(w => !isTts(w)).length} 套可运行 · Stable Audio / ACE-Step</em>
            </span>
            <span className="vid-item-r">
              <span className="ac-tag local">本机能力</span>
              <i className={'ac-dot ' + (aWfs.some(w => !isTts(w) && w.runnable) ? 'ac-dot-good' : 'ac-dot-bad')} />
            </span>
          </button>
          <button className={'vid-item' + (audioIf === 'ace' ? ' active' : '')} onClick={() => setAudioIf('ace')}>
            <span className="vid-item-l">
              <b>AI 整曲引擎（ACE-Step 1.5）</b>
              <em>{ace ? (ace.runnable ? '权重已就绪 · 支持人声歌曲与纯音乐' : `缺 ${(ace.missing_models || []).length} 个权重文件 · 可一键安装`) : '读取模型状态中…'}</em>
            </span>
            <span className="vid-item-r">
              <span className="ac-tag">模型引擎</span>
              <i className={'ac-dot ' + (ace?.runnable ? 'ac-dot-good' : 'ac-dot-bad')} />
            </span>
          </button>
          <button className={'vid-item' + (audioIf === 'cloud' ? ' active' : '')} onClick={() => setAudioIf('cloud')}>
            <span className="vid-item-l">
              <b>云端语音转写接口（ASR API）</b>
              <em>{asr?.api?.configured ? `已配置：${asr.api.provider} · ${asr.api.model}` : '未配置 · 支持 Whisper / SenseVoice'}</em>
            </span>
            <span className="vid-item-r">
              <span className="ac-tag">API 接口</span>
              <i className={'ac-dot ' + (asr?.api?.configured ? 'ac-dot-good' : 'ac-dot-bad')} />
            </span>
          </button>
          <div className="vid-legend">
            <span><i className="ac-dot ac-dot-good" /> 就绪</span>
            <span><i className="ac-dot ac-dot-bad" /> 缺依赖 / 未配置</span>
          </div>
        </aside>

        <section className="vid-detail">
          {audioIf === 'tts' && (
            <>
              <div className="vid-d-head">
                <div>
                  <b>本机 AI 配音（IndexTTS 2.5 声音克隆）</b>
                  <div className="vid-d-sub">用一段 3~15 秒清晰人声作为音色参考克隆台词；支持按说话人设置专属音色、按语气自动映射情感向量与语速</div>
                </div>
                <span className="ac-tag local">本机能力</span>
              </div>
              <div className="vid-field">
                <label>查看内置配音适配器</label>
                <div className="vid-adapters">
                  <select value={curDetailWf ? curDetailWf.id : ''} onChange={e => setViewWf(e.target.value)}>
                    {ttsList.map((w, i) => <option key={w.id} value={w.id}>{`T${i + 1} · ${w.name}${w.runnable ? '' : '（缺依赖）'}`}</option>)}
                  </select>
                  {curDetailWf && (
                    <div className="vid-adapter-info">
                      <b>{curDetailWf.name}</b>
                      <span>{wfStatusText(curDetailWf)}{curDetailWf.nodeCount ? ` · ${curDetailWf.nodeCount} 节点` : ''} · 需要 1 段音色参考音频</span>
                      {curDetailWf.desc && <em>{curDetailWf.desc}</em>}
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                        <button className="btn small" onClick={() => { location.hash = '#/workflows?use=audio' }}>打开工作流库 →</button>
                        <button className="btn small" onClick={() => setSub && setSub('local')}>本机 ComfyUI 设置 →</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="vid-field">
                <label>本机 ComfyUI 地址</label>
                <div className="vid-addr">
                  <input readOnly value={sys?.comfy?.url || 'http://127.0.0.1:6008'} />
                  <span className={'vid-state ' + (comfyOnline ? 'ok' : 'warn')}>{comfyOnline ? '● 在线' : '● 未启动 · 用时自动拉起'}{sys?.comfy?.version ? ' · v' + sys.comfy.version : ''}</span>
                </div>
              </div>
              <div className="vid-hint">配音需要音色参考音频：在项目后期工作台的「对白配音」里，按说话人绑定专属音色参考或整集默认参考后，即可逐句「AI 配音」并自动绑定到该句台词。情感向量版支持按语气调整情绪，零样本版侧重快速克隆音色。</div>
            </>
          )}

          {audioIf === 'sfx' && (
            <>
              <div className="vid-d-head">
                <div>
                  <b>本机配乐与环境音效</b>
                  <div className="vid-d-sub">给整集或单镜头生成背景音乐、氛围乐与雨声/风声/人群/脚步等环境音效；提示词里写英文风格与乐器效果更稳</div>
                </div>
                <span className="ac-tag local">本机能力</span>
              </div>
              <div className="vid-field">
                <label>选择要查看的配乐 / 音效适配器</label>
                <div className="vid-adapters">
                  <select value={curDetailWf ? curDetailWf.id : ''} onChange={e => setViewWf(e.target.value)}>
                    {[...musicList, ...ambList].map(w => <option key={w.id} value={w.id}>{`${kindLabel(w)} · ${w.name}${w.runnable ? '' : '（缺依赖）'}`}</option>)}
                  </select>
                  {curDetailWf && (
                    <div className="vid-adapter-info">
                      <b>{curDetailWf.name}</b>
                      <span>{wfStatusText(curDetailWf)}{curDetailWf.durationMin ? ` · 支持 ${curDetailWf.durationMin}~${curDetailWf.durationMax}s` : ''}{curDetailWf.defaultSeconds ? ` · 默认 ${curDetailWf.defaultSeconds}s` : ''}</span>
                      {curDetailWf.description && <em>{curDetailWf.description}</em>}
                      {!curDetailWf.runnable && (curDetailWf.missingModels || []).length > 0 && (
                        <em style={{ color: '#fbbf24', fontStyle: 'normal' }}>缺失权重：{curDetailWf.missingModels.join('、')}</em>
                      )}
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                        <button className="btn small" onClick={() => { location.hash = '#/workflows?use=audio' }}>打开工作流库 →</button>
                        <button className="btn small" onClick={() => { location.hash = '#/music' }}>去音乐工作室 →</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="vid-field">
                <label>当前默认配乐 / 环境音</label>
                <div className="vid-readonly">配乐默认：{findWf(musicList, curMusic)?.name || '未选'}（{curMusic && findWf(musicList, curMusic)?.runnable ? '可运行' : '缺依赖'}）　|　环境音默认：{findWf(ambList, curAmb)?.name || '未选'}（{curAmb && findWf(ambList, curAmb)?.runnable ? '可运行' : '缺依赖'}）</div>
              </div>
              <div className="vid-hint">提示：下方表格中点击任意「缺依赖」的工作流行，可直接看到具体缺失的模型文件路径，去 ComfyUI 对应目录补齐权重后即可点亮「就绪」。AI 整曲带人声歌曲建议用下方「音乐工作室」。</div>
            </>
          )}

          {audioIf === 'ace' && (
            <>
              <div className="vid-d-head">
                <div>
                  <b>ACE-Step 1.5 大模型引擎（AI 整曲配乐 / 人声歌曲）</b>
                  <div className="vid-d-sub">音乐工作室的 AI 整曲与纯音乐大模型：支持 10~240 秒整曲、歌词人声与纯音乐双模式</div>
                </div>
                <span className={'ac-tag' + (ace?.runnable ? ' local' : '')}>{ace?.runnable ? '已就绪' : '缺模型权重'}</span>
              </div>
              {!ace ? (
                <div className="vid-cloud-empty">正在读取 ACE-Step 1.5 模型状态…</div>
              ) : (
                <>
                  <div className="aud-ace-stats">
                    <div><span>引擎状态</span><b style={{ color: ace.runnable ? '#34d399' : '#fbbf24' }}>{ace.runnable ? '● 可直接运行' : `缺 ${(ace.missing_models || []).length} 个文件`}</b></div>
                    <div><span>权重总体积</span><b>约 {ace.total_size_gb || 9.34} GB</b></div>
                    <div><span>模型盘可用空间</span><b style={{ color: (ace.disk_avail_gb || 0) >= (ace.total_size_gb || 9.34) ? '#34d399' : '#f87171' }}>{ace.disk_avail_gb !== undefined ? ace.disk_avail_gb + ' GB' : '—'}</b></div>
                    <div><span>支持时长</span><b>{ace.duration_min || 10} ~ {ace.duration_max || 240} 秒</b></div>
                  </div>
                  <div className="vid-field" style={{ marginTop: 12 }}>
                    <label>权重文件明细（位于 {ace.models_dir || '/opt/ComfyUI/models'}）</label>
                    <table className="ac-table">
                      <thead><tr><th>模型文件</th><th style={{ width: 110 }}>大小</th><th style={{ width: 110 }}>状态</th></tr></thead>
                      <tbody>
                        {(ace.files || []).map(f => (
                          <tr key={f.target_rel}>
                            <td style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>{f.target_rel}</td>
                            <td>{f.size_gb} GB</td>
                            <td><span className={'ac-status ' + (f.exists ? 'ok' : 'warn')}>{f.exists ? '● 已就位' : '○ 待下载'}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="vid-field" style={{ marginTop: 10 }}>
                    <label>外置存储目录（可选：留空自动安装到默认模型盘，不占系统盘）</label>
                    <div className="vid-addr">
                      <input value={aceRoot} onChange={e => setAceRoot(e.target.value)} placeholder="例如 /root/autodl-tmp/models（挂载大数据盘时使用）" />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
                    <button className="btn primary" disabled={aceBusy || ace.runnable} onClick={downloadAce}>
                      {ace.runnable ? '模型权重已就绪' : aceBusy ? '提交下载中…' : `一键下载模型权重（约 ${ace.total_size_gb || 9.34} GB）`}
                    </button>
                    <button className="btn" onClick={loadAce}>刷新模型状态</button>
                    <button className="btn" onClick={() => { location.hash = '#/music' }}>打开音乐工作室 →</button>
                  </div>
                  {aceTask && (
                    <div className="vid-adapter-info" style={{ marginTop: 10 }}>
                      <b>后台下载任务进行中</b>
                      <span>提交时间 {aceTask.startedAt} · 本页每 10 秒自动检查一次权重是否安装完成，也可到右上角「任务」中心查看实时进度。</span>
                    </div>
                  )}
                </>
              )}
              <div className="vid-hint">不想下载大模型也能立即出歌：打开「音乐工作室」，在「本机编曲合成」中编配和弦与乐器后用本机合成器直接导出音频，完全不依赖上述权重。</div>
            </>
          )}

          {audioIf === 'cloud' && (
            <>
              <div className="vid-d-head">
                <div>
                  <b>云端语音转写接口（ASR API）</b>
                  <div className="vid-d-sub">OpenAI 兼容 /audio/transcriptions 接口 · 用于后期工作台「语音转写字幕」· 保存后可立即设为当前转写引擎</div>
                </div>
                <span className="ac-tag">API 接口</span>
              </div>
              {asr?.api?.configured && (
                <div className="vid-cloud-empty" style={{ marginBottom: 12 }}>
                  当前已检测到 API 转写接口：{asr.api.provider} · {asr.api.model}（{asr.engine === 'api' ? '当前正在使用 API 引擎' : '尚未启用'}）
                  {asr.engine !== 'api' && <button className="btn small" style={{ marginLeft: 10 }} disabled={asrBusy} onClick={() => switchAsr('api')}>立即启用 API 引擎</button>}
                </div>
              )}
              <ProviderManager providers={providers} reloadProviders={reloadProviders} settings={settings} reloadSettings={async () => { if (reloadSettings) await reloadSettings(); await loadAsr() }} mode="audio" />
              <div className="vid-hint">推荐：国内环境用「硅基流动 · 语音转文字（SenseVoice）」转写快、免代理；也可用任意自建 Whisper / FunASR 兼容端点（选「自定义音频转写接口」）。</div>
            </>
          )}
        </section>
      </div>

      {/* 5. 全部音频工作流总览（可点击展开缺失明细） */}
      <div className="ac-section" style={{ marginTop: 14 }}>
        <div className="ac-default">
          <div>
            <div className="hint">音频工作流总览</div>
            <div className="ac-def-name">可运行 {okCount} / {aWfs.length} 套 · 点击工作流行查看缺失明细</div>
          </div>
          <button className="btn primary" onClick={() => { location.hash = '#/workflows?use=audio' }}>打开工作流库 →</button>
        </div>
        <table className="ac-table" style={{ marginTop: 12 }}>
          <thead><tr><th>工作流</th><th style={{ width: 110 }}>类别</th><th style={{ width: 150 }}>状态</th><th style={{ width: 210 }}>说明 / 时长</th></tr></thead>
          <tbody>
            {aWfs.map(w => {
              const open = openWf === w.id
              const missN = (w.missingNodes || []).length
              const missM = (w.missingModels || []).length
              return (
                <React.Fragment key={w.id}>
                  <tr className="aud-wf-row" onClick={() => setOpenWf(open ? '' : w.id)}>
                    <td><b>{w.name}</b></td>
                    <td><span className={'ac-tag' + (kindLabel(w) === '配音克隆' ? ' local' : '')}>{kindLabel(w)}</span></td>
                    <td><span className={'ac-status ' + (w.runnable ? 'ok' : 'warn')}>{w.runnable ? '● 就绪' : `⚠ 缺 ${missN + missM || '依赖'} 项`}</span></td>
                    <td className="hint">
                      {w.durationMin ? `${w.durationMin}~${w.durationMax}s · ` : ''}{w.nodeCount ? `${w.nodeCount} 节点` : (w.missingModels?.length ? `缺模型 ${w.missingModels.length}` : '查看明细')}
                      {!w.runnable && <span style={{ marginLeft: 6, opacity: .75 }}>{open ? '▴' : '▾'}</span>}
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={4}>
                        <div className="aud-miss-box">
                          {w.runnable ? (
                            <span>✔ 该工作流节点与模型依赖完整，可直接运行。{w.description || w.desc || ''}</span>
                          ) : (
                            <>
                              <div>缺失明细（补齐后刷新本页即变为「就绪」）：</div>
                              {(w.missingModels || []).length > 0 && (
                                <div style={{ marginTop: 4 }}>缺失模型文件（{missM}）：<br />{(w.missingModels || []).map(m => <code key={m}>{m}</code>)}</div>
                              )}
                              {(w.missingNodes || []).length > 0 && (
                                <div style={{ marginTop: 4 }}>缺失自定义节点（{missN}）：<br />{(w.missingNodes || []).map(n => <code key={n}>{n}</code>)}</div>
                              )}
                              {!(w.missingModels || []).length && !(w.missingNodes || []).length && <div>请在「工作流库」中打开该工作流执行一次自检，或检查 ComfyUI 节点服务是否正常。</div>}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
