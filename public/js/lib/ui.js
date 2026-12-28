/* 图片、提示、确认框 */
import { $, $$, html, put, raw } from '/js/lib/dom.js';
import { t } from '/js/lib/i18n.js';

/* ---------- 图片兜底：全站任何 img 加载失败都换成占位图 ---------- */
document.addEventListener('error', (e) => {
  const el = e.target;
  if (el.tagName !== 'IMG' || el.dataset.failed) return;
  el.dataset.failed = '1';
  el.src = '/img/placeholder.svg';
}, true);
/** 列表用小图，弹层看原图 */
export const small = (u) => (u && u.startsWith('/uploads/') ? '/uploads/s/' + u.slice(9) : u);
export const pic = (src, alt = '', lazy = true) =>
  html`<img src="${small(src) || '/img/placeholder.svg'}" alt="${alt}" ${raw(lazy ? 'loading="lazy"' : '')} decoding="async" draggable="false">`;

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
