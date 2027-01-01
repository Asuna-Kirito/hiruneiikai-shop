import { bad, HttpError } from '../lib/http.js';
import { image, isId, isImage, link, text, today } from '../lib/validate.js';

export function createCatalog(db, events, shelf, deals = null) {
  const skusOf = (pid) => db.all('SELECT id, spec_name AS specName, price, image FROM skus WHERE product_id=? AND deleted=0 ORDER BY position, id', pid);
  /** { 展会ID: { 规格ID: 库存 } }，库存 null 为不限 */
  function placesOf(rows) {
    const at = {};
    for (const r of rows) (at[r.event_id] ??= {})[r.sku_id] = r.stock;
    return at;
  }
  const OPEN = "e.status='on' AND (e.ends_on='' OR e.ends_on>=?)";
  const view = (p, skus, at) => ({
    id: p.id, name: p.name, description: p.description, category: p.category, images: JSON.parse(p.images), links: JSON.parse(p.links), online: !!p.online,
    status: p.status, sort: p.sort, limit: p.buy_limit, onAt: p.on_at, offAt: p.off_at, createdAt: p.created_at, updatedAt: p.updated_at, skus, at,
  });

  /** 顾客只要知道哪天下架，不用几点几分 */
  const till = (p) => { if (p.offAt > Date.now()) p.till = today(p.offAt); delete p.offAt; };
  /** 给顾客看的：正在打折、现场有卖的，价格换成折后的，原价放在 was；只在网店卖的不动 */
  function onSale(p) { if (!deals || !Object.keys(p.at).length) return p; let top = null; const offs = []; for (const k of p.skus) { const now = deals.price(p.id, k.price, k.id), x = deals.saleOf(p.id, k.id); if (k.price) offs.push(x?.off || 0); if (now < k.price) { k.was = k.price; k.price = now; if (!top || x.off > top.off) top = x; } } if (top) p.sale = { off: top.off, ...(top.text && { text: top.text }), ...(offs.some((n) => n !== top.off) && { part: true }) }; return p; } // 各款折扣不一样的，标上写最大的；part：不是每款都便宜这么多
  /** 一次取回再在内存里归组，不逐个商品查 */
  function list({ admin = false } = {}) {
    const products = db.all(`SELECT * FROM products WHERE ${admin ? "status<>'deleted'" : "status='on'"} ORDER BY sort DESC, id DESC`);
    const skus = Map.groupBy(db.all('SELECT id, product_id, spec_name AS specName, price, image FROM skus WHERE deleted=0 ORDER BY position, id'), (s) => s.product_id);
    const places = Map.groupBy(db.all(`SELECT x.event_id, x.sku_id, x.stock, s.product_id FROM event_skus x JOIN skus s ON s.id=x.sku_id AND s.deleted=0 JOIN events e ON e.id=x.event_id WHERE ${admin ? "e.status<>'deleted' AND ?<>''" : OPEN}`, today()), (r) => r.product_id);
    const out = products.map((p) => view(p, (skus.get(p.id) || []).map(({ product_id, image, ...s }) => (image || admin ? { ...s, image } : s)), placesOf(places.get(p.id) || [])));
    if (!admin) {
      const tags = shelf.tags(out);
      for (const p of out) { const { hot, fresh } = tags.get(p.id); if (hot) p.hot = true; if (fresh) p.fresh = true; if (tags.get(p.id).label) p.label = tags.get(p.id).label; onSale(p); if (!p.online) p.links = {}; delete p.status; delete p.sort; delete p.updatedAt; delete p.onAt; till(p); }
    }
    return out;
  }
  function get(id, isPublic = false) {
    const p = isId(id) && db.get("SELECT * FROM products WHERE id=? AND status<>'deleted'", id);
    if (!p || (isPublic && !p.listed)) throw new HttpError(404, 'PRODUCT_NOT_FOUND', '商品不存在或已被删除'); // 从没上架过的草稿对访客当作不存在
    const rows = db.all(`SELECT x.event_id, x.sku_id, x.stock FROM event_skus x JOIN skus s ON s.id=x.sku_id AND s.deleted=0 JOIN events e ON e.id=x.event_id WHERE s.product_id=? AND ${isPublic ? OPEN : "e.status<>'deleted' AND ?<>''"}`, id, today());
    const out = view(p, skusOf(id), placesOf(rows));
    if (isPublic && !out.online) out.links = {};
    return isPublic ? onSale(out) : out;
  }

  function parse(b) {
    if (!Array.isArray(b.images) || b.images.length > 1000 || !b.images.every(isImage)) throw bad('图片需通过后台上传'); // 不限张数；一千只是防止程序出错时塞进来一大堆
    if (!['on', 'off'].includes(b.status)) throw bad('上下架状态不正确');
    const sort = b.sort ?? 0;
    if (!Number.isSafeInteger(sort) || Math.abs(sort) > 1e6) throw bad('排序值应为整数');
    const onAt = b.status === 'on' ? 0 : b.onAt ?? 0;
    if (!Number.isSafeInteger(onAt) || onAt < 0) throw bad('上架时间不正确');
    if (onAt && onAt <= Date.now()) throw bad('上架时间已经过了，选晚一点的');
    if (onAt > Date.now() + 730 * 864e5) throw bad('上架时间最远定到两年后');
    let offAt = b.offAt; // 没传 = 不动它
    if (offAt !== undefined) { if (!Number.isSafeInteger(offAt) || offAt < 0) throw bad('下架时间不正确'); if (offAt && offAt <= Date.now()) { if (b.status === 'on' || onAt) throw bad('下架时间已经过了，选晚一点的'); offAt = 0; } if (offAt && offAt <= onAt) throw bad('下架时间要晚于上架时间'); if (offAt > Date.now() + 1100 * 864e5) throw bad('下架时间最远定到三年后'); }
    const limit = b.limit ?? 0;
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 99) throw bad('限购数量应为 0 到 99');
    if (!Array.isArray(b.skus) || !b.skus.length || b.skus.length > 30) throw bad('规格需要 1 到 30 个');
    const names = new Set();
    const skus = b.skus.map((s) => {
      if (!s || typeof s !== 'object') throw bad('规格格式不正确');
      const specName = text(s.specName, '规格名', 60, { required: true });
      if (names.has(specName)) throw bad(`规格名重复：${specName}`);
      names.add(specName);
      if (!Number.isSafeInteger(s.price) || s.price < 0 || s.price > 1e8) throw bad(`“${specName}”的价格不正确`);
      if (s.id !== undefined && !isId(s.id)) throw bad('规格 ID 不正确');
      const stock = s.stock ?? {};
      if (typeof stock !== 'object' || Array.isArray(stock)) throw bad(`“${specName}”的库存不正确`);
      for (const n of Object.values(stock)) if (n !== null && !(Number.isSafeInteger(n) && n >= 0 && n <= 1e6)) throw bad(`“${specName}”的库存不正确`);
      return { id: s.id, specName, price: s.price, image: s.image === undefined ? null : image(s.image, `“${specName}”的图`), stock }; // 没传图就是不动它
    });
    const evs = b.events ?? null; // null = 不改动在哪几场卖
    if (evs !== null && (!Array.isArray(evs) || evs.length > 500 || !evs.every(isId))) throw bad('展会不正确');
    const l = b.links ?? {};
    const links = { taobao: link(l.taobao, '淘宝链接', 'taobao'), pdd: link(l.pdd, '拼多多链接', 'pdd'), booth: link(l.booth, 'BOOTH 链接', 'booth'), amazon: link(l.amazon, '亚马逊链接', 'amazon'), other: link(l.other, '其他链接'), otherName: text(l.otherName, '其他链接的名字', 12) };
    if (links.other && !links.otherName) links.otherName = '其他';
    if (!links.other) links.otherName = '';
    return {
      name: text(b.name, '商品名称', 80, { required: true }), description: text(b.description, '商品描述', 3000), category: text(b.category, '分类', 12),
      images: JSON.stringify(b.images), links: JSON.stringify(Object.fromEntries(Object.entries(links).filter(([, v]) => v))), online: b.online === undefined ? (Object.values(links).some(Boolean) ? 1 : 0) : b.online === true ? 1 : 0, status: b.status, sort, limit, onAt, offAt, skus, events: evs && [...new Set(evs)],
    };
  }

  const onLater = (p, off) => p.onAt > 0 && off > 0 && off <= p.onAt;
  function save(id, body) {
    const p = parse(body);
    const now = Date.now();
    return db.tx(() => {
      const v = [p.name, p.description, p.category, p.images, p.links, p.status, p.sort, p.limit, p.online, p.onAt, now];
      if (id) {
        const was = get(id); if (p.offAt === undefined && onLater(p, was.offAt)) throw bad('下架时间要晚于上架时间'); if (p.offAt !== undefined) db.run('UPDATE products SET off_at=? WHERE id=?', p.offAt, id); else if (p.status === 'on' && was.offAt && was.offAt <= now) db.run('UPDATE products SET off_at=0 WHERE id=?', id); // 重新上架，过期的下架时间清掉
        db.run('UPDATE products SET name=?,description=?,category=?,images=?,links=?,status=?,sort=?,buy_limit=?,online=?,on_at=?,updated_at=? WHERE id=?', ...v, id);
      } else id = Number(db.run('INSERT INTO products(name,description,category,images,links,status,sort,buy_limit,online,on_at,updated_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ...v, now).lastInsertRowid);
      if (p.offAt) db.run('UPDATE products SET off_at=? WHERE id=?', p.offAt, id);
      if (p.status === 'on') firstOn(id);
      const existing = new Set(skusOf(id).map((s) => s.id)), keep = new Set();
      const before = db.all('SELECT DISTINCT x.event_id AS id FROM event_skus x JOIN skus s ON s.id=x.sku_id WHERE s.product_id=? AND s.deleted=0', id).map((r) => r.id);
      const at = p.events ?? before;
      for (const e of at) if (!before.includes(e)) events.get(e); // 不能挂到不存在的展会上
      p.skus.forEach((s, i) => {
        if (s.id) {
          if (!existing.has(s.id) || keep.has(s.id)) throw bad('规格已被修改，请刷新后重试');
          db.run('UPDATE skus SET spec_name=?,price=?,position=?,image=COALESCE(?,image) WHERE id=?', s.specName, s.price, i, s.image, s.id);
        } else s.id = Number(db.run('INSERT INTO skus(product_id,spec_name,price,position,image) VALUES(?,?,?,?,?)', id, s.specName, s.price, i, s.image || '').lastInsertRowid);
        keep.add(s.id);
        for (const e of at) events.putStock(e, s.id, Object.hasOwn(s.stock, e) ? s.stock[e] : undefined);
        for (const e of before) if (!at.includes(e)) db.run('DELETE FROM event_skus WHERE event_id=? AND sku_id=?', e, s.id);
      });
      for (const sid of existing) if (!keep.has(sid)) { db.run('UPDATE skus SET deleted=1 WHERE id=?', sid); db.run('DELETE FROM event_skus WHERE sku_id=?', sid); }
      return get(id);
    });
  }

  /** 头一回上架，记下是哪天：NEW 从这天算 */
  const firstOn = (id) => { if (Number(db.run('UPDATE products SET listed=1 WHERE id=? AND listed=0', id).changes)) shelf.listed(id); };
  function setStatus(id, status) {
    if (!['on', 'off', 'deleted'].includes(status)) throw bad('状态不正确');
    get(id);
    const now = Date.now(); db.run(`UPDATE products SET status=?, on_at=0${status === 'on' ? ', off_at=CASE WHEN off_at<=? THEN 0 ELSE off_at END' : ''}, updated_at=? WHERE id=?`, status, ...(status === 'on' ? [now] : []), now, id); if (status === 'on') firstOn(id);
  }
  /** 最近一个要定时上架、下架的是什么时候，没有返回 0 */
  const nextDue = () => { const a = db.get("SELECT MIN(on_at) t FROM products WHERE on_at>0 AND status='off'").t || 0, b = db.get("SELECT MIN(off_at) t FROM products WHERE off_at>0 AND status='on'").t || 0; return a && b ? Math.min(a, b) : a || b; };
  /** 到点的都下架，返回名字。已经下的订单不受影响；停过机的，开机后补上 */
  const retireDue = (now = Date.now()) => db.tx(() => { const l = db.all("SELECT id, name FROM products WHERE off_at>0 AND off_at<=? AND status='on'", now); for (const p of l) setStatus(p.id, 'off'); return l.map((p) => p.name); });
  /** 到点的都上架，返回名字。关机期间错过的，开机后补上 */
  const publishDue = (now = Date.now()) => db.tx(() => { const l = (db.run("UPDATE products SET on_at=0 WHERE on_at>0 AND on_at<=? AND off_at>0 AND off_at<=? AND status='off'", now, now), db.all("SELECT id, name FROM products WHERE on_at>0 AND on_at<=? AND status='off'", now)); for (const p of l) setStatus(p.id, 'on'); return l.map((p) => p.name); });
  /** 拖动排序：ids 从前到后 */
  function reorder(ids) {
    if (!Array.isArray(ids) || ids.length > 5000 || !ids.every(isId)) throw bad('排序数据不正确');
    db.tx(() => ids.forEach((id, i) => db.run('UPDATE products SET sort=? WHERE id=?', ids.length - i, id)));
  }
  /** 一次改一批。全成或全不成；每件都换新的修改时间，正开着编辑框的人保存时会被提醒 */
  function bulk(b) {
    if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 1000 || !b.ids.every(isId)) throw bad('一次最多改 1000 件');
    const now = Date.now(), int = (v, lo, hi, n) => { if (!Number.isSafeInteger(v) || v < lo || v > hi) throw bad(`${n}不正确`); return v; };
    return db.tx(() => {
      const l = [...new Set(b.ids)].map((id) => db.get("SELECT * FROM products WHERE id=? AND status<>'deleted'", id)).filter(Boolean), each = (fn) => { for (const p of l) { fn(p); db.run('UPDATE products SET updated_at=? WHERE id=?', now, p.id); } return l.length; };
      const skus = (p) => db.all('SELECT id, price FROM skus WHERE product_id=? AND deleted=0', p.id);
      switch (b.do) {
        case 'status': if (!['on', 'off'].includes(b.value)) throw bad('状态不正确'); return each((p) => setStatus(p.id, b.value));
        case 'delete': return each((p) => { setStatus(p.id, 'deleted'); db.run('DELETE FROM event_skus WHERE sku_id IN (SELECT id FROM skus WHERE product_id=?)', p.id); });
        case 'category': { const c = text(b.value, '分类', 12); return each((p) => db.run('UPDATE products SET category=? WHERE id=?', c, p.id)); }
        case 'online': if (typeof b.value !== 'boolean') throw bad('开关不正确'); return each((p) => db.run('UPDATE products SET online=? WHERE id=?', b.value ? 1 : 0, p.id));
        case 'limit': { const n = int(b.value, 0, 99, '限购数量'); return each((p) => db.run('UPDATE products SET buy_limit=? WHERE id=?', n, p.id)); }
        case 'offAt': { const t = int(b.value, 0, now + 1100 * 864e5, '下架时间'); if (t && t <= now) throw bad('下架时间已经过了，选晚一点的'); return each((p) => { if (t && t <= p.on_at) throw bad(`「${p.name}」定了更晚才上架，没有改动任何商品`); db.run('UPDATE products SET off_at=? WHERE id=?', t, p.id); }); }
        case 'join': { events.get(b.event); const n = b.stock === undefined || b.stock === null ? undefined : int(b.stock, 0, 1e6, '库存'); return each((p) => { for (const k of skus(p)) events.putStock(b.event, k.id, n); }); }
        case 'leave': { events.get(b.event); return each((p) => { for (const k of skus(p)) db.run('DELETE FROM event_skus WHERE event_id=? AND sku_id=?', b.event, k.id); }); }
        case 'price': { // set 都改成；add 加减几分；rate 乘以百分之几，四舍五入到角
          const v = int(b.value, b.mode === 'add' ? -1e8 : 0, b.mode === 'rate' ? 1000 : 1e8, '价格'), to = { set: () => v, add: (x) => x + v, rate: (x) => Math.round(x * v / 1000) * 10 }[b.mode]; if (!to) throw bad('改价方式不正确');
          return each((p) => { for (const k of skus(p)) { const n = k.price === 0 && b.mode !== 'set' ? 0 : to(k.price); if (n < 0 || n > 1e8) throw bad(`「${p.name}」改完价格不对，没有改动任何商品`); db.run('UPDATE skus SET price=? WHERE id=?', n, k.id); } }); // 无料还是无料
        }
        default: throw bad('不认识的操作');
      }
    });
  }
  /** 一张图建一个商品草稿：下架状态、价格待填 */
  function drafts(list) {
    if (!Array.isArray(list) || !list.length || list.length > 100) throw bad('一次最多 100 张');
    return db.tx(() => list.map((x) => save(null, {
      name: [...String(x?.name || '').trim()].slice(0, 80).join('') || '未命名', description: '', images: [x?.image], status: 'off', sort: 0, events: [], skus: [{ specName: '默认', price: 0 }],
    })));
  }
  /** 前台正在卖的库存，键是“展会:规格”。下单后只推送变化的几个数字 */
  const stocks = () => new Map(db.all(`SELECT x.event_id AS e, x.sku_id AS s, x.stock AS n FROM event_skus x JOIN events e ON e.id=x.event_id JOIN skus k ON k.id=x.sku_id JOIN products p ON p.id=k.product_id
    WHERE x.stock IS NOT NULL AND k.deleted=0 AND p.status='on' AND ${OPEN}`, today()).map((r) => [`${r.e}:${r.s}`, r.n]));
  const lowStock = (n, scope = null) => db.all(`SELECT p.id, p.name, k.spec_name AS spec, x.stock, e.id AS eventId, e.name AS event FROM event_skus x JOIN events e ON e.id=x.event_id JOIN skus k ON k.id=x.sku_id JOIN products p ON p.id=k.product_id
    WHERE x.stock IS NOT NULL AND x.stock<=? AND k.deleted=0 AND p.status='on' AND ${OPEN}${scope ? ` AND e.id IN (${scope.map(Number).join(',') || '-1'})` : ''} ORDER BY CASE WHEN x.stock<=0 THEN 0 ELSE 1 END, e.starts_on, e.id, x.stock, p.id LIMIT 2000`, n, today());
  return { list, get, save, setStatus, nextDue, publishDue, retireDue, reorder, bulk, drafts, stocks, lowStock };
}
