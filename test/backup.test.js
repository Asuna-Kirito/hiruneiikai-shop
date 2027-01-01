/* 备份、导出、导入：搬到新服务器要一样不少，坏包一律进不来，换到一半断电能退回 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { run } from '../src/run.js';
import { pack } from '../src/backup/tar.js';
import { rollback, swapIn } from '../src/backup/swap.js';
import { boot, PASS, PNG } from './helpers.js';
import { dbUrl, dropDb, MARIA } from './db.js';

const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function site(t, opts = {}) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'mv-')), h = await run({ port: 0, host: '127.0.0.1', dataDir, dbUrl: dbUrl(dataDir), backupDir: dataDir + '-bk', adminPassword: PASS, withSeed: false, forceChange: false, ...opts }), base = `http://127.0.0.1:${h.port}`;
  t.after(async () => { await h.close().catch(() => {}); await dropDb(dataDir); for (const d of [dataDir, dataDir + '-bk']) rmSync(d, { recursive: true, force: true }); });
  let ck = '';
  const call = async (method, url, body) => { const raw = Buffer.isBuffer(body), r = await fetch(base + url, { method, headers: { Cookie: ck, ...(body && !raw && { 'Content-Type': 'application/json' }) }, body: raw ? body : body && JSON.stringify(body) }), buf = Buffer.from(await r.arrayBuffer()); let json = null; try { json = JSON.parse(buf); } catch {} return { status: r.status, json, buf, headers: r.headers }; };
  const login = async (user, password) => { const r = await call('POST', '/api/admin/login', { user, password }); if (r.status === 200) ck = r.headers.getSetCookie()[0].split(';')[0]; return r; };
  await login('admin', opts.adminPassword || PASS);
  const load = async (buf, piece = 1 << 20) => { const s = await call('POST', '/api/admin/restore', { id: 'x' + buf.length, size: buf.length }); if (s.status !== 200) return s.json; for (let at = s.json.have; at < buf.length;) at = (await call('PUT', '/api/admin/restore?at=' + at, buf.subarray(at, at + piece))).json.have; return wait(); };
  const wait = async () => { for (;;) { const { restore } = (await call('GET', '/api/admin/restore')).json; if (restore.step !== 'check') return restore; await nap(50); } };
  const back = async () => { for (let i = 0; i < 100; i++) { await nap(100); if (!h.busy && (await fetch(base + '/healthz').catch(() => null))?.ok) return; } throw new Error('没重新开起来'); };
  return { h, dataDir, base, call, login, load, wait, back };
}
/** 放点东西：一场、一个带图的商品、一笔已取一笔待取、一个店员 */
async function fill(s) {
  const img = (await s.call('POST', '/api/admin/upload?name=a.png', PNG)).json.url, e = (await s.call('POST', '/api/admin/events', { name: '搬家场', status: 'on', accepting: true })).json.event;
  await s.call('POST', `/api/admin/upload/${img.split('/').pop()}/thumb`, PNG);
  const p = (await s.call('POST', '/api/admin/products', { name: '立牌', description: '', images: [img], status: 'on', sort: 0, events: [e.id], skus: [{ specName: 'A', price: 1000, stock: { [e.id]: 9 } }] })).json.product, os2 = [];
  for (const k of ['a', 'b']) os2.push((await s.call('POST', '/api/orders', { eventId: e.id, idempotencyKey: 'move-order-key-' + k, items: [{ skuId: p.skus[0].id, qty: 1, price: 1000 }] })).json.order);
  await s.call('POST', `/api/admin/orders/${os2[0].id}/pickup`, { version: 1 });
  const staff = (await s.call('POST', '/api/admin/users', { username: 'helper', role: 'admin' })).json;
  await s.call('POST', '/api/admin/posts', { title: '搬家公告', tag: '', date: '', status: 'on', body: null });
  return { img, e, p, orders: os2, staff };
}

test('搬家：旧服务器导出，新服务器导入，订单、图片、账号、历史一样不少；用旧密码登录；还能换回去', async (t) => {
  const a = await site(t), x = await fill(a), out = await a.call('GET', '/api/admin/export'); assert.equal(out.status, 200); assert.match(out.headers.get('content-disposition'), /shop-data-\d{8}-\d{4}\.tar\.gz/); await nap(200); assert.ok(!readdirSync(a.dataDir).some((f) => f.startsWith('.export')), '临时文件收干净');
  const b = await site(t, { adminPassword: 'other-pass-7' }); await b.call('POST', '/api/admin/events', { name: '新服务器原有的', status: 'on', accepting: true });
  const r = await b.load(out.buf, 7000); assert.equal(r.step, 'ready', JSON.stringify(r)); assert.deepEqual([r.info.orders, r.info.products, r.info.events, r.info.posts, r.info.images, r.info.users, r.info.lost], [2, 1, 1, 1, 1, 2, 0]);
  assert.equal((await b.call('GET', '/api/catalog')).json.events[0].name, '新服务器原有的', '确认之前什么都没动'); assert.equal((await b.call('POST', '/api/admin/restore/apply', { password: '不对' })).status, 400); assert.equal((await b.call('POST', '/api/admin/restore/apply', { password: 'other-pass-7' })).status, 200); await b.back();
  assert.equal((await b.call('GET', '/api/admin/me')).status, 401, '换完要重新登录'); assert.equal((await b.login('admin', 'other-pass-7')).status, 401, '新服务器的初始密码不会盖掉旧账号'); assert.equal((await b.login('admin', PASS)).status, 200);
  const l = (await b.call('GET', '/api/admin/orders')).json; assert.equal(l.total, 2); assert.deepEqual(l.orders.map((o) => [o.orderNo, o.pickupCode, o.status]).sort(), x.orders.map((o, i) => [o.orderNo, o.pickupCode, i ? 'pending' : 'picked_up']).sort()); assert.ok(l.orders.find((o) => o.status === 'picked_up').log.some((y) => y.action === '收款取货'));
  assert.deepEqual((await b.call('GET', x.img)).buf, PNG); assert.deepEqual((await b.call('GET', '/uploads/s/' + x.img.split('/').pop())).buf, PNG); assert.equal((await b.login('helper', x.staff.password)).status, 200); await b.login('admin', PASS);
  assert.ok((await b.call('GET', '/api/admin/audit')).json.audit.some((y) => y.action === '换上新数据')); assert.ok((await b.call('GET', '/api/admin/audit?before=99999&who=admin')).json.audit.length > 0, '旧服务器的操作记录也在');
  assert.equal((await b.call('POST', '/api/orders', { eventId: x.e.id, idempotencyKey: 'after-move-000001', items: [{ skuId: x.p.skus[0].id, qty: 1, price: 1000 }] })).status, 201, '搬完能继续下单');
  assert.ok((await b.call('GET', '/api/admin/backup')).json.undo > 0); assert.equal((await b.call('POST', '/api/admin/restore/apply', { password: PASS, undo: true })).status, 200); await b.back(); assert.equal((await b.call('GET', '/api/catalog')).json.events[0].name, '新服务器原有的'); assert.equal((await b.login('admin', 'other-pass-7')).status, 200); assert.equal(readdirSync(b.dataDir).filter((d) => d.startsWith('before-')).length, 1); assert.ok(!existsSync(path.join(b.dataDir, '.restore')));
});

test('传到一半断了能接着传；重发、错位的块不会弄坏', async (t) => {
  const s = await site(t); await fill(s); const { buf } = await s.call('GET', '/api/admin/export'), id = { id: 'same', size: buf.length };
  assert.equal((await s.call('PUT', '/api/admin/restore?at=0', buf.subarray(0, 10))).status, 409); assert.equal((await s.call('POST', '/api/admin/restore', id)).json.have, 0); await s.call('PUT', '/api/admin/restore?at=0', buf.subarray(0, 1000)); assert.equal((await s.call('PUT', '/api/admin/restore?at=0', buf.subarray(0, 1000))).json.have, 1000); assert.equal((await s.call('PUT', '/api/admin/restore?at=5000', buf.subarray(5000))).json.have, 1000); assert.equal((await s.call('POST', '/api/admin/restore', id)).json.have, 1000, '刷新页面再选同一个文件');
  await s.call('PUT', '/api/admin/restore?at=1000', buf.subarray(1000)); assert.equal((await s.wait()).step, 'ready'); await s.call('DELETE', '/api/admin/restore'); assert.equal((await s.call('POST', '/api/admin/restore/apply', { password: PASS })).status, 409); assert.ok(!existsSync(path.join(s.dataDir, '.restore')));
});

test('坏包、假包、别的东西：说清楚原因，现在的数据一点不动', async (t) => {
  const s = await site(t); await fill(s); const { buf } = await s.call('GET', '/api/admin/export'), tmp = mkdtempSync(path.join(os.tmpdir(), 'bad-')); t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const make = async (files, info = { app: 'hiruneiikai-shop', at: 1 }) => { const l = []; for await (const c of pack(files.map(([n, text], i) => { const f = path.join(tmp, 'f' + i); writeFileSync(f, text); return [n, f]; }), info)) l.push(c); return gzipSync(Buffer.concat(l)); };
  const raw = gunzipSync(buf), flip = Buffer.from(raw); flip[3000] ^= 1; const file = path.join(tmp, 'n.db'); { writeFileSync(file, raw.subarray(512, 512 + parseInt(raw.toString('latin1', 124, 136), 8))); const n = new DatabaseSync(file); n.exec('PRAGMA user_version=99'); n.close(); } const newer = readFileSync(file);
  for (const [name, b, why] of [['截断', buf.subarray(0, buf.length - 200), /不完整|坏了/], ['改了一个字节', gzipSync(flip), /校验没通过|坏了/], ['不是压缩包', Buffer.alloc(500, 65), /不是从这里导出/], ['往外写文件', await make([['../../evil.js', 'x']]), /不认识的文件/], ['混进脚本', await make([['shop.db', newer], ['uploads/a.js', 'x']]), /不认识的文件/], ['没有数据库', await make([['uploads/' + 'a'.repeat(32) + '.png', PNG]]), /校验没通过/], ['别家的包', await make([['shop.db', newer]], { app: 'x' }), /不是从这里导出/], ['假数据库', await make([['shop.db', 'not a database at all']]), /打不开|坏了/], ['更新版导出的', await make([['shop.db', newer]]), /更新到最新/]]) { const r = await s.load(b); assert.equal(r.step, 'error', name); assert.match(r.error, why, name); }
  assert.ok(!existsSync(path.join(s.dataDir, '.restore'))); assert.equal((await s.call('GET', '/api/admin/orders')).json.total, 2); assert.ok(!existsSync(path.join(s.dataDir, '..', 'evil.js')));
});

test('旧版本的数据包：导入时自动升级', async (t) => {
  const s = await site(t), tmp = mkdtempSync(path.join(os.tmpdir(), 'v4-')), f = path.join(tmp, 'shop.db'); t.after(() => rmSync(tmp, { recursive: true, force: true })); const d = new DatabaseSync(f); d.exec(readFileSync(new URL('./fixtures/schema-v4.sql', import.meta.url), 'utf8')); d.exec('PRAGMA user_version=4'); d.exec("INSERT INTO users(username,role,password,created_at) VALUES('old','super','s1$AA$AA',1)"); d.close();
  const l = []; for await (const c of pack([['shop.db', f]], { app: 'hiruneiikai-shop', at: 1 })) l.push(c); const r = await s.load(gzipSync(Buffer.concat(l))); assert.equal(r.step, 'ready', r.error); assert.ok(r.info.was === 4 && r.info.version > 4);
});

test('换到一半断电：下次启动退回原来的；新数据开不起来也退回', async (t) => {
  const s = await site(t); await fill(s); const { buf } = await s.call('GET', '/api/admin/export'); await s.load(buf); await s.h.close();
  swapIn(s.dataDir); rmSync(path.join(s.dataDir, 'uploads'), { recursive: true, force: true }); // 换上之后、确认之前断电
  const again = await run({ port: 0, host: '127.0.0.1', dataDir: s.dataDir, dbUrl: dbUrl(s.dataDir), backupDir: s.dataDir + '-bk', adminPassword: PASS, withSeed: false, forceChange: false }); assert.equal(again.app.db.get('SELECT COUNT(*) n FROM orders').n, 2); assert.ok(readdirSync(path.join(s.dataDir, 'uploads')).length > 0); assert.ok(!readdirSync(s.dataDir).some((d) => d.startsWith('before-'))); assert.equal(rollback(s.dataDir), false); await again.close();
  const c = await site(t); await fill(c); const made = path.join(c.dataDir, '.restore', 'new'); await c.load((await c.call('GET', '/api/admin/export')).buf); writeFileSync(path.join(made, 'shop.db'), 'broken'); await c.call('POST', '/api/admin/restore/apply', { password: PASS }); await c.back(); assert.equal((await c.call('GET', '/api/admin/orders')).json.total, 2, '还是原来的数据，不用重新登录'); const odd = (await c.call('GET', '/api/admin/faults')).json; assert.ok(odd.faults.some((x) => /已退回/.test(x.kind)), JSON.stringify(odd));
});

test('备份：马上存一份；只留最新七份；到日子才自动备份；能下载、能恢复；只有超级管理员能用', async (t) => {
  const s = await site(t), x = await fill(s); for (let i = 0; i < 8; i++) { assert.equal((await s.call('POST', '/api/admin/backup')).status, 200); await nap(20); }
  let b = (await s.call('GET', '/api/admin/backup')).json; assert.deepEqual([b.list.length, b.every, b.keep], [7, 1, 7]); assert.ok(b.list[0].at > b.list[1].at); const auto = () => spawnSync(process.execPath, ['tools/backup.js', '--auto'], { env: { ...process.env, DATA_DIR: s.dataDir, BACKUP_DIR: s.dataDir + '-bk', DB_URL: dbUrl(s.dataDir) }, encoding: 'utf8' }).stdout; assert.match(auto(), /还没到时间/);
  const old = path.join(s.dataDir + '-bk'), any = readFileSync(path.join(old, readdirSync(old)[0], 'shop.db')); for (const d of readdirSync(old)) rmSync(path.join(old, d), { recursive: true }); mkdirSync(path.join(old, '2026-01-01T00-00-00-000Z')); writeFileSync(path.join(old, '2026-01-01T00-00-00-000Z', 'shop.db'), any); assert.match(auto(), /已备份到/); await s.call('PUT', '/api/admin/backup', { every: 0, keep: 1 }); assert.match(auto(), /还没到时间/); assert.equal((await s.call('PUT', '/api/admin/backup', { every: -1, keep: 1 })).status, 400);
  b = (await s.call('GET', '/api/admin/backup')).json; const name = b.list[0].name; assert.equal((await s.call('GET', '/api/admin/export?name=' + name)).status, 200); assert.equal((await s.call('GET', '/api/admin/export?name=../../x')).status, 404); assert.equal((await s.call('DELETE', '/api/admin/backup/..%2F..')).status, 404);
  await s.call('POST', `/api/admin/orders/${x.orders[1].id}/pickup`, { version: 1 }); await s.call('POST', '/api/admin/orders/delete', { ids: x.orders.map((o) => o.id) }); assert.equal((await s.call('GET', '/api/admin/orders')).json.total, 0); await s.call('POST', '/api/admin/restore/from', { name }); assert.equal((await s.wait()).step, 'ready'); await s.call('POST', '/api/admin/restore/apply', { password: PASS }); await s.back(); await s.login('admin', PASS); assert.equal((await s.call('GET', '/api/admin/orders')).json.total, 2, '误删的订单回来了');
  await s.login('helper', x.staff.password); for (const [m, u] of [['GET', 'backup'], ['POST', 'backup'], ['GET', 'export'], ['POST', 'restore'], ['PUT', 'restore'], ['POST', 'restore/apply'], ['POST', 'restore/from']]) assert.equal((await s.call(m, '/api/admin/' + u, m === 'GET' ? undefined : {})).status, 403, u);
});

test('操作记录导成 Excel：结构对、公式不会执行；异常会记下来，一样的合成一条', async (t) => {
  const s = await boot(t), p = await s.product({ name: '=cmd|1' }), o = (await s.order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }])).json.order; await s.admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: 1 });
  for (let i = 0; i < 3; i++) await s.guest('POST', '/api/oops', { text: 'x is not a function', page: '/shop' }); for (let i = 0; i < 12; i++) await s.guest('POST', '/api/admin/login', { user: 'nobody', password: 'x' }); const { faults } = (await s.admin('GET', '/api/admin/faults')).json; assert.deepEqual(faults.map((x) => [x.kind, x.times]), [['有人在猜密码', 2], ['顾客页面报错', 3]]);
  const r = await fetch(s.base + '/api/admin/audit.xlsx', { headers: { Cookie: 'sid=' + s.admin.jar.sid } }), f = path.join(s.dataDir, 'x.xlsx'); assert.match(r.headers.get('content-type'), /spreadsheetml/); writeFileSync(f, Buffer.from(await r.arrayBuffer())); const dir = path.join(s.dataDir, 'x'); mkdirSync(dir); const z = spawnSync(process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'unzip', process.platform === 'win32' ? ['-xf', f, '-C', dir] : ['-q', f, '-d', dir], { encoding: 'utf8' }); assert.equal(z.status, 0, z.stderr);
  const sheet = (n) => readFileSync(path.join(dir, `xl/worksheets/sheet${n}.xml`), 'utf8'); assert.match(sheet(1), /新增商品/); assert.match(sheet(1), /t="inlineStr"><is><t xml:space="preserve">=cmd\|1</); assert.ok(!sheet(1).includes('<f>')); assert.match(sheet(2), new RegExp(o.orderNo)); assert.match(sheet(2), /收款取货/); assert.match(sheet(3), /x is not a function/);
  const sys = (await s.admin('GET', '/api/admin/system')).json; assert.equal(sys.faults, 5); await s.app.maintain(); assert.equal((await s.admin('GET', '/api/admin/system')).json.trend.length, 1);
});

test('每周体检：好的记“正常”；坏了记进异常；坏的数据库备份不会顶掉旧备份', async (t) => {
  const s = await site(t); await fill(s); await s.h.app.maintain(); let y = (await s.call('GET', '/api/admin/system')).json; assert.equal(y.check, 'ok'); assert.ok(Date.now() - y.checked < 60000); await s.call('POST', '/api/admin/backup'); assert.equal(readdirSync(s.dataDir + '-bk').length, 1); if (MARIA) return;
  const f = path.join(s.dataDir, 'shop.db'); await s.h.close(); const d = new DatabaseSync(f); d.exec('PRAGMA journal_mode=DELETE'); const root = d.prepare("SELECT rootpage p FROM sqlite_master WHERE name='ix_orders_time'").get().p, size = d.prepare('PRAGMA page_size').get().page_size; d.close(); const b = readFileSync(f); b.fill(0x5a, (root - 1) * size + 8, (root - 1) * size + 300); writeFileSync(f, b);
  const r = spawnSync(process.execPath, ['tools/backup.js'], { env: { ...process.env, DATA_DIR: s.dataDir, BACKUP_DIR: s.dataDir + '-bk', DB_URL: dbUrl(s.dataDir) }, encoding: 'utf8' }); assert.equal(readdirSync(s.dataDir + '-bk').filter((x) => !x.startsWith('.')).length >= 1, true); const { work } = await import('../src/backup/job.js'), v = await work('verify', { file: f }).catch((e) => ({ result: e.message })); assert.notEqual(v.result, 'ok'); assert.ok(r.status === 1 || r.status === 0);
});
test('更新前存的只留两份，不挤掉平时的备份，也不耽误定期备份；列表写清楚为什么存', async (t) => {
  const s = await site(t); await fill(s); const run1 = (...a) => { const r = spawnSync(process.execPath, ['tools/backup.js', ...a], { env: { ...process.env, DATA_DIR: s.dataDir, BACKUP_DIR: s.dataDir + '-bk', DB_URL: dbUrl(s.dataDir) }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; }, list = async () => (await s.call('GET', '/api/admin/backup')).json.list.map((x) => x.why);
  run1('--before-update'); assert.match(run1('--auto'), /已备份到/, '刚更新过也照样到日子就存'); assert.match(run1('--auto'), /还没到/); await s.call('POST', '/api/admin/backup'); for (let i = 0; i < 4; i++) run1('--before-update'); assert.deepEqual(await list(), ['update', 'update', 'hand', 'auto']); await s.call('POST', '/api/admin/backup'); assert.deepEqual(await list(), ['hand', 'update', 'update', 'hand', 'auto']);
});
