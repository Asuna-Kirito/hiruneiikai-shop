/* 关注：点了才出二维码。淘宝、拼多多可扫可点；QQ 群答对问题才给群号 */
import { $, html, icon, put } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { busy, copy, toast } from '/js/lib/ui.js';
import { conf, popup } from '/js/lib/site.js';
import { t, tx } from '/js/lib/i18n.js';
import { leave } from '/js/lib/leave.js';
import { confetti } from '/js/lib/motion.js';

export const FOLLOW = { taobao: ['淘宝', '淘'], pdd: ['拼多多', '拼'], qq: ['QQ 群', 'Q'] };
/** 传了二维码图就用图，没传就按链接现画一个 */
const qr = async ({ qr: src, url }, name) => {
  if (src) return html`<img class="qr-img" src="${src}" alt="${name}">`;
  if (!url) return '';
  const { artQr } = await import('/js/lib/qr.js'), c = await artQr(url, 640); // 点开才下载
  return html`<img class="qr-img" src="${c.toDataURL()}" alt="${name}">`;
};
const drawQr = (d, f, name) => qr(f, name).then((h) => { if (d.isConnected) put($('.qr-box', d), h); }, () => $('.qr-box', d)?.remove()); // 画不出来也不挡下面的按钮
/** 数字滚轮：手指滑、鼠标滚或拖、方向键、点上下的数字都行。返回一个函数，调用它得到选中的数 */
function spin(el, start) {
  const H = el.firstElementChild.offsetHeight || 44, max = el.children.length; let now = 0, down = null, turn = 0;
  const read = () => Math.max(1, Math.min(max, Math.round(el.scrollTop / H) + 1)), to = (v, smooth = true) => el.scrollTo({ top: (Math.max(1, Math.min(max, v)) - 1) * H, behavior: smooth ? 'smooth' : 'instant' });
  const mark = () => { const v = read(); if (v === now) return; el.children[now - 1]?.classList.remove('on'); el.children[v - 1].classList.add('on'); now = v; el.setAttribute('aria-valuenow', v); };
  el.addEventListener('scroll', mark, { passive: true });
  el.addEventListener('wheel', (e) => { e.preventDefault(); turn += e.deltaY * (e.deltaMode === 1 ? 33 : 1); if (Math.abs(turn) >= 40) { to(read() + Math.sign(turn)); turn = 0; } }, { passive: false });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); return el.closest('form').requestSubmit(); } const d = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5, Home: -99, End: 99 }[e.key]; if (d) { e.preventDefault(); to(now + d, false); mark(); } else if (/^\d$/.test(e.key)) { const v = Number(String(now) + e.key); to(v <= max && now < 10 && down === 'typed' ? v : Number(e.key) || 1, false); mark(); down = 'typed'; setTimeout(() => { if (down === 'typed') down = null; }, 900); } });
  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { down = { y: e.clientY, top: el.scrollTop, moved: false }; el.setPointerCapture(e.pointerId); el.classList.add('held'); } });
  el.addEventListener('pointermove', (e) => { if (down?.top === undefined) return; if (Math.abs(e.clientY - down.y) > 4) down.moved = true; el.scrollTop = down.top + down.y - e.clientY; });
  const up = (e) => { if (down?.top === undefined) return; const { moved } = down; down = null; el.classList.remove('held'); if (moved) to(read()); else { const r = el.getBoundingClientRect(); to(now + Math.round((e.clientY - r.top - r.height / 2) / H)); } };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('click', (e) => { if (e.pointerType === 'touch' && e.target.matches('b')) to([...el.children].indexOf(e.target) + 1); });
  to(start, false); mark(); return () => { mark(); return now; };
}
let group = null; // 答对过一次，这次访问就不再问
export function openFollow(kind) {
  if (kind === 'qq') return openQq();
  const f = conf.follow[kind], name = t(FOLLOW[kind][0]);
  if (!f?.url && !f?.qr) return toast(t('{name}还没开，过几天再来', { name }));
  const d = popup('fo ' + kind, html`<h2>${name}</h2><div class="qr-box"></div><p class="mute">${f.url ? t('扫码，或直接打开') : t('扫码关注')}</p>${f.url && html`<button class="btn" data-leave="${f.url}" data-name="${name}" data-kind="${kind}">${t('打开{name}', { name })}${icon('out')}</button>`}`);
  drawQr(d, f, name);
}
function openQq() {
  const q = conf.follow.qq;
  if (!q.on) return toast(t('群还没建好，过几天再来'));
  const d = popup('fo qq', html`<h2>${t('QQ 群')}</h2><div id="qq"></div>`), box = $('#qq', d);
  const show = (first) => {
    put(box, html`${(group.qr || group.url) && html`<div class="qr-box"></div>`}${group.no && html`<button class="group" data-copy="${group.no}" aria-label="${t('复制群号')} ${group.no}"><b class="num">${group.no}</b>${icon('copy')}</button>`}${group.url && html`<button class="btn" data-leave="${group.url}" data-name="QQ" data-kind="qq">${t('加群')}${icon('out')}</button>`}`);
    if (group.qr || group.url) drawQr(d, group, t('QQ 群'));
    if (first) { const r = box.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + 60, 50); }
  };
  const ask = async (answer) => { group = await api('POST', '/api/follow/qq', { answer }); show(true); };
  if (group) return show();
  if (!q.question) { ask('').catch((e) => put(box, html`<p>${e.message}</p>`)); return; }
  const day = q.kind === 'date', reel = (n, max, text) => html`<div class="reel"><div role="spinbutton" tabindex="0" data-n="${n}" aria-label="${text}" aria-valuemin="1" aria-valuemax="${max}">${Array.from({ length: max }, (_, i) => html`<b class="num">${i + 1}</b>`)}</div><span>${text}</span></div>`;
  put(box, html`<form novalidate><p class="quiz">${tx(q.question)}</p>${day ? html`<div class="md">${reel('m', 12, t('月'))}${reel('d', 31, t('日'))}</div>` : html`<input name="a" required maxlength="40" autocomplete="off" aria-label="${t('答案')}" placeholder="${t('答案')}">`}<p class="err" role="alert"></p><button class="btn">${t('看群号')}</button></form>`);
  const f = $('form', box), main = f.a || $('[data-n=m]', f), m = day && spin($('[data-n=m]', f), 6), d2 = day && spin($('[data-n=d]', f), 15);
  main.focus({ preventScroll: true });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const no = (text) => { $('.err', f).textContent = text; };
    if (!day && !f.a.value.trim()) return no(t('先填答案'));
    busy($('.btn', f), () => ask(day ? `${m()}-${d2()}` : f.a.value).catch((x) => { no(x.message); main.select?.(); f.classList.remove('no'); void f.offsetWidth; f.classList.add('no'); }));
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-follow],[data-leave],[data-copy]');
  if (!b) return;
  if (b.dataset.follow) openFollow(b.dataset.follow);
  if (b.dataset.copy) copy(b.dataset.copy);
  if (b.dataset.leave) leave(b.dataset.leave, b.dataset.name, b.dataset.kind);
});
