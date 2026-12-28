/* 四种语言。界面文字用中文原文当键：t('加入购物车')；商品名、公告等内容用 tx()，译文来自后台「翻译」。
   译表由服务器随页面一起给，切换语言就是换个 cookie 再刷新 */
export const boot = JSON.parse(document.querySelector('#boot')?.textContent || '{}');
export const lang = boot.lang || 'zh-CN';
export const LANGS = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', en: 'English', ja: '日本語' };
let table = boot.tr || {};
/** 界面文字。{n} 这类占位会被换掉 */
export const t = (s, v) => { const x = boot.t?.[s] ?? s; return v ? x.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '') : x; };
/** 后台填的内容 */
export const tx = (s) => (s && table[s.trim()]) || s;
export const setTable = (x) => { table = x; };
/** 服务器的报错是中文，外语界面按错误码换成对应的说法 */
export const errorText = (e) => (lang === 'zh-CN' ? e.message : boot.t?.['#' + e.code] ?? boot.t?.['#OTHER'] ?? e.message);
export function setLang(l) {
  document.cookie = `lang=${l}; path=/; max-age=31536000; samesite=lax`;
  const u = new URL(location.href); u.searchParams.set('lang', l); // 带着参数走一趟：离线缓存看到它就会丢掉旧语言的页面
  location.replace(u);
}
if (new URLSearchParams(location.search).has('lang')) { // 用完就从网址里去掉，分享出去不带别人的语言
  const u = new URL(location.href); u.searchParams.delete('lang'); history.replaceState(history.state, '', u);
  if (Object.hasOwn(LANGS, lang)) document.cookie = `lang=${lang}; path=/; max-age=31536000; samesite=lax`;
}
