import React, { useEffect, useState } from 'react'
import TIcon from './timelineIcons.jsx'
import { clampDuration, DURATION_MIN, DURATION_MAX, DURATION_HINT, RESOLUTION_PRESETS, TRANSITIONS, STATUS_META } from './timelineModel.js'
import { cvOpen } from '../../canvasStore.js'

/* 分镜时间线画布 · 右侧属性面板（选中镜头时激活；只做表单编辑，不做生成/推理） */
export default function TimelinePropertyPanel({ shot, index, total, selectedCount, onPatch, onRemoveRef, onToggleLock, editable = true, segments = [] }) {
  const [durText, setDurText] = useState('')
  useEffect(() => {
    if (!shot) { setDurText(''); return }
    const n = Number(shot.duration) || 10
    setDurText(Number.isInteger(n) ? String(n) : n.toFixed(1))
  }, [shot && shot.id, shot && shot.duration])

  if (selectedCount > 1) {
    return (
      <aside className="stl-props" aria-label="属性面板">
        <div className="stl-pr-head"><span className="stl-pr-title"><TIcon name="text" size={15} />属性面板</span></div>
        <div className="stl-pr-multi">
          <div className="stl-pr-multi-num">{selectedCount}</div>
          <div className="stl-pr-multi-t">已选中多个镜头</div>
          <p>可对选中镜头批量复制或删除；要编辑名称、时长、画面描述等属性，请单选一个镜头。</p>
        </div>
      </aside>
    )
  }
  if (!shot) {
    return (
      <aside className="stl-props" aria-label="属性面板">
        <div className="stl-pr-head"><span className="stl-pr-title"><TIcon name="text" size={15} />属性面板</span></div>
        <div className="stl-pr-empty">
          <div className="stl-pr-empty-ic"><TIcon name="film" size={28} /></div>
          <div className="stl-pr-empty-t">选择一个镜头</div>
          <p>点击时间线中的镜头卡片，在这里编辑镜头名称、时长、分辨率预设、画面描述、生成提示词、运镜备注、绑定素材与转场类型。</p>
          <ul>
            <li><b>拖拽卡片</b> 调整镜头顺序（仅同分段内）</li>
            <li><b>拖动左右边缘</b> 修改时长（{DURATION_HINT}，不设上限）</li>
            <li><b>右键卡片</b> 克隆 / 删除 / 锁定 / 设为参考镜头</li>
            <li><b>拖入素材</b> 绑定到镜头卡片</li>
          </ul>
        </div>
      </aside>
    )
  }

  const meta = STATUS_META[shot.status] || STATUS_META.pending
  const locked = !!shot.tl.locked
  const readonly = !editable
  const durDisabled = locked || readonly
  const patchTl = (k, v) => { if (!readonly) onPatch(shot.id, { tl: { ...shot.tl, [k]: v } }) }
  const rangeMax = Math.max(30, Math.ceil((Number(shot.duration) || 0) / 10) * 10)

  const commitDur = (raw) => {
    if (durDisabled) return
    const v = clampDuration(raw)
    setDurText(String(v))
    if (Math.abs(v - (Number(shot.duration) || 0)) > 1e-6) onPatch(shot.id, { duration: v }, { durationChanged: true })
  }

  const segOccupied = (gid) => {
    if (!gid) return false
    return (segments || []).some(g => g.id === gid && g.shotId && g.shotId !== shot.id)
  }

  return (
    <aside className="stl-props" aria-label="属性面板">
      <div className="stl-pr-head">
        <span className="stl-pr-title"><TIcon name="text" size={15} />属性面板</span>
        <span className="stl-pr-idx">#{String(index + 1).padStart(2, '0')}</span>
      </div>
      <div className="stl-pr-body">
        {readonly && <div className="stl-pr-readonly">项目总览为只读汇总：请进入单集 / 分段画布编辑镜头。</div>}
        <div className="stl-pr-statusrow">
          <span className={'stl-status ' + meta.cls}><i />{meta.label}</span>
          <span className="stl-pr-count">第 {index + 1} / {total} 个镜头</span>
          <button className={'stl-pr-lockbtn' + (locked ? ' on' : '')} disabled={readonly} onClick={() => onToggleLock(shot.id)}
            title={locked ? '解锁后可拖拽排序与修改时长' : '锁定后禁止拖拽排序与修改时长'}>
            <TIcon name={locked ? 'lock' : 'unlock'} size={13} />{locked ? '已锁定 · 点击解锁' : '锁定镜头'}
          </button>
        </div>

        <label className="stl-field">
          <span className="stl-field-lb">镜头编号</span>
          <input className="stl-input" value={`镜头 ${String(index + 1).padStart(2, '0')}`} readOnly title="镜头编号随画布时间线顺序自动生成" />
        </label>

        <label className="stl-field">
          <span className="stl-field-lb">镜头名称</span>
          <input className="stl-input" value={shot.title} maxLength={120} disabled={readonly} onChange={e => onPatch(shot.id, { title: e.target.value })}
            placeholder="例如：雨夜街头 · 女主独白" />
        </label>

        {segments && segments.length > 0 && (
          <div className="stl-field">
            <span className="stl-field-lb">所属分段 <em>每个分段对应 1 个分镜</em></span>
            <div className="stl-segrow">
              <select className="stl-input" value={shot.segmentId || ''} disabled={locked || readonly}
                onChange={e => {
                  const v = e.target.value
                  if (segOccupied(v)) return
                  onPatch(shot.id, { segmentId: v })
                }} title="调整所属分段（画布节点会随之迁移）">
                <option value="">未分配分段（四层画布暂无节点）</option>
                {(segments || []).map(g => {
                  const occ = segOccupied(g.id)
                  return <option key={g.id} value={g.id} disabled={occ}>{`第${g.idx || '?'}段 · ${g.title || '未命名'}${occ ? '（已有分镜）' : ''}`}</option>
                })}
              </select>
              {shot.segmentId && (
                <button className="stl-btn small" title="在自由画布中打开该分段画布" onClick={() => cvOpen('cv_seg_' + shot.segmentId)}>分段画布</button>
              )}
            </div>
          </div>
        )}

        <div className="stl-field">
          <span className="stl-field-lb">时长 <em>{DURATION_HINT} · 不设上限</em>{locked && <em className="stl-locknote"><TIcon name="lock" size={10} />已锁定，解锁后可改</em>}</span>
          <div className="stl-durrow">
            <input className="stl-input stl-durinput" type="number" min={DURATION_MIN} max={DURATION_MAX} step="0.1" value={durText} disabled={durDisabled}
              onChange={e => setDurText(e.target.value)}
              onBlur={e => commitDur(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitDur(e.target.value); e.currentTarget.blur() } }} />
            <span className="stl-durunit">秒</span>
            <input className="stl-range" type="range" min={DURATION_MIN} max={rangeMax} step="0.1" value={clampDuration(shot.duration)} disabled={durDisabled}
              onChange={e => commitDur(e.target.value)} aria-label="时长滑块" />
          </div>
        </div>

        <label className="stl-field">
          <span className="stl-field-lb">分辨率预设</span>
          <select className="stl-input" value={shot.tl.resolution} disabled={readonly} onChange={e => patchTl('resolution', e.target.value)}>
            {RESOLUTION_PRESETS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>

        <label className="stl-field">
          <span className="stl-field-lb">画面描述</span>
          <textarea className="stl-input stl-ta" rows={4} value={shot.description} disabled={readonly} onChange={e => onPatch(shot.id, { description: e.target.value })}
            placeholder="写下这一镜看到的画面、人物动作、环境与光线…" />
        </label>

        <label className="stl-field">
          <span className="stl-field-lb">生成提示词 <em>860px 分镜大卡 / 视频生成使用</em></span>
          <textarea className="stl-input stl-ta" rows={4} value={shot.prompt} disabled={readonly} onChange={e => onPatch(shot.id, { prompt: e.target.value })}
            placeholder="留空时使用画面描述；只改画面描述且原提示词为空或与之相同会自动同步。" />
        </label>

        <label className="stl-field">
          <span className="stl-field-lb">运镜备注</span>
          <textarea className="stl-input stl-ta" rows={2} value={shot.camera} disabled={readonly} onChange={e => onPatch(shot.id, { camera: e.target.value })}
            placeholder="例如：缓慢推近，落到眼神特写" />
        </label>

        <label className="stl-field">
          <span className="stl-field-lb">对白 / 台词</span>
          <textarea className="stl-input stl-ta" rows={2} value={shot.dialogue} disabled={readonly} onChange={e => onPatch(shot.id, { dialogue: e.target.value })}
            placeholder="这一镜的对白或旁白…" />
        </label>

        <div className="stl-field">
          <span className="stl-field-lb">绑定素材引用 <em>{shot.refs.length} 项</em></span>
          {shot.refs.length ? (
            <div className="stl-refs">
              {shot.refs.map(r => (
                <div key={r.assetId} className="stl-refrow">
                  <span className="stl-refth">
                    {r.media === 'image' && r.url ? <img src={r.url} alt="" draggable={false} onError={e => { e.currentTarget.style.display = 'none' }} /> : <TIcon name={r.media === 'audio' ? 'audio' : r.media === 'video' ? 'film' : 'image'} size={14} />}
                  </span>
                  <span className="stl-refnm" title={r.name}>{r.name || r.assetId}</span>
                  <span className="stl-refkind">{r.kind || r.media}</span>
                  {!readonly && <button className="stl-refx" title="移除绑定" aria-label="移除绑定" onClick={() => onRemoveRef(shot.id, r.assetId)}><TIcon name="close" size={12} /></button>}
                </div>
              ))}
            </div>
          ) : <div className="stl-refempty">还没有绑定素材：从左侧素材面板拖拽角色 / 场景 / 道具到镜头卡片</div>}
        </div>

        {shot.tl.template && (
          <div className="stl-field">
            <span className="stl-field-lb">提示词模板</span>
            <div className="stl-tpl-bound"><TIcon name="spark" size={13} /><span>{shot.tl.template}</span>
              {!readonly && <button onClick={() => patchTl('template', '')} title="移除模板标记"><TIcon name="close" size={12} /></button>}</div>
          </div>
        )}

        <label className="stl-field">
          <span className="stl-field-lb">转场类型 <em>该镜头到下一镜头的转场</em></span>
          <select className="stl-input" value={shot.tl.transition} disabled={readonly} onChange={e => patchTl('transition', e.target.value)}>
            {TRANSITIONS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>

        <div className="stl-pr-note">修改会自动同步到项目分镜与画布节点；成片缩略图与预览读取项目分镜的成片记录（shot_takes）。</div>
      </div>
    </aside>
  )
}
