import { bad, HttpError } from '../lib/http.js';
import { date, isId, text, today } from '../lib/validate.js';

/** 展会 = 取货点。前台只显示“开启且没过期”的 */
export function createEvents(db) {
  const view = (e) => ({
    id: e.id, name: e.name, city: e.city, place: e.place, booth: e.booth, hours: e.hours, note: e.note,
    startsOn: e.starts_on, endsOn: e.ends_on, status: e.status, accepting: !!e.accepting, updatedAt: e.updated_at, ended: !!e.ends_on && e.ends_on < today(),
  });
  const ORDER = "ORDER BY starts_on='', starts_on, id"; // 日期近的在前，没写日期的放最后
  const row = (id) => isId(id) && db.get('SELECT * FROM events WHERE id=?', id);
  const isOpen = (e) => e.status === 'on' && !(e.ends_on && e.ends_on < today());

  function get(id) {
    const e = row(id);
    if (!e || e.status === 'deleted') throw new HttpError(404, 'EVENT_NOT_FOUND', '展会不存在或已被删除');
    return view(e);
  }
  const list = () => db.all(`SELECT e.*, (SELECT COUNT(DISTINCT s.product_id) FROM event_skus x JOIN skus s ON s.id=x.sku_id AND s.deleted=0 JOIN products p ON p.id=s.product_id AND p.status<>'deleted' WHERE x.event_id=e.id) AS goods,
      (SELECT COUNT(*) FROM orders o WHERE o.event_id=e.id AND o.status='pending') AS pending FROM events e WHERE e.status<>'deleted' ${ORDER}`)
    .map((e) => ({ ...view(e), goods: e.goods, pending: e.pending }));
  const listPublic = () => db.all(`SELECT * FROM events WHERE status='on' AND (ends_on='' OR ends_on>=?) ${ORDER}`, today()).map(view).map(({ status, ended, updatedAt, ...e }) => e);

  /** 下单前检查这场还收不收单 */
  function mustOpen(id) {
    const e = row(id);
    if (!e || !isOpen(e)) throw new HttpError(409, 'EVENT_CLOSED', '这场已经结束，换一场看看');
    if (!e.accepting) throw new HttpError(403, 'NOT_ACCEPTING', '这场暂停接单了，请稍后再试');
    return e;
  }

  function save(id, b) {
    const e = {
      name: text(b.name, '展会名称', 40, { required: true }), city: text(b.city, '城市', 12), place: text(b.place, '取货地点', 80), booth: text(b.booth, '摊位号', 30),
      hours: text(b.hours, '取货时间', 40), note: text(b.note, '备注', 200), startsOn: date(b.startsOn, '开始日期'), endsOn: date(b.endsOn, '结束日期'),
    };
    if (!e.endsOn) e.endsOn = e.startsOn; // 只填一天就是单日展
    if (!e.startsOn) e.startsOn = e.endsOn;
    if (e.endsOn < e.startsOn) throw bad('结束日期早于开始日期');
    if (!['on', 'off'].includes(b.status)) throw bad('显示状态不正确');
    if (typeof b.accepting !== 'boolean') throw bad('接单开关不正确');
    const v = [e.name, e.city, e.place, e.booth, e.hours, e.note, e.startsOn, e.endsOn, b.status, b.accepting ? 1 : 0, Date.now()];
    if (id) {
      get(id);
      db.run('UPDATE events SET name=?,city=?,place=?,booth=?,hours=?,note=?,starts_on=?,ends_on=?,status=?,accepting=?,updated_at=? WHERE id=?', ...v, id);
    } else id = Number(db.run('INSERT INTO events(name,city,place,booth,hours,note,starts_on,ends_on,status,accepting,updated_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ...v, Date.now()).lastInsertRowid);
    return get(id);
  }

  /** 这场卖哪些：[{ skuId, stock }]。stock 不传 = 保持现状，免得把刚卖掉的数量写回去 */
  function setGoods(id, items) {
    get(id);
    if (!Array.isArray(items) || items.length > 5000) throw bad('商品清单不正确');
    const seen = new Set();
    db.tx(() => {
      for (const it of items) {
        if (!isId(it?.skuId) || seen.has(it.skuId)) throw bad('商品规格不正确');
        if (it.stock !== undefined && it.stock !== null && !(Number.isSafeInteger(it.stock) && it.stock >= 0 && it.stock <= 1e6)) throw bad('库存应为 0 以上的整数，留空为不限');
        if (!db.get('SELECT 1 FROM skus WHERE id=? AND deleted=0', it.skuId)) throw new HttpError(409, 'SKU_NOT_FOUND', '有规格刚被删除，请刷新后重试');
        seen.add(it.skuId);
        putStock(id, it.skuId, it.stock);
      }
      for (const { sku_id } of db.all('SELECT sku_id FROM event_skus WHERE event_id=?', id)) if (!seen.has(sku_id)) db.run('DELETE FROM event_skus WHERE event_id=? AND sku_id=?', id, sku_id);
    });
  }
  function putStock(eventId, skuId, stock) {
    if (stock === undefined) db.run('INSERT OR IGNORE INTO event_skus(event_id,sku_id,stock) VALUES(?,?,NULL)', eventId, skuId);
    else db.run('INSERT INTO event_skus(event_id,sku_id,stock) VALUES(?,?,?) ON CONFLICT DO UPDATE SET stock=excluded.stock, out_at=0, was=NULL', eventId, skuId, stock);
  }
  /** 手动标售罄，和改回来。标之前的库存记在 was 里，恢复时原样放回去 */
  function markOut(eventId, skuId, on) {
    if (typeof on !== 'boolean') throw bad('开关不正确');
    if (!isId(skuId) || !db.get('SELECT 1 FROM event_skus WHERE event_id=? AND sku_id=?', eventId, skuId)) throw new HttpError(404, 'SKU_NOT_FOUND', '这场没有这件商品');
    if (on) db.run('UPDATE event_skus SET was=stock, stock=0, out_at=? WHERE event_id=? AND sku_id=? AND out_at=0', Date.now(), eventId, skuId);
    else db.run('UPDATE event_skus SET stock=was, was=NULL, out_at=0 WHERE event_id=? AND sku_id=? AND out_at>0', eventId, skuId);
  }
  /** 现在手动标着售罄的 */
  const outs = (scope = null) => db.all(`SELECT x.event_id AS event, x.sku_id AS sku, x.was, x.out_at AS at, e.name AS eventName, s.spec_name AS spec, s.product_id AS product, p.name FROM event_skus x JOIN events e ON e.id=x.event_id JOIN skus s ON s.id=x.sku_id AND s.deleted=0 JOIN products p ON p.id=s.product_id AND p.status<>'deleted'
    WHERE x.out_at>0 AND e.status<>'deleted' AND (e.ends_on='' OR e.ends_on>=?)${scope ? ` AND e.id IN (${scope.map(Number).join(',') || '-1'})` : ''} ORDER BY x.out_at DESC LIMIT 100`, today());
  const goods = (id) => db.all('SELECT sku_id AS skuId, stock FROM event_skus WHERE event_id=?', id);

  /** 复制一场：地点和商品照搬，日期清空、先不显示 */
  const copy = (id) => db.tx(() => {
    const e = get(id);
    const made = save(null, { ...e, name: [...e.name].slice(0, 36).join('') + ' 副本', startsOn: '', endsOn: '', status: 'off', accepting: true });
    db.run('INSERT INTO event_skus(event_id,sku_id,stock) SELECT ?, sku_id, stock FROM event_skus WHERE event_id=?', made.id, id);
    return made;
  });
  function setAccepting(id, on) {
    get(id);
    if (typeof on !== 'boolean') throw bad('接单开关不正确');
    db.run('UPDATE events SET accepting=?, updated_at=? WHERE id=?', on ? 1 : 0, Date.now(), id);
  }
  function remove(id) {
    const e = get(id);
    const n = db.get("SELECT COUNT(*) n FROM orders WHERE event_id=? AND status='pending'", id).n;
    if (n) throw new HttpError(409, 'EVENT_HAS_ORDERS', `还有 ${n} 笔没取的订单，先处理完再删`);
    db.tx(() => { db.run("UPDATE events SET status='deleted', updated_at=? WHERE id=?", Date.now(), id); db.run('DELETE FROM event_skus WHERE event_id=?', id); db.run('DELETE FROM user_events WHERE event_id=?', id); });
    return e;
  }
  return { get, list, listPublic, mustOpen, save, setGoods, putStock, markOut, outs, goods, copy, setAccepting, remove };
}
