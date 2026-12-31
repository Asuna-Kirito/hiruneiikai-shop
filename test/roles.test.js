/* 场次隔离、临时账号、两个人同时改、订单留痕、邮箱选填与自动抹除 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, code, day } from './helpers.js';

async function hire(s, over, by = s.admin) {
  const r = await by('POST', '/api/admin/users', { name: '', email: '', events: [s.E], ...over }); assert.equal(r.status, 200, r.text);
  const { path } = r.json.link, call = s.client(); await call('POST', '/api/admin/reset', { token: path.split('#')[1], password: 'team-Pass-77' });
  return { user: r.json.user, call: await s.login(over.username, 'team-Pass-77') };
}
test('场次负责人：自己那场能取货、取消、处理缺货、改库存、看数据、导出；别的场一概看不到', async (t) => {
  const s = await boot(t), { admin, guest, E, event, product, order } = s, F = (await event({ name: '乙场' })).id, p = await product({ events: [E, F] }), k = p.skus[0].id, mk = async (e) => (await order([{ skuId: k, qty: 1, price: 1000 }], { eventId: e })).json.order;
  const mine = await mk(E), other = await mk(F), { call } = await hire(s, { username: 'lead1', name: '小甲', role: 'lead' });
  const l = (await call('GET', '/api/admin/orders')).json; assert.deepEqual(l.orders.map((o) => o.id), [mine.id]); assert.equal(l.stats.pending, 1); assert.equal(l.orders[0].email, 'a@example.com', '负责人看得到邮箱，方便联系');
  assert.equal((await call('GET', '/api/admin/orders?event=' + F)).json.orders.length, 0); assert.deepEqual((await call('GET', '/api/admin/events')).json.events.map((e) => e.id), [E]);
  for (const [m, u, b] of [['POST', `orders/${other.id}/pickup`, { version: 1 }], ['POST', `orders/${other.id}/cancel`, {}], ['POST', `orders/${other.id}/remove-item`, { skuId: k, version: 1 }], ['GET', `events/${F}/goods`], ['PUT', `events/${F}/goods`, { goods: [] }], ['PUT', `events/${F}/accepting`, { on: false }]]) assert.equal((await call(m, '/api/admin/' + u, b)).status, 404, u);
  for (const [m, u] of [['PUT', 'events/' + E], ['POST', 'products'], ['PUT', 'site'], ['PUT', 'accepting'], ['GET', 'users'], ['GET', 'settings'], ['GET', 'system'], ['POST', 'orders/bulk-cancel']]) assert.equal(code(await call(m, '/api/admin/' + u, m === 'GET' ? undefined : {})), 'FORBIDDEN', u);
  const csv = (await call('GET', '/api/admin/orders.csv')).text; assert.ok(csv.includes(mine.orderNo) && !csv.includes(other.orderNo)); const st = (await call('GET', '/api/admin/stats')).json; assert.equal(st.orders, 1); assert.deepEqual(st.places.map((x) => x.event_id ?? x.eventId ?? x.name).length, 1);
  assert.deepEqual(Object.keys((await call('GET', '/api/admin/products')).json.products[0].at), [String(E)], '看不到别场带了多少货');
  assert.equal((await call('PUT', `/api/admin/events/${E}/goods`, { goods: [{ skuId: k, stock: 3 }] })).status, 200); assert.equal((await call('POST', `/api/admin/orders/${mine.id}/cancel`, { note: '没货' })).status, 200); assert.equal((await guest('POST', '/api/orders/lookup', { orderNo: mine.orderNo })).json.order.note, '没货');
});
test('取货员比负责人少：不能取消、导出、看数据、看邮箱', async (t) => {
  const s = await boot(t), [k] = (await s.product()).skus, o = (await s.order([{ skuId: k.id, qty: 1, price: 1000 }])).json.order, { call } = await hire(s, { username: 'hand1', role: 'staff' });
  const [x] = (await call('GET', '/api/admin/orders')).json.orders; assert.equal(x.email, undefined); assert.equal(x.log, undefined); for (const [m, u] of [['POST', `orders/${o.id}/cancel`], ['GET', 'stats'], ['GET', 'orders.csv'], ['GET', 'products'], ['PUT', `events/${s.E}/goods`]]) assert.equal(code(await call(m, '/api/admin/' + u, m === 'GET' ? undefined : {})), 'FORBIDDEN', u); assert.equal((await call('POST', `/api/admin/orders/${o.id}/pickup`, { version: 1 })).status, 200);
});
test('管理员只能管取货员和负责人的账号，升不了自己，也碰不到超级管理员', async (t) => {
  const s = await boot(t), { call, user } = await hire(s, { username: 'boss', role: 'admin' }), { user: h } = await hire(s, { username: 'hand1', role: 'staff' }, call), me = (await s.admin('GET', '/api/admin/me')).json.user;
  assert.deepEqual((await call('GET', '/api/admin/users')).json.users.map((u) => u.username), ['hand1']); for (const [m, u, b] of [['POST', 'users', { username: 'x9', role: 'admin' }], ['POST', 'users', { username: 'x9', role: 'super' }], ['PUT', 'users/' + h.id, { username: 'hand1', role: 'super' }], ['PUT', 'users/' + user.id, { username: 'boss', role: 'super' }], ['PUT', 'users/' + me.id, { username: 'admin', role: 'staff', events: [s.E] }], ['POST', `users/${me.id}/link`, {}], ['DELETE', 'users/' + me.id]]) assert.equal(code(await call(m, '/api/admin/' + u, b)), 'FORBIDDEN', m + u + JSON.stringify(b));
  assert.equal((await call('DELETE', '/api/admin/users/' + h.id)).status, 200);
});
test('临时账号：过了那天立刻不能用，延长后又能用；日期乱填不收', async (t) => {
  const s = await boot(t), { call, user } = await hire(s, { username: 'temp1', role: 'staff', expiresOn: day(1) }), set = (d) => s.admin('PUT', '/api/admin/users/' + user.id, { username: 'temp1', role: 'staff', events: [s.E], expiresOn: d });
  assert.equal(user.expiresOn, day(1)); assert.equal((await call('GET', '/api/admin/me')).status, 200); await set(day(-1)); assert.equal((await call('GET', '/api/admin/me')).status, 401); const c = s.client(); assert.equal(code(await c('POST', '/api/admin/login', { user: 'temp1', password: 'team-Pass-77' })), 'ACCOUNT_EXPIRED'); await set(day(0)); assert.equal((await c('POST', '/api/admin/login', { user: 'temp1', password: 'team-Pass-77' })).status, 200, '到期那天整天都能用'); assert.equal((await set('2026-99-01')).status, 400); assert.equal((await set('')).json.user.expiresOn, '');
});
test('两个管理员同时改：后保存的会被告知是谁改的，不会悄悄盖掉；确认后可以用自己的', async (t) => {
  const s = await boot(t), { admin } = s, { call } = await hire(s, { username: 'boss', name: '小乙', role: 'admin' }), p = await s.product(), body = (name, seen) => ({ ...p, name, seen });
  assert.equal((await call('PUT', '/api/admin/products/' + p.id, body('乙改的', p.updatedAt))).status, 200); const r = await admin('PUT', '/api/admin/products/' + p.id, body('甲改的', p.updatedAt)); assert.equal(code(r), 'EDIT_CONFLICT'); assert.equal(r.json.error.who, '小乙'); assert.ok(r.json.error.at > 0); assert.equal((await admin('PUT', '/api/admin/products/' + p.id, body('甲改的'))).json.product.name, '甲改的');
  const e = (await admin('GET', '/api/admin/events')).json.events[0]; await call('PUT', '/api/admin/events/' + e.id, { ...e, name: '新名', seen: e.updatedAt }); assert.equal(code(await admin('PUT', '/api/admin/events/' + e.id, { ...e, name: '旧名', seen: e.updatedAt })), 'EDIT_CONFLICT');
  const a = (await admin('GET', '/api/admin/settings')).json; for (const k of ['site', 'rules', 'follow']) { assert.equal((await call('PUT', '/api/admin/' + k, { ...a[k], ...(k === 'site' ? { notice: 'x' } : k === 'rules' ? { lowStock: 9 } : { taobao: { url: 'https://shop1.taobao.com/' } }), seen: a.seen[k] })).status, 200, k); assert.equal(code(await admin('PUT', '/api/admin/' + k, { ...a[k], seen: a.seen[k] })), 'EDIT_CONFLICT', k); }
  const b = (await admin('GET', '/api/admin/settings')).json; await call('PUT', '/api/admin/accepting', { on: false }); assert.equal((await admin('PUT', '/api/admin/site', { ...b.site, seen: b.seen.site })).status, 200, '暂停接单不算改主页');
});
test('订单全过程留痕：谁、什么时候、做了什么；订单清理时一起删', async (t) => {
  const s = await boot(t), { admin, guest, app } = s, [a, b] = (await s.product()).skus, o = (await s.order([{ skuId: a.id, qty: 1, price: 1000 }, { skuId: b.id, qty: 1, price: 1500 }])).json.order, log = async (id = o.id) => (await admin('GET', '/api/admin/orders?q=' + o.orderNo)).json.orders.find((x) => x.id === id).log; await admin('PUT', '/api/admin/me', { name: '老板' });
  await guest('PUT', '/api/orders/' + o.orderNo, { pickupCode: o.pickupCode, version: 1, items: [{ skuId: a.id, qty: 2, price: 1000 }, { skuId: b.id, qty: 1, price: 1500 }] }); await admin('POST', `/api/admin/orders/${o.id}/remove-item`, { skuId: b.id, note: '印坏了', soldOut: false, version: 2 }); await admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: 3 }); await admin('POST', `/api/admin/orders/${o.id}/undo-pickup`, {}); await admin('POST', `/api/admin/orders/${o.id}/cancel`, { note: '不要了' });
  const l = await log(); assert.deepEqual(l.map((x) => [x.who, x.action]), [['顾客', '下单'], ['顾客', '改单'], ['老板', '拿掉缺货'], ['老板', '收款取货'], ['老板', '撤回取货'], ['老板', '取消']]); assert.match(l[0].detail, /徽章 A×1.*¥25/); assert.match(l[1].detail, /¥25→¥35/); assert.equal(l[3].detail, '¥20');
  assert.ok(!JSON.stringify((await guest('POST', '/api/orders/lookup', { orderNo: o.orderNo })).json).includes('老板'), '顾客看不到是谁操作的'); app.db.run('UPDATE orders SET created_at=1 WHERE id=?', o.id); await app.maintain(); assert.equal(app.db.get('SELECT COUNT(*) n FROM order_log').n, 0);
});
test('邮箱选填：不填也能下单、用订单号找回；结束满期限后自动抹掉，没取的不动', async (t) => {
  const s = await boot(t), { app, guest, admin } = s, [k] = (await s.product()).skus, mk = async (email) => (await s.order([{ skuId: k.id, qty: 1, price: 1000 }], { email })).json.order, a = await mk(''), b = await mk('b@qq.com'), c = await mk('c@qq.com'); assert.equal(a.email, '');
  assert.equal((await guest('POST', '/api/orders/find', { orderNo: a.orderNo })).json.order.id, a.id); assert.equal((await guest('POST', '/api/orders/find', { email: '' })).status, 400); await admin('POST', `/api/admin/orders/${b.id}/pickup`, { version: 1 }); app.db.run('UPDATE orders SET updated_at=updated_at-?', 31 * 864e5); await app.maintain();
  const mail = (id) => app.db.get('SELECT email FROM orders WHERE id=?', id).email; assert.deepEqual([mail(b.id), mail(c.id)], ['', 'c@qq.com']); assert.equal((await guest('GET', '/api/site')).json.rules.mailDays, 30); await s.rules({ mailDays: 0 }); await admin('POST', `/api/admin/orders/${c.id}/pickup`, { version: 1 }); app.db.run('UPDATE orders SET updated_at=1'); await app.maintain(); assert.equal(mail(c.id), 'c@qq.com', '设成 0 就不抹');
});
test('网购四个平台；每个平台只收自己的网址', async (t) => {
  const s = await boot(t), { admin, guest } = s, ok = { taobao: 'https://item.taobao.com/1', pdd: 'https://mobile.yangkeduo.com/1', booth: 'https://a.booth.pm/items/1', amazon: 'https://www.amazon.co.jp/dp/B000' }, p = await s.product({ links: ok }); assert.deepEqual(p.links, ok); for (const bad of ['https://amazon.evil.com/', 'https://notamazon.com/', 'javascript:alert(1)']) assert.equal((await admin('PUT', '/api/admin/products/' + p.id, { ...p, links: { amazon: bad } })).status, 400, bad);
  assert.equal((await guest('GET', '/news')).status, 200); assert.match((await guest('GET', '/news')).text, /<title>午睡委员会<\/title>/);
});
test('各场实时：提货率和已收待收按场次分开算，负责人只看到自己那场', async (t) => {
  const s = await boot(t), F = (await s.event({ name: '乙场' })).id, k = (await s.product({ events: [s.E, F] })).skus[0].id, mk = async (e) => (await s.order([{ skuId: k, qty: 1, price: 1000 }], { eventId: e })).json.order, [a, , c] = [await mk(s.E), await mk(s.E), await mk(s.E), await mk(F)]; await s.admin('POST', `/api/admin/orders/${a.id}/pickup`, { version: 1 }); await s.admin('POST', `/api/admin/orders/${c.id}/cancel`, {});
  const shows = (await s.admin('GET', '/api/admin/stats')).json.shows, x = shows.find((e) => e.id === s.E); assert.deepEqual([x.orders, x.picked, x.pending, x.cancelled, x.got, x.due], [2, 1, 1, 1, 1000, 1000]); assert.equal(shows.length, 2); const { call } = await hire(s, { username: 'lead1', role: 'lead' }); assert.deepEqual((await call('GET', '/api/admin/stats')).json.shows.map((e) => e.id), [s.E]);
});
test('图片单独一个域名：允许跨域取图；网页、接口之外的东西不从那边给；写错了直接报错', async (t) => {
  const s = await boot(t, { imgHost: 'https://img.example.com' }), h = await s.guest('GET', '/'), via = async (u) => { const { request } = await import('node:http'), { port } = new URL(s.base); return new Promise((ok) => request({ port, path: u, headers: { Host: 'img.example.com' } }, (r) => { r.resume(); ok([r.statusCode, r.headers['access-control-allow-origin']]); }).end()); };
  assert.match(h.headers.get('content-security-policy'), /img-src [^;]*https:\/\/img\.example\.com/); assert.match(h.text, /"img":"https:\/\/img\.example\.com"/); assert.deepEqual(await via('/img/lost/night.webp'), [200, '*']); for (const u of ['/', '/shop', '/admin', '/api/catalog', '/api/admin/me', '/healthz']) assert.equal((await via(u))[0], 404, u);
  const { createApp } = await import('../src/app.js'); assert.throws(() => createApp({ dataDir: s.dataDir, adminPassword: 'x', imgHost: 'img.example.com' }), /IMG_HOST/);
});
test('四种身份，每个后台接口都对一遍：不够格的一律 403，没登录的 401；新加的接口不写清楚权限就过不了', async (t) => {
  const { Router } = await import('../src/lib/http.js'), seen = [], add = Router.prototype.add; Router.prototype.add = function (m, p, h, role = 'admin') { seen.push([m, p, role]); return add.call(this, m, p, h, role); }; let s; try { s = await boot(t); } finally { Router.prototype.add = add; }
  const RANK = { staff: 1, lead: 2, admin: 3, super: 4 }, OPEN = /admin\/(login|forgot|reset)/, all = seen.filter(([, p]) => p.startsWith('/api/admin/') && !OPEN.test(p)); assert.ok(all.length > 100);
  const STAFF = ['DELETE push', 'GET booth/:event', 'GET events', 'GET me', 'GET orders', 'GET orders/pending', 'GET push', 'GET stream', 'POST booth', 'POST booth/:event/code', 'POST logout', 'POST me/email/code', 'POST me/kick', 'POST me/nudged', 'POST me/password/code', 'POST orders/:id/pickup', 'POST orders/:id/undo-pickup', 'POST push', 'POST push/test', 'PUT me', 'PUT me/email', 'PUT me/password'], LEAD = ['GET events/:id/code', 'GET events/:id/goods', 'GET orders.csv', 'GET products', 'GET sold-out', 'GET stats', 'POST orders/:id/cancel', 'POST orders/:id/remove-item', 'POST orders/archive', 'PUT events/:id/accepting', 'PUT events/:id/goods', 'PUT events/:id/sold-out'];
  const by = (r) => all.filter((x) => x[2] === r).map(([m, p]) => `${m} ${p.slice(11)}`).sort(); assert.deepEqual(by('staff'), STAFF, '取货员能碰的只有这些'); assert.deepEqual(by('lead'), LEAD, '负责人多出来的只有这些');
  const who = { staff: (await hire(s, { username: 'r1', role: 'staff' })).call, lead: (await hire(s, { username: 'r2', role: 'lead' })).call, admin: (await hire(s, { username: 'r3', role: 'admin' })).call };
  for (const [m, p, role] of all) { const u = p.replace(/:\w+/g, '999999'); assert.equal((await s.guest(m, u, m === 'GET' ? undefined : {})).status, 401, `没登录 ${m} ${p}`); for (const [k, call] of Object.entries(who)) if (RANK[k] < RANK[role]) assert.equal(code(await call(m, u, m === 'GET' ? undefined : {})), 'FORBIDDEN', `${k} ${m} ${p}`); }
});
test('摊位码：负责人只拿得到自己那场的；作废开单：取货员半小时内，之后要负责人，会记进操作记录', async (t) => {
  const s = await boot(t), { admin, app: { db } } = s, F = (await s.event({ name: '乙场' })).id, p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 9 }] }), { call: a } = await hire(s, { username: 'r1', role: 'staff' }), { call: b } = await hire(s, { username: 'r2', role: 'lead' });
  assert.equal((await b('GET', `/api/admin/events/${s.E}/code`)).json.key, '', '没开「只有扫码能下单」就不给钥匙'); await s.rules({ boothOn: true }); assert.ok((await b('GET', `/api/admin/events/${s.E}/code`)).json.key); assert.equal((await b('GET', `/api/admin/events/${F}/code`)).status, 404);
  const sell = async (n) => (await a('POST', '/api/admin/booth', { eventId: s.E, idempotencyKey: 'void-test-key-' + n, pay: 'cash', items: [{ skuId: p.skus[0].id, qty: 1, price: 1000 }] })).json.order.id, undo = (c, id) => c('POST', `/api/admin/orders/${id}/undo-pickup`, {}); assert.equal((await undo(a, await sell('01'))).json.voided, true);
  const old = await sell('02'); db.run('UPDATE orders SET updated_at=? WHERE id=?', Date.now() - 31 * 6e4, old); const no = await undo(a, old); assert.equal(no.status, 400); assert.match(no.json.error.message, /负责人/); assert.equal(await s.stock(p.skus[0].id), 8); assert.equal((await undo(b, old)).json.voided, true); assert.equal(await s.stock(p.skus[0].id), 9); assert.match(JSON.stringify((await admin('GET', '/api/admin/audit')).json), /作废开单/);
});
