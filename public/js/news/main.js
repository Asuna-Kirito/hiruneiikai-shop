/* 全部公告：按年分组，点标题就地展开，一页 12 条。/news?id=xxxx 直接打开某一条 */
import { $, html, icon, patch, put, raw } from '/js/lib/dom.js';
import { api, sync } from '/js/lib/api.js';
import { live } from '/js/lib/live.js';
import { decorate } from '/js/lib/motion.js';
import { chrome, conf, refreshSite, takeSite } from '/js/lib/site.js';
import { shortDate } from '/js/lib/goods.js';
import { body, collect, detail, forget, label } from '/js/lib/news.js';
import { zoom } from '/js/lib/lightbox.js';
import { boot, t, tx } from '/js/lib/i18n.js';

const SIZE = 12, box = $('#news'), q = new URLSearchParams(location.search);
let events = boot.catalog?.events || [], tag = q.get('tag') || '', page = Math.max(1, Number(q.get('p')) || 1), open = q.get('id') || '';
const keep = () => { const u = new URL(location.href); for (const [k, v] of [['tag', tag], ['p', page > 1 ? page : ''], ['id', open]]) if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); history.replaceState(null, '', u); };
function draw(jump = false) {
  const all = collect(conf.site.blocks.find((b) => b.type === 'news'), events), tags = [...new Set(all.map((n) => n.tag).filter(Boolean))];
  if (tag && !tags.includes(tag)) tag = '';
  const hit = all.filter((n) => !tag || n.tag === tag), pages = Math.max(1, Math.ceil(hit.length / SIZE));
  if (jump && open) { const i = hit.findIndex((n) => n.id === open); if (i >= 0) page = Math.floor(i / SIZE) + 1; }
  page = Math.min(page, pages);
  let year = '';
  const row = (n) => { const y = n.pin ? t('置顶') : (n.date || '').slice(0, 4), head = y !== year && (year = y), on = n.id === open; return html`${head && html`<h2 class="yr">${head}</h2>`}<article class="${on ? 'on' : ''}" id="n-${n.id}"><button data-n="${n.id}" aria-expanded="${String(on)}">${label(n)}<b>${tx(n.text)}</b><time>${shortDate(n.date)}</time>${icon('down')}</button>${on && html`<div class="in">${detail(n)}</div>`}</article>`; };
  patch(box, html`<header><h1>${t('全部公告')}</h1>${tags.length > 1 && html`<div class="tags" role="group" aria-label="${t('分类')}">${['', ...tags].map((x) => html`<button data-tag="${x}" aria-pressed="${String(x === tag)}">${x ? tx(x) : t('全部')}</button>`)}</div>`}</header>
    <div class="all">${hit.length ? hit.slice((page - 1) * SIZE, page * SIZE).map(row) : html`<p class="empty">${t('还没有公告')}</p>`}</div>
    ${pages > 1 && html`<nav class="pager" aria-label="${t('页码')}"><button class="ico" data-p="${page - 1}" aria-label="${t('上一页')}" ${raw(page <= 1 ? 'disabled' : '')}>${icon('left')}</button>${Array.from({ length: pages }, (_, i) => html`<button class="num" data-p="${i + 1}" ${raw(i + 1 === page ? 'aria-current="page"' : '')}>${i + 1}</button>`)}<button class="ico" data-p="${page + 1}" aria-label="${t('下一页')}" ${raw(page >= pages ? 'disabled' : '')}>${icon('right')}</button></nav>`}`);
  const on = all.find((n) => n.id === open);
  if (on?.more) body(on).then(() => { const el = $(`#n-${on.id} .in`); if (el && open === on.id) put(el, detail(on)); }, (x) => { const el = $(`#n-${on.id} .in`); if (el) put(el, html`<p class="mute">${x.message}</p>`); });
  if (jump && open) document.getElementById('n-' + open)?.scrollIntoView({ block: 'start' });
}
zoom(box);
document.addEventListener('click', (e) => {
  const n = e.target.closest('[data-n]'), g = e.target.closest('[data-tag]'), p = e.target.closest('[data-p]');
  if (n) open = open === n.dataset.n ? '' : n.dataset.n; else if (g) { tag = g.dataset.tag; page = 1; open = ''; } else if (p && !p.disabled) { page = Number(p.dataset.p); open = ''; } else return;
  keep(); draw(); if (p) scrollTo({ top: 0, behavior: 'instant' });
});
const site = () => { document.title = tx(conf.site.name); chrome('news'); draw(); };
put(box, ''); decorate(); site(); draw(true);
sync().then((r) => { if (r.catalog) events = r.catalog.events; if (r.site) takeSite(r); if (r.catalog || r.site) site(); }).catch(() => {});
live({ catalog: () => api('GET', '/api/catalog').then((r) => { events = r.events; draw(); }).catch(() => {}), site: () => refreshSite().then(() => { forget(); site(); }).catch(() => {}) });
