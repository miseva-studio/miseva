import React from 'react'
import TIcon from './timelineIcons.jsx'

/* 分镜时间线画布 · 顶部工具栏 */
export default function TimelineToolbar({
  scopeText, tool, onTool, snapOn, onSnapOn, gridOn, onGridOn,
  zoomPct, onZoomIn, onZoomOut, onResetView,
  selectedCount, onNewShot, onImport, onDuplicate, onDelete, onExportJson, onSnapshot,
}) {
  return (
    <div className="stl-toolbar" role="toolbar" aria-label="分镜时间线画布工具栏">
      <div className="stl-tb-brand">
        <span className="stl-tb-mark"><TIcon name="film" size={17} /></span>
        <div className="stl-tb-brandtx">
          <b>分镜时间线画布</b>
          {scopeText && <small title={scopeText}>{scopeText}</small>}
        </div>
      </div>

      <div className="stl-tb-group">
        <button className="stl-btn primary" title="新建镜头（默认 3s，时长 1.5～5s）" onClick={onNewShot}>
          <TIcon name="plus" />新建镜头
        </button>
        <button className="stl-btn" title="批量导入分镜 JSON" onClick={onImport}>
          <TIcon name="import" />导入分镜 JSON
        </button>
      </div>

      <span className="stl-tb-sep" />

      <div className="stl-tb-group">
        <button className={'stl-btn toggle' + (tool === 'pan' ? ' on' : '')} title="画布平移：拖拽空白区域/画面移动时间线"
          onClick={() => onTool(tool === 'pan' ? 'select' : 'pan')} aria-pressed={tool === 'pan'}>
          <TIcon name="pan" />画布平移
        </button>
        <button className={'stl-btn toggle' + (tool === 'select' ? ' on' : '')} title="框选批量选中：拖拽空白区域框选镜头（按住 Shift 追加）"
          onClick={() => onTool('select')} aria-pressed={tool === 'select'}>
          <TIcon name="marquee" />框选批量选中
        </button>
      </div>

      <span className="stl-tb-sep" />

      <div className="stl-tb-group">
        <button className="stl-btn" title="批量复制选中镜头（Ctrl+D / Ctrl+C·V）" disabled={!selectedCount} onClick={onDuplicate}>
          <TIcon name="copy" />复制镜头
        </button>
        <button className="stl-btn danger" title="批量删除选中镜头（Delete）" disabled={!selectedCount} onClick={onDelete}>
          <TIcon name="trash" />删除镜头
        </button>
      </div>

      <span className="stl-tb-sep" />

      <div className="stl-tb-group">
        <button className="stl-btn" title="导出当前画布 JSON（含顺序、时长、转场、绑定素材、状态）" onClick={onExportJson}>
          <TIcon name="export" />导出画布 JSON
        </button>
        <button className="stl-btn" title="画布快照：查看 / 保存 / 恢复画布快照" onClick={onSnapshot}>
          <TIcon name="snapshot" />画布快照
        </button>
      </div>

      <span className="stl-tb-sp" />

      <div className="stl-tb-group tight">
        <button className={'stl-btn toggle' + (snapOn ? ' on' : '')} title="吸附对齐辅助线开关"
          onClick={() => onSnapOn(!snapOn)} aria-pressed={snapOn}>
          <TIcon name="magnet" />吸附
        </button>
        <button className={'stl-btn toggle' + (gridOn ? ' on' : '')} title="网格辅助线开关"
          onClick={() => onGridOn(!gridOn)} aria-pressed={gridOn}>
          <TIcon name="grid" />网格
        </button>
      </div>

      <div className="stl-zoomctl" title="滚轮缩放时间线；Shift + 滚轮水平滚动">
        <button className="stl-zbtn" title="缩小" onClick={onZoomOut}><TIcon name="zoomOut" /></button>
        <span className="stl-zval" title="当前缩放比例">{zoomPct}%</span>
        <button className="stl-zbtn" title="放大" onClick={onZoomIn}><TIcon name="zoomIn" /></button>
        <button className="stl-zbtn sep" title="重置视图" onClick={onResetView}><TIcon name="reset" /></button>
      </div>
    </div>
  )
}
