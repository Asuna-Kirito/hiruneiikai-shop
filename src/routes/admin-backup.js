/* 备份、导出全部数据、导入全部数据。只有超级管理员能用 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, readdir, readFile, rm, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { bad, HttpError, readBody, readJson } from '../lib/http.js';
import { DIRS, work } from '../backup/job.js';
import { pack } from '../backup/tar.js';
import { olds, READY } from '../backup/swap.js';
import { due, nextAt, say, timeOf as when } from '../backup/plan.js';

const NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/, PIECE = 4 * 1024 * 1024;
export function adminBackupRoutes({ r, root, dataDir, backupDir, users, settings, audit, faults, onSwap, dbUrl, db, autoBackup }) {
  const box = path.join(dataDir, '.restore'), file = path.join(box, 'pack.tgz');
  const size = async (dir) => { let n = 0; for (const f of await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) if (f.isFile()) n += await stat(path.join(f.parentPath, f.name)).then((x) => x.size, () => 0); return n; };
  const one = (name) => { if (!NAME.test(name)) throw new HttpError(404, 'NOT_FOUND', '没有这份备份'); return path.join(backupDir, name); };
  let running = null, packing = false, got = { step: 'none' }, sizes = new Map();
  const swapping = () => { if (got.step === 'swap') throw new HttpError(409, 'BUSY', '正在换数据，等几秒'); };

  /** 备份另开一个进程做，出什么问题都不影响网站 */
  const backup = (auto) => (running ||= new Promise((ok, no) => execFile(process.execPath, [path.join(root, 'tools/backup.js'), ...(auto ? ['--auto'] : [])], { cwd: root, timeout: 30 * 60000, env: { ...process.env, DATA_DIR: dataDir, BACKUP_DIR: backupDir, DB_URL: dbUrl } }, (e, out, err) => (e ? no(new Error(String(err || e.message).trim().slice(0, 200))) : ok()))).finally(() => { running = null; }));

  const names = async () => (await readdir(backupDir).catch(() => [])).filter((x) => NAME.test(x)).sort().reverse(), whyOf = (d) => readFile(path.join(backupDir, d, 'why'), 'utf8').then((x) => (['update', 'auto', 'hand'].includes(x.trim()) ? x.trim() : ''), () => '');
  /** 到点了才备。时间一到自己来，定时整理时再看一眼兜底 */
  let clock = null, ended = false;
  async function auto() { try { if (!ended && due(settings.getBackup(), await Promise.all((await names()).map(async (d) => ({ at: when(d), why: await whyOf(d) }))))) await backup(true); } catch (e) { faults.add('自动备份失败', e.message); } }
  function arm() { clearTimeout(clock); if (ended || !autoBackup) return; let t = 0; try { t = nextAt(settings.getBackup()); } catch { t = Date.now() + 6e4; } if (t) { clock = setTimeout(() => auto().finally(arm), Math.min(t - Date.now() + 1000, 6 * 36e5)); clock.unref(); } } // 最多睡六小时就重新算：服务器校过时间也不会错过
  arm();

  r.add('GET', '/api/admin/backup', async () => {
    const list = [];
    for (const d of await names()) { if (!sizes.has(d)) sizes.set(d, await size(path.join(backupDir, d))); list.push({ name: d, at: when(d), size: sizes.get(d), why: await whyOf(d) }); }
    for (const k of sizes.keys()) if (!list.some((x) => x.name === k)) sizes.delete(k);
    const disk = await statfs(dataDir).catch(() => null), { from, ...set } = settings.getBackup(), before = olds(dataDir).at(-1);
    return { list, ...set, next: nextAt({ ...set, from }), running: !!running, data: await size(path.join(dataDir, 'uploads')) + (db.size ? db.size() : await stat(path.join(dataDir, 'shop.db')).then((x) => x.size, () => 0)), free: disk ? disk.bavail * disk.bsize : 0, restore: got, undo: before ? Number(before.slice(7)) : 0 };
  }, 'super');
  r.add('PUT', '/api/admin/backup', async ({ req }) => { const b = settings.saveBackup(await readJson(req)); arm(); audit(req, '修改自动备份', b.every ? `${say(b)}，留 ${b.keep} 份` : '关闭'); return b; }, 'super');
  r.add('POST', '/api/admin/backup', async ({ req }) => { try { await backup(false); } catch (e) { faults.add('备份失败', e.message); throw new HttpError(500, 'BACKUP_FAILED', '备份没成功：' + e.message); } audit(req, '立即备份'); return { ok: true }; }, 'super');
  r.add('DELETE', '/api/admin/backup/:name', async ({ req, params }) => { await rm(one(params.name), { recursive: true, force: true }); audit(req, '删除备份', params.name.slice(0, 10)); return { ok: true }; }, 'super');

  /** 导出：点了才打包，一边打一边下载，服务器上不留包。name 是某一份备份，不写就是现在的数据 */
  r.add('GET', '/api/admin/export', async ({ req, res, query }) => {
    if (packing) throw new HttpError(409, 'BUSY', '正在导出，等这次下完');
    const name = query.get('name'), from = name ? one(name) : dataDir, tmp = path.join(dataDir, `.export-${randomBytes(4).toString('hex')}.db`);
    if (name && !(await stat(path.join(from, 'shop.db')).catch(() => null))) throw new HttpError(404, 'NOT_FOUND', '没有这份备份');
    packing = true;
    try {
      const { version, ...n } = await work('snapshot', { file: path.join(from, 'shop.db'), out: tmp, url: name ? '' : dbUrl }), at = name ? when(name) : Date.now();
      const files = [['shop.db', tmp]]; for (const [d, ok] of DIRS) for (const f of await readdir(path.join(from, d)).catch(() => [])) if (ok(f)) files.push([`${d}/${f}`, path.join(from, d, f)]);
      audit(req, '导出全部数据', `${n.orders} 笔订单、${n.products} 个商品`);
      const day = new Date(at + 288e5).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'Content-Disposition': `attachment; filename="shop-data-${day}.tar.gz"` });
      await pipeline(Readable.from(pack(files, { app: 'hiruneiikai-shop', at, version, count: n, from: String(req.headers.host || '') }), { objectMode: false }), createGzip({ level: 1 }), res);
    } catch (e) { if (res.headersSent) { if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') faults.add('导出中断', e.message); res.destroy(); return; } throw e; } finally { packing = false; await rm(tmp, { force: true }); await rm(tmp + '-journal', { force: true }); }
  }, 'super');

  /* ---------- 导入：一块一块传，断了接着传；传完在后台核对；确认后才换 ---------- */
  r.add('POST', '/api/admin/restore', async ({ req }) => {
    swapping(); if (got.step === 'check') throw new HttpError(409, 'BUSY', '正在核对，等一下');
    const b = await readJson(req), id = String(b.id || '').slice(0, 200), total = Number(b.size);
    if (!id || !Number.isSafeInteger(total) || total < 100) throw bad('选一个数据包');
    const have = got.step === 'upload' && got.id === id && got.total === total ? await stat(file).then((x) => x.size, () => 0) : 0;
    if (!have) {
      await rm(box, { recursive: true, force: true }); await mkdir(box, { recursive: true });
      const disk = await statfs(dataDir); if (disk.bavail * disk.bsize < total * 2.2 + 300e6) throw new HttpError(507, 'NO_SPACE', `磁盘空间不够，要空出 ${Math.ceil((total * 2.2 + 300e6) / 1e9)} GB`);
    }
    got = { step: 'upload', id, total, have };
    return { have, piece: PIECE };
  }, 'super');
  r.add('PUT', '/api/admin/restore', async ({ req, query }) => {
    const now = got; if (now.step !== 'upload') throw new HttpError(409, 'NOT_STARTED', '重新选一次文件');
    const c = await readBody(req, PIECE), at = Number(query.get('at')), have = await stat(file).then((x) => x.size, () => 0);
    if (got !== now || now.lock) throw new HttpError(409, 'BUSY', '正在存上一块');
    if (at !== have || have + c.length > now.total) return { have }; // 重发的、错位的：告诉对方该从哪接着传
    now.lock = true;
    try { await appendFile(file, c); now.have = have + c.length; } finally { now.lock = false; }
    if (now.have === now.total) { got = { step: 'check' }; prepare(req, 'check', { pack: file, dir: READY(dataDir) }); }
    return { have: now.have };
  }, 'super');
  function prepare(req, job, arg) {
    const mine = got; work(job, arg).then(async (info) => { await rm(file, { force: true }); if (got === mine) got = { step: 'ready', info }; }, async (e) => { if (!e.told) console.error('核对数据包', e); await rm(box, { recursive: true, force: true }).catch(() => {}); if (got === mine) got = { step: 'error', error: e.told ? e.message : '核对时出错：' + e.message }; }); // 先收拾干净再说结果，免得把紧接着重传的文件删掉
  }
  r.add('POST', '/api/admin/restore/from', async ({ req }) => {
    swapping(); if (got.step === 'check') throw new HttpError(409, 'BUSY', '正在核对，等一下');
    const from = one(String((await readJson(req)).name || '')); if (!(await stat(path.join(from, 'shop.db')).catch(() => null))) throw new HttpError(404, 'NOT_FOUND', '没有这份备份');
    await rm(box, { recursive: true, force: true }); got = { step: 'check' }; prepare(req, 'stage', { from, dir: READY(dataDir) }); return { ok: true };
  }, 'super');
  r.add('GET', '/api/admin/restore', () => ({ restore: got }), 'super');
  r.add('DELETE', '/api/admin/restore', async () => { swapping(); got = { step: 'none' }; await rm(box, { recursive: true, force: true }); return { ok: true }; }, 'super');
  /** 换上去。现在的数据会整个被替换，所以要再输一次密码 */
  r.add('POST', '/api/admin/restore/apply', async ({ req }) => {
    const b = await readJson(req); swapping();
    if (b.undo !== true && got.step !== 'ready') throw new HttpError(409, 'NOT_READY', '还没准备好');
    const old = olds(dataDir).at(-1); if (b.undo === true && !old) throw new HttpError(404, 'NOT_FOUND', '没有可以换回的数据');
    if (!onSwap) throw new HttpError(501, 'NOT_SUPPORTED', '这样启动的网站不能换数据');
    await users.confirm(req.user, b.password); swapping();
    audit(req, b.undo === true ? '换回导入前的数据' : '导入数据');
    got = { step: 'swap' }; onSwap(b.undo === true ? path.join(dataDir, old) : undefined);
    return { ok: true };
  }, 'super');

  /** 从异地那份恢复：下载、解密、核对，后面的步骤和导入一样 */
  function fromFar(req, r2, key) {
    swapping(); if (got.step === 'check') throw new HttpError(409, 'BUSY', '正在核对，等一下'); got = { step: 'check' };
    rm(box, { recursive: true, force: true }).then(() => mkdir(box, { recursive: true })).then(() => prepare(req, 'remotePull', { dir: dataDir, r2, key, out: READY(dataDir) }));
  }
  return { auto, fromFar, stop() { ended = true; clearTimeout(clock); } };
}
