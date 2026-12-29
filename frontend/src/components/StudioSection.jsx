import React, { useEffect, useState } from 'react'
import '../homeShowcase.css'

// 内联线性图标（统一 stroke 风格，不依赖缩略图素材，货不对板零风险）
function Ic({ name, size = 24 }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }
  switch (name) {
    case 'avatar':
      return <svg {...p}><circle cx="12" cy="8" r="3.4" /><path d="M5.5 19.5c.8-3.4 3.3-5 6.5-5s5.7 1.6 6.5 5" /><path d="M18.5 7.2c.9 1 1.4 2 1.5 3.1" opacity=".7" /></svg>
    case 'motion':
      return <svg {...p}><circle cx="13.5" cy="4.5" r="2" /><path d="M7 10.5l4-2 4 1.5 3-1.5" /><path d="M11 8.5l-1.5 5 3 2.5-1 4" /><path d="M9.5 13.5L6 17" /><path d="M10.5 16l4.5 3.5" /></svg>
    case 'cube':
      return <svg {...p}><path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z" /><path d="M4.3 7.5L12 12l7.7-4.5" /><path d="M12 12v9" /></svg>
    case 'music':
      return <svg {...p}><path d="M9 18V5.5l11-2v12.5" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>
    case 'mv':
      return <svg {...p}><rect x="3" y="5" width="18" height="15" rx="2.5" /><path d="M3 9.5h18M7.5 5l2 4.5M13 5l2 4.5" /><path d="M10.5 12.2l4 2.3-4 2.3z" fill="currentColor" stroke="none" /></svg>
    case 'canvas':
      return <svg {...p}><rect x="3" y="3.5" width="6" height="5.5" rx="1.5" /><rect x="15" y="7.5" width="6" height="5.5" rx="1.5" /><rect x="4" y="15.5" width="6" height="5" rx="1.5" /><path d="M9 6.5h3.5a2 2 0 012 2v3.5M15 10.5h-1.5M9 18h3.5a2 2 0 002-2v-3.5" /></svg>
    default:
      return <svg {...p}><circle cx="12" cy="12" r="8" /></svg>
  }
}

const SHOW_STUDIOS = [
  { key: 'digital', name: '数字人工作室', tag: 'NEW', ic: 'avatar', to: 'digital', desc: '立绘 + 配音精准对口型，情绪表情自然驱动', caps: ['口型同步', '文本配音 TTS'] },
  { key: 'motion', name: '动作模仿', tag: 'NEW', ic: 'motion', to: 'motion', desc: '角色定妆照 + 参考视频，武打动作高保真复刻', caps: ['武打复刻', '可灵驱动'] },
  { key: '3d', name: '3D 模型工坊', tag: 'NEW', ic: 'cube', to: '3d', desc: '文生 / 图生 / 多视图建模，H3.5 旗舰与低模拓扑', caps: ['GLB 实时预览', '四边面拓扑'] },
  { key: 'music', name: '音乐工作室', tag: 'NEW', ic: 'music', to: 'music', desc: '作词写歌 · 作曲编曲 · AI 演唱与混音母带全链路', caps: ['AI 演唱', '混音母带'] },
  { key: 'mv', name: 'MV 工作室', tag: 'NEW', ic: 'mv', to: 'mv', desc: '歌词拆解分镜、首帧生成与精确混音合成一键成片', caps: ['分镜编排', '精确混音'] },
  { key: 'canvas', name: '创作画布', tag: '特色', ic: 'canvas', to: 'canvas', desc: '无限节点画布与分镜时间线双视图，Cinema 镜头预演', caps: ['节点连线', 'Cinema Kit'] },
]

const HERO_SLIDES = [
  {
    kicker: 'NEW RELEASE · 全新上线',
    title: 'AI 数字人 × 动作复刻',
    sub: '可灵官方引擎国内直连 · 让角色开口说话、让立绘打出整段武打',
    tags: ['精准口型', '动作复刻', '国内免翻墙'],
    to: 'digital', art: 'avatar',
  },
  {
    kicker: 'TRIPO H3.5 · 3D 引擎',
    title: '一句话生成专业 3D',
    sub: '文生 / 图生 / 多视图 · 8K 纹理与四边面拓扑，浏览器在线旋转预览',
    tags: ['多视图建模', '四边面拓扑', 'GLB 导出'],
    to: '3d', art: 'cube',
  },
  {
    kicker: 'STUDIO MATRIX · 创作矩阵',
    title: '音乐与 MV 全能工坊',
    sub: '从一句歌词到演唱母带，从整曲节奏到分镜混音，一个人的创作厂牌',
    tags: ['AI 音乐厂牌', '整曲 MV', '无限节点画布'],
    to: 'music', art: 'wave',
  },
]

function HeroArt({ kind }) {
  if (kind === 'cube') {
    return (
      <svg className="ss-hero-art" viewBox="0 0 160 160" fill="none">
        <g stroke="rgba(255,255,255,0.55)" strokeWidth="1.6">
          <path d="M80 18l52 30v60l-52 30-52-30V48z" />
          <path d="M28 48l52 30 52-30M80 78v60" />
          <path d="M54 33l52 30v60" strokeOpacity=".45" />
          <path d="M106 33L54 63v60" strokeOpacity=".45" />
        </g>
        <circle cx="80" cy="78" r="66" stroke="rgba(255,255,255,0.16)" strokeDasharray="4 6" />
      </svg>
    )
  }
  if (kind === 'wave') {
    return (
      <div className="ss-hero-wave" aria-hidden="true">
        {[26, 48, 70, 42, 88, 62, 96, 54, 76, 38, 56, 28].map((h, i) => (
          <i key={i} style={{ height: h + '%', animationDelay: (i * 0.13) + 's' }} />
        ))}
      </div>
    )
  }
  return (
    <svg className="ss-hero-art" viewBox="0 0 160 160" fill="none">
      <circle cx="80" cy="78" r="64" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
      <circle cx="80" cy="78" r="48" stroke="rgba(255,255,255,0.38)" strokeWidth="1.5" strokeDasharray="5 5" />
      <circle cx="80" cy="62" r="17" stroke="rgba(255,255,255,0.8)" strokeWidth="2.4" />
      <path d="M49 114c6-20 18-28 31-28s25 8 31 28" stroke="rgba(255,255,255,0.8)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M122 56c5 6 8 13 8 21M131 48c8 9 12 19 12 29" stroke="rgba(255,255,255,0.65)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export default function StudioSection(P) {
  const { goStudio, nav, skills } = P
  const [slide, setSlide] = useState(0)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (paused) return
    const t = setInterval(() => setSlide(s => (s + 1) % HERO_SLIDES.length), 5600)
    return () => clearInterval(t)
  }, [paused])

  const cur = HERO_SLIDES[slide]

  return (
    <>
      <div className="skill-row">
        {skills.map(([label, fn]) => (
          <button className="skill-chip" key={label} onClick={fn}>{label}</button>
        ))}
        <button className="skill-chip more" onClick={() => nav('workflows')}>更多技能 ›</button>
      </div>

      <div className="studio-gap" />
      <div className="studio-grid ss-wrap">
        <div className="ss-hero" onClick={() => goStudio(cur.to)} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
          <div className={'ss-hero-bg v' + slide} />
          <div className="ss-hero-gridlines" />
          <div className="ss-hero-top">
            <span className="ss-hero-kicker"><i />{cur.kicker}</span>
            <span className="ss-hero-go">进入工坊 ↗</span>
          </div>
          <HeroArt kind={cur.art} />
          <div className="ss-hero-tx" key={slide}>
            <div className="ss-hero-title">{cur.title}</div>
            <div className="ss-hero-sub">{cur.sub}</div>
            <div className="ss-hero-tags">
              {cur.tags.map(t => <span key={t}>{t}</span>)}
            </div>
          </div>
          <div className="ss-hero-dots" onClick={e => e.stopPropagation()}>
            {HERO_SLIDES.map((s, i) => (
              <button type="button" key={s.title} aria-label={s.title} className={i === slide ? 'on' : ''} onClick={() => setSlide(i)} />
            ))}
          </div>
        </div>

        <div className="ss-grid">
          {SHOW_STUDIOS.map(c => (
            <div className="ss-card" key={c.key} onClick={() => goStudio(c.to)} title={'进入' + c.name}>
              <div className="ss-card-glow" />
              <div className="ss-ic"><Ic name={c.ic} size={24} /></div>
              <div className="ss-body">
                <div className="ss-head">
                  <span className="ss-name">{c.name}</span>
                  <span className={'ss-badge ' + (c.tag === '特色' ? 'feat' : 'new')}>{c.tag}</span>
                  <span className="ss-arrow">→</span>
                </div>
                <div className="ss-desc">{c.desc}</div>
                <div className="ss-caps">
                  {c.caps.map(cp => <span key={cp}>{cp}</span>)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
