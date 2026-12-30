import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { get, post, patch, del } from '../api.js'
import { uiConfirm, uiAlert, toast } from '../ui.js'
import '../novelSystem.css'

/* ---------------- 工具函数 ---------------- */
const fmtW = (n) => (n >= 10000 ? (n / 10000).toFixed(1) + '万字' : (n || 0) + '字')
const fmtTime = (t) => { if (!t) return ''; const d = new Date(t * 1000); return `${d.getMonth() + 1}-${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

function fileToB64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result || '').split(',')[1] || '')
    r.onerror = () => reject(r.error || new Error('文件读取失败'))
    r.readAsDataURL(file)
  })
}

async function downloadFile(url) {
  const h = {}
  try { const t = localStorage.getItem('miseva_auth_token'); if (t) h['Authorization'] = 'Bearer ' + t } catch (e) {}
  const r = await fetch(url, { credentials: 'same-origin', headers: h })
  if (!r.ok) {
    let m = '下载失败（' + r.status + '）'
    try { const j = await r.json(); m = j.detail || m } catch (e) {}
    throw new Error(m)
  }
  const blob = await r.blob()
  let name = 'export.md'
  const cd = r.headers.get('Content-Disposition') || ''
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i)
  if (m) { try { name = decodeURIComponent(m[1]) } catch (e) {} }
  const u = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = u; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(u), 2000)
}

async function streamNovelChat(bid, body, onEvent, signal) {
  const h = { 'Content-Type': 'application/json' }
  try { const t = localStorage.getItem('miseva_auth_token'); if (t) h['Authorization'] = 'Bearer ' + t } catch (e) {}
  const r = await fetch(`/api/novel/books/${encodeURIComponent(bid)}/chat`, { method: 'POST', credentials: 'same-origin', headers: h, body: JSON.stringify(body), signal })
  if (!r.ok) {
    let m = '请求失败（' + r.status + '）'
    try { const j = await r.json(); m = j.detail || m } catch (e) {}
    throw new Error(m)
  }
  const reader = r.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let idx
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, idx); buf = buf.slice(idx + 2)
      let ev = 'message', data = ''
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) ev = line.slice(6).trim()
        else if (line.startsWith('data:')) data += line.slice(5).trim()
      }
      try { onEvent(ev, data ? JSON.parse(data) : {}) } catch (e) {}
    }
  }
}

/* 从 AI 回复提取标题与纯正文（兼容首行「第N集 标题」或「# 标题」） */
function extractChapterFromText(text, defaultTitle) {
  let t = String(text || '').trim()
  t = t.replace(/^```(?:markdown|md|text)?\s*/i, '').replace(/\s*```$/, '').trim()
  const lines = t.split('\n')
  const first = (lines[0] || '').trim()
  let title = ''
  let bodyStart = 0
  const m1 = first.match(/^(?:#{1,4}\s*)?(?:【)?(第\s*[0-9一二三四五六七八九十百千万两]+\s*[集章回][^。\n]{0,30})/)
  const m2 = first.match(/^#{1,4}\s+(.{2,40})$/)
  if (m1 && lines.length > 2) { title = m1[1].trim(); bodyStart = 1 }
  else if (m2) { title = m2[1].trim(); bodyStart = 1 }
  const body = lines.slice(bodyStart).join('\n').trim()
  return { title: title || (defaultTitle || '新一集') + ' · 续写', content: body || t }
}

/* ---------------- 通用弹窗外壳 ---------------- */
function Modal({ title, sub, children, onClose, wide, footer }) {
  return (
    <div className="nvs-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={'nvs-modal' + (wide ? ' wide' : '')} onMouseDown={(e) => e.stopPropagation()}>
        <div className="nvs-modal-h">
          <div><div className="nvs-modal-t">{title}</div>{sub && <div className="nvs-modal-s">{sub}</div>}</div>
          <button type="button" className="nvs-icon-btn" onClick={onClose} title="关闭">✕</button>
        </div>
        <div className="nvs-modal-b">{children}</div>
        {footer && <div className="nvs-modal-f">{footer}</div>}
      </div>
    </div>
  )
}

/* ---------------- 新建 / 书籍设定弹窗 ---------------- */
function BookFormModal({ book, onClose, onSaved }) {
  const isNew = !book
  const [tab, setTab] = useState('base')
  const [f, setF] = useState({
    title: book?.title || '', author: book?.author || '', md_step: book?.md_step || 10, vol_step: book?.vol_step || 50,
    style: book?.style || '', synopsis: book?.synopsis || '', outline: book?.outline || '', characters: book?.characters || '',
    mode: book?.mode || 'novel',
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF(s => ({ ...s, [k]: v }))
  const submit = async () => {
    if (!f.title.trim()) { setErr('请填写小说名称'); return }
    setBusy(true); setErr('')
    try {
      const d = isNew ? await post('/api/novel/books', f) : await patch('/api/novel/books/' + book.id, f)
      onSaved(d, isNew)
    } catch (e) { setErr(e.message || '保存失败'); setBusy(false) }
  }
  return (
    <Modal title={isNew ? '新建一本小说' : '书籍资料与归档设定'} sub={isNew ? '创建后会自动在「项目库」中建好同名项目库与文件夹' : '修改后保存，项目库中的 Markdown 与设定文件会自动同步'} onClose={onClose} wide
      footer={<>
        <div className="nvs-err">{err}</div>
        <div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>取消</button>
        <button type="button" className="nvs-btn primary" disabled={busy} onClick={submit}>{busy ? '保存中…' : (isNew ? '创建小说' : '保存修改')}</button></div>
      </>}>
      <div className="nvs-seg small">
        <button type="button" className={'nvs-seg-btn' + (tab === 'base' ? ' active' : '')} onClick={() => setTab('base')}>基础与归档规则</button>
        <button type="button" className={'nvs-seg-btn' + (tab === 'story' ? ' active' : '')} onClick={() => setTab('story')}>简介 · 大纲 · 人物 · 文风</button>
      </div>
      {tab === 'base' ? (
        <div className="nvs-form">
          <div className="nvs-f-row2">
            <label className="nvs-lb">小说名称 <em>*</em><input className="nvs-in" value={f.title} onChange={e => set('title', e.target.value)} placeholder="例如：雨夜藏锋" maxLength={60} /></label>
            <label className="nvs-lb">作者署名<input className="nvs-in" value={f.author} onChange={e => set('author', e.target.value)} placeholder="选填，导出全本时显示" maxLength={40} /></label>
          </div>
          <div className="nvs-f-row2">
            <label className="nvs-lb">项目库每个 MD 文件包含几集
              <div className="nvs-num-in"><input type="number" min="1" max="200" className="nvs-in" value={f.md_step} onChange={e => set('md_step', Math.max(1, Math.min(200, Number(e.target.value) || 1)))} /><span>集 / 个文件</span></div>
            </label>
            <label className="nvs-lb">目录与导出每卷多少集
              <div className="nvs-num-in"><input type="number" min="2" max="1000" className="nvs-in" value={f.vol_step} onChange={e => set('vol_step', Math.max(2, Math.min(1000, Number(e.target.value) || 2)))} /><span>集 / 卷</span></div>
            </label>
          </div>
          <div className="nvs-tipbox">
            <b>📁 自动归档说明</b>
            <p>例如填「5」：第 1~5 集自动合成一个 <code>.md</code> 文件放进项目库的「小说」文件夹。之后把 5 改成 10，项目库里的旧文件会自动重新合并成每 10 集一个文件，多余旧文件自动清理。</p>
          </div>
          {isNew && (
            <div className="nvs-lb">初始创作模式
              <div className="nvs-mode-pick">
                <div className={'nvs-mode-card' + (f.mode === 'novel' ? ' active' : '')} onClick={() => set('mode', 'novel')}>
                  <b>✒️ 纯小说模式</b><span>只写小说，归档到项目库，其他功能看不到也引用不到</span>
                </div>
                <div className={'nvs-mode-card' + (f.mode === 'drama' ? ' active' : '')} onClick={() => set('mode', 'drama')}>
                  <b>🎬 短剧模式</b><span>小说与剧本并行，一键转剧本并同步到短剧工作室</span>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="nvs-form">
          <label className="nvs-lb">作品简介<textarea className="nvs-ta" rows="3" value={f.synopsis} onChange={e => set('synopsis', e.target.value)} placeholder="一句话或一段话概括这本书讲了什么，AGENT 会参考它把握故事方向" /></label>
          <label className="nvs-lb">文风与写作要求<textarea className="nvs-ta" rows="2" value={f.style} onChange={e => set('style', e.target.value)} placeholder="例如：悬疑古风、冷峻短句、多写动作细节、对话带潜台词" /></label>
          <label className="nvs-lb">故事总纲 / 分卷大纲<textarea className="nvs-ta" rows="4" value={f.outline} onChange={e => set('outline', e.target.value)} placeholder="故事主线、起承转合、关键反转节点…" /></label>
          <label className="nvs-lb">人物设定<textarea className="nvs-ta" rows="4" value={f.characters} onChange={e => set('characters', e.target.value)} placeholder="主角 / 配角姓名、性格、外貌、身份、人物关系与目标…" /></label>
        </div>
      )}
    </Modal>
  )
}

/* ---------------- 导入小说弹窗 ---------------- */
function ImportNovelModal({ currentBook, onClose, onDone }) {
  const [fTitle, setFTitle] = useState('')
  const [fileName, setFileName] = useState('')
  const [chapters, setChapters] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [targetMode, setTargetMode] = useState(currentBook ? 'append' : 'new') // new | append | insert | replace
  const [afterNum, setAfterNum] = useState(0)
  const [newMode, setNewMode] = useState('novel')
  const fileRef = useRef(null)

  const pickFile = async (file) => {
    if (!file) return
    setBusy(true); setErr('')
    try {
      const b64 = await fileToB64(file)
      const r = await post('/api/novel/parse-file', { name: file.name, data: b64, kind: 'novel' })
      setFileName(file.name)
      setChapters(r.chapters || [])
      setFTitle(file.name.replace(/\.(txt|md|markdown|docx)$/i, ''))
    } catch (e) { setErr(e.message || '文件解析失败') }
    setBusy(false)
  }

  const doImport = async () => {
    if (!chapters.length) { setErr('请先选择要导入的小说文件'); return }
    setBusy(true); setErr('')
    try {
      let targetBook = currentBook
      if (targetMode === 'new' || !currentBook) {
        targetBook = await post('/api/novel/books', { title: fTitle.trim() || '导入的小说', mode: newMode, chapters })
      } else {
        targetBook = await post(`/api/novel/books/${currentBook.id}/import-chapters`, { chapters, mode: targetMode === 'append' ? 'append' : (targetMode === 'insert' ? 'insert' : 'replace'), after_num: afterNum })
      }
      onDone(targetBook)
    } catch (e) { setErr(e.message || '导入失败'); setBusy(false) }
  }

  return (
    <Modal title="导入小说文件" sub="支持 .txt / .md / .docx，自动识别「第X章 / 第X集」标题拆分；识别不到标题时按字数智能分段" onClose={onClose} wide
      footer={<>
        <div className="nvs-err">{err}</div>
        <div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>取消</button>
        <button type="button" className="nvs-btn primary" disabled={busy || !chapters.length} onClick={doImport}>{busy ? '处理中…' : `确认导入 ${chapters.length} 集`}</button></div>
      </>}>
      <input ref={fileRef} type="file" accept=".txt,.md,.markdown,.docx" style={{ display: 'none' }} onChange={e => { pickFile(e.target.files[0]); e.target.value = '' }} />
      <div className="nvs-upload-box" onClick={() => fileRef.current?.click()}>
        <div className="nvs-up-ic">📄</div>
        <div><b>{busy && !chapters.length ? '正在解析文件…' : (fileName || '点击选择小说文件（或拖拽文件到这里）')}</b><span>{fileName ? '点击可重新选择文件' : '上传后立即在下方预览拆出的集数和标题，确认无误再入库'}</span></div>
      </div>
      {chapters.length > 0 && (
        <>
          <div className="nvs-f-row2" style={{ marginTop: 12 }}>
            {(targetMode === 'new' || !currentBook) && (
              <label className="nvs-lb">新书名称<input className="nvs-in" value={fTitle} onChange={e => setFTitle(e.target.value)} /></label>
            )}
            <label className="nvs-lb">导入到哪本书 / 哪个位置
              <select className="nvs-in" value={targetMode} onChange={e => setTargetMode(e.target.value)}>
                <option value="new">新建一本小说（独立归档）</option>
                {currentBook && <option value="append">追加到《{currentBook.title}》末尾</option>}
                {currentBook && <option value="insert">插入到《{currentBook.title}》第 N 集之后</option>}
                {currentBook && <option value="replace">替换《{currentBook.title}》现有全部目录</option>}
              </select>
            </label>
          </div>
          {(targetMode === 'new' || !currentBook) && (
            <div className="nvs-lb">新书初始模式
              <div className="nvs-radio-row">
                <label><input type="radio" checked={newMode === 'novel'} onChange={() => setNewMode('novel')} /> 纯小说模式（仅归档项目库）</label>
                <label><input type="radio" checked={newMode === 'drama'} onChange={() => setNewMode('drama')} /> 短剧模式（同步剧本工作台）</label>
              </div>
            </div>
          )}
          {targetMode === 'insert' && currentBook && (
            <label className="nvs-lb">插入在第几集之后（0 表示插到最前面）<input type="number" min="0" max={currentBook.chapter_count} className="nvs-in" style={{ width: 180 }} value={afterNum} onChange={e => setAfterNum(Number(e.target.value) || 0)} /></label>
          )}
          {targetMode === 'replace' && <div className="nvs-warn">⚠ 替换模式会清空当前书现有章节目录（已生成的剧本镜像保留集号对齐），请确认。</div>}
          <div className="nvs-preview-list">
            {chapters.slice(0, 60).map(c => (
              <div className="nvs-pv-row" key={c.num}><span className="nvs-pv-num">第{c.num}集</span><span className="nvs-pv-title">{c.title}</span><span className="nvs-pv-w">{fmtW((c.content || '').length)}</span></div>
            ))}
            {chapters.length > 60 && <div className="nvs-pv-more">… 其余 {chapters.length - 60} 集已省略预览，共 {chapters.length} 集</div>}
          </div>
        </>
      )}
    </Modal>
  )
}

/* ---------------- 导入 / 粘贴剧本按集对齐弹窗 ---------------- */
function ScriptImportModal({ book, startEp, tabKind, onClose, onDone }) {
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [items, setItems] = useState([])
  const [hasNums, setHasNums] = useState(false)
  const [defaultStart, setDefaultStart] = useState(startEp || 1)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const fileRef = useRef(null)

  const parseText = async (rawText, fname) => {
    if (!rawText.trim()) return
    setBusy(true); setErr('')
    try {
      const b64 = btoa(unescape(encodeURIComponent(rawText)))
      const r = await post('/api/novel/parse-file', { name: fname || 'paste.txt', data: b64, kind: 'script' })
      setItems(r.items || [])
      setHasNums(!!r.has_ep_numbers)
    } catch (e) { setErr(e.message || '解析失败') }
    setBusy(false)
  }
  const pickFile = async (file) => {
    if (!file) return
    setBusy(true); setErr('')
    try {
      const b64 = await fileToB64(file)
      const r = await post('/api/novel/parse-file', { name: file.name, data: b64, kind: 'script' })
      setFileName(file.name); setText(''); setItems(r.items || []); setHasNums(!!r.has_ep_numbers)
    } catch (e) { setErr(e.message || '文件解析失败') }
    setBusy(false)
  }
  const submit = async () => {
    if (!items.length) { setErr('请先导入文件或粘贴剧本文本并点击解析'); return }
    setBusy(true); setErr('')
    try {
      const r = await post(`/api/novel/books/${book.id}/scripts/apply`, { items, start_ep: defaultStart, source: fileName ? 'import' : 'paste' })
      onDone(r)
    } catch (e) { setErr(e.message || '写入失败'); setBusy(false) }
  }
  const previewEp = (it, i) => (it.ep_num > 0 ? it.ep_num : (defaultStart + i))

  return (
    <Modal title="导入剧本 · 自动按集对齐" sub="识别「第X集」标记自动对应到小说第 X 集；小说目录不足对应集数时会自动补齐占位集，保证剧本与集号严丝合缝" onClose={onClose} wide
      footer={<>
        <div className="nvs-err">{err}</div>
        <div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>取消</button>
        <button type="button" className="nvs-btn primary" disabled={busy || !items.length} onClick={submit}>{busy ? '正在对齐…' : `确认对齐写入 ${items.length} 段剧本`}</button></div>
      </>}>
      <input ref={fileRef} type="file" accept=".txt,.md,.markdown,.docx" style={{ display: 'none' }} onChange={e => { pickFile(e.target.files[0]); e.target.value = '' }} />
      <div className="nvs-toolbar-mini">
        <button type="button" className="nvs-btn sm" onClick={() => fileRef.current?.click()}>📄 选择剧本文件（txt/md/docx）</button>
        <button type="button" className="nvs-btn sm" onClick={() => parseText(text, fileName || 'paste.txt')} disabled={!text.trim() || busy}>🔍 解析下方粘贴文本</button>
        {fileName && <span className="nvs-mini-note">已解析文件：{fileName}</span>}
      </div>
      <textarea className="nvs-ta mono" rows="7" value={text} onChange={e => setText(e.target.value)} placeholder={'也可以直接把剧本粘贴到这里，例如：\n第1集 雨夜重逢\n场1 内景 客厅 夜\n沈孤鸿：你终于回来了。\n\n第2集 对峙\n场1 外景 天台 夜\n△ 雨水顺着刀锋滴落……'} />
      {!hasNums && items.length > 0 && (
        <div className="nvs-warn" style={{ marginTop: 10 }}>
          未识别到「第X集」标题，将按顺序从第 <input type="number" className="nvs-in tiny" min="1" value={defaultStart} onChange={e => setDefaultStart(Math.max(1, Number(e.target.value) || 1))} /> 集开始对齐（当前共 {items.length} 段）。
        </div>
      )}
      {items.length > 0 && (
        <div className="nvs-preview-list" style={{ marginTop: 10 }}>
          {items.map((it, i) => (
            <div className="nvs-pv-row" key={i}><span className="nvs-pv-num script">→ 第{previewEp(it, i)}集</span><span className="nvs-pv-title">{it.title || (it.content || '').slice(0, 24) + '…'}</span><span className="nvs-pv-w">{fmtW((it.content || '').length)}</span></div>
          ))}
        </div>
      )}
    </Modal>
  )
}

/* ---------------- 归档设置弹窗（实时预览 MD 分组） ---------------- */
function ArchiveModal({ book, onClose, onSaved }) {
  const [mdStep, setMdStep] = useState(book.md_step)
  const [volStep, setVolStep] = useState(book.vol_step)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const chs = book.chapters || []
  const preview = useMemo(() => {
    const nonEmpty = chs.filter(c => c.chars > 0)
    const pool = nonEmpty.length ? nonEmpty : chs.slice(0, 1)
    const out = []
    for (let i = 0; i < pool.length; i += mdStep) {
      const g = pool.slice(i, i + mdStep)
      if (g.length) {
        const a = g[0].num, b = g[g.length - 1].num
        const pad = (chs[chs.length - 1]?.num || 99) >= 100 ? 3 : 2
        out.push({ name: `《${book.title}》小说·第${String(a).padStart(pad, '0')}-${String(b).padStart(pad, '0')}集.md`, range: `第 ${a} ~ ${b} 集（${g.length} 集）` })
      }
    }
    return out
  }, [chs, mdStep, book.title])

  const save = async () => {
    setBusy(true); setErr('')
    try {
      await patch('/api/novel/books/' + book.id, { md_step: mdStep, vol_step: volStep })
      onSaved()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title="项目库自动归档设置" sub={`专属项目库：「${book.kb_name || book.title}」 · 文件夹：小说 / 设定与大纲`} onClose={onClose} wide
      footer={<>
        <div className="nvs-err">{err}</div>
        <div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>取消</button>
        <button type="button" className="nvs-btn primary" disabled={busy} onClick={save}>{busy ? '正在重排同步…' : '保存并立即适配项目库'}</button></div>
      </>}>
      <div className="nvs-f-row2">
        <label className="nvs-lb">每个 Markdown 文件合并几集<input type="number" min="1" max="200" className="nvs-in" value={mdStep} onChange={e => setMdStep(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} /></label>
        <label className="nvs-lb">目录分卷大小（几集一卷）<input type="number" min="2" max="1000" className="nvs-in" value={volStep} onChange={e => setVolStep(Math.max(2, Math.min(1000, Number(e.target.value) || 2)))} /></label>
      </div>
      <div className="nvs-tipbox"><p>修改后项目库会自动适配：不够一组合成也会单独成文件，多余旧分组文件自动移除，历史版本保留可回滚。点击「在项目中查看」可打开项目库页。</p></div>
      <div className="nvs-sub-t">保存后项目库「小说」文件夹将包含 {preview.length} 个 MD 文件：</div>
      <div className="nvs-preview-list tall">
        {preview.map(p => <div className="nvs-pv-row" key={p.name}><span className="nvs-pv-ic">📝</span><span className="nvs-pv-title mono">{p.name}</span><span className="nvs-pv-w">{p.range}</span></div>)}
      </div>
      <div style={{ marginTop: 10 }}><button type="button" className="nvs-btn sm" onClick={() => { location.hash = '#/knowledge' }}>前往「项目库」页面查看 ↗</button></div>
    </Modal>
  )
}

/* ---------------- 导出弹窗 ---------------- */
function ExportModal({ book, onClose }) {
  const maxEp = (book.chapters || []).reduce((m, c) => Math.max(m, c.num), 0) || 1
  const maxVol = Math.max(1, Math.ceil(maxEp / (book.vol_step || 50)))
  const [scope, setScope] = useState('all')
  const [start, setStart] = useState(1)
  const [end, setEnd] = useState(maxEp)
  const [vol, setVol] = useState(1)
  const [fmt, setFmt] = useState('md')
  const [target, setTarget] = useState('novel')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const doExport = async () => {
    setBusy(true); setErr('')
    try {
      await downloadFile(`/api/novel/books/${encodeURIComponent(book.id)}/export?scope=${scope}&start=${start}&end=${end}&vol=${vol}&fmt=${fmt}&target=${target}`)
      onClose()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title={`导出《${book.title}》`} sub="支持按集、按卷、按全部导出；短剧模式也可直接导出改编剧本" onClose={onClose}
      footer={<><div className="nvs-err">{err}</div><div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>取消</button><button type="button" className="nvs-btn primary" disabled={busy} onClick={doExport}>{busy ? '打包中…' : '⬇ 立即下载'}</button></div></>}>
      <div className="nvs-form">
        <label className="nvs-lb">导出内容范围
          <div className="nvs-radio-row">
            <label><input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} /> 按全部（整本）</label>
            <label><input type="radio" checked={scope === 'volume'} onChange={() => setScope('volume')} /> 按卷</label>
            <label><input type="radio" checked={scope === 'range'} onChange={() => setScope('range')} /> 按集（自选区间）</label>
          </div>
        </label>
        {scope === 'volume' && (
          <label className="nvs-lb">选择第几卷（每卷 {book.vol_step} 集）
            <select className="nvs-in" value={vol} onChange={e => setVol(Number(e.target.value))}>
              {Array.from({ length: maxVol }, (_, i) => i + 1).map(v => <option key={v} value={v}>第 {v} 卷（第 {(v - 1) * book.vol_step + 1} ~ {Math.min(maxEp, v * book.vol_step)} 集）</option>)}
            </select>
          </label>
        )}
        {scope === 'range' && (
          <div className="nvs-f-row2">
            <label className="nvs-lb">起始集（第几集）<input type="number" min="1" max={maxEp} className="nvs-in" value={start} onChange={e => setStart(Math.max(1, Number(e.target.value) || 1))} /></label>
            <label className="nvs-lb">结束集（第几集）<input type="number" min="1" max={maxEp} className="nvs-in" value={end} onChange={e => setEnd(Math.max(1, Number(e.target.value) || 1))} /></label>
          </div>
        )}
        {book.mode === 'drama' && (
          <label className="nvs-lb">导出对象
            <div className="nvs-radio-row">
              <label><input type="radio" checked={target === 'novel'} onChange={() => setTarget('novel')} /> 小说正文</label>
              <label><input type="radio" checked={target === 'script'} onChange={() => setTarget('script')} /> 已生成的短剧剧本</label>
            </div>
          </label>
        )}
        <label className="nvs-lb">文件格式
          <div className="nvs-radio-row">
            <label><input type="radio" checked={fmt === 'md'} onChange={() => setFmt('md')} /> Markdown（.md）</label>
            <label><input type="radio" checked={fmt === 'txt'} onChange={() => setFmt('txt')} /> 纯文本（.txt）</label>
            <label><input type="radio" checked={fmt === 'zip'} onChange={() => setFmt('zip')} /> ZIP 压缩包（分卷/分集多文件）</label>
          </div>
        </label>
      </div>
    </Modal>
  )
}

/* ---------------- 防误删确认弹窗 ---------------- */
function DeleteBookModal({ book, onClose, onDone }) {
  const [info, setInfo] = useState(null)
  const [inputName, setInputName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { get(`/api/novel/books/${encodeURIComponent(book.id)}/delete-preview`).then(setInfo).catch(e => setErr(e.message)) }, [book.id])
  const okMatch = inputName.trim() === book.title
  const submit = async () => {
    if (!okMatch) return
    setBusy(true); setErr('')
    try {
      await del(`/api/novel/books/${encodeURIComponent(book.id)}?confirm_name=${encodeURIComponent(book.title)}`)
      onDone()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title="删除小说 · 安全保护" sub="为避免误删，请核对下方将被清理的内容，并输入完整书名确认" onClose={onClose}
      footer={<><div className="nvs-err">{err}</div><div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>我再想想</button><button type="button" className="nvs-btn danger" disabled={!okMatch || busy} onClick={submit}>{busy ? '处理中…' : '确认移入回收站'}</button></div></>}>
      <div className="nvs-del-list">
        <div className="nvs-del-book">《{book.title}》</div>
        {info ? (
          <ul>
            <li>小说目录：<b>{info.chapter_count}</b> 集，共 <b>{fmtW(info.word_count)}</b> 正文</li>
            <li>专属项目库「{info.kb_name}」内归档文档：<b>{info.kb_docs}</b> 份（含正文 MD 与设定文件）</li>
            {info.published_scripts > 0 && <li className="warn-t">当前已挂载到短剧工作台的剧本引用：<b>{info.published_scripts}</b> 份{info.published_shots > 0 ? `，关联分镜镜头 ${info.published_shots} 个` : ''}</li>}
          </ul>
        ) : <div className="nvs-mini-note">正在统计关联数据…</div>}
      </div>
      <div className="nvs-tipbox safe">
        <b>🛡 三重防误删保护</b>
        <p>1. 点击确认后会<b>立即撤回并隐藏外部所有引用</b>（短剧工作室、分镜、工作台项目列表中不再出现），剧本与分镜数据完整备份保留。<br />
        2. 随后放入<b>回收站</b>（不会立刻销毁正文），你可以随时在「回收站」一键恢复。<br />
        3. 只有进入回收站后再次输入完整书名执行「彻底删除」，才会永久清除该项目库文件夹、所有 MD 与全部小说数据。</p>
      </div>
      <label className="nvs-lb">请输入完整小说名称「<b>{book.title}</b>」以确认<input className="nvs-in" value={inputName} onChange={e => setInputName(e.target.value)} placeholder={book.title} autoFocus /></label>
    </Modal>
  )
}

/* ---------------- 回收站弹窗 ---------------- */
function TrashModal({ trash, onClose, onChange }) {
  const [busyId, setBusyId] = useState('')
  const restore = async (b) => {
    setBusyId(b.id)
    try { await post(`/api/novel/books/${b.id}/restore`); await onChange() } catch (e) { uiAlert(e.message) }
    setBusyId('')
  }
  const purge = async (b) => {
    const nm = window.prompt(`【最后一步 · 彻底删除不可恢复】\n将永久删除《${b.title}》全部 ${b.chapter_count} 集正文、历史版本、AGENT 对话记录，以及专属项目库「${b.kb_name}」里的全部文件夹和 MD 文档。\n\n请输入完整书名「${b.title}」确认彻底删除：`)
    if (nm === null) return
    if (nm !== b.title) { toast('输入名称不一致，已取消彻底删除'); return }
    setBusyId(b.id)
    try { await post(`/api/novel/books/${b.id}/purge?confirm_name=${encodeURIComponent(b.title)}`); await onChange(); toast('已彻底删除并清理所有关联数据') } catch (e) { uiAlert(e.message) }
    setBusyId('')
  }
  return (
    <Modal title="小说回收站" sub="移入回收站的小说已从短剧工作台等外部模块撤回引用；恢复后数据原样回到书架" onClose={onClose}
      footer={<div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>关闭</button></div>}>
      {!trash.length ? <div className="nvs-empty-mini">回收站是空的，没有待清理的小说</div> : (
        <div className="nvs-trash-list">
          {trash.map(b => (
            <div className="nvs-trash-row" key={b.id}>
              <div className="nvs-trash-info"><b>《{b.title}》</b><span>{b.chapter_count} 集 · {fmtW(b.word_count)} · 删除于 {fmtTime(b.trash_at)}</span></div>
              <div className="nvs-btns-r">
                <button type="button" className="nvs-btn sm" disabled={busyId === b.id} onClick={() => restore(b)}>↺ 恢复</button>
                <button type="button" className="nvs-btn sm danger" disabled={busyId === b.id} onClick={() => purge(b)}>彻底删除</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

/* ---------------- 历史版本弹窗 ---------------- */
function VersionsModal({ chapter, onClose, onRestored }) {
  const [list, setList] = useState([])
  const [viewContent, setViewContent] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { get(`/api/novel/chapters/${chapter.id}/versions`).then(d => setList(d.versions || [])).catch(() => {}) }, [chapter.id])
  useEffect(() => { load() }, [load])
  const view = async (v) => { const d = await get(`/api/novel/versions/${v.id}`); setViewContent(d) }
  const rollback = async (v) => {
    if (!(await uiConfirm(`确定把本章恢复到 ${fmtTime(v.created_at)} 的版本吗？当前正文会先自动保存为一个新版本，不会丢失。`))) return
    setBusy(true)
    try { const ch = await post(`/api/novel/versions/${v.id}/restore`); onRestored(ch) } catch (e) { uiAlert(e.message); setBusy(false) }
  }
  return (
    <Modal title={`历史版本 · 第${chapter.num}集`} sub="系统在大幅修改、AI 写入或手动存快照前自动保留旧稿，可随时安全回滚" onClose={onClose} wide
      footer={<div className="nvs-btns-r"><button type="button" className="nvs-btn" onClick={onClose}>关闭</button></div>}>
      {!list.length ? <div className="nvs-empty-mini">暂无历史版本快照（编辑产生大幅改动或点击「存版本快照」后会出现在这里）</div> : (
        <div className="nvs-ver-wrap">
          <div className="nvs-ver-list">
            {list.map(v => (
              <div key={v.id} className={'nvs-ver-item' + (viewContent?.id === v.id ? ' active' : '')} onClick={() => view(v)}>
                <div><b>{fmtTime(v.created_at)}</b><span>{v.source}</span></div>
                <div className="nvs-ver-meta"><span>{v.chars} 字</span><button type="button" className="nvs-btn xs" disabled={busy} onClick={(e) => { e.stopPropagation(); rollback(v) }}>恢复此版</button></div>
              </div>
            ))}
          </div>
          <div className="nvs-ver-view">{viewContent ? viewContent.content : '点击左侧任意版本查看当时的正文内容'}</div>
        </div>
      )}
    </Modal>
  )
}

/* ---------------- 批量生成剧本弹窗 ---------------- */
function BatchGenModal({ book, onClose, onDone }) {
  const maxEp = (book.chapters || []).reduce((m, c) => Math.max(m, c.num), 0) || 1
  const [start, setStart] = useState(1)
  const [end, setEnd] = useState(Math.min(5, maxEp))
  const [overwrite, setOverwrite] = useState(false)
  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState([])
  const [done, setDone] = useState(0)
  const [total, setTotal] = useState(0)
  const stopRef = useRef(false)

  const run = async () => {
    const a = Math.max(1, Math.min(maxEp, start)), b = Math.max(a, Math.min(maxEp, end))
    const list = []
    for (let n = a; n <= b; n++) {
      if (!overwrite && book.scripts_map && book.scripts_map[String(n)] && book.scripts_map[String(n)].chars > 0) continue
      list.push(n)
    }
    if (!list.length) { toast('所选范围内没有需要生成的集（已勾选跳过已有剧本）'); return }
    setRunning(true); stopRef.current = false; setLogs([]); setDone(0); setTotal(list.length)
    for (let i = 0; i < list.length; i++) {
      if (stopRef.current) break
      const n = list[i]
      setLogs(l => [...l, { ep: n, status: 'run', text: '生成中…' }])
      try {
        await post(`/api/novel/books/${encodeURIComponent(book.id)}/scripts/generate`, { ep_num: n })
        setLogs(l => l.map(x => x.ep === n ? { ...x, status: 'ok', text: '完成' } : x))
      } catch (e) {
        setLogs(l => l.map(x => x.ep === n ? { ...x, status: 'err', text: e.message || '失败' } : x))
      }
      setDone(i + 1)
      await onDone(true)
    }
    setRunning(false)
  }
  return (
    <Modal title="批量一键生成短剧剧本" sub="按小说章节正文逐集改编成短剧剧本，自动按集对齐并同步到短剧工作台" onClose={onClose}
      footer={<div className="nvs-btns-r">{running ? <button type="button" className="nvs-btn" onClick={() => { stopRef.current = true }}>停止后续生成</button> : <button type="button" className="nvs-btn" onClick={onClose}>关闭</button>}<button type="button" className="nvs-btn primary" disabled={running} onClick={run}>{running ? '正在生成…' : '开始生成'}</button></div>}>
      <div className="nvs-f-row2">
        <label className="nvs-lb">从第几集<input type="number" className="nvs-in" min="1" max={maxEp} value={start} onChange={e => setStart(Number(e.target.value) || 1)} /></label>
        <label className="nvs-lb">到第几集<input type="number" className="nvs-in" min="1" max={maxEp} value={end} onChange={e => setEnd(Number(e.target.value) || 1)} /></label>
      </div>
      <label className="nvs-radio-row" style={{ marginBottom: 12 }}><label><input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)} /> 覆盖已经生成过剧本的集</label></label>
      {total > 0 && <div className="nvs-progress"><div className="nvs-progress-bar" style={{ width: Math.round(done / total * 100) + '%' }} /></div>}
      {!!logs.length && <div className="nvs-log-list">{logs.map((l, i) => <div key={i} className={'nvs-log-row ' + l.status}><span>第{l.ep}集</span><span>{l.text}</span></div>)}</div>}
    </Modal>
  )
}

/* ---------------- 模式说明弹窗 ---------------- */
function ModeHelpModal({ onClose }) {
  return (
    <Modal title="两种模式有什么区别？" sub="一本小说可以随时在两种模式间切换，正文和设定永远不会丢" onClose={onClose} wide
      footer={<div className="nvs-btns-r"><button type="button" className="nvs-btn primary" onClick={onClose}>明白了</button></div>}>
      <div className="nvs-help-grid">
        <div className="nvs-help-card">
          <div className="nvs-help-h">✒️ 纯小说模式</div>
          <ul>
            <li>只写小说、看小说，右侧 AGENT 陪你对话续写、润色、扩写。</li>
            <li>新建或导入时自动在<b>项目库</b>建同名项目库和「小说」文件夹。</li>
            <li>按你设置的「每 N 集一个 MD」自动合并存进项目库；改 N 立刻自动重新整理。</li>
            <li><b>完全隔离</b>：短剧工作室、分镜、项目列表等外部功能看不到也引用不到这本小说的内容。</li>
          </ul>
        </div>
        <div className="nvs-help-card drama">
          <div className="nvs-help-h">🎬 短剧模式</div>
          <ul>
            <li>小说照常写，同时多出「改编剧本」工具栏与剧本对照编辑。</li>
            <li>支持<b>一键生成剧本</b>（AI 改编）、<b>导入剧本文件</b>、<b>粘贴剧本</b>，全部自动按集号对齐。</li>
            <li>自动在工作台建立承载项目并发布剧本，<b>短剧工作室、分镜、导演台都能直接使用</b>。</li>
            <li>再切回纯小说模式时，已发布的剧本与分镜会完整备份收回并<b>立即对外隐藏</b>，下次切回自动恢复。</li>
          </ul>
        </div>
      </div>
    </Modal>
  )
}

/* ================= 主页面 ================= */
export default function NovelSystem(props) {
  const [books, setBooks] = useState([])
  const [trash, setTrash] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [book, setBook] = useState(null) // 当前书籍详情
  const [curCid, setCurCid] = useState('')
  const [chapter, setChapter] = useState(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftContent, setDraftContent] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saveState, setSaveState] = useState('idle') // idle | saving | saved
  const [autoSave, setAutoSave] = useState(true)
  const [viewTab, setViewTab] = useState('novel') // novel | script
  const [scriptObj, setScriptObj] = useState(null)
  const [scriptDraft, setScriptDraft] = useState('')
  const [scriptDirty, setScriptDirty] = useState(false)
  const [modal, setModal] = useState('')
  const [bookMenuOpen, setBookMenuOpen] = useState(false)
  const [bookSearch, setBookSearch] = useState('')
  const [leftOpen, setLeftOpen] = useState(true)
  const [aiOpen, setAiOpen] = useState(true)
  const [focusMode, setFocusMode] = useState(false)
  const [volCollapsed, setVolCollapsed] = useState({})
  const [chSearch, setChSearch] = useState('')
  const [generating, setGenerating] = useState(false)
  const [modeBusy, setModeBusy] = useState(false)
  const [toastMsg, setToastMsg] = useState('')

  // AGENT 状态
  const [msgs, setMsgs] = useState([])
  const [chatInput, setChatInput] = useState('')
  const [sending, setSending] = useState(false)
  const chatAbortRef = useRef(null)
  const chatBoxRef = useRef(null)

  const notify = (m) => { setToastMsg(m); setTimeout(() => setToastMsg(''), 3000) }

  const loadBooks = useCallback(async (keepTrash = true) => {
    const d = await get('/api/novel/books?include_trash=1')
    setBooks(d.books || [])
    setTrash(d.trash || [])
    setLoaded(true)
    return d.books || []
  }, [])

  const loadBookDetail = useCallback(async (bid) => {
    const d = await get('/api/novel/books/' + encodeURIComponent(bid))
    setBook(d)
    return d
  }, [])

  // 初始加载
  useEffect(() => {
    loadBooks().then(list => {
      const saved = localStorage.getItem('aistudio_novel_last_book') || ''
      const target = list.find(b => b.id === saved) || list[0]
      if (target) loadBookDetail(target.id).catch(() => {})
    }).catch(e => toast(e.message || '加载失败'))
  }, [loadBooks, loadBookDetail])

  useEffect(() => { if (book?.id) localStorage.setItem('aistudio_novel_last_book', book.id) }, [book?.id])

  // 加载当前章节正文 & 当前集剧本
  useEffect(() => {
    if (!book || !book.id) return
    const chs = book.chapters || []
    if (!chs.length) { setChapter(null); setCurCid(''); setDraftTitle(''); setDraftContent(''); setDirty(false); return }
    let targetId = curCid
    if (!targetId || !chs.some(c => c.id === targetId)) {
      const savedCid = localStorage.getItem('aistudio_novel_last_ch_' + book.id) || ''
      targetId = chs.some(c => c.id === savedCid) ? savedCid : chs[0].id
    }
    if (targetId !== curCid) setCurCid(targetId)
    let cancelled = false
    Promise.all([
      get('/api/novel/chapters/' + encodeURIComponent(targetId)),
      book.mode === 'drama' ? get(`/api/novel/books/${book.id}/scripts/${chs.find(c => c.id === targetId)?.num || 1}`) : Promise.resolve({ script: null }),
    ]).then(([ch, sr]) => {
      if (cancelled) return
      setChapter(ch); setDraftTitle(ch.title || ''); setDraftContent(ch.content || ''); setDirty(false); setSaveState('idle')
      setScriptObj(sr.script || null); setScriptDraft(sr.script?.content || ''); setScriptDirty(false)
    }).catch(e => { if (!cancelled) toast(e.message || '读取章节失败') })
    localStorage.setItem('aistudio_novel_last_ch_' + book.id, targetId)
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.id, curCid])

  // 短剧模式下刷新本集剧本引用（外部生成或批量生成后同步显示）
  useEffect(() => {
    if (book?.mode === 'drama' && viewTab === 'script' && chapter) {
      get(`/api/novel/books/${book.id}/scripts/${chapter.num}`).then(sr => {
        if (!scriptDirty) { setScriptObj(sr.script || null); setScriptDraft(sr.script?.content || '') }
      }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.scripts_map, viewTab])

  // 切书时重置章节指针并拉对话
  const selectBook = async (b) => {
    setBookMenuOpen(false)
    if (dirty && chapter) { await saveChapterNow(true) }
    setCurCid('')
    setViewTab('novel')
    const d = await loadBookDetail(b.id)
    const cid = (d.chapters && d.chapters[0]) ? d.chapters[0].id : ''
    setCurCid(cid)
    const cr = await get(`/api/novel/books/${b.id}/chat`)
    setMsgs(cr.messages || [])
  }

  useEffect(() => {
    if (book?.id) get(`/api/novel/books/${book.id}/chat`).then(cr => setMsgs(cr.messages || [])).catch(() => {})
    else setMsgs([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.id])

  useEffect(() => {
    if (chatBoxRef.current) chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight
  }, [msgs.length, msgs[msgs.length - 1]?.content])

  // 保存当前章（silent 时不弹提示）
  const saveChapterNow = useCallback(async (silent = false) => {
    if (!chapter) return false
    setSaveState('saving')
    try {
      const saved = await patch('/api/novel/chapters/' + chapter.id, { title: draftTitle, content: draftContent, source: 'manual' })
      setChapter(prev => prev && prev.id === saved.id ? { ...prev, title: saved.title, content: saved.content, updated_at: saved.updated_at } : prev)
      setDirty(false)
      setSaveState('saved')
      if (book) loadBookDetail(book.id).then(d => setBook(prev => prev && prev.id === d.id ? { ...prev, chapters: d.chapters, md_preview: d.md_preview, word_count: d.word_count, script_count: d.script_count, chapter_count: d.chapter_count } : prev)).catch(() => {})
      if (!silent) notify('已保存，并同步到项目库 MD')
      return true
    } catch (e) {
      setSaveState('idle')
      uiAlert('保存失败：' + (e.message || e))
      return false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter, draftTitle, draftContent, book])

  // 自动保存防抖（2秒）
  useEffect(() => {
    if (!dirty || !autoSave || !chapter) return
    const t = setTimeout(() => { saveChapterNow(true) }, 2000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, draftTitle, draftContent, autoSave])

  // Ctrl+S 手动保存
  useEffect(() => {
    const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (viewTab === 'novel') saveChapterNow(false); else saveScriptNow(false) } }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveChapterNow, viewTab, scriptDraft])

  const saveScriptNow = async (silent = false) => {
    if (!book || !chapter || !scriptDraft.trim()) { if (!silent) notify('剧本内容为空，无法保存'); return false }
    try {
      await post(`/api/novel/books/${book.id}/scripts/save`, { ep_num: chapter.num, content: scriptDraft, title: scriptObj?.title || `第${chapter.num}集` })
      setScriptDirty(false); setScriptObj(s => ({ ...(s || {}), content: scriptDraft, ep_num: chapter.num }))
      const d = await loadBookDetail(book.id); setBook(d)
      if (!silent) notify('剧本已保存' + (book.mode === 'drama' ? '并同步到短剧工作台' : ''))
      return true
    } catch (e) { uiAlert(e.message); return false }
  }

  // 切集（先保存未存稿）
  const switchChapter = async (cid) => {
    if (cid === curCid) return
    if (dirty) { const ok = await saveChapterNow(true); if (!ok) return }
    if (scriptDirty) { await saveScriptNow(true) }
    setCurCid(cid)
  }

  const createNewChapter = async () => {
    if (!book) return
    if (dirty) await saveChapterNow(true)
    const afterNum = chapter ? chapter.num : 0
    const ch = await post(`/api/novel/books/${book.id}/chapters`, { title: '', content: '', after_num: afterNum })
    const d = await loadBookDetail(book.id); setBook(d)
    setCurCid(ch.id)
    notify(`已新建第 ${ch.num} 集，并自动同步项目库`)
  }

  const deleteChapter = async (c) => {
    if (!(await uiConfirm(`确定删除第 ${c.num} 集「${c.title}」吗？\n若本集已有改编剧本，剧本会一并移除，后续集号自动前移保持对齐。`, '删除该集'))) return
    try {
      await del('/api/novel/chapters/' + c.id)
      if (curCid === c.id) setCurCid('')
      const d = await loadBookDetail(book.id); setBook(d)
      notify('已删除该集并重新对齐目录与项目库')
    } catch (e) { uiAlert(e.message) }
  }

  const moveChapter = async (c, dir) => {
    try {
      await post(`/api/novel/chapters/${c.id}/move`, { dir })
      if (dirty) await saveChapterNow(true)
      const d = await loadBookDetail(book.id); setBook(d)
      // 刷新当前打开的章节 num 显示
      if (curCid) { const ch = await get('/api/novel/chapters/' + curCid); setChapter(ch) }
    } catch (e) { uiAlert(e.message) }
  }

  // 切换模式（纯小说 ↔ 短剧）
  const switchMode = async (target) => {
    if (!book || modeBusy || book.mode === target) return
    if (dirty) { const ok = await saveChapterNow(true); if (!ok) return }
    if (target === 'novel') {
      const scCnt = book.script_count || 0
      if (scCnt > 0) {
        const ok = await uiConfirm(`切回「纯小说模式」后：\n已生成的 ${scCnt} 集剧本及关联分镜将从短剧工作室、分镜、工作台项目列表中全部隐藏（其他功能无法再引用或识别）。\n剧本与分镜数据会完整备份保留，下次切回短剧模式自动恢复。\n\n确定切换吗？`, '切换并隐藏外部引用')
        if (!ok) return
      }
    }
    setModeBusy(true)
    try {
      const r = await post(`/api/novel/books/${book.id}/mode`, { mode: target })
      setBook(prev => ({ ...prev, ...r.book }))
      const d = await loadBookDetail(book.id); setBook(d)
      setViewTab('novel')
      notify(target === 'novel' ? '已切到纯小说模式：外部引用已全部隐藏，仅保留项目库小说归档' : '已切到短剧模式：剧本已同步发布到短剧工作台')
    } catch (e) { uiAlert('切换失败：' + (e.message || e)) }
    setModeBusy(false)
  }

  // 一键生成当前集剧本
  const genCurrentScript = async () => {
    if (!book || !chapter || generating) return
    if (dirty) { const ok = await saveChapterNow(true); if (!ok) return }
    if (!(draftContent || '').trim()) { notify('当前集小说正文为空，请先写小说或让 AGENT 帮你写'); return }
    setGenerating(true)
    try {
      const r = await post(`/api/novel/books/${book.id}/scripts/generate`, { ep_num: chapter.num })
      setScriptObj(r.script); setScriptDraft(r.script?.content || ''); setScriptDirty(false); setViewTab('script')
      const d = await loadBookDetail(book.id); setBook(d)
      notify(`第 ${chapter.num} 集剧本已生成` + (book.mode === 'drama' ? '并同步到短剧工作台' : ''))
    } catch (e) { uiAlert('生成剧本失败：' + (e.message || e)) }
    setGenerating(false)
  }

  // 去短剧工作室（带上该书承载项目 id）
  const openInStudio = async () => {
    if (!book) return
    let dpid = book.drama_pid
    if (!dpid || book.mode !== 'drama') {
      const r = await post(`/api/novel/books/${book.id}/mode`, { mode: 'drama' })
      dpid = r.book.drama_pid
      await loadBookDetail(book.id)
    }
    if (props.setProject && dpid) props.setProject(dpid)
    try { localStorage.setItem('aistudio_pid', dpid); localStorage.setItem('aistudio_short_pid', dpid) } catch (e) {}
    location.hash = '#/scripts'
  }

  // AGENT 发送
  const sendChat = async (presetText) => {
    const text = (presetText !== undefined ? presetText : chatInput).trim()
    if (!text || sending || !book) return
    if (presetText === undefined) setChatInput('')
    setSending(true)
    setMsgs(m => [...m, { role: 'user', content: text }, { role: 'assistant', content: '', _stream: true }])
    const ctrl = new AbortController()
    chatAbortRef.current = ctrl
    let acc = ''
    try {
      await streamNovelChat(book.id, { content: text, chapter_id: chapter?.id || '' }, (ev, d) => {
        if (ev === 'delta') {
          acc += d.text || ''
          const copy = acc
          setMsgs(m => { const c = [...m]; const last = c[c.length - 1]; if (last && last.role === 'assistant') c[c.length - 1] = { ...last, content: copy }; return c })
        } else if (ev === 'error') {
          setMsgs(m => { const c = [...m]; const last = c[c.length - 1]; if (last && last.role === 'assistant' && !last.content) c[c.length - 1] = { ...last, content: '⚠ ' + (d.message || '调用失败') }; return c })
        }
      }, ctrl.signal)
    } catch (e) {
      if (e.name !== 'AbortError') {
        setMsgs(m => { const c = [...m]; const last = c[c.length - 1]; if (last && last.role === 'assistant' && !last.content) c[c.length - 1] = { ...last, content: '⚠ ' + (e.message || '请求失败') }; return c })
      }
    }
    setMsgs(m => {
      const c = [...m]
      const last = c[c.length - 1]
      if (last && last.role === 'assistant' && last._stream) {
        const clean = Object.assign({}, last); delete clean._stream; c[c.length - 1] = clean
      }
      return c
    })
    setSending(false)
    chatAbortRef.current = null
  }

  const saveExplicitContent = async (title, content) => {
    if (!chapter) return false
    setSaveState('saving')
    try {
      const saved = await patch('/api/novel/chapters/' + chapter.id, { title, content, source: 'ai', snapshot: true })
      setChapter(saved); setDraftTitle(saved.title || ''); setDraftContent(saved.content || ''); setDirty(false); setSaveState('saved')
      const d = await loadBookDetail(book.id)
      setBook(prev => prev && prev.id === d.id ? { ...prev, chapters: d.chapters, md_preview: d.md_preview, word_count: d.word_count, chapter_count: d.chapter_count } : prev)
      return true
    } catch (e) { uiAlert('自动保存失败：' + e.message); return false }
  }

  const applyAiToChapter = async (text, action) => {
    if (!chapter || !text.trim()) return
    const ex = extractChapterFromText(text, book?.title || '')
    if (action === 'append') {
      const next = (draftContent || '').trim() + (draftContent.trim() ? '\n\n' : '') + ex.content
      setViewTab('novel')
      const ok = await saveExplicitContent(draftTitle, next)
      if (ok) notify('已插入本章末尾并同步到项目库 MD')
    } else if (action === 'replace') {
      if (!(await uiConfirm('确定用这段内容替换当前章正文吗？（原稿会自动存为历史版本，可在「历史版本」找回）', '替换正文'))) return
      setViewTab('novel')
      const ok = await saveExplicitContent(draftTitle, ex.content)
      if (ok) notify('已替换本章正文并同步到项目库 MD')
    } else if (action === 'new') {
      if (dirty) await saveChapterNow(true)
      const cleanTitle = ex.title.replace(/^第\s*\d+\s*[集章]\s*/, '') || ex.title
      const ch = await post(`/api/novel/books/${book.id}/chapters`, { title: cleanTitle, content: ex.content, after_num: chapter.num })
      const d = await loadBookDetail(book.id); setBook(d)
      setCurCid(ch.id); setViewTab('novel')
      notify(`已保存为第 ${ch.num} 集「${ch.title}」并归档到项目库`)
    }
  }

  // 目录分卷与搜索过滤
  const groupedVolumes = useMemo(() => {
    if (!book) return []
    const step = book.vol_step || 50
    const kw = chSearch.trim().toLowerCase()
    const chs = (book.chapters || []).filter(c => !kw || (c.title || '').toLowerCase().includes(kw) || String(c.num) === kw)
    const groups = []
    chs.forEach(c => {
      const vIdx = Math.floor((c.num - 1) / step)
      let g = groups.find(x => x.vIdx === vIdx)
      if (!g) { g = { vIdx, title: `第 ${vIdx + 1} 卷`, range: `第 ${vIdx * step + 1} ~ ${(vIdx + 1) * step} 集`, list: [] }; groups.push(g) }
      g.list.push(c)
    })
    return groups
  }, [book, chSearch])

  const curChs = book?.chapters || []
  const curIdx = curChs.findIndex(c => c.id === curCid)

  // AI 快捷指令
  const quickPrompts = book?.mode === 'drama'
    ? [['✨ 续写本章', '请根据当前章节剧情自然续写 800 字左右的小说正文，保持文风一致，结尾留悬念钩子。'],
      ['🎬 本集改编建议', '请从短剧改编角度分析当前这一集：核心冲突、高光场面、钩子结尾、适合删减或强化的段落。'],
      ['🪝 强化钩子', '请帮我优化本章结尾，给出 3 个更有悬念、让观众想立刻看下一集的结尾方案。'],
      ['👤 润色对白', '请检查并润色当前章人物对话，让台词更符合人物性格、更有潜台词和冲突感。']]
    : [['✨ 续写本章', '请紧接当前章节正文自然续写 800 字左右，保持原有文风与视角，不要重复已有内容。'],
      ['🖋 润色本章', '请帮我润色当前这一章，提升画面感、节奏和代入感，保留剧情走向不变，直接给出润色后的完整正文。'],
      ['🔍 扩写细节', '请针对当前章节中的高光场景做细节扩写建议，补充环境氛围、动作和心理描写。'],
      ['🧭 下集大纲', '根据前文剧情走向，帮我设计下一集的详细剧情大纲（包含开场、冲突升级、转折与结尾钩子）。']]

  return (
    <div className={'nvs-page' + (focusMode ? ' focus' : '')}>
      {toastMsg && <div className="nvs-float-toast">{toastMsg}</div>}

      {/* ---------------- 顶栏 ---------------- */}
      <div className="nvs-top">
        <div className="nvs-top-l">
          <button type="button" className="nvs-icon-btn" title={leftOpen ? '收起目录栏' : '展开目录栏'} onClick={() => setLeftOpen(v => !v)}>☰</button>
          {book ? (
            <div className="nvs-book-switch-wrap">
              <div className="nvs-book-pill" onClick={() => setBookMenuOpen(v => !v)}>
                <span className="nvs-book-emblem">📖</span>
                <div className="nvs-book-meta"><b>{book.title}</b><span>{book.chapter_count} 集 · {fmtW(book.word_count)}{book.author ? ` · ${book.author}` : ''}</span></div>
                <span className="nvs-caret">{bookMenuOpen ? '▴' : '▾'}</span>
              </div>
              {bookMenuOpen && (
                <div className="nvs-book-drop">
                  <div className="nvs-drop-search"><input placeholder="搜索书架上的小说…" value={bookSearch} onChange={e => setBookSearch(e.target.value)} autoFocus /></div>
                  <div className="nvs-drop-list">
                    {books.filter(b => !bookSearch.trim() || b.title.toLowerCase().includes(bookSearch.toLowerCase())).map(b => (
                      <div key={b.id} className={'nvs-drop-item' + (b.id === book.id ? ' active' : '')} onClick={() => selectBook(b)}>
                        <span className="nvs-drop-ic">{b.mode === 'drama' ? '🎬' : '📖'}</span>
                        <div className="nvs-drop-tx"><b>{b.title}</b><span>{b.mode === 'drama' ? '短剧模式' : '纯小说'} · {b.chapter_count} 集</span></div>
                      </div>
                    ))}
                    {!books.length && <div className="nvs-drop-empty">书架还没有小说</div>}
                  </div>
                  <div className="nvs-drop-foot">
                    <button type="button" onClick={() => { setBookMenuOpen(false); setModal('new') }}>＋ 新建小说</button>
                    <button type="button" onClick={() => { setBookMenuOpen(false); setModal('importNovel') }}>📥 导入小说</button>
                    <button type="button" onClick={() => { setBookMenuOpen(false); setModal('trash') }}>🗑 回收站{trash.length ? `(${trash.length})` : ''}</button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="nvs-top-title">小说系统</div>
          )}
        </div>

        {book && (
          <div className="nvs-mode-switch-wrap">
            <div className={'nvs-mode-switch ' + book.mode + (modeBusy ? ' busy' : '')}>
              <button type="button" className={'nvs-ms-btn' + (book.mode === 'novel' ? ' active' : '')} onClick={() => switchMode('novel')}>
                <span className="nvs-ms-ic">✒️</span><div><b>纯小说模式</b><small>只归档项目库</small></div>
              </button>
              <button type="button" className={'nvs-ms-btn' + (book.mode === 'drama' ? ' active' : '')} onClick={() => switchMode('drama')}>
                <span className="nvs-ms-ic">🎬</span><div><b>短剧模式</b><small>联动短剧</small></div>
              </button>
            </div>
            <button type="button" className="nvs-help-dot" title="两种模式有什么区别？" onClick={() => setModal('modeHelp')}>?</button>
          </div>
        )}

        <div className="nvs-top-r">
          {book && (
            <>
              <button type="button" className="nvs-btn sm ghost-kb" onClick={() => setModal('archive')} title="设置每几集一个 MD，并预览项目库归档"><span className="nvs-dot-live" />项目库 MD：{book.md_preview?.length || 0} 份</button>
              <button type="button" className="nvs-btn sm" onClick={() => setModal('settings')} title="修改书籍资料、大纲、人物设定与归档规则">⚙ 设定</button>
              <button type="button" className="nvs-btn sm" onClick={() => setModal('export')}>⬇ 导出</button>
              <button type="button" className="nvs-icon-btn danger-h" title="删除本小说（三重防误删保护）" onClick={() => setModal('delete')}>🗑</button>
            </>
          )}
          {!book && loaded && (
            <>
              <button type="button" className="nvs-btn sm" onClick={() => setModal('importNovel')}>📥 导入小说</button>
              <button type="button" className="nvs-btn sm primary" onClick={() => setModal('new')}>＋ 新建小说</button>
            </>
          )}
          <button type="button" className="nvs-icon-btn" title={aiOpen ? '收起右侧 AGENT' : '打开小说 AGENT'} onClick={() => setAiOpen(v => !v)}>✦</button>
        </div>
      </div>

      {/* ---------------- 短剧模式专属工具条 ---------------- */}
      {book && book.mode === 'drama' && (
        <div className="nvs-drama-bar">
          <div className="nvs-db-left">
            <span className="nvs-db-tag">🎬 短剧改编</span>
            <span className="nvs-db-stat">已生成剧本 <b>{book.script_count}</b> / {book.chapter_count} 集</span>
          </div>
          <div className="nvs-db-actions">
            <button type="button" className="nvs-btn xs primary" disabled={generating || !chapter} onClick={genCurrentScript}>{generating ? '⏳ 生成中…' : '✨ 一键生成本集剧本'}</button>
            <button type="button" className="nvs-btn xs" onClick={() => setModal('batchGen')}>⚡ 批量生成</button>
            <button type="button" className="nvs-btn xs" onClick={() => setModal('importScript')}>📄 导入剧本</button>
            <button type="button" className="nvs-btn xs" onClick={() => setModal('pasteScript')}>📋 粘贴剧本</button>
            <span className="nvs-db-sep" />
            <button type="button" className="nvs-btn xs accent-outline" onClick={openInStudio}>在短剧工作室打开 ↗</button>
          </div>
        </div>
      )}

      {/* ---------------- 主体 ---------------- */}
      {loaded && !book ? (
        <div className="nvs-welcome">
          <div className="nvs-w-hero">
            <div className="nvs-w-orb">📖</div>
            <h2>小说创作空间</h2>
            <p>从一本小说开始。专注写小说时，它只属于项目库；需要拍成短剧时，一键切换模式，剧本与分镜全站自动接力。</p>
            <div className="nvs-w-actions">
              <button type="button" className="nvs-btn primary lg" onClick={() => setModal('new')}>＋ 新建一本小说</button>
              <button type="button" className="nvs-btn lg" onClick={() => setModal('importNovel')}>📥 导入已有小说（txt / md / docx）</button>
              {!!trash.length && <button type="button" className="nvs-btn lg" onClick={() => setModal('trash')}>🗑 回收站（{trash.length}）</button>}
            </div>
          </div>
          <div className="nvs-w-modes">
            <div className="nvs-w-mcard">
              <div className="nvs-w-mtop">✒️ 纯小说模式 <span>纯粹写作 · 隐私归档</span></div>
              <p>只想安安静静写小说？选它。AGENT 陪你写大纲、编正文、润色对白，内容只归档进项目库的专属文件夹，按你设定的「每几集一个 MD」自动打包，其他功能看不到也引用不到。</p>
            </div>
            <div className="nvs-w-mcard">
              <div className="nvs-w-mtop">🎬 短剧模式 <span>小说改编 · 全站联动</span></div>
              <p>小说准备影视化时切过来。一键把小说改成剧本，也能直接导入或粘贴剧本按集自动对齐；剧本和分镜同步给短剧工作室、导演台直接使用，导出可按集、按卷、按全部。</p>
            </div>
          </div>
          {!!books.length && (
            <div className="nvs-w-shelf">
              <div className="nvs-sub-t">我的书架</div>
              <div className="nvs-shelf-grid">
                {books.map(b => (
                  <div key={b.id} className="nvs-shelf-card" onClick={() => selectBook(b)}>
                    <div className="nvs-shelf-cover"><span>{(b.title || '书').slice(0, 4)}</span></div>
                    <b>{b.title}</b><span>{b.mode === 'drama' ? '🎬 短剧模式' : '✒️ 纯小说'} · {b.chapter_count} 集 · {fmtW(b.word_count)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : book ? (
        <div className="nvs-body">
          {/* 左栏：目录 */}
          {leftOpen && !focusMode && (
            <aside className="nvs-left">
              <div className="nvs-left-head">
                <input className="nvs-in sm" placeholder="🔍 搜索集号 / 标题…" value={chSearch} onChange={e => setChSearch(e.target.value)} />
                <div className="nvs-left-btns">
                  <button type="button" className="nvs-btn xs primary" onClick={createNewChapter} title="在当前选中的集之后插入新集">＋ 新建一集</button>
                  <button type="button" className="nvs-btn xs" onClick={() => setModal('importNovel')} title="导入整本或多集小说文件">📥 导入</button>
                </div>
              </div>
              <div className="nvs-ch-list">
                {groupedVolumes.map(g => {
                  const collapsed = volCollapsed[g.vIdx]
                  return (
                    <div className="nvs-vol-group" key={g.vIdx}>
                      <div className="nvs-vol-head" onClick={() => setVolCollapsed(s => ({ ...s, [g.vIdx]: !s[g.vIdx] }))}>
                        <span>{collapsed ? '▸' : '▾'} {g.title}</span><em>{g.list.length} 集</em>
                      </div>
                      {!collapsed && g.list.map(c => {
                        const sc = book.scripts_map && book.scripts_map[String(c.num)]
                        const hasSc = !!(sc && sc.chars > 0)
                        return (
                          <div key={c.id} className={'nvs-ch-row' + (c.id === curCid ? ' active' : '')} onClick={() => switchChapter(c.id)}>
                            <span className={'nvs-ch-dot' + (c.chars > 0 ? ' written' : '')} title={c.chars > 0 ? `已写 ${c.chars} 字` : '尚未写正文'} />
                            <div className="nvs-ch-tx">
                              <div className="nvs-ch-name" title={c.title}><span className="nvs-ch-name-t">{(c.title && /第\s*\d+\s*[集章]/.test(c.title)) ? c.title : `第${c.num}集${c.title ? ' ' + c.title : ''}`}</span></div>
                              <div className="nvs-ch-sub">{c.chars ? fmtW(c.chars) : '未写'}{book.mode === 'drama' && hasSc && <i className="nvs-sc-badge" title={`已有剧本（${sc.chars} 字）`}>剧本</i>}</div>
                            </div>
                            <div className="nvs-ch-ops" onClick={e => e.stopPropagation()}>
                              <button type="button" title="上移（后续集号自动重排）" onClick={() => moveChapter(c, -1)}>↑</button>
                              <button type="button" title="下移" onClick={() => moveChapter(c, 1)}>↓</button>
                              <button type="button" className="del" title="删除该集" onClick={() => deleteChapter(c)}>×</button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
                {!groupedVolumes.length && <div className="nvs-empty-mini">没有匹配的集</div>}
              </div>
              <div className="nvs-left-foot">共 {book.chapter_count} 集 · 每 {book.md_step} 集打包一个 MD</div>
            </aside>
          )}

          {/* 中栏：写作 / 剧本编辑器 */}
          <section className="nvs-center">
            {chapter ? (
              <>
                <div className="nvs-c-bar">
                  <div className="nvs-c-tabs">
                    <button type="button" className={'nvs-c-tab' + (viewTab === 'novel' ? ' active' : '')} onClick={() => setViewTab('novel')}>📖 小说正文</button>
                    {book.mode === 'drama' && (
                      <button type="button" className={'nvs-c-tab' + (viewTab === 'script' ? ' active' : '')} onClick={() => { setViewTab('script'); if (!scriptDirty) { get(`/api/novel/books/${book.id}/scripts/${chapter.num}`).then(sr => { setScriptObj(sr.script); setScriptDraft(sr.script?.content || '') }) } }}>🎬 改编剧本{book.scripts_map?.[String(chapter.num)]?.chars ? ' ✓' : ''}</button>
                    )}
                  </div>
                  <div className="nvs-c-bar-r">
                    <span className={'nvs-save-tag st-' + saveState}>{saveState === 'saving' ? '⏳ 保存中…' : dirty ? '● 有未保存更改' : saveState === 'saved' ? '✓ 已自动保存并同步 MD' : '已同步项目库'}</span>
                    {viewTab === 'novel' ? (
                      <>
                        <button type="button" className="nvs-btn xs" onClick={() => saveChapterNow(false)} title="保存正文并立即同步项目库（Ctrl+S）">保存</button>
                        <button type="button" className="nvs-btn xs" onClick={async () => { await saveChapterNow(true); await patch('/api/novel/chapters/' + chapter.id, { snapshot: true }); notify('已存一份历史版本快照') }} title="手动保存一份历史快照，方便以后回滚">存快照</button>
                        <button type="button" className="nvs-btn xs" onClick={() => setModal('versions')}>历史版本</button>
                      </>
                    ) : (
                      <button type="button" className="nvs-btn xs primary" onClick={() => saveScriptNow(false)} disabled={!scriptDraft.trim()}>保存剧本</button>
                    )}
                    <button type="button" className={'nvs-btn xs' + (focusMode ? ' primary' : '')} onClick={() => setFocusMode(v => !v)} title="隐藏左右栏，沉浸写作">{focusMode ? '退出专注' : '专注'}</button>
                  </div>
                </div>

                {viewTab === 'novel' ? (
                  <>
                    <div className="nvs-ed-head">
                      <span className="nvs-ed-ep">第 {chapter.num} 集</span>
                      <input className="nvs-ed-title" value={draftTitle} onChange={e => { setDraftTitle(e.target.value); setDirty(true) }} placeholder="输入这一集的标题…" maxLength={60} />
                      <div className="nvs-ed-stat">{(draftContent || '').length} 字 · <label className="nvs-auto-lb"><input type="checkbox" checked={autoSave} onChange={e => setAutoSave(e.target.checked)} />自动保存</label></div>
                    </div>
                    <textarea className="nvs-ed-body" value={draftContent} onChange={e => { setDraftContent(e.target.value); setDirty(true) }} onKeyDown={e => { if (e.key === 'Tab') { e.preventDefault(); const el = e.target; const s = el.selectionStart, en = el.selectionEnd; const nv = draftContent.slice(0, s) + '　　' + draftContent.slice(en); setDraftContent(nv); setDirty(true); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 2 }) } }} placeholder="从这里开始写你的小说正文……&#10;&#10;不会写开头？点右侧「✦ 小说 AGENT」，告诉它你的想法让它帮你起草，生成后一键「存为新一集」或「插入本章末尾」。" />
                    <div className="nvs-c-foot">
                      <button type="button" className="nvs-btn xs" disabled={curIdx <= 0} onClick={() => switchChapter(curChs[curIdx - 1].id)}>← 上一集</button>
                      <span className="nvs-c-foot-mid">自动保存至小说库 · 按每 {book.md_step} 集合并归档到项目库</span>
                      <button type="button" className="nvs-btn xs" disabled={curIdx < 0 || curIdx >= curChs.length - 1} onClick={() => switchChapter(curChs[curIdx + 1].id)}>下一集 →</button>
                    </div>
                  </>
                ) : (
                  <div className="nvs-script-pane">
                    {scriptDraft || scriptDirty ? (
                      <>
                        <div className="nvs-ed-head"><span className="nvs-ed-ep script">剧本</span><div className="nvs-script-lb">{scriptObj?.title || `第${chapter.num}集 改编剧本`} <span>（对应小说第 {chapter.num} 集{book.mode === 'drama' ? ' · 已同步短剧工作台' : ''}）</span></div></div>
                        <textarea className="nvs-ed-body script" value={scriptDraft} onChange={e => { setScriptDraft(e.target.value); setScriptDirty(true) }} placeholder="剧本正文…" />
                        <div className="nvs-c-foot">
                          <button type="button" className="nvs-btn xs" onClick={genCurrentScript} disabled={generating}>{generating ? '生成中…' : '✨ AI 重新生成本集剧本'}</button>
                          <span className="nvs-c-foot-mid">{scriptDirty ? '剧本有未保存修改' : '剧本已同步'} · 可点顶部「在短剧工作室打开」做分镜与出片</span>
                          <button type="button" className="nvs-btn xs" disabled={!scriptDirty} onClick={() => saveScriptNow(false)}>保存修改</button>
                        </div>
                      </>
                    ) : (
                      <div className="nvs-script-empty">
                        <div className="nvs-script-eic">🎬</div>
                        <h3>第 {chapter.num} 集还没有改编剧本</h3>
                        <p>你可以让 AI 根据本集小说正文自动改写成短剧剧本，也可以直接导入或粘贴已有的剧本，系统会自动对齐到第 {chapter.num} 集。</p>
                        <div className="nvs-se-btns">
                          <button type="button" className="nvs-btn primary" disabled={generating} onClick={genCurrentScript}>{generating ? '正在改编…' : '✨ AI 一键生成本集剧本'}</button>
                          <button type="button" className="nvs-btn" onClick={() => setModal('importScript')}>📄 导入剧本文件</button>
                          <button type="button" className="nvs-btn" onClick={() => setModal('pasteScript')}>📋 粘贴剧本</button>
                        </div>
                        <div className="nvs-se-note">小提示：想先写小说？点上方「📖 小说正文」随时切回小说写作。</div>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="nvs-script-empty">
                <div className="nvs-script-eic">📝</div>
                <h3>还没有章节</h3>
                <p>新建第一集开始创作，或者直接导入一本完整小说自动分集。</p>
                <div className="nvs-se-btns"><button type="button" className="nvs-btn primary" onClick={createNewChapter}>＋ 新建第一集</button><button type="button" className="nvs-btn" onClick={() => setModal('importNovel')}>📥 导入小说</button></div>
              </div>
            )}
          </section>

          {/* 右栏：小说 AGENT */}
          {aiOpen && !focusMode && (
            <aside className="nvs-ai">
              <div className="nvs-ai-h">
                <div className="nvs-ai-avatar">✦</div>
                <div className="nvs-ai-ht"><b>小说创作 AGENT</b><span title={book.title}>正在协助：《{book.title}》</span></div>
                <button type="button" className="nvs-icon-btn sm" title="清空当前书的对话记录" onClick={async () => { if (msgs.length && await uiConfirm('清空这本小说的 AGENT 对话记录？（不会影响已写入的小说正文）')) { await del(`/api/novel/books/${book.id}/chat`); setMsgs([]) } }}>↺</button>
              </div>
              <div className="nvs-ai-msgs" ref={chatBoxRef}>
                {!msgs.length && (
                  <div className="nvs-ai-welcome">
                    <div className="nvs-ai-wcard">
                      <b>✒️ 我是你的专属写作搭档</b>
                      <p>我知道这本书的简介、大纲、人物设定和当前打开的章节内容。你可以让我帮你续写、润色、想剧情反转，写好后点回复下方的按钮就能直接写进章节并自动归档到项目库。</p>
                    </div>
                  </div>
                )}
                {msgs.map((m, i) => (
                  <div key={m.id || i} className={'nvs-msg ' + (m.role === 'user' ? 'user' : 'ai')}>
                    <div className="nvs-msg-b">{m.content || (m._stream ? '…' : '')}</div>
                    {m.role === 'assistant' && !!m.content && !m._stream && !m.content.startsWith('⚠') && (
                      <div className="nvs-msg-ops">
                        <button type="button" disabled={!chapter} onClick={() => applyAiToChapter(m.content, 'append')} title="追加到当前打开章节末尾">插入本章末尾</button>
                        <button type="button" disabled={!chapter} onClick={() => applyAiToChapter(m.content, 'replace')} title="用这段内容替换当前章正文（自动保留历史版本）">替换本章</button>
                        <button type="button" onClick={() => applyAiToChapter(m.content, 'new')} title="把这段内容存为当前集之后的新一集并同步项目库">存为新一集</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="nvs-ai-quick">
                {quickPrompts.map(([label, p]) => <button key={label} type="button" className="nvs-chip" disabled={sending} onClick={() => sendChat(p)}>{label}</button>)}
              </div>
              <div className="nvs-ai-input">
                <textarea value={chatInput} onChange={e => setChatInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat() } }} placeholder="告诉它你想怎么写，例如：帮我写第1集开头，主角雨夜回家发现门开着…" rows="3" />
                <div className="nvs-ai-in-foot">
                  <button type="button" className="nvs-ai-set-link" onClick={() => setModal('settings')} title="补充大纲、人物与文风能让 AI 写得更准">📌 补充大纲/人物设定</button>
                  {sending ? <button type="button" className="nvs-btn sm" onClick={() => chatAbortRef.current?.abort()}>停止</button>
                    : <button type="button" className={'nvs-send-btn' + (chatInput.trim() ? ' ready' : '')} disabled={!chatInput.trim()} onClick={() => sendChat()}>➤</button>}
                </div>
              </div>
            </aside>
          )}
        </div>
      ) : (
        <div className="nvs-welcome"><div className="nvs-mini-note">正在加载小说系统…</div></div>
      )}

      {/* ---------------- 弹窗挂载 ---------------- */}
      {modal === 'new' && <BookFormModal book={null} onClose={() => setModal('')} onSaved={async (b) => { setModal(''); await loadBooks(); await selectBook(b); notify(`小说《${b.title}》已创建，专属项目库已建好`) }} />}
      {modal === 'settings' && book && <BookFormModal book={book} onClose={() => setModal('')} onSaved={async (b, isNew) => { setModal(''); await loadBooks(); await loadBookDetail(b.id); notify(isNew ? '创建成功' : '设定已保存，项目库 MD 已自动适配同步') }} />}
      {modal === 'importNovel' && <ImportNovelModal currentBook={book} onClose={() => setModal('')} onDone={async (b) => { setModal(''); await loadBooks(); await selectBook(b); notify(`导入成功！共 ${b.chapter_count} 集，已自动归档项目库`) }} />}
      {(modal === 'importScript' || modal === 'pasteScript') && book && (
        <ScriptImportModal book={book} startEp={chapter?.num || 1} onClose={() => setModal('')} onDone={async () => {
          setModal('')
          const d = await loadBookDetail(book.id); setBook(d)
          if (chapter) { const sr = await get(`/api/novel/books/${book.id}/scripts/${chapter.num}`); setScriptObj(sr.script); setScriptDraft(sr.script?.content || ''); setScriptDirty(false) }
          notify('剧本已按集对齐写入' + (book.mode === 'drama' ? '，并同步到短剧工作台' : ''))
        }} />
      )}
      {modal === 'archive' && book && <ArchiveModal book={book} onClose={() => setModal('')} onSaved={async () => { setModal(''); const d = await loadBookDetail(book.id); setBook(d); await loadBooks(); notify(`项目库已自动适配为 ${d.md_preview.length} 个 MD 文件`) }} />}
      {modal === 'export' && book && <ExportModal book={book} onClose={() => setModal('')} />}
      {modal === 'delete' && book && <DeleteBookModal book={book} onClose={() => setModal('')} onDone={async () => { setModal(''); setBook(null); setChapter(null); await loadBooks(); notify('已移入回收站，外部所有引用已撤回') }} />}
      {modal === 'trash' && <TrashModal trash={trash} onClose={() => setModal('')} onChange={async () => { await loadBooks(); if (book) await loadBookDetail(book.id) }} />}
      {modal === 'versions' && chapter && <VersionsModal chapter={chapter} onClose={() => setModal('')} onRestored={(ch) => { setModal(''); setChapter(ch); setDraftTitle(ch.title); setDraftContent(ch.content); setDirty(false); notify('已回滚到所选历史版本，项目库已同步') }} />}
      {modal === 'batchGen' && book && <BatchGenModal book={book} onClose={() => { setModal(''); loadBookDetail(book.id).then(setBook) }} onDone={async (silent) => { const d = await loadBookDetail(book.id); setBook(d); if (chapter) { const sr = await get(`/api/novel/books/${book.id}/scripts/${chapter.num}`); if (!scriptDirty) { setScriptObj(sr.script); setScriptDraft(sr.script?.content || '') } } }} />}
      {modal === 'modeHelp' && <ModeHelpModal onClose={() => setModal('')} />}
    </div>
  )
}
