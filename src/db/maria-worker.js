/* 数据库线程：守着一条 MariaDB 连接，收一条做一条 */
import path from 'node:path';
import { workerData } from 'node:worker_threads';
import { connect, pointer, prepare, sweep } from './transfer.js';

const { port, flag, file, url, readOnly } = workerData, dir = path.dirname(file);
let c = null, inTx = false, down = 0;
async function open() { inTx = false; if (readOnly) { c = await connect(url, pointer(dir)); await c.query('SET SESSION TRANSACTION READ ONLY'); } else ({ c } = await prepare(url, dir)); c.on('error', () => {}); }
/** 连接断了（MariaDB 重启、更新）就重连。断的时候在事务里，整笔算失败，不会只做一半 */
async function ready() {
  if (c?.isValid()) return;
  if (inTx) { inTx = false; throw new Error('数据库连接断了，这一笔没有保存'); }
  if (Date.now() - down < 1000) throw new Error('连不上数据库');
  try { await open(); } catch (e) { down = Date.now(); c = null; throw e; }
}
const OPS = {
  open, async all(sql, args) { return c.execute(sql, args); }, async run(sql, args) { const r = await c.execute(sql, args); return { changes: r.affectedRows, lastInsertRowid: r.insertId }; },
  async begin() { await c.query('START TRANSACTION'); inTx = true; }, async commit() { await c.query('COMMIT'); inTx = false; }, async rollback() { inTx = false; await c.query('ROLLBACK'); },
  async size() { return Number((await c.query('SELECT SUM(DATA_LENGTH+INDEX_LENGTH) n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()'))[0].n) || 0; },
  sweep: () => sweep(c, url, dir), async close() { const x = c; c = null; await x?.end().catch(() => {}); },
};
port.on('message', async ({ id, op, sql, args }) => {
  let m;
  try { if (op !== 'open' && op !== 'close') await ready(); m = { id, out: await OPS[op](sql, args) }; if (Array.isArray(m.out)) m.out = [...m.out]; } catch (e) {
    const dup = e.errno === 1062; if (e.fatal) c = null;
    m = { id, err: { message: dup ? 'UNIQUE constraint failed: ' + e.sqlMessage : e.sqlMessage || e.message, code: e.code || '', errno: e.errno || 0 } };
  }
  port.postMessage(m); Atomics.store(flag, 0, 1); Atomics.notify(flag, 0);
});
