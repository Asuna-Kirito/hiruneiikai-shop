/* 报表线程：后台列表、统计、导出都在这里跑。
   node:sqlite 是同步的，重查询放主线程会让所有顾客一起等；这里用独立线程加只读连接，读写互不阻塞。 */
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { openReader } from './index.js';
import { createOrders } from '../domain/orders.js';
import { createOrderQuery } from '../domain/order-query.js';
import { createReport } from '../erp/report.js';
import { HttpError } from '../lib/http.js';

if (!isMainThread && workerData?.reader) {
  const db = openReader(workerData.reader, workerData.url);
  const rules = () => ({ expireHours: 168, ...JSON.parse(db.get("SELECT data FROM config WHERE k='rules'")?.data || '{}') });
  const jobs = createOrderQuery(db, createOrders(db, null, { rules }).view), erp = createReport(db); jobs.erp = ({ job, arg }) => erp[job](arg || {});
  parentPort.on('message', ({ id, job, arg }) => {
    try { parentPort.postMessage({ id, out: jobs[job](arg) }); } catch (e) { parentPort.postMessage({ id, err: String(e?.stack || e) }); }
  });
}

/** onFault：线程出错时告诉外面，记进异常 */
export function createReader(file, onFault = () => {}, url = '') {
  let worker = null, seq = 0, closed = false;
  const wait = new Map();
  const start = () => {
    worker = new Worker(fileURLToPath(import.meta.url), { workerData: { reader: file, url } });
    worker.unref();
    worker.on('message', ({ id, out, err }) => {
      const p = wait.get(id);
      if (!p) return;
      wait.delete(id);
      clearTimeout(p.timer);
      if (err) p.no(new Error(err)); else p.ok(out instanceof Uint8Array ? Buffer.from(out.buffer, out.byteOffset, out.byteLength) : out);
    });
    // 线程意外退出：让等待中的请求立刻失败，下次调用时重新拉起
    const dead = () => { worker = null; for (const p of wait.values()) { clearTimeout(p.timer); p.no(new HttpError(503, 'BUSY', '统计服务重启中，请重试')); } wait.clear(); };
    worker.on('error', (e) => { if (!closed) { console.error('报表线程出错', e); onFault(e); } });
    worker.on('exit', dead);
  };
  return {
    call(job, arg) {
      if (closed) return Promise.reject(new HttpError(503, 'BUSY', '正在关闭'));
      if (wait.size >= 50) return Promise.reject(new HttpError(503, 'BUSY', '查询太多，请稍后'));
      if (!worker) start();
      return new Promise((ok, no) => {
        const id = ++seq;
        /* 大表格、全套对账给一分钟 */ // 单个查询最多 20 秒，超时就换一个新线程，不会一直占着
        const timer = setTimeout(() => { wait.delete(id); no(new HttpError(503, 'BUSY', '查询超时，缩小范围再试')); onFault(new Error('查询超时 ' + job)); worker?.terminate(); }, job === 'erp' && ['check', 'sheet', 'book'].includes(arg?.job) ? 60000 : 20000);
        wait.set(id, { ok, no, timer });
        worker.postMessage({ id, job, arg });
      });
    },
    async close() { closed = true; await worker?.terminate(); },
  };
}
