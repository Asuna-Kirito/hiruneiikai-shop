/* SQLite 驱动 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { migrate } from './migrate.js';

export const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/** 只读连接，给报表线程用。WAL 模式下读写互不阻塞 */
export function openSqliteReader(file) {
  const raw = new DatabaseSync(file, { readOnly: true });
  raw.exec('PRAGMA busy_timeout=5000; PRAGMA cache_size=-32000; PRAGMA temp_store=MEMORY;');
  return wrap(raw);
}

export function openSqlite(file) {
  const raw = new DatabaseSync(file);
  // synchronous=FULL：断电也不丢已提交订单，摊位的写入量完全扛得住
  try {
    raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA cache_size=-16000; PRAGMA temp_store=MEMORY; PRAGMA journal_size_limit=33554432;');
    migrate(raw, SCHEMA, file);
  } catch (e) { raw.close(); throw e; } // 打不开就把文件放开，别人才能把它换掉
  return wrap(raw);
}
function wrap(raw) {
  const cache = new Map();
  const prep = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      if (cache.size >= 300) cache.delete(cache.keys().next().value); // 带一长串编号的查询每次都不一样，封顶才不会越攒越多
      cache.set(sql, (s = raw.prepare(sql)));
    }
    return s;
  };
  let depth = 0;
  return {
    get: (sql, ...p) => prep(sql).get(...p),
    all: (sql, ...p) => prep(sql).all(...p),
    run: (sql, ...p) => prep(sql).run(...p),
    /** BEGIN IMMEDIATE 一开始就拿写锁，事务内“先查后写”不会被别的进程插队。嵌套调用并入外层 */
    tx(fn) {
      if (depth) return fn();
      raw.exec('BEGIN IMMEDIATE');
      depth = 1;
      try {
        const out = fn();
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally { depth = 0; }
    },
    kind: 'sqlite',
    optimize: () => raw.exec('PRAGMA optimize; PRAGMA wal_checkpoint(PASSIVE);'),
    close: () => raw.close(),
  };
}
