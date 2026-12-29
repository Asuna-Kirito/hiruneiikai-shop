/* 右键菜单、输入框小窗 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { popup } from '/admin/js/core.js';

let off = null;
/** items: [{ icon, text, run, danger, off }]，null 是分隔线。x、y 是屏幕坐标，放不下就往回收 */
export function menu(x, y, items) {
  off?.();
  const list = items.filter((i, n, l) => i !== false && !(i === null && (n === 0 || l[n - 1] === null))), back = document.activeElement, m = Object.assign(document.createElement('div'), { className: 'ctx' });
  m.setAttribute('role', 'menu');
  put(m, list.map((i, n) => (i ? html`<button role="menuitem" data-n="${n}" class="${i.danger ? 'bad' : ''}" ${raw(i.off ? 'disabled' : '')}>${icon(i.icon)}<span>${i.text}</span>${i.key && html`<kbd>${i.key}</kbd>`}</button>` : html`<hr>`)));
  ($$('dialog[open]').at(-1) || document.body).append(m); // 有对话框开着时，外面的元素点不到
  if (m.showPopover) { m.popover = 'manual'; m.showPopover(); }
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px'; m.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
  const btns = $$('button:not(:disabled)', m);
  const close = (focus = false) => { if (off !== close) return; off = null; m.remove(); for (const [ev, fn, o] of ls) removeEventListener(ev, fn, o); if (focus && back?.isConnected) back.focus({ preventScroll: true }); };
  const out = (e) => { if (!m.contains(e.target)) close(); };
  const key = (e) => {
    const i = btns.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); btns[(i + d + btns.length) % btns.length]?.focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(true); } else return;
    e.stopPropagation();
  };
  const ls = [['pointerdown', out, true], ['keydown', key, true], ['wheel', out, { capture: true, passive: true }], ['resize', () => close(), false], ['blur', () => close(), false], ['popstate', () => close(), false], ['hashchange', () => close(), false]];
  off = close; for (const [ev, fn, o] of ls) addEventListener(ev, fn, o);
  m.addEventListener('contextmenu', (e) => e.preventDefault());
  m.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const it = list[b.dataset.n]; close(true); it.run(); });
  btns[0]?.focus({ preventScroll: true });
}
/** 问一个名字。save 抛错时留在原处，说明哪里不对。返回填的内容，取消返回 null */
export function askName({ title, value = '', max = 30, ok = '确定', label = '名字', save = async () => {} }) {
  return new Promise((done) => {
    const d = popup('doc ask-name', html`<h2>${title}</h2><form><input name="v" maxlength="${max}" required aria-label="${label}" autocomplete="off" value="${value}"><p class="err" role="alert"></p><button class="btn">${ok}</button></form>`), f = $('form', d); let out = null, busy = false;
    f.v.focus(); f.v.setSelectionRange(0, value.replace(/\.\w{2,5}$/, '').length);
    f.onsubmit = async (e) => {
      e.preventDefault(); const v = f.v.value.trim(); if (!v || busy) return;
      busy = true; $('.err', f).textContent = '';
      try { await save(v); out = v; d.close(); } catch (x) { $('.err', f).textContent = x.message; f.v.focus(); } finally { busy = false; }
    };
    d.addEventListener('close', () => done(out));
  });
}
