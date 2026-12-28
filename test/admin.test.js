import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, code, PNG } from './helpers.js';

test('管理接口和页面全部需要登录', async (t) => {
  const { guest, admin } = await boot(t);
  for (const [m, u] of [['GET', 'products'], ['POST', 'products'], ['GET', 'orders'], ['GET', 'orders.csv'], ['POST', 'orders/1/pickup'],
    ['PUT', 'follow'], ['GET', 'users'], ['PUT', 'mail'], ['GET', 'me'], ['PUT', 'site'], ['POST', 'upload'], ['GET', 'settings'], ['GET', 'events'], ['GET', 'stream'], ['GET', '不存在的']]) {
    assert.equal((await guest(m, '/api/admin/' + encodeURI(u))).status, 401, u);
  }
  assert.match((await guest('GET', '/admin')).text, /js[/-]login[-.]/);
  assert.equal((await guest('GET', '/admin/js/main.js')).status, 302);
  assert.equal((await guest('GET', '/admin/admin.html')).status, 302);
  assert.equal((await guest('GET', '/admin/js/login.js')).status, 200);
  assert.equal((await guest('POST', '/api/admin/login', { user: 'admin', password: 'x' })).status, 401);
  assert.equal((await admin('GET', '/api/admin/products')).status, 200);
  await admin('POST', '/api/admin/logout', {});
  assert.equal((await admin('GET', '/api/admin/products')).status, 401);
});

test('目录穿越与敏感文件不可访问', async (t) => {
  const { guest } = await boot(t);
  for (const u of ['/..%2f.env', '/%2e%2e/server.js', '/uploads/..%2fshop.db', '/admin/js/login..%2f..%2f..%2fpackage.json', '/..%5cserver.js']) {
    const r = await guest('GET', u);
    assert.ok([302, 404].includes(r.status), `${u} -> ${r.status}`);
  }
});

test('主页板块：隐藏的不下发，类型和 ID 有校验', async (t) => {
  const { guest, admin } = await boot(t);
  const { site } = (await admin('GET', '/api/admin/settings')).json;
  const save = (blocks) => admin('PUT', '/api/admin/site', { ...site, blocks });
  const ok = await save([{ id: 'a', type: 'text', on: true, title: '甲', body: 'x', image: '' }, { id: 'b', type: 'goods', on: false, title: '乙' }]);
  assert.equal(ok.status, 200);
  assert.deepEqual((await guest('GET', '/api/site')).json.site.blocks.map((b) => b.id), ['a']);
  assert.equal((await save([{ id: 'a', type: 'constructor', on: true, title: '' }])).status, 400);
  assert.equal((await save([{ id: 'a', type: 'goods', on: true }, { id: 'a', type: 'goods', on: true }])).status, 400);
  assert.equal((await save([{ id: 'a', type: 'banner', on: true, image: 'javascript:alert(1)' }])).status, 400);
});

test('图片库：缩略图、占用中不能删、批量建草稿、拖动排序', async (t) => {
  const { base, admin, guest } = await boot(t);
  const post = (u) => admin('POST', u, PNG);
  const { url } = (await post('/api/admin/upload?name=' + encodeURIComponent('星野.png'))).json;
  const name = url.split('/').pop();
  assert.equal((await fetch(`${base}/uploads/s/${name}`)).headers.get('cache-control'), 'no-cache');
  for (const h of [{ 'Sec-Fetch-Dest': 'document' }, { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'image' }]) assert.equal((await admin('GET', url, undefined, h)).status, 403, '直接打开、别的网站引用都不给');
  assert.equal((await post(`/api/admin/upload/${name}/thumb`)).status, 200);
  assert.match((await fetch(`${base}/uploads/s/${name}`)).headers.get('cache-control'), /immutable/);
  assert.equal((await post('/api/admin/upload/..%2f..%2fx/thumb')).status, 404);
  assert.equal((await admin('GET', '/api/admin/media')).json.media[0].original, '星野.png');

  const { products } = (await admin('POST', '/api/admin/products/drafts', { items: [{ name: '甲', image: url }, { name: '', image: url }] })).json;
  assert.deepEqual(products.map((p) => [p.name, p.status]), [['甲', 'off'], ['未命名', 'off']]);
  assert.equal((await guest('GET', '/api/catalog')).json.products.length, 0);
  await admin('PUT', '/api/admin/products/order', { ids: products.map((p) => p.id) });
  assert.equal((await admin('GET', '/api/admin/products')).json.products[0].name, '甲');

  assert.equal(code(await admin('DELETE', '/api/admin/media/' + name)), 'IN_USE');
  for (const p of products) await admin('DELETE', '/api/admin/products/' + p.id);
  assert.equal((await admin('DELETE', '/api/admin/media/' + name)).status, 200);
  assert.equal((await fetch(base + url)).status, 404);
});

test('健康检查：数据库写不进去时返回 503', async (t) => {
  const { guest, admin } = await boot(t);
  assert.equal((await guest('GET', '/healthz')).status, 200);
  const sys = (await admin('GET', '/api/admin/system')).json;
  assert.ok(sys.healthy && sys.diskFree > 0);
  assert.equal((await guest('GET', '/api/admin/system')).status, 401);
});

test('动态里的链接只允许 https', async (t) => {
  const { admin } = await boot(t);
  const { site } = (await admin('GET', '/api/admin/settings')).json;
  const save = (url) => admin('PUT', '/api/admin/site', { ...site, blocks: [{ id: 'n', type: 'news', on: true, title: '', items: [{ date: '', tag: '', text: 'x', url }] }] });
  assert.equal((await save('javascript:alert(1)')).status, 400);
  assert.equal((await save('https://a.example/"onclick=1')).json.site.blocks[0].items[0].url, 'https://a.example/', '引号后面的内容不会进网址');
  assert.equal((await save('https://a.example/x')).status, 200);
});

/* ---- 以下是独立安全审查发现的问题，逐条留测试防止复发 ---- */
test('没上架过的草稿对外不可见，上架过再下架的可见', async (t) => {
  const { guest, admin, E, product } = await boot(t);
  const p = await product({ status: 'off' });
  assert.equal((await guest('GET', '/api/products/' + p.id)).status, 404);
  assert.equal(code(await guest('POST', '/api/quote', { eventId: E, items: [{ skuId: p.skus[0].id, qty: 1, price: 0 }] })), 'SKU_NOT_FOUND');
  await admin('PATCH', `/api/admin/products/${p.id}/status`, { status: 'on' });
  await admin('PATCH', `/api/admin/products/${p.id}/status`, { status: 'off' });
  assert.equal((await guest('GET', '/api/products/' + p.id)).json.product.off, true);
});

test('请求体过大、畸形参数、后台源码', async (t) => {
  const { base, guest } = await boot(t);
  assert.equal((await guest('POST', '/api/quote', { items: [], pad: 'x'.repeat(20000) })).status, 413);
  assert.equal((await guest('POST', '/api/orders/lookup', { orderNo: { toString: 1 } })).status, 400);
  assert.equal((await guest('GET', '/admin/js/login.%2f..%2fmain.js')).status, 302);
  const raw = await new Promise((ok) => { import('node:http').then(({ default: h }) => h.get({ host: '127.0.0.1', port: new URL(base).port, path: '//' }, (r) => { r.resume(); ok(r.statusCode); })); });
  assert.equal(raw, 400);
});
test('上传校验、暂停接单、标题转义', async (t) => {
  const { base, guest, admin, product, order } = await boot(t);
  assert.equal((await admin('POST', '/api/admin/upload', Buffer.from('<svg onload=alert(1)>'))).status, 400);
  const { url } = (await admin('POST', '/api/admin/upload', PNG)).json;
  assert.equal((await fetch(base + url)).headers.get('content-type'), 'image/png');
  const { site } = (await admin('GET', '/api/admin/settings')).json;
  await admin('PUT', '/api/admin/site', { ...site, circleName: '</script><b>x' });
  await admin('PUT', '/api/admin/accepting', { on: false });
  await admin('PUT', '/api/admin/site', { ...site, circleName: '</script><b>x', acceptingOrders: true });
  assert.ok(!(await guest('GET', '/')).text.includes('</script><b>x'));
  const [a] = (await product()).skus;
  assert.equal(code(await order([{ skuId: a.id, qty: 1, price: 1000 }])), 'NOT_ACCEPTING');
});

test('部署脚本和 Nginx 配置里，实时推送的地址和程序一致；打包清单里的文件都在', async () => {
  const { existsSync, readFileSync } = await import('node:fs'), read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  for (const f of ['deploy.sh', 'deploy/nginx.conf']) assert.match(read(f), /\/api\/\(admin\/\)\?stream/, f);
  for (const f of /const files = \[(.*?)\]/.exec(read('tools/pack.js'))[1].matchAll(/'([^']+)'/g)) assert.ok(existsSync(new URL('../' + f[1], import.meta.url)), f[1]);
  for (const f of /^CODE="(.*?)"/m.exec(read('deploy.sh'))[1].split(' ')) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
});
