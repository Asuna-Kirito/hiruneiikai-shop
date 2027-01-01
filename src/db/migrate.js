/* 老库升级。版本号存在 PRAGMA user_version 里：0 = 展会功能之前的库（或空库），2 = 展会、账号，3 = 公告、多语言，4 = 场次负责人、临时账号、订单留痕，5 = 归档、独立的公告、网购开关、手动售罄，6 = 图片文件夹、规格配图、定时上架、给反馈回信，8 = 公告跟展会连上、进度标签、更新记录、每天的摊位，9 = 账号分组，10 = 现场开单、收款方式。
   只加列、加表，从不改掉已经填好的内容：每一步都要先看是从哪个版本升上来的 */
import { randomBytes } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fromText } from '../domain/doc.js';

/** 以前自带的隐私说明。没改过的会换成 domain/privacy.js 里的正式版 */
export const PRIVACY_V1 = '邮箱是选填的，只用来找回订单。不发广告，不给任何人，订单结束 30 天后自动从我们这里删除。\n\n订单只记你买了什么、取件码和时间，不需要名字和电话。\n\n为防止刷单，订单里会存一个网络来源标记，从它还原不出 IP 地址。\n\n想提前删除，用「反馈问题」把订单号告诉我们。';
export const VERSION = 10;

const has = (raw, t) => !!raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
const addColumn = (raw, t, col, def) => {
  if (!raw.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === col)) raw.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`);
};

export function migrate(raw, schema, file) {
  const from = raw.prepare('PRAGMA user_version').get().user_version;
  if (from > VERSION) throw new Error('数据库比程序新，请先更新程序');
  if (from < VERSION && has(raw, 'orders')) {
    raw.prepare('VACUUM INTO ?').run(`${file}.v${from || 1}-${Date.now()}.bak`); // 升级前留一份原样的
    tidyBaks(file);
    raw.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
    try { if (from === 0) toV2(raw, schema); if (from < 3) toV3(raw); if (from < 4) toV4(raw); columns(raw); raw.exec(schema); if (from < 5) { newsToPosts(raw); askBirthday(raw); } raw.exec(`PRAGMA user_version=${VERSION}; COMMIT`); } catch (e) { raw.exec('ROLLBACK'); throw e; }
    raw.exec('PRAGMA foreign_keys=ON');
    return;
  }
  if (has(raw, 'orders')) columns(raw); // 版本号没变，也可能多了列：旧版见到更高的版本号会拒绝启动，所以只加列时不升它
  raw.exec(schema);
  raw.exec(`PRAGMA user_version=${VERSION}`);
}

/** 原来只有一个取货点：把所有商品、库存、订单归到一场叫“现场取货”的展会下 */
function toV2(raw, schema) {
  for (const [t, c, d] of [
    ['products', 'category', "TEXT NOT NULL DEFAULT ''"], ['products', 'buy_limit', 'INTEGER NOT NULL DEFAULT 0'], ['products', 'listed', 'INTEGER NOT NULL DEFAULT 1'],
    ['products', 'links', "TEXT NOT NULL DEFAULT '{}'"],
    ['orders', 'ip_tag', "TEXT NOT NULL DEFAULT ''"], ['orders', 'pending_since', 'INTEGER NOT NULL DEFAULT 0'], ['orders', 'cancel_by', "TEXT NOT NULL DEFAULT ''"],
    ['orders', 'event_id', 'INTEGER NOT NULL DEFAULT 0'], ['orders', 'email', "TEXT NOT NULL DEFAULT ''"],
    ['order_items', 'held', 'INTEGER NOT NULL DEFAULT 1'],
  ]) addColumn(raw, t, c, d);
  if (has(raw, 'audit')) addColumn(raw, 'audit', 'who', "TEXT NOT NULL DEFAULT ''");
  columns(raw); // 下面建索引要用到
  for (const i of ['ux_orders_active_code', 'ix_orders_status', 'ix_orders_created', 'ix_items_order', 'ix_orders_time', 'ix_orders_picked']) raw.exec(`DROP INDEX IF EXISTS ${i}`);
  raw.exec('DROP TABLE IF EXISTS sessions');
  raw.exec(schema);

  const now = Date.now();
  const id = Number(raw.prepare("INSERT INTO events(name,created_at,updated_at) VALUES('现场取货',?,?)").run(now, now).lastInsertRowid);
  raw.prepare("INSERT INTO event_skus(event_id,sku_id,stock) SELECT ?, s.id, s.stock FROM skus s JOIN products p ON p.id=s.product_id WHERE s.deleted=0 AND p.status<>'deleted'").run(id);
  raw.prepare('UPDATE orders SET event_id=?').run(id);
  raw.exec('ALTER TABLE skus DROP COLUMN stock');

  const put = raw.prepare('INSERT OR REPLACE INTO config(k,data) VALUES(?,?)');
  if (has(raw, 'site_config')) {
    const row = raw.prepare('SELECT data FROM site_config WHERE id=1').get();
    if (row) put.run('site', JSON.stringify(siteV2(JSON.parse(row.data))));
  }
  if (has(raw, 'rules_config')) { const row = raw.prepare('SELECT data FROM rules_config WHERE id=1').get(); if (row) put.run('rules', row.data); }
  if (has(raw, 'promo_config')) {
    const p = raw.prepare('SELECT * FROM promo_config WHERE id=1').get();
    if (p) put.run('follow', JSON.stringify({ taobao: { url: '', qr: p.taobao_qr }, pdd: { url: '', qr: p.pdd_qr }, qq: { no: p.qq_group_no, url: '', qr: p.qq_qr, question: '', answers: [] } }));
  }
  for (const t of ['site_config', 'rules_config', 'promo_config']) raw.exec(`DROP TABLE IF EXISTS ${t}`);
}

function siteV2({ heroImage, blocks = [], ...s }) {
  const slides = [...(s.slides || []), ...(heroImage ? [{ image: heroImage }] : [])].slice(0, 8);
  const goods = { id: 'goods', type: 'goods', on: true, ...blocks.find((b) => b.type === 'goods') };
  if (!goods.title || goods.title === '制品') goods.title = '商店';
  const rest = blocks.filter((b) => b.type !== 'goods').map((b) => (b.type === 'events' ? { id: b.id, type: b.type, on: b.on, title: b.title } : b));
  return { ...s, slides, blocks: [goods, { id: 'follow', type: 'follow', on: true, title: '关注' }, ...rest] };
}

/** 日程并进公告；公告放到商店前面 */
function toV3(raw) {
  addColumn(raw, 'orders', 'note', "TEXT NOT NULL DEFAULT ''");
  addColumn(raw, 'orders', 'lang', "TEXT NOT NULL DEFAULT 'zh-CN'");
  const row = raw.prepare("SELECT data FROM config WHERE k='site'").get();
  if (!row) return;
  const { copyright, ...s } = JSON.parse(row.data), old = s.blocks.find((b) => b.type === 'news'); // 版权声明换成新的默认文字
  const news = { id: old?.id || 'news', type: 'news', on: true, title: '公告', items: (old?.items || []).map((n) => ({ ...n, date: /^20\d\d-\d\d-\d\d$/.test(n.date) ? n.date : '', body: '', image: '', pin: false })) };
  raw.prepare("UPDATE config SET data=? WHERE k='site'").run(JSON.stringify({ ...s, blocks: [news, ...s.blocks.filter((b) => !['news', 'events', 'follow'].includes(b.type)), ...s.blocks.filter((b) => b.type === 'follow')] })); // 关注放最后，页脚跟着它
}

const OLD_PRIVACY = '下单只收集你填的称呼和邮箱，用来找回订单、核对取货，不会给别人。';
function toV4(raw) {
  if (has(raw, 'users')) { addColumn(raw, 'users', 'lead', 'INTEGER NOT NULL DEFAULT 0'); addColumn(raw, 'users', 'expires_at', 'INTEGER NOT NULL DEFAULT 0'); }
  const row = raw.prepare("SELECT data FROM config WHERE k='site'").get(), s = row && JSON.parse(row.data), p = s?.pages?.find((x) => x.body?.startsWith(OLD_PRIVACY)); // 没改过的隐私说明换成新的
  if (p) { p.body = PRIVACY_V1; raw.prepare("UPDATE config SET data=? WHERE k='site'").run(JSON.stringify(s)); }
}

/** 后来加的列。老库没有就补上，已经有的不动 */
function columns(raw) {
  for (const [t, c, d] of [
    ['products', 'on_at', 'INTEGER NOT NULL DEFAULT 0'], ['products', 'off_at', 'INTEGER NOT NULL DEFAULT 0'], ['skus', 'image', "TEXT NOT NULL DEFAULT ''"], ['media', 'folder', 'INTEGER NOT NULL DEFAULT 0'],
    ['outbox', 'sender', "TEXT NOT NULL DEFAULT ''"], ['outbox', 'reply_to', "TEXT NOT NULL DEFAULT ''"], ['outbox', 'ref', 'INTEGER NOT NULL DEFAULT 0'], ['outbox', 'pri', 'INTEGER NOT NULL DEFAULT 2'],
    ['events', 'days', "TEXT NOT NULL DEFAULT ''"], ['posts', 'event_id', 'INTEGER NOT NULL DEFAULT 0'], ['posts', 'state', "TEXT NOT NULL DEFAULT ''"], ['posts', 'log', "TEXT NOT NULL DEFAULT ''"], ['posts', 'bumped', 'INTEGER NOT NULL DEFAULT 0'], ['posts', 'flash', 'INTEGER NOT NULL DEFAULT 0'],
  ]) if (has(raw, t)) addColumn(raw, t, c, d);
  addColumn(raw, 'orders', 'archived_at', 'INTEGER NOT NULL DEFAULT 0'); for (const c of ['via', 'pay']) addColumn(raw, 'orders', c, "TEXT NOT NULL DEFAULT ''");
  if (has(raw, 'products')) { // 已经填了网购链接的，就是网上在卖的
    const fresh = !raw.prepare('PRAGMA table_info(products)').all().some((c) => c.name === 'online');
    addColumn(raw, 'products', 'online', 'INTEGER NOT NULL DEFAULT 0');
    if (fresh && raw.prepare('PRAGMA table_info(products)').all().some((c) => c.name === 'links')) raw.exec("UPDATE products SET online=1 WHERE links NOT IN ('', '{}')");
  }
  if (has(raw, 'event_skus')) { addColumn(raw, 'event_skus', 'out_at', 'INTEGER NOT NULL DEFAULT 0'); addColumn(raw, 'event_skus', 'was', 'INTEGER'); }
  if (has(raw, 'users')) for (const c of ['must_change', 'nudge']) addColumn(raw, 'users', c, 'INTEGER NOT NULL DEFAULT 0');
  if (has(raw, 'users')) addColumn(raw, 'users', 'team', "TEXT NOT NULL DEFAULT ''");
  if (has(raw, 'audit')) addColumn(raw, 'audit', 'times', 'INTEGER NOT NULL DEFAULT 1');
}
/** 公告从主页配置里搬到自己的表。编号不变，以前分享出去的链接照样能开 */
function newsToPosts(raw) {
  const row = raw.prepare("SELECT data FROM config WHERE k='site'").get(), s = row && JSON.parse(row.data), b = s?.blocks?.find((x) => x.type === 'news');
  if (!b?.items) return;
  const put = raw.prepare('INSERT OR IGNORE INTO posts(id,title,tag,date,cover,url,body,pin,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)'), now = Date.now();
  b.items.forEach((n, i) => put.run(/^[a-z0-9]{8}$/.test(n.id) ? n.id : randomBytes(4).toString('hex'), n.text || '未命名', n.tag || '', n.date || '', n.image || '', n.url || '', n.body ? JSON.stringify(fromText(n.body)) : '', n.pin ? 1 : 0, 'on', now - i, now - i));
  delete b.items;
  raw.prepare("UPDATE config SET data=? WHERE k='site'").run(JSON.stringify(s));
}
/** QQ 群的问题统一成生日：月、日两个框 */
function askBirthday(raw) {
  const row = raw.prepare("SELECT data FROM config WHERE k='follow'").get(), f = row && JSON.parse(row.data);
  if (!f?.qq) return;
  Object.assign(f.qq, { kind: 'date', question: '星野的生日是几月几号？', answers: ['1-2'] });
  raw.prepare("UPDATE config SET data=? WHERE k='follow'").run(JSON.stringify(f));
}
/** 升级前的备份只留最近三份，免得越攒越多 */
function tidyBaks(file) {
  const dir = path.dirname(file), own = path.basename(file) + '.v', when = (f) => Number(/-(\d+)\.bak$/.exec(f)?.[1] || 0);
  for (const f of readdirSync(dir).filter((x) => x.startsWith(own) && x.endsWith('.bak')).sort((a, b) => when(b) - when(a)).slice(3)) rmSync(path.join(dir, f), { force: true });
}
