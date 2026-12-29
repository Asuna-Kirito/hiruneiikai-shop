/* 发件箱：先落库再发，发不出去按 1 分钟、5 分钟、30 分钟重试；邮件服务没配置时一律不入队，业务照常走 */
import { sendMail } from './smtp.js';

const RETRY = [60000, 300000, 1800000];

export function createMailer(db, settings, { send = sendMail, onFault = () => {} } = {}) {
  let timer = null, running = null, closed = false, lastError = '', lastOk = 0;
  const ready = () => settings.getMail().on;
  const name = () => settings.getSite().name;

  /** 返回有没有真的排进去 */
  function queue(to, subject, text, ttl = 864e5) {
    if (!ready() || !to) return false;
    const now = Date.now();
    db.run('INSERT INTO outbox(mail_to,subject,body,next_at,expires_at) VALUES(?,?,?,?,?)', to, subject, text, now, now + ttl);
    kick();
    return true;
  }
  const kick = (ms = 0) => { if (closed) return; clearTimeout(timer); timer = setTimeout(run, ms); timer.unref(); };
  function run() { running ||= flush().catch((e) => { lastError = e.message; kick(60000); }).finally(() => { running = null; }); return running; }
  async function flush() {
    while (!closed && ready()) {
      const m = db.get('SELECT * FROM outbox WHERE next_at<=? ORDER BY id LIMIT 1', Date.now());
      if (!m) break;
      if (m.expires_at < Date.now()) { db.run('DELETE FROM outbox WHERE id=?', m.id); continue; }
      let err = null;
      try { await send(settings.getMail(), { name: name(), to: m.mail_to, subject: m.subject, text: m.body }); } catch (e) { err = e; }
      if (closed) return;
      if (!err) { lastOk = Date.now(); lastError = ''; db.run('DELETE FROM outbox WHERE id=?', m.id); continue; }
      lastError = err.message;
      if (err.permanent || m.tries >= RETRY.length) { db.run('DELETE FROM outbox WHERE id=?', m.id); onFault(err.message); }
      else db.run('UPDATE outbox SET tries=tries+1, next_at=? WHERE id=?', Date.now() + RETRY[m.tries], m.id);
    }
    const next = !closed && ready() && db.get('SELECT MIN(next_at) t FROM outbox').t;
    if (next) kick(Math.max(1000, next - Date.now()));
  }
  kick();
  return {
    ready, queue, kick,
    test: (to) => send(settings.getMail(), { name: name(), to, subject: `${name()} 测试邮件`, text: '收到这封，说明邮件服务可以用了。' }),
    status: () => ({ waiting: db.get('SELECT COUNT(*) n FROM outbox').n, lastError, lastOk }),
    async close() { closed = true; clearTimeout(timer); await Promise.race([running, new Promise((r) => { setTimeout(r, 300).unref(); })]); },
  };
}
