/* 后台 */
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PASS, PHONE, SAFARI, boot, day, nap } from './helpers.js';

const buy = (s, sku, over = {}) => fetch(s.base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId: s.E, email: 'a@b.com', idempotencyKey: crypto.randomUUID(), items: [{ skuId: sku, qty: 1, price: 1000 }], ...over }) }).then((r) => r.json()).then((r) => r.order);

test('输入取件码直达并取货，可撤回；新单实时出现，手放在卡片上时不挪位', async (t) => {
  const s = await boot(t), x = await s.product(), o = await buy(s, x.skus[0].id), p = await s.adminPage();
  await p.fill('#q', o.pickupCode); await p.click('[data-act=o-pickup]'); await p.waitForSelector('.toast:has-text("已取货")'); await p.click('.toast button'); await p.waitForSelector('.card.pending');
  await p.hover('.card'); await buy(s, x.skus[0].id); await p.waitForSelector('.pill'); assert.equal(await p.locator('.card').count(), 1); await p.mouse.move(640, 5); await p.waitForFunction(() => document.querySelectorAll('.card').length === 2);
});

test('新建商品：填错有提示，填到一半刷新能恢复，存好前台马上有', async (t) => {
  const s = await boot(t, { noEvent: true }); await s.event({ name: '甲场' }); await s.event({ name: '乙场' }); const p = await s.adminPage('#/products/new'); await p.waitForSelector('dialog.panel');
  const save = () => p.click('[data-k=save]'); await save(); await p.waitForSelector('.toast:has-text("名称")'); await p.fill('[name=name]', '新立牌'); await p.fill('[data-n=price]', '12.345'); await save(); await p.waitForSelector('.toast:has-text("两位小数")');
  await p.fill('[data-n=price]', '12.5'); await p.click('.spot:has-text("乙场") label.check'); await p.fill('.stocks input', '8'); assert.ok(await p.locator('[name=taobao]').isHidden()); await p.click('.sw:has([name=online])'); await p.fill('[name=taobao]', '看看这个 https://m.tb.cn/h.abc 「立牌」');
  await p.reload(); await p.waitForSelector('dialog.panel'); assert.deepEqual([await p.inputValue('[name=name]'), await p.inputValue('.stocks input')], ['新立牌', '8']);
  await save(); await p.waitForSelector('dialog.panel', { state: 'detached' }); const { products, events } = await (await fetch(s.base + '/api/catalog')).json(), e = events.find((y) => y.name === '乙场').id;
  assert.deepEqual([products[0].links.taobao, products[0].skus[0].price, products[0].at], ['https://m.tb.cn/h.abc', 1250, { [e]: { [products[0].skus[0].id]: 8 } }]);
});

test('编辑商品时卖掉的库存不会被写回去；拖动排序后前台跟着变', async (t) => {
  const s = await boot(t), x = await s.product({ skus: [{ specName: '默认', price: 1000, stock: 5 }] }); await s.product({ name: '第二个', sort: 9 }); const p = await s.adminPage('#/products/' + x.id); await p.waitForSelector('dialog.panel .stocks');
  await buy(s, x.skus[0].id); await p.fill('[name=description]', '新介绍'); await p.click('[data-k=save]'); await p.waitForSelector('dialog.panel', { state: 'detached' }); assert.equal((await s.admin('GET', '/products')).products.find((y) => y.id === x.id).at[s.E][x.skus[0].id], 4);
  const g = p.locator('.row .grip'); await g.first().focus(); await p.keyboard.press('ArrowDown'); await nap(400); assert.equal((await (await fetch(s.base + '/api/catalog')).json()).products[0].id, x.id);
});

test('新建展会 → 勾商品 → 前台马上能选；暂停接单、改日期都即时生效', async (t) => {
  const s = await boot(t, { noEvent: true }); await s.product({ name: '甲' }); await s.product({ name: '乙' }); const p = await s.adminPage('#/events/new'); await p.waitForSelector('dialog.panel');
  await p.fill('[name=name]', '春季展'); await p.fill('[name=city]', '成都'); await p.fill('[name=startsOn]', day(5)); await p.fill('[name=endsOn]', day(2)); await p.click('[data-k=save]'); await p.waitForSelector('.toast:has-text("早于")'); await p.fill('[name=endsOn]', day(6)); await p.click('[data-k=save]');
  await p.waitForSelector('#gl .spot'); await p.click('.spot:has-text("甲") label.check'); await p.fill('.stocks input', '3'); await p.click('[data-k=save]'); await p.waitForSelector('dialog.panel', { state: 'detached' }); await p.waitForSelector('.venue:has-text("春季展")');
  await s.shop(); assert.match(await s.page.textContent('#place'), /春季展/); assert.equal(await s.page.locator('#list .tile').count(), 1); await s.add(); await p.click('.venue .sw'); await s.page.waitForSelector('.cart .btn:has-text("暂停接单")');
});

test('账号：新建取货员、复制链接设密码、登录后只看得到订单', async (t) => {
  const s = await boot(t), x = await s.product(); await buy(s, x.skus[0].id); const p = await s.adminPage('#/users/new'); await p.waitForSelector('dialog.panel .roles');
  await p.click('.roles label:has-text("取货员")'); await p.fill('[name=username]', 'xiaomei'); await p.click('[data-k=save]'); await p.waitForSelector('.give-pop'); const link = (await p.locator('.give-pop .give').allTextContents()).find((x) => x.includes('/admin/reset#')); await p.click('.pop-x');
  const q = await (await s.context()).newPage(); await q.goto(link); await q.waitForSelector('text=xiaomei'); await q.fill('[name=password]', 'strong-pass-1'); await q.fill('[name=again]', 'other-pass-1'); await q.click('.btn'); await q.waitForSelector('.err:has-text("不一样")'); await q.fill('[name=again]', 'strong-pass-1'); await q.click('.btn');
  await q.waitForSelector('#f [name=password]'); await q.fill('[name=user]', 'xiaomei'); await q.fill('[name=password]', 'strong-pass-1'); await q.click('#f .btn'); await q.waitForSelector('.card'); assert.deepEqual(await q.locator('#menu a').allTextContents().then((l) => l.map((y) => y.replace(/\d+/, ''))), ['订单', '我的', '现场']);
  assert.equal(await q.locator('[data-act=o-cancel]').count(), 0); await q.goto(s.base + '/admin#/users'); await q.waitForSelector('.codebox'); await q.goto(link); await q.waitForSelector('text=过期'); await p.waitForSelector('.people .box:has-text("xiaomei")');
});

test('登录：错了有提示，猜多了说要等多久；忘记密码没开通邮件时讲清楚怎么办', async (t) => {
  const s = await boot(t), p = s.page; await p.goto(s.base + '/admin'); await p.fill('[name=user]', 'admin');
  for (let i = 0; i < 11; i++) { await p.fill('#f [name=password]', 'x' + i); await p.click('#f .btn'); await p.waitForFunction(() => !document.querySelector('#f .btn').disabled); } assert.match(await p.textContent('#f .err'), /分钟后/);
  await p.click('#lost'); await p.fill('[name=email]', 'a@b.com'); await p.click('#g .btn'); await p.waitForSelector('#g .err:has-text("超级管理员")'); assert.ok(PASS);
});

test('主页编辑：预览实时变，刷新不丢，发布后生效；说明页、链接能改', async (t) => {
  const s = await boot(t), p = await s.adminPage('#/home'); await p.waitForSelector('#pv'); const f = p.frameLocator('#pv'); await f.locator('.intro').waitFor(); await p.fill('[name=intro]', '改过的介绍'); await f.locator('.intro:has-text("改过的介绍")').waitFor(); p.on('dialog', (d) => d.accept());
  await p.reload(); await p.waitForSelector('.savebar:not([hidden])'); assert.equal(await p.inputValue('[name=intro]'), '改过的介绍'); await p.click('[data-act=pg-open]'); await p.fill('[data-p=title]', '怎么买'); await p.click('[data-act=ln-add]'); await p.fill('[data-l=name]', 'B 站'); await p.fill('[data-l=url]', 'https://space.bilibili.com/1');
  await p.click('[data-act=s-save]'); await p.waitForSelector('.toast:has-text("已发布")'); const { site } = await (await fetch(s.base + '/api/site')).json(); assert.deepEqual([site.intro, site.pages[0].title, site.links], ['改过的介绍', '怎么买', [{ name: 'B 站', url: 'https://space.bilibili.com/1' }]]);
});

test('每一页在电脑和手机上都打得开、不横向溢出；登录失效回登录页', async (t) => {
  const s = await boot(t), x = await s.product({ links: { taobao: 'https://item.taobao.com/1' } }); await buy(s, x.skus[0].id); await fetch(s.base + '/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"kind":"bug","body":"坏了"}' });
  for (const o of [{ viewport: { width: 1280, height: 850 } }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
    const p = await s.adminPage('', o); for (const [h, sel] of [['orders', '.card'], ['products', '.row'], ['events', '.venue'], ['stats', '.nums'], ['home', '.savebar'], ['media', '.fm-tree'], ['feedback', '.answer, .hint'], ['feedback', '.tks .tk'], ['home/follow', '.with-qr'], ['settings/rules', '[name=maxQty]'], ['events/code' + s.E, 'canvas'], ['settings/mail', '[name=host]'], ['users', '.people .box'], ['posts', '.head .btn'], ['posts/new', '.ProseMirror'], ['translate', '.trs, .none'], ['settings/translator', '[name=pick]'], ['me', '.kvs'], ['products/' + x.id, 'dialog.panel'], ['events/' + s.E, 'dialog.panel']]) {
      await p.evaluate((y) => { location.hash = '#/' + y; }, h); await p.waitForSelector(sel, { state: 'attached' }); await nap(150); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, `${o.viewport.width} ${h}`);
    }
    if (o.isMobile) { await p.keyboard.press('Escape'); await nap(200); p.on('dialog', (d) => d.accept()); await p.click('[data-act=more]'); await p.click('.menu a:has-text("反馈")'); await p.waitForSelector('h1:has-text("反馈")'); }
  }
  const p = await s.adminPage(); s.app.db.run('DELETE FROM sessions'); await p.evaluate(() => { location.hash = '#/events'; }); await p.waitForSelector('#f [name=password]');
});

test('手机后台：左滑取货、可撤回；滑一半弹回；右滑选原因取消；竖着划不误触；每笔有经过', { skip: SAFARI }, async (t) => {
  const s = await boot(t); await s.product(); await s.shop(); for (let i = 0; i < 3; i++) { await s.buy(s.page, i ? '' : 'a@example.com'); await s.page.keyboard.press('Escape'); await s.closed(); }
  const p = await s.adminPage('', PHONE); await p.waitForSelector('.card'); await nap(500); const cd = await p.context().newCDPSession(p), ev = (type, x, y) => cd.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] }), list = await s.orders();
  const swipe = async (id, dx, dy = 0) => { await p.locator(`.card[data-id="${id}"]`).scrollIntoViewIfNeeded(); await nap(200); const b = await p.locator(`.card[data-id="${id}"]`).boundingBox(), x = b.x + b.width / 2, y = b.y + 60; await ev('touchStart', x, y); for (let i = 1; i <= 8; i++) { await ev('touchMove', x + dx * i / 8, y + dy * i / 8); await nap(16); } await ev('touchEnd'); await nap(700); };
  await swipe(list[0].id, -60); assert.equal((await s.orders('?status=picked_up')).length, 0, '没划够'); await swipe(list[0].id, 20, -160); assert.equal((await s.orders('?status=picked_up')).length, 0, '竖着划是滚动');
  await swipe(list[0].id, -170); await p.waitForSelector('.toast:has-text("已取货")'); assert.equal((await s.orders('?status=picked_up'))[0].id, list[0].id); await p.click('.toast button'); await p.waitForSelector(`.card.pending[data-id="${list[0].id}"]`); await nap(400);
  await swipe(list[1].id, 170); await p.waitForSelector('dialog.panel'); await p.click('[data-k=save]'); await p.waitForSelector('.toast:has-text("已取消")'); assert.equal((await s.orders('?status=cancelled'))[0].id, list[1].id);
  await p.click(`.card[data-id="${list[0].id}"] .more`); assert.match(await p.textContent(`.card[data-id="${list[0].id}"] ol.hist`), /下单[\s\S]*收款取货[\s\S]*撤回取货/);
});

test('两个人同时改同一件商品：后保存的收到提示，选看最新的或用自己的', async (t) => {
  const s = await boot(t), x = await s.product({ name: '原名' }), p = await s.adminPage('#/products/' + x.id); await p.waitForSelector('dialog.panel [name=name]'); const edit = async (n) => { await p.fill('dialog.panel [name=name]', n); await p.click('[data-k=save]'); await p.waitForSelector('.ask:has-text("也改了这里")'); };
  await s.admin('PUT', '/products/' + x.id, { ...x, name: '别人改的' }); await edit('我改的'); await p.click('.ask [value=no]'); await p.waitForSelector('dialog.panel', { state: 'detached' }); await p.waitForSelector('.row:has-text("别人改的")'); const name = async () => (await s.admin('GET', '/products')).products[0].name; assert.equal(await name(), '别人改的');
  await p.goto(s.base + '/admin#/products/' + x.id); await p.waitForSelector('dialog.panel [name=name]'); assert.equal(await p.inputValue('dialog.panel [name=name]'), '别人改的'); await s.admin('PUT', '/products/' + x.id, { ...x, name: '又改了' }); await edit('就用我的'); await p.click('.ask [value=ok]'); await p.waitForSelector('dialog.panel', { state: 'detached' }); assert.equal(await name(), '就用我的');
});

test('平板上的订单：滑动的底板平时不露出，每一行都看得见、点得到', async (t) => {
  const s = await boot(t); await s.product(); await s.shop(); for (let i = 0; i < 4; i++) { await s.buy(s.page, ''); await s.page.keyboard.press('Escape'); await s.closed(); }
  for (const viewport of [{ width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
    const p = await s.adminPage('', { viewport, isMobile: true, hasTouch: true }); await p.waitForSelector('.card'); await nap(500);
    const r = await p.evaluate(() => { const l = [...document.querySelectorAll('.card')]; return { cols: new Set(l.map((c) => Math.round(c.getBoundingClientRect().left))).size, bad: l.filter((c) => { c.scrollIntoView({ block: 'center' }); const b = c.querySelector('.c').getBoundingClientRect(), h = document.elementFromPoint(b.left + 20, b.top + 10); return !c.contains(h) || h === c; }).length, wide: document.documentElement.scrollWidth > innerWidth }; });
    assert.equal(r.cols, 1); assert.equal(r.bad, 0); assert.equal(r.wide, false);
  }
});

test('「数据 → 服务器」最上面是版本，手机上不撑宽', async (t) => {
  const s = await boot(t); for (const o of [undefined, PHONE]) { const p = await s.adminPage('#/stats', ...(o ? [o] : [])); await p.waitForSelector('.kvs li:has-text("版本")'); const l = await p.locator('section:has(> h2:text-is("服务器")) .kvs li').allTextContents(); assert.match(l[0], /^版本.+ · Node v\d+/); assert.ok(l.some((x) => /结构 v10/.test(x))); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
});

test('登录后马上进后台：网址带不带 # 都行，登录过期后再登也行', async (t) => {
  const s = await boot(t), p = await (await s.context({ viewport: { width: 1280, height: 850 } })).newPage(), login = async (pw = PASS) => { await p.waitForSelector('#f'); await p.fill('#f [name=user]', 'admin'); await p.fill('#f [name=password]', pw); await p.click('#f .btn'); };
  await p.goto(s.base + '/admin'); await login('wrong-pass'); await p.waitForFunction(() => document.querySelector('#f .err').textContent); await login(); await p.waitForSelector('#menu a');
  await p.goto(s.base + '/admin#/products'); await p.waitForSelector('#menu a'); await p.context().clearCookies(); await p.reload(); await login(); await p.waitForSelector('#menu a'); assert.match(p.url(), /#\/products$/, '回到刚才那一页'); await p.waitForSelector('h1:has-text("商品")');
  await p.context().clearCookies(); await p.goto('about:blank'); await p.goto(s.base + '/admin#/orders'); await login(); await p.waitForSelector('#menu a'); assert.match(p.url(), /#\/orders$/);
});

test('暂停接单：菜单里一点就能停，写一句话、定几点恢复；顾客马上看到、按钮变灰；上面一条能一键恢复；手机上也点得到', async (t) => {
  const s = await boot(t); await s.product(); const c = s.page; await s.shop(); await s.add(); const p = await s.adminPage('#/products'); await p.click('#menu [data-act=modes]'); await p.click('.modes [data-act=pause]'); await p.click('dialog.panel [data-say="正在补货"]'); await p.click('dialog.panel .quick [data-at]:has-text("1 小时后")'); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/pause-1.png' }); await p.click('dialog.panel [data-k=save]'); await p.waitForSelector('#maintbar:has-text("暂停接单中")'); assert.match(await p.textContent('#maintbar'), /正在补货[\s\S]*自己恢复/);
  await c.waitForSelector('#notice:has-text("暂停接单")'); assert.match(await c.textContent('#notice'), /正在补货.*\d\d-\d\d \d\d:\d\d 恢复/); await c.waitForSelector('.cart .btn:has-text("暂停接单")'); if (process.env.SHOTS) await c.screenshot({ path: process.env.SHOTS + '/pause-2.png' }); await p.click('#maintbar [data-act=pause-edit]'); assert.equal(await p.inputValue('dialog.panel [name=text]'), '正在补货'); await p.click('dialog.panel [data-at=""]'); await p.click('dialog.panel [data-k=save]'); await p.waitForSelector('#maintbar:has-text("自己来恢复")');
  await p.click('#menu a[href="#/orders"]'); await p.waitForSelector('[name=open]'); assert.equal(await p.isChecked('[name=open]'), false); await p.click('.sw:has([name=open])'); await p.waitForSelector('#maintbar p', { state: 'detached' }); assert.equal(await p.isChecked('[name=open]'), true); await c.waitForFunction(() => document.querySelector('#notice').hidden); await p.click('.sw:has([name=open])'); await p.waitForSelector('dialog.panel'); await p.click('dialog.panel [data-k=x]'); await p.waitForSelector('dialog.panel', { state: 'detached' }); assert.equal(await p.isChecked('[name=open]'), true, '没确定就不算停');
  const m = await s.adminPage('', PHONE); await m.click('[data-act=more]'); await m.click('.menu [data-act=modes]'); await m.click('.modes [data-act=pause]'); await m.waitForSelector('dialog.panel [name=text]'); assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('设置 → 更新：看得到新版和改了什么；要密码才开始；输出实时出来；失败、成功都说清楚；没装好的给命令', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'upd-')); t.after(() => rmSync(dir, { recursive: true, force: true })); const put = (n, x) => writeFileSync(path.join(dir, n), x), st = (state, to = '') => put('state', JSON.stringify({ state, at: Date.now() + 1000, from: '2026.12.29-aaaaaaa', to }));
  const s = await boot(t, { app: { updateDir: dir, fetcher: async () => ({ ok: true, json: async () => ({ tag_name: 'v2099.01.01-abc1234', body: '- **磁吸对齐** <b>原样</b>\n  - 细节' }) }) } }), p = await s.adminPage('#/settings/update'), shot = async (n) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); }; await p.waitForSelector('#upd:has-text("sudo shop-update")'); assert.equal(await p.locator('[data-act=up-go]').count(), 0); put('ready', ''); await p.reload();
  await p.waitForSelector('[data-act=up-go]:not([disabled]):has-text("2099.01.01-abc1234")'); assert.match(await p.textContent('.upd-notes'), /磁吸对齐 <b>原样<\/b>/); await p.click('[data-act=up-go]'); await p.waitForSelector('dialog.panel'); await p.fill('dialog.panel [name=password]', '不对'); await p.click('dialog.panel [data-k=save]'); await p.waitForSelector('.toast'); assert.ok(await p.isVisible('dialog.panel'), '密码不对不开始'); await p.fill('dialog.panel [name=password]', PASS); await p.click('dialog.panel [data-k=save]'); await p.waitForSelector('.upd-say:has-text("正在叫系统开始")');
  st('running'); put('log', '==> 下载新版\n'); await p.waitForSelector('.upd-log:has-text("下载新版")'); put('log', '==> 下载新版\n==> 更新前先备份数据\n'); await p.waitForSelector('.upd-log:has-text("先备份")'); assert.ok(await p.isDisabled('[data-act=up-go]')); await shot('upd-1'); await s.stop(); await p.waitForSelector('.upd-say:has-text("正在重启")', { timeout: 9000 }); await s.start(); st('fail'); put('log', '[x] 新版没起来，已退回'); await p.waitForSelector('.upd-say.bad:has-text("没更新成")', { timeout: 15000 }); assert.match(await p.textContent('.upd-log'), /已退回/); await shot('upd-2');
  st('ok', '2099.01.01-abc1234'); await p.reload(); await p.waitForSelector('.upd-say.good:has-text("更新成功")'); const m = await s.adminPage('#/settings/update', PHONE); await m.click('.upd-last summary'); await m.waitForSelector('.upd-log'); assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
