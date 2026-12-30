/* 前台和后台在同一个浏览器里共用一份本机存储：名字撞了会互相写坏。出过一次事：开单页占了商店的 booth，开过单的设备全都下不了单 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { boot, code } from './helpers.js';
import { randomUUID } from 'node:crypto';

const keys = (dir) => { const out = new Set(); for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) { if (!f.isFile() || !f.name.endsWith('.js') || /vendor/.test(f.parentPath)) continue; const s = readFileSync(f.parentPath + '/' + f.name, 'utf8'); for (const m of s.matchAll(/store\.(?:set)\('([^']+)'|\bKEY = '([^']+)'/g)) out.add(m[1] || m[2]); } return out; };
test('前台、后台存东西用的名字不重', () => { const a = keys('public/js'), b = keys('private/js'); assert.ok(a.has('booth') && a.has('carts') && b.has('till') && b.has('away')); assert.deepEqual([...a].filter((k) => b.has(k)), []); });
test('下单时带着奇怪的摊位码钥匙：没开「只有扫码能下单」就照样成；开了就说清楚，不报错', async (t) => {
  const s = await boot(t), p = await s.product({ skus: [{ specName: 'A', price: 1000 }] }), buy = (boothKey) => s.guest('POST', '/api/orders', { eventId: s.E, idempotencyKey: randomUUID(), items: [{ skuId: p.skus[0].id, qty: 1, price: 1000 }], boothKey }), odd = [{ 1: { goods: [] } }, [], 5, null, true, 'x'.repeat(300), { 1: { goods: Array.from({ length: 400 }, (_, i) => ({ skuId: i, name: '还缓存着旧页面的设备' + i })) } }];
  for (const k of odd) assert.equal((await buy(k)).status, 201, JSON.stringify(k)?.slice(0, 20)); const { boothKey } = await s.rules({ boothOn: true }); for (const k of odd) assert.equal(code(await buy(k)), 'BOOTH_ONLY'); assert.equal((await buy(boothKey)).status, 201);
});
