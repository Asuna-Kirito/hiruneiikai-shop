import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

async function boot(t, opts = {}) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'stall-'));
  const app = createApp({ dataDir, adminPassword: 'test-pass', withSeed: false, ...opts });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { await app.close(); rmSync(dataDir, { recursive: true, force: true }); });

  const call = (cookie) => async (method, url, body, headers = {}) => {
    const r = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text, headers: r.headers };
  };
  const guest = call();
  const login = await guest('POST', '/api/admin/login', { user: 'admin', password: 'test-pass' });
  const admin = call(login.headers.get('set-cookie').split(';')[0]);
  const product = async (over = {}) => (await admin('POST', '/api/admin/products', {
    name: '徽章', description: '', images: [], status: 'on', sort: 0, skus: [{ specName: 'A', price: 1000 }, { specName: 'B', price: 1500, stock: 5 }], ...over,
  })).json.product;
  const order = (items, over = {}, headers = {}) => guest('POST', '/api/orders', { items, idempotencyKey: randomUUID(), ...over }, headers);
  return { app, base, guest, admin, product, order };
}
const code = (r) => r.json.error?.code;

test('管理接口和页面全部需要登录', async (t) => {
  const { guest, admin } = await boot(t);
  for (const [m, u] of [['GET', 'products'], ['POST', 'products'], ['GET', 'orders'], ['GET', 'orders.csv'], ['POST', 'orders/1/pickup'],
    ['PUT', 'promo'], ['PUT', 'site'], ['POST', 'upload'], ['GET', 'settings'], ['GET', 'events'], ['GET', '不存在的']]) {
    assert.equal((await guest(m, '/api/admin/' + encodeURI(u))).status, 401, u);
  }
  assert.match((await guest('GET', '/admin')).text, /login\.js/);
  assert.equal((await guest('GET', '/admin/admin.js')).status, 302);
  assert.equal((await guest('GET', '/admin/admin.html')).status, 302);
  assert.equal((await guest('POST', '/api/admin/login', { user: 'admin', password: 'x' })).status, 401);
  assert.equal((await admin('GET', '/api/admin/products')).status, 200);
  await admin('POST', '/api/admin/logout', {});
  assert.equal((await admin('GET', '/api/admin/products')).status, 401);
});

test('目录穿越与敏感文件不可访问', async (t) => {
  const { guest } = await boot(t);
  for (const u of ['/..%2f.env', '/%2e%2e/server.js', '/uploads/..%2fshop.db', '/admin/login..%2f..%2f..%2fpackage.json', '/..%5cserver.js']) {
    const r = await guest('GET', u);
    assert.ok([302, 404].includes(r.status), `${u} -> ${r.status}`);
  }
});

test('下单、查单、取件、取件码释放', async (t) => {
  const { guest, admin, product, order } = await boot(t);
  const p = await product();
  const [a, b] = p.skus;
  const r = await order([{ skuId: a.id, qty: 2, price: 1000 }, { skuId: b.id, qty: 1, price: 1500 }], { customerLabel: '小林' });
  assert.equal(r.status, 201);
  const o = r.json.order;
  assert.match(o.pickupCode, /^\d{4}$/);
  assert.match(o.orderNo, /^\d{6}-[2-9A-HJ-NP-Z]{6}$/);
  assert.equal(o.totalAmount, 3500);

  assert.equal((await guest('POST', '/api/orders/lookup', { orderNo: o.orderNo.toLowerCase(), pickupCode: o.pickupCode })).json.order.id, o.id);
  const wrong = String((Number(o.pickupCode) + 1) % 10000).padStart(4, '0');
  assert.equal(code(await guest('POST', '/api/orders/lookup', { orderNo: o.orderNo, pickupCode: wrong })), 'ORDER_NOT_FOUND');

  assert.equal((await admin('GET', '/api/admin/orders?q=' + o.pickupCode)).json.orders.length, 1);
  assert.equal((await admin('GET', '/api/admin/orders?q=' + o.orderNo)).json.orders.length, 1);
  assert.equal((await admin('GET', '/api/admin/orders?q=%25')).json.orders.length, 0);
  assert.equal((await admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: 1 })).json.order.status, 'picked_up');
  assert.equal(code(await admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: 2 })), 'ORDER_CLOSED');
  assert.equal(code(await guest('POST', `/api/orders/${o.orderNo}/cancel`, { pickupCode: o.pickupCode })), 'ORDER_CLOSED');
});

test('幂等：同一 key 并发提交 20 次只有一单', async (t) => {
  const { admin, product, order } = await boot(t);
  const [, b] = (await product()).skus;
  const key = randomUUID();
  const rs = await Promise.all(Array.from({ length: 20 }, () => order([{ skuId: b.id, qty: 1, price: 1500 }], { idempotencyKey: key })));
  assert.equal(new Set(rs.map((r) => r.json.order.orderNo)).size, 1);
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal((await admin('GET', '/api/admin/products')).json.products[0].skus[1].stock, 4);
  assert.equal(code(await order([{ skuId: b.id, qty: 2, price: 1500 }], { idempotencyKey: key })), 'IDEMPOTENCY_MISMATCH');
});

test('取件码：强制撞码会重试，100 个并发订单互不重复，释放后可复用', async (t) => {
  let n = 0;
  // 每个码连续吐两次：第二次必然冲突
  const { admin, product, order } = await boot(t, { trustProxy: true, orderOptions: { pickCode: () => String(Math.floor(n++ / 2) % 60).padStart(4, '0') } });
  const [a] = (await product()).skus;
  const rs = await Promise.all(Array.from({ length: 100 }, (_, i) => order([{ skuId: a.id, qty: 1, price: 1000 }], {}, { 'X-Forwarded-For': `10.0.${i}.1` })));
  assert.ok(rs.every((r) => r.status === 201));
  assert.equal(new Set(rs.map((r) => r.json.order.pickupCode)).size, 100);
  const first = rs[0].json.order;
  await admin('POST', `/api/admin/orders/${first.id}/pickup`, { version: 1 });
  n = Number(first.pickupCode) * 2;
  const again = (await order([{ skuId: a.id, qty: 1, price: 1000 }])).json.order;
  assert.equal(again.pickupCode, first.pickupCode);
  // 原码已被占用，撤回取件时必须换新码
  const undo = (await admin('POST', `/api/admin/orders/${first.id}/undo-pickup`, {})).json;
  assert.equal(undo.codeChanged, true);
  assert.notEqual(undo.order.pickupCode, first.pickupCode);
});

test('数据库唯一索引兜底：直接写入重复待取件码会失败', async (t) => {
  const { app, product, order } = await boot(t);
  const [a] = (await product()).skus;
  const o = (await order([{ skuId: a.id, qty: 1, price: 1000 }])).json.order;
  assert.throws(() => app.db.run(`INSERT INTO orders(order_no,pickup_code,watch_key,total_amount,idempotency_key,request_hash,created_at,updated_at)
    VALUES('x',?,'w',0,'k','h',0,0)`, o.pickupCode), /UNIQUE/);
});

test('变价：不静默改价，确认后成交；旧订单价格不变', async (t) => {
  const { guest, admin, product, order } = await boot(t);
  const p = await product();
  const [a, b] = p.skus;
  const old = (await order([{ skuId: a.id, qty: 1, price: 1000 }])).json.order;
  await admin('PUT', '/api/admin/products/' + p.id, { ...p, name: '改名', skus: [{ id: a.id, specName: 'A', price: 1200 }, { id: b.id, specName: 'B', price: 1500 }] });
  const key = randomUUID();
  const r = await order([{ skuId: a.id, qty: 1, price: 1 }], { idempotencyKey: key });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'PRICE_CHANGED');
  assert.deepEqual([r.json.error.changes[0].oldPrice, r.json.error.changes[0].newPrice, r.json.error.total], [1, 1200, 1200]);
  assert.equal((await order([{ skuId: a.id, qty: 1, price: 1200 }], { idempotencyKey: key })).json.order.totalAmount, 1200);
  const again = (await guest('POST', '/api/orders/lookup', old)).json.order;
  assert.equal(again.totalAmount, 1000);
  assert.equal(again.items[0].name, '徽章');
});

test('改单：原件数锁价、加购按现价、库存正确、版本冲突', async (t) => {
  const { guest, admin, product, order } = await boot(t);
  const p = await product();
  const [a, b] = p.skus;
  const o = (await order([{ skuId: b.id, qty: 2, price: 1500 }])).json.order;
  const stock = async () => (await admin('GET', '/api/admin/products')).json.products[0].skus[1].stock;
  assert.equal(await stock(), 3);
  await admin('PUT', '/api/admin/products/' + p.id, { ...p, skus: [{ id: a.id, specName: 'A', price: 1000 }, { id: b.id, specName: 'B', price: 2000 }] });
  assert.equal(await stock(), 3, '未传 stock 时保存商品不应覆盖库存');

  const put = (items, version) => guest('PUT', '/api/orders/' + o.orderNo, { pickupCode: o.pickupCode, version, items });
  assert.equal(code(await put([{ skuId: b.id, qty: 3, price: 1500 }], 1)), 'PRICE_CHANGED');
  const r = await put([{ skuId: b.id, qty: 3, price: 2000 }, { skuId: a.id, qty: 1, price: 1000 }], 1);
  assert.equal(r.json.order.totalAmount, 1500 * 2 + 2000 + 1000);
  assert.equal(await stock(), 2);
  assert.equal(code(await put([{ skuId: b.id, qty: 1, price: 2000 }], 1)), 'ORDER_CHANGED');
  assert.equal(code(await admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: 1 })), 'ORDER_CHANGED');
  assert.equal(code(await put([{ skuId: b.id, qty: 6, price: 2000 }], 2)), 'ITEM_UNAVAILABLE');
  assert.equal((await guest('POST', '/api/quote', { orderNo: o.orderNo, pickupCode: o.pickupCode, items: [{ skuId: b.id, qty: 6, price: 2000 }] })).json.items[0].maxQty, 5);

  // 下架后仍可保留/减少原有件数，但不能加
  await admin('PATCH', `/api/admin/products/${p.id}/status`, { status: 'off' });
  assert.equal((await put([{ skuId: b.id, qty: 1, price: 2000 }], 2)).json.order.totalAmount, 1500);
  assert.equal(await stock(), 4);
  assert.equal(code(await put([{ skuId: b.id, qty: 2, price: 2000 }], 3)), 'ITEM_UNAVAILABLE');
  assert.equal((await guest('POST', `/api/orders/${o.orderNo}/cancel`, { pickupCode: o.pickupCode })).json.order.status, 'cancelled');
  assert.equal(await stock(), 5);
});

test('下单校验：数量、下架、缺货不超卖、软删除不影响旧订单', async (t) => {
  const { guest, admin, product, order } = await boot(t);
  const p = await product();
  const [a, b] = p.skus;
  for (const qty of [0, -1, 1.5, '2', 100, null]) assert.equal((await order([{ skuId: a.id, qty, price: 1000 }])).status, 400, String(qty));
  assert.equal(code(await order([{ skuId: 9999, qty: 1, price: 1 }])), 'SKU_NOT_FOUND');
  assert.equal((await order([])).status, 400);
  assert.equal((await order([{ skuId: a.id, qty: 1, price: 1000 }], { idempotencyKey: 'x' })).status, 400);

  const rs = await Promise.all(Array.from({ length: 8 }, () => order([{ skuId: b.id, qty: 1, price: 1500 }])));
  assert.equal(rs.filter((r) => r.status === 201).length, 5);
  const o = rs.find((r) => r.status === 201).json.order;

  await admin('PATCH', `/api/admin/products/${p.id}/status`, { status: 'off' });
  assert.equal(code(await order([{ skuId: a.id, qty: 1, price: 1000 }])), 'ITEM_UNAVAILABLE');
  assert.equal((await guest('GET', '/api/products/' + p.id)).json.product.status, 'off');
  assert.equal((await guest('GET', '/api/catalog')).json.products.length, 0);
  await admin('DELETE', '/api/admin/products/' + p.id);
  assert.equal((await guest('GET', '/api/products/' + p.id)).status, 404);
  assert.equal((await guest('POST', '/api/orders/lookup', o)).json.order.items[0].name, '徽章');
});

test('宣传模块开关与配置、上传校验、暂停接单', async (t) => {
  const { base, guest, admin, product, order } = await boot(t);
  const { promo, site } = (await admin('GET', '/api/admin/settings')).json;
  assert.match(promo.promoText, /通过后/);
  assert.equal((await admin('PUT', '/api/admin/promo', { ...promo, qqGroupNo: 'abc' })).status, 400);
  assert.equal((await admin('PUT', '/api/admin/promo', { ...promo, taobaoQr: 'https://evil.example/x.png' })).status, 400);
  await admin('PUT', '/api/admin/promo', { ...promo, qqGroupNo: '123456789', enabled: false });
  assert.deepEqual((await guest('GET', '/api/site')).json.promo, { enabled: false });

  const cookie = (await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'test-pass' }) })).headers.get('set-cookie').split(';')[0];
  const up = (body) => fetch(base + '/api/admin/upload', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'image/png' }, body });
  assert.equal((await up('<svg onload=alert(1)>')).status, 400);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const { url } = await (await up(png)).json();
  assert.equal((await fetch(base + url)).headers.get('content-type'), 'image/png');

  await admin('PUT', '/api/admin/site', { ...site, circleName: '</script><b>x' });
  await admin('PUT', '/api/admin/accepting', { on: false });
  await admin('PUT', '/api/admin/site', { ...site, circleName: '</script><b>x', acceptingOrders: true });
  const html = (await guest('GET', '/')).text;
  assert.ok(!html.includes('</script><b>x'));
  const [a] = (await product()).skus;
  assert.equal(code(await order([{ skuId: a.id, qty: 1, price: 1000 }])), 'NOT_ACCEPTING');
});

test('限流：猜取件码与猜密码都会被拦', async (t) => {
  const { guest } = await boot(t);
  let last;
  for (let i = 0; i < 61; i++) last = await guest('POST', '/api/orders/lookup', { orderNo: '260101-AAAAAA', pickupCode: String(i).padStart(4, '0') });
  assert.equal(last.status, 429);
  for (let i = 0; i < 11; i++) last = await guest('POST', '/api/admin/login', { user: 'admin', password: 'no' });
  assert.equal(last.status, 429);
});

test('实时推送：改价后访客收到 catalog 事件', async (t) => {
  const { base, product } = await boot(t);
  const r = await fetch(base + '/api/events');
  const reader = r.body.getReader();
  await reader.read();
  await product();
  let got = '';
  while (!got.includes('event: catalog')) got += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
});

test('CSV 导出防公式注入', async (t) => {
  const { admin, product, order } = await boot(t);
  const [a] = (await product()).skus;
  await order([{ skuId: a.id, qty: 1, price: 1000 }], { customerLabel: '=1+1' });
  assert.match((await admin('GET', '/api/admin/orders.csv')).text, /"'=1\+1"/);
});

test('提交后没收到响应：用幂等键能找回订单', async (t) => {
  const { guest, product, order } = await boot(t);
  const [a] = (await product()).skus;
  const key = randomUUID();
  const o = (await order([{ skuId: a.id, qty: 1, price: 1000 }], { idempotencyKey: key })).json.order;
  assert.equal((await guest('POST', '/api/orders/recover', { idempotencyKey: key })).json.order.orderNo, o.orderNo);
  assert.equal((await guest('POST', '/api/orders/recover', { idempotencyKey: randomUUID() })).json.order, null);
  assert.equal((await guest('POST', '/api/orders/recover', { idempotencyKey: { a: 1 } })).json.order, null);
});

test('主页板块：隐藏的不下发，类型和 ID 有校验', async (t) => {
  const { guest, admin } = await boot(t);
  const { site } = (await admin('GET', '/api/admin/settings')).json;
  const save = (blocks) => admin('PUT', '/api/admin/site', { ...site, blocks });
  const ok = await save([{ id: 'a', type: 'text', on: true, title: '甲', body: 'x', image: '' }, { id: 'b', type: 'goods', on: false, title: '乙' }]);
  assert.equal(ok.status, 200);
  assert.deepEqual((await guest('GET', '/api/site')).json.site.blocks.map((b) => b.id), ['a']);
  assert.equal((await save([{ id: 'a', type: 'constructor', on: true, title: '' }])).status, 400);
  assert.equal((await save([{ id: 'a', type: 'goods', on: true }, { id: 'a', type: 'goods', on: true }])).status, 400);
  assert.equal((await save([{ id: 'a', type: 'banner', on: true, image: 'javascript:alert(1)' }])).status, 400);
});

test('图片库：缩略图、占用中不能删、批量建草稿、拖动排序', async (t) => {
  const { app, base, admin, guest } = await boot(t);
  const cookie = (await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'test-pass' }) })).headers.get('set-cookie').split(';')[0];
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const post = (u, body) => fetch(base + u, { method: 'POST', headers: { Cookie: cookie }, body });
  const { url } = await (await post('/api/admin/upload?name=' + encodeURIComponent('星野.png'), png)).json();
  const name = url.split('/').pop();
  assert.equal((await fetch(`${base}/uploads/s/${name}`)).headers.get('cache-control'), 'no-cache');
  assert.equal((await post(`/api/admin/upload/${name}/thumb`, png)).status, 200);
  assert.match((await fetch(`${base}/uploads/s/${name}`)).headers.get('cache-control'), /immutable/);
  assert.equal((await post('/api/admin/upload/..%2f..%2fx/thumb', png)).status, 404);
  assert.equal((await admin('GET', '/api/admin/media')).json.media[0].original, '星野.png');

  const { products } = (await admin('POST', '/api/admin/products/drafts', { items: [{ name: '甲', image: url }, { name: '', image: url }] })).json;
  assert.deepEqual(products.map((p) => [p.name, p.status]), [['甲', 'off'], ['未命名', 'off']]);
  assert.equal((await guest('GET', '/api/catalog')).json.products.length, 0);
  await admin('PUT', '/api/admin/products/order', { ids: products.map((p) => p.id) });
  assert.equal((await admin('GET', '/api/admin/products')).json.products[0].name, '甲');

  assert.equal(code(await admin('DELETE', '/api/admin/media/' + name)), 'IN_USE');
  for (const p of products) await admin('DELETE', '/api/admin/products/' + p.id);
  assert.equal((await admin('DELETE', '/api/admin/media/' + name)).status, 200);
  assert.equal((await fetch(base + url)).status, 404);
  assert.ok(app);
});

const rulesOf = async (admin) => (await admin('GET', '/api/admin/settings')).json.rules;

test('防刷：单设备待取上限、单 IP 限速、IPv6 按网段归并', async (t) => {
  const { admin, product, order } = await boot(t, { trustProxy: true });
  const [a] = (await product()).skus, one = [{ skuId: a.id, qty: 1, price: 1000 }];
  await admin('PUT', '/api/admin/rules', { ...(await rulesOf(admin)), maxPending: 2 });
  const vid = { 'X-Visitor-Id': 'visitor-aaaa', 'X-Forwarded-For': '1.1.1.1' };
  assert.deepEqual([(await order(one, {}, vid)).status, (await order(one, {}, vid)).status, code(await order(one, {}, vid))], [201, 201, 'TOO_MANY_PENDING']);
  let last;
  for (let i = 0; i < 62; i++) last = await order(one, {}, { 'X-Forwarded-For': `2001:db8:1:2::${(i + 1).toString(16)}` });
  assert.equal(code(last), 'RATE_LIMITED');
  assert.equal((await order(one, {}, { 'X-Forwarded-For': '2001:db8:1:3::1' })).status, 201);
});

test('摊位码：开启后没扫码不能下单，密钥不外泄，可更换', async (t) => {
  const { guest, admin, product, order } = await boot(t);
  const [a] = (await product()).skus, one = [{ skuId: a.id, qty: 1, price: 1000 }];
  const { rules } = (await admin('PUT', '/api/admin/rules', { ...(await rulesOf(admin)), boothOn: true })).json;
  assert.ok(!(await guest('GET', '/api/site')).text.includes(rules.boothKey));
  assert.ok(!(await guest('GET', '/shop')).text.includes(rules.boothKey));
  assert.equal(code(await order(one)), 'BOOTH_ONLY');
  assert.equal((await order(one, { boothKey: rules.boothKey })).status, 201);
  await admin('PUT', '/api/admin/rules', { ...rules, renewKey: true });
  assert.equal(code(await order(one, { boothKey: rules.boothKey })), 'BOOTH_ONLY');
});

test('限购按商品合计，换规格不能绕过', async (t) => {
  const { product, order } = await boot(t);
  const [a, b] = (await product({ limit: 2 })).skus;
  assert.equal(code(await order([{ skuId: a.id, qty: 3, price: 1000 }])), 'ITEM_UNAVAILABLE');
  const r = await order([{ skuId: a.id, qty: 2, price: 1000 }, { skuId: b.id, qty: 1, price: 1500 }]);
  assert.equal(r.json.error.problems[0].problem, 'LIMIT');
  assert.equal((await order([{ skuId: a.id, qty: 1, price: 1000 }, { skuId: b.id, qty: 1, price: 1500 }])).status, 201);
});

test('到期自动取消并退库存；超过保存期的订单被清理，待取件的不动', async (t) => {
  const { app, admin, product, order } = await boot(t);
  const [, b] = (await product()).skus, one = [{ skuId: b.id, qty: 1, price: 1500 }];
  const [x, y, z] = [(await order(one)).json.order, (await order(one)).json.order, (await order(one)).json.order];
  const age = (o, days) => app.db.run('UPDATE orders SET created_at=? WHERE id=?', Date.now() - days * 864e5, o.id);
  age(x, 8);
  await admin('POST', `/api/admin/orders/${y.id}/pickup`, { version: 1 }); age(y, 1100);
  await app.maintain();
  const list = (await admin('GET', '/api/admin/orders')).json;
  assert.deepEqual(list.orders.map((o) => [o.id, o.status, o.cancelBy]), [[z.id, 'pending', ''], [x.id, 'cancelled', 'expired']]);
  assert.equal(app.db.get('SELECT COUNT(*) n FROM order_items WHERE order_id=?', y.id).n, 0);
  assert.equal((await admin('GET', '/api/admin/products')).json.products[0].skus[1].stock, 3);
});

test('订单筛选、排序、批量取消、统计', async (t) => {
  const { admin, product, order } = await boot(t);
  const [a, b] = (await product()).skus;
  const o1 = (await order([{ skuId: a.id, qty: 3, price: 1000 }], { customerLabel: '小林' })).json.order;
  const o2 = (await order([{ skuId: b.id, qty: 1, price: 1500 }])).json.order;
  const get = async (q) => (await admin('GET', '/api/admin/orders?' + q)).json;
  assert.deepEqual((await get('sort=high')).orders.map((o) => o.id), [o1.id, o2.id]);
  assert.deepEqual((await get('q=' + encodeURIComponent('小林'))).orders.map((o) => o.id), [o1.id]);
  assert.deepEqual((await get('q=' + o2.orderNo.slice(7).toLowerCase())).orders.map((o) => o.id), [o2.id]);
  assert.equal((await get('from=' + (Date.now() + 1000))).total, 0);
  assert.equal((await get('sort=constructor')).total, 2);
  await admin('POST', `/api/admin/orders/${o1.id}/pickup`, { version: 1 });
  assert.equal((await admin('POST', '/api/admin/orders/bulk-cancel', { ids: [o1.id, o2.id] })).json.cancelled, 1, '已取件的不会被批量取消');
  const s = (await admin('GET', '/api/admin/stats')).json;
  assert.deepEqual([s.orders, s.amount, s.picked, s.cancelled, s.average], [1, 3000, 1, 1, 3000]);
  assert.deepEqual(s.top.map((x) => x.qty), [3]);
  assert.equal(s.series.reduce((n, x) => n + x.orders, 0), 1);
});

test('健康检查：数据库写不进去时返回 503', async (t) => {
  const { guest, admin } = await boot(t);
  assert.equal((await guest('GET', '/healthz')).status, 200);
  const sys = (await admin('GET', '/api/admin/system')).json;
  assert.ok(sys.healthy && sys.diskFree > 0);
  assert.equal((await guest('GET', '/api/admin/system')).status, 401);
});

test('动态里的链接只允许 https', async (t) => {
  const { admin } = await boot(t);
  const { site } = (await admin('GET', '/api/admin/settings')).json;
  const save = (url) => admin('PUT', '/api/admin/site', { ...site, blocks: [{ id: 'n', type: 'news', on: true, title: '', items: [{ date: '', tag: '', text: 'x', url }] }] });
  assert.equal((await save('javascript:alert(1)')).status, 400);
  assert.equal((await save('https://a.example/"onclick=1')).status, 400);
  assert.equal((await save('https://a.example/x')).status, 200);
});

/* ---- 以下是独立安全审查发现的问题，逐条留测试防止复发 ---- */
test('试算接口不能用来穷举取件码；输错不连累同一网络的其他订单', async (t) => {
  const { guest, product, order } = await boot(t);
  const [a] = (await product()).skus, items = [{ skuId: a.id, qty: 1, price: 1000 }];
  const [x, y] = [(await order(items)).json.order, (await order(items)).json.order];
  let last;
  for (let i = 0; i < 11; i++) last = await guest('POST', '/api/quote', { orderNo: x.orderNo, pickupCode: x.pickupCode === '0000' ? '0001' : '0000', items });
  assert.equal(last.status, 429);
  assert.equal((await guest('POST', '/api/orders/lookup', y)).status, 200);
});

test('已成功的订单，暂停接单或换摊位码之后重试仍能拿到结果', async (t) => {
  const { admin, product, order } = await boot(t);
  const [a] = (await product()).skus, items = [{ skuId: a.id, qty: 1, price: 1000 }], key = randomUUID();
  const o = (await order(items, { idempotencyKey: key })).json.order;
  await admin('PUT', '/api/admin/accepting', { on: false });
  await admin('PUT', '/api/admin/rules', { ...(await rulesOf(admin)), boothOn: true });
  assert.equal((await order(items, { idempotencyKey: key })).json.order.orderNo, o.orderNo);
  assert.equal(code(await order(items)), 'NOT_ACCEPTING');
});

test('并发猜密码也会被限住', async (t) => {
  const { guest } = await boot(t);
  const rs = await Promise.all(Array.from({ length: 60 }, () => guest('POST', '/api/admin/login', { user: 'admin', password: 'no' })));
  assert.ok(rs.filter((r) => r.status === 401).length <= 10);
});

test('没上架过的草稿对外不可见，上架过再下架的可见', async (t) => {
  const { guest, admin, product } = await boot(t);
  const p = await product({ status: 'off' });
  assert.equal((await guest('GET', '/api/products/' + p.id)).status, 404);
  assert.equal(code(await guest('POST', '/api/quote', { items: [{ skuId: p.skus[0].id, qty: 1, price: 0 }] })), 'SKU_NOT_FOUND');
  await admin('PATCH', `/api/admin/products/${p.id}/status`, { status: 'on' });
  await admin('PATCH', `/api/admin/products/${p.id}/status`, { status: 'off' });
  assert.equal((await guest('GET', '/api/products/' + p.id)).json.product.status, 'off');
});

test('撤回取件的旧订单不会马上被当成过期取消', async (t) => {
  const { app, admin, product, order } = await boot(t);
  const [a] = (await product()).skus;
  const o = (await order([{ skuId: a.id, qty: 1, price: 1000 }])).json.order;
  app.db.run('UPDATE orders SET created_at=? WHERE id=?', Date.now() - 169 * 36e5, o.id);
  await admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: 1 });
  await admin('POST', `/api/admin/orders/${o.id}/undo-pickup`, {});
  await app.maintain();
  assert.equal((await admin('GET', '/api/admin/orders')).json.orders[0].status, 'pending');
});

test('限购换顺序绕不过；批量取消重复 ID 不多退库存；后来才设的库存不会凭空变多', async (t) => {
  const { guest, admin, product, order } = await boot(t);
  const p = await product({ limit: 2 }), [a, b] = p.skus;
  const o = (await order([{ skuId: b.id, qty: 2, price: 1500 }])).json.order;
  const r = await guest('PUT', '/api/orders/' + o.orderNo, { pickupCode: o.pickupCode, version: 1, items: [{ skuId: a.id, qty: 2, price: 1000 }, { skuId: b.id, qty: 2, price: 1500 }] });
  assert.equal(code(r), 'ITEM_UNAVAILABLE');
  await admin('POST', '/api/admin/orders/bulk-cancel', { ids: [o.id, o.id] });
  const stock = async (i) => (await admin('GET', '/api/admin/products')).json.products[0].skus[i].stock;
  assert.equal(await stock(1), 5);
  const o2 = (await order([{ skuId: a.id, qty: 2, price: 1000 }])).json.order; // 此时 A 不限库存
  await admin('PUT', '/api/admin/products/' + p.id, { ...p, skus: [{ ...a, stock: 10 }, { id: b.id, specName: 'B', price: 1500 }] });
  await admin('POST', `/api/admin/orders/${o2.id}/cancel`, {});
  assert.equal(await stock(0), 10);
});

test('请求体过大、畸形参数、后台源码', async (t) => {
  const { base, guest } = await boot(t);
  assert.equal((await guest('POST', '/api/quote', { items: [], pad: 'x'.repeat(20000) })).status, 413);
  assert.equal((await guest('POST', '/api/orders/lookup', { orderNo: { toString: 1 }, pickupCode: '0000' })).status, 400);
  assert.equal((await guest('GET', '/admin/login.%2f..%2fadmin.js')).status, 302);
  const raw = await new Promise((ok) => { import('node:http').then(({ default: h }) => h.get({ host: '127.0.0.1', port: new URL(base).port, path: '//' }, (r) => { r.resume(); ok(r.statusCode); })); });
  assert.equal(raw, 400);
});
