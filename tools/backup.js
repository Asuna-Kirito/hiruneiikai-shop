// 在线热备份：npm run backup。服务运行中也可以执行，得到一致的数据库快照 + 上传图片。
// 图片用硬链接，不重复占空间。隔几天一次、留几份，在后台「备份」里设。
//   node tools/backup.js          马上备份
//   node tools/backup.js --auto   到日子了才备份（定时任务用）
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const data = path.resolve(root, process.env.DATA_DIR || './data'), dir = path.resolve(root, process.env.BACKUP_DIR || './backups');
const tmp = path.join(dir, '.tmp-' + process.pid);
try {
  mkdirSync(dir, { recursive: true });
  const all = () => readdirSync(dir).filter((d) => /^\d{4}-\d\d-\d\dT/.test(d)).sort();
  for (const d of readdirSync(dir)) if (d.startsWith('.tmp') && Date.now() - statSync(path.join(dir, d)).mtimeMs > 36e5) rmSync(path.join(dir, d), { recursive: true, force: true }); // 上次断在半路的
  const db = new DatabaseSync(path.join(data, 'shop.db'));
  db.exec('PRAGMA busy_timeout=10000');
  let set = {}; try { set = JSON.parse(db.prepare("SELECT data FROM config WHERE k='backup'").get()?.data || '{}'); } catch { /* 很老的库没有这张表 */ }
  const { every = 7, keep = 2 } = set, last = all().at(-1), at = last ? Date.parse(last.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z/, 'T$1:$2:$3.$4Z')) : 0;
  if (process.argv.includes('--auto') && (!every || Date.now() - at < every * 864e5 - 2 * 36e5)) { db.close(); console.log('还没到时间'); process.exit(0); }
  mkdirSync(path.join(tmp, 'uploads'), { recursive: true });
  db.prepare('VACUUM INTO ?').run(path.join(tmp, 'shop.db'));
  db.close();
  const up = path.join(data, 'uploads');
  if (existsSync(up)) {
    for (const f of readdirSync(up)) {
      if (f.startsWith('.')) continue;
      const from = path.join(up, f), to = path.join(tmp, 'uploads', f);
      try { linkSync(from, to); } catch { try { copyFileSync(from, to); } catch (e) { if (e.code !== 'ENOENT') throw e; } } // 不同磁盘不能硬链接；刚好被删掉的图跳过
    }
  }
  const out = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-'));
  renameSync(tmp, out); // 全部成功才改成正式名字，中途失败不会留下假备份
  for (const d of all().slice(0, -Math.max(1, keep))) rmSync(path.join(dir, d), { recursive: true, force: true }); // 新的存好了才删旧的
  console.log('已备份到', out);
} catch (e) {
  rmSync(tmp, { recursive: true, force: true });
  console.error('备份失败', e.message);
  process.exit(1);
}
