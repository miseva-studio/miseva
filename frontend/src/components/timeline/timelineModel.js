/* 分镜时间线画布 · 数据模型与纯函数（状态、约束、序列化、导入导出） */

/* 时长不设业务区间：仅技术保护（0.1s ~ 1h），新建默认 10s，常用 10–15s */
export const DURATION_MIN = 0.1
export const DURATION_MAX = 3600
export const DEFAULT_DURATION = 10
export const DURATION_HINT = '常用 10–15s'
export const BASE_PPS = 96          // 100% 缩放时每秒像素
export const MIN_PPS = 4            // 足够低，让 30～120s 时间线也能一屏看全
export const MAX_PPS = 264
export const SNAP_STEP = 0.1

export const RESOLUTION_PRESETS = [
  { id: '16:9', label: '16:9 · 1920×1080', width: 1920, height: 1080 },
  { id: '9:16', label: '9:16 · 1080×1920', width: 1080, height: 1920 },
  { id: '1:1', label: '1:1 · 1080×1080', width: 1080, height: 1080 },
  { id: '4:3', label: '4:3 · 1440×1080', width: 1440, height: 1080 },
  { id: '21:9', label: '21:9 · 2560×1080', width: 2560, height: 1080 },
]
export const RESOLUTION_IDS = RESOLUTION_PRESETS.map(r => r.id)

export const TRANSITIONS = [
  { id: 'cut', label: '硬切' },
  { id: 'fade', label: '淡入淡出' },
]
export const TRANSITION_IDS = TRANSITIONS.map(t => t.id)

export const STATUS_META = {
  pending: { label: '待生成', cls: 'pending' },
  generating: { label: '生成中', cls: 'running' },
  success: { label: '成功', cls: 'ok' },
  failed: { label: '失败', cls: 'bad' },
}

export const PREFS_KEY = 'miseva_storyboard_timeline_prefs_v1'
export const SNAPSHOT_LOCAL_KEY = 'miseva_storyboard_timeline_snapshots_v1'

let _seq = 0
export const localId = (prefix = 'local') => `${prefix}_${Date.now().toString(36)}_${(++_seq).toString(36)}`

/** 时长规范化：不做业务上下限截断（只保证正数、0.1s 步进、不超过 1 小时技术保护） */
export function clampDuration(v) {
  let n = Number(v)
  if (!isFinite(n) || n <= 0) n = DEFAULT_DURATION
  n = Math.round(n * 10) / 10
  if (n < DURATION_MIN) n = DURATION_MIN
  if (n > DURATION_MAX) n = DURATION_MAX
  return Math.round(n * 10) / 10
}

export function numDuration(v, dflt = DEFAULT_DURATION) {
  if (typeof v === 'number' && isFinite(v)) return v
  const s = String(v == null ? '' : v).trim().toLowerCase().replace(/秒|s/g, '').trim()
  const n = parseFloat(s)
  return isFinite(n) ? n : dflt
}

/** 时长显示：3.0s / 3.6s */
export function fmtDur(v) {
  const n = Math.round((Number(v) || 0) * 10) / 10
  return n.toFixed(1) + 's'
}

/** 总时长：mm:ss.d */
export function fmtTotal(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const m = Math.floor(s / 60)
  const r = s - m * 60
  const rs = r < 10 ? '0' + r.toFixed(1) : r.toFixed(1)
  return `${m < 10 ? '0' + m : m}:${rs}`
}

export function normStatus(raw) {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'done' || s === 'success' || s === 'succeeded') return 'success'
  if (s === 'generating' || s === 'running' || s === 'queued' || s === 'pending_gen') return 'generating'
  if (s === 'failed' || s === 'error') return 'failed'
  return 'pending'
}

export function normResolution(v) {
  return RESOLUTION_IDS.includes(v) ? v : '16:9'
}

export function normTransition(v) {
  return TRANSITION_IDS.includes(v) ? v : 'cut'
}

/** 统一分镜对象（后端返回 / 初始 JSON / 本地新建 均走这里） */
export function normalizeShot(raw, index = 0) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const refsIn = Array.isArray(r.refs) ? r.refs : (Array.isArray(r.boundAssets) ? r.boundAssets : [])
  const refs = []
  const seen = new Set()
  for (const x of refsIn) {
    const assetId = typeof x === 'string' ? x : String((x && (x.assetId || x.id)) || '')
    if (!assetId || seen.has(assetId)) continue
    seen.add(assetId)
    const o = typeof x === 'object' && x ? x : {}
    refs.push({
      assetId,
      name: o.name || assetId,
      kind: o.kind || '',
      url: o.url || '',
      media: o.media || 'image',
    })
  }
  const tl = r.tl && typeof r.tl === 'object' ? r.tl : {}
  const durRaw = numDuration(r.duration, DEFAULT_DURATION)
  return {
    id: r.id ? String(r.id) : localId('new'),
    _new: !r.id,
    idx: Number(r.idx) || (index + 1),
    title: String(r.title || '').slice(0, 120),
    duration: durRaw > 0 ? clampDuration(durRaw) : DEFAULT_DURATION,
    status: normStatus(r.status),
    statusRaw: r.statusRaw || '',
    description: String(r.description || ''),
    camera: String(r.camera || ''),
    scene: String(r.scene || ''),
    shotSize: String(r.shotSize || r.shot_size || ''),
    dialogue: String(r.dialogue || ''),
    prompt: String(r.prompt || ''),
    scriptId: String(r.scriptId || r.script_id || ''),
    segmentId: String(r.segmentId || r.segment_id || ''),
    thumb: String(r.thumb || r.thumbnail || ''),
    previewVideo: String(r.previewVideo || ''),
    takeCount: Number(r.takeCount) || 0,
    assetId: String(r.assetId || ''),
    refs,
    tl: {
      resolution: normResolution(tl.resolution || r.resolution),
      transition: normTransition(tl.transition || r.transition),
      locked: !!(tl.locked || r.locked),
      reference: !!(tl.reference || r.reference),
      template: String(tl.template || r.template || '').slice(0, 80),
    },
  }
}

export function normalizeShots(list) {
  return (Array.isArray(list) ? list : []).map((s, i) => normalizeShot(s, i))
}

/** 把分镜列表序列化为对外画布 JSON（导出 / 事件回调统一格式） */
export function serializeCanvas({ canvasId, title, projectId, scope, scriptId, segmentId, shots, view }) {
  const list = Array.isArray(shots) ? shots : []
  const totalDuration = Math.round(list.reduce((a, s) => a + (Number(s.duration) || 0), 0) * 10) / 10
  return {
    schema: 'miseva.storyboard-timeline/v1',
    exportedAt: new Date().toISOString(),
    canvas: {
      id: canvasId || '',
      title: title || '',
      projectId: projectId || '',
      scope: scope || '',
      scriptId: scriptId || '',
      segmentId: segmentId || '',
    },
    durationUnit: 'second',
    totalDuration,
    view: view || {},
    shots: list.map((s, i) => ({
      order: i + 1,
      index: i + 1,
      id: s.id,
      title: s.title || '',
      duration: s.duration,
      status: s.status,
      statusRaw: s.statusRaw || '',
      resolution: s.tl.resolution,
      description: s.description || '',
      camera: s.camera || '',
      scene: s.scene || '',
      shotSize: s.shotSize || '',
      dialogue: s.dialogue || '',
      prompt: s.prompt || '',
      segmentId: s.segmentId || '',
      thumbnail: s.thumb || '',
      transition: s.tl.transition,
      locked: !!s.tl.locked,
      reference: !!s.tl.reference,
      template: s.tl.template || '',
      boundAssets: (s.refs || []).map(r => ({
        assetId: r.assetId, name: r.name, kind: r.kind, url: r.url, media: r.media,
      })),
    })),
  }
}

/** 解析批量导入的分镜 JSON：支持数组、{shots:[]}、{data:{shots:[]}}；时长不设上限（默认 10s，常用 10–15s）；保留素材对象 */
export function parseImportShots(text) {
  let obj
  try { obj = JSON.parse(String(text || '').trim()) } catch (e) { return { shots: [], errors: ['JSON 格式不正确：' + (e.message || e)] } }
  let raw = null
  if (Array.isArray(obj)) raw = obj
  else if (obj && Array.isArray(obj.shots)) raw = obj.shots
  else if (obj && obj.data && Array.isArray(obj.data.shots)) raw = obj.data.shots
  if (!raw) return { shots: [], errors: ['没有找到 shots 数组（需要 JSON 数组或 { "shots": [...] }）'] }
  const errors = []
  const shots = []
  raw.forEach((it, i) => {
    if (!it || typeof it !== 'object') { errors.push(`第 ${i + 1} 项不是对象，已跳过`); return }
    let dur = DEFAULT_DURATION
    if (it.duration != null && it.duration !== '') {
      const rawDur = numDuration(it.duration, NaN)
      if (!isFinite(rawDur) || rawDur <= 0) {
        errors.push(`第 ${i + 1} 项时长无效，已使用默认 ${DEFAULT_DURATION}s`)
      } else {
        dur = clampDuration(rawDur)
      }
    }
    const tlIn = it.tl && typeof it.tl === 'object' ? it.tl : {}
    const refs = []
    const seenRef = new Set()
    const addRef = (x) => {
      if (!x) return
      const aid = typeof x === 'string' ? String(x) : String((x && (x.assetId || x.id)) || '')
      if (!aid || seenRef.has(aid)) return
      seenRef.add(aid)
      if (typeof x === 'object') {
        refs.push({
          assetId: aid, name: x.name || aid, kind: x.kind || '',
          url: x.url || '', media: x.media || assetMedia(x.kind),
        })
      } else {
        refs.push({ assetId: aid, name: aid, kind: '', url: '', media: 'image' })
      }
    }
    if (Array.isArray(it.refs)) it.refs.forEach(addRef)
    if (Array.isArray(it.boundAssets)) it.boundAssets.forEach(addRef)
    shots.push(normalizeShot({
      title: String(it.title || it.name || `导入镜头 ${i + 1}`).slice(0, 120),
      duration: dur,
      status: 'pending',
      description: it.description || '',
      camera: it.camera || it.cameraNote || '',
      scene: it.scene || '',
      shotSize: it.shotSize || it.shot_size || '',
      dialogue: it.dialogue || '',
      prompt: it.prompt || '',
      thumb: it.thumbnail || it.thumb || '',
      previewVideo: it.previewVideo || '',
      segmentId: it.segmentId || it.segment_id || '',
      refs,
      tl: {
        resolution: it.resolution || tlIn.resolution || '16:9',
        transition: it.transition || tlIn.transition || 'cut',
        locked: it.locked != null ? !!it.locked : !!tlIn.locked,
        reference: it.reference != null ? !!it.reference : !!tlIn.reference,
        template: it.template || tlIn.template || '',
      },
    }, i))
  })
  if (!shots.length) errors.push('没有可导入的有效镜头')
  return { shots, errors }
}

export function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')
    return p && typeof p === 'object' ? p : {}
  } catch (e) { return {} }
}

export function savePrefs(patch) {
  try {
    const cur = loadPrefs()
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...cur, ...patch }))
  } catch (e) {}
}

export function readLocalSnapshots() {
  try { const a = JSON.parse(localStorage.getItem(SNAPSHOT_LOCAL_KEY) || '[]'); return Array.isArray(a) ? a : [] } catch (e) { return [] }
}
export function writeLocalSnapshots(list) {
  try { localStorage.setItem(SNAPSHOT_LOCAL_KEY, JSON.stringify((list || []).slice(0, 20))) } catch (e) {}
}

/** 根据素材 kind 判断媒体类型（与后端 slots 分桶一致） */
export function assetMedia(kind) {
  const k = String(kind || '').toLowerCase()
  if (['audio', 'aud', 'snd', 'music', 'voice'].includes(k)) return 'audio'
  if (['video', 'vid', 'mv'].includes(k)) return 'video'
  return 'image'
}
