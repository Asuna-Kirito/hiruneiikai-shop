/* 好几天的展：按真正取货的那天统计，加起来对得上 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { boot, day } from './helpers.js';

test('按取货那天统计：单数、营业额、卖了什么；没取的单独算；展期外取的不漏；看不到别场的', async (t) => {
  const s = await boot(t), { admin, event, product, guest, app } = s, e = await event({ name: '两天展', startsOn: day(-1), endsOn: day(0) }), p = await product({ events: [e.id], skus: [{ specName: 'A', price: 100 }] }), buy = async (qty) => (await guest('POST', '/api/orders', { eventId: e.id, items: [{ skuId: p.skus[0].id, qty, price: 100 }], email: '', idempotencyKey: randomUUID() })).json.order, take = (o, n) => app.db.run("UPDATE orders SET status='picked_up', picked_up_at=? WHERE id=?", Date.parse(day(n) + 'T12:00:00+08:00'), o.id);
  const [a, b, c, d, x] = [await buy(1), await buy(2), await buy(3), await buy(4), await buy(5)]; take(a, -1); take(b, -1); take(c, 0); take(d, -3); await admin('POST', `/api/admin/orders/${x.id}/cancel`, { note: '' }); await buy(6);
  const st = async (call = admin, id = e.id) => (await call('GET', `/api/admin/stats?from=${Date.now() - 1e8}&to=${Date.now() + 1e6}&event=${id}`)).json.byDay, r = await st();
  assert.deepEqual(r.days.map((y) => [y.day, y.no, y.picked, y.got, y.made]), [[day(-3), 0, 1, 400, 0], [day(-1), 1, 2, 300, 0], [day(0), 2, 1, 300, 5]]); assert.deepEqual(r.days[1].sold, [{ name: '徽章', spec: 'A', qty: 3, amount: 300 }]); assert.deepEqual(r.left, { orders: 1, due: 600, need: [{ name: '徽章', spec: 'A', qty: 6 }] });
  const one = await event({ name: '单日', startsOn: day(0), endsOn: day(0) }); assert.equal(await st(admin, one.id), null, '只有一天的没有这张表'); const { json } = await admin('POST', '/api/admin/users', { username: 'lead9', name: '', email: '', role: 'lead', events: [one.id] }), lead = await s.login('lead9', json.password); assert.equal(await st(lead), null);
});
