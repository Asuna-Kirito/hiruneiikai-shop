/* 账号页：谁在线、最近做了什么；下线、停用马上生效，连实时推送也断；管理员管不到上级 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, code } from './helpers.js';

const wait = async (fn, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 30)); } return false; };
test('在线状态、登录设备、最近动作、今天取了几笔；让人下线、停用后推送马上断；不带 IP', async (t) => {
  const s = await boot(t), { admin, product, order } = s, mk = async (username, role) => { const { json } = await admin('POST', '/api/admin/users', { username, name: username + '名', email: username + '@example.com', role, events: ['staff', 'lead'].includes(role) ? [s.E] : [] }); return { ...json.user, pw: json.password }; }, all = async (c = admin) => Object.fromEntries((await c('GET', '/api/admin/users')).json.users.map((u) => [u.username, u]));
  const a = await mk('mei', 'staff'), b = await mk('boss', 'admin'); let u = await all(); assert.deepEqual([u.mei.online, u.mei.devices, u.mei.seenAt, u.mei.did, u.mei.took], [false, 0, 0, null, 0]);
  const mei = await s.login('mei', a.pw), p = await product(), o = (await order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }])).json.order; await mei('POST', `/api/admin/orders/${o.id}/pickup`, { version: o.version });
  const open = async (c) => { const x = { done: false }; const r = await fetch(s.base + '/api/admin/stream', { headers: { Cookie: `sid=${c.jar.sid}` } }); (async () => { try { for await (const _ of r.body) { /* 一直收 */ } } catch { /* 断了 */ } x.done = true; })(); return x; };
  let line = await open(mei); u = await all(); assert.deepEqual([u.mei.online, u.mei.devices, u.mei.took], [true, 1, 1]); assert.ok(Date.now() - u.mei.seenAt < 5000); assert.doesNotMatch(JSON.stringify(u), /127\.0\.0\.1|token|session/i); const dev = (await admin('GET', `/api/admin/users/${a.id}/devices`)).json.devices; assert.deepEqual(Object.keys(dev[0]).sort(), ['agent', 'createdAt', 'seenAt']);
  assert.deepEqual((await admin('POST', `/api/admin/users/${a.id}/kick`, {})).json, { kicked: 1 }); assert.ok(await wait(() => line.done), '推送也断了'); assert.equal((await mei('GET', '/api/admin/orders')).status, 401); assert.equal((await all()).mei.online, false);
  const again = await s.login('mei', a.pw); line = await open(again); await admin('PATCH', `/api/admin/users/${a.id}`, { disabled: true }); assert.ok(await wait(() => line.done)); assert.equal((await again('GET', '/api/admin/orders')).status, 401); await assert.rejects(s.login('mei', a.pw)); await admin('PATCH', `/api/admin/users/${a.id}`, { disabled: false }); await s.login('mei', a.pw);
  const boss = await s.login('boss', b.pw); u = await all(boss); assert.deepEqual(Object.keys(u), ['mei'], '管理员看不到上级和平级'); const root = (await all()).admin.id; for (const [m, x, y] of [['POST', '/kick', {}], ['PATCH', '', { disabled: true }], ['GET', '/devices']]) { assert.equal((await boss(m, `/api/admin/users/${root}${x}`, y)).status, 403, m + x); assert.equal((await boss(m, `/api/admin/users/9999${x}`, y)).status, 404); }
  assert.equal((await admin('PATCH', `/api/admin/users/${root}`, { disabled: true })).status, 400, '不能停用自己'); assert.equal((await admin('POST', `/api/admin/users/${root}/kick`, {})).status, 400); assert.equal(code(await admin('PATCH', '/api/admin/users/9999', { disabled: true })), 'USER_NOT_FOUND');
});
