/* 端到端 + 异常场景测试：用真浏览器模拟顾客和摊主会遇到的各种状况。
   只在开发机上跑：npm install 后 npm run test:e2e（使用本机已装的 Edge，换浏览器设 E2E_CHANNEL=chrome） */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createApp } from '../src/app.js';

let browser;
before(async () => { browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || 'msedge' }); });
after(() => browser.close());
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function boot(t, { context = PHONE } = {}) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
  const start = (port) => new Promise((ok) => { const a = createApp({ dataDir, adminPassword: 'pw', withSeed: false }); a.server.listen(port, '127.0.0.1', () => ok(a)); });
  const s = { app: await start(0) };
  const port = s.app.server.address().port;
  s.base = `http://127.0.0.1:${port}`;
  s.stop = () => s.app.close();
  s.start = async () => { s.app = await start(port); };
  const login = await fetch(s.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"user":"admin","password":"pw"}' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  s.admin = async (method, url, body) => (await fetch(s.base + '/api/admin' + url, { method, headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) })).json();
  s.orders = async () => (await s.admin('GET', '/orders')).orders;
  s.product = async (o = {}) => (await s.admin('POST', '/products', { name: '立牌', description: '', category: '', images: [], status: 'on', sort: 0, skus: [{ specName: '默认', price: 1000 }], ...o })).product;
  const ctxs = [], errors = [];
  s.context = async (o = context) => {
    const c = await browser.newContext(o);
    ctxs.push(c);
    c.on('weberror', (e) => errors.push(e.error().message));
    return c;
  };
  s.ctx = await s.context();
  s.page = await s.ctx.newPage();
  s.shop = async (hash = '', page = s.page) => { await page.goto(s.base + '/shop' + hash); await page.waitForSelector('.tile, .empty'); };
  s.adminPage = async (hash) => {
    const c = await s.context({ viewport: { width: 1280, height: 850 } }), [n, v] = cookie.split('=');
    await c.addCookies([{ name: n, value: v, url: s.base }]);
    const p = await c.newPage();
    await p.goto(s.base + '/admin' + hash);
    return p;
  };
  s.cart = (page = s.page) => page.evaluate(() => JSON.parse(localStorage.cart || '{"items":[]}').items.map((i) => i.qty));
  t.after(async () => {
    await Promise.all(ctxs.map((c) => c.close()));
    await s.app.close();
    rmSync(dataDir, { recursive: true, force: true });
    assert.deepEqual(errors, [], '页面不应有未捕获的脚本错误');
  });
  return s;
}
const code = (p) => p.locator('.code').textContent();

test('正常流程：加购 → 下单 → 刷新后取件码还在 → 摊主取件后实时变化', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  await s.page.click('.quick');
  await s.page.click('.tabs a[href="#/cart"]');
  await s.page.fill('#label', '小林');
  await s.page.click('[data-act=submit]');
  await s.page.waitForSelector('.code');
  const [o] = await s.orders();
  assert.equal(await code(s.page), o.pickupCode);
  assert.equal(o.customerLabel, '小林');
  await s.page.reload();
  await s.page.waitForSelector('.code');
  assert.equal(await code(s.page), o.pickupCode);
  await s.admin('POST', `/orders/${o.id}/pickup`, { version: 1 });
  await s.page.waitForSelector('.shut .code');
});

test('疯狂连点提交按钮：只有一单', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  await s.page.click('.quick');
  await s.page.click('.tabs a[href="#/cart"]');
  await s.page.waitForSelector('[data-act=submit]');
  await s.page.evaluate(() => { for (let i = 0; i < 15; i++) document.querySelector('[data-act=submit]').click(); });
  await s.page.waitForSelector('.code');
  assert.equal((await s.orders()).length, 1);
});

test('订单已到服务器但手机没收到回应，接着刷新：自动找回，不会多单', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  await s.page.click('.quick');
  await s.page.click('.tabs a[href="#/cart"]');
  await s.page.route('**/api/orders', async (r) => { await r.fetch(); await r.abort(); });
  await s.page.click('[data-act=submit]');
  await nap(300);
  await s.page.unroute('**/api/orders');
  await s.page.reload();
  await s.page.waitForSelector('.code');
  const list = await s.orders();
  assert.equal(list.length, 1);
  assert.equal(await code(s.page), list[0].pickupCode);
  assert.deepEqual(await s.cart(), []);
});

test('网络时断时续：自动重发；一直不通则保留购物车，再点一次成功', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  await s.page.click('.quick');
  await s.page.click('.tabs a[href="#/cart"]');
  let n = 0;
  await s.page.route('**/api/orders', (r) => (++n <= 3 ? r.abort() : r.continue()));
  await s.page.click('[data-act=submit]');
  await s.page.waitForSelector('.toast.err');
  assert.equal(n, 3);
  assert.deepEqual(await s.cart(), [1]);
  await s.page.click('[data-act=submit]:not([disabled])');
  await s.page.waitForSelector('.code');
  assert.equal((await s.orders()).length, 1);
});

test('离线：有提示、不丢购物车，恢复后能下单', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  await s.page.click('.quick');
  await s.page.click('.tabs a[href="#/cart"]');
  await s.page.waitForSelector('[data-act=submit]');
  await s.ctx.setOffline(true);
  await s.page.waitForSelector('.net:not([hidden])', { state: 'attached' });
  await s.page.click('[data-act=submit]');
  await s.page.waitForSelector('.toast.err');
  await s.ctx.setOffline(false);
  await s.page.waitForSelector('.net[hidden]', { state: 'attached' });
  await s.page.click('[data-act=submit]');
  await s.page.waitForSelector('.code');
});

test('服务器重启：页面自动重连并拿到新价格', async (t) => {
  const s = await boot(t);
  const p = await s.product();
  await s.shop();
  await s.stop();
  await nap(500);
  await s.start();
  await s.admin('PUT', '/products/' + p.id, { ...p, skus: [{ id: p.skus[0].id, specName: '默认', price: 2300 }] });
  await s.page.waitForFunction(() => document.querySelector('.tile .num').textContent.includes('23'), null, { timeout: 15000 });
});

test('长连接被拦：自动改用轮询，仍能看到新商品', async (t) => {
  const s = await boot(t);
  await s.page.route('**/api/events', (r) => r.abort());
  await s.product();
  await s.shop();
  await s.product({ name: '新色纸' });
  await s.page.waitForFunction(() => document.querySelectorAll('.tile').length === 2, null, { timeout: 24000 });
});

test('刷新和返回键：购物车、已打开的抽屉、看图弹层', async (t) => {
  const s = await boot(t);
  const p = await s.product({ skus: [{ specName: 'A', price: 1000 }, { specName: 'B', price: 2000 }] });
  await s.shop();
  await s.page.click('.quick'); // 多规格：打开详情让人选
  await s.page.click('.sku >> nth=1');
  await s.page.click('[data-act=add]');
  await s.page.reload();
  await s.page.waitForSelector('.info h1');
  assert.deepEqual(await s.cart(), [1]);
  await s.page.click('.sheet [data-act=close]');
  await s.page.waitForSelector('.sheet', { state: 'hidden' });
  assert.equal(await s.page.locator('.quick.has').count(), 1);
  await s.page.click(`.tile a[href$="/p/${p.id}"]`);
  await s.page.click('[data-act=zoom]');
  await s.page.waitForSelector('.lb');
  await s.page.goBack();
  await s.page.waitForSelector('.lb', { state: 'detached' });
  assert.ok(await s.page.locator('.info h1').isVisible(), '返回键先关看图，不关详情');
  await s.page.goBack();
  await s.page.waitForSelector('.sheet', { state: 'hidden' });
  assert.match(s.page.url(), /\/shop/);
});

test('快速开关抽屉不会卡死', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  for (const h of ['#/cart', '#/', '#/orders', '#/', '#/p/1', '#/cart', '#/', '#/p/1']) { await s.page.evaluate((x) => { location.hash = x; }, h); await nap(60); }
  await nap(600);
  assert.ok(await s.page.locator('.info h1').isVisible());
  await s.page.keyboard.press('Escape');
  await s.page.waitForSelector('.sheet', { state: 'hidden' });
  await s.page.click('.quick');
  assert.deepEqual(await s.cart(), [1]);
});

test('改价：先弹确认，点“再看看”不下单，确认后按新价成交', async (t) => {
  const s = await boot(t);
  const p = await s.product();
  await s.shop();
  await s.page.click('.quick');
  await s.page.click('.tabs a[href="#/cart"]');
  await s.admin('PUT', '/products/' + p.id, { ...p, skus: [{ id: p.skus[0].id, specName: '默认', price: 1550 }] });
  await s.page.waitForSelector('.warn-t.ok');
  await s.page.click('[data-act=submit]');
  await s.page.click('.ask [value=no]');
  assert.equal((await s.orders()).length, 0);
  await s.page.click('[data-act=submit]:not([disabled])');
  await s.page.click('.ask [value=ok]');
  await s.page.waitForSelector('.code');
  assert.equal((await s.orders())[0].totalAmount, 1550);
});

test('两人抢最后一件：后者看到售罄，一键移除，可撤销', async (t) => {
  const s = await boot(t);
  const p = await s.product({ skus: [{ specName: '默认', price: 1000, stock: 1 }] });
  await s.product({ name: '另一件' });
  const other = await (await s.context()).newPage();
  for (const page of [s.page, other]) { await s.shop('', page); await page.click(`.quick[data-id="${p.id}"]`); await page.click('.tabs a[href="#/cart"]'); await page.waitForSelector('[data-act=submit]'); }
  await Promise.all([s.page, other].map((x) => x.click('[data-act=submit]').catch(() => {})));
  await nap(1500);
  assert.equal((await s.orders()).length, 1);
  const loser = (await s.page.locator('.code').count()) ? other : s.page;
  await loser.click('[data-act=fix]');
  await loser.waitForSelector('.sheet .empty');
  assert.deepEqual(await s.cart(loser), []);
  await loser.click('.toast button');
  await loser.waitForSelector('.line');
  assert.deepEqual(await s.cart(loser), [1]);
});

test('正在看的商品被下架、被删除', async (t) => {
  const s = await boot(t);
  const p = await s.product();
  await s.shop('#/p/' + p.id);
  await s.page.waitForSelector('[data-act=add]');
  await s.admin('PATCH', `/products/${p.id}/status`, { status: 'off' });
  await s.page.waitForFunction(() => document.querySelector('#sfoot').textContent.includes('已下架'));
  await s.admin('DELETE', '/products/' + p.id);
  await s.page.reload();
  await s.page.waitForFunction(() => document.querySelector('#sbody').textContent.includes('不存在'));
});

test('数量狂点封顶 99；减到 0 是移除', async (t) => {
  const s = await boot(t);
  await s.admin('PUT', '/rules', { ...(await s.admin('GET', '/settings')).rules, maxQty: 99 });
  await s.product();
  await s.shop();
  await s.page.click('.quick');
  await s.page.click('.tabs a[href="#/cart"]');
  await s.page.waitForSelector('.line');
  await s.page.evaluate(() => { for (let i = 0; i < 130; i++) document.querySelector('.line [data-d="1"]').click(); });
  assert.deepEqual(await s.cart(), [99]);
  await s.page.evaluate(() => { for (let i = 0; i < 99; i++) document.querySelector('.line [data-d="-1"]')?.click(); });
  await s.page.waitForSelector('.sheet .empty');
  assert.deepEqual(await s.cart(), []);
});

test('本地数据损坏、浏览器禁止存储：页面照常能下单', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  await s.page.evaluate(() => { localStorage.cart = '{坏的'; localStorage.orders = '"x"'; localStorage.editing = '{"items":3}'; localStorage.sent = '[]'; });
  await s.shop('#/orders');
  await s.page.goto(s.base + '/shop#/%E0%A4%A'); await s.page.reload(); await s.page.waitForSelector('.tile');
  const blocked = await s.context();
  await blocked.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } }); });
  const page = await blocked.newPage();
  await s.shop('', page);
  await page.click('.quick');
  await page.click('.tabs a[href="#/cart"]');
  await page.click('[data-act=submit]');
  await page.waitForSelector('.code');
});

test('两个标签页同时开：购物车同步', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  const b = await s.ctx.newPage();
  await s.shop('', b);
  await b.click('.quick');
  await s.page.waitForSelector('.quick.has');
});

test('换手机找回；输错有提示；清除本机记录', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  await s.page.click('.quick'); await s.page.click('.tabs a[href="#/cart"]'); await s.page.click('[data-act=submit]'); await s.page.waitForSelector('.code');
  const [o] = await s.orders();
  const page = await (await s.context()).newPage();
  await s.shop('#/find', page);
  await page.fill('[name=no]', o.orderNo.toLowerCase());
  await page.fill('[name=code]', o.pickupCode === '0000' ? '0001' : '0000');
  await page.click('#find .btn');
  await page.waitForFunction(() => document.querySelector('.err').textContent);
  await page.fill('[name=code]', o.pickupCode);
  await page.click('#find .btn');
  await page.waitForSelector('.code');
  await page.evaluate(() => { location.hash = '#/orders'; });
  await page.click('[data-act=forget]');
  await page.click('.ask [value=ok]');
  await page.waitForSelector('.sheet .empty');
});

test('改单：原购物车不受影响；改到一半被取件会退回并提示', async (t) => {
  const s = await boot(t);
  const p = await s.product();
  await s.product({ name: '色纸' });
  await s.shop();
  await s.page.click(`.quick[data-id="${p.id}"]`); await s.page.click('.tabs a[href="#/cart"]'); await s.page.click('[data-act=submit]'); await s.page.waitForSelector('.code');
  const [o] = await s.orders();
  await s.page.click('.sheet [data-act=close]'); await s.page.waitForSelector('.sheet', { state: 'hidden' });
  await s.page.click('.quick >> nth=0');
  await s.page.evaluate((n) => { location.hash = '#/order/' + n; }, o.orderNo);
  await s.page.click('[data-act=edit]');
  await s.page.click('.line [data-d="1"]');
  await s.page.click('[data-act=submit]:not([disabled])');
  await s.page.waitForSelector('.code');
  assert.equal((await s.orders())[0].totalAmount, 2000);
  assert.deepEqual(await s.cart(), [1], '改单不动原来的购物车');
  await s.page.click('[data-act=edit]');
  await s.page.click('.line [data-d="1"]');
  await s.admin('POST', `/orders/${o.id}/pickup`, { version: 2 });
  await s.page.click('[data-act=submit]:not([disabled])');
  await s.page.waitForSelector('.shut .code');
  assert.ok(await s.page.locator('#editing').isHidden());
});

test('恶意内容不会执行；图片 404 用占位图', async (t) => {
  const s = await boot(t);
  await s.product({ name: '<img src=x onerror=window.hacked=1>', description: '<script>window.hacked=1</script>', category: '"><b>', images: ['/uploads/' + '0'.repeat(32) + '.png'] });
  await s.shop('#/p/1');
  await s.page.waitForSelector('.info h1');
  await nap(400);
  assert.equal(await s.page.evaluate(() => window.hacked), undefined);
  assert.match(await s.page.locator('.tile img').getAttribute('src'), /placeholder/);
});

test('主页：后台发布后实时更新；改名后标题换成文字', async (t) => {
  const s = await boot(t);
  await s.page.goto(s.base + '/');
  await s.page.waitForSelector('#name svg');
  const { site } = await s.admin('GET', '/settings');
  await s.admin('PUT', '/site', { ...site, circleName: '新名字', tagline: '新的副标题' });
  await s.page.waitForFunction(() => document.querySelector('#tagline').textContent === '新的副标题' && document.querySelector('#name').textContent === '新名字');
});

test('别人下单后库存直接推送，手机不重新拉商品', async (t) => {
  const s = await boot(t);
  const p = await s.product({ skus: [{ specName: '默认', price: 1000, stock: 3 }] });
  await s.shop('#/p/' + p.id);
  await s.page.waitForFunction(() => document.querySelector('.left')?.textContent.includes('剩 3'));
  let hits = 0;
  s.page.on('request', (r) => { if (r.url().endsWith('/api/catalog')) hits++; });
  await fetch(s.base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idempotencyKey: 'x'.repeat(20), items: [{ skuId: p.skus[0].id, qty: 2, price: 1000 }] }) });
  await s.page.waitForFunction(() => document.querySelector('.left')?.textContent.includes('剩 1'));
  assert.equal(hits, 0);
});

test('摊位码：直接打开不能下单，扫码打开可以，刷新后仍有效', async (t) => {
  const s = await boot(t);
  await s.product();
  const { rules } = await s.admin('GET', '/settings');
  const { rules: r } = await s.admin('PUT', '/rules', { ...rules, boothOn: true });
  await s.shop();
  await s.page.click('.quick'); await s.page.click('.tabs a[href="#/cart"]'); await s.page.click('[data-act=submit]');
  await s.page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('二维码'));
  await s.page.goto(s.base + '/shop?k=' + r.boothKey); await s.page.waitForSelector('.tile');
  assert.ok(!s.page.url().includes(r.boothKey), '密钥不留在地址栏');
  await s.page.reload(); await s.page.waitForSelector('.tile');
  await s.page.click('.tabs a[href="#/cart"]'); await s.page.click('[data-act=submit]');
  await s.page.waitForSelector('.code');
});

test('限购、收藏、排序、搜索', async (t) => {
  const s = await boot(t);
  await s.product({ name: '贵的', limit: 2, skus: [{ specName: '默认', price: 9000 }] });
  await s.product({ name: '便宜的', skus: [{ specName: '默认', price: 100 }] });
  await s.shop();
  await s.page.selectOption('#sort', 'high');
  assert.equal(await s.page.locator('.tile h3').first().textContent(), '贵的');
  for (let i = 0; i < 4; i++) await s.page.locator('.quick').first().click();
  assert.deepEqual(await s.cart(), [2]);
  await s.page.locator('.fav').first().click();
  await s.page.reload(); await s.page.waitForSelector('.tile');
  await s.page.click('.chip[data-c="♥"]');
  assert.equal(await s.page.locator('.tile').count(), 1);
  await s.page.click('.chip[data-c=""]');
  await s.page.fill('#q', '便宜');
  assert.equal(await s.page.locator('.tile').count(), 1);
});

test('后台：数据页随新订单刷新；同来源一键批量取消', async (t) => {
  const s = await boot(t);
  const p = await s.product();
  const buy = (i) => fetch(s.base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idempotencyKey: 'spam-spam-spam-' + i, items: [{ skuId: p.skus[0].id, qty: 1, price: 1000 }] }) });
  await buy(1);
  const a = await s.adminPage('#/stats');
  await a.waitForFunction(() => document.querySelector('.nums b')?.textContent === '1');
  await buy(2); await buy(3);
  await a.waitForFunction(() => document.querySelector('.nums b')?.textContent === '3');
  await a.evaluate(() => { location.hash = '#/orders'; });
  await a.locator('.pick input').first().click();
  await a.click('[data-act=sel-src]');
  await a.click('[data-act=bulk]'); await a.click('.ask [value=ok]');
  await a.waitForSelector('.none');
  assert.ok((await s.orders()).every((o) => o.status === 'cancelled'));
});

test('各种屏幕：没有横向滚动，按钮不小于 44px', async (t) => {
  const s = await boot(t);
  for (let i = 0; i < 10; i++) await s.product({ name: '名字特别特别特别长的一件制品' + i, category: i % 2 ? '纸制品' : '周边' });
  const { promo } = await s.admin('GET', '/settings');
  await s.admin('PUT', '/promo', { ...promo, qqGroupNo: '123456789012' });
  for (const [w, h] of [[320, 568], [360, 740], [390, 844], [844, 390], [744, 1133], [820, 1180], [1180, 820], [1366, 1024], [1920, 1080]]) {
    const p = await (await s.context({ viewport: { width: w, height: h } })).newPage();
    for (const u of ['/', '/shop', '/shop#/p/1', '/shop#/cart', '/shop#/find']) {
      await p.goto(s.base + u); if (u.includes('#')) await p.reload();
      await nap(700); // 等弹窗动画放完再量
      const r = await p.evaluate(() => ({
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        tiny: [...document.querySelectorAll('button, a, input')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height < 43.5 && !e.closest('.toast'); }).map((e) => e.outerHTML.slice(0, 90)),
      }));
      assert.ok(r.over <= 0, `${w}x${h} ${u} 横向溢出 ${r.over}px`);
      assert.deepEqual(r.tiny, [], `${w}x${h} ${u}`);
    }
    await p.close();
  }
});

test('后台：输入取件码直达并取件，可撤回', async (t) => {
  const s = await boot(t);
  await s.product();
  await s.shop();
  const p = await s.adminPage('');
  await p.waitForSelector('#q');
  await s.page.click('.quick'); await s.page.click('.tabs a[href="#/cart"]'); await s.page.click('[data-act=submit]'); await s.page.waitForSelector('.code');
  await p.waitForSelector('.card.new');
  await p.fill('#q', await code(s.page));
  await p.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  await p.click('[data-act=o-pickup]');
  await s.page.waitForSelector('.shut .code');
  await p.click('.toast button');
  await s.page.waitForSelector('.slip:not(.shut) .code');
});

test('后台：编辑到一半刷新能恢复；期间卖掉的库存不会被写回去', async (t) => {
  const s = await boot(t);
  const pr = await s.product({ skus: [{ specName: '默认', price: 1000, stock: 10 }] });
  const p = await s.adminPage('#/products/' + pr.id);
  await p.fill('#pe [name=name]', '改了一半');
  await s.shop(); await s.page.click('.quick'); await s.page.click('.tabs a[href="#/cart"]'); await s.page.click('[data-act=submit]'); await s.page.waitForSelector('.code');
  await p.reload();
  await p.waitForSelector('#pe [name=name]');
  assert.equal(await p.inputValue('#pe [name=name]'), '改了一半');
  await p.click('#pe [data-k=save]');
  await p.waitForSelector('#pe', { state: 'detached' });
  const [now] = (await s.admin('GET', '/products')).products;
  assert.equal(now.name, '改了一半');
  assert.equal(now.skus[0].stock, 9);
});

test('后台：填错有提示；主页改动刷新后还在；登录失效回到登录页', async (t) => {
  const s = await boot(t);
  const p = await s.adminPage('#/products/new');
  await p.click('#pe [data-k=save]');
  await p.waitForSelector('.toast.err');
  await p.fill('#pe [name=name]', '甲'); await p.fill('#pe [data-n=price]', '1.234');
  await p.click('#pe [data-k=save]');
  await p.waitForFunction(() => document.querySelector('.toast').textContent.includes('小数'));
  await p.fill('#pe [data-n=price]', '12.5'); await p.click('#pe [data-k=save]');
  await p.waitForSelector('.row');
  assert.equal((await s.admin('GET', '/products')).products[0].skus[0].price, 1250);

  p.on('dialog', (d) => d.accept());
  await p.evaluate(() => { location.hash = '#/home'; });
  await p.fill('[name=tagline]', '草稿');
  await p.waitForFunction(() => document.querySelector('#pv').contentDocument.querySelector('#tagline')?.textContent === '草稿');
  await p.reload();
  await p.waitForFunction(() => document.querySelector('[name=tagline]')?.value === '草稿');
  assert.notEqual((await s.admin('GET', '/settings')).site.tagline, '草稿', '没点发布就不该上线');
  await p.click('[data-act=s-save]');
  await p.waitForSelector('.savebar', { state: 'hidden' });
  assert.equal((await s.admin('GET', '/settings')).site.tagline, '草稿');

  await p.context().clearCookies();
  await p.evaluate(() => { location.hash = '#/orders'; });
  await p.waitForSelector('[name=password]');
});

test('后台：拖动排序后前台顺序跟着变', async (t) => {
  const s = await boot(t);
  await s.product({ name: '甲' }); await s.product({ name: '乙' });
  await s.shop();
  const p = await s.adminPage('#/products');
  const g = p.locator('.grip');
  const a = await g.nth(0).boundingBox(), b = await g.nth(1).boundingBox();
  await p.mouse.move(a.x + 20, a.y + 20); await p.mouse.down(); await p.mouse.move(b.x + 20, b.y + 10, { steps: 8 }); await p.mouse.move(b.x + 20, b.y + 34, { steps: 4 }); await p.mouse.up();
  await s.page.waitForFunction(() => document.querySelector('.tile h3').textContent === '甲');
});

/* ---- 以下是独立体验审查发现的问题，逐条留测试防止复发 ---- */
test('鼠标停在订单上时，新订单不会让卡片挪位；移开后自动刷新', async (t) => {
  const s = await boot(t);
  const p = await s.product();
  const buy = (i) => fetch(s.base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idempotencyKey: 'hover-hover-hover-' + i, items: [{ skuId: p.skus[0].id, qty: 1, price: 1000 }] }) });
  await buy(1);
  const a = await s.adminPage('');
  await a.waitForSelector('.card');
  const first = await a.locator('.card .c').first().textContent();
  await a.locator('[data-act=o-pickup]').first().hover();
  await buy(2);
  await a.waitForSelector('.pill');
  assert.equal(await a.locator('.card .c').first().textContent(), first);
  await a.mouse.move(5, 5);
  await a.waitForFunction(() => document.querySelectorAll('.card').length === 2);
});

test('别的商品卖出时，不打断正在滑的图，也不丢焦点', async (t) => {
  const s = await boot(t);
  const fake = (n) => '/uploads/' + String(n).repeat(32) + '.png';
  const a = await s.product({ images: [fake(1), fake(2), fake(3)] });
  const b = await s.product({ name: '别的', skus: [{ specName: '默认', price: 1000, stock: 5 }] });
  await s.shop('#/p/' + a.id);
  await s.page.waitForSelector('.shots');
  await s.page.evaluate(() => { const e = document.querySelector('.shots'); e.dataset.same = '1'; e.scrollLeft = 200; });
  await fetch(s.base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idempotencyKey: 'swipe-swipe-swipe-1', items: [{ skuId: b.skus[0].id, qty: 5, price: 1000 }] }) });
  await s.page.waitForSelector('#list .tile.out');
  assert.equal(await s.page.locator('.shots[data-same]').count(), 1);
});

test('首屏按钮在常见手机上不用滚就能看到；横屏有导航', async (t) => {
  const s = await boot(t);
  await s.product();
  for (const [w, h] of [[390, 664], [375, 667], [360, 640], [390, 844], [820, 1180]]) {
    await s.page.setViewportSize({ width: w, height: h });
    await s.page.goto(s.base + '/'); await nap(1800);
    const r = await s.page.evaluate(() => ({ btn: document.querySelector('.cta a').getBoundingClientRect().bottom, dock: document.querySelector('.dock').getBoundingClientRect().top }));
    assert.ok(r.btn <= r.dock, `${w}x${h} 按钮底 ${r.btn} 被关注卡挡住（${r.dock}）`);
  }
  await s.page.setViewportSize({ width: 667, height: 375 });
  await s.shop();
  const tab = await s.page.locator('.tabs a[href="#/cart"]').boundingBox();
  assert.ok(tab.y + tab.height <= 376);
});

test('返回键关掉确认框；去主页再回来筛选还在；收起的关注按钮不挡“＋”', async (t) => {
  const s = await boot(t);
  for (let i = 0; i < 8; i++) await s.product({ name: '制品' + i });
  await s.shop();
  await s.page.selectOption('#sort', 'low');
  await s.page.goto(s.base + '/'); await s.shop();
  assert.equal(await s.page.inputValue('#sort'), 'low');
  await s.page.click('[data-promo=toggle]');
  const hit = await s.page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 40) {
      scrollTo(0, y); await new Promise((r) => requestAnimationFrame(r));
      const f = document.querySelector('.promo-open').getBoundingClientRect();
      for (const q of document.querySelectorAll('.quick')) { const b = q.getBoundingClientRect(); if (b.left < f.right && b.right > f.left && b.top < f.bottom && b.bottom > f.top) return y; }
    }
    return -1;
  });
  assert.equal(hit, -1);
  await s.page.evaluate(() => scrollTo(0, 0));
  await s.page.locator('.quick').first().click();
  await s.page.click('.tabs a[href="#/cart"]'); await s.page.click('[data-act=submit]'); await s.page.waitForSelector('.code');
  await s.page.click('[data-act=cancel]'); await s.page.waitForSelector('.ask');
  await s.page.goBack();
  await s.page.waitForSelector('.ask', { state: 'detached' });
  assert.equal((await s.orders())[0].status, 'pending');
});

test('连按两次 Esc 后页面还能滚动', async (t) => {
  const s = await boot(t, { context: { viewport: { width: 1280, height: 800 } } });
  await s.product();
  await s.shop();
  for (let i = 0; i < 5; i++) {
    await s.page.locator('.tile a').first().click(); await s.page.waitForSelector('.sheet[open]'); await nap(450);
    await Promise.all([s.page.keyboard.press('Escape'), s.page.keyboard.press('Escape')]);
    await nap(500);
    assert.deepEqual(await s.page.evaluate(() => [document.documentElement.style.overflow, document.querySelector('#sheet').open]), ['', false]);
    if (!s.page.url().includes('/shop')) await s.shop();
  }
});

test('点导航在主页和商店之间来回换页：动画都播完，没有报错', async (t) => {
  const s = await boot(t, { context: { viewport: { width: 1280, height: 800 } } }); // boot 结束时会断言没有未捕获错误
  await s.product();
  await s.ctx.addInitScript(() => addEventListener('pagereveal', (e) => { window.vt = !!e.viewTransition; }));
  await s.page.goto(s.base + '/');
  for (let i = 0; i < 5; i++) {
    for (const sel of ['#nav a[href^="/shop"]', '#nav a[href="/"]']) {
      const from = s.page.url();
      await s.page.click(sel);
      await s.page.waitForURL((u) => u.href !== from);
      await nap(700);
      assert.equal(await s.page.evaluate(() => window.vt), true, `第 ${i + 1} 轮 ${sel} 没有换页动画`);
    }
  }
});
