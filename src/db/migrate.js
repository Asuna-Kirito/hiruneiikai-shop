/* 老库升级。版本号存在 PRAGMA user_version 里：0 = 展会功能之前的库（或空库），2 = 现在 */
export const VERSION = 2;

const has = (raw, t) => !!raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
const addColumn = (raw, t, col, def) => {
  if (!raw.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === col)) raw.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`);
};

export function migrate(raw, schema, file) {
  const from = raw.prepare('PRAGMA user_version').get().user_version;
  if (from > VERSION) throw new Error('数据库比程序新，请先更新程序');
  if (from === 0 && has(raw, 'orders')) {
    raw.prepare('VACUUM INTO ?').run(`${file}.v1-${Date.now()}.bak`); // 升级前留一份原样的
    raw.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
    try { toV2(raw, schema); raw.exec(`PRAGMA user_version=${VERSION}; COMMIT`); } catch (e) { raw.exec('ROLLBACK'); throw e; }
    raw.exec('PRAGMA foreign_keys=ON');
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
