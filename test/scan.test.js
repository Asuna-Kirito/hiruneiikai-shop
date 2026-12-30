/* 扫漏洞：真扫的封得住、慢慢扫也封；正常顾客、会场 WiFi、被别的网站陷害的不误伤；公开名单只加重 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot } from './helpers.js';
import { createBadIps, parseIps } from '../src/domain/badips.js';

const get = (s, ip, u, h = {}) => s.guest('GET', u, null, { 'X-Forwarded-For': ip, ...h }).then((r) => r.status), bans = async (s) => (await s.admin('GET', '/api/admin/bans')).json;
const SCAN = ['/.env', '/wp-login.php', '/.git/config', '/phpmyadmin/index.php', '/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php', '/actuator/env', '/backup.sql', '/cgi-bin/luci', '/.aws/credentials'];
test('扫三个就封一天，写清楚找了什么；再犯七天、三十天；时长能改', async (t) => {
  const s = await boot(t, { trustProxy: true }), ip = '203.0.113.70', real = Date.now; t.after(() => { Date.now = real; }); let off = 0; Date.now = () => real() + off;
  assert.equal(await get(s, ip, SCAN[0]), 404); assert.equal(await get(s, ip, SCAN[0]), 404, '同一个反复开只算一个'); assert.equal(await get(s, ip, SCAN[1]), 404); assert.equal(await get(s, ip, '/'), 200); await get(s, ip, SCAN[2]); assert.equal(await get(s, ip, '/'), 429);
  let b = (await bans(s)).bans[0]; assert.equal(b.until - b.at, 864e5); assert.match(b.reason, /扫网站的漏洞：找 \.env、wp-login\.php、\.git/); const again = async () => { for (const u of SCAN.slice(0, 3)) await get(s, ip, u); return s.app.db.get('SELECT * FROM bans ORDER BY id DESC LIMIT 1'); };
  off = 864e5 + 1000; b = await again(); assert.equal(b.until - b.at, 7 * 864e5); off += 7 * 864e5 + 1000; b = await again(); assert.equal(b.until - b.at, 30 * 864e5); off = 0;
  const c = { scan: 10080, other: 60, lists: false }; for (const x of [{ scan: 5 }, { other: 1e9 }, { lists: 1 }, { scan: '60' }]) assert.equal((await s.admin('PUT', '/api/admin/bans/conf', { ...c, ...x })).status, 400); await s.admin('PUT', '/api/admin/bans/conf', c); for (const u of SCAN.slice(3, 6)) await get(s, '203.0.113.71', u); b = (await bans(s)).bans.find((x) => x.ip === '203.0.113.71'); assert.equal(b.until - b.at, 7 * 864e5);
  assert.equal((await bans(s)).conf.other, 60);
});
test('一小时才试一个的，照样抓到', async (t) => {
  const s = await boot(t, { trustProxy: true }), ip = '203.0.113.72', real = Date.now; t.after(() => { Date.now = real; }); for (let i = 0; i < 3; i++) { Date.now = () => real() + i * 36e5; await get(s, ip, SCAN[i]); s.app.beat(); } assert.equal(await get(s, ip, '/'), 429);
});
test('不误伤：正常逛、浏览器自己要的、打错网址、被别的网站陷害、会场共用 WiFi', async (t) => {
  const s = await boot(t, { trustProxy: true }), many = async (ip, l, n = 1, h) => { for (let i = 0; i < n; i++) for (const u of l) await get(s, ip, u, h); return get(s, ip, '/'); };
  assert.equal(await many('198.51.100.1', ['/', '/shop', '/news', '/api/catalog', '/favicon.ico', '/apple-touch-icon.png', '/robots.txt', '/sitemap.xml', '/ads.txt', '/manifest.json'], 20), 200); assert.equal(await many('198.51.100.2', ['/.well-known/change-password', '/.well-known/assetlinks.json', '/.well-known/apple-app-site-association', '/.well-known/traffic-advice', '/.well-known/acme-challenge/x'], 40), 200, '浏览器、证书续期自己要的');
  assert.equal(await many('198.51.100.3', ['/shpo', '/index.php', '/login.php', '/admin.php', '/news/123', '/.env'], 2), 200, '手滑、好奇点一下'); assert.equal(await many('198.51.100.4', SCAN, 5, { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'image' }), 200, '别的网站塞的怪图片');
  const ctl = new AbortController(); t.after(() => ctl.abort()); for (let i = 0; i < 5; i++) await fetch(s.base + '/api/stream', { headers: { 'X-Forwarded-For': '198.51.100.5' }, signal: ctl.signal }); assert.equal(await many('198.51.100.5', SCAN), 200, '五个人开着网页的 WiFi 里混进一个扫的，不连累别人'); assert.equal((await bans(s)).bans.length, 0);
  await s.admin('POST', '/api/admin/bans/allow', { ip: '198.51.100.6' }); assert.equal(await many('198.51.100.6', SCAN), 200, '白名单');
});
test('公开名单：在名单上照常能逛；一动手就封；关掉就不看；下载坏了接着用旧的', async (t) => {
  const net = Array.from({ length: 600 }, (_, i) => `9.${i >> 8}.${i & 255}.1`).join('\n'); let mode = 'ok'; const asked = [], fetcher = async (u) => { asked.push(u); if (mode === 'down') throw new Error('x'); if (mode === 'junk') return { ok: true, text: async () => '<html>维护中</html>' }; return { ok: true, text: async () => (u.includes('v4') ? '{"cidr":"203.0.113.0/24","sblid":"x"}\n{"type":"metadata"}' : u.includes('v6') ? '{"cidr":"2001:db8:5::/48"}' : net) }; };
  const s = await boot(t, { trustProxy: true, fetcher }), l = createBadIps(s.dataDir, { fetcher, on: false }); assert.equal(await l.refresh(), true); assert.ok(asked.every((u) => !/\d+\.\d+\.\d+\.\d+/.test(u)), '不把谁的 IP 发出去'); for (const [ip, yes] of [['203.0.113.5', true], ['203.0.114.5', false], ['9.0.7.1', true], ['2001:db8:5:1', true], ['2001:db8:6:1', false], ['乱写', false]]) assert.equal(l.has(ip), yes, ip);
  mode = 'junk'; assert.equal(await l.refresh(), false); mode = 'down'; assert.equal(await l.refresh(), false); assert.ok(l.has('9.0.7.1')); l.close(); assert.deepEqual(parseIps('1.2.3.4\n0.0.0.0/0\n1.0.0.0/8\n5.6.7.0/24\nabc\n::/0\n'), ['1.2.3.4', '5.6.7.0/24'], '太宽的网段不要');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'scan-')); writeFileSync(path.join(dir, 'badips.txt'), net + '\n203.0.113.0/24'); const b = await boot(t, { trustProxy: true, dataDir: dir }); t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })); for (let i = 0; i < 30; i++) assert.equal(await get(b, '203.0.113.5', '/shop'), 200, '光在名单上不封'); await get(b, '203.0.113.5', '/.env'); assert.equal(await get(b, '203.0.113.5', '/shop'), 429); assert.match((await bans(b)).bans[0].reason, /攻击者名单/); assert.ok((await bans(b)).conf.list.size > 600);
  await b.admin('PUT', '/api/admin/bans/conf', { scan: 1440, other: 10, lists: false }); await get(b, '203.0.113.6', '/.env'); assert.equal(await get(b, '203.0.113.6', '/shop'), 200, '关掉名单就要三个');
});
