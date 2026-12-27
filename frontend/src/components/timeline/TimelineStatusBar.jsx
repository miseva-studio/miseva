import React from 'react'
import TIcon from './timelineIcons.jsx'
import { fmtDur, fmtTotal } from './timelineModel.js'

/* 分镜时间线画布 · 底部状态栏 */
export default function TimelineStatusBar({ shots, selectedCount, zoomPct, saving, error, hint, conflict, onRetry, onReload, onForce }) {
  const total = (shots || []).reduce((a, s) => a + (Number(s.duration) || 0), 0)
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
        {conflict ? (
          <span className="stl-sb-save error conflict" title={error || '时间线已在其他窗口更新'}>
            <i />其他窗口已更新
            <button className="stl-sb-btn" onClick={onReload} title="重新加载服务端最新时间线（放弃本地未保存修改）">重新加载</button>
            <button className="stl-sb-btn danger" onClick={onForce} title="用当前本地内容覆盖服务端（其他窗口的修改会被覆盖）">强制覆盖</button>
          </span>
        ) : saving === 'error' ? (
          <span className="stl-sb-save error" title={error || '保存失败'}>
            <i />保存失败
            <button className="stl-sb-btn" onClick={onRetry} title={error || '点击重试保存当前时间线'}><TIcon name="retry" size={12} />点击重试</button>
          </span>
        ) : (
          <span className={'stl-sb-save ' + (saving || 'saved')} title={error || ''}>
            <i />{saving === 'saving' ? '保存中…' : '已保存'}
          </span>
        )}
      </div>
    </div>
  )
}
