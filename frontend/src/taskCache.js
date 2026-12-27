import { get } from './api.js'

/* 任务列表共享缓存：多个组件 / 多个定时器同时轮询 /api/tasks 时，
   1 秒内复用同一份结果并合并并发请求，避免重复打后端；SSE / 切换项目后由 App 以 force 刷新。 */
const _cache = new Map()      // url -> { ts, data }
const _inflight = new Map()   // url -> Promise
const DEFAULT_TTL = 1000

export function getTasksCached(url = '/api/tasks', opts = {}) {
  const ttl = opts.ttl != null ? opts.ttl : DEFAULT_TTL
  const now = Date.now()
  const hit = _cache.get(url)
  if (!opts.force && hit && now - hit.ts <= ttl) return Promise.resolve(hit.data)
  if (_inflight.has(url)) return _inflight.get(url)
  const p = get(url).then(d => {
    _cache.set(url, { ts: Date.now(), data: d })
    _inflight.delete(url)
    return d
  }).catch(e => {
    _inflight.delete(url)
    throw e
  })
  _inflight.set(url, p)
  return p
}

export function invalidateTasksCache(url) {
  if (url) _cache.delete(url)
  else _cache.clear()
}

export function invalidateAllTasksCache() {
  _cache.clear()
}
