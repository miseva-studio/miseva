import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { get, post, req } from '../../api.js'
import { uiConfirm } from '../../ui.js'
import TIcon from './timelineIcons.jsx'
import TimelineToolbar from './TimelineToolbar.jsx'
import TimelineAssetPanel from './TimelineAssetPanel.jsx'
import TimelineShotCard from './TimelineShotCard.jsx'
import TimelinePropertyPanel from './TimelinePropertyPanel.jsx'
import TimelineStatusBar from './TimelineStatusBar.jsx'
import {
  BASE_PPS, MIN_PPS, MAX_PPS, DURATION_MIN, DURATION_MAX,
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
 */
export default function StoryboardTimeline({
  canvasId = '', projectId = '', canvasTitle = '', initialCanvas = null,
  onSelectShot, onShotsChange, onDurationChange, onAssetDrop, onChange, onExport, onSnapshot, onSaved,
}) {
  const offline = !canvasId || !!initialCanvas
  const prefs = useMemo(() => loadPrefs(), [])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [meta, setMeta] = useState({ title: canvasTitle || '', projectId: projectId || '', scope: '', scriptId: '', segmentId: '', scriptTitle: '', segmentTitle: '' })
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
  const [ctx, setCtx] = useState(null)                // 右键菜单 {x,y,shotId}
  const [preview, setPreview] = useState(null)        // 素材/模板预览 {type, item}
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importErr, setImportErr] = useState('')
  const [snapOpen, setSnapOpen] = useState(false)
  const [snaps, setSnaps] = useState([])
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
  const ppsRef = useRef(pps)
  const snapRef = useRef(snapOn)
  const savingRef = useRef('saved')
  const cbRef = useRef({})
  const seqRef = useRef(0)
  const timerRef = useRef(null)
  const interactionRef = useRef(false)
  const dragRef = useRef(null)
  const clipRef = useRef([])
  const toastTimer = useRef(null)
  const aliveRef = useRef(true)

  useEffect(() => { shotsRef.current = shots }, [shots])
  useEffect(() => { selectedRef.current = selectedIds }, [selectedIds])
  useEffect(() => { metaRef.current = meta }, [meta])
  useEffect(() => { ppsRef.current = pps }, [pps])
  useEffect(() => { snapRef.current = snapOn }, [snapOn])
  useEffect(() => { savingRef.current = saving }, [saving])
  cbRef.current = { onSelectShot, onShotsChange, onDurationChange, onAssetDrop, onChange, onExport, onSnapshot, onSaved }

  const flash = useCallback((msg) => {
    setToast(String(msg || ''))
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2400)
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

  useEffect(() => {
    aliveRef.current = true
    if (offline) {
      const src = initialCanvas && initialCanvas.data && Array.isArray(initialCanvas.data.shots) ? initialCanvas.data : (initialCanvas || {})
      applyPayload({
        title: canvasTitle || src.title || '', projectId: projectId || (src.canvas && src.canvas.projectId) || '',
        scope: src.scope || (src.canvas && src.canvas.scope) || '', shots: src.shots || [],
        assets: src.assets || { characters: [], scenes: [], props: [] },
        promptTemplates: src.promptTemplates || [], resolutions: src.resolutions || RESOLUTION_PRESETS,
        limits: src.limits || { durationMin: DURATION_MIN, durationMax: DURATION_MAX },
      })
      setLoading(false)
    } else {
      loadTimeline()
    }
    return () => { aliveRef.current = false; clearTimeout(timerRef.current); clearTimeout(toastTimer.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId])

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
        if (interactionRef.current || editing || savingRef.current !== 'saved' || ctx || importOpen || snapOpen || preview) return
        loadTimeline({ silent: true, keepSelection: true })
      }, 900)
    }
    window.addEventListener('aistudio:state', refresh)
    window.addEventListener('aistudio:assets', refresh)
    return () => { window.removeEventListener('aistudio:state', refresh); window.removeEventListener('aistudio:assets', refresh); if (t) clearTimeout(t) }
  }, [offline, loadTimeline, ctx, importOpen, snapOpen, preview])

  /* ---------------- 保存（PUT 整体同步） ---------------- */
  const toPayload = (list) => list.map(s => ({
    ...(s._new ? {} : { id: s.id }),
    title: s.title || '', duration: Number(s.duration) || 3,
    description: s.description || '', camera: s.camera || '', scene: s.scene || '',
    shotSize: s.shotSize || '', dialogue: s.dialogue || '', prompt: s.prompt || '',
    scriptId: s.scriptId || metaRef.current.scriptId || '',
    segmentId: s.segmentId || metaRef.current.segmentId || '',
    refs: (s.refs || []).map(r => (typeof r === 'string' ? r : r.assetId)).filter(Boolean),
    tl: {
      resolution: (s.tl && s.tl.resolution) || '16:9',
      transition: (s.tl && s.tl.transition) || 'cut',
      locked: !!(s.tl && s.tl.locked),
      reference: !!(s.tl && s.tl.reference),
      template: (s.tl && s.tl.template) || '',
    },
  }))

  const doSave = useCallback(async (list, seq) => {
    if (offline) { setSaving('saved'); savingRef.current = 'saved'; return list }
    try {
      const d = await req('/api/canvases/' + encodeURIComponent(canvasId) + '/timeline', {
        method: 'PUT',
        body: JSON.stringify({ project_id: metaRef.current.projectId || projectId || '', shots: toPayload(list) }),
      })
      const serverShots = normalizeShots(d.shots)
      if (seq === seqRef.current) {
        const idsChanged = serverShots.length !== list.length || serverShots.some((s, i) => s.id !== list[i].id)
        shotsRef.current = serverShots
        setShots(serverShots)
        if (d.assets) setAssets({ characters: d.assets.characters || [], scenes: d.assets.scenes || [], props: d.assets.props || [] })
        const valid = selectedRef.current.filter(id => serverShots.some(s => s.id === id))
        if (valid.length !== selectedRef.current.length) emitSelect(valid, serverShots)
        setSaving('saved'); savingRef.current = 'saved'; setSaveErr('')
        if (idsChanged) notifyChange(serverShots)
        try { cbRef.current.onSaved && cbRef.current.onSaved(serverShots) } catch (e) {}
      }
      return serverShots
    } catch (e) {
      if (seq === seqRef.current) {
        setSaving('error'); savingRef.current = 'error'
        setSaveErr((e && e.message) || '保存失败')
      }
      return null
    }
  }, [canvasId, projectId, offline, emitSelect, notifyChange])

  const commit = useCallback((nextList, opts = {}) => {
    shotsRef.current = nextList
    setShots(nextList)
    seqRef.current += 1
    const seq = seqRef.current
    if (!opts.quiet) notifyChange(nextList)
    if (offline) { setSaving('saved'); savingRef.current = 'saved'; return Promise.resolve(nextList) }
    setSaving('saving'); savingRef.current = 'saving'; setSaveErr('')
    clearTimeout(timerRef.current)
    if (opts.immediate) return doSave(nextList, seq)
    timerRef.current = setTimeout(() => { doSave(shotsRef.current, seq) }, 480)
    return Promise.resolve(null)
  }, [offline, notifyChange, doSave])

  /* ---------------- 镜头编辑操作 ---------------- */
  const patchShot = useCallback((id, patch, opts = {}) => {
    const list = shotsRef.current.map(s => {
      if (s.id !== id) return s
      const next = { ...s, ...patch }
      if (patch.tl) next.tl = { ...s.tl, ...patch.tl }
      return next
    })
    commit(list)
    if (patch.duration !== undefined) {
      try { cbRef.current.onDurationChange && cbRef.current.onDurationChange(id, patch.duration) } catch (e) {}
    }
  }, [commit])

  const addShot = useCallback(async () => {
    const base = shotsRef.current
    const ns = normalizeShot({
      title: `镜头 ${base.length + 1}`, duration: 3, status: 'pending',
      tl: { resolution: '16:9', transition: 'cut', locked: false, reference: false, template: '' }, refs: [],
    }, base.length)
    ns._new = true
    const next = [...base, ns]
    const res = await commit(next, { immediate: true })
    const fl = res || shotsRef.current
    const created = fl[fl.length - 1]
    if (created) emitSelect([created.id], fl)
    flash('已新建镜头（默认 3s，可拖拽边缘调整 1.5～5s）')
    requestAnimationFrame(() => {
      const el = scrollRef.current
      if (!el) return
      const total = fl.reduce((a, s) => a + (Number(s.duration) || 0), 0)
      el.scrollTo({ left: Math.max(0, PAD + total * ppsRef.current - el.clientWidth + 80), behavior: 'smooth' })
    })
  }, [commit, emitSelect, flash])

  const duplicateShots = useCallback(async (ids) => {
    const target = ids && ids.length ? ids : selectedRef.current
    const base = shotsRef.current
    const src = base.filter(s => target.includes(s.id))
    if (!src.length) { flash('请先选择要复制的镜头'); return }
    const clones = src.map(s => {
      const c = normalizeShot({
        ...s, id: undefined, status: 'pending',
        title: ((s.title || '镜头') + ' · 副本').slice(0, 120),
        tl: { ...s.tl, locked: false, reference: false },
      }, 0)
      c._new = true
      return c
    })
    const lastPos = Math.max(...src.map(s => base.findIndex(x => x.id === s.id)))
    const startPos = lastPos + 1
    const next = [...base.slice(0, startPos), ...clones, ...base.slice(startPos)]
    const res = await commit(next, { immediate: true })
    const fl = res || shotsRef.current
    const newIds = fl.slice(startPos, startPos + clones.length).map(s => s.id)
    emitSelect(newIds, fl)
    flash(`已复制 ${clones.length} 个镜头`)
  }, [commit, emitSelect, flash])

  const deleteShots = useCallback(async (ids) => {
    const target = ids && ids.length ? ids : selectedRef.current
    if (!target.length) { flash('请先选择要删除的镜头'); return }
    const picked = shotsRef.current.filter(s => target.includes(s.id))
    const unlocked = picked.filter(s => !(s.tl && s.tl.locked))
    const skipped = picked.length - unlocked.length
    if (!unlocked.length) { flash('选中的镜头均已锁定：右键镜头解锁后再删除'); return }
    const ok = await uiConfirm(`删除已选中的 ${unlocked.length} 个镜头？\n删除会同步到项目分镜与画布节点，不可撤销。`, '删除镜头')
    if (!ok) return
    const del = new Set(unlocked.map(s => s.id))
    const next = shotsRef.current.filter(s => !del.has(s.id))
    const res = await commit(next, { immediate: true })
    const fl = res || shotsRef.current
    emitSelect(selectedRef.current.filter(id => !del.has(id) && fl.some(s => s.id === id)), fl)
    flash(`已删除 ${unlocked.length} 个镜头${skipped ? `（跳过 ${skipped} 个锁定镜头）` : ''}`)
  }, [commit, emitSelect, flash])

  const reorderShot = useCallback((fromId, targetIndex) => {
    const base = shotsRef.current
    const from = base.findIndex(s => s.id === fromId)
    if (from < 0) return
    const item = base[from]
    if (item.tl && item.tl.locked) { flash('镜头已锁定：右键解锁后可调整顺序'); return }
    const rest = base.filter((_, i) => i !== from)
    const idx = Math.max(0, Math.min(rest.length, targetIndex))
    const next = [...rest.slice(0, idx), item, ...rest.slice(idx)]
    if (next.every((s, i) => s.id === base[i].id)) return
    commit(next)
    try { cbRef.current.onShotsChange && cbRef.current.onShotsChange(next) } catch (e) {}
  }, [commit, flash])

  const toggleLock = useCallback((id) => {
    const s = shotsRef.current.find(x => x.id === id)
    if (!s) return
    const locked = !(s.tl && s.tl.locked)
    patchShot(id, { tl: { ...s.tl, locked } })
    flash(locked ? '已锁定镜头：禁止拖拽排序与修改时长' : '已解锁镜头')
  }, [patchShot, flash])

  const setReference = useCallback((id) => {
    const base = shotsRef.current
    const cur = base.find(s => s.id === id)
    if (!cur) return
    const nextRef = !(cur.tl && cur.tl.reference)
    const next = base.map(s => ({ ...s, tl: { ...s.tl, reference: s.id === id ? nextRef : false } }))
    commit(next)
    flash(nextRef ? `已设为参考镜头：${cur.title || '未命名镜头'}` : '已取消参考镜头')
  }, [commit, flash])

  const toggleTransition = useCallback((id) => {
    const s = shotsRef.current.find(x => x.id === id)
    if (!s) return
    const nextTr = (s.tl && s.tl.transition) === 'fade' ? 'cut' : 'fade'
    patchShot(id, { tl: { ...s.tl, transition: nextTr } })
    flash('转场已切换为：' + (nextTr === 'fade' ? '淡入淡出' : '硬切'))
  }, [patchShot, flash])

  /* ---------------- 素材绑定 ---------------- */
  const addRef = useCallback((shotId, asset) => {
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
    const shot = shotsRef.current.find(s => s.id === shotId)
    if (!shot) return
    patchShot(shotId, { refs: (shot.refs || []).filter(r => r.assetId !== assetId) })
    flash('已移除素材绑定')
  }, [patchShot, flash])

  const applyTemplate = useCallback((shotId, tpl) => {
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

  /* ---------------- 卡片：选中 / 拖拽排序 / 边缘改时长 ---------------- */
  const onCardMouseDown = useCallback((e, shot) => {
    if (e.button !== 0) return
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
    if (shot.tl && shot.tl.locked) { flash('镜头已锁定：右键解锁后可拖拽调整顺序'); return }
    const startX = e.clientX
    const startId = shot.id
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
        const rest = base.filter(s => s.id !== startId)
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
        } else guideX = PAD
      }
      const st = { id: startId, targetIndex, guideX, label: `插入到第 ${targetIndex + 1} 位` }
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
  }, [emitSelect, flash, reorderShot])

  const onResizeDown = useCallback((e, shot, side) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    setCtx(null)
    if (shot.tl && shot.tl.locked) { flash('镜头已锁定：右键解锁后才能修改时长'); return }
    emitSelect([shot.id])
    const startX = e.clientX
    const startDur = Number(shot.duration) || 3
    const baseList = shotsRef.current
    const idx = baseList.findIndex(s => s.id === shot.id)
    let startPx = 0
    for (let i = 0; i < idx; i++) startPx += (Number(baseList[i].duration) || 3)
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
    if (t.closest && t.closest('.stl-card, .stl-transition, button, input, textarea, select, a')) return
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
    flash('已重置视图')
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
    setImportText(''); setImportErr(''); setImportOpen(true); setCtx(null)
  }, [])

  const importPreview = useMemo(() => {
    if (!importText.trim()) return { shots: [], errors: [] }
    return parseImportShots(importText)
  }, [importText])

  const doImport = useCallback(async () => {
    const res = parseImportShots(importText)
    if (!res.shots.length) { setImportErr(res.errors.join('；') || '没有可导入的镜头'); return }
    const base = shotsRef.current
    const startPos = base.length
    const next = [...base, ...res.shots.map(s => ({ ...s, _new: true }))]
    const saved = await commit(next, { immediate: true })
    const fl = saved || shotsRef.current
    const newIds = fl.slice(startPos).map(s => s.id)
    setImportOpen(false); setImportText(''); setImportErr('')
    emitSelect(newIds, fl)
    flash(`已导入 ${res.shots.length} 个镜头${res.errors.length ? `（${res.errors.length} 条提示）` : ''}`)
  }, [importText, commit, emitSelect, flash])

  /* ---------------- 快照 ---------------- */
  const loadSnaps = useCallback(async () => {
    if (offline) { setSnaps(readLocalSnapshots()); return }
    try {
      const l = await get('/api/canvases/' + encodeURIComponent(canvasId) + '/snapshots')
      setSnaps(Array.isArray(l) ? l : [])
    } catch (e) { setSnaps([]) }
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
      flash('已保存画布快照')
      try { cbRef.current.onSnapshot && cbRef.current.onSnapshot(payload) } catch (e) {}
    } catch (e) {
      flash('保存快照失败：' + ((e && e.message) || e))
    }
  }, [offline, canvasId, serialized, loadSnaps, flash])

  const openSnapshots = useCallback(async () => {
    setCtx(null)
    await loadSnaps()
    setSnapOpen(true)
  }, [loadSnaps])

  const restoreSnap = useCallback(async (sn) => {
    let timeline = null
    if (offline) timeline = sn && sn.timeline
    else {
      try {
        const d = await get('/api/canvas-snapshots/' + encodeURIComponent(sn.id))
        timeline = d && d.timeline
      } catch (e) {}
    }
    if (!timeline || !Array.isArray(timeline.shots)) { flash('该快照不含时间线数据'); return }
    const ok = await uiConfirm(`恢复到快照「${sn.title || ''}」？\n会按快照内容同步当前画布镜头（新增 / 删除 / 排序 / 时长 / 素材绑定）。`, '恢复快照')
    if (!ok) return
    const next = normalizeShots(timeline.shots)
    const saved = await commit(next, { immediate: true })
    const fl = saved || shotsRef.current
    emitSelect([], fl)
    const vPps = Number(timeline.view && timeline.view.pps)
    if (vPps >= MIN_PPS && vPps <= MAX_PPS) { ppsRef.current = vPps; setPps(vPps) }
    setSnapOpen(false)
    flash('已恢复快照')
  }, [offline, commit, emitSelect, flash])

  /* ---------------- 键盘快捷键 ---------------- */
  useEffect(() => {
    const onKey = (ev) => {
      const ae = ev.target
      const editing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
      const mod = ev.ctrlKey || ev.metaKey
      const k = (ev.key || '').toLowerCase()
      if (k === 'escape') {
        if (ctx) { setCtx(null); return }
        if (importOpen) { setImportOpen(false); return }
        if (snapOpen) { setSnapOpen(false); return }
        if (preview) { setPreview(null); return }
        if (selectedRef.current.length) emitSelect([])
        return
      }
      if (editing) return
      if (mod && k === 'd') { ev.preventDefault(); duplicateShots(selectedRef.current); return }
      if (mod && k === 'c') {
        const pick = shotsRef.current.filter(s => selectedRef.current.includes(s.id))
        if (pick.length) { clipRef.current = pick.map(s => ({ ...s })); flash(`已复制 ${pick.length} 个镜头内容（Ctrl+V 粘贴）`) }
        return
      }
      if (mod && k === 'v') {
        if (!clipRef.current.length) return
        ev.preventDefault()
        const base = shotsRef.current
        const lastPos = Math.max(...clipRef.current.map(c => { const i = base.findIndex(s => s.id === c.id); return i < 0 ? -1 : i }))
        const startPos = Math.max(0, lastPos + 1)
        const clones = clipRef.current.map(c => {
          const n = normalizeShot({ ...c, id: undefined, status: 'pending', tl: { ...c.tl, locked: false, reference: false } }, 0)
          n._new = true
          n.title = ((c.title || '镜头') + ' · 副本').slice(0, 120)
          return n
        })
        const next = [...base.slice(0, startPos), ...clones, ...base.slice(startPos)]
        commit(next, { immediate: true }).then(res => {
          const fl = res || shotsRef.current
          const ids = fl.slice(startPos, startPos + clones.length).map(s => s.id)
          emitSelect(ids, fl)
          flash(`已粘贴 ${clones.length} 个镜头`)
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
  }, [ctx, importOpen, snapOpen, preview, emitSelect, duplicateShots, deleteShots, commit, flash])

  /* ---------------- 渲染数据 ---------------- */
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const singleShot = selectedIds.length === 1 ? (shots.find(s => s.id === selectedIds[0]) || null) : null
  const singleIndex = singleShot ? shots.findIndex(s => s.id === singleShot.id) : -1
  const totalDur = useMemo(() => shots.reduce((a, s) => a + (Number(s.duration) || 0), 0), [shots])
  const contentW = Math.max(660, PAD * 2 + totalDur * pps)
  const positions = useMemo(() => {
    let acc = 0
    return shots.map(s => {
      const d = Number(s.duration) || 3
      const obj = { left: PAD + acc * pps, width: d * pps, start: acc, end: acc + d }
      acc += d
      return obj
    })
  }, [shots, pps])
  const tickStep = useMemo(() => {
    for (const st of [0.5, 1, 2, 5, 10, 30, 60]) if (st * pps >= 50) return st
    return 120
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
    else if (meta.scope === 'script' && meta.scriptTitle) parts.push(meta.scriptTitle)
    else if (meta.scope === 'project') parts.push('项目全部镜头')
    else if (meta.title) parts.push(meta.title)
    return parts.join(' / ')
  }, [meta])
  const zoomPct = Math.max(1, Math.round((pps / BASE_PPS) * 100))
  const ctxShot = ctx ? shots.find(s => s.id === ctx.shotId) : null
  const ctxLocked = !!(ctxShot && ctxShot.tl && ctxShot.tl.locked)
  const hint = tool === 'pan' ? '平移模式：拖拽移动时间线' : '框选模式：拖拽空白区域框选镜头，Shift 追加选择'
  const activeGuide = guide || (dragState && snapOn ? { x: dragState.guideX, label: dragState.label } : null)

  const tickLabel = (t) => tickStep < 1 ? t.toFixed(1) + 's' : (Math.round(t) + 's')
  const registerCard = useCallback((id, el) => { if (el) cardEls.current[id] = el; else delete cardEls.current[id] }, [])

  const stopAll = (e) => { e.stopPropagation() }

  return (
    <div className={'stl-root' + (loading ? ' loading' : '')} ref={rootRef} data-canvas-id={canvasId || ''}>
      <TimelineToolbar
        scopeText={scopeText}
        tool={tool} onTool={(t) => { setTool(t); setCtx(null) }}
        snapOn={snapOn} onSnapOn={(v) => { setSnapOn(v); savePrefs({ snapOn: v }) }}
        gridOn={gridOn} onGridOn={(v) => { setGridOn(v); savePrefs({ gridOn: v }) }}
        zoomPct={zoomPct} onZoomIn={() => zoomBy(1.15)} onZoomOut={() => zoomBy(1 / 1.15)} onResetView={resetView}
        selectedCount={selectedIds.length}
        onNewShot={addShot} onImport={openImport} onDuplicate={() => duplicateShots(selectedIds)} onDelete={() => deleteShots(selectedIds)}
        onExportJson={exportJson} onSnapshot={openSnapshots}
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
                        <button className="stl-btn primary" onClick={addShot}><TIcon name="plus" />新建镜头</button>
                        <button className="stl-btn" onClick={openImport}><TIcon name="import" />导入分镜 JSON</button>
                      </div>
                    </div>
                  )}

                  {shots.map((s, i) => {
                    const pos = positions[i] || { left: PAD, width: pps * 3 }
                    const dragging = !!(dragState && dragState.id === s.id)
                    return (
                      <div key={s.id} className="stl-slot" style={{ left: pos.left + 'px', width: pos.width + 'px', height: CARD_H + 'px' }}>
                        <TimelineShotCard
                          shot={s} index={i} cellWidth={pos.width}
                          selected={selectedSet.has(s.id)} isReference={!!(s.tl && s.tl.reference)}
                          dropActive={dropId === s.id} dragging={dragging}
                          onBodyDown={onCardMouseDown} onResizeDown={onResizeDown} onContextMenu={onCardContextMenu}
                          onDragOver={onDragOverCard} onDragLeave={onDragLeaveCard} onDrop={onDropCard}
                          registerRef={registerCard}
                        />
                        {i < shots.length - 1 && (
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
        />
      </div>

      <TimelineStatusBar
        shots={shots} selectedCount={selectedIds.length} zoomPct={zoomPct}
        saving={saving} error={saveErr} hint={hint}
      />

      {toast && <div className="stl-toast">{toast}</div>}

      {ctx && ctxShot && (
        <div className="stl-ctx" style={{ left: ctx.x + 'px', top: ctx.y + 'px' }} onMouseDown={stopAll} onContextMenu={e => e.preventDefault()} role="menu">
          <button role="menuitem" onClick={() => { setCtx(null); duplicateShots([ctx.shotId]) }}><TIcon name="copy" size={14} />克隆镜头</button>
          <button role="menuitem" disabled={ctxLocked} title={ctxLocked ? '已锁定：请先解锁' : ''} onClick={() => { if (ctxLocked) return; setCtx(null); deleteShots([ctx.shotId]) }}><TIcon name="trash" size={14} />删除镜头</button>
          <div className="stl-ctx-sep" />
          <button role="menuitem" onClick={() => { setCtx(null); toggleLock(ctx.shotId) }}><TIcon name={ctxLocked ? 'unlock' : 'lock'} size={14} />{ctxLocked ? '解锁镜头' : '锁定镜头'}</button>
          <button role="menuitem" onClick={() => { setCtx(null); setReference(ctx.shotId) }}><TIcon name="star" size={14} />{ctxShot.tl && ctxShot.tl.reference ? '取消参考镜头' : '设置参考镜头'}</button>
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
              <div className="stl-imp-tip">支持 JSON 数组或 <code>{'{ "shots": [...] }'}</code>；可含字段：title、duration、description、camera、resolution、transition、refs（素材 id）、locked、template。时长自动限制在 {DURATION_MIN}～{DURATION_MAX}s。</div>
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
                placeholder='[{"title":"雨夜街头","duration":3.5,"description":"林夏撑着旧伞站在路灯下"},{"title":"对视","duration":2}]' spellCheck={false} />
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
                <TIcon name="import" size={14} />导入 {importPreview.shots.length || ''} 个镜头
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
              {!snaps.length ? <div className="stl-snap-empty">还没有快照，点击工具栏「画布快照」保存当前时间线状态。</div> : snaps.map(sn => (
                <div key={sn.id} className="stl-snap-row">
                  <div className="stl-snap-ic"><TIcon name="snapshot" size={17} /></div>
                  <div className="stl-snap-main">
                    <div className="stl-snap-t" title={sn.title}>{sn.title || '快照'}</div>
                    <div className="stl-snap-s">
                      {sn.kind === 'timeline' || sn.shots_count ? `${sn.shots_count || 0} 个镜头` : `${sn.nodes_count || 0} 个节点`}
                      {sn.created_at ? ' · ' + new Date(Number(sn.created_at) * 1000).toLocaleString() : ''}
                    </div>
                  </div>
                  <div className="stl-snap-ops">
                    {(sn.kind === 'timeline' || sn.shots_count || offline) && (
                      <button className="stl-btn small primary" onClick={() => restoreSnap(sn)}>恢复</button>
                    )}
                    {offline && (
                      <button className="stl-btn small danger" onClick={() => {
                        const next = readLocalSnapshots().filter(x => x.id !== sn.id)
                        writeLocalSnapshots(next); setSnaps(next)
                      }}>删除</button>
                    )}
                  </div>
                </div>
              ))}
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
