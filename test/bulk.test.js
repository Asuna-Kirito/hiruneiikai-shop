/* 商品批量改：每一种都真的改到、别的不动；中途有一件不行就全都不改；权限；改价不影响已下的单 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, code } from './helpers.js';

test('批量改：上下架、分类、网购、限购、进出展会、改价、删除', async (t) => {
  const s = await boot(t), { admin, event, product, order } = s, e = await event({ name: '另一场' }), a = await product({ name: '甲', skus: [{ specName: 'A', price: 1000 }, { specName: 'B', price: 1550, stock: 5 }] }), b = await product({ name: '乙', skus: [{ specName: 'A', price: 0 }] }), c = await product({ name: '丙' }), ids = [a.id, b.id];
  const go = (o, l = ids) => admin('POST', '/api/admin/products/bulk', { ids: l, ...o }), all = async () => Object.fromEntries((await admin('GET', '/api/admin/products')).json.products.map((p) => [p.name, p])), C = JSON.stringify((await all()).丙);
  const o = (await order([{ skuId: a.skus[0].id, qty: 1, price: 1000 }])).json.order;
  assert.deepEqual((await go({ do: 'status', value: 'off' })).json, { count: 2 }); let x = await all(); assert.deepEqual([x.甲.status, x.乙.status, x.丙.status], ['off', 'off', 'on']); await go({ do: 'status', value: 'on' });
  await go({ do: 'category', value: '色纸' }); await go({ do: 'online', value: true }); await go({ do: 'limit', value: 3 }); await go({ do: 'join', event: e.id, stock: 7 }); x = await all(); assert.deepEqual([x.甲.category, x.甲.online, x.乙.limit, Object.values(x.甲.at[e.id])], ['色纸', true, 3, [7, 7]]);
  await go({ do: 'join', event: s.E }); assert.equal((await all()).甲.at[s.E][a.skus[1].id], 5, '没写数量的，原来的库存不动'); await go({ do: 'leave', event: e.id }); x = await all(); assert.equal(x.甲.at[e.id], undefined); assert.ok(x.甲.at[s.E]);
  await go({ do: 'price', mode: 'rate', value: 90 }); x = await all(); assert.deepEqual([...x.甲.skus.map((k) => k.price), x.乙.skus[0].price], [900, 1400, 0], '九折，四舍五入到角，无料还是无料'); await go({ do: 'price', mode: 'add', value: -100 }); assert.equal((await all()).甲.skus[0].price, 800);
  assert.match((await go({ do: 'price', mode: 'add', value: -900 })).json.error.message, /没有改动/); assert.equal((await all()).甲.skus[1].price, 1300, '一件不行，全都不改'); await go({ do: 'price', mode: 'set', value: 500 }, [b.id]); assert.equal((await all()).乙.skus[0].price, 500);
  assert.equal((await admin('GET', '/api/admin/orders?q=' + o.orderNo)).json.orders[0].totalAmount, 1000, '下好的单按原价'); assert.equal(JSON.stringify((await all()).丙), C, '没选的纹丝不动');
  const old = (await all()).甲; await new Promise((r) => setTimeout(r, 5)); await go({ do: 'limit', value: 1 }); assert.equal(code(await admin('PUT', '/api/admin/products/' + a.id, { ...old, seen: old.updatedAt })), 'EDIT_CONFLICT', '正开着编辑框的会被提醒');
  await go({ do: 'delete' }); assert.deepEqual(Object.keys(await all()), ['丙']); assert.deepEqual((await go({ do: 'status', value: 'on' })).json, { count: 0 }, '删掉的不会被救活');
  for (const bad of [{ do: 'x' }, { do: 'status', value: 'deleted' }, { do: 'limit', value: 100 }, { do: 'price', mode: 'rate', value: 1.5 }, { do: 'join', event: 999 }, { do: 'category', value: '字'.repeat(13) }]) assert.ok((await go(bad, [c.id])).status >= 400, JSON.stringify(bad)); for (const l of [[], ['1'], 'x', [c.id, -1]]) assert.equal((await go({ do: 'online', value: true }, l)).status, 400);
  const { json } = await admin('POST', '/api/admin/users', { username: 'lead8', name: '', email: '', role: 'lead', events: [s.E] }), lead = await s.login('lead8', json.password); assert.equal((await lead('POST', '/api/admin/products/bulk', { ids: [c.id], do: 'delete' })).status, 403); assert.ok((await all()).丙);
});
