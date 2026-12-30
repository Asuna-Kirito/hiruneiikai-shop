// 数据库坏了、网站起不来时用。能读的一条条捞出来，读不到的用最近的备份补，拼成一个新的；坏的那份原样留着
//   先停掉网站，再运行：node tools/rescue.js         只看能捞出多少，不改任何东西：node tools/rescue.js --look
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { TABLES } from '../src/db/transfer.js';
import { openSqlite } from '../src/db/sqlite.js';

const quote = (l) => l.map((x) => `"${x}"`).join(',');
const cols = (d, t) => { try { return d.prepare(`PRAGMA table_info(${t})`).all().map((x) => x.name); } catch { return []; } };
/** 一张表里能读到的都交给 put。读到坏的地方就跳过去接着读。返回读得完不完整 */
function read(d, t, put) {
  const c = cols(d, t); if (!c.length) return false;
  if (!c.includes('id') || t === 'posts') { try { for (const r of d.prepare(`SELECT * FROM ${t}`).iterate()) put(r); return true; } catch { return false; } }
  let last = 0, whole = true, top = 0; try { top = d.prepare(`SELECT seq FROM sqlite_sequence WHERE name=?`).get(t)?.seq || 0; } catch { /* 记最大编号的那张表也坏了 */ }
  if (!top) try { top = d.prepare(`SELECT MAX(id) n FROM ${t}`).get().n || 0; } catch { top = 1e6; whole = false; }
  const some = d.prepare(`SELECT * FROM ${t} WHERE id>? AND id<=? ORDER BY id`);
  for (let step = 512; last < top;) { const to = Math.min(top, last + step); try { const l = some.all(last, to); for (const r of l) put(r); last = to; step = 512; } catch { whole = false; if (step > 1) step = Math.ceil(step / 8); else last = to; } } // 一段读不出来就越切越小，只丢真正坏掉的那几条
  return whole;
}
export function rescue(file, backup, out) {
  rmSync(out, { force: true }); openSqlite(out).close(); const n = new DatabaseSync(out), report = []; n.exec('PRAGMA foreign_keys=OFF; PRAGMA journal_mode=DELETE; PRAGMA synchronous=OFF; DELETE FROM meta;');
  const pour = (t, from) => { const own = new Set(cols(n, t)), put = new Map(); let done = 0; return { get n() { return done; }, put(r) { const k = Object.keys(r).filter((x) => own.has(x)), key = k.join(); if (!put.has(key)) put.set(key, n.prepare(`INSERT OR IGNORE INTO ${t}(${quote(k)}) VALUES(${k.map(() => '?').join(',')})`)); try { done += Number(put.get(key).run(...k.map((x) => r[x])).changes); } catch { /* 这一条本身就不对 */ } }, from }; };
  let bad = null, old = null; try { bad = new DatabaseSync(file, { readOnly: true }); } catch { /* 整个打不开 */ } if (backup) old = new DatabaseSync(backup, { readOnly: true });
  n.exec('BEGIN');
  for (const t of TABLES) { const a = pour(t); let whole = false; try { whole = !!bad && read(bad, t, a.put); } catch { /* 当作没读全 */ } const b = pour(t); if (!whole && old) read(old, t, b.put); report.push({ table: t, saved: a.n, filled: b.n, whole }); }
  n.exec("DELETE FROM order_items WHERE order_id NOT IN (SELECT id FROM orders); DELETE FROM event_skus WHERE event_id NOT IN (SELECT id FROM events) OR sku_id NOT IN (SELECT id FROM skus); DELETE FROM user_events WHERE user_id NOT IN (SELECT id FROM users) OR event_id NOT IN (SELECT id FROM events); DELETE FROM sessions WHERE user_id NOT IN (SELECT id FROM users); DELETE FROM meta WHERE k IN ('checked','check','alive'); COMMIT;");
  const ok = n.prepare('PRAGMA integrity_check').get().integrity_check; n.close(); try { bad?.close(); } catch { /* 坏的关不掉就算了 */ } old?.close();
  if (ok !== 'ok') throw new Error('拼出来的没通过检查：' + ok);
  return report;
}
/** 最近的一份备份 */
export function latest(dir) { try { return readdirSync(dir).map((d) => path.join(dir, d, 'shop.db')).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] || ''; } catch { return ''; } }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url)), env = process.env.ENV_FILE || path.join(root, '.env'); if (existsSync(env)) process.loadEnvFile(env);
  const dir = path.resolve(root, process.env.DATA_DIR || './data'), file = path.join(dir, 'shop.db'), look = process.argv.includes('--look'), port = process.env.PORT || 3000;
  if (existsSync(path.join(dir, 'db.json'))) { console.error('用的是 MariaDB，它断电后会自己修。还是坏了的话，在后台「备份」里恢复，或者按 docs/DEPLOY.md 导回备份'); process.exit(1); }
  if (!existsSync(file)) { console.error('没找到 ' + file); process.exit(1); }
  if (!look && await fetch(`http://127.0.0.1:${port}/healthz`).then(() => true, () => false)) { console.error('网站还开着，先停掉：sudo systemctl stop shop'); process.exit(1); }
  const backup = latest(path.join(root, 'backups')), out = file + '.rescue';
  let l; try { l = rescue(file, backup, out); } catch (e) { rmSync(out, { force: true }); console.error('没拼成，原来的文件没动：' + e.message + '\n改用备份恢复，做法见 README「备份」'); process.exit(1); }
  const N = { orders: '订单', products: '商品', events: '展会', posts: '公告', users: '账号', media: '图片记录', audit: '操作记录' };
  console.log(backup ? `用来补的备份：${path.basename(path.dirname(backup))}` : '没有备份可以用来补'); for (const x of l) if (N[x.table] || !x.whole) console.log(`${(N[x.table] || x.table).padEnd(8, '　')} 捞出 ${x.saved}${x.filled ? `，从备份补 ${x.filled}` : ''}${x.whole ? '' : '　有读不出来的'}`);
  if (look) { rmSync(out, { force: true }); console.log('只是看看，什么都没改'); process.exit(0); }
  const keep = path.join(dir, 'broken-' + Date.now()); mkdirSync(keep); for (const x of ['', '-wal', '-shm']) if (existsSync(file + x)) renameSync(file + x, path.join(keep, 'shop.db' + x)); renameSync(out, file);
  console.log(`\n好了。坏的那份留在 ${keep}\n现在启动：sudo systemctl start shop`);
}
