/* 订单和经营账之间的桥。取货、开单、撤回时由 orders.js 在同一个事务里调：两边要么都成，要么都没有。
   没打开开关、没开账时什么都不做 */
import { HttpError } from '../lib/http.js';
import { Unbalanced } from './ops.js';

export function createBook(db, { conf, ops, stock, sale }) {
  const guard = (fn) => { try { return fn(); } catch (e) { if (e instanceof Unbalanced) throw new HttpError(500, 'ERP_UNBALANCED', `经营账对不上（${e.message}），这一单没有保存。急着卖的话，先在经营后台的设置里关掉经营功能`); throw e; } };
  const rowsOf = (id) => { const by = new Map(); for (const r of db.all('SELECT sku_id AS sku, price, SUM(qty) AS qty FROM order_items WHERE order_id=? GROUP BY sku_id, price ORDER BY MIN(id)', id)) by.set(r.sku + '|' + r.price, r); return [...by.values()]; };
  /** 取走了一单 */
  function sold(orderId, { who = '', quick = false } = {}) {
    if (!conf.active()) return null; const o = db.get('SELECT * FROM orders WHERE id=?', orderId); if (!o || o.status !== 'picked_up' || o.picked_up_at < conf.get().opened) return null; // 开账以前的不算：那时的货和钱，开账时已经数过了
    if (ops.live('order', orderId, 'sale')) return null;
    return guard(() => ops.run({ k: `order:${orderId}:${o.version}`, kind: 'sale', ref: ['order', orderId], event: o.event_id, channel: 'show', at: o.picked_up_at, who, note: o.order_no, data: { pay: o.pay, ...(quick && { quick }) } }, (op) => {
      const lines = sale.spread(rowsOf(orderId), o.total_amount).map((r) => ({ item: stock.ofSku(r.sku), qty: r.qty, net: r.net }));
      const done = sale.post(op, { lines, place: stock.eventPlace(o.event_id), pay: o.pay, channel: 'show', total: o.total_amount }); for (const l of done) if (l.kit) stock.shelf(op, o.event_id, stock.itemBy(l.item), -l.qty); // 卖的是套装：里面的单件，网上能下的也少了
    }));
  }
  /** 撤回了、作废了、删掉了 */
  function unsold(orderId, { who = '' } = {}) {
    if (!conf.get().opened) return null;
    const r = db.get("SELECT no FROM af_refunds WHERE ref_kind='order' AND ref_id=? AND state='done' LIMIT 1", orderId); if (r) throw new HttpError(409, 'HAS_REFUND', `这一单有售后（${r.no}），先撤销售后再撤回`); // 开账前的单没有流水，但售后一样拦
    const op = ops.live('order', orderId, 'sale'); if (!op) return null; // 关着开关也要冲掉，不然再打开时多一笔
    return guard(() => ops.undo(op.id, { who, note: '订单撤回', calm: true }));
  }
  /** 开关关着的时候、或者退回旧版那阵子卖的，补进来；那阵子撤回的，冲掉。一次最多 200 单 */
  let seen = 0; // 上次都补齐的时间。开机头一次、刚打开开关时从头看，以后只看新动过的
  function catchUp(all = false) {
    if (!conf.active()) return 0; const { opened } = conf.get(), t0 = Date.now(), from = all ? 0 : Math.max(0, seen - 36e5);
    const miss = db.all("SELECT o.id FROM orders o WHERE o.updated_at>=? AND o.status='picked_up' AND o.picked_up_at>=? AND NOT EXISTS (SELECT 1 FROM ops s WHERE s.ref_kind='order' AND s.ref_id=o.id AND s.kind='sale' AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=s.id)) ORDER BY o.picked_up_at LIMIT 200", from, opened);
    for (const { id } of miss) db.tx(() => sold(id, { who: '系统补记' }));
    const over = db.all("SELECT s.ref_id AS id FROM ops s JOIN orders o ON o.id=s.ref_id WHERE o.updated_at>=? AND s.ref_kind='order' AND s.kind='sale' AND o.status<>'picked_up' AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=s.id) LIMIT 200", from); for (const { id } of over) unsold(id, { who: '系统补记' });
    if (!miss.length && !over.length) seen = t0; return miss.length + over.length;
  }
  /** 顾客取消、作废开单，件数还回网上以后看一眼有没有超过现场能卖的。back：规格 → 还了几件（负数） */
  const cap = (event, back) => { if (conf.active()) for (const [sku, n] of back) stock.cap(event, sku, -n); };
  return { sold, unsold, cap, catchUp, active: conf.active };
}
