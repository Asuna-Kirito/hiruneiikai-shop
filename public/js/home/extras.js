/* 后台「编辑主页」拖进来的组件，盖在那一页最上面。加新类型：这里加样子，src/domain/settings.js 的 EXTRA 加校验，private/js/widgets.js 加到工具栏 */
import { $$, html, cost, icon, raw } from '/js/lib/dom.js';
import { far } from '/js/lib/far.js';
import { atDay, eventDays } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';
import { rich } from '/js/lib/fmt.js';
import { spot } from '/js/lib/place.js';
import { small } from '/js/lib/ui.js';

const go = (url) => raw(url.startsWith('/') ? '' : 'target="_blank" rel="noopener noreferrer"');
const SHAPE = {
  text: (x) => (x.look === 'rib' ? ['p', 'rib', tx(x.text)] : ['p', 'x-text ' + x.look, x.look === 'badge' ? tx(x.text) : rich(tx(x.text))]),
  image: (x) => ['div', 'x-img ' + x.look, html`<img src="${far(x.image)}" alt="${tx(x.text)}" decoding="async" draggable="false">${x.look === 'photo' && x.text && html`<span>${tx(x.text)}</span>`}`],
  button: (x) => ['a', 'btn ' + (x.look === 'dark' ? 'dark' : x.look === 'soft' ? 'soft' : ''), html`${tx(x.text)}`, raw(`href="${x.url}" ${go(x.url)}`)],
  icon: (x) => ['span', 'x-icon', icon(x.icon)],
  line: () => ['span', 'x-line', ''],
  shape: (x) => ['span', 'x-shape ' + x.look, ''],
  count: (x) => ['div', 'x-count', html`<b>${tx(x.text)}</b><span data-to="${x.to}" data-done="${tx(x.done)}">${['天', '小时', '分', '秒'].map((u) => html`<i><s>0</s>${t(u)}</i>`)}</span>`],
  qr: (x) => ['div', 'x-qr', html`<canvas data-qr="${x.url}" width="480" height="480" role="img" aria-label="${tx(x.text) || 'QR'}"></canvas>${x.text && html`<span>${tx(x.text)}</span>`}`],
  goods(x, d) { const p = d.products.find((o) => o.id === x.pid); if (!p) return null; const l = p.skus.map((s) => s.price), lo = Math.min(...l); return ['a', 'x-goods', html`${p.images[0] && html`<img src="${small(p.images[0])}" alt="" decoding="async" draggable="false">`}<b>${tx(p.name)}</b><span class="num">${cost(lo)}${Math.max(...l) > lo && html`<small>${t('起')}</small>`}</span>`, raw(`href="/shop#/p/${p.id}"`)]; },
  event(x, d) { const e = d.events.find((o) => o.startsOn && o.accepting !== false); return e ? ['a', 'x-event', html`<small>${t('下一场')}</small><b>${tx(e.name)}</b><span class="num">${eventDays(e)}</span><em>${[tx(e.city), atDay(e, 'place'), atDay(e, 'booth') && `${t('摊位')} ${atDay(e, 'booth')}`].filter(Boolean).join('　')}</em>`, raw(`href="/shop?e=${e.id}#/"`)] : null; },
};
/** 某一页上的全部组件。商品下架了、没有下一场了，那个组件就不出现 */
export function extras(site, id, data) {
  const l = (site.extras || []).filter((x) => x.at === id).map((x) => { const s = SHAPE[x.type]?.(x, data); return s && html`<${raw(s[0])} class="x ${s[1]}" data-c="${x.color}" ${spot(site.place, `${id}.${x.id}`)} ${s[3] || ''}>${s[2]}</${raw(s[0])}>`; }).filter(Boolean);
  return l.length ? String(html`<div class="xs">${l}</div>`) : '';
}
/** 倒计时填数、二维码画上。每秒一次，也在重画之后马上来一次 */
export function fill(root = document) {
  for (const el of $$('.x-count [data-to]', root)) {
    const left = Math.floor((Date.parse(el.dataset.to + ':00+08:00') - Date.now()) / 1000), box = el.parentElement; if (!(left > 0)) { if (!box.dataset.over) { box.dataset.over = '1'; el.textContent = el.dataset.done; } continue; }
    [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60].forEach((n, i) => { const s = el.children[i]?.firstElementChild; if (s && s.textContent !== String(n)) s.textContent = n; });
  }
  for (const c of $$('canvas[data-qr]', root)) if (c.dataset.drawn !== c.dataset.qr) { c.dataset.drawn = c.dataset.qr; const u = new URL(c.dataset.qr, location.origin).href; import('/js/lib/qr.js').then((m) => m.paintQr(c.getContext('2d'), u, 0, 0, 480)).catch(() => { c.dataset.drawn = ''; }); }
}
setInterval(() => { if (!document.hidden) fill(); }, 1000);
