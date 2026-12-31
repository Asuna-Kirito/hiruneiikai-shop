/* 商店主体：取货/网购切换、选展会、分类搜索排序、商品格、页码 */
import { $, $$, html, icon, patch, patchSelf, put, raw } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { swap } from '/js/lib/motion.js';
import { alive } from '/js/lib/deals.js';
import { conf, hd, drawFlash } from '/js/lib/site.js';
import { far } from '/js/lib/far.js';
import { pic, small } from '/js/lib/ui.js';
import { arrange, atDay, eventTag, offTag, dayName, dealText, fewLeft, dayTable, todayText, eventDays, eventPlace, linksOf, soldAt, soldOut, tile } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';
import { coupon } from '/js/shop/coupon.js';
import { changed, countOf, easy, event, FAV, getEditing, getFav, inMode, keepFilter, modeOf, onCart, PATHS, product, S, setEvent } from '/js/shop/state.js';
import { close, empty, fill, go, onPathLink, page, route, show, title } from '/js/shop/sheet.js';
import { drawSteps, step } from '/js/shop/steps.js';

const SIZE = 20, SORTS = { '': '推荐', new: '最新', low: '价格低', high: '价格高' };
const view = $('#view');
let city = '', shown = ''; // shown：上次画的是哪一批，变了才播动画

/* ---------- 头部：标题带放动画；工具条左边切换和分类，右边搜索、排序、我的订单 ---------- */
export function drawHead() {
  const e = event(), edit = getEditing(), multi = S.events.length > 1 && !edit, choosing = S.mode === 'pickup' && S.products && !e; // 还没选展会时，分类和搜索没有意义
  if (!$('.hd', $('#band'))) { put($('#band'), hd(t('商店'), 'SHOP', html`<button class="easy-b" data-act="easy">${easy ? t('普通版') : t('简易版')}</button>`)); const top = conf.site.slides?.[0]?.image; if (top) $('#band').style.setProperty('--band', `url("${far(small(top))}")`); $('.hd', $('#band')).classList.add('in'); }
  document.title = tx(conf.site.name); drawFlash();
  // 场次条：只有一场、又没填时间地点时不显示，免得和左边的“现场取货”重复
  const day = e && dayName(e, todayText()), info = e ? [eventDays(e), day && `${t('今天')} ${day}`, eventPlace(e), atDay(e, 'hours')].filter(Boolean) : [];
  put($('#place'), S.mode === 'pickup' && e && (multi || info.length || eventTag(S.deals, e.id)) ? html`${icon('pin')}<b>${tx(e.name)}${eventTag(S.deals, e.id) && html` <i class="ev-off">${eventTag(S.deals, e.id)}</i>`}</b><span>${info.map((x) => html`<i>${x}</i> `)}</span>${multi && html`<button data-act="events">${t('换一场')}</button>`}` : ''); $('#place').hidden = !$('#place').innerHTML;
  if (document.activeElement?.id === 'q') return drawChips();
  put($('#tools'), html`<div class="seg" role="tablist" aria-label="${t('购买方式')}">${[['pickup', t('现场取货')], ['online', t('网购')]].map(([k, n]) => html`<a role="tab" href="${PATHS[k]}#/" aria-selected="${String(S.mode === k)}" class="${edit && k !== 'pickup' ? 'off' : ''}">${n}</a>`)}</div>
    ${choosing ? html`<i class="gap"></i>` : html`<div class="chips" id="chips"></div>
    <label class="find">${icon('search')}<input id="q" type="search" value="${S.q}" placeholder="${t('搜索')}" aria-label="${t('搜索')}" enterkeyhint="search" autocomplete="off"></label>
    <select class="sort" id="sort" aria-label="${t('排序')}">${Object.entries(SORTS).map(([k, v]) => html`<option value="${k}" ${raw(k === S.sort ? 'selected' : '')}>${t(v)}</option>`)}</select>`}
    <a class="mine-open" href="#/orders">${icon('slip')}<span>${t('我的订单')}</span></a>`);
  if (!choosing) drawChips();
}
function drawChips() {
  const el = $('#chips'), cats = [...new Set((S.products || []).filter(inMode).map((p) => p.category).filter(Boolean))];
  if (S.cat && S.cat !== FAV && S.products && !cats.includes(S.cat)) S.cat = '';
  if (el) patch(el, html`${['', ...cats].map((c) => html`<button class="chip" data-act="cat" data-c="${c}" aria-pressed="${String(c === S.cat)}">${c ? tx(c) : t('全部')}</button>`)}<button class="chip" data-act="cat" data-c="${FAV}" aria-pressed="${String(S.cat === FAV)}">${icon('heart')}${t('喜欢')}</button>`);
}

/* ---------- 选展会 ---------- */
const cities = () => [...new Set(S.events.map((e) => e.city).filter(Boolean))];
function pickEvent() {
  const cs = cities();
  if (city && !cs.includes(city)) city = '';
  return html`${cs.length > 1 && html`<div class="chips">${['', ...cs].map((c) => html`<button class="chip" data-act="city" data-c="${c}" aria-pressed="${String(c === city)}">${c ? tx(c) : t('全部城市')}</button>`)}</div>`}
    <ul class="shows">${S.events.filter((e) => !city || e.city === city).map((e) => html`<li><button data-act="pick-event" data-id="${e.id}" class="${e.id === S.event ? 'on' : ''}"><span class="num">${eventDays(e) || t('待定')}</span>${eventTag(S.deals, e.id) && html`<i class="ev-off">${eventTag(S.deals, e.id)}</i>`}<b>${tx(e.name)}</b>${e.days?.length ? html`<span>${tx(e.city)}</span>${dayTable(e)}` : html`<span>${eventPlace(e)}</span>${e.hours && html`<span>${tx(e.hours)}</span>`}`}${e.note && html`<small>${tx(e.note)}</small>`}${!e.accepting && html`<em>${t('暂停接单')}</em>`}</button></li>`)}</ul>`;
}
/* ---------- 选店 ---------- */
/** 店铺按钮，详情页和选店窗口共用 */
export const shops = (p) => html`<div class="links">${linksOf(p).map((l) => html`<button class="link ${l.kind}" data-leave="${l.url}" data-name="${l.name}" data-kind="${l.kind}"><b aria-hidden="true">${l.mark}</b><span>${l.name}</span>${icon('out')}</button>`)}</div>`;
/** 有自己的网址，所以按返回键、点空白处、Esc 都只是关掉它，回到列表原来的位置 */
page('buy', 'mid', (id) => {
  title(t('去哪家下单'));
  if (!S.products) return fill(html`<div class="ghost"></div>`);
  const p = product(Number(id)); if (!p || !linksOf(p).length) return location.replace('#/p/' + id); // 刚下架、链接刚撤掉：去详情页看怎么回事
  fill(html`<a class="buy-what" href="#/p/${p.id}">${pic(p.images[0], '')}<span>${tx(p.name)}</span></a>${shops(p)}<p class="mute">${t('在店铺里付款发货')}</p>`);
});
page('events', 'mid', () => { title(t('在哪儿取货')); fill(pickEvent()); });

/* ---------- 商品格 ---------- */
function extra(p, fav) {
  const like = html`<button class="fav" data-act="fav" data-id="${p.id}" aria-pressed="${String(fav.has(p.id))}" aria-label="${t('喜欢')} ${tx(p.name)}">${icon('heart')}</button>`;
  if (S.mode === 'online' && !linksOf(p).length) return html`${like}<p class="soon-buy">${t('链接准备中')}</p>`;
  if (S.mode === 'online') { // 只放一个按钮：一家店直接去，几家店点开再选
    const l = linksOf(p), one = l.length === 1 && l[0];
    return html`${like}${one ? html`<button class="buy" data-leave="${one.url}" data-name="${one.name}" data-kind="${one.kind}" aria-label="${t('去下单')} ${tx(p.name)} ${one.name}">${t('去下单')}</button>` : html`<button class="buy" data-act="buy" data-id="${p.id}" aria-haspopup="dialog" aria-label="${t('去下单')} ${tx(p.name)}">${t('去下单')}</button>`}`;
  }
  if (soldOut(p, S.event)) return like;
  if (p.skus.length === 1) return html`${like}<div class="quick">${step(p.skus[0].id, tx(p.name))}</div>`;
  return html`${like}<div class="quick"><button class="spec" data-act="spec" data-id="${p.id}" data-keep="${p.id}" aria-haspopup="dialog"></button></div>`;
}
/** 这场（或网购）的主推 */
export const isStar = (id) => !!S.shelf?.stars?.[S.mode === 'online' ? 'web' : S.event]?.includes(id);
const card = (p, fav = new Set(getFav()), i = 9) => tile(p, { first: i < 4, star: isStar(p.id), tag: S.mode === 'pickup' ? offTag(p, S.deals, S.event) : null, web: S.mode === 'online', out: S.mode === 'pickup' && soldOut(p, S.event), left: S.mode === 'pickup' ? fewLeft(p, S.event, S.shelf?.low) : 0, extra: extra(p, fav), href: '#/p/' + p.id });
function drawSpecs() { // 多规格的按钮上显示这件商品一共加了几件
  for (const b of $$('.spec', view)) { const n = countOf(Number(b.dataset.id)); if (b.dataset.n === String(n)) continue; b.dataset.n = n; put(b, html`${t('选规格')}${n > 0 && html`<span class="dot">${n}</span>`}`); }
}
onCart(drawSpecs);

function matches() {
  const k = S.q.trim().toLowerCase(), fav = new Set(getFav()), low = (p) => Math.min(...p.skus.map((s) => s.price));
  const hit = arrange(S.products, S.shelf, S.mode === 'online' ? 'web' : S.event).filter((p) => inMode(p) && (!S.cat || (S.cat === FAV ? fav.has(p.id) : p.category === S.cat)) && (!k || [p.name, p.category, ...p.skus.map((s) => s.specName)].flatMap((x) => [x, tx(x)]).join(' ').toLowerCase().includes(k)));
  const by = { new: (a, b) => b.createdAt - a.createdAt || b.id - a.id, low: (a, b) => low(a) - low(b), high: (a, b) => low(b) - low(a) }[S.sort];
  if (by) hit.sort(by);
  if (S.mode === 'pickup') hit.sort((a, b) => soldOut(a, S.event) - soldOut(b, S.event)); // 售罄的排最后
  return hit;
}
function pager(n) {
  if (n < 2) return '';
  const l = [...new Set([1, S.page - 1, S.page, S.page + 1, n])].filter((x) => x >= 1 && x <= n).sort((a, b) => a - b), out = [];
  l.forEach((x, i) => { if (i && x - l[i - 1] === 2) out.push(x - 1); else if (i && x - l[i - 1] > 2) out.push(0); out.push(x); });
  return html`<nav class="pager" aria-label="${t('页码')}"><button class="ico" data-act="page" data-p="${S.page - 1}" aria-label="${t('上一页')}" ${raw(S.page <= 1 ? 'disabled' : '')}>${icon('left')}</button>${out.map((x) => (x ? html`<button class="num" data-act="page" data-p="${x}" ${raw(x === S.page ? 'aria-current="page"' : '')}>${x}</button>` : html`<i>…</i>`))}<button class="ico" data-act="page" data-p="${S.page + 1}" aria-label="${t('下一页')}" ${raw(S.page >= n ? 'disabled' : '')}>${icon('right')}</button>${n > 5 && html`<form id="jump"><input inputmode="numeric" maxlength="3" aria-label="${t('跳到第几页')}" placeholder="${S.page}"><button class="btn sm soft">${t('跳转')}</button></form>`}</nav>`;
}
/** 这一场正在做的优惠，一条一个；指定了几样的写上名字 */
export const dealsHere = (pid = 0) => (S.mode === 'online' ? [] : (S.deals || []).filter((d) => (!d.event || d.event === S.event) && alive(d) && (!pid || !d.pids.length || d.pids.includes(pid)) && (!d.pids.length || d.pids.some((id) => product(id) && soldAt(product(id), S.event)))));
export const dealLine = (d) => html`${d.name && html`<b>${tx(d.name)}</b>`}<span>${dealText(d)}</span>${d.pids.length > 0 && html`<small>${d.pids.length > 6 ? t('指定商品') : d.pids.map((id) => product(id)?.name).filter(Boolean).map(tx).join(d.kind === 'set' ? ' + ' : '、')}</small>`}`;
/** 带着的优惠码，在商品上面写一条，扫了码的人一进来就看得到 */
const myCode = () => { const c = S.mode === 'pickup' && !getEditing() && coupon(); return c && c.deal && c.state !== 'bad' ? c : null; };
const ghosts = () => html`<div class="grid" aria-busy="true">${Array(8).fill(html`<div class="ghost"></div>`)}</div>`;
export function drawList(dir = 1) {
  if (!easy && S.shelf?.stars) import('/js/shop/star.js').then((m) => m.attach()).catch(() => {}); // 特效没下载到，商品照样在最前
  keepFilter(); drawHead();
  if (!S.products) return put(view, S.failed ? empty(S.failed, html`<button class="btn" data-act="reload">${t('重试')}</button>`) : ghosts());
  if (S.mode === 'pickup' && !event()) {
    if (!S.sure && (S.event || !S.events.length) && !getEditing()) return put(view, ghosts()); // 等核对完再说这场在不在
    if (getEditing()) return put(view, empty(t('这场已经结束，不能再加商品')));
    if (S.event && S.events.length) setEvent(0); // 上次选的那场结束了
    if (S.events.length) { shown = 'events'; put(view, html`<h2 class="ask-h">${t('在哪儿取货')}</h2>${pickEvent()}`); return swap(view, dir); }
    return put(view, empty(t('最近没有展会'), html`<a class="btn" href="${PATHS.online}#/">${t('去网购')}</a>`));
  }
  const hit = matches(), pages = Math.max(1, Math.ceil(hit.length / SIZE)), fav = new Set(getFav());
  S.page = Math.min(Math.max(1, S.page), pages);
  const now = hit.slice((S.page - 1) * SIZE, S.page * SIZE), key = [S.mode, S.event, S.cat, S.sort, S.page].join();
  const some = S.products.some(inMode);
  (shown === key ? patch : put)(view, now.length ? html`${(dealsHere().length > 0 || myCode()) && html`<ul class="deals">${myCode() && html`<li class="mine"><b>${t('优惠码')} ${myCode().code}</b><span>${dealText(myCode().deal)}</span></li>`}${dealsHere().map((d) => html`<li>${dealLine(d)}</li>`)}</ul>`}<div class="grid" id="list">${now.map((p, i) => card(p, fav, i))}</div>${pager(pages)}`
    : empty(!some ? (S.mode === 'online' ? t('网店还没上架') : t('这场还没上架')) : S.cat === FAV && !S.q ? t('还没有喜欢的') : t('没有找到'), !some ? '' : html`<button class="btn soft" data-act="clear">${t('清空条件')}</button>`));
  drawSteps(view); drawSpecs();
  if (shown !== key) { shown = key; swap(view, dir); }
}
/** 只换受影响的几格，别处不动 */
export function redraw(products) {
  for (const p of products) for (const t of $$(`#list .tile[data-pid="${p.id}"]`)) patchSelf(t, card(p));
  drawSteps(view); drawSpecs();
}
const toTop = () => { const y = view.getBoundingClientRect().top + scrollY - $('#shead').offsetHeight - 80 - ($('#flash')?.offsetHeight || 0); if (scrollY > y) scrollTo({ top: Math.max(0, y), behavior: 'instant' }); };
export const goPage = (n) => { const dir = n < S.page ? -1 : 1; S.page = n; drawList(dir); toTop(); };

/** 换到现场取货或网购：网址跟着变，后退键能回来 */
export function setMode(m, hash = '#/', push = true) {
  if (m === S.mode || (getEditing() && m !== 'pickup')) return;
  if (push) history.pushState(null, '', PATHS[m] + hash);
  S.mode = m; S.page = 1; S.cat = '';
  drawList(m === 'online' ? 1 : -1); changed(); toTop();
}
onPathLink((path) => setMode(modeOf(path)));
addEventListener('popstate', () => { if (modeOf() !== S.mode) { setMode(modeOf(), '', false); if (route().a === 'p') show(); } });

export const listActs = {
  events: () => go('#/events'),
  buy: (b) => go('#/buy/' + b.dataset.id),
  /** 简易版：大图大字，只留选商品、下单、取货码。记在这台设备上；购物车、订单和普通版是同一份 */
  easy() { store.set('easy', !easy); try { delete sessionStorage.shop; } catch {} history.replaceState(null, '', '/shop'); location.reload(); },
  city(b) { city = b.dataset.c; if ($('#sheet').open) fill(pickEvent()); else { shown = ''; drawList(); } },
  'pick-event'(b) { setEvent(Number(b.dataset.id)); S.cat = ''; if ($('#sheet').open) close(); drawList(); changed(); scrollTo({ top: 0, behavior: 'instant' }); },
  cat(b) { S.cat = b.dataset.c; S.page = 1; drawList(); toTop(); },
  clear() { S.cat = ''; S.q = ''; S.page = 1; drawList(); },
  page: (b) => goPage(Number(b.dataset.p)),
  /** 和点图片一样，打开这件商品的详情：规格都在那儿，一种一整行 */
  spec: (b) => go('#/p/' + b.dataset.id),
  fav(b) {
    const id = Number(b.dataset.id), l = getFav(), on = !l.includes(id);
    store.set('fav', on ? [id, ...l].slice(0, 300) : l.filter((x) => x !== id));
    b.setAttribute('aria-pressed', String(on));
    if (!on && S.cat === FAV) drawList();
  },
};
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { S.q = e.target.value; S.page = 1; shown = ''; drawList(); }
  if (e.target.id === 'sort') { S.sort = e.target.value; S.page = 1; drawList(); }
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'jump') return;
  e.preventDefault();
  const n = Number($('input', e.target).value);
  if (n > 0) goPage(n);
});
