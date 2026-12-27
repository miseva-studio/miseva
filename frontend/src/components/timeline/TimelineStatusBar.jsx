import React from 'react'
import TIcon from './timelineIcons.jsx'
import { fmtDur, fmtTotal } from './timelineModel.js'

/* 分镜时间线画布 · 底部状态栏 */
export default function TimelineStatusBar({ shots, selectedCount, zoomPct, saving, error, hint }) {
  const total = (shots || []).reduce((a, s) => a + (Number(s.duration) || 0), 0)
  const saveText = saving === 'saving' ? '保存中…' : saving === 'error' ? '保存失败（将重试）' : '已保存'
  return (
    <div className="stl-statusbar">
      <div className="stl-sb-left">
        <span className="stl-sb-item" title="画布总时长（全部镜头时长之和）">
          <TIcon name="clock" size={14} />总时长 <b>{fmtTotal(total)}</b><em>{fmtDur(total)}</em>
        </span>
        <span className="stl-sb-div" />
        <span className="stl-sb-item">镜头 <b>{(shots || []).length}</b></span>
        <span className="stl-sb-div" />
        <span className={'stl-sb-item' + (selectedCount ? ' hot' : '')}>选中 <b>{selectedCount}</b> 个镜头</span>
        {hint && <><span className="stl-sb-div" /><span className="stl-sb-hint">{hint}</span></>}
      </div>
      <div className="stl-sb-right">
        <span className="stl-sb-item" title="滚轮可缩放时间线">缩放比例 <b>{zoomPct}%</b></span>
        <span className="stl-sb-div" />
        <span className={'stl-sb-save ' + (saving || 'saved')} title={error || ''}>
          <i />{saveText}
        </span>
      </div>
    </div>
  )
}
