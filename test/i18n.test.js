import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { boot, day } from './helpers.js';

const root = new URL('../', import.meta.url), read = (f) => readFileSync(new URL(f, root), 'utf8');
const files = readdirSync(new URL('public/js', root), { recursive: true }).map((f) => 'public/js/' + String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.js'));

test('界面文字：每一句都有四种语言，占位符一致，没有漏包的中文', () => {
  const locales = Object.fromEntries(['zh-TW', 'en', 'ja'].map((l) => [l, JSON.parse(read(`src/locales/${l}.json`))])), keys = new Set(), bare = [];
  for (const f of files) {
    const s = read(f);
    for (const m of s.matchAll(/\b(?:t|say)\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]);
    const rest = s.replace(/\/\*[^]*?\*\//g, '').replace(/(^|[\s;,{}()])\/\/[^\n]*/g, '$1').replace(/\b(?:t|say)\('(?:[^'\\]|\\.)*'/g, '');
    for (const m of rest.matchAll(/>[^<>`${}]*[\u4e00-\u9fff][^<>`]*</g)) bare.push(f + ' ' + m[0]);
    for (const m of rest.matchAll(/(?:toast|title|empty|placeholder=|aria-label=)\(?["'][^"']*[\u4e00-\u9fff]/g)) bare.push(f + ' ' + m[0]);
  }
  assert.ok(keys.size > 180); assert.deepEqual(bare, []);
  const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const [l, d] of Object.entries(locales)) for (const k of keys) { assert.ok(d[k], `${l} 缺「${k}」`); assert.equal(holes(d[k]), holes(k), `${l}「${k}」占位符对不上`); }
  for (const k of Object.keys(locales.en)) assert.doesNotMatch(locales.en[k], /[\u4e00-\u9fff]/, k);
});
test('顾客会遇到的报错，每种语言都有对应说法', () => {
  const codes = new Set(); for (const f of ['src/routes/public.js', 'src/domain/orders.js', 'src/domain/pricing.js', 'src/domain/events.js', 'src/lib/limiter.js']) for (const m of read(f).matchAll(/HttpError\(\d+, (?:[^,]*\? )?'([A-Z_]+)'(?: : '([A-Z_]+)')?/g)) m.slice(1).filter(Boolean).forEach((c) => codes.add(c));
  for (const c of ['EVENT_NOT_FOUND', 'EVENT_HAS_ORDERS', 'NOT_PICKED_UP']) codes.delete(c); // 只在后台出现
  for (const l of ['zh-TW', 'en', 'ja']) { const d = JSON.parse(read(`src/locales/${l}.json`)); for (const c of codes) assert.ok(d['#' + c], `${l} 缺 ${c}`); }
});
test('语言选择：网址 > 记住的 > 浏览器；内容译文、繁体自动转换', async (t) => {
  const { guest, admin, event, product } = await boot(t), at = async (h, u = '/') => /<html lang="([^"]+)"/.exec((await guest('GET', u, undefined, h)).text)[1];
  assert.deepEqual([await at({ 'Accept-Language': 'ja,en;q=.8' }), await at({ 'Accept-Language': 'zh-HK' }), await at({ 'Accept-Language': 'fr' }), await at({ 'Accept-Language': 'ja' }, '/?lang=en')], ['ja', 'zh-TW', 'zh-CN', 'en']);
  await product({ name: '网络限定鼠标垫' }); await event({ name: '春季展', startsOn: day(3) });
  assert.equal((await guest('GET', '/api/tr/zh-TW')).json['网络限定鼠标垫'], '網路限定滑鼠墊');
  const { strings, tr } = (await admin('GET', '/api/admin/tr')).json; assert.ok(strings.includes('春季展') && strings.includes('网络限定鼠标垫'));
  tr.en.春季展 = 'Spring Fair'; assert.equal((await admin('PUT', '/api/admin/tr', tr)).status, 200);
  assert.equal((await guest('GET', '/api/tr/en')).json.春季展, 'Spring Fair'); assert.match((await guest('GET', '/?lang=en')).text, /Spring Fair/);
  assert.deepEqual((await guest('GET', '/api/tr/constructor')).json, {});
  assert.equal((await admin('PUT', '/api/admin/tr', { en: { x: 5 } })).status, 400);
});
