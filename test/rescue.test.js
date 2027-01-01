/* 数据库被占住、事务卡住、文件坏了，都要能自己缓过来，或者救得回来 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, mkdtempSync, openSync, rmSync, statSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openSqlite } from '../src/db/sqlite.js';
import { work } from '../src/backup/job.js';
import { rescue } from '../tools/rescue.js';

const tmp = (t) => { const d = mkdtempSync(path.join(os.tmpdir(), 'res-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const fill = (db, n, from = 0) => db.tx(() => { for (let i = from; i < from + n; i++) { const id = db.run("INSERT INTO orders(order_no,pickup_code,watch_key,total_amount,status,idempotency_key,request_hash,created_at,updated_at) VALUES(?,?,?,?,'picked_up',?,'h',1,1)", 'N' + i, String(i % 10000).padStart(4, '0'), 'w', 100, randomUUID()).lastInsertRowid; db.run('INSERT INTO order_items(order_id,sku_id,product_id,name,spec,price,qty) VALUES(?,1,1,?,?,100,1)', id, '商品'.repeat(20), 'A'); } });

test('别的程序占着库：第一次等一会儿，之后马上报错不拖累别人；读的一直能读；放开就好', (t) => {
  const f = path.join(tmp(t), 'a.db'), db = openSqlite(f), other = new DatabaseSync(f); db.run("INSERT INTO meta(k,v) VALUES('a','1')"); other.exec('BEGIN IMMEDIATE');
  const ms = (fn) => { const a = performance.now(); assert.throws(fn, /locked/); return performance.now() - a; }, w = () => db.tx(() => db.run("UPDATE meta SET v='2' WHERE k='a'")); assert.ok(ms(w) > 3000); assert.ok(ms(w) < 1000); assert.ok(ms(() => db.run("UPDATE meta SET v='2' WHERE k='a'")) < 1000); assert.equal(db.get("SELECT v FROM meta WHERE k='a'").v, '1');
  other.exec('ROLLBACK'); other.close(); w(); assert.equal(db.get("SELECT v FROM meta WHERE k='a'").v, '2'); assert.equal(db.get('PRAGMA busy_timeout').timeout, 5000, '恢复耐心'); db.close();
});
test('事务出错一定收干净；上一个没收干净，下一个照样能写', (t) => {
  const db = openSqlite(path.join(tmp(t), 'a.db')); assert.throws(() => db.tx(() => { db.run("INSERT INTO meta(k,v) VALUES('x','1')"); throw new Error('半路出错'); }), /半路/); assert.equal(db.get("SELECT 1 FROM meta WHERE k='x'"), undefined);
  assert.throws(() => db.tx(() => { db.run('COMMIT'); throw new Error('真正的原因'); }), /真正的原因/, '撤销不了时，也要说原来的错'); db.run('BEGIN'); db.tx(() => db.run("INSERT INTO meta(k,v) VALUES('y','1')")); assert.equal(db.get("SELECT v FROM meta WHERE k='y'").v, '1'); db.close();
});
test('删掉很多以后，空出来的地方能还给磁盘，数据不少', async (t) => {
  const f = path.join(tmp(t), 'a.db'), db = openSqlite(f); fill(db, 6000); db.run('DELETE FROM order_items WHERE order_id>100'); db.run('DELETE FROM orders WHERE id>100'); assert.ok(db.spare().part > .5); db.optimize(); const was = statSync(f).size; await work('compact', { file: f }); assert.ok(statSync(f).size < was / 2, `${was} → ${statSync(f).size}`); assert.equal(db.get('SELECT COUNT(*) n FROM orders').n, 100); db.close();
});
test('文件坏了：好的都捞出来，坏的用备份补，拼好的通过检查；整个打不开就全用备份', (t) => {
  const d = tmp(t), f = path.join(d, 'shop.db'), b = path.join(d, 'backup.db'), out = path.join(d, 'new.db'), db = openSqlite(f); fill(db, 3000); db.run('VACUUM INTO ?', b); fill(db, 500, 3000); db.run('PRAGMA wal_checkpoint(TRUNCATE)'); db.close();
  const size = statSync(f).size, fd = openSync(f, 'r+'), junk = Buffer.alloc(4096, 0xa5); for (const p of [.4, .43, .5, .53, .6, .63, .7]) writeSync(fd, junk, 0, 4096, Math.floor(size * p / 4096) * 4096); closeSync(fd);
  const x = new DatabaseSync(f); let broken = ''; try { broken = x.prepare('PRAGMA integrity_check').get().integrity_check; } catch (e) { broken = e.message; } x.close(); assert.notEqual(broken, 'ok');
  const r = rescue(f, b, out), n = new DatabaseSync(out, { readOnly: true }), c = (q) => n.prepare(q).get().n; assert.equal(n.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); assert.ok(c('SELECT COUNT(*) n FROM orders WHERE id<=3000') === 3000, '备份里有的一笔不少'); assert.ok(c('SELECT COUNT(*) n FROM orders') > 3300, '备份之后的也捞回大半：' + c('SELECT COUNT(*) n FROM orders')); assert.ok(r.some((y) => !y.whole)); n.close();
  const g = path.join(d, 'gone.db'), h = openSync(g, 'w'); writeSync(h, Buffer.alloc(9000, 7)); closeSync(h); rescue(g, b, out); const m = new DatabaseSync(out, { readOnly: true }); assert.equal(m.prepare('SELECT COUNT(*) n FROM orders').get().n, 3000); m.close();
});
