/* 弹层与路由：列表常驻，其余都是盖在上面的弹层，关掉后列表的位置和筛选都还在 */
import { $, html, icon, put } from '/js/lib/dom.js';
import { calm, OUT } from '/js/lib/motion.js';
import { t as say } from '/js/lib/i18n.js';

const sheet = $('#sheet'), body = $('#sbody'), foot = $('#sfoot'), head = $('#stop');
export const sheetEl = sheet;
const pages = {}, hooks = [];
/** kind: mid 居中 / side 右侧 / slip 票据；手机上都从底部升起 */
export const page = (name, kind, draw) => { pages[name] = { kind, draw }; };
export const onRoute = (fn) => hooks.push(fn);
export const lock = { busy: false }; // 提交途中不许关
let onPath = () => {};
export const onPathLink = (fn) => { onPath = fn; };

export const route = () => { const [, a = '', b = ''] = location.hash.replace(/^#/, '').split('/'); let id = b; try { id = decodeURIComponent(b); } catch {} return { a, b: id }; };
export const fill = (h, f = '') => { put(body, h); put(foot, f); };
export const title = (t, extra = '') => put(head, html`<h2>${t}</h2>${extra}<button class="ico" data-act="close" aria-label="${say('关闭')}">${icon('x')}</button>`);
export const empty = (t, act = '') => html`<div class="empty"><img src="/img/halo.svg" alt=""><p>${t}</p>${act}</div>`;
export const isAt = (a, b) => sheet.dataset.at === `${a}/${b}`;

let pushed = false; // 弹层是从本页列表打开的，关闭时可以直接后退
export function go(hash) {
  if (hash === location.hash) return show();
  if (hash === '#/') return close();
  if (route().a) location.replace(hash); // 弹层之间互相替换，返回键永远回到列表
  else { pushed = true; location.hash = hash; }
}
export function close() {
  if (!route().a) return;
  if (pushed) { pushed = false; history.back(); } else location.replace('#/');
}
addEventListener('hashchange', () => { if (!route().a) pushed = false; show(true); });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== location.origin || !a.pathname.startsWith('/shop') || a.search || !a.hash.startsWith('#/')) return;
  if (a.hash === '#/' && a.pathname !== location.pathname) { e.preventDefault(); return onPath(a.pathname); } // 换到现场或网购
  e.preventDefault();
  go(a.hash);
});

export function show(fresh = false) {
  const { a, b } = route();
  hooks.forEach((fn) => fn(a, b, fresh));
  const p = pages[a];
  if (!p) return hide();
  const at = `${a}/${b}`, same = sheet.dataset.at === at, was = sheet.open && !same;
  if (same && !fresh && p.kind === 'slip' && sheet.dataset.printing) return; // 正在出票，别打断
  const top = same ? body.scrollTop : 0;
  delete sheet.dataset.printing;
  sheet.dataset.at = at; sheet.dataset.kind = p.kind; sheet.dataset.page = a;
  p.draw(b, fresh || !same);
  body.scrollTop = top;
  if (was && !calm) body.animate([{ opacity: 0, transform: 'translateX(28px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: OUT });
  if (sheet.open) return;
  sheet.showModal();
  sheet.focus({ preventScroll: true });
  document.documentElement.style.overflow = 'hidden';
  const wide = innerWidth >= 760;
  if (!calm) sheet.animate([wide && p.kind !== 'side' ? { transform: 'translateY(26px) scale(.96)', opacity: 0 } : { transform: wide ? 'translateX(100%)' : 'translateY(100%)' }, { transform: 'none', opacity: 1 }], { duration: 380, easing: OUT });
}
async function hide() {
  if (!sheet.open || sheet.dataset.at === '') return;
  sheet.dataset.at = ''; delete sheet.dataset.printing;
  const wide = innerWidth >= 760, side = sheet.dataset.kind === 'side', from = getComputedStyle(sheet).transform;
  const out = calm ? null : sheet.animate([{ transform: from }, wide && !side ? { transform: 'scale(.97)', opacity: 0 } : { transform: wide ? 'translateX(100%)' : 'translateY(100%)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' }); // 停在最后一帧，等真的关掉再撤：不然会先弹回原位闪一下
  await out?.finished.catch(() => {});
  if (sheet.dataset.at !== '') return out?.cancel(); // 关闭途中又打开了别的
  sheet.close(); sheet.style.transform = ''; out?.cancel();
  document.documentElement.style.overflow = '';
}
sheet.tabIndex = -1;
sheet.addEventListener('cancel', (e) => { if (e.target === sheet) { e.preventDefault(); if (!lock.busy) close(); } });
// 连按两次 Esc 时浏览器会强行关闭，这里补上收尾，不然页面会锁着不能滚
sheet.addEventListener('close', () => { document.documentElement.style.overflow = ''; if (sheet.dataset.at) { sheet.dataset.at = ''; close(); } });
sheet.addEventListener('click', (e) => { // 点背后遮罩关闭
  if (e.target !== sheet || lock.busy) return;
  const r = sheet.getBoundingClientRect();
  if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) close();
});
/** 手机上按住顶部往下拉可以关闭 */
export function pullDown(el, target, done) {
  el.addEventListener('pointerdown', (e) => {
    if (innerWidth >= 760 || e.target.closest('button,a,input') || lock.busy) return;
    const y0 = e.clientY, t0 = e.timeStamp;
    let y = 0;
    el.setPointerCapture(e.pointerId);
    const move = (m) => { y = Math.max(0, m.clientY - y0); target.style.transform = `translateY(${y}px)`; };
    const end = (u) => {
      el.removeEventListener('pointermove', move);
      if (y > 120 || y / (u.timeStamp - t0) > .6) return done();
      target.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 250, easing: OUT });
      target.style.transform = '';
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end, { once: true }); el.addEventListener('pointercancel', end, { once: true });
  });
}
for (const el of [$('#grab'), head]) pullDown(el, sheet, close);
