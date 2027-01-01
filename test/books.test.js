/* 账本：成本、费用、每天赚了多少。数要对，别的账号看不到，订单清掉了日报还在 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { share } from '../src/domain/books.js';
import { boot, day } from './helpers.js';
/** 从 zip 里取一个文件 */
function unpack(b, name) { for (let i = 0; b.readUInt32LE(i) === 0x04034b50;) { const n = b.readUInt16LE(i + 26), size = b.readUInt32LE(i + 18), at = i + 30 + n; if (b.subarray(i + 30, at).toString() === name) return inflateRawSync(b.subarray(at, at + size)).toString(); i = at + size; } }
const ok = (r) => { assert.ok(r.status < 300, r.text); return r.json; };
async function shop(t, o) {
  const s = await boot(t, o), F = (await s.event({ name: '乙场' })).id, p = await s.product({ name: '企划', events: [s.E, F], skus: [{ specName: '镭射票', price: 1000 }, { specName: '色纸', price: 3000 }] }), [A, B] = p.skus.map((k) => k.id), at = (d, h = 14) => Date.parse(`${d}T${String(h).padStart(2, '0')}:30:00+08:00`);
  /** 下一单；made、got 是哪天下单、哪天取走 */
  const sell = async (items, { made = day(), got = made, event = s.E, h = 14, pay = 'cash', total } = {}) => { const r = ok(await s.guest('POST', '/api/orders', { eventId: event, idempotencyKey: randomUUID(), email: '', items: items.map(([skuId, qty, price]) => ({ skuId, qty, price })) })).order, o1 = s.app.db.get('SELECT id, version FROM orders WHERE order_no=?', r.orderNo); if (got) ok(await s.admin('POST', `/api/admin/orders/${o1.id}/pickup`, { version: o1.version, pay, ...(total !== undefined && { total }) })); s.app.db.run('UPDATE orders SET created_at=?, picked_up_at=? WHERE id=?', at(made, h), got ? at(got, h) : null, o1.id); return o1.id; };
  return { ...s, F, p, A, B, at, sell, book: async (d, q = '') => ok(await s.admin('GET', `/api/admin/books?day=${d}${q}`)).report, cost: async (items) => ok(await s.admin('PUT', '/api/admin/costs', { items })), spend: async (x) => ok(await s.admin('POST', '/api/admin/spends', { income: false, note: '', event: 0, from: day(-1), to: day(-1), ...x })).spends };
}
test('费用摊到每天：除不尽的几分钱也不丢', () => {
  const s = { amount: 10000, from: '2027-01-01', to: '2027-01-03' }; assert.deepEqual(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map((d) => share(s, d)), [0, 3334, 3333, 3333, 0]); assert.equal(share({ amount: 2, from: '2027-02-27', to: '2027-03-01' }, '2027-03-01'), 0);
});
test('前一天赚了多少：收入按取货那天，减制作、邮费、自己起名目的附加费，再减摊位费酒店；每一项都对得上', async (t) => {
  const s = await shop(t), { A, B, E, F } = s, y = day(-1); await s.sell([[A, 3, 1000], [B, 1, 3000]], { made: day(-2), got: y }); await s.sell([[A, 2, 1000]], { made: y, total: 1900, h: 10 }); await s.sell([[B, 1, 3000]], { made: y, event: F, h: 10, pay: 'wechat' }); await s.sell([[A, 4, 1000]], { made: y, got: null }); const c = await s.sell([[A, 9, 1000]], { made: y, got: null }); ok(await s.admin('POST', `/api/admin/orders/${c}/cancel`, {}));
  let r = ok(await s.admin('GET', '/api/admin/books')).report; assert.equal(r.day, y, '默认就是前一天'); assert.deepEqual([r.made, r.off, r.sold, r.got, r.cut, r.net, r.blank], [3, 1, 3, 10900, 100, 10900, 2]);
  assert.deepEqual(r.top.map((x) => [x.spec, x.qty, x.orders]), [['镭射票', 6, 2], ['色纸', 1, 1]], '下单最多，取消的不算，别的日子下的不算'); assert.deepEqual(r.peak, { hour: 10, n: 2 }); assert.deepEqual(r.pay, { cash: 7900, wechat: 3000 });
  await s.cost([{ skuId: A, unit: 200, ship: 50, extras: [{ name: '包装', amount: 30 }] }, { skuId: B, unit: 1000, ship: 0, extras: [{ name: '包装', amount: 30 }, { name: '手续费', amount: 20 }] }]);
  await s.spend({ name: '摊位费', amount: 1001, event: E, from: y, to: day(0) }); await s.spend({ name: '酒店', amount: 2000, event: F }); await s.spend({ name: '车票', amount: 500 }); await s.spend({ name: '淘宝', amount: 700, income: true });
  r = await s.book(y); // 5 张镭射票、2 张色纸：制作 1000+2000，邮费 250，包装 150+60，手续费 40
  assert.deepEqual([r.unit, r.ship, r.extras, r.cost], [3000, 250, [['包装', 210], ['手续费', 40]], 3500]); assert.deepEqual([r.spent, r.other, r.net, r.blank], [501 + 2000 + 500, 700, 10900 + 700 - 3500 - 3001, 0]); assert.equal(r.goods.reduce((n, g) => n + g.gross, 0) - r.cut, r.got - r.cost);
  assert.deepEqual(r.shows.map((x) => [x.id, x.got, x.cost, x.spent, x.net]).sort(), [[E, 7900, 1400 + 1050, 501, 4949], [F, 3000, 1050, 2000, -50]].sort(), '亏的是负数'); const one = await s.book(y, '&event=' + F); assert.deepEqual([one.got, one.net, one.shared], [3000, -50, 500]); assert.equal(r.shows.reduce((n, x) => n + x.net, 0) - 500 + 700, r.net, '各场加上不分场的等于合计');
  const all = ok(await s.admin('GET', '/api/admin/books/shows')); assert.deepEqual([all.shows.find((x) => x.id === E).spent, all.shows.find((x) => x.id === E).left], [1001, 1], '每场按全额算'); assert.equal(all.net, 10900 + 700 - 3500 - 1001 - 2000 - 500); assert.equal(r.days[0].day, y); assert.equal(r.days[1].made, 1);
  const x = await s.admin('GET', `/api/admin/books.xlsx?from=${day(-3)}&to=${day()}`); assert.equal(x.status, 200); assert.match(x.headers.get('content-type'), /spreadsheetml/); assert.equal(x.text.slice(0, 2), 'PK');
  const w = await fetch(s.base + '/api/admin/books.docx?day=' + y, { headers: { Cookie: Object.entries(s.admin.jar).map(([k, v]) => `${k}=${v}`).join('; ') } }); assert.match(w.headers.get('content-type'), /wordprocessingml/); const xml = unpack(Buffer.from(await w.arrayBuffer()), 'word/document.xml'); for (const k of ['赚了 ¥50.99', '企划 镭射票', '−¥30', '包装', '酒店', '现场', '乙场', '近一个月']) assert.ok(xml.includes(k), k); assert.equal((xml.match(/<w:tbl>/g) || []).length, (xml.match(/<\/w:tbl>/g) || []).length);
});
test('过了零点自动结成日报；以后订单清掉了还在；补填成本跟着重算；两周内撤回取货的会改过来', async (t) => {
  const s = await shop(t), { A, app } = s, old = day(-40), y = day(-1); await s.sell([[A, 2, 1000]], { made: old }); const id = await s.sell([[A, 1, 1000]], { made: y }); await app.maintain();
  assert.deepEqual(app.db.all('SELECT day FROM day_books ORDER BY day').map((x) => x.day), [old, y]); assert.equal(app.db.get("SELECT v FROM meta WHERE k='books_to'").v, y);
  app.db.run('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE created_at<?)', s.at(day(-39), 0)); app.db.run('DELETE FROM order_log WHERE order_id<>?', id); app.db.run('DELETE FROM orders WHERE created_at<?', s.at(day(-39), 0)); let r = await s.book(old); assert.deepEqual([r.got, r.net, r.top[0].qty], [2000, 2000, 2]); await s.cost([{ skuId: A, unit: 300, ship: 0, extras: [] }]); r = await s.book(old); assert.deepEqual([r.cost, r.net], [600, 1400]);
  assert.equal((await s.book(y)).got, 1000); ok(await s.admin('POST', `/api/admin/orders/${id}/undo-pickup`, {})); assert.equal((await s.book(y)).got, 0); ok(await s.admin('PUT', '/api/admin/costs', { items: [{ skuId: A, unit: null, ship: 0, extras: [] }] })); assert.equal((await s.book(old)).blank, 1);
  const real = Date.now; t.after(() => { Date.now = real; }); Date.now = () => real() + 864e5; await app.maintain(); assert.equal(app.db.get("SELECT v FROM meta WHERE k='books_to'").v, day(-1)); assert.equal((await s.book(old)).got, 2000);
});
test('只有超级管理员看得到；顾客接口、别的管理员的商品里都没有成本；乱填不收', async (t) => {
  const s = await shop(t), { admin, guest, A } = s; await s.cost([{ skuId: A, unit: 77777, ship: 0, extras: [] }]); const r = ok(await admin('POST', '/api/admin/users', { name: '', email: '', events: [], username: 'boss', role: 'admin' })); await s.client()('POST', '/api/admin/reset', { token: r.link.path.split('#')[1], password: 'team-Pass-77' }); const boss = await s.login('boss', 'team-Pass-77');
  for (const [m, u] of [['GET', 'books'], ['GET', 'books/shows'], ['GET', 'books.xlsx'], ['GET', 'books.docx'], ['GET', 'costs'], ['PUT', 'costs'], ['GET', 'spends'], ['POST', 'spends'], ['DELETE', 'spends/1']]) { assert.equal((await boss(m, '/api/admin/' + u, m === 'GET' || m === 'DELETE' ? undefined : {})).status, 403, u); assert.equal((await guest(m, '/api/admin/' + u, m === 'GET' || m === 'DELETE' ? undefined : {})).status, 401, u); }
  for (const text of [(await guest('GET', '/api/catalog')).text, (await boss('GET', '/api/admin/products')).text, (await guest('GET', '/shop')).text]) assert.ok(!text.includes('77777'));
  for (const x of [{ skuId: 9999, unit: 1 }, { skuId: A, unit: -1 }, { skuId: A, unit: 1.5 }, { skuId: A, unit: 1, extras: [{ name: '', amount: 1 }] }, { skuId: A, unit: 1, extras: [{ name: '包', amount: 1 }, { name: '包', amount: 2 }] }]) assert.equal((await admin('PUT', '/api/admin/costs', { items: [x] })).status, 400, JSON.stringify(x)); assert.equal(ok(await admin('GET', '/api/admin/costs')).costs[A].unit, 77777, '没收的不影响原来的');
  const good = { name: '酒店', amount: 100, income: false, note: '', event: 0, from: day(), to: day() }; for (const x of [{ name: '' }, { amount: 0 }, { from: '' }, { to: day(-1) }, { to: day(500) }, { event: 9999 }, { income: 1 }, { id: 99 }]) assert.equal((await admin('POST', '/api/admin/spends', { ...good, ...x })).status, 400, JSON.stringify(x)); assert.equal((await admin('GET', '/api/admin/books?day=' + day(1))).status, 400); assert.equal((await admin('GET', '/api/admin/books?day=x')).status, 400);
  const [x] = await s.spend({ name: '酒店', amount: 100 }); assert.equal((await s.spend({ id: x.id, name: '旅馆', amount: 200 }))[0].name, '旅馆'); assert.equal(ok(await admin('DELETE', '/api/admin/spends/' + x.id)).spends.length, 0); assert.equal((await admin('DELETE', '/api/admin/spends/' + x.id)).status, 400);
});
