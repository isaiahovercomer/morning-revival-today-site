// 畫重點・筆記・截圖（t119u）
// 所有閱讀文字（每日頁、今日、本週完整綱要、首頁「分段・段落要點」「禱研背講要點」）右下角有浮動按鈕，點開工具列：
//   畫筆：左右劃過文字就上色（上下滑動照常捲動），可選顏色、筆觸（螢光筆／半格螢光／底線／波浪線）、透明度（預設 40%）；
//         「對齊詞語」開著時，劃到半個詞會自動補成整個詞，頭尾的標點去掉。點一下＝標記點到的那個詞。
//   橡皮擦：劃過的部分擦掉；點一下擦掉整筆。
//   截圖：點段落選取（點區塊標題＝整個區塊），產生帶頁首標題、內容、出處的乾淨圖片，分享到相簿或下載（js/shot.js）。
//   復原／重做、儲存、筆記本（#/notes：所有標記與註記、匯出／匯入備份）。
// 工具列關著時：長按選字後下方出現「畫重點／截圖／複製」；點已畫的重點可換色、加註記、複製、刪除。
// 資料只存在這個裝置（localStorage mrt.notes.v1），不上傳。段落位置＝區塊＋語言＋第幾段（data-hk），另存原文核對。
import { COLORS, STYLES, ALPHAS, DEFAULT_ALPHA, add, mergeImportedHighlights, cut, hitAt, withQuotes, snap, sanitizeStore, flatten, countAll, rgbOf, newId } from './hlcore.js';
import { icon } from './icons.js';
import { renderShot, shareImage } from './shot.js';
import { taipeiDate } from './store.js';

const KEY = 'mrt.notes.v1', PREF = 'mrt.pen';
export const HL_SEL = '.part p:not(.missing):not(.rcv), .part .p-text, .psrp-i, .seg-point, .seg-text';

let C = null; // { el, Z, wb, settings, lex(), locale(), $app }
let page = null; // { key, title, sub, en, src, href, from, to }
const hist = new Map(); // 頁 → { undo: [], redo: [] }
const picked = new Set();
let pendingJump = null;
const tool = { open: false, mode: 'pen', ...loadPref() };
let ui = null;

const tr = (zh, en) => (C?.settings.lang === 'en' ? en : zh);

// ---------- 存取 ----------
function loadPref() {
  const d = { c: 'yellow', t: 'marker', a: DEFAULT_ALPHA, snap: true };
  try { const j = JSON.parse(localStorage.getItem(PREF) || '{}'); return { ...d, ...(j && typeof j === 'object' ? j : {}) }; } catch { return d; }
}
const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify({ c: tool.c, t: tool.t, a: tool.a, snap: tool.snap })); } catch {} };
let store = load();
function load() {
  try { return sanitizeStore(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return { v: 1, pages: {} }; }
}
let persistAsked = false;
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { toast(tr('存不下：這個裝置的儲存空間不夠，請先匯出備份或刪掉一些筆記。', 'Could not save: storage is full. Export a backup or delete some notes.')); return false; }
  if (!persistAsked) { persistAsked = true; navigator.storage?.persist?.().catch(() => {}); } // 請瀏覽器不要自動清掉（iOS 加到主畫面後也較不會被清）
  return true;
}
export const allNotes = () => store;

// ---------- 段落與文字位置 ----------
const paras = () => [...C.$app.querySelectorAll('.hl-p')];
const visible = (p) => p.getClientRects().length > 0;
function texts(p) {
  const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  const out = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
  return out;
}
/** DOM 位置 → 段落內的文字位置 */
function offsetOf(p, node, off) {
  const r = document.createRange();
  r.setStart(p, 0);
  try { r.setEnd(node, off); } catch { return 0; }
  return r.toString().length;
}
/** 段落內的文字位置 → DOM 位置 */
function locate(p, off, preferNext) {
  let pos = 0, last = null;
  for (const n of texts(p)) {
    const end = pos + n.data.length;
    if (off < end || (off === end && !preferNext)) return { node: n, off: off - pos };
    pos = end; last = n;
  }
  return last ? { node: last, off: last.data.length } : { node: p, off: 0 };
}
function domRange(p, s, e) {
  const a = locate(p, s, true), b = locate(p, e, false), r = document.createRange();
  r.setStart(a.node, a.off); r.setEnd(b.node, b.off);
  return r;
}
function labelOf(p) {
  const sec = p.closest('section');
  const h = sec?.querySelector('.blk-head h2')?.textContent || '';
  const ref = p.previousElementSibling?.classList.contains('p-ref') ? p.previousElementSibling.textContent : '';
  const day = p.closest('.wp')?.querySelector('.wp-day')?.textContent || '';
  return [h, day, ref].filter(Boolean).join('｜');
}
function keyParas(root) {
  const count = new Map();
  for (const p of root.querySelectorAll(HL_SEL)) {
    if (p.parentElement.closest('.hl-p')) continue;
    const sec = p.closest('[data-block], #seg-card, #psrp-card');
    const base = `${sec?.dataset.block || sec?.id || 'x'}:${p.closest('[data-part]')?.dataset.part || '-'}`;
    const i = count.get(base) || 0;
    count.set(base, i + 1);
    p.dataset.hk = `${base}:${i}`;
    p.classList.add('hl-p');
  }
}

// ---------- 畫上去（<mark class="hl hl-筆觸" data-c=顏色>） ----------
function unwrap(p) {
  for (const m of p.querySelectorAll('mark.hl')) m.replaceWith(...m.childNodes);
  p.normalize();
}
/** 存的位置還對得上嗎：段落長度一樣（繁簡切換長度不變）就照位置；不一樣就用原文找 */
function shown(p) {
  const pg = store.pages[page?.key];
  const list = pg?.p[p.dataset.hk] || [];
  const text = p.textContent;
  if (!list.length) return [];
  if (pg.L?.[p.dataset.hk] === text.length) return list.filter(h => h.e <= text.length);
  return list.map(h => { const i = h.q ? text.indexOf(h.q) : -1; return i < 0 ? null : { ...h, s: i, e: i + h.q.length }; }).filter(Boolean);
}
function paint(p) {
  unwrap(p);
  const list = shown(p);
  if (!list.length) return;
  let pos = 0;
  for (const n of texts(p)) {
    const a0 = pos, len = n.data.length;
    pos += len;
    const segs = list.filter(h => h.s < a0 + len && h.e > a0).map(h => ({ h, a: Math.max(h.s, a0) - a0, b: Math.min(h.e, a0 + len) - a0 })).sort((x, y) => y.a - x.a);
    for (const { h, a, b } of segs) {
      const mid = n.splitText(a);
      mid.splitText(b - a);
      const m = document.createElement('mark');
      m.className = `hl hl-${h.t}`;
      m.dataset.c = h.c; m.dataset.hid = h.id;
      m.style.setProperty('--ha', String(h.a)); // CSSOM 設定（CSP 只擋 style 屬性字串）
      if (h.n && h.e === a0 + b) m.dataset.note = ''; // 有註記：最後一段後面加小點
      mid.replaceWith(m); m.append(mid);
    }
  }
}
const paintAll = () => { for (const p of paras()) paint(p); };

// ---------- 修改＋存檔＋復原 ----------
function pageEntry() {
  const pg = store.pages[page.key] ||= { meta: {}, at: Date.now(), p: {}, o: [], L: {}, lb: {} };
  const { key, ...meta } = page;
  pg.meta = meta;
  return pg;
}
function H() { if (!hist.has(page.key)) hist.set(page.key, { undo: [], redo: [] }); return hist.get(page.key); }
const snapshot = () => JSON.stringify(store.pages[page.key] || null);
function remember() { const h = H(); h.undo.push(snapshot()); if (h.undo.length > 60) h.undo.shift(); h.redo.length = 0; }
function setList(p, list) {
  const pg = pageEntry(), hk = p.dataset.hk, text = p.textContent;
  if (list.length) { pg.p[hk] = withQuotes(list, text); pg.L[hk] = text.length; pg.lb[hk] = labelOf(p); }
  else { delete pg.p[hk]; delete pg.L[hk]; delete pg.lb[hk]; }
}
function commit() {
  const pg = store.pages[page.key];
  if (pg) {
    pg.o = paras().map(p => p.dataset.hk).filter(k => pg.p[k]);
    pg.at = Date.now();
    if (!Object.keys(pg.p).length) delete store.pages[page.key];
  }
  const saved = persist();
  refresh();
  return saved;
}
/** segs：[{ p, s, e }]（各段落的範圍）；kind：add／erase */
function apply(segs, kind) {
  segs = segs.filter(x => x.e > x.s);
  if (!segs.length) return;
  remember();
  for (const { p, s, e } of segs) {
    const cur = shown(p);
    setList(p, kind === 'add' ? add(cur, { id: newId(), s, e, c: tool.c, t: tool.t, a: tool.a, at: Date.now() }) : cut(cur, s, e));
    paint(p);
  }
  commit();
}
function restoreSnap(json) {
  const v = JSON.parse(json);
  if (v) store.pages[page.key] = v; else delete store.pages[page.key];
  persist(); paintAll(); refresh();
}
function undo() { const h = H(); if (!h.undo.length) return; h.redo.push(snapshot()); restoreSnap(h.undo.pop()); }
function redo() { const h = H(); if (!h.redo.length) return; h.undo.push(snapshot()); restoreSnap(h.redo.pop()); }

// ---------- 手指／滑鼠劃過 ----------
let drag = null, suppressClick = 0, ghostRaf = 0;
function caret(x, y) {
  if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); return c && { node: c.offsetNode, off: c.offset }; }
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r && { node: r.startContainer, off: r.startOffset }; }
  return null;
}
function posAt(x, y) {
  const c = caret(x, y);
  const host = c && (c.node.nodeType === 3 ? c.node.parentElement : c.node);
  const p = host?.closest?.('.hl-p');
  if (p && C.$app.contains(p)) return { p, off: offsetOf(p, c.node, c.off) };
  const q = document.elementFromPoint(x, y)?.closest?.('.hl-p');
  if (!q) return null;
  const r = q.getBoundingClientRect();
  return { p: q, off: y < r.top + r.height / 2 ? 0 : q.textContent.length };
}
function span(a, b) {
  const list = paras();
  let ia = list.indexOf(a.p), ib = list.indexOf(b.p);
  if (ia < 0 || ib < 0) return [];
  if (ia > ib || (ia === ib && a.off > b.off)) { [a, b] = [b, a]; [ia, ib] = [ib, ia]; }
  const out = [];
  for (let i = ia; i <= ib; i++) {
    const p = list[i];
    if (!visible(p)) continue;
    out.push({ p, s: i === ia ? a.off : 0, e: i === ib ? b.off : p.textContent.length });
  }
  return out;
}
function snapped(segs) {
  if (!tool.snap) return segs;
  return segs.map(x => { const [s, e] = snap(x.p.textContent, x.s, x.e, C.lex(), C.locale()); return { ...x, s, e }; });
}
function onDown(e) {
  if (!tool.open || !page || (tool.mode !== 'pen' && tool.mode !== 'erase') || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const pos = e.target.closest?.('.hl-p') && posAt(e.clientX, e.clientY);
  if (!pos) return;
  drag = { id: e.pointerId, a: pos, b: pos, x: e.clientX, y: e.clientY, moved: false };
  try { C.$app.setPointerCapture(e.pointerId); } catch {}
  if (e.pointerType === 'mouse') e.preventDefault();
}
function onMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
  drag.moved = true;
  const pos = posAt(e.clientX, e.clientY);
  if (pos) drag.b = pos;
  if (!ghostRaf) ghostRaf = requestAnimationFrame(() => { ghostRaf = 0; ghost(); });
}
function onUp(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null; ghost();
  suppressClick = Date.now() + 500;
  if (d.moved) {
    const segs = span(d.a, d.b);
    if (tool.mode === 'pen') apply(snapped(segs), 'add'); else apply(segs, 'erase');
    return;
  }
  // 點一下：畫筆＝標記點到的詞；橡皮擦＝擦掉點到的整筆
  const { p, off } = d.a, len = p.textContent.length;
  if (!len) return;
  const o = Math.min(off, len - 1);
  if (tool.mode === 'pen') { const [s, e2] = snap(p.textContent, o, o + 1, C.lex(), C.locale()); apply([{ p, s, e: e2 }], 'add'); }
  else { const h = hitAt(shown(p), o) || hitAt(shown(p), Math.max(0, off - 1)); if (h) apply([{ p, s: h.s, e: h.e }], 'erase'); }
}
function onCancel(e) { if (drag && e.pointerId === drag.id) { drag = null; ghost(); } }
function ghost() {
  const layer = ui.ghost;
  layer.replaceChildren();
  if (!drag?.moved) return;
  let segs = span(drag.a, drag.b);
  if (tool.mode === 'pen') segs = snapped(segs);
  layer.dataset.mode = tool.mode;
  layer.style.setProperty('--hrgb', rgbOf(tool.c));
  let n = 0;
  for (const { p, s, e } of segs) {
    if (e <= s) continue;
    for (const r of domRange(p, s, e).getClientRects()) {
      if (r.width < 1 || ++n > 400) continue;
      const g = document.createElement('i');
      g.style.left = `${r.left}px`; g.style.top = `${r.top}px`; g.style.width = `${r.width}px`; g.style.height = `${r.height}px`;
      layer.append(g);
    }
  }
}

// ---------- 介面 ----------
function btn(cls, ic, label, onclick, extra = {}) {
  return C.el('button', { type: 'button', class: `hl-b ${cls}`, 'aria-label': label, title: label, onclick, ...extra }, icon(ic, 'hl-ic'), C.el('span', { class: 'hl-bt', text: label }));
}
function build() {
  const { el } = C;
  const fab = el('button', { type: 'button', class: 'hl-fab press', id: 'hl-fab', 'data-testid': 'hl-fab', 'aria-label': '畫重點工具', 'aria-expanded': 'false', onclick: () => openBar(true) },
    icon('pen', 'hl-fab-ic'), el('i', { class: 'hl-fab-dot', 'aria-hidden': 'true' }));
  const bar = el('section', { class: 'hl-bar', id: 'hl-bar', 'data-testid': 'hl-bar', 'aria-label': '畫重點工具列', hidden: true });
  const ghostLayer = el('div', { class: 'hl-ghost', 'aria-hidden': 'true' });
  const toastEl = el('div', { class: 'hl-toast', role: 'status', 'aria-live': 'polite', hidden: true });
  const selbar = el('div', { class: 'hl-selbar', 'data-testid': 'hl-selbar', hidden: true });
  const pop = el('div', { class: 'hl-pop', 'data-testid': 'hl-pop', role: 'dialog', hidden: true });
  const sheet = el('div', { class: 'hl-sheet', hidden: true });
  document.body.append(ghostLayer, fab, bar, selbar, pop, sheet, toastEl);
  ui = { fab, bar, ghost: ghostLayer, toast: toastEl, selbar, pop, sheet };
}
function renderBar() {
  const { el } = C;
  const mode = (m, ic, zh, en) => btn(`hl-mode${tool.mode === m ? ' on' : ''}`, ic, tr(zh, en), () => setMode(m), { 'aria-pressed': String(tool.mode === m), 'data-mode': m, 'data-testid': `hl-${m}` });
  const h = H();
  const tools = el('div', { class: 'hl-row hl-tools' },
    mode('pen', 'pen', '畫筆', 'Pen'), mode('erase', 'eraser', '橡皮擦', 'Eraser'), mode('shot', 'shot', '截圖', 'Snap'),
    btn('hl-undo', 'undo', tr('復原', 'Undo'), undo, { disabled: !h.undo.length, 'data-testid': 'hl-undo' }),
    btn('hl-redo', 'redo', tr('重做', 'Redo'), redo, { disabled: !h.redo.length }),
    btn('hl-save', 'save', tr('儲存', 'Save'), saveNow, { 'data-testid': 'hl-save' }),
    btn('hl-nb', 'notebook', tr('筆記本', 'Notes'), () => { openBar(false); location.hash = '#/notes'; }, { 'data-testid': 'hl-notebook' }),
    btn('hl-close', 'down', tr('收起', 'Close'), () => openBar(false), { 'data-testid': 'hl-close' }));
  const rows = [tools];
  if (tool.mode === 'pen') {
    rows.push(el('div', { class: 'hl-row hl-colors', role: 'group', 'aria-label': tr('顏色', 'Colour') },
      COLORS.map(([k, zh, en]) => el('button', { type: 'button', class: 'hl-sw', 'data-c': k, 'aria-label': tr(zh, en), 'aria-pressed': String(tool.c === k), onclick: () => { tool.c = k; savePref(); renderBar(); } }))));
    rows.push(el('div', { class: 'hl-row hl-styles', role: 'group', 'aria-label': tr('筆觸', 'Stroke') },
      STYLES.map(([k, zh, en]) => el('button', { type: 'button', class: 'hl-st', 'data-t': k, 'aria-pressed': String(tool.t === k), onclick: () => { tool.t = k; savePref(); renderBar(); } },
        sample(k, tr(zh, en))))));
    rows.push(el('div', { class: 'hl-row hl-opts' },
      el('span', { class: 'hl-lab', text: tr('透明度', 'Opacity') }),
      el('div', { class: 'hl-alpha', role: 'group', 'aria-label': tr('透明度', 'Opacity') }, ALPHAS.map(a => el('button', { type: 'button', 'aria-pressed': String(tool.a === a), onclick: () => { tool.a = a; savePref(); renderBar(); } },
        el('i', { class: 'hl-ab', 'data-c': tool.c, 'data-a': a, 'aria-hidden': 'true' }), `${Math.round(a * 100)}%`))),
      el('button', { type: 'button', class: 'hl-snap', 'aria-pressed': String(tool.snap), 'data-testid': 'hl-snap', onclick: () => { tool.snap = !tool.snap; savePref(); renderBar(); } },
        icon('check', 'hl-ic'), tr('對齊詞語', 'Whole words'))));
  }
  if (tool.mode === 'shot') {
    rows.push(el('div', { class: 'hl-row hl-shotrow' },
      el('span', { class: 'hl-count', 'data-testid': 'hl-count', text: tr(`已選 ${picked.size} 段`, `${picked.size} selected`) }),
      el('button', { type: 'button', class: 'hl-tx', disabled: !picked.size, onclick: () => { picked.clear(); markPicked(); renderBar(); } }, tr('全不選', 'Clear')),
      el('button', { type: 'button', class: 'hl-go', disabled: !picked.size, 'data-testid': 'hl-make', onclick: makeShot }, icon('shot', 'hl-ic'), tr('產生圖片', 'Make image'))));
  }
  const hint = {
    pen: tr('左右劃過文字＝畫重點（可跨段）；點一下＝標記那個詞；上下滑動照常捲動。', 'Swipe sideways across text to highlight; tap marks one word; swipe up/down to scroll.'),
    erase: tr('劃過要擦掉的部分；點一下擦掉整筆。', 'Swipe over a highlight to erase it; tap to remove the whole mark.'),
    shot: tr('點段落選取（點區塊標題＝整個區塊），再按「產生圖片」：含頁首標題、內容與出處。', 'Tap paragraphs (or a section title) to select, then Make image: with header, text and source.'),
  }[tool.mode];
  rows.push(el('p', { class: 'hl-hint', text: hint }));
  ui.bar.replaceChildren(...rows);
  C.wb(ui.bar);
  ui.fab.querySelector('.hl-fab-dot').dataset.c = tool.c;
  document.documentElement.style.setProperty('--hl-pad', `${Math.ceil(ui.bar.offsetHeight || 0)}px`);
}
function sample(t, label) {
  const m = C.el('mark', { class: `hl hl-${t}`, 'data-c': tool.c }, label);
  m.style.setProperty('--ha', String(tool.a));
  return m;
}
function setMode(m) {
  tool.mode = m;
  if (m !== 'shot') { picked.clear(); markPicked(); }
  else preselect();
  modeClasses(); renderBar();
}
function modeClasses() {
  const on = tool.open && !!page;
  const b = document.body.classList;
  b.toggle('hl-open', on);
  b.toggle('hl-draw', on && (tool.mode === 'pen' || tool.mode === 'erase'));
  b.toggle('hl-shooting', on && tool.mode === 'shot');
}
function openBar(open) {
  tool.open = open && !!page;
  ui.bar.hidden = !tool.open;
  ui.fab.hidden = !page || tool.open;
  ui.fab.setAttribute('aria-expanded', String(tool.open));
  if (!tool.open) { picked.clear(); markPicked(); }
  if (tool.open && tool.mode === 'shot') preselect();
  hideSel(); hidePop();
  modeClasses();
  if (tool.open) renderBar();
}
function refresh() { if (tool.open) renderBar(); }
function saveNow() {
  if (!(page ? commit() : persist())) return;
  const pg = page && store.pages[page.key];
  toast(tr(`已儲存在這個裝置：本頁 ${pg ? flatten(pg).length : 0} 處、全部 ${countAll(store)} 處標記（筆記本可看全部、匯出備份）。`,
    `Saved on this device: ${pg ? flatten(pg).length : 0} here, ${countAll(store)} in all.`));
}
let toastT = 0;
export function toast(msg) {
  if (!ui) return;
  ui.toast.textContent = C.Z(msg);
  ui.toast.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { ui.toast.hidden = true; }, 3200);
}

// ---------- 截圖：選段落 ----------
function markPicked() { for (const p of C?.$app.querySelectorAll('.hl-p') || []) p.classList.toggle('hl-picked', picked.has(p.dataset.hk)); }
function preselect(range) {
  const sel = range || selRange();
  if (sel) for (const p of paras()) if (sel.intersectsNode(p)) picked.add(p.dataset.hk);
  markPicked();
}
function onClickCapture(e) {
  if (Date.now() < suppressClick) { e.preventDefault(); e.stopPropagation(); suppressClick = 0; return; }
  if (!page) return;
  if (tool.open && tool.mode === 'shot') {
    const h2 = e.target.closest('.blk-head h2');
    const p = e.target.closest('.hl-p');
    if (!p && !h2) return;
    e.preventDefault(); e.stopPropagation();
    const list = p ? [p] : [...h2.closest('section').querySelectorAll('.hl-p')].filter(visible);
    const allOn = list.every(x => picked.has(x.dataset.hk));
    for (const x of list) allOn ? picked.delete(x.dataset.hk) : picked.add(x.dataset.hk);
    markPicked(); renderBar();
    return;
  }
  if (tool.open && tool.mode !== 'off') return;
  const m = e.target.closest('mark.hl');
  if (m && (window.getSelection()?.isCollapsed ?? true)) { e.preventDefault(); showPop(m); }
}
async function makeShot() {
  const list = paras().filter(p => picked.has(p.dataset.hk));
  if (!list.length) return;
  showSheet(list, true);
}
function showSheet(list, withHl) {
  const { el } = C;
  const s = ui.sheet;
  s.hidden = false;
  s.replaceChildren(el('div', { class: 'hl-sheet-in' }, el('p', { class: 'hl-hint', text: tr('產生圖片中…', 'Making the image…') })));
  // 等字型好了再畫（canvas 不會自己等）
  (document.fonts?.ready || Promise.resolve()).then(() => renderShot({ paras: list, meta: page, withHl, label: labelOf, Z: C.Z, lang: C.settings.lang })).then(({ canvas, blob, name }) => {
    const img = el('img', { class: 'hl-shot-img', alt: tr('截圖預覽', 'Image preview'), 'data-testid': 'hl-shot-img' });
    img.src = canvas.toDataURL('image/png');
    const file = new File([blob], name, { type: 'image/png' });
    s.replaceChildren(el('div', { class: 'hl-sheet-in', role: 'dialog', 'aria-label': tr('截圖', 'Image') },
      el('div', { class: 'hl-sheet-head' }, el('h2', { text: tr('截圖預覽', 'Preview') }),
        el('label', { class: 'hl-chk' }, el('input', { type: 'checkbox', ...(withHl ? { checked: true } : {}), onchange: (ev) => showSheet(list, ev.target.checked) }), tr('含畫的重點', 'Keep highlights'))),
      el('div', { class: 'hl-shot-wrap' }, img),
      el('p', { class: 'hl-hint', text: tr('iPhone：按「存到相簿」後選「儲存影像」，或長按圖片 › 加入照片。Android：選「相簿／相片」或「儲存到裝置」。', 'iPhone: tap Save to Photos, then “Save Image” (or long-press the picture). Android: pick Photos/Gallery or Save.') }),
      el('div', { class: 'hl-sheet-btns' },
        el('button', { type: 'button', class: 'hl-tx press', 'data-testid': 'hl-sheet-close', onclick: () => { s.hidden = true; } }, tr('關閉', 'Close')),
        el('button', { type: 'button', class: 'hl-tx press', onclick: () => shareImage(file, true) }, tr('下載', 'Download')),
        el('button', { type: 'button', class: 'btn press', 'data-testid': 'hl-share', onclick: async () => { const r = await shareImage(file); if (r === 'downloaded') toast(tr('已下載圖片（在「下載」或相簿裏）。', 'Image downloaded.')); } }, icon('share', 'hl-ic'), tr('存到相簿', 'Save to Photos')))));
    C.wb(s);
  }).catch((err) => {
    s.replaceChildren(el('div', { class: 'hl-sheet-in' }, el('p', { class: 'error', text: tr(`產生圖片失敗：${err.message}`, `Could not make the image: ${err.message}`) }),
      el('button', { type: 'button', class: 'hl-tx', onclick: () => { s.hidden = true; } }, tr('關閉', 'Close'))));
  });
}

// ---------- 工具列關著時：選字 → 畫重點／截圖／複製 ----------
function selRange() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  const host = (n) => (n.nodeType === 3 ? n.parentElement : n);
  if (!C.$app.contains(r.commonAncestorContainer)) return null;
  if (!host(r.startContainer).closest('.hl-p') && !host(r.endContainer).closest('.hl-p') && !paras().some(p => r.intersectsNode(p))) return null;
  return r;
}
function segsOfRange(r) {
  return paras().filter(p => r.intersectsNode(p) && visible(p)).map(p => ({
    p, s: p.contains(r.startContainer) ? offsetOf(p, r.startContainer, r.startOffset) : 0,
    e: p.contains(r.endContainer) ? offsetOf(p, r.endContainer, r.endOffset) : p.textContent.length,
  }));
}
let selT = 0;
function onSelChange() {
  clearTimeout(selT);
  selT = setTimeout(() => {
    if (!page || (tool.open && tool.mode !== 'shot')) return hideSel();
    const r = selRange();
    if (!r || (tool.open && tool.mode === 'shot')) return hideSel();
    const { el } = C;
    ui.selbar.replaceChildren(
      el('button', { type: 'button', class: 'press', 'data-testid': 'hl-sel-mark', onclick: () => { const rr = selRange(); if (rr) { apply(snapped(segsOfRange(rr)), 'add'); window.getSelection().removeAllRanges(); } hideSel(); } },
        el('i', { class: 'hl-dot', 'data-c': tool.c, 'aria-hidden': 'true' }), tr('畫重點', 'Highlight')),
      el('button', { type: 'button', class: 'press', onclick: () => { const rr = selRange(); picked.clear(); if (rr) preselect(rr); window.getSelection().removeAllRanges(); tool.mode = 'shot'; openBar(true); } }, icon('shot', 'hl-ic'), tr('截圖', 'Snap')),
      el('button', { type: 'button', class: 'press', onclick: () => { const rr = selRange(); if (rr) copyText(cite(rr.toString(), segsOfRange(rr)[0]?.p)); hideSel(); } }, icon('copy', 'hl-ic'), tr('複製', 'Copy')));
    ui.selbar.hidden = false;
    C.wb(ui.selbar);
  }, 220);
}
const hideSel = () => { if (ui) ui.selbar.hidden = true; };

// ---------- 點已畫的重點：換色、註記、複製、刪除 ----------
function findMark(m) {
  const p = m.closest('.hl-p');
  return p && { p, h: shown(p).find(x => x.id === m.dataset.hid) };
}
function showPop(m) {
  const f = findMark(m);
  if (!f?.h) return;
  const { p, h } = f;
  const { el } = C;
  const edit = (fn) => { remember(); setList(p, shown(p).map(x => (x.id === h.id ? fn({ ...x }) : x))); paint(p); commit(); };
  ui.pop.replaceChildren(
    el('div', { class: 'hl-row hl-colors' }, COLORS.map(([k, zh, en]) => el('button', { type: 'button', class: 'hl-sw', 'data-c': k, 'aria-label': tr(zh, en), 'aria-pressed': String(h.c === k), onclick: () => { edit(x => ({ ...x, c: k })); hidePop(); } }))),
    h.n ? el('p', { class: 'hl-note-show', text: h.n }) : '',
    el('div', { class: 'hl-row hl-pop-btns' },
      btn('', 'note', h.n ? tr('改註記', 'Edit note') : tr('加註記', 'Add note'), () => { hidePop(); noteEditor(h.n || '', (v) => edit(x => ({ ...x, n: v || undefined }))); }, { 'data-testid': 'hl-pop-note' }),
      btn('', 'copy', tr('複製', 'Copy'), () => { copyText(cite(p.textContent.slice(h.s, h.e), p)); hidePop(); }),
      btn('hl-danger', 'trash', tr('刪除', 'Delete'), () => { apply([{ p, s: h.s, e: h.e }], 'erase'); hidePop(); }, { 'data-testid': 'hl-pop-del' })));
  ui.pop.hidden = false;
  C.wb(ui.pop);
  const r = m.getBoundingClientRect(), ph = ui.pop.offsetHeight, vw = innerWidth;
  const top = r.bottom + 8 + ph < innerHeight - 70 ? r.bottom + 8 : Math.max(8, r.top - ph - 8);
  ui.pop.style.top = `${top}px`;
  ui.pop.style.left = `${Math.max(8, Math.min(vw - ui.pop.offsetWidth - 8, r.left))}px`;
}
const hidePop = () => { if (ui) ui.pop.hidden = true; };
function noteEditor(value, done) {
  const { el } = C;
  const ta = el('textarea', { class: 'hl-ta', rows: '4', 'data-testid': 'hl-note-ta', 'aria-label': tr('註記', 'Note'), placeholder: tr('寫下領受、禱告或要分享的話…', 'Your note…') });
  ta.value = value;
  const close = () => { ui.sheet.hidden = true; };
  ui.sheet.replaceChildren(el('div', { class: 'hl-sheet-in', role: 'dialog', 'aria-label': tr('註記', 'Note') },
    el('div', { class: 'hl-sheet-head' }, el('h2', { text: tr('註記', 'Note') })), ta,
    el('div', { class: 'hl-sheet-btns' },
      el('button', { type: 'button', class: 'hl-tx press', onclick: close }, tr('取消', 'Cancel')),
      el('button', { type: 'button', class: 'btn press', 'data-testid': 'hl-note-save', onclick: () => { done(ta.value.trim()); close(); } }, tr('儲存', 'Save')))));
  ui.sheet.hidden = false;
  C.wb(ui.sheet);
  ta.focus();
}

// ---------- 複製（附出處） ----------
function cite(text, p) {
  const src = [page?.title, page?.sub].filter(Boolean).join('　');
  return `${text.trim()}\n—— ${src}${p ? `（${labelOf(p)}）` : ''}`;
}
export async function copyText(s) {
  try { await navigator.clipboard.writeText(s); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = s; ta.setAttribute('readonly', ''); ta.className = 'hl-offscreen';
    document.body.append(ta); ta.select();
    try { document.execCommand('copy'); } catch {}
    ta.remove();
  }
  toast(tr('已複製（附出處）。', 'Copied with source.'));
}

// ---------- 對外：app.js 每次畫好頁面後呼叫 ----------
export function initNotes(ctx) {
  C = ctx;
  build();
  const a = C.$app;
  a.addEventListener('pointerdown', onDown);
  a.addEventListener('pointermove', onMove);
  a.addEventListener('pointerup', onUp);
  a.addEventListener('pointercancel', onCancel);
  a.addEventListener('lostpointercapture', onCancel);
  a.addEventListener('click', onClickCapture, true);
  document.addEventListener('selectionchange', onSelChange);
  document.addEventListener('selectstart', (e) => { // 畫的時候不出現系統選字
    const t = e.target?.nodeType === 3 ? e.target.parentElement : e.target;
    if (document.body.classList.contains('hl-draw') && t?.closest?.('.hl-p')) e.preventDefault();
  });
  document.addEventListener('pointerdown', (e) => { if (ui && !ui.pop.hidden && !ui.pop.contains(e.target)) hidePop(); }, true);
  addEventListener('scroll', () => hidePop(), { passive: true });
  addEventListener('keydown', (e) => {
    if (!page || !tool.open) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  });
  addEventListener('storage', (e) => { if (e.key === KEY) { store = load(); if (page) paintAll(); } }); // 另一個分頁改了
}
/** info：閱讀頁的 { key, title, sub, en, src, href, from, to }；不是閱讀頁傳 null */
export function attachNotes(info) {
  if (!ui) return;
  ui.fab.setAttribute('aria-label', C.Z(tr('畫重點工具', 'Highlight tools')));
  ui.bar.setAttribute('aria-label', C.Z(tr('畫重點工具列', 'Highlight toolbar')));
  page = info;
  hidePop(); hideSel();
  if (ui.sheet && !ui.sheet.hidden && !info) ui.sheet.hidden = true;
  if (!info) { ui.fab.hidden = true; ui.bar.hidden = true; modeClasses(); return; }
  keyParas(C.$app);
  paintAll();
  if (!C.$app.querySelector('.hl-p')) { page = null; ui.fab.hidden = true; ui.bar.hidden = true; modeClasses(); return; }
  for (const k of [...picked]) if (!C.$app.querySelector(`.hl-p[data-hk="${CSS.escape(k)}"]`)) picked.delete(k);
  markPicked();
  ui.fab.hidden = tool.open;
  ui.bar.hidden = !tool.open;
  modeClasses();
  if (tool.open) renderBar(); else ui.fab.querySelector('.hl-fab-dot').dataset.c = tool.c;
  if (pendingJump && pendingJump.page === info.key) {
    const target = C.$app.querySelector(`.hl-p[data-hk="${CSS.escape(pendingJump.hk)}"]`);
    pendingJump = null;
    if (target) {
      const body = target.closest('.blk-body');
      if (body?.hidden) body.closest('section')?.querySelector('.blk-toggle')?.click();
      const det = target.closest('details');
      if (det) det.open = true;
      requestAnimationFrame(() => { target.scrollIntoView({ block: 'center' }); target.classList.add('hl-flash'); setTimeout(() => target.classList.remove('hl-flash'), 1800); });
    }
  }
}

// ---------- 筆記本（#/notes） ----------
const inWeek = (m) => { const d = taipeiDate(); return m?.from && m?.to && m.from <= d && d <= m.to; };
export function notebook(rerender) {
  const { el } = C;
  const pages = Object.entries(store.pages).sort(([, a], [, b]) => (b.meta.to || '').localeCompare(a.meta.to || '') || (b.at - a.at));
  const total = countAll(store);
  const fileIn = el('input', { type: 'file', accept: 'application/json,.json', class: 'hl-offscreen', 'data-testid': 'nb-import-file', onchange: (e) => importFile(e.target.files?.[0], rerender) });
  const head = el('header', { class: 'day-head' }, el('span', { class: 'hc-label', text: tr('畫重點・註記', 'Highlights & notes') }), el('h1', { text: tr('筆記本', 'Notebook') }));
  const tools = el('section', { class: 'hcard nb-tools' },
    el('p', { class: 'set-hint', 'data-testid': 'nb-total', text: tr(`共 ${total} 處標記、${pages.length} 頁。只存在這個裝置（這個瀏覽器）裏，不會上傳；換手機或清除瀏覽資料前請先匯出備份。`,
      `${total} highlights on ${pages.length} pages, stored only on this device. Export a backup before switching phones or clearing browser data.`) }),
    el('div', { class: 'nb-btns' },
      el('button', { type: 'button', class: 'btn press', 'data-testid': 'nb-export', disabled: !total, onclick: exportFile }, icon('save', 'hl-ic'), tr('匯出備份', 'Export backup')),
      el('button', { type: 'button', class: 'hl-tx press', onclick: () => fileIn.click() }, tr('匯入備份', 'Import backup')), fileIn));
  const cards = pages.map(([key, pg]) => {
    const items = flatten(pg);
    const live = inWeek(pg.meta) && pg.meta.href;
    return el('section', { class: 'hcard nb-page', 'data-page': key },
      el('h2', { text: pg.meta.title || key }),
      pg.meta.sub ? el('p', { class: 'nb-sub', text: pg.meta.sub }) : '',
      el('ul', { class: 'nb-list' }, items.map(({ hk, h }) => el('li', { class: 'nb-i', 'data-c': h.c },
        el('span', { class: 'nb-lab', text: pg.lb?.[hk] || '' }),
        el('p', { class: 'nb-q' }, (() => { const m = el('mark', { class: `hl hl-${h.t}`, 'data-c': h.c }, h.q || ''); m.style.setProperty('--ha', String(h.a)); return m; })()),
        h.n ? el('p', { class: 'nb-note', text: h.n }) : '',
        el('div', { class: 'nb-act' },
          live ? el('a', { href: pg.meta.href, class: 'press', onclick: () => { pendingJump = { page: key, hk }; } }, tr('前往', 'Open')) : '',
          el('button', { type: 'button', class: 'press', onclick: () => copyText(`${h.q}${h.n ? `\n（註記：${h.n}）` : ''}\n—— ${[pg.meta.title, pg.meta.sub].filter(Boolean).join('　')}（${pg.lb?.[hk] || ''}）`) }, tr('複製', 'Copy')),
          el('button', { type: 'button', class: 'press hl-danger', onclick: () => { pg.p[hk] = pg.p[hk].filter(x => x.id !== h.id); if (!pg.p[hk].length) delete pg.p[hk]; if (!Object.keys(pg.p).length) delete store.pages[key]; persist(); rerender(); } }, tr('刪除', 'Delete')))))),
      el('div', { class: 'nb-foot' },
        el('button', { type: 'button', class: 'hl-tx press', onclick: () => copyText(pageText(pg)) }, icon('copy', 'hl-ic'), tr('複製本頁', 'Copy page')),
        el('button', { type: 'button', class: 'hl-tx press hl-danger', onclick: () => { if (confirm(C.Z(tr('刪除這一頁的所有標記與註記？', 'Delete all highlights on this page?')))) { delete store.pages[key]; persist(); rerender(); } } }, icon('trash', 'hl-ic'), tr('刪除本頁', 'Delete page')),
        live ? el('a', { href: pg.meta.href, class: 'hl-tx press' }, tr('打開這一頁 ›', 'Open page ›')) : el('span', { class: 'nb-old', text: tr('（已不是本週，原頁面打不開；重點原文都留在這裏）', '(Not this week: the page can’t be reopened; the text is kept here.)') })));
  });
  return [head, tools, ...(cards.length ? cards : [el('p', { class: 'missing center', text: tr('還沒有畫重點。在每日頁按右下角的筆，就可以開始畫。', 'No highlights yet. Tap the pen at the bottom right of a reading page.') })])];
}
function pageText(pg) {
  const lines = [[pg.meta.title, pg.meta.sub].filter(Boolean).join('　'), ''];
  let last = '';
  for (const { hk, h } of flatten(pg)) {
    const lb = pg.lb?.[hk] || '';
    if (lb !== last) { lines.push(`【${lb}】`); last = lb; }
    lines.push(`・${h.q}${h.n ? `\n　（註記：${h.n}）` : ''}`);
  }
  if (pg.meta.src) lines.push('', `出處：${pg.meta.src}`);
  return lines.join('\n');
}
async function exportFile() {
  const blob = new Blob([JSON.stringify(store, null, 1)], { type: 'application/json' });
  const name = `morning-revival-notes-${taipeiDate().replace(/-/g, '')}.json`;
  const r = await shareImage(new File([blob], name, { type: 'application/json' })); // 手機用分享（存到檔案／雲端），否則下載
  if (r) toast(tr('已匯出備份檔。', 'Backup exported.'));
}
async function importFile(f, rerender) {
  if (!f) return;
  try {
    const inc = sanitizeStore(JSON.parse(await f.text()));
    let n = 0, conflicts = 0;
    for (const [k, pg] of Object.entries(inc.pages)) {
      const cur = store.pages[k];
      if (!cur) { store.pages[k] = { ...pg, p: {} }; }
      const target = store.pages[k];
      for (const [hk, list] of Object.entries(pg.p)) {
        const merged = mergeImportedHighlights(target.p[hk] || [], list);
        n += merged.imported; conflicts += merged.conflicts;
        target.p[hk] = merged.list; target.L[hk] ??= pg.L[hk]; target.lb[hk] ??= pg.lb[hk];
      }
      target.o = [...new Set([...target.o, ...pg.o])];
    }
    const saved = persist();
    if (saved) toast(tr(`已匯入 ${n} 處標記。`, `Imported ${n} highlights.`));
    if (conflicts) alert(tr(`${conflicts} 處衝突未匯入，現有標記與註記已保留。請保留備份檔以便處理。`, `${conflicts} conflicts were skipped. Existing highlights and notes were preserved. Keep the backup file.`));
    rerender();
  } catch (e) { toast(tr(`匯入失敗：不是本 App 的備份檔（${e.message}）`, `Import failed: ${e.message}`)); }
}
