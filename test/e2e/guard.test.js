/* 后台「封禁」：查询、手动封、解封、白名单；手机上也点得到 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, DESK, PHONE } from './helpers.js';

for (const [name, size] of [['电脑', DESK], ['手机', PHONE]]) test(`后台封禁：查、封、解、白名单（${name}）`, async (t) => {
  const s = await boot(t, { context: size }), p = await s.adminPage('#/stats', size); await p.click('#bans summary'); await p.waitForSelector('#bf'); assert.match(await p.textContent('#bl'), /没有封过谁/);
  await p.click('[data-act=ban-add]'); await p.waitForSelector('text=先填 IP 地址'); await p.fill('#bf [name=ip]', '203.0.113.7'); await p.click('[data-act=ban-add]'); assert.match(await p.textContent('dialog.ask'), /封禁 203.0.113.7.*1 天内打不开网站/s); await p.click('dialog.ask button[value=ok]'); await p.waitForSelector('.bans li.on:has-text("203.0.113.7")'); assert.match(await p.textContent('.bans li.on'), /admin 手动.*封到/s);
  await p.fill('#bf [name=ip]', '127.0.0.1'); await p.click('[data-act=ban-add]'); await p.click('dialog.ask button[value=ok]'); await p.waitForSelector('text=你自己现在用的 IP');
  await p.fill('#bf [name=ip]', '9.9.9.9'); await p.press('#bf [name=ip]', 'Enter'); await p.waitForSelector('text=没查到这个 IP'); await p.fill('#bf [name=ip]', '203.0'); await p.click('#bf [type=submit]'); await p.waitForSelector('.bans li.on');
  if (process.env.SHOT) { await p.locator('#bans').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${process.env.SHOT}/ban_${name === '电脑' ? 'd' : 'm'}.png` }); }
  await p.click('[data-act=ban-end]'); await p.waitForSelector('.bans li:has-text("admin 已解封")'); await p.fill('#bf [name=ip]', '198.51.100.0/24'); await p.click('[data-act=allow-add]'); await p.waitForSelector('.bans li:has-text("198.51.100.0/24")');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '没有横向溢出'); await p.click('[data-act=allow-drop]'); await p.waitForFunction(() => !document.querySelector('[data-act=allow-drop]'));
});
