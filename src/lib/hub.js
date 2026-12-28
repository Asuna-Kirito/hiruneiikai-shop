import { HttpError } from './http.js';

/* ---------- 实时推送 SSE ---------- */
export class Hub {
  clients = new Set();
  timers = new Map();
  ips = new Map();
  constructor(max = 2000) {
    this.max = max;
    this.beat = setInterval(() => this.write(': ping\n\n'), 25000);
    this.beat.unref();
  }
  /** 收得太慢的连接直接断开，否则待发数据会在内存里越堆越多；对方会自动重连 */
  write(s) { for (const r of this.clients) if (r.writableLength > 65536) r.destroy(); else r.write(s); }
  connect(req, res, ip = '', perIp = Infinity) {
    const same = this.ips.get(ip) || 0;
    if (this.clients.size >= this.max || same >= perIp) throw new HttpError(503, 'BUSY', '实时连接已满');
    this.ips.set(ip, same + 1);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    this.clients.add(res);
    res.on('close', () => { this.clients.delete(res); const n = this.ips.get(ip) - 1; if (n > 0) this.ips.set(ip, n); else this.ips.delete(ip); });
  }
  emit(event, data = {}) { this.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
  /** 合并短时间内的重复通知，避免连续下单时所有手机反复刷新 */
  emitSoon(event, ms = 600) {
    if (this.timers.has(event)) return;
    this.timers.set(event, setTimeout(() => { this.timers.delete(event); this.emit(event); }, ms));
  }
  close() {
    clearInterval(this.beat);
    for (const t of this.timers.values()) clearTimeout(t);
    for (const r of this.clients) r.end();
  }
}
