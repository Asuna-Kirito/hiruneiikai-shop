// 在线热备份：npm run backup。服务运行中也可以执行，得到一致的数据库快照 + 上传图片。
// 图片用硬链接，不重复占空间。隔几天一次、留几份，在后台「备份」里设。
//   node tools/backup.js          马上备份
//   node tools/backup.js --auto   到日子了才备份（定时任务用）
//   node tools/backup.js --before-update   更新前存的。只留最近两份，不占上面那些的份数，更新得勤也不会把老的挤掉
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbUrl } from '../src/db/url.js';
import { openReader } from '../src/db/index.js';
import { connect, dump, pointer } from '../src/db/transfer.js';
import { DEFAULT_BACKUP, due, timeOf } from '../src/backup/plan.js';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const data = path.resolve(root, process.env.DATA_DIR || './data'), dir = path.resolve(root, process.env.BACKUP_DIR || './backups');
const why = process.argv.includes('--before-update') ? 'update' : process.argv.includes('--auto') ? 'auto' : 'hand', UPDATES = 2;
const tmp = path.join(dir, '.tmp-' + process.pid);
try {
  mkdirSync(dir, { recursive: true });
  const all = () => readdirSync(dir).filter((d) => /^\d{4}-\d\d-\d\dT/.test(d)).sort();
  const whyOf = (d) => { try { return readFileSync(path.join(dir, d, 'why'), 'utf8').trim(); } catch { return ''; } }, same = (d) => (whyOf(d) === 'update') === (why === 'update');
  for (const d of readdirSync(dir)) if (d.startsWith('.tmp') && Date.now() - statSync(path.join(dir, d)).mtimeMs > 36e5) rmSync(path.join(dir, d), { recursive: true, force: true }); // 上次断在半路的
  const url = dbUrl(), file = path.join(data, 'shop.db'), db = openReader(file, url);
  let set = {}; try { set = JSON.parse(db.get("SELECT data FROM config WHERE k='backup'")?.data || '{}'); } catch { /* 很老的库没有这张表 */ }
  db.close();
  const plan = { ...DEFAULT_BACKUP, ...set }, { keep } = plan;
  if (process.argv.includes('--auto') && !due(plan, all().map((d) => ({ at: timeOf(d), why: whyOf(d) })))) { console.log('还没到时间'); process.exit(0); }
  for (const d of ['uploads', 'files']) mkdirSync(path.join(tmp, d), { recursive: true });
  if (url) { const c = await connect(url, pointer(data)); try { await dump(c, path.join(tmp, 'shop.db')); } finally { await c.end(); } } // MariaDB 也存成 SQLite 文件：一份就是一个文件，哪种装法都能恢复
  else { const d = new DatabaseSync(file); d.exec('PRAGMA busy_timeout=10000'); d.prepare('VACUUM INTO ?').run(path.join(tmp, 'shop.db')); d.close(); }
  const copy = new DatabaseSync(path.join(tmp, 'shop.db'), { readOnly: true }), sound = copy.prepare('PRAGMA quick_check').get().quick_check; copy.close();
  if (sound !== 'ok') throw new Error('存出来的这份没通过检查，旧的都留着：' + sound);
  for (const d of ['uploads', 'files']) { // files 是合同、截图这些不公开的
    const up = path.join(data, d); if (!existsSync(up)) continue;
    for (const f of readdirSync(up)) {
      if (f.startsWith('.')) continue;
      const from = path.join(up, f), to = path.join(tmp, d, f);
      try { linkSync(from, to); } catch { try { copyFileSync(from, to); } catch (e) { if (e.code !== 'ENOENT') throw e; } } // 不同磁盘不能硬链接；刚好被删掉的图跳过
    }
  }
  writeFileSync(path.join(tmp, 'why'), why + '\n');
  const out = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-'));
  renameSync(tmp, out); // 全部成功才改成正式名字，中途失败不会留下假备份
  for (const d of all().filter(same).slice(0, -(why === 'update' ? UPDATES : Math.max(1, keep)))) rmSync(path.join(dir, d), { recursive: true, force: true }); // 新的存好了才删旧的
  console.log('已备份到', out);
} catch (e) {
  rmSync(tmp, { recursive: true, force: true });
  console.error('备份失败', e.message);
  process.exit(1);
}
