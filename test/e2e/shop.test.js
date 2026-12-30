/* 逛、加购、数量、筛选、页码、看图 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, DESK, nap, PHONE } from './helpers.js';

const val = (p, sel) => p.locator(sel).inputValue();

test('数量三处永远一致：卡片加到 2，关掉详情再打开还是 2，侧栏也是 2', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page;
  const x = await s.product();
  await s.shop();
  await s.add(); await p.click('#list .step [data-act=inc]');
  assert.deepEqual(await s.cart(), [2]);
  assert.equal(await val(p, '#cart .step input'), '2');
  for (let i = 0; i < 2; i++) {
    await p.click('#list .tile h3'); await p.waitForSelector('.rows .step input');
    assert.equal(await val(p, '.rows .step input'), '2');
    if (!i) { await p.click('.rows [data-act=inc]'); await p.click('.rows [data-act=dec]'); }
    await p.keyboard.press('Escape'); await s.closed();
  }
  await p.click('#cart .step [data-act=inc]');
  assert.equal(await val(p, `#list .tile[data-pid="${x.id}"] .step input`), '3', '在侧栏改，卡片跟着变');
});

test('数量可以手填：超了按最多的来，乱填恢复原样，填 0 移除并可撤销', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page;
  await s.product({ skus: [{ specName: '默认', price: 1000, stock: 7 }] });
  await s.shop(); await s.add();
  const box = p.locator('#cart .step input'), type = async (v) => { await box.fill(v); await box.press('Enter'); };
  await type('5'); assert.deepEqual(await s.cart(), [5]);
  await type('50'); assert.deepEqual(await s.cart(), [7]); assert.equal(await box.inputValue(), '7'); await p.waitForSelector('text=只剩 7 件');
  await type(''); assert.deepEqual(await s.cart(), [7]); assert.equal(await box.inputValue(), '7');
  await box.pressSequentially('a3b'); await box.press('Enter'); assert.ok((await s.cart())[0] <= 7);
  await type('0'); assert.deepEqual(await s.cart(), []);
  await p.click('.toast button'); assert.equal((await s.cart()).length, 1);
});

test('狂点加减：封顶不超、不会选中文字、焦点不丢', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page;
  await s.product(); await s.shop(); await s.add();
  const inc = p.locator('#cart .step [data-act=inc]');
  for (let i = 0; i < 25; i++) await inc.click({ delay: 0 });
  assert.deepEqual(await s.cart(), [20], '默认每种最多 20');
  await inc.dblclick(); await p.locator('#list .tile h3').first().dblclick({ position: { x: 5, y: 5 } }).catch(() => {});
  assert.equal(await p.evaluate(() => String(getSelection())), '');
  assert.equal(await p.evaluate(() => getComputedStyle(document.body).webkitUserSelect), 'none');
});

test('多规格：点“选规格”打开详情加减，按钮上显示总数；库存和限购都拦得住', async (t) => {
  const s = await boot(t), p = s.page;
  await s.product({ limit: 3, skus: [{ specName: 'A', price: 1000, stock: 2 }, { specName: 'B', price: 1500 }] });
  await s.shop(); await p.click('.spec'); await p.waitForSelector('#sheet[open] .rows li'); await nap(450); const rows = p.locator('#sheet .rows li');
  await rows.nth(0).locator('.add').click(); await rows.nth(0).locator('[data-act=inc]').click();
  await rows.nth(0).locator('[data-act=inc]').click(); await p.waitForSelector('text=只剩 2 件');
  await rows.nth(1).locator('.add').click(); await rows.nth(1).locator('[data-act=inc]').click(); await p.waitForSelector('text=每单最多 3 件'); await p.goBack(); await s.closed();
  assert.deepEqual(await s.cart(), [2, 1]);
  assert.equal(await p.textContent('.spec .dot'), '3');
});

test('电脑侧栏能收起再打开，刷新后记得；手机底部条点开、返回键收起', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page;
  await s.product(); await s.shop();
  await p.waitForSelector('#cart:has-text("购物车是空的")'); assert.equal(await p.textContent('.bagbox .dot'), '0'); assert.ok(await p.locator('[data-act=checkout]').isDisabled());
  await s.add(); await p.waitForSelector('#cart .line');
  await p.click('[data-act=cart-close]'); await p.waitForSelector('#carttab:not([hidden])');
  await p.reload(); await p.waitForSelector('#carttab:not([hidden])'); assert.ok(await p.locator('#cart').isHidden());
  await p.click('#carttab'); await p.waitForSelector('#cart:not([hidden]) .line');
  const m = await (await s.context(PHONE)).newPage(); await s.shop('', m); await s.add(m);
  assert.ok(await m.locator('.cart-lines').isHidden());
  await m.click('.bagbox'); await m.waitForSelector('#cart.up .line'); await m.goBack(); await m.waitForFunction(() => !document.querySelector('#cart.up'));
  assert.equal(new URL(m.url()).pathname, '/shop');
});

test('多场展会：先选在哪儿取；各场商品不同，购物车互不混', async (t) => {
  const s = await boot(t, { context: DESK, noEvent: true }), p = s.page;
  const a = await s.event({ name: '上海场', city: '上海', place: '会展中心', startsOn: day(3) }), b = await s.event({ name: '广州场', city: '广州', startsOn: day(5) });
  await s.product({ name: '都有', events: [a.id, b.id] }); await s.product({ name: '上海限定', events: [a.id] });
  await s.shop(); assert.equal(await p.locator('.shows li').count(), 2);
  await p.click('.chip[data-c="广州"]'); assert.equal(await p.locator('.shows li').count(), 1); await p.click('.chip[data-c=""]');
  await p.click('.shows button:has-text("上海场")'); await p.waitForSelector('#list'); assert.equal(await p.locator('#list .tile').count(), 2);
  await s.add();
  await p.click('[data-act=events]'); await p.click('#sheet .shows button:has-text("广州场")'); await p.waitForFunction(() => document.querySelectorAll('#list .tile').length === 1);
  assert.equal(await p.textContent('.bagbox .dot'), '0', '换一场，购物车是空的');
  await p.click('[data-act=events]'); await p.click('#sheet .shows button:has-text("上海场")'); await p.waitForSelector('#cart .line'); assert.deepEqual(await s.cart(), [1]);
  await p.goto(`${s.base}/shop?e=${b.id}#/`); await p.waitForSelector('.place b:has-text("广州场")'); assert.equal(new URL(p.url()).search, '');
});

test('网购：只列有链接的，点了打开对应店铺；没有加购按钮', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page;
  await s.product({ name: '只在现场' }); await s.product({ name: '网上有', events: [], links: { taobao: 'https://item.taobao.com/item.htm?id=1', booth: 'https://x.booth.pm/items/2' } });
  await s.ctx.route(/taobao|booth\.pm/, (r) => r.fulfill({ body: 'ok' }));
  await s.shop(); await p.click('.seg a[href*=online]'); await p.waitForSelector('.buy'); assert.equal(new URL(p.url()).pathname, '/shop/online', '有自己的网址'); assert.ok(await p.locator('#cart').isHidden());
  const w0 = await p.locator('.seg a').evaluateAll((l) => l.map((a) => Math.round(a.getBoundingClientRect().width))); assert.equal(w0[0], w0[1], '两个按钮一样宽');
  await p.goBack(); await p.waitForSelector('#list .step'); await p.goForward(); await p.waitForSelector('.buy'); await p.reload(); await p.waitForSelector('.buy');
  assert.deepEqual([await p.locator('#list .tile').count(), await p.locator('.buy').count(), await p.locator('#list .step').count()], [1, 1, 0], '一件商品只有一个按钮');
  await p.click('.buy'); await p.waitForSelector('#sheet[data-page=buy] .link.booth'); const [w] = await Promise.all([s.ctx.waitForEvent('page'), p.click('.link.taobao')]); assert.match(w.url(), /item\.taobao\.com/);
  await p.waitForSelector('.leave', { state: 'detached' });
  await p.goBack(); await s.closed(); assert.equal(new URL(p.url()).pathname, '/shop/online', '按返回键只关掉选店的框');
  await p.click('#list h3'); const [w2] = await Promise.all([s.ctx.waitForEvent('page'), p.click('.link.booth')]); assert.match(w2.url(), /booth\.pm/);
});

test('搜索、分类、排序、喜欢、翻页、跳页；去主页再回来还在原处', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page;
  for (let i = 1; i <= 45; i++) await s.product({ name: '商品' + i, category: i % 2 ? '单' : '双', sort: 100 - i, skus: [{ specName: '默认', price: i * 100 }] });
  await s.shop(); assert.equal(await p.locator('#list .tile').count(), 20);
  const first = () => p.locator('#list h3').first().textContent();
  await p.click('.pager [data-p="3"]:not(.ico)'); assert.equal(await first(), '商品41'); assert.equal(await p.locator('#list .tile').count(), 5);
  await p.click('#nav a[href="/"]'); await p.waitForSelector('#hero', { state: 'attached' }); await p.goBack(); await p.waitForSelector('#list .tile'); assert.equal(await first(), '商品41');
  await p.selectOption('#sort', 'high'); assert.equal(await first(), '商品45');
  await p.click('.chip[data-c="双"]'); assert.equal(await first(), '商品44');
  await p.fill('#q', '商品12'); assert.equal(await p.locator('#list .tile').count(), 1);
  await p.click('.fav'); await p.fill('#q', ''); await p.click('.chip[data-c="♥"]'); assert.equal(await first(), '商品12');
  await p.click('.chip[data-c=""]'); await p.fill('#q', '不存在'); await p.waitForSelector('.empty'); await p.click('[data-act=clear]'); assert.equal(await p.locator('#list .tile').count(), 20);
  for (let i = 0; i < 30; i++) await p.evaluate((n) => document.querySelector(`.pager [aria-label=${n % 2 ? '上一页' : '下一页'}]`).click(), i);
  assert.equal(await p.locator('#list .tile').count(), 20);
});

test('头部铺满整屏宽，往下滚时吸住', async (t) => {
  const s = await boot(t, { context: { viewport: { width: 1900, height: 1000 } } }), p = s.page;
  for (let i = 0; i < 24; i++) await s.product({ name: 'x' + i }); await s.shop();
  const box = async (q) => p.locator(q).boundingBox();
  for (const q of ['.band', '.tools']) { const b = await box(q); assert.ok(b.x <= 0 && b.x + b.width >= 1900, q); }
  await p.evaluate(() => scrollTo(0, 700)); await nap(100);
  assert.ok((await box('.tools')).y < 220 && (await box('.band')).y >= 60);
  const c = await box('#cart'), h = await box('#shead'); assert.ok(c.y >= h.y + h.height, '购物车在头部下面，不被压住');
});

test('看图：放大、切换、返回键只关图；详情里滑图不被别的商品卖出打断', async (t) => {
  const s = await boot(t), p = s.page;
  const a = await s.product({ images: ['/img/halo.svg', '/img/halo-soft.svg', '/img/logo.svg'] }), b = await s.product({ name: '别的', skus: [{ specName: '默认', price: 100, stock: 9 }] });
  await s.shop('#/p/' + a.id); await p.waitForSelector('.shots img');
  await p.evaluate(() => { const x = document.querySelector('.shots'); x.scrollTo({ left: x.clientWidth, behavior: 'instant' }); x.dataset.same = 1; }); await nap(100);
  await fetch(s.base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId: s.E, email: 'a@b.com', idempotencyKey: crypto.randomUUID(), items: [{ skuId: b.skus[0].id, qty: 1, price: 100 }] }) });
  await nap(900);
  assert.ok(await p.evaluate(() => document.querySelector('.shots').dataset.same && document.querySelector('.shots').scrollLeft > 100));
  await p.locator('.shots button').nth(1).click(); await p.waitForSelector('.lb[open]'); assert.match(await p.textContent('.lb p'), /2 \/ 3/);
  await p.click('.lb-next'); assert.match(await p.textContent('.lb p'), /3 \/ 3/);
  await p.goBack(); await p.waitForSelector('.lb', { state: 'detached' }); assert.ok(await p.locator('#sheet').isVisible());
});

test('快速开关弹层、连按两次 Esc，都不会卡住页面', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page, x = await s.product();
  await s.shop();
  for (let i = 0; i < 12; i++) { await p.evaluate((h) => { location.hash = h; }, i % 2 ? '#/' : '#/p/' + x.id); await nap(i * 12); }
  await p.evaluate(() => { location.hash = '#/orders'; }); await p.waitForSelector('#sheet[open] .lost');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#sheet').open && document.documentElement.style.overflow === '');
});

test('各种屏幕：没有横向滚动，能点的都不小于 40px', async (t) => {
  const s = await boot(t);
  await s.product({ name: '名字特别特别特别长的一个商品名称超出一行', category: '纸制品', skus: [{ specName: '规格名也很长很长很长的一种', price: 123456 }, { specName: 'B', price: 1 }] }); await s.product({ links: { taobao: 'https://item.taobao.com/1' } });
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [844, 390], [1024, 768], [1440, 900], [2560, 1300]]) {
    const p = await (await s.context({ viewport: { width, height }, isMobile: width < 900, hasTouch: width < 900 })).newPage();
    for (const path of ['/', '/shop', '/shop/online', '/shop#/p/1', '/shop#/orders']) {
      await p.goto(s.base + path); await p.waitForSelector(path === '/' ? '#foot p' : '#list .tile', { state: 'attached' }); if (path === '/shop') await s.add(p); await nap(450);
      const r = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('button, .btn, select, header nav a')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.sheet:not([open])') && (b.height < 40 || b.width < 34) && !e.closest('#foot'); }).map((e) => e.outerHTML.slice(0, 90)) }));
      assert.ok(r.over <= 0, `${width} ${path} 横向溢出 ${r.over}`); assert.deepEqual(r.small, [], `${width} ${path}`);
    }
    await p.context().close();
  }
});

test('存储被禁用、本地数据损坏：照常能逛能下单', async (t) => {
  const s = await boot(t); await s.product();
  const a = await s.context(); await a.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } }); });
  const p = await a.newPage(); await s.shop('', p); await s.buy(p);
  const b = await s.context(); await b.addInitScript(() => { if (location.protocol !== 'http:') return; for (const k of ['carts', 'orders', 'editing', 'sent', 'fav', 'event']) localStorage[k] = '{"x":[1,null,{"a"'; sessionStorage.shop = '???'; });
  const q = await b.newPage(); await s.shop('', q); await q.waitForSelector('#list .tile');
  const c = await s.context(); await c.addInitScript(() => { if (location.protocol !== 'http:' || localStorage.carts) return; localStorage.carts = '{"1":{"items":[{"skuId":"x","qty":-5},null,7]}}'; localStorage.orders = '{"a":1}'; localStorage.sent = '[1]'; });
  const r = await c.newPage(); await s.shop('', r); await s.buy(r);
  assert.equal((await s.orders()).length, 2);
});

test('恶意内容不会执行；图片坏了用占位图', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page, x = '<img src=x onerror=alert(1)>';
  p.on('dialog', () => assert.fail('脚本被执行了'));
  await s.admin('PUT', '/events/' + s.E, { name: x, city: x.slice(0, 12), status: 'on', accepting: true });
  const a = await s.product({ name: x, description: x, category: '"><b>x', skus: [{ specName: x, price: 1 }], images: ['/uploads/' + '0'.repeat(32) + '.png'] });
  await s.shop('#/p/' + a.id); await p.waitForSelector('.rows'); await nap(300);
  assert.match(await p.locator('.shots img').getAttribute('src'), /placeholder/);
  await p.goto(s.base + '/'); await p.waitForSelector('.belt .tile', { state: 'attached' }); await nap(300);
});

test('飞进购物车的图，从点的那件商品出发（第一下也是）', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; for (let i = 0; i < 3; i++) await s.product({ name: 'x' + i, sort: 9 - i }); await s.product({ name: '多规格', sort: 0, skus: [{ specName: 'A', price: 1 }, { specName: 'B', price: 2 }] }); await s.shop(); await nap(500);
  await p.evaluate(() => { window.F = []; new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => { if (n.className === 'fly') { const r = n.getBoundingClientRect(); window.F.push(r.left + r.width / 2); } }))).observe(document.body, { childList: true }); });
  const mid = async (i) => { const b = await p.locator('#list .shot').nth(i).boundingBox(); return b.x + b.width / 2; };
  for (const i of [2, 1]) { await p.locator('#list .tile').nth(i).locator('[data-act=inc]').click(); await nap(80); assert.ok(Math.abs((await p.evaluate(() => window.F.at(-1))) - await mid(i)) < 12, `第 ${i + 1} 件`); }
  await p.click('.spec'); await p.locator('#sheet .rows .add').first().click(); await nap(80); assert.deepEqual(await s.cart(), [1, 1, 1], '多规格在详情里加');
});

test('手指按下到松开之间刚好刷新了数据，这一下点击不丢（iPhone 会因为按钮被重画而丢掉）', async (t) => {
  const s = await boot(t), p = s.page, x = await s.product({ name: '甲' }); await s.shop(); await s.add(); await nap(600);
  const press = async (q, change) => { const b = await p.locator(q).boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); const el = await p.locator(q).elementHandle(); await change(); assert.ok(await el.evaluate((e) => e.isConnected), q + ' 被换掉了'); await p.mouse.up(); };
  await press('.quick [data-act=inc]', async () => { await s.admin('PUT', '/products/' + x.id, { ...x, skus: [{ ...x.skus[0], stock: { [s.E]: 30 } }] }); await nap(1500); }); await p.waitForFunction(() => document.querySelector('.quick input').value === '2'); await nap(500);
  await press('[data-act=checkout]', async () => { await s.admin('PUT', '/products/' + x.id, { ...x, skus: [{ ...x.skus[0], price: 1300 }] }); await p.waitForSelector('.cart-foot .num:has-text("26")'); }); await p.waitForSelector('#email'); await nap(1200);
  await p.fill('#email', 'a@b.com'); await press('[data-act=submit]', async () => { await s.admin('PUT', '/products/' + x.id, { ...x, skus: [{ ...x.skus[0], price: 1400 }] }); await p.waitForSelector('#sfoot .num:has-text("28")'); }); await p.waitForSelector('.ask');
});

test('标签页切到后台就断开实时连接，切回来接着更新', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page, x = await s.product({ name: '旧名字' }); await s.shop(); const hide = (h) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await p.evaluate(() => { const E = window.EventSource; window.made = []; window.EventSource = class extends E { constructor(u) { super(u); window.made.push(this); } }; }); await nap(300);
  await hide(true); await nap(5600); await s.admin('PUT', '/products/' + x.id, { ...x, name: '新名字' }); await nap(900); assert.equal(await p.locator('.tile h3').first().textContent(), '旧名字', '后台时没有连接');
  await hide(false); await p.waitForSelector('.tile h3:has-text("新名字")'); await p.waitForFunction(() => window.made.at(-1)?.readyState === 1); await s.admin('PUT', '/products/' + x.id, { ...x, name: '再改一次' }); await p.waitForSelector('.tile h3:has-text("再改一次")', { timeout: 5000 });
});
test('网购按钮：几家店都只有一个，不换行、不溢出、卡片下面不留白；选店的框放得下', async (t) => {
  const s = await boot(t, { context: DESK }), L = { taobao: 'https://item.taobao.com/1', pdd: 'https://mobile.yangkeduo.com/1', booth: 'https://a.booth.pm/1', amazon: 'https://www.amazon.co.jp/1' }, k = Object.entries(L); for (let n = 1; n <= 4; n++) await s.product({ name: 'n' + n, links: Object.fromEntries(k.slice(0, n)) });
  for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja']) for (const w of [360, 390, 640, 820, 1100, 1400, 2000, 2560]) { const c = await s.context({ viewport: { width: w, height: 900 } }); await c.addCookies([{ name: 'lang', value: lang, url: s.base }]); const p = await c.newPage(); await p.goto(s.base + '/shop/online'); await p.waitForSelector('.buy'); await p.evaluate(() => document.fonts.ready); const bad = await p.evaluate(() => [...document.querySelectorAll('.buy')].filter((b) => { return b.scrollWidth > b.clientWidth || b.offsetHeight > 50 || b.offsetWidth < 100; }).map((b) => b.textContent + b.offsetWidth)); assert.deepEqual(bad, [], w + lang); assert.ok(await p.evaluate(() => [...document.querySelectorAll('#list .tile')].every((t) => t.getBoundingClientRect().bottom - t.querySelector('.buy').getBoundingClientRect().bottom < 16)), '按钮下面不留白 ' + w); assert.equal(await p.locator('.buy').count(), 4); await p.click('.tile:has-text("n4") .buy'); await p.waitForSelector('#sheet .link.amazon'); await nap(420); const o = await p.evaluate(() => { const b = document.querySelector('#sbody'), r = document.querySelector('#sheet').getBoundingClientRect(); return [b.scrollWidth - b.clientWidth, r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, [...document.querySelectorAll('#sheet .link span')].every((x) => x.scrollWidth <= x.clientWidth)]; }); assert.deepEqual(o, [0, true, true], lang + w); await c.close(); }
});
