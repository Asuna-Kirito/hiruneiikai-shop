/* 四十个后台账号同时干活：改商品、改库存、收款取货、查单、看数据，顾客同时在下单。不许报错、不许互相盖掉、账要平 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { boot } from './helpers.js';

const STAFF = 40, ROUNDS = 6;
test('四十个操作人员同时写，顾客同时下单：没有报错，谁的修改都不丢，账是平的', { timeout: 120000 }, async (t) => {
  const s = await boot(t, { guard: false, trustProxy: true }), { admin, app: { db } } = s, crew = [];
  for (let i = 0; i < STAFF; i++) { const r = (await admin('POST', '/api/admin/users', { username: 'op' + i, name: '人' + i, email: '', role: 'admin', events: [] })).json; crew.push([r.user.username, r.password]); }
  const all = []; for (const [u, p] of crew) all.push(await s.login(u, p));
  const hot = await s.product({ name: '热门', skus: [{ specName: 'A', price: 1000, stock: 100000 }] }), own = []; for (let i = 0; i < STAFF; i++) own.push(await s.product({ name: '货' + i, skus: [{ specName: 'A', price: 100, stock: 500 }] }));
  const shared = await s.product({ name: '大家都改', skus: [{ specName: 'A', price: 100, stock: 1 }] }), ms = { 写: [], 读: [], 下单: [] }, odd = [];
  const timed = async (k, fn, ok) => { const a = performance.now(), r = await fn(); ms[k].push(performance.now() - a); if (!ok.includes(r.status)) odd.push(`${k} ${r.status} ${r.text.slice(0, 120)}`); return r; };
  const edit = (c, p, over) => c('PUT', `/api/admin/products/${p.id}`, { ...p, ...over, seen: p.updatedAt, events: [s.E], skus: p.skus.map((k) => ({ id: k.id, specName: k.specName, price: k.price, stock: { [s.E]: 500 } })) });
  let won = 0, lost = 0, picked = 0;
  const work = async (c, i) => { for (let n = 0; n < ROUNDS; n++) {
    own[i] = (await timed('写', () => edit(c, own[i], { description: `第 ${n} 次` }), [200])).json.product || own[i];
    const cur = (await timed('读', () => c('GET', '/api/admin/products'), [200])).json.products.find((x) => x.id === shared.id), r = await timed('写', () => edit(c, cur, { description: `${i}-${n}` }), [200, 409]); if (r.status === 200) won++; else lost++;
    const l = (await timed('读', () => c('GET', '/api/admin/orders?status=pending&shelf=0'), [200])).json.orders, o = l[(i * 7 + n) % (l.length || 1)]; if (o) { const x = await timed('写', () => c('POST', `/api/admin/orders/${o.id}/pickup`, { version: o.version }), [200, 409]); if (x.status === 200) picked++; }
  } };
  let sold = 0; const buy = async (_, g) => { for (let n = 0; n < 40; n++) if ((await timed('下单', () => s.order([{ skuId: hot.skus[0].id, qty: 1, price: 1000 }], {}, { 'X-Forwarded-For': `10.9.${g}.${n}`, 'X-Visitor-Id': randomUUID() }), [201])).status === 201) sold++; };
  const t0 = performance.now(); await Promise.all([...all.map(work), ...Array.from({ length: 5 }, buy)]); const took = performance.now() - t0;
  assert.deepEqual(odd, []); assert.equal(won + lost, STAFF * ROUNDS); assert.ok(won > 0);
  for (const p of own) assert.equal(db.get('SELECT description d FROM products WHERE id=?', p.id).d, `第 ${ROUNDS - 1} 次`, '各改各的，一个都不丢');
  assert.equal(Number(db.get("SELECT COUNT(*) n FROM orders WHERE status='picked_up'").n), picked, '取货不重复'); assert.equal(Number(db.get('SELECT COUNT(*) n FROM orders').n), sold); assert.equal(await s.stock(hot.skus[0].id), 100000 - sold);
  const line = Object.entries(ms).map(([k, l]) => { l.sort((a, b) => a - b); return `${k} ${l.length} 次 中位 ${l[l.length >> 1].toFixed(0)} 最慢 5% ${l[Math.floor(l.length * .95)].toFixed(0)} 毫秒`; });
  console.log(`${db.kind}：${STAFF} 人不停手 ${(took / 1000).toFixed(1)} 秒；${line.join('；')}；同时改同一件：成 ${won}，提醒别人刚改过 ${lost}`);
});
