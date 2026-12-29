import { faultMail, feedbackMail } from '../mail/templates.js';

/* 发到社团自己邮箱的通知：有新反馈、网站出了要紧的错。都限量，被人狂刷也不会把发信额度吃光 */
const HOUR = 36e5;
/** 要紧的才发信。顾客页面的小报错、有人猜密码、邮件本身发不出去，只记在「异常」里 */
const SERIOUS = new Set(['程序出错', '程序崩溃后重启', '数据库写不进去', '数据库体检没通过', '磁盘快满了', '定时整理失败', '上次没有正常关闭']);

export function createNotify({ settings, mailer, limiter }) {
  const FEEDBACK = 10, FAULT = 5; // 每小时最多几封
  /** 在额度内返回 1，正好是最后一封返回 2，超了返回 0 */
  const quota = (key, n) => (limiter.quiet(key, n, HOUR) ? (limiter.entry(key, HOUR).count >= n ? 2 : 1) : 0);
  return {
    feedback(f) {
      const { notify, onFeedback } = settings.getMail();
      if (!mailer.ready() || !notify || !onFeedback) return;
      const q = quota('mail-feedback', FEEDBACK);
      if (q) mailer.queue(notify, feedbackMail(f, mailer.who(), q === 2));
    },
    fault(kind, detail) {
      if (!SERIOUS.has(kind) || !mailer.ready()) return;
      const { notify, onFault } = settings.getMail();
      if (!notify || !onFault || !limiter.quiet('mail-fault:' + kind + detail.slice(0, 80), 1, 24 * HOUR)) return;
      const q = quota('mail-fault', FAULT);
      if (!q) return;
      const m = faultMail(kind, detail, mailer.who(), q === 2);
      try { mailer.queue(notify, m); } catch { mailer.now(notify, m).catch(() => {}); } // 数据库写不进时进不了发件箱，直接发
    },
  };
}
