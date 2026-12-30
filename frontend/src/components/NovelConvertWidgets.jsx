import React, { useEffect, useRef, useState } from 'react'
import { get, post } from '../api.js'
import { toast } from '../ui.js'
import '../novelConvert.css'

function ModalBox({ title, sub, onClose, children, footer, wide }) {
  return (
    <div className="ncv-mask" onClick={onClose}>
      <div className={'ncv-modal' + (wide ? ' wide' : '')} onClick={e => e.stopPropagation()}>
        <div className="ncv-h">
          <div><b>{title}</b>{sub && <p>{sub}</p>}</div>
          <button type="button" className="ncv-x" onClick={onClose}>✕</button>
        </div>
        <div className="ncv-b">{children}</div>
        {footer && <div className="ncv-f">{footer}</div>}
      </div>
    </div>
  )
}

export function ConvertModal({ bookRef, onClose, onConverted }) {
  const [detail, setDetail] = useState(null)
  const [onlyMissing, setOnlyMissing] = useState(true)
  const [starting, setStarting] = useState(false)
  const [task, setTask] = useState(null)
  const [tid, setTid] = useState('')
  const timerRef = useRef(null)

  const loadDetail = async () => {
    try {
      const [d, refRes] = await Promise.all([
        get('/api/novel/books/' + encodeURIComponent(bookRef.id)),
        post('/api/novel/books/' + encodeURIComponent(bookRef.id) + '/ensure-reference', {}).catch(() => null),
      ])
      setDetail({ ...d, ext_script_count: refRes ? refRes.script_count : (bookRef.script_count || 0) })
    } catch (e) { setDetail({ ...bookRef, ext_script_count: bookRef.script_count || 0 }) }
  }
  useEffect(() => { loadDetail() }, [bookRef.id])

  useEffect(() => {
    if (!tid) return
    const poll = async () => {
      try {
        const st = await get('/api/novel/convert-task/' + encodeURIComponent(tid))
        setTask(st)
        if (st.status !== 'running') {
          if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
          if (st.status === 'done') onConverted && onConverted()
        }
      } catch (e) {
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
      }
    }
    poll()
    timerRef.current = setInterval(poll, 900)
    return () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null } }
  }, [tid])

  const writtenChs = (detail?.chapters || []).filter(c => (c.chars != null ? c.chars > 0 : (c.content || '').trim().length > 0))
  const totalEps = detail?.chapter_count || writtenChs.length || bookRef.chapter_count || 0
  const writtenEps = writtenChs.length || detail?.written_count || 0
  const extSc = detail?.ext_script_count != null ? detail.ext_script_count : (bookRef.script_count || 0)
  const running = task && task.status === 'running'

  const start = async () => {
    setStarting(true)
    try {
      const r = await post(`/api/novel/books/${bookRef.id}/convert-to-script`, { only_missing: onlyMissing })
      if (r.nothing_todo || !r.task_id) {
        toast('所有已写正文的集都已有剧本了（可取消勾选“只转缺漏集”来重新转换）')
      } else {
        setTid(r.task_id)
      }
    } catch (e) { toast('启动转换失败：' + (e.message || e)) }
    setStarting(false)
  }

  return (
    <ModalBox title={`一键将小说《${bookRef.title}》转换成剧本`}
      sub="外部已引用该小说 · 后台一集一集自动转换，结果写入外部剧本库与项目库「剧本」「分镜」文件夹"
      onClose={onClose}
      footer={<>
        <span className="ncv-fn">{running ? '后台任务运行中，关闭窗口不影响转换' : (task?.status === 'done' ? '✅ 转换已全部完成' : '小说系统内保持纯净写作界面，剧本请在外部查看')}</span>
        <div className="ncv-btns-r">
          <button type="button" className="btn small" onClick={onClose}>{task?.status === 'done' ? '关闭' : (running ? '收起窗口（后台继续）' : '暂不转换')}</button>
          {!task && <button type="button" className="btn primary small" disabled={starting || !writtenEps} onClick={start}>{starting ? '正在启动后台任务…' : '⚡ 一键将小说转换成剧本'}</button>}
          {task && task.status === 'done' && <button type="button" className="btn primary small" onClick={onClose}>完成</button>}
        </div>
      </>}>
      <div className="ncv-stats">
        <div><span>小说总集数</span><b>{totalEps}</b></div>
        <div><span>已写正文</span><b>{writtenEps} 集</b></div>
        <div><span>外部已有剧本</span><b>{extSc} 集</b></div>
      </div>

      {!task ? (
        <>
          <label className="ncv-opt">
            <input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)} disabled={running} />
            <span><b>只转换还没有剧本的集（推荐）</b><small>已在外部生成好的剧本不会被覆盖</small></span>
          </label>
          <div className="ncv-note">
            <b>转换后会发生什么？</b><br />
            1. 后台线程按集号顺序逐集把小说正文改编成短剧剧本（优先调用已配置的公网模型改编，未配置时使用本地结构化场次改编）。<br />
            2. 剧本自动发布到外部承载项目，并在项目库该小说专属库的「剧本」文件夹里按集生成 <code>第XX集_剧本.md</code>。<br />
            3. 每集同步生成场次分镜，并在「分镜」文件夹生成 <code>第XX集_分镜脚本.md</code>。
          </div>
          {!writtenEps && <div className="ncv-warn">这本小说还没有已写正文的章节，请先回小说系统写好小说再转换。</div>}
        </>
      ) : (
        <div className="ncv-progress-box">
          <div className="ncv-prog-top"><b>{task.status === 'running' ? `正在后台转换：已完成 ${task.done} / ${task.total} 集` : task.status === 'done' ? `已全部转换完成（共 ${task.done} 集）` : '转换中断'}</b><span>{task.total ? Math.round(task.done * 100 / task.total) : 0}%</span></div>
          <div className="ncv-bar"><i style={{ width: `${task.total ? Math.round(task.done * 100 / task.total) : 0}%` }} /></div>
          <div className="ncv-logs">
            {(task.logs || []).map((ln, idx) => <div key={idx}>{ln}</div>)}
          </div>
          {task.status === 'done' && <div className="ncv-ok-tip">✅ 剧本已写入项目库「剧本」文件夹，分镜已写入「分镜」文件夹，外部短剧项目也已同步。</div>}
          {task.status === 'error' && <div className="ncv-warn">{task.error}</div>}
        </div>
      )}
    </ModalBox>
  )
}

export function RefNovelButton({ onSwitchToKb }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState([])
  const [loading, setLoading] = useState(false)
  const [selId, setSelId] = useState('')
  const [convBook, setConvBook] = useState(null)
  const [busy, setBusy] = useState(false)

  const loadRefs = async () => {
    setLoading(true)
    try {
      const arr = await get('/api/novel/referenceable')
      setList(arr || [])
      if (arr && arr.length) setSelId(arr[0].id)
    } catch (e) { setList([]) }
    setLoading(false)
  }
  useEffect(() => { if (open) loadRefs() }, [open])

  const doRef = async () => {
    if (!selId || busy) return
    setBusy(true)
    try {
      const r = await post(`/api/novel/books/${selId}/ensure-reference`, {})
      setOpen(false)
      if (r.kb_id) onSwitchToKb(r.kb_id)
      if (!r.script_count) {
        setConvBook({ id: r.book_id, title: r.title, chapter_count: r.chapter_count, script_count: 0 })
      } else {
        toast(`已引用《${r.title}》：外部已有 ${r.script_count} 集剧本，可在项目库「剧本」文件夹查看`)
      }
    } catch (e) { toast('引用失败：' + (e.message || e)) }
    setBusy(false)
  }

  return (
    <>
      <button type="button" className="kb-btn kb-btn-ghost" onClick={() => setOpen(true)} title="引用小说系统中处于「剧本模式」的小说并生成剧本">📖 引用小说</button>
      {open && (
        <ModalBox title="引用小说系统中的小说" sub="只显示已切换为「剧本模式」、开放外部引用的小说；纯小说模式的小说不会被外部引用或识别"
          onClose={() => setOpen(false)}
          footer={<><span className="ncv-fn">引用后若尚无剧本，会立即引导一键转换</span><div className="ncv-btns-r"><button type="button" className="btn small" onClick={() => setOpen(false)}>取消</button><button type="button" className="btn primary small" disabled={!selId || busy} onClick={doRef}>{busy ? '正在引用…' : '引用并检查剧本'}</button></div></>}>
          {loading ? <div className="ncv-empty">加载中…</div> : !list.length ? (
            <div className="ncv-empty">
              <p>当前还没有处于「剧本模式」的小说。</p>
              <p>请先在「小说系统」打开一本小说，把顶部模式切换为「🎬 剧本模式」后再来引用；纯小说模式的小说是完全私密的，外部引用不到它。</p>
            </div>
          ) : (
            <div className="ncv-ref-list">
              {list.map(b => (
                <label key={b.id} className={'ncv-ref-item' + (selId === b.id ? ' on' : '')}>
                  <input type="radio" name="refno" checked={selId === b.id} onChange={() => setSelId(b.id)} />
                  <div className="ncv-ref-tx"><b>📖 {b.title}</b><span>小说 {b.chapter_count} 集 · 已写 {b.written_count} 集正文 · 外部已有剧本 {b.script_count} 集</span></div>
                </label>
              ))}
            </div>
          )}
        </ModalBox>
      )}
      {convBook && <ConvertModal bookRef={convBook} onClose={() => setConvBook(null)} onConverted={() => {}} />}
    </>
  )
}

export function NovelKbBanner({ activeKb, activeFolderName, onRefresh }) {
  const [bk, setBk] = useState(null)
  const [convOpen, setConvOpen] = useState(false)
  const autoShownRef = useRef({})   // key = bid + mode + stage，防重复自动弹

  const findBook = async (kbId) => {
    if (!kbId) { setBk(null); return }
    try {
      const d = await get('/api/novel/books')
      const found = (d.books || []).find(b => b.kb_id === kbId)
      setBk(found || null)
    } catch (e) { setBk(null) }
  }
  useEffect(() => { findBook(activeKb?.id) }, [activeKb?.id])
  useEffect(() => { if (activeKb) findBook(activeKb.id) }, [activeFolderName])

  // 剧本模式下进入该小说库或点击「剧本」文件夹，若尚无剧本自动弹出转换提示
  useEffect(() => {
    if (!bk || bk.mode !== 'drama') return
    const isScriptFolder = activeFolderName === '剧本'
    if (activeFolderName && !isScriptFolder) return   // 在「小说」「分镜」「设定与大纲」子文件夹内不弹
    const stageKey = bk.id + ':' + (isScriptFolder ? 'folder' : 'root')
    if (autoShownRef.current[stageKey]) return
    post(`/api/novel/books/${bk.id}/ensure-reference`, {}).then(r => {
      if (r && !r.script_count && !autoShownRef.current[stageKey]) {
        autoShownRef.current[stageKey] = true
        setConvOpen(true)
      }
    }).catch(() => {})
  }, [bk ? bk.id + bk.mode : '', activeFolderName, activeKb?.id])

  if (!activeKb || !bk) return null
  const isDrama = bk.mode === 'drama'

  return (
    <>
      <div className="ncv-banner">
        <div className="ncv-b-left">
          <span className={'ncv-b-tag ' + (isDrama ? 'drama' : 'novel')}>{isDrama ? '🎬 剧本模式 · 已开放外部引用' : '✒️ 纯小说模式 · 私享归档'}</span>
          <span className="ncv-b-desc">固定目录：小说 / 剧本 / 分镜 / 设定与大纲</span>
        </div>
        <div className="ncv-b-right">
          <span className="ncv-b-sc">已有剧本 {bk.script_count || 0} / {bk.chapter_count} 集</span>
          <button type="button" className={'kb-btn ' + (isDrama ? 'kb-btn-pink' : 'kb-btn-ghost')} onClick={() => {
            if (!isDrama) { toast('该书当前为纯小说模式，请先在小说系统切换为「剧本模式」开放引用'); return }
            setConvOpen(true)
          }}>⚡ 一键将小说转换成剧本</button>
        </div>
      </div>
      {convOpen && (
        <ConvertModal
          bookRef={{ id: bk.id, title: bk.title, chapter_count: bk.chapter_count, script_count: bk.script_count }}
          onClose={() => { setConvOpen(false); findBook(bk.kb_id) }}
          onConverted={() => { findBook(bk.kb_id); onRefresh && onRefresh() }}
        />
      )}
    </>
  )
}
