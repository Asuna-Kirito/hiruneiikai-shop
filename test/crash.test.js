/* 下单、改库存、取货、撤回、取消撞在一起时强行结束进程（等于断电），重开后账要对得上：
   告诉过顾客“下单成功”的一笔不能少，库存 + 卖出 = 总数，取件码不重复，数据库完整 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { openReader } from '../src/db/index.js';
import { dbUrl, dropDb, MARIA } from './db.js';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const nap = (ms) => new Promise((r) => setTimeout(r, ms)), ROUNDS = Number(process.env.CRASH_ROUNDS || 6), TOTAL = 100000;
test(`写到一半强杀 ${ROUNDS} 次：订单不丢，库存不多不少，自动恢复`, { timeout: 120000 }, async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'crash-')), file = path.join(dir, 'srv.mjs'), port = 20000 + Math.floor(Math.random() * 12000), base = `http://127.0.0.1:${port}`; let child; t.after(async () => { child?.kill('SIGKILL'); await nap(300); await dropDb(path.join(dir, 'data')); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  writeFileSync(file, `import { run } from ${JSON.stringify(pathToFileURL(path.resolve('src/run.js')).href)}; await run({ port: ${port}, host: '127.0.0.1', dataDir: ${JSON.stringify(path.join(dir, 'data'))}, backupDir: ${JSON.stringify(path.join(dir, 'bk'))}, dbUrl: ${JSON.stringify(dbUrl(path.join(dir, 'data')))}, adminPassword: 'test-pass-9', withSeed: false, forceChange: false });`);
  const start = async () => { const t0 = Date.now(); child = spawn(process.execPath, [file], { stdio: 'inherit' }); for (let i = 0; i < 200; i++) { if ((await fetch(base + '/healthz').catch(() => null))?.ok) return Date.now() - t0; await nap(50); } throw new Error('没起来'); };
  await start(); const login = async () => (await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"user":"admin","password":"test-pass-9"}' })).headers.getSetCookie()[0].split(';')[0]; let ck = await login();
  const call = async (m, u, b, admin) => { try { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json', 'X-Visitor-Id': randomUUID(), ...(admin && { Cookie: ck }) }, body: b && JSON.stringify(b) }); return { status: r.status, json: await r.json() }; } catch { return { status: 0 }; } }, adm = (m, u, b) => call(m, '/api/admin' + u, b, true);
  const e = (await adm('POST', '/events', { name: '场', status: 'on', accepting: true })).json.event, p = (await adm('POST', '/products', { name: '立牌', description: '', images: [], status: 'on', sort: 0, events: [e.id], skus: [{ specName: 'A', price: 1000, stock: { [e.id]: TOTAL } }] })).json.product, sku = p.skus[0].id; await adm('PUT', '/rules', { ...(await adm('GET', '/settings')).json.rules, maxPerIp: 8000 });
  const told = new Map(); let added = 0, slowest = 0;
  for (let k = 0; k < ROUNDS; k++) {
    let on = true; const mine = [];
    const buyer = async () => { while (on) { const r = await call('POST', '/api/orders', { eventId: e.id, idempotencyKey: randomUUID(), items: [{ skuId: sku, qty: 1 + Math.floor(Math.random() * 3), price: 1000 }] }); if (r.status === 201) { told.set(r.json.order.orderNo, 'pending'); mine.push(r.json.order); } else if (r.status === 429) await nap(50); } };
    const staff = async () => { while (on) { const o = mine.pop(); if (!o) { await nap(3); continue; } const x = Math.random(), r = x < .5 ? await adm('POST', `/orders/${o.id}/pickup`, { version: o.version }) : x < .75 ? await call('POST', `/api/orders/${o.orderNo}/cancel`, { pickupCode: o.pickupCode }) : { status: 0 }; if (r.status === 200) told.set(o.orderNo, x < .5 ? 'picked_up' : 'cancelled'); else if (x < .75) told.set(o.orderNo, 'any'); } };
    const keeper = async () => { while (on) { await adm('PATCH', `/products/${p.id}/status`, { status: 'on' }); await adm('GET', '/orders'); await nap(5); } };
    const jobs = [...Array(12)].map(buyer).concat([staff(), staff(), staff(), keeper()]); await nap(350 + Math.random() * 500); child.kill('SIGKILL'); on = false; await Promise.all(jobs);
    slowest = Math.max(slowest, await start()); ck = await login();
    const db = openReader(path.join(dir, 'data', 'shop.db'), dbUrl(path.join(dir, 'data'))); if (!MARIA) assert.equal(db.get('PRAGMA integrity_check').integrity_check, 'ok');
    const rows = new Map(db.all('SELECT order_no, status FROM orders').map((o) => [o.order_no, o.status])); for (const [no, st] of told) { assert.ok(rows.has(no), `第 ${k + 1} 次强杀后丢了 ${no}`); if (st !== 'any' && st !== 'pending') assert.equal(rows.get(no), st, no); }
    const held = db.get("SELECT COALESCE(SUM(i.qty),0) n FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status<>'cancelled'").n, left = db.get('SELECT stock FROM event_skus WHERE sku_id=?', sku).stock; assert.equal(held + left, TOTAL, '库存对不上'); assert.equal(db.get('SELECT COUNT(*) n FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_items WHERE order_id=o.id)').n, 0, '有订单没有明细'); assert.equal(db.get("SELECT COUNT(*) n FROM (SELECT 1 FROM orders WHERE status='pending' GROUP BY event_id, pickup_code HAVING COUNT(*)>1) x").n, 0); added = rows.size; db.close();
  }
  console.log(`强杀 ${ROUNDS} 次，${added} 笔订单，最慢 ${slowest} 毫秒恢复`); assert.ok(added > 100);
});
