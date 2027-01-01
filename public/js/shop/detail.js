/* 商品详情：每个规格一行，直接加减；有网购链接的给出店铺按钮 */
import { $, $$, cost, html, icon, patch, raw } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { pic, sharp } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { arrange, eventDays, eventPlace, gallery, linksOf, oneDay, priceTag, soldAt, soldOut, specOf, stockAt, tile, offTag } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';
import { count, easy, event, getEditing, inMode, onCart, product, S, setEvent } from '/js/shop/state.js';
import { empty, fill, isAt, page, route, show, title } from '/js/shop/sheet.js';
import { drawSteps, step } from '/js/shop/steps.js';
import { dealLine, dealsHere, isStar, drawList, setMode, shops } from '/js/shop/list.js';

let gone = null; // 列表里没有的（已下架），单独取回来的那份
export const forget = () => { gone = null; };

/** 规格一行：有配图的先放小图，点它（或这一行的名字）上面的大图就换成它 */
const specRow = (p, s, note = '', end = '') => { const some = p.skus.some((x) => x.image), u = s.image || (some ? p.images[0] : ''), i = u ? gallery(p).indexOf(u) : -1; return html`<li class="${some ? 'has-pic' : ''}">${some && html`<button class="sku-pic" data-act="sku" data-i="${i}" aria-label="${t('看图')} ${tx(s.specName)}">${pic(u, '')}</button>`}<span ${raw(s.image ? `data-act="sku" data-i="${i}"` : '')}>${(p.skus.length > 1 ? s.specName : specOf(p.name, s.specName)) ? tx(s.specName) : t('数量')}${note}</span><b class="num">${priceTag(s, S.mode === 'online')}</b>${end}</li>`; };
/** 只有这一款便宜的，写在这一款后面 */
const only = (p, s) => { const x = !s.was && offTag({ ...p, sale: null, skus: [s] }, (S.deals || []).filter((d) => d.pids.includes(-s.id)), S.event); return x && html`<em class="cut-t">${x.text && x.text + ' '}${x.off}</em>`; };
function pickup(p, off) {
  const here = event();
  if (off) return html`<p class="off-t">${t('已下架')}</p>`;
  if (here && soldAt(p, S.event)) {
    return html`<section class="way"><h2>${icon('pin')}${t('现场取货')}<small>${tx(here.name)}</small></h2><ul class="rows">${p.skus.filter((s) => stockAt(p, S.event, s.id) !== undefined).map((s) => { const n = stockAt(p, S.event, s.id); return specRow(p, s, html`${only(p, s)}${n > 0 && n <= (S.shelf?.low ?? 10) && html`<small class="few-t">${t('剩 {n}', { n })}</small>`}`, step(s.id, `${tx(p.name)} ${tx(s.specName)}`)); })}</ul>${p.limit > 0 && html`<p class="mute">${t('每单最多 {n} 件', { n: p.limit })}</p>`}</section>`;
  }
  const at = S.events.filter((e) => soldAt(p, e.id));
  if (!at.length || getEditing()) return '';
  return html`<section class="way"><h2>${icon('pin')}${t('现场取货')}</h2><p class="mute">${here ? t('{name}没有，这几场有：', { name: tx(here.name) }) : t('选一场：')}</p><div class="at">${at.map((e) => html`<button data-act="at" data-id="${e.id}"><b>${tx(e.name)}</b><small>${[eventDays(e), eventPlace(e)].filter(Boolean).join('　')}</small></button>`)}</div></section>`;
}
function also(p) {
  const l = arrange(S.products || [], S.shelf, S.mode === 'online' ? 'web' : S.event).filter((x) => x.id !== p.id && inMode(x)).sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 8);
  return l.length > 0 && html`<section class="also"><h2>${t('再看看')}</h2><div>${l.map((x) => tile(x, { href: '#/p/' + x.id, web: S.mode === 'online', tag: S.mode === 'pickup' ? offTag(x, S.deals, S.event) : null }))}</div></section>`;
}
/** 现场和网购分开卖：在一边看的时候，另一边只留一行入口，点了换过去、还是这件商品 */
const cross = (to, words) => html`<button class="cross" data-act="cross" data-to="${to}">${icon(to === 'online' ? 'bag' : 'pin')}<span>${words}</span>${icon('right')}</button>`;
function footer() {
  const n = count();
  patch($('#sfoot'), easy ? html`<button class="btn wide" data-act="close">${t('选好了')}</button>` : n ? html`<a class="btn wide" href="#/cart">${icon('bag')}${t('购物车')} <span class="dot">${n}</span></a>` : '');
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
  const all = gallery(p), imgs = all.length ? all : [''], web = S.mode === 'online', prices = p.skus.map((s) => (web ? s.was ?? s.price : s.price)), olds = p.skus.map((s) => s.was ?? s.price), span = (l) => { const a = Math.min(...l), b = Math.max(...l); return `${cost(a)}${b > a ? ` – ${cost(b)}` : ''}`; }, now = span(prices), was = span(olds);
  const old = $('.shots'), left = old?.dataset.id === idText ? old.scrollLeft : 0, links = linksOf(p), way = pickup(p, p.off), stand = web && !p.off ? '' : way, gone1 = S.event && soldOut(p, S.event), listed = String(stand).includes('class="step"') || p.off || (p.skus.length < 2 && !p.skus.some((s) => s.image));
  title('');
  fill(html`<div class="duo"><div><div class="shots" data-id="${id}">${imgs.map((s, i) => html`<button data-act="zoom" data-i="${i}" aria-label="${t('放大图片')}">${sharp(s, tx(p.name), i > 0)}</button>`)}</div>
      ${imgs.length > 1 && html`<div class="thumbs">${imgs.map((s, i) => html`<button data-act="shot" data-i="${i}" aria-label="${t('第 {n} 张图', { n: i + 1 })}">${pic(s, '')}</button>`)}</div>`}</div>
    <div class="info"><h1>${isStar(p.id) && html`<em class="pick-t">${t('主推')}</em>`}${tx(p.name)}</h1><span class="num">${now}${!web && p.sale && html`${was !== now && html`<s>${was}</s>`}<em class="cut-t">${p.sale.part && t('部分规格') + ' '}${p.sale.off}% OFF</em>`}</span>${dealsHere(id).length > 0 && html`<ul class="deals in">${dealsHere(id).map((d) => html`<li>${dealLine(d)}</li>`)}</ul>`}${!listed && html`<section class="way"><h2>${icon('grid')}${t('规格')}</h2><ul class="rows">${p.skus.map((s) => specRow(p, s))}</ul></section>`}${p.till && html`<small>${t('预计{n}下架', { n: oneDay(p.till) })}</small>`}
      ${stand}${links.length > 0 && !p.off && !web && way && !getEditing() && cross('online', gone1 ? t('这场卖完了，去网购看看') : t('不去现场？网购也有'))}${links.length > 0 && !p.off && (web || !way) && html`<section class="way"><h2>${icon('bag')}${t('网购')}<small>${t('在店铺里付款发货')}</small></h2>${shops(p)}</section>`}${p.online && !links.length && !p.off && (web || !way) && html`<section class="way"><h2>${icon('bag')}${t('网购')}</h2><p class="mute">${t('链接准备中，过几天再来看')}</p></section>`}${web && !p.off && way && cross('pickup', t('也能现场取货'))}
      ${!way && !p.online && html`<p class="off-t">${t('还没开卖')}</p>`}${p.description && html`<p class="pre">${tx(p.description)}</p>`}</div></div>${also(p)}`);
  drawSteps($('#sbody')); footer();
  const shots = $('.shots');
  shots.scrollLeft = left; spot();
  shots.onscroll = spot;
});
const shotAt = () => { const s = $('.shots'); return s ? Math.round(s.scrollLeft / Math.max(1, s.clientWidth)) : 0; };
/** 小图条、规格行跟着大图走 */
function spot() {
  const at = shotAt(), bar = $('.thumbs'); if (bar?.dataset.at === String(at)) return;
  $$('.thumbs button').forEach((x, i) => { if (i === at) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
  $$('.sku-pic').forEach((x) => x.classList.toggle('on', Number(x.dataset.i) === at));
  if (bar) { bar.dataset.at = at; const b = bar.children[at]; if (b) bar.scrollTo({ left: b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); }
}
function goShot(i, smooth = true) { const s = $('.shots'); if (!s || i < 0) return; s.scrollTo({ left: i * s.clientWidth, behavior: smooth && Math.abs(i - shotAt()) < 3 ? 'smooth' : 'instant' }); }
const big = (i, from) => { const p = product(Number(route().b)) || gone, l = p && gallery(p); if (p) lightbox(l.length ? l : ['/img/placeholder.svg'], i, { from: (n) => (from && n === i ? from : $$('.shots img')[n]), onSwitch: (n) => goShot(n, false) }); };
/* 加哪个规格，上面的大图就跟着换成哪个的。只在大图看得见、这个规格有自己的图时换，不打断往下加的人 */
$('#sbody').addEventListener('click', (e) => {
  const li = route().a === 'p' && e.target.closest('.step button') && e.target.closest('li.has-pic'), own = li && $('span[data-act=sku]', li), s = own && $('.shots'); if (!s) return;
  const i = Number(own.dataset.i), r = s.getBoundingClientRect(); if (i >= 0 && i !== shotAt() && r.bottom > $('#sbody').getBoundingClientRect().top + r.height * .45) goShot(i);
});
export const detailActs = {
  cross(b) { setMode(b.dataset.to, location.hash); show(); $('#sbody').scrollTop = 0; },
  zoom: (b) => big(Number(b.dataset.i)),
  shot: (b) => goShot(Number(b.dataset.i)),
  /** 点规格：上面的大图换成它。已经是它了、或者手机上大图滚出了屏幕，就直接放大看 */
  sku(b) {
    const i = Number(b.dataset.i), r = $('.shots').getBoundingClientRect(), top = $('#sbody').getBoundingClientRect().top;
    if (i < 0) return;
    if (r.bottom < top + r.height * .45 || (i === shotAt() && b.matches('.sku-pic'))) return big(i, $('.sku-pic img', b.closest('li')));
    goShot(i);
  },
  at(b) { setEvent(Number(b.dataset.id)); if (S.mode !== 'pickup') setMode('pickup', location.hash); else drawList(); show(); },
};
