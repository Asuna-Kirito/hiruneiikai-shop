import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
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
  const codes = new Set(); for (const f of ['src/routes/public.js', 'src/domain/orders.js', 'src/domain/pricing.js', 'src/domain/events.js', 'src/lib/limiter.js', 'src/domain/posts.js']) for (const m of read(f).matchAll(/HttpError\(\d+, (?:[^,]*\? )?'([A-Z_]+)'(?: : '([A-Z_]+)')?/g)) m.slice(1).filter(Boolean).forEach((c) => codes.add(c));
  for (const c of ['EVENT_NOT_FOUND', 'EVENT_HAS_ORDERS', 'NOT_PICKED_UP', 'STILL_PENDING', 'EVENT_HAS_POST', 'EVENT_POST']) codes.delete(c); // 只在后台出现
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

/** 读 woff2 里有哪些字：表目录 → brotli 解压 → cmap 第 4、12 种格式 */
function glyphs(file) {
  const b = readFileSync(new URL(file, root)), KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca'], n = b.readUInt16BE(12);
  let p = 48, off = 0, at = -1;
  const num = () => { let v = 0, c; do { c = b[p++]; v = v * 128 + (c & 127); } while (c & 128); return v; };
  for (let i = 0; i < n; i++) { const f = b[p++], id = f & 63; let tag = KNOWN[id]; if (id === 63) { tag = b.toString('latin1', p, p + 4); p += 4; } let len = num(); if (['glyf', 'loca'].includes(tag) ? f >> 6 !== 3 : f >> 6 !== 0) len = num(); if (tag === 'cmap') at = off; off += len; }
  const d = brotliDecompressSync(b.subarray(p, p + b.readUInt32BE(20))), out = new Set();
  for (let i = 0; i < d.readUInt16BE(at + 2); i++) {
    const t = at + d.readUInt32BE(at + 4 + i * 8 + 4), format = d.readUInt16BE(t);
    if (format === 12) for (let g = 0; g < d.readUInt32BE(t + 12); g++) for (let c = d.readUInt32BE(t + 16 + g * 12); c <= d.readUInt32BE(t + 20 + g * 12); c++) out.add(c);
    if (format === 4) { const seg = d.readUInt16BE(t + 6); for (let g = 0; g < seg; g += 2) for (let c = d.readUInt16BE(t + 16 + seg + g); c <= d.readUInt16BE(t + 14 + g) && c < 65535; c++) out.add(c); }
  }
  return out;
}
test('繁体、日文艺术字体里，界面用到的字一个不缺', () => {
  for (const [l, f] of [['zh-TW', 'art-tw'], ['ja', 'art-ja']]) {
    const have = glyphs(`public/fonts/${f}.woff2`), d = JSON.parse(read(`src/locales/${l}.json`)); assert.ok(have.size > 300);
    const plain = new Set(['运行状态', '邮箱，回复会发到这里', '没留邮箱，收不到我们的回复。不用回复就再点一次发送', '今天', '未开始', '有调整', '{z} 折', '减 {m}', '一起买', '简易版', '看看', '选好了', '普通版', '要买', '取货码', '主推', '有优惠', '本场优惠', '部分规格', '已减 {m}', '每件', '整单', '优惠码', '没有这个优惠码', '优惠码过期了', '优惠码还没到开始时间', '优惠码已经用完了', '这个优惠码不能在这场用', '这个优惠码你已经用过了', '试得太多了，过会儿再试', '优惠码带上了，结算时自动减', '现在的优惠更划算，优惠码没用掉', '这个优惠码只能用在指定商品上', '满 {n}', '满 {n} 件', '每 {n} 件', '指定商品', '优惠', '再加 {n} 件，{d}', '再买 {m}，{d}', '加上{names}，{d}', '延期', '更新记录', '快讯', '欢迎来摊位玩。时间、地点、摊位号看上面。', '可以先在网站下单，到摊位报四位取件码，付款取货。']); // 只出现在页脚小字、标签、输入框里，那里用系统字体
    const miss = new Set(); for (const [k, v] of Object.entries(d)) if (!k.startsWith('#') && !plain.has(k)) for (const c of v) if (/[\u3040-\u30ff\u4e00-\u9fff]/.test(c) && !have.has(c.codePointAt(0))) miss.add(c);
    assert.equal([...miss].join(''), '', l);
  }
});
