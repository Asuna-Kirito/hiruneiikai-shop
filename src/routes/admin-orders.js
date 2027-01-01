/* 订单查询、核销、统计、导出。取货员只能查和核销自己那几场，负责人还能处理缺货、取消、导出、看数据，同样只限自己那几场 */
import { bad, HttpError, readJson } from '../lib/http.js';
import { sendJson } from '../lib/send.js';

const SHOW = 10; // 操作记录、异常一次显示几条
export function adminOrderRoutes({ r, orders, events, reader, live, settings, catalog, shelf, deals, db, audit, limiter, faults }) {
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
    const { version, at, pay, total } = await readJson(req);
    const order = orders.pickup(Number(params.id), version, req.user.events, at, whoIs(req.user), pay, { total, boss: req.user.role !== 'staff' }); live.orderChanged(order); return { order: trim(req.user, order) };
  }, 'staff');
  /** 现场开单。取货员只能给自己那几场开；改总价要负责人以上 */
  r.add('GET', '/api/admin/booth/:event', ({ req, params }) => {
    const id = Number(params.event), e = events.get(id); if (req.user.events && !req.user.events.includes(id)) throw new HttpError(404, 'EVENT_NOT_FOUND', '展会不存在或已被删除');
    const all = catalog.list({ admin: true }).filter((p) => p.status === 'on'), tags = shelf.tags(all); // 排法和顾客看到的商店一样
    return { event: { id, name: e.name, ended: e.ended }, shelf: shelf.open(all, [{ id }]), deals: deals.till(id), goods: all.flatMap((p) => p.skus.filter((k) => p.at[id] && k.id in p.at[id]).map((k) => ({ skuId: k.id, productId: p.id, ...(tags.get(p.id).hot && { hot: true }), ...(tags.get(p.id).fresh && { fresh: true }), name: p.name, spec: k.specName, category: p.category, price: deals.price(p.id, k.price, k.id), ...(deals.saleOf(p.id, k.id) && { sale: true }), image: k.image || p.images[0] || '', stock: p.at[id][k.id] }))) };
  }, 'staff');
  /** 开单时顾客报了优惠码：看能不能用 */
  r.add('POST', '/api/admin/booth/:event/code', async ({ req, params }) => {
    const id = Number(params.event); events.get(id); if (req.user.events && !req.user.events.includes(id)) throw new HttpError(404, 'EVENT_NOT_FOUND', '展会不存在或已被删除');
    limiter.take('till-code:' + req.user.id, 60, 60000); const c = deals.check((await readJson(req)).code, { eventId: id });
    if (!c.deal) throw bad({ none: '没有这个优惠码', late: '这个码过期了', early: '这个码还没到开始时间', event: '这个码不能在这场用', full: '这个码已经用完了' }[c.why] || '填一下优惠码'); return { code: c.code, deal: deals.shown(c.deal) };
  }, 'staff');
  r.add('POST', '/api/admin/booth', async ({ req }) => {
    const out = orders.sell(await readJson(req), { scope: req.user.events, boss: req.user.role !== 'staff', who: whoIs(req.user) });
    if (!out.replayed) { live.orderChanged(out.order); if (out.over.length) audit(req, '现场超卖', out.over.map((x) => `${x.name} ${x.spec}×${x.qty}`).join('、')); } return { ...out, order: trim(req.user, out.order) };
  }, 'staff');
  r.add('POST', '/api/admin/orders/:id/undo-pickup', ({ req, params }) => {
    const out = orders.undoPickup(Number(params.id), req.user.events, whoIs(req.user), req.user.role !== 'staff'); if (out.voided) audit(req, '作废开单', `${out.order.orderNo} ${out.order.totalAmount / 100} 元`); live.orderChanged(out.order); return { ...out, order: trim(req.user, out.order) };
  }, 'staff');
  r.add('POST', '/api/admin/orders/:id/cancel', async ({ req, params }) => {
    const order = orders.cancelByAdmin(Number(params.id), (await readJson(req)).note, whoIs(req.user), req.user.events); live.orderChanged(order); live.mailOrder(order, true, true); audit(req, '取消订单', `${order.orderNo} ${order.note}`); return { order };
  }, 'lead');
  r.add('POST', '/api/admin/orders/:id/remove-item', async ({ req, params }) => {
    const order = orders.removeItem(Number(params.id), await readJson(req), whoIs(req.user), req.user.events); live.orderChanged(order); live.mailOrder(order, true, true); audit(req, '拿掉商品', `${order.orderNo} ${order.note}`); return { order };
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
  r.add('POST', '/api/admin/orders/:id/forget-mail', ({ req, params }) => { const order = orders.dropMail(Number(params.id), whoIs(req.user)); audit(req, '删除顾客邮箱', order.orderNo); live.orderChanged(order); return { order }; });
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
    return { ...await reader.call('stats', { from, to, event: Number(query.get('event')) || 0, scope: req.user.events }), from, to, lowStock, archiveDays: settings.getRules().archiveDays, low: catalog.lowStock(lowStock, req.user.events) };
  }, 'lead');
  r.add('GET', '/api/admin/audit', ({ query }) => {
    const before = Number(query.get('before')) || Number.MAX_SAFE_INTEGER, who = String(query.get('who') || '').slice(0, 30), rows = db.all(`SELECT id, at, who, action, detail, times FROM audit WHERE id<?${who ? ' AND who=?' : ''} ORDER BY id DESC LIMIT ${SHOW + 1}`, before, ...(who ? [who] : []));
    return { audit: rows.slice(0, SHOW), more: rows.length > SHOW, ...(query.has('before') ? {} : { people: db.all("SELECT DISTINCT who FROM audit WHERE who<>'' ORDER BY who LIMIT 200").map((x) => x.who) }) };
  }, 'super');
  r.add('GET', '/api/admin/faults', ({ query }) => faults.list(Number(query.get('before')) || Number.MAX_SAFE_INTEGER, SHOW));
  /** 三个月的操作记录导成 Excel：操作、订单经手、异常各一页 */
  r.add('GET', '/api/admin/audit.xlsx', async ({ req, res, query }) => {
    limiter.take('csv:' + req.user.id, 10, 60000);
    const buf = await reader.call('book', { who: String(query.get('who') || '').slice(0, 30) }), day = new Date(Date.now() + 288e5).toISOString().slice(0, 10);
    audit(req, '导出操作记录');
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="log-${day}.xlsx"; filename*=UTF-8''${encodeURIComponent('操作记录')}-${day}.xlsx` });
    res.end(buf);
  }, 'super');
}
