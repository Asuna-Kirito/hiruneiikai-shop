/* 断网取货：待取名单在这台设备上留一份。没网时照样查码、点取货，先记在本机，网一恢复自动补交 */
import { html, put, when, yuan } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { byProduct } from '/js/lib/goods.js';
import { ask, toast } from '/js/lib/ui.js';
import { api, ctx, rawApi } from '/admin/js/core.js';

const KEY = 'away', FRESH = 2 * 60000;
const blank = () => ({ me: null, site: {}, at: 0, orders: [], queue: [], sales: [] });
export const read = () => { const a = store.get(KEY); return a && Array.isArray(a.orders) && Array.isArray(a.queue) ? { ...a, sales: Array.isArray(a.sales) ? a.sales : [] } : blank(); };
const write = (a) => store.set(KEY, a);
export const forget = () => { store.del('stand'); store.del(KEY); store.del('till'); navigator.serviceWorker?.controller?.postMessage({ clear: 'admin' }); };
export const queued = () => { const a = read(); return a.queue.length + a.sales.length; };
/** 连不上服务器（没信号、服务器没应答），和“服务器说不行”是两回事 */
export const lost = (e) => e?.code === 'NETWORK' || e?.status >= 502;

let taking = null;
/** 更新本机名单。两分钟内取过就不再取，省流量 */
export function keepList(force = false) {
  const a = read(), mine = a.me?.id === ctx.me.id;
  if (!force && mine && Date.now() - a.at < FRESH) return Promise.resolve();
  return (taking ||= rawApi('GET', '/api/admin/orders/pending').then((r) => {
    const mine = read().me?.id === ctx.me.id; // 取名单的这一会儿里可能刚记过一笔
    write({ me: ctx.me, site: { name: ctx.site.name, circleName: ctx.site.circleName }, at: Date.now(), orders: r.orders, queue: mine ? read().queue : [], sales: mine ? read().sales : [] });
  }).catch(() => {}).finally(() => { taking = null; }));
}
/** 在本机名单里查，规则和服务器一致：取件码、订单号、称呼 */
export function search({ q = '', event = '' }) {
  const a = read(), done = new Set(a.queue.map((x) => x.id)), k = q.trim().toUpperCase();
  const left = a.orders.filter((o) => !done.has(o.id) && (!event || o.event.id === Number(event)));
  return { at: a.at, left: left.length, rows: left.filter((o) => !k || o.pickupCode === k || (!/^\d{4}$/.test(k) && (o.orderNo.includes(k) || o.customerLabel.toUpperCase().includes(k)))) };
}
export function note(o, pay = '', total) { const a = read(); if (!a.queue.some((x) => x.id === o.id)) a.queue.push({ id: o.id, version: o.version, code: o.pickupCode, at: Date.now(), pay, ...(total !== undefined && { total }) }); write(a); }
/** 现场开的单。返回有没有真的存进这台设备 */
export function sold(x) { const old = read(), a = old.me?.id === ctx.me.id ? old : { ...blank(), me: ctx.me }; if (!a.sales.some((y) => y.idempotencyKey === x.idempotencyKey)) a.sales.push(x); return write(a); }
/** 还没补交的能撤；已经交上去的返回 false */
export function unsold(key) { const a = read(), n = a.sales.length; a.sales = a.sales.filter((x) => x.idempotencyKey !== key); write(a); return a.sales.length < n; }
export function unnote(id) { const a = read(); a.queue = a.queue.filter((x) => x.id !== id); write(a); }

let sending = false;
/** 补交。对不上的（顾客刚取消、改过单）集中列出来，不会悄悄丢掉 */
export async function flush() {
  const todo = read().queue, sales = read().sales;
  if (sending || !(todo.length + sales.length) || read().me?.id !== ctx.me?.id) return;
  sending = true;
  const bad = [], over = []; let ok = 0, cut = false;
  try {
    for (const x of sales) {
      if (!read().sales.some((y) => y.idempotencyKey === x.idempotencyKey)) continue; // 刚被撤销的
      try { const r = await api('POST', '/api/admin/booth', x); ok++; for (const o of r.over) over.push(`${when(x.at).slice(5)}　${o.name} ${o.spec} 多卖了 ${o.qty} 件`); } catch (e) {
        if (lost(e) || e.status === 429 || e.status === 401) { cut = true; break; }
        bad.push(`现场开单　${when(x.at).slice(5)}　${yuan(x.total ?? x.items.reduce((n, i) => n + i.price * i.qty, 0))}　${e.message}`);
      }
      unsold(x.idempotencyKey);
    }
    for (const x of cut ? [] : todo) {
      try { await api('POST', `/api/admin/orders/${x.id}/pickup`, { version: x.version, at: x.at, ...(x.pay && { pay: x.pay }), ...(x.total !== undefined && { total: x.total }) }); ok++; } catch (e) {
        if (lost(e) || e.status === 429 || e.status === 401) break; // 又断了，剩下的下次接着交
        if (e.now === 'picked_up') ok++; else bad.push(`${x.code}　${when(x.at).slice(5)}　${e.message}`); // 已经是取货状态：上次其实交成功了，只是没收到回应
      }
      unnote(x.id);
    }
  } finally { sending = false; }
  dispatchEvent(new Event('flushed'));
  if (ok) toast(`断网时记下的 ${ok} 笔已同步`);
  if (bad.length) ask({ title: `有 ${bad.length} 笔对不上`, body: `断网时已经把东西给了顾客，但订单状态变了，请手动核对：\n\n${bad.join('\n')}`, ok: '知道了', cancel: '' });
  if (over.length) ask({ title: '有商品卖超了', body: `断网时摊位和网上各卖各的，下面这些比网上还能订的多卖了。看看要不要给没取的顾客换货或退单：\n\n${over.join('\n')}`, ok: '知道了', cancel: '' });
  return ok + bad.length;
}

/** 纸质兜底：按取件码排好的清单，可以打印，也可以在打印窗口里存成 PDF */
export async function printList(event) {
  await keepList(true);
  const { rows, at } = search({ event }), el = document.createElement('section');
  if (!rows.length) return toast('没有待取的订单', true);
  el.className = 'paper-list';
  const many = new Set(rows.map((o) => o.event.id)).size > 1;
  put(el, html`<h1>待取清单　${many ? '' : rows[0].event.name}</h1><p>${rows.length} 笔，截至 ${when(at)}</p><table><thead><tr><th>取件码</th>${many && html`<th>展会</th>`}<th>称呼</th><th>商品</th><th>金额</th><th>已取</th></tr></thead>
    <tbody>${[...rows].sort((a, b) => a.pickupCode.localeCompare(b.pickupCode)).map((o) => html`<tr><td class="num">${o.pickupCode}</td>${many && html`<td>${o.event.name}</td>`}<td>${o.customerLabel}</td><td>${byProduct(o.items).map((g) => html`<div>${g.name}${g.items.map((i) => ` ${i.say} ×${i.qty}`).join('，')}</div>`)}</td><td class="num">${yuan(o.totalAmount)}</td><td class="box"><i></i></td></tr>`)}</tbody></table>`);
  document.body.append(el);
  const done = () => { el.remove(); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  print();
}
