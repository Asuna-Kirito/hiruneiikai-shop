import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../db/schema.sqlite.sql', import.meta.url), 'utf8');

/** 只读连接，给报表线程用。WAL 模式下读写互不阻塞 */
export function openReader(file) {
  const raw = new DatabaseSync(file, { readOnly: true });
  raw.exec('PRAGMA busy_timeout=5000; PRAGMA cache_size=-32000; PRAGMA temp_store=MEMORY;');
  return wrap(raw);
}

export function openDb(file) {
  const raw = new DatabaseSync(file);
  // synchronous=FULL：断电也不丢已提交订单，摊位的写入量完全扛得住
  raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA cache_size=-16000; PRAGMA temp_store=MEMORY; PRAGMA journal_size_limit=33554432;');
  // 旧库升级：先补列，再建表和索引（索引会引用新列）
  const exists = (t) => raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const add = (t, col, def) => {
    if (exists(t) && !raw.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === col)) raw.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`);
  };
  add('products', 'category', "TEXT NOT NULL DEFAULT ''");
  add('products', 'buy_limit', 'INTEGER NOT NULL DEFAULT 0');
  add('orders', 'ip_tag', "TEXT NOT NULL DEFAULT ''");
  add('products', 'listed', 'INTEGER NOT NULL DEFAULT 1');
  add('orders', 'pending_since', 'INTEGER NOT NULL DEFAULT 0');
  add('order_items', 'held', 'INTEGER NOT NULL DEFAULT 1');
  add('orders', 'cancel_by', "TEXT NOT NULL DEFAULT ''");
  raw.exec(schema);
  for (const old of ['ix_orders_status', 'ix_orders_created', 'ix_items_order']) raw.exec(`DROP INDEX IF EXISTS ${old}`);
  return wrap(raw);
}

function wrap(raw) {
  const cache = new Map();
  const prep = (sql) => {
    let s = cache.get(sql);
    if (!s) cache.set(sql, (s = raw.prepare(sql)));
    return s;
  };
  return {
    get: (sql, ...p) => prep(sql).get(...p),
    all: (sql, ...p) => prep(sql).all(...p),
    run: (sql, ...p) => prep(sql).run(...p),
    /** BEGIN IMMEDIATE 一开始就拿写锁，事务内“先查后写”不会被别的进程插队 */
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const out = fn();
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
    optimize: () => raw.exec('PRAGMA optimize; PRAGMA wal_checkpoint(PASSIVE);'),
    close: () => raw.close(),
  };
}
