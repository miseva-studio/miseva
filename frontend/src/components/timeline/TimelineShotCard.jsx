import React from 'react'
import TIcon from './timelineIcons.jsx'
import { fmtDur, STATUS_META } from './timelineModel.js'

/* 分镜时间线画布 · 单个镜头卡片（缩略预览占位 / 序号 / 名称 / 时长 / 状态 / 锁定 / 参考 / 绑定素材） */
export default function TimelineShotCard({
  shot, index, cellWidth, selected, isReference, dropActive, dragging,
  onBodyDown, onResizeDown, onContextMenu, onDragOver, onDragLeave, onDrop, registerRef,
}) {
  const meta = STATUS_META[shot.status] || STATUS_META.pending
  const locked = !!shot.tl.locked
  const width = Math.max(56, cellWidth - 4)
  const refs = shot.refs || []
  return (
    <div
      ref={el => registerRef && registerRef(shot.id, el)}
      data-shot-id={shot.id}
      className={
        'stl-card' + (selected ? ' selected' : '') + (locked ? ' locked' : '') +
        (isReference ? ' refshot' : '') + (dropActive ? ' drop' : '') + (dragging ? ' dragging' : '') +
        ' st-' + shot.status
      }
      style={{ width: width + 'px' }}
      onMouseDown={e => onBodyDown && onBodyDown(e, shot)}
      onContextMenu={e => onContextMenu && onContextMenu(e, shot)}
      onDragOver={e => onDragOver && onDragOver(e, shot)}
      onDragLeave={e => onDragLeave && onDragLeave(e, shot)}
      onDrop={e => onDrop && onDrop(e, shot)}
      title={`${shot.title || '未命名镜头'} · ${fmtDur(shot.duration)}${locked ? ' · 已锁定' : ''}`}
    >
      <div className="stl-card-head">
        <span className="stl-card-no">{String(index + 1).padStart(2, '0')}</span>
        <span className="stl-card-name">{shot.title || '未命名镜头'}</span>
        {isReference && <span className="stl-card-ref" title="参考镜头"><TIcon name="star" size={11} />参考</span>}
        {locked && <span className="stl-card-lock" title="已锁定：禁止拖拽排序与修改时长"><TIcon name="lock" size={11} /></span>}
      </div>

      <div className="stl-card-thumb">
        {shot.thumb
          ? <img src={shot.thumb} alt="" draggable={false} onError={e => { e.currentTarget.style.display = 'none' }} />
          : <div className="stl-card-ph"><TIcon name="image" size={24} /><span>待生成画面</span></div>}
        <span className={'stl-status ' + meta.cls}><i />{meta.label}</span>
        {shot.status === 'generating' && <span className="stl-card-shimmer" aria-hidden="true" />}
        {refs.length > 0 && (
          <div className="stl-card-refs" title={refs.map(r => r.name).join('、')}>
            {refs.slice(0, 3).map(r => (
              <span key={r.assetId} className="stl-card-refdot">
                {r.media === 'image' && r.url ? <img src={r.url} alt="" draggable={false} /> : <TIcon name={r.media === 'audio' ? 'audio' : r.media === 'video' ? 'film' : 'image'} size={10} />}
              </span>
            ))}
            {refs.length > 3 && <span className="stl-card-refmore">+{refs.length - 3}</span>}
          </div>
        )}
      </div>

      <div className="stl-card-foot">
        <span className="stl-card-dur" title="镜头时长（拖拽卡片左右边缘可修改，1.5～5s）">{fmtDur(shot.duration)}</span>
        <span className="stl-card-res" title="分辨率预设">{shot.tl.resolution}</span>
        {shot.tl.template && <span className="stl-card-chip" title={'提示词模板：' + shot.tl.template}>模板</span>}
        {locked && <span className="stl-card-chip lock" title="已锁定">锁</span>}
      </div>

      <button className="stl-resize stl-rz-l" aria-label="拖拽左边缘修改时长" title={locked ? '已锁定，右键解锁后可修改时长' : '拖拽左边缘修改时长（1.5～5s）'}
        onMouseDown={e => onResizeDown && onResizeDown(e, shot, 'left')} />
      <button className="stl-resize stl-rz-r" aria-label="拖拽右边缘修改时长" title={locked ? '已锁定，右键解锁后可修改时长' : '拖拽右边缘修改时长（1.5～5s）'}
        onMouseDown={e => onResizeDown && onResizeDown(e, shot, 'right')} />
      {dropActive && <div className="stl-drop-hint"><TIcon name="plus" size={13} />松开绑定到本镜头</div>}
    </div>
  )
}
