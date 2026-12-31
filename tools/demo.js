// 放入示例内容，方便看效果：node tools/demo.js   清掉：node tools/demo.js --remove
// 名字都带“示例”二字；只加自己的，不动已有的商品、展会、公告和订单。先停掉网站再运行。
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db/index.js';
import { dbUrl } from '../src/db/url.js';
import { createShelf } from '../src/domain/shelf.js';
import { createCatalog } from '../src/domain/catalog.js';
import { createEvents } from '../src/domain/events.js';
import { createOrders } from '../src/domain/orders.js';
import { createPosts } from '../src/domain/posts.js';
import { createSettings } from '../src/domain/settings.js';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const dir = path.resolve(root, process.argv.find((a) => a.startsWith('--data='))?.slice(7) || process.env.DATA_DIR || './data');
mkdirSync(path.join(dir, 'uploads'), { recursive: true });
const db = openDb(path.join(dir, 'shop.db'), dbUrl()), events = createEvents(db), catalog = createCatalog(db, events, createShelf(db)), posts = createPosts(db), settings = createSettings(db, posts), orders = createOrders(db, events, { rules: settings.getRules });
const DAY = 864e5, day = (n) => new Date(Date.now() + 288e5 + n * DAY).toISOString().slice(0, 10), isDemo = (s) => s.includes('示例');

/* ---------- 先清掉上次放的 ---------- */
let kept = 0;
db.tx(() => { for (const { id } of db.all("SELECT id FROM orders WHERE customer_label='示例'")) for (const q of ['DELETE FROM order_items WHERE order_id=?', 'DELETE FROM order_log WHERE order_id=?', 'DELETE FROM orders WHERE id=?']) db.run(q, id); });
for (const p of catalog.list({ admin: true })) if (isDemo(p.name)) catalog.setStatus(p.id, 'deleted');
for (const e of events.list()) if (isDemo(e.name)) try { events.remove(e.id); } catch { kept++; }
for (const p of posts.list()) if (isDemo(p.title)) posts.remove(p.id);
if (process.argv.includes('--remove')) {
  for (const { name } of db.all("SELECT name FROM media WHERE original LIKE '示例 _.%'")) if (!posts.uses('/uploads/' + name) && !db.get("SELECT 1 FROM products WHERE status<>'deleted' AND instr(images, ?)", name)) { db.run('DELETE FROM media WHERE name=?', name); for (const x of ['', '.thumb', '.xs', '.mid']) rmSync(path.join(dir, 'uploads', name + x), { force: true }); }
  db.close();
  console.log('示例已清掉' + (kept ? `；有 ${kept} 场示例展会还有别人下的、没取的订单，先在后台处理那些订单再运行一次` : ''));
  process.exit(0);
}

/* ---------- 图：现画的色块，不带任何插画 ---------- */
function png(n, a, b) { // n×n 的渐变，中间一圈光环
  const row = n * 3 + 1, raw = Buffer.alloc(row * n), mix = (k, i) => Math.round(a[i] + (b[i] - a[i]) * k), out = [Buffer.from('89504e470d0a1a0a', 'hex')], chunk = (t, d) => { const h = Buffer.alloc(8), c = Buffer.alloc(4), x = Buffer.concat([Buffer.from(t), d]); h.writeUInt32BE(d.length); h.write(t, 4); c.writeUInt32BE(crc32(x)); out.push(h, d, c); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const r = Math.hypot(x - n / 2, (y - n / 2) * 1.2) / n, on = Math.abs(r - .2) < .035 || Math.abs(r - .31) < .008, k = (x + y) / 2 / n; for (let i = 0; i < 3; i++) raw[y * row + 1 + x * 3 + i] = on ? 255 : mix(k, i); }
  const h = Buffer.alloc(13); h.writeUInt32BE(n); h.writeUInt32BE(n, 4); h.set([8, 2, 0, 0, 0], 8); chunk('IHDR', h); chunk('IDAT', deflateSync(raw, { level: 9 })); chunk('IEND', Buffer.alloc(0)); return Buffer.concat(out);
}
const INK = { a: [[255, 179, 210], [164, 216, 255]], b: [[205, 188, 247], [255, 207, 92]], c: [[164, 216, 255], [205, 188, 247]], d: [[39, 51, 111], [255, 156, 195]], e: [[255, 224, 138], [255, 156, 195]], f: [[124, 199, 255], [255, 255, 255]], g: [[255, 156, 195], [39, 51, 111]] };
const pic = (k) => {
  const buf = png(600, ...INK[k]), name = createHash('sha256').update(buf).digest('hex').slice(0, 32) + '.png', to = (x) => path.join(dir, 'uploads', name + x);
  writeFileSync(to(''), buf); writeFileSync(to('.thumb'), png(300, ...INK[k])); writeFileSync(to('.xs'), png(150, ...INK[k]));
  db.run('INSERT INTO media(name,original,size,created_at) VALUES(?,?,?,?) ON CONFLICT(name) DO NOTHING', name, `示例 ${k}.png`, buf.length, Date.now());
  return '/uploads/' + name;
};
const I = Object.fromEntries([...'abcdefg'].map((k) => [k, pic(k)]));

/* ---------- 展会、商品 ---------- */
const show = (name, city, place, booth, a, b, on = true) => events.save(null, { name, city, place, booth, hours: '10:00–16:30', note: '', startsOn: day(a), endsOn: day(b), status: on ? 'on' : 'off', accepting: true });
const sh = show('CP 示例场', '上海', '国家会展中心 3 号馆', 'A12', 18, 19), gz = show('萤火虫 示例场', '广州', '保利世贸 2 馆', 'D07', 32, 34), past = show('秋季 示例场', '杭州', '白马湖会展中心', 'C03', 0, 0);
const T = 'https://www.taobao.com/', P = 'https://mobile.yangkeduo.com/', B = 'https://booth.pm/zh-cn', A = 'https://www.amazon.co.jp/';
const goods = [
  ['色纸（示例）', '纸制品', 'ab', [['单张', 1500, 40], ['签绘', 6800, 3]], {}, 1], ['插画本《午睡》（示例）', '纸制品', 'dc', [['单本', 5800, 30], ['特典版', 6800, 15]], { taobao: T, booth: B }, 1],
  ['亚克力立牌（示例）', '周边', 'be', [['A 款', 3800, 12], ['B 款', 3800, 12], ['一套', 7000, 6]], { taobao: T, pdd: P }, 1], ['马口铁徽章（示例）', '周边', 'g', [['58mm', 1200, null], ['75mm', 1500, null]], {}, 1],
  ['镭射票（示例）', '纸制品', 'f', [['单张', 800, null], ['一套 5 张', 3500, 20]], {}, 1], ['无料明信片（示例）', '无料', 'c', [['随机', 0, 100]], {}, 1],
  ['鼠标垫（示例）', '周边', 'a', [['标准', 5900, null], ['加大', 8900, null]], { taobao: T, pdd: P, booth: B, amazon: A }, 0], ['抱枕套（示例）', '布艺', 'e', [['单面', 12800, null], ['双面', 16800, null]], {}, 0],
];
const made = goods.map(([name, category, ks, skus, links, there], i) => catalog.save(null, { name, category, description: '示例商品，用来看排版。链接指向各平台首页。', images: [...ks].map((k) => I[k]), status: 'on', sort: goods.length - i, links, online: !there || Object.keys(links).length > 0, limit: 0, events: there ? [sh.id, gz.id, past.id] : [],
  skus: skus.map(([specName, price, n]) => ({ specName, price, stock: there ? { [sh.id]: n, [gz.id]: n, [past.id]: null } : {} })) }));

/* ---------- 订单：待取、已取、取消、归档都有几笔 ---------- */
const order = (e, pick, ago, then) => {
  const items = pick.map(([g, k, qty]) => ({ skuId: made[g].skus[k].id, qty, price: made[g].skus[k].price })), { order: o } = orders.create({ eventId: e.id, items, idempotencyKey: randomUUID(), customerLabel: '示例', email: '' }), at = Date.now() - ago * 36e5;
  if (then === 'pick') orders.pickup(o.id, 1, null, 0, '示例'); if (then === 'cancel') orders.cancelByAdmin(o.id, '没货了', '示例');
  db.run('UPDATE orders SET created_at=?, updated_at=?, picked_up_at=CASE WHEN picked_up_at IS NULL THEN NULL ELSE ? END, cancelled_at=CASE WHEN cancelled_at IS NULL THEN NULL ELSE ? END WHERE id=?', at, at + 18e5, at + 18e5, at + 18e5, o.id); db.run('UPDATE order_log SET at=?+(id-(SELECT MIN(id) FROM order_log WHERE order_id=?))*1800000 WHERE order_id=?', at, o.id, o.id);
  return o.id;
};
orders.archive([order(past, [[0, 0, 3]], 83, 'cancel'), order(past, [[4, 1, 1]], 82, 'pick'), order(past, [[2, 0, 1]], 81, 'pick'), order(past, [[1, 0, 1], [3, 0, 2]], 80, 'pick')], true); // 从早到晚建，编号和时间才对得上
order(sh, [[0, 1, 1]], 50, 'cancel'); order(sh, [[3, 1, 2]], 30, 'pick'); order(gz, [[1, 0, 2], [0, 0, 1]], 26); order(gz, [[2, 0, 1]], 9); order(sh, [[2, 2, 1], [4, 0, 3], [5, 0, 1]], 6); order(sh, [[1, 1, 1]], 3); order(sh, [[0, 0, 2], [3, 0, 1]], 1);
db.run("UPDATE events SET starts_on=?, ends_on=? WHERE id=?", day(-6), day(-5), past.id);

/* ---------- 公告 ---------- */
const t = (text, ...m) => ({ type: 'text', text, ...(m.length && { marks: m.map((x) => (typeof x === 'string' ? { type: x } : x)) }) }), p = (...c) => ({ type: 'paragraph', content: c.map((x) => (typeof x === 'string' ? t(x) : x)) }), h = (s) => ({ type: 'heading', attrs: { level: 2 }, content: [t(s)] }), ul = (...l) => ({ type: 'bulletList', content: l.map((x) => ({ type: 'listItem', content: [p(x)] })) });
const table = (...rows) => ({ type: 'table', content: rows.map((r, i) => ({ type: 'tableRow', content: r.map((c) => ({ type: i ? 'tableCell' : 'tableHeader', content: [p(c)] })) })) }), post = (title, tag, ago, body, x = {}) => posts.save(null, { title, tag, date: day(-ago), cover: '', url: '', pin: false, status: 'on', body: { type: 'doc', content: body }, ...x });
post('CP 示例场 参展公告', '参展', 0, [p('我们会参加 ', t('CP 示例场', 'bold'), '，欢迎来摊位玩。'), h('时间和地点'), ul(`日期：${day(18)} 到 ${day(19)}`, '时间：10:00–16:30', '摊位：A12'), { type: 'place', attrs: { name: '国家会展中心（上海）', address: '崧泽大道 333 号', city: '上海' } }, h('带什么来'), table(['制品', '价格', '备注'], ['插画本《午睡》', '¥58', '特典版 ¥68，限 15 本'], ['亚克力立牌', '¥38', '一套两款 ¥70'], ['色纸', '¥15', '签绘只有 3 张']), { type: 'image', attrs: { src: I.d, alt: '插画本封面' } }, h('怎么取货'), p('先在网站下单，到摊位报', t('四位取件码', 'bold', { type: 'tint', attrs: { color: 'rose' } }), '，付款取货。')], { pin: true });
post('新刊示例：插画本《午睡》', '发售', 3, [p('全彩 40 页，A4。现场取货和网购同时开放。'), { type: 'image', attrs: { src: I.c, alt: '' } }]);
post('示例：网站维护通知', '维护', 9, [p('网站会在下面的时间维护，期间打不开属于正常。'), table(['开始', '结束'], ['周三 02:00', '周三 04:00']), ul('维护时不能下单和修改订单', '已经下好的订单不受影响，照常取货')]);
post('示例：新年期间发货时间调整', '通知', 20, [p('1 月 1 日到 3 日暂停发货。')]);
db.close();
console.log(`示例已放入：3 场展会、${goods.length} 件商品、11 笔订单、4 条公告。看完运行 node tools/demo.js --remove 清掉。`);
