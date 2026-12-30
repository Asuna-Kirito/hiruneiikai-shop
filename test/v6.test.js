/* 2026-12-29 这一批：老数据升级、图片文件夹、规格配图、定时上架、反馈转发和回信、确认信开关、找回邮箱、主页文字位置 */
import { VERSION } from '../src/db/migrate.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db/index.js';
import { connect, pointer } from '../src/db/transfer.js';
import { createApp } from '../src/app.js';
import { dbUrl, dropDb, MARIA } from './db.js';
import { boot, code, PASS, PNG } from './helpers.js';

const until = async (fn, ms = 4000) => { for (let i = 0; i < ms / 20; i++) { const x = await fn(); if (x) return x; await new Promise((r) => setTimeout(r, 20)); } throw new Error('等不到'); };
const MAIL = { on: true, host: 'smtp.example.com', port: 465, user: '', pass: 'secret', from: 'noreply@example.com', siteUrl: 'https://shop.example.com' };
const post = () => { const box = []; return { box, mailOptions: { send: async (c, m) => { box.push(m); } } }; };
const tmp = (t) => { const d = mkdtempSync(path.join(os.tmpdir(), 'v6-')); t.after(async () => { await dropDb(d); rmSync(d, { recursive: true, force: true }); }); return d; };
/** 不同内容的图：在 PNG 后面加点东西，文件头还是 PNG */
const png = (n) => Buffer.concat([PNG, Buffer.from('n' + n)]);
const up = async (s, n, q = '') => (await s.admin('POST', `/api/admin/upload?name=${encodeURIComponent(n + '.png')}${q}`, png(n), { 'Content-Type': 'image/png' })).json.url;

/** 造一份第 5 版的数据：后台里能填的都填上 */
function v5(file) {
  const raw = new DatabaseSync(file), now = Date.now(); raw.exec(readFileSync(new URL('./fixtures/schema-v5.sql', import.meta.url), 'utf8') + 'PRAGMA user_version=5;');
  const conf = { site: { name: '我的社团', circleName: 'MINE', tagline: '自己写的', intro: '自己写的介绍', slides: [{ image: '/uploads/' + 'a'.repeat(32) + '.webp', x: 40 }], pages: [{ id: 'privacy', title: '隐私', body: '自己写的' }], links: [], copyright: '自己写的版权', acceptingOrders: false, blocks: [{ id: 'news', type: 'news', on: true, title: '公告' }, { id: 'about', type: 'text', on: true, title: '关于', body: '正文', image: '' }] },
    follow: { taobao: { url: 'https://shop1.taobao.com/', qr: '' }, pdd: { url: '', qr: '' }, qq: { no: '123456', url: '', qr: '', kind: '', question: '口令是什么？', answers: ['午睡'] } }, rules: { boothOn: true, boothKey: 'abcd2345', expireHours: 72, maxPending: 3, maxPerIp: 200, maxQty: 9, keepDays: 400, mailDays: 10, lowStock: 2, archiveDays: 3 },
    mail: { on: true, host: 'smtp.example.com', port: 587, user: 'u', pass: '密码', from: 'noreply@example.com', siteUrl: 'https://shop.example.com' }, tr: { en: { 我的社团: 'Mine' } }, tpl: { list: [{ id: 'aaaaaaaa', title: '色纸', category: '纸', description: '', limit: 0, online: false, skus: [{ specName: 'A', price: 100 }] }] } };
  for (const [k, v] of Object.entries(conf)) raw.prepare('INSERT INTO config(k,data) VALUES(?,?)').run(k, JSON.stringify(v));
  for (let i = 0; i < 30; i++) raw.prepare('INSERT INTO media(name,original,size,created_at) VALUES(?,?,?,?)').run(String(i).padStart(32, '0') + '.webp', `图${i}.png`, 10, now + i);
  raw.prepare("INSERT INTO products(name,images,links,status,listed,created_at,updated_at) VALUES('立牌',?,'{}','on',1,?,?)").run(JSON.stringify(Array.from({ length: 9 }, (_, i) => `/uploads/${String(i).padStart(32, '0')}.webp`)), now, now);
  raw.prepare("INSERT INTO events(name,created_at,updated_at) VALUES('场',?,?)").run(now, now); raw.exec("INSERT INTO skus(product_id,spec_name,price) VALUES(1,'A',100); INSERT INTO event_skus VALUES(1,1,7,0,NULL)");
  raw.prepare("INSERT INTO orders(order_no,event_id,pickup_code,watch_key,total_amount,idempotency_key,request_hash,created_at,updated_at) VALUES('261201-AAAAA2',1,'1234','w',100,'k','h',?,?)").run(now, now); raw.prepare('INSERT INTO order_items(order_id,sku_id,product_id,name,spec,price,qty) VALUES(1,1,1,?,?,100,1)').run('立牌', 'A');
  raw.prepare("INSERT INTO feedback(at,kind,body) VALUES(?,'bug','坏了')").run(now); raw.prepare("INSERT INTO posts(id,title,body,created_at,updated_at) VALUES('abcd1234','公告','{}',?,?)").run(now, now); raw.prepare("INSERT INTO outbox(mail_to,subject,body,next_at,expires_at) VALUES('a@b.com','s','b',?,?)").run(now + 9e9, now + 9e9);
  const rows = Object.fromEntries(raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(({ name }) => [name, raw.prepare(`SELECT * FROM ${name}`).all().map((r) => ({ ...r }))])); raw.close();
  return rows;
}
const same = (db, was) => { for (const [t, rows] of Object.entries(was)) { if (t === 'meta') continue; const now = db.all(`SELECT * FROM ${t} ORDER BY 1`), sort = (l) => [...l].sort((a, b) => (Object.values(a)[0] < Object.values(b)[0] ? -1 : 1)); assert.equal(now.length, rows.length, t); sort(rows).forEach((r, i) => { const n = sort(now)[i]; for (const k in r) assert.deepEqual(n[k], r[k], `${t}.${k}`); }); } };

test('从线上现在的版本升上来：填过的设置、图片、商品、订单一个字不变，QQ 群的问题也不被改回默认', (t) => {
  const dir = tmp(t), file = path.join(dir, 'shop.db'), was = v5(file), db = openDb(file);
  same(db, was); assert.equal(db.get('PRAGMA user_version').user_version, VERSION); assert.deepEqual([db.get('SELECT folder FROM media LIMIT 1').folder, db.get('SELECT image FROM skus').image, db.get('SELECT on_at FROM products').on_at, db.get('SELECT ref FROM outbox').ref], [0, '', 0, 0]); assert.equal(db.get('PRAGMA integrity_check').integrity_check, 'ok'); db.close();
  assert.equal(readdirSync(dir).filter((f) => /\.v5-\d+\.bak$/.test(f)).length, 1, '升级前留了一份');
  openDb(file).close(); assert.equal(readdirSync(dir).filter((f) => f.endsWith('.bak')).length, 1, '再开不会再升');
});
test('MariaDB 里的第 5 版升上来也一样', MARIA ? {} : { skip: '没有设 TEST_DB_URL' }, async (t) => {
  // 先搬进新库，再把新加的列、表去掉、版本号改回 5，就是一份老的 MariaDB
  const dir = tmp(t), was = v5(path.join(dir, 'shop.db')); openDb(path.join(dir, 'shop.db'), dbUrl(dir)).close(); const old = pointer(dir), c = await connect(dbUrl(dir), old);
  for (const q of ['ALTER TABLE products DROP COLUMN on_at', 'ALTER TABLE skus DROP COLUMN image', 'ALTER TABLE media DROP KEY ix_media_folder, DROP COLUMN folder', 'ALTER TABLE outbox DROP COLUMN sender, DROP COLUMN reply_to, DROP COLUMN ref', 'DROP TABLE folders', 'DROP TABLE replies', "UPDATE meta SET v='5' WHERE k='schema'"]) await c.query(q);
  await c.end(); const db = openDb(path.join(dir, 'shop.db'), dbUrl(dir)); assert.notEqual(pointer(dir), old, '升到新的一份，旧库原样留着'); same(db, was); assert.equal(db.get("SELECT v FROM meta WHERE k='schema'").v, String(VERSION)); db.close(); const again = openDb(path.join(dir, 'shop.db'), dbUrl(dir)); same(again, was); again.close();
});
test('升级后整个网站照常：前台、后台、设置都读得到原来填的', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'v6-')); v5(path.join(dir, 'shop.db')); const s = await boot(t, { dataDir: dir, noEvent: true }); t.after(async () => { await dropDb(dir); rmSync(dir, { recursive: true, force: true }); }); const r = (await s.admin('GET', '/api/admin/settings')).json, m = (await s.admin('GET', '/api/admin/mail')).json.mail;
  assert.deepEqual([r.site.name, r.site.acceptingOrders, r.follow.qq.answers, r.rules.maxQty, m.port, m.hasPass, m.orders, m.notify], ['我的社团', false, ['午睡'], 9, 587, true, true, '']); assert.equal((await s.guest('GET', '/api/catalog')).json.products[0].images.length, 9); assert.equal((await s.admin('GET', '/api/admin/media')).json.media.length, 30); assert.equal((await s.guest('GET', '/')).status, 200);
});

test('图片文件夹：新建、套层、改名、移动、删除不丢图；重名、套进自己、太深都拦住', async (t) => {
  const s = await boot(t), mk = async (name, parent = 0) => (await s.admin('POST', '/api/admin/folders', { name, parent })), id = async (...a) => (await mk(...a)).json.folder.id;
  const a = await id('夏日约会'), b = await id('立牌', a), c = await id('大图', b); assert.equal((await mk('夏日约会')).status, 400, '重名'); assert.equal((await mk('立牌')).status, 200, '不同层可以同名'); assert.equal((await mk('  ')).status, 400); assert.equal((await mk('x', 9999)).status, 404);
  const patch = (i, body) => s.admin('PATCH', '/api/admin/folders/' + i, body); assert.equal((await patch(a, { parent: c })).status, 400, '不能放进自己的子文件夹'); assert.equal((await patch(a, { parent: a })).status, 400); assert.equal((await patch(b, { name: '亚克力' })).json.folder.parent, a, '只改名不挪位置');
  let deep = c; for (let i = 0; i < 3; i++) deep = await id('层' + i, deep); assert.equal((await mk('太深', deep)).status, 400); const wide = await id('宽'), w2 = await id('宽2', wide); assert.ok(w2); assert.equal((await patch(wide, { parent: deep })).status, 400, '带着子文件夹一起算层数');
  const urls = []; for (let i = 0; i < 5; i++) urls.push(await up(s, i, i < 2 ? '&folder=' + b : '')); const names = urls.map((u) => u.split('/').pop()), list = async (q) => (await s.admin('GET', '/api/admin/media?' + q)).json.media.map((m) => m.original).sort();
  assert.deepEqual(await list('folder=' + b), ['0.png', '1.png']); assert.deepEqual(await list('folder=0'), ['2.png', '3.png', '4.png']); assert.equal((await list('')).length, 5);
  assert.equal((await s.admin('POST', '/api/admin/media/move', { names: names.slice(2, 4), folder: c })).json.loose, 1); assert.equal((await s.admin('POST', '/api/admin/media/move', { names, folder: 12345 })).status, 404); await up(s, 0); assert.ok((await list('folder=' + b)).includes('0.png'), '同一张再传一次，还在原来的文件夹');
  await s.admin('DELETE', '/api/admin/folders/' + b); const f = (await s.admin('GET', '/api/admin/folders')).json; assert.equal(f.total, 5, '删文件夹不删图'); assert.equal(f.folders.find((x) => x.id === a).n, 2, '里面的图挪到上一层'); assert.equal(f.folders.find((x) => x.id === c).parent, a, '子文件夹也挪到上一层');
  assert.equal((await s.admin('PATCH', '/api/admin/media/' + names[4], { original: '签绘 100%_A' })).status, 200); assert.deepEqual(await list('q=' + encodeURIComponent('100%_a')), ['签绘 100%_A'], '百分号、下划线当普通字，不分大小写'); await s.product({ name: '星空立牌', images: [urls[1]] }); assert.deepEqual(await list('q=' + encodeURIComponent('星空')), ['1.png'], '按商品名也找得到');
});
test('图片翻页：同一毫秒传的也不漏、不重', async (t) => {
  const s = await boot(t); for (let i = 0; i < 260; i++) s.app.db.run('INSERT INTO media(name,original,size,created_at) VALUES(?,?,1,?)', String(i).padStart(32, '0') + '.png', 'x' + i, 1000 + Math.floor(i / 100)); const seen = []; let before = '';
  for (;;) { const r = (await s.admin('GET', '/api/admin/media?before=' + before)).json; seen.push(...r.media.map((m) => m.name)); if (!r.hasMore) break; const l = r.media.at(-1); before = `${l.createdAt}_${l.name}`; } assert.equal(seen.length, 260); assert.equal(new Set(seen).size, 260);
});

test('图片不限九张；规格能配图：前台拿得到、订单里用它、正在用的图删不掉；老接口不带图不会清掉', async (t) => {
  const s = await boot(t), urls = []; for (let i = 0; i < 12; i++) urls.push(await up(s, i)); const p = await s.product({ images: urls, skus: [{ specName: 'A', price: 1000, image: urls[11] }, { specName: 'B', price: 1000 }] });
  const q = (await s.guest('GET', '/api/catalog')).json.products[0]; assert.equal(q.images.length, 12); assert.deepEqual([q.skus[0].image, 'image' in q.skus[1], 'onAt' in q], [urls[11], false, false]);
  const o = (await s.order(p.skus.map((k) => ({ skuId: k.id, qty: 1, price: 1000 })))).json.order; assert.deepEqual(o.items.map((i) => i.image), [urls[11], urls[0]]); assert.equal((await s.admin('PUT', '/api/admin/products/' + p.id, { ...p, images: [urls[0]], skus: p.skus.map(({ image, ...k }) => k) })).json.product.skus[0].image, urls[11]);
  assert.equal(code(await s.admin('DELETE', '/api/admin/media/' + urls[11].split('/').pop())), 'IN_USE'); const r = await s.admin('PUT', '/api/admin/products/' + p.id, { ...p, images: [urls[0]], skus: p.skus.map((k) => ({ ...k, image: '' })) }); assert.equal(r.json.product.skus[0].image, ''); assert.equal((await s.admin('DELETE', '/api/admin/media/' + urls[11].split('/').pop())).status, 200); assert.equal((await s.admin('PUT', '/api/admin/products/' + p.id, { ...p, skus: [{ specName: 'A', price: 1, image: 'https://evil.example/x.png' }] })).status, 400);
});

test('定时上架：到点前谁也看不到，到点自动出现；手动上架、下架会取消定时；过去的时间不收', async (t) => {
  const s = await boot(t), soon = Date.now() + 900, p = await s.product({ name: '定时的', status: 'off', onAt: soon }); assert.equal(p.onAt, soon); assert.equal((await s.guest('GET', '/api/catalog')).json.products.length, 0); assert.equal((await s.guest('GET', '/api/products/' + p.id)).status, 404, '到点前当作不存在');
  await until(async () => (await s.guest('GET', '/api/catalog')).json.products.length === 1); assert.ok(Date.now() >= soon, '不会提早'); const q = (await s.admin('GET', '/api/admin/products')).json.products[0]; assert.deepEqual([q.status, q.onAt], ['on', 0]); assert.ok(s.app.db.get("SELECT 1 FROM audit WHERE action='定时上架' AND detail='定时的'"));
  const far = Date.now() + 864e5, x = await s.product({ status: 'off', onAt: far }), set = (status) => s.admin('PATCH', `/api/admin/products/${x.id}/status`, { status }), get = async () => (await s.admin('GET', '/api/admin/products')).json.products.find((y) => y.id === x.id); await set('on'); assert.deepEqual([(await get()).status, (await get()).onAt], ['on', 0]); await set('off'); assert.equal((await get()).onAt, 0);
  for (const onAt of [Date.now() - 1000, -5, 1.5, Date.now() + 4 * 365 * 864e5]) assert.equal((await s.admin('POST', '/api/admin/products', { name: 'x', images: [], status: 'off', onAt, skus: [{ specName: 'A', price: 1 }] })).status, 400, String(onAt)); assert.equal((await s.admin('POST', '/api/admin/products', { name: 'x', images: [], status: 'on', onAt: 5, skus: [{ specName: 'A', price: 1 }] })).json.product.onAt, 0, '现在就上架的，忽略时间');
});
test('定时的那一刻服务器正好关着：开机后马上补上；改早了时间也按新的来', async (t) => {
  const dir = tmp(t), open = () => createApp({ dataDir: dir, dbUrl: dbUrl(dir), backupDir: dir + '-bk', adminPassword: PASS, withSeed: false, forceChange: false }); let a = open(); a.db.run("INSERT INTO products(name,status,on_at,created_at,updated_at) VALUES('错过的','off',?,1,1)", Date.now() - 5000); await a.close(); a = open(); assert.equal(a.db.get('SELECT status FROM products').status, 'on'); await a.close();
  const s = await boot(t), p = await s.product({ status: 'off', onAt: Date.now() + 3600e3 }); await s.admin('PUT', '/api/admin/products/' + p.id, { ...p, onAt: Date.now() + 400 }); await until(async () => (await s.guest('GET', '/api/catalog')).json.products.length === 1);
});

test('反馈转发到设好的邮箱；在后台回信，由网站代发；能看到发没发出去；对方没留邮箱、邮箱服务没开都说清楚', async (t) => {
  const { box, mailOptions } = post(), s = await boot(t, { mailOptions }), say = (o) => s.guest('POST', '/api/feedback', { kind: 'bug', body: '按钮点不动\r\nBcc: x@y.z', contact: 'QQ 123 邮箱：Fan@Example.com', page: '/shop 390×844 en', ...o }), list = async (q = '') => (await s.admin('GET', '/api/admin/feedback' + q)).json.feedback; await say(); const id = (await list())[0].id; assert.equal((await list())[0].mail, 'fan@example.com');
  assert.equal(code(await s.admin('POST', `/api/admin/feedback/${id}/reply`, { body: '好的' })), 'MAIL_OFF'); assert.equal((await list())[0].replies.length, 0); await s.admin('PUT', '/api/admin/mail', { ...MAIL, notify: 'Admin@Example.com', replyFrom: 'admin@example.com' }); await say(); const m = await until(() => box.find((x) => x.to === 'admin@example.com')); assert.match(m.subject, /新反馈（出错）/); assert.ok(m.text.includes('按钮点不动') && m.text.includes('https://shop.example.com/admin#/feedback')); assert.ok(!('from' in m), '通知用平时的发件地址');
  assert.equal((await s.admin('POST', `/api/admin/feedback/${id}/reply`, { body: '已经修好，\n请再试试。' })).status, 200); const r = await until(() => box.find((x) => x.to === 'fan@example.com')); assert.deepEqual([r.from, r.replyTo], ['admin@example.com', 'admin@example.com']); assert.match(r.subject, /Response to your feedback/, '用顾客当时的语言'); assert.ok(r.text.includes('已经修好，\n请再试试。') && r.text.includes('> 按钮点不动')); const f = await until(async () => (await list('?done=1')).find((x) => x.id === id && x.replies[0].state === 'sent')); assert.deepEqual([f.replies.length, f.replies[0].who], [1, 'admin']);
  await say({ contact: 'QQ 12345' }); const no = (await list()).find((x) => x.contact === 'QQ 12345'); assert.equal((await s.admin('POST', `/api/admin/feedback/${no.id}/reply`, { body: 'x' })).status, 400); assert.deepEqual([no.mail, no.guess], ['', '12345@qq.com']); assert.equal((await s.admin('POST', `/api/admin/feedback/${no.id}/reply`, { body: 'x', mail: '不是邮箱' })).status, 400); assert.equal((await s.admin('POST', `/api/admin/feedback/${no.id}/reply`, { body: '补的邮箱', mail: 'Late@Example.com', done: false })).status, 200); await until(() => box.find((x) => x.to === 'late@example.com')); const still = (await list()).find((x) => x.id === no.id); assert.deepEqual([still.mail, still.done], ['late@example.com', 0], '记住填过的邮箱；没勾就还留在没处理'); assert.equal((await s.admin('POST', `/api/admin/feedback/${id}/reply`, { body: ' ' })).status, 400); await s.admin('DELETE', '/api/admin/feedback/' + id); assert.equal(s.app.db.get('SELECT COUNT(*) n FROM replies WHERE feedback_id=?', id).n, 0);
});
test('有人狂刷反馈：一小时最多转发 10 封，反馈本身照样都收下；关掉就不发', async (t) => {
  const { box, mailOptions } = post(), s = await boot(t, { mailOptions, trustProxy: true }); await s.admin('PUT', '/api/admin/mail', { ...MAIL, notify: 'admin@example.com' }); for (let i = 0; i < 25; i++) assert.equal((await s.guest('POST', '/api/feedback', { kind: 'idea', body: '第' + i }, { 'X-Forwarded-For': '9.9.9.' + i })).status, 200);
  await until(() => box.length >= 10 && !s.app.db.get('SELECT 1 FROM outbox')); assert.equal(box.length, 10); assert.match(box[9].text, /已达上限/); assert.equal((await s.admin('GET', '/api/admin/feedback')).json.open, 25); await s.admin('PUT', '/api/admin/mail', { ...MAIL, notify: 'admin@example.com', onFeedback: false }); assert.equal((await s.admin('GET', '/api/admin/mail')).json.mail.onFeedback, false);
});
test('网站出错只记在异常里，不自己发信：告警由外部监控负责', async (t) => {
  const { box, mailOptions } = post(), s = await boot(t, { mailOptions }); await s.admin('PUT', '/api/admin/mail', { ...MAIL, notify: 'admin@example.com', onFault: true }); for (const k of ['程序出错', '磁盘快满了', '数据库写不进去']) s.app.faults.add(k, 'x'); await new Promise((r) => setTimeout(r, 150));
  assert.equal(box.length, 0); assert.equal((await s.admin('GET', '/api/admin/faults')).json.faults.length, 3); assert.ok(!('onFault' in (await s.admin('GET', '/api/admin/mail')).json.mail));
});
test('确认信开关：关了下单不发，摊主取消仍通知，找回验证码照发；到上限自动停，重启接着算', async (t) => {
  const { box, mailOptions } = post(), s = await boot(t, { mailOptions }), p = await s.product(), items = [{ skuId: p.skus[0].id, qty: 1, price: 1000 }], idle = () => until(() => !s.app.db.get('SELECT 1 FROM outbox')); await s.admin('PUT', '/api/admin/mail', { ...MAIL, orders: false }); assert.equal((await s.guest('GET', '/api/site')).json.mail, false, '下单页不再说会发到邮箱');
  const o = (await s.order(items)).json.order; await idle(); assert.equal(box.length, 0); await s.admin('POST', `/api/admin/orders/${o.id}/cancel`, { version: 1, note: '缺货' }); await until(() => box.length === 1); assert.match(box[0].subject, /订单已取消/); assert.ok(box[0].text.includes('缺货')); await s.order(items); await s.guest('POST', '/api/orders/find', { email: 'a@example.com' }); await until(() => box.some((x) => /验证码 \d{6}/.test(x.subject)));
  box.length = 0; await s.admin('PUT', '/api/admin/mail', { ...MAIL, orders: true, orderMax: 3 }); for (let i = 0; i < 6; i++) assert.equal((await s.order(items, { email: `u${i}@example.com` })).status, 201); await until(() => box.length >= 3); await idle(); assert.equal(box.length, 3); assert.equal((await s.admin('GET', '/api/admin/mail')).json.status.orders, 3); assert.equal(JSON.parse(s.app.db.get("SELECT v FROM meta WHERE k='mail-sent'").v)[Math.floor(Date.now() / 3600e3)][1], 3, '记在库里，重启接着算');
  assert.equal((await s.admin('PUT', '/api/admin/mail', { ...MAIL, notify: '不是邮箱' })).status, 400); const { orders, orderMax, ...old } = MAIL; await s.admin('PUT', '/api/admin/mail', old); assert.equal((await s.admin('GET', '/api/admin/mail')).json.mail.orderMax, 3, '没传的保持原样');
});
test('邮件写法：四种语言都有编号、码、明细，外语里不混中文界面词', async (t) => {
  const { box, mailOptions } = post(), s = await boot(t, { mailOptions }), p = await s.product({ name: 'Badge', skus: [{ specName: 'A', price: 1050 }] }); await s.admin('PUT', '/api/admin/mail', MAIL);
  for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja']) { box.length = 0; const o = (await s.order([{ skuId: p.skus[0].id, qty: 2, price: 1050 }], { lang, email: lang.toLowerCase() + '@example.com' })).json.order, m = await until(() => box[0]); for (const x of [o.orderNo, o.pickupCode, 'Badge A × 2', '21', 'HIRUNEIIKAI', 'https://shop.example.com/shop#/find/']) assert.ok(m.text.includes(x), lang + ' ' + x); assert.ok(!/undefined|null|\n\n\n/.test(m.text), m.text); if (lang === 'en') assert.ok(!/[\u4e00-\u9fff]/.test(m.text.replace('现场', '')), m.text); }
});

test('设密码、改初始密码时能顺手绑找回邮箱；开了邮件要验证码，验证码不对密码也不改', async (t) => {
  const { box, mailOptions } = post(), s = await boot(t, { mailOptions, forceChange: true, noEvent: true }), a = s.client(); await a('POST', '/api/admin/login', { user: 'admin', password: PASS });
  assert.equal((await a('PUT', '/api/admin/me/email', { email: 'boss@example.com' })).json.done, true, '初始密码没改之前也能填，没开邮件直接记下'); assert.equal((await a('GET', '/api/admin/products')).status, 403); await a('PUT', '/api/admin/me/password', { old: PASS, password: 'brand-new-1' }); const admin = await s.login('boss@example.com', 'brand-new-1');
  await admin('PUT', '/api/admin/mail', MAIL); const ev = (await admin('POST', '/api/admin/events', { name: '场', status: 'on', accepting: true })).json.event.id, { link } = (await admin('POST', '/api/admin/users', { username: 'helper', role: 'staff', events: [ev] })).json, token = link.path.split('#')[1], g = s.guest; assert.deepEqual((await g('POST', '/api/admin/reset/check', { token })).json, { username: 'helper', hasEmail: false, mail: true });
  assert.equal((await g('POST', '/api/admin/reset/email', { token, email: 'boss@example.com' })).status, 400, '别人用着的邮箱'); assert.equal((await g('POST', '/api/admin/reset/email', { token: 'x', email: 'h@example.com' })).status, 410); assert.equal((await g('POST', '/api/admin/reset/email', { token, email: 'h@example.com' })).json.sent, true); assert.equal((await g('POST', '/api/admin/reset/email', { token, email: 'h@example.com' })).status, 429);
  const c = (await until(() => box.find((x) => x.to === 'h@example.com'))).subject.slice(-6), set = (o) => g('POST', '/api/admin/reset', { token, password: 'strong-pass-1', email: 'h@example.com', code: c, ...o }); assert.equal(code(await set({ code: c === '111111' ? '222222' : '111111' })), 'BAD_CODE'); await assert.rejects(s.login('helper', 'strong-pass-1')); assert.equal((await set()).status, 200); assert.ok(await s.login('h@example.com', 'strong-pass-1'));
});

test('主页位置：六种设备各存各的；老的两套抄成六份；超范围不收、乱七八糟的丢掉；板块删了位置也跟着没', async (t) => {
  const s = await boot(t), site = (await s.admin('GET', '/api/admin/settings')).json.site, put = (place, o = {}) => s.admin('PUT', '/api/admin/site', { ...site, ...o, place }), P = (x) => ({ x: 0, y: 0, s: 100, r: 0, w: 0, d: 0, ...x });
  const r = await put({ v: 2, pc: { 'hero.name': { x: 5.04, y: -3, s: 120 }, 'hero.en': { x: 0, y: 0, s: 100 }, 'about.say': { x: 1, y: 1 }, 'ghost.title': { x: 9 }, 'hero.<script>': { x: 1 }, __proto__: { x: 1 } }, phone: { 'hero.intro': { w: 20, d: 1 } }, tv: { 'hero.name': { x: 1 } } }); assert.deepEqual(r.json.site.place, { v: 2, pc: { 'hero.name': P({ x: 5, y: -3, s: 120 }), 'about.say': P({ x: 1, y: 1 }) }, phone: { 'hero.intro': P({ w: 20, d: 1 }) } }); assert.deepEqual((await s.guest('GET', '/api/site')).json.site.place, r.json.site.place);
  for (const p of [{ x: 101 }, { s: 1000 }, { r: 181 }, { y: 'a' }, { w: -1 }, { d: 5 }]) assert.equal((await put({ v: 2, small: { 'hero.name': p } })).status, 400); assert.deepEqual((await put(r.json.site.place, { blocks: site.blocks.filter((b) => b.id !== 'about') })).json.site.place.pc, { 'hero.name': P({ x: 5, y: -3, s: 120 }) }); assert.equal((await put(undefined)).status, 200);
  const { upPlace } = await import('../src/domain/settings.js'), old = upPlace({ pc: { 'hero.name': { x: 1, y: 2, s: 100, w: 0 } }, phone: { 'hero.en': { x: 3, y: 4, s: 100, w: 0 } } }); assert.deepEqual(Object.fromEntries(Object.entries(old).map(([k, v]) => [k, v === 2 ? 2 : Object.keys(v)[0]])), { v: 2, pc: 'hero.name', laptop: 'hero.name', tablet: 'hero.en', phone: 'hero.en', small: 'hero.en', land: 'hero.en' });
});
test('拖进主页的组件：存得下、校验、跟着页一起删；旧页面不带这一项时不会被清掉；用着的图删不掉；字能翻译', async (t) => {
  const s = await boot(t), img = await up(s, 1), get = async () => (await s.admin('GET', '/api/admin/settings')).json.site, site = await get(), put = async (o) => s.admin('PUT', '/api/admin/site', { ...(await get()), ...o }), X = (n, o) => ({ id: 'x-0000000' + n, at: 'hero', type: 'text', look: 'big', color: 'pink', text: '新刊首发', ...o });
  const l = [X(1), X(2, { type: 'image', image: img, text: '' }), X(3, { type: 'button', text: '去看看', url: '/shop' }), X(4, { at: 'about', look: 'rib' }), X(5, { type: 'button', text: '微博', url: 'https://weibo.com/a' }), X(6, { text: ' ' }), X(7, { at: 'ghost' })], place = { v: 2, pc: { 'hero.x-00000001': { x: 9, d: 1 }, 'hero.x-99999999': { x: 1 }, 'about.x-00000004': { d: 1 } } };
  const r = await put({ extras: l, place }); assert.equal(r.status, 200, r.text); assert.deepEqual(r.json.site.extras.map((x) => x.id.at(-1)), ['1', '2', '3', '4', '5']); assert.deepEqual(Object.keys(r.json.site.place.pc), ['hero.x-00000001', 'about.x-00000004']);
  for (const o of [{ type: 'video' }, { type: 'constructor' }, { type: 'count', to: '明天' }, { type: 'qr', url: 'ftp://a' }, { type: 'goods', pid: 'a' }, { id: 'x-1' }, { type: 'button', url: 'javascript:alert(1)' }, { type: 'button', url: '//evil.example.com' }, { type: 'button', url: '' }, { type: 'image', image: 'https://a.example.com/x.png' }]) assert.equal((await put({ extras: [X(1, o)] })).status, 400, JSON.stringify(o)); assert.equal((await put({ extras: [X(1), X(1)] })).status, 400, '编号重复');
  const { extras, ...oldPage } = await get(); assert.equal((await s.admin('PUT', '/api/admin/site', oldPage)).json.site.extras.length, 5); assert.equal((await s.admin('DELETE', '/api/admin/media/' + img.split('/').pop())).status, 409); assert.ok((await s.admin('GET', '/api/admin/tr')).json.strings.includes('新刊首发'));
  const after = await put({ blocks: site.blocks.filter((b) => b.id !== 'about') }); assert.ok(!after.json.site.extras.some((x) => x.at === 'about')); assert.ok(!('about.x-00000004' in after.json.site.place.pc));
});
test('文字格式：存得下、按设备分开；乱七八糟的不收；没有的字段丢掉；旧页面不带这一项时不清掉；组件删了格式也跟着没', async (t) => {
  const s = await boot(t), get = async () => (await s.admin('GET', '/api/admin/settings')).json.site, put = async (o) => s.admin('PUT', '/api/admin/site', { ...(await get()), ...o }), X = { id: 'x-00000001', at: 'hero', type: 'text', look: 'big', text: '字' };
  const fmt = { 'hero.intro': { all: { f: 'song', a: 'justify', b: 700, i: 1, c: '#FF00aa', sp: 0.123, lh: 2, 怪: 1 }, phone: { a: 'center' }, tv: { a: 'left' } }, 'hero.x-00000001': { all: { u: 1 } }, 'ghost.title': { all: { u: 1 } }, 'hero.en': { all: {} } }, r = await put({ extras: [X], fmt }); assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.site.fmt, { 'hero.intro': { all: { f: 'song', a: 'justify', b: 700, i: 1, c: '#ff00aa', sp: 0.12, lh: 2 }, phone: { a: 'center' } }, 'hero.x-00000001': { all: { u: 1 } } }); assert.deepEqual((await s.guest('GET', '/api/site')).json.site.fmt, r.json.site.fmt);
  for (const o of [{ f: 'Arial;}body{display:none' }, { c: 'red' }, { c: '#fff}' }, { sp: 9 }, { lh: '2' }, { a: 'middle' }, { bg: 'url(x)' }, { b: 1000 }]) assert.equal((await put({ fmt: { 'hero.intro': { all: o } } })).status, 400, JSON.stringify(o)); assert.equal((await put({ fmt: [] })).status, 400);
  const { fmt: _, ...old } = await get(); assert.ok((await s.admin('PUT', '/api/admin/site', old)).json.site.fmt['hero.intro']); assert.deepEqual(Object.keys((await put({ extras: [] })).json.site.fmt), ['hero.intro']);
  for (const at of [[1, 2, 3], [1, 2, 3, 4, 5, 'a'], [999, 0, 1920, 1080, 16, 0]]) assert.equal((await put({ place: { v: 2, pc: { 'hero.name': { at } } } })).status, 400); assert.deepEqual((await put({ place: { v: 2, pc: { 'hero.name': { at: [20.123, 30, 1920, 1080, 150, 0], z: 1 } } } })).json.site.place.pc['hero.name'].at, [20.12, 30, 1920, 1080, 150, 0]);
});
test('反复崩溃重启：一封信都不发', async (t) => {
  const dir = tmp(t), box = [], open = () => createApp({ dataDir: dir, dbUrl: dbUrl(dir), backupDir: dir + '-bk', adminPassword: PASS, withSeed: false, forceChange: false, mailOptions: { send: async (c, m) => { box.push(m); } } }); let a = open(); a.db.run("INSERT INTO config(k,data) VALUES('mail',?)", JSON.stringify({ ...MAIL, notify: 'admin@example.com' })); await a.close();
  for (let i = 0; i < 5; i++) { a = open(); await new Promise((r) => setTimeout(r, 80)); await a.close(); const d = openDb(path.join(dir, 'shop.db'), dbUrl(dir)); d.run("UPDATE meta SET v='1' WHERE k='alive'"); d.close(); } assert.equal(box.length, 0);
});
