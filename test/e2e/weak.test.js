/* 展会现场：弱网、断网、多人同时操作 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, DESK, nap, PASS, PHONE, SAFARI } from './helpers.js';

const net = async (page, ms, kb) => { const c = await page.context().newCDPSession(page); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: false, latency: ms, downloadThroughput: kb * 1024, uploadThroughput: kb * 300 }); return c; };
/** 等离线缓存装好、把这次用到的都存下 */
const until = async (p, fn, what) => { for (let i = 0; i < 200; i++) { if (await p.evaluate(fn)) return; await nap(100); } assert.fail('等不到：' + what); };
const cached = (p) => until(p, async () => navigator.serviceWorker?.controller && (await (await caches.open('page')).keys()).length > 0 && (await (await caches.open('asset')).keys()).length > 5, '离线缓存');
/** 用后台真实的上传代码传一张图 */
const image = async (s) => { const a = await s.adminPage(); return a.evaluate(async () => { const { uploadAll } = await import('/admin/js/upload.js'); const c = document.createElement('canvas'); c.width = c.height = 1600; const g = c.getContext('2d'); for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 7} 80% 70%)`; g.fillRect(Math.random() * 1500, Math.random() * 1500, 200, 200); } const b = await new Promise((r) => c.toBlob(r, 'image/png')); return (await uploadAll([new File([b], 'a.png', { type: 'image/png' })], true))[0].url; }); };

test('去展会前看过一次：断网也能打开商店、看商品大图、看取件码；再有网时换成新内容', async (t) => {
  const s = await boot(t), p = s.page, img = await image(s), x = await s.product({ name: '有图的', images: [img] }); await s.shop(); await cached(p); await s.buy(); const no = (await s.orders())[0]; await p.goto(s.base + '/shop#/p/' + x.id); await p.waitForFunction(() => document.querySelector('.shots img')?.naturalWidth > 0); await nap(300);
  await s.ctx.setOffline(true); await p.goto(s.base + '/shop'); await p.waitForSelector('#list .tile'); assert.ok(await p.waitForFunction(() => { const i = document.querySelector('#list img'); return i.complete && i.naturalWidth > 100 && !i.dataset.failed; })); await p.waitForSelector('.net:not([hidden])');
  await p.goto(s.base + '/shop#/order/' + no.orderNo); assert.equal(await s.ticket(), no.pickupCode, '没网也能出示取件码'); await p.goto(s.base + '/shop#/p/' + x.id); await p.click('.shots button'); await p.waitForFunction(() => document.querySelector('.lb img')?.naturalWidth > 100); await p.keyboard.press('Escape');
  await s.admin('PUT', '/products/' + x.id, { ...x, name: '改了名' }); await s.ctx.setOffline(false); await p.goto(s.base + '/shop'); await p.waitForSelector('#list h3:has-text("改了名")');
});

test('缓存有上限：图片再多也不会一直占地方；网址带的参数、换语言不受旧缓存影响', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop(); await cached(p);
  await p.evaluate(async () => { const c = await caches.open('small'); for (let i = 0; i < 95; i++) await c.put('/uploads/s/x' + i, new Response('x')); }); const img = await image(s); await p.evaluate((u) => fetch(u.replace('/uploads/', '/uploads/s/')).then((r) => r.blob()), img); await until(p, async () => (await (await caches.open('small')).keys()).length <= 80, '旧图删掉');
  await p.goto(s.base + '/shop'); await p.waitForSelector('#list'); await p.click('[data-lang-open]'); await p.click('[data-lang=en]'); await p.waitForSelector('html[lang=en] #list'); assert.equal(new URL(p.url()).search, ''); await p.reload(); await p.waitForSelector('html[lang=en] #list'); await p.goto(s.base + '/'); await p.waitForSelector('html[lang=en] #hero');
  const e2 = await s.event({ name: '第二场', city: '广州', startsOn: day(3) }); await s.product({ name: '乙', events: [e2.id] }); await p.goto(s.base + '/shop?e=' + e2.id); await p.waitForSelector('#place:has-text("第二场")');
  // 只有一场时按旧列表自动选的，新列表多了一场就还给顾客选
  const q = await (await s.context()).newPage(); await q.goto(s.base + '/shop'); await q.waitForSelector('.shows'); await cached(q); await s.admin('PUT', '/events/' + s.E, { name: '现场', status: 'off', accepting: true }); await q.goto(s.base + '/shop'); await q.waitForSelector('#place:has-text("第二场")');
});

test('弱网：先出文字和小图，动画最后；页面不乱跳；下单照样成功', { skip: SAFARI }, async (t) => {
  const s = await boot(t), p = s.page, img = await image(s); for (let i = 0; i < 6; i++) await s.product({ name: '图' + i, images: [img] }); await net(p, 700, 50); await p.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { effectiveType: '3g' } })); const got = []; p.on('request', (r) => got.push(r.url()));
  await p.addInitScript(() => { window.shift = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) { window.shift += e.value; (window.moves ||= []).push(e.value.toFixed(3) + ' ' + e.sources.map((x) => (x.node?.id || x.node?.className || x.node?.nodeName) + ' ' + [x.previousRect.y, x.previousRect.height, x.currentRect.y, x.currentRect.height].map(Math.round)).join(' | ')); } })).observe({ type: 'layout-shift', buffered: true }); });
  const t0 = Date.now(); p.goto(s.base + '/shop').catch(() => {}); await p.waitForSelector('#list .step .add'); const ms = Date.now() - t0; assert.ok(ms < 6000, `${ms} 毫秒才能操作`); await p.waitForFunction(() => document.querySelector('#list img').naturalWidth > 0); assert.ok(got.some((u) => u.includes('/uploads/xs/')) && !got.some((u) => u.includes('/uploads/s/')), '网慢用小图'); assert.ok(got.findIndex((u) => u.includes('/a/anim')) === -1 || got.findIndex((u) => u.includes('/a/anim')) > got.findIndex((u) => u.includes('/uploads/')), '动画排在图片后面');
  await nap(1500); assert.ok(await p.evaluate(() => window.shift) < .1, await p.evaluate(() => window.moves?.join('\n'))); await s.buy(); assert.equal((await s.orders()).length, 1);
});

test('摊位断网：查码、点取货先记在本机，刷新也不丢；恢复后自动补交，对不上的列出来', async (t) => {
  const s = await boot(t); await s.product(); await s.shop(); await s.buy(); await s.page.keyboard.press('Escape'); await s.closed(); await s.buy(s.page, ''); const [b, a] = await s.orders(); const q = await s.adminPage(); await q.waitForSelector('.card'); await q.waitForFunction(() => JSON.parse(localStorage.away || '{}').orders?.length === 2); await until(q, async () => navigator.serviceWorker.controller && !!(await (await caches.open('admin')).match('/admin')), '后台离线缓存');
  const c = q.context(); await c.setOffline(true); await q.waitForSelector('.away:has-text("连不上网")'); await q.fill('#q', a.pickupCode); await q.waitForFunction(() => document.querySelectorAll('.card').length === 1); await q.click('[data-act=o-pickup]'); await q.waitForSelector('.toast:has-text("先记在本机")'); await q.waitForFunction(() => document.querySelectorAll('.card').length === 1 && document.querySelector('.away').textContent.includes('已记下 1 笔'));
  await q.reload(); await q.waitForSelector('.away:has-text("已记下 1 笔")', { timeout: 15000 }); await q.click('[data-act=o-pickup]'); await q.waitForSelector('.away:has-text("已记下 2 笔")');
  await s.page.goto(s.base + '/shop#/orders'); await s.page.locator(`.mine li[data-no="${b.orderNo}"] [data-act=cancel]`).click(); await s.confirm(); await nap(300); // 这期间顾客取消了其中一笔
  await c.setOffline(false); await q.waitForSelector(`.ask:has-text("${b.pickupCode}")`, { timeout: 20000 }); await q.click('.ask [value=ok]'); await q.waitForFunction(() => !document.querySelector('.away')); const now = await s.orders('?status='); assert.deepEqual([now.find((o) => o.id === a.id).status, now.find((o) => o.id === b.id).status], ['picked_up', 'cancelled']); assert.equal(await q.evaluate(() => JSON.parse(localStorage.away).queue.length), 0);
});

test('打印待取清单：按取件码排好，网站其他部分不打出来', async (t) => {
  const s = await boot(t); await s.product(); await s.shop(); await s.buy(); await s.page.keyboard.press('Escape'); await s.closed(); await s.buy(s.page, ''); const q = await s.adminPage(); await q.waitForSelector('.card'); await q.evaluate(() => { window.print = () => { window.printed = document.querySelector('.paper-list').innerText; }; }); await q.click('[data-act=o-print]'); await q.waitForFunction(() => window.printed); const text = await q.evaluate(() => window.printed), codes = (await s.orders()).map((o) => o.pickupCode).sort(); assert.ok(text.indexOf(codes[0]) > 0 && text.indexOf(codes[0]) < text.indexOf(codes[1])); await q.emulateMedia({ media: 'print' }); assert.equal(await q.locator('#menu').isVisible(), false); assert.ok(await q.locator('.paper-list').isVisible());
});

test('一整天的展会：三台设备下单、两个店员抢着核销、管理员改价下架、超管停权，各方看到的都对', async (t) => {
  const UA = { iphone: { ...PHONE, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' }, android: { ...PHONE, viewport: { width: 412, height: 915 }, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36' }, desk: DESK };
  const s = await boot(t), p = await s.product({ name: '立牌', skus: [{ specName: '默认', price: 1000, stock: 4 }], links: { taobao: 'https://item.taobao.com/1', pdd: 'https://mobile.yangkeduo.com/1', booth: 'https://a.booth.pm/1' } }), shops = {};
  for (const [k, o] of Object.entries(UA)) { shops[k] = await (await s.context(o)).newPage(); await s.shop('', shops[k]); }
  await Promise.all(Object.entries(shops).map(([k, q]) => s.buy(q, k + '@example.com'))); let all = await s.orders(); assert.equal(all.length, 3); assert.equal(new Set(all.map((o) => o.pickupCode)).size, 3);
  // 只剩一件，两个人同时要：一个成，一个被告知
  const last = [shops.iphone, shops.desk]; for (const q of last) { await q.keyboard.press('Escape'); await s.closed(q); await s.add(q); await q.click('.cart [data-act=checkout]'); await q.click('[data-act=submit]'); await q.waitForSelector('.ask'); } await Promise.all(last.map((q) => s.confirm(q))); await nap(900); all = await s.orders(); assert.equal(all.length, 4, '不会超卖');
  // 建一个取货员，他和管理员同时点同一单
  const { user } = await s.admin('POST', '/users', { username: 'helper1', role: 'staff', events: [s.E], email: '' }); const { link } = await s.admin('POST', `/users/${user.id}/link`, {}); const h = await (await s.context(DESK)).newPage(); await h.goto(s.base + link.path); await h.fill('[name=password]', 'helper-Pass-77'); await h.fill('[name=again]', 'helper-Pass-77'); await h.click('.btn'); await h.waitForURL('**/admin'); await h.waitForSelector('#f [name=user]:visible'); await h.fill('[name=user]', 'helper1'); await h.fill('[name=password]', 'helper-Pass-77'); await h.click('#f .btn');
  await h.waitForSelector('.card'); assert.equal(await h.locator('#menu a').count(), 3, '取货员只看得到订单、我的、现场'); assert.equal(await h.locator('.card:has-text("@example.com")').count(), 0, '看不到邮箱'); const m = await s.adminPage(); await m.waitForSelector('.card'); const o = all[0], sel = `.card:has(.c:text-is("${o.pickupCode}")) [data-act=o-pickup]`; await Promise.all([h.click(sel), m.click(sel)]); await nap(1200); assert.equal((await s.orders('?status=picked_up')).length, 1); await Promise.all([h, m].map((q) => q.waitForFunction((c) => ![...document.querySelectorAll('.card .c')].some((x) => x.textContent === c), o.pickupCode)));
  // 管理员改价、下架：三台设备都马上变
  await s.admin('PUT', '/products/' + p.id, { ...p, skus: [{ ...p.skus[0], price: 2500, stock: { [s.E]: 9 } }] }); for (const q of Object.values(shops)) await q.waitForSelector('#list .tile .num:has-text("25")', { state: 'attached' }); await s.admin('PATCH', `/products/${p.id}/status`, { status: 'off' }); for (const q of Object.values(shops)) await q.waitForFunction(() => !document.querySelector('#list .tile'));
  // 停掉取货员：下一次操作就被请出去
  await s.admin('DELETE', '/users/' + user.id); await h.click('[data-act=seg][data-s=picked_up]').catch(() => {}); await h.waitForSelector('#f', { timeout: 15000 }); assert.equal(PASS.length > 0, true);
});

test('三个平台的网购：淘宝、拼多多、BOOTH 都能跳；微信里改成复制链接', async (t) => {
  const s = await boot(t, { context: DESK }), L = { taobao: 'https://item.taobao.com/item.htm?id=1', pdd: 'https://mobile.yangkeduo.com/goods.html?goods_id=1', booth: 'https://a.booth.pm/items/1' }; await s.product({ links: L }); const p = s.page; await s.ctx.route(/taobao|yangkeduo|booth\.pm/, (r) => r.fulfill({ body: 'ok' })); await p.goto(s.base + '/shop/online'); await p.click('.buy'); await p.waitForSelector('.link');
  for (const [k, u] of Object.entries(L)) { const [w] = await Promise.all([s.ctx.waitForEvent('page'), p.click('.link.' + k)]); await w.waitForLoadState(); assert.equal(w.url(), u); assert.equal(await w.evaluate(() => window.opener), null); await w.close(); await p.waitForSelector('.leave', { state: 'detached' }); }
  const c = await s.context({ ...PHONE, userAgent: 'Mozilla/5.0 (Linux; Android 15) MicroMessenger/8.0', permissions: SAFARI ? [] : ['clipboard-read', 'clipboard-write'] }), w = await c.newPage(); await w.goto(s.base + '/shop/online'); await w.click('.buy'); await w.click('.link.taobao'); await w.waitForSelector('.toast:has-text("链接已复制")'); if (!SAFARI) assert.equal(await w.evaluate(() => navigator.clipboard.readText()), L.taobao);
});

test('网站发了新版：存着的旧页面缺文件时改从网上取，不会打开空白', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop(); await cached(p); await nap(500);
  await p.evaluate(async () => { const c = await caches.open('page'), h = await (await c.match('/shop')).text(); await c.put('/shop', new Response(h.replace(/shop-main-\w+/g, 'shop-main-OLD'), { headers: { 'Content-Type': 'text/html', 'X-Page': 'shop' } })); }); await p.goto(s.base + '/shop'); await p.waitForSelector('#list .tile', { timeout: 6000 });
});

for (const [name, page, sync] of [['页面慢', 700, 0], ['页面和核对都慢', 700, 900], ['核对很慢', 0, 2000]]) test(`以前开过网站的手机，在网很慢的会场扫新一场的摊位码：进的是新的那场（${name}）`, async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop(); await cached(p); const [h] = s.app.server.listeners('request'); s.app.server.removeAllListeners('request'); s.app.server.on('request', (q, r) => { const d = q.url.startsWith('/api/sync') ? sync : q.url.startsWith('/shop') ? page : 0; if (d) setTimeout(() => h(q, r), d); else h(q, r); });
  const e2 = await s.event({ name: '第二场', city: '广州', startsOn: day(3) }); await s.product({ name: '乙', events: [e2.id] }); for (let i = 0; i < 3; i++) { await p.evaluate(() => localStorage.clear()); await p.goto(s.base + '/shop?e=' + e2.id); await p.waitForSelector('#place:has-text("第二场")', { timeout: 8000 }); await p.waitForSelector('.tile:has-text("乙")'); }
});
