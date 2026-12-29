/* /healthz 给外部监控看的结论。谁都能访问：只有固定的几个词，绝不带报错原文、路径、版本、数量。
   只读内存里的结果，不碰数据库，随便怎么刷都不费力；真正的检查由 app.js 每 30 秒做一次 */
/** 体检没能做完（连不上、超时），不等于数据库坏了 */
export const UNDONE = '没做完：';
/** 体检时直接报错，但说的就是文件坏了 */
export const BROKEN = /malformed|corrupt|not a database/i;

export function createHealth({ db, settings, mailer }) {
  const h = {
    ok: true,   // 数据库写得进去
    low: false, // 磁盘剩余不到 1 GB
    check: db.get("SELECT v FROM meta WHERE k='check'")?.v || 'ok', // 最近一次体检的结果，重启也记得
    report() {
      const corrupt = h.check !== 'ok' && !h.check.startsWith(UNDONE);
      let maint = false, mail = 'off';
      try { maint = settings.getMaint().on; mail = !mailer.ready() ? 'off' : mailer.failing() ? 'warn' : 'ok'; } catch { /* 数据库读不出来：下面自然是 503 */ }
      const code = !h.ok ? 'db_write' : corrupt ? 'db_corrupt' : h.low ? 'disk_low' : maint ? 'maint' : 'ok';
      return { ok: h.ok && !corrupt && !h.low, code, maint, checks: { db: h.ok && !corrupt ? 'ok' : 'fail', disk: h.low ? 'fail' : 'ok', mail } };
    },
  };
  return h;
}
