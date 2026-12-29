import { feedbackMail } from '../mail/templates.js';

/* 发到社团自己邮箱的通知：有新反馈。限量，被人狂刷也不会把发信额度吃光。
   网站出错、宕机不在这里发信，由外部监控盯着 /healthz（见 README） */
const HOUR = 36e5;

export function createNotify({ settings, mailer, limiter }) {
  const FEEDBACK = 10; // 每小时最多几封
  /** 在额度内返回 1，正好是最后一封返回 2，超了返回 0 */
  const quota = (key, n) => (limiter.quiet(key, n, HOUR) ? (limiter.entry(key, HOUR).count >= n ? 2 : 1) : 0);
  return {
    feedback(f) {
      const { notify, onFeedback } = settings.getMail();
      if (!mailer.ready() || !notify || !onFeedback) return;
      const q = quota('mail-feedback', FEEDBACK);
      if (q) mailer.queue(notify, feedbackMail(f, mailer.who(), q === 2));
    },
  };
}
