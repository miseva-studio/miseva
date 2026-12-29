// 全站整体主题引擎（v3：CSS 变量 + 全样式表品牌色映射 + 内联样式映射，画布自动锁定）
export const ACCENT_THEMES = [
  { id: 'default', name: '星蓝紫韵', desc: '觅映经典紫蓝', c1: '#6c7cff', c2: '#a855f7', h1: 232, h2: 278, brand: true },
  { id: 'violet',  name: '极夜冰川', desc: '冷冽深海冰蓝', c1: '#3b82f6', c2: '#22d3ee', h1: 214, h2: 188 },
  { id: 'cyan',    name: '薄荷青碧', desc: '清透青碧呼吸感', c1: '#06b6d4', c2: '#2dd4bf', h1: 190, h2: 170 },
  { id: 'emerald', name: '翡翠森屿', desc: '自然翡翠绿意', c1: '#10b981', c2: '#34d399', h1: 156, h2: 138 },
  { id: 'amber',   name: '琥珀鎏金', desc: '暖金琥珀质感', c1: '#f59e0b', c2: '#fb923c', h1: 38,  h2: 26 },
  { id: 'rose',    name: '落日珊瑚', desc: '热烈珊瑚橙红', c1: '#f43f5e', c2: '#fb923c', h1: 350, h2: 24 },
  { id: 'pink',    name: '幻彩樱粉', desc: '浪漫粉紫渐变', c1: '#ec4899', c2: '#a855f7', h1: 322, h2: 282 },
];

const STORAGE_KEY = 'aistudio_accent';
const origProps = new WeakMap();   // el -> Map<prop, { val, prio }>
const appliedProps = new WeakMap(); // el -> Map<prop, val>
const touchedEls = new Set();
const COLOR_PROPS = [
  'background', 'background-color', 'background-image', 'color',
  'border', 'border-color', 'border-top-color', 'border-bottom-color',
  'border-left-color', 'border-right-color', 'border-top', 'border-bottom',
  'border-left', 'border-right', 'outline', 'outline-color',
  'box-shadow', 'text-shadow', 'fill', 'stroke', 'caret-color', 'border-image'
];
let currentId = 'default';
let overrideStyleEl = null;
let rawCssText = null;
let cssFetchPromise = null;
const themedCssCache = new Map();
let domObserver = null;
let headObserver = null;
let bodyObserver = null;
let applyingInline = false;

function hexToRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
  const num = parseInt(h.slice(0, 6), 16);
  const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
  let a = 1;
  if (h.length === 8) a = Math.round((parseInt(h.slice(6, 8), 16) / 255) * 1000) / 1000;
  return { r, g, b, a };
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, s = 0;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4;
    }
    h *= 60;
  }
  return { h, s, l, chroma: d };
}

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// 判断颜色映射类型：'bright' 品牌强调色；'deep' 深紫蓝品牌暗底（保留低亮度只换色相）；null 不动
function brandKind(h, chroma, l) {
  if (h < 182 || h > 349) return null; // 绿/黄/红状态色永不改
  if (l >= 0.27) {
    if (chroma < 0.20) return null;    // 低饱和灰文字/灰背景不动
    if (l > 0.985 && chroma < 0.12) return null;
    return 'bright';
  }
  // 深暗区域：只染饱和度/色度较高的深紫深蓝品牌底，普通深灰卡片底保持中性
  if (l >= 0.07 && chroma >= 0.11 && h >= 210) return 'deep';
  return null;
}

function makeColorMapper(theme) {
  // 将原冷色品牌带 [182, 349] 映射到目标主题色带 [h1, h2]
  const H1 = theme.h1, H2 = theme.h2;
  const dh = ((H2 - H1 + 540) % 360) - 180; // 最短色相弧
  const map = (r, g, b, a = 1) => {
    const { h, s, l, chroma } = rgbToHsl(r, g, b);
    const kind = brandKind(h, chroma, l);
    if (!kind) return null;
    const t = Math.min(1, Math.max(0, (h - 182) / (349 - 182)));
    const nh = (H1 + t * dh + 360) % 360;
    let ns, nl = l;
    if (kind === 'deep') {
      ns = Math.min(0.48, Math.max(0.22, s * 0.6)); // 深暗底色只染低调主题色调，保持深沉
    } else {
      ns = Math.min(0.96, Math.max(0.35, s * 0.72 + 0.24));
    }
    const [nr, ng, nb] = hslToRgb(nh, ns, nl);
    return a < 1 ? `rgba(${nr}, ${ng}, ${nb}, ${Math.round(a * 1000) / 1000})` : `rgb(${nr}, ${ng}, ${nb})`;
  };
  return map;
}

const COLOR_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])|(?:rgba?|hsla?)\([^()]*\)/g;

function recolorValue(str, map) {
  if (!str) return str;
  return str.replace(COLOR_RE, (m) => {
    if (m[0] === '#') {
      if (m.length !== 4 && m.length !== 5 && m.length !== 7 && m.length !== 9) return m;
      const { r, g, b, a } = hexToRgb(m);
      const res = map(r, g, b, a);
      return res || m;
    }
    const inner = m.slice(m.indexOf('(') + 1, -1).replace(/\//g, ',').replace(/,/g, ' ').trim().split(/\s+/);
    if (inner.length < 3) return m;
    if (m.startsWith('hsl')) {
      const h = parseFloat(inner[0]);
      const s = parseFloat(inner[1]) / 100;
      const l = parseFloat(inner[2]) / 100;
      const a = inner.length >= 4 ? (inner[3].endsWith('%') ? parseFloat(inner[3]) / 100 : parseFloat(inner[3])) : 1;
      const [r, g, b] = hslToRgb(h, s, l);
      const res = map(r, g, b, a);
      return res || m;
    }
    const r = parseFloat(inner[0]), g = parseFloat(inner[1]), b = parseFloat(inner[2]);
    if ([r, g, b].some(Number.isNaN)) return m;
    const a = inner.length >= 4 ? (inner[3].endsWith('%') ? parseFloat(inner[3]) / 100 : parseFloat(inner[3])) : 1;
    const res = map(r, g, b, a);
    return res || m;
  });
}

// 按叶子花括号块处理 CSS，跳过 .apick 主题选择器自身与 cvs-fixed-theme 锁定规则
function recolorCss(css, theme) {
  const map = makeColorMapper(theme);
  function walk(block) {
    let out = '', i = 0, last = 0;
    const n = block.length;
    while (i < n) {
      if (block[i] === '{') {
        // 找到匹配的 }
        let depth = 1, j = i + 1;
        while (j < n && depth > 0) {
          if (block[j] === '{') depth++;
          else if (block[j] === '}') depth--;
          j++;
        }
        const selector = block.slice(last, i);
        const inner = block.slice(i + 1, j - 1);
        const cleanSel = selector.replace(/\/\*[\s\S]*?\*\//g, '');
        let newInner;
        if (inner.includes('{')) {
          newInner = walk(inner);
        } else if (/\.apick|cvs-fixed-theme|:disabled|\.disabled/.test(cleanSel)) {
          newInner = inner; // 保留预览色板与画布锁定原样
        } else {
          newInner = recolorValue(inner, map);
        }
        out += selector + '{' + newInner + '}';
        i = j;
        last = j;
      } else {
        i++;
      }
    }
    out += block.slice(last);
    return out;
  }
  return walk(css);
}

function ensureStyleEl() {
  if (!overrideStyleEl || !overrideStyleEl.isConnected) {
    overrideStyleEl = document.createElement('style');
    overrideStyleEl.id = 'miseva-accent-css';
    overrideStyleEl.setAttribute('data-no-theme', '1');
    document.head.appendChild(overrideStyleEl);
  } else if (document.head.lastElementChild !== overrideStyleEl) {
    document.head.appendChild(overrideStyleEl);
  }
  return overrideStyleEl;
}

function collectInlineCss() {
  let extra = '';
  document.querySelectorAll('style').forEach(s => {
    if (s.id === 'miseva-accent-css' || s.id === 'accent-theme-css') return;
    if (s.textContent) extra += '\n' + s.textContent;
  });
  return extra;
}

async function loadAllCss(force = false) {
  if (rawCssText && !force) return rawCssText;
  if (cssFetchPromise && !force) return cssFetchPromise;
  cssFetchPromise = (async () => {
    const urls = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .map(l => l.href).filter(h => h && h.startsWith(location.origin));
    let list = urls;
    // 尝试拉取构建产物里全部 CSS 清单，确保未访问路由的样式也已映射
    try {
      const r = await fetch('/theme-manifest.json', { cache: 'force-cache' });
      if (r.ok) {
        const arr = await r.json();
        if (Array.isArray(arr)) {
          const extra = arr.map(p => location.origin + (p.startsWith('/') ? p : '/' + p)).filter(u => !urls.includes(u));
          list = list.concat(extra);
        }
      }
    } catch (e) { /* manifest 不存在时仅用当前已加载样式 */ }
    const texts = await Promise.all(list.map(async u => {
      try { const r = await fetch(u, { cache: 'force-cache' }); return r.ok ? await r.text() : ''; }
      catch (e) { return ''; }
    }));
    rawCssText = texts.join('\n') + collectInlineCss();
    themedCssCache.clear();
    return rawCssText;
  })();
  return cssFetchPromise;
}

function isLocked() {
  return document.body.classList.contains('cvs-fixed-theme');
}

function mapInlineString(cssText, theme) {
  return recolorValue(cssText, makeColorMapper(theme));
}

function applyInlineToEl(el, theme) {
  if (!el || el.nodeType !== 1 || el.closest('[data-no-theme]') || el.closest('[class*="apick"]')) return;
  const map = makeColorMapper(theme);
  let mapOrig = origProps.get(el);
  let mapApplied = appliedProps.get(el);
  COLOR_PROPS.forEach(prop => {
    const cur = el.style.getPropertyValue(prop);
    if (!cur) return;
    const lastVal = mapApplied ? mapApplied.get(prop) : undefined;
    if (lastVal !== undefined && cur === lastVal) return; // 仍是我们上次写入的值，跳过
    const mapped = recolorValue(cur, map);
    if (mapped === cur) return; // 不含可替换颜色，绝不动它
    const prio = el.style.getPropertyPriority(prop) || '';
    if (!mapOrig) { mapOrig = new Map(); origProps.set(el, mapOrig); }
    if (!mapApplied) { mapApplied = new Map(); appliedProps.set(el, mapApplied); }
    // 若外部（React）刚改过这个颜色属性（既非原值也非我们上次写的值），更新原始记录
    if (!mapOrig.has(prop) || cur !== mapApplied.get(prop)) {
      // 若 cur 等于已记录的原始值，无需重复存
      if (!mapOrig.has(prop)) mapOrig.set(prop, { val: cur, prio });
      else if (cur !== mapApplied.get(prop)) mapOrig.set(prop, { val: cur, prio });
    }
    mapApplied.set(prop, mapped);
    touchedEls.add(el);
    el.style.setProperty(prop, mapped, prio);
  });
}

function scanInline(root, theme) {
  applyingInline = true;
  try {
    if (root.nodeType === 1 && root.matches && root.matches('[style]')) applyInlineToEl(root, theme);
    if (root.querySelectorAll) root.querySelectorAll('[style]').forEach(el => applyInlineToEl(el, theme));
  } finally {
    applyingInline = false;
  }
}

function restoreInline() {
  applyingInline = true;
  try {
    touchedEls.forEach(el => {
      const mapOrig = origProps.get(el);
      if (mapOrig) {
        mapOrig.forEach(({ val, prio }, prop) => {
          // 只在我们写入的值未被 React 覆盖时还原该颜色属性
          el.style.setProperty(prop, val, prio || '');
        });
      }
      origProps.delete(el);
      appliedProps.delete(el);
    });
    touchedEls.clear();
  } finally {
    applyingInline = false;
  }
}

function getTheme(id) {
  return ACCENT_THEMES.find(t => t.id === id) || ACCENT_THEMES[0];
}

async function renderTheme(id) {
  const theme = getTheme(id);
  if (id === 'default' || isLocked()) {
    if (overrideStyleEl) overrideStyleEl.textContent = '';
    restoreInline();
    return;
  }
  const css = await loadAllCss();
  if (currentId !== id) return; // 期间又切换了主题
  let out = themedCssCache.get(id);
  if (!out) {
    out = recolorCss(css, theme);
    if (themedCssCache.size > 6) themedCssCache.clear();
    themedCssCache.set(id, out);
  }
  const st = ensureStyleEl();
  st.textContent = out;
  restoreInline();
  scanInline(document.body, theme);
}

function ensureObservers() {
  if (domObserver) return;
  domObserver = new MutationObserver(mutations => {
    if (applyingInline || currentId === 'default' || isLocked()) return;
    const theme = getTheme(currentId);
    for (const m of mutations) {
      if (m.type === 'attributes') {
        applyInlineToEl(m.target, theme);
      } else if (m.type === 'childList') {
        m.addedNodes.forEach(n => { if (n.nodeType === 1) scanInline(n, theme); });
      }
    }
  });
  domObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });

  // 监听 body class 变化：进入画布锁定自动还原，退出画布自动恢复主题
  bodyObserver = new MutationObserver(() => {
    renderTheme(currentId);
  });
  bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // 监听新增异步样式表，重新加载并应用
  let headTimer = null;
  headObserver = new MutationObserver(muts => {
    const hasNewLink = muts.some(m => Array.from(m.addedNodes).some(n => (n.tagName === 'LINK' || n.tagName === 'STYLE') && n.id !== 'miseva-accent-css'));
    if (hasNewLink && currentId !== 'default') {
      clearTimeout(headTimer);
      headTimer = setTimeout(async () => {
        await loadAllCss(true);
        renderTheme(currentId);
      }, 120);
    }
  });
  headObserver.observe(document.head, { childList: true });
}

export function applyAccentTheme(id = 'default') {
  const theme = getTheme(id);
  currentId = theme.id;
  try { localStorage.setItem(STORAGE_KEY, theme.id); } catch (e) {}
  const root = document.documentElement;
  root.setAttribute('data-accent', theme.id);
  root.style.setProperty('--ac1', theme.c1);
  root.style.setProperty('--ac2', theme.c2);
  root.style.setProperty('--ag-c1', theme.c1);
  root.style.setProperty('--ag-c2', theme.c2);
  const rgb = hexToRgb(theme.c1);
  root.style.setProperty('--ac-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
  root.style.setProperty('--ac-grad', `linear-gradient(135deg, ${theme.c1}, ${theme.c2})`);
  root.style.setProperty('--accent', theme.c1);
  root.style.setProperty('--accent2', theme.c2);

  // 移除历史遗留的旧版色相旋转样式
  const legacy = document.getElementById('accent-theme-css');
  if (legacy) legacy.remove();

  ensureObservers();
  renderTheme(theme.id);
}

export function initAccentTheme() {
  let saved = 'default';
  try { saved = localStorage.getItem(STORAGE_KEY) || 'default'; } catch (e) {}
  applyAccentTheme(saved);
  // 预热样式缓存，首次切换零等待
  setTimeout(() => loadAllCss().catch(() => {}), 1500);
}
