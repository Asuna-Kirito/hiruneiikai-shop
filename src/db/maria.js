/* MariaDB 驱动。整个网站是按“一笔一笔来”写的：读库存、扣库存、写订单中间不会插进别人。
   这里保持同样的用法：连接放在单独的线程里，主线程发一条、等结果、再往下走，一次来回零点几毫秒 */
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { inline, toMaria } from './dialect.js';

const HOUR = 3600e3;
export function openMaria(file, url, readOnly = false) {
  let worker = null, port = null, flag = null, seq = 0, ended = false;
  function start() {
    const ch = new MessageChannel(); port = ch.port1; flag = new Int32Array(new SharedArrayBuffer(4));
    worker = new Worker(new URL('./maria-worker.js', import.meta.url), { workerData: { port: ch.port2, flag, file, url, readOnly }, transferList: [ch.port2] });
    worker.on('error', (e) => console.error('数据库线程出错', e)); worker.unref(); port.unref();
  }
  function call(op, sql, args, ms = 30000) {
    if (ended) throw new Error('数据库已经关了');
    if (!worker) start();
    const id = ++seq, until = Date.now() + ms;
    Atomics.store(flag, 0, 0); port.postMessage({ id, op, sql, args });
    for (;;) {
      const m = receiveMessageOnPort(port)?.message;
      if (m?.id === id) { if (m.err) throw Object.assign(new Error(m.err.message), m.err); return m.out; }
      if (m) continue; // 上一条超时了才回来的，丢掉
      const left = until - Date.now();
      if (left <= 0) { worker.terminate(); worker = null; if (op !== 'open') try { call('open', '', [], 30000); } catch { /* 下一次再连 */ } throw new Error('数据库太久没回应'); }
      Atomics.wait(flag, 0, 0, Math.min(left, 1000)); Atomics.store(flag, 0, 0);
    }
  }
  const go = (op) => (sql, ...p) => call(op, ...inline(toMaria(sql), p));
  let depth = 0;
  try { call('open', '', [], HOUR); } catch (e) { ended = true; worker?.terminate(); throw e; } // 第一次可能要把旧数据搬进来，多等
  const rolled = new Set();
  return {
    kind: 'mariadb', rolled,
    get: (sql, ...p) => call('all', ...inline(toMaria(sql), p))[0],
    all: go('all'), run: go('run'),
    tx(fn) {
      if (depth) return fn();
      call('begin'); depth = 1;
      try { const out = fn(); call('commit'); return out; } catch (e) { try { call('rollback'); } catch { /* 连接断了，MariaDB 自己会撤销 */ } for (const f of rolled) f(); throw e; } finally { depth = 0; }
    },
    optimize() {},
    /** 占了多少空间；删掉没人用的旧库 */
    size: () => call('size'), sweep: () => call('sweep', '', [], HOUR),
    close() { if (ended) return; try { call('close', '', [], 5000); } catch { /* 反正要关了 */ } ended = true; worker?.terminate(); port?.close(); },
  };
}
