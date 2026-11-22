// 一鍵截圖（t119u）：把選取的段落畫成一張乾淨的圖（canvas，自己排版，不截螢幕）：
//   頁首（藏青帶：App 名、頁面標題、篇名）→ 各區塊小標＋段落（保留粗體、顏色、畫的重點）→ 頁尾出處。
// 寬 420（邏輯像素）× 最多 3 倍；iOS canvas 面積上限約 1600 萬像素，太長會自動降解析度。
// 存相簿：支援檔案分享的手機用 navigator.share（iPhone 選「儲存影像」），否則下載。
import { units, NO_LINE_START, rgbOf } from './hlcore.js';

const W = 420, PAD = 26, MAX_PIXELS = 16e6;

function texts(p) {
  const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  const out = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data) out.push(n);
  return out;
}
const fontOf = (st, size = parseFloat(st.fontSize)) => `${st.fontStyle === 'italic' ? 'italic ' : ''}${st.fontWeight} ${size}px ${st.fontFamily}`;

/** 段落 → 文字片段（各帶字型、顏色、重點） */
function runsOf(p, withHl) {
  return texts(p).map((n) => {
    const st = getComputedStyle(n.parentElement);
    const m = withHl ? n.parentElement.closest('mark.hl') : null;
    return {
      text: n.data, font: fontOf(st), size: parseFloat(st.fontSize), color: st.color,
      hl: m ? { key: m.dataset.hid, rgb: rgbOf(m.dataset.c), a: parseFloat(m.style.getPropertyValue('--ha')) || 0.4, t: (/hl-(marker|half|under|wavy)/.exec(m.className) || [])[1] || 'marker' } : null,
    };
  });
}

/** 排版：逐字（英文逐詞）放，行首不放句讀（掛在上一行尾） */
function layout(ctx, runs, maxW) {
  const lines = [];
  let line = [], x = 0;
  const newline = () => { lines.push(line); line = []; x = 0; };
  for (const run of runs) {
    ctx.font = run.font;
    for (const u of units(run.text)) {
      const blank = /^\s+$/.test(u);
      if (u === '\n') { newline(); continue; }
      const w = ctx.measureText(u).width;
      if (x + w > maxW && line.length) {
        if (blank) { newline(); continue; }
        if (!NO_LINE_START.test(u)) newline();
      }
      if (!line.length && blank) continue;
      line.push({ text: u, x, w, run });
      x += w;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

function wavy(ctx, x0, x1, y) {
  ctx.beginPath();
  for (let x = x0; x <= x1; x += 1) ctx.lineTo(x, y + Math.sin((x - x0) / 6 * Math.PI) * 1.6);
  ctx.stroke();
}

export async function renderShot({ paras, meta, withHl = true, label, Z = (s) => s, lang = 'both' }) {
  const cs = getComputedStyle(document.documentElement);
  const v = (n, d) => cs.getPropertyValue(n).trim() || d;
  const col = {
    bg: v('--card', '#FFFDF8'), fg: v('--fg', '#2F3343'), muted: v('--muted', '#67645F'), accent: v('--accent', '#8A6431'), line: v('--line', '#E4DCCC'),
    chrome: v('--chrome', '#2F3343'), chromeFg: v('--chrome-fg', '#F7F1E4'), chromeAccent: v('--chrome-accent', '#D9A466'),
  };
  const ui = v('--ui', 'system-ui, sans-serif'), serifZh = v('--serif-zh', 'serif'), serif = v('--serif', 'serif');
  const en = lang === 'en';
  const mctx = document.createElement('canvas').getContext('2d');
  const maxW = W - PAD * 2;
  const ops = []; // [y, draw(ctx)]
  let y = 0;

  // ---- 頁首 ----
  const head = [];
  const hRun = (text, font, color, size) => ({ text: Z(text), font, color, size, hl: null });
  const add = (run, lh, gap = 0) => { const ls = layout(mctx, [run], maxW); head.push({ ls, lh, gap }); };
  add(hRun('中英晨興聖言 TODAY', `600 12px ${ui}`, col.chromeAccent, 12), 18);
  if (meta?.title) add(hRun(meta.title, `700 22px ${serifZh}`, col.chromeFg, 22), 32, 4);
  if (meta?.sub && !en) add(hRun(meta.sub, `600 15px ${serifZh}`, '#E6DECD', 15), 24, 2);
  if (meta?.en && lang !== 'zh') add(hRun(meta.en, `italic 14px ${serif}`, '#CFC7B6', 14), 21, 2);
  let hh = 20;
  for (const b of head) hh += b.gap + b.ls.length * b.lh;
  hh += 18;
  {
    const top = y;
    ops.push((ctx) => { ctx.fillStyle = col.chrome; ctx.fillRect(0, top, W, hh); ctx.fillStyle = col.chromeAccent; ctx.fillRect(0, top + hh - 3, W, 3); });
    let yy = top + 20;
    for (const b of head) { yy += b.gap; for (const l of b.ls) { const ly = yy; ops.push((ctx) => drawLine(ctx, l, PAD, ly, b.lh)); yy += b.lh; } }
    y += hh + 22;
  }

  // ---- 內容：依區塊小標分組 ----
  let lastLab = null;
  for (const p of paras) {
    const lab = label?.(p) || '';
    if (lab !== lastLab) {
      if (lastLab !== null) { const ly = y + 4; ops.push((ctx) => { ctx.fillStyle = col.line; ctx.fillRect(PAD, ly, maxW, 1); }); y += 16; }
      const ls = layout(mctx, [{ text: lab, font: `600 12.5px ${ui}`, color: col.accent, size: 12.5, hl: null }], maxW);
      for (const l of ls) { const ly = y; ops.push((ctx) => drawLine(ctx, l, PAD, ly, 20)); y += 20; }
      y += 4;
      lastLab = lab;
    }
    const st = getComputedStyle(p);
    const size = parseFloat(st.fontSize) || 18;
    const lh = st.lineHeight === 'normal' ? size * 1.75 : Math.max(parseFloat(st.lineHeight), size * 1.5);
    for (const l of layout(mctx, runsOf(p, withHl), maxW)) { const ly = y; ops.push((ctx) => drawLine(ctx, l, PAD, ly, lh)); y += lh; }
    y += Math.round(size * 0.6);
  }

  // ---- 頁尾：出處 ----
  y += 8;
  { const ly = y; ops.push((ctx) => { ctx.fillStyle = col.line; ctx.fillRect(PAD, ly, maxW, 1); }); }
  y += 12;
  const src = [meta?.src, en ? meta?.en : meta?.sub, meta?.title].filter(Boolean).join('｜');
  for (const l of layout(mctx, [{ text: Z(`${en ? 'Source: ' : '出處：'}${src}`), font: `12.5px ${ui}`, color: col.muted, size: 12.5, hl: null }], maxW)) { const ly = y; ops.push((ctx) => drawLine(ctx, l, PAD, ly, 20)); y += 20; }
  for (const l of layout(mctx, [{ text: Z(en ? 'Morning Revival TODAY · for personal pursuit only' : '中英晨興聖言 TODAY・僅供個人追求'), font: `12px ${ui}`, color: col.muted, size: 12, hl: null }], maxW)) { const ly = y; ops.push((ctx) => drawLine(ctx, l, PAD, ly, 20)); y += 20; }
  y += PAD - 4;

  const H = Math.ceil(y);
  const S = Math.max(1, Math.min(3, Math.floor(Math.sqrt(MAX_PIXELS / (W * H)) * 2) / 2));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * S); canvas.height = Math.round(H * S);
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.fillStyle = col.bg; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'middle';
  for (const op of ops) op(ctx);
  const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png'));
  // 檔名用英數（部分瀏覽器下載中文檔名會變成 download）
  const t = new Date(), z = (n) => String(n).padStart(2, '0');
  const name = `morning-revival-${t.getFullYear()}${z(t.getMonth() + 1)}${z(t.getDate())}-${z(t.getHours())}${z(t.getMinutes())}${z(t.getSeconds())}.png`;
  return { canvas, blob, name, width: canvas.width, height: canvas.height };
}

function drawLine(ctx, items, x0, top, lh) {
  const mid = top + lh / 2;
  // 先畫重點底色／線（同一筆連續的字合成一段，不會有接縫）
  for (let i = 0; i < items.length;) {
    const h = items[i].run.hl;
    let j = i + 1;
    while (j < items.length && h && items[j].run.hl?.key === h.key) j++;
    if (h) {
      let a = x0 + items[i].x, b = x0 + items[j - 1].x + items[j - 1].w;
      const last = items[j - 1].text;
      if (/\s$/.test(last)) { ctx.font = items[j - 1].run.font; b -= ctx.measureText(last.match(/\s+$/)[0]).width; }
      const size = items[i].run.size;
      if (h.t === 'marker' || h.t === 'half') {
        ctx.fillStyle = `rgba(${h.rgb.split(' ').join(',')},${h.a})`;
        if (h.t === 'marker') ctx.fillRect(a - 1, mid - size * 0.66, b - a + 2, size * 1.32);
        else ctx.fillRect(a - 1, mid + size * 0.04, b - a + 2, size * 0.56);
      } else {
        ctx.strokeStyle = `rgba(${h.rgb.split(' ').join(',')},.9)`;
        ctx.lineWidth = h.t === 'under' ? 2.4 : 1.6;
        if (h.t === 'under') { ctx.beginPath(); ctx.moveTo(a, mid + size * 0.68); ctx.lineTo(b, mid + size * 0.68); ctx.stroke(); }
        else wavy(ctx, a, b, mid + size * 0.7);
      }
    }
    i = j;
  }
  for (const it of items) {
    ctx.font = it.run.font;
    ctx.fillStyle = it.run.color;
    ctx.fillText(it.text, x0 + it.x, mid);
  }
}

/** 存到相簿：能分享檔案就叫出分享（iPhone「儲存影像」），否則下載。回傳 'shared'／'downloaded'／null（取消） */
export async function shareImage(file, downloadOnly = false) {
  if (!downloadOnly && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return null; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
