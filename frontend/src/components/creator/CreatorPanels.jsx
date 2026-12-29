import React, { useRef, useState } from 'react'
import { uploadCreatorFile, post, fmtSize } from './CreatorApi.js'

export const DEFAULT_PARAMS = {
  digital: { image_url: '', audio_source: 'upload', audio_url: '', text: '', prompt: '', mode: 'std', watermark: false, title: '' },
  motion: { image_url: '', video_source: 'upload', video_url: '', character_orientation: 'image', model_name: 'kling-v2-6', keep_original_sound: 'yes', prompt: '', mode: 'std', watermark: false, title: '' },
  '3d': {
    mode: 'text', prompt: '', negative_prompt: '', image_url: '', views: { front: '', left: '', back: '', right: '' },
    model: 'v3.5-20261108', texture: true, pbr: true, texture_quality: 'standard', geometry_quality: 'standard', upscale: false,
    quad: false, smart_low_poly: false, generate_parts: false, face_limit: 8000, title: '',
  },
}

const MODEL_LIST = [
  { id: 'v3.5-20261108', name: 'H3.5 旗舰（推荐）', sub: 'v3.5-20261108 · 最高 200 万面 · 8K 纹理 · 超清几何', quad: false, slp: false, h35: true, p: false },
  { id: 'v3.1-20260211', name: 'H3.1 高精度', sub: 'v3.1-20260211 · 支持四边面与智能低模拓扑', quad: true, slp: true, h35: false, p: false },
  { id: 'v3.0-20250812', name: 'H3.0 稳定版', sub: 'v3.0-20250812 · 上一代稳定 · 支持四边面', quad: true, slp: true, h35: false, p: false },
  { id: 'P2-20260801', name: 'P2 低模旗舰', sub: 'P2-20260801 · 新一代游戏低模 · 支持四边面', quad: true, slp: false, h35: false, p: true },
  { id: 'P1-20260311', name: 'P1 低模极速', sub: 'P1-20260311 · 50~20,000 面 · 移动端原型', quad: false, slp: false, h35: false, p: true },
]

function curModelInfo(modelId) {
  return MODEL_LIST.find(m => m.id === modelId) || MODEL_LIST[0]
}

export function estimate3D(p) {
  const mi = curModelInfo(p.model)
  const texOn = !!(p.texture || p.pbr) && !p.generate_parts
  const tq = p.texture_quality || 'standard'
  let base = 30
  if (texOn) {
    if (tq === 'extreme' && mi.h35) base = 60
    else if (tq === 'detailed') base = 50
    else base = 40
  }
  let extra = 0
  if (mi.h35 && p.geometry_quality === 'detailed') extra += 15
  if (p.generate_parts) extra += 30
  const credits = base + extra
  return { credits, cny: (credits * 0.07).toFixed(2), eta: mi.p ? '约 30~90 秒' : '约 1~3 分钟' }
}

// 通用媒体素材上传 / 素材库挑选 / URL 输入组件
export function MediaBox({
  kind = 'image', value, onChange, label, hint, openPicker, toast,
  uploadLabel = '上传本地文件', allowLib = true, libKind, showUrlInput = true, accept,
}) {
  const fileRef = useRef(null)
  const [upPct, setUpPct] = useState(null)
  const [urlDraft, setUrlDraft] = useState('')

  const doUpload = async (file) => {
    if (!file) return
    setUpPct(0)
    try {
      const r = await uploadCreatorFile(file, kind, pct => setUpPct(pct))
      onChange(r.url, { name: r.name, size: r.size })
      toast && toast('上传成功：' + r.name)
    } catch (e) {
      toast && toast('上传失败：' + e.message)
    } finally {
      setUpPct(null)
    }
  }

  const isImg = kind === 'image'
  const isVideo = kind === 'video'
  const isAudio = kind === 'audio'

  return (
    <div className="xst-mbox">
      {label && <div className="xst-label-line"><b>{label}</b>{hint && <span>{hint}</span>}</div>}
      <div
        className={'xst-mbox-drop' + (value ? ' filled' : '')}
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) doUpload(f) }}
      >
        {value ? (
          <div className="xst-mbox-preview">
            {isImg && <img src={value} alt="参考素材" onError={e => { e.currentTarget.style.opacity = 0.35 }} />}
            {isVideo && <video src={value} controls preload="metadata" />}
            {isAudio && <div className="xst-audio-prev"><div className="xst-audio-badge">🎵 配音音频已就绪</div><audio src={value} controls preload="metadata" /></div>}
            <div className="xst-mbox-actions">
              <span className="xst-mbox-url" title={value}>{value.startsWith('http') ? value : '已上传本地素材'}</span>
              <button type="button" className="xst-mini-btn" onClick={() => fileRef.current && fileRef.current.click()}>替换</button>
              <button type="button" className="xst-mini-btn danger" onClick={() => onChange('')}>清除</button>
            </div>
          </div>
        ) : (
          <div className="xst-mbox-empty" onClick={() => upPct === null && fileRef.current && fileRef.current.click()}>
            <div className="xst-mbox-ic">{isImg ? '🖼️' : isVideo ? '🎞️' : '🎵'}</div>
            <div className="xst-mbox-tip">{upPct !== null ? `正在上传 ${upPct}%…` : (isVideo ? '点击上传或拖拽动作视频到此处（MP4 / MOV）' : isAudio ? '点击上传或拖拽音频文件（MP3 / WAV / M4A）' : '点击上传或拖拽人物参考图（JPG / PNG / WebP）')}</div>
            {upPct !== null && <div className="xst-prog thin"><i style={{ width: upPct + '%' }} /></div>}
          </div>
        )}
      </div>
      <input ref={fileRef} type="file" style={{ display: 'none' }} accept={accept || (isImg ? 'image/jpeg,image/png,image/webp' : isAudio ? 'audio/*' : 'video/mp4,video/quicktime,video/*')} onChange={e => { const f = e.target.files && e.target.files[0]; if (f) doUpload(f); e.target.value = '' }} />
      <div className="xst-mbox-btnrow">
        <button type="button" className="xst-mini-btn accent" onClick={() => fileRef.current && fileRef.current.click()} disabled={upPct !== null}>📤 {uploadLabel}</button>
        {allowLib && openPicker && (
          <button type="button" className="xst-mini-btn" onClick={() => openPicker(libKind || kind, it => onChange(it.url, it))}>🗂 素材库选</button>
        )}
        {showUrlInput && (
          <div className="xst-url-inline">
            <input type="text" value={urlDraft} placeholder="粘贴公网 URL…" onChange={e => setUrlDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && urlDraft.trim()) { onChange(urlDraft.trim()); setUrlDraft('') } }} />
            <button type="button" className="xst-mini-btn" onClick={() => { if (urlDraft.trim()) { onChange(urlDraft.trim()); setUrlDraft('') } else toast && toast('请先粘贴链接') }}>填入</button>
          </div>
        )}
      </div>
    </div>
  )
}

function ModeSwitch({ value, onChange, options }) {
  return (
    <div className="xst-seg">
      {options.map(o => (
        <button key={o.k} type="button" className={'xst-seg-btn' + (value === o.k ? ' active' : '')} onClick={() => onChange(o.k)}>
          {o.ic && <span>{o.ic}</span>} {o.label}
        </button>
      ))}
    </div>
  )
}

function ToggleRow({ label, sub, checked, onChange, disabled }) {
  // 注意 disabled 状态不混在正常样式选择器逗号组中（保证换肤引擎识别）
  return (
    <div className={'xst-tog-row' + (disabled ? ' is-disabled' : '')} onClick={() => { if (!disabled) onChange(!checked) }}>
      <div className="xst-tog-txt">
        <b>{label}</b>
        {sub && <small>{sub}</small>}
      </div>
      <span className={'xst-switch' + (checked && !disabled ? ' on' : '')}><i /></span>
    </div>
  )
}

// ================= 数字人 =================
export function DigitalPanel({ params, setParams, openKeyModal, openPicker, toast, ttsCfg }) {
  const p = params
  const up = (k, v) => setParams(prev => ({ ...prev, [k]: v }))
  const [ttsTesting, setTtsTesting] = useState(false)

  const previewTts = async () => {
    if (!(p.text || '').trim()) { toast('请先输入要合成的配音台词'); return }
    if (!ttsCfg?.ready) { openKeyModal('tts'); toast('请先配置语音合成 TTS 接口，或直接改用上传音频'); return }
    setTtsTesting(true)
    try {
      const r = await post('/api/creator/tts', { text: p.text.trim() })
      up('audio_url', r.url)
      toast(`配音合成成功（${r.duration || '?'} 秒），可试听或直接生成数字人`)
    } catch (e) { toast('配音合成失败：' + e.message) } finally { setTtsTesting(false) }
  }

  return (
    <div className="xst-panel">
      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">01</span> 人物角色形象</div>
        <MediaBox kind="image" value={p.image_url} onChange={u => up('image_url', u)} openPicker={openPicker} toast={toast} allowLib showUrlInput />
        <div className="xst-mini-tip">建议正面半身或全身清晰人物照，人物无遮挡、脸部占比适中；系统会自动校正比例与短边像素。</div>
      </div>

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">02</span> 配音与口型驱动</div>
        <ModeSwitch value={p.audio_source} onChange={v => up('audio_source', v)} options={[
          { k: 'upload', label: '上传音频', ic: '📁' },
          { k: 'tts', label: '文本配音', ic: '✍️' },
          { k: 'url', label: '音频链接', ic: '🔗' },
        ]} />

        {p.audio_source === 'upload' && (
          <div style={{ marginTop: 10 }}>
            <MediaBox kind="audio" value={p.audio_url} onChange={u => up('audio_url', u)} openPicker={openPicker} toast={toast} allowLib libKind="audio" showUrlInput={false} />
            <div className="xst-mini-tip">音频时长即视频时长（支持 2~300 秒，超过 5MB 自动转码压缩）。</div>
          </div>
        )}

        {p.audio_source === 'tts' && (
          <div style={{ marginTop: 10 }}>
            <textarea className="xst-ta" rows={4} value={p.text} placeholder="输入角色要说的台词，例如：诸位久等了，今日剑皇殿开启，天下英雄皆在此刻见证！" onChange={e => up('text', e.target.value)} />
            <div className="xst-row-between" style={{ marginTop: 6 }}>
              <span className="xst-mini-tip">{(p.text || '').length} 字 · {ttsCfg?.ready ? '语音引擎已就绪' : '未配置 TTS，点下方去配置'}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="xst-mini-btn" onClick={() => openKeyModal('tts')}>⚙ 音色设置</button>
                <button type="button" className="xst-mini-btn accent" disabled={ttsTesting} onClick={previewTts}>{ttsTesting ? '合成中…' : '🎧 合成并试听'}</button>
              </div>
            </div>
            {p.audio_url && (
              <div className="xst-synth-prev">
                <span>已合成音频：</span>
                <audio src={p.audio_url} controls preload="metadata" />
              </div>
            )}
          </div>
        )}

        {p.audio_source === 'url' && (
          <div style={{ marginTop: 10 }}>
            <input type="text" className="xst-input" value={p.audio_url} placeholder="粘贴公网音频直链（https://…mp3/wav）" onChange={e => up('audio_url', e.target.value)} />
            {p.audio_url && <div className="xst-synth-prev"><audio src={p.audio_url} controls preload="metadata" /></div>}
          </div>
        )}
      </div>

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">03</span> 动作、情绪与镜头描述</div>
        <textarea className="xst-ta" rows={3} value={p.prompt} placeholder="描述人物表情、动作与运镜，默认「自然说话」，例如：人物面对镜头从容讲述，眼神坚定，偶有轻微点头，固定机位。" onChange={e => up('prompt', e.target.value)} />
        <div className="xst-chip-row">
          {[['自然口播', '自然说话，口型精准同步，表情自然亲和，身体轻微自然律动'],
            ['沉稳讲述', '神情沉稳专注，语速从容，轻微点头强调重点，古风人物气质'],
            ['激昂宣言', '情绪饱满坚定，眼神锐利有神，配合自然的手势动作，光影保持电影质感']].map(([t, txt]) => (
            <button key={t} type="button" className="xst-chip-btn" onClick={() => up('prompt', txt)}>{t}</button>
          ))}
        </div>
      </div>

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">04</span> 清晰度与作品设置</div>
        <div className="xst-cards2">
          {[['std', '标准 720P', '出片快，性价比更高'], ['pro', '专业 1080P', '高清细节，适合正片成片']].map(([k, t, s]) => (
            <div key={k} className={'xst-opt-card' + (p.mode === k ? ' active' : '')} onClick={() => up('mode', k)}>
              <b>{t}</b><span>{s}</span>
            </div>
          ))}
        </div>
        <label className="xst-field" style={{ marginTop: 10 }}>
          <span>作品备注标题（选填，方便在作品库查找）</span>
          <input type="text" className="xst-input" value={p.title || ''} placeholder="例如：第1集 男主开场台词" onChange={e => up('title', e.target.value)} />
        </label>
        <ToggleRow label="保留平台水印" sub="关闭则输出无水印成片（默认关闭）" checked={!!p.watermark} onChange={v => up('watermark', v)} />
      </div>
    </div>
  )
}

// ================= 动作模仿 =================
export function MotionPanel({ params, setParams, openKeyModal, toast }) {
  const p = params
  const up = (k, v) => setParams(prev => ({ ...prev, [k]: v }))
  const orient = p.character_orientation || 'image'
  const maxSec = orient === 'image' ? 10 : 30

  return (
    <div className="xst-panel">
      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">01</span> 目标人物形象图</div>
        <MediaBox kind="image" value={p.image_url} onChange={u => up('image_url', u)} toast={toast} showUrlInput />
        <div className="xst-mini-tip">上传想让 TA 动起来的角色图（三视图正面、定妆照或 AI 生成角色立绘均可）。</div>
      </div>

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">02</span> 动作参考视频</div>
        <ModeSwitch value={p.video_source} onChange={v => up('video_source', v)} options={[
          { k: 'upload', label: '上传本地视频', ic: '📤' },
          { k: 'url', label: '粘贴公网 URL', ic: '🔗' },
        ]} />
        {p.video_source === 'upload' ? (
          <div style={{ marginTop: 10 }}>
            <MediaBox kind="video" value={p.video_url} onChange={u => up('video_url', u)} toast={toast} showUrlInput={false} />
            <div className="xst-mini-tip">本地视频需经公网链接传给云端引擎（在密钥配置里配公网域名或 OSS 即可自动处理），时长超 {maxSec} 秒自动裁剪前 {maxSec} 秒。</div>
          </div>
        ) : (
          <div style={{ marginTop: 10 }}>
            <input type="text" className="xst-input" value={p.video_url} placeholder="粘贴可直接访问的 MP4 / MOV 视频直链（3~30 秒）" onChange={e => up('video_url', e.target.value)} />
            {p.video_url && <div className="xst-synth-prev"><video src={p.video_url} controls preload="metadata" style={{ width: '100%', borderRadius: 10 }} /></div>}
            <div className="xst-mini-tip">要求：MP4/MOV，≤100MB，边长 340~3850px，时长 ≥3 秒且不超过 {maxSec} 秒（当前朝向限制）。</div>
          </div>
        )}
      </div>

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">03</span> 朝向与模型设置</div>
        <div className="xst-cards2">
          {[['image', '跟随人物图朝向', '适合正面对镜角色 · 最长 10s'], ['video', '跟随参考视频朝向', '还原原片运镜走位 · 最长 30s']].map(([k, t, s]) => (
            <div key={k} className={'xst-opt-card' + (orient === k ? ' active' : '')} onClick={() => up('character_orientation', k)}>
              <b>{t}</b><span>{s}</span>
            </div>
          ))}
        </div>
        <div className="xst-warn-line">当前模式限制视频最长 {maxSec} 秒；人物图比例与动作中人物比例尽量接近可避免形变。</div>

        <div className="xst-form-grid2" style={{ marginTop: 10 }}>
          <label className="xst-field">
            <span>驱动模型版本</span>
            <select value={p.model_name || 'kling-v2-6'} onChange={e => up('model_name', e.target.value)}>
              <option value="kling-v2-6">kling-v2-6（动作稳定 · 推荐）</option>
              <option value="kling-v3">kling-v3（新一代，需账号已开通）</option>
            </select>
          </label>
          <label className="xst-field">
            <span>清晰度档位</span>
            <select value={p.mode || 'std'} onChange={e => up('mode', e.target.value)}>
              <option value="std">标准模式 std（720P）</option>
              <option value="pro">专业模式 pro（1080P）</option>
            </select>
          </label>
        </div>
        <ToggleRow label="保留动作参考视频原声" sub="打戏兵器碰撞声、现场台词可保留" checked={(p.keep_original_sound || 'yes') === 'yes'} onChange={v => up('keep_original_sound', v ? 'yes' : 'no')} />
      </div>

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">04</span> 画面补充描述（选填）</div>
        <textarea className="xst-ta" rows={3} value={p.prompt} placeholder="只描述场景、服装、光影和氛围即可，无需描述动作（动作完全由参考视频驱动）。例如：古朴客栈大堂内，侠客身着青衫，烛火摇曳，电影级光影。" onChange={e => up('prompt', e.target.value)} />
        <label className="xst-field" style={{ marginTop: 10 }}>
          <span>作品备注标题（选填）</span>
          <input type="text" className="xst-input" value={p.title || ''} placeholder="例如：男主持剑亮相动作" onChange={e => up('title', e.target.value)} />
        </label>
      </div>
    </div>
  )
}

// ================= 3D 生成 =================
const PROMPT_IDEAS = [
  ['武侠长剑', '中国古代长剑，剑身刻有精密云纹，深青色鲨鱼皮剑鞘，黄铜剑柄护手，PBR 金属与皮革材质，正视完整悬浮展示，超写实细节'],
  ['古风酒坛', '古代客栈陶瓷酒坛，深褐色粗陶釉面，坛口封红布与麻绳，贴有复古纸质酒标，圆润饱满造型，纯白背景，完整无遮挡'],
  ['仙家令牌', '玄幻修仙玉质令牌，正面浮雕龙纹与古典汉字牌匾区域，青白玉半透明玉石质感配鎏金镶边，对称悬浮正视图'],
  ['青铜宝箱', '古代机关青铜宝箱，方形厚重箱体，青铜兽面纹饰与锁扣，木质内衬，游戏道具级建模，完整对称展示'],
  ['侠客斗笠', '武侠江湖宽檐竹编斗笠，细密编织纹理，帽檐边缘微磨损，深色系带，干净简洁几何造型'],
  ['山门石狮', '中式仿古石雕狮子雕像，风化青石材质，卷毛鬃毛雕刻细节，稳坐于方形石墩基座之上，对称全身'],
]

export function Model3DPanel({ params, setParams, openKeyModal, openPicker, toast, defaultModel }) {
  const p = params
  const mi = curModelInfo(p.model)
  const up = (k, v) => setParams(prev => ({ ...prev, [k]: v }))
  const est = estimate3D(p)

  const setModel = (mid) => {
    const info = curModelInfo(mid)
    setParams(prev => ({
      ...prev, model: mid,
      quad: info.quad ? prev.quad : false,
      smart_low_poly: info.slp ? prev.smart_low_poly : false,
      texture_quality: (!info.h35 && (prev.texture_quality === 'extreme' || prev.texture_quality === 'fast')) ? 'standard' : prev.texture_quality,
    }))
  }

  const setMode = (m) => setParams(prev => ({ ...prev, mode: m }))

  return (
    <div className="xst-panel">
      <div className="xst-mode-tabs">
        {[['text', '⌨ 文生 3D'], ['image', '🖼 图生 3D'], ['multiview', '🧩 多视图 3D']].map(([k, label]) => (
          <button key={k} type="button" className={'xst-mode-tab' + (p.mode === k ? ' active' : '')} onClick={() => setMode(k)}>{label}</button>
        ))}
      </div>

      {p.mode === 'text' && (
        <div className="xst-block">
          <div className="xst-block-t"><span className="xst-step">01</span> 物体描述提示词</div>
          <textarea className="xst-ta" rows={4} value={p.prompt} placeholder="描述想要生成的 3D 模型：造型、材质、颜色、纹理细节（建议单个主体、完整对称、无背景杂物）" onChange={e => up('prompt', e.target.value)} />
          <div className="xst-chip-row">
            {PROMPT_IDEAS.map(([name, txt]) => (
              <button key={name} type="button" className="xst-chip-btn" title={txt} onClick={() => up('prompt', txt)}>{name}</button>
            ))}
          </div>
          <label className="xst-field" style={{ marginTop: 10 }}>
            <span>负面提示词（选填：不想要什么）</span>
            <input type="text" className="xst-input" value={p.negative_prompt || ''} placeholder="如：多余底座、背景杂物、多把剑重叠" onChange={e => up('negative_prompt', e.target.value)} />
          </label>
        </div>
      )}

      {p.mode === 'image' && (
        <div className="xst-block">
          <div className="xst-block-t"><span className="xst-step">01</span> 单图参考</div>
          <MediaBox kind="image" value={p.image_url} onChange={u => up('image_url', u)} openPicker={openPicker} toast={toast} allowLib />
          <div className="xst-mini-tip">纯白背景、单品完整居中、无遮挡的图片效果最佳。本地图片会自动上传至 Tripo 换取临时 file_token（不产生 7 天过期限制）。</div>
          <label className="xst-field" style={{ marginTop: 10 }}>
            <span>辅助形状描述（选填）</span>
            <input type="text" className="xst-input" value={p.prompt || ''} placeholder="补充描述图中看不到的结构或材质细节" onChange={e => up('prompt', e.target.value)} />
          </label>
        </div>
      )}

      {p.mode === 'multiview' && (
        <div className="xst-block">
          <div className="xst-block-t"><span className="xst-step">01</span> 多视角参考图（正面必选，至少 2 张）</div>
          <div className="xst-mv-grid">
            {[['front', '正面 Front（必选）'], ['left', '左侧 Left'], ['back', '背面 Back'], ['right', '右侧 Right']].map(([k, label]) => {
              const u = (p.views || {})[k] || ''
              return (
                <div key={k} className={'xst-mv-slot' + (u ? ' has' : '') + (k === 'front' ? ' req' : '')}>
                  <input type="file" accept="image/*" id={'mv-file-' + k} style={{ display: 'none' }} onChange={async e => {
                    const f = e.target.files && e.target.files[0]
                    if (!f) return
                    try {
                      const { uploadCreatorFile } = await import('./CreatorApi.js')
                      const r = await uploadCreatorFile(f, 'image')
                      setParams(prev => ({ ...prev, views: { ...(prev.views || {}), [k]: r.url } }))
                    } catch (err) { toast('上传失败：' + err.message) }
                    e.target.value = ''
                  }} />
                  {u ? (
                    <>
                      <img src={u} alt={label} onClick={() => document.getElementById('mv-file-' + k).click()} />
                      <button type="button" className="xst-mv-del" onClick={() => setParams(prev => ({ ...prev, views: { ...(prev.views || {}), [k]: '' } }))}>✕</button>
                    </>
                  ) : (
                    <label htmlFor={'mv-file-' + k} className="xst-mv-ph"><b>+</b><span>{label}</span></label>
                  )}
                  {openPicker && !u && (
                    <button type="button" className="xst-mv-lib" onClick={() => openPicker('image', it => setParams(prev => ({ ...prev, views: { ...(prev.views || {}), [k]: it.url } })))}>素材库</button>
                  )}
                </div>
              )
            })}
          </div>
          <div className="xst-mini-tip">点击卡片从本机上传，或点「素材库」直接选用你刚生成的角色三视图！多角度一致光照可大幅提升背面贴图准确度。</div>
        </div>
      )}

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">02</span> 模型版本</div>
        <div className="xst-model-list">
          {MODEL_LIST.map(m => (
            <div key={m.id} className={'xst-model-item' + (p.model === m.id ? ' active' : '')} onClick={() => setModel(m.id)}>
              <div className="xst-model-item-l">
                <b>{m.name}</b>
                <span>{m.sub}</span>
              </div>
              <i>{p.model === m.id ? '✓' : ''}</i>
            </div>
          ))}
        </div>
      </div>

      <div className="xst-block">
        <div className="xst-block-t"><span className="xst-step">03</span> 材质、面数与拓扑</div>
        <ToggleRow label="生成纹理贴图" sub="关闭则只生成白模（积分更低，适合 3D 打印/自建材质）" checked={!!p.texture && !p.generate_parts} disabled={p.generate_parts} onChange={v => up('texture', v)} />
        <ToggleRow label="PBR 物理材质（金属度 / 粗糙度贴图）" sub="导入 UE / Blender 获得写实材质表现" checked={!!p.pbr && !p.generate_parts} disabled={p.generate_parts} onChange={v => up('pbr', v)} />

        {(!p.generate_parts && (p.texture || p.pbr)) && (
          <label className="xst-field" style={{ marginTop: 10 }}>
            <span>纹理精细档位</span>
            <select value={p.texture_quality || 'standard'} onChange={e => up('texture_quality', e.target.value)}>
              {mi.h35 && <option value="fast">极速纹理（40 积分 · 快速预览）</option>}
              <option value="standard">标准纹理（40 积分 · 均衡推荐）</option>
              <option value="detailed">精细纹理（50 积分 · 细节更丰富）</option>
              {mi.h35 && <option value="extreme">8K 超清纹理（60 积分 · 极致贴图）</option>}
            </select>
          </label>
        )}

        {mi.h35 && (
          <>
            <label className="xst-field" style={{ marginTop: 10 }}>
              <span>几何精度（H3.5 专属）</span>
              <select value={p.geometry_quality || 'standard'} onChange={e => up('geometry_quality', e.target.value)}>
                <option value="standard">标准几何（最高 200 万三角面）</option>
                <option value="detailed">超清几何（最高 500 万面 · +15 积分）</option>
              </select>
            </label>
            <ToggleRow label="输入图智能超清放大" sub="提升参考图细节还原度，不加收积分" checked={!!p.upscale} onChange={v => up('upscale', v)} />
          </>
        )}

        <div style={{ marginTop: 10 }}>
          <ToggleRow label="四边面拓扑（Quad 网格）" sub={mi.quad ? '更适合角色绑定、Blender 雕刻与游戏减面' : '当前模型版本不支持四边面（H3.5 为纯三角面旗舰），请切换 H3.1 / P2'} checked={!!p.quad && mi.quad} disabled={!mi.quad} onChange={v => up('quad', v)} />
          {mi.slp && <ToggleRow label="智能低模模式（Smart Low Poly）" sub="500~20,000 面高精度拓扑（开启后与四边面互斥）" checked={!!p.smart_low_poly} onChange={v => up('smart_low_poly', v)} />}
          {(p.smart_low_poly || p.quad || mi.p) && (
            <label className="xst-field" style={{ marginTop: 8 }}>
              <span>目标面数上限（{p.smart_low_poly ? '500~20,000' : mi.p ? '50~50,000' : '2,000~150,000'}）</span>
              <input type="number" className="xst-input" value={p.face_limit || 8000} min="50" max="150000" onChange={e => up('face_limit', Number(e.target.value))} />
            </label>
          )}
          <ToggleRow label="生成可编辑分割部件" sub="将模型拆分为独立部件，需关闭贴图/PBR，额外 +30 积分" checked={!!p.generate_parts} onChange={v => setParams(prev => ({ ...prev, generate_parts: v, texture: !v, pbr: !v }))} />
        </div>
      </div>

      <div className="xst-cost-card">
        <div className="xst-cost-row">
          <span>预计消耗</span>
          <b>{est.credits} 积分 ≈ ¥{est.cny}</b>
        </div>
        <div className="xst-cost-sub">预计耗时 {est.eta} · 生成后自动下载 GLB 模型永久保存本机，并附送渲染封面图（云端 7 天后清理，本机不受影响）</div>
      </div>
    </div>
  )
}
