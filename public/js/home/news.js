/* 公告栏：参展、发售、更新。左边列表按标签筛，右边是接下来的展会和摊位号 */
import { $, $$, html, icon, put } from '/js/lib/dom.js';
import { body, collect, detail, hot, label, mark, siren, stamp } from '/js/lib/news.js';
import { popup } from '/js/lib/site.js';
import { zoom } from '/js/lib/lightbox.js';
import { atDay, eventDays } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';

const SHOW = innerWidth < 700 ? 4 : 6; // 主页只放最近几条，其余在「全部公告」页
let tag = '', items = [], twins = new Set(); // twins：只是自动生成、右边已经有同一场的，不在左边再列一遍
export function newsPage(block, events) {
  items = collect(block);
  const next = events.filter((e) => e.startsOn || e.place || e.booth).slice(0, 3);
  if (!items.length && !next.length) return '';
  twins = new Set(items.filter((n) => n.event && next.some((e) => e.id === n.event.id) && !n.more && !n.pin && !n.state && !n.image && !hot(n)).map((n) => n.id)); const fresh = items.some((n) => !twins.has(n.id));
  const tags = [...new Set(items.map((n) => n.tag).filter(Boolean))];
  if (tag && !tags.includes(tag)) tag = '';
  return html`<section class="page news ${fresh || !next.length ? '' : 'only'}" id="news" data-bg="${block.bg}" data-bgx="${block.bgx}" data-name="${tx(block.title) || t('公告')}"><div class="page-in">
    ${(fresh || !next.length) && html`<div class="board up"><header><h2>${tx(block.title) || t('公告')}</h2>${tags.length > 1 && html`<div class="tags" role="group" aria-label="${t('分类')}">${['', ...tags].map((x) => html`<button data-tag="${x}" aria-pressed="${String(x === tag)}">${x ? tx(x) : t('全部')}</button>`)}</div>`}</header><ul data-scroll tabindex="-1">${list()}</ul>${items.length > 0 && html`<a class="more" href="/news">${t('全部公告')}<span class="num">${items.length}</span>${icon('right')}</a>`}</div>`}
    ${next.length > 0 && html`<div class="soon up"><h3>${t('接下来的展会')}</h3><ul>${next.map((e) => html`<li><a href="/shop?e=${e.id}#/"><span class="num">${eventDays(e) || t('待定')}</span><b>${tx(e.name)}${told(e)}</b><small>${[tx(e.city), atDay(e, 'place')].filter(Boolean).join(' ')}</small>${atDay(e, 'booth') && html`<em>${t('摊位')} <strong>${atDay(e, 'booth')}</strong></em>`}${icon('right')}</a></li>`)}</ul>${!fresh && html`<a class="more-news" href="/news">${t('全部公告')}${icon('right')}</a>`}</div>`}</div></section>`;
}
/** 右边这一列只提要留意的：有调整、延期、取消 */
const told = (e) => { const n = items.find((x) => x.event?.id === e.id); return n && ['changed', 'delayed', 'off'].includes(n.state) && mark(n); };
const list = () => { const l = items.filter((n) => (tag ? n.tag === tag : !twins.has(n.id))).slice(0, SHOW).map((n) => [n, items.indexOf(n)]); return l.length ? l.map(([n, i]) => html`<li><button data-news="${i}" class="${hot(n) ? 'hot' : ''}">${label(n)}<span>${siren(n)}${n.pin && html`<em>${t('置顶')}</em>`}${tx(n.text)}${mark(n)}</span>${stamp(n)}</button></li>`) : html`<li class="none">${t('还没有公告')}</li>`; };
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-tag]'), b = e.target.closest('[data-news]');
  if (g) { tag = g.dataset.tag; $$('[data-tag]').forEach((x) => x.setAttribute('aria-pressed', String(x === g))); put($('.board ul'), list()); $('.board ul').scrollTop = 0; }
  if (!b) return;
  const n = items[b.dataset.news], d = popup('doc notice-pop' + (hot(n) ? ' hot' : ''), html`${hot(n) && html`<p class="onair" aria-hidden="true"><b>${'BREAKING NEWS　'.repeat(12)}</b></p>`}<p class="meta">${n.tag && label(n)}${stamp(n)}${mark(n)}</p><h2>${tx(n.text)}</h2><div class="full">${detail(n)}</div><p class="to-all"><a href="/news?id=${n.id}">${t('全部公告')}${icon('right')}</a></p>`), fill = () => d.isConnected && put($('.full', d), detail(n));
  zoom(d);
  if (n.more) body(n).then(fill, (x) => d.isConnected && put($('.full', d), html`<p class="mute">${x.message}</p>`));
});
