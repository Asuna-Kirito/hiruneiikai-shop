/* 把网站真正执行的每一条语句录下来，在一大堆订单上逐条看：有没有整张表翻一遍、有没有慢的。两种数据库都查。
   PLANS=1 打印全部；PLAN_ORDERS=100000 换订单数 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day } from './helpers.js';
import { createOrderQuery } from '../src/domain/order-query.js';
import { createOrders } from '../src/domain/orders.js';
import { inline, toMaria } from '../src/db/dialect.js';

const N = Number(process.env.PLAN_ORDERS || 20000), BIG = ['orders', 'order_items', 'order_log', 'audit'];
/** 本来就要看全部、又只在后台线程或每十分钟一次的 */
const WHOLE = [
  [/COUNT\(\*\) n, COALESCE\(SUM\(o\.total_amount\),0\) sum FROM orders o\s*$/, '全部订单的笔数和合计'],
  [/LIKE \? ESCAPE/, '按称呼模糊找'], [/^SELECT COUNT\(\*\) n FROM orders$/, '服务器信息里的订单总数'], [/AS id, COUNT\(\*\) n, SUM\(o\.status/, '归档分文件夹，后台线程'],
  [/created_at\+#\)\/# b, COUNT\(\*\) n FROM orders WHERE event_id/, '多日展每天下单数，后台线程'], [/FROM order_log WHERE id>\? AND at>=/, '最多翻最近五万条'], [/i\.name, i\.spec, SUM\(i\.qty\).*picked_up/, '多日展每天卖了什么，后台线程'], [/SELECT DISTINCT who|SELECT MAX\(id\) FROM audit/, '只翻索引，每人一条'],
];
test('每条语句都走索引；大表不整张翻', { timeout: 300000 }, async (t) => {
  const s = await boot(t, { guard: false }), { admin, guest, app: { db } } = s, E2 = (await s.event({ name: '多日', startsOn: day(-1), endsOn: day(1) })).id, ps = []; for (let i = 0; i < 40; i++) ps.push(await s.product({ name: '货' + i, events: [s.E, E2], skus: [{ specName: 'A', price: 1000, stock: { [s.E]: 100000, [E2]: 100000 } }] }));
  const now = Date.now(), ST = ['picked_up', 'picked_up', 'picked_up', 'cancelled'], live = Math.min(1500, N / 10);
  db.tx(() => { for (let i = 1; i <= N; i++) { const at = now - Math.floor((N - i) / N * 900 * 864e5), st = i > N - live ? 'pending' : ST[i % 4], ev = i % 2 ? s.E : E2, p = ps[i % 40];
    const id = Number(db.run('INSERT INTO orders(order_no,event_id,pickup_code,watch_key,visitor_id,ip_tag,email,total_amount,status,idempotency_key,request_hash,created_at,updated_at,picked_up_at,archived_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', `2601${String(i % 28 + 1).padStart(2, '0')}-${i.toString(36).toUpperCase().padStart(6, '0')}`, ev, String(i % 9000 + 1000), 'w' + i, 'v' + (i % 5000), 'ip' + (i % 900), `u${i % 7000}@example.com`, 1000 + i % 9 * 500, st, 'k' + i, 'h', at, at + 1000, st === 'picked_up' ? at + 1000 : null, i < N * .9 ? at + 5000 : 0).lastInsertRowid);
    for (const k of [0, 7]) db.run('INSERT INTO order_items(order_id,sku_id,product_id,name,spec,price,qty) VALUES(?,?,?,?,?,?,?)', id, ps[(i + k) % 40].skus[0].id, ps[(i + k) % 40].id, p.name, 'A', 1000, 1);
    db.run('INSERT INTO order_log(order_id,at,who,action) VALUES(?,?,?,?)', id, at, '顾客', '下单'); if (st === 'picked_up') db.run('INSERT INTO order_log(order_id,at,who,action) VALUES(?,?,?,?)', id, at + 1000, '人' + i % 30, '收款取货'); if (i % 4 === 0) db.run('INSERT INTO audit(at,who,action,detail) VALUES(?,?,?,?)', at, 'op' + i % 30, '编辑商品', '货' + i % 40); } });
  if (db.kind === 'sqlite') db.run('ANALYZE'); else for (const x of BIG) db.all('ANALYZE TABLE ' + x);
  const seen = new Map(), raw = {}; for (const k of ['get', 'all', 'run']) { raw[k] = db[k]; db[k] = (sql, ...p) => { const a = performance.now(); try { return raw[k](sql, ...p); } finally { const ms = performance.now() - a, key = sql.replace(/\d{2,}(,\d+)*/g, '#').replace(/\s+/g, ' '), o = seen.get(key); if (!o) seen.set(key, { sql, p, ms, top: ms, n: 1 }); else { o.n++; o.ms = Math.min(o.ms, ms); o.top = Math.max(o.top, ms); if (p.length) Object.assign(o, { sql, p }); } } }; }
  // 顾客这边
  const o = (await s.order([{ skuId: ps[0].skus[0].id, qty: 1, price: 1000 }], {}, { 'X-Visitor-Id': 'plans-visitor-1' })).json.order; for (let i = 0; i < 3; i++) await s.order([{ skuId: ps[1].skus[0].id, qty: 1, price: 1000 }], {}, { 'X-Visitor-Id': 'plans-visitor-1' });
  for (const u of ['/', '/shop', '/news', '/api/catalog', '/api/site', '/api/products/' + ps[0].id]) await guest('GET', u); await guest('POST', '/api/orders/lookup', { orderNo: o.orderNo, pickupCode: o.pickupCode }); await guest('PUT', '/api/orders/' + o.orderNo, { pickupCode: o.pickupCode, version: o.version, items: [{ skuId: ps[0].skus[0].id, qty: 2, price: 1000 }] });
  // 后台：每个看的接口，加上取货、撤回、取消、归档、批量、维护
  for (const u of ['me', 'push', 'users', 'products', 'templates', 'events', `events/${s.E}/goods`, 'sold-out', 'audit', 'audit?who=op1', 'faults', 'posts', 'settings', 'media', 'folders', 'feedback', 'bans', 'system', 'backup']) await admin('GET', '/api/admin/' + u);
  const l = db.all("SELECT id, version FROM orders WHERE status='pending' ORDER BY id DESC LIMIT 6"); for (const x of l.slice(0, 3)) await admin('POST', `/api/admin/orders/${x.id}/pickup`, { version: x.version }); await admin('POST', `/api/admin/orders/${l[0].id}/undo-pickup`, {}); await admin('POST', `/api/admin/orders/${l[4].id}/cancel`, { note: '' }); await admin('POST', '/api/admin/orders/archive', { ids: [l[1].id], on: true });
  await admin('PUT', `/api/admin/products/${ps[2].id}`, { ...ps[2], seen: 1 }); await admin('POST', '/api/admin/products/bulk', { ids: [ps[3].id], do: 'limit', value: 3 }); await s.app.maintain(); await s.app.beat();
  // 报表线程里的那几种，换到这条连接上跑，才录得到
  const q = createOrderQuery(db, createOrders(db, null, { rules: () => ({ expireHours: 168 }) }).view); for (const f of [{}, { status: 'pending', shelf: '0' }, { status: 'picked_up', shelf: '0' }, { shelf: '1' }, { shelf: '0', event: E2 }, { status: 'pending', shelf: '0', scope: [E2] }, { q: '1234' }, { q: '260101' }, { q: '000ABC' }, { q: 'u12@' }, { q: '小明' }, { status: 'pending', shelf: '0', product: ps[3].id }, { from: now - 7 * 864e5, shelf: '0' }, { sort: 'high' }, { sort: 'old', page: 20 }]) q.search(f);
  q.pending({ scope: null }); q.pending({ scope: [E2] }); q.stats({ from: now - 30 * 864e5, to: now }); q.stats({ from: now - 864e5, to: now, event: E2 }); q.csv({ f: { status: 'picked_up' }, last: 0 }); q.book({}); q.book({ who: 'op1' });
  Object.assign(db, raw);
  const again = performance.now(); await s.app.maintain(); const idle = performance.now() - again; console.log(`整理过一遍后，再跑一次定时整理 ${idle.toFixed(0)} 毫秒`);
  const bad = [], slow = []; let n = 0;
  for (const [key, x] of seen) { if (!/^\s*(SELECT|UPDATE|DELETE|INSERT)/i.test(x.sql) || /^\s*INSERT INTO \w+\s*\([^)]*\)\s*VALUES/i.test(x.sql)) continue; n++;
    let scan = [], how = '';
    if (db.kind === 'sqlite') { const plan = db.all('EXPLAIN QUERY PLAN ' + x.sql, ...x.p).map((r) => r.detail); how = plan.join(' | '); const names = Object.fromEntries([...x.sql.matchAll(/\b(?:FROM|JOIN|UPDATE)\s+(\w+)(?:\s+(?:AS\s+)?(?!WHERE|SET|ON|ORDER|GROUP|LIMIT|INDEXED|JOIN|LEFT|CROSS)(\w+))?/gi)].flatMap((m) => [[m[1], m[1]], [m[2] || m[1], m[1]]])); scan = plan.filter((d) => { const m = /^SCAN (\w+)(?: USING (?:COVERING )?INDEX (\w+))?/.exec(d); return m && BIG.includes(names[m[1]]) && !(/LIMIT/i.test(x.sql) && /ORDER BY (\w+\.)?(id|total_amount)/i.test(x.sql) && !/TEMP B-TREE FOR ORDER/.test(how)); }); }
    else { const [q1, a] = inline(toMaria(x.sql), x.p), plan = db.all('EXPLAIN ' + q1, ...a); how = plan.map((r) => `${r.table} ${r.type} ${r.key || '-'} ${r.rows} ${r.Extra || ''}`).join(' | '); scan = plan.filter((r) => r.type === 'ALL' && r.rows > N / 4 && !/^</.test(r.table || '<')).map((r) => `${r.table} 整张 ${r.rows} 行`); }
    if (process.env.PLANS) console.log(`${x.ms.toFixed(2).padStart(8)}～${x.top.toFixed(1)} 毫秒 ×${x.n} ${scan.length ? '【整张】' : ''} ${key.slice(0, 170)}\n            ${how.slice(0, 260)}`);
    if (scan.length && !WHOLE.some(([r]) => r.test(key))) bad.push(`${x.ms.toFixed(1)} 毫秒 ${key.slice(0, 200)} → ${scan.join('；')}`); if (x.ms > 5) slow.push([x.ms, key.slice(0, 150)]);
  }
  console.log(`${db.kind}：${N} 笔订单，查了 ${n} 种语句；超过 5 毫秒的 ${slow.length} 种：\n${slow.sort((a, b) => b[0] - a[0]).map(([m, k]) => `  ${m.toFixed(1)} ${k}`).join('\n')}`);
  assert.ok(n > 80, String(n)); assert.deepEqual(bad, []);
});
