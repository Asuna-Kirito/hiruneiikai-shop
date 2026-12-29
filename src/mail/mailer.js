/* 发件箱：先落库再发，发不出去按 1 分钟、5 分钟、30 分钟重试；邮件服务没配置时一律不入队，业务照常走 */
import { sendMail } from './smtp.js';
import { testMail } from './templates.js';

/** 先发哪一类：验证码、重设密码有人正等着；其次是摊主取消、缺货和回信；下单确认信、反馈通知最后。展会上几百封确认信排着队，也挡不住验证码 */
export const PRI = { code: 0, notice: 1, bulk: 2 };
const RETRY = [60000, 300000, 1800000], HOUR = 3600e3;

export function createMailer(db, settings, { send = sendMail, onFault = () => {} } = {}) {
  let timer = null, running = null, closed = false, lastError = '', lastOk = 0, bad = 0, badAt = 0;
  const ready = () => settings.getMail().on;
  /** 写在标题和落款里的 */
  const who = (tx = (s) => s) => { const s = settings.getSite(); return { name: tx(s.name), en: s.circleName, url: settings.getMail().siteUrl }; };

  /* 最近 24 小时发了多少，按小时记。发信服务大多按天限量（例如 Brevo 免费版 300 封），重启也要接着算 */
  let sent = null;
  const hour = () => Math.floor(Date.now() / HOUR);
  function tally() {
    if (!sent) try { sent = JSON.parse(db.get("SELECT v FROM meta WHERE k='mail-sent'")?.v || '{}'); } catch { sent = {}; }
    for (const h of Object.keys(sent)) if (h <= hour() - 24) delete sent[h];
    return Object.values(sent).reduce((a, [all, orders]) => [a[0] + all, a[1] + orders], [0, 0]);
  }
  function count(i) { tally(); (sent[hour()] ??= [0, 0])[i]++; db.run("INSERT INTO meta(k,v) VALUES('mail-sent',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", JSON.stringify(sent)); }

  /** 返回有没有真的排进去。ref 是回信的编号，发完回去改它的状态 */
  function queue(to, { subject, text }, { ttl = 864e5, sender = '', replyTo = '', ref = 0, pri = PRI.bulk } = {}) {
    if (!ready() || !to) return false;
    const now = Date.now();
    db.run('INSERT INTO outbox(mail_to,subject,body,next_at,sender,reply_to,ref,pri,expires_at) VALUES(?,?,?,?,?,?,?,?,?)', to, subject, text, now, sender, replyTo, ref, pri, now + ttl);
    kick();
    return true;
  }
  /** 下单、改单的确认信。关掉了、或者 24 小时内发到上限了就不发，把额度留给验证码和重设密码 */
  function queueOrder(to, mail) {
    const { orders, orderMax } = settings.getMail();
    if (!orders || !ready()) return false;
    if (orderMax && tally()[1] >= orderMax) { onFault(`24 小时内已发 ${orderMax} 封订单确认信，先停发，额度留给验证码和重设密码`); return false; }
    if (!queue(to, mail)) return false;
    count(1); return true;
  }
  const kick = (ms = 0) => { if (closed) return; clearTimeout(timer); timer = setTimeout(run, Math.min(ms, HOUR)); timer.unref(); }; // 最多睡一小时：服务器时间被往回调过也不会卡住或空转
  function run() { running ||= flush().catch((e) => { lastError = e.message; kick(60000); }).finally(() => { running = null; }); return running; }
  const done = (m, state) => { db.run('DELETE FROM outbox WHERE id=?', m.id); if (m.ref) db.run('UPDATE replies SET state=? WHERE id=?', state, m.ref); };
  const wire = (m) => ({ name: settings.getSite().name, to: m.mail_to, subject: m.subject, text: m.body, ...(m.sender && { from: m.sender }), ...(m.reply_to && { replyTo: m.reply_to }) });
  async function flush() {
    while (!closed && ready()) {
      const m = db.get('SELECT * FROM outbox WHERE next_at<=? ORDER BY pri, id LIMIT 1', Date.now());
      if (!m) break;
      if (m.expires_at < Date.now()) { done(m, 'fail'); continue; }
      let err = null;
      try { await send(settings.getMail(), wire(m)); } catch (e) { err = e; }
      if (closed) return;
      if (!err) { lastOk = Date.now(); lastError = ''; bad = 0; done(m, 'sent'); count(0); continue; }
      lastError = err.message; bad++; badAt = Date.now();
      if (err.permanent || m.tries >= RETRY.length) { done(m, 'fail'); onFault(err.message); }
      else db.run('UPDATE outbox SET tries=tries+1, next_at=? WHERE id=?', Date.now() + RETRY[m.tries], m.id);
    }
    const next = !closed && ready() && db.get('SELECT MIN(next_at) t FROM outbox').t;
    if (next) kick(Math.max(1000, next - Date.now()));
  }
  kick();
  return {
    ready, queue, queueOrder, kick, who,
    /** 不进发件箱，马上发：试发一封，或者数据库写不进时报警 */
    async now(to, { subject, text }, from = '') { await send(settings.getMail(), wire({ mail_to: to, subject, body: text, sender: from })); bad = 0; count(0); },
    test(to, from) { return this.now(to, testMail(who()), from); },
    /** 最近一天里连着 3 次没发出去，中间一封都没成功：多半是账号、额度或网络的问题，不是某个顾客填错邮箱 */
    failing: () => bad >= 3 && Date.now() - badAt < 864e5,
    status: () => { const [all, orders] = tally(); return { waiting: db.get('SELECT COUNT(*) n FROM outbox').n, lastError, lastOk, sent: all, orders }; },
    async close() { closed = true; clearTimeout(timer); await Promise.race([running, new Promise((r) => { setTimeout(r, 300).unref(); })]); },
  };
}
