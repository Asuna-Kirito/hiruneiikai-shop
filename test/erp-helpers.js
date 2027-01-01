/* 经营后台的测试公用 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { boot, day } from './helpers.js';
import { checkAll } from '../src/erp/check.js';

export const E = '/api/admin/erp';
/** 开好账的一套：一件商品 A 45 元，总仓 300 件，每件成本 11.55 */
export async function shop(t, { cost = null, qty = 0, ...o } = {}) {
  const s = await boot(t, o), { admin, app: { db } } = s, call = async (m, u, b) => { const r = await admin(m, E + u, b); assert.equal(r.status, 200, `${m} ${u} ${r.text.slice(0, 400)}`); return r.json; }; s.erp = call;
  s.p = await s.product({ name: '立牌', skus: [{ specName: 'A', price: 4500 }, { specName: 'B', price: 1000 }] }); await call('PUT', '/conf', { on: true }); const o1 = await call('GET', '/open'); s.items = Object.fromEntries(o1.items.map((i) => [i.spec, i.id])); s.acc = Object.fromEntries(o1.accounts.map((a) => [a.kind, a.id]));
  await call('POST', '/open', { lines: qty ? [{ item: s.items.A, qty, cost }] : [], accounts: [{ id: s.acc.bank, amount: 1000000 }], dues: [] }); await new Promise((r) => setTimeout(r, 30));
  s.sell = (items, over = {}) => admin('POST', '/api/admin/booth', { eventId: s.E, idempotencyKey: randomUUID(), pay: 'wechat', items, ...over }); s.a = s.p.skus[0].id; s.b = s.p.skus[1].id; s.one = (qty = 1) => [{ skuId: s.a, qty, price: 4500 }];
  s.at = (item, place) => db.get('SELECT COALESCE(SUM(m.qty),0) n FROM wh_moves m JOIN wh_places p ON p.id=m.place_id WHERE m.item_id=? AND p.kind=?', item, place).n; s.bal = async (kind) => (await call('GET', '/accounts')).accounts.filter((a) => a.kind === kind).reduce((n, a) => n + a.balance, 0); s.report = (q = '') => call('GET', `/report?from=${day(-3)}&to=${day()}${q}`);
  s.sound = () => { const c = checkAll(db); assert.deepEqual(c.wrong, []); }; return s;
}
