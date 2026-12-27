import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { get, post, req } from '../../api.js'
import { uiConfirm } from '../../ui.js'
import { cvOpen } from '../../canvasStore.js'
import TIcon from './timelineIcons.jsx'
import TimelineToolbar from './TimelineToolbar.jsx'
import TimelineAssetPanel from './TimelineAssetPanel.jsx'
import TimelineShotCard from './TimelineShotCard.jsx'
import TimelinePropertyPanel from './TimelinePropertyPanel.jsx'
import TimelineStatusBar from './TimelineStatusBar.jsx'
import {
  BASE_PPS, MIN_PPS, MAX_PPS, DURATION_MIN, DURATION_MAX, DEFAULT_DURATION, DURATION_HINT,
  RESOLUTION_PRESETS, TRANSITIONS, STATUS_META,
  normalizeShots, normalizeShot, serializeCanvas, parseImportShots,
  clampDuration, fmtDur, fmtTotal, assetMedia,
  loadPrefs, savePrefs, readLocalSnapshots, writeLocalSnapshots,
  SNAPSHOT_LOCAL_KEY,
} from './timelineModel.js'
import './timeline.css'

const PAD = 28
const CARD_H = 196
const TRACK_H = 246

/**
 * 分镜时间线画布（Storyboard Timeline Canvas）
 *
 * 解耦契约：
 *  - 传入 canvasId/projectId 时：读写 /api/canvases/{id}/timeline（与项目系统分镜互通）
 *  - 传入 initialCanvas（对外画布 JSON）时：纯前端本地模式，不访问任何接口
 *  - 所有操作通过回调事件输出：onSelectShot / onShotsChange / onDurationChange /
 *    onAssetDrop / onChange / onExport / onSnapshot / onSaved
 *
 * 数据安全：
 *  - PUT 只更新传入镜头，删除只处理显式 deleted_ids（绝不按差集推断删除）
 *  - 带 base_version 乐观锁，冲突时 409 不静默覆盖其他窗口的修改
 *  - 保存用串行队列，防抖期内切换视图/卸载前会 flush 未保存修改
 *  - 删除镜头前由后端完整备份 shots / shot_takes / shot_keyframes / shot_prompt_versions
 */
export default function StoryboardTimeline({
  canvasId = '', projectId = '', canvasTitle = '', initialCanvas = null, apiRef,
  onSelectShot, onShotsChange, onDurationChange, onAssetDrop, onChange, onExport, onSnapshot, onSaved,
}) {
  const offline = !canvasId || !!initialCanvas
  const prefs = useMemo(() => loadPrefs(), [])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [meta, setMeta] = useState({ title: canvasTitle || '', projectId: projectId || '', scope: '', scriptId: '', segmentId: '', scriptTitle: '', segmentTitle: '', projectName: '' })
  const [segments, setSegments] = useState([])
  const [scripts, setScripts] = useState([])
  const [editable, setEditable] = useState(true)
  const [shots, setShots] = useState([])
  const [assets, setAssets] = useState({ characters: [], scenes: [], props: [] })
  const [templates, setTemplates] = useState([])
  const [resolutions, setResolutions] = useState(RESOLUTION_PRESETS)
  const [limits, setLimits] = useState({ durationMin: DURATION_MIN, durationMax: DURATION_MAX })
  const [selectedIds, setSelectedIds] = useState([])
  const [tool, setTool] = useState('select')          // select（框选）| pan（平移）
  const [snapOn, setSnapOn] = useState(prefs.snapOn !== false)
  const [gridOn, setGridOn] = useState(prefs.gridOn !== false)
  const [pps, setPps] = useState(BASE_PPS)
  const [assetCollapsed, setAssetCollapsed] = useState(!!prefs.assetCollapsed)
  const [assetWidth, setAssetWidth] = useState(() => Math.min(380, Math.max(196, Number(prefs.assetWidth) || 252)))
  const [saving, setSaving] = useState('saved')       // saved | saving | error
  const [saveErr, setSaveErr] = useState('')
  const [conflict, setConflict] = useState(false)
  const [ctx, setCtx] = useState(null)                // 右键菜单 {x,y,shotId}
  const [preview, setPreview] = useState(null)        // 素材/模板预览 {type, item}
  const [mediaPreview, setMediaPreview] = useState(null) // 成片视频预览 {url,title}
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importErr, setImportErr] = useState('')
  const [importMode, setImportMode] = useState('append')
  const [snapOpen, setSnapOpen] = useState(false)
  const [snaps, setSnaps] = useState([])
  const [trash, setTrash] = useState([])
  const [dropId, setDropId] = useState('')
  const [dragState, setDragState] = useState(null)    // 拖拽排序 {id,targetIndex,guideX,label}
  const [guide, setGuide] = useState(null)            // 吸附/缩放辅助线 {x,label}
  const [marquee, setMarquee] = useState(null)        // 框选 {x,y,w,h}
  const [toast, setToast] = useState('')

  const rootRef = useRef(null)
  const scrollRef = useRef(null)
  const trackRef = useRef(null)
  const cardEls = useRef({})
  const shotsRef = useRef([])
  const selectedRef = useRef([])
  const metaRef = useRef(meta)
  const segmentsRef = useRef([])
  const scriptsRef = useRef([])
  const editableRef = useRef(true)
  const ppsRef = useRef(pps)
  const snapRef = useRef(snapOn)
  const savingRef = useRef('saved')
  const saveErrRef = useRef('')
  const cbRef = useRef({})
  const seqRef = useRef(0)
  const timerRef = useRef(null)
  const interactionRef = useRef(false)
  const dragRef = useRef(null)
  const clipRef = useRef([])
  const toastTimer = useRef(null)
  const aliveRef = useRef(true)
  const epochRef = useRef(0)
  const versionRef = useRef('')
  const pendingRef = useRef(null)          // 待保存任务 { list, seq, deleted, force, allowRecreate }
  const pendingDeletedRef = useRef(new Set())
  const flushPromiseRef = useRef(null)

  useEffect(() => { shotsRef.current = shots }, [shots])
  useEffect(() => { selectedRef.current = selectedIds }, [selectedIds])
  useEffect(() => { metaRef.current = meta }, [meta])
  useEffect(() => { segmentsRef.current = segments }, [segments])
  useEffect(() => { scriptsRef.current = scripts }, [scripts])
  useEffect(() => { editableRef.current = editable }, [editable])
  useEffect(() => { ppsRef.current = pps }, [pps])
  useEffect(() => { snapRef.current = snapOn }, [snapOn])
  useEffect(() => { savingRef.current = saving }, [saving])
  useEffect(() => { saveErrRef.current = saveErr }, [saveErr])
  cbRef.current = { onSelectShot, onShotsChange, onDurationChange, onAssetDrop, onChange, onExport, onSnapshot, onSaved }

  const flash = useCallback((msg) => {
    setToast(String(msg || ''))
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2600)
  }, [])

  /* ---------------- 序列化 / 对外事件 ---------------- */
  const serialized = useCallback((list, viewOverride) => serializeCanvas({
    canvasId,
    title: metaRef.current.title || canvasTitle || '',
    projectId: metaRef.current.projectId || projectId || '',
    scope: metaRef.current.scope || '',
    scriptId: metaRef.current.scriptId || '',
    segmentId: metaRef.current.segmentId || '',
    shots: list || shotsRef.current,
    view: viewOverride || { pps: ppsRef.current, scrollLeft: scrollRef.current ? scrollRef.current.scrollLeft : 0 },
  }), [canvasId, projectId, canvasTitle])

  const notifyChange = useCallback((list) => {
    const data = serialized(list)
    try { cbRef.current.onShotsChange && cbRef.current.onShotsChange(list) } catch (e) {}
    try { cbRef.current.onChange && cbRef.current.onChange(data) } catch (e) {}
  }, [serialized])

  const emitSelect = useCallback((ids, list) => {
    const src = list || shotsRef.current
    const clean = Array.from(new Set(ids || [])).filter(id => src.some(s => s.id === id))
    selectedRef.current = clean
    setSelectedIds(clean)
    const one = clean.length === 1 ? (src.find(s => s.id === clean[0]) || null) : null
    try { cbRef.current.onSelectShot && cbRef.current.onSelectShot(one, clean) } catch (e) {}
  }, [])

  /* ---------------- 数据加载 ---------------- */
  const applyPayload = useCallback((d, opts = {}) => {
    const m = {
      title: d.title || canvasTitle || '',
      projectId: d.projectId || d.project_id || projectId || '',
      projectName: d.projectName || '',
      scope: d.scope || '',
      scriptId: d.scriptId || '',
      segmentId: d.segmentId || '',
      scriptTitle: d.scriptTitle || '',
      segmentTitle: d.segmentTitle || '',
    }
    metaRef.current = m
    setMeta(m)
    const ss = normalizeShots(d.shots)
    shotsRef.current = ss
    setShots(ss)
    const segs = Array.isArray(d.segments) ? d.segments : []
    segmentsRef.current = segs
    setSegments(segs)
    const scs = Array.isArray(d.scripts) ? d.scripts : []
    scriptsRef.current = scs
    setScripts(scs)
    const ed = d.editable !== false
    editableRef.current = ed
    setEditable(ed)
    if (!opts.keepVersion) versionRef.current = d.version || ''
    if (d.assets) setAssets({ characters: d.assets.characters || [], scenes: d.assets.scenes || [], props: d.assets.props || [] })
    if (Array.isArray(d.promptTemplates)) setTemplates(d.promptTemplates)
    if (Array.isArray(d.resolutions) && d.resolutions.length) setResolutions(d.resolutions)
    if (d.limits) setLimits({ durationMin: Number(d.limits.durationMin) || DURATION_MIN, durationMax: Number(d.limits.durationMax) || DURATION_MAX })
    if (opts.keepSelection) {
      const valid = selectedRef.current.filter(id => ss.some(s => s.id === id))
      if (valid.length !== selectedRef.current.length) emitSelect(valid, ss)
    }
  }, [canvasTitle, projectId, emitSelect])

  const loadTimeline = useCallback(async (opts = {}) => {
    if (offline) { setLoading(false); return }
    if (!opts.silent) { setLoading(true); setErr('') }
    try {
      const qs = projectId ? ('?project_id=' + encodeURIComponent(projectId)) : ''
      const d = await get('/api/canvases/' + encodeURIComponent(canvasId) + '/timeline' + qs)
      if (!aliveRef.current) return
      applyPayload(d, { keepSelection: !!opts.silent || !!opts.keepSelection })
      if (!opts.silent) setLoading(false)
    } catch (e) {
      if (!aliveRef.current) return
      if (!opts.silent) { setErr((e && e.message) || '加载时间线失败'); setLoading(false) }
    }
  }, [canvasId, projectId, offline, applyPayload])

  /* ---------------- 保存（串行队列 + 乐观锁 + 显式删除） ---------------- */
  const toPayload = useCallback((list) => list.map(s => ({
    ...(s._new ? {} : { id: s.id }),
    title: s.title || '', duration: Number(s.duration) || DEFAULT_DURATION,
    description: s.description || '', camera: s.camera || '', scene: s.scene || '',
    shotSize: s.shotSize || '', dialogue: s.dialogue || '', prompt: s.prompt || '',
    scriptId: s.scriptId || metaRef.current.scriptId || '',
    ...(metaRef.current.scope === 'script' ? { segmentId: s.segmentId || '' } : {}),
    refs: (s.refs || []).map(r => (typeof r === 'string' ? r : r.assetId)).filter(Boolean),
    tl: {
      resolution: (s.tl && s.tl.resolution) || '16:9',
      transition: (s.tl && s.tl.transition) || 'cut',
      locked: !!(s.tl && s.tl.locked),
      reference: !!(s.tl && s.tl.reference),
      template: (s.tl && s.tl.template) || '',
    },
  })), [])

  const doSave = useCallback(async (job) => {
    if (offline) { setSaving('saved'); savingRef.current = 'saved'; return job.list }
    const ep = epochRef.current
    try {
      const d = await req('/api/canvases/' + encodeURIComponent(canvasId) + '/timeline', {
        method: 'PUT',
        body: JSON.stringify({
          project_id: metaRef.current.projectId || projectId || '',
          shots: toPayload(job.list),
          deleted_ids: job.deleted || [],
          base_version: versionRef.current || '',
          ...(job.force ? { force: true } : {}),
          ...(job.allowRecreate ? { allow_recreate: true } : {}),
        }),
      })
      const serverShots = normalizeShots(d.shots)
      if (ep === epochRef.current) {
        versionRef.current = d.version || versionRef.current
        ;(job.deleted || []).forEach(id => pendingDeletedRef.current.delete(id))
        if (aliveRef.current && job.seq === seqRef.current) {
          const prevIds = (job.list || []).map(s => s.id)
          applyPayload(d, { keepSelection: true, keepVersion: true })
          const idsChanged = serverShots.length !== prevIds.length || serverShots.some((s, i) => s.id !== prevIds[i])
          if (idsChanged) notifyChange(serverShots)
          try { cbRef.current.onSaved && cbRef.current.onSaved(serverShots) } catch (e) {}
          setConflict(false)
        }
      }
      return serverShots
    } catch (e) {
      if (ep === epochRef.current) {
        const msg = (e && e.message) || '保存失败'
        const isConflict = /其他窗口/.test(msg)
        if (aliveRef.current) {
          setConflict(isConflict)
          setSaveErr(msg)
          setSaving('error')
        }
        savingRef.current = 'error'
        saveErrRef.current = msg
      }
      return null
    }
  }, [canvasId, projectId, offline, toPayload, applyPayload, notifyChange])

  const flushSave = useCallback(() => {
    clearTimeout(timerRef.current)
    if (offline) { setSaving('saved'); savingRef.current = 'saved'; return Promise.resolve(shotsRef.current) }
    if (flushPromiseRef.current) return flushPromiseRef.current
    const run = (async () => {
      let last = null
      try {
        while (pendingRef.current) {
          const job = pendingRef.current
          pendingRef.current = null
          if (aliveRef.current) { setSaving('saving'); savingRef.current = 'saving' }
          const got = await doSave(job)
          if (!got) {
            if (!pendingRef.current) pendingRef.current = job
            if (aliveRef.current) { setSaving('error'); savingRef.current = 'error' }
            break
          }
          last = got
        }
        if (!pendingRef.current && savingRef.current !== 'error') {
          if (aliveRef.current) { setSaving('saved'); setSaveErr(''); setConflict(false) }
          savingRef.current = 'saved'
        }
      } finally {
        if (flushPromiseRef.current === run) flushPromiseRef.current = null
      }
      return last
    })()
    flushPromiseRef.current = run
    return run
  }, [doSave, offline])

  const commit = useCallback((nextList, opts = {}) => {
    shotsRef.current = nextList
    setShots(nextList)
    seqRef.current += 1
    const seq = seqRef.current
    if (!opts.quiet) notifyChange(nextList)
    if (offline) { setSaving('saved'); savingRef.current = 'saved'; return Promise.resolve(nextList) }
    if (!editableRef.current) return Promise.resolve(nextList)
    setSaving('saving'); savingRef.current = 'saving'; setSaveErr(''); setConflict(false)
    pendingRef.current = {
      list: nextList, seq,
      deleted: Array.from(pendingDeletedRef.current),
      allowRecreate: !!opts.allowRecreate,
    }
    clearTimeout(timerRef.current)
    if (opts.immediate) return flushSave()
    timerRef.current = setTimeout(() => { flushSave() }, 480)
    return Promise.resolve(null)
  }, [offline, notifyChange, flushSave])

  /* ---------------- 镜头编辑操作 ---------------- */
  const patchShot = useCallback((id, patch, opts = {}) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const cur = shotsRef.current.find(s => s.id === id)
    if (!cur) return
    if (patch.duration !== undefined && cur.tl && cur.tl.locked) {
      flash('镜头已锁定：解锁后才能修改时长'); return
    }
    if (patch.segmentId !== undefined) {
      const target = String(patch.segmentId || '')
      if (target && shotsRef.current.some(x => x.id !== id && (x.segmentId || '') === target)) {
        flash('该分段已有分镜（每个分段对应 1 个分镜）'); return
      }
    }
    const list = shotsRef.current.map(s => {
      if (s.id !== id) return s
      const next = { ...s, ...patch }
      if (patch.tl) next.tl = { ...s.tl, ...patch.tl }
      /* 画面描述 → 生成提示词跟随：原提示词为空或与旧描述相同，且本次只改了描述 */
      if (patch.description !== undefined && patch.prompt === undefined) {
        const oldPrompt = String(s.prompt || '')
        const oldDesc = String(s.description || '')
        if (!oldPrompt.trim() || oldPrompt === oldDesc) next.prompt = String(patch.description || '')
      }
      return next
    })
    commit(list)
    if (patch.duration !== undefined) {
      try { cbRef.current.onDurationChange && cbRef.current.onDurationChange(id, patch.duration) } catch (e) {}
    }
  }, [commit, flash])

  /* 当前 scope 下可用的空分段（每个分段 1 个分镜） */
  const freeSegments = useCallback(() => {
    const scope = metaRef.current.scope
    if (scope === 'segment') return []
    return (segmentsRef.current || []).filter(g => !(g.shotId && shotsRef.current.some(s => s.id === g.shotId)) && !shotsRef.current.some(s => (s.segmentId || '') === g.id))
  }, [])

  const addShot = useCallback(async () => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const scope = metaRef.current.scope
    let segId = ''
    if (scope === 'segment') {
      const curSeg = metaRef.current.segmentId || ''
      if (shotsRef.current.some(s => (s.segmentId || '') === curSeg)) {
        flash('本分段已有分镜（每个分段对应 1 个分镜），不能重复新建'); return
      }
      segId = curSeg
    } else if (scope === 'script') {
      const free = freeSegments()
      if (!free.length) {
        flash('本集每个分段都已有分镜（每个分段对应 1 个分镜）：请先在短剧工作室新增分段后再新建镜头'); return
      }
      segId = free[0].id
    }
    const base = shotsRef.current
    const ns = normalizeShot({
      title: `镜头 ${base.length + 1}`, duration: DEFAULT_DURATION, status: 'pending', segmentId: segId,
      tl: { resolution: '16:9', transition: 'cut', locked: false, reference: false, template: '' }, refs: [],
    }, base.length)
    ns._new = true
    const before = new Set(base.map(s => s.id))
    const next = [...base, ns]
    const res = await commit(next, { immediate: true })
    if (!res) { flash('新建镜头保存失败：' + (saveErrRef.current || '修改已保留，请点击状态栏重试')); return }
    const fl = res || shotsRef.current
    const created = fl.find(s => !before.has(s.id) && s.title === ns.title) || fl.find(s => !before.has(s.id))
    if (created) emitSelect([created.id], fl)
    flash(`已新建镜头（默认 ${DEFAULT_DURATION}s，${DURATION_HINT}）`)
    requestAnimationFrame(() => {
      const el = scrollRef.current
      if (!el) return
      const total = fl.reduce((a, s) => a + (Number(s.duration) || 0), 0)
      el.scrollTo({ left: Math.max(0, PAD + total * ppsRef.current - el.clientWidth + 80), behavior: 'smooth' })
    })
  }, [commit, emitSelect, flash, freeSegments])

  const duplicateShots = useCallback(async (ids) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    if (metaRef.current.scope === 'segment') {
      flash('每个分段对应 1 个分镜，分段画布内不支持复制镜头'); return
    }
    const target = ids && ids.length ? ids : selectedRef.current
    const base = shotsRef.current
    const src = base.filter(s => target.includes(s.id))
    if (!src.length) { flash('请先选择要复制的镜头'); return }
    const before = new Set(base.map(s => s.id))
    /* 克隆镜头不带原分段（每个分段只能有 1 个分镜），放入「未分配分段」，可再属性面板分配到空分段 */
    const clones = src.map(s => {
      const c = normalizeShot({
        ...s, id: undefined, status: 'pending', segmentId: '',
        title: ((s.title || '镜头') + ' · 副本').slice(0, 120),
        tl: { ...s.tl, locked: false, reference: false },
        previewVideo: '',
      }, 0)
      c._new = true
      return c
    })
    const lastPos = Math.max(...src.map(s => base.findIndex(x => x.id === s.id)))
    const startPos = lastPos + 1
    const next = [...base.slice(0, startPos), ...clones, ...base.slice(startPos)]
    const res = await commit(next, { immediate: true })
    if (!res) { flash('复制镜头保存失败：' + (saveErrRef.current || '修改已保留，请点击状态栏重试')); return }
    const fl = res || shotsRef.current
    const newIds = fl.filter(s => !before.has(s.id)).map(s => s.id)
    emitSelect(newIds.length ? newIds : selectedRef.current, fl)
    flash(`已复制 ${clones.length} 个镜头（放到未分配分段，可在右侧选择分段归属）`)
  }, [commit, emitSelect, flash])

  const deleteShots = useCallback(async (ids) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const target = ids && ids.length ? ids : selectedRef.current
    if (!target.length) { flash('请先选择要删除的镜头'); return }
    const picked = shotsRef.current.filter(s => target.includes(s.id))
    const unlocked = picked.filter(s => !(s.tl && s.tl.locked))
    const skipped = picked.length - unlocked.length
    if (!unlocked.length) { flash('选中的镜头均已锁定：右键镜头解锁后再删除'); return }
    const ok = await uiConfirm(
      `从时间线删除已选中的 ${unlocked.length} 个镜头？\n会同步删除项目分镜及其画布节点；删除前会自动保存完整删除备份（可在「画布快照 → 删除备份」中恢复）。`,
      '删除镜头')
    if (!ok) return
    const del = new Set(unlocked.map(s => s.id))
    unlocked.forEach(s => { if (!s._new) pendingDeletedRef.current.add(s.id) })
    const next = shotsRef.current.filter(s => !del.has(s.id))
    const res = await commit(next, { immediate: true })
    if (!res) { flash('删除保存失败：' + (saveErrRef.current || '修改已保留，请点击状态栏重试')); return }
    const fl = res || shotsRef.current
    emitSelect(selectedRef.current.filter(id => !del.has(id) && fl.some(s => s.id === id)), fl)
    flash(`已删除 ${unlocked.length} 个镜头${skipped ? `（跳过 ${skipped} 个锁定镜头）` : ''}（已保留删除备份）`)
  }, [commit, emitSelect, flash])

  const reorderShot = useCallback((fromId, groupIndex) => {
    if (!editableRef.current) return
    const base = shotsRef.current
    const from = base.findIndex(s => s.id === fromId)
    if (from < 0) return
    const item = base[from]
    if (item.tl && item.tl.locked) { flash('镜头已锁定：解锁后可调整顺序'); return }
    const gk = groupKeyOf(item)
    const groupItems = base.filter(s => groupKeyOf(s) === gk)
    if (groupItems.length < 2) return
    const rest = groupItems.filter(s => s.id !== fromId)
    const idx = Math.max(0, Math.min(rest.length, groupIndex))
    const newGroup = [...rest.slice(0, idx), item, ...rest.slice(idx)]
    if (newGroup.every((s, i) => s.id === groupItems[i].id)) return
    /* 只在同一分段分组内替换顺序，绝不跨段重排 */
    let gi = 0
    const next = base.map(s => groupKeyOf(s) === gk ? newGroup[gi++] : s)
    commit(next)
  }, [commit, flash])

  const toggleLock = useCallback((id) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const s = shotsRef.current.find(x => x.id === id)
    if (!s) return
    const locked = !(s.tl && s.tl.locked)
    patchShot(id, { tl: { ...s.tl, locked } })
    flash(locked ? '已锁定镜头：禁止拖拽排序与修改时长' : '已解锁镜头')
  }, [patchShot, flash])

  const setReference = useCallback((id) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const base = shotsRef.current
    const cur = base.find(s => s.id === id)
    if (!cur) return
    const nextRef = !(cur.tl && cur.tl.reference)
    const next = base.map(s => ({ ...s, tl: { ...s.tl, reference: s.id === id ? nextRef : false } }))
    commit(next)
    flash(nextRef ? `已设为参考镜头：${cur.title || '未命名镜头'}` : '已取消参考镜头')
  }, [commit, flash])

  const toggleTransition = useCallback((id) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const s = shotsRef.current.find(x => x.id === id)
    if (!s) return
    const nextTr = (s.tl && s.tl.transition) === 'fade' ? 'cut' : 'fade'
    patchShot(id, { tl: { ...s.tl, transition: nextTr } })
    flash('转场已切换为：' + (nextTr === 'fade' ? '淡入淡出' : '硬切'))
  }, [patchShot, flash])

  /* ---------------- 素材绑定 ---------------- */
  const addRef = useCallback((shotId, asset) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const shot = shotsRef.current.find(s => s.id === shotId)
    const aid = asset && (asset.assetId || asset.id)
    if (!shot || !aid) return
    if ((shot.refs || []).some(r => r.assetId === aid)) { flash('该素材已绑定到这个镜头'); return }
    const ref = {
      assetId: aid, name: asset.name || aid, kind: asset.kind || '',
      url: asset.url || '', media: asset.media || assetMedia(asset.kind),
    }
    const nextRefs = [...(shot.refs || []), ref]
    const patch = { refs: nextRefs }
    if (!shot.thumb && ref.media === 'image' && ref.url) patch.thumb = ref.url
    patchShot(shotId, patch)
    try { cbRef.current.onAssetDrop && cbRef.current.onAssetDrop({ asset: ref, shotId }) } catch (e) {}
    flash('已绑定素材：' + ref.name)
  }, [patchShot, flash])

  const removeRef = useCallback((shotId, assetId) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const shot = shotsRef.current.find(s => s.id === shotId)
    if (!shot) return
    patchShot(shotId, { refs: (shot.refs || []).filter(r => r.assetId !== assetId) })
    flash('已移除素材绑定')
  }, [patchShot, flash])

  const applyTemplate = useCallback((shotId, tpl) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const shot = shotsRef.current.find(s => s.id === shotId)
    if (!shot || !tpl) return
    const text = String(tpl.text || '').trim()
    const desc = String(shot.description || '').trim()
    const nextDesc = text ? (desc.includes(text) ? desc : (desc ? desc + '\n' + text : text)) : desc
    patchShot(shotId, { description: nextDesc, tl: { ...shot.tl, template: String(tpl.title || '').slice(0, 80) } })
    flash('已套用提示词模板：' + (tpl.title || ''))
  }, [patchShot, flash])

  /* ---------------- 拖拽素材到卡片 ---------------- */
  const onDragOverCard = useCallback((e, shot) => {
    const types = e.dataTransfer && e.dataTransfer.types ? Array.from(e.dataTransfer.types) : []
    if (!types.includes('application/x-miseva-timeline')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (dropId !== shot.id) setDropId(shot.id)
  }, [dropId])

  const onDragLeaveCard = useCallback((e, shot) => {
    if (dropId === shot.id) setDropId('')
  }, [dropId])

  const onDropCard = useCallback((e, shot) => {
    e.preventDefault()
    e.stopPropagation()
    setDropId('')
    let payload = null
    try { payload = JSON.parse(e.dataTransfer.getData('application/x-miseva-timeline') || 'null') } catch (err) {}
    if (!payload) return
    if (payload.type === 'asset' && payload.asset) addRef(shot.id, payload.asset)
    else if (payload.type === 'template' && payload.template) applyTemplate(shot.id, payload.template)
  }, [addRef, applyTemplate])

  /* ---------------- 分组（方案 A：cv_ep / 项目总体按分段分组，不跨段重排 idx） ---------------- */
  const groupKeyOf = useCallback((s) => {
    const scope = metaRef.current.scope
    if (scope === 'segment') return '__seg__'
    if (scope === 'script') return s.segmentId || ''
    if (scope === 'project') return (s.scriptId || '') + '|' + (s.segmentId || '')
    return '__all__'
  }, [])

  /* ---------------- 卡片：选中 / 拖拽排序 / 边缘改时长 ---------------- */
  const onCardMouseDown = useCallback((e, shot) => {
    if (e.button !== 0) return
    if (tool === 'pan') return   // 平移模式：不拦截，交给滚动容器拖动画布
    if (e.target.closest && e.target.closest('.stl-resize, button, input, textarea, select, a')) return
    e.stopPropagation()
    setCtx(null)
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const cur = selectedRef.current
      const next = cur.includes(shot.id) ? cur.filter(x => x !== shot.id) : [...cur, shot.id]
      emitSelect(next)
      return
    }
    if (!selectedRef.current.includes(shot.id)) emitSelect([shot.id])
    if (!editableRef.current) return
    if (shot.tl && shot.tl.locked) { flash('镜头已锁定：右键解锁后可拖拽调整顺序'); return }
    const startX = e.clientX
    const startId = shot.id
    const gk = groupKeyOf(shot)
    let moved = false
    dragRef.current = null
    const onMove = (ev) => {
      if (!moved) {
        if (Math.abs(ev.clientX - startX) < 6) return
        moved = true
        interactionRef.current = true
        document.body.classList.add('stl-dragging')
      }
      const base = shotsRef.current
      const track = trackRef.current
      let targetIndex = 0
      let guideX = PAD
      if (track) {
        const trect = track.getBoundingClientRect()
        const rest = base.filter(s => s.id !== startId && groupKeyOf(s) === gk)
        let idx = 0
        for (let i = 0; i < rest.length; i++) {
          const el = cardEls.current[rest[i].id]
          if (!el) continue
          const r = el.getBoundingClientRect()
          if (ev.clientX > r.left + r.width / 2) idx = i + 1
          else break
        }
        targetIndex = idx
        const refEl = idx < rest.length ? cardEls.current[rest[idx].id] : (rest.length ? cardEls.current[rest[rest.length - 1].id] : null)
        if (refEl) {
          const rr = refEl.getBoundingClientRect()
          guideX = (idx < rest.length ? rr.left - trect.left : rr.right - trect.left)
        } else {
          const selfEl = cardEls.current[startId]
          guideX = selfEl ? (selfEl.getBoundingClientRect().left - trect.left) : PAD
        }
      }
      const st = { id: startId, targetIndex, guideX, label: `插入到本段第 ${targetIndex + 1} 位` }
      dragRef.current = st
      setDragState(st)
      const sel = scrollRef.current
      if (sel) {
        const r = sel.getBoundingClientRect()
        if (ev.clientX > r.right - 46) sel.scrollLeft += 16
        else if (ev.clientX < r.left + 46) sel.scrollLeft -= 16
      }
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.classList.remove('stl-dragging')
      interactionRef.current = false
      const st = dragRef.current
      dragRef.current = null
      setDragState(null)
      if (!moved) {
        if (selectedRef.current.length > 1 && selectedRef.current.includes(startId)) emitSelect([startId])
        return
      }
      if (st && st.targetIndex != null) reorderShot(startId, st.targetIndex)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [emitSelect, flash, reorderShot, groupKeyOf, tool])

  const onResizeDown = useCallback((e, shot, side) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    setCtx(null)
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    if (shot.tl && shot.tl.locked) { flash('镜头已锁定：右键解锁后才能修改时长'); return }
    emitSelect([shot.id])
    const startX = e.clientX
    const startDur = Number(shot.duration) || DEFAULT_DURATION
    const baseList = shotsRef.current
    const idx = baseList.findIndex(s => s.id === shot.id)
    let startPx = 0
    for (let i = 0; i < idx; i++) startPx += (Number(baseList[i].duration) || DEFAULT_DURATION)
    interactionRef.current = true
    document.body.classList.add('stl-resizing')
    let lastV = startDur
    const onMove = (ev) => {
      const delta = (ev.clientX - startX) / ppsRef.current
      let v = side === 'right' ? startDur + delta : startDur - delta
      if (snapRef.current) {
        const half = Math.round(v * 2) / 2
        const r10 = Math.round(v * 10) / 10
        v = Math.abs(v - half) <= 0.06 ? half : r10
        const cv = clampDuration(v)
        setGuide({ x: PAD + (startPx + cv) * ppsRef.current, label: fmtDur(cv) })
      } else setGuide(null)
      v = clampDuration(v)
      lastV = v
      const next = baseList.map(s => s.id === shot.id ? { ...s, duration: v } : s)
      shotsRef.current = next
      setShots(next)
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      interactionRef.current = false
      document.body.classList.remove('stl-resizing')
      setGuide(null)
      if (Math.abs(lastV - startDur) > 0.001) {
        commit(shotsRef.current)
        try { cbRef.current.onDurationChange && cbRef.current.onDurationChange(shot.id, lastV) } catch (err) {}
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [emitSelect, flash, commit])

  /* ---------------- 空白区域：框选 / 画布平移 ---------------- */
  const onScrollMouseDown = useCallback((e) => {
    if (e.button !== 0) return
    const t = e.target
    if (t.closest && t.closest('button, input, textarea, select, a')) return
    setCtx(null)
    const scrollEl = scrollRef.current
    if (!scrollEl) return
    if (tool === 'pan') {
      e.preventDefault()
      const sx = e.clientX, sy = e.clientY, sl = scrollEl.scrollLeft, st = scrollEl.scrollTop
      document.body.classList.add('stl-panning')
      const mv = (ev) => { scrollEl.scrollLeft = sl - (ev.clientX - sx); scrollEl.scrollTop = st - (ev.clientY - sy) }
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); document.body.classList.remove('stl-panning') }
      window.addEventListener('mousemove', mv)
      window.addEventListener('mouseup', up)
      return
    }
    if (t.closest && t.closest('.stl-card, .stl-transition')) return
    const track = trackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    if (!(e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom)) return
    const x0 = e.clientX - rect.left
    const y0 = e.clientY - rect.top
    const baseSel = e.shiftKey ? selectedRef.current.slice() : []
    let moved = false
    interactionRef.current = true
    const mv = (ev) => {
      if (!moved) {
        if (Math.abs(ev.clientX - (rect.left + x0)) < 4 && Math.abs(ev.clientY - (rect.top + y0)) < 4) return
        moved = true
      }
      const x1 = Math.max(0, Math.min(rect.width, ev.clientX - rect.left))
      const y1 = Math.max(0, Math.min(rect.height, ev.clientY - rect.top))
      setMarquee({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) })
    }
    const up = (ev) => {
      window.removeEventListener('mousemove', mv)
      window.removeEventListener('mouseup', up)
      interactionRef.current = false
      setMarquee(null)
      if (!moved) { if (!e.shiftKey) emitSelect([]); return }
      const x1 = Math.max(0, Math.min(rect.width, ev.clientX - rect.left))
      const y1 = Math.max(0, Math.min(rect.height, ev.clientY - rect.top))
      const rx = Math.min(x0, x1), rw = Math.abs(x1 - x0)
      const ry = Math.min(y0, y1), rh = Math.abs(y1 - y0)
      const ids = []
      shotsRef.current.forEach(s => {
        const el = cardEls.current[s.id]
        if (!el) return
        const cr = el.getBoundingClientRect()
        const bx = cr.left - rect.left, by = cr.top - rect.top
        if (bx < rx + rw && bx + cr.width > rx && by < ry + rh && by + cr.height > ry) ids.push(s.id)
      })
      emitSelect(Array.from(new Set([...baseSel, ...ids])))
    }
    window.addEventListener('mousemove', mv)
    window.addEventListener('mouseup', up)
  }, [tool, emitSelect])

  /* ---------------- 右键菜单 ---------------- */
  const onCardContextMenu = useCallback((e, shot) => {
    e.preventDefault()
    e.stopPropagation()
    if (!selectedRef.current.includes(shot.id)) emitSelect([shot.id])
    const x = Math.min(e.clientX, window.innerWidth - 206)
    const y = Math.min(e.clientY, window.innerHeight - 186)
    setCtx({ x, y, shotId: shot.id })
  }, [emitSelect])

  useEffect(() => {
    if (!ctx) return
    const close = () => setCtx(null)
    window.addEventListener('mousedown', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [ctx])

  /* ---------------- 缩放 / 视图 ---------------- */
  const zoomAt = useCallback((clientX, factor) => {
    const el = scrollRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const cursorX = clientX - rect.left
    const curPps = ppsRef.current
    const time = (el.scrollLeft + cursorX - PAD) / curPps
    const next = Math.min(MAX_PPS, Math.max(MIN_PPS, Math.round(curPps * factor * 10) / 10))
    if (next === curPps) return
    ppsRef.current = next
    setPps(next)
    requestAnimationFrame(() => {
      const el2 = scrollRef.current
      if (el2) el2.scrollLeft = Math.max(0, PAD + time * next - cursorX)
    })
  }, [])

  const zoomBy = useCallback((factor) => {
    const el = scrollRef.current
    const cx = el ? el.getBoundingClientRect().left + el.clientWidth / 2 : window.innerWidth / 2
    zoomAt(cx, factor)
  }, [zoomAt])

  const resetView = useCallback(() => {
    ppsRef.current = BASE_PPS
    setPps(BASE_PPS)
    const el = scrollRef.current
    if (el) el.scrollTo({ left: 0, top: 0 })
    flash('已重置视图（100%）')
  }, [flash])

  const fitAll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const total = shotsRef.current.reduce((a, s) => a + (Number(s.duration) || 0), 0)
    if (!total) { flash('还没有镜头'); return }
    const avail = Math.max(120, el.clientWidth - PAD * 2 - 24)
    const next = Math.min(MAX_PPS, Math.max(MIN_PPS, Math.round((avail / total) * 10) / 10))
    ppsRef.current = next
    setPps(next)
    requestAnimationFrame(() => {
      const el2 = scrollRef.current
      if (el2) el2.scrollTo({ left: 0, top: 0 })
    })
    flash('已适应全部镜头')
  }, [flash])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (ev) => {
      if (ev.shiftKey) {
        ev.preventDefault()
        el.scrollLeft += (ev.deltaY || ev.deltaX)
        return
      }
      ev.preventDefault()
      const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12
      zoomAt(ev.clientX, factor)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt, loading])

  /* ---------------- 素材面板 ---------------- */
  const toggleAssets = useCallback(() => {
    setAssetCollapsed(v => { savePrefs({ assetCollapsed: !v }); return !v })
  }, [])
  const onAssetResizeStart = useCallback((e) => {
    e.preventDefault()
    const sx = e.clientX
    const startW = assetWidth
    const mv = (ev) => {
      const w = Math.min(380, Math.max(196, startW + ev.clientX - sx))
      setAssetWidth(w)
      savePrefs({ assetWidth: w })
    }
    const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); document.body.style.cursor = '' }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('mousemove', mv)
    window.addEventListener('mouseup', up)
  }, [assetWidth])

  /* ---------------- 导出 / 导入 ---------------- */
  const exportJson = useCallback(() => {
    const data = serialized(shotsRef.current)
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = (String(metaRef.current.title || '分镜时间线画布').replace(/[\\/:*?"<>|]/g, '_')) + '.json'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 800)
    } catch (e) {}
    try { cbRef.current.onExport && cbRef.current.onExport(data) } catch (e) {}
    flash('已导出当前画布 JSON')
  }, [serialized, flash])

  const openImport = useCallback(() => {
    if (!editableRef.current) return
    setImportText(''); setImportErr(''); setImportMode('append'); setImportOpen(true); setCtx(null)
  }, [])

  const importPreview = useMemo(() => {
    if (!importText.trim()) return { shots: [], errors: [] }
    return parseImportShots(importText)
  }, [importText])

  const doImport = useCallback(async () => {
    if (!editableRef.current) { flash('项目总览为只读汇总：请进入单集 / 分段画布编辑'); return }
    const res = parseImportShots(importText)
    if (!res.shots.length) { setImportErr(res.errors.join('；') || '没有可导入的镜头'); return }
    if (metaRef.current.scope === 'segment') {
      const curSeg = metaRef.current.segmentId || ''
      const has = shotsRef.current.some(s => (s.segmentId || '') === curSeg)
      const replacing = importMode === 'replace' && shotsRef.current.length > 0
      if (res.shots.length > 1 || (has && !replacing)) {
        flash('每个分段对应 1 个分镜：本段只能有 1 个镜头'); return
      }
    }
    const base = shotsRef.current
    const replace = importMode === 'replace' && base.length > 0
    if (replace) {
      const ok = await uiConfirm(`导入将替换当前 ${base.length} 个镜头的编排？\n原镜头会从时间线 / 项目分镜中移除，删除前自动保存完整删除备份。`, '替换当前编排')
      if (!ok) return
    }
    const before = new Set(base.map(s => s.id))
    /* 每个分段 1 个分镜：脚本层优先分配到空分段，多出来的放未分配分段；分段层直接归属当前分段 */
    const curShots = replace ? [] : base
    const freeSegs = (segmentsRef.current || [])
      .filter(g => !curShots.some(s => (s.segmentId || '') === g.id))
      .map(g => g.id)
    let fi = 0
    const assignSeg = () => {
      const scope = metaRef.current.scope
      if (scope === 'segment') return metaRef.current.segmentId || ''
      if (scope === 'script') return fi < freeSegs.length ? freeSegs[fi++] : ''
      return ''
    }
    const imported = res.shots.map(s => normalizeShot({
      ...s, id: undefined, status: 'pending', segmentId: assignSeg(),
      previewVideo: '', thumb: s.thumb || '',
    }, 0))
    imported.forEach(s => { s._new = true })
    if (replace) {
      base.forEach(s => { if (!s._new) pendingDeletedRef.current.add(s.id) })
    }
    const next = replace ? imported : [...base, ...imported]
    const saved = await commit(next, { immediate: true })
    if (!saved) { flash('导入保存失败：' + (saveErrRef.current || '修改已保留，请点击状态栏重试')); return }
    const fl = saved || shotsRef.current
    const newIds = fl.filter(s => !before.has(s.id)).map(s => s.id)
    setImportOpen(false); setImportText(''); setImportErr('')
    emitSelect(newIds, fl)
    flash(replace ? `已替换为导入的 ${imported.length} 个镜头` : `已导入 ${imported.length} 个镜头${res.errors.length ? `（${res.errors.length} 条提示）` : ''}`)
  }, [importText, importMode, commit, emitSelect, flash])

  /* ---------------- 快照 / 删除备份 ---------------- */
  const loadSnaps = useCallback(async () => {
    if (offline) { setSnaps(readLocalSnapshots()); return }
    try {
      const l = await get('/api/canvases/' + encodeURIComponent(canvasId) + '/snapshots?kind=timeline')
      setSnaps(Array.isArray(l) ? l : [])
    } catch (e) { setSnaps([]) }
  }, [offline, canvasId])

  const loadTrash = useCallback(async () => {
    if (offline) { setTrash([]); return }
    try {
      const l = await get('/api/canvases/' + encodeURIComponent(canvasId) + '/snapshots?kind=trash')
      setTrash(Array.isArray(l) ? l.filter(x => x && x.kind === 'trash') : [])
    } catch (e) { setTrash([]) }
  }, [offline, canvasId])

  const doSnapshot = useCallback(async () => {
    const payload = serialized(shotsRef.current)
    const title = `时间线快照 · ${shotsRef.current.length} 镜 · ${new Date().toLocaleTimeString()}`
    if (offline) {
      const list = readLocalSnapshots()
      const item = { id: 'ls_' + Date.now(), title, created_at: Math.floor(Date.now() / 1000), shots_count: shotsRef.current.length, kind: 'timeline', timeline: payload }
      const next = [item, ...list].slice(0, 20)
      writeLocalSnapshots(next)
      try { localStorage.setItem(SNAPSHOT_LOCAL_KEY + '_last', String(Date.now())) } catch (e) {}
      setSnaps(next); setSnapOpen(true)
      flash('已保存画布快照')
      try { cbRef.current.onSnapshot && cbRef.current.onSnapshot(payload) } catch (e) {}
      return
    }
    try {
      await post('/api/canvases/' + encodeURIComponent(canvasId) + '/snapshots', { title, nodes: [], edges: [], timeline: payload })
      await loadSnaps()
      setSnapOpen(true)
      flash('已保存时间线快照')
      try { cbRef.current.onSnapshot && cbRef.current.onSnapshot(payload) } catch (e) {}
    } catch (e) {
      flash('保存快照失败：' + ((e && e.message) || e))
    }
  }, [offline, canvasId, serialized, loadSnaps, flash])

  const openSnapshots = useCallback(async () => {
    setCtx(null)
    await Promise.all([loadSnaps(), loadTrash()])
    setSnapOpen(true)
  }, [loadSnaps, loadTrash])

  const restoreSnap = useCallback(async (sn) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：无法恢复时间线快照'); return }
    let timeline = null
    if (offline) timeline = sn && sn.timeline
    else {
      try {
        const d = await get('/api/canvas-snapshots/' + encodeURIComponent(sn.id))
        timeline = d && d.timeline
      } catch (e) {}
    }
    if (!timeline || !Array.isArray(timeline.shots)) { flash('该快照不含时间线数据'); return }
    const ok = await uiConfirm(
      `恢复到快照「${sn.title || ''}」？\n将用快照内容更新现有镜头（同 id 更新、快照中已删除的镜头会按需重建）；快照之后新增的镜头不会被删除，只会保留在对应分组末尾。`,
      '恢复快照')
    if (!ok) return
    const next = normalizeShots(timeline.shots)
    const saved = await commit(next, { immediate: true, allowRecreate: true })
    if (!saved) { flash('恢复快照保存失败：' + (saveErrRef.current || '请点击状态栏重试')); return }
    emitSelect([], saved)
    const vPps = Number(timeline.view && timeline.view.pps)
    if (vPps >= MIN_PPS && vPps <= MAX_PPS) { ppsRef.current = vPps; setPps(vPps) }
    setSnapOpen(false)
    flash('已恢复快照（快照之后新增的镜头已保留）')
  }, [offline, commit, emitSelect, flash])

  const restoreTrash = useCallback(async (sn) => {
    if (!editableRef.current) { flash('项目总览为只读汇总：无法恢复删除备份'); return }
    const ok = await uiConfirm(
      `恢复删除备份「${sn.title || ''}」？\n会恢复其中的镜头、绑定素材、成片记录（shot_takes）与提示词版本，并补回分段画布节点。`,
      '恢复删除备份')
    if (!ok) return
    try {
      const d = await post('/api/canvases/' + encodeURIComponent(canvasId) + '/timeline/trash/' + encodeURIComponent(sn.id) + '/restore', {})
      applyPayload(d, { keepSelection: true })
      await Promise.all([loadSnaps(), loadTrash()])
      flash(`已恢复 ${(d.restoredIds || []).length || (d.shots || []).length} 个镜头及成片记录`)
    } catch (e) { flash('恢复删除备份失败：' + ((e && e.message) || e)) }
  }, [canvasId, applyPayload, loadSnaps, loadTrash, flash])

  /* ---------------- 冲突处理 ---------------- */
  const reloadAfterConflict = useCallback(async () => {
    pendingRef.current = null
    pendingDeletedRef.current = new Set()
    setConflict(false); setSaveErr(''); setSaving('saved'); savingRef.current = 'saved'
    await loadTimeline()
    flash('已重新加载最新时间线')
  }, [loadTimeline, flash])

  const forceSave = useCallback(() => {
    if (!pendingRef.current) {
      pendingRef.current = { list: shotsRef.current, seq: seqRef.current, deleted: Array.from(pendingDeletedRef.current), force: true }
    } else {
      pendingRef.current = { ...pendingRef.current, force: true }
    }
    setConflict(false)
    flushSave()
  }, [flushSave])

  /* ---------------- 数据加载 / 卸载 flush ---------------- */
  useEffect(() => {
    aliveRef.current = true
    epochRef.current += 1
    pendingRef.current = null
    pendingDeletedRef.current = new Set()
    flushPromiseRef.current = null
    versionRef.current = ''
    setConflict(false); setSaveErr(''); setSaving('saved'); savingRef.current = 'saved'
    if (offline) {
      const src = initialCanvas && initialCanvas.data && Array.isArray(initialCanvas.data.shots) ? initialCanvas.data : (initialCanvas || {})
      applyPayload({
        title: canvasTitle || src.title || '', projectId: projectId || (src.canvas && src.canvas.projectId) || '',
        scope: src.scope || (src.canvas && src.canvas.scope) || '', shots: src.shots || [],
        assets: src.assets || { characters: [], scenes: [], props: [] },
        promptTemplates: src.promptTemplates || [], resolutions: src.resolutions || RESOLUTION_PRESETS,
        limits: src.limits || { durationMin: DURATION_MIN, durationMax: DURATION_MAX },
        segments: src.segments || [], scripts: src.scripts || [],
      })
      setLoading(false)
    } else {
      loadTimeline()
    }
    return () => {
      aliveRef.current = false
      clearTimeout(timerRef.current); clearTimeout(toastTimer.current)
      /* 切换画布 / 卸载前 flush 未保存修改（切回自由画布由 CanvasEditor 等待 apiRef.flush） */
      try {
        if (!offline && pendingRef.current) flushSave()
      } catch (e) {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId])

  /* 对外暴露 flush（CanvasEditor 切回自由画布前调用，等待保存完成） */
  useEffect(() => {
    if (!apiRef) return
    apiRef.current = { flush: () => flushSave(), hasPending: () => !!pendingRef.current || savingRef.current === 'saving' }
    return () => { if (apiRef) apiRef.current = null }
  }, [apiRef, flushSave])

  /* 页面关闭前尽力 flush */
  useEffect(() => {
    if (offline) return
    const onLeave = () => { try { if (pendingRef.current || savingRef.current === 'saving') flushSave() } catch (e) {} }
    window.addEventListener('beforeunload', onLeave)
    window.addEventListener('pagehide', onLeave)
    return () => { window.removeEventListener('beforeunload', onLeave); window.removeEventListener('pagehide', onLeave) }
  }, [offline, flushSave])

  /* 项目系统 / 任务状态变化时静默刷新（编辑中不打断） */
  useEffect(() => {
    if (offline) return
    let t = null
    const refresh = () => {
      if (t) return
      t = setTimeout(() => {
        t = null
        const ae = document.activeElement
        const editing = ae && rootRef.current && rootRef.current.contains(ae) && ['INPUT', 'TEXTAREA', 'SELECT'].includes((ae.tagName || '').toUpperCase())
        if (interactionRef.current || editing || savingRef.current !== 'saved' || ctx || importOpen || snapOpen || preview || mediaPreview) return
        loadTimeline({ silent: true, keepSelection: true })
      }, 900)
    }
    window.addEventListener('aistudio:state', refresh)
    window.addEventListener('aistudio:assets', refresh)
    return () => { window.removeEventListener('aistudio:state', refresh); window.removeEventListener('aistudio:assets', refresh); if (t) clearTimeout(t) }
  }, [offline, loadTimeline, ctx, importOpen, snapOpen, preview, mediaPreview])

  /* ---------------- 键盘快捷键 ---------------- */
  useEffect(() => {
    const onKey = (ev) => {
      const ae = ev.target
      const editing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
      const mod = ev.ctrlKey || ev.metaKey
      const k = (ev.key || '').toLowerCase()
      if (k === 'escape') {
        if (mediaPreview) { setMediaPreview(null); return }
        if (ctx) { setCtx(null); return }
        if (importOpen) { setImportOpen(false); return }
        if (snapOpen) { setSnapOpen(false); return }
        if (preview) { setPreview(null); return }
        if (selectedRef.current.length) emitSelect([])
        return
      }
      if (editing) return
      if (!editableRef.current) return
      if (mod && k === 'd') { ev.preventDefault(); duplicateShots(selectedRef.current); return }
      if (mod && k === 'c') {
        const pick = shotsRef.current.filter(s => selectedRef.current.includes(s.id))
        if (pick.length) { clipRef.current = pick.map(s => ({ ...s })); flash(`已复制 ${pick.length} 个镜头内容（Ctrl+V 粘贴）`) }
        return
      }
      if (mod && k === 'v') {
        if (!clipRef.current.length) return
        ev.preventDefault()
        if (metaRef.current.scope === 'segment') { flash('每个分段对应 1 个分镜，分段画布内不支持粘贴镜头'); return }
        const base = shotsRef.current
        const before = new Set(base.map(s => s.id))
        const lastPos = Math.max(...clipRef.current.map(c => { const i = base.findIndex(s => s.id === c.id); return i < 0 ? -1 : i }))
        const startPos = Math.max(0, lastPos + 1)
        const clones = clipRef.current.map(c => {
          const n = normalizeShot({ ...c, id: undefined, segmentId: '', status: 'pending', previewVideo: '', tl: { ...c.tl, locked: false, reference: false } }, 0)
          n._new = true
          n.title = ((c.title || '镜头') + ' · 副本').slice(0, 120)
          return n
        })
        const next = [...base.slice(0, startPos), ...clones, ...base.slice(startPos)]
        commit(next, { immediate: true }).then(res => {
          if (!res) { flash('粘贴保存失败：' + (saveErrRef.current || '修改已保留，请点击状态栏重试')); return }
          const fl = res || shotsRef.current
          const ids = fl.filter(s => !before.has(s.id)).map(s => s.id)
          emitSelect(ids, fl)
          flash(`已粘贴 ${clones.length} 个镜头（放到未分配分段）`)
        })
        return
      }
      if (mod && k === 'a') { ev.preventDefault(); emitSelect(shotsRef.current.map(s => s.id)); return }
      if (k === 'delete' || k === 'backspace') {
        if (!selectedRef.current.length) return
        ev.preventDefault()
        deleteShots(selectedRef.current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ctx, importOpen, snapOpen, preview, mediaPreview, emitSelect, duplicateShots, deleteShots, commit, flash])

  /* ---------------- 渲染数据 ---------------- */
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const singleShot = selectedIds.length === 1 ? (shots.find(s => s.id === selectedIds[0]) || null) : null
  const singleIndex = singleShot ? shots.findIndex(s => s.id === singleShot.id) : -1
  const totalDur = useMemo(() => shots.reduce((a, s) => a + (Number(s.duration) || 0), 0), [shots])
  const contentW = Math.max(660, PAD * 2 + totalDur * pps)
  const positions = useMemo(() => {
    let acc = 0
    return shots.map(s => {
      const d = Number(s.duration) || DEFAULT_DURATION
      const obj = { left: PAD + acc * pps, width: d * pps, start: acc, end: acc + d }
      acc += d
      return obj
    })
  }, [shots, pps])

  const segInfo = useMemo(() => { const m = {}; (segments || []).forEach(g => { m[g.id] = g }); return m }, [segments])
  const scriptInfo = useMemo(() => { const m = {}; (scripts || []).forEach(s => { m[s.id] = s }); return m }, [scripts])
  const labelOfGroup = useCallback((key, shot) => {
    const scope = metaRef.current.scope
    if (scope === 'script') {
      if (!key) return '未分配分段'
      const g = segInfo[key]
      return g ? `第${g.idx || '?'}段 · ${g.title || '未命名'}` : '未知分段'
    }
    if (scope === 'project') {
      const raw = String(key || '')
      const cut = raw.indexOf('|')
      const sid = cut >= 0 ? raw.slice(0, cut) : ''
      const segId = cut >= 0 ? raw.slice(cut + 1) : raw
      const g = segInfo[segId]
      const sc = scriptInfo[sid]
      const epName = (g && g.scriptTitle) || (sc && sc.title) || '未命名集'
      if (g) return `${epName} · 第${g.idx || '?'}段 · ${g.title || '未命名'}`
      if (!segId) return `${epName} · 未分配分段`
      return `${epName} · 分段`
    }
    return ''
  }, [segInfo, scriptInfo])
  const groupBars = useMemo(() => {
    const scope = meta.scope
    if (scope !== 'script' && scope !== 'project') return []
    const out = []
    let cur = null
    shots.forEach((s, i) => {
      const k = groupKeyOf(s)
      const p = positions[i] || { left: PAD, width: pps * DEFAULT_DURATION }
      if (!cur || cur.key !== k) {
        if (cur) out.push(cur)
        cur = { key: k, left: p.left, end: p.left + p.width, count: 0, label: labelOfGroup(k, s), segId: s.segmentId || '' }
      }
      cur.end = p.left + p.width
      cur.count += 1
    })
    if (cur) out.push(cur)
    return out
  }, [shots, positions, pps, meta.scope, groupKeyOf, labelOfGroup])

  const tickStep = useMemo(() => {
    for (const st of [0.5, 1, 2, 5, 10, 30, 60, 120, 300]) if (st * pps >= 50) return st
    return 600
  }, [pps])
  const ticks = useMemo(() => {
    const out = []
    const end = Math.max(totalDur, 1)
    for (let t = 0; t <= end + tickStep * 0.5; t += tickStep) out.push(Math.round(t * 100) / 100)
    return out
  }, [totalDur, tickStep])
  const scopeText = useMemo(() => {
    const parts = []
    if (meta.projectName) parts.push(meta.projectName)
    if (meta.scope === 'segment' && (meta.segmentTitle || meta.scriptTitle)) parts.push((meta.scriptTitle ? meta.scriptTitle + ' · ' : '') + (meta.segmentTitle || '分段'))
    else if (meta.scope === 'script' && meta.scriptTitle) parts.push(meta.scriptTitle + ' · 按分段分组')
    else if (meta.scope === 'project') parts.push('项目全部镜头 · 只读汇总')
    else if (meta.title) parts.push(meta.title)
    return parts.join(' / ')
  }, [meta])
  const zoomPct = Math.max(1, Math.round((pps / BASE_PPS) * 100))
  const ctxShot = ctx ? shots.find(s => s.id === ctx.shotId) : null
  const ctxLocked = !!(ctxShot && ctxShot.tl && ctxShot.tl.locked)
  const hint = tool === 'pan'
    ? '平移模式：拖拽画面移动时间线'
    : (meta.scope === 'project'
      ? '只读汇总：按分段分组展示，进入单集 / 分段画布编辑'
      : (meta.scope === 'script' ? '框选模式；拖动卡片仅在同一分段内排序；跨段请在右侧「所属分段」调整' : '框选模式：拖拽空白区域框选镜头，Shift 追加选择'))
  const activeGuide = guide || (dragState && snapOn ? { x: dragState.guideX, label: dragState.label } : null)

  const canNewShot = useMemo(() => {
    if (!editable) return false
    if (meta.scope === 'segment') return !shots.some(s => (s.segmentId || '') === (meta.segmentId || ''))
    if (meta.scope === 'script') return (segments || []).some(g => !shots.some(s => (s.segmentId || '') === g.id))
    if (!meta.scope) return true
    return false
  }, [editable, meta.scope, meta.segmentId, shots, segments])
  const canDuplicate = editable && meta.scope !== 'segment'

  const tickLabel = (t) => tickStep < 1 ? t.toFixed(1) + 's' : (Math.round(t) + 's')
  const registerCard = useCallback((id, el) => { if (el) cardEls.current[id] = el; else delete cardEls.current[id] }, [])

  const stopAll = (e) => { e.stopPropagation() }
  const fmtTime = (t) => {
    if (!t) return ''
    try { return new Date(Number(t) * 1000).toLocaleString() } catch (e) { return '' }
  }

  return (
    <div className={'stl-root' + (loading ? ' loading' : '')} ref={rootRef} data-canvas-id={canvasId || ''}>
      <TimelineToolbar
        scopeText={scopeText}
        tool={tool} onTool={(t) => { setTool(t); setCtx(null) }}
        snapOn={snapOn} onSnapOn={(v) => { setSnapOn(v); savePrefs({ snapOn: v }) }}
        gridOn={gridOn} onGridOn={(v) => { setGridOn(v); savePrefs({ gridOn: v }) }}
        zoomPct={zoomPct} onZoomIn={() => zoomBy(1.15)} onZoomOut={() => zoomBy(1 / 1.15)}
        onResetView={resetView} onFitAll={fitAll}
        selectedCount={selectedIds.length}
        onNewShot={addShot} onImport={openImport} onDuplicate={() => duplicateShots(selectedIds)} onDelete={() => deleteShots(selectedIds)}
        onExportJson={exportJson} onSnapshot={openSnapshots}
        editable={editable} canNewShot={canNewShot} canDuplicate={canDuplicate}
        readOnlyHint="项目总览为只读汇总：请进入单集 / 分段画布编辑"
      />

      {err && !loading && (
        <div className="stl-error">
          <span>{err}</span>
          <button onClick={() => loadTimeline()}>重试</button>
        </div>
      )}

      <div className="stl-main">
        <TimelineAssetPanel
          assets={assets} templates={templates} collapsed={assetCollapsed} width={assetWidth}
          onToggle={toggleAssets} onResizeStart={onAssetResizeStart} onPreview={setPreview}
        />

        <section className="stl-center" aria-label="分镜时间线画布区域">
          {loading ? (
            <div className="stl-loading"><span className="stl-spin" /><span>正在加载分镜时间线…</span></div>
          ) : (
            <div className="stl-scroll" ref={scrollRef} onMouseDown={onScrollMouseDown}>
              <div className={'stl-canvas' + (tool === 'pan' ? ' panning' : '')} style={{ width: contentW + 'px' }}>
                <div className="stl-ruler" style={{ width: contentW + 'px' }} aria-hidden="true">
                  <div className="stl-ruler-grid" style={{ backgroundSize: pps + 'px 100%' }} />
                  {ticks.map(t => (
                    <React.Fragment key={t}>
                      <span className="stl-tick" style={{ left: PAD + t * pps }} />
                      <span className="stl-tick-lb" style={{ left: PAD + t * pps }}>{tickLabel(t)}</span>
                    </React.Fragment>
                  ))}
                  <span className="stl-ruler-unit">秒</span>
                </div>

                {groupBars.length > 0 && (
                  <div className="stl-groupbar" style={{ width: contentW + 'px' }}>
                    {groupBars.map((g, gi) => (
                      <div key={g.key + '_' + gi} className="stl-group" style={{ left: Math.max(PAD, g.left) + 'px', width: Math.max(110, g.end - g.left) + 'px' }}>
                        <span className="stl-group-t" title={g.label}>{g.label}</span>
                        <em>{g.count} 镜</em>
                        {meta.scope === 'script' && g.segId && (
                          <button className="stl-group-go" title="在自由画布中打开该分段画布"
                            onMouseDown={stopAll} onClick={(e) => { stopAll(e); cvOpen('cv_seg_' + g.segId) }}>分段画布</button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div
                  ref={trackRef}
                  className={'stl-track' + (gridOn ? ' withgrid' : '') + (marquee ? ' selecting' : '')}
                  style={{ width: contentW + 'px', height: TRACK_H + 'px' }}
                >
                  {gridOn && <div className="stl-grid" style={{ backgroundSize: pps + 'px 100%' }} />}

                  {shots.length === 0 && (
                    <div className="stl-empty">
                      <div className="stl-empty-ic"><TIcon name="film" size={34} /></div>
                      <div className="stl-empty-t">画布还没有镜头</div>
                      <div className="stl-empty-d">新建一个镜头，或批量导入分镜 JSON；也可以从左侧拖入素材到镜头卡片进行绑定。</div>
                      <div className="stl-empty-ops">
                        <button className="stl-btn primary" disabled={!editable || !canNewShot} onClick={addShot}><TIcon name="plus" />新建镜头</button>
                        <button className="stl-btn" disabled={!editable} onClick={openImport}><TIcon name="import" />导入分镜 JSON</button>
                      </div>
                    </div>
                  )}

                  {shots.map((s, i) => {
                    const pos = positions[i] || { left: PAD, width: pps * DEFAULT_DURATION }
                    const dragging = !!(dragState && dragState.id === s.id)
                    return (
                      <div key={s.id} className="stl-slot" style={{ left: pos.left + 'px', width: pos.width + 'px', height: CARD_H + 'px' }}>
                        <TimelineShotCard
                          shot={s} index={i} cellWidth={pos.width}
                          selected={selectedSet.has(s.id)} isReference={!!(s.tl && s.tl.reference)}
                          dropActive={dropId === s.id} dragging={dragging}
                          groupLabel={(meta.scope === 'script' || meta.scope === 'project') ? labelOfGroup(groupKeyOf(s), s) : ''}
                          onBodyDown={onCardMouseDown} onResizeDown={onResizeDown} onContextMenu={onCardContextMenu}
                          onDragOver={onDragOverCard} onDragLeave={onDragLeaveCard} onDrop={onDropCard}
                          onPreview={(sh) => { if (sh.previewVideo) setMediaPreview({ url: sh.previewVideo, title: sh.title || '成片预览' }) }}
                          registerRef={registerCard}
                        />
                        {i < shots.length - 1 && groupKeyOf(s) === groupKeyOf(shots[i + 1]) && (
                          <button
                            className={'stl-transition' + ((s.tl && s.tl.transition) === 'fade' ? ' fade' : '')}
                            style={{ left: pos.width + 'px' }}
                            title={`点击切换转场（当前：${(s.tl && s.tl.transition) === 'fade' ? '淡入淡出' : '硬切'}）`}
                            onMouseDown={stopAll}
                            onClick={(e) => { stopAll(e); toggleTransition(s.id) }}
                          >
                            <TIcon name={(s.tl && s.tl.transition) === 'fade' ? 'spark' : 'chevronRight'} size={11} />
                            <span>{(s.tl && s.tl.transition) === 'fade' ? '淡入淡出' : '硬切'}</span>
                          </button>
                        )}
                      </div>
                    )
                  })}

                  {activeGuide && <div className="stl-guide" style={{ left: activeGuide.x + 'px' }}><span>{activeGuide.label}</span></div>}
                  {marquee && <div className="stl-marquee" style={{ left: marquee.x + 'px', top: marquee.y + 'px', width: marquee.w + 'px', height: marquee.h + 'px' }} />}
                </div>
              </div>
            </div>
          )}

          {tool === 'pan' && !loading && <div className="stl-modechip"><TIcon name="pan" size={13} />平移模式 · 拖拽移动画布</div>}
        </section>

        <TimelinePropertyPanel
          shot={singleShot} index={singleIndex} total={shots.length} selectedCount={selectedIds.length}
          onPatch={patchShot} onRemoveRef={removeRef} onToggleLock={toggleLock}
          editable={editable} segments={segments}
        />
      </div>

      <TimelineStatusBar
        shots={shots} selectedCount={selectedIds.length} zoomPct={zoomPct}
        saving={saving} error={saveErr} hint={hint} conflict={conflict}
        onRetry={() => { setConflict(false); flushSave() }}
        onReload={reloadAfterConflict}
        onForce={forceSave}
      />

      {toast && <div className="stl-toast">{toast}</div>}

      {ctx && ctxShot && (
        <div className="stl-ctx" style={{ left: ctx.x + 'px', top: ctx.y + 'px' }} onMouseDown={stopAll} onContextMenu={e => e.preventDefault()} role="menu">
          <button role="menuitem" disabled={!editable} onClick={() => { setCtx(null); duplicateShots([ctx.shotId]) }}><TIcon name="copy" size={14} />克隆镜头</button>
          <button role="menuitem" disabled={ctxLocked || !editable} title={ctxLocked ? '已锁定：请先解锁' : ''} onClick={() => { if (ctxLocked || !editable) return; setCtx(null); deleteShots([ctx.shotId]) }}><TIcon name="trash" size={14} />删除镜头</button>
          <div className="stl-ctx-sep" />
          <button role="menuitem" disabled={!editable} onClick={() => { setCtx(null); toggleLock(ctx.shotId) }}><TIcon name={ctxLocked ? 'unlock' : 'lock'} size={14} />{ctxLocked ? '解锁镜头' : '锁定镜头'}</button>
          <button role="menuitem" disabled={!editable} onClick={() => { setCtx(null); setReference(ctx.shotId) }}><TIcon name="star" size={14} />{ctxShot.tl && ctxShot.tl.reference ? '取消参考镜头' : '设置参考镜头'}</button>
        </div>
      )}

      {mediaPreview && (
        <div className="stl-modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) setMediaPreview(null) }}>
          <div className="stl-modal stl-videomodal" onMouseDown={stopAll}>
            <div className="stl-modal-head">
              <b>{mediaPreview.title || '成片预览'}</b>
              <button className="stl-iconbtn" onClick={() => setMediaPreview(null)} aria-label="关闭"><TIcon name="close" size={15} /></button>
            </div>
            <div className="stl-videowrap">
              <video src={mediaPreview.url} controls autoPlay playsInline preload="metadata" />
            </div>
            <div className="stl-modal-foot">
              <span className="stl-videonote">只读预览：来自项目分镜的成片记录（shot_takes），不会触发重新推理。</span>
              <button className="stl-btn" onClick={() => setMediaPreview(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div className="stl-modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) setPreview(null) }}>
          <div className="stl-modal stl-preview" onMouseDown={stopAll}>
            <div className="stl-modal-head">
              <b>{preview.type === 'template' ? '提示词模板预览' : '素材预览'}</b>
              <button className="stl-iconbtn" onClick={() => setPreview(null)} aria-label="关闭"><TIcon name="close" size={15} /></button>
            </div>
            {preview.type === 'asset' ? (
              <div className="stl-prev-body">
                <div className="stl-prev-img">
                  {preview.item.url ? <img src={preview.item.url} alt="" /> : <TIcon name={assetMedia(preview.item.kind) === 'audio' ? 'audio' : 'image'} size={42} />}
                </div>
                <div className="stl-prev-info">
                  <div className="stl-prev-name">{preview.item.name || '未命名素材'}</div>
                  <div className="stl-prev-meta"><span>{preview.item.kind || '素材'}</span><span>{assetMedia(preview.item.kind) === 'image' ? '图片' : assetMedia(preview.item.kind) === 'audio' ? '音频' : '视频'}</span></div>
                  {preview.item.prompt && <p className="stl-prev-prompt">{preview.item.prompt}</p>}
                  <div className="stl-prev-tip">把素材从左侧面板拖到镜头卡片即可绑定引用</div>
                </div>
              </div>
            ) : (
              <div className="stl-prev-body col">
                <div className="stl-prev-name">{preview.item.title}</div>
                <div className="stl-prev-meta"><span>{preview.item.group || '模板'}</span></div>
                {preview.item.desc && <p className="stl-prev-prompt">{preview.item.desc}</p>}
                <pre className="stl-prev-text">{preview.item.text}</pre>
                <div className="stl-prev-tip">把模板拖到镜头卡片，会写入画面描述并记录模板标记</div>
              </div>
            )}
          </div>
        </div>
      )}

      {importOpen && (
        <div className="stl-modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) setImportOpen(false) }}>
          <div className="stl-modal stl-import" onMouseDown={stopAll}>
            <div className="stl-modal-head">
              <b>批量导入分镜 JSON</b>
              <button className="stl-iconbtn" onClick={() => setImportOpen(false)} aria-label="关闭"><TIcon name="close" size={15} /></button>
            </div>
            <div className="stl-imp-body">
              <div className="stl-imp-tip">支持 JSON 数组或 <code>{'{ "shots": [...] }'}</code>；可含字段：title、duration、description、prompt、dialogue、camera、resolution、transition、refs / boundAssets（素材对象）、locked、template。时长不设上限（默认 {DEFAULT_DURATION}s，{DURATION_HINT}）；每个分段对应 1 个分镜，多余镜头会放入「未分配分段」。</div>
              <div className="stl-imp-file">
                <label className="stl-btn small">
                  <TIcon name="folder" size={14} />选择 JSON 文件
                  <input type="file" accept=".json,application/json" style={{ display: 'none' }}
                    onChange={e => {
                      const f = e.target.files && e.target.files[0]
                      e.target.value = ''
                      if (!f) return
                      const fr = new FileReader()
                      fr.onload = () => { setImportText(String(fr.result || '')); setImportErr('') }
                      fr.readAsText(f)
                    }} />
                </label>
                <span className="stl-imp-count">{importPreview.shots.length ? `解析到 ${importPreview.shots.length} 个镜头` : '或直接粘贴 JSON 到下方'}</span>
              </div>
              <textarea className="stl-imp-ta" value={importText} onChange={e => { setImportText(e.target.value); setImportErr('') }}
                placeholder='[{"title":"雨夜街头","duration":12,"description":"林夏撑着旧伞站在路灯下"},{"title":"对视","duration":8}]' spellCheck={false} />
              <div className="stl-imp-mode">
                <label className={importMode === 'append' ? 'on' : ''}>
                  <input type="radio" name="stl-imp-mode" checked={importMode === 'append'} onChange={() => setImportMode('append')} />
                  追加到当前时间线
                </label>
                <label className={importMode === 'replace' ? 'on' : ''}>
                  <input type="radio" name="stl-imp-mode" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} />
                  替换当前编排（二次确认，删除前自动备份）
                </label>
              </div>
              {(importErr || importPreview.errors.length > 0) && (
                <div className="stl-imp-errors">
                  {importErr && <div>{importErr}</div>}
                  {importPreview.errors.slice(0, 6).map((x, i) => <div key={i}>· {x}</div>)}
                </div>
              )}
              {importPreview.shots.length > 0 && (
                <div className="stl-imp-list">
                  {importPreview.shots.slice(0, 8).map((s, i) => (
                    <span key={i} className="stl-imp-chip"><b>{String(i + 1).padStart(2, '0')}</b>{s.title} · {fmtDur(s.duration)}</span>
                  ))}
                  {importPreview.shots.length > 8 && <span className="stl-imp-chip more">… 共 {importPreview.shots.length} 个</span>}
                </div>
              )}
            </div>
            <div className="stl-modal-foot">
              <button className="stl-btn" onClick={() => setImportOpen(false)}>取消</button>
              <button className="stl-btn primary" disabled={!importPreview.shots.length} onClick={doImport}>
                <TIcon name="import" size={14} />{importMode === 'replace' ? '替换并导入' : '导入'} {importPreview.shots.length || ''} 个镜头
              </button>
            </div>
          </div>
        </div>
      )}

      {snapOpen && (
        <div className="stl-modal-mask" onMouseDown={e => { if (e.target === e.currentTarget) setSnapOpen(false) }}>
          <div className="stl-modal stl-snaps" onMouseDown={stopAll}>
            <div className="stl-modal-head">
              <b>画布快照</b>
              <button className="stl-iconbtn" onClick={() => setSnapOpen(false)} aria-label="关闭"><TIcon name="close" size={15} /></button>
            </div>
            <div className="stl-snap-body">
              {!snaps.length ? <div className="stl-snap-empty">还没有时间线快照，点击下方「保存当前快照」记录当前时间线状态（与自由画布快照分开保存，互不挤占）。</div> : snaps.map(sn => (
                <div key={sn.id} className="stl-snap-row">
                  <div className="stl-snap-ic"><TIcon name="snapshot" size={17} /></div>
                  <div className="stl-snap-main">
                    <div className="stl-snap-t" title={sn.title}>{sn.title || '快照'}</div>
                    <div className="stl-snap-s">
                      {`${sn.shots_count || 0} 个镜头`}
                      {sn.created_at ? ' · ' + fmtTime(sn.created_at) : ''}
                    </div>
                  </div>
                  <div className="stl-snap-ops">
                    <button className="stl-btn small primary" disabled={!editable} onClick={() => restoreSnap(sn)}>恢复</button>
                    {offline && (
                      <button className="stl-btn small danger" onClick={() => {
                        const next = readLocalSnapshots().filter(x => x.id !== sn.id)
                        writeLocalSnapshots(next); setSnaps(next)
                      }}>删除</button>
                    )}
                  </div>
                </div>
              ))}
              {!offline && trash.length > 0 && (
                <>
                  <div className="stl-snap-sec"><TIcon name="trash" size={13} />删除备份（可恢复被删镜头及其成片记录）</div>
                  {trash.map(sn => (
                    <div key={sn.id} className="stl-snap-row trash">
                      <div className="stl-snap-ic"><TIcon name="retry" size={17} /></div>
                      <div className="stl-snap-main">
                        <div className="stl-snap-t" title={sn.title}>{sn.title || '删除备份'}</div>
                        <div className="stl-snap-s">{`${sn.shots_count || 0} 个镜头 · 含成片记录`}{sn.created_at ? ' · ' + fmtTime(sn.created_at) : ''}</div>
                      </div>
                      <div className="stl-snap-ops">
                        <button className="stl-btn small primary" disabled={!editable} onClick={() => restoreTrash(sn)}>恢复</button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
            <div className="stl-modal-foot">
              <button className="stl-btn" onClick={doSnapshot}><TIcon name="snapshot" size={14} />保存当前快照</button>
              <button className="stl-btn" onClick={() => setSnapOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
