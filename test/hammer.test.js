/* 拿坏东西撞每一个接口：注入、越界、超长、乱码、奇怪的类型。不许报 500、不许漏出路径和堆栈、数据库一条都不能少 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { boot, day } from './helpers.js';

const BAD = ["' OR 1=1 --", "1; DROP TABLE orders;--", "x' UNION SELECT password FROM users--", '"><script>alert(1)</script>', '../../../etc/passwd', '%00', '\u0000', '{{7*7}}', '${process.env}', '9'.repeat(400), '-1', '1e309', 'NaN', '𠮷😀‮', '__proto__', 'a'.repeat(20000)];
const LEAK = /at .*\.js:\d+|node_modules|[A-Z]:\\|\/opt\/shop|SQLITE|syntax error|s1\$/i;
const routes = () => readdirSync(new URL('../src/routes/', import.meta.url)).flatMap((f) => [...readFileSync(new URL('../src/routes/' + f, import.meta.url), 'utf8').matchAll(/r\.add\('(\w+)', '(\/api\/[^']+)'/g)].map((m) => [m[1], m[2]]));
const SKIP = /admin\/diag$|system|stream|restore|backup|\/update|logout|maintenance|export|\/tr\/auto|me\/|password|kick|reset|orders\.csv|audit\.xlsx|users/; // 会改掉自己登录状态、换数据、下载大文件的另有测试

test('每个接口都扛得住乱来的参数，数据完好', { timeout: 120000 }, async (t) => {
  const s = await boot(t, { guard: false }), { admin, guest, app } = s, p = await s.product(); await s.order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }]); await s.event({ name: '展', startsOn: day(1), endsOn: day(2) });
  const count = () => ['orders', 'order_items', 'users', 'events', 'config'].map((x) => app.db.get(`SELECT COUNT(*) n FROM ${x}`).n), was = count(), oops = []; app.db.get('SELECT 1'); const errors = []; const old = console.error; console.error = (...a) => errors.push(a.map(String).join(' ').slice(0, 300)); t.after(() => { console.error = old; });
  const all = routes().filter(([m, u]) => !SKIP.test(u) && !(m === 'DELETE' && /products|events|posts\/:id'|media/.test(u))); assert.ok(all.length > 60, String(all.length)); let n = 0;
  for (const [m, u] of all) {
    const call = u.startsWith('/api/admin/') ? admin : guest;
    for (const x of BAD.slice(0, m === 'GET' ? 16 : 9)) {
      const at = u.replace(/:\w+/g, () => encodeURIComponent(x.slice(0, 200))), url = m === 'GET' ? `${at}?` + new URLSearchParams(Object.fromEntries(['q', 'event', 'from', 'to', 'ip', 'before', 'who', 'page', 'sort', 'status', 'lang', 'id', 'folder'].map((k) => [k, x.slice(0, 1500)]))) : at;
      const body = m === 'GET' ? undefined : Object.fromEntries(['name', 'title', 'text', 'id', 'ids', 'items', 'email', 'orderNo', 'pickupCode', 'eventId', 'tag', 'date', 'state', 'value', 'do', 'event', 'on', 'idempotencyKey', 'body', 'url', 'ip', 'hours', 'skus', 'images', 'folder', 'days'].map((k) => [k, x])); const r = await call(m, url, body); n++;
      if (r.status >= 500 && r.json?.error?.code !== 'BUSY') oops.push(`${r.status} ${m} ${u} ${x.slice(0, 20)} ${r.text.slice(0, 80)}`); if (LEAK.test(r.text.replaceAll(x, ''))) oops.push(`漏了 ${m} ${u} ${r.text.slice(0, 160)}`);
    }
    if (m !== 'GET') for (const b of [[], 'x', 1, null, { ids: [null], items: [null, {}, 1], skus: [[]], site: 1 }]) { const r = await call(m, u.replace(/:\w+/g, '1'), b === null ? Buffer.from('{坏的') : b); n++; if (r.status >= 500) oops.push(`${r.status} ${m} ${u} ${JSON.stringify(b)}`); }
  }
  console.error = old; assert.deepEqual([...new Set(oops)], [], errors.slice(0, 5).join('\n')); assert.ok(n > 600, String(n)); const now = count(); for (const i of [0, 1, 2, 4]) assert.ok(now[i] >= was[i], '少了数据'); if (app.db.kind === 'sqlite') assert.equal(app.db.get('PRAGMA integrity_check').integrity_check, 'ok'); assert.equal((await guest('GET', '/api/catalog')).status, 200);
});
