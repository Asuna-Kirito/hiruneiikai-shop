/* 公告、归档、售罄恢复、模板、维护、翻译、账号安全、老库升级 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { boot, code, day, PASS, PNG } from './helpers.js';
import { openDb } from '../src/db/index.js';
import { parseDoc } from '../src/domain/doc.js';
import { known, norm } from '../src/domain/glossary.js';

const P = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks && { marks }) }] }), D = (...content) => ({ type: 'doc', content });
const one = async (s, over = {}) => { const p = await s.product({ skus: [{ specName: 'A', price: 1000, stock: 5 }], ...over }); return p; };
const buy = async (s, p, qty = 1) => (await s.order([{ skuId: p.skus[0].id, qty, price: p.skus[0].price }])).json.order;

/* ---------- 公告 ---------- */
test('公告：草稿看不到，发布后有目录和正文，能置顶、撤下、删除；两个人同时改会提示', async (t) => {
  const s = await boot(t), { admin, guest } = s, mk = async (b) => (await admin('POST', '/api/admin/posts', { title: '标题', tag: '参展', date: '2027-01-02', status: 'draft', body: D(P('正文')), ...b })).json.post;
  const p = await mk(), items = async () => (await guest('GET', '/api/site')).json.site.blocks.find((b) => b.type === 'news').items;
  assert.match(p.id, /^[a-z0-9]{8}$/); assert.deepEqual(await items(), []); assert.equal((await guest('GET', '/api/posts/' + p.id)).status, 404);
  const { json: { post } } = await admin('PUT', '/api/admin/posts/' + p.id, { ...p, status: 'on', seen: p.updatedAt }); assert.equal(post.id, p.id);
  assert.deepEqual(await items(), [{ id: p.id, date: '2027-01-02', tag: '参展', text: '标题', more: true }], '目录里不带正文'); const open = (await guest('GET', '/api/posts/' + p.id)).json; assert.deepEqual(open.post.body, D(P('正文'))); assert.ok(!('status' in open.post));
  await new Promise((r) => setTimeout(r, 5)); await admin('PUT', '/api/admin/posts/' + p.id, { ...post, title: '乙改的' }); const r = await admin('PUT', '/api/admin/posts/' + p.id, { ...post, title: '甲改的', seen: post.updatedAt }); assert.equal(code(r), 'EDIT_CONFLICT');
  await mk({ title: '旧的', date: '2020-01-01', status: 'on' }); const old = (await admin('GET', '/api/admin/posts')).json.posts.find((x) => x.title === '旧的'); await admin('PATCH', '/api/admin/posts/' + old.id, { pin: true }); assert.equal((await items())[0].id, old.id);
  await admin('PATCH', '/api/admin/posts/' + p.id, { status: 'draft' }); assert.equal((await items()).length, 1); assert.equal((await admin('DELETE', '/api/admin/posts/' + p.id)).status, 200); assert.equal((await admin('GET', '/api/admin/posts/' + p.id)).status, 404);
  assert.equal((await guest('GET', '/api/admin/posts')).status, 401); assert.equal((await mk({ title: '' })), undefined);
});
test('公告正文：只留认得的内容，脚本、样式、外站图片、怪网址都进不来', () => {
  const evil = parseDoc({ type: 'doc', content: [
    { type: 'script', content: [{ type: 'text', text: 'alert(1)' }] }, { type: 'paragraph', attrs: { align: 'x" onload=', style: 'x' }, content: [{ type: 'text', text: '<img src=x onerror=alert(1)>', marks: [{ type: 'bold' }, { type: 'constructor' }, { type: 'tint', attrs: { color: 'red;x' } }, { type: '__proto__' }] }] },
    { type: 'table', content: [{ type: 'paragraph' }] }, { type: 'constructor' }, { type: 'heading', attrs: { level: 9 }, content: [{ type: 'text', text: 'h' }] }, { type: 'paragraph' }] });
  assert.deepEqual(evil, D({ type: 'paragraph', content: [{ type: 'text', text: '<img src=x onerror=alert(1)>', marks: [{ type: 'bold' }] }] }, { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'h' }] }));
  assert.equal(parseDoc(D(P('x', [{ type: 'link', attrs: { href: 'http://a.example/x' } }]))).content[0].content[0].marks[0].attrs.href, 'https://a.example/x');
  for (const href of ['javascript:alert(1)', 'data:text/html,x', '//evil', 'ftp://a']) assert.throws(() => parseDoc(D(P('x', [{ type: 'link', attrs: { href } }]))), href);
  for (const src of ['https://evil.example/a.png', '/uploads/../x', 'data:image/png;base64,x']) assert.throws(() => parseDoc(D({ type: 'image', attrs: { src } })), src);
  assert.throws(() => parseDoc({ type: 'html' })); assert.throws(() => parseDoc(D(P('字'.repeat(60001))))); assert.equal(parseDoc(null), null); assert.equal(parseDoc(D({ type: 'paragraph' })), null);
  let deep = P('x'); for (let i = 0; i < 40; i++) deep = { type: 'blockquote', content: [deep] }; assert.throws(() => parseDoc(D(deep)), /复杂/); assert.throws(() => parseDoc(D(...Array.from({ length: 5000 }, () => P('x')))), /复杂/);
});
test('公告里用着的图片删不掉；公告译文按段落给', async (t) => {
  const s = await boot(t), { admin, guest } = s, { url } = (await admin('POST', '/api/admin/upload?name=a.png', PNG)).json, name = url.split('/').pop();
  const { post } = (await admin('POST', '/api/admin/posts', { title: '春季参展', tag: '参展', status: 'on', body: D(P('欢迎来玩'), { type: 'image', attrs: { src: url, alt: '平面图' } }, { type: 'place', attrs: { name: '会展中心', address: '', city: '上海' } }) })).json;
  assert.equal(code(await admin('DELETE', '/api/admin/media/' + name)), 'IN_USE');
  const list = (await admin('GET', '/api/admin/tr')).json; for (const x of ['春季参展', '欢迎来玩', '平面图', '会展中心']) assert.ok(list.strings.includes(x), x); assert.deepEqual(list.dict.参展, known('参展'));
  await admin('PATCH', '/api/admin/tr', { en: { 欢迎来玩: 'Come visit', 春季参展: 'Spring event' } }); assert.equal((await guest('GET', `/api/posts/${post.id}?lang=en`)).json.tr.欢迎来玩, 'Come visit');
  const page = (await guest('GET', '/api/tr/en')).json; assert.equal(page.春季参展, 'Spring event'); assert.ok(!('欢迎来玩' in page), '正文译文不随每个页面发');
  await admin('DELETE', '/api/admin/posts/' + post.id); assert.equal((await admin('DELETE', '/api/admin/media/' + name)).status, 200);
});

/* ---------- 订单归档 ---------- */
test('归档：平时的列表只剩要处理的；按展会分文件夹；能放回、能搜到；撤回取货会自动放回', async (t) => {
  const s = await boot(t), { admin } = s, F = (await s.event({ name: '乙场' })).id, p = await one(s, { events: [s.E, F], skus: [{ specName: 'A', price: 1000 }] }), a = await buy(s, p), b = await buy(s, p), c = await buy(s, p);
  await s.order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }], { eventId: F });
  await admin('POST', `/api/admin/orders/${a.id}/pickup`, { version: 1 }); await admin('POST', `/api/admin/orders/${b.id}/cancel`, { note: '' });
  const list = async (q) => (await admin('GET', '/api/admin/orders?' + q)).json, ids = (r) => r.orders.map((o) => o.id);
  assert.equal((await list('shelf=0')).stats.done, 2);
  assert.deepEqual((await admin('POST', '/api/admin/orders/archive', { ids: [a.id, c.id], on: true })).json, { count: 1 }, '待取的不能归档');
  assert.deepEqual(ids(await list('shelf=0&status=picked_up')), []); const box = await list('shelf=1'); assert.deepEqual(ids(box), [a.id]); assert.deepEqual([box.folders[0].id, box.folders[0].n, box.folders[0].got], [s.E, 1, 1000]);
  assert.deepEqual(ids(await list('q=' + a.orderNo)), [a.id], '搜号码不管归没归档');
  assert.deepEqual((await admin('POST', '/api/admin/orders/archive', { all: true, event: F })).json, { count: 0 }); assert.deepEqual((await admin('POST', '/api/admin/orders/archive', { all: true })).json, { count: 1 });
  await admin('POST', `/api/admin/orders/${a.id}/undo-pickup`, {}); assert.ok(ids(await list('shelf=0&status=pending')).includes(a.id));
  await admin('POST', '/api/admin/orders/archive', { ids: [b.id], on: false }); assert.deepEqual(ids(await list('shelf=0&status=cancelled')), [b.id]);
  for (const x of [{}, { ids: [], on: true }, { ids: ['1'], on: true }, { ids: [1] }]) assert.equal((await admin('POST', '/api/admin/orders/archive', x)).status, 400);
});
test('结束几天后自动归档；删除记录连明细一起删，待取的删不掉；半年前的经过并成一条', async (t) => {
  const s = await boot(t), { admin, app, guest } = s, p = await one(s), a = await buy(s, p), b = await buy(s, p), c = await buy(s, p);
  for (const o of [a, b]) await admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: 1 });
  app.db.run('UPDATE orders SET updated_at=? WHERE id=?', Date.now() - 8 * 864e5, a.id); await app.maintain();
  assert.deepEqual([a, b].map((o) => app.db.get('SELECT archived_at n FROM orders WHERE id=?', o.id).n > 0), [true, false]);
  app.db.run('UPDATE orders SET updated_at=? WHERE id=?', Date.now() - 200 * 864e5, a.id); await app.maintain(); const [l, ...rest] = app.db.all('SELECT * FROM order_log WHERE order_id=?', a.id); assert.equal(rest.length, 0); assert.match(l.detail, /顾客 下单 → .*admin 收款取货/);
  assert.equal(code(await admin('POST', '/api/admin/orders/delete', { ids: [b.id, c.id] })), 'STILL_PENDING'); assert.ok(app.db.get('SELECT 1 FROM orders WHERE id=?', b.id), '有一笔不行就整批不删');
  assert.deepEqual((await admin('POST', '/api/admin/orders/delete', { ids: [a.id, b.id] })).json, { count: 2 }); for (const q of ['orders WHERE id', 'order_items WHERE order_id', 'order_log WHERE order_id']) assert.equal(app.db.get(`SELECT COUNT(*) n FROM ${q}=?`, a.id).n, 0);
  assert.equal((await guest('POST', '/api/orders/lookup', { orderNo: a.orderNo })).status, 404); assert.equal((await admin('GET', '/api/admin/stats')).json.pickedAmount, 0);
});

/* ---------- 售罄 ---------- */
test('标成售罄能原样改回来；标着的时候有人取消，不会自己又开卖', async (t) => {
  const s = await boot(t), { admin, app, guest } = s, p = await one(s), k = p.skus[0].id, a = await buy(s, p), b = await buy(s, p); assert.equal(await s.stock(k), 3);
  await admin('POST', `/api/admin/orders/${a.id}/remove-item`, { skuId: k, note: '有瑕疵', soldOut: true, version: 1 }); assert.equal(await s.stock(k), 0);
  await guest('POST', `/api/orders/${b.orderNo}/cancel`, { pickupCode: b.pickupCode }); assert.equal(await s.stock(k), 0, '取消退回来的先记着'); assert.equal(code(await s.order([{ skuId: k, qty: 1, price: 1000 }])), 'ITEM_UNAVAILABLE');
  const [x] = (await admin('GET', '/api/admin/sold-out')).json.list; assert.deepEqual([x.sku, x.was, x.event], [k, 4, s.E]);
  const set = (on, sku = k) => admin('PUT', `/api/admin/events/${s.E}/sold-out`, { skuId: sku, on }); assert.equal((await set(false)).status, 200); assert.equal(await s.stock(k), 4); await set(false); assert.equal(await s.stock(k), 4, '多点一次没事');
  await set(true); await set(true); await set(false); assert.equal(await s.stock(k), 4); assert.equal((await set(true, 9999)).status, 404); assert.equal((await set('x')).status, 400);
  const q = await s.product({ skus: [{ specName: '不限', price: 100 }] }); await set(true, q.skus[0].id); await set(false, q.skus[0].id); assert.equal(await s.stock(q.skus[0].id), null, '原来不限量的，恢复后还是不限');
  await set(true); await admin('PUT', '/api/admin/products/' + p.id, { ...p, skus: [{ ...p.skus[0], stock: { [s.E]: 9 } }] }); assert.equal(await s.stock(k), 9); assert.equal((await admin('GET', '/api/admin/sold-out')).json.list.length, 0, '直接填了新库存，就不算售罄了');
});

/* ---------- 商品 ---------- */
test('网购开关：没链接也能先摆出来；关掉时链接还在，但前台拿不到', async (t) => {
  const s = await boot(t), { admin, guest } = s, L = { taobao: 'https://item.taobao.com/1' }, a = await s.product({ online: true }), b = await s.product({ online: false, links: L }), c = await s.product({ links: L });
  const pub = Object.fromEntries((await guest('GET', '/api/catalog')).json.products.map((p) => [p.id, p])); assert.deepEqual([pub[a.id].online, pub[a.id].links], [true, {}]); assert.deepEqual([pub[b.id].online, pub[b.id].links], [false, {}]); assert.deepEqual([pub[c.id].online, pub[c.id].links], [true, L]);
  assert.deepEqual((await guest('GET', '/api/products/' + b.id)).json.product.links, {}); assert.deepEqual((await admin('GET', '/api/admin/products')).json.products.find((p) => p.id === b.id).links, L);
});
test('商品模板：存、改、删；内容不对不收', async (t) => {
  const { admin } = await boot(t), T = { title: '立牌', category: '周边', description: '', limit: 0, online: true, skus: [{ specName: 'A', price: 3800 }] }, put = (l) => admin('PUT', '/api/admin/templates', { templates: l });
  const { templates } = (await put([T])).json; assert.match(templates[0].id, /^[a-z0-9]{8}$/); assert.deepEqual((await admin('GET', '/api/admin/templates')).json.templates, templates); assert.deepEqual((await put([])).json.templates, []);
  for (const bad of [{ ...T, title: '' }, { ...T, skus: [] }, { ...T, skus: [{ specName: 'A', price: 1.5 }] }, { ...T, skus: null }]) assert.equal((await put([bad])).status, 400);
});

/* ---------- 维护 ---------- */
test('一键维护：所有人的页面和接口都停，登录着后台的也一样；后台照常；点了预览才看得到；开放后立刻恢复', async (t) => {
  const s = await boot(t), { admin, guest } = s, p = await one(s), a = await buy(s, p); assert.equal((await admin('PUT', '/api/admin/maintenance', { on: true, text: '今晚 <b>10 点</b>恢复' })).status, 200);
  for (const u of ['/', '/shop', '/shop/online', '/news', '/closed']) { const r = await guest('GET', u); assert.equal(r.status, 503, u); assert.match(r.text, /网站升级中/); assert.match(r.text, /data-s="\d+"/); assert.match(r.text, /今晚 &#60;b&#62;10 点/); assert.ok(r.headers.get('retry-after')); assert.equal(r.headers.get('x-page'), null); }
  for (const [m, u, b] of [['GET', '/api/site'], ['GET', '/api/catalog'], ['GET', '/api/stream'], ['POST', '/api/orders', {}], ['POST', '/api/orders/lookup', { orderNo: a.orderNo }]]) assert.equal(code(await guest(m, u, b)), 'MAINTENANCE', u);
  assert.equal((await admin('GET', '/')).status, 503, '登录着的人直接打开网站，看到的也是维护页'); assert.equal((await admin('GET', '/api/site')).status, 503); admin.jar.peek = '1'; const see = await admin('GET', '/'); assert.equal(see.status, 200); assert.match(see.text, /只有你看得到/); assert.equal(see.headers.get('x-page'), null, '预览的页面不进离线缓存'); assert.equal((await admin('GET', '/api/site')).status, 200); assert.equal((await guest('GET', '/', undefined, { Cookie: 'peek=1' })).status, 503, '没登录，带上预览标记也没用'); assert.equal((await admin('GET', '/closed?end')).status, 503); assert.equal(admin.jar.peek, undefined); assert.equal((await admin('GET', '/?preview')).status, 200, '主页编辑器右边的预览'); assert.equal((await admin('GET', '/api/site', undefined, { Referer: s.base + '/admin' })).status, 200); assert.equal((await guest('GET', '/api/site', undefined, { Referer: s.base + '/admin' })).status, 503);
  assert.equal((await admin('POST', `/api/admin/orders/${a.id}/pickup`, { version: 1 })).status, 200); assert.equal((await guest('GET', '/admin')).status, 200); assert.equal((await guest('GET', '/healthz')).status, 200); assert.match((await guest('GET', '/?lang=en')).text, /We are upgrading/);
  await admin('PUT', '/api/admin/maintenance', { on: false }); assert.equal((await guest('GET', '/')).status, 200); assert.equal((await guest('GET', '/closed')).status, 302); assert.equal((await guest('GET', '/api/site')).status, 200); assert.equal((await guest('PUT', '/api/admin/maintenance', { on: true })).status, 401);
  assert.deepEqual((await admin('GET', '/api/admin/audit')).json.audit.slice(0, 3).map((x) => x.action), ['结束维护', '收款取货', '开始维护']);
});
test('不存在的网址给 404 页，不是跳回主页', async (t) => { const { guest } = await boot(t), r = await guest('GET', '/no/such', undefined, { Accept: 'text/html' }); assert.equal(r.status, 404); assert.match(r.text, /没有这个页面/); assert.equal((await guest('GET', '/no.js')).status, 404); });

/* ---------- QQ 群 ---------- */
test('QQ 群默认问生日：答 1 月 2 日才给二维码和群号；没答之前页面里一个字都不透露', async (t) => {
  const { admin, guest } = await boot(t), qr = (await admin('POST', '/api/admin/upload?name=a.png', PNG)).json.url, f = (await admin('GET', '/api/admin/settings')).json.follow; assert.deepEqual([f.qq.kind, f.qq.answers], ['date', ['1-2']]);
  assert.equal((await admin('PUT', '/api/admin/follow', { ...f, qq: { ...f.qq, no: '123456789', qr } })).status, 200); const html = (await guest('GET', '/')).text; assert.ok(!html.includes('123456789') && !html.includes(qr)); assert.match(html, /星野的生日是几月几号/);
  for (const a of ['2-1', '01-02', '1-3', '', '12', null, { a: 1 }]) assert.equal(code(await guest('POST', '/api/follow/qq', { answer: a })), 'WRONG_ANSWER', String(a)); assert.deepEqual((await guest('POST', '/api/follow/qq', { answer: '1-2' })).json, { no: '123456789', url: '', qr });
  for (const a of ['13-1', '1-32', '0-1', '一月二日']) assert.equal((await admin('PUT', '/api/admin/follow', { ...f, qq: { ...f.qq, answers: [a] } })).status, 400, a);
});

/* ---------- 翻译 ---------- */
test('翻译去重：只差空格、标点、全角半角的算一条；常用词自带译法', async (t) => {
  assert.equal(norm('A 款。'), norm('Ａ款')); assert.equal(known('B 款').en, 'Type B'); assert.equal(known('一套 5 张').ja, '5枚セット'); assert.equal(known('随便什么'), null); assert.equal(known('constructor'), null);
  const s = await boot(t), { admin, guest } = s; for (const name of ['限定立牌 A款', '限定立牌 A 款', '限定立牌A款。', '色纸']) await s.product({ name });
  const { strings } = (await admin('GET', '/api/admin/tr')).json; assert.equal(strings.filter((x) => x.startsWith('限定立牌')).length, 1); await admin('PATCH', '/api/admin/tr', { en: { [strings.find((x) => x.startsWith('限定立牌'))]: 'Limited stand' } });
  const en = (await guest('GET', '/api/tr/en')).json; for (const x of ['限定立牌 A款', '限定立牌 A 款', '限定立牌A款。']) assert.equal(en[x], 'Limited stand', x); assert.equal(en.色纸, 'Shikishi');
});
test('自动翻译：一批批翻，人填过的不动；接口出错说得清楚；密钥拿不回来', async (t) => {
  let fail = 0; const sent = [], fetcher = async (url, o) => { const b = JSON.parse(o.body); sent.push([url, o.headers.Authorization, b]); if (fail) return { ok: false, status: fail }; const q = JSON.parse(b.messages[1].content); return { ok: true, json: async () => ({ choices: [{ message: { content: '```json\n' + JSON.stringify(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, 'T:' + v.length]))) + '\n```' } }] }) }; };
  const s = await boot(t, { fetcher }), { admin, guest } = s, cfg = (o) => admin('PUT', '/api/admin/translator', { kind: 'openai', url: 'https://api.example.com/v1/', model: 'm', key: 'sk-secret', auto: false, ...o }), done = async () => { for (let i = 0; i < 100; i++) { const { auto } = (await admin('GET', '/api/admin/tr/auto')).json; if (!auto.running) return auto; await new Promise((r) => setTimeout(r, 50)); } throw new Error('没停'); };
  for (let i = 0; i < 25; i++) await s.product({ name: `独一无二的东西${i}号` }); assert.equal((await admin('POST', '/api/admin/tr/auto', {})).status, 400, '没设置接口');
  assert.equal((await cfg()).status, 200); assert.ok(!(await admin('GET', '/api/admin/translator')).text.includes('sk-secret')); await admin('PATCH', '/api/admin/tr', { en: { 独一无二的东西0号: 'Mine' } });
  await admin('POST', '/api/admin/tr/auto', {}); assert.equal((await done()).error, ''); assert.equal(sent[0][0], 'https://api.example.com/v1/chat/completions'); assert.equal(sent[0][1], 'Bearer sk-secret'); assert.ok(sent.every(([, , b]) => Object.keys(JSON.parse(b.messages[1].content)).length <= 20));
  const en = (await guest('GET', '/api/tr/en')).json; assert.equal(en.独一无二的东西0号, 'Mine'); assert.match(en.独一无二的东西7号, /^T:/); const d = (await admin('GET', '/api/admin/tr')).json; assert.ok(d.machine.en.独一无二的东西7号 && !d.machine.en.独一无二的东西0号); await admin('PATCH', '/api/admin/tr', { en: { 独一无二的东西7号: 'Fixed' } }); assert.ok(!(await admin('GET', '/api/admin/tr')).json.machine.en.独一无二的东西7号);
  fail = 401; await s.product({ name: '又来一个新的' }); await admin('POST', '/api/admin/tr/auto', {}); assert.equal((await done()).error, '密钥不对');
  assert.equal((await cfg({ url: 'https://evil.example.com', key: '' })).status, 400, '换了地址就要重填密钥，旧密钥不会发去新地方'); assert.equal((await cfg({ url: 'javascript:1' })).status, 400);
});

/* ---------- 账号 ---------- */
test('初始密码必须先改：改之前什么都做不了，改完要重新登录', async (t) => {
  const s = await boot(t, { forceChange: true, noEvent: true }), { admin, guest } = s; for (const [m, u] of [['GET', 'orders'], ['GET', 'settings'], ['POST', 'products'], ['GET', 'users']]) assert.equal(code(await admin(m, '/api/admin/' + u, m === 'GET' ? undefined : {})), 'MUST_CHANGE_PASSWORD', u);
  assert.equal((await admin('GET', '/api/admin/me')).json.user.mustChange, true); const change = (b) => admin('PUT', '/api/admin/me/password', b); assert.equal((await change({ old: PASS, password: PASS })).status, 400, '不能改成一样的'); assert.equal((await change({ old: 'x', password: 'brand-new-1' })).status, 400);
  assert.deepEqual((await change({ old: PASS, password: 'brand-new-1' })).json, { again: true }); assert.equal((await admin('GET', '/api/admin/me')).status, 401); await assert.rejects(s.login('admin', PASS)); const c = await s.login('admin', 'brand-new-1'); assert.equal((await c('GET', '/api/admin/orders')).status, 200); assert.equal((await guest('GET', '/api/admin/orders')).status, 401);
});
test('以前装的、还在用初始密码的，升级后也要改；自己改过的不打扰', async (t) => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'stall-')); t.after(() => rmSync(dataDir, { recursive: true, force: true })); const { createApp } = await import('../src/app.js'), up = (o) => createApp({ dataDir, adminPassword: PASS, withSeed: false, ...o }); let b = up({ forceChange: false });
  assert.equal(b.db.get('SELECT must_change n FROM users').n, 0); await b.close(); b = up(); assert.equal(b.db.get('SELECT must_change n FROM users').n, 1); b.db.run('UPDATE users SET must_change=0'); const h = b.db.get('SELECT password p FROM users').p; b.db.run('UPDATE users SET password=?', h.slice(0, -4) + (h.endsWith('AAAA') ? 'BBBB' : 'AAAA')); await b.close(); b = up(); assert.equal(b.db.get('SELECT must_change n FROM users').n, 0); await b.close();
});
test('新账号：随机密码和链接二选一，用了一个另一个作废；提醒改密码只弹一次；库里没有明文', async (t) => {
  const s = await boot(t), { admin, guest, app } = s, mk = async (username) => (await admin('POST', '/api/admin/users', { username, role: 'staff', events: [s.E] })).json, use = (link, password) => guest('POST', '/api/admin/reset', { token: link.path.split('#')[1], password });
  const a = await mk('aa1'); assert.match(a.password, /^[a-zA-Z0-9]{4}(-[a-zA-Z0-9]{4}){2}$/); assert.ok(!JSON.stringify(app.db.all('SELECT * FROM users')).includes(a.password)); const c = await s.login('aa1', a.password); assert.equal((await use(a.link, 'my-own-pw-1')).status, 410, '用密码登录了，链接作废');
  assert.equal((await c('GET', '/api/admin/me')).json.user.nudge, true); await c('POST', '/api/admin/me/nudged', {}); assert.equal((await c('GET', '/api/admin/me')).json.user.nudge, false); assert.equal((await c('GET', '/api/admin/orders')).status, 200, '不改也能用');
  const b = await mk('bb1'); assert.equal((await use(b.link, 'my-own-pw-1')).status, 200); await assert.rejects(s.login('bb1', b.password), '用链接设了密码，随机密码作废'); assert.equal((await (await s.login('bb1', 'my-own-pw-1'))('GET', '/api/admin/me')).json.user.nudge, false);
  assert.notEqual((await mk('cc1')).password, (await mk('cc2')).password); const r = await admin('POST', `/api/admin/users/${a.user.id}/password`, {}); assert.equal((await c('GET', '/api/admin/me')).status, 401, '重置后立刻退出'); await s.login('aa1', r.json.password);
});
test('自己的权限自己改不了；登录名能改，不能重名；取货员看不到管理入口', async (t) => {
  const s = await boot(t), { admin } = s, me = (await admin('GET', '/api/admin/me')).json.user; for (const role of ['admin', 'lead', 'staff']) assert.equal((await admin('PUT', '/api/admin/users/' + me.id, { username: 'admin', role, events: [s.E] })).status, 400, role); assert.equal((await admin('POST', `/api/admin/users/${me.id}/password`, {})).status, 400);
  await admin('POST', '/api/admin/users', { username: 'boss2', role: 'admin' }); assert.equal((await admin('PUT', '/api/admin/me', { username: 'BOSS2', name: '' })).status, 400); assert.equal((await admin('PUT', '/api/admin/me', { username: 'a b', name: '' })).status, 400); assert.equal((await admin('PUT', '/api/admin/me', { username: 'chief', name: '社长' })).status, 200); await s.login('chief', PASS); await assert.rejects(s.login('admin', PASS));
  const { user, password } = (await admin('POST', '/api/admin/users', { username: 'st1', role: 'staff', events: [s.E] })).json, c = await s.login('st1', password); for (const [m, u] of [['PUT', 'maintenance'], ['GET', 'posts'], ['POST', 'posts'], ['GET', 'templates'], ['PUT', 'image-options'], ['POST', 'orders/delete'], ['POST', 'orders/archive'], ['GET', 'sold-out'], ['PATCH', 'tr'], ['POST', 'tr/auto'], ['GET', 'translator'], ['PUT', `events/${s.E}/sold-out`], ['POST', `users/${user.id}/password`]]) assert.equal(code(await c(m, '/api/admin/' + u, m === 'GET' ? undefined : {})), 'FORBIDDEN', u);
});
test('猜密码：同一账号错十次就锁，换来源也不行；认得的设备还能进', async (t) => {
  const s = await boot(t, { trustProxy: true }), jar = await s.login('admin', PASS), hit = (ip, password = 'wrong-one') => s.guest('POST', '/api/admin/login', { user: 'admin', password }, { 'X-Forwarded-For': ip }); for (let i = 0; i < 10; i++) assert.equal((await hit('9.9.9.' + i)).status, 401); assert.equal((await hit('8.8.8.8', PASS)).status, 429); assert.equal((await jar('POST', '/api/admin/login', { user: 'admin', password: PASS }, { 'X-Forwarded-For': '7.7.7.7' })).status, 200);
});

/* ---------- 记录、图片 ---------- */
test('操作记录：连着做同一件事并成一条；一次 10 条往下翻；按人筛；满三个月全部删掉', async (t) => {
  const { admin, app } = await boot(t), site = (await admin('GET', '/api/admin/settings')).json.site; for (let i = 0; i < 5; i++) await admin('PUT', '/api/admin/site', site); const [x] = (await admin('GET', '/api/admin/audit')).json.audit; assert.deepEqual([x.action, x.times], ['发布主页', 5]);
  const old = Date.now() - 100 * 864e5; for (let i = 0; i < 60; i++) app.db.run('INSERT INTO audit(at,who,action,detail) VALUES(?,?,?,?)', old, 'x', i % 2 ? '删除商品' : '登录', String(i)); const r = (await admin('GET', '/api/admin/audit')).json; assert.equal(r.audit.length, 10); assert.ok(r.more); assert.ok(r.people.includes('admin')); assert.ok((await admin('GET', '/api/admin/audit?who=admin')).json.audit.every((x) => x.who === 'admin')); const n = (await admin('GET', '/api/admin/audit?before=' + r.audit.at(-1).id)).json; assert.ok(n.audit[0].id < r.audit.at(-1).id);
  await app.maintain(); assert.equal(app.db.get('SELECT COUNT(*) n FROM audit WHERE at<=?', old).n, 0); assert.ok(app.db.get('SELECT COUNT(*) n FROM audit').n > 0, '近的还在');
});
test('保留原图的开关；上传的不是图片不收，超过 25 MB 不收', async (t) => {
  const { admin } = await boot(t); assert.equal((await admin('GET', '/api/admin/settings')).json.img.keep, false); assert.equal((await admin('PUT', '/api/admin/image-options', { keep: true })).json.img.keep, true); assert.equal((await admin('PUT', '/api/admin/image-options', { keep: 1 })).status, 400);
  assert.equal((await admin('POST', '/api/admin/upload?name=x.svg', Buffer.from('<svg onload=alert(1)>'))).status, 400); const big = Buffer.concat([PNG, Buffer.alloc(12 * 1024 * 1024)]); assert.equal((await admin('POST', '/api/admin/upload?name=x.png', big)).status, 200); const r = await admin('POST', '/api/admin/upload?name=x.png', Buffer.concat([PNG, Buffer.alloc(26 * 1024 * 1024)])).catch(() => ({ status: 413 })); assert.equal(r.status, 413);
});

/* ---------- 从上一版升级 ---------- */
test('上一版的库升上来：公告搬进新表，网购开关按有没有链接定，订单一笔不少，升级前留了备份', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'stall-')), file = path.join(dir, 'shop.db'); t.after(() => rmSync(dir, { recursive: true, force: true })); const raw = new DatabaseSync(file), now = Date.now(); raw.exec(readFileSync(new URL('./fixtures/schema-v4.sql', import.meta.url), 'utf8') + 'PRAGMA user_version=4;');
  raw.prepare('INSERT INTO config(k,data) VALUES(?,?)').run('site', JSON.stringify({ name: '社', blocks: [{ id: 'news', type: 'news', on: true, title: '公告', items: [{ id: 'abcd1234', date: '2026-12-01', tag: '发售', text: '老公告', body: '第一段\n换行\n\n第二段', image: '', url: 'https://a.example/', pin: true }, { id: 'bad', text: '没编号', body: '' }] }] })); raw.prepare('INSERT INTO config(k,data) VALUES(?,?)').run('follow', JSON.stringify({ taobao: { url: '', qr: '' }, pdd: { url: '', qr: '' }, qq: { no: '123456', url: '', qr: '', question: '', answers: [] } }));
  for (const [n, l] of [['有链接', '{"taobao":"https://item.taobao.com/1"}'], ['没链接', '{}']]) raw.prepare('INSERT INTO products(name,links,created_at,updated_at) VALUES(?,?,?,?)').run(n, l, now, now); raw.prepare("INSERT INTO events(name,created_at,updated_at) VALUES('场',?,?)").run(now, now); raw.prepare("INSERT INTO skus(product_id,spec_name,price) VALUES(1,'A',100)").run(); raw.exec('INSERT INTO event_skus VALUES(1,1,7)');
  for (let i = 0; i < 3; i++) raw.prepare("INSERT INTO orders(order_no,event_id,pickup_code,watch_key,total_amount,status,idempotency_key,request_hash,created_at,updated_at) VALUES(?,1,?,?,100,?,?,'h',?,?)").run('261201-AAAAA' + (i + 2), '100' + i, 'w' + i, ['pending', 'picked_up', 'cancelled'][i], randomUUID(), now, now); raw.exec("INSERT INTO users(username,role,password,created_at) VALUES('admin','super','x',1)"); raw.exec("INSERT INTO audit(at,who,action) VALUES(1,'admin','登录')"); raw.close();
  const db = openDb(file); assert.equal(db.get('PRAGMA user_version').user_version, 9); assert.deepEqual(db.all('SELECT online FROM products ORDER BY id').map((x) => x.online), [1, 0]); assert.deepEqual({ ...db.get('SELECT stock, out_at, was FROM event_skus') }, { stock: 7, out_at: 0, was: null }); assert.equal(db.get('SELECT COUNT(*) n FROM orders WHERE archived_at=0').n, 3); assert.equal(db.get('PRAGMA integrity_check').integrity_check, 'ok'); assert.equal(db.all('PRAGMA foreign_key_check').length, 0);
  const p = db.all('SELECT * FROM posts ORDER BY pin DESC'); assert.deepEqual([p[0].id, p[0].title, p[0].pin, p[0].status, JSON.parse(p[0].body).content.length], ['abcd1234', '老公告', 1, 'on', 2]); assert.match(p[1].id, /^[a-f0-9]{8}$/); assert.ok(!('items' in JSON.parse(db.get("SELECT data FROM config WHERE k='site'").data).blocks[0])); assert.deepEqual(JSON.parse(db.get("SELECT data FROM config WHERE k='follow'").data).qq.answers, ['1-2']);
  db.close(); assert.equal(readdirSync(dir).filter((f) => /\.v4-\d+\.bak$/.test(f)).length, 1); const again = openDb(file); assert.equal(again.get('SELECT COUNT(*) n FROM posts').n, 2, '再开一次不会重复搬'); again.close();
});

/* ---------- 权限普查 ---------- */
test('后台每一个接口：没登录一律 401，权限不够一律 403。新加的接口漏写权限也会在这里露馅', async (t) => {
  const s = await boot(t), files = readdirSync(new URL('../src/routes/', import.meta.url)), all = []; for (const f of files) { const src = readFileSync(new URL('../src/routes/' + f, import.meta.url), 'utf8'), re = /r\.add\('(\w+)', '(\/api\/admin\/[^']+)'/g; for (let m, l = [...src.matchAll(re)], i = 0; (m = l[i]); i++) { const body = src.slice(m.index, l[i + 1]?.index ?? src.length), role = [...body.matchAll(/, '(staff|lead|admin|super)'\);/g)].at(-1)?.[1] || 'admin'; all.push([m[1], m[2].replace(/:id|:name/g, '1'), role]); } }
  assert.ok(all.length > 70, String(all.length)); const OPEN = ['login', 'forgot', 'reset', 'reset/check', 'reset/email'].map((x) => '/api/admin/' + x), mk = async (role) => { const { user, password } = (await s.admin('POST', '/api/admin/users', { username: 'x-' + role, role, events: [s.E] })).json; return { user, call: await s.login('x-' + role, password) }; }, staff = await mk('staff'), lead = await mk('lead'), boss = await mk('admin');
  for (const [m, u, role] of all) { if (OPEN.includes(u)) continue; const b = m === 'GET' ? undefined : {}; assert.equal((await s.guest(m, u, b)).status, 401, `没登录 ${m} ${u}`); if (role !== 'staff') assert.equal((await staff.call(m, u, b)).status, 403, `取货员 ${m} ${u}`); if (role === 'admin' || role === 'super') assert.equal((await lead.call(m, u, b)).status, 403, `负责人 ${m} ${u}`); if (role === 'super') assert.equal((await boss.call(m, u, b)).status, 403, `管理员 ${m} ${u}`); }
  assert.equal((await boss.call('PUT', '/api/admin/users/1', { username: 'admin', role: 'super' })).status, 403, '管理员动不了超级管理员'); assert.equal((await boss.call('POST', '/api/admin/users/1/password', {})).status, 403); assert.equal((await boss.call('PUT', '/api/admin/users/' + boss.user.id, { username: 'x-admin', role: 'super' })).status, 403, '不能给自己升级');
  const evil = await fetch(s.base + '/api/admin/maintenance', { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: 'sid=' + s.admin.jar.sid, 'Sec-Fetch-Site': 'cross-site' }, body: '{"on":true}' }); assert.equal(evil.status, 403, '别的网站发起的请求');
});

test('顾客要求删邮箱：只抹这一笔的，订单照常能取；没有邮箱的说清楚', async (t) => {
  const s = await boot(t), p = await s.product(), o = (await s.order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }])).json.order; const r = await s.admin('POST', `/api/admin/orders/${o.id}/forget-mail`); assert.equal(r.status, 200); assert.equal(s.app.db.get('SELECT email FROM orders WHERE id=?', o.id).email, ''); assert.equal((await s.admin('POST', `/api/admin/orders/${o.id}/forget-mail`)).status, 400); assert.equal((await s.admin('POST', `/api/admin/orders/${o.id}/pickup`, { version: r.json.order.version })).status, 200);
});
test('自己改过的隐私说明不动；没改过的旧版换成正式版', async (t) => {
  const s = await boot(t), { site, seen, privacy } = (await s.admin('GET', '/api/admin/settings')).json; assert.equal(site.pages[0].body, privacy); const { PRIVACY_V1 } = await import('../src/db/migrate.js'), { createSettings } = await import('../src/domain/settings.js'), put = (b) => s.app.db.run("UPDATE config SET data=? WHERE k='site'", JSON.stringify({ ...site, pages: [{ id: 'privacy', title: '隐私说明', body: b }] })); await s.admin('PUT', '/api/admin/site', { ...site, seen: seen.site });
  put(PRIVACY_V1); assert.deepEqual(createSettings(s.app.db, {}).getSite().pages[0], { id: 'privacy', title: '隐私政策', body: privacy }); put('我自己写的'); assert.equal(createSettings(s.app.db, {}).getSite().pages[0].body, '我自己写的');
});

test('安装包带的首屏图：第一次启动放好；自己传过的不动；后台删掉后不再冒出来', async (t) => {
  const { mkdtempSync, writeFileSync, rmSync: rm } = await import('node:fs'), box = mkdtempSync(path.join(os.tmpdir(), 'art-')), artFile = path.join(box, 'home.webp'); t.after(() => rm(box, { recursive: true, force: true })); writeFileSync(artFile, PNG);
  const s = await boot(t, { artFile }), get = async () => (await s.admin('GET', '/api/admin/settings')).json, a = await get(); assert.equal(a.site.slides.length, 1); assert.deepEqual(await readFile(path.join(s.dataDir, a.site.slides[0].image)), PNG); await s.admin('PUT', '/api/admin/site', { ...a.site, slides: [], seen: a.seen.site });
  const { placeArt } = await import('../src/domain/art.js'), { createSettings } = await import('../src/domain/settings.js'); assert.equal(placeArt(s.app.db, createSettings(s.app.db, {}), s.dataDir, artFile), false); assert.equal((await get()).site.slides.length, 0);
});
test('数据库密码放在文件里也认', async () => { const { dbUrl } = await import('../src/db/url.js'), { writeFileSync, rmSync: rm } = await import('node:fs'), f = path.join(os.tmpdir(), 'pw-' + process.pid); writeFileSync(f, 'a/b@c\n'); assert.equal(dbUrl({ DB_URL: 'mariadb://shop@db:3306/shop', DB_PASSWORD_FILE: f }), 'mariadb://shop:a%2Fb%40c@db:3306/shop'); assert.equal(dbUrl({}), ''); rm(f); });
test('示例脚本能放能清，图是现画的', async (t) => {
  const { spawnSync } = await import('node:child_process'), { dbUrl } = await import('./db.js'), s = await boot(t), run = (...a) => spawnSync(process.execPath, ['tools/demo.js', ...a], { env: { ...process.env, DATA_DIR: s.dataDir, DB_URL: dbUrl(s.dataDir) }, encoding: 'utf8' }), r = run(); assert.equal(r.status, 0, r.stderr); const m = s.app.db.all('SELECT name, size FROM media'); assert.equal(m.length, 7); assert.ok(m.every((x) => x.size < 120000)); assert.equal(run('--remove').status, 0); assert.equal(s.app.db.get('SELECT COUNT(*) n FROM media').n, 0);
});
