/* 老库升级。版本号存在 PRAGMA user_version 里：0 = 展会功能之前的库（或空库），2 = 展会、账号，3 = 公告、多语言，4 = 场次负责人、临时账号、订单留痕 */
export const PRIVACY = '邮箱是选填的，只用来找回订单。不发广告，不给任何人，订单结束 30 天后自动从我们这里删除。\n\n订单只记你买了什么、取件码和时间，不需要名字和电话。\n\n为防止刷单，订单里会存一个网络来源标记，从它还原不出 IP 地址。\n\n想提前删除，用「反馈问题」把订单号告诉我们。';
export const VERSION = 4;

const has = (raw, t) => !!raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
const addColumn = (raw, t, col, def) => {
  if (!raw.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === col)) raw.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`);
};

export function migrate(raw, schema, file) {
  const from = raw.prepare('PRAGMA user_version').get().user_version;
  if (from > VERSION) throw new Error('数据库比程序新，请先更新程序');
  if (from < VERSION && has(raw, 'orders')) {
    raw.prepare('VACUUM INTO ?').run(`${file}.v${from || 1}-${Date.now()}.bak`); // 升级前留一份原样的
    raw.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
    try { if (from === 0) toV2(raw, schema); if (from < 3) toV3(raw); toV4(raw); raw.exec(`PRAGMA user_version=${VERSION}; COMMIT`); } catch (e) { raw.exec('ROLLBACK'); throw e; }
    raw.exec('PRAGMA foreign_keys=ON');
    raw.exec(schema);
    return;
  }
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
  if (p) { p.body = PRIVACY; raw.prepare("UPDATE config SET data=? WHERE k='site'").run(JSON.stringify(s)); }
}
