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
/* 被别的程序占住时：第一次等 5 秒，还占着就改成只等 0.1 秒，写的马上报错，看网页的人不受拖累；放开后自动恢复 */
const STRICT = !!process.env.NODE_TEST_CONTEXT; const LOCKED = /locked|busy/i, WAIT = 5000, QUICK = 100;
function wrap(raw) {
  let quick = false; const patience = (short) => { if (quick === short) return; quick = short; raw.exec(`PRAGMA busy_timeout=${short ? QUICK : WAIT}`); };
  const guard = (fn) => { try { const out = fn(); if (quick) patience(false); return out; } catch (e) { if (LOCKED.test(e.message)) patience(true); throw e; } };
  const cache = new Map();
  const prep = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      if (cache.size >= 300) cache.delete(cache.keys().next().value); // 带一长串编号的查询每次都不一样，封顶才不会越攒越多
      cache.set(sql, (s = raw.prepare(sql)));
      if (STRICT) { const l = s.columns().map((c) => c.name.toLowerCase()), two = l.find((n, i) => l.indexOf(n) !== i); if (two) throw new Error(`查询里有两列都叫 ${two}，MariaDB 不收：${sql}`); } // 只在跑测试时查
    }
    return s;
  };
  let depth = 0; const rolled = new Set();
  return {
    rolled,
    get: (sql, ...p) => prep(sql).get(...p),
    all: (sql, ...p) => prep(sql).all(...p),
    run: (sql, ...p) => (depth ? prep(sql).run(...p) : guard(() => prep(sql).run(...p))),
    /** BEGIN IMMEDIATE 一开始就拿写锁，事务内“先查后写”不会被别的进程插队。嵌套调用并入外层 */
    tx(fn) {
      if (depth) return fn();
      try { guard(() => raw.exec('BEGIN IMMEDIATE')); } catch (e) { if (!/within a transaction/.test(e.message)) throw e; raw.exec('ROLLBACK'); raw.exec('BEGIN IMMEDIATE'); } // 上一个事务没收干净：撤掉重来，不能让它一直卡着后面的
      depth = 1;
      try {
        const out = fn();
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        try { raw.exec('ROLLBACK'); } catch { /* 磁盘满这类错误，SQLite 自己已经撤销了 */ } for (const f of rolled) f();
        throw e;
      } finally { depth = 0; }
    },
    kind: 'sqlite',
    /** 删掉很多以后空出来多少（字节）、占总数的几成 */
    spare() { const n = (k) => Object.values(raw.prepare('PRAGMA ' + k).get())[0], free = n('freelist_count'); return { bytes: free * n('page_size'), part: free / Math.max(1, n('page_count')) }; },
    optimize: () => raw.exec('PRAGMA optimize; PRAGMA wal_checkpoint(PASSIVE);'),
    close: () => raw.close(),
  };
}
