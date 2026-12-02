// 首次使用教學：半透明遮罩＋聚光圈住一個元件＋旁邊的說明泡泡（上一步／下一步／略過，「2 / 6」）。
// 精神參考「原文對照聖經」js/tour.js：找不到目標的步驟自動跳過；Esc 略過；Tab 只在泡泡按鈕間移動。
// 第一次進首頁時自動開始（localStorage mrt.tour）；設定 › 「重新觀看使用教學」可重播。
// 新功能介紹（t119u）：新功能上線時，在 STEPS 加一步並標 since: N、把 TOUR_VERSION 調成 N。
//   第一次用的人 → 完整教學（含新功能）；看過舊版教學的人 → 下次打開只看 since 比他看過的版本新的步驟，標「新功能」。
//   首頁、今日、每日頁、本週綱要都會檢查（目標不在這一頁的步驟自動跳過，之後回首頁不會再出現）。
const KEY = 'mrt.tour';
const TOUR_VERSION = 3; // 2：t117u 加到主畫面步驟改寫；3：t119u 畫重點・筆記・截圖
const PAD = 6, GAP = 14, EDGE = 12, WAIT = 2500;
const $ = (s) => document.querySelector(s);
const visible = (el) => el && el.getClientRects().length > 0 && !el.closest('[hidden]');

const STEPS = [
  { id: 'today', target: () => $('#today-btn'), title: '今日晨興聖言', enTitle: 'Today’s Morning Revival',
    text: '每天打開點這裏：當天的禱背、綱目、晨興餵養、信息選讀，中文與 English 一一對照。主日則顯示本週完整綱要。',
    enText: 'Tap here each day for today’s pray-reading & reciting, Outline, Morning Nourishment, and Today’s Reading. On the Lord’s Day, this opens the full outline for the week.' },
  { id: 'week', target: () => $('#daylist'), title: '台中當週禱研背進度', enTitle: 'Taichung: Weekly progress',
    text: '本週禱研背進度：週一到週六每天的禱背出處，點進去看當天內容；標「今天」的是今天，最下面「主日」是本週完整綱要。',
    enText: 'This week’s pray-reading and reciting schedule from Monday to Saturday, plus the Lord’s Day full outline at the bottom.' },
  { id: 'seg', target: () => $('#seg-card .blk-head'), title: '台中本週分段・段落要點', enTitle: 'Taichung: Segments & key points',
    text: '每週PSRP 表格 D1～D6 左側的「分段」與「段落要點」：每段一列，粗體是段落要點，下面是分段，右邊小標是啟示／應用／結果；今天那段會標出來。',
    enText: 'Weekly segments and key points for Days 1–6, with Revelation / Application / Result tags and today’s segment highlighted.' },
  { id: 'psrp', target: () => $('#psrp-card .blk-head'), title: '台中禱研背講要點', enTitle: 'Taichung: PSRP points',
    text: '每週PSRP 表格下面的帶領要點，分三色：指引（帶領步驟）、綱目（綱目思路與要點）、經文（經文引用）；上方有顏色說明。',
    enText: 'Guiding points for pray-reading, reciting, and speaking, colour-coded into Guide, Outline, and Verse.' },
  { id: 'outline', target: () => $('#tabbar [data-tab="outline"]'), title: '本週綱要', enTitle: 'Full Outline',
    text: '整篇綱要（中文＋官方英文綱目）一次看完。',
    enText: 'Read the complete message outline for the week in one place.' },
  { id: 'settings', target: () => $('#tabbar [data-tab="settings"]'), title: '設定', enTitle: 'Settings',
    text: '切換顯示語言、繁體／簡體、版面配色（暖白、白天、護眼、黑夜），也可以重看這份教學。',
    enText: 'Switch display language, Chinese script, and colour theme (Warm, Day, Eye-care, Night), or replay this walkthrough.' },
  { id: 'bible', target: () => $('#tabbar [data-tab="bible"]'), title: '原文聖經', enTitle: 'Interlinear Bible',
    text: '另開新分頁到「原文對照聖經」，查經文的希臘文、希伯來文原文。',
    enText: 'Opens the Interlinear Bible in a new tab to look up the Greek and Hebrew text.' },
  { id: 'hl', since: 3, target: () => $('#hl-fab'), title: '畫重點・筆記・截圖', enTitle: 'Highlights, notes & snap',
    text: '閱讀頁右下角這支筆：點開工具列，左右劃過文字就畫重點（多種顏色、筆觸、透明度，自動對齊整個詞），還有橡皮擦、復原、一鍵截圖存到相簿。點畫過的重點可加註記；全部存在這支手機，「筆記本」可看全部、匯出備份。',
    enText: 'Tap the pen at the bottom right of any reading page to highlight text, erase, add notes, or save clean images to Photos. Everything stays on this device and can be backed up from the Notebook.' },
  { id: 'install', since: 2, target: () => $('#install-card'), title: '加到主畫面', enTitle: 'Add to Home Screen',
    text: '加到手機主畫面後就像 App 一樣，每天一點就開：這張卡有安裝按鈕或步驟，iPhone／iPad 用 Safari「分享 › 加入主畫面」；設定頁也有「加到主畫面」。首頁每張卡片都可以「收合／展開」，預設全部展開。',
    enText: 'Add this site to your Home Screen so it opens like an app with one tap. Every card on Home can also be collapsed or expanded.' },
];

let hooks = { Z: (s) => s, el: null, wb: () => {}, settings: null };
const isEn = () => hooks.settings?.lang === 'en';
const tr = (zh, en) => (isEn() ? en : zh);
export function initTour(h) { hooks = { ...hooks, ...h }; }
// 看過的教學版本：null＝第一次用；讀不到 localStorage 就當看過（不打擾）
const seenVersion = () => { try { const v = localStorage.getItem(KEY); return v == null ? null : (+v || 0); } catch { return TOUR_VERSION; } };
const markSeen = () => { try { localStorage.setItem(KEY, String(TOUR_VERSION)); } catch {} };

let active = null;
export const tourActive = () => !!active;
/** 首頁：第一次用 → 完整教學；看過舊版 → 只看新功能。newsOnly（其他閱讀頁）：只做新功能介紹 */
export function maybeStartTour({ newsOnly = false } = {}) {
  if (active) return;
  const v = seenVersion();
  if (v != null && v >= TOUR_VERSION) return;
  const news = v ? STEPS.filter(s => (s.since || 0) > v) : [];
  if (news.length) start(news, true);
  else if (!newsOnly) start(STEPS, false);
}
export function replayTour() { if (!active) start(STEPS, false); }

function start(steps, isNew) {
  if (!isNew) markSeen(); // 新功能介紹：真的顯示出一步才算看過（目標都不在就下次再介紹）
  const { el, Z } = hooks;
  const a = active = { i: -1, skipped: new Set(), focus: document.activeElement, steps, isNew };
  a.root = el('div', { class: 'tour', 'data-testid': 'tour' },
    a.catcher = el('div', { class: 'tour-catch' }),
    a.hole = el('div', { class: 'tour-hole', 'aria-hidden': 'true' }),
    a.bubble = el('div', { class: 'tour-bubble', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-title', 'aria-describedby': 'tour-text' },
      a.arrow = el('i', { class: 'tour-arrow', 'aria-hidden': 'true' }),
      el('div', { class: 'tour-head' }, a.titleEl = el('h2', { id: 'tour-title' }), a.countEl = el('span', { class: 'tour-count', 'aria-hidden': 'true' })),
      a.textEl = el('p', { id: 'tour-text' }),
      el('div', { class: 'tour-btns' },
        a.skipBtn = el('button', { type: 'button', class: 'tour-skip press', onclick: () => end() }, tr('略過', 'Skip')),
        a.prevBtn = el('button', { type: 'button', class: 'tour-prev press', onclick: () => go(a.i - 1, -1) }, tr('上一步', 'Back')),
        a.nextBtn = el('button', { type: 'button', class: 'tour-next press', onclick: () => go(a.i + 1, 1) }, tr('下一步', 'Next'))),
      a.live = el('div', { class: 'tour-live', 'aria-live': 'polite', role: 'status' })));
  for (const t of ['pointerdown', 'click', 'touchstart']) a.catcher.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
  addEventListener('keydown', onKey, true);
  addEventListener('scroll', schedulePosition, { passive: true, capture: true });
  addEventListener('resize', schedulePosition, { passive: true });
  window.visualViewport?.addEventListener('resize', schedulePosition, { passive: true });
  window.visualViewport?.addEventListener('scroll', schedulePosition, { passive: true });
  if (typeof ResizeObserver === 'function') {
    a.ro = new ResizeObserver(schedulePosition);
    a.ro.observe(a.bubble);
  }
  document.body.append(a.root);
  requestAnimationFrame(() => a.root.classList.add('on'));
  a.Z = Z;
  go(0, 1);
}

function onKey(e) {
  const a = active;
  if (!a) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); end(); return; }
  if (e.key === 'Tab') {
    e.preventDefault(); e.stopImmediatePropagation();
    const items = [a.skipBtn, a.prevBtn, a.nextBtn].filter(b => !b.disabled);
    const at = items.indexOf(document.activeElement);
    items[at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus({ preventScroll: true });
    return;
  }
  if (!a.bubble.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
}

function waitFor(fn, ms) {
  const first = fn();
  if (visible(first)) return Promise.resolve(first);
  if (ms <= 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const finish = (el) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      mo?.disconnect();
      resolve(el);
    };
    const check = () => {
      if (!active) { finish(null); return; }
      const el = fn();
      if (visible(el)) finish(el);
    };
    const root = $('#app') || document.body;
    const mo = typeof MutationObserver === 'function' && root ? new MutationObserver(check) : null;
    mo?.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    const poll = setInterval(check, 80);
    const timer = setTimeout(() => finish(null), ms);
  });
}

async function go(i, dir) {
  const a = active;
  if (!a || a.busy || i < 0) return;
  const STEPS = a.steps;
  if (i >= STEPS.length) { end(); return; }
  a.busy = true;
  // 首頁還在載入就等一下；已載入（或載入失敗）就不等，缺的步驟直接跳過
  const el = await waitFor(STEPS[i].target, document.querySelector('#app .loading') ? WAIT : 300);
  if (active !== a) return;
  a.busy = false;
  if (!el) {
    a.skipped.add(STEPS[i].id);
    if (dir < 0 && i === 0) { if (a.i >= 0) return; dir = 1; }
    go(i + dir, dir);
    return;
  }
  a.i = i;
  if (a.ro && a.target && a.target !== el) a.ro.unobserve(a.target);
  a.target = el;
  a.ro?.observe(el);
  a.root.dataset.step = STEPS[i].id;
  const r = el.getBoundingClientRect();
  if (!el.closest('#tabbar') && (r.top < 56 || r.bottom > innerHeight - 80)) el.scrollIntoView({ block: 'center' });
  render();
}

function render() {
  const a = active;
  const STEPS = a.steps;
  const s = STEPS[a.i];
  const shown = STEPS.filter(x => !a.skipped.has(x.id));
  const n = shown.indexOf(s) + 1, total = shown.length;
  const last = !STEPS.slice(a.i + 1).some(x => !a.skipped.has(x.id));
  const title = isEn() ? s.enTitle : s.title;
  const text = isEn() ? s.enText : s.text;
  a.titleEl.textContent = a.Z(a.isNew ? tr(`新功能｜${title}`, `New｜${title}`) : title);
  a.textEl.textContent = a.Z(text);
  a.countEl.textContent = total > 1 ? `${n} / ${total}` : '';
  a.prevBtn.disabled = n <= 1;
  a.skipBtn.textContent = a.Z(tr('略過', 'Skip'));
  a.prevBtn.textContent = a.Z(tr('上一步', 'Back'));
  a.nextBtn.textContent = a.Z(last ? tr('完成', 'Done') : tr('下一步', 'Next'));
  hooks.wb(a.bubble);
  a.live.textContent = a.Z(tr(`第 ${n} 步，共 ${total} 步。${title}。${text}`, `Step ${n} of ${total}. ${title}. ${text}`));
  a.nextBtn.focus({ preventScroll: true });
  a.key = '';
  a.root.classList.add('ready'); // 第一步就緒前不顯示空泡泡
  position();
  schedulePosition();
  if (a.isNew && !a.marked) { a.marked = true; markSeen(); }
}

function holeFor(el) {
  const r = el.getBoundingClientRect();
  const x1 = Math.max(r.left - PAD, 4), y1 = Math.max(r.top - PAD, 4);
  const x2 = Math.min(r.right + PAD, innerWidth - 4), y2 = Math.min(r.bottom + PAD, innerHeight - 4);
  return { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) };
}
function bubbleFor(hole, bw, bh) {
  const below = innerHeight - (hole.y + hole.h) - GAP - EDGE, above = hole.y - GAP - EDGE;
  let y, side;
  if (below >= bh) { y = hole.y + hole.h + GAP; side = 'below'; }
  else if (above >= bh) { y = hole.y - GAP - bh; side = 'above'; }
  else { y = below >= above ? innerHeight - EDGE - bh : EDGE; side = 'inside'; }
  const cx = hole.x + hole.w / 2;
  const x = Math.min(Math.max(cx - bw / 2, EDGE), innerWidth - EDGE - bw);
  return { x, y: Math.max(EDGE, y), side, ax: Math.min(Math.max(cx - x, 22), bw - 22) };
}
// 只在步驟切換、捲動、視窗縮放或目標尺寸變化時重算位置（避免 60fps 輪詢造成主執行緒負擔）
function position() {
  const a = active;
  if (!a || !a.target?.isConnected) return;
  const hole = holeFor(a.target);
  const b = bubbleFor(hole, a.bubble.offsetWidth, a.bubble.offsetHeight);
  const k = `${hole.x},${hole.y},${hole.w},${hole.h}|${b.x},${b.y}`;
  if (k === a.key) return;
  a.key = k;
  Object.assign(a.hole.style, { width: `${hole.w}px`, height: `${hole.h}px`, transform: `translate3d(${hole.x}px,${hole.y}px,0)` });
  a.bubble.style.transform = `translate3d(${b.x}px,${b.y}px,0)`;
  a.bubble.dataset.side = b.side;
  a.arrow.style.left = `${b.ax}px`;
}
function schedulePosition() {
  const a = active;
  if (!a || a.raf) return;
  a.raf = requestAnimationFrame(() => {
    a.raf = 0;
    position();
  });
}

function end() {
  const a = active;
  if (!a) return;
  active = null;
  cancelAnimationFrame(a.raf);
  a.ro?.disconnect();
  removeEventListener('keydown', onKey, true);
  removeEventListener('scroll', schedulePosition, { capture: true });
  removeEventListener('resize', schedulePosition);
  window.visualViewport?.removeEventListener('resize', schedulePosition);
  window.visualViewport?.removeEventListener('scroll', schedulePosition);
  a.root.classList.remove('on');
  a.root.classList.add('closing');
  setTimeout(() => a.root.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220);
  if (a.focus?.isConnected && a.focus !== document.body) a.focus.focus({ preventScroll: true });
}
