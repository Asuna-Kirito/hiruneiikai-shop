/* 公告栏：发售、展会、更新。左边列表按标签筛，右边是接下来的展会和摊位号 */
import { $, $$, html, icon, put } from '/js/lib/dom.js';
import { pic } from '/js/lib/ui.js';
import { popup } from '/js/lib/site.js';
import { eventDays, eventPlace, shortDate } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';

let tag = '', items = [];
const TONE = ['pink', 'blue', 'gold', 'violet'];
/** 展会自动变成一条公告，不用在后台再写一遍 */
export function collect(block, events) {
  const auto = events.filter((e) => e.startsOn).map((e) => ({ date: e.startsOn, tag: '展会', text: e.name, body: [eventDays(e) + (e.hours ? ' ' + tx(e.hours) : ''), eventPlace(e), tx(e.note)].filter(Boolean).join('\n'), event: e }));
  const own = block.items.map((n) => ({ ...n }));
  return [...own.filter((n) => n.pin), ...[...own.filter((n) => !n.pin), ...auto].sort((a, b) => (b.date || '').localeCompare(a.date || ''))];
}
export function newsPage(block, events) {
  items = collect(block, events);
  const next = events.filter((e) => e.startsOn || e.place || e.booth).slice(0, 3);
  if (!items.length && !next.length) return '';
  const tags = [...new Set(items.map((n) => n.tag).filter(Boolean))];
  if (tag && !tags.includes(tag)) tag = '';
  return html`<section class="page news" id="news" data-name="${tx(block.title) || t('公告')}"><div class="page-in">
    <div class="board up"><span class="side" aria-hidden="true">INFORMATION</span><header><h2>${tx(block.title) || t('公告')}</h2>${tags.length > 1 && html`<div class="tags" role="group" aria-label="${t('分类')}">${['', ...tags].map((x) => html`<button data-tag="${x}" aria-pressed="${String(x === tag)}">${x ? tx(x) : t('全部')}</button>`)}</div>`}</header><ul data-scroll tabindex="-1">${list()}</ul></div>
    ${next.length > 0 && html`<div class="soon up"><h3>${t('接下来的展会')}</h3><ul>${next.map((e) => html`<li><a href="/shop?e=${e.id}#/"><span class="num">${eventDays(e) || t('待定')}</span><b>${tx(e.name)}</b><small>${[e.city, e.place].filter(Boolean).map(tx).join(' ')}</small>${e.booth && html`<em>${t('摊位')} <strong>${tx(e.booth)}</strong></em>`}${icon('right')}</a></li>`)}</ul></div>`}</div></section>`;
}
const tone = (x) => ({ 发售: 'pink', 展会: 'blue', 更新: 'gold' })[x] || TONE[[...x].reduce((n, c) => n + c.charCodeAt(0), 0) % 4];
const list = () => { const l = items.map((n, i) => [n, i]).filter(([n]) => !tag || n.tag === tag); return l.length ? l.map(([n, i]) => html`<li><button data-news="${i}">${n.tag ? html`<i class="${tone(n.tag)}">${tx(n.tag)}</i>` : html`<i></i>`}<span>${n.pin && html`<em>${t('置顶')}</em>`}${tx(n.text)}</span><time>${shortDate(n.date)}</time></button></li>`) : html`<li class="none">${t('还没有公告')}</li>`; };
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-tag]'), b = e.target.closest('[data-news]');
  if (g) { tag = g.dataset.tag; $$('[data-tag]').forEach((x) => x.setAttribute('aria-pressed', String(x === g))); put($('.board ul'), list()); $('.board ul').scrollTop = 0; }
  if (!b) return;
  const n = items[b.dataset.news];
  popup('doc notice-pop', html`${n.image && pic(n.image, tx(n.text), false)}<p class="meta">${n.tag && html`<i class="${tone(n.tag)}">${tx(n.tag)}</i>`}<time>${shortDate(n.date)}</time></p><h2>${tx(n.text)}</h2>${n.body && html`<div class="pre">${n.event ? n.body : tx(n.body)}</div>`}
    ${n.event && html`<a class="btn" href="/shop?e=${n.event.id}#/">${t('看这场卖什么')}</a>`}${n.url && html`<a class="btn" href="${n.url}" target="_blank" rel="noopener noreferrer">${t('打开链接')}${icon('out')}</a>`}`);
});
