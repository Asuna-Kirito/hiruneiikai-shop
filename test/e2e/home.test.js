/* 主页：翻页阻尼、公告、商品带、关注、页脚、语言 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, DESK, nap, PHONE, SAFARI } from './helpers.js';

const at = (p) => p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.belt-run')).transform).e);
const now = (p) => p.evaluate(() => document.body.dataset.page);
const until = (p, id) => p.waitForFunction((x) => document.body.dataset.page === x && !document.querySelector('.page[style*="z-index: 2"]'), id);
const open = async (s, p = s.page) => { await p.goto(s.base + '/'); await p.waitForSelector('.belt .tile', { state: 'attached' }); await nap(300); };

test('翻页有阻尼：滚一下弹回来，多滚几下才翻；翻完余力不会连跳；键盘、页码点也行', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product(); await s.event({ name: '春季展', startsOn: day(5) }); await open(s);
  const ids = await p.locator('.page').evaluateAll((l) => l.map((x) => x.id)); assert.deepEqual(ids, ['hero', 'news', 'goods', 'follow']); await p.mouse.move(700, 450);
  await p.mouse.wheel(0, 100); await nap(150); assert.ok(await p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('#hero')).transform).f) < -8, '被拽动一点'); await nap(1100); assert.equal(await now(p), 'hero'); assert.equal(await p.evaluate(() => Math.round(new DOMMatrix(getComputedStyle(document.querySelector('#hero')).transform).f)), 0, '弹回原位');
  // 四格滚轮翻页，紧跟着一长串越来越小的触控板余力，中间不停
  await p.evaluate(async () => { for (const d of [100, 100, 100, 100, ...Array.from({ length: 80 }, (_, i) => Math.max(4, 80 - i))]) { document.querySelector('#deck').dispatchEvent(new WheelEvent('wheel', { deltaY: d, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 18)); } }); await nap(500); assert.equal(await now(p), 'news', '触控板的余力不会再翻一页');
  await until(p, 'news'); await nap(500); await p.keyboard.press('PageDown'); await until(p, 'goods'); await nap(900); await p.click('#dots [data-to="3"]'); await until(p, 'follow'); await nap(900);
  for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 120); await nap(40); } await nap(900); assert.equal(await now(p), 'follow', '最后一页就是底，页脚已经在这儿'); assert.ok(await p.locator('#foot').isVisible());
  assert.equal(await p.locator('#hero').evaluate((e) => e.inert), true, '别的页不能被键盘碰到'); await p.goto(s.base + '/#news'); await p.reload(); await until(p, 'news');
});

test('手机：手指滑够距离才翻，轻轻一碰会弹回', { skip: SAFARI }, async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await open(s); const c = await s.ctx.newCDPSession(p), ev = (type, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 200, y }] });
  const swipe = async (d, n = 8) => { await ev('touchStart', 600); for (let i = 1; i <= n; i++) { await ev('touchMove', 600 - d * i / n); await nap(25); } await ev('touchEnd'); };
  await swipe(40); await nap(900); assert.equal(await now(p), 'hero'); await swipe(260); await until(p, 'goods'); await nap(900); await swipe(-260); await until(p, 'hero');
});

test('公告：展会自动出现、带摊位号；按标签筛；点开看全文；置顶在最前', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.event({ name: '春季展', city: '成都', booth: 'B07', startsOn: day(9) }); const { site } = await s.admin('GET', '/settings');
  await s.admin('PUT', '/site', { ...site, blocks: site.blocks.map((b) => (b.type === 'news' ? { ...b, items: [{ date: day(-1), tag: '更新', text: '普通一条', body: '', pin: false }, { date: day(-30), tag: '发售', text: '新刊发售', body: '全彩 40 页', url: 'https://example.com/a', pin: true }] } : b)) });
  await p.goto(s.base + '/#news'); await until(p, 'news'); const l = () => p.locator('.board li span').allTextContents(); await p.waitForFunction(() => document.querySelectorAll('.board li').length === 3); assert.match((await l())[0], /新刊发售/); assert.match(await p.textContent('.soon'), /春季展[\s\S]*B07/);
  await p.click('[data-tag="展会"]'); assert.deepEqual(await l(), ['春季展']); await p.click('[data-tag=""]'); await p.click('.board li button >> nth=0'); await p.waitForSelector('.notice-pop:has-text("全彩 40 页") a[href="https://example.com/a"]');
});

test('商品带一直往左走；鼠标放上停，移开继续；拖着走不会误点', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; for (let i = 0; i < 4; i++) await s.product({ name: 'x' + i }); await p.goto(s.base + '/#goods'); await until(p, 'goods'); await p.mouse.move(5, 5); await nap(1000);
  const a = await at(p); await nap(500); assert.ok(await at(p) < a - 8, '在走'); const b = await p.locator('.belt-view').boundingBox(), x = b.x + b.width / 2, y = b.y + 100; await p.mouse.move(x, y); await nap(900); const c = await at(p); await nap(400); assert.ok(Math.abs(await at(p) - c) < 1, '停住');
  await p.mouse.down(); await p.mouse.move(x - 160, y, { steps: 8 }); await nap(150); await p.mouse.up(); await nap(300); assert.equal(new URL(p.url()).pathname, '/', '拖动不算点击'); assert.ok(Math.abs(await at(p) - c) > 60);
  await nap(1500); await p.mouse.move(x, 5); await nap(900); const d = await at(p); await nap(500); assert.notEqual(await at(p), d); assert.ok(await p.evaluate(() => document.querySelector('.belt-run').getBoundingClientRect().right > innerWidth), '右边不留空');
});

test('关注：点了才出二维码；QQ 答错晃一下、答对给群号；没设置的说明白', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await p.goto(s.base + '/#follow'); await until(p, 'follow'); await p.click('.door.taobao'); await p.waitForSelector('.toast:has-text("还没开")');
  await s.admin('PUT', '/follow', { taobao: { url: 'https://shop1.taobao.com/' }, pdd: {}, qq: { no: '123456789', question: '她最喜欢做什么', answers: ['睡觉'] } }); await p.waitForFunction(() => document.querySelector('.door.qq small')?.textContent === '答题进群'); assert.ok(!(await p.content()).includes('123456789')); assert.equal(await p.locator('.qr-img').count(), 0); assert.equal(await now(p), 'follow', '后台一改，页面不会跳走');
  await p.click('.door.taobao'); await p.waitForSelector('.pop svg.qr-img'); await s.ctx.route(/taobao/, (r) => r.fulfill({ body: 'ok' })); const [w] = await Promise.all([s.ctx.waitForEvent('page'), p.click('.pop .btn')]); assert.match(w.url(), /shop1\.taobao/); await p.waitForSelector('.leave', { state: 'detached' }); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' });
  await p.click('.door.qq'); await p.fill('.pop input', '吃'); await p.keyboard.press('Enter'); await p.waitForSelector('.pop .err:has-text("不对")'); await p.fill('.pop input', '睡觉'); await p.keyboard.press('Enter'); await p.waitForSelector('.group:has-text("123456789")');
  const h = await p.evaluate(() => { const a = document.querySelector('.ways-h h2').getBoundingClientRect(), b = document.querySelector('.door').getBoundingClientRect(); return Math.abs(a.left - b.left - 34); }); assert.ok(h < 3, '标题和第一扇门的上沿对齐');
});

test('页脚只有版权和两个入口；反馈写到一半关掉不丢；图片右键被挡', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product(); await p.goto(s.base + '/#follow'); await until(p, 'follow'); assert.match(await p.textContent('#foot'), /午睡委员会[\s\S]*©[\s\S]*请勿转载或用于商业用途/); assert.deepEqual(await p.locator('#foot nav > *').allTextContents(), ['隐私说明', '反馈问题']);
  await p.click('#foot [data-page=privacy]'); await p.waitForSelector('.pop.doc'); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' }); await p.click('#foot [data-feedback]'); await p.fill('.pop textarea', '点了没反应'); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' }); await p.goto(s.base + '/shop'); await p.click('#foot [data-feedback]'); assert.equal(await p.inputValue('.pop textarea'), '点了没反应'); await p.click('.pop .btn'); await p.waitForSelector('.toast:has-text("收到了")');
  await p.goto(s.base + '/'); await p.waitForSelector('#kv'); assert.equal(await p.evaluate(() => document.querySelector('#kv').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))), false);
});

test('四种语言：切换后全站跟着变、记得住、没有漏翻的中文；下单报错也是对应语言', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product({ name: 'Badge', skus: [{ specName: 'A', price: 1000 }] }); await p.goto(s.base + '/shop'); await p.waitForSelector('#list'); await p.click('[data-lang-open]'); await p.click('[data-lang=en]'); await p.waitForSelector('html[lang=en] #list'); assert.match(await p.textContent('.seg'), /Event pickup[\s\S]*Online/); assert.match(await p.textContent('.tile .num'), /CN¥10/);
  await s.add(); await p.click('.cart [data-act=checkout]'); await p.fill('#email', '11@11'); await p.click('[data-act=submit]'); await p.waitForSelector('#mail-err:has-text("valid email")'); await s.admin('PUT', '/accepting', { on: false }); await s.admin('PUT', '/accepting', { on: true });
  const han = () => p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) { const e = w.currentNode.parentElement; if (/[\u4e00-\u9fff]/.test(w.currentNode.data) && e.getClientRects().length && !e.closest('.lang, script, .door b, [aria-hidden=true]') && !/现场/.test(w.currentNode.data)) out.push(w.currentNode.data.trim()); } return out; });
  assert.deepEqual(await han(), []); await p.goto(s.base + '/#follow'); await until(p, 'follow'); assert.deepEqual(await han(), []);
  for (const [l, w] of [['ja', 'フォロー'], ['zh-TW', '關注']]) { await p.click('[data-lang-open]'); await p.click(`[data-lang="${l}"]`); await p.waitForSelector(`html[lang="${l}"] .ways-h h2:has-text("${w}")`, { state: 'attached' }); }
});

test('减弱动态、动画库没加载到：普通滚动，内容完整、能下单', async (t) => {
  const s = await boot(t); await s.product(); const a = await s.context({ ...PHONE, reducedMotion: 'reduce' }), p = await a.newPage(); await s.shop('', p); await s.buy(p); await p.goto(s.base + '/'); await p.waitForSelector('#deck.flow .belt-view.still .tile'); await p.evaluate(() => scrollTo(0, 1e6)); await nap(200); assert.ok(await p.evaluate(() => scrollY) > 500);
  const b = await s.context(PHONE); await b.route('**/a/anim-*', (r) => r.abort()); const q = await b.newPage(); await q.goto(s.base + '/'); await q.waitForSelector('#deck.flow .belt .tile'); await s.shop('', q); await s.buy(q, 'b@b.com'); assert.equal((await s.orders()).length, 2);
});
