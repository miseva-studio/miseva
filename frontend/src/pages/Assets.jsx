import React, { useState } from 'react'
import useAssets from '../hooks/useAssets.js'
import AssetRegisterTop from '../components/AssetRegisterTop.jsx'
import AssetLibraryCard from '../components/AssetLibraryCard.jsx'
import AssetPreviewModal from '../components/AssetPreviewModal.jsx'
import AssetQuoteModal from '../components/AssetQuoteModal.jsx'
import AssetInsightModal from '../components/AssetInsightModal.jsx'

export default function Assets({ pid, now }) {
  const lib = useAssets({ pid, now })
  const [insOpen, setInsOpen] = useState(false)
  return (
    <div className="page lib-page usp-lib-page">
      <section className="ogp-hero usp-hero libpro-hero">
        <div className="ogp-hero-left">
          <div className="ogp-eyebrow">🗂️ GLOBAL ASSET LIBRARY · 角色 / 场景 / 道具资产管理</div>
          <h1 className="ogp-title-lg">素材库</h1>
          <p className="ogp-sub">统一登记、检索与跨项目引用角色三视图、场景空镜、道具与音视频素材，为分镜与导演台提供参考锚点。</p>
          <div className="ogp-pills">
            <span className="ogp-pill">人物 / 场景 / 道具分类</span>
            <span className="ogp-pill">跨项目复用引用</span>
            <span className="ogp-pill">本机文件直传</span>
          </div>
        </div>
        <div className="ogp-hero-right">
          <button type="button" className="ogp-ready-btn libpro-ins-btn" onClick={() => setInsOpen(true)} title="资产洞察：变体家族 / 母版视觉描述 / 原文语义证据 / 引用归属">◈ 资产洞察 · 变体与引用 →</button>
        </div>
      </section>
      <AssetRegisterTop {...lib} />
      <AssetLibraryCard {...lib} pid={pid} />
      {lib.preview && <AssetPreviewModal {...lib} />}
      {lib.quoteOpen && <AssetQuoteModal {...lib} />}
      {insOpen && <AssetInsightModal pid={pid} open={insOpen} onClose={() => setInsOpen(false)} />}
    </div>
  )
}
