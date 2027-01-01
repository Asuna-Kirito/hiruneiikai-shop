/* 经营功能开着时，卖货、撤回、装箱、盘点、收摊撞在一起强行结束进程：重开以后六条对账全对，告诉过“成功”的一笔不少 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID as k } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openReader } from '../src/db/index.js';
import { checkAll } from '../src/erp/check.js';
import { dbUrl, dropDb } from './db.js';
const nap = (ms) => new Promise((r) => setTimeout(r, ms)), ROUNDS = Number(process.env.CRASH_ROUNDS || 5);
test(`经营账写到一半强杀 ${ROUNDS} 次：要么都在，要么都没有`, { timeout: 150000 }, async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ecrash-')), file = path.join(dir, 'srv.mjs'), data = path.join(dir, 'data'), port = 33000 + Math.floor(Math.random() * 9000), base = `http://127.0.0.1:${port}`; let child, ck = ''; t.after(async () => { child?.kill('SIGKILL'); await nap(300); await dropDb(data); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  writeFileSync(file, `import { run } from ${JSON.stringify(pathToFileURL(path.resolve('src/run.js')).href)}; await run({ port: ${port}, host: '127.0.0.1', dataDir: ${JSON.stringify(data)}, backupDir: ${JSON.stringify(path.join(dir, 'bk'))}, dbUrl: ${JSON.stringify(dbUrl(data))}, adminPassword: 'test-pass-9', withSeed: false, forceChange: false, guard: false });`);
  const call = async (m, u, b) => { try { const r = await fetch(base + '/api/admin' + u, { method: m, headers: { 'Content-Type': 'application/json', Cookie: ck }, body: b && JSON.stringify(b) }); return { s: r.status, j: await r.json() }; } catch { return { s: 0 }; } }, start = async () => { child = spawn(process.execPath, [file], { stdio: 'inherit' }); for (let i = 0; ; i++) { if ((await fetch(base + '/healthz').catch(() => null))?.ok) break; if (i > 200) throw new Error('没起来'); await nap(50); } ck = (await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"user":"admin","password":"test-pass-9"}' })).headers.getSetCookie()[0].split(';')[0]; };
  await start(); const e = (await call('POST', '/events', { name: '场', status: 'on', accepting: true })).j.event.id, sku = (await call('POST', '/products', { name: '立牌', description: '', images: [], status: 'on', sort: 0, events: [e], skus: [{ specName: 'A', price: 1000 }] })).j.product.skus[0].id; await call('PUT', '/erp/conf', { on: true }); const item = (await call('GET', '/erp/open')).j.items[0].id; assert.equal((await call('POST', '/erp/open', { lines: [{ item, qty: 90000, cost: 333 }] })).s, 200); await call('POST', `/erp/pack/${e}`, { k: k(), lines: [{ item, qty: 50000 }] });
  const sold = new Set(), undone = new Set(); for (let r = 0; r < ROUNDS; r++) {
    let on = true; const sell = async () => { while (on) { const x = await call('POST', '/booth', { eventId: e, idempotencyKey: k(), pay: 'cash', items: [{ skuId: sku, qty: 2, price: 1000 }] }); if (x.s === 200) { sold.add(x.j.order.id); if (Math.random() < .3 && (await call('POST', `/orders/${x.j.order.id}/undo-pickup`, {})).s === 200) undone.add(x.j.order.id); } } }, more = async () => { while (on) { await call('POST', `/erp/pack/${e}`, { k: k(), lines: [{ item, qty: 3 }] }); await call('POST', '/erp/docs/count', { k: k(), lines: [{ item, seen: 9, base: 10 }] }); await nap(4); } }, shut = async () => { while (on) { const f = (await call('GET', `/erp/field/${e}`)).j; if (f?.goods) await call('POST', `/erp/field/${e}/close`, { k: k(), sure: true, bank: true, counts: f.goods.map((g) => ({ item: g.item, base: g.qty, seen: Math.max(0, g.qty - 1) })), wechat: null, alipay: null, cash: f.till.box + 500 }); await nap(40); } };
    const jobs = [...Array(8)].map(sell).concat([more(), shut()]); await nap(400 + Math.random() * 500); child.kill('SIGKILL'); on = false; await Promise.all(jobs); await start(); const db = openReader(path.join(data, 'shop.db'), dbUrl(data)); try { const c = checkAll(db); assert.deepEqual(c.wrong, []); assert.equal(c.ok, true); const have = new Map(db.all('SELECT id, status FROM orders').map((o) => [o.id, o.status])); for (const id of sold) assert.ok(have.has(id), '说过成功的单不见了'); for (const id of undone) assert.equal(have.get(id), 'cancelled'); } finally { db.close(); }
  } assert.ok(sold.size > 20 && undone.size > 2, `${sold.size} ${undone.size}`);
});
