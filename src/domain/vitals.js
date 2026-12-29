/* 体征：每十分钟记一次内存、处理器、响应延迟、在线人数，留 30 天。跑久了内存有没有一直涨，一看就知道 */
const DAY = 864e5, HOT = 200, BIG = 700e6;
export function createVitals(db, { lag, online, faults }) {
  let cpu = process.cpuUsage(), t = performance.now(), slow = 0;
  const p99 = () => Math.round(lag.percentile(99) / 1e4) / 100 || 0;
  function now() { const c = process.cpuUsage(cpu), ms = Math.max(1, performance.now() - t); return { rss: process.memoryUsage.rss(), cpu: Math.round((c.user + c.system) / 1e3 / ms * 1000) / 10, lag: p99(), online: online() }; }
  return {
    now,
    sample() {
      const v = now(), at = Date.now();
      cpu = process.cpuUsage(); t = performance.now(); lag.reset(); // 只看这十分钟的，不和开机以来的混在一起
      db.run('INSERT OR REPLACE INTO vitals(at,rss,cpu,lag,online) VALUES(?,?,?,?,?)', at, v.rss, v.cpu, v.lag, v.online);
      db.run('DELETE FROM vitals WHERE at<?', at - 30 * DAY);
      slow = v.lag > HOT ? slow + 1 : 0;
      if (slow === 2) faults.add('响应变慢', '连续 20 分钟延迟超过 0.2 秒');
      if (v.rss > BIG) faults.add('内存偏高', `超过 ${BIG / 1e6} MB`);
    },
    /** 按小时取最高值，画走势用 */
    trend: () => db.all('SELECT at/3600000*3600000 AS at, MAX(rss) rss, ROUND(AVG(cpu),1) cpu, MAX(online) online FROM vitals GROUP BY at/3600000 ORDER BY at'),
  };
}
