/* 防刷：狂发请求的 IP 自动临时封掉；会场共用的 IP、登录着后台的 IP 不误伤；后台能查、能封、能解 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { boot, PASS } from './helpers.js';
import { ipKey } from '../src/domain/guard.js';
import { createApp } from '../src/app.js';
import { dbUrl } from './db.js';

const agent = new http.Agent({ keepAlive: true, maxSockets: 60 });
/** 一个 IP 连发 n 次，数各种结果 */
async function flood(s, ip, n, url = '/api/catalog', headers = {}) {
  const u = new URL(s.base), by = {}; let i = 0;
  const one = () => new Promise((ok) => { const q = http.get({ host: u.hostname, port: u.port, path: typeof url === 'function' ? url(i) : url, agent, headers: { 'X-Forwarded-For': ip, ...headers } }, (r) => { by[r.statusCode] = (by[r.statusCode] || 0) + 1; r.resume(); r.on('end', ok); }); q.on('error', () => { by.err = (by.err || 0) + 1; ok(); }); });
  await Promise.all(Array.from({ length: 60 }, async () => { while (i++ < n) await one(); }));
  return by;
}
const from = (s, ip, url = '/api/catalog') => s.guest('GET', url, null, { 'X-Forwarded-For': ip }), bans = async (s, q = '') => (await s.admin('GET', '/api/admin/bans' + q)).json;

test('狂发请求的 IP 自动封掉，别人照常用；到点自己放开；再犯封得更久', { timeout: 120000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), bad = '203.0.113.9';
  const by = await flood(s, bad, 4600); assert.ok(by[200] >= 3900 && by[429] >= 400, JSON.stringify(by));
  assert.equal((await from(s, bad, '/')).status, 429, '网页也打不开'); assert.ok(Number((await from(s, bad)).headers.get('retry-after')) > 500); assert.equal((await from(s, '203.0.113.10')).status, 200, '隔壁 IP 不受影响');
  let l = await bans(s); assert.equal(l.bans.length, 1); assert.equal(l.bans[0].ip, bad); assert.equal(l.bans[0].who, ''); assert.ok(l.bans[0].on && l.bans[0].until - l.bans[0].at === 600000 && l.bans[0].hits > 0); assert.match(JSON.stringify((await s.admin('GET', '/api/admin/faults')).json), /自动封了刷网站的 IP/);
  const real = Date.now; t.after(() => { Date.now = real; }); Date.now = () => real() + 11 * 60000; assert.equal((await from(s, bad)).status, 200, '十分钟后自己放开'); await flood(s, bad, 4300); l = await bans(s); assert.equal(l.bans.length, 2); assert.equal(l.bans[0].until - l.bans[0].at, 1800000, '再犯封半小时');
});
/** 从一个 IP 开 n 个网页（实时连接） */
const sit = (s, ip, n, open) => { const u = new URL(s.base); return Promise.all(Array.from({ length: n }, () => new Promise((ok) => { const go = () => { const q = http.get({ host: u.hostname, port: u.port, path: '/api/stream', headers: { 'X-Forwarded-For': ip } }, (r) => { r.resume(); r.on('error', () => {}); ok(); }); let up = false; q.on('response', () => { up = true; }); q.on('error', () => { if (!up) setTimeout(go, 50); }); open.push(q); }; go(); }))); };
test('单纯浏览太多：有人开着网页就只限流几秒，怎么刷都不封', { timeout: 120000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), hall = '198.51.100.20', open = []; t.after(() => open.forEach((q) => q.destroy())); await sit(s, hall, 1, open);
  const by = await flood(s, hall, 9000); assert.ok(by[429] > 1000 && by[200] > 3500, JSON.stringify(by)); assert.equal((await bans(s)).bans.length, 0); const r = await from(s, hall); if (r.status === 429) assert.ok(Number(r.headers.get('retry-after')) <= 5); await new Promise((ok) => setTimeout(ok, 5100)); assert.equal((await from(s, hall)).status, 200, '几秒后就恢复');
  const st = await flood(s, '198.51.100.21', 9000, '/img/halo.svg'); assert.equal(st[200], 9000, '图片脚本算得轻'); assert.equal((await bans(s)).bans.length, 0);
});
test('一个基站 IP 后面四百人同时打开、同时下单：一个都不挡；混进来一个捣乱的，也不连累别人', { timeout: 180000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), ip = '117.136.0.9', open = [], sku = (await s.product({ skus: [{ specName: 'A', price: 1000 }] })).skus[0].id, bad = {}; t.after(() => open.forEach((q) => q.destroy()));
  const pool = new http.Agent({ keepAlive: true, maxSockets: 400 }), u = new URL(s.base), call = (method, url, body, h = {}) => new Promise((ok) => { const d = body ? JSON.stringify(body) : '', go = () => { const q = http.request({ host: u.hostname, port: u.port, method, path: url, agent: pool, headers: { 'X-Forwarded-For': ip, ...(d && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) }), ...h } }, (r) => { r.resume(); r.on('end', () => { if (r.statusCode >= 400) bad[method + url + r.statusCode] = (bad[method + url + r.statusCode] || 0) + 1; ok(r.statusCode); }); }); q.on('error', () => setTimeout(go, 50)); q.end(d); }; go(); }); // 系统一下接不住的连接，像浏览器那样再连
  const phone = async (i) => { const me = 'phone-' + String(i).padStart(6, '0'); await call('GET', '/shop'); await Promise.all(Array.from({ length: 24 }, () => call('GET', '/img/halo.svg'))); await Promise.all([call('GET', '/api/sync?c=x&s=x'), sit(s, ip, 1, open)]); for (let k = 0; k < 4; k++) await call('GET', '/api/catalog'); await call('POST', '/api/quote', { eventId: s.E, items: [{ skuId: sku, qty: 1, price: 1000 }] }); return call('POST', '/api/orders', { eventId: s.E, idempotencyKey: 'phone-order-' + String(i).padStart(8, '0'), items: [{ skuId: sku, qty: 1, price: 1000 }] }, { 'X-Visitor-Id': me }); };
  const all = await Promise.all(Array.from({ length: 400 }, (_, i) => phone(i))); assert.deepEqual(bad, {}); assert.equal(all.filter((x) => x === 201).length, 400); assert.equal((await bans(s)).bans.length, 0);
  for (let i = 0; i < 300; i++) await call('POST', '/api/orders/lookup', { orderNo: `260101-${String(i).padStart(6, 'A')}` }); for (let i = 0; i < 60; i++) await call('POST', '/api/admin/login', { user: 'admin', password: 'guess' + i }); assert.equal((await bans(s)).bans.length, 0, '不为一个人封掉整个基站'); assert.equal(await call('GET', '/shop'), 200); assert.ok(bad['POST/api/admin/login429'] >= 45, '猜密码照样被拦住'); console.log('400 部手机共用一个 IP：全部下单成功，没有一次被拦');
});
test('明确的恶意行为才封：猜密码、猜订单号、刷下单', { timeout: 120000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), sku = (await s.product({ skus: [{ specName: 'A', price: 1000 }] })).skus[0].id, tries = async (ip, n, url, body) => { for (let i = 0; i < n; i++) await s.guest('POST', url, body(i), { 'X-Forwarded-For': ip }); return (await from(s, ip)).status; };
  assert.equal(await tries('203.0.113.1', 12, '/api/admin/login', () => ({ user: 'admin', password: 'x' })), 200, '记错几次密码没事'); assert.equal(await tries('203.0.113.2', 40, '/api/admin/login', (i) => ({ user: 'u' + i, password: 'x' })), 429);
  assert.equal(await tries('203.0.113.3', 30, '/api/orders/lookup', (i) => ({ orderNo: 'x' + i })), 200); assert.equal(await tries('203.0.113.4', 110, '/api/orders/lookup', (i) => ({ orderNo: 'x' + i })), 429);
  assert.equal(await tries('203.0.113.5', 170, '/api/orders', (i) => ({ eventId: s.E, idempotencyKey: 'spam-order-' + String(i).padStart(8, '0'), items: [{ skuId: sku, qty: 1, price: 1000 }] })), 429); assert.deepEqual((await bans(s)).bans.map((b) => b.reason).reverse(), ['猜后台密码', '猜别人的订单', '刷下单']);
  const ip = '203.0.113.6'; await tries(ip, 15, '/api/admin/login', (i) => ({ user: 'm' + i, password: 'x' })); await tries(ip, 40, '/api/orders/lookup', (i) => ({ orderNo: 'y' + i })); await flood(s, ip, 6, (i) => `/${i}.php`); assert.equal((await from(s, ip)).status, 429, '每样来一点，加起来也算'); assert.equal((await bans(s, '?ip=' + ip)).bans[0].reason, '猜后台密码、猜别人的订单、扫网站的漏洞');
  const real = Date.now; t.after(() => { Date.now = real; }); Date.now = () => real() + 11 * 60000; assert.equal((await from(s, ip)).status, 200); assert.equal(await tries(ip, 20, '/api/admin/login', (i) => ({ user: 'n' + i, password: 'x' })), 429, '有前科的，门槛减半');
});
test('白名单：加进去马上解封，以后不封；能按网段加；移出后恢复', { timeout: 60000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), x = '203.0.113.60', add = (ip) => s.admin('POST', '/api/admin/bans/allow', { ip }), ban = () => s.admin('POST', '/api/admin/bans', { ip: x, hours: 1 });
  await ban(); assert.equal((await from(s, x)).status, 429); for (const ip of ['', 'abc', '1.0.0.0/8', '0.0.0.0/0', '1.2.3.4/99', '::/0']) assert.equal((await add(ip)).status, 400, ip); assert.equal((await add('203.0.113.0/24')).status, 200); assert.equal((await from(s, x)).status, 200); assert.match((await ban()).json.error.message, /白名单/);
  assert.equal((await flood(s, x, 5000))[200], 5000); await add('2001:db8:9:9::1'); assert.deepEqual((await bans(s)).allow.map((a) => a.ip), ['203.0.113.0/24', '2001:db8:9:9::/64']); await s.admin('POST', '/api/admin/bans/allow/drop', { ip: '203.0.113.0/24' }); assert.equal((await ban()).status, 200);
});
test('登录着后台的 IP、内网、Cloudflare 的地址从不自动封；网站不知道前面有反向代理时也不封', { timeout: 120000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), mine = '203.0.113.50'; assert.equal((await s.admin('GET', '/api/admin/me', null, { 'X-Forwarded-For': mine })).status, 200);
  for (const ip of [mine, '10.1.2.3', '172.68.1.1']) { const by = await flood(s, ip, 4400, undefined, { 'CF-Ray': 'x-HKG' }); assert.equal(by[200], 4400, ip + JSON.stringify(by)); } assert.equal((await bans(s)).bans.length, 0); assert.match(JSON.stringify((await s.admin('GET', '/api/admin/faults')).json), /看不到顾客的真实 IP/);
  const b = await boot(t), by = await flood(b, '203.0.113.9', 4400); assert.equal(by[200], 4400);
});
test('乱试网址的扫描器，封得更快；正常人偶尔点错没事', { timeout: 60000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), by = await flood(s, '203.0.113.77', 400, (i) => `/wp-admin/${i}.php`); assert.ok(by[429] > 200, JSON.stringify(by)); assert.match((await bans(s)).bans[0].reason, /漏洞/);
  await flood(s, '203.0.113.78', 100, (i) => '/nope' + i); await flood(s, '203.0.113.78', 900, '/uploads/gone.webp'); assert.equal((await from(s, '203.0.113.78')).status, 200);
});
test('后台：查询、手动封、解封；自己和同事的 IP 封不了；重启后还封着；名单交给防火墙', { timeout: 60000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), post = (b, ip = '203.0.113.50') => s.admin('POST', '/api/admin/bans', b, { 'X-Forwarded-For': ip }), x = '198.51.100.7', file = path.join(s.dataDir, 'ban.txt');
  for (const [ip, why] of [['203.0.113.50', /你自己/], ['10.0.0.8', /内网/], ['104.16.0.1', /CDN/], ['1.2.3', /不正确/], ['', /不正确/], ['1.1.1.1\n9', /不正确/]]) { const r = await post({ ip, hours: 1 }); assert.equal(r.status, 400, ip); assert.match(r.json.error.message, why); }
  assert.equal((await post({ ip: x, hours: 5 })).status, 400); await s.admin('GET', '/api/admin/me', null, { 'X-Forwarded-For': '203.0.113.51' }); assert.match((await post({ ip: '203.0.113.51', hours: 1 })).json.error.message, /有人正在/);
  assert.equal((await post({ ip: x, hours: 0 })).status, 200); assert.equal((await post({ ip: '2001:DB8:1:2::5', hours: 24 })).status, 200); assert.equal((await from(s, x)).status, 429); assert.equal((await from(s, '2001:db8:1:2:9::1')).status, 429, '同一个 /64'); assert.equal((await from(s, '2001:db8:1:3::1')).status, 200);
  assert.deepEqual((await bans(s, '?ip=198.51')).bans.map((b) => [b.ip, b.until, b.who, b.on]), [[x, 0, 'admin', true]]); assert.equal((await bans(s, '?ip=2001:db8:1:2::77')).bans.length, 1); assert.equal((await bans(s, '?ip=%25')).bans.length, 2); assert.equal((await bans(s, '?ip=9.9')).bans.length, 0);
  await new Promise((r) => setTimeout(r, 2300)); assert.match(readFileSync(file, 'utf8'), /^198\.51\.100\.7 \d+$/m); assert.match(readFileSync(file, 'utf8'), /^2001:db8:1:2::\/64 \d+$/m);
  const id = (await bans(s, '?ip=' + x)).bans[0].id; assert.equal((await s.admin('DELETE', '/api/admin/bans/' + id)).status, 200); assert.equal((await from(s, x)).status, 200); assert.equal((await s.admin('DELETE', '/api/admin/bans/999')).status, 404);
  await flood(s, x, 4400); assert.equal((await from(s, x)).status, 200, '刚手动解封的，一天内不自动封'); assert.match(JSON.stringify((await s.admin('GET', '/api/admin/audit')).json), /封禁 IP.*解封 IP|解封 IP.*封禁 IP/); assert.equal((await s.guest('GET', '/api/admin/bans')).status, 401);
  await s.app.close(); assert.ok(existsSync(file)); const again = createApp({ dataDir: s.dataDir, dbUrl: dbUrl(s.dataDir), adminPassword: PASS, withSeed: false, trustProxy: true }); await new Promise((r) => again.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${again.server.address().port}`, get = (ip) => fetch(base + '/api/catalog', { headers: { 'X-Forwarded-For': ip } }).then((r) => r.status);
  try { assert.equal(await get('2001:db8:1:2::9'), 429, '重启后还封着'); assert.equal(await get(x), 200); assert.doesNotMatch(readFileSync(file, 'utf8'), /198\.51/); } finally { await again.close(); }
});
test('IP 归并', () => { for (const [a, b] of [['::ffff:1.2.3.4', '1.2.3.4'], ['2001:0DB8:0001:2::5', '2001:db8:1:2'], ['2001:db8::1', '2001:db8:0:0'], ['fe80::1%eth0', 'fe80:0:0:0'], [undefined, '']]) assert.equal(ipKey(a), b); });
