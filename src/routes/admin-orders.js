/* 订单查询、核销、统计、导出。取货员只能查和核销自己那几场，负责人还能处理缺货、取消、导出、看数据，同样只限自己那几场 */
import { bad, readJson } from '../lib/http.js';
import { sendJson } from '../lib/send.js';

export function adminOrderRoutes({ r, orders, reader, live, settings, catalog, db, audit, limiter }) {
  const filter = (req, query) => ({
    q: (query.get('q') || '').slice(0, 100), shelf: query.get('shelf') || '', status: query.get('status') || '', sort: query.get('sort') || 'new', event: Number(query.get('event')) || 0,
    from: Number(query.get('from')) || 0, to: Number(query.get('to')) || 0, product: Number(query.get('product')) || 0, page: Number(query.get('page')) || 1, scope: req.user.events,
  });
  /** 取货员看不到邮箱、来源，也看不到金额合计 */
  const trim = (user, o) => { if (user.role !== 'staff') return o; const { email, visitor, source, watchKey, log, ...rest } = o; return rest; };
  const whoIs = (u) => u.name || u.username; // 留痕里写的名字
  r.add('GET', '/api/admin/orders', async ({ req, query }) => {
    const out = await reader.call('search', filter(req, query));
    if (req.user.role === 'staff') { out.orders = out.orders.map((o) => trim(req.user, o)); delete out.sum; delete out.stats.todayPicked; }
    return out;
  }, 'staff');
  r.add('GET', '/api/admin/orders/pending', async ({ req, res }) => sendJson(req, res, 200, { orders: await reader.call('pending', { scope: req.user.events }) }, { 'Cache-Control': 'no-cache' }), 'staff');
  r.add('POST', '/api/admin/orders/:id/pickup', async ({ req, params }) => {
    const { version, at } = await readJson(req);
    const order = orders.pickup(Number(params.id), version, req.user.events, at, whoIs(req.user)); live.orderChanged(order); return { order: trim(req.user, order) };
  }, 'staff');
  r.add('POST', '/api/admin/orders/:id/undo-pickup', ({ req, params }) => {
    const out = orders.undoPickup(Number(params.id), req.user.events, whoIs(req.user)); live.orderChanged(out.order); return { ...out, order: trim(req.user, out.order) };
  }, 'staff');
  r.add('POST', '/api/admin/orders/:id/cancel', async ({ req, params }) => {
    const order = orders.cancelByAdmin(Number(params.id), (await readJson(req)).note, whoIs(req.user), req.user.events); live.orderChanged(order); live.mailOrder(order, true); audit(req, '取消订单', `${order.orderNo} ${order.note}`); return { order };
  }, 'lead');
  r.add('POST', '/api/admin/orders/:id/remove-item', async ({ req, params }) => {
    const order = orders.removeItem(Number(params.id), await readJson(req), whoIs(req.user), req.user.events); live.orderChanged(order); live.mailOrder(order, true); audit(req, '拿掉商品', `${order.orderNo} ${order.note}`); return { order };
  }, 'lead');
  r.add('POST', '/api/admin/orders/bulk-cancel', async ({ req }) => {
    const b = await readJson(req), done = orders.bulkCancel(b.ids, b.note, whoIs(req.user));
    done.forEach((o) => live.orderChanged(o));
    audit(req, '批量取消', `${done.length} 笔`);
    return { cancelled: done.length };
  });
  /** 归档、放回：{ ids, on } 或 { all: true, event } */
  r.add('POST', '/api/admin/orders/archive', async ({ req }) => {
    const b = await readJson(req);
    if (b.all === true) { const n = orders.archiveAll(Number(b.event) || 0, req.user.events); if (n) audit(req, '归档订单', `${n} 笔`); return { count: n }; }
    if (typeof b.on !== 'boolean') throw bad('参数不正确');
    return { count: orders.archive(b.ids, b.on, req.user.events) };
  }, 'lead');
  r.add('POST', '/api/admin/orders/delete', async ({ req }) => {
    const done = orders.remove((await readJson(req)).ids);
    done.forEach((o) => live.orderChanged(o)); // 顾客那边也会跟着没有
    audit(req, '删除订单', done.length === 1 ? `${done[0].orderNo} ${done[0].totalAmount / 100} 元` : `${done.length} 笔`);
    return { count: done.length };
  });
  r.add('GET', '/api/admin/orders.csv', async ({ req, res, query }) => {
    limiter.take('csv:' + req.user.id, 10, 60000);
    audit(req, '导出订单');
    const f = filter(req, query);
    let part = await reader.call('csv', { f, last: 0 }); // 先拿到第一批再发响应头，查询失败时还能正常报错
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="orders.csv"' });
    for (;;) {
      if (res.destroyed) return;
      if (!res.write(part.text)) await new Promise((ok) => { const go = () => { res.off('drain', go); res.off('close', go); ok(); }; res.on('drain', go); res.on('close', go); });
      if (!part.last) break;
      part = await reader.call('csv', { f, last: part.last });
    }
    res.end();
  }, 'lead');
  r.add('GET', '/api/admin/stats', async ({ req, query }) => {
    const now = Date.now(), to = Number(query.get('to')) || now, from = Number(query.get('from')) || to - 7 * 864e5;
    if (!(from < to) || to - from > 1100 * 864e5) throw bad('时间范围不正确');
    const { lowStock } = settings.getRules();
    return { ...await reader.call('stats', { from, to, event: Number(query.get('event')) || 0, scope: req.user.events }), from, to, lowStock, low: catalog.lowStock(lowStock, req.user.events) };
  }, 'lead');
  r.add('GET', '/api/admin/audit', ({ query }) => {
    const before = Number(query.get('before')) || Number.MAX_SAFE_INTEGER, rows = db.all('SELECT id, at, who, action, detail, times FROM audit WHERE id<? ORDER BY id DESC LIMIT 41', before);
    return { audit: rows.slice(0, 40), more: rows.length > 40 };
  }, 'super');
}
