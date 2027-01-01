/* 把准备好的数据换上来。全是改名，一瞬间的事；先写一张字条，中途断电，下次启动照着字条退回去 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// db.json：用 MariaDB 时，写着现在用哪个库
// 先挪 wal 再挪库：库已经挪走，就说明 wal 也处理过了
const PARTS = ['shop.db-wal', 'shop.db-shm', 'shop.db', 'db.json', 'uploads', 'files'], note = (dir) => path.join(dir, '.restore', 'swap.json');
export const READY = (dir) => path.join(dir, '.restore', 'new');
/** 恢复之前的那份数据，最多留一份 */
export const olds = (dir) => readdirSync(dir).filter((d) => /^before-\d+$/.test(d)).sort();
const move = (from, to) => { for (const p of PARTS) if (existsSync(path.join(from, p))) renameSync(path.join(from, p), path.join(to, p)); };

/** 数据库必须已经关掉。返回旧数据放在哪 */
export function swapIn(dir, from = READY(dir)) {
  const keep = 'before-' + Date.now(), old = path.join(dir, keep);
  mkdirSync(path.join(dir, '.restore'), { recursive: true }); mkdirSync(old);
  writeFileSync(note(dir), JSON.stringify({ keep, from: path.relative(dir, from) }));
  move(dir, old); move(from, dir);
  return keep;
}
/** 新数据能正常用了：撕掉字条，更早的旧数据删掉 */
export function settle(dir, keep) { rmSync(note(dir), { force: true }); rmSync(path.join(dir, '.restore'), { recursive: true, force: true }); for (const d of olds(dir)) if (d !== keep) rmSync(path.join(dir, d), { recursive: true, force: true }); }
/** 退回去。启动时也会先看一眼有没有没做完的 */
export function rollback(dir) {
  let n; try { n = JSON.parse(readFileSync(note(dir), 'utf8')); } catch { return false; }
  const old = path.join(dir, path.basename(n.keep));
  if (existsSync(old)) {
    if (['shop.db', 'db.json'].some((p) => existsSync(path.join(old, p)))) for (const p of PARTS.slice(0, 4)) rmSync(path.join(dir, p), { force: true }); // 现在的库是新数据的，不能留着配旧库
    for (const p of ['shop.db', 'db.json', 'shop.db-shm', 'shop.db-wal', 'uploads', 'files']) if (existsSync(path.join(old, p))) { rmSync(path.join(dir, p), { recursive: true, force: true }); renameSync(path.join(old, p), path.join(dir, p)); }
    rmSync(old, { recursive: true, force: true });
  }
  rmSync(path.join(dir, '.restore'), { recursive: true, force: true });
  return true;
}
