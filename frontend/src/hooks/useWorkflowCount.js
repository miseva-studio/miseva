import { useEffect, useState } from 'react'
import { get } from '../api.js'

/* 工作流总数（来自 /api/workflows，模块级缓存一次，避免首页各卡片重复请求） */
let _promise = null
export function getWorkflowCount() {
  if (!_promise) {
    _promise = get('/api/workflows')
      .then(l => (Array.isArray(l) ? l.length : 0))
      .catch(() => { _promise = null; return 0 })
  }
  return _promise
}

export default function useWorkflowCount() {
  const [n, setN] = useState(0)
  useEffect(() => {
    let ok = true
    let p = null
    try { p = getWorkflowCount() } catch (e) { p = null }
    if (p && p.then) p.then(v => { if (ok && v) setN(v) })
    return () => { ok = false }
  }, [])
  return n
}
