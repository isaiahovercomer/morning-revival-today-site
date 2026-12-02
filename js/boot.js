// 首屏前套用版面配色（localStorage mrt.theme）與 <html lang>，免得先閃預設色或錯誤語系。
// CSP 不允許 inline script，所以獨立成檔、在 <head> 同步載入；其餘邏輯在 app.js。
// 預設暖白、不跟系統深色（與原文對照聖經相同）；舊的 'system' 或無效值一律當暖白。
(function () {
  var t = 'warm';
  try { t = localStorage.getItem('mrt.theme') || t; } catch (e) {}
  if (!/^(warm|light|eye|dark)$/.test(t)) t = 'warm';
  document.documentElement.setAttribute('data-theme', t);

  var l = '';
  var sc = 'tw';
  try {
    l = localStorage.getItem('mrt.lang') || localStorage.getItem('mrv.lang') || '';
    sc = localStorage.getItem('mrt.script') || 'tw';
  } catch (e) {}
  if (!/^(zh|en|both)$/.test(l)) {
    var nav = typeof navigator !== 'undefined' ? navigator : null;
    var list = nav && Array.isArray(nav.languages) && nav.languages.length
      ? nav.languages
      : (nav && nav.language ? [nav.language] : []);
    var first = '';
    for (var i = 0; i < list.length; i++) {
      if (typeof list[i] === 'string' && list[i].trim()) { first = list[i].trim().toLowerCase(); break; }
    }
    l = (first === 'zh' || first.indexOf('zh-') === 0 || first.indexOf('zh_') === 0) ? 'both' : 'en';
  }
  var hl = l === 'en' ? 'en' : (sc === 'cn' ? 'zh-Hans' : 'zh-Hant');
  document.documentElement.setAttribute('lang', hl);
})();
