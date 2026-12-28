/* 图片、提示、确认框 */
import { $, $$, html, put, raw } from '/js/lib/dom.js';

/* ---------- 图片兜底：全站任何 img 加载失败都换成占位图 ---------- */
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName !== 'IMG' || t.dataset.failed) return;
  t.dataset.failed = '1';
  t.src = '/img/placeholder.svg';
}, true);
/** 列表用小图，弹层看原图 */
export const small = (u) => (u && u.startsWith('/uploads/') ? '/uploads/s/' + u.slice(9) : u);
export const pic = (src, alt = '', lazy = true) =>
  html`<img src="${small(src) || '/img/placeholder.svg'}" alt="${alt}" ${raw(lazy ? 'loading="lazy"' : '')} decoding="async" draggable="false">`;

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
export async function copy(text, done = '已复制') {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    t.style.cssText = 'position:fixed;opacity:0';
    ($$('dialog[open]').at(-1) || document.body).append(t);
    t.select(); t.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) return toast('复制失败，请长按复制', true);
  }
  toast(done);
}
/** 返回 true / false */
export function ask({ title, body = '', ok = '确定', cancel = '返回', danger = false }) {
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
