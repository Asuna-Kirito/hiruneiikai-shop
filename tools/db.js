// 换数据库。平时用不到：deploy.sh 换装法、清空时会自己调用。先停掉网站再运行
//   node tools/db.js to-sqlite    MariaDB 里的数据搬成 data/shop.db
//   从 SQLite 换到 MariaDB 不用命令：设好 DB_URL 再启动，网站发现 data/shop.db 会自己搬进去
import { existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dbUrl } from '../src/db/url.js';
import { connect, dump, pointer } from '../src/db/transfer.js';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const dir = path.resolve(root, process.env.DATA_DIR || './data'), db = pointer(dir), file = path.join(dir, 'shop.db'), url = dbUrl();
if (process.argv[2] !== 'to-sqlite') { console.error('用法：node tools/db.js to-sqlite'); process.exit(1); }
if (!db) { console.log('没有在用 MariaDB，不用搬'); process.exit(0); }
if (!url) { console.error('缺少 DB_URL'); process.exit(1); }
const c = await connect(url, db);
try { await dump(c, file + '.tmp'); } catch (e) { rmSync(file + '.tmp', { force: true }); console.error('没搬成，原来的数据没动：' + e.message); process.exit(1); } finally { await c.end(); }
const d = new DatabaseSync(file + '.tmp'), ok = d.prepare('PRAGMA quick_check').get().quick_check, n = d.prepare('SELECT COUNT(*) n FROM orders').get().n; d.close();
if (ok !== 'ok') { console.error('搬出来的没通过检查，原来的数据没动'); process.exit(1); }
for (const x of ['-wal', '-shm']) rmSync(file + x, { force: true });
renameSync(file + '.tmp', file); renameSync(path.join(dir, 'db.json'), path.join(dir, 'db.json.moved'));
console.log(`已搬成 ${file}，${n} 笔订单`);
