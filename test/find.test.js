import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, code } from './helpers.js';

const MAIL = { on: true, host: 'smtp.example.com', port: 465, user: 'u', pass: 'p', from: 'shop@example.com', siteUrl: 'https://shop.example.com/' };
/** 假邮局：记下每封信 */
const post = () => { const box = []; return { box, mailOptions: { send: async (conf, m) => { box.push(m); } } }; };
const until = async (fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('等不到'); };

test('一个邮箱多笔订单；没开通邮件时只给线索，不给码；凭取件码能打开', async (t) => {
  const { guest, admin, product, order } = await boot(t);
  const items = [{ skuId: (await product()).skus[0].id, qty: 1, price: 1000 }];
  const [a, b] = [(await order(items, { email: 'Hoshino@QQ.com' })).json.order, (await order(items, { email: 'hoshino@qq.com' })).json.order];
  await order(items, { email: 'other@qq.com' });
  const r = await guest('POST', '/api/orders/find', { email: ' HOSHINO@qq.com ' });
  assert.equal(r.json.kind, 'hints');
  assert.equal(r.json.orders.length, 2);
  for (const o of [a, b]) assert.ok(!r.text.includes(o.pickupCode + '"') && !r.text.includes(o.orderNo), '线索里没有取件码和完整订单号');
  assert.equal((await guest('POST', '/api/orders/find/pickup', { email: 'hoshino@qq.com', pickupCode: a.pickupCode })).json.order.orderNo, a.orderNo);
  assert.equal(code(await guest('POST', '/api/orders/find/pickup', { email: 'other@qq.com', pickupCode: a.pickupCode })), 'ORDER_NOT_FOUND');
  assert.equal((await guest('POST', '/api/orders/find', { orderNo: a.orderNo.toLowerCase() })).json.order.email, 'h***o@qq.com', '凭订单号看到的邮箱是打码的');
  assert.equal((await guest('POST', '/api/orders/find', { orderNo: a.orderNo, email: 'HOSHINO@qq.com' })).json.order.id, a.id, '两个都对，直接打开');
  assert.equal(code(await guest('POST', '/api/orders/find', { orderNo: a.orderNo, email: 'other@qq.com' })), 'ORDER_NOT_FOUND', '对不上就不给');
  assert.equal(code(await guest('POST', '/api/orders/find', { orderNo: a.pickupCode })), 'IS_PICKUP_CODE');
  for (const b of [{}, { orderNo: { a: 1 } }, { email: [1] }]) assert.equal((await guest('POST', '/api/orders/find', b)).status, 400);
  await guest('POST', `/api/orders/${a.orderNo}/cancel`, { pickupCode: a.pickupCode });
  assert.equal((await guest('POST', '/api/orders/find', { email: 'hoshino@qq.com' })).json.orders.length, 1, '取消的不再列出来');
  assert.equal((await admin('GET', '/api/admin/orders?q=hoshino@qq.com')).json.total, 2, '摊主按邮箱能查到');
});

test('凭邮箱猜取件码会被拦', async (t) => {
  const { guest, product, order } = await boot(t, { trustProxy: true });
  const o = (await order([{ skuId: (await product()).skus[0].id, qty: 1, price: 1000 }])).json.order;
  let last;
  for (let i = 0; i < 21; i++) last = await guest('POST', '/api/orders/find/pickup', { email: 'a@example.com', pickupCode: String((Number(o.pickupCode) + 1 + i) % 10000).padStart(4, '0') }, { 'X-Forwarded-For': `10.1.${i}.1` });
  assert.equal(last.status, 429, '换着 IP 猜也不行');
});

test('开通邮件：下单发取件码；找回要先收验证码；错 5 次、过期、用过都作废', async (t) => {
  const { box, mailOptions } = post(), { app, guest, admin, product, order } = await boot(t, { mailOptions });
  assert.equal((await admin('PUT', '/api/admin/mail', MAIL)).status, 200);
  assert.ok(!(await admin('GET', '/api/admin/mail')).text.includes('"pass"'), '密码只写不读');
  const items = [{ skuId: (await product()).skus[0].id, qty: 1, price: 1000 }], o = (await order(items)).json.order;
  await order(items);
  const m = await until(() => box.find((x) => x.text.includes(o.orderNo)));
  assert.deepEqual([m.to, m.subject.includes(o.pickupCode), m.text.includes('https://shop.example.com/shop#/find/')], ['a@example.com', true, true]);

  assert.deepEqual((await guest('POST', '/api/orders/find', { email: 'nobody@example.com' })).json, { kind: 'code', email: 'nobody@example.com' }, '没有订单也这么回，不透露');
  assert.deepEqual((await guest('POST', '/api/orders/find', { email: 'a@example.com' })).json, { kind: 'code', email: 'a@example.com' });
  assert.equal((await guest('POST', '/api/orders/find', { email: 'a@example.com' })).status, 429, '一分钟只发一次');
  const c = (await until(() => box.find((x) => x.subject.startsWith('验证码')))).subject.slice(-6), use = (x) => guest('POST', '/api/orders/find/code', { email: 'a@example.com', code: x });
  assert.ok(!box.some((x) => x.to === 'nobody@example.com'));
  assert.equal(code(await use(c === '000000' ? '000001' : '000000')), 'BAD_CODE');
  assert.equal((await use(c)).json.orders.length, 2);
  assert.equal(code(await use(c)), 'BAD_CODE', '只能用一次');

  const again = async () => { app.db.run('DELETE FROM tokens'); box.length = 0; };
  await again();
  const { issue } = { issue: async (q) => { await guest('POST', '/api/orders/find', { email: q }); return (await until(() => box.find((x) => x.to === q && x.subject.startsWith('验证码')))).subject.slice(-6); } };
  await order(items, { email: 'b@example.com' });
  const c2 = await issue('b@example.com'), use2 = (x) => guest('POST', '/api/orders/find/code', { email: 'b@example.com', code: x });
  for (let i = 0; i < 5; i++) await use2(c2 === '111111' ? '222222' : '111111');
  assert.equal(code(await use2(c2)), 'BAD_CODE', '错五次后对的也不行');
  await order(items, { email: 'c@example.com' });
  const c3 = await issue('c@example.com');
  app.db.run('UPDATE tokens SET expires_at=?', Date.now() - 1);
  assert.equal(code(await guest('POST', '/api/orders/find/code', { email: 'c@example.com', code: c3 })), 'BAD_CODE', '过期');
});

test('邮件发不出去：下单照常成功，隔一会儿重试；被永久拒收就不再试', async (t) => {
  let mode = 'down'; const box = [];
  const { app, admin, product, order } = await boot(t, { mailOptions: { send: async (c, m) => { if (mode === 'down') throw new Error('连不上'); if (mode === 'reject') throw Object.assign(new Error('550'), { permanent: true }); box.push(m); } } });
  await admin('PUT', '/api/admin/mail', MAIL);
  const items = [{ skuId: (await product()).skus[0].id, qty: 1, price: 1000 }];
  assert.equal((await order(items)).status, 201);
  await until(() => app.db.get('SELECT tries FROM outbox')?.tries === 1);
  assert.match((await admin('GET', '/api/admin/mail')).json.status.lastError, /连不上/);
  mode = 'ok'; app.db.run('UPDATE outbox SET next_at=0'); app.mailer.kick();
  await until(() => box.length === 1 && !app.db.get('SELECT 1 FROM outbox'));
  mode = 'reject'; await order(items);
  await until(() => /550/.test(app.mailer.status().lastError) && !app.db.get('SELECT 1 FROM outbox'));
});

test('拿别人的邮箱反复下单，最多收到 10 封', async (t) => {
  const { box, mailOptions } = post(), { app, admin, product, order } = await boot(t, { mailOptions });
  await admin('PUT', '/api/admin/mail', MAIL);
  const items = [{ skuId: (await product()).skus[0].id, qty: 1, price: 1000 }];
  for (let i = 0; i < 14; i++) assert.equal((await order(items, { email: 'victim@example.com' })).status, 201);
  await until(() => !app.db.get('SELECT 1 FROM outbox') && box.length >= 10);
  assert.equal(box.length, 10);
});

test('反馈：能提交、有上限、后台能处理', async (t) => {
  const { guest, admin } = await boot(t);
  assert.equal((await guest('POST', '/api/feedback', { kind: 'bug', body: '' })).status, 400);
  assert.equal((await guest('POST', '/api/feedback', { kind: 'x', body: 'a' })).status, 400);
  await guest('POST', '/api/feedback', { kind: 'bug', body: '点了没反应', contact: 'q', page: '/shop', errors: ['TypeError', { a: 1 }] });
  const r = (await admin('GET', '/api/admin/feedback')).json;
  assert.deepEqual([r.open, r.feedback[0].body], [1, '点了没反应']);
  assert.equal((await admin('PATCH', '/api/admin/feedback/' + r.feedback[0].id, { done: true })).json.open, 0);
  assert.equal((await admin('GET', '/api/admin/feedback?done=1')).json.feedback.length, 1);
  assert.equal((await admin('DELETE', '/api/admin/feedback/' + r.feedback[0].id)).status, 200);
  let last; for (let i = 0; i < 11; i++) last = await guest('POST', '/api/feedback', { kind: 'idea', body: 'x' });
  assert.equal(last.status, 429);
});
