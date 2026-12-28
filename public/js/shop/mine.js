/* 我的订单：本机订单列表，以及用订单号或邮箱找回 */
import { $, html, icon, put, when, yuan } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { calm } from '/js/lib/motion.js';
import { fill, go, page, route, show, title } from '/js/shop/sheet.js';

export const STATUS = { pending: '待取货', picked_up: '已取货', cancelled: '已取消' };
export const getOrders = () => { const l = store.get('orders', []); return Array.isArray(l) ? l.filter((o) => o?.orderNo && Array.isArray(o.items)) : []; };
export const getOrder = (no) => getOrders().find((o) => o.orderNo === no);
export const dropOrder = (no) => store.set('orders', getOrders().filter((o) => o.orderNo !== no));
/** 自己取消的直接从列表里拿掉；摊主取消、超时取消的留着，让顾客知道发生了什么，看过再收起 */
export function saveOrder(o) {
  const rest = getOrders().filter((x) => x.orderNo !== o.orderNo);
  if (o.status === 'cancelled' && o.cancelBy === 'customer') return store.set('orders', rest);
  store.set('orders', [...rest, o].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100));
}
export async function syncOrder(o) {
  const { order } = await api('POST', '/api/orders/lookup', { orderNo: o.orderNo });
  if (getOrder(o.orderNo) || order.status !== 'cancelled') saveOrder(order);
  return order;
}
const here = () => ['order', 'orders'].includes(route().a);
export async function syncMine(no) {
  const todo = getOrders().filter((o) => (no ? o.orderNo === no : o.status === 'pending')).slice(0, 10), before = JSON.stringify(getOrders());
  await Promise.all(todo.map((o) => syncOrder(o).catch((e) => { if (e.status === 404) dropOrder(o.orderNo); }))); // 服务器上已经没有的，本机也不留
  if (todo.length && here() && JSON.stringify(getOrders()) !== before) show();
}

/* ---------- 列表 ---------- */
page('orders', 'side', () => {
  const list = getOrders(), typing = document.activeElement?.closest?.('#find');
  title('我的订单');
  if (typing && $('#mine')) return put($('#mine'), rows(list)); // 正在填找回的内容，别清掉
  fill(html`<section class="findbox"><h3>找回订单</h3><form id="find"><input name="q" required maxlength="100" placeholder="订单号或邮箱" aria-label="订单号或邮箱" autocomplete="email" autocapitalize="off" spellcheck="false"><button class="btn">查找</button></form><div id="found"></div></section><div id="mine">${rows(list)}</div>`);
});
const rows = (list) => html`${list.length > 0 && html`<h3 class="mine-h">这台设备上的</h3>`}<ul class="mine">${list.map((o) => html`<li class="${o.status}"><a href="#/order/${o.orderNo}"><span class="num">${o.pickupCode}</span><div><b>${o.status === 'cancelled' ? (o.cancelBy === 'expired' ? '超时未取，已取消' : '摊主取消了') : STATUS[o.status]}</b><small>${o.event?.name}</small><small>${o.items.reduce((n, i) => n + i.qty, 0)} 件　${when(o.createdAt).slice(5)}</small></div><b class="num">${yuan(o.totalAmount)}</b></a>${o.status === 'cancelled' && html`<button class="ico" data-act="dismiss" data-no="${o.orderNo}" aria-label="知道了，从列表移除">${icon('x')}</button>`}</li>`)}</ul>${list.length ? html`<button class="link-btn" data-act="forget">清除这台设备上的记录</button>` : html`<p class="mine-none">这台设备上还没有订单</p>`}`;

/* ---------- 找回 ---------- */
let mail = '';
const found = (h) => { const el = $('#found'); if (!el) return; put(el, h); if (!calm) el.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 260 }); };
const miss = (t) => found(html`<p class="err" role="alert">${t}</p>`);
async function find(q) {
  const r = await api('POST', '/api/orders/find', { q });
  if (r.kind === 'order') { saveOrder(r.order); return go('#/order/' + r.order.orderNo); }
  mail = r.email;
  if (r.kind === 'code') {
    found(html`<form id="mailcode"><p>验证码已发到 <b class="sel">${mail}</b>，30 分钟内有效。没收到就看看垃圾箱，或核对邮箱有没有写错。</p><div class="codes"><input name="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="6 位验证码" aria-label="验证码"><button class="btn">查看订单</button></div><p class="err" role="alert"></p></form>`);
    return $('#mailcode input').focus();
  }
  if (!r.orders.length) return miss('这个邮箱没有订单，看看是不是写错了');
  found(html`<p>这个邮箱有 ${r.orders.length} 笔订单</p><ul class="hints">${r.orders.map((o) => html`<li><b>${o.event}</b><span>${STATUS[o.status]}　${when(o.createdAt).slice(5)}</span><small class="num">${o.tail}</small></li>`)}</ul>
    <form id="mailpick"><p>输入取件码，打开对应的那笔</p><div class="codes"><input name="code" required inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" placeholder="4 位取件码" aria-label="取件码"><button class="btn">打开</button></div><p class="err" role="alert"></p></form><p class="mute">取件码也不记得，到摊位报邮箱，一样能取。</p>`);
}
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (!['find', 'mailcode', 'mailpick'].includes(f.id)) return;
  e.preventDefault();
  const err = $('.err', f), btn = $('.btn', f);
  if (err) err.textContent = '';
  busy(btn, async () => {
    try {
      if (f.id === 'find') await find(f.q.value.trim());
      if (f.id === 'mailcode') {
        const { orders } = await api('POST', '/api/orders/find/code', { email: mail, code: f.code.value });
        orders.forEach(saveOrder);
        document.activeElement?.blur?.(); show(true); toast(orders.length ? `找到 ${orders.length} 笔` : '这个邮箱没有订单', !orders.length);
      }
      if (f.id === 'mailpick') { const { order } = await api('POST', '/api/orders/find/pickup', { email: mail, pickupCode: f.code.value }); saveOrder(order); go('#/order/' + order.orderNo); }
    } catch (x) { if (err) { err.textContent = x.message; f.code?.select(); } else miss(x.message); }
  });
});
export const mineActs = {
  dismiss(b) { dropOrder(b.dataset.no); show(); },
  async forget() {
    const live = getOrders().some((o) => o.status === 'pending');
    if (!(await ask({ title: '清除记录？', body: live ? '还有没取的订单。清除后要用订单号或邮箱找回' : '', ok: '清除', danger: true }))) return;
    store.del('orders'); store.del('editing'); show(true);
  },
};
