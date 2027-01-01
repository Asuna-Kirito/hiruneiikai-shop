/* MariaDB 这一侧：连接、建库、和 SQLite 文件互相搬。搬的时候逐表核对行数。
   data/db.json 写着现在用的是哪个库：换数据就是换这个文件，旧库原样留着，随时能换回去 */
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { VERSION } from './migrate.js';
import { openSqlite, SCHEMA } from './sqlite.js';

const DDL = readFileSync(new URL('./schema.maria.sql', import.meta.url), 'utf8');
/** 先搬被引用的表 */
export const TABLES = ['products', 'skus', 'events', 'event_skus', 'orders', 'order_items', 'order_log', 'coupon_uses', 'round_offs', 'costs', 'spends', 'day_books', 'posts', 'config', 'meta', 'users', 'user_events', 'sessions', 'pushes', 'tokens', 'outbox', 'feedback', 'replies', 'audit', 'faults', 'bans', 'vitals', 'media', 'folders',
  'ops', 'wh_items', 'wh_kits', 'wh_places', 'wh_lots', 'wh_docs', 'wh_doc_lines', 'wh_moves', 'wh_prices', 'pj_people', 'pj_projects', 'pj_works', 'pj_buys', 'pj_todos', 'fin_accounts', 'fin_dues', 'fin_moves', 'fin_bills', 'fin_budgets', 'ch_maps', 'ch_batches', 'ch_orders', 'ch_lines', 'st_terms', 'st_sheets', 'st_lines', 'af_refunds', 'af_lines', 'att_files', 'erp_marks'];
const MODE = "SET SESSION sql_mode='STRICT_ALL_TABLES,NO_BACKSLASH_ESCAPES,PIPES_AS_CONCAT,SIMULTANEOUS_ASSIGNMENT,NO_ENGINE_SUBSTITUTION,ERROR_FOR_DIVISION_BY_ZERO', time_zone='+00:00', wait_timeout=31536000, net_read_timeout=600, net_write_timeout=600";
export async function connect(url, database) {
  const { createConnection } = await import('../vendor/mariadb.js'), u = new URL(url);
  const c = await createConnection({ host: u.hostname, port: Number(u.port) || 3306, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ...(u.searchParams.get('socket') && { socketPath: u.searchParams.get('socket') }), ...(database && { database }), charset: 'utf8mb4', collation: 'UTF8MB4_NOPAD_BIN', connectTimeout: 3000, bigIntAsNumber: true, insertIdAsNumber: true, decimalAsNumber: true, prepareCacheLength: 256, allowPublicKeyRetrieval: true });
  await c.query(MODE); await c.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
  return c;
}
const base = (url) => new URL(url).pathname.slice(1) || 'shop';
export const pointer = (dir) => { try { const n = JSON.parse(readFileSync(path.join(dir, 'db.json'), 'utf8')).db; return /^\w{1,64}$/.test(n) ? n : null; } catch { return null; } };
function point(dir, db) { const f = path.join(dir, 'db.json'); writeFileSync(f + '.tmp', JSON.stringify({ db })); renameSync(f + '.tmp', f); }
const ddl = () => DDL.replace(/^\s*--.*$/gm, '').split(/;\s*$/m).map((s) => s.trim()).filter(Boolean).map((s) => s + (/^CREATE TABLE/.test(s) ? ' ENGINE=InnoDB' : ''));
/** 后来新加的表、索引，老库里没有就补上 */
async function fill(c) {
  const had = new Set((await c.query('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()')).map((x) => x.t));
  for (const s of ddl()) { const t = /^CREATE TABLE (\w+)/.exec(s)?.[1]; if (t ? !had.has(t) : /^(CREATE INDEX|ALTER TABLE \w+ ADD COLUMN) IF NOT EXISTS/.test(s)) await c.query(s); }
}
async function create(c, url) {
  const db = `${base(url)}_${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
  await c.query(`CREATE DATABASE ${db} CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin`); await c.query('USE ' + db);
  for (const s of ddl()) await c.query(s);
  return db;
}
const mark = (c) => c.execute("REPLACE INTO meta(k,v) VALUES('schema',?)", [String(VERSION)]);
const columns = (d, t) => d.prepare(`PRAGMA table_info(${t})`).all().map((x) => x.name), q = (l) => l.map((x) => '`' + x + '`').join(',');

/** SQLite 文件 → 当前连接的库 */
export async function load(c, file) {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    await c.query('SET foreign_key_checks=0'); await c.query('START TRANSACTION');
    for (const t of TABLES) {
      const cols = columns(d, t); if (!cols.length) continue; // 早一点的数据文件里还没有这张表
      const one = `(${cols.map(() => '?').join(',')})`; let rows = [], n = 0, bytes = 0;
      const flush = async () => { if (rows.length) await c.execute({ sql: `INSERT INTO ${t}(${q(cols)}) VALUES ${rows.map(() => one).join(',')}` }, rows.flat()); n += rows.length; rows = []; bytes = 0; };
      for (const r of d.prepare(`SELECT ${q(cols)} FROM ${t}`).iterate()) { const v = cols.map((k) => r[k]); rows.push(v); bytes += v.reduce((a, x) => a + (typeof x === 'string' ? x.length * 3 : 8), 0); if (rows.length >= Math.min(400, Math.floor(60000 / cols.length)) || bytes > 4e6) await flush(); }
      await flush();
      const [{ m }] = await c.query(`SELECT COUNT(*) m FROM ${t}`); if (m !== n) throw new Error(`${t} 搬过去少了：${m} / ${n}`);
    }
    await mark(c); await c.query('COMMIT'); await c.query('SET foreign_key_checks=1');
    // 编号接着往下排，删掉过的号不会再用
    for (const { name, seq } of d.prepare('SELECT name, seq FROM sqlite_sequence').all()) if (TABLES.includes(name)) await c.query(`ALTER TABLE ${name} AUTO_INCREMENT=${Number(seq) + 1}`);
  } finally { d.close(); }
}
/** 当前连接的库 → 一个新的 SQLite 文件。在一个快照里读，同时有人下单也前后一致 */
export async function dump(c, out) {
  rmSync(out, { force: true }); const d = new DatabaseSync(out);
  try {
    d.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA foreign_keys=OFF'); d.exec(SCHEMA);
    await c.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ'); await c.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    for (const t of TABLES) {
      const own = new Set((await c.execute('SELECT COLUMN_NAME AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', [t])).map((x) => x.n)); // 旧库还没有新加的列：有几列搬几列，缺的用默认值
      const cols = columns(d, t).filter((x) => own.has(x)); if (!cols.length) continue; const put = d.prepare(`INSERT INTO ${t}(${q(cols)}) VALUES(${cols.map(() => '?').join(',')})`); let n = 0;
      d.exec('BEGIN'); const s = c.queryStream(`SELECT ${q(cols)} FROM ${t}`); for await (const r of s) { put.run(...cols.map((k) => r[k])); n++; } d.exec('COMMIT');
      const [{ m }] = await c.query(`SELECT COUNT(*) m FROM ${t}`); if (m !== n) throw new Error(`${t} 导出时少了：${n} / ${m}`);
    }
    d.exec("DELETE FROM meta WHERE k='schema'"); await c.query('COMMIT'); await c.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
    for (const r of await c.query('SELECT TABLE_NAME AS t, AUTO_INCREMENT AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND AUTO_INCREMENT IS NOT NULL')) if (TABLES.includes(r.t)) { d.prepare('DELETE FROM sqlite_sequence WHERE name=?').run(r.t); d.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)').run(r.t, r.n - 1); }
    d.exec(`PRAGMA user_version=${VERSION}`);
  } finally { d.close(); }
}
/** 准备好要用的库。data 里有 shop.db（刚从直接安装换过来，或者刚导入了数据）就先搬进来 */
export async function prepare(url, dir) {
  const c = await connect(url), file = path.join(dir, 'shop.db'); let db = pointer(dir);
  try {
    if (db && !existsSync(file)) {
      if (!(await c.execute('SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?', [db])).length) throw new Error(`MariaDB 里没有 ${db} 这个库。是不是换了 MariaDB 的数据目录？`);
      await c.query('USE ' + db); await fill(c); const v = Number((await c.query("SELECT v FROM meta WHERE k='schema'"))[0]?.v);
      if (v > VERSION) throw new Error('数据库比程序新，请先更新程序');
      if (v === VERSION) return { c, db };
      await dump(c, file + '.up'); const s = new DatabaseSync(file + '.up'); s.exec(`PRAGMA user_version=${v}`); s.close(); renameSync(file + '.up', file); // 导完整了才改名：导到一半断电，下次重新来，不会把半份当成全部
        // 表结构旧了：借 SQLite 那边的升级步骤走一遍，旧库原样留着
    }
    if (existsSync(file)) {
      openSqlite(file).close(); db = await create(c, url); await load(c, file); point(dir, db);
      for (const x of ['-wal', '-shm']) rmSync(file + x, { force: true }); renameSync(file, file + '.moved'); console.log('数据已搬进 MariaDB：' + db);
    } else { db = await create(c, url); await mark(c); point(dir, db); }
    return { c, db };
  } catch (e) { await c.end().catch(() => {}); throw e; }
}
/** 没人用的旧库删掉：现在的、导入前留着的，都写在各自的 db.json 里 */
export async function sweep(c, url, dir) {
  const keep = new Set([dir, ...readdirSync(dir).filter((d) => /^before-\d+$/.test(d)).map((d) => path.join(dir, d))].map(pointer).filter(Boolean)); if (!pointer(dir)) return [];
  const gone = (await c.query('SELECT SCHEMA_NAME AS s FROM information_schema.SCHEMATA')).map((x) => x.s).filter((s) => new RegExp(`^${base(url)}_[0-9a-z]{12,}$`).test(s) && !keep.has(s));
  for (const s of gone) await c.query('DROP DATABASE ' + s);
  return gone;
}
export async function verify(c) { const bad = []; for (const t of TABLES) for (const r of await c.query('CHECK TABLE ' + t)) if (r.Msg_type !== 'status' || r.Msg_text !== 'OK') bad.push(`${t} ${r.Msg_text}`); return bad.join('；') || 'ok'; }
