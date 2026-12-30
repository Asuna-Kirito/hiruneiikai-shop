/* 摊主自己的手机：后台和商店在同一个浏览器里。开过单、存坏过的，照样能逛、能买、能取 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, DESK, nap, PHONE } from './helpers.js';
for (const [name, view] of [['电脑', DESK], ['手机', PHONE]]) test(`${name}：同一个浏览器里先用后台各页，再去商店下单、改单、取货`, async (t) => {
  const s = await boot(t, { context: view }); for (let i = 0; i < 80; i++) await s.product({ name: '名字比较长的商品 ' + i, skus: [{ specName: '规格甲', price: 1000, stock: 9 }] });
  const p = await s.adminPage('#/orders', view), q = await p.context().newPage(); await p.click('[data-act=till-open]'); await p.waitForSelector('dialog.till .tl'); await p.click('dialog.till [data-add] >> nth=0'); await p.click('dialog.till [data-pay=cash]'); await p.waitForSelector('.toast:has-text("现金 收")'); for (const h of ['products', 'events', 'stats', 'posts', 'home', 'media', 'users', 'settings', 'backup', 'me']) { await p.goto(s.base + '/admin#/' + h); await p.waitForSelector('.head h1'); await nap(120); }
  await p.evaluate(() => { localStorage.booth = JSON.stringify({ 1: { at: 1, goods: Array.from({ length: 300 }, (_, i) => ({ skuId: i, name: '已经存坏的' + i })) } }); }); // 用过那一版的设备就是这样
  await q.goto(s.base + '/shop'); await q.waitForSelector('#list .tile'); await s.buy(q); const [o] = await s.orders('?status=pending'); assert.equal(o.totalAmount, 1000); assert.equal(await q.evaluate(() => localStorage.getItem('booth')), null, '坏的清掉了');
  await p.bringToFront(); await p.goto(s.base + '/admin#/orders'); await p.fill('#q', o.pickupCode); await nap(1500); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/same.png' }); await p.click('.card [data-act=o-pickup]', { timeout: 6000 }); await p.waitForSelector('.toast:has-text("已取货")'); assert.equal((await s.orders('?status=pending')).length, 0);
  await p.click('[data-act=till-open]'); await p.waitForSelector('dialog.till .tl'); await q.bringToFront(); await q.goto(s.base + '/shop'); await q.waitForSelector('#list .tile'); await s.buy(q); assert.equal((await s.orders('?status=pending')).length, 1, '再开一次单，还是能买');
});
