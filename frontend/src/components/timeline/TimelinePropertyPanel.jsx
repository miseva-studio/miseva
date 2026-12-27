import React, { useEffect, useState } from 'react'
import TIcon from './timelineIcons.jsx'
import { clampDuration, DURATION_MIN, DURATION_MAX, RESOLUTION_PRESETS, TRANSITIONS, STATUS_META } from './timelineModel.js'

/* 分镜时间线画布 · 右侧属性面板（选中镜头时激活；只做表单编辑，不做生成/推理） */
export default function TimelinePropertyPanel({ shot, index, total, selectedCount, onPatch, onRemoveRef, onToggleLock }) {
  const [durText, setDurText] = useState('')
  useEffect(() => {
    if (!shot) { setDurText(''); return }
    const n = Number(shot.duration) || 3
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
          <p>点击时间线中的镜头卡片，在这里编辑镜头名称、时长、分辨率预设、画面描述、运镜备注、绑定素材与转场类型。</p>
          <ul>
            <li><b>拖拽卡片</b> 调整镜头顺序</li>
            <li><b>拖动左右边缘</b> 修改时长（{DURATION_MIN}～{DURATION_MAX}s）</li>
            <li><b>右键卡片</b> 克隆 / 删除 / 锁定 / 设为参考镜头</li>
            <li><b>拖入素材</b> 绑定到镜头卡片</li>
          </ul>
        </div>
      </aside>
    )
  }

  const meta = STATUS_META[shot.status] || STATUS_META.pending
  const locked = !!shot.tl.locked
  const patchTl = (k, v) => onPatch(shot.id, { tl: { ...shot.tl, [k]: v } })

  const commitDur = (raw) => {
    const v = clampDuration(raw)
    setDurText(String(v))
    if (Math.abs(v - (Number(shot.duration) || 0)) > 1e-6) onPatch(shot.id, { duration: v }, { durationChanged: true })
  }

  return (
    <aside className="stl-props" aria-label="属性面板">
      <div className="stl-pr-head">
        <span className="stl-pr-title"><TIcon name="text" size={15} />属性面板</span>
        <span className="stl-pr-idx">#{String(index + 1).padStart(2, '0')}</span>
      </div>
      <div className="stl-pr-body">
        <div className="stl-pr-statusrow">
          <span className={'stl-status ' + meta.cls}><i />{meta.label}</span>
          <span className="stl-pr-count">第 {index + 1} / {total} 个镜头</span>
          <button className={'stl-pr-lockbtn' + (locked ? ' on' : '')} onClick={() => onToggleLock(shot.id)}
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
          <input className="stl-input" value={shot.title} maxLength={120} onChange={e => onPatch(shot.id, { title: e.target.value })}
            placeholder="例如：雨夜街头 · 女主独白" />
        </label>

        <div className="stl-field">
          <span className="stl-field-lb">时长 <em>范围 {DURATION_MIN}～{DURATION_MAX}s</em></span>
          <div className="stl-durrow">
            <input className="stl-input stl-durinput" type="number" min={DURATION_MIN} max={DURATION_MAX} step="0.1" value={durText}
              onChange={e => setDurText(e.target.value)}
              onBlur={e => commitDur(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitDur(e.target.value); e.currentTarget.blur() } }} />
            <span className="stl-durunit">秒</span>
            <input className="stl-range" type="range" min={DURATION_MIN} max={DURATION_MAX} step="0.1" value={clampDuration(shot.duration)}
              onChange={e => commitDur(e.target.value)} aria-label="时长滑块" />
          </div>
        </div>

        <label className="stl-field">
          <span className="stl-field-lb">分辨率预设</span>
          <select className="stl-input" value={shot.tl.resolution} onChange={e => patchTl('resolution', e.target.value)}>
            {RESOLUTION_PRESETS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>

        <label className="stl-field">
          <span className="stl-field-lb">画面描述</span>
          <textarea className="stl-input stl-ta" rows={4} value={shot.description} onChange={e => onPatch(shot.id, { description: e.target.value })}
            placeholder="写下这一镜看到的画面、人物动作、环境与光线…" />
        </label>

        <label className="stl-field">
          <span className="stl-field-lb">运镜备注</span>
          <textarea className="stl-input stl-ta" rows={2} value={shot.camera} onChange={e => onPatch(shot.id, { camera: e.target.value })}
            placeholder="例如：缓慢推近，落到眼神特写" />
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
                  <button className="stl-refx" title="移除绑定" aria-label="移除绑定" onClick={() => onRemoveRef(shot.id, r.assetId)}><TIcon name="close" size={12} /></button>
                </div>
              ))}
            </div>
          ) : <div className="stl-refempty">还没有绑定素材：从左侧素材面板拖拽角色 / 场景 / 道具到镜头卡片</div>}
        </div>

        {shot.tl.template && (
          <div className="stl-field">
            <span className="stl-field-lb">提示词模板</span>
            <div className="stl-tpl-bound"><TIcon name="spark" size={13} /><span>{shot.tl.template}</span>
              <button onClick={() => patchTl('template', '')} title="移除模板标记"><TIcon name="close" size={12} /></button></div>
          </div>
        )}

        <label className="stl-field">
          <span className="stl-field-lb">转场类型 <em>该镜头到下一镜头的转场</em></span>
          <select className="stl-input" value={shot.tl.transition} onChange={e => patchTl('transition', e.target.value)}>
            {TRANSITIONS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>

        <div className="stl-pr-note">修改会自动同步到项目分镜；画布上的卡片与节点可随时切换查看。</div>
      </div>
    </aside>
  )
}
