// 畫重點的純函式（t119u）：瀏覽器（js/notes.js）與 Node 單元測試共用，不碰 DOM。
// 一段文字（段落）上的重點＝不重疊的區間 [s, e)（以 UTF-16 位置計），每個區間帶顏色 c、筆觸 t、透明度 a、原文 q、註記 n。
import { wordPieces, LEXICON } from './wrap.js';

// 顏色：key、中文、English、RGB（「r g b」給 CSS rgb(var(--hrgb) / a) 與截圖用）
export const COLORS = [
  ['yellow', '黃', 'Yellow', '245 197 24'],
  ['green', '綠', 'Green', '76 191 107'],
  ['blue', '藍', 'Blue', '74 155 232'],
  ['pink', '粉', 'Pink', '238 111 168'],
  ['orange', '橘', 'Orange', '245 140 50'],
  ['purple', '紫', 'Purple', '155 123 230'],
];
// 筆觸：螢光筆（整行底色）、半格螢光（下半格，像麥克筆劃在字下半）、底線、波浪線
export const STYLES = [
  ['marker', '螢光筆', 'Highlighter'],
  ['half', '半格螢光', 'Half marker'],
  ['under', '底線', 'Underline'],
  ['wavy', '波浪線', 'Wavy line'],
];
export const DEFAULT_ALPHA = 0.4; // 預設透明度（螢光筆／半格螢光）；底線與波浪線一律實色
export const ALPHAS = [0.25, 0.4, 0.55, 0.7];
export const rgbOf = (c) => (COLORS.find(x => x[0] === c) || COLORS[0])[3];

let seq = 0;
export const newId = () => `h${Date.now().toString(36)}${(++seq).toString(36)}`;

const same = (a, b) => a.c === b.c && a.t === b.t && a.a === b.a;

/** 擦掉 [s, e)：區間被切開的保留兩邊（註記留在左邊那一段） */
export function cut(list, s, e) {
  const out = [];
  for (const h of list || []) {
    if (h.e <= s || h.s >= e) { out.push(h); continue; }
    if (h.s < s) out.push({ ...h, e: s });
    if (h.e > e) out.push({ ...h, s: e, id: h.s < s ? newId() : h.id, ...(h.s < s ? { n: undefined } : {}) });
  }
  return clean(out);
}

/** 加一筆重點：蓋過重疊的舊重點；與相鄰、同色同筆觸、都沒有註記的合併 */
export function add(list, h) {
  if (!(h.e > h.s)) return clean(list || []);
  const out = cut(list, h.s, h.e);
  out.push({ ...h });
  out.sort((x, y) => x.s - y.s);
  const merged = [];
  for (const x of out) {
    const prev = merged[merged.length - 1];
    if (prev && prev.e === x.s && same(prev, x) && !prev.n && !x.n) prev.e = x.e;
    else merged.push({ ...x });
  }
  return clean(merged);
}

/** 匯入只加入不衝突的標記，保留目前裝置資料。 */
export function mergeImportedHighlights(current, incoming) {
  const list = [...current];
  let imported = 0, conflicts = 0;
  for (const h of incoming) {
    const sameId = list.find(x => x.id === h.id);
    if (sameId && JSON.stringify(sameId) === JSON.stringify(h)) continue;
    if (sameId || list.some(x => x.s < h.e && h.s < x.e)) { conflicts++; continue; }
    list.push(h); imported++;
  }
  list.sort((a, b) => a.s - b.s);
  return { list, imported, conflicts };
}

/** 位置 off 所在的重點（沒有就 null） */
export const hitAt = (list, off) => (list || []).find(h => h.s <= off && off < h.e) || null;

function clean(list) {
  return list.filter(h => h.e > h.s).map(h => { const o = { ...h }; if (o.n == null || o.n === '') delete o.n; return o; }).sort((x, y) => x.s - y.s);
}

/** 依目前段落文字補上每段原文 q（筆記本、還原核對用） */
export const withQuotes = (list, text) => list.map(h => ({ ...h, q: text.slice(h.s, h.e) }));

const CJK = /[㐀-鿿豈-﫿]/;
const EDGE = /[\s\p{P}\p{S}]/u;

// 經文出處（恢復本縮寫＋中文章數＋節數，例「創十七1」「林後十二7～10」）整個算一個詞；繁簡都認
const BOOK = '(?:撒上|撒下|王上|王下|代上|代下|林前|林後|林后|帖前|帖後|帖后|提前|提後|提后|彼前|彼後|彼后|約壹|約貳|約參|约壹|约贰|约参|[創创出利民申書书士得拉尼斯伯詩诗箴傳传歌賽赛耶哀結结但何珥摩俄拿彌弥鴻鸿哈番該该亞亚瑪玛太可路約约徒羅罗加弗腓西多門门來来雅猶犹啟启])';
const REF = new RegExp(`${BOOK}[〇一二三四五六七八九十百]+\\d+(?:[上下])?(?:[～~\\-–]\\d+)?`, 'g');

/** 一段文字切成詞（接起來等於原文）：中文用領域詞庫＋Intl.Segmenter（js/wrap.js），英文以空白分 */
export function pieces(text, lex = LEXICON, locale = 'zh-Hant') {
  const s = String(text ?? '');
  if (!s) return [];
  if (!CJK.test(s)) return s.match(/\s+|[^\s]+/g) || [s];
  const out = [];
  let last = 0;
  for (const m of s.matchAll(REF)) {
    if (m.index > last) out.push(...wordPieces(s.slice(last, m.index), lex, locale));
    out.push(m[0]);
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(...wordPieces(s.slice(last), lex, locale));
  return out;
}

/**
 * 劃過的範圍自動對齊到整個詞（劃到「晨興聖」→「晨興聖言」）；頭尾的空白與標點去掉。
 * 回傳新的 [s, e]；去完什麼都不剩時維持原範圍。
 */
export function snap(text, s, e, lex, locale) {
  const ps = pieces(text, lex, locale);
  let pos = 0, S = s, E = e;
  for (const p of ps) {
    const a = pos, b = pos + p.length;
    if (a <= s && s < b) S = a;
    if (a < e && e <= b) E = b;
    pos = b;
  }
  let a = S, b = E;
  while (a < b && EDGE.test(text[a])) a++;
  while (b > a && EDGE.test(text[b - 1])) b--;
  return b > a ? [a, b] : [s, e];
}

/** 頁面重點的備份格式驗證（匯入用）：只收看得懂的欄位 */
export function sanitizeStore(raw) {
  const out = { v: 1, pages: {} };
  const pages = raw && typeof raw === 'object' && raw.pages && typeof raw.pages === 'object' ? raw.pages : {};
  for (const [k, pg] of Object.entries(pages)) {
    if (typeof k !== 'string' || k.length > 80 || !pg || typeof pg !== 'object') continue;
    const p = {};
    for (const [hk, list] of Object.entries(pg.p || {})) {
      if (typeof hk !== 'string' || hk.length > 80 || !Array.isArray(list)) continue;
      const ok = list.filter(h => h && Number.isInteger(h.s) && Number.isInteger(h.e) && h.e > h.s && h.s >= 0)
        .map(h => ({
          id: typeof h.id === 'string' ? h.id.slice(0, 40) : newId(), s: h.s, e: h.e,
          c: COLORS.some(x => x[0] === h.c) ? h.c : 'yellow', t: STYLES.some(x => x[0] === h.t) ? h.t : 'marker',
          a: typeof h.a === 'number' && h.a > 0 && h.a <= 1 ? h.a : DEFAULT_ALPHA,
          q: typeof h.q === 'string' ? h.q.slice(0, 4000) : '', ...(typeof h.n === 'string' && h.n ? { n: h.n.slice(0, 4000) } : {}),
          at: typeof h.at === 'number' ? h.at : Date.now(),
        }));
      if (ok.length) p[hk] = ok;
    }
    const m = pg.meta && typeof pg.meta === 'object' ? pg.meta : {};
    const str = (x, n = 300) => (typeof x === 'string' ? x.slice(0, n) : '');
    const order = Array.isArray(pg.o) ? pg.o.filter(x => typeof x === 'string').slice(0, 2000) : Object.keys(p);
    const L = {};
    for (const [hk, n] of Object.entries(pg.L || {})) if (Number.isInteger(n)) L[hk] = n;
    const labels = {};
    for (const [hk, s] of Object.entries(pg.lb || {})) if (typeof s === 'string') labels[hk] = s.slice(0, 120);
    if (Object.keys(p).length) out.pages[k] = {
      meta: { title: str(m.title), sub: str(m.sub), en: str(m.en), src: str(m.src), href: str(m.href, 40), from: str(m.from, 10), to: str(m.to, 10) },
      at: typeof pg.at === 'number' ? pg.at : Date.now(), p, o: order, L, lb: labels,
    };
  }
  return out;
}

/** 頁面的重點依段落順序攤平：[{ hk, h }] */
export function flatten(pg) {
  const keys = [...new Set([...(pg.o || []), ...Object.keys(pg.p || {})])].filter(k => pg.p?.[k]?.length);
  return keys.flatMap(hk => pg.p[hk].map(h => ({ hk, h })));
}
export const countAll = (store) => Object.values(store?.pages || {}).reduce((n, pg) => n + flatten(pg).length, 0);

/** 給截圖用：一段文字切成排版單位（中文逐字、英文以詞＋後面的空白為一單位） */
export const units = (s) => String(s).match(/[A-Za-z0-9À-ɏ’'‘\-–.:;,!?()[\]"“”/]+\s*|\s+|[\s\S]/gu) || [];
// 不放行首的標點（截圖排版時掛在上一行尾）
export const NO_LINE_START = /^[，。、；：？！」』）》〉】,.;:!?)\]”’…—]/;
