/* 复查出来的算账问题，每条先复现再修：以后的费用、套装拆开、同款多行、先卖后到再撤、分很多次退款 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { day } from './helpers.js';
import { E, shop } from './erp-helpers.js';

const k = () => randomUUID(), one = (db, sql, ...a) => Number(Object.values(db.get(sql, ...a))[0]) || 0;
/** 一件货：手上几件、值多少；卖掉的成本一共多少；还没对上批次的几件 */
const look = (s, item) => { const q = (w) => one(s.app.db, `SELECT COALESCE(SUM(${w[0]}),0) FROM wh_moves WHERE item_id=? ${w[1]}`, item), SOLD = "AND reason IN ('sale','back','fill','recost')"; return { qty: q(['qty', '']), cost: q(['cost', '']), sold: 0 - q(['qty', "AND reason IN ('sale','back')"]), cogs: 0 - q(['cost', SOLD]), loose: q(['qty', 'AND lot_id IS NULL']) }; };
const person = async (s, name, kinds) => (await s.erp('POST', '/people', { name, kinds })).person.id;
const owed = (s, term) => one(s.app.db, "SELECT COALESCE(SUM(f.amount),0) FROM fin_moves f JOIN fin_dues d ON d.id=f.due_id WHERE d.ref_kind='term' AND d.ref_id=?", term) + 0;
/** 套装 B = A×2 + C×1 */
async function kit(t, o = {}) {
  const s = await shop(t, { qty: 50, cost: 1000, ...o }), c = await s.product({ name: '贴纸', skus: [{ specName: 'C', price: 500 }] }), b = await s.product({ name: '套装', skus: [{ specName: '默认', price: 8000 }] }); const l = (await s.erp('GET', '/stock')).items, id = (sku) => l.find((i) => i.sku === sku).id;
  s.C = id(c.skus[0].id); s.B = id(b.skus[0].id); s.csku = c.skus[0].id; s.bsku = b.skus[0].id; s.A = s.items.A; await s.erp('POST', '/docs/in', { k: k(), lines: [{ item: s.C, qty: 30, amount: 3000 }] }); await s.erp('PUT', `/items/${s.B}`, { kit: [{ item: s.A, qty: 2 }, { item: s.C, qty: 1 }] });
  await s.erp('POST', `/pack/${s.E}`, { k: k(), shelf: true, lines: [{ item: s.A, qty: 20 }, { item: s.C, qty: 10 }] }); for (const [sku, n] of [[s.a, 20], [s.csku, 10], [s.bsku, 10]]) { s.app.db.run('DELETE FROM event_skus WHERE event_id=? AND sku_id=?', s.E, sku); s.app.db.run('INSERT INTO event_skus(event_id,sku_id,stock) VALUES(?,?,?)', s.E, sku, n); } s.net = (sku) => one(s.app.db, 'SELECT stock FROM event_skus WHERE event_id=? AND sku_id=?', s.E, sku); return s;
}

test('提前付以后的费用：钱今天就走，费用算在那几天；跨月、改、删、日报和月报都一致', async (t) => {
  const s = await shop(t), { db } = s.app, acc = s.acc.bank, b0 = await s.bal('bank'), from = day(20), to = day(50), body = { name: '摊位费', amount: 100001, income: false, event: s.E, from, to, note: '' };
  const r = await s.erp('POST', '/spends', { ...body, account: acc }); assert.equal(await s.bal('bank'), b0 - 100001);
  assert.equal(one(db, 'SELECT COALESCE(SUM(amount),0) FROM fin_moves WHERE account_id=? AND day>?', acc, day()), 0, '账户今天就减'); assert.equal((await s.report()).total.net, 0, '今天的净利不受影响');
  const days = (await s.erp('GET', `/report?from=${from}&to=${to}&by=day`)), total = days.total; assert.equal(total.cost.spend, 100001); assert.equal(total.net, -100001); assert.equal(days.rows.length, 31, '每天都摊到');
  const { share } = await import('../src/domain/books.js'), sp = { from, to, amount: 100001 }; for (const x of days.rows) assert.equal(x.spent, share(sp, x.k), '和日报同一天一分不差 ' + x.k); s.sound();
  const r2 = await s.erp('POST', '/spends', { ...body, id: r.id, amount: 50000, from: day(3), to: day(3), account: acc }); assert.equal(await s.bal('bank'), b0 - 50000); assert.equal(one(db, 'SELECT COALESCE(SUM(amount),0) FROM fin_moves WHERE day>=? AND cat=?', from, 'spend'), 0); assert.equal(r2.id, r.id);
  await s.erp('DELETE', `/spends/${r.id}`); assert.equal(await s.bal('bank'), b0); assert.equal(one(db, "SELECT COALESCE(SUM(amount),0) FROM fin_moves WHERE cat IN ('spend','prepaid')"), 0); s.sound();
  for (const income of [false, true]) { const x = await s.admin('POST', '/api/admin/spends', { ...body, income, from: day(5), to: day(5) }); assert.equal(x.status, 200, x.text); } assert.equal(one(db, "SELECT COALESCE(SUM(amount),0) FROM fin_moves WHERE cat='prepaid'"), 0);
});
test('跨月、跨锁账的费用：每天和日报一样；锁了的月份不动', async (t) => {
  const s = await shop(t), { db } = s.app, { share } = await import('../src/domain/books.js'); db.run("UPDATE ops SET day=?, at=? WHERE k='opening'", day(-70), Date.now() - 70 * 864e5); s.app.erp.conf.set({ opened: Date.now() - 70 * 864e5 }); const sp = { name: '年费', amount: 100000, income: false, event: 0, from: day(-45), to: day(-5), note: '' };
  const { id } = await s.erp('POST', '/spends', { ...sp, account: s.acc.bank }); const rows = async () => Object.fromEntries((await s.erp('GET', `/report?from=${day(-60)}&to=${day()}&by=day`)).rows.map((x) => [x.k, x.spent])), a = await rows(); for (let i = -45; i <= -5; i++) assert.equal(a[day(i)], share(sp, day(i)), day(i));
  const month = day(-45).slice(0, 7); await s.erp('PUT', '/lock', { month }); const before = one(db, 'SELECT COALESCE(SUM(amount),0) FROM fin_moves WHERE day LIKE ?', month + '%'); await s.erp('POST', '/spends', { ...sp, id, amount: 90000, account: s.acc.bank }); assert.equal(one(db, 'SELECT COALESCE(SUM(amount),0) FROM fin_moves WHERE day LIKE ?', month + '%'), before); assert.equal((await s.erp('GET', `/report?from=${day(-60)}&to=${day()}&by=day`)).total.spent, 90000); s.sound();
  const books = (await s.admin('GET', `/api/admin/books?day=${day()}`)).json.report, x = await rows(); for (const d of books.days) assert.equal(d.spent - d.other, x[d.day] || 0, '锁账以后日报也要和月报一样 ' + d.day);
});
test('套装送人、补寄、换货：减里面的单件；网上能下的件数跟着，撤销也对', async (t) => {
  const s = await kit(t), n = (sku) => s.net(sku), was = [s.a, s.csku, s.bsku].map(n), at = (i) => s.at(i, 'event'); assert.deepEqual([at(s.A), at(s.C)], [20, 10]);
  const g = (await s.erp('POST', `/field/${s.E}/gift`, { k: k(), lines: [{ sku: s.bsku, qty: 2 }] })); assert.deepEqual([at(s.A), at(s.C), at(s.B)], [16, 8, 0]); assert.deepEqual([s.a, s.csku, s.bsku].map(n), [was[0] - 4, was[1] - 2, was[2] - 2]); s.sound();
  await s.erp('DELETE', `/field/${s.E}/gift/${g.id}`); assert.deepEqual([at(s.A), at(s.C), at(s.B)], [20, 10, 0]); assert.deepEqual([s.a, s.csku, s.bsku].map(n), was);
  const o = await s.sell(s.one(1)), ref = ['order', o.json.order.id], w2 = [s.a, s.csku, s.bsku].map(n);
  for (const kind of ['resend', 'swap']) { const x = (await s.erp('POST', '/after', { k: k(), kind, ref, out: [{ item: s.B, qty: 1 }], ...(kind === 'swap' && { back: [{ item: s.A, qty: 1 }] }) })).after, d = kind === 'swap' ? 1 : 0; assert.deepEqual([at(s.A), at(s.C), at(s.B)], [17 + d, 9, 0], kind); assert.deepEqual([s.a, s.csku, s.bsku].map(n), [w2[0] - 2 + d, w2[1] - 1, w2[2] - 1]); await s.erp('DELETE', `/after/${x.id}`); assert.deepEqual([at(s.A), at(s.C), at(s.B)], [19, 10, 0]); assert.deepEqual([s.a, s.csku, s.bsku].map(n), w2); } s.sound();
});
test('套装现场卖掉、撤回：单件网上能下的件数也跟着', async (t) => {
  const s = await kit(t), was = [s.a, s.csku, s.bsku].map(s.net), r = await s.sell([{ skuId: s.bsku, qty: 2, price: 8000 }]); assert.equal(r.status, 200, r.text); assert.deepEqual([s.a, s.csku, s.bsku].map(s.net), [was[0] - 4, was[1] - 2, was[2] - 2]); await s.admin('POST', `/api/admin/orders/${r.json.order.id}/undo-pickup`, {}); assert.deepEqual([s.a, s.csku, s.bsku].map(s.net), was); s.sound();
});
test('收摊时套装写成丢了、送人：也拆成单件，撤销收摊回到原样', async (t) => {
  const s = await kit(t), was = [s.a, s.csku, s.bsku].map(s.net), x = await s.erp('POST', `/field/${s.E}/close`, { k: k(), sure: true, counts: [{ item: s.B, base: 0, seen: 0 }, { item: s.A, base: 20, seen: 19 }, { item: s.B, base: 3, seen: 1 }].slice(1), why: { [s.B]: 'lost', [s.A]: 'gift' } }); assert.deepEqual([s.at(s.A, 'event'), s.at(s.C, 'event'), s.at(s.B, 'event')], [15, 8, 0]); s.sound();
  await s.erp('POST', `/field/close/${x.doc.id}/undo`, {}); assert.deepEqual([s.at(s.A, 'event'), s.at(s.C, 'event'), s.at(s.B, 'event')], [20, 10, 0]); assert.deepEqual([s.a, s.csku, s.bsku].map(s.net), was); s.sound();
});
test('一单里单件和含它的套装：全退以后，画师、手续费、货主一分不欠', async (t) => {
  const s = await kit(t), p = await person(s, '画师', ['artist']), roy = (await s.erp('POST', '/terms', { kind: 'royalty', person: p, item: s.A, mode: 'each', value: 300 })).term.id;
  const o = await s.sell([{ skuId: s.a, qty: 1, price: 4500 }, { skuId: s.bsku, qty: 1, price: 8000 }]); assert.equal(o.status, 200, o.text); assert.equal(owed(s, roy), -900); const ref = ['order', o.json.order.id], l = (await s.erp('GET', `/after/order/${ref[1]}`)); assert.deepEqual(l.lines.find((x) => x.item === s.A).qty, 3);
  await s.erp('POST', '/after', { k: k(), kind: 'back', ref, amount: 4000, back: [{ item: s.A, qty: 2 }] }); await s.erp('POST', '/after', { k: k(), kind: 'back', ref, amount: l.total - 4000, back: [{ item: s.A, qty: 1 }, { item: s.C, qty: 1 }] }); assert.equal(owed(s, roy), 0); assert.deepEqual([look(s, s.A).qty, look(s, s.A).cost, look(s, s.A).cogs], [50, 50000, 0]); s.sound();
});
test('先卖后到货，再撤：件数和成本都回到原样', async (t) => {
  const s = await shop(t), A = s.items.A, r = await s.sell(s.one(3)); await s.erp('POST', '/docs/in', { k: k(), lines: [{ item: A, qty: 10, amount: 10000 }], money: { account: s.acc.bank } }); await s.erp('POST', `/pack/${s.E}`, { k: k(), lines: [{ item: A, qty: 10 }] }); assert.deepEqual(look(s, A), { qty: 7, cost: 7000, sold: 3, cogs: 3000, loose: 0 });
  await s.admin('POST', `/api/admin/orders/${r.json.order.id}/undo-pickup`, {}); assert.deepEqual(look(s, A), { qty: 10, cost: 10000, sold: 0, cogs: 0, loose: 0 }); s.sound(); assert.equal((await s.report()).total.cogs, 0);
});
test('先卖后到货：部分退货、补运费、盘点、搬走以后再退，成本都对', async (t) => {
  const s = await shop(t), A = s.items.A, r = await s.sell(s.one(4)), ref = ['order', r.json.order.id]; const inn = await s.erp('POST', '/docs/in', { k: k(), lines: [{ item: A, qty: 10, amount: 10000 }], money: { account: s.acc.bank } }); await s.erp('POST', `/pack/${s.E}`, { k: k(), lines: [{ item: A, qty: 10 }] });
  const ev = s.app.db.get('SELECT id FROM wh_places WHERE event_id=?', s.E).id, main = s.app.db.get("SELECT id FROM wh_places WHERE kind='main'").id; await s.erp('POST', '/docs/move', { k: k(), from: ev, to: main, lines: [{ item: A, qty: 6 }] });
  const a1 = (await s.erp('POST', '/after', { k: k(), kind: 'back', ref, amount: 4500, back: [{ item: A, qty: 1 }], place: main })).after; assert.deepEqual(look(s, A), { qty: 7, cost: 7000, sold: 3, cogs: 3000, loose: 0 }); s.sound();
  await s.erp('POST', '/docs/count', { k: k(), from: main, lines: [{ item: A, base: 6, seen: 5 }] }); assert.equal(look(s, A).cost, 6000); s.sound(); await s.erp('DELETE', `/after/${a1.id}`); assert.deepEqual([look(s, A).qty, look(s, A).cost, look(s, A).cogs], [5, 5000, 4000]); s.sound();
  await s.admin('POST', `/api/admin/orders/${ref[1]}/undo-pickup`, {}); assert.deepEqual([look(s, A).qty, look(s, A).cost, look(s, A).cogs, look(s, A).loose], [9, 9000, 0, 0]); s.sound(); void inn;
});
test('卖了以后才来运费账单，再撤、再退：补进去的运费跟着回来', async (t) => {
  const s = await shop(t), A = s.items.A, p = await person(s, '工厂', ['factory']), b = (await s.erp('POST', '/buys', { kind: 'mass', person: p, order: true, lines: [{ item: A, qty: 10, amount: 10000 }] })).buy; await s.erp('POST', `/buys/${b.id}/receive`, { k: k(), lines: [{ i: 0, good: 10 }] }); await s.erp('POST', `/pack/${s.E}`, { k: k(), lines: [{ item: A, qty: 5 }] });
  const r = await s.sell(s.one(3)), cur = (await s.erp('GET', '/buys?kind=mass')).buys.find((x) => x.id === b.id); await s.erp('PUT', `/buys/${b.id}`, { ...cur, ship: 1001 }); assert.deepEqual([look(s, A).cost + look(s, A).cogs, look(s, A).cogs], [11001, 3300]); await s.admin('POST', `/api/admin/orders/${r.json.order.id}/undo-pickup`, {}); assert.deepEqual(look(s, A), { qty: 10, cost: 11001, sold: 0, cogs: 0, loose: 0 }); s.sound();
});
test('一单跨了两批货：退回来的回到各自那一批', async (t) => {
  const s = await shop(t), A = s.items.A; for (const c of [1000, 6000]) await s.erp('POST', '/docs/in', { k: k(), lines: [{ item: A, qty: 2, amount: c }], money: { account: s.acc.bank } }); await s.erp('POST', `/pack/${s.E}`, { k: k(), lines: [{ item: A, qty: 4 }] });
  const r = await s.sell(s.one(3)), ref = ['order', r.json.order.id], lots = () => s.app.db.all('SELECT lot_id AS l, SUM(qty) AS q, SUM(cost) AS c FROM wh_moves WHERE item_id=? GROUP BY lot_id ORDER BY lot_id', A).map((x) => [Number(x.q), Number(x.c)]); assert.deepEqual(lots(), [[0, 0], [1, 3000]]);
  await s.erp('POST', '/after', { k: k(), kind: 'back', ref, amount: 100, back: [{ item: A, qty: 1 }] }); assert.deepEqual(lots(), [[0, 0], [2, 6000]]); await s.erp('POST', '/after', { k: k(), kind: 'back', ref, amount: 100, back: [{ item: A, qty: 2 }] }); assert.deepEqual(lots(), [[2, 1000], [2, 6000]]); s.sound();
});
test('分很多次退款：货主、画师、手续费按累计算，退完正好是 0', async (t) => {
  const s = await shop(t, { qty: 50, cost: 100 }), p = await person(s, '货主', ['owner', 'artist']), ag = (await s.erp('POST', '/terms', { kind: 'agent', person: p, mode: 'rate', value: 3333 })).term.id, ro = (await s.erp('POST', '/terms', { kind: 'royalty', person: p, item: s.items.A, mode: 'rate', value: 3333 })).term.id; await s.erp('PUT', `/items/${s.items.B}`, { term: ag });
  for (const seed of [1, 2, 3]) {
    const o = await s.sell([{ skuId: s.a, qty: 1, price: 4500 }, { skuId: s.b, qty: 3, price: 1000 }], { total: 7001 }), ref = ['order', o.json.order.id], ids = []; let left = 7001; for (let i = 0; i < 5; i++) { ids.push((await s.erp('POST', '/after', { k: k(), kind: 'refund', ref, amount: seed })).after.id); left -= seed; }
    if (seed === 2) { await s.erp('DELETE', `/after/${ids[1]}`); left += seed; } await s.erp('POST', '/after', { k: k(), kind: 'back', ref, amount: 1500, back: [{ item: s.items.B, qty: 2 }] }); left -= 1500; await s.erp('POST', '/after', { k: k(), kind: 'refund', ref, amount: left }); assert.deepEqual([owed(s, ag), owed(s, ro)], [0, 0], `每次 ${seed} 分`);
  } s.sound();
});
test('套装不能当单件进货、还给货主、盘点', async (t) => { const s = await kit(t), p = await person(s, '工厂', ['factory']); for (const [m, u, b] of [['POST', '/buys', { kind: 'mass', person: p, order: true, lines: [{ item: s.B, qty: 5, amount: 100 }] }], ['POST', '/docs/count', { k: k(), lines: [{ item: s.B, base: 0, seen: 2 }] }]]) assert.equal((await s.admin(m, E + u, b)).status, 400, u); });
