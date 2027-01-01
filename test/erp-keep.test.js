/* 备份再还原：每张表一行不差。四种账号在没填过数、记着、暂停三种情况下：该能用的都能用，成本和余额谁也看不到 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as k } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../src/run.js';
import { createApp } from '../src/app.js';
import { TABLES } from '../src/db/transfer.js';
import { boot, day, PASS, PNG } from './helpers.js';
import { dbUrl, dropDb } from './db.js';

const nap = (ms) => new Promise((r) => setTimeout(r, ms)), E = '/api/admin/erp';
/** 把经营后台各处都用一点：期初、进货、装箱、卖、退、企划、往来、代卖、费用、标记、没公开的文件 */
async function use(call, ev) {
  const ok = async (m, u, b) => { const r = await call(m, u, b); assert.equal(r.status, 200, `${m} ${u} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
  const p = (await ok('POST', '/api/admin/products', { name: '立牌', description: '', images: [], status: 'on', sort: 0, offAt: Date.now() + 9e8, events: [ev], skus: [{ specName: 'A', price: 1000, stock: { [ev]: 50 } }, { specName: 'B', price: 2000, stock: {} }] })).product, b = await ok('GET', E + '/begin'), [A, B] = ['A', 'B'].map((n) => b.items.find((i) => i.spec === n).id), acc = Object.fromEntries(b.accounts.map((a) => [a.kind, a.id]));
  await ok('POST', E + '/begin', { k: k(), lines: [{ item: A, seen: 80, base: 0, cost: 333 }] }); await ok('POST', E + '/begin', { k: k(), accounts: [{ id: acc.bank, real: 900000, base: 0 }] }); await ok('POST', E + '/docs/in', { k: k(), lines: [{ item: B, qty: 30, amount: 10000 }], money: { account: acc.bank } }); await ok('POST', `${E}/pack/${ev}`, { k: k(), lines: [{ item: A, qty: 40 }, { item: B, qty: 9 }] });
  const sell = async (i, qty) => (await ok('POST', '/api/admin/booth', { eventId: ev, idempotencyKey: k(), pay: 'wechat', items: [{ skuId: p.skus[i].id, qty, price: p.skus[i].price }] })).order, o = await sell(0, 3); await sell(1, 2); await ok('POST', E + '/after', { k: k(), kind: 'refund', ref: ['order', o.id], amount: 77 });
  const who = (await ok('POST', E + '/people', { name: '小鹿', kinds: ['artist'] })).person.id; await ok('POST', E + '/projects', { name: '夏', state: 'idea', works: [{ name: '抱枕', plan: 9 }] }); await ok('POST', E + '/terms', { kind: 'royalty', person: who, item: B, mode: 'rate', value: 1000 }); const sp = (await ok('POST', E + '/spends', { name: '摊位费', amount: 30000, income: false, event: ev, from: day(), to: day(1), note: '', account: acc.bank })); void sp; await ok('POST', E + '/templates', { kind: 'pack', name: '常用', data: { lines: [{ item: A, qty: 5 }], gear: [] } }); return { p, A, B, acc, o };
}
test('备份、清空、还原：库里每张表每一行都和备份时一样，还原以后对账照样全对', { timeout: 120000 }, async (t) => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'keep-')); let app, n = 0; const h = await run({ port: 0, host: '127.0.0.1', dataDir, dbUrl: dbUrl(dataDir), backupDir: dataDir + '-bk', adminPassword: PASS, withSeed: false, forceChange: false, create: (o) => { n++; return (app = createApp(o)); } }), base = `http://127.0.0.1:${h.port}`; let ck = '';
  t.after(async () => { await h.close().catch(() => {}); await dropDb(dataDir); for (const d of [dataDir, dataDir + '-bk']) rmSync(d, { recursive: true, force: true }); });
  const call = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { Cookie: ck, ...(b && { 'Content-Type': 'application/json' }) }, body: b && JSON.stringify(b) }), s = await r.text(); let json = null; try { json = JSON.parse(s); } catch { /* 不是 JSON */ } return { status: r.status, json, headers: r.headers }; }, login = async () => { const r = await call('POST', '/api/admin/login', { user: 'admin', password: PASS }); assert.equal(r.status, 200); ck = r.headers.getSetCookie()[0].split(';')[0]; };
  await login(); const ev = (await call('POST', '/api/admin/events', { name: '场', status: 'on', accepting: true })).json.event.id; await use(call, ev); await nap(300);
  const db = () => h.app?.db || app?.db, SKIP = new Set(['sessions', 'audit', 'faults', 'vitals', 'meta', 'outbox', 'tokens']), dump = () => Object.fromEntries(TABLES.filter((x) => !SKIP.has(x)).map((x) => [x, db().all(`SELECT * FROM ${x}`).map((r) => JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)))).sort()])); assert.ok(db(), '拿得到数据库');
  assert.equal((await call('POST', '/api/admin/backup')).status, 200); const was = dump(), filled = Object.entries(was).filter(([, l]) => l.length).map(([x]) => x); for (const x of ['ops', 'wh_moves', 'fin_moves', 'wh_lots', 'erp_marks', 'af_refunds', 'st_terms', 'pj_projects']) assert.ok(filled.includes(x), x + ' 里要有东西，不然等于没测');
  const name = (await call('GET', '/api/admin/backup')).json.list[0].name; await call('DELETE', '/api/admin/events/' + ev); await call('POST', E + '/people', { name: '后来加的', kinds: ['shop'] }); assert.notDeepEqual(dump(), was);
  await call('POST', '/api/admin/restore/from', { name }); for (let i = 0; ; i++) { const s = (await call('GET', '/api/admin/restore')).json.restore.step; if (s === 'ready') break; assert.ok(s !== 'error' && i < 300, s); await nap(50); } assert.equal((await call('POST', '/api/admin/restore/apply', { password: PASS })).status, 200); for (let i = 0; i < 200; i++) { await nap(100); if (!h.busy && (await fetch(base + '/healthz').catch(() => null))?.ok) break; }
  const now = dump(); for (const x of Object.keys(was)) assert.deepEqual(now[x], was[x], x + ' 和备份时不一样'); await login(); assert.equal((await call('POST', E + '/check', {})).json.check.ok, true);
});
test('四种账号 × 没填过数、记着、暂停：能看的页都打得开，卖货照常，成本和余额一个字不露', { timeout: 120000 }, async (t) => {
  const { Router } = await import('../src/lib/http.js'), seen = [], add = Router.prototype.add; Router.prototype.add = function (m, p, h, role = 'admin') { seen.push([m, p, role]); return add.call(this, m, p, h, role); }; let s; try { s = await boot(t); } finally { Router.prototype.add = add; }
  const RANK = { staff: 1, lead: 2, admin: 3, super: 4 }, who = { super: s.admin }; for (const role of ['staff', 'lead', 'admin']) { const { link } = (await s.admin('POST', '/api/admin/users', { username: 'u-' + role, name: role, events: [s.E], role })).json, c = s.client(); assert.equal((await c('POST', '/api/admin/reset', { token: link.path.split('#')[1], password: 'team-Pass-77' })).status, 200); who[role] = await s.login('u-' + role, 'team-Pass-77'); }
  const gets = seen.filter(([m, p]) => m === 'GET' && p.startsWith('/api/admin/') && !/stream|export|restore|\.(xlsx|docx|csv)|far|:(?!event)/.test(p)), BAD = /"(cost|unit|balance|cogs|gross|net|worth|stockValue|left_cost|dues|net_rate)":(?!null|0\b|\[\]|\{\})/; assert.ok(gets.length > 40);
  const p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 90 }] }), look = async (tag) => {
    for (const [role, call] of Object.entries(who)) {
      for (const [, u, need] of gets) { if (RANK[role] < RANK[need]) continue; const r = await call('GET', u.replace(':event', s.E)); assert.ok(r.status < 400 || r.status === 400 || (r.status === 404 && /:|code/.test(u)), `${tag} ${role} ${u} ${r.status} ${r.text.slice(0, 200)}`); if (role !== 'super') assert.ok(!BAD.test(r.text), `${tag} ${role} 看到了钱：${u} ${BAD.exec(r.text)?.[0]}`); }
      const o = await call('POST', '/api/admin/booth', { eventId: s.E, idempotencyKey: k(), pay: 'cash', items: [{ skuId: p.skus[0].id, qty: 1, price: 1000 }] }); assert.equal(o.status, 200, `${tag} ${role} 开单 ${o.text}`); const w = (await s.order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }])).json.order, id = s.app.db.get('SELECT id FROM orders WHERE order_no=?', w.orderNo).id, g = await call('POST', `/api/admin/orders/${id}/pickup`, { version: 1 }); assert.equal(g.status, 200, `${tag} ${role} 取货 ${g.text}`); assert.equal((await call('POST', `/api/admin/orders/${id}/undo-pickup`, {})).status, 200, `${tag} ${role} 撤回`);
    }
  };
  await look('没填过数'); assert.equal(s.app.db.get('SELECT COUNT(*) AS n FROM ops').n, 0); await use(s.admin, s.E); await look('记着'); assert.ok(s.app.db.get('SELECT COUNT(*) AS n FROM ops').n > 10); assert.equal((await s.admin('PUT', E + '/conf', { on: false })).status, 200); const n = s.app.db.get('SELECT COUNT(*) AS n FROM ops').n; await look('暂停'); assert.equal(s.app.db.get('SELECT COUNT(*) AS n FROM ops').n, n, '暂停时一笔也不记'); assert.equal((await s.admin('PUT', E + '/conf', { on: true })).status, 200);
  for (let i = 0; i < 100; i++) { if (s.app.db.get("SELECT COUNT(*) AS n FROM ops WHERE kind='sale'").n > n) break; await nap(30); } assert.equal((await s.admin('POST', E + '/check', {})).json.check.ok, true, '恢复以后自己补上，对账全对'); void PNG;
});
