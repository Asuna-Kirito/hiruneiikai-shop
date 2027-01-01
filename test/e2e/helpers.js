/* 端到端测试公用：真浏览器 + 全新的服务。用本机已装的 Edge，换浏览器设 E2E_CHANNEL=chrome；
   测苹果的内核：npx playwright-core install webkit，再设 E2E_ENGINE=webkit */
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, webkit } from 'playwright-core';
import { createApp } from '../../src/app.js';
import { dbUrl, dropDb } from '../db.js';

let browser;
/** 苹果的内核。模拟限速、真实触摸要用 Chromium 的调试接口，那几项在它上面跳过 */
export const SAFARI = process.env.E2E_ENGINE === 'webkit';
before(async () => { browser = SAFARI ? await webkit.launch() : await chromium.launch({ channel: process.env.E2E_CHANNEL || 'msedge' }); });
after(() => browser.close());
export const PASS = 'test-pass-9';
export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' }, DESK = { viewport: { width: 1400, height: 900 }, locale: 'zh-CN' };
export const nap = (ms) => new Promise((r) => setTimeout(r, ms));
export const day = (n = 0) => new Date(Date.now() + 288e5 + n * 864e5).toISOString().slice(0, 10);

export async function boot(t, { context = PHONE, app = {}, noEvent = false, askPay = false } = {}) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
  const start = (port) => new Promise((ok) => { const a = createApp({ dataDir, dbUrl: dbUrl(dataDir), backupDir: dataDir + '-bk', adminPassword: PASS, withSeed: false, forceChange: false, ...app }); a.server.listen(port, '127.0.0.1', () => ok(a)); });
  const s = { app: await start(0) }, port = s.app.server.address().port;
  s.base = `http://127.0.0.1:${port}`;
  s.stop = () => s.app.close();
  s.start = async () => { s.app = await start(port); };
  const login = await fetch(s.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: PASS }) });
  const cookie = login.headers.getSetCookie()[0].split(';')[0];
  s.admin = async (method, url, body) => { const r = await fetch(s.base + '/api/admin' + url, { method, headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), j = await r.json(); assert.ok(r.ok, `${method} ${url} ${JSON.stringify(j)}`); return j; };
  s.orders = async (q = '') => (await s.admin('GET', '/orders' + q)).orders;
  s.event = async (o = {}) => (await s.admin('POST', '/events', { name: '现场', status: 'on', accepting: true, ...o })).event;
  if (!askPay && !app.forceChange) await s.admin('PUT', '/rules', { ...(await s.admin('GET', '/settings')).rules, askPay: false }); // 别的测试不管收款方式，一步取货
  s.E = noEvent ? 0 : (await s.event()).id;
  s.product = async ({ skus = [{ specName: '默认', price: 1000 }], ...o } = {}) => (await s.admin('POST', '/products', { name: '立牌', description: '', category: '', images: [], status: 'on', sort: 0, events: s.E ? [s.E] : [], ...o, skus: skus.map((k) => ({ ...k, stock: typeof k.stock === 'number' ? { [s.E]: k.stock } : k.stock })) })).product;
  /** 发一条公告，body 是纯文字 */
  s.post = async ({ body = '', ...o }) => (await s.admin('POST', '/posts', { title: '公告', tag: '', date: day(), status: 'on', body: body ? { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: body }] }] } : null, ...o })).post;
  const ctxs = [], errors = [];
  s.context = async ({ askMail = false, ...o } = context) => { const c = await browser.newContext({ locale: 'zh-CN', ...o }); if (!askMail) await c.addInitScript(() => { try { localStorage.noMail ??= String(Date.now()); } catch { /* 空白页 */ } }); /* 平时不弹“留一个找回密码的邮箱” */ ctxs.push(c); c.on('weberror', (e) => errors.push(e.error().message)); return c; };
  s.ctx = await s.context();
  s.page = await s.ctx.newPage();
  s.shop = async (hash = '', page = s.page) => { await page.goto(s.base + '/shop' + hash); await page.waitForSelector('.tile, .empty, .shows'); };
  s.adminPage = async (hash = '', o = { viewport: { width: 1280, height: 850 } }, at = '/admin') => { const c = await s.context(o), [name, value] = cookie.split(/=(.*)/s); await c.addCookies([{ name, value, url: s.base }]); const p = await c.newPage(); await p.goto(s.base + at + hash); await p.waitForSelector('#menu a', { state: at === '/manage' ? 'attached' : 'visible' }); return p; };
  /** 购物车里各规格的数量，直接读存储 */
  s.cart = (page = s.page) => page.evaluate(() => Object.values(JSON.parse(localStorage.carts || '{}')).flatMap((c) => c.items.map((i) => i.qty)));
  /** 等弹层的关闭动画放完：放完之前，后面的页面点不到 */
  s.closed = (page = s.page) => page.waitForSelector('#sheet:not([open])', { state: 'attached' });
  /** 加一件 → 结算 → 填邮箱 → 确认，停在票据页 */
  s.add = (page = s.page, i = 0) => page.locator('#list .step .add').nth(i).click();
  s.checkout = async (page = s.page, mail = 'a@example.com') => { await page.click('.cart [data-act=checkout]'); if (mail) await page.fill('#email', mail); await page.click('[data-act=submit]'); };
  s.confirm = (page = s.page) => page.click('.ask [value=ok]');
  s.buy = async (page = s.page, mail) => { await s.add(page); await s.checkout(page, mail); await s.confirm(page); await s.ticket(page); };
  /** 等出票动画结束，返回取件码 */
  s.ticket = async (page = s.page) => { await page.waitForSelector('.slip'); await page.waitForFunction(() => !document.querySelector('#sheet').dataset.printing); await nap(50); return page.locator('.code').getAttribute('aria-label').then((x) => x.slice(-4)); };
  t.after(async () => {
    await Promise.all(ctxs.map((c) => c.close()));
    await s.app.close(); await dropDb(dataDir);
    rmSync(dataDir, { recursive: true, force: true }); rmSync(dataDir + '-bk', { recursive: true, force: true });
    assert.deepEqual(errors, [], '页面不应有未捕获的脚本错误：' + errors.join(' | '));
  });
  return s;
}
