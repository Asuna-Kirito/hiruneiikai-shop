// 放入示例内容，方便看排版：node tools/demo.js   清掉：node tools/demo.js --remove
// 名字都带“示例”二字；只加自己的，不动已有的商品、展会和订单。先停掉网站再运行。
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db/index.js';
import { createCatalog } from '../src/domain/catalog.js';
import { createEvents } from '../src/domain/events.js';
import { createSettings } from '../src/domain/settings.js';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const dir = path.resolve(root, process.argv.find((a) => a.startsWith('--data='))?.slice(7) || process.env.DATA_DIR || './data');
mkdirSync(dir, { recursive: true });
const db = openDb(path.join(dir, 'shop.db')), events = createEvents(db), catalog = createCatalog(db, events), settings = createSettings(db);
const day = (n) => new Date(Date.now() + 288e5 + n * 864e5).toISOString().slice(0, 10), isDemo = (s) => s.includes('示例');

const site = settings.getSite(), news = site.blocks.find((b) => b.type === 'news');
let kept = 0;
for (const p of catalog.list({ admin: true })) if (isDemo(p.name)) catalog.setStatus(p.id, 'deleted');
for (const e of events.list()) if (isDemo(e.name)) try { events.remove(e.id); } catch { kept++; }
if (news) news.items = news.items.filter((n) => !isDemo(n.text));
if (process.argv.includes('--remove')) {
  settings.saveSite(site); db.close();
  console.log('示例已清掉' + (kept ? `；有 ${kept} 场示例展会还有没取的订单，先在后台取消那些订单再运行一次` : ''));
  process.exit(0);
}

const old = events.list().filter((e) => !e.ended), sh = events.save(null, { name: 'CP 示例场', city: '上海', place: '国家会展中心 3 号馆', booth: 'A12', hours: '10:00–16:30', note: '10 点前走东门', startsOn: day(18), endsOn: day(19), status: 'on', accepting: true });
const gz = events.save(null, { name: '萤火虫 示例场', city: '广州', place: '保利世贸 2 馆', booth: 'D07', hours: '9:30–17:00', note: '', startsOn: day(18), endsOn: day(20), status: 'on', accepting: true });
for (const p of catalog.list({ admin: true })) for (const s of p.skus) if (old.some((e) => p.at[e.id])) { events.putStock(sh.id, s.id, 30); if (p.id % 2) events.putStock(gz.id, s.id, 20); }
const T = 'https://www.taobao.com/', P = 'https://mobile.yangkeduo.com/', B = 'https://booth.pm/zh-cn', A = 'https://www.amazon.co.jp/';
const goods = [
  ['抱枕套（示例）', '布艺', [['单面', 12800], ['双面', 16800]], { taobao: T, pdd: P }], ['鼠标垫（示例）', '周边', [['标准', 5900], ['加大', 8900]], { taobao: T }], ['挂画（示例）', '纸制品', [['A3', 4500]], { taobao: T, booth: B }],
  ['透卡套组（示例）', '周边', [['6 张', 2500]], { pdd: P }], ['帆布袋（示例）', '布艺', [['米白', 4900], ['浅蓝', 4900]], { taobao: T, pdd: P, booth: B, amazon: A }], ['画集电子版（示例）', '电子', [['PDF', 3000]], { booth: B }],
];
goods.forEach(([name, category, skus, links], i) => catalog.save(null, { name, category, description: '示例商品，链接指向店铺首页。', images: [], status: 'on', sort: -i, links, events: [], skus: skus.map(([specName, price]) => ({ specName, price })) }));
if (news) news.items = [
  { date: day(0), tag: '发售', text: '春季新刊示例：插画本《午睡》开放预订', body: '全彩 40 页，A4。\n现场取货和网购同时开放。', image: '', url: '', pin: true },
  { date: day(-3), tag: '更新', text: '网站上线示例：现在可以先下单再到摊位取货', body: '选好展会，加购，填邮箱，就会得到四位取件码。', image: '', url: '', pin: false },
  { date: day(-9), tag: '发售', text: '亚克力立牌示例：A 款、B 款补货', body: '', image: '', url: '', pin: false },
  { date: day(-20), tag: '公告', text: '示例：新年期间发货时间调整', body: '1 月 1 日到 3 日暂停发货。', image: '', url: '', pin: false }, ...news.items];
settings.saveSite(site);
db.close();
console.log('示例已放入：2 场展会、6 件网购商品、4 条公告。看完运行 node tools/demo.js --remove 清掉。');
