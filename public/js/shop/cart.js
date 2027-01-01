/* 购物车。电脑上是商品右边的一张卡片，和第一排商品对齐，可以收起；手机上是底部一条，点开往上展开。空的时候也在 */
import { dealText, partHere, partName, specOf } from '/js/lib/goods.js';
import { alive, bestDeal } from '/js/lib/deals.js';
import { $, html, icon, patch, put, raw, yuan } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { pic, toast } from '/js/lib/ui.js';
import { bump, calm, OUT } from '/js/lib/motion.js';
import { conf } from '/js/lib/site.js';
import { t, tx } from '/js/lib/i18n.js';
import { active, changeCart, count, easy, event, getEditing, onCart, product, S } from '/js/shop/state.js';
import { codeNow, coupon, heard, lack, visitor } from '/js/shop/coupon.js';
import { go, lock, onRoute, pullDown, route } from '/js/shop/sheet.js';
import { drawSteps, removeSku, step } from '/js/shop/steps.js';

const box = $('#cart'), tab = $('#carttab'), shade = $('#shade'), wide = matchMedia('(min-width: 1100px)');
export let quote = null;
let seq = 0, timer = 0, had = -1;
export const dropQuote = () => { quote = null; seq++; };
const openOnPhone = () => !wide.matches && route().a === 'cart';

/** 按最新报价算每一行：小计、有没有问题、价格有没有变 */
export function lines() {
  const q = new Map((quote?.items || []).map((i) => [i.skuId, i]));
  return active().items.map((it) => {
    const s = q.get(it.skuId), price = s ? s.price : it.price;
    const bad = s?.problem === 'OFF_SHELF' ? (s.lockedQty ? t('已下架，最多留 {n} 件', { n: s.lockedQty }) : t('这场不卖了')) : s?.problem === 'LIMIT' && it.qty > s.maxQty ? t('每单最多 {n} 件', { n: s.maxQty }) : s?.problem && it.qty > s.maxQty ? (s.maxQty ? t('只剩 {n} 件', { n: s.maxQty }) : t('售罄')) : '';
    return { ...it, now: price, sub: s && s.qty === it.qty && !s.problem ? s.subtotal : price * it.qty, bad, max: s?.maxQty ?? 0, moved: !bad && s && it.price !== s.price && it.qty > s.lockedQty };
  });
}
const sum = () => lines().reduce((n, l) => n + (l.bad ? 0 : l.sub), 0);
/** 这单的优惠：{ cut 一共减多少, auto 自动优惠减的, coded 优惠码减的, deal 哪条自动优惠, code 码是什么优惠, near 差一点就够的 }。服务器刚算过、数量没变就用它的；刚改了数量先在本机算，规则是同一份。
    有“结算时才看到”的优惠时，购物车里先不提（按公开的优惠算），full 是结算页用的 */
export function saving(full = false) {
  const it = active().items, same = quote && quote.cut !== undefined && quote.items.length === it.length && quote.items.every((q) => it.some((i) => i.skuId === q.skuId && i.qty === q.qty)), all = [...(S.deals || []), ...(quote?.here || [])], find = (id) => all.find((d) => d.id === id);
  const cp = coupon(), mine = cp?.deal && cp.state !== 'bad' ? cp.deal : null;
  if (same && (full || !quote.here || getEditing()) && (quote.coupon?.code || '') === codeNow()) return { cut: quote.cut, auto: quote.auto, coded: quote.coded, code: quote.coupon?.deal, deal: find(quote.deal), near: quote.near && find(quote.near.deal) && { ...quote.near, deal: find(quote.near.deal) } };
  if (getEditing()) return { cut: 0, auto: 0, coded: 0 }; // 改单时可能还留着原来的优惠，等服务器算
  return { ...bestDeal(lines().filter((l) => !l.bad).map((l) => ({ productId: l.productId, skuId: l.skuId, price: l.now, qty: l.qty, sale: !!product(l.productId)?.skus.find((s) => s.id === l.skuId)?.was })), full ? all : S.deals, S.event, Date.now(), mine), code: mine };
}
/** 还差一点的提醒 */
export const nearText = (x) => { const d = dealText(x.deal), more = x.ids || [], names = more.every((id) => partHere(S.products, id, S.event, true)) ? more.map((id) => partName(S.products, id)).join('、') : ''; /* 缺的那样这场没卖、卖完了，就不提 */ return x.n ? t('再加 {n} 件，{d}', { n: x.n, d }) : x.money ? t('再买 {m}，{d}', { m: yuan(x.money), d }) : names ? t('加上{names}，{d}', { names, d }) : ''; };
export const total = (full = false) => sum() - Math.min(sum(), saving(full).cut);
/** 这场的全部优惠，结算页列出来 */
export const dealsAtPay = () => [...(S.deals || []).filter((d) => alive(d)), ...(quote?.here || [])].filter((d) => !d.event || d.event === S.event);
const paused = () => !getEditing() && (!conf.site.acceptingOrders || event()?.accepting === false);
export const blocked = () => lines().some((l) => l.bad) || paused();

export function drawCart() {
  const n = count(), e = getEditing(), ls = lines(), folded = wide.matches && store.get('cartFold', false);
  const visible = !!e || (S.mode === 'pickup' && !!event()), isOpen = visible && !folded, up = visible && openOnPhone();
  const showing = box.hidden && isOpen && wide.matches && had >= 0;
  box.hidden = !isOpen; tab.hidden = !(visible && folded);
  document.documentElement.classList.toggle('has-cart', isOpen);
  if (up !== box.classList.contains('up')) {
    box.classList.toggle('up', up); shade.hidden = !up; box.style.transform = '';
    if (!calm && isOpen) box.animate([{ transform: `translateY(${up ? 60 : -30}px)` }, { transform: 'none' }], { duration: 320, easing: OUT });
  }
  if (showing && !calm) box.animate([{ transform: 'translateX(60px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: OUT });
  if (!visible) { had = n; return; }
  patch(tab, html`${icon('bag')}<span class="dot">${n}</span>`); tab.setAttribute('aria-label', `${t('购物车')} ${n}`);
  if (!$('.cart-lines', box)) { put(box, html`<div class="cart-grab"></div><div class="cart-top"></div><ul class="cart-lines"></ul><div class="cart-save" hidden></div><div class="cart-foot"></div>`); pullDown($('.cart-grab', box), box, () => { box.style.transform = ''; go('#/'); }); }
  patch($('.cart-top', box), html`<h2>${e ? t('修改订单') : t('购物车')}${e && html`<small>${e.pickupCode}</small>`}</h2>${e ? html`<button class="btn sm soft" data-act="edit-quit">${t('不改了')}</button>` : html`${n > 0 && html`<button class="ico" data-act="cart-clear" aria-label="${t('清空购物车')}">${icon('trash')}</button>`}<button class="ico" data-act="cart-close" aria-label="${t('收起购物车')}">${icon(wide.matches ? 'right' : 'down')}</button>`}`);
  // 行的增减才重排；数字由加减组件自己更新，正在输入的框不会被换掉
  const ul = $('.cart-lines', box), ids = ls.map((l) => l.skuId).join();
  if (ul.dataset.ids !== ids || !ls.length) {
    ul.dataset.ids = ids;
    put(ul, ls.length ? ls.map((l) => html`<li class="line" data-sku="${l.skuId}">${pic(l.image, tx(l.name))}<div><h3><a href="#/p/${l.productId}">${tx(l.name)}</a><b class="num" data-sub></b></h3><div class="row"><span>${tx(specOf(l.name, l.spec))}</span>${step(l.skuId, `${tx(l.name)} ${tx(l.spec)}`)}</div><div data-note></div></div></li>`)
      : html`<li class="none"><img src="/img/halo.svg" alt="">${e ? t('没有商品了') : t('购物车是空的')}${e && html`<button class="btn sm warn" data-act="cancel" data-no="${e.orderNo}">${t('取消订单')}</button>`}</li>`);
  }
  ls.forEach((l, i) => {
    const li = ul.children[i], note = l.bad ? html`<p class="warn-t">${l.bad}<button data-act="fix" data-sku="${l.skuId}" data-n="${l.max}">${l.max ? t('改成 {n} 件', { n: l.max }) : t('移除')}</button></p>` : l.moved ? html`<p class="warn-t ok">${t('价格变了')} <s>${yuan(l.price)}</s> ${yuan(l.now)}</p>` : '';
    put($('[data-sub]', li), yuan(l.sub)); const el = $('[data-note]', li); if (el.dataset.s !== String(note)) { el.dataset.s = String(note); put(el, note); }
  });
  drawSteps(ul); const sv = saving(), no = !sv.coded && codeNow() && n > 0 ? lack(coupon(), nearText) : '', code = no && html`<p class="near">${t('优惠码')} ${codeNow()}　${no}</p>`, hint = sv.cut > 0 ? html`${code}${sv.auto > 0 && html`<p><span>${sv.deal ? dealText(sv.deal) : t('优惠')}</span><b class="num">−${yuan(sv.auto)}</b></p>`}${sv.coded > 0 && html`<p><span>${codeNow()}${sv.code && `　${dealText(sv.code)}`}</span><b class="num">−${yuan(sv.coded)}</b></p>`}` : code ? code : sv.near && n > 0 && nearText(sv.near) ? html`<p class="near">${nearText(sv.near)}</p>` : '';
  patch($('.cart-save', box), hint); $('.cart-save', box).hidden = !hint;
  patch($('.cart-foot', box), html`<button class="bagbox" data-act="cart-toggle" aria-label="${t('购物车')} ${n}" aria-expanded="${String(up)}">${icon('bag')}<span class="dot">${n}</span></button><div class="sum"><small>${t('共 {n} 件', { n })}</small><b class="num">${yuan(total())}</b></div><button class="btn ${lock.busy ? 'busy' : ''}" data-act="checkout" ${raw(!n || blocked() || lock.busy ? 'disabled' : '')}>${paused() ? t('暂停接单') : e ? t('去保存') : easy ? t('下单') : t('去结算')}</button><a class="to-mine" href="#/orders" aria-label="${t('我的订单')}">${icon('slip')}<small>${easy ? t('取货码') : t('订单')}</small></a>`); box.classList.toggle('bad', ls.some((l) => l.bad));
  if (had >= 0 && n !== had) bump($('.bagbox .dot', box));
  had = n;
}
export const wire = (items) => items.map(({ skuId, qty, price }) => ({ skuId, qty, price }));
/** 向服务端要最新报价。只是预览，失败不打扰；提交时服务端会再算一次 */
export async function loadQuote() {
  const my = ++seq, e = getEditing(), items = wire(active().items);
  if (!items.length) { quote = null; return; }
  try {
    const code = codeNow(), r = await api('POST', '/api/quote', { items, ...(code && { code }), ...(e ? { orderNo: e.orderNo, pickupCode: e.pickupCode } : { eventId: S.event }) }, visitor());
    if (my !== seq) return;
    quote = r; if (code === codeNow()) heard(r.coupon);
  } catch (err) {
    if (my !== seq || err.code !== 'SKU_NOT_FOUND') return;
    return changeCart((c) => { c.items = c.items.filter((i) => i.skuId !== err.skuId); });
  }
  drawCart(); watchers.forEach((fn) => fn());
}
const watchers = new Set();
export const onQuote = (fn) => watchers.add(fn);
onCart(() => { drawCart(); clearTimeout(timer); timer = setTimeout(loadQuote, 220); }); // 连点时只在停下来后问一次
onRoute(() => drawCart());
wide.addEventListener('change', drawCart);
shade.addEventListener('click', () => go('#/'));
/** 首次取到商品后调用：购物车里可能有东西已经变了 */
export const startCart = () => { drawCart(); loadQuote(); };

/* 头部的高度会随屏幕和场次条变，量出来给吸顶的购物车用 */
const head = $('#shead');
new ResizeObserver(() => document.documentElement.style.setProperty('--head', head.offsetHeight + 'px')).observe(head);

export const cartActs = {
  'cart-open'() { store.set('cartFold', false); drawCart(); },
  'cart-close'() { if (wide.matches) { store.set('cartFold', true); if (route().a === 'cart') go('#/'); drawCart(); if (!calm) tab.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 300, easing: OUT }); } else go('#/'); },
  'cart-toggle'() { if (!wide.matches) go(route().a === 'cart' ? '#/' : '#/cart'); },
  'cart-clear'() {
    const old = active().items;
    changeCart((c) => { c.items = []; });
    if (route().a === 'cart') go('#/');
    toast(t('已清空'), false, { label: t('撤销'), run: () => changeCart((c) => { if (!c.items.length) c.items = old; }) });
  },
  fix(b) { const id = Number(b.dataset.sku), n = Number(b.dataset.n); if (!n) return removeSku(id); changeCart((c) => { const x = c.items.find((i) => i.skuId === id); if (x) x.qty = n; }); },
  checkout: () => go('#/checkout'),
};
