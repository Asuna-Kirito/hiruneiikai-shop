import { $, $$, api, ask, busy, calm, canStore, conf, copy, cost, decorate, hd, html, icon, lightbox, live, navs, notice, patchStock, pic, put, raw, refreshSite, renderPromo, reveal, small, soldOut, store, tile, toast, uid, visitorId, when, word, yuan } from '/common.js';

const view = $('#view'), sheet = $('#sheet'), sbody = $('#sbody'), sfoot = $('#sfoot'), stop = $('#stop');
const STATUS = { pending: '待取件', picked_up: '已取件', cancelled: '已取消' };
let products = null, failed = null;
let pick = { pid: 0, sku: 0, qty: 1 };
let filter = { q: '', cat: '', sort: '' };
try { filter = { ...filter, ...JSON.parse(sessionStorage.shop || '{}') }; } catch {}
const keepFilter = () => { try { sessionStorage.shop = JSON.stringify(filter); } catch {} }; // 去主页再回来，筛选还在
const SORTS = { '': '推荐', new: '最新', low: '价格低', high: '价格高' };
const FAV = '♥';
const getFav = () => { const l = store.get('fav', []); return Array.isArray(l) ? l : []; };

/* 摊位码：扫摊位二维码进来时带着 ?k=，记下来，下单时一起发 */
const boothParam = new URLSearchParams(location.search).get('k');
if (boothParam) { store.set('booth', boothParam.slice(0, 40)); history.replaceState(history.state, '', location.pathname + location.hash); }
let quote = null, quoteSeq = 0;
let submitting = false, justMade = '';

/* ---------- 购物车：改单时用独立的一份，不动原购物车 ---------- */
const clean = (c) => (c && Array.isArray(c.items) ? { ...c, items: c.items.filter((i) => i && Number.isInteger(i.skuId) && Number.isInteger(i.qty) && i.qty > 0 && i.qty < 100 && Number.isInteger(i.price)) } : null);
const getCart = () => clean(store.get('cart')) || { items: [], key: '' }; // 数据被改坏也不会让页面打不开
const getEditing = () => { const e = clean(store.get('editing')); return e?.orderNo ? e : null; };
const active = () => getEditing() || getCart();
const saveActive = (c) => store.set(getEditing() ? 'editing' : 'cart', c);
const label = {
  get: () => getEditing()?.customerLabel ?? store.get('customerLabel', ''),
  set: (v) => { const e = getEditing(); if (e) store.set('editing', { ...e, customerLabel: v }); else store.set('customerLabel', v); },
};
let warned = false;
function changeCart(fn) {
  const c = active();
  fn(c);
  c.key = ''; // 内容变了就是另一笔订单，换新的幂等键；只确认新价格时不走这里
  if (!saveActive(c) && !warned) { warned = true; toast('浏览器不让保存数据，提交前别刷新', true); }
  frame();
}
const inCart = (pid) => active().items.reduce((n, i) => n + (i.productId === pid ? i.qty : 0), 0);
const findSku = (id) => { for (const p of products || []) { const s = p.skus.find((x) => x.id === id); if (s) return [p, s]; } return []; };
/** 返回 'ok' | 'full' | 'gone' */
function addSku(skuId, qty) {
  const [p, s] = findSku(skuId);
  if (!s || s.stock === 0) return 'gone';
  let full = false;
  changeCart((c) => {
    const it = c.items.find((i) => i.skuId === s.id);
    if (!it && c.items.length >= 50) { full = true; return; }
    const others = c.items.reduce((n, i) => n + (i.productId === p.id && i.skuId !== s.id ? i.qty : 0), 0);
    const max = Math.min((p.limit || conf.rules?.maxQty || 99) - others, 99, getEditing() ? 99 : s.stock ?? 99), want = (it?.qty || 0) + qty;
    full = want > max;
    if (max < 1) return;
    if (it) it.qty = Math.max(it.qty, Math.min(want, max));
    else c.items.push({ skuId: s.id, productId: p.id, name: p.name, spec: s.specName, image: p.images[0] || '', price: s.price, qty: Math.min(qty, max) });
  });
  navigator.vibrate?.(12);
  return full ? 'full' : 'ok';
}

/* ---------- 本机订单 ---------- */
const getOrders = () => { const l = store.get('orders', []); return Array.isArray(l) ? l.filter((o) => o?.orderNo && Array.isArray(o.items)) : []; };
function saveOrder(o) {
  store.set('orders', [...getOrders().filter((x) => x.orderNo !== o.orderNo), o].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100));
}
async function syncOrder(o) {
  const r = await api('POST', '/api/orders/lookup', { orderNo: o.orderNo, pickupCode: o.pickupCode });
  saveOrder(r.order);
  return r.order;
}
async function syncMine(no) {
  const todo = getOrders().filter((o) => (no ? o.orderNo === no : o.status === 'pending')).slice(0, 10);
  await Promise.all(todo.map((o) => syncOrder(o).catch(() => {})));
  if (todo.length && ['order', 'orders'].includes(route().a)) showSheet();
}

/* ---------- 没有结果的提交：刷新、断网、杀掉浏览器之后都能找回 ---------- */
const getSent = () => store.get('sent', {});
const setSent = (key, on) => { const s = getSent(); if (on) s[key] = Date.now(); else delete s[key]; store.set('sent', s); };
let recovering = false;
async function recover() {
  if (recovering || submitting) return;
  recovering = true;
  try {
    for (const [key, at] of Object.entries(getSent())) {
      const { order } = await api('POST', '/api/orders/recover', { idempotencyKey: key });
      if (order) {
        saveOrder(order);
        if (getCart().key === key) store.set('cart', { items: [], key: '' });
        setSent(key, false);
        frame();
        toast('刚才的订单已提交成功');
        justMade = order.orderNo;
        go('#/order/' + order.orderNo);
      } else if (Date.now() - at > 60000) setSent(key, false); // 一分钟后仍不存在，说明确实没提交上
    }
  } catch { /* 还没恢复网络，下次再试 */ } finally { recovering = false; }
}

/* ---------- 路由：列表常驻，其余都是抽屉 ---------- */
const route = () => { const [, a = '', b = ''] = location.hash.replace(/^#/, '').split('/'); let id = b; try { id = decodeURIComponent(b); } catch {} return { a, b: id }; };
let pushed = false; // 抽屉是从本页列表打开的，关闭时可以直接后退
function go(hash) {
  if (hash === location.hash) return showSheet();
  if (hash === '#/') return closeSheet();
  if (route().a) location.replace(hash); // 抽屉之间互相替换，返回键永远回到列表
  else { pushed = true; location.hash = hash; }
}
function closeSheet() {
  if (!route().a) return;
  if (pushed) { pushed = false; history.back(); } else location.replace('#/');
}
addEventListener('hashchange', () => { if (!route().a) pushed = false; showSheet(true); const { a, b } = route(); if (a === 'order' || a === 'orders') syncMine(b); });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href*="#/"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  go(a.hash);
});

const PAGES = { p: ['mid', pageDetail], cart: ['side', () => pageCart()], orders: ['side', pageOrders], order: ['slip', pageOrder], find: ['side', pageFind] };
function showSheet(fresh = false) {
  const { a, b } = route();
  frame();
  const page = PAGES[a];
  if (!page) return hideSheet();
  const was = sheet.dataset.at;
  sheet.dataset.at = a + '/' + b;
  sheet.dataset.kind = page[0];
  const top = was === sheet.dataset.at ? sbody.scrollTop : 0;
  page[1](b, fresh);
  sbody.scrollTop = top;
  if (!sheet.open) {
    sheet.showModal();
    sheet.focus({ preventScroll: true });
    document.documentElement.style.overflow = 'hidden';
    const wide = innerWidth >= 760;
    if (!calm) sheet.animate([wide && page[0] !== 'side' ? { transform: 'scale(.96)', opacity: 0 } : { transform: wide ? 'translateX(100%)' : 'translateY(100%)' }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.16,1,.3,1)' });
  }
}
async function hideSheet() {
  if (!sheet.open || sheet.dataset.at === '') return;
  sheet.dataset.at = '';
  const wide = innerWidth >= 760, side = sheet.dataset.kind === 'side';
  const from = getComputedStyle(sheet).transform;
  if (!calm) await sheet.animate([{ transform: from }, wide && !side ? { transform: 'scale(.97)', opacity: 0 } : { transform: wide ? 'translateX(100%)' : 'translateY(100%)' }], { duration: 200, easing: 'ease-in' }).finished.catch(() => {});
  if (sheet.dataset.at !== '') return; // 关闭途中又打开了别的
  sheet.close(); sheet.style.transform = '';
  document.documentElement.style.overflow = '';
}
sheet.tabIndex = -1;
sheet.addEventListener('cancel', (e) => { if (e.target === sheet) { e.preventDefault(); if (!submitting) closeSheet(); } });
// 连按两次 Esc 时浏览器会强行关闭，这里补上收尾，不然页面会锁着不能滚
sheet.addEventListener('close', () => { document.documentElement.style.overflow = ''; if (sheet.dataset.at) { sheet.dataset.at = ''; closeSheet(); } });
sheet.addEventListener('click', (e) => { // 点背后遮罩关闭
  if (e.target !== sheet || submitting) return;
  const r = sheet.getBoundingClientRect();
  if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) closeSheet();
});
for (const el of [$('#grab'), stop]) el.addEventListener('pointerdown', (e) => { // 下拉关闭
  if (innerWidth >= 760 || e.target.closest('button,a') || submitting) return;
  const y0 = e.clientY, t0 = e.timeStamp;
  let y = 0;
  el.setPointerCapture(e.pointerId);
  const move = (m) => { y = Math.max(0, m.clientY - y0); sheet.style.transform = `translateY(${y}px)`; };
  const end = (u) => {
    el.removeEventListener('pointermove', move);
    if (y > 120 || y / (u.timeStamp - t0) > .6) return closeSheet();
    sheet.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 250, easing: 'cubic-bezier(.16,1,.3,1)' });
    sheet.style.transform = '';
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end, { once: true }); el.addEventListener('pointercancel', end, { once: true });
});

/* ---------- 外框 ---------- */
let lastCount = -1;
function frame() {
  const { a } = route();
  const n = active().items.reduce((s, i) => s + i.qty, 0);
  const bump = lastCount >= 0 && n !== lastCount, dot = n > 0 && html`<span class="dot ${bump ? 'bump' : ''}">${n}</span>`;
  navs({ cart: 'cart', orders: 'orders', order: 'orders', find: 'orders' }[a] || 'shop', n, bump, true);
  const mini = $('#mini'); if (mini) put(mini, html`${icon('bag')}${dot}`);
  lastCount = n;
  const e = getEditing();
  $('#editing').hidden = !e;
  if (e) put($('#editing'), html`<span>改单 <b class="num">${e.pickupCode}</b></span><button data-act="edit-quit">放弃</button>`);
  $$('.tile').forEach((t) => drawQuick(t));
}
const empty = (t, act = '') => html`<div class="empty"><img src="/img/halo.svg" alt=""><p>${t}</p>${act}</div>`;
const top = (t, extra = '') => put(stop, html`<h2>${t}</h2>${extra}<button class="ico" data-act="close" aria-label="关闭">${icon('x')}</button>`);
const qtyBox = (n, max, attrs = '', trash = false) => html`<div class="qty" role="group" aria-label="数量"><button data-act="qty" data-d="-1" ${raw(attrs)} aria-label="${trash && n <= 1 ? '移除' : '减少'}" ${raw(n <= 1 && !trash ? 'disabled' : '')}>${icon(trash && n <= 1 ? 'trash' : 'minus')}</button><output>${n}</output><button data-act="qty" data-d="1" ${raw(attrs)} aria-label="增加" ${raw(n >= max ? 'disabled' : '')}>${icon('plus')}</button></div>`;

/* ---------- 列表 ---------- */
function drawList() {
  keepFilter();
  if (!products) return put(view, failed ? empty(failed, html`<button class="btn" data-act="reload">重试</button>`) : html`<div class="grid" aria-busy="true">${Array(8).fill(html`<div class="ghost"></div>`)}</div>`);
  if (!products.length) return put(view, empty('还没有制品'));
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))], fav = new Set(getFav());
  if (filter.cat && filter.cat !== FAV && !cats.includes(filter.cat)) filter.cat = '';
  if (!$('#list')) {
    put(view, html`${hd('商店', 'SHOP')}<div class="tools"><label class="find">${icon('search')}<input id="q" type="search" value="${filter.q}" placeholder="搜索" aria-label="搜索" enterkeyhint="search" autocomplete="off"></label>
      <select class="sort" id="sort" aria-label="排序">${Object.entries(SORTS).map(([k, v]) => html`<option value="${k}" ${raw(k === filter.sort ? 'selected' : '')}>${v}</option>`)}</select><div class="chips" id="chips"></div></div><div id="list"></div>`);
    reveal(view);
  }
  put($('#chips'), html`${['', ...cats].map((c) => html`<button class="chip" data-act="cat" data-c="${c}" aria-pressed="${String(c === filter.cat)}">${c || '全部'}</button>`)}<button class="chip" data-act="cat" data-c="${FAV}" aria-pressed="${String(filter.cat === FAV)}">${icon('heart')}喜欢</button>`);
  const k = filter.q.trim().toLowerCase(), low = (p) => Math.min(...p.skus.map((s) => s.price));
  const hit = products.filter((p) => (!filter.cat || (filter.cat === FAV ? fav.has(p.id) : p.category === filter.cat)) && (!k || (p.name + ' ' + p.category + ' ' + p.skus.map((s) => s.specName).join(' ')).toLowerCase().includes(k)));
  const by = { new: (a, b) => b.createdAt - a.createdAt || b.id - a.id, low: (a, b) => low(a) - low(b), high: (a, b) => low(b) - low(a) }[filter.sort];
  if (by) hit.sort(by);
  hit.sort((a, b) => soldOut(a) - soldOut(b)); // 售罄的排最后
  put($('#list'), hit.length ? html`<div class="grid">${hit.map((p) => card(p, fav))}</div>` : empty(filter.cat === FAV && !k ? '还没有喜欢的' : '没有找到'));
  $$('.tile').forEach((t) => drawQuick(t));
}
const card = (p, fav = new Set(getFav())) => tile(p, html`<button class="fav" data-act="fav" data-id="${p.id}" aria-pressed="${String(fav.has(p.id))}" aria-label="喜欢 ${p.name}">${icon('heart')}</button>${soldOut(p) ? '' : html`<button class="quick" data-act="quick" data-id="${p.id}"></button>`}`);
function drawQuick(t) {
  const b = $('.quick', t);
  if (!b) return;
  const n = inCart(Number(t.dataset.pid));
  if (b.dataset.n === String(n)) return;
  b.dataset.n = n;
  b.classList.toggle('has', n > 0);
  b.setAttribute('aria-label', n ? `加入购物车，已有 ${n} 件` : '加入购物车');
  put(b, html`<span>${n || icon('plus')}</span>`);
}

/* ---------- 详情 ---------- */
function also(p) {
  const l = (products || []).filter((x) => x.id !== p.id && !soldOut(x)).sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 8);
  return l.length > 0 && html`<section class="also"><h2>再看看</h2><div>${l.map((x) => tile(x))}</div></section>`;
}
let gone = null;
async function pageDetail(idText) {
  const id = Number(idText);
  if (!products && !failed) { top(''); put(sbody, html`<div class="ghost"></div>`); return put(sfoot, ''); }
  let p = (products || []).find((x) => x.id === id);
  if (!p) {
    if (gone?.id !== id) {
      top(''); put(sbody, html`<div class="ghost"></div>`); put(sfoot, '');
      let got;
      try { got = (await api('GET', '/api/products/' + id)).product; } catch (e) {
        if (sheet.dataset.at === 'p/' + idText) put(sbody, empty(e.status === 404 ? '制品不存在' : e.message, html`<button class="btn" data-act="${e.status === 404 ? 'close' : 'reload'}">${e.status === 404 ? '返回' : '重试'}</button>`));
        return;
      }
      if (sheet.dataset.at !== 'p/' + idText) return;
      gone = got;
    }
    p = gone;
  } else gone = null;

  const on = p.status === 'on';
  if (pick.pid !== id || !p.skus.some((s) => s.id === pick.sku)) pick = { pid: id, sku: (p.skus.find((s) => s.stock !== 0) || p.skus[0]).id, qty: 1 };
  const sku = p.skus.find((s) => s.id === pick.sku);
  const max = Math.min(99, p.limit || conf.rules?.maxQty || 99, sku.stock ?? 99);
  pick.qty = Math.max(1, Math.min(pick.qty, max));
  const imgs = p.images.length ? p.images : [''];
  const old = $('.shots'), left = old?.dataset.id === String(id) ? old.scrollLeft : 0;
  top('', html`<a class="ico" href="#/cart" id="mini" aria-label="购物车"></a>`);
  put(sbody, html`<div class="duo"><div><div class="shots" data-id="${id}">${imgs.map((s, i) => html`<button data-act="zoom" data-i="${i}" aria-label="放大图片">${pic(s, p.name, i > 0)}</button>`)}</div>
      ${imgs.length > 1 && html`<div class="pips">${imgs.map((_, i) => html`<i class="${i ? '' : 'on'}"></i>`)}</div>`}</div>
    <div class="info"><h1>${p.name}</h1><span class="num">${cost(sku.price)}</span>
      <div class="skus" role="radiogroup" aria-label="规格">${p.skus.map((s) => html`<button class="sku" role="radio" data-act="sku" data-id="${s.id}" aria-checked="${String(s.id === sku.id)}" ${raw(on && s.stock === 0 ? 'disabled' : '')}>${s.specName}<span class="num">${cost(s.price)}</span></button>`)}</div>
      ${on && html`<p class="left">${[sku.stock > 0 && sku.stock <= 10 ? `剩 ${sku.stock} 件` : '', p.limit ? `每单限 ${p.limit} 件` : ''].filter(Boolean).join('　')}</p>`}${p.description && html`<p class="pre">${p.description}</p>`}</div></div>${also(p)}`);
  const shots = $('.shots');
  shots.scrollLeft = left;
  shots.onscroll = () => { const at = Math.round(shots.scrollLeft / shots.clientWidth); $$('.pips i').forEach((x, i) => x.classList.toggle('on', i === at)); };
  put(sfoot, on && sku.stock !== 0 ? html`${qtyBox(pick.qty, max)}<button class="btn" data-act="add">加入购物车</button>` : html`<button class="btn" disabled>${on ? '售罄' : '已下架'}</button>`);
  frame();
}

/* ---------- 购物车 ---------- */
function pageCart(_, refetch = true) {
  const c = active(), e = getEditing();
  top(e ? '修改订单' : '购物车');
  if (!c.items.length) {
    quote = null; quoteSeq++;
    put(sfoot, '');
    return put(sbody, empty(e ? '没有制品了' : '空空的', e ? html`<button class="btn warn" data-act="cancel" data-no="${e.orderNo}">取消订单</button>` : html`<button class="btn" data-act="close">去看看</button>`));
  }
  const q = new Map((quote?.items || []).map((i) => [i.skuId, i]));
  let total = 0, blocked = false;
  const rows = c.items.map((it) => {
    const s = q.get(it.skuId), same = s && s.qty === it.qty;
    const price = s ? s.price : it.price, sub = same && !s.problem ? s.subtotal : price * it.qty;
    const bad = s?.problem === 'OFF_SHELF' ? (s.lockedQty ? `已下架，最多留 ${s.lockedQty} 件` : '已下架') : s?.problem === 'LIMIT' && it.qty > s.maxQty ? `超出限购，最多 ${s.maxQty} 件` : s?.problem && it.qty > s.maxQty ? (s.maxQty ? `只剩 ${s.maxQty} 件` : '售罄') : '';
    if (bad) blocked = true; else total += sub;
    const moved = !bad && s && it.price !== s.price && it.qty > s.lockedQty;
    return html`<li class="line" data-sku="${it.skuId}">${pic(it.image, it.name)}<div><h3><a href="#/p/${it.productId}">${it.name}</a><span class="num">${yuan(sub)}</span></h3>
      <div class="row"><span>${it.spec}</span>${qtyBox(it.qty, s ? Math.max(s.maxQty, 1) : 99, `data-sku="${it.skuId}"`, true)}</div></div>
      ${bad && html`<p class="warn-t">${bad} <button data-act="fix" data-sku="${it.skuId}" data-n="${s.maxQty}" style="font-weight:700;min-height:32px;padding:0 8px">${s.maxQty ? `改成 ${s.maxQty} 件` : '移除'}</button></p>`}
      ${moved && html`<p class="warn-t ok">价格变动 <s>${yuan(it.price)}</s> ${yuan(s.price)}</p>`}</li>`;
  });
  const el = document.activeElement?.id === 'label' ? document.activeElement : null, caret = el?.selectionStart;
  if (!el) put(sbody, html`<ul id="lines"></ul><label class="who">称呼（选填）<input id="label" maxlength="20" autocomplete="off" enterkeyhint="done" value="${label.get()}"></label>`);
  put($('#lines'), rows);
  if (el && caret != null) el.setSelectionRange(caret, caret);
  const closed = !e && !conf.site.acceptingOrders;
  put(sfoot, html`<div class="sum"><span class="num">${yuan(total)}</span></div><button class="btn ${submitting ? 'busy' : ''}" data-act="submit" ${raw(blocked || closed || submitting ? 'disabled' : '')}>${closed ? '暂停接单' : e ? '保存' : '提交订单'}</button>`);
  if (refetch) loadQuote();
}
const wire = (items) => items.map(({ skuId, qty, price }) => ({ skuId, qty, price }));
async function loadQuote() {
  const seq = ++quoteSeq, e = getEditing(), items = wire(active().items);
  if (!items.length) return;
  try {
    const r = await api('POST', '/api/quote', { items, ...(e ? { orderNo: e.orderNo, pickupCode: e.pickupCode } : {}) });
    if (seq !== quoteSeq) return;
    quote = r;
  } catch (err) {
    if (seq !== quoteSeq) return;
    if (err.code === 'SKU_NOT_FOUND') { changeCart((c) => { c.items = c.items.filter((i) => i.skuId !== err.skuId); }); toast('有制品已不存在，已移除', true); return pageCart(); }
    return; // 报价只是预览，失败不打扰；提交时服务端会再算一次
  }
  if (route().a === 'cart' && !submitting) pageCart('', false);
}
async function submit() {
  if (submitting) return;
  if (!navigator.onLine) return toast('已离线，联网后再提交', true);
  submitting = true;
  document.activeElement?.blur?.();
  pageCart('', false);
  let next = '';
  try {
    for (let tries = 0; ;) {
      const c = active(), e = getEditing();
      if (!e && !c.key) { c.key = uid(); saveActive(c); } // 先存下来再发，刷新后重试仍是同一个键
      if (!e) setSent(c.key, true);
      const body = { items: wire(c.items), customerLabel: label.get().slice(0, 20), boothKey: store.get('booth', '') };
      try {
        const r = e
          ? await api('PUT', '/api/orders/' + encodeURIComponent(e.orderNo), { ...body, pickupCode: e.pickupCode, version: e.version })
          : await api('POST', '/api/orders', { ...body, idempotencyKey: c.key }, { 'X-Visitor-Id': visitorId() });
        if (!e) setSent(c.key, false);
        saveOrder(r.order);
        if (e) store.del('editing'); else store.set('cart', { items: [], key: '' });
        quote = null; quoteSeq++;
        justMade = r.order.orderNo;
        next = '#/order/' + r.order.orderNo;
        if (e) toast('已保存');
        break;
      } catch (err) {
        const unsure = err.status === 0 || err.status >= 500; // 不知道服务端收到没有
        if (!e && !unsure) setSent(c.key, false);
        if (!e && unsure && ++tries < 3) { await new Promise((ok) => setTimeout(ok, 700 * tries)); continue; } // 幂等，重发不会多单
        if (err.code === 'PRICE_CHANGED') {
          const ok = await ask({ title: '价格变了', ok: '按新价提交', cancel: '再看看', body: html`${err.changes.map((x) => html`${x.name} ${x.spec}  ${yuan(x.oldPrice)} → ${yuan(x.newPrice)}\n`)}合计 ${yuan(err.total)}` });
          if (!ok) break;
          const c2 = active();
          for (const x of err.changes) { const it = c2.items.find((i) => i.skuId === x.skuId); if (it) it.price = x.newPrice; }
          saveActive(c2); // 幂等键不变
          continue;
        }
        if (e && ['ORDER_CHANGED', 'ORDER_CLOSED', 'ORDER_NOT_FOUND'].includes(err.code)) {
          store.del('editing'); quote = null;
          await syncOrder(e).catch(() => {});
          next = '#/order/' + e.orderNo;
        }
        if (err.code === 'IDEMPOTENCY_MISMATCH') { c.key = ''; saveActive(c); }
        toast(unsure ? '没有收到回应，再点一次，不会重复下单' : err.message, true);
        break;
      }
    }
  } finally { submitting = false; }
  if (next) go(next); else if (route().a === 'cart') pageCart();
}

/* ---------- 订单 ---------- */
function pageOrder(no) {
  const o = getOrders().find((x) => x.orderNo === no);
  top('');
  put(sfoot, '');
  if (!o) return put(sbody, empty('这台设备没有这笔订单', html`<a class="btn" href="#/find/${no}">找回</a>`));
  const p = o.status === 'pending';
  put(sbody, html`<div class="slip ${p ? '' : 'shut'} ${justMade === no ? 'fresh' : ''}"><div class="ring"><span class="code" aria-label="取件码 ${o.pickupCode}">${o.pickupCode}</span></div>
    <p class="state">${p ? '到柜台报码取货' : o.cancelBy === 'expired' ? '超时未取，已取消' : STATUS[o.status]}</p><button class="no" data-act="copy-no" data-no="${no}"><span class="num">${no}</span>${icon('copy')}</button>
    ${p && conf.rules?.expireHours > 0 && html`<p class="keep">保留到 ${when(Math.max(o.createdAt, o.pendingSince || 0) + conf.rules.expireHours * 36e5).slice(5)}</p>`}
    <ul class="bill">${o.items.map((i) => html`<li><span>${i.name} <span class="mute">${i.spec} ×${i.qty}</span></span><span class="num">${yuan(i.price * i.qty)}</span></li>`)}<li><span class="mute">${[o.customerLabel, when(o.createdAt).slice(5)].filter(Boolean).join('　')}</span><span class="num">${yuan(o.totalAmount)}</span></li></ul>
    ${p && html`<div class="acts"><button class="btn soft sm" data-act="edit" data-no="${no}">修改</button><button class="btn warn sm" data-act="cancel" data-no="${no}">取消订单</button></div>`}</div>`);
  if (p) put(sfoot, html`<button class="btn" data-act="save-slip" data-no="${no}">${icon('save')}存成图片</button>`);
  justMade = '';
}
function pageOrders() {
  const list = getOrders();
  top('订单', html`<a class="ico" href="#/find" aria-label="找回订单">${icon('search')}</a>`);
  put(sbody, list.length ? html`<ul class="mine">${list.map((o) => html`<li><a class="${o.status}" href="#/order/${o.orderNo}"><span class="num">${o.pickupCode}</span><div><b>${STATUS[o.status]}</b><small>${o.items.map((i) => i.name + '×' + i.qty).join('、')}</small></div><span>${yuan(o.totalAmount)}</span></a></li>`)}</ul>`
    : empty('还没有订单', html`<a class="btn" href="#/find">找回订单</a>`));
  put(sfoot, list.length ? html`<button class="btn soft" data-act="forget">清除本机记录</button>` : '');
}
function pageFind(no, fresh) {
  if (!fresh && $('#find')) return; // 后台刷新时别清掉正在填的内容
  top('找回订单'); put(sfoot, '');
  put(sbody, html`<form id="find"><label class="who">订单号<input name="no" required value="${no}" placeholder="260101-7K3M9Q" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>
    <label class="who">取件码<input name="code" required inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="0000" autocomplete="off"></label><p class="err" role="alert"></p><button class="btn" style="width:100%">找回</button></form>`);
}
/** 把取件单画成图片。微信、iOS 里不能直接下载，所以弹出来让人长按保存 */
async function slipImage(o) {
  await Promise.all(['italic 700 40px', '700 32px', '500 34px'].map((f) => document.fonts?.load(f + ' Chakra'))).catch(() => {});
  const c = Object.assign(document.createElement('canvas'), { width: 900, height: 1040 + o.items.length * 56 }), g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, c.width, c.height);
  bg.addColorStop(0, '#ffc4dc'); bg.addColorStop(.45, '#dcd4fb'); bg.addColorStop(1, '#a5d8ff');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.fillRect(44, 44, c.width - 88, c.height - 88);
  const halo = new Image();
  await new Promise((r) => { halo.onload = halo.onerror = r; halo.src = '/img/halo-soft.svg'; });
  try { g.drawImage(halo, 120, 172, 660, 417); } catch {}
  const t = (s, x, y, font, color, align = 'center', max) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y, max); };
  const cn = '"PingFang SC","Microsoft YaHei",sans-serif';
  t(conf.site.circleName, 450, 130, `italic 700 44px Chakra,${cn}`, '#27336f');
  t(o.pickupCode, 450, 450, 'italic 700 220px Chakra', '#27336f');
  t('取件码', 450, 670, `700 38px ${cn}`, '#27336f');
  t(o.orderNo, 450, 726, '500 34px Chakra', '#5d6899');
  let y = 820;
  for (const i of o.items) { t(`${i.name} ${i.spec} ×${i.qty}`, 90, y, `30px ${cn}`, '#27336f', 'left', 560); t(yuan(i.price * i.qty), 810, y, '700 32px Chakra', '#27336f', 'right'); y += 56; }
  g.fillStyle = '#ff9cc3'; g.fillRect(90, y - 16, 720, 3);
  t(yuan(o.totalAmount), 810, y + 60, '700 54px Chakra', '#27336f', 'right');
  t(when(o.createdAt), 90, y + 54, '500 28px Chakra', '#5d6899', 'left');
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(URL.createObjectURL(b)) : no(new Error('生成失败，请截图'))), 'image/png'));
}

/* ---------- 操作 ---------- */
const acts = {
  close: closeSheet,
  reload: () => { failed = null; drawList(); load(); },
  cat: (b) => { filter.cat = b.dataset.c; drawList(); },
  fav(b) {
    const id = Number(b.dataset.id), l = getFav(), on = !l.includes(id);
    store.set('fav', on ? [id, ...l].slice(0, 300) : l.filter((x) => x !== id));
    b.setAttribute('aria-pressed', String(on));
    if (!on && filter.cat === FAV) drawList();
  },
  quick(b) {
    const p = products.find((x) => x.id === Number(b.dataset.id));
    const can = p.skus.filter((s) => s.stock !== 0);
    if (p.skus.length > 1) return go('#/p/' + p.id);
    const r = addSku(can[0]?.id, 1);
    if (r !== 'ok') toast(r === 'full' ? '已到上限' : '刚刚售罄', true);
  },
  sku: (b) => { pick.sku = Number(b.dataset.id); showSheet(); $(`.sku[data-id="${pick.sku}"]`)?.focus({ preventScroll: true }); },
  zoom: (b) => { const p = products?.find((x) => x.id === pick.pid) || gone; lightbox(p.images.length ? p.images : ['/img/placeholder.svg'], Number(b.dataset.i)); },
  qty(b) {
    const d = Number(b.dataset.d);
    if (!b.dataset.sku) { pick.qty += d; return showSheet(); }
    const id = Number(b.dataset.sku), it = active().items.find((i) => i.skuId === id);
    if (!it) return;
    if (it.qty + d < 1) return acts.remove(b);
    changeCart((c) => { const x = c.items.find((i) => i.skuId === id); x.qty = Math.min(99, x.qty + d); });
    pageCart();
    $(`.line[data-sku="${id}"] [data-d="${d}"]`)?.focus({ preventScroll: true });
  },
  add(b) {
    const r = addSku(pick.sku, pick.qty);
    if (r === 'gone') { toast('刚刚下架或售罄了', true); return load(); }
    if (r === 'full') return toast('已到上限', true);
    pick.qty = 1;
    b.classList.add('did'); put(b, html`${icon('check')}已加入`);
    setTimeout(() => { if (route().a === 'p') showSheet(); }, 900);
  },
  remove(b) {
    const id = Number(b.dataset.sku), at = active().items.findIndex((i) => i.skuId === id), it = active().items[at];
    const li = $(`.line[data-sku="${id}"]`);
    li?.classList.add('gone');
    changeCart((c) => { c.items.splice(at, 1); });
    setTimeout(() => { if (route().a === 'cart') pageCart(); }, 230);
    toast('已移除', false, { label: '撤销', run: () => { changeCart((c) => { if (!c.items.some((i) => i.skuId === id)) c.items.splice(at, 0, it); }); if (route().a === 'cart') pageCart(); } });
  },
  fix(b) {
    const n = Number(b.dataset.n);
    if (!n) return acts.remove(b);
    changeCart((c) => { const x = c.items.find((i) => i.skuId === Number(b.dataset.sku)); if (x) x.qty = n; });
    pageCart();
  },
  submit,
  'copy-no': (b) => copy(b.dataset.no),
  'save-slip': (b) => busy(b, async () => {
    try { const url = await slipImage(getOrders().find((x) => x.orderNo === b.dataset.no)); lightbox([url], 0, '长按图片保存'); setTimeout(() => URL.revokeObjectURL(url), 300000); } catch { toast('生成失败，请直接截图', true); }
  }),
  edit: (b) => busy(b, async () => {
    let o = getOrders().find((x) => x.orderNo === b.dataset.no);
    try { o = await syncOrder(o); } catch (e) { return toast(e.message, true); }
    if (o.status !== 'pending') { toast(STATUS[o.status] + '，不能改了', true); return showSheet(); }
    const items = [];
    for (const l of o.items) {
      const same = items.find((i) => i.skuId === l.skuId);
      if (same) same.qty += l.qty;
      else items.push({ ...l, price: findSku(l.skuId)[1]?.price ?? l.price }); // 只代表“现在看到的单价”
    }
    store.set('editing', { orderNo: o.orderNo, pickupCode: o.pickupCode, version: o.version, customerLabel: o.customerLabel, items });
    quote = null;
    go('#/cart');
  }),
  'edit-quit'() { const e = getEditing(); store.del('editing'); quote = null; if (e) go('#/order/' + e.orderNo); frame(); },
  async cancel(b) {
    const no = b.dataset.no, o = getOrders().find((x) => x.orderNo === no) || getEditing();
    if (!(await ask({ title: '取消订单？', body: '取件码会立刻失效', ok: '取消订单', cancel: '保留', danger: true }))) return;
    await busy(b, async () => {
      try {
        saveOrder((await api('POST', `/api/orders/${encodeURIComponent(no)}/cancel`, { pickupCode: o.pickupCode })).order);
        toast('已取消');
      } catch (e) { toast(e.message, true); await syncOrder(o).catch(() => {}); }
    });
    if (getEditing()?.orderNo === no && getOrders().find((x) => x.orderNo === no)?.status !== 'pending') { store.del('editing'); quote = null; }
    go('#/order/' + no);
  },
  async forget() {
    const live = getOrders().some((o) => o.status === 'pending');
    if (!(await ask({ title: '清除本机记录？', body: live ? '还有没取的订单，先记下取件码' : '', ok: '清除', danger: true }))) return;
    store.del('orders'); store.del('editing'); showSheet();
  },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) acts[b.dataset.act]?.(b); });
document.addEventListener('input', (e) => {
  if (e.target.id === 'label') label.set(e.target.value);
  if (e.target.id === 'q') { filter.q = e.target.value; drawList(); }
  if (e.target.id === 'sort') { filter.sort = e.target.value; drawList(); }
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'find') return;
  e.preventDefault();
  const f = e.target, err = $('.err', f);
  err.textContent = '';
  busy($('.btn', f), () => syncOrder({ orderNo: f.no.value, pickupCode: f.code.value }).then((o) => go('#/order/' + o.orderNo), (x) => { err.textContent = x.message; }));
});
addEventListener('storage', (e) => { // 多个标签页同步
  if (submitting || !['cart', 'editing', 'orders', null].includes(e.key)) return;
  quote = null; showSheet();
});

/* ---------- 数据 ---------- */
let shown = '';
async function load() {
  try {
    const next = (await api('GET', '/api/catalog')).products, key = JSON.stringify(next);
    failed = null;
    if (key === shown) return;
    const id = route().a === 'p' ? Number(route().b) : 0, now = (l) => JSON.stringify((l || []).find((x) => x.id === id));
    const same = !!products && id > 0 && sheet.open && now(products) === now(next);
    shown = key; products = next; gone = null;
    if (same) return drawList(); // 正在看的这件没变，不重画弹窗，免得打断滑图
  } catch (e) {
    if (products) return; // 已有内容就继续用旧的
    failed = e.message;
  }
  refreshView();
}
function refreshView() {
  drawList();
  const { a } = route();
  if (a === 'p') showSheet(); else if (a === 'cart' && !submitting) loadQuote();
}
const site = () => refreshSite().then(() => { chrome(); if (route().a === 'cart' && !submitting) pageCart('', false); }).catch(() => {});
function chrome() { put($('#brand'), word(conf.site.circleName)); notice($('#notice')); }

visitorId(); decorate();
chrome(); renderPromo(); drawList(); frame(); load();
if (!canStore()) toast('无痕模式下刷新会清空购物车', true);
showSheet(true);
if (['order', 'orders'].includes(route().a)) syncMine(route().b);
recover();
live({
  catalog: load, site,
  stock(d) {
    const hit = (products || []).filter((p) => p.skus.some((x) => x.id in d));
    if (!patchStock(products, d)) return;
    shown = JSON.stringify(products);
    // 只换受影响的格子；没开着这件商品就不碰弹窗，免得打断正在滑图的人
    for (const p of hit) $$(`#list .tile[data-pid="${p.id}"]`).forEach((t) => { const n = document.createElement('div'); put(n, card(p)); t.replaceWith(n.firstElementChild); });
    $$('#list .tile').forEach((t) => drawQuick(t));
    const { a, b } = route();
    if (a === 'p' && hit.some((p) => String(p.id) === b)) showSheet();
    if (a === 'cart' && !submitting && active().items.some((i) => i.skuId in d)) loadQuote();
  },
  resume: () => { recover(); syncMine(); },
  async order(keys) {
    const o = getOrders().find((x) => keys.includes(x.watchKey));
    if (!o || submitting) return;
    const now = await syncOrder(o).catch(() => null);
    if (!now) return;
    if (o.status === 'pending' && now.status === 'picked_up') toast('已取件，谢谢');
    if (['order', 'orders'].includes(route().a)) showSheet();
  },
});
