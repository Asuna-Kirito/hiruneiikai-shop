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
  const { qrcode } = await import('/vendor/qrcode.js'); // 点开才下载
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`;
  return html`<svg class="qr-img" viewBox="0 0 ${n + 6} ${n + 6}" role="img" aria-label="${name}"><path fill="#27336f" d="${d}"/></svg>`;
};
const drawQr = (d, f, name) => qr(f, name).then((h) => { if (d.isConnected) put($('.qr-box', d), h); }, () => $('.qr-box', d)?.remove()); // 画不出来也不挡下面的按钮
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
  const day = q.kind === 'date', num = (n, max, text) => html`<label><input name="${n}" required inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" aria-label="${text}" data-max="${max}"><span>${text}</span></label>`;
  put(box, html`<form novalidate><p class="quiz">${tx(q.question)}</p>${day ? html`<div class="md">${num('m', 12, t('月'))}${num('d', 31, t('日'))}</div>` : html`<input name="a" required maxlength="40" autocomplete="off" aria-label="${t('答案')}" placeholder="${t('答案')}">`}<p class="err" role="alert"></p><button class="btn">${t('看群号')}</button></form>`);
  const f = $('form', box), main = f.a || f.m;
  main.focus();
  if (day) for (const i of [f.m, f.d]) i.addEventListener('input', () => { i.value = i.value.normalize('NFKC').replace(/\D/g, ''); if (i === f.m && (i.value.length === 2 || Number(i.value) > 1)) f.d.focus(); });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const no = (text) => { $('.err', f).textContent = text; };
    if (day && [f.m, f.d].some((i) => !(Number(i.value) >= 1 && Number(i.value) <= Number(i.dataset.max)))) return no(t('月和日都要填数字'));
    if (!day && !f.a.value.trim()) return no(t('先填答案'));
    busy($('.btn', f), () => ask(day ? `${Number(f.m.value)}-${Number(f.d.value)}` : f.a.value).catch((x) => { no(x.message); main.select(); f.classList.remove('no'); void f.offsetWidth; f.classList.add('no'); }));
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-follow],[data-leave],[data-copy]');
  if (!b) return;
  if (b.dataset.follow) openFollow(b.dataset.follow);
  if (b.dataset.copy) copy(b.dataset.copy);
  if (b.dataset.leave) leave(b.dataset.leave, b.dataset.name, b.dataset.kind);
});
