// 把拉到自己电脑上的加密备份打开，拼成一个网站能导入的数据包。
//   node tools/open-backup.js <备份文件夹> <恢复码> [哪一份.bin]
// 得到 shop-data.tar.gz，在后台「备份」里点「导入」选它就行
import { createWriteStream, existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { DIRS } from '../src/backup/remote.js';
import { fromCode, openFile } from '../src/backup/seal.js';
import { pack } from '../src/backup/tar.js';

const [dir, code, name] = process.argv.slice(2); if (!dir || !code) { console.error('用法：node tools/open-backup.js <备份文件夹> <恢复码>'); process.exit(1); }
const key = fromCode(code); if (!key) { console.error('恢复码不对，检查有没有抄错'); process.exit(1); }
const last = name || readdirSync(path.join(dir, 'db')).filter((f) => f.endsWith('.bin')).sort().at(-1); if (!last) { console.error('文件夹里没有备份'); process.exit(1); }
const tmp = mkdtempSync(path.join(os.tmpdir(), 'open-')), out = path.join(dir, 'shop-data.tar.gz');
try {
  await openFile(path.join(dir, 'db', path.basename(last)), path.join(tmp, 'shop.db'), key, createGunzip()); const files = [['shop.db', path.join(tmp, 'shop.db')]];
  for (const [d, ok] of DIRS) { mkdirSync(path.join(tmp, d)); if (existsSync(path.join(dir, d))) for (const f of readdirSync(path.join(dir, d))) if (ok(f)) { await openFile(path.join(dir, d, f), path.join(tmp, d, f), key); files.push([`${d}/${f}`, path.join(tmp, d, f)]); } }
  await pipeline(Readable.from(pack(files, { app: 'hiruneiikai-shop', at: Date.now(), from: '异地备份' }), { objectMode: false }), createGzip({ level: 1 }), createWriteStream(out)); console.log(`好了：${out}\n${files.length - 1} 个图片和文件，备份时间 ${last.replace('.bin', '')}`);
} catch (e) { console.error('没打开：' + e.message); process.exitCode = 1; } finally { rmSync(tmp, { recursive: true, force: true }); }
