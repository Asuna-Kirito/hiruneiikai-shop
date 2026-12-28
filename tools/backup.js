// 在线热备份：npm run backup。服务运行中也可以执行，得到一致的数据库快照 + 上传图片。
// 图片用硬链接，不重复占空间；先清旧的再写新的，磁盘满了下次也能自己恢复。
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const data = path.resolve(root, process.env.DATA_DIR || './data');
const dir = path.join(root, 'backups'), tmp = path.join(dir, '.tmp');
mkdirSync(dir, { recursive: true });

// 加上这次共保留 14 份；至少留着最近一份成功的
const all = readdirSync(dir).filter((d) => /^\d{4}-\d\d-\d\dT/.test(d)).sort();
for (const d of all.slice(0, -13)) rmSync(path.join(dir, d), { recursive: true, force: true });
rmSync(tmp, { recursive: true, force: true });
mkdirSync(path.join(tmp, 'uploads'), { recursive: true });
try {
  const db = new DatabaseSync(path.join(data, 'shop.db'));
  db.exec('PRAGMA busy_timeout=10000');
  db.prepare('VACUUM INTO ?').run(path.join(tmp, 'shop.db'));
  db.close();
  const up = path.join(data, 'uploads');
  if (existsSync(up)) {
    for (const f of readdirSync(up)) {
      if (f.startsWith('.')) continue;
      const from = path.join(up, f), to = path.join(tmp, 'uploads', f);
      try { linkSync(from, to); } catch { copyFileSync(from, to); } // 不同磁盘不能硬链接
    }
  }
  const out = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-'));
  renameSync(tmp, out); // 全部成功才改成正式名字，中途失败不会留下假备份
  console.log('已备份到', out);
} catch (e) {
  rmSync(tmp, { recursive: true, force: true });
  console.error('备份失败', e.message);
  process.exit(1);
}
