/* 商品详情：每个规格一行，直接加减；有网购链接的给出店铺按钮 */
import { $, $$, cost, html, icon, patch } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { sharp } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { eventDays, eventPlace, linksOf, soldAt, stockAt, tile } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';
import { count, event, getEditing, inMode, onCart, product, S, setEvent } from '/js/shop/state.js';
import { empty, fill, isAt, page, route, show, title } from '/js/shop/sheet.js';
import { drawSteps, step } from '/js/shop/steps.js';
import { drawList, setMode } from '/js/shop/list.js';

let gone = null; // 列表里没有的（已下架），单独取回来的那份
export const forget = () => { gone = null; };
const buys = (p) => html`<div class="links">${linksOf(p).map((l) => html`<button class="link ${l.kind}" data-leave="${l.url}" data-name="${l.name}" data-kind="${l.kind}"><b aria-hidden="true">${l.mark}</b><span>${l.name}</span>${icon('out')}</button>`)}</div>`;

function pickup(p, off) {
  const here = event();
  if (off) return html`<p class="off-t">${t('已下架')}</p>`;
  if (here && soldAt(p, S.event)) {
    return html`<section class="way"><h2>${icon('pin')}${t('现场取货')}<small>${tx(here.name)}</small></h2><ul class="rows">${p.skus.filter((s) => stockAt(p, S.event, s.id) !== undefined).map((s) => { const n = stockAt(p, S.event, s.id); return html`<li><span>${tx(s.specName)}${n > 0 && n <= 10 && html`<small>${t('剩 {n}', { n })}</small>`}</span><b class="num">${cost(s.price)}</b>${step(s.id, `${tx(p.name)} ${tx(s.specName)}`)}</li>`; })}</ul>${p.limit > 0 && html`<p class="mute">${t('每单最多 {n} 件', { n: p.limit })}</p>`}</section>`;
  }
  const at = S.events.filter((e) => soldAt(p, e.id));
  if (!at.length || getEditing()) return '';
  return html`<section class="way"><h2>${icon('pin')}${t('现场取货')}</h2><p class="mute">${here ? t('{name}没有，这几场有：', { name: tx(here.name) }) : t('选一场：')}</p><div class="at">${at.map((e) => html`<button data-act="at" data-id="${e.id}"><b>${tx(e.name)}</b><small>${[eventDays(e), eventPlace(e)].filter(Boolean).join('　')}</small></button>`)}</div></section>`;
}
function also(p) {
  const l = (S.products || []).filter((x) => x.id !== p.id && inMode(x)).sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 8);
  return l.length > 0 && html`<section class="also"><h2>${t('再看看')}</h2><div>${l.map((x) => tile(x, { href: '#/p/' + x.id }))}</div></section>`;
}
function footer() {
  const n = count();
  patch($('#sfoot'), n ? html`<a class="btn wide" href="#/cart">${icon('bag')}${t('购物车')} <span class="dot">${n}</span></a>` : '');
}
onCart(() => { if (route().a === 'p') footer(); });

page('p', 'mid', async (idText) => {
  const id = Number(idText), ghost = () => { title(''); fill(html`<div class="ghost"></div>`); };
  if (!S.products && !S.failed) return ghost();
  let p = product(id);
  if (!p && gone?.id === id) p = gone;
  if (!p) {
    ghost();
    try { gone = (await api('GET', '/api/products/' + id)).product; } catch (e) {
      if (isAt('p', idText)) fill(empty(e.status === 404 ? t('商品不存在') : e.message, html`<button class="btn" data-act="${e.status === 404 ? 'close' : 'reload'}">${e.status === 404 ? t('返回') : t('重试')}</button>`));
      return;
    }
    if (isAt('p', idText)) show();
    return;
  }
  const imgs = p.images.length ? p.images : [''], prices = p.skus.map((s) => s.price), lo = Math.min(...prices), hi = Math.max(...prices);
  const old = $('.shots'), left = old?.dataset.id === idText ? old.scrollLeft : 0, links = linksOf(p), way = pickup(p, p.off);
  title('');
  fill(html`<div class="duo"><div><div class="shots" data-id="${id}">${imgs.map((s, i) => html`<button data-act="zoom" data-i="${i}" aria-label="${t('放大图片')}">${sharp(s, tx(p.name), i > 0)}</button>`)}</div>
      ${imgs.length > 1 && html`<div class="pips">${imgs.map((_, i) => html`<i class="${i ? '' : 'on'}"></i>`)}</div>`}</div>
    <div class="info"><h1>${tx(p.name)}</h1><span class="num">${cost(lo)}${hi > lo && ` – ${cost(hi)}`}</span>${p.description && html`<p class="pre">${tx(p.description)}</p>`}
      ${S.mode === 'online' ? '' : way}${links.length > 0 && !p.off && html`<section class="way"><h2>${icon('bag')}${t('网购')}<small>${t('在店铺里付款发货')}</small></h2>${buys(p)}</section>`}${p.online && !links.length && !p.off && html`<section class="way"><h2>${icon('bag')}${t('网购')}</h2><p class="mute">${t('链接准备中，过几天再来看')}</p></section>`}${S.mode === 'online' && way}
      ${!way && !p.online && html`<p class="off-t">${t('还没开卖')}</p>`}</div></div>${also(p)}`);
  drawSteps($('#sbody')); footer();
  const shots = $('.shots');
  shots.scrollLeft = left;
  shots.onscroll = () => { const at = Math.round(shots.scrollLeft / shots.clientWidth); $$('.pips i').forEach((x, i) => x.classList.toggle('on', i === at)); };
});
export const detailActs = {
  zoom: (b) => { const p = product(Number(route().b)) || gone; lightbox(p.images.length ? p.images : ['/img/placeholder.svg'], Number(b.dataset.i)); },
  at(b) { setEvent(Number(b.dataset.id)); if (S.mode !== 'pickup') setMode('pickup', location.hash); else drawList(); show(); },
};
