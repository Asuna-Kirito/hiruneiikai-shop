/* 忙时开单、送出：点一下就先记在本机，再一笔一笔交上去。没网也一样点，有网自己补。
   每笔带一个编号，交两次也只算一次；时间按点的那一刻 */
import { store, uid } from '/js/lib/store.js';
import { ctx, rawApi } from '/admin/js/core.js';
import { lost } from '/admin/js/away.js';

const KEY = 'fdq', E = '/api/admin/erp/field/', read = () => { const q = store.get(KEY); return Array.isArray(q) ? q : []; }, write = (q) => { const ok = store.set(KEY, q); dispatchEvent(new Event('fd-queue')); return ok; }, mine = (x) => x.who === ctx.me?.id;
export const waiting = () => read().filter((x) => mine(x) && !x.done && !x.bad).length;
export const recent = (event) => read().filter((x) => mine(x) && x.event === event).slice(-30).reverse();
const patch = (k, o) => write(read().map((x) => (x.k === k ? { ...x, ...o } : x)));
/** 记一笔。返回有没有真的存进这台设备 */
export function add(event, t, g) { const old = Date.now() - 36 * 36e5, q = read().filter((x) => !x.done || x.at > old).slice(-600), x = { k: uid(), who: ctx.me.id, event, t, sku: g.skuId, name: g.name, spec: g.spec, price: g.price, at: Date.now() }; const ok = write([...q, x]); send(); return ok; }
/** 撤：还没交的直接去掉；正在交、交上去了的，到服务器上撤 */
export async function undo(k) {
  const x = read().find((y) => y.k === k); if (!x) return; if (!x.done && x.k !== now) return void write(read().filter((y) => y.k !== k)); if (!x.done) return patch(k, { back: true });
  await back(x); write(read().filter((y) => y.k !== k));
}
const back = (x) => (x.t === 'gift' ? rawApi('DELETE', `${E}${x.event}/gift/${x.done}`) : rawApi('POST', `/api/admin/orders/${x.done}/undo-pickup`, {}));
let busy = null, now = '', again = false;
export function send() { if (busy) { again = true; return busy; } return (busy = run().finally(() => { busy = null; now = ''; if (again) { again = false; if (waiting()) send(); } })); }
async function run() {
  for (const x of read()) {
    if (!mine(x) || x.done || x.bad || !read().some((y) => y.k === x.k)) continue; now = x.k;
    try {
      const r = x.t === 'gift' ? await rawApi('POST', `${E}${x.event}/gift`, { k: x.k, at: x.at, lines: [{ sku: x.sku, qty: 1 }] }) : await rawApi('POST', '/api/admin/booth', { eventId: x.event, idempotencyKey: x.k, pay: '', quick: true, late: true, at: x.at, items: [{ skuId: x.sku, qty: 1, price: x.price }] }), id = x.t === 'gift' ? r.id : r.order.id, cur = read().find((y) => y.k === x.k);
      if (cur?.back || !cur) { await back({ ...x, done: id }).catch(() => patch(x.k, { done: id, back: false })); write(read().filter((y) => y.k !== x.k)); } else patch(x.k, { done: id });
    } catch (e) { if (lost(e) || e.status === 429 || e.status === 401) return; patch(x.k, { bad: e.message }); } // 又断了：剩下的下次接着交
  }
}
