/* 异常记录：程序报错、数据库写不进、邮件发不出、有人猜密码、顾客页面报错。一样的一天内合成一条记次数；三个月后自动删 */
const DAY = 864e5, MAX = 2000;
export function createFaults(db) {
  const wait = new Map(); // 数据库正好写不进时先记在内存里，好了再补
  let n = 0, since = 0;
  function put(kind, detail, times, at) {
    const last = db.get('SELECT id FROM faults WHERE kind=? AND detail=? AND at>? ORDER BY id DESC LIMIT 1', kind, detail, at - DAY);
    if (last) db.run('UPDATE faults SET at=?, times=times+? WHERE id=?', at, times, last.id); else db.run('INSERT INTO faults(at,kind,detail,times) VALUES(?,?,?,?)', at, kind, detail, times);
    return !last;
  }
  function add(kind, detail = '') {
    const at = Date.now(), d = String(detail).replace(/\s+/g, ' ').slice(0, 400), k = kind + '|' + d;
    if (at - since > 60000) { since = at; n = 0; }
    if (++n > 120) return; // 一分钟最多记 120 次，出事时不让记录本身拖慢网站
    let fresh = true; // 一天内记过一样的就不再通知。看的是库里的记录，反复崩溃重启也只发一封
    try { fresh = put(kind, d, 1, at); } catch { const w = wait.get(k); if (w) w.times++; else if (wait.size < 50) wait.set(k, { kind, d, at, times: 1 }); }
    if (fresh) api.alert(kind, d);
  }
  const api = {
    add,
    /** 要紧的另外发信通知，由 app.js 接上 */
    alert() {},
    /** 数据库恢复后把欠着的补上 */
    flush() { for (const [k, w] of wait) { put(w.kind, w.d, w.times, w.at); wait.delete(k); } },
    list(before, limit) { const rows = db.all('SELECT id, at, kind, detail, times FROM faults WHERE id<? ORDER BY id DESC LIMIT ?', before, limit + 1); return { faults: rows.slice(0, limit), more: rows.length > limit }; },
    recent: (ms) => db.get('SELECT COALESCE(SUM(times),0) n FROM faults WHERE at>?', Date.now() - ms).n,
    purge(before) { db.run('DELETE FROM faults WHERE at<?', before); db.run('DELETE FROM faults WHERE id<=(SELECT id FROM faults ORDER BY id DESC LIMIT 1 OFFSET ?)', MAX); },
  };
  return api;
}
