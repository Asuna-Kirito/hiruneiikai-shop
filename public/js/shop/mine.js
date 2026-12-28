/* 我的订单：本机订单列表。每笔可以修改、取消；没找到的点最下面的问号，用订单号和邮箱核对 */
import { $, html, icon, put, when, yuan } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { calm } from '/js/lib/motion.js';
import { t, tx } from '/js/lib/i18n.js';
import { empty, fill, go, page, route, show, title } from '/js/shop/sheet.js';

export const STATUS = { pending: t('待取货'), picked_up: t('取货完成'), cancelled: t('已取消') };
export const why = (o) => (o.status !== 'cancelled' ? STATUS[o.status] : o.cancelBy === 'expired' ? t('超时未取，已取消') : o.cancelBy === 'admin' ? t('摊主取消了') : STATUS.cancelled);
export const getOrders = () => { const l = store.get('orders', []); return Array.isArray(l) ? l.filter((o) => o?.orderNo && Array.isArray(o.items)) : []; };
export const getOrder = (no) => getOrders().find((o) => o.orderNo === no);
/** 移除的只留编号，不再显示。摊主误点“已取”又撤回时，这笔要能自己回来 */
export const getGone = () => { const l = store.get('gone', []); return Array.isArray(l) ? l.filter((o) => o?.orderNo) : []; };
const setGone = (l) => store.set('gone', l.slice(0, 30));
export async function syncGone(o) {
  const { order } = await api('POST', '/api/orders/lookup', { orderNo: o.orderNo });
  if (order.status !== 'pending') return;
  setGone(getGone().filter((x) => x.orderNo !== o.orderNo)); saveOrder(order);
  toast(t('这笔还没取，已放回你的订单'), false, { label: t('看看'), run: () => go('#/order/' + order.orderNo) });
  if (here()) show();
}
export const dropOrder = (no) => store.set('orders', getOrders().filter((o) => o.orderNo !== no));
/** 自己取消的直接从列表里拿掉；摊主取消、超时取消的留着，让顾客知道发生了什么，看过再收起 */
export function saveOrder(o) {
  const old = getOrder(o.orderNo), rest = getOrders().filter((x) => x.orderNo !== o.orderNo);
  if (o.status === 'cancelled' && o.cancelBy === 'customer') return store.set('orders', rest);
  store.set('orders', [...rest, { ...o, seen: old?.note === o.note ? old?.seen : !o.note }].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100));
}
export async function syncOrder(o) {
  const { order } = await api('POST', '/api/orders/lookup', { orderNo: o.orderNo }), old = getOrder(o.orderNo);
  if (old || order.status !== 'cancelled') saveOrder(order);
  // 摊主动过这笔：缺货拿掉了、或者取消了，要主动说一声
  if (old?.status === 'pending' && order.note && order.note !== old.note) toast(order.status === 'cancelled' ? t('摊主取消了你的订单') : t('摊主改了你的订单'), true, { label: t('看看'), run: () => go('#/order/' + order.orderNo) });
  return order;
}
const here = () => ['order', 'orders'].includes(route().a);
export async function syncMine(no) {
  const todo = getOrders().filter((o) => (no ? o.orderNo === no : o.status === 'pending' || (o.status === 'picked_up' && Date.now() - o.pickedUpAt < 3 * 864e5))).slice(0, 10), before = JSON.stringify(getOrders());
  await Promise.all(todo.map((o) => syncOrder(o).catch((e) => { if (e.status === 404) dropOrder(o.orderNo); }))); // 服务器上已经没有的，本机也不留
  if (!no) for (const g of getGone().filter((x) => Date.now() - x.at < 3 * 864e5).slice(0, 5)) await syncGone(g).catch((e) => { if (e.status === 404) setGone(getGone().filter((x) => x.orderNo !== g.orderNo)); });
  if (todo.length && here() && JSON.stringify(getOrders()) !== before) show();
}

/* ---------- 列表 ---------- */
page('orders', 'side', () => {
  const list = getOrders();
  title(t('我的订单'));
  fill(list.length ? html`<ul class="mine">${list.map(row)}</ul>` : empty(t('还没有订单'), html`<button class="btn" data-act="close">${t('去逛逛')}</button>`),
    html`<a class="lost" href="#/find">${icon('help')}<span>${t('没找到你的订单？')}</span></a>${list.length > 0 && html`<button class="lost" data-act="forget">${t('清除记录')}</button>`}`);
});
const row = (o) => { const p = o.status === 'pending', n = o.items.reduce((s, i) => s + i.qty, 0); return html`<li class="${o.status}" data-no="${o.orderNo}"><a href="#/order/${o.orderNo}"><span class="num code-s">${o.pickupCode}</span><div><b>${o.status === 'picked_up' && icon('check')}${why(o)}</b><small>${tx(o.event?.name)}　${t('共 {n} 件', { n })}</small><small>${o.status === 'picked_up' ? when(o.pickedUpAt).slice(5) : when(o.createdAt).slice(5)}</small></div><b class="num">${yuan(o.totalAmount)}</b></a>
  ${o.note && !o.seen && html`<p class="told"><b>${t('摊主留言')}</b>${o.note}</p>`}<div class="acts">${p ? html`<button data-act="edit" data-no="${o.orderNo}">${icon('edit')}${t('修改')}</button><button data-act="cancel" data-no="${o.orderNo}">${icon('x')}${t('取消订单')}</button>` : html`<button data-act="dismiss" data-no="${o.orderNo}">${icon('trash')}${t('从列表移除')}</button>`}</div></li>`; };

/* ---------- 没找到订单 ---------- */
let mail = '';
page('find', 'side', (no, first) => {
  title(t('找回订单'));
  if (!first && $('#find')) return; // 正在填，别清掉
  fill(html`<form id="find" class="lookup"><p>${t('填下单时的订单号和邮箱，核对上就能打开。只记得其中一个也可以试试。')}</p><label>${t('订单号')}<input name="no" maxlength="40" placeholder="260101-7K3M9Q" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${no}"></label><label>${t('邮箱')}<input name="email" type="email" inputmode="email" maxlength="100" placeholder="name@example.com" autocomplete="email" autocapitalize="off" spellcheck="false"></label><p class="err" role="alert"></p><button class="btn wide">${t('查找')}</button></form><div id="found"></div>`, html`<a class="lost" href="#/orders">${icon('left')}<span>${t('我的订单')}</span></a>`);
});
const found = (h) => { const el = $('#found'); if (!el) return; put(el, h); if (!calm) el.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 260 }); };
async function find(f) {
  const r = await api('POST', '/api/orders/find', { orderNo: f.no.value.trim(), email: f.email.value.trim(), lang: document.documentElement.lang });
  if (r.kind === 'order') { saveOrder(r.order); return go('#/order/' + r.order.orderNo); }
  mail = r.email;
  if (r.kind === 'code') {
    found(html`<form id="mailcode" class="lookup"><p>${t('验证码已发到这个邮箱，30 分钟内有效。没收到就看看垃圾箱，或核对邮箱有没有写错。')}<br><b class="sel">${mail}</b></p><div class="codes"><input name="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="${t('6 位验证码')}" aria-label="${t('6 位验证码')}"><button class="btn">${t('查看订单')}</button></div><p class="err" role="alert"></p></form>`);
    return $('#mailcode input').focus();
  }
  if (!r.orders.length) throw new Error(t('这个邮箱没有订单，看看是不是写错了'));
  found(html`<p>${t('这个邮箱有 {n} 笔订单', { n: r.orders.length })}</p><ul class="hints">${r.orders.map((o) => html`<li><b>${tx(o.event)}</b><span>${STATUS[o.status]}　${when(o.createdAt).slice(5)}</span><small class="num">${o.tail}</small></li>`)}</ul>
    <form id="mailpick" class="lookup"><p>${t('输入取件码，打开对应的那笔')}</p><div class="codes"><input name="code" required inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" placeholder="${t('4 位取件码')}" aria-label="${t('4 位取件码')}"><button class="btn">${t('打开')}</button></div><p class="err" role="alert"></p></form><p class="mute">${t('取件码也不记得，到摊位报邮箱，一样能取。')}</p>`);
}
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (!['find', 'mailcode', 'mailpick'].includes(f.id)) return;
  e.preventDefault();
  const err = $('.err', f);
  err.textContent = '';
  busy($('.btn', f), async () => {
    try {
      if (f.id === 'find') await find(f);
      if (f.id === 'mailcode') {
        const { orders } = await api('POST', '/api/orders/find/code', { email: mail, code: f.code.value });
        orders.forEach(saveOrder); go('#/orders'); toast(t('找到 {n} 笔', { n: orders.length }));
      }
      if (f.id === 'mailpick') { const { order } = await api('POST', '/api/orders/find/pickup', { email: mail, pickupCode: f.code.value }); saveOrder(order); go('#/order/' + order.orderNo); }
    } catch (x) { if (f.id === 'find') found(''); err.textContent = x.message; f.code?.select?.(); }
  });
});
export const mineActs = {
  dismiss(b) { const o = getOrder(b.dataset.no); if (o) setGone([{ orderNo: o.orderNo, watchKey: o.watchKey, at: Date.now() }, ...getGone()]); dropOrder(b.dataset.no); show(); },
  async forget() {
    const live = getOrders().some((o) => o.status === 'pending');
    if (!(await ask({ title: t('清除记录？'), body: live ? t('还有没取的订单。清除后要用订单号和邮箱找回') : '', ok: t('清除'), danger: true }))) return;
    store.del('orders'); store.del('gone'); store.del('editing'); show(true);
  },
};
