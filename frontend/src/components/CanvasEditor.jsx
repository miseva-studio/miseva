import React, { useEffect, useRef, useState } from 'react'
import { Arrow, OUTPAINT_ASPECTS } from '../canvasConstants.jsx'
import { get, post, streamChat } from '../api.js'
import { getTasksCached } from '../taskCache.js'
import { cvOpen, cvRename, cvNodes, cvEdges, cvList, cvSave } from '../canvasStore.js'
import { sendProjectToCanvas } from '../projectCanvas.js'
import CanvasMaskModal from './CanvasMaskModal.jsx'
import CanvasVersionsModal from './CanvasVersionsModal.jsx'
import CanvasCompareModal from './CanvasCompareModal.jsx'
import CanvasGenPanel from './CanvasGenPanel.jsx'
import CanvasCinemaModal from './CanvasCinemaModal.jsx'
import CanvasCropModal from './CanvasCropModal.jsx'
import CanvasSubjectModal from './CanvasSubjectModal.jsx'
import CanvasTimeline from './CanvasTimeline.jsx'
import StoryboardTimeline from './timeline/StoryboardTimeline.jsx'
import Canvas3DModal from './Canvas3DModal.jsx'
import CanvasDirector3D, { defaultD3Scene } from './CanvasDirector3D.jsx'
import CanvasNewFx from './CanvasNewFx.jsx'
import { TOOL_PRESETS, MARKETING_PRESETS } from '../hooks/useCanvasGen.js'
import { PRESET_LIST, MORE_TOOLS } from '../canvasTools.js'
import '../canvasProjectTree.css'

/* 三视图 / 多角度设定：弹窗里的预设提示词 */
const ANGLES_PRESETS = [
  ['三视图（正 / 侧 / 背）', '根据参考图，生成同一角色/物体的三视图设定：正面、侧面、背面，全身，统一光照、比例与画风，纯色干净背景，无文字。'],
  ['四视图（正 / 侧 / 背 / 45°）', '根据参考图，生成同一角色/物体的四视图设定：正面、侧面、背面、45度侧脸，全身，统一光照、比例与画风，纯色干净背景，无文字。'],
  ['表情设定（喜怒哀乐）', '根据参考图，生成同一角色的表情设定图：开心、生气、悲伤、惊讶四种表情，正面半身，统一光照与画风，纯色干净背景，无文字。'],
]

/* 左侧工具栏矢量图标（对齐即梦：线性 19px 图标） */
const RailSvg = ({ k }) => {
  const P = {
    text: <><path d="M5 6h14M12 6v13" /></>,
    image: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="M4 17l5-4 4 3 3-2 4 3" /></>,
    video: <><rect x="3.5" y="6" width="12.5" height="12" rx="3" /><path d="M16 11l4.5-2.5v7L16 13" /></>,
    audio: <><path d="M9 17V6l10-2v11" /><circle cx="6.5" cy="17.5" r="2.5" /><circle cx="16.5" cy="15.5" r="2.5" /></>,
    timeline: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 10h18M8 5v14M14 10v9" /></>,
    subject: <><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20c1-4 4-6 7.5-6s6.5 2 7.5 6" /></>,
    '3d': <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></>,
    inspire: <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M18.5 16.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" /></>,
    template: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M3.5 9.5h17M9.5 9.5v10" /></>,
    assets: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
    upload: <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" /></>,
  }
  return <svg className="cxe-ric-svg" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[k] || null}</svg>
}

export default function CanvasEditor(P) {
  const {
    Arrow: ArrowIcon, CTX_NODES, SEC_TOOLS, STARTERS, TOOLS, active, addAllShotsToCanvas, addNode, addScriptToCanvas,
    addShotToCanvas, alignSel, canvases, clearJob, cloneNode, ctx, ctxAdd, ctxSub, delNode, deleteSelected, distributeSel,
    downloadNode, draft, duplicateSelected, edges, editFor, editPrompt, fitView, flashTip, genBusy, histRef, impAssets,
    impOpen, impScripts, impShots, impTab, jobs, layerSelected, marquee, nodeSize, nodes, onNodeMouseDown, onStageCtx,
    onStageDblClick, onStageMouseDown, onUploadNode, opAspect, opFor, opPrompt, openAssetPick, openEdit, openImport,
    openOpDialog, pan, pasteClip, pid, pendingPosRef, pickAssets, pickOpen, pickPosRef, pickSubjectNode, preview, redo,
    resetView, runEdit, runFromNode, runMediaGen, runOp, runOpDialog, runScriptGen, runShotGen, saveCanvases, sel, selNode,
    selectAll, setActive, setCtx, setCtxSub, setEdges, setEditFor, setEditPrompt, setImpOpen, setImpTab, setNodes, setOpAspect,
    setOpFor, setOpPrompt, setPickOpen, setPreview, setSel, setSelNode, setShowGrid, showGrid, stageRef, startFrom, startLink, toast,
    toolAction, undo, uploadRef, zoom, zoomBy, zoomShow, compareOpen, setCompareOpen, versionsOpen, setVersionsOpen, maskFor,
    setMaskFor, restoreSnapshot, exportCanvasJSON, importCanvasJSON, runConcat, gen, setGen, activateTool, generate, closeGen, addMenu, setAddMenu, addConnectedNode, gridSplit, multiSize, nodeCtx, setNodeCtx, startConnect, dragging, setPan, generateNodeDirect,
  } = P
  const A = ArrowIcon || Arrow
  const selNodeObj = nodes.find(n => n.id === selNode)
  /* 画布视图模式：自由画布（四层节点画布）/ 分镜时间线（卡片式时间线画布） */
  const [viewMode, setViewMode] = useState('board')
  // 分镜时间线接口：保存队列 flush（切回自由画布前调用）
  const timelineApiRef = useRef(null)
  // 最新的本地节点状态（切回自由画布时与服务端分镜节点合并）
  const nodesEdgesRef = useRef({ nodes: [], edges: [] })
  nodesEdgesRef.current = { nodes, edges }
  /* 画布右栏工具固定顺序 */
  const orderedTools = TOOLS || []
  /* 画布编辑页固定主题：不随主菜单配色切换；分镜时间线模式标记到 body（屏蔽白板快捷键） */
  useEffect(() => {
    document.body.classList.add('cvs-fixed-theme', 'cvs-editing')
    if (viewMode === 'timeline') document.body.classList.add('cvs-timeline-active')
    else document.body.classList.remove('cvs-timeline-active')
    return () => { document.body.classList.remove('cvs-fixed-theme', 'cvs-editing', 'cvs-timeline-active') }
  }, [viewMode])
  const [menu, setMenu] = useState('')          // 节点工具条下拉：preset | more | marketing
  const [topMore, setTopMore] = useState(false) // 顶部 ⋯ 菜单
  const [moreMenu, setMoreMenu] = useState(false) // 左侧「更多」菜单
  const [aiOpen, setAiOpen] = useState(false)
  const [aiMsgs, setAiMsgs] = useState([])
  const [aiInput, setAiInput] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const aiEndRef = useRef(null)
  const aiTaRef = useRef(null)
  useEffect(() => { if (aiEndRef.current) aiEndRef.current.scrollIntoView({ block: 'end' }) }, [aiMsgs])
  /* ==================== 画布专属 AI Agent（权限仅限当前画布） ==================== */
  const [aiStatus, setAiStatus] = useState('')
  const aiTranscriptRef = useRef([])
  const aiCancelRef = useRef(false)
  const aiLastCreatedRef = useRef(null)
  const aiCanvasRef = useRef({ nodes: [], edges: [], sel: [], pan: { x: 0, y: 0 }, zoom: 1 })
  aiCanvasRef.current = { nodes, edges, sel, pan, zoom }

  const AI_TOOL_CN = {
    create_nodes: '新建节点', update_nodes: '修改节点', connect_nodes: '连接节点', disconnect_nodes: '断开连线',
    move_nodes: '移动节点', auto_layout: '整理布局', delete_nodes: '删除节点', duplicate_nodes: '复制节点',
    select_nodes: '选中节点', run_generation: '触发节点生成', read_nodes: '读取节点详情',
  }
  const AI_TYPE_ALIAS = {
    text: 'text', txt: 'text', '文本': 'text', '文字': 'text',
    image: 'image', img: 'image', picture: 'image', '图片': 'image', '图像': 'image',
    video: 'video', '视频': 'video',
    audio: 'audio', music: 'audio', '音频': 'audio', '音乐': 'audio',
    shot: 'shot', storyboard: 'shot', '分镜': 'shot', '镜头': 'shot',
  }
  const normType = (t) => AI_TYPE_ALIAS[String(t || '').trim().toLowerCase()] || AI_TYPE_ALIAS[String(t || '').trim()] || null
  const uniqNodeId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

  /* 防重叠自动选址：优先放在参考起点右侧，放不下则向下/网格扩展 */
  const placeFreeSpot = (w, h, preferX, preferY, extraRects) => {
    const ns = aiCanvasRef.current.nodes || []
    const rects = ns.map(n => { const z = nodeSize(n); return { x: n.x, y: n.y, w: z.w, h: z.h } }).concat(extraRects || [])
    const overlap = (px, py) => rects.some(r => px < r.x + r.w + 28 && px + w + 28 > r.x && py < r.y + r.h + 32 && py + h + 32 > r.y)
    const bx = Math.round(preferX), by = Math.round(preferY)
    if (!overlap(bx, by)) return { x: bx, y: by }
    for (let ring = 1; ring <= 14; ring++) {
      const stepX = w + 80, stepY = h + 70
      const cands = [
        { x: bx + ring * stepX * 0.6, y: by }, { x: bx + ring * stepX * 0.6, y: by + Math.round(stepY / 2) },
        { x: bx, y: by + ring * stepY }, { x: bx - ring * 120, y: by + ring * stepY },
        { x: bx + ring * stepX, y: by - ring * 40 },
      ]
      for (const c of cands) { if (!overlap(c.x, c.y)) return { x: Math.round(c.x), y: Math.round(c.y) } }
    }
    return { x: bx, y: by + 2000 }
  }

  const buildCanvasContextText = () => {
    const ns = nodes || [], es = edges || []
    const lines = []
    lines.push(`画布名称：${(active && active.title) || '当前画布'}；节点总数：${ns.length}；连线总数：${es.length}。`)
    lines.push(`当前选中节点：${(sel || []).map(id => { const n = ns.find(x => x.id === id); return n ? `${n.name || n.title || n.type}(${id})` : id }).join('、') || '无'}。`)
    if (!ns.length) {
      lines.push('当前画布是空的，没有任何节点。')
      return lines.join('\n')
    }
    lines.push('节点列表（格式：[节点id] 类型「名称」位置(x,y) 状态 | 提示词/内容）：')
    ns.slice(0, 50).forEach(n => {
      const tp = ({ image: '图片', video: '视频', audio: '音频', text: '文本', script: '剧本', shot: '分镜', subject: '主体', director3d: '3D导演台' }[n.type] || n.type)
      const prompt = String(n.vprompt || (n.type === 'text' ? n.text : '') || n.prompt || n.text || n.description || '').replace(/\s+/g, ' ').slice(0, 260)
      const st = (jobs[n.id] && jobs[n.id].state === 'running') ? '生成中' : (n.url ? '已有生成结果' : '未生成')
      lines.push(`[${n.id}] ${tp}「${n.name || n.title || ''}」(${Math.round(n.x)},${Math.round(n.y)}) ${st} 画幅:${n.lastAspect || n.aspect || '默认'} | ${prompt || '（暂无内容）'}`)
    })
    if (ns.length > 50) lines.push(`…另有 ${ns.length - 50} 个节点未展开，可用 read_nodes 读取指定节点。`)
    if (es.length) {
      lines.push('现有连线：')
      es.slice(0, 60).forEach(e => lines.push(`${e.from} -> ${e.to}`))
    }
    return lines.join('\n')
  }

  /* 工具执行器：只操作当前 CanvasEditor 的 nodes/edges/sel 与 generateNodeDirect，白名单字段合并，绝不碰外部接口或文件 */
  const execCanvasTool = async (tool, rawArgs) => {
    const args = (rawArgs && typeof rawArgs === 'object') ? rawArgs : {}
    const curNodes = () => aiCanvasRef.current.nodes || []
    const curEdges = () => aiCanvasRef.current.edges || []
    const findN = (id) => curNodes().find(n => n.id === id)
    const resolveId = (v) => {
      const s0 = String(v == null ? '' : v).trim()
      if (!s0) return ''
      if (s0 === 'last_created' || s0 === '__last_created' || s0 === '最新节点' || s0 === '刚创建的节点') return aiLastCreatedRef.current || ''
      if (findN(s0)) return s0
      const clean = s0.replace(/^[「《"]|^[\"]|[」》"]+$/g, '').trim()
      const byName = curNodes().find(n => (n.name || '') === clean || (n.title || '') === clean)
      if (byName) return byName.id
      const cand = curNodes().filter(n => { const nm = n.name || n.title || ''; return clean.length >= 2 && nm.length >= 2 && (nm.includes(clean) || clean.includes(nm)) })
      return cand.length === 1 ? cand[0].id : ''
    }
    const toArr = (v) => Array.isArray(v) ? v : (v != null && v !== '' ? [v] : [])

    if (tool === 'create_nodes') {
      const rawItems = args.items || args.nodes || args.list || (args.type ? [args] : [])
      const items = toArr(rawItems).slice(0, 30)
      if (!items.length) return { ok: false, summary: '新建节点失败：未指定有效 items', result: { ok: false, error: 'items 为空' } }
      const created = [], extraRects = []
      const ns0 = curNodes()
      const selIds = aiCanvasRef.current.sel || []
      const selFirst = ns0.find(n => selIds.includes(n.id))
      const vw = stageRef.current ? stageRef.current.clientWidth : 1200
      const baseX = selFirst ? selFirst.x + nodeSize(selFirst).w + 100 : Math.max(60, Math.round((vw / 2 - aiCanvasRef.current.pan.x) / aiCanvasRef.current.zoom - 220))
      const baseY = selFirst ? selFirst.y : Math.max(60, Math.round(320 / aiCanvasRef.current.zoom - aiCanvasRef.current.pan.y / aiCanvasRef.current.zoom))
      const newNodes = []
      let cx = baseX, cy = baseY, rowH = 0, colIdx = 0
      for (const it of items) {
        const tp = normType(it.type || it.kind || 'image') || 'image'
        const prompt = String(it.prompt || it.vprompt || it.description || it.text || it.content || '').trim()
        let x = Number(it.x), y = Number(it.y)
        if (isFinite(x) && isFinite(y) && (it.x !== undefined && it.y !== undefined)) {
          const spot = placeFreeSpot(tp === 'video' || tp === 'shot' ? 840 : 340, tp === 'video' || tp === 'shot' ? 420 : 220, x, y, extraRects)
          x = spot.x; y = spot.y
        } else {
          if (colIdx >= 3) { cx = baseX; cy += rowH + 70; colIdx = 0; rowH = 0 }
          const estW = (tp === 'video' || tp === 'shot') ? 860 : 340
          const estH = (tp === 'video' || tp === 'shot') ? 430 : (tp === 'audio' ? 130 : (tp === 'text' ? 190 : 300))
          const spot = placeFreeSpot(estW, estH, cx, cy, extraRects)
          x = spot.x; y = spot.y
          rowH = Math.max(rowH, estH)
          cx = x + estW + 70
          colIdx += 1
        }
        extraRects.push({ x, y, w: tp === 'video' || tp === 'shot' ? 860 : 340, h: tp === 'video' || tp === 'shot' ? 430 : 260 })
        const id = uniqNodeId()
        const base = { id, type: tp, x: Math.round(x), y: Math.round(y) }
        const customName = String(it.name || it.title || '').trim()
        if (tp === 'text') {
          Object.assign(base, { name: customName || ('文本 ' + (ns0.filter(n => n.type === 'text').length + newNodes.filter(n => n.type === 'text').length + 1)), text: prompt })
        } else if (tp === 'image') {
          Object.assign(base, { name: customName || ('图片 ' + (ns0.filter(n => n.type === 'image').length + newNodes.filter(n => n.type === 'image').length + 1)), vprompt: prompt, lastPrompt: prompt, lastAspect: it.aspect || '16:9' })
          if (it.prompt) base.prompt = prompt
        } else if (tp === 'video') {
          Object.assign(base, { name: customName || ('视频 ' + (ns0.filter(n => n.type === 'video').length + newNodes.filter(n => n.type === 'video').length + 1)), vprompt: prompt, lastPrompt: prompt, lastAspect: it.aspect || '16:9', seconds: Number(it.seconds) || 5 })
          if (prompt) base.text = prompt
        } else if (tp === 'audio') {
          Object.assign(base, { name: customName || ('音频 ' + (ns0.filter(n => n.type === 'audio').length + newNodes.filter(n => n.type === 'audio').length + 1)), vprompt: prompt, text: prompt, audioKind: it.audioKind || 'music' })
        } else if (tp === 'shot') {
          Object.assign(base, { name: customName || ('分镜 ' + (ns0.filter(n => n.type === 'shot').length + newNodes.filter(n => n.type === 'shot').length + 1)), title: customName || String(it.title || ''), prompt, description: String(it.description || prompt), shotSize: it.shotSize || it.shot_size || '', vprompt: prompt })
        }
        if (customName) base.name = customName
        newNodes.push(base)
        created.push({ id, type: tp, name: base.name || '' })
      }
      setNodes(prev => [...prev, ...newNodes.filter(n => !prev.some(p => p.id === n.id))])
      if (created.length) aiLastCreatedRef.current = created[created.length - 1].id
      return { ok: true, summary: `新建了 ${created.length} 个节点（${created.map(c => c.name).slice(0, 3).join('、')}${created.length > 3 ? ' 等' : ''}）`, result: { ok: true, created } }
    }

    if (tool === 'update_nodes') {
      const list = toArr(args.updates || args.items || args.nodes || (args.id ? [args] : [])).slice(0, 50)
      if (!list.length) return { ok: false, summary: '修改节点失败：缺少 updates', result: { ok: false, error: 'updates 为空' } }
      const mapUpdates = {}
      const badIds = []
      list.forEach(u => {
        const id = resolveId(u.id || u.nodeId)
        const n = findN(id)
        if (!n) { badIds.push(id); return }
        const patch = {}
        if (u.name !== undefined) patch.name = String(u.name).slice(0, 120)
        if (u.title !== undefined) patch.title = String(u.title).slice(0, 120)
        const newPrompt = u.prompt !== undefined ? u.prompt : (u.vprompt !== undefined ? u.vprompt : undefined)
        const newText = u.text !== undefined ? u.text : u.content
        if (n.type === 'text') {
          const tval = newPrompt !== undefined ? newPrompt : newText
          if (tval !== undefined) { patch.text = String(tval); patch.vprompt = String(tval) }
        } else {
          if (newPrompt !== undefined) { patch.vprompt = String(newPrompt); patch.lastPrompt = String(newPrompt); if (n.type === 'shot' || n.type === 'image') patch.prompt = String(newPrompt) }
          if (newText !== undefined && n.type !== 'image') { patch.text = String(newText); if (!patch.vprompt) patch.vprompt = String(newText) }
          if (u.description !== undefined) patch.description = String(u.description)
        }
        if (u.scene !== undefined) patch.scene = String(u.scene)
        if (u.shotSize !== undefined || u.shot_size !== undefined) patch.shotSize = String(u.shotSize || u.shot_size)
        if (u.dialogue !== undefined) patch.dialogue = String(u.dialogue)
        if (u.aspect !== undefined) { patch.lastAspect = String(u.aspect); patch.aspect = String(u.aspect) }
        if (u.seconds !== undefined) patch.seconds = Number(u.seconds) || 5
        if (Object.keys(patch).length) mapUpdates[id] = patch
      })
      const okIds = Object.keys(mapUpdates)
      if (okIds.length) {
        setNodes(prev => prev.map(n => mapUpdates[n.id] ? { ...n, ...mapUpdates[n.id] } : n))
      }
      const names = okIds.map(id => (findN(id) || {}).name || id)
      return { ok: okIds.length > 0, summary: okIds.length ? `已更新 ${okIds.length} 个节点（${names.slice(0, 3).join('、')}${okIds.length > 3 ? ' 等' : ''}）${badIds.length ? `，${badIds.length} 个 id 未找到` : ''}` : '修改失败：目标节点 id 均不存在', result: { ok: okIds.length > 0, updatedIds: okIds, notFoundIds: badIds } }
    }

    if (tool === 'connect_nodes' || tool === 'disconnect_nodes') {
      const list = toArr(args.connections || args.edges || args.pairs || args.items || ((args.from && args.to) ? [{ from: args.from, to: args.to }] : [])).slice(0, 80)
      const valid = [], invalid = []
      list.forEach(c => {
        const from = resolveId(c.from || c.source)
        const to = resolveId(c.to || c.target)
        if (!from || !to || from === to || !findN(from) || !findN(to)) { invalid.push({ from, to }); return }
        valid.push({ from, to })
      })
      if (tool === 'connect_nodes') {
        if (valid.length) {
          setEdges(prev => {
            const out = [...prev]
            valid.forEach(v => { if (!out.some(e => e.from === v.from && e.to === v.to)) out.push({ id: 'e_' + v.from + '_' + v.to, from: v.from, to: v.to }) })
            return out
          })
        }
        return { ok: valid.length > 0, summary: valid.length ? `已连接 ${valid.length} 组节点${invalid.length ? `（${invalid.length} 条无效跳过）` : ''}` : '连线失败：节点 id 无效或为自环', result: { ok: valid.length > 0, connected: valid, invalid } }
      } else {
        if (valid.length) setEdges(prev => prev.filter(e => !valid.some(v => v.from === e.from && v.to === e.to)))
        return { ok: true, summary: `已断开 ${valid.length} 组连线`, result: { ok: true, disconnected: valid } }
      }
    }

    if (tool === 'move_nodes') {
      const list = toArr(args.moves || args.items || (args.id ? [args] : [])).slice(0, 50)
      const patches = {}
      list.forEach(m => {
        const id = resolveId(m.id); const n = findN(id)
        if (!n) return
        let nx = m.x !== undefined ? Number(m.x) : (m.dx !== undefined ? n.x + Number(m.dx) : NaN)
        let ny = m.y !== undefined ? Number(m.y) : (m.dy !== undefined ? n.y + Number(m.dy) : NaN)
        if (isFinite(nx) && isFinite(ny)) patches[id] = { x: Math.round(nx), y: Math.round(ny) }
      })
      const ids = Object.keys(patches)
      if (ids.length) setNodes(prev => prev.map(n => patches[n.id] ? { ...n, ...patches[n.id] } : n))
      return { ok: ids.length > 0, summary: ids.length ? `已移动 ${ids.length} 个节点` : '移动失败：未找到目标节点', result: { ok: ids.length > 0, movedIds: ids } }
    }

    if (tool === 'auto_layout') {
      const ns = curNodes().filter(n => n.type !== 'folder' || true)
      if (!ns.length) return { ok: false, summary: '画布为空，无需整理', result: { ok: false, error: '画布为空' } }
      const mode = String(args.mode || 'flow')
      const posMap = {}
      const minX = Math.min(...ns.map(n => n.x)), minY = Math.min(...ns.map(n => n.y))
      if (mode === 'grid') {
        let cx = minX, cy = minY, rowH = 0
        ns.forEach((n, idx) => {
          if (idx > 0 && idx % 4 === 0) { cx = minX; cy += rowH + 70; rowH = 0 }
          const sz = nodeSize(n)
          posMap[n.id] = { x: Math.round(cx), y: Math.round(cy) }
          cx += sz.w + 70; rowH = Math.max(rowH, sz.h)
        })
      } else {
        const es = curEdges().filter(e => posMap === posMap)
        const idSet = new Set(ns.map(n => n.id))
        const level = {}
        ns.forEach(n => { level[n.id] = 0 })
        for (let pass = 0; pass < 12; pass++) {
          es.forEach(e => { if (idSet.has(e.from) && idSet.has(e.to) && level[e.to] < 12) level[e.to] = Math.max(level[e.to], level[e.from] + 1) })
        }
        const layers = {}
        ns.forEach(n => { const l = Math.min(12, level[n.id] || 0); (layers[l] = layers[l] || []).push(n) })
        let colX = minX
        Object.keys(layers).map(Number).sort((a, b) => a - b).forEach(l => {
          const arr = layers[l].slice().sort((a, b) => a.y - b.y)
          let curY = minY, maxW = 0
          arr.forEach(n => {
            const sz = nodeSize(n)
            posMap[n.id] = { x: Math.round(colX), y: Math.round(curY) }
            curY += sz.h + 65; maxW = Math.max(maxW, sz.w)
          })
          colX += maxW + 110
        })
      }
      setNodes(prev => prev.map(n => posMap[n.id] ? { ...n, ...posMap[n.id] } : n))
      return { ok: true, summary: mode === 'grid' ? `已按网格整理 ${ns.length} 个节点` : `已按流程分层整理 ${ns.length} 个节点`, result: { ok: true, count: ns.length, mode } }
    }

    if (tool === 'delete_nodes') {
      const ids = [...new Set(toArr(args.ids || (args.id ? [args.id] : [])).map(resolveId).filter(Boolean))].slice(0, 20)
      const deletable = [], protectedNodes = []
      ids.forEach(id => {
        const n = findN(id)
        if (!n) return
        if (n.type === 'folder' || n.type === 'projectref' || n.readonly) protectedNodes.push(n.name || id)
        else deletable.push(n)
      })
      if (deletable.length) {
        const dset = new Set(deletable.map(n => n.id))
        setNodes(prev => prev.filter(n => !dset.has(n.id)))
        setEdges(prev => prev.filter(e => !dset.has(e.from) && !dset.has(e.to)))
        setSel(prev => (prev || []).filter(id => !dset.has(id)))
      }
      return { ok: deletable.length > 0, summary: deletable.length ? `已删除 ${deletable.length} 个节点（${deletable.map(n => n.name || n.id).slice(0, 3).join('、')}），可用 Ctrl+Z 撤销` : '没有可删除的目标节点', result: { ok: deletable.length > 0, deletedIds: deletable.map(n => n.id), protected: protectedNodes } }
    }

    if (tool === 'duplicate_nodes') {
      const ids = [...new Set(toArr(args.ids || (args.id ? [args.id] : [])).map(resolveId).filter(Boolean))].slice(0, 20)
      const clones = [], extraRects = []
      ids.forEach(id => {
        const n = findN(id)
        if (!n) return
        const sz = nodeSize(n)
        const spot = placeFreeSpot(sz.w, sz.h, n.x + sz.w + 80, n.y, extraRects)
        extraRects.push({ x: spot.x, y: spot.y, w: sz.w, h: sz.h })
        const { id: _oldId, name: oldName, x: _x, y: _y, ...rest } = n
        clones.push({ ...rest, id: uniqNodeId(), x: spot.x, y: spot.y, name: (oldName || '节点') + ' 副本' })
      })
      if (clones.length) setNodes(prev => [...prev, ...clones])
      return { ok: clones.length > 0, summary: clones.length ? `已复制 ${clones.length} 个节点` : '未找到要复制的节点', result: { ok: clones.length > 0, created: clones.map(n => ({ id: n.id, type: n.type, name: n.name })) } }
    }

    if (tool === 'select_nodes') {
      const ids = [...new Set(toArr(args.ids).map(resolveId))].filter(id => findN(id))
      setSel(ids)
      if (args.focus && ids.length && stageRef.current) {
        const selNs = ids.map(findN).filter(Boolean)
        const x0 = Math.min(...selNs.map(n => n.x)), y0 = Math.min(...selNs.map(n => n.y))
        const x1 = Math.max(...selNs.map(n => n.x + nodeSize(n).w)), y1 = Math.max(...selNs.map(n => n.y + nodeSize(n).h))
        const w = stageRef.current.clientWidth, h = stageRef.current.clientHeight
        setPan({ x: Math.round(w / 2 - ((x0 + x1) / 2) * aiCanvasRef.current.zoom), y: Math.round(h / 2 - ((y0 + y1) / 2) * aiCanvasRef.current.zoom) })
      }
      return { ok: true, summary: ids.length ? `已选中 ${ids.length} 个节点` : '已取消选择', result: { ok: true, selected: ids } }
    }

    if (tool === 'run_generation') {
      let list = []
      if (Array.isArray(args.targets)) list = args.targets
      else if (Array.isArray(args.ids)) list = args.ids.map(id => ({ id }))
      else if (args.id) list = [{ id: args.id }]
      list = list.slice(0, 6)
      const started = [], failed = []
      for (const t of list) {
        const n = findN(resolveId(t.id || t.nodeId))
        if (!n) { failed.push({ id: t.id, reason: '节点不存在' }); continue }
        if (typeof generateNodeDirect !== 'function') { failed.push({ id: n.id, reason: '当前环境未挂载生成函数' }); continue }
        try {
          const r = await generateNodeDirect(n, { prompt: t.prompt, aspect: t.aspect, seconds: t.seconds, count: t.count, audioKind: t.audioKind, modelKey: t.modelKey })
          if (r && r.ok) started.push({ id: n.id, name: n.name || n.type, message: r.message })
          else failed.push({ id: n.id, name: n.name || n.type, reason: (r && r.error) || '提交失败' })
        } catch (e) { failed.push({ id: n.id, reason: String((e && e.message) || e) }) }
      }
      return { ok: started.length > 0, summary: started.length ? `已提交 ${started.length} 个节点的生成任务（画布上可查看进度）${failed.length ? `，${failed.length} 个未提交` : ''}` : '未提交任何生成任务', result: { ok: started.length > 0, started, failed } }
    }

    if (tool === 'read_nodes') {
      const ids = toArr(args.ids).map(String)
      const pool = ids.length ? curNodes().filter(n => ids.includes(n.id)) : curNodes().slice(0, 20)
      const detail = pool.map(n => ({ id: n.id, type: n.type, name: n.name || n.title || '', prompt: n.vprompt || n.prompt || '', text: n.text || '', description: n.description || '', shotSize: n.shotSize || '', aspect: n.lastAspect || n.aspect || '', hasImage: !!n.url, running: !!(jobs[n.id] && jobs[n.id].state === 'running') }))
      return { ok: true, summary: `读取了 ${detail.length} 个节点详情`, result: { ok: true, nodes: detail } }
    }

    return { ok: false, summary: `不支持的画布工具：${tool}`, result: { ok: false, error: '不在画布工具白名单内，已拒绝执行' } }
  }

  const sendAi = async () => {
    const text = aiInput.trim()
    if (!text || aiBusy) return
    setAiInput('')
    if (aiTaRef.current) aiTaRef.current.style.height = 'auto'
    setAiBusy(true)
    aiCancelRef.current = false
    setAiMsgs(m => [...m, { role: 'user', content: text }])
    aiTranscriptRef.current = [...aiTranscriptRef.current.slice(-20), { role: 'user', content: text }]

    let finishedReply = ''
    try {
      for (let round = 1; round <= 6; round++) {
        if (aiCancelRef.current) break
        setAiStatus(round === 1 ? '正在理解画布与规划操作…' : `正在规划第 ${round} 步画布操作…`)
        const ctxText = buildCanvasContextText()
        let r
        try {
          r = await post('/api/canvas-agent/turn', { history: aiTranscriptRef.current, context_text: ctxText })
        } catch (e) {
          r = { ok: false, message: (e && e.message) || '网络请求失败' }
        }
        if (!r || !r.ok) {
          finishedReply = '抱歉，画布 AI 调用失败：' + ((r && r.message) || '未知错误') + '\n\n你可以到「接口配置」里确认 AGENT 模式通用接口或本机写作模型是否在线。'
          aiTranscriptRef.current.push({ role: 'assistant', content: finishedReply })
          break
        }
        const calls = Array.isArray(r.calls) ? r.calls : []
        if (!calls.length) {
          finishedReply = (r.content || '').trim() || '好的，画布已保持原样。还需要我帮你调整什么？'
          aiTranscriptRef.current.push({ role: 'assistant', content: finishedReply })
          break
        }
        // 创建本轮工具执行轨迹卡片
        const traceId = 'tr_' + Date.now() + '_' + round
        const steps = calls.map((c, i) => ({ key: traceId + '_' + i, tool: c.tool, toolLabel: AI_TOOL_CN[c.tool] || c.tool, summary: '等待执行…', status: 'wait' }))
        if (r.say && !String(r.say).includes('已拦截')) {
          // 把模型本轮说明作为轻量助手气泡展示（若后面还有最终回复，则形成自然的过程说明）
        }
        setAiMsgs(m => [...m, { role: 'trace', traceId, say: r.say || '正在执行画布操作', steps }])
        setAiStatus(r.say ? ('正在执行：' + r.say) : '正在执行画布工具…')

        const toolResults = []
        for (let idx = 0; idx < calls.length; idx++) {
          if (aiCancelRef.current) break
          const c = calls[idx]
          setAiMsgs(m => m.map(mm => mm.traceId === traceId ? { ...mm, steps: mm.steps.map((s, j) => j === idx ? { ...s, status: 'running', summary: '执行中…' } : s) } : mm))
          let out
          try { out = await execCanvasTool(c.tool, c.args) }
          catch (e) { out = { ok: false, summary: '执行异常：' + ((e && e.message) || e), result: { ok: false, error: String((e && e.message) || e) } } }
          setAiMsgs(m => m.map(mm => mm.traceId === traceId ? { ...mm, steps: mm.steps.map((s, j) => j === idx ? { ...s, status: out.ok ? 'done' : 'fail', summary: out.summary } : s) } : mm))
          toolResults.push({ tool: c.tool, ok: out.ok, summary: out.summary, result: out.result })
          await new Promise(ok => setTimeout(ok, 120))
        }
        aiTranscriptRef.current.push({ role: 'assistant', content: `<canvas_plan>{"say":${JSON.stringify(r.say || '')},"calls":${JSON.stringify(calls)}}</canvas_plan>` })
        aiTranscriptRef.current.push({ role: 'user', content: `[画布工具执行回执] 第 ${round} 轮工具已在当前画布真实执行完毕：\n${JSON.stringify(toolResults).slice(0, 10000)}\n请根据回执决定：若用户目标已全部完成（或已失败无法继续），请直接用自然中文回复用户总结结果（不要再输出 canvas_plan）；若还需要用刚返回的真实节点 id 做后续连线、修改或生成，请继续输出 <canvas_plan>。` })
        if (round === 6) {
          finishedReply = '已完成本轮连续的画布操作（达到单次 6 轮协作上限）。你可以看一下画布效果，需要继续调整随时告诉我。'
        }
      }
    } catch (e) {
      finishedReply = '执行过程中出现问题：' + ((e && e.message) || e)
    }
    if (!aiCancelRef.current) {
      setAiMsgs(m => [...m, { role: 'assistant', content: finishedReply || '画布操作已完成。' }])
      setAiStatus('画布就绪 · 权限仅限当前画布')
    } else {
      setAiStatus('已停止 · 权限仅限当前画布')
    }
    setAiBusy(false)
  }

  const [hoverId, setHoverId] = useState(null)  // 悬停节点：显示左右 ⊕
  const hoverTimer = useRef(null)
  const keepHover = (id) => { if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null } setHoverId(id) }
  const leaveHover = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => { setHoverId(null); hoverTimer.current = null }, 280) }
  const [cinemaFor, setCinemaFor] = useState(null)
  const [textView, setTextView] = useState(null)   // 只读引用文本节点：点击查看全文
  const [anglesFor, setAnglesFor] = useState(null) // 三视图弹窗：{ node, prompt }
  const [nodePromptBusy, setNodePromptBusy] = useState('') // 节点内「生成提示词」中的节点 id
  const [cropFor, setCropFor] = useState(null)
  const [nameEdit, setNameEdit] = useState(null) // 双击标题重命名
  const [textEdit, setTextEdit] = useState(null) // 文本节点双击编辑
  const [expandFor, setExpandFor] = useState(null) // 文本节点全屏编辑
  const [subjModal, setSubjModal] = useState(null)  // 主体弹窗：{ mode, node }
  const [subjMenu, setSubjMenu] = useState(null)    // 主体·添加素材二级菜单：{ nodeId, x, y }
  const [subjRename, setSubjRename] = useState(null)
  /* 画布编辑页沉浸式：顶部栏菜单 / 搜索 / 历史 / 分享 / 工作流模板 / 帮助 */
  const [titleMenu, setTitleMenu] = useState(false)
  const [assetMenu, setAssetMenu] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQ, setSearchQ] = useState('')
  const [histOpen, setHistOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [userMenu, setUserMenu] = useState(false)
  const [wfOpen, setWfOpen] = useState(false)
  const [wfList, setWfList] = useState([])
  const [wfTab, setWfTab] = useState('all')
  const [wfQ, setWfQ] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [histAssets, setHistAssets] = useState([])
  const [searchTab, setSearchTab] = useState('all')
  const [searchModels, setSearchModels] = useState(null)
  const [searchWfs, setSearchWfs] = useState(null)
  const [moreSub, setMoreSub] = useState('')
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [box3d, setBox3d] = useState(null)
  const [director3d, setDirector3d] = useState(null)
  const [threeMenu, setThreeMenu] = useState(false)
  const downloadText = (n) => {
    try {
      const blob = new Blob([n.text || ''], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = (n.name || 'text') + '.txt'; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 800)
    } catch (e) { flashTip('下载失败：' + e.message) }
  }
  /* ---------- 主体节点：导入主体 / 生成新角色 / 添加素材 ---------- */
  const subjectList = () => {
    let arr = []
    try { arr = JSON.parse(localStorage.getItem('aistudio_subjects') || '[]') } catch (e) {}
    const list = (Array.isArray(arr) ? arr : []).filter(s => s && (s.thumb || s.name)).map((s, i) => ({ id: s.id || ('ls' + i), name: s.name || '主体', thumb: s.thumb || '', desc: s.desc || '', kind: s.kind || '角色' }))
    const imgs = nodes.filter(n => n.type === 'image' && n.url).map(n => ({ id: n.id, name: n.name || '画布图片', thumb: n.url, desc: '', kind: '其他' }))
    return [...list, ...imgs]
  }
  const applySubjectPick = (it) => {
    const n = subjModal && subjModal.node
    setSubjModal(null); setSubjMenu(null)
    if (!n || !it) return
    setNodes(ns => ns.map(x => x.id === n.id ? { ...x, name: it.name || x.name, thumb: it.thumb || x.thumb, desc: it.desc || x.desc, subjectId: it.id } : x))
    flashTip('已设置主体素材' + (it.name ? '：' + it.name : ''))
  }
  const generateSubjectChar = async (prompt, ref) => {
    const n = subjModal && subjModal.node
    if (!n) return
    const body = { project_id: pid, prompt: prompt || '角色设定图：全身正面，统一光照，纯色干净背景，高清细节' }
    if (ref) body.images = [ref]
    body.aspect = '1:1'; body.mp = 1
    const r = await post('/api/images/generate', body)
    const tid = r.task_id
    let url = ''
    for (let i = 0; i < 200; i++) {
      await new Promise(ok => setTimeout(ok, 1500))
      try {
        const ts = await getTasksCached('/api/tasks')
        const tk = (ts || []).find(x => x.id === tid)
        if (!tk) continue
        if (tk.status === 'failed') throw new Error(tk.error || '生成失败')
        if (tk.status === 'done') {
          const res = tk.result || {}
          try {
            const as = await get('/api/assets' + (pid ? '?project_id=' + pid : ''))
            const a = (as || []).find(x => x.id === res.asset_id)
            if (a && a.url) url = a.url
          } catch (e) {}
          if (!url && res.path) url = '/media/' + res.path
          break
        }
      } catch (e) { if (String(e && e.message || '').includes('生成')) throw e }
    }
    if (!url) throw new Error('未获取到生成结果')
    setNodes(ns => ns.map(x => x.id === n.id ? { ...x, thumb: url, url } : x))
    setSubjModal(null)
    flashTip('新角色已生成，已设为该主体素材')
  }
  const uploadSubjectLocal = (n) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'
    inp.onchange = () => {
      const f = inp.files && inp.files[0]; if (!f) return
      const fr = new FileReader()
      fr.onload = async () => {
        const data = String(fr.result || '')
        let url = data
        try { const r = await post('/api/uploads/image', { data, name: f.name }); if (r && r.url) url = r.url } catch (e) {}
        setNodes(ns => ns.map(x => x.id === n.id ? { ...x, thumb: url } : x))
        flashTip('已添加本地素材')
      }
      fr.readAsDataURL(f)
    }
    inp.click()
  }
  /* 主体节点被删除后：Cinema / 裁剪弹层与节点菜单一并关闭 */
  useEffect(() => {
    const has = (id) => (nodes || []).some(n => n.id === id)
    if (cinemaFor && !has(cinemaFor.id)) setCinemaFor(null)
    if (cropFor && !has(cropFor.id)) setCropFor(null)
    if (!selNodeObj) setMenu('')
  }, [nodes, selNodeObj])

  /* ---------- 视频节点 / 分镜节点（即梦式）：节点内直接带画面预览 + 提示词 + 设置标签 + 生成 ---------- */
  const nodePromptVal = (n) => {
    if (!n) return ''
    if (n.vprompt !== undefined && n.vprompt !== null) return String(n.vprompt)
    return n.type === 'shot' ? String(n.prompt || n.description || '') : String(n.lastPrompt || '')
  }
  const setNodePrompt = (n, v) => {
    setNodes(ns => ns.map(x => x.id === n.id ? { ...x, vprompt: v } : x))
    setGen(g => (g.nodeId === n.id ? { ...g, prompt: v } : g))
  }
  const genPromptInline = async (n) => {
    if (!n || nodePromptBusy === n.id) return
    setNodePromptBusy(n.id)
    try {
      const linked = (edges || []).filter(e => e && e.to === n.id).map(e => (nodes || []).find(x => x.id === e.from)).filter(Boolean)
      const ctxText = linked.filter(x => x.type === 'text').map(x => String(x.text || '').trim()).filter(Boolean).join('\n\n').slice(0, 5000)
      const names = linked.filter(x => x.type === 'image' || x.type === 'subject' || x.type === 'video').map(x => x.name || '').filter(Boolean).join('、')
      const brief = [
        n.type === 'shot' ? [n.title, n.description, n.dialogue].filter(Boolean).join('；') : '',
        String(nodePromptVal(n) || '').trim(),
        names ? '参考素材：' + names : '',
      ].filter(Boolean).join('\n').slice(0, 3000)
      const r = await post('/api/canvas/prompt', {
        kind: 'video', brief, context: ctxText, project_id: pid || '',
        subject: n.type === 'shot' ? (n.title || '分镜') : (n.name || ''),
      })
      if (r && r.prompt) setNodePrompt(n, r.prompt)
      else flashTip('模型没有返回提示词，请稍后重试')
    } catch (e) { flashTip('生成提示词失败：' + (e.message || e)) }
    setNodePromptBusy('')
  }
  const runVideoFromNode = (n) => {
    const pr = nodePromptVal(n).trim()
    runMediaGen(n, 'video', pr ? { prompt: pr } : {})
  }
  const renderVideoNode = (n) => {
    const isShot = n.type === 'shot'
    const pv = nodePromptVal(n)
    const locked = !!(n.planLocked || n.source === 'studio' || isShot)
    const gNow = gen.nodeId === n.id ? gen : null
    const aspect = (gNow && gNow.aspect) || n.lastAspect || (locked ? '方案画幅' : '16:9')
    const res = (gNow && gNow.resolution) || n.lastResolution || '720p'
    const sec = Number((gNow && gNow.seconds) || n.lastSeconds || 5)
    const busy = !!(jobs && jobs[n.id] && jobs[n.id].state === 'running')
    const busyT = nodePromptBusy === n.id
    const linkedRefs = (edges || []).filter(e => e && e.to === n.id).map(e => (nodes || []).find(x => x.id === e.from)).filter(x => x && ((x.type === 'image' && (x.url || x.thumb)) || (x.type === 'subject' && (x.thumb || x.url)) || x.type === 'video'))
      .map(x => ({ id: x.id, type: x.type, url: x.type === 'subject' ? (x.thumb || x.url || '') : (x.url || x.thumb || ''), name: x.name || '' })).filter(x => x.url)
    const hasVideo = !isShot && !!n.url
    const imgUrl = isShot ? (n.thumb || '') : ''
    const pickSettings = (e) => { e.stopPropagation(); setSel([n.id]) }
    return (
      <div className="cxe-vnode">
        <div className="cxe-vnode-left">
          <div className="cxe-vnode-refs">
            {linkedRefs.slice(0, 5).map(r => (
              <span key={r.id} className={'cxe-vref ' + r.type} title={r.name || '参考素材'}>
                {r.type === 'video' ? <video src={r.url} muted /> : <img src={r.url} alt="" draggable={false} />}
              </span>
            ))}
            {isShot && <span className="cxe-vref tag" title="本镜">片段 {String(n.idx || 0).padStart(2, '0')}</span>}
            {!linkedRefs.length && <span className="cxe-vref-empty">连线素材会出现在这里（角色 / 场景 / 图片 / 音频）</span>}
          </div>
          <textarea className="cxe-vnode-ta" rows={8} value={pv}
            placeholder="输入镜头描述：画面主体与动作、场景环境、光线氛围、镜头运动与景别…（空白时可点下方「✦ 生成提示词」）"
            onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
            onChange={e => setNodePrompt(n, e.target.value)} />
          {!String(pv || '').trim() && (
            <button className="cxe-vnode-aip" disabled={busyT} onMouseDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); genPromptInline(n) }}
              title="让写作模型根据节点描述 + 连线的文本 / 角色素材生成一段视频提示词">{busyT ? '生成中…' : '✦ 生成提示词'}</button>
          )}
          <div className="cxe-vnode-bar">
            <button className={'cxe-vchip' + (locked ? ' locked' : '')} title="模型：点一下选中节点，在下方生成器里切换模型 / 画幅 / 分辨率 / 时长"
              onMouseDown={e => e.stopPropagation()} onClick={pickSettings}>{locked ? '🔒 项目方案' : '🎬 自动通道'} ▾</button>
            <button className="cxe-vchip" title="画幅：点一下在下方生成器里修改" onMouseDown={e => e.stopPropagation()} onClick={pickSettings}>{aspect} ▾</button>
            <span className="cxe-vchip">{String(res).toUpperCase()}</span>
            <span className="cxe-vchip">{sec}s</span>
            <span className="cxe-vchip">{linkedRefs.length ? ('全能参考 · ' + linkedRefs.length) : '文生视频'}</span>
            {isShot && <button className="cxe-vchip btn" title="生成本镜静帧画面（同步回分镜台）" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); runShotGen(n) }}>画面</button>}
            <span className="cxe-vnode-sp" />
            <button className="cxe-vnode-round" disabled={busy} title="按当前提示词生成视频（Ctrl+Enter）；结果自动成为新视频节点并连线"
              onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); runVideoFromNode(n) }}>{busy ? <span className="cxe-spin" /> : '↑'}</button>
          </div>
        </div>
        <div className="cxe-vnode-right">
          <div className="cxe-vnode-pvhead">
            <span className="cxe-vnode-tag">{isShot ? '分镜画面' : '样片'}</span>
            <span className="cxe-vnode-sp" />
            {isShot && <button className="cxe-vnode-mini" title="生成 / 重新生成本镜静帧画面" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); runShotGen(n) }}>渲染成片</button>}
            {(hasVideo || imgUrl) && <button className="cxe-vnode-mini" title="下载到本地" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); downloadNode(n) }}>下载</button>}
          </div>
          <div className="cxe-vnode-media">
            {hasVideo ? (
              <video className="cxe-vnode-video" src={n.url} controls playsInline preload="metadata" />
            ) : imgUrl ? (
              <img className="cxe-vnode-img" src={imgUrl} alt="" draggable={false} />
            ) : (
              <div className="cxe-vnode-ph">{isShot ? ('镜头 ' + String(n.idx || 0).padStart(2, '0')) : '▶ 视频节点'}<span>{isShot ? '还没有画面：点右上「渲染成片」或下方「↑」生成视频' : '写提示词后点下方「↑」生成视频'}</span></div>
            )}
          </div>
          <div className="cxe-vnode-meta">
            <span>{n.name || (isShot ? ('镜头 ' + String(n.idx || 0).padStart(2, '0')) : '视频')}</span>
            {isShot && n.scene ? <span>· {n.scene}</span> : null}
            {isShot && n.shotSize ? <span>· {n.shotSize}</span> : null}
          </div>
        </div>
      </div>
    )
  }

  const tagMap = { text: '文本', image: '图片', video: '视频', audio: '音频', subject: '主体', script: '剧本', shot: '分镜', director3d: '3D导演台', folder: '目录', projectref: '项目引用' }
  const tagIcon = { text: 'T', image: '▧', video: '▶', audio: '♪', subject: '◎', script: '✎', shot: '▤', director3d: '◈', folder: '▣', projectref: '❐' }
  const nodeBody = (n) => {
    if (n.type === 'folder') return (
      <div className="cxe-folder">
        <span className="cxe-folder-ic">{n.folderKind === 'project' ? '🗂' : n.folderKind === 'segment' ? '📑' : '🎬'}</span>
        <div className="cxe-folder-meta">
          <div className="cxe-folder-kind">{n.folderKind === 'project' ? '项目目录' : n.folderKind === 'segment' ? '分段目录' : '分集目录'}</div>
          <div className="cxe-folder-desc">{n.desc || ''}</div>
          <div className="cxe-folder-tip">双击或点「打开」进入下一层</div>
        </div>
        <button className="cxe-folder-open" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); if (n.target) cvOpen(n.target) }}>打开 →</button>
      </div>
    )
    if (n.type === 'projectref') return (
      <div className="cxe-pref">
        <div className="cxe-pref-tag">项目引用</div>
        <div className="cxe-pref-name">{n.name || '项目'}</div>
        <div className="cxe-pref-desc">{n.desc || ''}</div>
        <div className="cxe-pref-note">只读引用 · 不可再进入（点右侧各集目录进入该集画布）</div>
      </div>
    )
    if (n.type === 'subject') return (
      <div className="cxe-subj">
        <div className="cxe-subj-nrow">
          <span className="cxe-subj-at">@ {n.name || '主体'}</span>
          <button className="cxe-subj-edit" title="重命名主体" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setSubjRename(n.id) }}>✎</button>
        </div>
        {subjRename === n.id && (
          <input className="cxe-subj-ninput" autoFocus value={n.name || ''} placeholder="主体名称"
            onChange={e => setNodes(ns => ns.map(x => x.id === n.id ? { ...x, name: e.target.value } : x))}
            onBlur={() => setSubjRename(null)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); setSubjRename(null) } }}
            onMouseDown={e => e.stopPropagation()} />
        )}
        <input className="cxe-subj-desc" value={n.desc || ''} placeholder="添加描述…"
          onChange={e => setNodes(ns => ns.map(x => x.id === n.id ? { ...x, desc: e.target.value } : x))}
          onMouseDown={e => e.stopPropagation()} />
        <div className="cxe-subj-panel">
          {n.thumb && <img className="cxe-subj-img" src={n.thumb} alt="" draggable={false} onClick={e => { e.stopPropagation(); setPreview(n.thumb) }} />}
          <div className="cxe-subj-acts">
            <button className="cxe-subj-act" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setSubjModal({ mode: 'gen', node: n }) }}><i>✦</i>生成新角色</button>
            <button className="cxe-subj-act" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setSubjModal({ mode: 'import', node: n }) }}><i>▣</i>导入主体</button>
            <button className="cxe-subj-act" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setSubjMenu({ nodeId: n.id, x: e.clientX, y: e.clientY }) }}><i>＋</i>添加素材</button>
          </div>
        </div>
      </div>
    )
    if (n.type === 'text') {
      if (n.readonly) return (
        <div className="cxe-node-textview cxe-ro-text" title="只读引用：点击查看全文">
          {(n.text || '').trim() ? <span className="txt">{n.text}</span> : <span className="cxe-ph-s">（空）</span>}
        </div>
      )
      if (textEdit === n.id) return (
        <textarea className="cxe-node-text" autoFocus placeholder="输入文本…" value={n.text || ''}
          onMouseDown={e => e.stopPropagation()}
          onChange={e => setNodes(ns => ns.map(x => x.id === n.id ? { ...x, text: e.target.value } : x))}
          onBlur={() => setTextEdit(null)}
          onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setTextEdit(null) } }} />
      )
      return (
        <div className="cxe-node-textview" onDoubleClick={e => { e.stopPropagation(); setTextEdit(n.id) }}>
          {(n.text || '').trim() ? <span className="txt">{n.text}</span> : <span className="cxe-ph-s">双击编辑文本</span>}
        </div>
      )
    }
    if (n.type === 'image') return n.url ? <img className="cxe-node-img" src={n.url} alt="" draggable={false} /> : (
      <div className="cxe-node-ph cxe-empty-node">
        <svg className="cxe-ph-svg" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <circle cx="8.5" cy="9.5" r="1.6" />
          <path d="M4 17.5l5-4.2 3.5 2.6L16 12.5l4 4" />
        </svg>
      </div>
    )
    if (n.type === 'subject') return null
    if (n.type === 'audio') return n.url
      ? <audio className="cxe-node-audio" src={n.url} controls preload="metadata" />
      : <div className="cxe-node-ph">♪ 音频节点<span>连接文本节点后点「生成配乐 / 音效」</span></div>
    if (n.type === 'video') return renderVideoNode(n)
    if (n.type === 'script') return (
      <div className="cxe-node-script">
        <div className="cxe-nsc-t">{n.title || '剧本'}</div>
        <div className="cxe-nsc-x">{n.text || '（空剧本）'}</div>
      </div>
    )
    if (n.type === 'shot') return renderVideoNode(n)
    if (n.type === 'director3d') return (
      <div className="cxe-d3n">
        <div className="cxe-d3n-ic">◈</div>
        <div className="cxe-d3n-t">在 3D 空间中设计角色、机位与镜头</div>
        <button className="cxe-d3n-btn" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setDirector3d(n.id) }}>进入导演台</button>
        {n.scene && ((n.scene.objects || []).length > 0 || (n.scene.cameras || []).length > 1) && <div className="cxe-d3n-meta">{(n.scene.objects || []).length} 对象 · {((n.scene.cameras) || []).length} 机位</div>}
      </div>
    )
    return <div className="cxe-node-ph">暂未接入的节点类型</div>
  }

  const jobOf = (id) => jobs && jobs[id]
  const stop = (e, fn) => (e) => { e.stopPropagation(); fn() }
  const runMoreTool = (n, v) => {
    if (!v) return
    const t = MORE_TOOLS.find(x => x.k === v)
    if (v === 'angles') activateTool(n, 'angles')
    else if (v === 'layers') activateTool(n, 'layers')
    else if (v === 'erase' || v === 'inpaint') setMaskFor(n)
    else if (v === 'crop') setCropFor(n)
    else if (v === 'grid') gridSplit(n, 3, 3)
    else if (v === 'multi') multiSize(n)
    else if (t && t.p) activateTool(n, 'edit', { prompt: t.p, label: t.label + ' · 智能改图' })
    else if (v === 'video') runMediaGen(n, 'video')
    else if (v === 'music') runMediaGen(n, 'music')
    else if (v === 'sfx') runMediaGen(n, 'sfx')
  }
  const applyCinema = (val) => {
    const n = cinemaFor
    setCinemaFor(null)
    if (!n) return
    setNodes(ns => ns.map(x => x.id === n.id ? { ...x, cinema: val } : x))
    setGen(g => ({ ...g, cinema: val }))
    flashTip('已应用 Cinema Kit 参数，点 ↑ 生成时自动拼入提示词')
  }
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') { e.preventDefault(); setSearchQ(''); setSearchOpen(v => !v) }
      if (e.key === 'Escape') { setSearchOpen(false); setHelpOpen(false); setWfOpen(false); setHistOpen(false); setShareOpen(false); setAssetMenu(false); setTopMore(false); setUserMenu(false); setTitleMenu(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (!histOpen) return
    let alive = true
    get('/api/assets').then(a => { if (alive) setHistAssets(Array.isArray(a) ? a.slice(0, 60) : []) }).catch(() => {})
    return () => { alive = false }
  }, [histOpen])
  useEffect(() => {
    if (!searchOpen) return
    let alive = true
    if (!searchModels) get('/api/images/models').then(d => { if (alive) setSearchModels(d) }).catch(() => {})
    if (!searchWfs) get('/api/workflows').then(d => { if (alive) setSearchWfs(Array.isArray(d) ? d : []) }).catch(() => {})
    return () => { alive = false }
  }, [searchOpen])
  const goHome = () => { setActive(null); if (location.hash !== '#/canvas') location.hash = '#/canvas' }
  const openWf = async () => {
    setWfOpen(true); setWfQ('')
    if (!wfList.length) {
      try { const r = await get('/api/workflows'); setWfList(Array.isArray(r) ? r : []) } catch (e) { flashTip('工作流加载失败：' + e.message) }
    }
  }
  const concatVideos = () => {
    const concatJob = jobs && jobs.__concat__
    if (concatJob && concatJob.state === 'running') return
    const vids = nodes.filter(n => n.type === 'video' && n.url).sort((a, b) => (a.x - b.x) || (a.y - b.y))
    const pickedV = vids.filter(n => sel.includes(n.id))
    const use = pickedV.length >= 2 ? pickedV : vids
    if (use.length < 2) { flashTip('至少需要 2 个有画面的视频节点（按从左到右顺序拼接）'); return }
    runConcat(use.map(n => n.url))
  }
  const focusNode = (n) => {
    const el = stageRef.current
    if (n) {
      const sz = nodeSize(n)
      if (el) setPan({ x: Math.round(el.clientWidth / 2 - (n.x + sz.w / 2) * zoom), y: Math.round(el.clientHeight / 2 - (n.y + sz.h / 2) * zoom) })
      setSel([n.id]); setSelNode(n.id)
    }
    setSearchOpen(false); setHistOpen(false)
  }
  const copyText = async (txt, okMsg) => {
    try { await navigator.clipboard.writeText(txt); flashTip(okMsg || '已复制到剪贴板') }
    catch (e) { flashTip('复制失败，请手动复制：' + (e.message || '')) }
  }
  const reorderClip = (id, dir, track) => {
    const list = nodes.filter(n => n.type === track && n.url).slice().sort((a, b) => (a.x - b.x) || (a.y - b.y))
    const i = list.findIndex(x => x.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= list.length) return
    const a = list[i], b = list[j]
    setNodes(ns => ns.map(x => x.id === a.id ? { ...x, x: b.x, y: b.y } : (x.id === b.id ? { ...x, x: a.x, y: a.y } : x)))
  }
  const timelineExport = (urls) => {
    if (!urls || urls.length < 2) { flashTip('至少需要 2 段视频才能拼接导出'); return }
    runConcat(urls)
  }
  const open3d = () => {
    const img = (selNodeObj && selNodeObj.type === 'image' && selNodeObj.url) ? selNodeObj : nodes.slice().reverse().find(x => x.type === 'image' && x.url)
    if (!img) { flashTip('请先生成或选中一张图片，再用 3D 预览'); return }
    setBox3d({ url: img.url, name: img.name || '图片', id: img.id })
  }
  const recentNodes = nodes.filter(n => n.url || (n.text || '').trim()).slice().reverse()
  const SEARCH_CMDS = [
    { ic: '▧', t: '新建图片节点', fn: () => toolAction('image') },
    { ic: 'T', t: '新建文本节点', fn: () => toolAction('text') },
    { ic: '▶', t: '新建视频节点', fn: () => toolAction('video') },
    { ic: '♪', t: '新建音频节点', fn: () => toolAction('audio') },
    { ic: '⇩', t: '导入剧本 / 分镜', fn: openImport },
    { ic: '▦', t: '从资产库选择', fn: () => openAssetPick() },
    { ic: '▤', t: '工作流模板', fn: openWf },
    { ic: '◷', t: '版本快照', fn: () => setVersionsOpen(true) },
    { ic: '⇄', t: '并排对比', fn: () => setCompareOpen(true) },
    { ic: '⤢', t: '适应视图', fn: fitView },
    { ic: '▦', t: '切换网格背景', fn: () => setShowGrid(v => !v) },
    { ic: '⇧', t: '导出 JSON', fn: exportCanvasJSON },
    { ic: '⇩', t: '导入 JSON', fn: importCanvasJSON },
  ]
  const TYPE_CN = { image: '图片', video: '视频', audio: '音频', text: '文本', script: '剧本', shot: '分镜', subject: '主体', director3d: '3D导演台' }
  const applyCrop = async (data) => {
    const n = cropFor
    setCropFor(null)
    if (!n) return
    let url = data
    try { const r = await post('/api/uploads/image', { data, name: 'crop.png' }); if (r && r.url) url = r.url } catch (e) {}
    const sz = nodeSize(n)
    const nid = 'n' + Date.now() + Math.floor(Math.random() * 1000)
    setNodes(ns => [...ns, { id: nid, type: 'image', x: Math.round(n.x + sz.w + 72), y: Math.round(n.y), url, name: (n.name || '图片') + ' · 裁剪' }])
    setEdges(es => [...es, { id: 'e_' + n.id + '_' + nid, from: n.id, to: nid }])
    setSelNode(nid)
    flashTip('裁剪完成，已生成新节点')
  }

  /* 项目层级面包屑：项目画布 › 项目内容 › 单集画布 › 分段画布 */
  const crumbs = (() => {
    const m = /^cv_(root|tree|ep|seg)_/.exec(String(active.id || ''))
    if (!m) return null
    const kind = m[1]
    const p = active.project_id || ''
    const items = []
    if (p) items.push({ lb: '项目画布', goto: 'cv_root_' + p, cur: kind === 'root' })
    if (p) items.push({ lb: '项目内容', goto: 'cv_tree_' + p, cur: kind === 'tree' })
    if (kind === 'ep' || kind === 'seg') {
      let epId = active.id
      let epLb = String(active.title || '单集画布').replace(/\s*·\s*画布$/, '')
      if (kind === 'seg') {
        const scNode = (nodes || []).find(x => x && x.scriptId && x.type !== 'folder')
        const scId = scNode ? scNode.scriptId : ''
        if (scId) {
          epId = 'cv_ep_' + scId
          const epCv = (canvases || []).find(c => c.id === epId)
          epLb = epCv ? String(epCv.title || '').replace(/\s*·\s*画布$/, '') : '单集画布'
        } else epId = ''
      }
      if (epId) items.push({ lb: epLb, goto: epId, cur: kind === 'ep' })
      if (kind === 'seg') items.push({ lb: String(active.title || '分段').replace(/\s*·\s*分段画布$/, ''), goto: '', cur: true })
    }
    return items
  })()
  const [syncing, setSyncing] = useState(false)
  const syncProject = async () => {
    if (syncing) return
    const p = active.project_id || ''
    if (!p) return
    setSyncing(true)
    try {
      await sendProjectToCanvas(p, {})
      const stillThere = cvList().some(c => c.id === active.id)
      if (!stillThere) {
        flashTip('这一集 / 这一段已不存在，已清理并返回项目画布')
        cvOpen('cv_root_' + p)
      } else {
        setNodes(cvNodes(active.id)); setEdges(cvEdges(active.id)); setSel([]); setNodeCtx(null); setAddMenu(null)
        flashTip('已同步：刷新剧本 / 分段 / 分镜 / 素材节点，清理已删除的目录与分镜（手动加的节点保留）')
      }
    } catch (e) { flashTip('同步失败：' + (e.message || e)) }
    setSyncing(false)
  }
  /* 视图切换：从分镜时间线切回自由画布时，先等待时间线保存队列 flush（含防抖修改），再从服务端拉取当前画布节点，
     把服务端最新的分镜节点（nh_*，含时间线新建/删除/字段同步）合并进本地节点：
     - 保留本地其它节点（如时间线模式期间后台生成的结果节点）及其连线；
     - 分镜节点以服务端为准，已删除的不再保留。
     不再无条件调用 sendProjectToCanvas 全项目四层同步；原「⟳ 同步项目」按钮保持不动 */
  const switchViewMode = async (next) => {
    if (next === viewMode) return
    if (viewMode === 'timeline' && next === 'board') {
      try { await (timelineApiRef.current && timelineApiRef.current.flush && timelineApiRef.current.flush()) } catch (e) {}
      try {
        const r = await get('/api/canvases/' + encodeURIComponent(active.id))
        if (r && Array.isArray(r.nodes)) {
          const srvNodes = r.nodes
          const srvEdges = Array.isArray(r.edges) ? r.edges : []
          const local = nodesEdgesRef.current || { nodes: [], edges: [] }
          const isShotNode = (n) => !!(n && (n.type === 'shot' || String(n.id || '').startsWith('nh_')))
          const srvShot = new Map()
          srvNodes.forEach(n => { if (isShotNode(n)) srvShot.set(n.id, n) })
          const mergedNodes = []
          const seen = new Set()
          const shotIds = new Set()
          ;(local.nodes || []).forEach(n => {
            if (!n || !n.id || seen.has(n.id)) return
            if (isShotNode(n)) {
              const sn = srvShot.get(n.id)
              if (sn) { mergedNodes.push({ ...sn, x: (n.x != null ? n.x : sn.x), y: (n.y != null ? n.y : sn.y) }); seen.add(n.id); shotIds.add(n.id) }
              return
            }
            mergedNodes.push(n); seen.add(n.id)
          })
          srvNodes.forEach(n => {
            if (!n || !n.id || seen.has(n.id)) return
            mergedNodes.push(n); seen.add(n.id)
            if (isShotNode(n)) shotIds.add(n.id)
          })
          const ek = (e) => String(e.from) + '>' + String(e.to)
          const srvEK = new Set(srvEdges.filter(Boolean).map(ek))
          const mergedEdges = []
          const eseen = new Set()
          ;(local.edges || []).forEach(e => {
            if (!e || !seen.has(e.from) || !seen.has(e.to)) return
            const k = ek(e)
            if (eseen.has(k)) return
            /* 与分镜节点相连的连线以服务端为准（时间线可能已清理或迁移） */
            if ((shotIds.has(e.from) || shotIds.has(e.to)) && !srvEK.has(k)) return
            eseen.add(k); mergedEdges.push(e)
          })
          srvEdges.forEach(e => {
            if (!e || !seen.has(e.from) || !seen.has(e.to)) return
            const k = ek(e)
            if (eseen.has(k)) return
            eseen.add(k); mergedEdges.push(e)
          })
          try {
            if (histRef && histRef.current) histRef.current.last = JSON.stringify({ nodes: mergedNodes, edges: mergedEdges })
          } catch (e2) {}
          setNodes(mergedNodes); setEdges(mergedEdges); setSel([]); setSelNode(null); setNodeCtx(null); setAddMenu(null)
          /* 直接落盘（本地 + 服务端），保存后台生成结果节点与分镜同步结果 */
          try { cvSave(active.id, mergedNodes, mergedEdges) } catch (e3) {}
        }
      } catch (e) {}
    }
    setViewMode(next)
  }
  /* 三视图 / 多角度：弹窗编辑提示词 → 生成结果自动连线并放到附近空白处 */
  const openAngles = (n) => { setMenu(''); setAnglesFor({ node: n, prompt: ANGLES_PRESETS[0][1] }) }
  const submitAngles = () => {
    const a = anglesFor
    if (!a) return
    setAnglesFor(null)
    runOp(a.node, 'angles', { prompt: String(a.prompt || '').trim(), label: '三视图' })
  }
  return (
    <div className="page cxe">
      <input ref={uploadRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={e => { onUploadNode(e.target.files); e.target.value = '' }} />
      <div className="cxe-topi">
        <div className="cxe-topi-l">
          <button className="cxe-topi-back" title="返回画布首页" onClick={goHome}>←</button>
          <img className="cxe-topi-logo" src="/favicon.svg" alt="" draggable="false" onClick={goHome} />
          {crumbs && crumbs.length > 0 && (
            <div className="cxe-crumbs">
              {crumbs.map((it, i) => (
                <React.Fragment key={i}>
                  {i > 0 && <span className="cxe-crumb-sep">›</span>}
                  {it.cur ? <span className="cxe-crumb cur" title="当前画布">{it.lb}</span> : <button className="cxe-crumb" title="切换到该层画布" onClick={() => cvOpen(it.goto)}>{it.lb}</button>}
                </React.Fragment>
              ))}
            </div>
          )}
          {crumbs && crumbs.length > 0 && (
            <button className="cxe-crumb-sync" disabled={syncing} title="同步项目内容：刷新剧本 / 分段 / 分镜 / 素材节点，并清理已删除的目录与分镜（保留你手动添加的节点）" onClick={syncProject}>{syncing ? '同步中…' : '⟳ 同步项目'}</button>
          )}
          <div className="cxe-topi-tw" onMouseLeave={() => setTitleMenu(false)}>
            <input className="cxe-topi-title" value={active.title}
              onChange={e => {
                const t = e.target.value
                setActive({ ...active, title: t })
                if (active.draft) return
                cvRename(active.id, t)
                saveCanvases(canvases.map(c => c.id === active.id ? { ...c, title: t } : c))
              }} />
            <button className={'cxe-topi-chev' + (titleMenu ? ' on' : '')} title="画布菜单" onClick={() => setTitleMenu(v => !v)}>▾</button>
            {titleMenu && (
              <div className="cxe-topi-menu left" onMouseDown={e => e.stopPropagation()}>
                <button onClick={() => { setTitleMenu(false); goHome() }}>← 返回画布首页</button>
                <button onClick={() => { setTitleMenu(false); setVersionsOpen(true) }}>◷ 版本快照</button>
                <button onClick={() => { setTitleMenu(false); setShareOpen(true) }}>↗ 分享 / 复制链接</button>
              </div>
            )}
          </div>
          <div className="cxe-topi-aw" onMouseLeave={() => setAssetMenu(false)}>
            <button className={'cxe-topi-btn ghost' + (assetMenu ? ' on' : '')} title="资产管理：导入 / 上传 / 资产库 / 导出" onClick={() => setAssetMenu(v => !v)}>▦ 资产管理</button>
            {assetMenu && (
              <div className="cxe-topi-menu left wide" onMouseDown={e => e.stopPropagation()}>
                <button onClick={() => { setAssetMenu(false); openImport() }}>⇩ 导入剧本 / 分镜</button>
                <button onClick={() => { setAssetMenu(false); openAssetPick() }}>▦ 从资产库选择</button>
                <button onClick={() => { setAssetMenu(false); pendingPosRef.current = null; uploadRef.current?.click() }}>⇪ 本地上传</button>
                <button onClick={() => { setAssetMenu(false); openWf() }}>▤ 工作流模板</button>
                <div className="sep" />
                <button onClick={() => { setAssetMenu(false); setVersionsOpen(true) }}>◷ 版本快照</button>
                <button onClick={() => { setAssetMenu(false); setCompareOpen(true) }}>⇄ 并排对比</button>
                <button onClick={() => { setAssetMenu(false); concatVideos() }}>🎞 拼接导出视频</button>
                <div className="sep" />
                <button onClick={() => { setAssetMenu(false); exportCanvasJSON() }}>⇧ 导出 JSON</button>
                <button onClick={() => { setAssetMenu(false); importCanvasJSON() }}>⇩ 导入 JSON</button>
              </div>
            )}
          </div>
          <span className="cxe-topi-div" />
          <span className="cxe-topi-meta">{nodes.length} 节点{sel.length > 1 ? ` · 已选 ${sel.length}` : ''} · 已保存</span>
        </div>
        <div className="cxe-topi-r">
          <div className="cxe-viewswitch" role="tablist" aria-label="画布视图切换">
            <button role="tab" aria-selected={viewMode === 'board'} className={viewMode === 'board' ? 'on' : ''} onClick={() => switchViewMode('board')} title="自由画布：项目四层节点画布">自由画布</button>
            <button role="tab" aria-selected={viewMode === 'timeline'} className={viewMode === 'timeline' ? 'on' : ''} onClick={() => switchViewMode('timeline')} title="分镜时间线画布：卡片式时间线，与项目分镜互通">分镜时间线</button>
          </div>
          <div className="cxe-topi-pill">
            <button className="cxe-topi-ic" title="搜索节点与功能 (Ctrl+K)" onClick={() => { setSearchQ(''); setSearchOpen(true) }}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>
            </button>
            <button className={'cxe-topi-ic' + (histOpen ? ' on' : '')} title="生成历史" onClick={() => setHistOpen(v => !v)}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
            </button>
          </div>
          <div className="cxe-topi-more-wrap" onMouseLeave={() => setShareOpen(false)}>
            <button className={'cxe-topi-btn share' + (shareOpen ? ' on' : '')} onClick={() => setShareOpen(v => !v)} title="分享画布">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v7h16v-7" /><path d="M12 15V4" /><path d="M7.5 8.5 12 4l4.5 4.5" /></svg>分享
            </button>
            {shareOpen && (
              <div className="cxe-topi-menu" onMouseDown={e => e.stopPropagation()}>
                <button onClick={() => { setShareOpen(false); copyText(location.href, '已复制画布链接') }}>🔗 复制画布链接</button>
                <button onClick={() => { setShareOpen(false); copyText(JSON.stringify({ title: active.title, nodes, edges }), '已复制画布内容（JSON）') }}>⧉ 复制画布内容</button>
                <button onClick={() => { setShareOpen(false); exportCanvasJSON() }}>⇧ 导出 JSON 文件</button>
              </div>
            )}
          </div>
          <div className="cxe-topi-more-wrap" onMouseLeave={() => setTopMore(false)}>
            <button className={'cxe-topi-btn icon' + (topMore ? ' on' : '')} title="更多操作" onClick={() => setTopMore(v => !v)}>⋯</button>
            {topMore && (
              <div className="cxe-topi-menu" onMouseDown={e => e.stopPropagation()}>
                <button onClick={() => { setTopMore(false); fitView() }}>⤢ 适应视图</button>
                <button onClick={() => { setTopMore(false); setShowGrid(v => !v) }}>▦ {showGrid ? '隐藏' : '显示'}网格背景</button>
                <button onClick={() => { setTopMore(false); setHelpOpen(true) }}>? 快捷键与帮助</button>
                <div className="sep" />
                <button onClick={() => { setTopMore(false); setVersionsOpen(true) }}>◷ 版本快照</button>
                <button onClick={() => { setTopMore(false); setCompareOpen(true) }}>⇄ 并排对比</button>
                <button onClick={() => { setTopMore(false); concatVideos() }}>🎞 拼接导出视频</button>
              </div>
            )}
          </div>
          <div className="cxe-topi-pill two">
            <button className="cxe-topi-ic" title="快捷键与帮助" onClick={() => setHelpOpen(true)}>?</button>
            <button className="cxe-topi-ic" title="工作流库" onClick={() => { location.hash = '#/workflows' }}>⌘</button>
          </div>
          <div className="cxe-topi-uw" onMouseLeave={() => setUserMenu(false)}>
            <button className="cxe-topi-user" title="觅映 · 账户" onClick={() => setUserMenu(v => !v)}>
              <span className="cxe-topi-credits">✦ 觅映</span>
              <span className="cxe-topi-av">觅</span>
            </button>
            {userMenu && (
              <div className="cxe-topi-menu" onMouseDown={e => e.stopPropagation()}>
                <button onClick={() => { setUserMenu(false); goHome() }}>▦ 画布首页</button>
                <button onClick={() => { setUserMenu(false); location.hash = '#/workflows' }}>▤ 工作流库</button>
                <button onClick={() => { setUserMenu(false); location.hash = '#/assets' }}>🗂 资产库</button>
                <button onClick={() => { setUserMenu(false); location.hash = '#/home' }}>⌂ 返回主界面</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {viewMode === 'timeline' && (
        <StoryboardTimeline
          canvasId={active.id || ''}
          projectId={active.project_id || ''}
          canvasTitle={active.title || ''}
          apiRef={timelineApiRef}
        />
      )}
      <div className={'cxe-stage' + (showGrid ? '' : ' nogrid')} ref={stageRef} onDoubleClick={onStageDblClick} onContextMenu={onStageCtx}
        onMouseDown={onStageMouseDown}>
        <div className="cxe-grid" />
        <div className="cxe-nodes" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
          <svg className="cxe-links" aria-hidden="true">
            {edges.map(e => {
              const fn = nodes.find(n => n.id === e.from), tn = nodes.find(n => n.id === e.to)
              if (!fn || !tn) return null
              const fs = nodeSize(fn), ts = nodeSize(tn)
              const x1 = fn.x + fs.w, y1 = fn.y + fs.h / 2
              const x2 = tn.x, y2 = tn.y + ts.h / 2
              const dx = Math.max(70, Math.abs(x2 - x1) * 0.45)
              const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
              const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
              const hot = sel.includes(e.from) || sel.includes(e.to)
              return (
                <g key={e.id} className={'cxe-linkg' + (hot ? ' active' : '')}>
                  <path className="cxe-link-hit" d={d} />
                  <path className="cxe-link" d={d} />
                  {hot && <path className="cxe-link-flow" d={d} />}
                  <g className="cxe-cutbtn" transform={`translate(${mx}, ${my})`} onMouseDown={ev => ev.stopPropagation()} onClick={(ev) => { ev.stopPropagation(); setEdges(es => es.filter(x => x.id !== e.id)); flashTip('已剪断连线（节点保留）') }}>
                    <circle r="15" />
                    <text textAnchor="middle" dy="4.5">✂</text>
                  </g>
                </g>
              )
            })}
            {draft && (() => {
              const dx = Math.max(46, Math.abs(draft.x2 - draft.x1) * 0.45)
              const d = `M ${draft.x1} ${draft.y1} C ${draft.x1 + dx} ${draft.y1}, ${draft.x2 - dx} ${draft.y2}, ${draft.x2} ${draft.y2}`
              return (
                <g className="cxe-draftg">
                  <path className="cxe-link draft" d={d} />
                  <circle className="cxe-draftdot" cx={draft.x2} cy={draft.y2} r="5" />
                </g>
              )
            })()}
          </svg>
          {nodes.map(n => {
            const selOne = selNode === n.id
            const selected = sel.includes(n.id)
            const isImg = n.type === 'image' && !!n.url
            const job = jobOf(n.id)
            return (
              <React.Fragment key={n.id}>
                <div data-id={n.id} className={'cxe-node cxe-n-' + n.type + (selected ? ' sel' : '') + (sel.length > 1 && selected ? ' msel' : '') + (n.locked ? ' locked' : '') + (n.readonly ? ' ro' : '')}
                  style={{ left: n.x, top: n.y, background: n.bg || undefined }}
                  onMouseDown={(e) => { if (n.readonly) { e.stopPropagation(); return } onNodeMouseDown(e, n) }}
                  onClick={(e) => { if (n.readonly) { e.stopPropagation(); setTextView(n) } }}
                  onDoubleClick={e => { if (n.readonly) { e.stopPropagation(); setTextView(n); return } if (n.type === 'folder' && n.target) { e.stopPropagation(); cvOpen(n.target) } }}
                  onMouseEnter={() => keepHover(n.id)} onMouseLeave={leaveHover}
                  onContextMenu={e => { e.preventDefault(); e.stopPropagation() }}>
                  {n.locked && <div className="cxe-lockdot" title="已锁定" />}
                  <div className="cxe-node-head">
                    <span className="cxe-node-tag">{tagIcon[n.type] || '◇'}</span>
                    {(n.planLocked || n.source === 'studio') && <span className="cxe-node-lock" title="来自项目 / 短剧工作室：生成参数跟随项目创作方案">🔒</span>}
                    {n.readonly ? (
                      <>
                        <span className="cxe-node-name">{n.name || '未命名'}</span>
                        <span className="cxe-node-ref" title="项目资料引用（只读）：点击查看全文，可重新发送 / 同步项目刷新">只读引用</span>
                      </>
                    ) : nameEdit === n.id ? (
                      <input className="cxe-node-name-in" autoFocus value={n.name || ''} placeholder="输入名称…" title="回车保存，Esc 取消"
                        onFocus={e => e.target.select()}
                        onChange={e => setNodes(ns => ns.map(x => x.id === n.id ? { ...x, name: e.target.value } : x))}
                        onBlur={() => setNameEdit(null)}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); setNameEdit(null) } }}
                        onMouseDown={e => e.stopPropagation()} />
                    ) : (
                      <>
                        <span className={'cxe-node-name' + (n.name ? '' : ' ph')} title="双击重命名节点"
                          onDoubleClick={e => { e.stopPropagation(); setNameEdit(n.id) }}>{n.name || '未命名'}</span>
                        <button className="cxe-node-edit" title="重命名节点" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setNameEdit(n.id) }}>✎</button>
                      </>
                    )}
                    {(!n.readonly && n.type !== 'folder' && n.type !== 'projectref') && <button className="cxe-node-add" title="添加相连节点" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setAddMenu({ nodeId: n.id, side: 'after' }) }}>＋</button>}
                  </div>
                  {nodeBody(n)}
                  {job && (
                    <div className={'cxe-job ' + job.state} onClick={(e) => { e.stopPropagation(); if (job.state === 'error') clearJob(n.id) }}
                      title={job.error || job.label}>
                      {job.state === 'running'
                        ? <><span className="cxe-spin" /> {job.label} {job.progress ? Math.round(job.progress) + '%' : '…'}</>
                        : <>{job.label}失败：{String(job.error || '').slice(0, 36)} ✕</>}
                    </div>
                  )}
                  {!n.readonly && <span className="cxe-port in" title="输入端口" />}
                  {!n.readonly && <span className="cxe-port out" title="按住拖到另一个节点，建立连线" onMouseDown={e => startLink(e, n)} />}
                </div>
                {selOne && !dragging && !n.readonly && !(n.type === 'image' && !n.url) && (
                  <div className="cxe-selbar" style={{ left: n.x + nodeSize(n).w / 2, top: n.y - 104, transform: 'translateX(-50%)' }} onMouseDown={e => e.stopPropagation()}>
                    {isImg ? (
                      <>
                        <button className="cxe-sb main" title="基于这张图按描述修改（下方生成器切为改图模式）" onClick={() => { setMenu(''); activateTool(n, 'edit') }}>✦ 智能改图</button>
                        <button className="cxe-sb" title="生成同一角色 / 物体的三视图设定（弹窗编辑 → 生成结果自动连线，放在附近空白处）" onClick={() => openAngles(n)}>◎ 三视图</button>
                        <button className="cxe-sb" title="21:9 超宽全景扩展" onClick={() => { setMenu(''); activateTool(n, 'panorama') }}>⛰ 全景</button>
                        <button className="cxe-sb" title="按画幅向外扩展并补全场景" onClick={() => { setMenu(''); activateTool(n, 'outpaint') }}>◫ 扩图</button>
                        <button className="cxe-sb" title="4x-UltraSharp 超清放大" onClick={() => { setMenu(''); activateTool(n, 'upscale') }}>⤢ 超清</button>
                        <button className="cxe-sb" title="BiRefNet 抠图去背景" onClick={() => { setMenu(''); activateTool(n, 'cutout') }}>✂ 抠图</button>
                        <div className="cxe-sb-menuwrap" onMouseLeave={() => setMenu('')}>
                          <button className={'cxe-sb' + (menu === 'preset' ? ' on' : '')} onClick={() => setMenu(menu === 'preset' ? '' : 'preset')}>⊞ 预设 ▾</button>
                          {menu === 'preset' && (
                            <div className="cxe-sb-drop">
                              <div className="cxe-sbd-t">预设</div>
                              {PRESET_LIST.map(p => (
                                <button key={p.k} className="cxe-sbd-i" onClick={() => { setMenu(''); activateTool(n, 'edit', { prompt: p.p, label: '预设 · ' + p.label }) }}>
                                  <i>{p.ic}</i><span><b>{p.label}</b><em>{p.p.slice(0, 26)}…</em></span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="cxe-sb-menuwrap" onMouseLeave={() => setMenu('')}>
                          <button className={'cxe-sb' + (menu === 'more' || menu === 'marketing' ? ' on' : '')} onClick={() => setMenu(menu === 'more' ? '' : 'more')}>⋯ 更多工具 ▾</button>
                          {menu === 'more' && (
                            <div className="cxe-sb-drop wide">
                              <div className="cxe-sbd-t">更多工具</div>
                              <div className="cxe-sbd-grid">
                                {MORE_TOOLS.map(t => (
                                  <button key={t.k} className="cxe-sbd-more" title={t.desc} onClick={() => { if (t.k === 'marketing') { setMenu('marketing'); return } setMenu(''); runMoreTool(n, t.k) }}>
                                    <i>{t.ic}</i><span><b>{t.label}</b><em>{t.desc}</em></span>
                                  </button>
                                ))}
                              </div>
                              <div className="cxe-sbd-foot">
                                <button onClick={() => { setMenu(''); runMediaGen(n, 'video') }}>🎬 生成视频</button>
                                <button onClick={() => { setMenu(''); runMediaGen(n, 'music') }}>♪ 配乐</button>
                                <button onClick={() => { setMenu(''); runMediaGen(n, 'sfx') }}>🔊 音效</button>
                              </div>
                            </div>
                          )}
                          {menu === 'marketing' && (
                            <div className="cxe-sb-drop">
                              <div className="cxe-sbd-t">营销预设</div>
                              <button className="cxe-sbd-back" onClick={() => setMenu('more')}>← 返回更多工具</button>
                              {MARKETING_PRESETS.map(p => (
                                <button key={p.label} className="cxe-sbd-i" onClick={() => { setMenu(''); activateTool(n, 'edit', { prompt: p.p, label: '营销 · ' + p.label }) }}>
                                  <i>⌂</i><span><b>{p.label}</b><em>{p.p.slice(0, 24)}…</em></span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <button className={'cxe-sb' + (n.cinema ? ' on' : '')} title="Cinema Kit：相机（机型/镜头/焦段/光圈）+ 配色 + 风格" onClick={() => { setMenu(''); setCinemaFor(n) }}>🎥 Cinema</button>
                        <span className="cxe-sbsep" />
                        <button className="cxe-sb ic" title="全屏预览" onClick={() => setPreview(n.url)}>⛶</button>
                        <button className="cxe-sb ic" title="下载图片" onClick={() => downloadNode(n)}>⬇</button>
                        <button className="cxe-sb ic" title="复制节点" onClick={() => cloneNode(n)}>⧉</button>
                        <button className="cxe-sb ic" title="并排对比" onClick={() => setCompareOpen(true)}>⇄</button>
                        <button className="cxe-sb ic danger" title="删除节点" onClick={() => delNode(n.id)}>✕</button>
                      </>
                    ) : n.type === 'video' ? (
                      <>
                        <button className="cxe-sb main2" onClick={() => runMediaGen(n, 'video')}>{n.url ? '▶ 重新生成视频' : '▶ 生成视频'}</button>
                        {n.url && <span className="cxe-sb-tag">视频 {n.name || ''}</span>}
                        {n.url && <button className="cxe-sb ic" title="全屏预览" onClick={() => setPreview(n.url)}>⛶</button>}
                        {n.url && <button className="cxe-sb ic" title="下载视频" onClick={() => downloadNode(n)}>⬇</button>}
                        {n.url && <button className="cxe-sb" title="用当前视频拆成首尾帧继续生成新视频（如需重拍）" onClick={() => runMediaGen(n, 'video')}>⟳ 重拍</button>}
                        <button className="cxe-sb ic" title="复制节点" onClick={() => cloneNode(n)}>⧉</button>
                        <button className="cxe-sb ic danger" title="删除节点" onClick={() => delNode(n.id)}>✕</button>
                      </>
                    ) : n.type === 'audio' ? (
                      <>
                        <button className="cxe-sb main2" onClick={() => runMediaGen(n, 'music')}>{n.url ? '♪ 重新生成配乐' : '♪ 配乐'}</button>
                        <button className="cxe-sb" onClick={() => runMediaGen(n, 'sfx')}>🔊 {n.url ? '重新生成音效' : '音效'}</button>
                        {n.url && <span className="cxe-sb-tag">音频 {n.name || ''}</span>}
                        <button className="cxe-sb ic" title="复制节点" onClick={() => cloneNode(n)}>⧉</button>
                        {n.url && <button className="cxe-sb ic" title="下载音频" onClick={() => downloadNode(n)}>⬇</button>}
                        <button className="cxe-sb ic danger" title="删除节点" onClick={() => delNode(n.id)}>✕</button>
                      </>
                    ) : n.type === 'text' ? (
                      <>
                        <select className="cxe-sb-sel" value="" title="节点背景色" onChange={e => { const v = e.target.value; setNodes(ns => ns.map(x => x.id === n.id ? { ...x, bg: v || undefined } : x)); e.target.value = '' }}>
                          <option value="">◧ 背景色 ▾</option>
                          <option value="#1f2127">深灰</option>
                          <option value="#232a3f">蓝灰</option>
                          <option value="#23302b">墨绿</option>
                          <option value="#33282a">暖棕</option>
                          <option value="#2c2440">暗紫</option>
                        </select>
                        <button className="cxe-sb ic" title="展开全屏编辑" onClick={() => setExpandFor(n)}>⤢</button>
                        <button className="cxe-sb ic" title="下载文本" onClick={() => downloadText(n)}>⬇</button>
                        <span className="cxe-sbsep" />
                        <button className="cxe-sb main2" title="用这条提示词生成图片（有上游图片则作为参考）" onClick={() => runFromNode(n)}>▶ 生成图片</button>
                        <button className="cxe-sb ic" title="用这条提示词生成视频" onClick={() => runMediaGen(n, 'video')}>🎬</button>
                        <button className="cxe-sb ic" title="生成配乐（ACE-Step 1.5）" onClick={() => runMediaGen(n, 'music')}>♪</button>
                        <button className="cxe-sb ic" title="生成音效 / 环境音（Stable Audio 3）" onClick={() => runMediaGen(n, 'sfx')}>🔊</button>
                        <span className="cxe-sbsep" />
                        <button className="cxe-sb ic danger" title="删除节点" onClick={() => delNode(n.id)}>✕</button>
                      </>
                    ) : (
                      <>
                        <span className="cxe-sb-tag">{tagMap[n.type] || '节点'}节点</span>
                        {n.type === 'script' && <button className="cxe-sb main2" title="调用大模型把剧本拆成分镜，并排入画布" onClick={() => runScriptGen(n)}>✂ 一键生成分镜</button>}
                        {n.type === 'script' && <button className="cxe-sb" title="打开短剧工作室" onClick={() => { location.hash = '#/scripts' }}>↗ 剧本</button>}
                        {n.type === 'shot' && <button className="cxe-sb main2" title="生成该镜头的画面，同步回分镜台，并在画布上生成图片节点" onClick={() => runShotGen(n)}>▶ 生成画面</button>}
                        {n.type === 'director3d' && <button className="cxe-sb main2" title="打开 3D 导演台" onClick={() => setDirector3d(n.id)}>◈ 进入导演台</button>}
                        {n.type === 'shot' && <button className="cxe-sb" title="用镜头首帧 + 连线参考图生成视频（与下方生成器一致）" onClick={() => runMediaGen(n, 'video')}>🎬 视频</button>}
                        {n.type === 'shot' && n.thumb && <button className="cxe-sb ic" title="全屏预览分镜画面" onClick={() => setPreview(n.thumb)}>⛶</button>}
                        {n.type === 'shot' && n.thumb && <button className="cxe-sb ic" title="下载分镜画面" onClick={() => downloadNode(n)}>⬇</button>}
                        {n.type === 'shot' && <button className="cxe-sb" title="打开分镜台" onClick={() => { location.hash = '#/storyboard' }}>↗ 分镜台</button>}
                        {n.type === 'folder' && <button className="cxe-sb main2" title="进入这个目录画布" onClick={() => { if (n.target) cvOpen(n.target) }}>打开目录 →</button>}
                        {(n.type !== 'folder' && n.type !== 'projectref') && <button className="cxe-sb ic" title="复制节点" onClick={() => cloneNode(n)}>⧉</button>}
                        {(n.type !== 'folder' && n.type !== 'projectref') && <button className="cxe-sb ic danger" title="删除节点" onClick={() => delNode(n.id)}>✕</button>}
                      </>
                    )}
                  </div>
                )}
                {!n.readonly && (() => {
                  const sz = nodeSize(n)
                  const show = !dragging && (selOne || hoverId === n.id || (draft && draft.fromId === n.id))
                  return (
                    <>
                      <button className={'cxe-addbtn before' + (show ? ' show' : '')} style={{ left: n.x - 48, top: n.y + sz.h / 2 - 16 }}
                        title="单击选节点类型；按住拖出连线到另一个节点，或拖到空白处新建相连节点（上游）"
                        onMouseEnter={() => keepHover(n.id)} onMouseLeave={leaveHover}
                        onMouseDown={e => startConnect(e, n, 'before')}><span>+</span></button>
                      <button className={'cxe-addbtn after' + (show ? ' show' : '')} style={{ left: n.x + sz.w + 12, top: n.y + sz.h / 2 - 16 }}
                        title="单击选节点类型；按住拖出连线到另一个节点，或拖到空白处新建相连节点（下游）"
                        onMouseEnter={() => keepHover(n.id)} onMouseLeave={leaveHover}
                        onMouseDown={e => startConnect(e, n, 'after')}><span>+</span></button>
                    </>
                  )
                })()}
              </React.Fragment>
            )
          })}
          {addMenu && (() => {
            const m = addMenu
            const sn = nodes.find(x => x.id === m.nodeId)
            if (!sn) return null
            const sz = nodeSize(sn)
            const left = m.dropX != null ? (m.side === 'after' ? m.dropX + 14 : m.dropX - 190) : (m.side === 'after' ? sn.x + sz.w + 62 : sn.x - 198 - 62)
            const top = m.dropY != null ? m.dropY - 64 : sn.y + sz.h / 2 - 64
            return (
              <div className={'cxe-addmenu ' + m.side} style={{ left, top }} onMouseDown={e => e.stopPropagation()} onMouseLeave={() => setAddMenu(null)}>
                <div className="cxe-am-t">{m.side === 'before' ? '在上游添加' : '在下游添加'}{m.dropX != null ? '（新建在落点）' : ''}</div>
                {[['image', '▧', '图片'], ['video', '▶', '视频'], ['audio', '♪', '音频'], ['text', 'T', '文本']].map(([k, ic, lb]) => (
                  <button key={k} className="cxe-am-i" onClick={() => addConnectedNode(m.nodeId, m.side, k)}><i>{ic}</i>{lb}</button>
                ))}
              </div>
            )
          })()}
        </div>

          {nodeCtx && (() => {
            const nc = nodeCtx
            const n = nodes.find(x => x.id === nc.nodeId)
            if (!n) return null
            const close = () => setNodeCtx(null)
            const isImg = n.type === 'image' && !!n.url
            const hasUrl = !!n.url
            const item = (ic, label, fn, opt) => (
              <button key={label} className={'cxe-ncm-i' + (opt && opt.danger ? ' danger' : '')} disabled={opt && opt.disabled}
                onClick={() => { close(); fn() }}>
                <i>{ic}</i><span>{label}</span>{opt && opt.kbd && <em>{opt.kbd}</em>}
              </button>
            )
            return (
              <div className="cxe-node-menu" style={{ left: Math.min(nc.sx, window.innerWidth - 236), top: Math.min(nc.sy, window.innerHeight - 460) }}
                onMouseDown={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
                <div className="cxe-ncm-h"><b>{tagMap[n.type] || '节点'}</b><span>{n.name || '未命名'}</span></div>
                {n.type === 'image' && (
                  <>
                    {isImg && item('✦', '智能改图', () => activateTool(n, 'edit'), { kbd: 'AI' })}
                    {item('◎', '在下方生成 / 编辑提示词', () => setSel([n.id]))}
                    <div className="cxe-ncm-sep" />
                  </>
                )}
                {n.type === 'folder' && item('▶', '打开目录画布', () => { if (n.target) cvOpen(n.target) })}
                {item('⊕', '在左侧添加相连节点', () => setAddMenu({ nodeId: n.id, side: 'before' }))}
                {item('⊕', '在右侧添加相连节点', () => setAddMenu({ nodeId: n.id, side: 'after' }))}
                <div className="cxe-ncm-sep" />
                {item('⧉', '复制节点', () => cloneNode(n), { kbd: 'Ctrl+D' })}
                {hasUrl && item('⛶', '全屏预览', () => setPreview(n.url))}
                {hasUrl && item('↓', '下载', () => downloadNode(n))}
                {n.type === 'image' && item('⇄', '并排对比', () => { setSel([n.id]); setCompareOpen(true) })}
                {item('▤', '版本快照', () => setVersionsOpen(true))}
                {item('⬆', '置顶', () => { setSel([n.id]); layerSelected(true) })}
                {item('⬇', '置底', () => { setSel([n.id]); layerSelected(false) })}
                <div className="cxe-ncm-sep" />
                {(n.type !== 'folder' && n.type !== 'projectref') && item('✕', '删除节点', () => delNode(n.id), { danger: true, kbd: 'Del' })}
              </div>
            )
          })()}

        {marquee && <div className="cxe-marquee" style={{ left: marquee.x1, top: marquee.y1, width: marquee.x2 - marquee.x1, height: marquee.y2 - marquee.y1 }} />}

        {sel.length >= 2 && (
          <div className="cxe-aligntool" onMouseDown={e => e.stopPropagation()}>
            <span className="cxe-at-t">已选 {sel.length} 个</span>
            <button title="左对齐" onClick={() => alignSel('left')}>⇤</button>
            <button title="水平居中" onClick={() => alignSel('hcenter')}>↔</button>
            <button title="右对齐" onClick={() => alignSel('right')}>⇥</button>
            <button title="顶对齐" onClick={() => alignSel('top')}>⤒</button>
            <button title="垂直居中" onClick={() => alignSel('vcenter')}>↕</button>
            <button title="底对齐" onClick={() => alignSel('bottom')}>⤓</button>
            <span className="cxe-at-sep" />
            <button title="水平等距分布（≥3）" onClick={() => distributeSel('h')}>⇹</button>
            <button title="垂直等距分布（≥3）" onClick={() => distributeSel('v')}>⇳</button>
            <span className="cxe-at-sep" />
            <button title="置顶（图层最前）" onClick={() => layerSelected(true)}>◰</button>
            <button title="置底（图层最后）" onClick={() => layerSelected(false)}>◱</button>
            <button title="复制所选 (Ctrl+C)" onClick={() => P.copySelected && P.copySelected()}>⧉</button>
            <button title="副本 (Ctrl+D)" onClick={duplicateSelected}>＋</button>
            <button className="danger" title="删除所选 (Delete)" onClick={deleteSelected}>✕</button>
            <button title="取消选择 (Esc)" onClick={() => P.setSel && P.setSel([])}>取消</button>
          </div>
        )}

        {!nodes.length && (
          <div className="cxe-empty">
            <div className="cxe-hint"><span>双击画布</span><i>✦</i><span>创建节点</span></div>
            <div className="cxe-start">
              {STARTERS.map(s => (
                <div key={s.k} className="cxe-start-card" onClick={() => {
                  if (s.k === '灵感') {
                    setAiOpen(true)
                    setAiMsgs(m => m.length ? m : [{ role: 'assistant', content: '想做什么样的画面或短片？告诉我题材、角色或一句灵感，我来帮你拆成提示词和分镜思路。' }])
                  } else if (s.k === '素材') { pendingPosRef.current = null; uploadRef.current?.click() }
                  else if (s.k === '角色') pickSubjectNode()
                  else if (s.k === '模板') openWf()
                  else startFrom(s.k)
                }}>
                  <CanvasNewFx card />
                  <div className="cxe-start-ic" style={{ background: s.g }}>{s.ic}</div>
                  <div className="cxe-start-t">{s.t}</div>
                  <div className="cxe-start-s">{s.s}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="cxe-rail">
          <div className="cxe-rail-icons">
              {orderedTools.map(t => <button key={t.k} className={'cxe-ric' + ((t.k === 'image' || t.k === 'video' || t.k === 'audio' || t.k === 'text') && selNodeObj && selNodeObj.type === t.k ? ' on' : '') + (t.k === 'inspire' && moreMenu ? ' on' : '') + (t.k === 'timeline' && timelineOpen ? ' on' : '') + (t.k === '3d' && (threeMenu || box3d || director3d) ? ' on' : '')} title={t.label} aria-label={t.label} onClick={() => { if (t.k === 'inspire') { setMoreMenu(v => !v); setMoreSub(''); setThreeMenu(false); return } if (t.k === 'timeline') { setTimelineOpen(v => !v); return } if (t.k === '3d') { setThreeMenu(v => !v); setMoreMenu(false); return } if (t.k === 'template') { openWf(); return } if (t.k === 'assets') { openAssetPick(); return } toolAction(t.k) }}><RailSvg k={t.k} /></button>)}
            <div className="cxe-rail-sp" />
            {SEC_TOOLS.map(t => <button key={t.k} className="cxe-ric" title={t.label} aria-label={t.label} onClick={() => { if (t.k === 'template') { openWf(); return } if (t.k === 'assets') { openAssetPick(); return } toolAction(t.k) }}><RailSvg k={t.k} /></button>)}
          </div>
          {threeMenu && (
            <div className="cxe-more-menu d3menu" onMouseDown={e => e.stopPropagation()} onMouseLeave={() => setThreeMenu(false)}>
              <button onClick={() => {
                setThreeMenu(false)
                if (selNodeObj && selNodeObj.type === 'director3d') { setDirector3d(selNodeObj.id); return }
                const id = addNode('director3d', null, null, { name: '3D导演台', scene: defaultD3Scene() })
                setSelNode(id)
                setDirector3d(id)
              }}>◈ 3D导演台 <em className="cxe-d3-beta">Beta</em></button>
              <button onClick={() => { setThreeMenu(false); open3d() }}>▦ 3D 预览（图片）</button>
            </div>
          )}
          {moreMenu && (
            <div className="cxe-more-menu" onMouseDown={e => e.stopPropagation()} onMouseLeave={() => { setMoreMenu(false); setMoreSub('') }}>
              <button onClick={() => { setMoreMenu(false); setMoreSub(''); if (selNodeObj) setCinemaFor(selNodeObj); else flashTip('请先选中一个图片节点') }}>相机</button>
              <button onClick={() => { setMoreMenu(false); setMoreSub(''); if (selNodeObj) setCinemaFor(selNodeObj); else flashTip('请先选中一个图片节点') }}>配色</button>
              <button onClick={() => { setMoreMenu(false); setMoreSub(''); if (selNodeObj) setCinemaFor(selNodeObj); else flashTip('请先选中一个图片节点') }}>风格</button>
              <button className={moreSub === 'move' ? 'on' : ''} onClick={() => setMoreSub(moreSub === 'move' ? '' : 'move')}>运镜 ▸</button>
              {moreSub === 'move' && (
                <div className="cxe-more-sub">
                  {[['推近', '镜头缓慢推近，聚焦主体'], ['拉远', '镜头缓慢拉远，展现环境'], ['左摇', '镜头向左水平摇移'], ['右摇', '镜头向右水平摇移'], ['环绕', '镜头围绕主体环绕拍摄'], ['升降', '镜头缓慢升降，俯仰变化'], ['跟拍', '镜头跟随主体移动'], ['固定', '固定机位，画面稳定']].map(([lb, p]) => (
                    <button key={lb} onClick={() => {
                      setMoreMenu(false); setMoreSub('')
                      const gn = gen && gen.nodeId ? nodes.find(x => x.id === gen.nodeId) : null
                      if (gn) { setGen(g => ({ ...g, prompt: ((String(g.prompt || '').trim() ? String(g.prompt).trim() + '，' : '') + p) })); flashTip('已把运镜「' + lb + '」加入生成器提示词') }
                      else if (selNodeObj && selNodeObj.type === 'text') { setNodes(ns => ns.map(x => x.id === selNodeObj.id ? { ...x, text: ((x.text || '').trim() ? (x.text || '').trim() + '\n' : '') + p } : x)); flashTip('已写入文本节点') }
                      else flashTip('请先选中文本节点，或在生成器中开启图片节点')
                    }}>{lb}</button>
                  ))}
                </div>
              )}
              <div className="sep" />
              <button onClick={() => { setMoreMenu(false); setMoreSub(''); const id = addNode('text', null, null, { name: '表格', text: '| 镜头 | 景别 | 运镜 | 画面内容 |\n| --- | --- | --- | --- |\n| 1 | 中景 | 缓推 |  |\n| 2 | 近景 | 固定 |  |\n', bg: '#1f2127' }); setSelNode(id) }}>表格</button>
              <button onClick={() => { setMoreMenu(false); setMoreSub(''); if (selNodeObj && selNodeObj.type === 'image' && selNodeObj.url) activateTool(selNodeObj, 'layers'); else flashTip('请先选中一张有画面的图片节点') }}>图层编辑</button>
              <button onClick={() => { setMoreMenu(false); setMoreSub(''); toolAction('text') }}>便签</button>
              <button onClick={() => { setMoreMenu(false); setMoreSub(''); const id = addNode('text', null, null, { name: '评论', text: '', bg: '#232a3f' }); setSelNode(id) }}>评论</button>
            </div>
          )}
        </div>

        <div className="cxe-zoom">
          <button title="适应视图" onClick={fitView}>⤢</button>
          <button className={showGrid ? 'on' : ''} title="网格背景" onClick={() => setShowGrid(v => !v)}>▦</button>
          <span className="cxe-zsep" />
          <button title="缩小" onClick={() => zoomBy(1 / 1.12)}>－</button>
          <button className="cxe-zval" title="点击重置视图" onClick={resetView}>{Math.round(zoom * 100)}%</button>
          <button title="放大" onClick={() => zoomBy(1.12)}>＋</button>
        </div>
        {zoomShow && (
          <div className="cxe-zoomdock" onMouseDown={e => e.stopPropagation()}>
            <button title="放大" onClick={() => zoomBy(1.15)}>＋</button>
            <div className="cxe-zd-val" onClick={resetView} title="点击重置视图">{Math.round(zoom * 100)}%</div>
            <button title="缩小" onClick={() => zoomBy(1 / 1.15)}>－</button>
            <div className="cxe-zd-sep" />
            <button title="适应视图" onClick={fitView}>⤢</button>
            <button title="重置视图（回到原点）" onClick={resetView}>⟲</button>
          </div>
        )}
        {timelineOpen && (
          <CanvasTimeline nodes={nodes} onClose={() => setTimelineOpen(false)} onReorder={reorderClip} onDelete={(id) => delNode(id)}
            onPreview={(url) => { const n = nodes.find(x => x.url === url); if (n) focusNode(n) }}
            onSelect={(id) => setSelNode(id)} onExport={timelineExport} />
        )}
        {!dragging && (() => {
          const gn = nodes.find(x => x.id === gen.nodeId)
          if (!gn || !['image', 'video', 'audio', 'text', 'shot'].includes(gn.type)) return null
          /* 生成面板跟随选中节点：默认在节点正下方居中，超出视口时自动翻转/夹紧（不会像即梦那样被屏幕裁掉） */
          const el = stageRef.current
          const sw = el ? el.clientWidth : 1200, sh = el ? el.clientHeight : 700
          const sz = nodeSize(gn)
          const pw = Math.min(900, sw - 64)
          const ph = 270
          let px = (gn.x + sz.w / 2) * zoom + pan.x
          let py = (gn.y + sz.h + 22) * zoom + pan.y
          px = Math.max(pw / 2 + 12, Math.min(sw - pw / 2 - 12, px))
          if (py + ph > sh - 10) {
            const above = (gn.y * zoom + pan.y) - ph - 22
            py = above > 12 ? above : Math.max(12, sh - ph - 10)
          }
          return <CanvasGenPanel node={gn} gen={gen} setGen={setGen} nodes={nodes} edges={edges} job={jobOf(gn.id)} onGenerate={generate} onClose={closeGen} onAddRef={() => toolAction('upload')} onCamera={() => setCinemaFor(gn)} onAssets={() => openAssetPick()} pid={pid} pos={{ left: Math.round(px), top: Math.round(py) }}
            onPrompt={(v) => { setNodes(ns => ns.map(x => x.id === gn.id ? { ...x, vprompt: v } : x)) }} />
        })()}
        <button className={'cxe-ai-btn' + (aiOpen ? ' on' : '')} onClick={() => setAiOpen(v => !v)} title="打开画布专属 AI Agent：直接帮你改节点、写提示词、连线、触发画布内生成">
          <span className="cxe-ai-ic"><i>✦</i></span> <span>与 AI 对话</span>
        </button>
        {aiOpen && (
          <div className="cxe-ai-panel" onMouseDown={e => e.stopPropagation()}>
            <div className="cxe-ai-head">
              <div className="cxe-ai-head-l">
                <div className="cxe-ai-avatar">✦</div>
                <div className="cxe-ai-head-txt">
                  <b>与 AI 对话 <em>画布 Agent</em></b>
                  <span><i className="dot" /> {aiStatus || '画布专属 · 掌管当前画布生成与修改'}</span>
                </div>
              </div>
              <div className="cxe-ai-head-r">
                <span className="cxe-ai-scope" title="AI 仅可修改当前画布的节点、提示词、连线与生成任务，不能访问其他画布、项目或系统设置">🔒 仅限画布</span>
                {aiMsgs.length > 0 && <button type="button" className="cxe-ai-clear" disabled={aiBusy} onClick={() => { aiCancelRef.current = true; setAiMsgs([]); aiTranscriptRef.current = []; setAiStatus('画布就绪 · 权限仅限当前画布') }} title="清空当前对话记录（不影响画布内容）">清空</button>}
                <button type="button" className="cxe-ai-x" onClick={() => setAiOpen(false)} title="关闭">×</button>
              </div>
            </div>
            <div className="cxe-ai-msgs">
              {!aiMsgs.length && (
                <div className="cxe-ai-empty">
                  <div className="cxe-ai-hello">
                    <div className="cxe-ai-hello-t">✦ 直接吩咐我，帮你改画布</div>
                    <p>我是画布内的专属 Agent：可以直接新建/修改/删除节点、写提示词、连线、整理布局，或帮你批量触发节点生成。我的权限只在当前画布内，修改可随时按 <b>Ctrl+Z</b> 撤销。</p>
                  </div>
                  <div className="cxe-ai-sec-lbl">灵感技能卡 <small>点击填入输入框，可修改后再发送</small></div>
                  <div className="cxe-ai-skills">
                    {[
                      { ic: '🎬', bg: 'linear-gradient(135deg,#3b82f6,#2563eb)', t: '一键排分镜', d: '自动建分镜节点并写好提示词', p: '帮我把「雨夜霓虹街头主角追逐对手」拆成 3 个电影感分镜，在画布上创建 3 个分镜节点并写好画面提示词，完成后自动按流程整理布局' },
                      { ic: '✨', bg: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', t: '批量润色提示词', d: '直接写回当前画布的节点里', p: '帮我检查当前画布上的图片节点，把它们的提示词润色得更有电影感（光影、色调、镜头构图），直接写回节点里' },
                      { ic: '🖼', bg: 'linear-gradient(135deg,#10b981,#059669)', t: '搭建图生视频流', d: '建节点 + 连线 + 自动触发', p: '帮我在画布上创建一个图片节点（雨夜天台对峙电影感）连到右侧一个视频节点（镜头缓慢推进），两个节点提示词都帮我写好' },
                      { ic: '🧹', bg: 'linear-gradient(135deg,#f59e0b,#d97706)', t: '整理画布布局', d: '节点自动排列整齐不重叠', p: '把当前画布上的节点按创作流程从左到右自动整理整齐，不要互相重叠，整理好后把它们都选中' },
                    ].map((sk, idx) => (
                      <button key={idx} type="button" className="cxe-ai-sk" onClick={() => {
                        setAiInput(sk.p)
                        if (aiTaRef.current) {
                          aiTaRef.current.focus()
                          aiTaRef.current.style.height = 'auto'
                          aiTaRef.current.style.height = Math.min(200, aiTaRef.current.scrollHeight) + 'px'
                        }
                      }} title={'点击填入：' + sk.p}>
                        <span className="cxe-ai-sk-ic" style={{ background: sk.bg }}>{sk.ic}</span>
                        <b>{sk.t}</b>
                        <span className="d">{sk.d}</span>
                        <i className="go">↗</i>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {aiMsgs.map((m, i) => m.role === 'trace' ? (
                <div key={m.traceId || i} className="cxe-ai-trace">
                  <div className="cxe-ai-trace-h">
                    <span className="cxe-ai-trace-t" title={m.say || '' }><b className="cxe-ai-trace-ic">⚡</b><span className="cxe-ai-trace-say">{(m.say || '画布操作执行中').slice(0, 40)}</span></span>
                    <span className="cxe-ai-trace-n">{m.steps.filter(x => x.status === 'done' || x.status === 'fail').length}/{m.steps.length}</span>
                  </div>
                  <div className="cxe-ai-trace-list">
                    {m.steps.map(st => (
                      <div key={st.key} className={'cxe-ai-trace-step ' + st.status}>
                        <span className="cxe-ai-step-ic">{st.status === 'done' ? '✓' : st.status === 'fail' ? '!' : st.status === 'running' ? '' : '·'}</span>
                        <div className="cxe-ai-step-body">
                          <span className="cxe-ai-step-tag">{st.toolLabel}</span>
                          <span className="cxe-ai-step-s">{st.summary}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div key={i} className={'cxe-ai-msg ' + m.role}>
                  {m.role !== 'user' && <div className="cxe-ai-msg-meta"><span className="cxe-ai-mini-av">✦</span><span>画布 AI</span></div>}
                  <div className="cxe-ai-tx">{m.content || (m._stream ? <span className="cxe-ai-typing"><i /><i /><i /></span> : '')}{m._stream && m.content ? <span className="cxe-ai-cursor">▍</span> : ''}</div>
                </div>
              ))}
              <div ref={aiEndRef} />
            </div>
            <div className="cxe-ai-input-wrap">
              <div className="cxe-ai-input">
                <textarea ref={aiTaRef} value={aiInput} onChange={e => {
                  setAiInput(e.target.value)
                  e.target.style.height = 'auto'
                  e.target.style.height = Math.min(200, e.target.scrollHeight) + 'px'
                }} placeholder="吩咐我操作画布，例如：建3个追逐分镜并连到图片节点…" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAi() } }} />
                <div className="cxe-ai-input-bar">
                  <div className="cxe-ai-kbd-hint"><kbd>Enter</kbd> 发送 <span className="sep">·</span> 可 <kbd>Ctrl+Z</kbd> 撤销</div>
                  <button type="button" className="cxe-ai-send" disabled={aiBusy || !aiInput.trim()} onClick={sendAi}>
                    {aiBusy ? <><span className="cxe-ai-spin" />执行中</> : <><span>发送</span><b>↑</b></>}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {toast && <div className="cxe-toast">{toast}</div>}
      </div>
      {ctx && (
        <div className={'cxe-ctx' + (ctx.sx > window.innerWidth - 470 ? ' leftsub' : '')}
          style={{ left: Math.min(ctx.sx, window.innerWidth - 240), top: Math.min(ctx.sy, window.innerHeight - 380) }}
          onMouseDown={e => e.stopPropagation()} onMouseLeave={() => setCtxSub(null)} onContextMenu={e => e.preventDefault()}>
          <div className={'cxe-ctx-item has-sub' + (ctxSub === 'new' ? ' open' : '')}
            onMouseEnter={() => setCtxSub('new')} onClick={() => setCtxSub(ctxSub === 'new' ? null : 'new')}>
            <span className="cxe-ctx-ic">＋</span>新建节点<span className="cxe-ctx-caret">▸</span>
            {ctxSub === 'new' && (
              <div className="cxe-sub" onMouseDown={e => e.stopPropagation()}>
                <div className="cxe-sub-t">添加节点</div>
                {CTX_NODES.map(it => (
                  <div key={it.k} className="cxe-ctx-item" onClick={e => { e.stopPropagation(); ctxAdd(it.k) }}>
                    <span className="cxe-ctx-ic">{it.ic}</span>{it.label}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="cxe-ctx-item" onClick={openImport}><span className="cxe-ctx-ic">⇩</span>导入剧本 / 分镜</div>
          <div className="cxe-ctx-item" onClick={openAssetPick}><span className="cxe-ctx-ic">▦</span>从资产库选择</div>
          <div className="cxe-ctx-item" onClick={() => { pendingPosRef.current = { x: ctx.cx, y: ctx.cy }; uploadRef.current?.click(); setCtx(null); setCtxSub(null) }}><span className="cxe-ctx-ic">⇪</span>本地上传</div>
          <div className="cxe-ctx-sep" />
          <div className="cxe-ctx-item" onClick={() => { setCtx(null); location.hash = '#/workflows' }}><span className="cxe-ctx-ic">▤</span>工作流模板</div>
          <div className="cxe-ctx-item" onClick={() => { pickSubjectNode({ x: ctx.cx, y: ctx.cy }); setCtx(null); setCtxSub(null) }}><span className="cxe-ctx-ic">◎</span>角色造型室</div>
          <div className="cxe-ctx-sep" />
          <div className="cxe-ctx-item" onClick={() => { setCtx(null); selectAll() }}><span className="cxe-ctx-ic">▣</span>全选<span className="cxe-ctx-k">Ctrl+A</span></div>
          <div className="cxe-ctx-item" onClick={pasteClip}><span className="cxe-ctx-ic">⧉</span>粘贴文本<span className="cxe-ctx-k">Ctrl+V</span></div>
          <div className={'cxe-ctx-item' + (histRef.current.future.length ? '' : ' disabled')} onClick={() => { setCtx(null); redo() }}><span className="cxe-ctx-ic">↷</span>重做<span className="cxe-ctx-k">Ctrl+Shift+Z</span></div>
          <div className={'cxe-ctx-item' + (histRef.current.past.length ? '' : ' disabled')} onClick={() => { setCtx(null); undo() }}><span className="cxe-ctx-ic">↶</span>撤销<span className="cxe-ctx-k">Ctrl+Z</span></div>
        </div>
      )}
      {impOpen && (
        <div className="cxe-mask" onMouseDown={e => { if (e.target === e.currentTarget) setImpOpen(false) }}>
          <div className="cxe-assetbox imp">
            <div className="row-between">
              <div className="cxe-edit-t">导入剧本 / 分镜到画布</div>
              <button className="cxe-pv-x" style={{ position: 'static' }} onClick={() => setImpOpen(false)}>✕</button>
            </div>
            <div className="cxe-imp-tabs">
              <button className={'cvs-back' + (impTab === 'shot' ? ' on' : '')} onClick={() => setImpTab('shot')}>分镜（{impShots.length}）</button>
              <button className={'cvs-back' + (impTab === 'script' ? ' on' : '')} onClick={() => setImpTab('script')}>剧本（{impScripts.length}）</button>
              {impTab === 'shot' && impShots.length > 0 && <button className="cvs-back" onClick={addAllShotsToCanvas}>＋ 全部导入</button>}
            </div>
            {impTab === 'script' && (
              impScripts.length ? impScripts.map(s => (
                <div key={s.id} className="cxe-imp-row">
                  <div className="cxe-imp-main"><div className="cxe-imp-t">{s.title || '未命名剧本'}</div><div className="cxe-imp-s">{(s.content || '').slice(0, 60)}</div></div>
                  <button className="cvs-back" onClick={() => addScriptToCanvas(s, false)}>＋ 剧本节点</button>
                  <button className="cvs-back" onClick={() => addScriptToCanvas(s, true)}>＋ 含分镜</button>
                </div>
              )) : <div className="upd-empty">还没有剧本，去「短剧工作室」写一个吧。</div>
            )}
            {impTab === 'shot' && (
              impShots.length ? impShots.map(s => {
                const thumb = s.asset_id && impAssets[s.asset_id] ? impAssets[s.asset_id] : ''
                return (
                  <div key={s.id} className="cxe-imp-row">
                    {thumb ? <img className="cxe-imp-thumb" src={thumb} alt="" /> : <div className="cxe-imp-thumb ph">镜头<br />{String(s.idx || 0).padStart(2, '0')}</div>}
                    <div className="cxe-imp-main"><div className="cxe-imp-t">镜头 {String(s.idx || 0).padStart(2, '0')} · {s.title || '未命名'}</div><div className="cxe-imp-s">{(s.description || s.prompt || '').slice(0, 60)}</div></div>
                    <button className="cvs-back" onClick={() => addShotToCanvas(s)}>＋ 添加</button>
                  </div>
                )
              }) : <div className="upd-empty">还没有分镜，去「短剧工作室」一键生成分镜。</div>
            )}
          </div>
        </div>
      )}
      {pickOpen && (
        <div className="cxe-mask" onMouseDown={e => { if (e.target === e.currentTarget) setPickOpen(false) }}>
          <div className="cxe-assetbox">
            <div className="cxe-edit-t">从资产库选择</div>
            {pickAssets.length ? (
              <div className="cxe-agrid">
                {pickAssets.map(a => (
                  <div key={a.id} className="cxe-aitem" title={a.prompt || a.name || ''}
                    onClick={() => {
                      const p = pickPosRef.current
                      addNode('image', p ? Math.round(p.x) : null, p ? Math.round(p.y) : null, { url: a.url, name: a.prompt || a.name || '资产' })
                      setPickOpen(false)
                    }}>
                    <img src={a.url} loading="lazy" />
                  </div>
                ))}
              </div>
            ) : <div className="upd-empty">资产库里还没有图片，先去生成几张吧。</div>}
            <div className="cxe-edit-row"><button className="cvs-back" onClick={() => setPickOpen(false)}>关闭</button></div>
          </div>
        </div>
      )}
      {maskFor && (
        <CanvasMaskModal node={maskFor} onCancel={() => setMaskFor(null)}
          onSubmit={(prompt, mask) => { const n = maskFor; setMaskFor(null); runOp(n, 'inpaint', { prompt, mask }) }} />
      )}
      {versionsOpen && (
        <CanvasVersionsModal canvasId={active.id} nodes={nodes} edges={edges} onClose={() => setVersionsOpen(false)} onRestore={restoreSnapshot} />
      )}
      {compareOpen && <CanvasCompareModal nodes={nodes} sel={sel} onClose={() => setCompareOpen(false)} />}
      {cinemaFor && <CanvasCinemaModal value={cinemaFor.cinema || (gen.nodeId === cinemaFor.id ? gen.cinema : null)} onClose={() => setCinemaFor(null)} onApply={applyCinema} />}
      {cropFor && <CanvasCropModal url={cropFor.url} onClose={() => setCropFor(null)} onApply={applyCrop} />}
      {subjMenu && (() => {
        const m = subjMenu
        const n = nodes.find(x => x.id === m.nodeId)
        if (!n) return null
        const close = () => setSubjMenu(null)
        return (
          <div className="cxe-submenu" style={{ left: Math.min(m.x, window.innerWidth - 220), top: Math.min(m.y, window.innerHeight - 180) }}
            onMouseDown={e => e.stopPropagation()}>
            <button onClick={() => { close(); setSubjModal({ mode: 'canvas', node: n }) }}><i>✦</i>从画布选择</button>
            <button onClick={() => { close(); setSubjModal({ mode: 'assets', node: n }) }}><i>▤</i>从资产库选择</button>
            <button onClick={() => { close(); uploadSubjectLocal(n) }}><i>⇪</i>本地添加</button>
          </div>
        )
      })()}
      {subjModal && (
        <CanvasSubjectModal
          mode={subjModal.mode}
          node={nodes.find(x => x.id === subjModal.node.id) || subjModal.node}
          items={subjModal.mode === 'import' ? subjectList() : []}
          canvasNodes={nodes}
          onPick={applySubjectPick}
          onGenerate={generateSubjectChar}
          onClose={() => setSubjModal(null)} />
      )}
      {expandFor && (() => {
        const en = nodes.find(x => x.id === expandFor.id)
        if (!en) return null
        return (
          <div className="cxe-mask" onMouseDown={e => { if (e.target === e.currentTarget) setExpandFor(null) }}>
            <div className="cxe-expandbox" onMouseDown={e => e.stopPropagation()}>
              <div className="cxe-cinema-head">
                <div>
                  <div className="cxe-cinema-t">T {en.name || '文本'}</div>
                  <div className="cxe-cinema-s">全屏编辑文本，修改实时同步到节点</div>
                </div>
                <button className="cxe-cinema-x" onClick={() => setExpandFor(null)} title="关闭">×</button>
              </div>
              <textarea className="cxe-expandta" autoFocus value={en.text || ''} placeholder="输入文本…"
                onChange={e => { const v = e.target.value; setNodes(ns => ns.map(x => x.id === en.id ? { ...x, text: v } : x)) }} />
              <div className="cxe-cinema-foot">
                <button className="cvs-back" onClick={() => downloadText(en)}>下载文本</button>
                <div className="cxe-gp-spacer" />
                <button className="cxe-cinema-ok" onClick={() => setExpandFor(null)}>完成</button>
              </div>
            </div>
          </div>
        )
      })()}
      {histOpen && (
        <div className="cxe-hist" onMouseDown={e => e.stopPropagation()}>
          <div className="cxe-hist-h"><b>生成历史</b><span className="cxe-hist-cnt">{histAssets.length ? `素材库最近 ${histAssets.length} 条` : '画布节点'}</span><button onClick={() => setHistOpen(false)} title="关闭">×</button></div>
          {histAssets.length ? (
            <div className="cxe-hist-list">
              {histAssets.map(a => (
                <div key={a.id} className="cxe-hist-i">
                  <span className="cxe-hist-th" onClick={() => a.kind === 'image' && a.url && setPreview(a.url)}>
                    {a.kind === 'image' && a.url ? <img src={a.url} alt="" /> : a.kind === 'video' && a.url ? <video src={a.url} muted preload="metadata" /> : <i>{a.kind === 'video' ? '▶' : a.kind === 'audio' ? '♪' : '▧'}</i>}
                  </span>
                  <span className="cxe-hist-tx" onClick={() => a.kind === 'image' && a.url && setPreview(a.url)}><b>{a.name || a.prompt || '未命名'}</b><em>{(TYPE_CN[a.kind] || a.kind || '素材') + (a.created_at ? ' · ' + String(a.created_at).slice(5, 16) : '')}</em></span>
                  {a.kind === 'image' && a.url && <button className="cxe-hist-add" title="添加到画布" onClick={() => { addNode('image', null, null, { url: a.url, name: a.name || (a.prompt || '资产').slice(0, 18) }); flashTip('已添加到画布') }}>＋</button>}
                </div>
              ))}
            </div>
          ) : recentNodes.length ? (
            <div className="cxe-hist-list">
              {recentNodes.map(n => (
                <button key={n.id} className="cxe-hist-i" onClick={() => focusNode(n)} title="点击定位到该节点">
                  <span className="cxe-hist-th">
                    {n.url && n.type === 'image' ? <img src={n.url} alt="" /> : (n.url && n.type === 'video' ? <video src={n.url} muted preload="metadata" /> : <i>{tagIcon[n.type] || '◇'}</i>)}
                  </span>
                  <span className="cxe-hist-tx"><b>{n.name || TYPE_CN[n.type] || '未命名'}</b><em>{TYPE_CN[n.type] || n.type}{n.text ? ' · ' + String(n.text).slice(0, 26) : ''}</em></span>
                </button>
              ))}
            </div>
          ) : <div className="cxe-hist-empty">还没有生成内容，先在画布上创建一个节点吧。</div>}
          <div className="cxe-hist-f"><button onClick={() => { setHistOpen(false); setVersionsOpen(true) }}>◷ 版本快照</button></div>
        </div>
      )}
      {searchOpen && (
        <div className="cxe-mask srch" onMouseDown={e => { if (e.target === e.currentTarget) setSearchOpen(false) }}>
          <div className="cxe-search" onMouseDown={e => e.stopPropagation()}>
            <div className="cxe-search-top">
              <span className="cxe-search-ic">⌕</span>
              <input autoFocus placeholder="搜索模型、节点与功能…" value={searchQ} onChange={e => setSearchQ(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') setSearchOpen(false)
                  if (e.key === 'Enter') { const q = searchQ.trim().toLowerCase(); const hit = nodes.find(n => q && (n.name || '').toLowerCase().includes(q)); if (hit) focusNode(hit) }
                }} />
              <kbd>Esc</kbd>
            </div>
            <div className="cxe-search-tabs">
              {[['all', '全部'], ['model', '模型'], ['cmd', '功能'], ['image', '图片'], ['video', '视频'], ['audio', '音频'], ['text', '文本'], ['other', '其他']].map(([k, lb]) => (
                <button key={k} className={'cxe-search-tab' + (searchTab === k ? ' on' : '')} onClick={() => setSearchTab(k)}>{lb}</button>
              ))}
            </div>
            {(() => {
              const q = searchQ.trim().toLowerCase()
              const match = (s) => String(s || '').toLowerCase().includes(q)
              const cmds = SEARCH_CMDS.filter(c => !q || match(c.t))
              const nodesF = nodes.filter(n => !q || [n.name, n.text, n.prompt, TYPE_CN[n.type]].some(match))
              const typeNodes = (tp) => tp === 'other' ? nodesF.filter(n => !['image', 'video', 'audio', 'text'].includes(n.type)) : nodesF.filter(n => n.type === tp)
              const allModels = []
              ;((searchModels && searchModels.local) || []).forEach(m => allModels.push({ key: 'local:' + m.id, name: m.name, sub: m.group === 'qwen' ? '本机 · Qwen-Image' : '本机 · Checkpoint', kind: 'image' }))
              ;((searchModels && searchModels.api) || []).forEach(p => (p.models || []).forEach(m => allModels.push({ key: 'api:' + p.provider_id + '|' + m, name: m, sub: 'API · ' + p.provider_name, kind: 'image' })))
              ;(searchWfs || []).forEach(w => allModels.push({ key: 'wf:' + w.id, name: w.name, sub: '工作流 · ' + (TYPE_CN[w.use] || '图片'), kind: w.use || 'image', wf: true, id: w.id }))
              const models = allModels.filter(m => !q || match(m.name) || match(m.sub))
              const nodeRow = (n) => (
                <button key={n.id} className="cxe-search-row" onClick={() => focusNode(n)}>
                  <span className="cxe-search-th">{n.url && n.type === 'image' ? <img src={n.url} alt="" /> : <i>{tagIcon[n.type] || '◇'}</i>}</span>
                  <span className="cxe-search-tx"><b>{n.name || '未命名'}</b><em>{TYPE_CN[n.type] || n.type}{n.text ? ' · ' + String(n.text).slice(0, 30) : ''}</em></span>
                </button>
              )
              const cmdRow = (c) => <button key={c.t} className="cxe-search-row cmd" onClick={() => { setSearchOpen(false); c.fn() }}><span className="cxe-search-th"><i>{c.ic}</i></span><span className="cxe-search-tx"><b>{c.t}</b></span></button>
              const modelRow = (m) => (
                <button key={m.key} className="cxe-search-row" title={m.sub}
                  onClick={() => {
                    if (m.wf) { setSearchOpen(false); location.hash = '#/workflows?select=' + encodeURIComponent(m.id) }
                    else flashTip('模型「' + m.name + '」：选中图片节点后，在生成器底部「▦ 模型」中选择')
                  }}>
                  <span className="cxe-search-th"><i>{m.wf ? '▤' : (m.key.startsWith('api:') ? '云' : '本')}</i></span>
                  <span className="cxe-search-tx"><b>{m.name}</b><em>{m.sub}</em></span>
                </button>
              )
              const sec = (title, rows) => rows && rows.length ? (<><div className="cxe-search-sec">{title}（{rows.length}）</div>{rows}</>) : null
              const TAB_CN = { image: '图片', video: '视频', audio: '音频', text: '文本', other: '其他' }
              if (searchTab === 'all') {
                const anyHit = nodesF.length || cmds.length || (q ? models.length : 0)
                return (
                  <>
                    {!q && sec('模型 · 最近上新', models.slice(0, 6).map(modelRow))}
                    {sec('节点', nodesF.slice(0, 8).map(nodeRow))}
                    {sec('功能', cmds.slice(0, 8).map(cmdRow))}
                    {q && sec('模型', models.slice(0, 8).map(modelRow))}
                    {!anyHit && <div className="cxe-search-empty">{q ? `没有找到「${searchQ}」相关内容` : '画布还是空的'}</div>}
                  </>
                )
              }
              if (searchTab === 'model') return models.length ? <>{models.map(modelRow)}</> : <div className="cxe-search-empty">没有匹配的模型</div>
              if (searchTab === 'cmd') return cmds.length ? <>{cmds.map(cmdRow)}</> : <div className="cxe-search-empty">没有匹配的功能</div>
              const list = typeNodes(searchTab)
              return list.length ? <>{list.map(nodeRow)}</> : <div className="cxe-search-empty">没有匹配的{TAB_CN[searchTab] || '节点'}</div>
            })()}
          </div>
        </div>
      )}
      {wfOpen && (
        <div className="cxe-mask" onMouseDown={e => { if (e.target === e.currentTarget) setWfOpen(false) }}>
          <div className="cxe-wfbox" onMouseDown={e => e.stopPropagation()}>
            <div className="cxe-wf-h">
              <b>工作流模板</b>
              <input className="cxe-wf-q" placeholder="搜索工作流…" value={wfQ} onChange={e => setWfQ(e.target.value)} />
              <button className="cxe-pv-x" style={{ position: 'static' }} onClick={() => setWfOpen(false)}>✕</button>
            </div>
            <div className="cxe-wf-tabs">
              {[['all', '全部'], ['image', '图片'], ['video', '视频'], ['audio', '音频'], ['recent', '最近使用']].map(([k, lb]) => (
                <button key={k} className={'cvs-back' + (wfTab === k ? ' on' : '')} onClick={() => setWfTab(k)}>{lb}</button>
              ))}
              <span className="cxe-gp-spacer" />
              <button className="cvs-back" onClick={() => { setWfOpen(false); location.hash = '#/workflows' }}>↗ 打开工作流库</button>
            </div>
            <div className="cxe-wf-list">
              {(() => {
                let recentIds = []
                try { recentIds = JSON.parse(localStorage.getItem('aistudio_recent_wf') || '[]') } catch (e) {}
                let list = wfList
                if (wfTab === 'recent') list = recentIds.map(id => wfList.find(w => w.id === id)).filter(Boolean)
                else if (wfTab !== 'all') list = list.filter(w => w.use === wfTab)
                const q = wfQ.trim().toLowerCase()
                if (q) list = list.filter(w => (w.name || '').toLowerCase().includes(q) || (w.description || '').toLowerCase().includes(q))
                if (!list.length) return <div className="upd-empty">{wfTab === 'recent' ? '还没有最近使用的工作流' : '没有匹配的工作流'}</div>
                return list.map(w => (
                  <button key={w.id} className="cxe-wf-i" onClick={() => {
                    try { const r = JSON.parse(localStorage.getItem('aistudio_recent_wf') || '[]'); localStorage.setItem('aistudio_recent_wf', JSON.stringify([w.id, ...r.filter(x => x !== w.id)].slice(0, 8))) } catch (e) {}
                    setWfOpen(false); location.hash = '#/workflows?select=' + encodeURIComponent(w.id)
                  }}>
                    <span className={'cxe-wf-use ' + (w.use || 'image')}>{w.use === 'video' ? '▶' : w.use === 'audio' ? '♪' : w.use === 'text' ? 'T' : '▧'}</span>
                    <span className="cxe-wf-tx"><b>{w.name}</b><em>{w.description || ''}</em></span>
                    <span className="cxe-wf-tag">{(TYPE_CN[w.use] || '图片') + (w.nodeCount ? ' · ' + w.nodeCount + ' 节点' : '')}</span>
                  </button>
                ))
              })()}
            </div>
          </div>
        </div>
      )}
      {helpOpen && (
        <div className="cxe-mask" onMouseDown={e => { if (e.target === e.currentTarget) setHelpOpen(false) }}>
          <div className="cxe-helpbox" onMouseDown={e => e.stopPropagation()}>
            <div className="cxe-cinema-head"><div><div className="cxe-cinema-t">快捷键与帮助</div><div className="cxe-cinema-s">画布常用操作与快捷键</div></div><button className="cxe-cinema-x" onClick={() => setHelpOpen(false)}>×</button></div>
            <div className="cxe-help-list">
              {[['Ctrl+K', '全局搜索（节点 / 功能）'], ['Ctrl+A', '全选节点'], ['Ctrl+C / V', '复制 / 粘贴节点'], ['Ctrl+D', '复制所选'], ['Ctrl+Z / Shift+Z', '撤销 / 重做'], ['Delete / Backspace', '删除所选'], ['双击画布', '在落点创建节点'], ['滚轮', '缩放画布'], ['空格 / 拖空白', '平移画布'], ['Ctrl+Enter', '在生成器中提交生成'], ['Esc', '取消选择 / 关闭弹层']].map(([k, t]) => (
                <div key={k} className="cxe-help-row"><kbd>{k}</kbd><span>{t}</span></div>
              ))}
            </div>
          </div>
        </div>
      )}
      {box3d && (
        <Canvas3DModal url={box3d.url} name={box3d.name} onClose={() => setBox3d(null)}
          onPanorama={() => { const n = nodes.find(x => x.id === box3d.id); setBox3d(null); if (n) activateTool(n, 'panorama') }} />
      )}
      {director3d && (() => {
        const dn = nodes.find(x => x.id === director3d)
        if (!dn) return null
        const sources = [
          ...nodes.filter(x => x.type === 'image' && x.url).map(x => ({ url: x.url, name: x.name || '画布图片' })),
          ...nodes.filter(x => x.type === 'subject' && x.thumb).map(x => ({ url: x.thumb, name: x.name || '主体' })),
        ]
        return <CanvasDirector3D node={dn} sources={sources}
          onPatch={(nextScene) => setNodes(ns => ns.map(x => x.id === dn.id ? { ...x, scene: nextScene } : x))}
          onClose={() => setDirector3d(null)}
          onOutput={async (dataUrl, meta) => {
            const m = meta || {}
            let url = dataUrl
            try { const r = await post('/api/uploads/image', { data: dataUrl, name: 'shot.png' }); if (r && r.url) url = r.url } catch (e) {}
            const sz = nodeSize(dn)
            const bi = Number(m.batchIndex) || 0
            const count = nodes.filter(x => x.type === 'image' && x.fromDirector3d === dn.id).length
            const rowIdx = count + bi
            const baseX = Math.round(dn.x + sz.w + 90)
            const baseY = Math.round(dn.y + rowIdx * 480)
            const imgId = 'n' + Date.now() + 'i' + Math.floor(Math.random() * 1e6)
            const imgNode = { id: imgId, type: 'image', x: baseX, y: baseY, url, name: (((m.name || '3D镜头')) + ' · 参考 ' + (m.aspect || '16:9')).slice(0, 42), fromDirector3d: dn.id }
            if (!m.createShotNode) {
              setNodes(ns => [...ns, imgNode])
              setEdges(es => es.some(e => e.from === dn.id && e.to === imgId) ? es : [...es, { id: 'e_' + dn.id + '_' + imgId, from: dn.id, to: imgId }])
              return
            }
            const vidId = 'n' + Date.now() + 'v' + Math.floor(Math.random() * 1e6)
            const vidNode = {
              id: vidId, type: 'video', x: baseX + 400, y: baseY,
              name: ((m.name || '3D镜头')) + ' · 分镜',
              vprompt: m.prompt || '', lastPrompt: m.prompt || '', lastAspect: m.aspect || '16:9',
              lastSeconds: Math.max(3, Math.min(15, Math.round(Number(m.duration) || 5))), fromDirector3d: dn.id,
            }
            setNodes(ns => [...ns, imgNode, vidNode])
            setEdges(es => {
              const add = [
                { id: 'e_' + dn.id + '_' + imgId, from: dn.id, to: imgId },
                { id: 'e_' + imgId + '_' + vidId, from: imgId, to: vidId },
              ].filter(ne => !es.some(e => e.from === ne.from && e.to === ne.to))
              return add.length ? [...es, ...add] : es
            })
          }} />
      })()}
      {preview && (
        <div className="cxe-mask preview" onMouseDown={() => setPreview('')}>
          <img src={preview} alt="" />
          <button className="cxe-pv-x" onClick={() => setPreview('')}>✕</button>
        </div>
      )}
      {textView && (
        <div className="cxe-mask preview cxe-tv-mask" onMouseDown={() => setTextView(null)}>
          <div className="cxe-tv" onMouseDown={e => e.stopPropagation()}>
            <div className="cxe-tv-head">
              <b>{textView.name || '引用文本'}</b>
              <span>只读引用 · 来自项目资料（在项目系统 / 短剧工作室修改后，重新发送项目或点「⟳ 同步项目」即刷新）</span>
              <button className="cxe-tv-x" onClick={() => setTextView(null)} title="关闭">✕</button>
            </div>
            <div className="cxe-tv-body">{textView.text || '（空）'}</div>
          </div>
        </div>
      )}
      {anglesFor && (
        <div className="cxe-mask preview cxe-tv-mask" onMouseDown={() => setAnglesFor(null)}>
          <div className="cxe-tv cxe-angles-dlg" onMouseDown={e => e.stopPropagation()}>
            <div className="cxe-tv-head">
              <b>三视图 · 多角度设定</b>
              <span>基于「{anglesFor.node && anglesFor.node.name || '当前图片'}」生成同一角色 / 物体的多角度设定图；生成结果会自动连线，并放到附近空白处</span>
              <button className="cxe-tv-x" onClick={() => setAnglesFor(null)} title="关闭">✕</button>
            </div>
            <div className="cxe-angles-body">
              <textarea className="cxe-angles-ta" value={anglesFor.prompt} rows={5} autoFocus
                onChange={e => setAnglesFor(a => a ? { ...a, prompt: e.target.value } : a)}
                placeholder="描述要生成的三视图 / 多角度要求…" />
              <div className="cxe-angles-opts">
                <span>预设</span>
                {ANGLES_PRESETS.map(([lb, p]) => (
                  <button key={lb} className={'cxe-chipbtn' + (anglesFor.prompt === p ? ' on' : '')} onClick={() => setAnglesFor(a => a ? { ...a, prompt: p } : a)}>{lb}</button>
                ))}
              </div>
            </div>
            <div className="cxe-angles-foot">
              <span className="cxe-angles-tip">生成的新图片节点会自动连线到源节点，并放在附近空白处（不会压住已有节点）</span>
              <button className="cxe-chipbtn" onClick={() => setAnglesFor(null)}>取消</button>
              <button className="cxe-folder-open" disabled={!String(anglesFor.prompt || '').trim()} onClick={submitAngles}>生成三视图</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
