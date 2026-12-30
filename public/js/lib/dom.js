/* 模板、图标、格式化 */
import { lang, t } from '/js/lib/i18n.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* ---------- 安全的 HTML 模板：插值默认转义，raw() 才原样输出 ---------- */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
const out = (v) => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('')
  : v === null || v === undefined || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const html = (s, ...v) => new Raw(s.reduce((a, t, i) => a + out(v[i - 1]) + t));
export const put = (el, h) => { el.innerHTML = out(h); };

/* 原地更新：只改变了的文字和属性，元素本身不换。
   手指正按着的按钮要是被重画换掉，iPhone 上这一下点击就丢了，所以会自己刷新的地方都用它而不是 put。
   带 data-keep 的元素内容由别处维护，标识没变就整个跳过 */
const MARKS = ['id', 'href', 'data-act', 'data-id', 'data-pid', 'data-sku', 'data-no', 'data-g', 'data-u', 'data-keep'];
/* 有自己编号的：换了位置就把原来那个挪过去，不重新造一个。重造的话图片要重新解码，会空白一下，看起来就是闪 */
const KEYS = ['id', 'data-id', 'data-pid', 'data-sku', 'data-no', 'data-g', 'data-u'], keyed = (x) => x.nodeType === 1 && KEYS.some((k) => x.hasAttribute(k));
const alike = (a, b) => a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.tagName === b.tagName && MARKS.every((k) => a.getAttribute(k) === b.getAttribute(k))));
function sync(a, b) {
  const next = [...b.childNodes];
  next.forEach((n, i) => {
    let o = a.childNodes[i];
    if (!o) return a.append(n);
    if (!alike(o, n) && keyed(n)) {
      let m = o.nextSibling; while (m && !alike(m, n)) m = m.nextSibling;
      if (m) { a.insertBefore(m, o); o = m; } else if (keyed(o) && next.some((x, j) => j > i && alike(o, x))) return a.insertBefore(n, o); // 多出来一个：插进去，后面的不动
    }
    if (!alike(o, n)) return o.replaceWith(n); // 换成了别的东西：宁可这次点击作废，也不能点到另一件上
    if (n.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
    renew(o, n);
  });
  while (a.childNodes.length > next.length) a.lastChild.remove();
}
function renew(o, n) {
  if (n.hasAttribute('data-keep')) return;
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
  for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
  if (o.type === 'checkbox') o.checked = n.hasAttribute('checked'); // 人点过之后，光改属性不会变
  sync(o, n);
}
const parse = (h) => { const t = document.createElement('template'); t.innerHTML = out(h); return t.content; };
/** 更新 el 里面的内容 */
export const patch = (el, h) => sync(el, parse(h));
/** 更新 el 自己，h 是它的新样子 */
export const patchSelf = (el, h) => renew(el, parse(h).firstElementChild);

export const yuan = (c) => (lang === 'en' || lang === 'ja' ? 'CN¥' : '¥') + (c / 100).toFixed(2).replace(/\.00$/, ''); // 日元也用 ¥，外语界面写明是人民币
/** 单价用：0 元显示“无料” */
export const cost = (c) => (c ? yuan(c) : t('无料'));

const ICONS = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', bag: 'M5 8h14l1 12H4zM9 8V6a3 3 0 0 1 6 0v2',
  slip: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', x: 'M6 6l12 12M18 6 6 18', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', check: 'M5 12.5l4.5 4.5L19 7.5', gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 7 7 6 7 4.500S10 3 12 7c2-4 5-4 5-2.500S15 7 12 7',
  heart: 'M12 20C5 15 3 11.500 3 8.500A4.500 4.500 0 0 1 12 6.500a4.500 4.500 0 0 1 9 2C21 11.500 19 15 12 20z', chart: 'M4 20h16M7 17v-6M12 17V5M17 17v-9', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  spark: 'M12 3l2.200 6.800L21 12l-6.800 2.200L12 21l-2.200-6.800L3 12l6.800-2.200z', spark0: 'M12 3l2.200 6.800L21 12l-6.800 2.200L12 21l-2.200-6.800L3 12l6.800-2.200zM4 4l16 16',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', back: 'M9 6 4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3', folder: 'M3 6h6l2 2.500h10V19H3zM3 11h18', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5.500l3.500 2',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4', qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', drag: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', off: 'M4 4l16 16M10 5.200A10 10 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-3 3.600M6 7.500A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4-.8',
  pin: 'M12 21s-7-6.500-7-12a7 7 0 0 1 14 0c0 5.500-7 12-7 12zM12 6.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5', out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', mail: 'M3 6h18v12H3zM3 7l9 7 9-7', talk: 'M4 5h16v11H11l-4 4v-4H4z', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21c0-5 4-7 8-7s8 2 8 7', users: 'M9 5a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M2 20c0-4 3-6 7-6s7 2 7 6M16 5.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.500.800 4 2.500 4 5.500', cal: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', down: 'M6 9l6 6 6-6', more: 'M5 12h.01M12 12h.01M19 12h.01', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', key: 'M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8M11 12l9-9M16 7l3 3', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3.500 9h17M3.500 15h17M12 3c-3 3-3.500 6-3.500 9s.500 6 3.500 9c3-3 3.500-6 3.500-9S15 6 12 3', help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .900-1 1.700M12 16.500h.010',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', db: 'M4 6c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3', up: 'M12 19V6M6 12l6-6 6 6', box: 'M3 5h18v5H3zM5 10v10h14V10M10 14h4', news: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12.500h7M7 16h4', tool: 'M14.500 4.500a5 5 0 0 0-5 6.500L4 16.500 7.500 20l5.500-5.500a5 5 0 0 0 6.500-5L16.500 12 13 11l-1-3.500z', bell: 'M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4', mute: 'M4 4l16 16M8 7a6 6 0 0 0-2 4v5l-2 2h13M10 4.500A6 6 0 0 1 18 10v4M10 21h4', exit: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
};
export const icon = (n) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`);
/** 固定按北京时间显示，和订单号里的日期一致 */
export const when = (t) => new Date(t + 8 * 36e5).toISOString().slice(0, 16).replace('T', ' ');
