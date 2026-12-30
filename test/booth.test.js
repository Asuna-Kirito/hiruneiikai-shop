/* 现场开单：和网上预订一份库存；撤销退回；断网补交不丢、超卖报出来；权限、改价、对账 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { boot, code } from './helpers.js';

const sale = (s, call, items, o = {}) => call('POST', '/api/admin/booth', { eventId: s.E, idempotencyKey: randomUUID(), pay: 'wechat', items, ...o });
test('开一单：当场完成、扣同一份库存、没有取件码、不进待取；撤销退回库存，不会变成待取', async (t) => {
  const s = await boot(t), { admin, app: { db } } = s, p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 5 }, { specName: 'B', price: 1500 }] }), [a, b] = p.skus.map((k) => k.id);
  const g = (await admin('GET', '/api/admin/booth/' + s.E)).json.goods; assert.deepEqual(g.map((x) => [x.skuId, x.price, x.stock]), [[a, 1000, 5], [b, 1500, null]]);
  const r = await sale(s, admin, [{ skuId: a, qty: 2, price: 1000 }, { skuId: b, qty: 1, price: 1500 }]); assert.equal(r.status, 200); const o = r.json.order; assert.deepEqual([o.status, o.via, o.pay, o.totalAmount, o.pickupCode], ['picked_up', 'booth', 'wechat', 3500, '----']); assert.equal(await s.stock(a), 3); assert.equal((await admin('GET', '/api/admin/orders?status=pending')).json.total, 0); assert.equal((await admin('GET', '/api/admin/orders?q=----')).json.total, 0);
  const u = (await admin('POST', `/api/admin/orders/${o.id}/undo-pickup`, {})).json; assert.equal(u.voided, true); assert.equal(u.order.status, 'cancelled'); assert.equal(await s.stock(a), 5); assert.equal(code(await admin('POST', `/api/admin/orders/${o.id}/undo-pickup`, {})), 'NOT_PICKED_UP', '撤两次不会多退'); assert.equal(await s.stock(a), 5);
  assert.match(db.all('SELECT action, detail FROM order_log WHERE order_id=? ORDER BY id', o.id).map((x) => x.action + x.detail).join('|'), /现场开单.*¥35，微信\|撤销开单/);
});
test('同一单交两次只算一笔；没货、价格变了、收款方式没选都拦下；限购不管现场；暂停接单照样能开', async (t) => {
  const s = await boot(t), { admin } = s, p = await s.product({ limit: 1, skus: [{ specName: 'A', price: 1000, stock: 3 }] }), a = p.skus[0].id, key = randomUUID(), it = [{ skuId: a, qty: 2, price: 1000 }];
  const [x, y] = await Promise.all([sale(s, admin, it, { idempotencyKey: key }), sale(s, admin, it, { idempotencyKey: key })]); assert.equal(x.json.order.id, y.json.order.id); assert.equal(await s.stock(a), 1); assert.equal(code(await sale(s, admin, it)), 'ITEM_UNAVAILABLE'); assert.equal(code(await sale(s, admin, [{ skuId: a, qty: 1, price: 900 }])), 'PRICE_CHANGED'); for (const pay of [undefined, '', 'bitcoin', 'constructor', 1]) assert.equal((await sale(s, admin, [{ skuId: a, qty: 1, price: 1000 }], { pay })).status, 400, String(pay));
  await admin('PUT', '/api/admin/accepting', { on: false }); assert.equal((await sale(s, admin, [{ skuId: a, qty: 1, price: 1000 }])).status, 200); assert.equal(await s.stock(a), 0); assert.notEqual((await s.order([{ skuId: a, qty: 1, price: 1000 }])).status, 201);
});
test('网上和摊位同时抢最后几件：一件都不多卖', async (t) => {
  const s = await boot(t, { trustProxy: true }), p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 10 }] }), a = p.skus[0].id, one = [{ skuId: a, qty: 1, price: 1000 }];
  const r = await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? sale(s, s.admin, one) : s.order(one, {}, { 'X-Forwarded-For': `10.0.1.${i}`, 'X-Visitor-Id': randomUUID() })))); assert.equal(r.filter((x) => [200, 201].includes(x.status)).length, 10); assert.ok(r.every((x) => [200, 201, 409].includes(x.status))); assert.equal(await s.stock(a), 0);
});
test('断网时开的：时间、价格按当时的；库存不够也记下来并报出差几件；撤销只退真扣过的；重复补交只算一次', async (t) => {
  const s = await boot(t), { admin, app: { db } } = s, p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 3 }] }), a = p.skus[0].id, at = Date.now() - 36e5; await admin('PUT', '/api/admin/products/' + p.id, { ...p, events: [s.E], skus: [{ id: a, specName: 'A', price: 1200 }] });
  const body = { late: true, at, idempotencyKey: randomUUID() }, r = (await sale(s, admin, [{ skuId: a, qty: 5, price: 1000 }], body)).json; assert.deepEqual(r.over, [{ name: '徽章', spec: 'A', qty: 2 }]); assert.deepEqual([r.order.totalAmount, r.order.createdAt, r.order.pickedUpAt], [5000, at, at]); assert.equal(await s.stock(a), 0); const again = (await sale(s, admin, [{ skuId: a, qty: 5, price: 1000 }], body)).json; assert.equal(again.replayed, true); assert.equal(db.get('SELECT COUNT(*) n FROM orders').n, 1); assert.match(JSON.stringify((await admin('GET', '/api/admin/audit')).json), /现场超卖/);
  await admin('POST', `/api/admin/orders/${r.order.id}/undo-pickup`, {}); assert.equal(await s.stock(a), 3); for (const bad of [Date.now() + 1e6, 5, 'x']) { const x = (await sale(s, admin, [{ skuId: a, qty: 1, price: 1200 }], { late: true, at: bad })).json.order; assert.ok(Math.abs(x.createdAt - Date.now()) < 5000, '乱填的时间不认'); }
  await admin('PATCH', `/api/admin/products/${p.id}/status`, { status: 'off' }); assert.equal((await sale(s, admin, [{ skuId: a, qty: 1, price: 1200 }])).status, 409); assert.equal((await sale(s, admin, [{ skuId: a, qty: 1, price: 1200 }], { late: true, at })).status, 200, '后来下架了，已经卖掉的也要记');
});
test('取货员只能给自己那场开、不能改价、看不到邮箱这些；负责人能抹零', async (t) => {
  const s = await boot(t), { admin } = s, e2 = await s.event({ name: '别的场' }), p = await s.product({ events: [s.E, e2.id], skus: [{ specName: 'A', price: 1050 }] }), it = [{ skuId: p.skus[0].id, qty: 1, price: 1050 }], mk = async (role) => { const r = (await admin('POST', '/api/admin/users', { username: role, name: '', email: '', role, events: [s.E] })).json; return s.login(role, r.password); }, a = await mk('staff'), b = await mk('lead');
  const r = await sale(s, a, it); assert.equal(r.status, 200); assert.equal(r.json.order.watchKey, undefined); assert.equal((await sale(s, a, it, { eventId: e2.id })).status, 404); assert.equal((await a('GET', '/api/admin/booth/' + e2.id)).status, 404); assert.equal((await sale(s, a, it, { total: 1000 })).status, 400); assert.equal((await sale(s, b, it, { total: 1000 })).json.order.totalAmount, 1000); for (const total of [1051, -1, 1.5, '9']) assert.equal((await sale(s, b, it, { total })).status, 400); assert.equal((await s.guest('POST', '/api/admin/booth', {})).status, 401); assert.equal((await a('POST', `/api/admin/orders/${r.json.order.id}/undo-pickup`, {})).status, 200);
});
test('对账：按收款方式、来源分开；撤回预订会清掉方式；导出有两列；老接口不带方式照样能取', async (t) => {
  const s = await boot(t), { admin } = s, p = await s.product({ skus: [{ specName: 'A', price: 1000 }] }), it = [{ skuId: p.skus[0].id, qty: 1, price: 1000 }], buy = async () => (await s.order(it)).json.order, take = (o, pay) => admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: o.version, ...(pay && { pay }) });
  await take(await buy(), 'cash'); await take(await buy()); const w = await buy(); await take(w, 'alipay'); await admin('POST', `/api/admin/orders/${w.id}/undo-pickup`, {}); await sale(s, admin, it, { pay: 'cash' }); await sale(s, admin, it, { pay: 'cash' }); assert.equal((await take(await buy(), 'nope')).status, 400);
  const { till, waitMs } = (await admin('GET', '/api/admin/stats')).json; assert.deepEqual(till.map((x) => [x.pay, x.via, Number(x.n), Number(x.amount)]).sort(), [['', '', 1, 1000], ['cash', '', 1, 1000], ['cash', 'booth', 2, 2000]].sort()); assert.ok(waitMs < 5000); const [sh] = (await admin('GET', '/api/admin/stats')).json.shows; assert.deepEqual([Number(sh.picked), Number(sh.booth)], [4, 2]); const csv = (await admin('GET', '/api/admin/orders.csv')).text; assert.match(csv, /"来源","收款方式"/); assert.match(csv, /"现场","现金"/);
  const me = (await admin('GET', '/api/admin/me')).json; assert.equal(me.askPay, true); assert.equal((await s.rules({ askPay: false })).askPay, false); assert.equal((await s.rules({ askPay: undefined })).askPay, false, '旧页面不带就不动');
});
