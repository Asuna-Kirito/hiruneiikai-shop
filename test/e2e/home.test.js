/* 主页：翻页阻尼、公告、商品带、关注、页脚、语言 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, DESK, nap, PHONE, SAFARI } from './helpers.js';

const at = (p) => p.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.belt-run')).transform).e);
const now = (p) => p.evaluate(() => document.body.dataset.page);
const until = (p, id) => p.waitForFunction((x) => document.body.dataset.page === x && !document.querySelector('.page[style*="z-index: 2"]'), id);
const open = async (s, p = s.page) => { await p.goto(s.base + '/'); await p.waitForSelector('.belt .tile', { state: 'attached' }); await nap(300); };

test('翻页：滚一格就翻；触控板的余力不会连跳；一点点抖动不翻；键盘、页码点也行', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product(); await s.event({ name: '春季展', startsOn: day(5) }); await open(s); await until(p, 'hero'); await nap(400); assert.deepEqual(await p.locator('.page').evaluateAll((l) => l.map((x) => x.id)), ['hero', 'news', 'goods', 'follow']); await p.mouse.move(700, 450);
  await p.mouse.wheel(0, 30); await nap(1100); assert.equal(await now(p), 'hero', '轻轻一碰不翻');
  await p.evaluate(async () => { for (const d of [100, ...Array.from({ length: 70 }, (_, i) => Math.max(4, 80 - i))]) { document.querySelector('#deck').dispatchEvent(new WheelEvent('wheel', { deltaY: d, bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 18)); } }); await nap(500); assert.equal(await now(p), 'news', '一格就翻，余力不再翻一页');
  await until(p, 'news'); await nap(500); await p.keyboard.press('PageDown'); await until(p, 'goods'); await nap(900); await p.click('#dots [data-to="3"]'); await until(p, 'follow'); await nap(900); await p.mouse.wheel(0, 100); await nap(900); assert.equal(await now(p), 'follow'); assert.ok(await p.locator('#foot').isVisible()); await p.mouse.wheel(0, -100); await until(p, 'goods');
});

test('手机：手指滑够距离才翻，轻轻一碰会弹回', { skip: SAFARI }, async (t) => {
  const s = await boot(t), p = s.page; await s.product(); await open(s); const c = await s.ctx.newCDPSession(p), ev = (type, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 200, y }] });
  const swipe = async (d, n = 8) => { await ev('touchStart', 600); for (let i = 1; i <= n; i++) { await ev('touchMove', 600 - d * i / n); await nap(25); } await ev('touchEnd'); };
  await swipe(40); await nap(900); assert.equal(await now(p), 'hero'); await swipe(260); await until(p, 'goods'); await nap(900); await swipe(-260); await until(p, 'hero');
});

test('公告：展会自动出现、带摊位号；按标签筛；点开看全文；置顶在最前', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.event({ name: '春季展', city: '成都', booth: 'B07', startsOn: day(9) });
  await s.post({ date: day(-1), tag: '更新', title: '普通一条' }); await s.post({ date: day(-30), tag: '发售', title: '新刊发售', body: '全彩 40 页', url: 'https://example.com/a', pin: true });
  await p.goto(s.base + '/#news'); await until(p, 'news'); const l = () => p.locator('.board li button > span').allTextContents(); await p.waitForFunction(() => document.querySelectorAll('.board li').length === 2); assert.match((await l())[0], /新刊发售/); /* 展会在右边，左边不重复；按标签筛时照样找得到 */ assert.match(await p.textContent('.soon'), /春季展[\s\S]*B07/);
  await p.click('[data-tag="参展"]'); assert.deepEqual(await l(), ['春季展未开始']); await p.click('[data-tag=""]'); await p.click('.board li button >> nth=0'); await p.waitForSelector('.notice-pop:has-text("全彩 40 页") a[href="https://example.com/a"]');
});

test('商品带一直往左走；鼠标放上停，移开继续；拖着走不会误点', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; for (let i = 0; i < 4; i++) await s.product({ name: 'x' + i }); await p.goto(s.base + '/#goods'); await until(p, 'goods'); await p.mouse.move(5, 5); await nap(1000);
  const a = await at(p); await nap(500); assert.ok(await at(p) < a - 8, '在走'); const b = await p.locator('.belt-view').boundingBox(), x = b.x + b.width / 2, y = b.y + 100; await p.mouse.move(x, y); await nap(900); const c = await at(p); await nap(400); assert.ok(Math.abs(await at(p) - c) < 1, '停住');
  await p.mouse.down(); await p.mouse.move(x - 160, y, { steps: 8 }); await nap(150); await p.mouse.up(); await nap(300); assert.equal(new URL(p.url()).pathname, '/', '拖动不算点击'); assert.ok(Math.abs(await at(p) - c) > 60);
  await nap(1500); await p.mouse.move(x, 5); await nap(900); const d = await at(p); await nap(500); assert.notEqual(await at(p), d); assert.ok(await p.evaluate(() => document.querySelector('.belt-run').getBoundingClientRect().right > innerWidth), '右边不留空');
});

test('关注：点了才出二维码；QQ 答错晃一下、答对给群号；没设置的说明白', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await p.goto(s.base + '/#follow'); await until(p, 'follow'); await p.click('.door.taobao'); await p.waitForSelector('.toast:has-text("还没开")');
  await s.admin('PUT', '/follow', { taobao: { url: 'https://shop1.taobao.com/' }, pdd: {}, qq: { no: '123456789', kind: '', question: '她最喜欢做什么', answers: ['睡觉'] } }); await p.waitForFunction(() => document.querySelector('.door.qq small')?.textContent === '答题进群'); assert.ok(!(await p.content()).includes('123456789')); assert.equal(await p.locator('.qr-img').count(), 0); assert.equal(await now(p), 'follow', '后台一改，页面不会跳走');
  await p.click('.door.taobao'); await p.waitForSelector('.pop img.qr-img[src^="data:"]'); await s.ctx.route(/taobao/, (r) => r.fulfill({ body: 'ok' })); const [w] = await Promise.all([s.ctx.waitForEvent('page'), p.click('.pop .btn')]); assert.match(w.url(), /shop1\.taobao/); await p.waitForSelector('.leave', { state: 'detached' }); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' });
  await p.click('.door.qq'); await p.fill('.pop input', '吃'); await p.keyboard.press('Enter'); await p.waitForSelector('.pop .err:has-text("不对")'); await p.fill('.pop input', '睡觉'); await p.keyboard.press('Enter'); await p.waitForSelector('.group:has-text("123456789")');
  const h = await p.evaluate(() => { const a = document.querySelector('.ways-h h2').getBoundingClientRect(), b = document.querySelector('.door').getBoundingClientRect(); return Math.abs(a.left - b.left - 34); }); assert.ok(h < 3, '标题和第一扇门的上沿对齐');
});

test('页脚只有版权和三个入口；反馈写到一半关掉不丢；图片右键被挡', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product(); await p.goto(s.base + '/#follow'); await until(p, 'follow'); assert.match(await p.textContent('#foot'), /午睡委员会[\s\S]*©[\s\S]*请勿转载或用于商业用途/); assert.deepEqual(await p.locator('#foot nav > *').allTextContents(), ['全部公告', '隐私政策', '反馈问题']);
  await p.click('#foot [data-page=privacy]'); await p.waitForSelector('.pop.doc'); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' }); await p.click('#foot [data-feedback]'); await p.fill('.pop textarea', '点了没反应'); await p.keyboard.press('Escape'); await p.waitForSelector('.pop', { state: 'detached' }); await p.goto(s.base + '/shop'); await p.click('#foot [data-feedback]'); assert.equal(await p.inputValue('.pop textarea'), '点了没反应'); await p.click('.pop .btn'); await p.click('.pop .btn'); await p.waitForSelector('.toast:has-text("收到了")');
  await p.goto(s.base + '/shop'); await p.waitForSelector('#list'); assert.equal(await p.evaluate(() => { const i = document.createElement('img'); i.src = '/uploads/x.webp'; document.body.append(i); return i.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); }), false);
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

test('背景画：每页一张，后台能换；特效开关记得住；标签页名字不变；不翻页时用静态图', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product(); await s.event({ name: '春季展', city: '成都', booth: 'B07', startsOn: day(9) }); await open(s); const c = (k) => p.evaluate((x) => document.querySelector('#paper').dataset[x], k);
  await p.waitForSelector('#paper.on'); await until(p, 'hero'); assert.match(await p.textContent('.soonest'), /下一场[\s\S]*春季展[\s\S]*B07/);
  for (const n of ['news', 'goods', 'follow']) { await p.keyboard.press('PageDown'); await until(p, n); await nap(900); assert.equal(await c('shot'), n); assert.equal(await p.title(), '午睡委员会'); }
  const img = await s.app && (await (await s.adminPage()).evaluate(async () => { const { uploadAll } = await import('/admin/js/upload.js'); const k = document.createElement('canvas'); k.width = 1600; k.height = 800; const g = k.getContext('2d'); g.fillStyle = '#00c040'; g.fillRect(0, 0, 1600, 800); return (await uploadAll([new File([await new Promise((r) => k.toBlob(r, 'image/png'))], 'a.png', { type: 'image/png' })], 'wide'))[0].url; })), { site } = await s.admin('GET', '/settings'); await s.admin('PUT', '/site', { ...site, blocks: site.blocks.map((b) => (b.type === 'follow' ? { ...b, bg: img, bgx: 30 } : b)) }); await p.waitForSelector(`#follow[data-bg="${img}"]`, { state: 'attached' });
  await p.click('[data-fx]'); assert.equal(await p.getAttribute('[data-fx]', 'aria-pressed'), 'false'); await p.goto(s.base + '/#follow'); await p.reload(); await until(p, 'follow'); assert.equal(await p.getAttribute('[data-fx]', 'aria-pressed'), 'false', '刷新后还是关着'); await nap(1500); const green = await p.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const k = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }), g = k.getContext('2d'); g.drawImage(i, 0, 0); const [r, v, b] = g.getImageData(20, 300, 1, 1).data; return v > r + 30 && v > b; }, (await p.screenshot()).toString('base64')); assert.ok(green, '后台换的图显示出来了'); await p.click('[data-fx]');
  const png = async (q) => { const b = (await q.screenshot()).toString('base64'); return q.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }), g = c.getContext('2d'); g.drawImage(i, 0, 0, 40, 40); return new Set(Array.from({ length: 1600 }, (_, k) => [...g.getImageData(k % 40, k / 40 | 0, 1, 1).data].map((v) => v >> 4).join())).size; }, b); };
  await p.keyboard.press('Home'); await until(p, 'hero'); await nap(1500); assert.ok(await png(p) > 60, '画真的画出来了');
  const q = await (await s.context({ ...PHONE, reducedMotion: 'reduce' })).newPage(); await q.goto(s.base + '/'); await q.waitForSelector('#deck.flow'); await nap(800); assert.equal(await q.locator('#paper').count() && await q.locator('#paper.on').count(), 0); assert.ok(await png(q) > 80, '静态图也在');
});

test('全部公告：主页只放几条，「全部」页分页、筛选、展开、直达某一条', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; for (let i = 0; i < 30; i++) await s.post({ date: day(-i * 20), tag: i % 3 ? '更新' : '发售', title: `第 ${i} 条`, body: `正文 ${i}`, pin: i === 7 });
  await p.goto(s.base + '/#news'); await until(p, 'news'); assert.equal(await p.locator('.board li').count(), 6); await p.click('.board .more'); await p.waitForSelector('.newsroom article'); assert.equal(new URL(p.url()).pathname, '/news'); assert.equal(await p.locator('.newsroom article').count(), 12); assert.match(await p.textContent('.newsroom .yr'), /置顶/);
  await p.click('.newsroom article >> nth=1'); await p.waitForSelector('.newsroom article.on:has-text("正文 0")'); const link = p.url(); assert.match(link, /id=\w{8}/); await p.click('.pager [data-p="3"] >> nth=0'); await p.waitForFunction(() => document.querySelectorAll('.newsroom article').length === 6); await p.click('[data-tag=发售]'); await p.waitForFunction(() => [...document.querySelectorAll('.newsroom article i')].every((x) => x.textContent === '发售')); await p.goto(link); await p.waitForSelector('.newsroom article.on:has-text("正文 0")');
});

test('画不会重复、不留空：宽屏窄屏、网快网慢、特效开关、有没有动画库，都铺满一整幅', async (t) => {
  const s = await boot(t); await s.product();
  for (const [w, h] of [[1998, 846], [1280, 720], [390, 844]]) for (const slow of [false, true]) for (const fx of [undefined, true, false]) for (const lib of [true, false]) {
    const c = await s.context({ viewport: { width: w, height: h }, serviceWorkers: 'block' }), p = await c.newPage(), at = [w, slow ? '慢' : '快', fx, lib].join(' '); if (!lib) await p.route('**/a/anim-*', (r) => r.abort());
    await p.addInitScript(([sl, f]) => { if (sl) Object.defineProperty(navigator, 'connection', { value: { effectiveType: '2g' } }); if (f !== undefined) localStorage.fx = JSON.stringify(f); }, [slow, fx]); await p.goto(s.base + '/'); await p.waitForFunction(() => document.body.dataset.page === 'hero' || document.querySelector('#deck.flow')); await nap(1300);
    const r = await p.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const W = 160, H = 60, k = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = k.getContext('2d'); g.drawImage(i, 0, i.height * .55, i.width, i.height * .3, 0, 0, W, H); const px = g.getImageData(0, 0, W, H).data, same = []; for (let o = 40; o < 110; o++) { let n = 0, m = 0; for (let y = 0; y < H; y += 2) for (let x = 0; x < W - o; x += 2) { const a = (y * W + x) * 4, b = a + o * 4; m++; if (Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]) < 24) n++; } same.push(n / m); } const h = document.querySelector('#hero'), cs = getComputedStyle(h); return { rep: Math.max(...same), flow: !!document.querySelector('#deck.flow'), bg: cs.backgroundImage !== 'none' }; }, (await p.screenshot()).toString('base64'));
    assert.ok(r.rep < .6, `${at}：画重复了 ${r.rep}`); assert.equal(r.bg, r.flow, `${at}：静态图只在普通滚动时出现`); await c.close();
  }
});

test('首屏的字不靠动画才显示：动画停在起点时也看得见', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await s.product(); await s.event({ name: '春季展', startsOn: day(5) }); await open(s); const bad = await p.evaluate(() => { const l = [...document.querySelectorAll('.who, .who *, .intro, .soonest')]; l.forEach((e) => e.getAnimations().forEach((a) => { a.pause(); a.currentTime = 0; })); return l.filter((e) => { const c = getComputedStyle(e); return c.opacity === '0' || c.visibility === 'hidden' || !e.getBoundingClientRect().width; }).map((e) => e.className || e.tagName); }); assert.deepEqual(bad, []);
});

test('页脚的「运行状态」：后台填了才有，新标签打开，商店页也有；清空就没了', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page, link = '#foot a:has-text("运行状态")'; await s.product(); await p.goto(s.base + '/shop'); await p.waitForSelector('#foot nav'); assert.equal(await p.locator(link).count(), 0);
  const a = await s.adminPage('#/home'), save = async (v) => { await a.fill('[name=statusUrl]', v); await a.click('[data-act=s-save]'); await a.waitForFunction(() => document.querySelector('.savebar')?.hidden); }; await save('https://status.example.com');
  for (const u of ['/', '/shop']) { await p.goto(s.base + u); await p.waitForSelector(link, { state: 'attached' }); assert.deepEqual(await p.locator(link).evaluate((a) => [a.href, a.target, a.rel]), ['https://status.example.com/', '_blank', 'noopener noreferrer']); }
  assert.doesNotMatch(await p.locator(link).evaluate((a) => getComputedStyle(a).fontFamily), /Slant|ArtTW|ArtJA/, '艺术字体里没收这几个字');
  await a.reload(); await a.waitForFunction(() => document.querySelector('[name=statusUrl]')?.value === 'https://status.example.com/'); await save(''); await p.goto(s.base + '/shop'); await p.waitForSelector('#foot nav'); assert.equal(await p.locator(link).count(), 0);
});

test('公告入口：一条也有「全部公告」；刚发的不会被以后的展会挤掉；弹窗、顶栏、页脚都能去；关掉公告页就都收起来', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; for (let i = 1; i < 8; i++) await s.event({ name: '以后的展会' + i, city: '成都', startsOn: day(i * 3), endsOn: day(i * 3) }); await p.goto(s.base + '/#news'); await until(p, 'news'); assert.ok(await p.isVisible('.board .more')); assert.match((await p.locator('.board li span').allTextContents()).join(), /展会7.*展会6/, '后加的展会在前');
  await s.post({ date: day(-3), title: '三天前写的' }); await s.post({ date: day(-1), title: '昨天写的' }); await s.post({ date: day(-40), title: '置顶的', pin: true }); await s.post({ date: day(), title: '今天刚发的', body: '正文在这' });
  for (const [ctx, n] of [[DESK, 6], [PHONE, 4]]) { const c = await s.context(ctx), q = await c.newPage(); await q.goto(s.base + '/#news'); await q.waitForSelector('.board li'); await nap(700); const l = await q.locator('.board li button > span').allTextContents(); assert.equal(l.length, n); assert.match(l[0], /置顶的/); assert.match(l[1], /今天刚发的/); assert.match(l[2], /展会7/); await q.locator('.board .more').scrollIntoViewIfNeeded(); assert.ok(await q.isVisible('.board .more')); assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.SHOTS) await q.screenshot({ path: `${process.env.SHOTS}/news-${n}.png` }); await c.close(); }
  await p.reload(); await until(p, 'news'); await p.click('.board li button:has-text("今天刚发的")'); await p.click('.to-all a'); await p.waitForSelector('.newsroom article.on:has-text("正文在这")'); assert.equal(await p.getAttribute('.top .to-news', 'aria-current'), 'page'); await p.goto(s.base + '/shop'); await p.click('.top .to-news'); await p.waitForURL('**/news'); await p.goto(s.base + '/shop'); await p.click('#foot a:has-text("全部公告")'); await p.waitForURL('**/news');
  const st = await s.admin('GET', '/settings'); await s.admin('PUT', '/site', { ...st.site, seen: st.seen.site, blocks: st.site.blocks.map((b) => (b.type === 'news' ? { ...b, on: false } : b)) }); await p.goto(s.base + '/shop'); await p.reload(); await p.waitForSelector('#foot nav'); await nap(400); assert.equal(await p.locator('a[href="/news"]').count(), 0);
});
