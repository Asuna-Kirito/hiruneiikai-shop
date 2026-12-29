/* 编辑主页里不常点、但点了不能出错的地方 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, DESK, nap, SAFARI } from './helpers.js';

const SKIP = { skip: SAFARI && '编辑器在 Edge 里测' };
async function open(s) {
  const p = await s.adminPage('#/home', { viewport: { width: 1500, height: 900 } }); await p.waitForSelector('[data-act=lay]'); await p.click('[data-act=lay]'); await p.waitForSelector('[data-box="hero.name"]', { timeout: 15000 }); await nap(1800);
  return { p, shown: (k) => p.locator(`[data-box="${k}"]`).count(), dev: async (i) => { await p.click(`[data-s="${i}"]`); await nap(700); }, site: async () => (await s.admin('GET', '/settings')).site, save: async () => { await p.click('.lay [data-k=save]'); await p.waitForSelector('.toast:has-text("保存了")'); await nap(300); } };
}

test('显示开关：关掉一个只影响这个设备；手机上默认收起来的社团介绍能打开；复位都回来', SKIP, async (t) => {
  const s = await boot(t, { context: DESK }); await s.event({ name: '春季展', city: '成都', booth: 'B07', startsOn: day(9), endsOn: day(9) }); const { p, shown, dev, site, save } = await open(s), flip = async (k) => { await p.click(`[data-pick="${k}"]`); await p.click('.lay-form .sw'); await nap(350); };
  await flip('hero.tagline'); assert.equal(await shown('hero.tagline'), 0); assert.equal(await shown('hero.intro'), 1); await dev(1); assert.equal(await shown('hero.tagline'), 1, '小笔记本不受影响'); await dev(3); assert.equal(await shown('hero.intro'), 0, '手机上有下一场时默认收起来'); await flip('hero.intro'); assert.equal(await shown('hero.intro'), 1); await save(); await dev(0); await save();
  const at = async (viewport) => { const c = await s.context({ viewport }), q = await c.newPage(); await q.goto(s.base + '/'); await q.waitForSelector('.soonest'); await nap(1200); const r = await q.evaluate(() => ['.rib', '.intro'].map((x) => { const e = document.querySelector('#hero ' + x); return !!e.getClientRects().length && getComputedStyle(e).visibility === 'visible'; })); await c.close(); return r; };
  assert.deepEqual(await at({ width: 1920, height: 1080 }), [false, true]); assert.deepEqual(await at({ width: 390, height: 844 }), [true, true]); assert.deepEqual(await at({ width: 360, height: 640 }), [true, false]);
  await flip('hero.tagline'); assert.equal(await shown('hero.tagline'), 1); await p.click('.lay-box0 summary'); await flip('hero.en'); await p.click('[data-k=reset]'); await nap(400); assert.equal(await shown('hero.en'), 1); await save(); assert.equal((await site()).place.pc, undefined, '复位后不留东西');
});
test('名字清空会还原；背景能换、能撤销；一个字没改时不能存；键盘撤销到底也不出错', SKIP, async (t) => {
  const s = await boot(t, { context: DESK }), { p, site, save } = await open(s), was = await site(); assert.ok(await p.isDisabled('.lay [data-k=save]'));
  await p.click('[data-pick="hero.name"]'); await p.fill('.lay-form [data-t]', ''); await p.keyboard.press('Tab'); await p.waitForSelector('.toast:has-text("不能空着")'); await nap(300); assert.equal(await p.inputValue('.lay-form [data-t]'), was.name);
  await p.evaluate(async () => { const { uploadAll } = await import('/admin/js/upload.js'), c = Object.assign(document.createElement('canvas'), { width: 800, height: 500 }); c.getContext('2d').fillRect(0, 0, 800, 500); await uploadAll([new File([await new Promise((r) => c.toBlob(r))], 'bg.png', { type: 'image/png' })], true); });
  await p.click('.lay-box0 summary'); await p.click('[data-k=bg]'); await p.click('.picker .fm-i .pict'); await p.click('.picker .btn:not([disabled]):has-text("用")'); await p.waitForSelector('.picker', { state: 'detached' }); await nap(400); await save(); assert.match((await site()).slides[0].image, /^\/uploads\//);
  await p.click('.lay-over', { position: { x: 5, y: 5 } }); for (let i = 0; i < 6; i++) { await p.keyboard.press('Control+z'); await nap(120); } assert.ok(await p.isDisabled('.lay [data-k=undo]')); assert.ok(await p.isVisible('[data-box="hero.name"]')); await save(); assert.deepEqual((await site()).slides, was.slides);
});
test('两个人同时改：后存的会被问，选用我的能存上，编辑器不丢东西', SKIP, async (t) => {
  const s = await boot(t, { context: DESK }), { p, site } = await open(s); await p.click('[data-pick="hero.tagline"]'); await p.fill('.lay-form [data-t]', '我改的'); await p.keyboard.press('Tab');
  const x = await s.admin('GET', '/settings'); await s.admin('PUT', '/site', { ...x.site, seen: x.seen.site, notice: '别人改的' }); await p.click('.lay [data-k=save]'); await p.waitForSelector('.ask:has-text("刚刚也改了")'); await p.click('.ask [value=no]'); await nap(400); assert.ok(await p.isVisible('.lay')); assert.notEqual((await site()).tagline, '我改的'); await p.click('.lay [data-k=save]'); await p.click('.ask [value=ok]'); await p.waitForSelector('.toast:has-text("保存了")'); assert.equal((await site()).tagline, '我改的');
});
