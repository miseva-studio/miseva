/* 全局主题搭配：7 套精调配色（CSS 变量驱动，零 CSS 全文替换，浅色/深色均可用，画布编辑页自动锁定原色） */
export const ACCENT_THEMES = [
  { id: 'default', name: '星蓝紫韵', desc: '觅映经典紫蓝', dot: '#6c7cff', c1: '#6c7cff', c2: '#a855f7' },
  { id: 'violet',  name: '极夜冰川', desc: '经典冰川蓝青', dot: '#38bdf8', c1: '#3b82f6', c2: '#22d3ee' },
  { id: 'cyan',    name: '薄荷青碧', desc: '清透青绿呼吸感', dot: '#14b8a6', c1: '#06b6d4', c2: '#34d399' },
  { id: 'emerald', name: '翡翠森屿', desc: '自然翡翠绿意', dot: '#10b981', c1: '#10b981', c2: '#6ee7b7' },
  { id: 'amber',   name: '琥珀鎏金', desc: '暖金琥珀质感', dot: '#f59e0b', c1: '#f59e0b', c2: '#fbbf24' },
  { id: 'rose',    name: '落日珊瑚', desc: '热烈珊瑚橙红', dot: '#f43f5e', c1: '#f43f5e', c2: '#fb923c' },
  { id: 'pink',    name: '幻彩樱粉', desc: '浪漫粉紫渐变', dot: '#ec4899', c1: '#ec4899', c2: '#a855f7' },
]

let _current = 'default'

function hexRgb(hex) {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  return `${r}, ${g}, ${b}`
}

function pushVars(th) {
  const st = document.documentElement.style
  const grad = `linear-gradient(135deg, ${th.c1}, ${th.c2})`
  st.setProperty('--ac1', th.c1)
  st.setProperty('--ac2', th.c2)
  st.setProperty('--ac-rgb', hexRgb(th.c1))
  st.setProperty('--ac-grad', grad)
  st.setProperty('--accent', th.c1)
  st.setProperty('--accent2', th.c2)
}

export function applyAccentTheme(id) {
  const theme = ACCENT_THEMES.find(t => t.id === id) || ACCENT_THEMES[0]
  _current = theme.id
  try { localStorage.setItem('aistudio_accent', theme.id) } catch (e) {}
  document.documentElement.setAttribute('data-accent', theme.id)
  pushVars(theme)
}

export function initAccentTheme() {
  let id = 'default'
  try { id = localStorage.getItem('aistudio_accent') || 'default' } catch (e) {}
  applyAccentTheme(id)
}
