/* 主页：首屏、商品带、关注、页脚、反馈、换页 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, DESK, nap, PHONE } from './helpers.js';

const at = (p) => p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.belt-run')).transform).e);

test('商品带一直往左走；鼠标放上停，移开继续；拖着走不会误点', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; for (let i = 0; i < 4; i++) await s.product({ name: 'x' + i });
  await p.goto(s.base + '/'); await p.waitForSelector('.belt .tile'); await p.evaluate(() => document.querySelector('.belt').scrollIntoView({ block: 'center' })); await nap(900);
  const a = await at(p); await nap(500); assert.ok(await at(p) < a - 8, '在走');
  const b = await p.locator('.belt-view').boundingBox(), x = b.x + b.width / 2, y = b.y + 100; await p.mouse.move(x, y); await nap(800); const c = await at(p); await nap(400); assert.ok(Math.abs(await at(p) - c) < 1, '停住');
  await p.mouse.down(); await p.mouse.move(x - 160, y, { steps: 8 }); await p.mouse.up(); await nap(300); assert.equal(new URL(p.url()).pathname, '/', '拖动不算点击'); assert.ok(Math.abs(await at(p) - c) > 60);
  await nap(1500); await p.mouse.move(x, 5); await nap(900); const d = await at(p); await nap(500); assert.notEqual(await at(p), d);
  assert.ok(await p.evaluate(() => document.querySelector('.belt-run').getBoundingClientRect().right > innerWidth), '右边不留空');
});

test('关注：点了才出二维码；QQ 答错晃一下、答对给群号；没设置的说明白', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page;
  await p.goto(s.base + '/'); await p.click('.door.taobao'); await p.waitForSelector('.toast:has-text("还没开")');
  await s.admin('PUT', '/follow', { taobao: { url: 'https://shop1.taobao.com/' }, pdd: {}, qq: { no: '123456789', question: '她最喜欢做什么', answers: ['睡觉'] } });
  await p.waitForFunction(() => document.querySelector('.door.qq small')?.textContent === '答题进群'); assert.ok(!(await p.content()).includes('123456789')); assert.equal(await p.locator('.qr-img').count(), 0);
  const moved = await p.evaluate(async () => { const d = document.querySelector('.door'); d.scrollIntoView({ block: 'center', behavior: 'instant' }); const y = scrollY; d.click(); await new Promise((r) => setTimeout(r, 400)); return [y > 100, scrollY - y]; });
  assert.deepEqual(moved, [true, 0], '开弹窗时背后的页面不能跳'); await p.waitForSelector('.pop svg.qr-img'); await s.ctx.route(/taobao/, (r) => r.fulfill({ body: 'ok' })); const [w] = await Promise.all([s.ctx.waitForEvent('page'), p.click('.pop .btn')]); assert.match(w.url(), /shop1\.taobao/); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' });
  await p.click('.door.qq'); await p.fill('.pop input', '吃'); await p.keyboard.press('Enter'); await p.waitForSelector('.pop .err:has-text("不对")'); await p.fill('.pop input', '睡觉'); await p.keyboard.press('Enter'); await p.waitForSelector('.group:has-text("123456789")');
  await p.keyboard.press('Escape'); await p.click('.door.qq'); await p.waitForSelector('.group');
});

test('首屏：介绍和设定图一屏放得下，没有“逛商店”按钮；后台一发布就更新', async (t) => {
  const s = await boot(t); await s.product(); await s.event({ name: '春季展', city: '成都', startsOn: day(9) });
  for (const o of [PHONE, DESK, { viewport: { width: 1920, height: 1080 } }]) {
    const p = await (await s.context(o)).newPage(); await p.goto(s.base + '/'); await p.waitForSelector('.dates li'); const h = o.viewport.height;
    for (const q of ['#name svg', '#intro', '#kv']) { const b = await p.locator(q).boundingBox(); assert.ok(b.y >= 0 && b.y + b.height <= h, `${h} ${q}`); }
    assert.equal(await p.locator('.hero a.btn').count(), 0); assert.match(await p.textContent('.dates'), /春季展/);
  }
  const p = s.page, { site } = await s.admin('GET', '/settings'); await p.goto(s.base + '/'); await p.waitForSelector('#name svg'); await s.admin('PUT', '/site', { ...site, circleName: '新名字', intro: '新介绍' });
  await p.waitForFunction(() => document.querySelector('#name').textContent === '新名字' && document.querySelector('#intro').textContent === '新介绍');
});

test('页脚：版权、说明页、找回订单、加入社团；反馈写到一半关掉不丢', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product();
  for (const u of ['/', '/shop']) { await p.goto(s.base + u); assert.match(await p.textContent('.foot-end'), /©[\s\S]*Blue Archive/); await p.click('#foot [data-page=join]'); await p.waitForSelector('.pop.doc h2:has-text("加入社团")'); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' }); }
  await p.goto(s.base + '/?page=privacy'); await p.waitForSelector('.pop.doc'); await p.goBack().catch(() => {}); await p.goto(s.base + '/');
  await p.click('.fb-open'); await p.fill('.pop textarea', '点了没反应'); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' }); await p.click('#foot [data-feedback]'); assert.equal(await p.inputValue('.pop textarea'), '点了没反应');
  await p.click('.pop .btn'); await p.waitForSelector('.toast:has-text("收到了")'); assert.equal((await s.admin('GET', '/feedback')).feedback[0].body, '点了没反应');
  await p.click('#foot a:has-text("找回订单")'); await p.waitForSelector('.findbox');
});

test('主页和商店来回换：动画播完、没有报错；链接带到对应分区', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product({ links: { taobao: 'https://item.taobao.com/1' } }); await p.goto(s.base + '/');
  for (let i = 0; i < 6; i++) { await p.click(i % 2 ? '#nav a[href="/"]' : '#nav a[href^="/shop"]'); await p.waitForSelector(i % 2 ? '#hero' : '#list'); await nap(i * 90); }
  await p.click('#foot a:has-text("网购")'); await p.waitForSelector('.buy'); await p.click('#foot a:has-text("现场取货")'); await p.waitForSelector('#list .step');
});

test('减弱动态、动画库没加载到：内容照样完整、能下单', async (t) => {
  const s = await boot(t); await s.product(); const a = await s.context({ ...PHONE, reducedMotion: 'reduce' }), p = await a.newPage(); await s.shop('', p); await s.buy(p); await p.goto(s.base + '/'); await p.waitForSelector('.belt-view.still .tile');
  const b = await s.context(PHONE); await b.route('**/vendor/*.min.js', (r) => r.abort()); const q = await b.newPage(); await q.goto(s.base + '/'); await q.waitForSelector('.belt .tile'); await s.shop('', q); await s.buy(q, 'b@b.com'); assert.equal((await s.orders()).length, 2);
});
