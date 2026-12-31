/* 版本信息、邮件先后、图片域名的误报、缩略图、邮箱登录 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAbout } from '../src/domain/about.js';
import { VERSION } from '../src/db/migrate.js';
import { boot, PASS, PNG } from './helpers.js';

const MAIL = { on: true, host: 'smtp.example.com', port: 465, user: '', pass: 'secret', from: 'noreply@example.com', siteUrl: 'https://shop.example.com' };
const until = async (fn) => { for (let i = 0; i < 300; i++) { const x = await fn(); if (x) return x; await new Promise((r) => setTimeout(r, 10)); } throw new Error('等不到'); };

test('版本信息：没登录 401，工作人员 403，管理员看得到；数据库结构是真读出来的', async (t) => {
  const s = await boot(t), ev = s.app.db.get('SELECT id FROM events LIMIT 1').id; assert.equal((await s.guest('GET', '/api/admin/system')).status, 401);
  const r = await s.admin('GET', '/api/admin/system'); assert.deepEqual([r.status, r.json.schema, r.json.node, typeof r.json.version, typeof r.json.mode], [200, VERSION, process.version, 'string', 'string']);
  const { link } = (await s.admin('POST', '/api/admin/users', { username: 'helper', role: 'staff', events: [ev] })).json; await s.guest('POST', '/api/admin/reset', { token: link.path.split('#')[1], password: PASS + 'x' }); assert.equal((await (await s.login('helper', PASS + 'x'))('GET', '/api/admin/system')).status, 403);
});
test('版本号、运行方式读得到就显示，乱七八糟的当作没有；顾客这边哪儿都拿不到', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ab-')), v = '2099.01.02-abc1234', s = await boot(t), read = () => createAbout(dir, s.app.db)(); t.after(() => rmSync(dir, { recursive: true, force: true })); assert.equal(read().version, '');
  for (const [x, y] of [[v + '\n', v], ['unknown\n', ''], ['<b>1</b>', ''], ['', '']]) { writeFileSync(path.join(dir, 'VERSION'), x); assert.equal(read().version, y); }
  if (!read().mode) { writeFileSync(path.join(dir, '.mode'), 'host\n'); assert.equal(read().mode, 'host'); writeFileSync(path.join(dir, '.mode'), 'x y'); assert.equal(read().mode, ''); }
  const mine = (await s.admin('GET', '/api/admin/system')).json.version; for (const u of ['/', '/shop', '/news', '/admin', '/admin/reset', '/healthz', '/api/site', '/api/catalog', '/sw.js', '/nope']) { const r = await s.guest('GET', u, null, { Accept: 'text/html' }); assert.ok(!r.text.includes(process.version), u); if (mine) assert.ok(!r.text.includes(mine), u); }
  for (const u of ['/VERSION', '/.mode', '/admin/VERSION', '/%2e%2e/VERSION']) assert.notEqual((await s.guest('GET', u)).status, 200, u);
});
test('邮件先后：确认信堆着时，验证码、重设密码插到最前，取消通知其次', async (t) => {
  const got = []; let open; const gate = new Promise((r) => { open = r; }), s = await boot(t, { mailOptions: { send: async (c, m) => { got.push(m.subject); if (got.length === 1) await gate; } } }), p = await s.product(), items = [{ skuId: p.skus[0].id, qty: 1, price: 1000 }];
  await s.admin('PUT', '/api/admin/mail', MAIL); await s.admin('PUT', '/api/admin/me/email', { email: 'x@example.com' }); await until(() => got.length === 1); // 第一封卡在发送中，后面的都排着
  let o; for (let i = 0; i < 4; i++) o = (await s.order(items, { email: `u${i}@example.com` })).json.order; await s.admin('POST', `/api/admin/orders/${o.id}/cancel`, { version: 1 }); await s.guest('POST', '/api/orders/find', { email: 'u0@example.com' });
  assert.equal(s.app.db.get('SELECT COUNT(*) n FROM outbox').n, 7); open(); await until(() => got.length === 7); assert.match(got[1], /验证码/); assert.match(got[2], /取消/); assert.ok(got.slice(3).every((x) => !/验证码|取消/.test(x)));
});
test('只有图片域名套 Cloudflare 时不误报；主站也套了、没还原 IP 才提醒', async (t) => {
  const { request } = await import('node:http'), s = await boot(t, { trustProxy: true, imgHost: 'https://img.example.com' }), { port } = new URL(s.base), hit = (host, u, ray = true) => new Promise((ok) => request({ port, path: u, headers: { Host: host, 'X-Forwarded-For': '172.68.1.9', ...(ray && { 'CF-Ray': 'abc-HKG' }) } }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }).end()), said = async () => JSON.stringify((await s.admin('GET', '/api/admin/faults')).json).includes('看不到顾客的真实 IP');
  for (const u of ['/', '/wp-login.php', '/favicon.ico']) assert.equal(await hit('img.example.com', u), 404); assert.equal(await said(), false); await hit('shop.example.com', '/', false); assert.equal(await said(), false, '顾客自己开着 WARP，不是没配好'); await hit('shop.example.com', '/'); assert.equal(await said(), true, '同一个 IP 从主站来，照样提醒');
});
test('缩略图：类型按内容认、能 304；小图写坏了给大一档的，不报错；换了文件马上生效', async (t) => {
  const s = await boot(t), up = path.join(s.dataDir, 'uploads'), n = 'a'.repeat(32) + '.png', webp = (x) => Buffer.concat([Buffer.from('RIFF0000WEBP'), Buffer.from(x)]), get = (z, h) => s.guest('GET', `/uploads/${z}/${n}`, null, h); writeFileSync(path.join(up, n + '.thumb'), webp('one'));
  let r = await get('s'); assert.deepEqual([r.status, r.headers.get('content-type')], [200, 'image/webp']); assert.match(r.headers.get('cache-control'), /immutable/); assert.equal((await get('s', { 'If-None-Match': r.headers.get('etag') })).status, 304);
  for (const bad of ['', 'x']) { writeFileSync(path.join(up, n + '.xs'), bad); r = await get('xs'); assert.equal(r.status, 200); assert.ok(r.text.endsWith('one')); } writeFileSync(path.join(up, n + '.thumb'), webp('two')); utimesSync(path.join(up, n + '.thumb'), 9, 9); assert.ok((await get('s')).text.endsWith('two')); assert.equal((await get('m')).status, 404);
  writeFileSync(path.join(up, n + '.mid'), webp('m'.repeat(400000))); r = await get('m'); assert.deepEqual([r.status, r.headers.get('content-type'), r.text.length > 400000], [200, 'image/webp', true]);
});
test('用邮箱登录不分大小写；用户名还是要一字不差', async (t) => {
  const s = await boot(t); await s.admin('PUT', '/api/admin/me/email', { email: 'Boss@Example.com' }); for (const n of ['boss@example.com', 'Boss@example.com', ' BOSS@EXAMPLE.COM ']) assert.ok(await s.login(n, PASS), n);
});
test('海报背景和位置：横竖分开存；超范围、外链图不收；没调过的不存；用着的背景图删不掉', async (t) => {
  const s = await boot(t), url = (await s.admin('POST', '/api/admin/upload?name=bg.png', PNG, { 'Content-Type': 'image/png' })).json.url, get = async () => (await s.admin('GET', '/api/admin/settings')).json, put = async (b, seen) => s.admin('PUT', '/api/admin/poster', { ...b, seen: seen ?? (await get()).seen.poster }); assert.deepEqual((await get()).poster, {});
  const r = await put({ wide: { art: url, bx: 50, by: 50, z: 120, veil: false, qr: { x: 3.33, y: 0, s: 80 }, name: { x: 0, y: 0, s: 100 }, 坏: 1 }, tall: { art: '', bx: 58, by: 30, z: 100, veil: true } }); assert.equal(r.status, 200); assert.deepEqual((await get()).poster, { wide: { art: url, bx: 50, by: 50, z: 120, veil: false, qr: { x: 3.3, y: 0, s: 80 } } });
  for (const w of [{ art: 'https://a.example.com/x.png' }, { z: 50 }, { bx: 101 }, { qr: { x: 'a' } }, { qr: { s: 5 } }]) assert.equal((await put({ wide: w })).status, 400, JSON.stringify(w)); assert.equal((await put({}, 'old')).status, 409, '别人刚改过');
  assert.equal((await s.admin('DELETE', '/api/admin/media/' + url.split('/').pop())).status, 409); assert.ok(!JSON.stringify((await s.guest('GET', '/api/site')).json).includes('"poster"')); await put({}); assert.equal((await s.admin('DELETE', '/api/admin/media/' + url.split('/').pop())).status, 200);
});
test('暂停接单：能写原因、定时自己恢复；顾客看得到话；手动恢复后清掉时间；发布主页不会把它打开；乱填的不收', async (t) => {
  const s = await boot(t), p = await s.product(), items = [{ skuId: p.skus[0].id, qty: 1, price: 1000 }], put = (b) => s.admin('PUT', '/api/admin/accepting', b), pub = async () => (await s.guest('GET', '/api/site')).json, real = Date.now; t.after(() => { Date.now = real; }); assert.equal((await pub()).pause, undefined);
  for (const b of [{ on: 'x' }, { on: false, until: 5 }, { on: false, until: real() + 200 * 864e5 }, { on: false, until: 'a' }]) assert.equal((await put(b)).status, 400, JSON.stringify(b)); const until = real() + 36e5, r = await put({ on: false, text: '忙不过来了', until }); assert.deepEqual([r.status, r.json.on, r.json.pause], [200, false, { text: '忙不过来了', until }]);
  const v = await pub(); assert.deepEqual([v.site.acceptingOrders, v.pause], [false, { text: '忙不过来了', until }]); assert.equal((await s.order(items)).status, 403); const st = (await s.admin('GET', '/api/admin/settings')).json; await s.admin('PUT', '/api/admin/site', { ...st.site, acceptingOrders: true }); assert.equal((await pub()).site.acceptingOrders, false);
  Date.now = () => real() + 36e5 + 1000; assert.equal((await s.order(items)).status, 201, '到点了自己恢复，不用等'); assert.equal((await pub()).pause, undefined); await put({ on: false, text: '休息' }); s.app.beat(); assert.equal((await pub()).site.acceptingOrders, false, '没定时间就一直停着'); await put({ on: false, text: '休息', until: Date.now() + 60000 }); const at = Date.now(); Date.now = () => at + 61000; s.app.beat(); assert.equal((await pub()).site.acceptingOrders, true); assert.match(JSON.stringify((await s.admin('GET', '/api/admin/audit')).json), /到点自动恢复/);
});
test('在网页上更新：只有超级管理员；要密码；没装好时说清楚；正在跑不能再点；输出去掉颜色码；系统没反应也看得出', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'up-')); t.after(() => rmSync(dir, { recursive: true, force: true })); const put = (n, x) => writeFileSync(path.join(dir, n), x); let hits = 0, reply = { ok: true, json: async () => ({ tag_name: 'v2099.01.01-abc1234', body: '- **新东西**' }) };
  const s = await boot(t, { updateDir: dir, fetcher: async (u) => { hits++; assert.match(u, /^https:\/\/api\.github\.com\/repos\//); return reply; } }), get = async () => (await s.admin('GET', '/api/admin/update')).json, go = (password) => s.admin('POST', '/api/admin/update', { password }), req = path.join(s.dataDir, 'update.req'), real = Date.now; t.after(() => { Date.now = real; });
  assert.equal((await s.guest('GET', '/api/admin/update')).status, 401); const { link } = (await s.admin('POST', '/api/admin/users', { username: 'boss2', role: 'admin' })).json; await s.guest('POST', '/api/admin/reset', { token: link.path.split('#')[1], password: PASS + 'x' }); const low = await s.login('boss2', PASS + 'x'); assert.equal((await low('GET', '/api/admin/update')).status, 403); assert.equal((await low('POST', '/api/admin/update', { password: PASS + 'x' })).status, 403);
  assert.deepEqual([(await get()).able, (await go(PASS)).status, existsSync(req)], [false, 501, false]); put('ready', ''); const c = (await s.admin('POST', '/api/admin/update/check', {})).json; assert.equal(c.latest.version, '2099.01.01-abc1234'); await s.admin('POST', '/api/admin/update/check', {}); assert.equal(hits, 1, '十分钟内不重复问');
  assert.notEqual((await go('错的')).status, 200); assert.equal(existsSync(req), false); assert.equal((await go(PASS)).json.state, 'waiting'); assert.equal(existsSync(req), true); assert.equal((await go(PASS)).status, 409); put('state', JSON.stringify({ state: 'running', at: real() + 5, from: '1.0', to: '' })); put('log', '\x1b[1;36m==>\x1b[0m 下载\n'); let v = await get(); assert.deepEqual([v.state, v.log], ['running', '==> 下载']); assert.equal((await go(PASS)).status, 409);
  put('state', JSON.stringify({ state: 'fail', at: real() + 9, from: '1.0', to: '1.0<script>' })); v = await get(); assert.deepEqual([v.state, v.to], ['fail', '']); put('state', '{坏的'); assert.equal((await get()).state, ''); assert.equal((await go(PASS)).status, 200); Date.now = () => real() + 21000; assert.equal((await get()).state, 'silent'); put('state', JSON.stringify({ state: 'running', at: real() - 40 * 60000 })); Date.now = () => real() + 3600e3; assert.notEqual((await get()).state, 'running', '半路断电的不会一直显示正在更新');
});

test('权限：动整个网站的事只有超级管理员能做，管理员、场次负责人、取货员、没登录的全都拦住，也不留下任何改动', async (t) => {
  const s = await boot(t), TOP = [['GET', 'update'], ['POST', 'update'], ['POST', 'update/check'], ['PUT', 'maintenance'], ['GET', 'backup'], ['PUT', 'backup'], ['POST', 'backup'], ['DELETE', 'backup/x'], ['GET', 'export'], ['POST', 'restore'], ['PUT', 'restore'], ['GET', 'restore'], ['DELETE', 'restore'], ['POST', 'restore/from'], ['POST', 'restore/apply'], ['GET', 'mail'], ['PUT', 'mail'], ['POST', 'mail/test'], ['GET', 'translator'], ['PUT', 'translator'], ['GET', 'audit'], ['GET', 'audit.xlsx']], body = { on: true, password: PASS };
  for (const role of ['admin', 'lead', 'staff']) { const { user, password } = (await s.admin('POST', '/api/admin/users', { username: 'who' + role, role, events: [s.E] })).json, c = await s.login('who' + role, password); assert.equal(user.role, role); for (const [m, u] of TOP) assert.equal((await c(m, '/api/admin/' + u, m === 'GET' ? undefined : body)).status, 403, `${role} ${m} ${u}`); assert.notEqual((await c('PUT', '/api/admin/users/' + user.id, { username: 'who' + role, role: 'super' })).status, 200, `${role} 不能给自己升级`); assert.equal((await c('POST', '/api/admin/users', { username: 'evil' + role, role: 'super' })).status, 403); }
  for (const [m, u] of TOP) assert.equal((await s.guest(m, '/api/admin/' + u, m === 'GET' ? undefined : body)).status, 401, `没登录 ${m} ${u}`); assert.equal((await s.guest('GET', '/')).status, 200, '没有被谁打开维护');
});
