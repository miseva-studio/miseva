import { get, post, del } from '../../api.js'

export { get, post, del }

function _auth(extra) {
  const h = { ...(extra || {}) }
  try {
    const t = localStorage.getItem('miseva_auth_token')
    if (t) h['Authorization'] = 'Bearer ' + t
  } catch (e) { /* ignore */ }
  return h
}

// 上传文件到本系统临时素材目录（multipart 不设置 Content-Type，交给浏览器生成 boundary）
export async function uploadCreatorFile(file, kind = 'auto', onProgress) {
  if (!file) throw new Error('未选择文件')
  // XMLHttpRequest 支持上传进度百分比回调，体验更好
  return new Promise((resolve, reject) => {
    const fd = new FormData()
    fd.append('kind', kind)
    fd.append('file', file)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/creator/upload')
    xhr.withCredentials = true
    const t = (() => { try { return localStorage.getItem('miseva_auth_token') } catch (e) { return null } })()
    if (t) xhr.setRequestHeader('Authorization', 'Bearer ' + t)
    xhr.upload.onprogress = (ev) => {
      if (onProgress && ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100))
    }
    xhr.onload = () => {
      let j = {}
      try { j = JSON.parse(xhr.responseText || '{}') } catch (e) { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(j)
      else reject(new Error(j.detail || ('上传失败 HTTP ' + xhr.status)))
    }
    xhr.onerror = () => reject(new Error('网络连接失败，文件上传中断'))
    xhr.send(fd)
  })
}

export async function fetchAssetLibrary(kind) {
  const rows = await get('/api/assets' + (kind ? ('?kind=' + encodeURIComponent(kind)) : ''))
  const arr = Array.isArray(rows) ? rows : (rows && rows.items) || []
  return arr
    .filter(r => r && (r.path || r.url))
    .map(r => ({
      id: r.id,
      name: r.name || '素材',
      kind: r.kind,
      url: r.url || ('/media/' + String(r.path || '').replace(/^\/+/, '')),
      thumb: r.thumb_url || r.url || ('/media/' + String(r.path || '').replace(/^\/+/, '')),
    }))
}

export function fmtSize(bytes) {
  const n = Number(bytes) || 0
  if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB'
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
  if (n >= 1024) return (n / 1024).toFixed(0) + ' KB'
  return n ? n + ' B' : '—'
}

export function fmtTime(ts) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const p = (v) => String(v).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function downloadUrl(url, filename) {
  if (!url) return
  const a = document.createElement('a')
  a.href = url
  a.download = filename || 'download'
  a.target = '_blank'
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  setTimeout(() => a.remove(), 500)
}
