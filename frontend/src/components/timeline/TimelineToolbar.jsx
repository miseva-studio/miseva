import React from 'react'
import TIcon from './timelineIcons.jsx'
import { DEFAULT_DURATION } from './timelineModel.js'

/* 分镜时间线画布 · 顶部工具栏 */
export default function TimelineToolbar({
  scopeText, tool, onTool, snapOn, onSnapOn, gridOn, onGridOn,
  zoomPct, onZoomIn, onZoomOut, onResetView, onFitAll,
  selectedCount, onNewShot, onImport, onDuplicate, onDelete, onExportJson, onSnapshot,
  editable = true, canNewShot = true, canDuplicate = true, readOnlyHint = '',
}) {
  const newTitle = !editable
    ? (readOnlyHint || '项目总览为只读汇总，请进入单集 / 分段画布编辑')
    : (!canNewShot ? '每个分段对应 1 个分镜：当前没有可用分段（请先在短剧工作室新增分段）' : `新建镜头（默认 ${DEFAULT_DURATION}s，常用 10–15s）`)
  const dupTitle = !editable ? '只读汇总，不可编辑'
    : (!canDuplicate ? (selectedCount ? '每个分段对应 1 个分镜，分段画布内不支持复制镜头' : '请先选择要复制的镜头') : '批量复制选中镜头（Ctrl+D / Ctrl+C·V）')
  const delTitle = !editable ? '只读汇总，不可编辑' : '批量删除选中镜头（Delete；删除前自动保存删除备份）'
  return (
    <div className={'stl-toolbar' + (editable ? '' : ' readonly')} role="toolbar" aria-label="分镜时间线画布工具栏">
      <div className="stl-tb-brand">
        <span className="stl-tb-mark"><TIcon name="film" size={17} /></span>
        <div className="stl-tb-brandtx">
          <b>分镜时间线画布</b>
          {scopeText && <small title={scopeText}>{scopeText}</small>}
        </div>
      </div>

      <div className="stl-tb-group">
        <button className="stl-btn primary" title={newTitle} disabled={!editable || !canNewShot} onClick={onNewShot}>
          <TIcon name="plus" /><span className="stl-btn-lb">新建镜头</span>
        </button>
        <button className="stl-btn" title={editable ? '批量导入分镜 JSON' : '只读汇总，不可编辑'} disabled={!editable} onClick={onImport}>
          <TIcon name="import" /><span className="stl-btn-lb">导入分镜 JSON</span>
        </button>
      </div>

      <span className="stl-tb-sep" />

      <div className="stl-tb-group">
        <button className={'stl-btn toggle' + (tool === 'pan' ? ' on' : '')} title="画布平移：拖拽空白区域/画面移动时间线"
          onClick={() => onTool(tool === 'pan' ? 'select' : 'pan')} aria-pressed={tool === 'pan'}>
          <TIcon name="pan" /><span className="stl-btn-lb">画布平移</span>
        </button>
        <button className={'stl-btn toggle' + (tool === 'select' ? ' on' : '')} title="框选批量选中：拖拽空白区域框选镜头（按住 Shift 追加）"
          onClick={() => onTool('select')} aria-pressed={tool === 'select'}>
          <TIcon name="marquee" /><span className="stl-btn-lb">框选批量选中</span>
        </button>
      </div>

      <span className="stl-tb-sep" />

      <div className="stl-tb-group">
        <button className="stl-btn" title={dupTitle} disabled={!editable || !selectedCount || !canDuplicate} onClick={onDuplicate}>
          <TIcon name="copy" /><span className="stl-btn-lb">复制镜头</span>
        </button>
        <button className="stl-btn danger" title={delTitle} disabled={!editable || !selectedCount} onClick={onDelete}>
          <TIcon name="trash" /><span className="stl-btn-lb">删除镜头</span>
        </button>
      </div>

      <span className="stl-tb-sep" />

      <div className="stl-tb-group">
        <button className="stl-btn" title="导出当前画布 JSON（含顺序、时长、转场、绑定素材、状态）" onClick={onExportJson}>
          <TIcon name="export" /><span className="stl-btn-lb">导出画布 JSON</span>
        </button>
        <button className="stl-btn" title="画布快照：查看 / 保存 / 恢复时间线快照与删除备份" onClick={onSnapshot}>
          <TIcon name="snapshot" /><span className="stl-btn-lb">画布快照</span>
        </button>
      </div>

      <span className="stl-tb-sp" />

      <div className="stl-tb-group tight">
        <button className={'stl-btn toggle' + (snapOn ? ' on' : '')} title="吸附对齐辅助线开关"
          onClick={() => onSnapOn(!snapOn)} aria-pressed={snapOn}>
          <TIcon name="magnet" /><span className="stl-btn-lb">吸附</span>
        </button>
        <button className={'stl-btn toggle' + (gridOn ? ' on' : '')} title="网格辅助线开关"
          onClick={() => onGridOn(!gridOn)} aria-pressed={gridOn}>
          <TIcon name="grid" /><span className="stl-btn-lb">网格</span>
        </button>
      </div>

      <div className="stl-zoomctl" title="滚轮缩放时间线；Shift + 滚轮水平滚动">
        <button className="stl-zbtn" title="缩小" onClick={onZoomOut}><TIcon name="zoomOut" /></button>
        <span className="stl-zval" title="当前缩放比例">{zoomPct}%</span>
        <button className="stl-zbtn" title="放大" onClick={onZoomIn}><TIcon name="zoomIn" /></button>
        <button className="stl-zbtn sep" title="适应全部镜头（一屏看全）" onClick={onFitAll}><TIcon name="fit" /></button>
        <button className="stl-zbtn" title="重置视图（100%）" onClick={onResetView}><TIcon name="reset" /></button>
      </div>
    </div>
  )
}
