import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, code, day } from './helpers.js';

const one = (id, qty = 1, price = 1000) => [{ skuId: id, qty, price }];

test('两场同时办：各卖各的，库存各算各的，取件码可以相同', async (t) => {
  const { guest, admin, event, product, order, stock } = await boot(t, { noEvent: true, orderOptions: { pickCode: () => '1234' } });
  const [sh, gz] = [await event({ name: '上海场', city: '上海', startsOn: day(3), endsOn: day(4) }), await event({ name: '广州场', city: '广州', startsOn: day(3) })];
  const p = await product({ events: [sh.id, gz.id], skus: [{ specName: 'A', price: 1000, stock: { [sh.id]: 2, [gz.id]: 1 } }] }), only = await product({ name: '上海限定', events: [sh.id], skus: [{ specName: 'A', price: 1000 }] });
  const cat = (await guest('GET', '/api/catalog')).json;
  assert.deepEqual(cat.events.map((e) => [e.name, e.city, e.endsOn]), [['上海场', '上海', day(4)], ['广州场', '广州', day(3)]], '只填开始日期就是单日展');
  assert.deepEqual(cat.products.find((x) => x.id === only.id).at, { [sh.id]: { [only.skus[0].id]: null } });
  const a = await order(one(p.skus[0].id), { eventId: sh.id }), b = await order(one(p.skus[0].id), { eventId: gz.id });
  assert.deepEqual([a.json.order.pickupCode, b.json.order.pickupCode], ['1234', '1234']);
  assert.deepEqual([a.json.order.event.name, b.json.order.event.name], ['上海场', '广州场']);
  assert.deepEqual([await stock(p.skus[0].id, sh.id), await stock(p.skus[0].id, gz.id)], [1, 0]);
  assert.equal(code(await order(one(p.skus[0].id), { eventId: gz.id })), 'ITEM_UNAVAILABLE', '广州卖完不影响上海');
  assert.equal(code(await order(one(only.skus[0].id), { eventId: gz.id })), 'ITEM_UNAVAILABLE', '这场不卖的不能下');
  await admin('POST', `/api/admin/orders/${b.json.order.id}/cancel`, {});
  assert.deepEqual([await stock(p.skus[0].id, sh.id), await stock(p.skus[0].id, gz.id)], [1, 1], '退回到原来那场');
  assert.equal((await admin('GET', '/api/admin/orders?event=' + sh.id)).json.total, 1);
  assert.equal((await admin('GET', `/api/admin/stats?event=${sh.id}`)).json.orders, 1);
});

test('结束的展会：前台消失、不能下单；订单留到结束，过一天宽限再自动取消', async (t) => {
  const { app, guest, admin, event, product, order } = await boot(t, { noEvent: true });
  const e = await event({ startsOn: day(0), endsOn: day(0) }), far = await event({ name: '下个月', startsOn: day(30) });
  const p = await product({ events: [e.id, far.id], skus: [{ specName: 'A', price: 1000 }] }), id = p.skus[0].id;
  const o = (await order(one(id), { eventId: e.id })).json.order, later = (await order(one(id), { eventId: far.id })).json.order;
  assert.equal(new Date(o.holdUntil + 288e5).toISOString().slice(0, 16), `${day(1)}T00:00`);
  app.db.run('UPDATE orders SET created_at=?', Date.now() - 20 * 864e5); // 提前 20 天就下了单
  app.db.run('UPDATE events SET ends_on=? WHERE id=?', day(-1), e.id);
  await admin('PUT', `/api/admin/events/${far.id}/accepting`, { on: true }); // 触发缓存刷新
  assert.deepEqual((await guest('GET', '/api/catalog')).json.events.map((x) => x.id), [far.id]);
  assert.equal(code(await order(one(id), { eventId: e.id })), 'EVENT_CLOSED');
  await app.maintain();
  assert.equal((await guest('POST', '/api/orders/lookup', { orderNo: o.orderNo })).json.order.status, 'pending', '结束第二天还能补取');
  app.db.run('UPDATE events SET ends_on=? WHERE id=?', day(-2), e.id);
  await app.maintain();
  const [x, y] = [(await guest('POST', '/api/orders/lookup', { orderNo: o.orderNo })).json.order, (await guest('POST', '/api/orders/lookup', { orderNo: later.orderNo })).json.order];
  assert.deepEqual([x.status, x.cancelBy, y.status], ['cancelled', 'expired', 'pending'], '还没开的展会不受下单时间影响');
});

test('展会管理：校验、暂停接单、复制、有待取订单不能删', async (t) => {
  const { admin, event, product, order } = await boot(t, { noEvent: true });
  for (const bad of [{ name: '' }, { startsOn: '2026-02-30' }, { startsOn: day(3), endsOn: day(1) }, { status: 'x' }, { accepting: 1 }]) assert.equal((await admin('POST', '/api/admin/events', { name: 'x', status: 'on', accepting: true, ...bad })).status, 400, JSON.stringify(bad));
  const e = await event({ name: '甲', city: '北京', startsOn: day(5) }), p = await product({ events: [e.id], skus: [{ specName: 'A', price: 1000, stock: { [e.id]: 9 } }] }), id = p.skus[0].id;
  await admin('PUT', `/api/admin/events/${e.id}/accepting`, { on: false });
  assert.equal(code(await order(one(id), { eventId: e.id })), 'NOT_ACCEPTING');
  await admin('PUT', `/api/admin/events/${e.id}/accepting`, { on: true });
  const o = (await order(one(id), { eventId: e.id })).json.order;
  assert.equal(code(await admin('DELETE', `/api/admin/events/${e.id}`)), 'EVENT_HAS_ORDERS');
  const c = (await admin('POST', `/api/admin/events/${e.id}/copy`, {})).json.event;
  assert.deepEqual([c.name, c.city, c.startsOn, c.status], ['甲 副本', '北京', '', 'off']);
  assert.deepEqual((await admin('GET', `/api/admin/events/${c.id}/goods`)).json.goods, [{ skuId: id, stock: 8 }]);
  await admin('POST', `/api/admin/orders/${o.id}/cancel`, {});
  assert.equal((await admin('DELETE', `/api/admin/events/${e.id}`)).status, 200);
  assert.equal((await admin('GET', '/api/admin/orders?q=' + o.orderNo)).json.orders[0].event.name, '甲', '删掉展会，旧订单还能查到');
});

test('给展会选商品：没动过的库存不会被写回去', async (t) => {
  const { admin, E, product, order, stock } = await boot(t);
  const p = await product(), [a, b] = p.skus;
  await order(one(b.id, 2, 1500));
  await admin('PUT', `/api/admin/events/${E}/goods`, { goods: [{ skuId: b.id }] }); // 表单开着的时候卖掉了两件
  assert.equal(await stock(b.id), 3);
  assert.equal(await stock(a.id), undefined, '没勾的从这场移除');
  await admin('PUT', `/api/admin/events/${E}/goods`, { goods: [{ skuId: b.id, stock: 7 }, { skuId: a.id }] });
  assert.deepEqual([await stock(b.id), await stock(a.id)], [7, null]);
  for (const g of [[{ skuId: 99999 }], [{ skuId: b.id }, { skuId: b.id }], [{ skuId: b.id, stock: -1 }]]) assert.notEqual((await admin('PUT', `/api/admin/events/${E}/goods`, { goods: g })).status, 200);
  assert.equal(await stock(b.id), 7, '出错时整批不生效');
  await admin('PUT', '/api/admin/products/' + p.id, { ...p, skus: [...p.skus, { specName: 'C', price: 100 }] });
  assert.equal((await admin('GET', `/api/admin/events/${E}/goods`)).json.goods.length, 3, '新加的规格自动跟着商品在卖的场次');
});

test('网购链接：分享文字里取网址，平台要对得上', async (t) => {
  const { guest, admin, product } = await boot(t);
  const save = async (links) => (await admin('POST', '/api/admin/products', { name: 'x', images: [], status: 'on', events: [], links, skus: [{ specName: 'A', price: 100 }] }));
  const ok = await save({ taobao: '【淘宝】https://m.tb.cn/h.abc?tk=xyz CZ001 「星野立牌」点击链接直接打开', pdd: 'http://mobile.yangkeduo.com/goods.html?goods_id=1', booth: '', other: 'https://shop.example.com/a' });
  assert.deepEqual(ok.json.product.links, { taobao: 'https://m.tb.cn/h.abc?tk=xyz', pdd: 'https://mobile.yangkeduo.com/goods.html?goods_id=1', other: 'https://shop.example.com/a', otherName: '其他' });
  for (const bad of [{ taobao: 'https://evil.example/taobao.com' }, { taobao: 'https://taobao.com.evil.example/' }, { pdd: '没有网址' }, { booth: 'javascript:alert(1)' }, { other: 'https://a:b@x.com/' }]) assert.equal((await save(bad)).status, 400, JSON.stringify(bad));
  await product();
  const list = (await guest('GET', '/api/catalog')).json.products;
  assert.deepEqual(list.map((p) => [Object.keys(p.links).length > 0, Object.keys(p.at).length]), [[false, 1], [true, 0]]);
});

test('关注：群号和答案不下发，答对才给；店铺链接要对得上平台', async (t) => {
  const { guest, admin } = await boot(t);
  const follow = { taobao: { url: 'https://shop1.taobao.com/', qr: '' }, pdd: { url: '', qr: '' }, qq: { no: '123456789', url: 'https://qm.qq.com/q/abc', qr: '', question: '星野最喜欢做什么', answers: ['睡觉', 'Sleep'] } };
  assert.equal((await admin('PUT', '/api/admin/follow', follow)).status, 200);
  for (const u of ['/api/site', '/', '/shop']) { const x = (await guest('GET', u)).text; assert.ok(!x.includes('123456789') && !x.includes('睡觉') && !x.includes('qm.qq.com'), u); }
  assert.equal(code(await guest('POST', '/api/follow/qq', { answer: '吃饭' })), 'WRONG_ANSWER');
  assert.equal((await guest('POST', '/api/follow/qq', { answer: ' ＳＬＥＥＰ ' })).json.no, '123456789', '大小写、全半角、空格不影响');
  assert.equal((await admin('PUT', '/api/admin/follow', { ...follow, taobao: { url: 'https://evil.example/' } })).status, 400);
  assert.equal((await admin('PUT', '/api/admin/follow', { ...follow, qq: { ...follow.qq, answers: [] } })).status, 400);
  let last; for (let i = 0; i < 61; i++) last = await guest('POST', '/api/follow/qq', { answer: 'x' + i });
  assert.equal(last.status, 429);
});
