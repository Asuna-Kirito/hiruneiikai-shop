/* 新订单提醒：打开、试一下、系统真把通知弹出来、点了回到订单页；用不了的机器说清楚怎么办 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, DESK, nap, PHONE, SAFARI } from './helpers.js';

const shot = (p, n) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); return p.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }); } };
/* 测试用的浏览器连不上真的推送服务：登记这一步换成假的，其余都是真的 */
const FAKE = (mode) => { const make = (key) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', options: { applicationServerKey: key.buffer || key }, unsubscribe: async () => { sessionStorage.sub = ''; return true; }, toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } }) }); let cur = null;
  PushManager.prototype.getSubscription = async () => cur; PushManager.prototype.subscribe = async (o) => { if (mode === 'dead') throw new DOMException('Registration failed - push service error', 'AbortError'); return (cur = make(o.applicationServerKey)); }; };
test('打开提醒、刷新还在、关掉；通知真的弹出来', { skip: SAFARI }, async (t) => {
  const box = [], s = await boot(t, { context: PHONE, app: { pushOptions: { gap: 200, fetcher: async (u, o) => { box.push(o); return { status: 201 }; } } } }), prod = await s.product(), p = await s.adminPage('#/orders', PHONE), ctx = p.context(); await ctx.grantPermissions(['notifications'], { origin: s.base }); await ctx.addInitScript(FAKE, ''); await p.reload(); await p.waitForSelector('[data-act=alerts].ico');
  await p.click('[data-act=alerts].ico'); await p.waitForSelector('.alerts [name=push]'); await shot(p, 'push-off'); assert.equal(await p.isChecked('[name=push]'), false); assert.equal(await p.isVisible('[data-try]'), false); await p.click('[name=push]'); await p.waitForSelector('.toast:has-text("打开了")'); assert.ok(await p.isVisible('[data-try]')); assert.equal((await s.app.db.get('SELECT COUNT(*) n FROM pushes')).n, 1); await nap(400); await shot(p, 'push-on');
  await p.click('[name=ring]'); assert.ok(await p.isChecked('[name=ring]')); await p.click('.pop-x');
  await s.shop(); await s.buy(); for (let i = 0; i < 60 && !box.length; i++) await nap(50); assert.equal(box.length, 1, '下单就推');
  await p.reload(); await p.waitForSelector('[data-act=alerts].ico'); await p.click('[data-act=alerts].ico'); await p.waitForSelector('.alerts'); assert.ok(await p.isChecked('[name=push]'), '刷新还开着');
  const cdp = await ctx.newCDPSession(p), regs = new Promise((ok) => cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { if (e.registrations[0]) ok(e.registrations[0].registrationId); })); await cdp.send('ServiceWorker.enable'); const registrationId = await regs;
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: s.base, registrationId, data: JSON.stringify({ title: '3 笔新订单', body: '现场　5 件　¥120', tag: 'order-1' }) }); let l = []; for (let i = 0; i < 60 && !l.length; i++) { await nap(50); l = await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.tag])); } assert.deepEqual(l, [['3 笔新订单', '现场　5 件　¥120', 'order-1']]);
  await p.click('[name=push]'); await p.waitForSelector('.toast:has-text("不再提醒")'); assert.equal((await s.app.db.get('SELECT COUNT(*) n FROM pushes')).n, 0); assert.ok(prod.id);
});
test('用不了的机器：微信、没放到主屏幕的苹果手机、连不上推送服务的安卓，都说清楚', { skip: SAFARI }, async (t) => {
  const s = await boot(t, { context: PHONE }); const see = async (o, init, arg) => { const p = await s.adminPage('#/me', { ...PHONE, ...o }); if (init) { await p.context().addInitScript(init, arg); await p.reload(); } await p.click('[data-act=alerts]'); await p.waitForSelector('.alerts [data-why]'); return p; };
  let p = await see({ userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile MicroMessenger/8.0' }); assert.match(await p.textContent('[data-why]'), /系统浏览器/); assert.ok(await p.isDisabled('[name=push]'));
  p = await see({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1' }, () => { delete window.PushManager; }); assert.match(await p.textContent('[data-why]'), /添加到主屏幕/); await nap(600); await shot(p, 'push-ios');
  p = await s.adminPage('#/me', DESK); await p.context().grantPermissions(['notifications'], { origin: s.base }); await p.context().addInitScript(FAKE, 'dead'); await p.reload(); await p.click('[data-act=alerts]'); await p.click('.alerts [name=push]'); await p.waitForSelector('[data-why]:has-text("连不上系统的推送服务")'); assert.equal(await p.isChecked('[name=push]'), false); await shot(p, 'push-dead');
});
