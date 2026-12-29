/* 两种数据库要能互换：表一样、写法翻译对、来回搬一样不少、断线能恢复 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { inline, toMaria } from '../src/db/dialect.js';
import { openDb } from '../src/db/index.js';
import { SCHEMA } from '../src/db/sqlite.js';
import { connect, dump, pointer, TABLES } from '../src/db/transfer.js';
import { createApp } from '../src/app.js';
import { dbUrl, dropDb, MARIA } from './db.js';
import { boot, PASS } from './helpers.js';

const only = MARIA ? {} : { skip: '没有设 TEST_DB_URL' }, tmp = (t) => { const d = mkdtempSync(path.join(os.tmpdir(), 'ma-')); t.after(async () => { await dropDb(d); rmSync(d, { recursive: true, force: true }); }); return d; };
test('两份建表语句的表名、列名一致', () => {
  const d = new DatabaseSync(':memory:'); d.exec(SCHEMA); const ddl = readFileSync(new URL('../src/db/schema.maria.sql', import.meta.url), 'utf8'), names = d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((x) => x.name); assert.deepEqual([...names].sort(), [...TABLES].sort());
  for (const t of names) { const body = new RegExp(`CREATE TABLE ${t} \\(([\\s\\S]*?)\\)\\s*;`).exec(ddl)[1].replace(/\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, ''), cols = body.split(',').map((x) => x.trim()).filter((x) => !/^(KEY|UNIQUE|PRIMARY|CONSTRAINT|FOREIGN)/.test(x) && !x.includes('INVISIBLE')).map((x) => x.split(/\s/)[0].replace(/`/g, '')); assert.deepEqual(cols, d.prepare(`PRAGMA table_info(${t})`).all().map((x) => x.name), t); }
});
test('SQL 翻译', () => {
  for (const [a, b] of [["INSERT INTO meta(k,v) VALUES('a',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", "INSERT INTO meta(k,v) VALUES('a',?) ON DUPLICATE KEY UPDATE v=VALUES(v)"], ['SELECT (created_at+28800000)/86400000 b FROM orders INDEXED BY ix_orders_time', 'SELECT (created_at+28800000) DIV 86400000 b FROM orders FORCE INDEX (ix_orders_time)'], ['DELETE FROM audit WHERE id<=(SELECT id FROM audit ORDER BY id DESC LIMIT 1 OFFSET 9)', 'DELETE FROM audit WHERE id<=(SELECT id FROM (SELECT id FROM audit ORDER BY id DESC LIMIT 1 OFFSET 9) picked)'], ['SELECT MAX(id) FROM t', 'SELECT MAX(id) FROM t'], ['INSERT INTO media(name) VALUES(?) ON CONFLICT(name) DO NOTHING', 'INSERT IGNORE INTO media(name) VALUES(?)']]) assert.equal(toMaria(a), b);
  assert.deepEqual(inline('SELECT 1 WHERE a=? LIMIT ? OFFSET ?', ['x', 30, 60]), ['SELECT 1 WHERE a=? LIMIT 30 OFFSET 60', ['x']]); assert.deepEqual(inline('SELECT 1 LIMIT ?', ['1; DROP TABLE x']), ['SELECT 1 LIMIT 0', []]);
});
test('SQLite → MariaDB → SQLite：每张表每一行都一样；编号接着排；原来的文件留一份', only, async (t) => {
  const s = await boot(t), src = tmp(t), f = path.join(src, 'shop.db'), old = openDb(f); // 造一份 SQLite 的数据，带各种难缠的字
  const now = Date.now(), nasty = `引'号"反\\斜\n换行 😀 %_ \u0000 尾巴 `.replace('\u0000', ''); old.run('INSERT INTO products(name,description,images,created_at,updated_at) VALUES(?,?,?,?,?)', nasty, '长'.repeat(70000), '["/uploads/a.png"]', now, now); old.run('INSERT INTO skus(product_id,spec_name,price) VALUES(1,?,1000)', nasty); old.run("INSERT INTO events(name,created_at,updated_at) VALUES('场',?,?)", now, now); old.run('INSERT INTO event_skus(event_id,sku_id,stock) VALUES(1,1,NULL)');
  old.tx(() => { for (let i = 1; i <= 3000; i++) { old.run("INSERT INTO orders(order_no,event_id,pickup_code,watch_key,total_amount,status,idempotency_key,request_hash,created_at,updated_at,customer_label) VALUES(?,1,?,?,1000,?,?,'h',?,?,?)", `260101-${String(i).padStart(6, 'A')}`, String(i % 10000).padStart(4, '0'), 'w' + i, i % 3 ? 'picked_up' : 'pending', 'k' + i, now + i, now + i, i % 7 ? '' : nasty); old.run('INSERT INTO order_items(order_id,sku_id,product_id,name,spec,price,qty) VALUES(?,1,1,?,?,1000,1)', i, nasty, 'A'); } }); old.run('DELETE FROM order_items WHERE order_id=3000'); old.run('DELETE FROM orders WHERE id=3000'); old.run("INSERT INTO vitals VALUES(?,?,?,?,?)", now, 9e7, 1.5, .25, 3); old.close();
  const keep = path.join(src, 'copy.db'); copyFileSync(f, keep); const db = openDb(f, dbUrl(src)); assert.equal(db.kind, 'mariadb'); assert.ok(!existsSync(f) && existsSync(f + '.moved') && pointer(src)); assert.equal(db.get('SELECT name FROM products').name, nasty); assert.equal(db.run("INSERT INTO orders(order_no,event_id,pickup_code,watch_key,total_amount,idempotency_key,request_hash,created_at,updated_at) VALUES('x-1',1,'9999','w',0,'zz','h',0,0)").lastInsertRowid, 3001, '删掉过的 3000 号不再用'); db.run("DELETE FROM orders WHERE order_no='x-1'"); db.close();
  const c = await connect(dbUrl(src), pointer(src)), out = path.join(src, 'back.db'); await dump(c, out); await c.end(); const a = new DatabaseSync(keep), b = new DatabaseSync(out); assert.equal(b.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); for (const x of TABLES) assert.deepEqual(b.prepare(`SELECT * FROM ${x} ORDER BY 1,2`).all(), a.prepare(`SELECT * FROM ${x} ORDER BY 1,2`).all(), x); assert.ok(b.prepare("SELECT seq FROM sqlite_sequence WHERE name='orders'").get().seq >= 3000); a.close(); b.close(); assert.ok(s);
});
test('搬到一半失败：说清楚原因，原来的文件不动，下次接着搬', only, async (t) => {
  const d = tmp(t), f = path.join(d, 'shop.db'); writeFileSync(f, 'not a database, sorry'); assert.throws(() => openDb(f, dbUrl(d)), /not a database/); assert.ok(existsSync(f) && !pointer(d)); rmSync(f); openDb(f).close(); openDb(f, dbUrl(d)).close(); assert.ok(pointer(d));
});
test('约束和事务：重复待取件码挡住；库存不会负；出错整笔撤销；不分大小写的账号', only, async (t) => {
  const s = await boot(t), p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 2 }] }), { db } = s.app, o = (await s.order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }])).json.order; const row = db.get('SELECT * FROM orders WHERE id=?', o.id); assert.ok(!('live_code' in row) && !('tail' in row)); assert.equal(typeof row.created_at, 'number');
  assert.throws(() => db.tx(() => { db.run('UPDATE event_skus SET stock=0 WHERE sku_id=?', p.skus[0].id); db.run('UPDATE event_skus SET stock=-1 WHERE sku_id=?', p.skus[0].id); })); assert.equal(await s.stock(p.skus[0].id), 1, '整笔撤销'); assert.throws(() => db.run('INSERT INTO order_items(order_id,sku_id,product_id,name,spec,price,qty) VALUES(999999,1,1,?,?,1,1)', 'x', 'y')); assert.equal((await s.guest('POST', '/api/admin/login', { user: 'ADMIN', password: PASS })).status, 200);
});
test('MariaDB 连接被掐断：下一次自己重连；正在做的那一笔整笔作废，不会只做一半', only, async (t) => {
  const s = await boot(t), p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 50 }] }), { db } = s.app, sku = p.skus[0].id, kill = async () => { const id = db.get('SELECT CONNECTION_ID() id').id, c = await connect(MARIA); await c.query('KILL ' + id); await c.end(); };
  await kill(); const first = await s.guest('GET', '/api/catalog'); const r = await s.order([{ skuId: sku, qty: 1, price: 1000 }]); assert.ok(first.status === 200 && [201, 500].includes(r.status)); assert.equal((await s.order([{ skuId: sku, qty: 1, price: 1000 }])).status, 201);
  const before = await s.stock(sku), n = db.get('SELECT COUNT(*) n FROM orders').n, id = db.get('SELECT CONNECTION_ID() id').id; const { spawnSync } = await import('node:child_process'); assert.throws(() => db.tx(() => { db.run('UPDATE event_skus SET stock=stock-5 WHERE sku_id=?', sku); spawnSync(process.execPath, ['--input-type=module', '-e', `import {connect} from ${JSON.stringify(new URL('../src/db/transfer.js', import.meta.url).href)}; const c=await connect(${JSON.stringify(MARIA)}); await c.query('KILL ${id}'); await c.end();`]); db.run('UPDATE event_skus SET stock=stock-5 WHERE sku_id=?', sku); })); assert.equal(await s.stock(sku), before, '前半笔也撤销了'); assert.equal(db.get('SELECT COUNT(*) n FROM orders').n, n); await s.app.maintain(); assert.equal((await s.guest('GET', '/healthz')).status, 200);
});
test('没人用的旧库会删，正在用的、留着换回去的不动', only, async (t) => {
  const s = await boot(t), dir = s.dataDir, c = await connect(MARIA), base = new URL(dbUrl(dir)).pathname.slice(1); const names = [1, 2].map((i) => `${base}_zzzzzzzzzzz${i}`); for (const n of names) await c.query('CREATE DATABASE ' + n); const { mkdirSync } = await import('node:fs'); mkdirSync(path.join(dir, 'before-123')); writeFileSync(path.join(dir, 'before-123', 'db.json'), JSON.stringify({ db: names[0] })); assert.deepEqual(s.app.db.sweep(), [names[1]]); assert.equal((await s.admin('GET', '/api/admin/orders')).status, 200); await c.end(); assert.ok(readdirSync(dir)); assert.ok(createApp);
});
