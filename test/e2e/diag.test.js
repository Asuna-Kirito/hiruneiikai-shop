/* 设置 → 诊断：复制报告、生成钥匙、照着给出的命令真读得到、作废 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { boot, nap, PASS, PHONE } from './helpers.js';
const shot = async (p, n) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); await nap(500); await p.screenshot({ path: path.join(process.env.SHOTS, n + '.png'), fullPage: true }); } };
test('诊断页：复制、钥匙、作废', async (t) => {
  const s = await boot(t), p = await s.adminPage('#/settings/diag', PHONE); await p.waitForSelector('[data-act=dg-copy]'); await p.evaluate(() => { navigator.clipboard.writeText = async (x) => { window.__c = x; }; }); await p.click('[data-act=dg-copy]'); await p.waitForFunction(() => window.__c?.startsWith('# 网站诊断报告')); await p.click('#diag summary'); await shot(p, 'diag');
  await p.click('[data-act=dg-key]'); await p.fill('dialog.panel [name=password]', PASS); await p.click('dialog.panel [data-k=save]'); await p.waitForSelector('[data-act=dg-how]'); await p.waitForSelector('dialog.panel', { state: 'detached' }); await p.click('[data-act=dg-how]'); await p.waitForFunction(() => window.__c?.includes('Bearer diag_')); const say = await p.evaluate(() => window.__c), k = /Bearer (\S+)" (\S+)$/.exec(say); const r = await fetch(k[2], { headers: { Authorization: 'Bearer ' + k[1] } }); assert.equal(r.status, 200); assert.match(await r.text(), /## 数据库/); await shot(p, 'diag-key');
  await p.reload(); await p.waitForSelector('[data-act=dg-drop]'); assert.ok(!(await p.textContent('#diag')).includes('Bearer'), '只显示一次'); await p.click('[data-act=dg-drop]'); await p.click('.ask [value=ok]'); await p.waitForSelector('.toast:has-text("作废了")'); assert.equal((await fetch(k[2], { headers: { Authorization: 'Bearer ' + k[1] } })).status, 401);
});
