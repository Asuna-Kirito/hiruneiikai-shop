import { HttpError } from './http.js';

/* ---------- 限流（单进程内存版） ---------- */
export class Limiter {
  m = new Map();
  constructor() {
    this.t = setInterval(() => { const n = Date.now(); for (const [k, v] of this.m) if (v.reset < n) this.m.delete(k); }, 60000);
    this.t.unref();
  }
  entry(key, windowMs) {
    const n = Date.now();
    let e = this.m.get(key);
    if (!e && this.m.size > 50000) this.m.clear(); // 海量伪造来源时封顶内存
    if (!e || e.reset < n) this.m.set(key, (e = { count: 0, reset: n + windowMs }));
    return e;
  }
  check(key, limit, windowMs, message = '操作太频繁，请稍后再试') {
    const e = this.entry(key, windowMs);
    if (e.count >= limit) throw new HttpError(429, 'RATE_LIMITED', message, { retryAfter: Math.ceil((e.reset - Date.now()) / 1000) });
  }
  /** 不报错，只说这次在不在额度内 */
  quiet(key, limit, windowMs) { const e = this.entry(key, windowMs); return e.count < limit && !!++e.count; }
  /** 先查再记 */
  take(key, limit, windowMs, message) { this.check(key, limit, windowMs, message); this.hit(key, windowMs); }
  hit(key, windowMs) { this.entry(key, windowMs).count++; }
  undo(key) { const e = this.m.get(key); if (e && e.count) e.count--; }
  clear(key) { this.m.delete(key); }
  close() { clearInterval(this.t); }
}
