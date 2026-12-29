/* 外部监控：/healthz 的各种状态、不泄露、不误封；固定的图片探针；运行状态页链接 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { dropDb } from './db.js';
import { boot } from './helpers.js';

const MAIL = { on: true, host: 'smtp.example.com', port: 465, user: '', pass: 'secret', from: 'noreply@example.com', siteUrl: 'https://shop.example.com' };
const hz = async (s, h) => { const r = await s.guest('GET', '/healthz', null, h); return { ...r, brief: [r.status, r.json.ok, r.json.code, r.json.maint, ...Object.values(r.json.checks)].join(' ') }; };
/** 键和值都只能是这些，多一个字都算泄露 */
const clean = (j) => { assert.deepEqual(Object.keys(j), j.ok ? ['ok', 'code', 'maint', 'checks'] : ['ok', 'code', 'reason', 'maint', 'checks']); assert.equal(j.reason, { db_write: 'db_write_failed', db_corrupt: 'db_check_failed', disk_low: 'disk_low' }[j.code]); assert.deepEqual(Object.keys(j.checks), ['db', 'disk', 'mail']); assert.ok(['ok', 'maint', 'db_write', 'db_corrupt', 'disk_low'].includes(j.code)); for (const v of Object.values(j.checks)) assert.ok(['ok', 'fail', 'warn', 'off'].includes(v)); };

test('正常、维护中都是 200，分得清；不缓存；HEAD 也行', async (t) => {
  const s = await boot(t); let r = await hz(s); assert.equal(r.brief, '200 true ok false ok ok off'); assert.equal(r.headers.get('cache-control'), 'no-store'); clean(r.json);
  await s.admin('PUT', '/api/admin/maintenance', { on: true }); assert.equal((await s.guest('GET', '/')).status, 503, '确实在维护'); r = await hz(s); assert.equal(r.brief, '200 true maint true ok ok off'); clean(r.json);
  const h = await s.guest('HEAD', '/healthz'); assert.deepEqual([h.status, h.text], [200, '']);
});
test('写不进库 503；报错原文不外露；好了自己恢复', async (t) => {
  const s = await boot(t), run = s.app.db.run; s.app.db.run = () => { throw new Error('SQLITE_FULL /opt/shop/data/shop.db'); }; s.app.beat(); let r = await hz(s); s.app.db.run = run; assert.equal(r.brief, '503 false db_write false fail ok off'); assert.doesNotMatch(r.text, /SQLITE|opt/); clean(r.json); s.app.beat(); assert.equal((await hz(s)).status, 200);
});
test('磁盘不到 1 GB 是 503；看不到剩多少不算故障', async (t) => {
  const real = fs.statfsSync, set = (f) => { fs.statfsSync = f; syncBuiltinESMExports(); }; t.after(() => set(real)); const s = await boot(t);
  set(() => ({ bavail: 9e8, bsize: 1 })); s.app.beat(); let r = await hz(s); assert.equal(r.brief, '503 false disk_low false ok fail off'); clean(r.json); set(() => { throw new Error('x'); }); s.app.beat(); assert.equal((await hz(s)).status, 503, '看不到时保持上一次的'); set(() => ({ bavail: 2e9, bsize: 1 })); s.app.beat(); assert.equal((await hz(s)).status, 200);
});
test('体检没通过 503，重启也记得；修好后再查一次就恢复；没做完不算坏', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hz-'));
  const mark = async (v) => { const a = await boot({ after() {} }, { dataDir: dir }); for (const [k, x] of [['check', v], ['checked', String(Date.now() - 2 * 36e5)]]) a.app.db.run('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, x); await a.app.close(); };
  await mark('row 3 missing from index /data/shop.db'); const s = await boot(t, { dataDir: dir }), r = await hz(s); assert.equal(r.brief, '503 false db_corrupt false fail ok off'); assert.doesNotMatch(r.text, /row|data/); clean(r.json); await s.app.maintain(); assert.equal((await hz(s)).status, 200); await s.app.close();
  await mark('没做完：连不上'); assert.equal((await hz(await boot(t, { dataDir: dir }))).status, 200);
  t.after(async () => { await dropDb(dir); rmSync(dir, { recursive: true, force: true }); }); // 排在关网站后面
});
test('邮件：连着 3 次发不出去是 warn，整体仍然 200；发成一封就恢复', async (t) => {
  let broken = true; const s = await boot(t, { mailOptions: { send: async () => { if (broken) throw Object.assign(new Error('535 auth failed'), { permanent: true }); } } }), send = async (n) => { for (let i = 0; i < n; i++) s.app.mailer.queue(`a${i}@example.com`, { subject: 'x', text: 'x' }); for (let i = 0; i < 200 && s.app.db.get('SELECT 1 FROM outbox'); i++) await new Promise((r) => setTimeout(r, 10)); await new Promise((r) => setTimeout(r, 20)); };
  await s.admin('PUT', '/api/admin/mail', MAIL); assert.equal((await hz(s)).json.checks.mail, 'ok'); await send(2); assert.equal((await hz(s)).json.checks.mail, 'ok', '一两个填错的邮箱不算'); await send(1); const r = await hz(s); assert.equal(r.brief, '200 true ok false ok ok warn'); assert.doesNotMatch(r.text, /535/); broken = false; await send(1); assert.equal((await hz(s)).json.checks.mail, 'ok');
});
test('监控和被封的 IP 共用出口也照样能查；狂刷 /healthz 不行', { timeout: 60000 }, async (t) => {
  const s = await boot(t, { trustProxy: true }), ip = { 'X-Forwarded-For': '203.0.113.90' }; assert.equal((await s.admin('POST', '/api/admin/bans', { ip: '203.0.113.90', hours: 1 })).status, 200); assert.equal((await s.guest('GET', '/api/catalog', null, ip)).status, 429);
  for (let i = 0; i < 60; i++) assert.equal((await hz(s, ip)).status, 200); assert.equal((await s.guest('GET', '/healthz', null, ip)).status, 429); assert.equal((await s.guest('GET', '/healthzz', null, { 'X-Forwarded-For': '203.0.113.91' })).status, 404);
});
test('图片探针：文件在、是 WebP，图片域名和主域名都能取；防盗链没动', async (t) => {
  const s = await boot(t, { imgHost: 'https://img.example.com' }), r = await fetch(s.base + '/img/health.webp', { headers: { 'Sec-Fetch-Site': 'cross-site' } }), b = Buffer.from(await r.arrayBuffer()); assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('access-control-allow-origin')], [200, 'image/webp', '*']); assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP'); assert.ok(b.length < 1000);
  assert.equal((await s.guest('GET', '/uploads/' + 'a'.repeat(32) + '.webp', null, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
});
test('运行状态页链接：http、https 都照原样存；别的不收；能清空', async (t) => {
  const s = await boot(t), site = (await s.admin('GET', '/api/admin/settings')).json.site, put = (statusUrl) => s.admin('PUT', '/api/admin/site', { ...site, statusUrl }), pub = async () => (await s.guest('GET', '/api/site')).json.site.statusUrl; assert.equal(site.statusUrl, '');
  for (const u of ['https://status.example.com/', 'http://status.example.com:3001/status/main']) { assert.equal((await put(u)).status, 200); assert.equal(await pub(), u); }
  for (const u of ['javascript:alert(1)', 'ftp://a.example.com', 'status.example.com', 'https://u:p@a.example.com']) assert.equal((await put(u)).status, 400, u); assert.equal((await put('')).status, 200); assert.equal(await pub(), '');
});
