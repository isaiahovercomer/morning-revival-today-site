// 介面語言偵測與 <html lang> 對應（純函式，unit test 與 app.js 共用）
// 規則：優先檢查 navigator.languages（空則退回 navigator.language）；
// 列表中第一個非空語言為 zh-*（含 zh-TW、zh-HK、zh-CN、zh、zh-Hant、zh-Hans）→ 繁體中文介面（預設中英對照 both）；
// 其餘（en-US、ja-JP、ko、fr 等）一律英文介面（en）。

/** 依系統語言決定預設顯示語言：zh-* → 'both'（中文介面＋中英對照），其餘 → 'en' */
export function detectDefaultLang(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const raw = Array.isArray(nav?.languages) && nav.languages.length
    ? nav.languages
    : (nav?.language ? [nav.language] : []);
  const first = raw.find((x) => typeof x === 'string' && x.trim())?.trim().toLowerCase() || '';
  return (first === 'zh' || first.startsWith('zh-') || first.startsWith('zh_')) ? 'both' : 'en';
}

/** 對應的 <html lang> 屬性值：en → 'en'，中文依繁簡為 'zh-Hant' 或 'zh-Hans' */
export function htmlLang(lang, script = 'tw') {
  if (lang === 'en') return 'en';
  return script === 'cn' ? 'zh-Hans' : 'zh-Hant';
}
