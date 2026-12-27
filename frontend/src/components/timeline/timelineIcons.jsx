import React from 'react'

/* 自有线性图标（统一 20×20 网格，手写几何路径，不依赖任何图标包） */
const P = {
  plus: <><path d="M10 4v12M4 10h12" /></>,
  import: <><path d="M10 3v9" /><path d="M6.5 8.5 10 12l3.5-3.5" /><path d="M4 15.5h12" /></>,
  pan: <><path d="M3.5 10h13" /><path d="M6 6.5 10 3l4 3.5" /><path d="M6 13.5 10 17l4-3.5" /></>,
  marquee: <><rect x="3.5" y="4" width="13" height="12" rx="2" strokeDasharray="3 2.4" /><path d="M7.5 8.5h5M7.5 11.5h3" /></>,
  copy: <><rect x="7" y="7" width="9.5" height="9.5" rx="2" /><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" /></>,
  trash: <><path d="M4.5 6h11" /><path d="M8 6V4.5h4V6" /><path d="M6 6l.7 9.5h6.6L14 6" /><path d="M8.5 9v4M11.5 9v4" /></>,
  export: <><path d="M10 13V4" /><path d="M6.5 7 10 3.5 13.5 7" /><path d="M4 15.5h12" /></>,
  snapshot: <><rect x="3.5" y="5" width="13" height="11" rx="2.5" /><circle cx="8" cy="10" r="1.8" /><path d="M11.5 8.5h2.5M11.5 11.5h2.5" /></>,
  magnet: <><path d="M5 4.5h3.5v5a1.5 1.5 0 0 0 3 0v-5H15v5a5 5 0 0 1-10 0z" /><path d="M5 7.5h3.5M11.5 7.5H15" /></>,
  grid: <><rect x="3.5" y="3.5" width="13" height="13" rx="2" /><path d="M3.5 8h13M3.5 12h13M8 3.5v13M12 3.5v13" /></>,
  reset: <><path d="M4.5 10a5.5 5.5 0 1 0 1.6-3.9" /><path d="M4 4v3.2h3.2" /></>,
  zoomIn: <><circle cx="9" cy="9" r="5" /><path d="M13 13l3.5 3.5" /><path d="M7 9h4M9 7v4" /></>,
  zoomOut: <><circle cx="9" cy="9" r="5" /><path d="M13 13l3.5 3.5" /><path d="M7 9h4" /></>,
  lock: <><rect x="4.5" y="9" width="11" height="7.5" rx="2" /><path d="M7 9V7a3 3 0 0 1 6 0v2" /></>,
  unlock: <><rect x="4.5" y="9" width="11" height="7.5" rx="2" /><path d="M7 9V7a3 3 0 0 1 5.7-1.3" /></>,
  star: <><path d="m10 3.5 2 4 4.4.6-3.2 3.1.8 4.4-4-2.1-4 2.1.8-4.4L3.6 8.1 8 7.5z" /></>,
  close: <><path d="M5 5l10 10M15 5 5 15" /></>,
  chevronLeft: <><path d="M12 5 7 10l5 5" /></>,
  chevronRight: <><path d="M8 5l5 5-5 5" /></>,
  folder: <><path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h3.2l1.6 1.8H15a1.5 1.5 0 0 1 1.5 1.5v5.2A1.5 1.5 0 0 1 15 15H5a1.5 1.5 0 0 1-1.5-1.5z" /></>,
  film: <><rect x="3.5" y="4.5" width="13" height="11" rx="2" /><path d="M7 4.5v11M13 4.5v11M3.5 8h3.5M13 8h3.5M3.5 12h3.5M13 12h3.5" /></>,
  search: <><circle cx="9" cy="9" r="5" /><path d="M13 13l3.5 3.5" /></>,
  check: <><path d="M4.5 10.5 8.5 14.5 15.5 6" /></>,
  clock: <><circle cx="10" cy="10" r="6.5" /><path d="M10 6.5V10l2.5 1.5" /></>,
  image: <><rect x="3.5" y="4.5" width="13" height="11" rx="2" /><circle cx="7.2" cy="8.2" r="1.2" /><path d="m4.5 14 3.8-3.6 2.7 2.4 2.2-2 2.8 2.7" /></>,
  text: <><path d="M4.5 5.5h11M10 5.5v9.5M7.5 15h5" /></>,
  audio: <><path d="M5 12V8M8 14V6M11 12.5V7.5M14 13.5V6.5" /></>,
  spark: <><path d="m10 3 1.6 4.2L16 9l-4.4 1.8L10 15l-1.6-4.2L4 9l4.4-1.8z" /></>,
  fit: <><path d="M4 7.5V5.5A1.5 1.5 0 0 1 5.5 4h2" /><path d="M12.5 4h2A1.5 1.5 0 0 1 16 5.5v2" /><path d="M16 12.5v2a1.5 1.5 0 0 1-1.5 1.5h-2" /><path d="M7.5 16h-2A1.5 1.5 0 0 1 4 14.5v-2" /><path d="M8 8h4v4H8z" /></>,
  play: <><path d="M6.5 4.5 15.5 10l-9 5.5z" /></>,
  retry: <><path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9" /><path d="M16 4v3.2h-3.2" /></>,
  alert: <><path d="M10 3.5 17 16H3z" /><path d="M10 8v3.5M10 13.5v.5" /></>,
}

export default function TIcon({ name, size = 16, className = '' }) {
  return (
    <svg className={'stl-ic ' + className} width={size} height={size} viewBox="0 0 20 20"
      fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name] || null}
    </svg>
  )
}
