/* 把代码里的 SQL（按 SQLite 写的）换成 MariaDB 的说法。只有下面这几样不同，其余两边通用 */
const memo = new Map();
const RULES = [
  [/\bINSERT OR IGNORE INTO\b/gi, 'INSERT IGNORE INTO'], [/\bINSERT OR REPLACE INTO\b/gi, 'REPLACE INTO'],
  [/^(\s*)INSERT INTO([\s\S]+?)\s*ON CONFLICT\s*(?:\([^)]*\))?\s*DO NOTHING/i, '$1INSERT IGNORE INTO$2'],
  [/\bON CONFLICT\s*(?:\([^)]*\))?\s*DO UPDATE SET\s+([\s\S]+)$/i, (_, set) => 'ON DUPLICATE KEY UPDATE ' + set.replace(/\bexcluded\.(\w+)/gi, 'VALUES($1)')],
  [/\blast_insert_rowid\(\)/gi, 'LAST_INSERT_ID()'],
  [/\bINDEXED BY (\w+)/gi, 'FORCE INDEX ($1)'],
  [/(\bat|\))\/(\d+)/g, '$1 DIV $2'], // 整数除法
  [/\bMAX\((0|listed),/gi, 'GREATEST($1,'], // 两个数取大的
  [/\bsubstr\(o\.order_no, 8\)/gi, 'o.tail'],
  [/([\w.]+) LIKE \?( ESCAPE '\\')?/gi, '$1 COLLATE utf8mb4_general_nopad_ci LIKE ?$2'], // SQLite 的 LIKE 不分大小写
  // 改一张表的同时又从它里面挑几行：MariaDB 要多套一层
  [/\((SELECT id FROM (\w+) (?:[^()]|\([^()]*\))*?LIMIT (?:\?|\d+)(?: OFFSET (?:\?|\d+))?)\)/gi, (m, q, _t, at, all) => (/^\s*(UPDATE|DELETE)/i.test(all) ? `(SELECT id FROM (${q}) picked)` : m)],
];
export function toMaria(sql) {
  let s = memo.get(sql);
  if (s === undefined) { s = sql; for (const [a, b] of RULES) s = s.replace(a, b); if (memo.size > 600) memo.delete(memo.keys().next().value); memo.set(sql, s); }
  return s;
}
/** LIMIT、OFFSET 后面的数直接写进语句（一定是整数），别的一律走参数 */
export function inline(sql, args) {
  if (!/\b(LIMIT|OFFSET) \?/i.test(sql)) return [sql, args];
  const rest = []; let i = 0;
  const out = sql.replace(/(\b(?:LIMIT|OFFSET) )?\?/gi, (m, word) => { const v = args[i++]; if (!word) { rest.push(v); return '?'; } return word + Math.max(0, Math.trunc(Number(v)) || 0); });
  return [out, rest];
}
