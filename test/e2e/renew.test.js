/* 网站发了新版：开着的旧页面自己换；正忙的时候先等着；不会反复刷新 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, nap, PHONE } from './helpers.js';
test('发了新版：没人动就自己刷新一次，只一次；开着弹窗、刚点过的先等，关了再换；购物车还在', async (t) => {
  const s = await boot(t, { context: { ...PHONE, serviceWorkers: 'block' } }); await s.product(); const p = s.page; let loads = 0, build = ''; p.on('load', () => loads++);
  await p.route('**/api/sync*', async (r) => { const x = await r.fetch(), j = await x.json(); if (build) j.build = build; await r.fulfill({ response: x, json: j }); });
  await s.shop(); await nap(1500); assert.equal(loads, 1, '没有新版不刷'); await s.add(); build = 'new-1'; loads = 0; await p.click('.tile a'); await p.waitForSelector('#sheet[open]'); await p.evaluate(() => dispatchEvent(new Event('online'))); await nap(8000); assert.equal(loads, 0, '开着弹窗不刷'); await p.keyboard.press('Escape'); await s.closed(); await nap(7500); assert.equal(loads, 1, '关了以后换'); assert.deepEqual(await s.cart(), [1]);
  await nap(5000); assert.equal(loads, 1, '只换一次');
});
