// 往一个地址狂发请求：node flood.mjs 网址 秒数 并发 [scan]
import http from 'node:http';
const [url, secs, many, scan] = process.argv.slice(2), end = Date.now() + secs * 1000, by = {}, agent = new http.Agent({ keepAlive: true, maxSockets: Number(many) }); let i = 0;
await Promise.all(Array.from({ length: Number(many) }, async () => { while (Date.now() < end) await new Promise((ok) => { const q = http.get(url + (scan ? `/${i++}/wp-login.php` : ''), { agent, timeout: 1500 }, (r) => { by[r.statusCode] = (by[r.statusCode] || 0) + 1; r.resume(); r.on('end', ok); r.on('error', ok); }); q.on('timeout', () => q.destroy()); q.on('error', () => { by.dead = (by.dead || 0) + 1; ok(); }); }); }));
console.log(JSON.stringify(by)); process.exit(0);
