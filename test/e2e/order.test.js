/* 下单、出票、改单、取消、找回，以及各种断网断电 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, DESK, nap } from './helpers.js';

test('完整流程：加购 → 核对 → 出票 → 刷新还在 → 摊主取货后票变样', async (t) => {
  const s = await boot(t), p = s.page;
  await s.product(); await s.shop(); await s.add();
  await p.click('.cart [data-act=checkout]'); await p.click('[data-act=submit]');
  assert.match(await p.textContent('#mail-err'), /邮箱/); assert.equal((await s.orders()).length, 0);
  await p.fill('#email', 'hoshino'); await p.click('.mails button:has-text("@qq.com")'); assert.equal(await p.inputValue('#email'), 'hoshino@qq.com');
  await p.fill('#customerLabel', '小林'); await p.click('[data-act=submit]');
  assert.match(await p.textContent('.ask'), /现场[\s\S]*1 件[\s\S]*hoshino@qq\.com/); await p.click('.ask [value=no]'); assert.equal((await s.orders()).length, 0, '点“再看看”不下单');
  await p.click('[data-act=submit]'); await s.confirm(); const c = await s.ticket(), [o] = await s.orders();
  assert.deepEqual([c, o.customerLabel, o.email, await s.cart()], [o.pickupCode, '小林', 'hoshino@qq.com', []]);
  await p.waitForFunction((x) => document.querySelector('.code').textContent === x, c);
  await p.reload(); assert.equal(await s.ticket(), c);
  await s.admin('POST', `/orders/${o.id}/pickup`, { version: 1 }); await p.waitForSelector('.shut');
});

test('出票动画：走纸时点一下能跳过；中途关掉不报错', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product(); await s.shop();
  await s.add(); await s.checkout(); await s.confirm(); await p.waitForSelector('#sheet[data-printing]'); const t0 = Date.now(); await p.mouse.click(700, 450); await s.ticket(); assert.ok(Date.now() - t0 < 900);
  await p.waitForSelector('canvas.fx'); await p.waitForSelector('canvas.fx', { state: 'detached' });
  await p.keyboard.press('Escape'); await s.closed();
  await s.add(); await s.checkout(p, ''); await s.confirm(); await p.waitForSelector('#sheet[data-printing]'); await p.keyboard.press('Escape'); await nap(2500);
});

test('东西多的票先收起明细，点开能看全；邮箱手误会提醒', async (t) => {
  const s = await boot(t), p = s.page; for (let i = 0; i < 8; i++) await s.product({ name: '商品' + i }); await s.shop();
  for (let i = 0; i < 8; i++) await s.add(p, 0);
  await p.click('.cart [data-act=checkout]'); assert.equal(await p.locator('.bill-box[open]').count(), 0);
  await p.fill('#email', 'a@gmial.com'); await p.click('.mails button'); assert.equal(await p.inputValue('#email'), 'a@gmail.com');
  await p.click('[data-act=submit]'); await s.confirm(); await s.ticket();
  assert.ok(await p.locator('.bill li').first().isHidden()); await p.click('.bill summary'); assert.equal(await p.locator('.bill li:visible').count(), 8);
});

test('疯狂连点下单：只有一单', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop(); await s.add(); await p.click('.cart [data-act=checkout]'); await p.fill('#email', 'a@b.com');
  await p.evaluate(() => { for (let i = 0; i < 15; i++) document.querySelector('[data-act=submit]').click(); }); assert.equal(await p.locator('.ask').count(), 1);
  await p.evaluate(() => { const b = document.querySelector('.ask [value=ok]'); for (let i = 0; i < 9; i++) b.click(); }); await s.ticket(); assert.equal((await s.orders()).length, 1);
});

test('服务器收到了但手机没收到回应，接着刷新：自动找回，不会多单', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop(); await s.add();
  await p.route('**/api/orders', async (r) => { await r.fetch(); await r.abort(); }); await s.checkout(); await s.confirm(); await nap(300); await p.unroute('**/api/orders'); await p.reload();
  const c = await s.ticket(), list = await s.orders(); assert.deepEqual([list.length, list[0].pickupCode, await s.cart()], [1, c, []]);
});

test('时断时续自动重发；一直不通保留购物车，再点一次成功', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop();
  let n = 0; await p.route('**/api/orders', (r) => (n++ < 2 ? r.abort() : r.continue())); await s.buy(); assert.equal((await s.orders()).length, 1);
  await p.keyboard.press('Escape'); await s.closed(); await p.unroute('**/api/orders'); await p.route('**/api/orders', (r) => r.abort());
  await s.add(); await s.checkout(p, ''); await s.confirm(); await p.waitForSelector('text=不会重复下单', { timeout: 9000 }); assert.deepEqual(await s.cart(), [1]);
  await p.unroute('**/api/orders'); await p.click('[data-act=submit]'); await s.confirm(); await s.ticket(); assert.equal((await s.orders()).length, 2);
});

test('离线有提示；服务器重启后自动重连并拿到新价格', async (t) => {
  const s = await boot(t), p = s.page, x = await s.product(); await s.shop(); await s.add();
  await s.ctx.setOffline(true); await p.waitForSelector('.net:not([hidden])'); await s.checkout(); await p.waitForSelector('text=已离线'); await s.ctx.setOffline(false); await p.waitForSelector('.net', { state: 'hidden' });
  await s.stop(); await nap(300); await s.start(); await s.admin('PUT', '/products/' + x.id, { ...x, skus: [{ ...x.skus[0], price: 2500 }] });
  await p.waitForFunction(() => document.querySelector('#list .num')?.textContent.includes('25'), null, { timeout: 15000 });
});

test('改价：先提示，点“再看看”不下单，确认后按新价成交', async (t) => {
  const s = await boot(t), p = s.page, x = await s.product(); await s.shop(); await s.add(); await p.click('.cart [data-act=checkout]'); await p.fill('#email', 'a@b.com');
  await p.route('**/api/{quote,catalog}', (r) => r.abort()); await s.admin('PUT', '/products/' + x.id, { ...x, skus: [{ ...x.skus[0], price: 1200 }] });
  await p.click('[data-act=submit]'); await s.confirm(); await p.waitForSelector('.ask:has-text("价格变了")'); await p.click('.ask [value=no]'); await nap(200); assert.equal((await s.orders()).length, 0);
  await p.click('[data-act=submit]'); await s.confirm(); await p.waitForSelector('.ask:has-text("价格变了")'); await s.confirm(); await s.ticket(); assert.equal((await s.orders())[0].totalAmount, 1200);
});

test('两人抢最后一件：后者看到售罄，一键移除，可撤销', async (t) => {
  const s = await boot(t), p = s.page; await s.product({ skus: [{ specName: '默认', price: 1000, stock: 1 }] }); await s.product({ name: '别的' });
  const q = await (await s.context()).newPage(); await s.shop(); await s.shop('', q); const pick = (x) => x.locator('.tile:has-text("立牌") .add').click();
  await pick(p); await pick(q); await s.add(p, 0); await s.checkout(q); await s.confirm(q); await s.ticket(q);
  await p.click('.bagbox'); await p.waitForSelector('.warn-t:has-text("售罄")'); assert.ok(await p.locator('[data-act=checkout]').isDisabled());
  await p.click('.warn-t button'); await p.waitForFunction(() => document.querySelectorAll('.cart .line').length === 1); assert.ok(await p.locator('[data-act=checkout]').isEnabled()); await p.click('.toast button'); await p.waitForSelector('.warn-t');
});

test('取消订单：从列表里消失；超时、摊主取消的会告诉一声', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop(); await s.buy();
  await p.click('[data-act=cancel]'); await s.confirm(); await p.waitForSelector('.mine-none'); assert.equal((await s.orders())[0].status, 'cancelled'); assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.orders)), []);
  await p.keyboard.press('Escape'); await s.closed(); await s.buy(p, ''); const [o] = await s.orders(); await s.admin('POST', `/orders/${o.id}/cancel`, {}); await p.waitForSelector('.shut');
  await p.click('.sheet-foot a'); await p.waitForSelector('.mine .cancelled:has-text("摊主取消了")'); await p.click('[data-act=dismiss]'); await p.waitForSelector('.mine-none');
});

test('改单：原购物车不受影响；改到一半被取货会退回并提示', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product({ skus: [{ specName: '默认', price: 1000, stock: 3 }] }); await s.shop(); await s.buy();
  await p.keyboard.press('Escape'); await s.closed(); await s.add(); const [o] = await s.orders();
  await p.click('.mine-open'); await p.click('.mine a'); await p.click('[data-act=edit]'); await p.waitForSelector('.cart h2:has-text("改单")'); await s.closed(); assert.equal(await p.inputValue('#cart .step input'), '1');
  const box = p.locator('#cart .step input'); await box.fill('9'); await box.press('Enter'); assert.equal(await box.inputValue(), '3', '自己占的 1 件加上剩的 2 件');
  await box.fill('2'); await box.press('Enter'); await p.click('.cart [data-act=checkout]'); await p.click('[data-act=submit]'); await s.confirm(); await s.ticket();
  const [now] = await s.orders(); assert.deepEqual([now.items.reduce((n, i) => n + i.qty, 0), now.email, now.version], [2, 'a@example.com', 2]);
  await p.click('[data-act=edit]'); await p.waitForSelector('.cart h2:has-text("改单")'); await s.closed(); await s.admin('POST', `/orders/${o.id}/pickup`, { version: 2 }); await nap(400);
  await p.click('#cart .step [data-act=dec]'); await p.click('.cart [data-act=checkout]'); await p.click('[data-act=submit]'); await s.confirm(); await p.waitForSelector('.shut'); assert.deepEqual(await s.cart(), [1], '原来的购物车还在');
});

test('换手机找回：订单号直达；邮箱列出全部、取件码打开；填错有说明', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await s.shop(); await s.buy(); const q = await (await s.context()).newPage(), [o] = await s.orders(); await s.shop('#/orders', q);
  const find = async (v) => { await q.fill('#find input', v); await q.click('#find .btn'); };
  await find('1234'); await q.waitForSelector('#found:has-text("这是取件码")'); await find('260101-AAAAAA'); await q.waitForSelector('#found:has-text("没有找到")'); await find('none@example.com'); await q.waitForSelector('#found:has-text("没有订单")');
  await find('A@example.com'); await q.waitForSelector('.hints li'); assert.ok(!(await q.textContent('#found')).includes(o.pickupCode)); await q.fill('#mailpick input', o.pickupCode === '0000' ? '0001' : '0000'); await q.click('#mailpick .btn'); await q.waitForSelector('#mailpick .err:has-text("不对")');
  await q.fill('#mailpick input', o.pickupCode); await q.click('#mailpick .btn'); assert.equal(await s.ticket(q), o.pickupCode);
  const r = await (await s.context()).newPage(); await s.shop('#/orders', r); await r.fill('#find input', o.orderNo.toLowerCase().replace('-', '')); await r.keyboard.press('Enter'); assert.equal(await s.ticket(r), o.pickupCode);
});

test('开通邮件后：邮箱收验证码，一次找回名下全部订单', async (t) => {
  const box = [], s = await boot(t, { app: { mailOptions: { send: async (c, m) => { box.push(m); } } } }), p = s.page; await s.product();
  await s.admin('PUT', '/mail', { on: true, host: 'h.example.com', port: 465, user: '', pass: '', from: 'a@example.com', siteUrl: s.base });
  await s.shop(); await s.buy(); await p.keyboard.press('Escape'); await s.closed(); await s.buy(p, '');
  const q = await (await s.context()).newPage(); await s.shop('#/orders', q); await q.fill('#find input', 'a@example.com'); await q.click('#find .btn'); await q.waitForSelector('#mailcode'); for (let i = 0; i < 50 && !box.some((m) => m.subject.startsWith('验证码')); i++) await nap(50);
  await q.fill('#mailcode input', box.find((m) => m.subject.startsWith('验证码')).subject.slice(-6)); await q.click('#mailcode .btn'); await q.waitForFunction(() => document.querySelectorAll('.mine li').length === 2);
});

test('摊位码：直接打开不能下单，扫码打开可以，刷新后仍有效', async (t) => {
  const s = await boot(t), p = s.page; await s.product(); const { rules } = await s.admin('GET', '/settings'), r = (await s.admin('PUT', '/rules', { ...rules, boothOn: true })).rules;
  await s.shop(); await s.add(); await s.checkout(); await s.confirm(); await p.waitForSelector('.toast.err:has-text("扫摊位")'); await p.goto(`${s.base}/shop?e=${s.E}&k=${r.boothKey}`); await p.waitForSelector('#list'); assert.ok(!p.url().includes(r.boothKey)); await p.reload(); await p.waitForSelector('#cart .bagbox'); await s.checkout(p, ''); await s.confirm(); await s.ticket();
});

test('两个标签页同步；正在看的商品被下架、删除', async (t) => {
  const s = await boot(t), p = s.page, x = await s.product(); await s.shop(); const q = await s.ctx.newPage(); await s.shop('', q); await s.add(q); await p.waitForFunction(() => document.querySelector('#list .step input')?.value === '1');
  await p.click('#list h3'); await p.waitForSelector('.rows'); await s.admin('PATCH', `/products/${x.id}/status`, { status: 'off' }); await p.waitForSelector('.off-t:has-text("已下架")'); await s.admin('DELETE', '/products/' + x.id); await p.waitForSelector('.sheet .empty:has-text("不存在")');
});
