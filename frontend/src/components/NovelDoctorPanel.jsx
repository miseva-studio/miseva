import React, { useEffect, useRef, useState } from 'react'
import { get, post, del, patch } from '../api.js'
import { uiConfirm } from '../ui.js'

function tokenOf() {
  try { return localStorage.getItem('token') || sessionStorage.getItem('token') || '' } catch (e) { return '' }
}

async function streamDoctorChat(payload, onEvent, signal) {
  const headers = { 'Content-Type': 'application/json' }
  const tk = tokenOf()
  if (tk) headers['Authorization'] = 'Bearer ' + tk
  const r = await fetch('/api/novel/doctor/chat', { method: 'POST', headers, body: JSON.stringify(payload), signal })
  if (!r.ok) {
    let msg = `请求失败 (${r.status})`
    try { const j = await r.json(); msg = j.detail || msg } catch (e) {}
    throw new Error(msg)
  }
  const reader = r.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buf = '', curEv = 'message', dataLines = []
  const flush = () => {
    if (!dataLines.length) return
    const raw = dataLines.join('\n')
    dataLines = []
    let data = raw
    try { data = JSON.parse(raw) } catch (e) {}
    onEvent(curEv, data)
    curEv = 'message'
  }
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() || ''
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '')
      if (line === '') { flush(); continue }
      if (line.startsWith(':')) continue
      if (line.startsWith('event:')) curEv = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
  }
  flush()
}

export default function NovelDoctorPanel({ book, books, chapter, onOpenBook, onRefreshBooks, onRefreshCurrent, notify, onWriteToChapter }) {
  const [ctxKey, setCtxKey] = useState('global')   // 'global' 或某本书 id
  const [msgs, setMsgs] = useState([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const boxRef = useRef(null)
  const abortRef = useRef(null)

  useEffect(() => { setCtxKey(book ? book.id : 'global') }, [book ? book.id : ''])

  const loadHistory = async (key) => {
    try {
      const d = await get('/api/novel/doctor/history?book_id=' + encodeURIComponent(key))
      setMsgs((d.messages || []).map(m => ({ id: m.id, role: m.role, content: m.content || '' })))
    } catch (e) { setMsgs([]) }
  }
  useEffect(() => { loadHistory(ctxKey) }, [ctxKey])
  useEffect(() => { if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight }, [msgs])

  const switchCtx = (k) => {
    if (sending) { abortRef.current?.abort(); setSending(false) }
    setCtxKey(k)
    if (k !== 'global' && (!book || book.id !== k)) onOpenBook(k)
  }

  const send = async (preset) => {
    const text = (typeof preset === 'string' ? preset : input).trim()
    if (!text || sending) return
    const activeKey = ctxKey
    setInput('')
    setSending(true)
    const uId = 'u' + Date.now()
    const aId = 'a' + (Date.now() + 1)
    setMsgs(m => [...m, { id: uId, role: 'user', content: text }, { id: aId, role: 'assistant', content: '', _stream: true }])
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      await streamDoctorChat({ book_id: activeKey, chapter_id: chapter?.id || '', content: text }, (ev, data) => {
        if (ev === 'delta') {
          setMsgs(m => {
            const c = [...m]
            const last = c[c.length - 1]
            if (last && last.id === aId) c[c.length - 1] = { ...last, content: last.content + (data.text || '') }
            return c
          })
        } else if (ev === 'novel_action') {
          setMsgs(m => [...m, { id: 'act' + Date.now() + Math.random(), role: 'action', ok: data.ok, content: data.message, book_id: data.book_id, title: data.title }])
          onRefreshBooks()
          if (data.action === 'append_chapter' && book && book.id === data.book_id) onRefreshCurrent()
        } else if (ev === 'error') {
          const em = (data && data.message) || '模型调用失败'
          setMsgs(m => {
            const c = [...m]
            const last = c[c.length - 1]
            if (last && last.id === aId) c[c.length - 1] = { ...last, content: (last.content ? last.content + '\n\n' : '') + '⚠ ' + em }
            return c
          })
        }
      }, ctrl.signal)
    } catch (e) {
      if (e.name !== 'AbortError') {
        setMsgs(m => {
          const c = [...m]
          const last = c[c.length - 1]
          if (last && last.id === aId) c[c.length - 1] = { ...last, content: last.content || ('⚠ ' + (e.message || '请求失败')) }
          return c
        })
      }
    } finally {
      setMsgs(m => m.map(x => x._stream ? { ...x, _stream: false } : x))
      setSending(false)
      abortRef.current = null
    }
  }

  const clearHistory = async () => {
    if (!(await uiConfirm(ctxKey === 'global' ? '清空小说医生的书架全局对话记录？（不会影响任何小说正文）' : '清空小说医生在当前这本书下的对话记录？（不会影响小说正文）', '清空对话'))) return
    await del('/api/novel/doctor/history?book_id=' + encodeURIComponent(ctxKey))
    setMsgs([])
  }

  const skills = [
    { icon: '✨', t: '对话生成新书', d: '聊想法直接成书归档', p: ctxKey !== 'global' && book ? `基于《${book.title}》的世界观，帮我构思一本番外姊妹篇并直接创建归档` : '帮我写一本悬疑小说《雨夜来信》，主角是一位雨夜接线员，请直接创建这本小说、写好简介大纲和第1集正文并归档到项目库' },
    { icon: '✍️', t: '续写与润色', d: '承接剧情写出画面感', p: book ? `请结合《${book.title}》的人物和前文风格，帮我续写下一集精彩内容（如已打开具体章节可告诉我第几集）` : '先帮我构思一个适合拍短剧的强冲突小说开头，要有悬念钩子' },
    { icon: '🔍', t: '剧情诊断', d: '查节奏、逻辑与爽点', p: book ? `请以资深主编视角诊断小说《${book.title}》的目前剧情与结构，指出节奏、人物动机和悬念设置上最值得改进的 3 个问题` : '告诉我一本好看的短剧向小说在节奏和反转上应该注意什么' },
    { icon: '🧑‍🎨', t: '人设与大纲', d: '搭建世界观与人物弧光', p: book ? `帮小说《${book.title}》完善核心人物小传与分卷大纲建议` : '帮我设计一组有宿命感、适合都市悬疑题材的男女主角小传与人物关系' },
  ]

  return (
    <aside className="nvs-doctor">
      <div className="nvs-doctor-h">
        <div className="nd-avatar">🩺</div>
        <div className="nd-ht">
          <div className="nd-title-row"><b>小说医生</b><em>小说专用</em></div>
          <span>创作 · 诊断 · 对话直接生成小说</span>
        </div>
        <button type="button" className="nvs-icon-btn sm" title="清空当前会话记录" onClick={clearHistory}>↺</button>
      </div>

      <div className="nd-scope-wrap">
        <span className="nd-scope-lb">当前对话对象</span>
        <select className="nd-scope-sel" value={ctxKey} onChange={e => switchCtx(e.target.value)}>
          <option value="global">📚 书架全局（可对话生成新书）</option>
          {(books || []).map(b => <option key={b.id} value={b.id}>📖 《{b.title}》</option>)}
        </select>
      </div>

      <div className="nvs-ai-msgs nd-msgs" ref={boxRef}>
        {!msgs.length && (
          <div className="nd-welcome">
            <b>你好，我是小说医生 ✦</b>
            <p>我只专注于小说创作与诊断：在书架全局时可以直接跟我聊天生成一本新小说（自动建好项目库和文件夹归档）；打开某本书后，我会结合这本书的大纲、人物与当前章节帮你续写和修改。</p>
          </div>
        )}
        {msgs.map((m, i) => {
          if (m.role === 'action') {
            return (
              <div key={m.id || i} className={'nd-act-card' + (m.ok === false ? ' err' : '')}>
                <div className="nd-act-ic">{m.ok === false ? '⚠' : '✅'}</div>
                <div className="nd-act-tx">
                  <p>{m.content}</p>
                  {m.ok !== false && m.book_id && (
                    <button type="button" onClick={() => { onOpenBook(m.book_id); switchCtx(m.book_id) }}>📖 立即打开《{m.title || '小说'}》</button>
                  )}
                </div>
              </div>
            )
          }
          return (
            <div key={m.id || i} className={'nvs-msg ' + (m.role === 'user' ? 'user' : 'ai')}>
              <div className="nvs-msg-b">{m.content || (m._stream ? '…' : '')}</div>
              {m.role === 'assistant' && !!m.content && !m._stream && !m.content.startsWith('⚠') && book && ctxKey === book.id && chapter && (
                <div className="nvs-msg-ops">
                  <button type="button" onClick={() => onWriteToChapter(m.content, 'append')}>插入本章末尾</button>
                  <button type="button" onClick={() => onWriteToChapter(m.content, 'new')}>存为新一集</button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="nd-skills">
        {skills.map(s => (
          <button key={s.t} type="button" className="nd-skill" disabled={sending} onClick={() => { setInput(s.p); }} title={s.p}>
            <span className="nd-sk-ic">{s.icon}</span>
            <span className="nd-sk-tx"><b>{s.t}</b><small>{s.d}</small></span>
          </button>
        ))}
      </div>

      <div className="nvs-ai-input nd-input">
        <textarea value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} placeholder={ctxKey === 'global' ? '告诉我你想写什么，例如：帮我写一本《雨夜来信》，悬疑题材…' : '让小说医生帮你写这一集或调整设定…'} rows="3" />
        <div className="nvs-ai-in-foot">
          <span className="nd-tip">{book && ctxKey === book.id ? `正在协助：《${book.title}》` : '支持对话生成小说并自动归档'}</span>
          {sending ? <button type="button" className="nvs-btn sm" onClick={() => { abortRef.current?.abort(); setSending(false) }}>停止</button>
            : <button type="button" className={'nvs-send-btn' + (input.trim() ? ' ready' : '')} disabled={!input.trim()} onClick={() => send()}>➤</button>}
        </div>
      </div>
    </aside>
  )
}
