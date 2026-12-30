/* 图片、提示、确认框 */
import { $, $$, html, put, raw } from '/js/lib/dom.js';
import { t } from '/js/lib/i18n.js';
import { far, near } from '/js/lib/far.js';
import { level } from '/js/lib/net.js';

/* ---------- 图片兜底：全站任何 img 加载失败都换成占位图 ---------- */
document.addEventListener('error', (e) => {
  const el = e.target;
  if (el.tagName !== 'IMG' || el.dataset.failed) return;
  if (near(el.src) !== el.src) { el.src = near(el.src); return; } // 图片域名连不上，回本站取一次
  el.dataset.failed = '1';
  el.src = '/img/placeholder.svg';
}, true);
/** 三档：xs 240 像素（约 8KB，网慢时的列表）、s 480 像素（列表、详情）、原图 1280 像素（点开放大才下载） */
const tier = (size) => (u) => (u && u.startsWith('/uploads/') ? far(`/uploads/${size}/` + u.slice(9)) : u);
/** 背景图的手机版，1600 像素 */
export const mid = tier('m');
export const small = tier('s'), tiny = tier('xs');
/** 这次访问里先用哪档就一直用哪档，免得同一张图下两遍 */
let slow = null;
export const thumb = (u) => ((slow ??= level() > 0) ? tiny(u) : small(u));
export const pic = (src, alt = '', lazy = true, first = false) =>
  html`<img src="${thumb(src) || '/img/placeholder.svg'}" alt="${alt}" ${raw(first ? 'fetchpriority="high"' : lazy ? 'loading="lazy"' : '')} decoding="async" draggable="false">`;

/** 详情里的图：先把列表里已经有的那张垫在底下，清楚的到了再盖上去，不会先空着 */
export const sharp = (src, alt = '', lazy = true) => html`<img src="${small(src) || '/img/placeholder.svg'}" alt="${alt}" ${raw(src && thumb(src) !== small(src) ? `style="background:url('${encodeURI(thumb(src))}') center/contain no-repeat"` : '')} ${raw(lazy ? 'loading="lazy"' : 'fetchpriority="high"')} decoding="async" draggable="false">`;

/* 作品图是花钱约的稿：不给右键、拖走、长按另存。二维码和取件单例外 */
for (const ev of ['contextmenu', 'dragstart']) document.addEventListener(ev, (e) => { if (e.target.closest?.('.lb:not(.can-save), .kv') || (e.target.tagName === 'IMG' && e.target.src.includes('/uploads/') && !e.target.closest('.qr-box, .panel, .lib, .can-save'))) e.preventDefault(); });

/* ---------- 提示 ---------- */
let toastTimer;
/** action: { label, run } 时带一个按钮，例如“撤销” */
export function toast(msg, err = false, action = null) {
  $('.toast')?.remove();
  const d = document.createElement('div');
  d.className = 'toast' + (err ? ' err' : '');
  d.setAttribute('role', err ? 'alert' : 'status');
  put(d, html`<span>${msg}</span>${action && html`<button>${action.label}</button>`}`);
  if (action) $('button', d).onclick = () => { d.remove(); action.run(); };
  // 有对话框打开时外部元素不可点，要放进最上面那个对话框；popover 保证不被裁切
  ($$('dialog[open]').at(-1) || document.body).append(d);
  if (d.showPopover) { d.popover = 'manual'; d.showPopover(); }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => d.remove(), err || action ? 4500 : 2000);
}
export async function copy(text, done = t('已复制')) {
  try { await navigator.clipboard.writeText(text); } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    area.style.cssText = 'position:fixed;opacity:0';
    ($$('dialog[open]').at(-1) || document.body).append(area);
    area.select(); area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) return toast(t('复制失败，请手动选中复制'), true);
  }
  toast(done);
}
/** 返回 true / false */
export function ask({ title, body = '', ok = t('确定'), cancel = t('返回'), danger = false }) {
  return new Promise((done) => {
    const d = document.createElement('dialog');
    d.className = 'ask';
    put(d, html`<h2>${title}</h2><div class="pre mute">${body}</div><form method="dialog">
      ${cancel && html`<button class="btn soft" value="no">${cancel}</button>`}<button class="btn ${danger ? 'warn' : ''}" value="ok">${ok}</button></form>`);
    document.body.append(d);
    const back = () => d.close('no'); // 按返回键等于选“返回”
    addEventListener('popstate', back);
    d.addEventListener('close', () => { removeEventListener('popstate', back); d.remove(); done(d.returnValue === 'ok'); });
    d.showModal();
  });
}
export async function busy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true; btn.classList.add('busy');
  try { return await fn(); } finally { btn.disabled = false; btn.classList.remove('busy'); }
}
/* 连点加减、按钮时，第二下常常落在旁边的空处，浏览器会就近选中一个词。装了“解除复制限制”插件的，样式管不住，在这里拦。
   能打字、特意放开给人复制的地方照旧 */
document.addEventListener('mousedown', (e) => { if (e.detail > 1 && !e.target.closest?.('input, textarea, select, [contenteditable=true], .sel, .pre')) e.preventDefault(); });
/* 弹窗只有按下、松开都在外面才算“点外面关掉”。从输入框里按住往外拖、在外面松手，浏览器也会报成点了弹窗，不能算：填到一半的会没了 */
const outside = (d, e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
let pressed = null;
document.addEventListener('pointerdown', (e) => { pressed = e.target.tagName === 'DIALOG' && outside(e.target, e) ? e.target : null; }, true);
document.addEventListener('click', (e) => { if (e.target.tagName === 'DIALOG' && e.detail && (pressed !== e.target || !outside(e.target, e))) e.stopImmediatePropagation(); }, true);
