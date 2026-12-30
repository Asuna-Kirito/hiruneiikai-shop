/* 快慢相关的服务端部分：打包、缓存头、只发变了的、三档图片、断网名单 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boot, code } from './helpers.js';
import { loadBuild, sourceHash } from '../src/lib/assets.js';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
test('页面自带商品和版本号；没变时核对只要几十个字节，变了只发变的那份', async (t) => {
  const { guest, product, admin } = await boot(t); await product({ name: '</script><b>坏名字' });
  const page = (await guest('GET', '/shop')).text, b = JSON.parse(/id="boot">([^<]+)</.exec(page)[1]); assert.equal(b.catalog.products[0].name, '</script><b>坏名字', '名字里有标签也不会把页面截断'); assert.equal((page.match(/<\/script>/g) || []).length, 2);
  const ask = (tag) => guest('GET', `/api/sync?lang=zh-CN&c=${tag.c}&s=${tag.s}`); let r = await ask(b.tag); assert.ok(r.text.length < 120, r.text);
  await product({ name: '新的' }); r = (await ask(b.tag)).json; assert.equal(r.catalog.products.length, 2); assert.equal(r.site, undefined);
  const { site } = (await admin('GET', '/api/admin/settings')).json; await admin('PUT', '/api/admin/site', { ...site, notice: '临时公告' }); r = (await ask(r.tag)).json; assert.equal(r.site.site.notice, '临时公告'); assert.equal(r.catalog, undefined);
  assert.match((await guest('GET', '/shop')).text, /临时公告/); assert.equal((await guest('GET', '/api/sync?lang=__proto__')).status, 200);
});
test('打包文件：和源码对得上、永久缓存、压缩；后台那份没登录拿不到', { skip: !loadBuild(root) && '还没打包' }, async (t) => {
  const { guest, admin } = await boot(t), m = JSON.parse(readFileSync(root + '/build/manifest.json', 'utf8')); assert.equal(m.source, sourceHash(root));
  const page = (await guest('GET', '/shop')).text, urls = [...page.matchAll(/(?:src|href)="(\/a\/[^"]+)"/g)].map((x) => x[1]); assert.ok(urls.length >= 4); assert.doesNotMatch(page, /"\/js\/|"\/css\/[a-z]+\.css"/);
  let size = 0; for (const u of new Set(urls)) { const r = await guest('GET', u, undefined, { 'Accept-Encoding': 'br' }); assert.equal(r.status, 200); assert.match(r.headers.get('cache-control'), /immutable/); assert.equal(r.headers.get('content-encoding'), 'br'); size += Number(r.headers.get('content-length')); }
  assert.ok(size < 60 * 1024, `商店首屏脚本加样式 ${size} 字节，不要超过 60KB`);
  const main = m.js['/admin/js/main.js']; assert.equal((await guest('GET', main)).status, 302); assert.equal((await admin('GET', main)).status, 200); assert.match((await admin('GET', main)).headers.get('cache-control'), /^private/);
  const sw = await guest('GET', '/sw.js'); assert.equal(sw.headers.get('cache-control'), 'no-cache'); assert.match(sw.text, new RegExp(m.id));
});
test('图片三档：有小的给小的，没有就给大一档；没传过的 404', async (t) => {
  const { admin, guest, base } = await boot(t), png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const up = (u, extra) => admin('POST', u, Buffer.concat([png, Buffer.from(extra)])), name = (await up('/api/admin/upload?name=a.png', 'big')).json.url.split('/').pop(), get = async (s) => { const r = await fetch(`${base}/uploads/${s}/${name}`); return [Buffer.from(await r.arrayBuffer()).subarray(png.length).toString(), r.headers.get('cache-control')]; };
  assert.deepEqual(await get('xs'), ['big', 'no-cache'], '还没有小图时先给大的，但不能永久记住');
  await up(`/api/admin/upload/${name}/thumb?size=s`, 'mid'); assert.equal((await get('xs'))[0], 'mid'); await up(`/api/admin/upload/${name}/thumb?size=xs`, 'tiny'); assert.equal((await get('xs'))[0], 'tiny'); assert.match((await get('xs'))[1], /immutable/); assert.equal((await get('s'))[0], 'mid');
  assert.equal((await guest('GET', '/uploads/xs/../../shop.db')).status, 404); await admin('DELETE', '/api/admin/media/' + name); assert.equal((await guest('GET', '/uploads/xs/' + name)).status, 404);
});
test('断网名单：只有待取的、不带邮箱；补交保留当时的时间；对不上说明现在是什么状态', async (t) => {
  const { admin, guest, product, order } = await boot(t), [k] = (await product()).skus, mk = async () => (await order([{ skuId: k.id, qty: 1, price: 1000 }])).json.order, a = await mk(), b = await mk();
  const list = (await admin('GET', '/api/admin/orders/pending')).json.orders; assert.equal(list.length, 2); assert.equal(list[0].items[0].qty, 1); assert.doesNotMatch(JSON.stringify(list), /@|watchKey/); assert.equal((await guest('GET', '/api/admin/orders/pending')).status, 401);
  const at = Date.now(); await new Promise((r) => setTimeout(r, 30)); const r = await admin('POST', `/api/admin/orders/${a.id}/pickup`, { version: 1, at }); assert.equal(r.json.order.pickedUpAt, at);
  const again = await admin('POST', `/api/admin/orders/${a.id}/pickup`, { version: 1, at }); assert.equal(again.json.error.now, 'picked_up'); await guest('POST', `/api/orders/${b.orderNo}/cancel`, { pickupCode: b.pickupCode }); const gone = await admin('POST', `/api/admin/orders/${b.id}/pickup`, { version: 1, at }); assert.equal(code(gone), 'ORDER_CLOSED'); assert.equal(gone.json.error.now, 'cancelled');
  const c = await mk(); for (const bad of [Date.now() + 9e6, 5, 'x']) { const now = Date.now(), o = (await admin('POST', `/api/admin/orders/${c.id}/pickup`, { version: (await admin('GET', '/api/admin/orders?q=' + c.orderNo)).json.orders[0].version, at: bad })).json.order; assert.ok(Math.abs(o.pickedUpAt - now) < 2000, '乱填的时间不采用'); await admin('POST', `/api/admin/orders/${c.id}/undo-pickup`, {}); }
});
test('网站运行要用的目录，打包和部署脚本都带上了', () => {
  const pack = readFileSync(root + '/tools/pack.js', 'utf8'), code = /^CODE="([^"]+)"/m.exec(readFileSync(root + '/deploy.sh', 'utf8'))[1].split(' ');
  for (const d of ['server.js', 'src', 'build', 'public', 'private', 'tools']) { assert.ok(pack.includes(`'${d}'`), '打包漏了 ' + d); assert.ok(code.includes(d), '部署漏了 ' + d); }
});
test('标签页图标是社团标志，每个页面都有，文件拿得到', async (t) => {
  const { guest, admin } = await boot(t); for (const [who, u] of [[guest, '/'], [guest, '/shop'], [guest, '/admin'], [admin, '/admin']]) assert.match((await who('GET', u)).text, /rel="icon" href="\/img\/icon-64\.png"[^]*rel="apple-touch-icon"/);
  for (const f of ['icon-64.png', 'icon-180.png']) { const r = await guest('GET', '/img/' + f); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); }
});
test('后台的大块数据压缩着发，小的、不支持压缩的原样发，内容一样', async (t) => {
  const { admin, product } = await boot(t); for (let i = 0; i < 20; i++) await product({ name: '货' + i }); const u = '/api/admin/products', a = await admin('GET', u, null, { 'Accept-Encoding': 'gzip' }), b = await admin('GET', u, null, { 'Accept-Encoding': 'identity' });
  assert.equal(a.headers.get('content-encoding'), 'gzip'); assert.equal(b.headers.get('content-encoding'), null); assert.equal(a.text, b.text); assert.ok(Number(a.headers.get('content-length')) * 4 < Number(b.headers.get('content-length'))); assert.equal(a.headers.get('cache-control'), 'no-store'); assert.equal((await admin('GET', '/api/admin/me', null, { 'Accept-Encoding': 'gzip' })).headers.get('content-encoding'), null);
});
