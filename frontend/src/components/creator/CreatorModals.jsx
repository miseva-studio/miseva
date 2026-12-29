import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { get, post, fetchAssetLibrary } from './CreatorApi.js'

const TTS_PRESETS = [
  { label: '火山方舟 · 豆包语音', base_url: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-tts-2-0', voice: 'zh_female_cancan_mars_bigtts' },
  { label: '硅基流动 · CosyVoice', base_url: 'https://api.siliconflow.cn/v1', model: 'FunAudioLLM/CosyVoice2-0.5B', voice: 'FunAudioLLM/CosyVoice2-0.5B:alex' },
]

function SecretInput({ value, onChange, placeholder, setEye }) {
  return (
    <div className="xst-pw-wrap">
      <input type="password" autoComplete="new-password" value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
      <span className="xst-pw-eye" title="临时显示输入内容" onMouseDown={() => setEye(true)} onMouseUp={() => setEye(false)} onMouseLeave={() => setEye(false)} onClick={() => setEye(true)}>👁</span>
    </div>
  )
}

export function KeySettingsModal({ onClose, initialTab = 'kling', onSaved, showToast }) {
  const [tab, setTab] = useState(initialTab || 'kling')
  const [cfg, setCfg] = useState(null)
  const [draft, setDraft] = useState({ kling: {}, tripo: {}, tts: {}, oss: {}, public_origin: '' })
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState('')
  const [testMsg, setTestMsg] = useState({}) // {kling: {ok, text}, ...}
  const [showPass, setShowPass] = useState(false)

  const load = async () => {
    try {
      const j = await get('/api/creator/config')
      setCfg(j)
      setDraft(d => ({ ...d, public_origin: j.public_origin || '' }))
    } catch (e) { showToast && showToast('读取配置失败：' + e.message) }
  }
  useEffect(() => { load() }, [])

  const setSub = (group, k, v) => setDraft(d => ({ ...d, [group]: { ...(d[group] || {}), [k]: v } }))

  const saveGroup = async (group) => {
    setSaving(true)
    try {
      const payload = {}
      if (group === 'public_origin') {
        payload.public_origin = draft.public_origin || ''
        if (draft.oss) payload.oss = draft.oss
      } else {
        const clean = {}
        Object.entries(draft[group] || {}).forEach(([k, v]) => {
          if (v !== undefined && v !== '') clean[k] = v
        })
        payload[group] = clean
      }
      const next = await post('/api/creator/config', payload)
      setCfg(next)
      setDraft(d => ({ ...d, [group]: {}, public_origin: next.public_origin || '' }))
      showToast && showToast('配置已加密保存 ✓')
      onSaved && onSaved(next)
      return next
    } catch (e) {
      showToast && showToast('保存失败：' + e.message)
      return null
    } finally {
      setSaving(false)
    }
  }

  const runTest = async (target) => {
    setTesting(target)
    try {
      // 先静默保存当前填写的新草稿（保证测试的就是要用的），再发起只读测试
      const clean = {}
      Object.entries(draft[target] || {}).forEach(([k, v]) => { if (v !== undefined && v !== '') clean[k] = v })
      const body = { target, draft: clean }
      const r = await post('/api/creator/test', body)
      setTestMsg(m => ({ ...m, [target]: { ok: !!r.ok, text: r.message } }))
      if (r.ok && Object.keys(clean).length) {
        await saveGroup(target)
      }
    } catch (e) {
      setTestMsg(m => ({ ...m, [target]: { ok: false, text: e.message } }))
    } finally {
      setTesting('')
    }
  }

  const inp = (group, key, fieldKey, placeholderText) => (
    <input
      type={fieldKey ? (showPass ? 'text' : 'password') : 'text'}
      autoComplete={fieldKey ? 'new-password' : 'off'}
      value={(draft[group] || {})[key] || ''}
      placeholder={placeholderText || '请输入'}
      onChange={e => setSub(group, key, e.target.value)}
    />
  )

  const badge = (ok, okText) => ok
    ? <span className="xst-status-pill ok">● {okText || '已配置密钥'}</span>
    : <span className="xst-status-pill warn">● 尚未配置</span>

  const testResult = (target) => {
    const m = testMsg[target]
    if (!m) return null
    return <div className={'xst-test-msg ' + (m.ok ? 'ok' : 'err')}>{m.ok ? '✓ ' : '✕ '}{m.text}</div>
  }

  return createPortal(
    <div className="xst-modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="xst-modal">
        <div className="xst-modal-head">
          <div>
            <b>🔑 云端引擎与配音密钥配置</b>
            <span className="xst-modal-sub">密钥采用 Fernet 加密存储在服务器，界面只显示掩码，绝不回显明文</span>
          </div>
          <button type="button" className="xst-close-btn" onClick={onClose}>✕</button>
        </div>

        <div className="xst-modal-tabs">
          {[['kling', '🎬 可灵（数字人 / 动作模仿）'], ['tripo', '🧊 Tripo（3D 生成）'], ['tts', '🎙 配音语音 TTS'], ['public_origin', '🌐 公网与 OSS 托管']].map(([k, label]) => (
            <button key={k} type="button" className={'xst-mtab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>

        <div className="xst-modal-body">
          {!cfg ? <div className="xst-empty-sm">加载配置中…</div> : (
            <>
              {tab === 'kling' && (
                <div className="xst-cfg-sec">
                  <div className="xst-cfg-sec-h">
                    <span>可灵 AI 官方开放平台</span>
                    {badge(cfg.kling?.ready, '已配置可灵密钥')}
                    <a className="xst-link" href="https://app.klingai.com/cn/dev" target="_blank" rel="noopener noreferrer">去申请密钥 ↗</a>
                  </div>
                  <div className="xst-tip-box">
                    支持两种鉴权方式（任选其一）：<br />
                    <b>① 官方 AK / SK 双密钥</b>：同时填写下方 AccessKey ID 和 AccessKey Secret，系统自动签发 30 分钟 HS256 JWT；<br />
                    <b>② 单个 API Key / 兼容网关 Token</b>：只填「API Key / Bearer Token」即可直连调用。
                  </div>
                  <div className="xst-form-grid2">
                    <label className="xst-field">
                      <span>AccessKey ID {cfg.kling?.access_key_set && <em className="xst-mask-note">当前：{cfg.kling.access_key_mask}</em>}</span>
                      {inp('kling', 'access_key', true, cfg.kling?.access_key_set ? '已加密保存，输入新值可覆盖' : '输入 AccessKey ID')}
                    </label>
                    <label className="xst-field">
                      <span>AccessKey Secret {cfg.kling?.secret_key_set && <em className="xst-mask-note">已保存 {cfg.kling.secret_key_mask}</em>}</span>
                      {inp('kling', 'secret_key', true, cfg.kling?.secret_key_set ? '已加密保存，输入新值可覆盖' : '输入 AccessKey Secret')}
                    </label>
                  </div>
                  <label className="xst-field">
                    <span>或填单个 API Key / Token {cfg.kling?.api_key_set && <em className="xst-mask-note">当前：{cfg.kling.api_key_mask}</em>}</span>
                    {inp('kling', 'api_key', true, cfg.kling?.api_key_set ? '已配置，留空保持不变' : '如未使用 AK/SK，可在此填写单 Token')}
                  </label>
                  <label className="xst-field">
                    <span>接口 Base URL（国内直连，无需修改）</span>
                    {inp('kling', 'base_url', false)}
                  </label>
                  <p style={{ margin: 0, fontSize: 11.5, color: 'var(--xst-muted)' }}>默认 Base URL：{cfg.kling?.base_url}</p>
                  {testResult('kling')}
                </div>
              )}

              {tab === 'tripo' && (
                <div className="xst-cfg-sec">
                  <div className="xst-cfg-sec-h">
                    <span>Tripo 3D 官方开放平台（v3 最新接口）</span>
                    {badge(cfg.tripo?.ready, '已配置 API Key')}
                    <a className="xst-link" href="https://developers.tripo3d.com/zh/keys" target="_blank" rel="noopener noreferrer">去控制台获取 Key ↗</a>
                  </div>
                  <div className="xst-tip-box">
                    使用 Tripo 最新 <b>H3.5 / H3.1 / P2</b> 模型（<code>openapi.tripo3d.com/v3</code> 国内直连）。「测试连接」调用免费只读余额查询接口，<b>不消耗积分</b>，成功后直接显示账户剩余积分。
                  </div>
                  <label className="xst-field">
                    <span>Tripo API Key {cfg.tripo?.api_key_set && <em className="xst-mask-note">当前：{cfg.tripo.api_key_mask}</em>}</span>
                    {inp('tripo', 'api_key', true, cfg.tripo?.api_key_set ? '已加密保存，输入新值可覆盖' : '输入 tsk_ 开头的 API Key')}
                  </label>
                  <div className="xst-form-grid2">
                    <label className="xst-field">
                      <span>接口 Base URL</span>
                      {inp('tripo', 'base_url', false, 'https://openapi.tripo3d.com/v3')}
                    </label>
                    <label className="xst-field">
                      <span>默认 3D 模型版本</span>
                      <select value={(draft.tripo || {}).model || cfg.tripo?.model || 'v3.5-20261108'} onChange={e => setSub('tripo', 'model', e.target.value)}>
                        <option value="v3.5-20261108">v3.5-20261108（H3.5 旗舰）</option>
                        <option value="v3.1-20260211">v3.1-20260211（H3.1 四边面/低模）</option>
                        <option value="v3.0-20250812">v3.0-20250812（H3.0 稳定）</option>
                        <option value="P2-20260801">P2-20260801（P2 低模旗舰）</option>
                        <option value="P1-20260311">P1-20260311（P1 低模极速）</option>
                      </select>
                    </label>
                  </div>
                  {testResult('tripo')}
                </div>
              )}

              {tab === 'tts' && (
                <div className="xst-cfg-sec">
                  <div className="xst-cfg-sec-h">
                    <span>文本转语音 TTS（OpenAI 兼容 /audio/speech 接口）</span>
                    {badge(cfg.tts?.ready, '已配置 TTS')}
                  </div>
                  <div className="xst-tip-box">
                    用于数字人「输入台词自动合成配音」。支持火山方舟、硅基流动、阿里云百炼等兼容接口。<b>不想配 TTS 也可直接用数字人页面的「上传音频」导入本地录音/MP3，一样能生成数字人。</b>
                  </div>
                  <div className="xst-preset-row">
                    {TTS_PRESETS.map(p => (
                      <button key={p.label} type="button" className="xst-chip-btn" onClick={() => setDraft(d => ({ ...d, tts: { ...(d.tts || {}), base_url: p.base_url, model: p.model, voice: p.voice } }))}>填入预设：{p.label}</button>
                    ))}
                  </div>
                  <label className="xst-field">
                    <span>Base URL</span>
                    {inp('tts', 'base_url', false, '如 https://ark.cn-beijing.volces.com/api/v3')}
                  </label>
                  <p style={{ margin: '-6px 0 0', fontSize: 11.5, color: 'var(--xst-muted)' }}>当前已保存：{cfg.tts?.base_url || '—'}</p>
                  <label className="xst-field">
                    <span>API Key {cfg.tts?.api_key_set && <em className="xst-mask-note">当前：{cfg.tts.api_key_mask}</em>}</span>
                    {inp('tts', 'api_key', true, cfg.tts?.api_key_set ? '已加密保存，输入新值可覆盖' : '输入语音服务 API Key')}
                  </label>
                  <div className="xst-form-grid2">
                    <label className="xst-field">
                      <span>模型名称 Model</span>
                      {inp('tts', 'model', false, '如 doubao-seed-tts-2-0')}
                    </label>
                    <label className="xst-field">
                      <span>音色名称 Voice</span>
                      {inp('tts', 'voice', false, '如 zh_female_cancan_mars_bigtts')}
                    </label>
                  </div>
                  <label className="xst-field">
                    <span>语速倍数（0.8 ~ 1.3）</span>
                    <div className="xst-range-row">
                      <input type="range" min="0.8" max="1.3" step="0.05" value={(draft.tts || {}).speed || cfg.tts?.speed || 1} onChange={e => setSub('tts', 'speed', Number(e.target.value))} />
                      <b>{Number((draft.tts || {}).speed || cfg.tts?.speed || 1).toFixed(2)}x</b>
                    </div>
                  </label>
                  <p style={{ margin: 0, fontSize: 11.5, color: 'var(--xst-muted)' }}>当前已保存模型：{cfg.tts?.model || '未填'} · 音色：{cfg.tts?.voice || '未填'}</p>
                  {testResult('tts')}
                </div>
              )}

              {tab === 'public_origin' && (
                <div className="xst-cfg-sec">
                  <div className="xst-cfg-sec-h"><span>动作模仿本地视频的公网读取方案</span></div>
                  <div className="xst-tip-box">
                    数字人的图片和音频可直接编码发送，<b>只有动作模仿的本地视频需要公网链接</b>供可灵服务器下载。三选一即可：<br />
                    ① 在动作模仿页面直接填公网视频 URL（无需配置下面任何项）；<br />
                    ② 填本系统的公网访问域名（系统自动生成 3 小时有效、带 HMAC 防篡改签名的临时外链）；<br />
                    ③ 填你自己的阿里云 OSS（系统上传临时文件并生成 3 小时预签名链接，任务完成后自动删除临时文件）。
                  </div>
                  <label className="xst-field">
                    <span>方式 A：本系统公网访问地址（选填）</span>
                    <input type="text" value={draft.public_origin || ''} placeholder="例如 https://你的域名或内网穿透地址（不能填 127.0.0.1）" onChange={e => setDraft(d => ({ ...d, public_origin: e.target.value }))} />
                  </label>
                  <div className="xst-divider">方式 B：阿里云 OSS 自动临时托管（选填）</div>
                  {cfg.oss?.ready && <div style={{ marginBottom: 10 }}>{badge(true, 'OSS 托管已就绪')}</div>}
                  <div className="xst-form-grid2">
                    <label className="xst-field">
                      <span>OSS Endpoint</span>
                      <input type="text" value={(draft.oss || {}).endpoint ?? cfg.oss?.endpoint ?? ''} placeholder="oss-cn-hangzhou.aliyuncs.com" onChange={e => setSub('oss', 'endpoint', e.target.value)} />
                    </label>
                    <label className="xst-field">
                      <span>Bucket 名称</span>
                      <input type="text" value={(draft.oss || {}).bucket || ''} placeholder={cfg.oss?.bucket || '如 my-miseva-bucket（读写权限需支持公网预签名下载）'} onChange={e => setSub('oss', 'bucket', e.target.value)} />
                    </label>
                    <label className="xst-field">
                      <span>AccessKey ID</span>
                      <input type={showPass ? 'text' : 'password'} value={(draft.oss || {}).access_key || ''} placeholder={cfg.oss?.access_key_set ? '已保存，留空不变' : 'RAM 子账号 AK（仅授 PutObject/DeleteObject）'} onChange={e => setSub('oss', 'access_key', e.target.value)} />
                    </label>
                    <label className="xst-field">
                      <span>AccessKey Secret</span>
                      <input type={showPass ? 'text' : 'password'} value={(draft.oss || {}).secret_key || ''} placeholder={cfg.oss?.secret_key_set ? '已保存，留空不变' : '对应 Secret'} onChange={e => setSub('oss', 'secret_key', e.target.value)} />
                    </label>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={showPass} onChange={e => setShowPass(e.target.checked)} /> 临时显示密码输入框内容
                  </label>
                </div>
              )}
            </>
          )}
        </div>

        <div className="xst-modal-foot">
          <div className="xst-foot-left">
            {(tab === 'kling' || tab === 'tripo' || tab === 'tts') && (
              <button type="button" className="xst-btn ghost" disabled={!!testing} onClick={() => runTest(tab)}>
                {testing === tab ? '正在只读测试…' : '⚡ 测试连接（不扣费）'}
              </button>
            )}
          </div>
          <div className="xst-foot-right">
            <button type="button" className="xst-btn" onClick={onClose}>关闭</button>
            <button type="button" className="xst-btn primary" disabled={saving} onClick={async () => { const ok = await saveGroup(tab === 'public_origin' ? 'public_origin' : tab); if (ok) showToast && showToast('全部保存成功，可以直接开始创作了') }}>
              {saving ? '保存中…' : '💾 保存当前页配置'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export function AssetPickerModal({ kind = 'image', title, onClose, onPick }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [kw, setKw] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    fetchAssetLibrary(kind).then(list => { setItems(list); setLoading(false) }).catch(e => { setErr(e.message); setLoading(false) })
  }, [kind])

  const filtered = items.filter(it => !kw.trim() || (it.name || '').toLowerCase().includes(kw.toLowerCase()))

  return createPortal(
    <div className="xst-modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="xst-modal wide">
        <div className="xst-modal-head">
          <div><b>{title || (kind === 'image' ? '从素材库选择图片' : '从素材库选择音频')}</b><span className="xst-modal-sub">共 {items.length} 项，选中后直接作为参考素材使用</span></div>
          <button type="button" className="xst-close-btn" onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: '12px 20px 0' }}>
          <input className="xst-search-input" placeholder="搜索素材名称…" value={kw} onChange={e => setKw(e.target.value)} />
        </div>
        <div className="xst-modal-body">
          {loading ? <div className="xst-empty-sm">正在加载素材库…</div> :
            err ? <div className="xst-empty-sm">读取失败：{err}</div> :
              filtered.length === 0 ? <div className="xst-empty-sm">素材库暂无匹配的{kind === 'image' ? '图片' : '音频'}素材，可直接在左侧面板点击「上传本地文件」</div> : (
                <div className="xst-pick-grid">
                  {filtered.map(it => (
                    <div key={it.id} className="xst-pick-card" onClick={() => { onPick(it); onClose() }}>
                      {kind === 'image' ? <img src={it.url} alt={it.name} loading="lazy" /> : <div className="xst-audio-ico">🎵</div>}
                      <div className="xst-pick-name" title={it.name}>{it.name}</div>
                    </div>
                  ))}
                </div>
              )}
        </div>
        <div className="xst-modal-foot">
          <span style={{ fontSize: 12, color: 'var(--xst-muted)' }}>素材均来自本机已入库资产</span>
          <button type="button" className="xst-btn" onClick={onClose}>取消</button>
        </div>
      </div>
    </div>,
    document.body
  )
}
