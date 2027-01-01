/* 异地备份：把加密过的快照和图片传到 R2。都在单独的线程里做（job.js 调），不挡着顾客下单。
   桶里三样：db/时间.bin 数据库快照，uploads/ 图片，files/ 不公开的文件（合同、截图）。后两样按内容起名，传过一次就不再传 */
import { existsSync, linkSync, copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { createGunzip, createGzip } from 'node:zlib';
import { createS3 } from '../lib/s3.js';
import { fromCode, openFile, sealFile } from './seal.js';

const IMG = /^[a-f0-9]{32}\.(?:jpg|png|webp|gif)(?:\.(?:thumb|xs|mid))?$/, FILE = /^[a-f0-9]{32}\.[a-z0-9]{2,5}$/;
export const isUpload = (f) => IMG.test(f), isFile = (f) => FILE.test(f);
/** 存在数据目录里的两个文件夹，和各自认得的文件名 */
export const DIRS = [['uploads', isUpload], ['files', isFile]];
const DAY = 864e5, NAME = /^db\/(\d{8}T\d{6}Z)\.bin$/, RATE = 300e3; // 每秒最多传 300 KB：服务器带宽约 10M，留给顾客
const stampOf = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, ''), timeOf = (s) => Date.parse(s.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'));
const keyOf = (code) => { const k = fromCode(code); if (!k) throw new Error('恢复码不对'); return k; };
export const listOf = async (s3) => (await s3.list('db/')).filter((x) => NAME.test(x.key)).map((x) => ({ key: x.key, size: x.size, at: timeOf(NAME.exec(x.key)[1]) })).sort((a, b) => b.at - a.at);

/** 先试一个小文件：能写、能读回来、能列出来，才算通 */
export async function probe({ r2 }) {
  const s3 = createS3({ ...r2, timeout: 15000 }), key = `test/${randomBytes(6).toString('hex')}.txt`, say = randomBytes(8).toString('hex');
  await s3.text(key, say); if (await s3.read(key) !== say) throw new Error('传上去的文件读回来不一样'); await s3.list('test/'); try { await s3.del(key); } catch { /* 开了保留锁的桶删不掉，不要紧 */ } return { ok: true };
}
/** 传一份。snap 是刚做好的数据库快照。大文件多久没传完都不影响网站 */
export async function push({ dir, r2, snap, pictures = true, rate = RATE }) {
  const s3 = createS3({ ...r2, rate, timeout: 120000 }), key = keyOf(r2.code), tmp = `${snap}.seal`, at = Date.now(), name = `db/${stampOf(at)}.bin`;
  let sent = 0;
  try {
    await sealFile(snap, tmp, key, createGzip({ level: 6 })); const size = statSync(tmp).size; await s3.put(name, tmp);
    if (pictures) {
      const note = path.join(dir, '.r2-sent.json'), who = r2.endpoint + '/' + r2.bucket; let had; try { const j = JSON.parse(readFileSync(note, 'utf8')); if (j.who === who) had = new Set(j.list); } catch { /* 没有记录 */ }
      had ??= new Set((await Promise.all(DIRS.map(([d]) => s3.list(d + '/')))).flat().map((x) => x.key)); // 换了桶、记录丢了：问一遍桶里已经有什么
      const save = () => { writeFileSync(note + '.tmp', JSON.stringify({ who, list: [...had] })); renameSync(note + '.tmp', note); };
      for (const [d, ok] of DIRS) for (const f of existsSync(path.join(dir, d)) ? readdirSync(path.join(dir, d)) : []) {
        const k = `${d}/${f}`; if (!ok(f) || had.has(k)) continue;
        try { await sealFile(path.join(dir, d, f), tmp, key); } catch (e) { if (e.code === 'ENOENT') continue; throw e; } // 刚好被删掉了
        await s3.put(k, tmp); had.add(k); if (++sent % 50 === 0) save();
      }
      save();
    }
    // 旧的慢慢删：两天内的全留，更早的一天留最后一份，过了保留天数的不要
    const all = await listOf(s3), seen = new Set();
    for (const x of all) { const d = Math.floor((x.at + 288e5) / DAY), old = at - x.at; if (old < 2 * DAY || (old < r2.keep * DAY && !seen.has(d)) || x === all[0]) { seen.add(d); continue; } try { await s3.del(x.key); } catch { break; /* 保留锁锁着的删不掉，到期再删 */ } }
    return { at, size, sent };
  } finally { rmSync(tmp, { force: true }); }
}
/** 取一份回来，解开，摆成和本机备份一样的文件夹 */
export async function pull({ dir, r2, key: name, out, pictures = true }) {
  if (!NAME.test(name)) throw new Error('没有这份备份'); const s3 = createS3({ ...r2, timeout: 120000 }), key = keyOf(r2.code), tmp = path.join(out, 'down.bin');
  rmSync(out, { recursive: true, force: true }); for (const [d] of DIRS) mkdirSync(path.join(out, d), { recursive: true });
  await s3.get(name, tmp); await openFile(tmp, path.join(out, 'shop.db'), key, createGunzip());
  if (pictures) for (const [d, ok] of DIRS) for (const { key: k } of await s3.list(d + '/')) {
    const f = k.slice(d.length + 1); if (!ok(f)) continue; const to = path.join(out, d, f), here = path.join(dir, d, f);
    if (existsSync(here)) { try { linkSync(here, to); } catch { copyFileSync(here, to); } continue; } // 本机就有的不用再下
    await s3.get(k, tmp); await openFile(tmp, to, key);
  }
  rmSync(tmp, { force: true }); return { out };
}
