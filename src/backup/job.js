/* 备份、恢复里费时间的活，都在单独的线程里做，不挡着顾客下单 */
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, createReadStream, existsSync, linkSync, mkdirSync, openSync, readdirSync, rmSync, statfsSync, writeSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { VERSION } from '../db/migrate.js';
import { openSqlite as openDb } from '../db/sqlite.js';
import { connect, dump, pointer, verify } from '../db/transfer.js';
import { unpack } from './tar.js';
import { DIRS, isFile, isUpload, listOf, probe, pull, push } from './remote.js';
import { createS3 } from '../lib/s3.js';

export { DIRS, isUpload };
/** 说给人听的错误 */
class Told extends Error {}

const JOBS = {
  /** 数据库的一致快照。去掉登录状态、一次性链接、待发的信：换了服务器不该还能用 */
  async snapshot({ file, out, url }) {
    if (url && !existsSync(file)) { const c = await connect(url, pointer(path.dirname(file))); try { await dump(c, out); } finally { await c.end(); } } // MariaDB：在一个快照里搬成 SQLite 文件，两种装法的数据包就是一样的
    else { const a = new DatabaseSync(file); try { a.exec('PRAGMA busy_timeout=10000'); a.prepare('VACUUM INTO ?').run(out); } finally { a.close(); } }
    const b = new DatabaseSync(out);
    try {
      b.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM pushes; DELETE FROM sessions; DELETE FROM tokens; DELETE FROM outbox;'); b.exec("DELETE FROM meta WHERE k='diagkey'");
      return about(b);
    } finally { b.close(); }
  },
  /** 拆包、核对、试着升级到现在的版本。全过了才算准备好 */
  async check({ pack, dir }) {
    rmSync(dir, { recursive: true, force: true }); for (const [d] of DIRS) mkdirSync(path.join(dir, d), { recursive: true });
    const room = statfsSync(dir), free = room.bavail * room.bsize - 300e6, seen = {}, text = []; let total = 0, files = 0;
    for await (const h of createReadStream(pack, { end: 1 })) if (h[0] !== 0x1f || h[1] !== 0x8b) throw new Told('这不是从这里导出的数据包'); // 先看完开头再解压：同时进行的话，偶尔会先报出看不懂的英文
    const gz = createReadStream(pack, { highWaterMark: 1 << 18 }).pipe(createGunzip());
    try {
      await unpack(gz, (name, size) => {
        if (++files > 300000 || (total += size) > free) throw new Told('磁盘空间不够，放不下这个包');
        if (name === 'manifest.json') { if (size > 128e6) throw new Told('数据包不对'); return { write: (c) => text.push(Buffer.from(c)), end() {} }; }
        if (name !== 'shop.db' && !(name.startsWith('uploads/') && isUpload(name.slice(8))) && !(name.startsWith('files/') && isFile(name.slice(6)))) throw new Told('包里有不认识的文件，不是从这里导出的');
        if (seen[name]) throw new Told('数据包不对');
        const fd = openSync(path.join(dir, name), 'wx'), h = createHash('sha256');
        return { write(c) { h.update(c); for (let at = 0; at < c.length;) at += writeSync(fd, c, at); }, end() { closeSync(fd); seen[name] = [size, h.digest('hex')]; } };
      });
    } catch (e) { if (e instanceof Told) throw e; throw new Told(/ENOSPC/.test(e.code || '') ? '磁盘满了' : '包不完整或者坏了，重新导出、重新传一次'); }
    let m; try { m = JSON.parse(Buffer.concat(text)); } catch { throw new Told('包不完整，重新导出一次'); }
    if (m.app !== 'hiruneiikai-shop' || !m.files) throw new Told('这不是从这里导出的数据包');
    if (Object.keys(m.files).length !== Object.keys(seen).length || Object.entries(m.files).some(([k, [n, h]]) => seen[k]?.[0] !== n || seen[k][1] !== h) || !seen['shop.db']) throw new Told('校验没通过，包在传输时坏了，重新导出、重新传一次');
    return { ...ready(dir), at: m.at, from: m.from || '' };
  },
  /** 体检：从头到尾读一遍，硬盘悄悄坏掉也能早发现。只读，不挡下单 */
  async verify({ file, url }) { const t = performance.now(); if (url) { const c = await connect(url, pointer(path.dirname(file))); try { return { result: await verify(c), ms: Math.round(performance.now() - t) }; } finally { await c.end(); } } const db = new DatabaseSync(file, { readOnly: true }); try { db.exec('PRAGMA busy_timeout=10000'); return { result: db.prepare('PRAGMA quick_check(3)').all().map((x) => Object.values(x)[0]).join('；'), ms: Math.round(performance.now() - t) }; } finally { db.close(); } },
  /** 把删掉的数据空出来的地方还给磁盘 */
  compact({ file }) { const d = new DatabaseSync(file); try { d.exec('PRAGMA busy_timeout=3000; VACUUM; PRAGMA wal_checkpoint(TRUNCATE);'); return {}; } finally { d.close(); } },
  /** 从服务器上的某一份备份恢复 */
  stage({ from, dir }) {
    rmSync(dir, { recursive: true, force: true }); for (const [d] of DIRS) mkdirSync(path.join(dir, d), { recursive: true });
    copyFileSync(path.join(from, 'shop.db'), path.join(dir, 'shop.db'));
    for (const [d, ok] of DIRS) { const up = path.join(from, d); if (existsSync(up)) for (const f of readdirSync(up)) if (ok(f)) { try { linkSync(path.join(up, f), path.join(dir, d, f)); } catch { copyFileSync(path.join(up, f), path.join(dir, d, f)); } } }
    return ready(dir);
  },
  /* ---------- 异地备份 ---------- */
  probe,
  remoteList: async ({ r2 }) => ({ list: await listOf(createS3({ ...r2, timeout: 20000 })) }),
  async remotePush({ file, url, dir, r2, rate }) {
    const snap = path.join(dir, `.r2-${process.pid}.db`); try { const n = await JOBS.snapshot({ file, out: snap, url }); return { ...await push({ dir, r2, snap, rate }), orders: n.orders }; } finally { for (const x of ['', '-journal', '.seal']) rmSync(snap + x, { force: true }); }
  },
  async remotePull({ dir, r2, key, out }) { try { await pull({ dir, r2, key, out }); } catch (e) { throw new Told(e.message); } return ready(out); },
  /** 每月试着恢复一次最新那份：下载、解密、打得开、升级得了、账对得上。图片不用下 */
  async remoteTry({ dir, r2 }) {
    const out = path.join(dir, '.r2-try'), last = (await listOf(createS3({ ...r2, timeout: 20000 })))[0]; if (!last) throw new Error('桶里还没有备份');
    try { await pull({ dir, r2, key: last.key, out, pictures: false }); const info = ready(out), db = new DatabaseSync(path.join(out, 'shop.db'), { readOnly: true }); let wrong = []; try { const { checkAll } = await import('../erp/check.js'); wrong = checkAll({ get: (q, ...a) => db.prepare(q).get(...a), all: (q, ...a) => db.prepare(q).all(...a) }).wrong; } finally { db.close(); } return { at: last.at, orders: info.orders, wrong: wrong.length }; } finally { rmSync(out, { recursive: true, force: true }); }
  },
};
const about = (db) => { const n = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; return { orders: n('orders'), products: n('products'), events: n('events'), posts: n('posts'), users: n('users'), version: db.prepare('PRAGMA user_version').get().user_version }; };
/** 核对数据库，升级到现在的版本，数一数里面有什么 */
function ready(dir) {
  const file = path.join(dir, 'shop.db'); let was;
  try {
    const db = new DatabaseSync(file);
    try {
      if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Told('包里的数据库坏了');
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view')").get()) throw new Told('包里的数据库不对');
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='orders'").get()) throw new Told('包里的数据库不对');
      was = db.prepare('PRAGMA user_version').get().user_version;
      if (was > VERSION) throw new Told('这个包是更新版的网站导出的，先把这台服务器上的网站更新到最新，再导入');
    } finally { db.close(); }
    const up = openDb(file); // 旧版本的数据在这一步升级，失败了不影响正在用的
    for (const t of ['pushes', 'sessions', 'tokens', 'outbox']) up.run(`DELETE FROM ${t}`);
    for (const k of ['imported', 'alive']) up.run('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, k === 'imported' ? '1' : '0');
    up.run("DELETE FROM meta WHERE k IN ('checked','check','diagkey')"); // 体检结果说的是原来那个库
    const site = JSON.stringify(up.all('SELECT data FROM config')) + JSON.stringify(up.all('SELECT images FROM products')) + JSON.stringify(up.all('SELECT cover, body FROM posts'));
    const lost = [...new Set(site.match(/[a-f0-9]{32}\.(?:jpg|png|webp|gif)/g) || [])].filter((f) => !existsSync(path.join(dir, 'uploads', f))).length;
    const mail = JSON.parse(up.get("SELECT data FROM config WHERE k='mail'")?.data || '{}'); up.close();
    for (const f of readdirSync(dir)) if (f.startsWith('shop.db.v')) rmSync(path.join(dir, f), { force: true });
    const db2 = new DatabaseSync(file); try { return { ...about(db2), was, images: readdirSync(path.join(dir, 'uploads')).filter((f) => /\.\w+$/.test(f) && !/\.(thumb|xs|mid)$/.test(f)).length, lost, siteUrl: mail.siteUrl || '' }; } finally { db2.close(); }
  } catch (e) { if (e instanceof Told) throw e; throw new Told('包里的数据库打不开或升级不了：' + e.message); }
}

if (!isMainThread && workerData?.backupJob) {
  const { backupJob: job, arg } = workerData;
  (async () => JOBS[job](arg))().then((out) => parentPort.postMessage({ out }), (e) => parentPort.postMessage({ err: e.message, told: e instanceof Told }));
}
/** hold 收下线程，关网站时能让它马上停 */
export const work = (job, arg, hold = null) => new Promise((ok, no) => {
  const w = new Worker(fileURLToPath(import.meta.url), { workerData: { backupJob: job, arg } }); hold?.(w);
  w.on('message', (m) => (m.err === undefined ? ok(m.out) : no(Object.assign(new Error(m.err), { told: m.told })))); w.on('error', no); w.on('exit', () => no(new Error('中途停了')));
});
