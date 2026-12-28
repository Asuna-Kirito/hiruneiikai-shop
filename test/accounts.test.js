import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { boot, code, PASS } from './helpers.js';

/** 建账号并用链接设好密码 */
async function hire(s, over) {
  const r = await s.admin('POST', '/api/admin/users', { username: 'helper', name: '', email: '', role: 'staff', events: [s.E], ...over });
  assert.equal(r.status, 200, r.text);
  const token = r.json.link.path.split('#')[1];
  assert.equal((await s.guest('POST', '/api/admin/reset', { token, password: 'strong-pass-1' })).status, 200);
  return { user: r.json.user, token, call: await s.login(over.username || 'helper', 'strong-pass-1') };
}

test('取货员：只能查和核销自己的展会，其他接口全部 403', async (t) => {
  const s = await boot(t), { admin, E, product, order } = s;
  const E2 = (await s.event({ name: '别的场' })).id, p = await product({ events: [E, E2], skus: [{ specName: 'A', price: 1000 }] }), items = [{ skuId: p.skus[0].id, qty: 1, price: 1000 }];
  const [mine, other] = [(await order(items)).json.order, (await order(items, { eventId: E2 })).json.order], { call } = await hire(s, {});
  const list = (await call('GET', '/api/admin/orders')).json;
  assert.deepEqual([list.orders.map((o) => o.id), list.total, list.stats.pending], [[mine.id], 1, 1]);
  assert.ok(!('email' in list.orders[0]) && !('source' in list.orders[0]) && !('sum' in list), '看不到邮箱、来源和营业额');
  assert.equal((await call('GET', `/api/admin/orders?event=${E2}`)).json.total, 0, '筛选也越不过去');
  assert.equal((await call('GET', '/api/admin/orders?q=' + other.orderNo)).json.total, 0);
  assert.deepEqual((await call('GET', '/api/admin/events')).json.events.map((e) => e.id), [E]);
  assert.equal(code(await call('POST', `/api/admin/orders/${other.id}/pickup`, { version: 1 })), 'ORDER_NOT_FOUND');
  assert.equal((await call('POST', `/api/admin/orders/${mine.id}/pickup`, { version: 1 })).status, 200);
  assert.equal((await call('POST', `/api/admin/orders/${mine.id}/undo-pickup`, {})).status, 200);
  for (const [m, u] of [['GET', 'products'], ['POST', 'products'], ['PUT', 'products/1'], ['DELETE', 'products/1'], ['POST', 'events'], ['PUT', `events/${E}`], ['PUT', `events/${E}/goods`], ['DELETE', `events/${E}`], ['POST', `orders/${mine.id}/cancel`], ['POST', 'orders/bulk-cancel'],
    ['GET', 'orders.csv'], ['GET', 'stats'], ['GET', 'system'], ['GET', 'settings'], ['PUT', 'site'], ['PUT', 'rules'], ['PUT', 'follow'], ['PUT', 'accepting'], ['POST', 'upload'], ['GET', 'media'], ['GET', 'feedback'], ['GET', 'users'], ['POST', 'users'], ['GET', 'mail'], ['PUT', 'mail'], ['GET', 'audit']]) {
    assert.equal(code(await call(m, '/api/admin/' + u, m === 'GET' ? undefined : {})), 'FORBIDDEN', `${m} ${u}`);
  }
  assert.equal((await admin('GET', '/api/admin/orders?q=' + mine.orderNo)).json.orders[0].log.find((x) => x.action === '收款取货').who, 'helper', '谁核销的，写在这笔订单的经过里');
});

test('管理员能管内容，动不了别的管理员和邮箱服务', async (t) => {
  const s = await boot(t), { call } = await hire(s, { username: 'boss', role: 'admin' });
  assert.equal((await call('GET', '/api/admin/products')).status, 200);
  for (const [m, u] of [['POST', 'users'], ['PUT', 'users/1'], ['POST', 'users/1/link'], ['DELETE', 'users/1'], ['GET', 'mail'], ['PUT', 'mail'], ['GET', 'audit']]) assert.equal(code(await call(m, '/api/admin/' + u, m === 'GET' ? undefined : {})), 'FORBIDDEN', u);
});

test('设密码链接：只能用一次、30 分钟过期、新的一出旧的作废、弱密码不收', async (t) => {
  const s = await boot(t), { app, guest, admin } = s;
  const { user, link } = (await admin('POST', '/api/admin/users', { username: 'new.one', role: 'admin' })).json, t1 = link.path.split('#')[1], set = (token, password) => guest('POST', '/api/admin/reset', { token, password });
  assert.ok(!app.db.all('SELECT hash FROM tokens').some((x) => x.hash === t1), '库里只存哈希');
  await assert.rejects(s.login('new.one', ''), '空密码不能登录');
  for (const bad of ['short', '12345678', 'aaaaaaaaaa', 'new.one2026', 'password1']) assert.equal((await set(t1, bad)).status, 400, bad);
  assert.equal((await set(t1, 'good-pass-1')).status, 200);
  assert.equal(code(await set(t1, 'good-pass-2')), 'LINK_EXPIRED');
  const again = async () => (await admin('POST', `/api/admin/users/${user.id}/link`, {})).json.link;
  const a = await again(), b = await again();
  assert.equal(b.minutes, 30);
  assert.equal(code(await set(a.path.split('#')[1], 'good-pass-3')), 'LINK_EXPIRED');
  app.db.run('UPDATE tokens SET expires_at=?', Date.now() - 1);
  assert.equal(code(await set(b.path.split('#')[1], 'good-pass-3')), 'LINK_EXPIRED');
  const old = await s.login('new.one', 'good-pass-1'), c = await again();
  await set(c.path.split('#')[1], 'good-pass-4');
  assert.equal((await old('GET', '/api/admin/me')).status, 401, '重设后其他设备全部退出');
});

test('撞库：同一来源、换着 IP 猜同一账号都会被拦；登录过的设备不受牵连', async (t) => {
  const s = await boot(t, { trustProxy: true }), known = s.client();
  await known('POST', '/api/admin/login', { user: 'admin', password: PASS }, { 'X-Forwarded-For': '9.9.9.9' });
  const rs = await Promise.all(Array.from({ length: 60 }, () => s.guest('POST', '/api/admin/login', { user: 'admin', password: 'no' }, { 'X-Forwarded-For': '1.1.1.1' })));
  assert.ok(rs.filter((r) => r.status === 401).length <= 10, '并发也算数');
  assert.equal((await s.guest('POST', '/api/admin/login', { user: 'someone', password: 'no' }, { 'X-Forwarded-For': '1.1.1.1' })).status, 429, '同一来源换账号也不行');
  const r = await s.guest('POST', '/api/admin/login', { user: 'admin', password: PASS }, { 'X-Forwarded-For': '2.2.2.2' });
  assert.equal(r.status, 429, '账号被人猜的时候，陌生设备先等等');
  assert.ok(Number(r.headers.get('retry-after')) > 0);
  assert.equal((await known('POST', '/api/admin/login', { user: 'admin', password: PASS }, { 'X-Forwarded-For': '3.3.3.3' })).status, 200, '本人用过的设备照常能进');
  assert.equal((await s.guest('POST', '/api/admin/login', { user: { a: 1 }, password: [1] }, { 'X-Forwarded-For': '4.4.4.4' })).status, 401);
});

test('忘记密码：邮件里的链接能用；查不出有没有这个账号', async (t) => {
  const box = [], s = await boot(t, { mailOptions: { send: async (c, m) => { box.push(m); } } });
  assert.deepEqual((await s.guest('POST', '/api/admin/forgot', { email: 'boss@example.com' })).json, { mail: false }, '没开通时明说');
  await s.admin('PUT', '/api/admin/mail', { on: true, host: 'h.example.com', port: 465, user: '', pass: '', from: 'a@example.com', siteUrl: 'https://x.example.com' });
  await s.admin('PUT', '/api/admin/me/email', { email: 'boss@example.com' });
  for (let i = 0; i < 100 && !box.length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await s.admin('GET', '/api/admin/me')).json.user.email, '', '没验证前不生效');
  assert.equal((await s.admin('POST', '/api/admin/me/email/code', { code: box[0].subject.slice(-6) })).status, 200);
  const a = await s.guest('POST', '/api/admin/forgot', { email: 'nobody@example.com' }), b = await s.guest('POST', '/api/admin/forgot', { email: 'boss@example.com' });
  assert.equal(a.text, b.text);
  for (let i = 0; i < 100 && box.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(box.length, 2);
  const token = /https:\/\/x\.example\.com\/admin\/reset#(\S+)/.exec(box[1].text)[1];
  assert.equal((await s.guest('POST', '/api/admin/reset/check', { token })).json.username, 'admin');
  assert.equal((await s.guest('POST', '/api/admin/reset', { token, password: 'brand-new-pass' })).status, 200);
  assert.ok(await s.login('boss@example.com', 'brand-new-pass'), '也能用邮箱登录');
});

test('改密码、退出其他设备、停用、删除、最后一个超级管理员', async (t) => {
  const s = await boot(t), { admin } = s, other = await s.login('admin', PASS);
  assert.equal((await admin('PUT', '/api/admin/me/password', { old: 'wrong', password: 'next-pass-1' })).status, 400);
  assert.equal((await admin('PUT', '/api/admin/me/password', { old: PASS, password: 'next-pass-1' })).status, 200);
  assert.equal((await other('GET', '/api/admin/me')).status, 401);
  assert.equal((await admin('GET', '/api/admin/me')).status, 200, '自己这台不掉线');
  const me = (await admin('GET', '/api/admin/me')).json.user;
  assert.equal((await admin('PUT', '/api/admin/users/' + me.id, { username: 'admin', role: 'staff', events: [s.E] })).status, 400);
  assert.equal((await admin('DELETE', '/api/admin/users/' + me.id)).status, 400);
  const { user, call } = await hire(s, { username: 'second', role: 'super' });
  await admin('PUT', '/api/admin/users/' + user.id, { username: 'second', role: 'super', disabled: true });
  assert.equal((await call('GET', '/api/admin/me')).status, 401, '停用立刻生效');
  await assert.rejects(s.login('second', 'strong-pass-1'));
  assert.equal((await admin('DELETE', '/api/admin/users/' + user.id)).status, 200);
  assert.equal((await admin('POST', '/api/admin/users', { username: 'ADMIN', role: 'admin' })).status, 400, '登录名不分大小写');
  assert.equal((await admin('POST', '/api/admin/users', { username: 'x2', role: 'staff', events: [] })).status, 400);
});

test('改 .env 里的密码再重启，等于重置超级管理员；不改就不动', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'stall-'));
  const up = async (adminPassword) => { const a = createApp({ dataDir, adminPassword, withSeed: false }); await new Promise((r) => a.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${a.server.address().port}`; return { a, try: async (password) => (await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password }) })).status }; };
  let x = await up('first-pass'); assert.equal(await x.try('first-pass'), 200);
  x.a.db.run("UPDATE users SET disabled=1"); await x.a.close();
  x = await up('first-pass'); assert.equal(await x.try('first-pass'), 401, '没改就不动'); await x.a.close();
  x = await up('second-pass'); assert.equal(await x.try('second-pass'), 200); await x.a.close();
  rmSync(dataDir, { recursive: true, force: true });
});
