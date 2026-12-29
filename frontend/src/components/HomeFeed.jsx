import React, { useState } from 'react'
import ClassicFeed from './HomeFeedClassic.jsx'
import HomeFeedPro, { LAYOUT_OPTIONS } from './HomeFeedPro.jsx'
import '../homeFeedPro.css'

const STORAGE_KEY = 'aistudio_home_feed_layout'

export default function HomeFeed(P) {
  const [layout, setLayout] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY) || 'cinema' } catch (e) { return 'cinema' }
  })
  const change = (v) => {
    setLayout(v)
    try { localStorage.setItem(STORAGE_KEY, v) } catch (e) {}
  }
  return (
    <>
      {layout === 'classic' ? (
        <div className="fx-classic-wrap">
          <FeedSwitchBadge layout={layout} onChange={change} />
          <ClassicFeed {...P} />
        </div>
      ) : (
        <HomeFeedPro layout={layout} onLayoutChange={change} {...P} />
      )}
    </>
  )
}

function FeedSwitchBadge({ onChange }) {
  return (
    <div className="fx-classic-bar">
      <span>当前为经典原版样式</span>
      <div className="fx-classic-btns">
        {LAYOUT_OPTIONS.filter(o => o.key !== 'classic').map(o => (
          <button type="button" key={o.key} onClick={() => onChange(o.key)}>{o.short}</button>
        ))}
      </div>
    </div>
  )
}
