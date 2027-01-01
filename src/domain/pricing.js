import { bad, HttpError } from '../lib/http.js';
import { isId } from '../lib/validate.js';

export function parseItems(items) {
  if (!Array.isArray(items) || !items.length) throw bad('购物车是空的');
  if (items.length > 50) throw bad('一单最多 50 种规格');
  const seen = new Set();
  return items.map((it) => {
    if (!it || !isId(it.skuId)) throw bad('商品规格不正确');
    if (!Number.isInteger(it.qty) || it.qty < 1 || it.qty > 99) throw bad('数量应为 1 到 99 的整数');
    if (!Number.isSafeInteger(it.price) || it.price < 0) throw bad('缺少加购时的价格');
    if (seen.has(it.skuId)) throw bad('同一规格重复提交');
    seen.add(it.skuId);
    return { skuId: it.skuId, qty: it.qty, price: it.price };
  });
}

/**
 * 计价。前端传来的 price 只用于比对“顾客看到的价”，绝不参与金额计算。
 * free：摊位上现场开单，不受限购管。
 * coupon 是核对过的优惠码（deals.check 给的 deal），自动优惠设了能一起用的就都减，没设的哪个便宜用哪个，见 public/js/lib/deals.js。
 * old 为改单时的原明细：已有的件数沿用成交价，多出来的件数按现价，并检查这一场的库存与上架状态。
 */
export function price(db, { items, eventId, old = [], maxQty = 99, free = false, deals = null, oldCut = 0, coupon = null }) {
  const lines = [], info = [], problems = [], changes = [];
  const skus = items.map((it) => {
    const sku = db.get(`SELECT s.id, s.product_id, s.spec_name, s.price, s.image, s.deleted, p.name, p.images, p.status, p.buy_limit, p.listed, x.stock, x.event_id IS NOT NULL AS here
      FROM skus s JOIN products p ON p.id=s.product_id LEFT JOIN event_skus x ON x.sku_id=s.id AND x.event_id=? WHERE s.id=?`, eventId, it.skuId);
    if (!sku || !sku.listed) throw new HttpError(404, 'SKU_NOT_FOUND', '有商品规格不存在，请移出购物车后重试', { skuId: it.skuId });
    if (deals) sku.price = deals.price(sku.product_id, sku.price, sku.id); // 正在打折的，按折后价
    return sku;
  });
  // 限购按商品合计，先算总数再逐行判断，换规格、换顺序都绕不过去
  const totals = new Map();
  items.forEach((it, i) => totals.set(skus[i].product_id, (totals.get(skus[i].product_id) || 0) + it.qty));

  items.forEach((it, i) => {
    const sku = skus[i];
    let left = it.qty, subtotal = 0;
    for (const l of old.filter((x) => x.skuId === it.skuId)) {
      const take = Math.min(left, l.qty);
      if (!take) break;
      lines.push({ ...l, qty: take });
      subtotal += l.price * take;
      left -= take;
    }
    const lockedQty = it.qty - left, image = sku.image || JSON.parse(sku.images)[0] || '', onSale = sku.status === 'on' && !sku.deleted && !!sku.here;
    const room = free ? 99 : Math.max(0, (sku.buy_limit || maxQty) - (totals.get(sku.product_id) - it.qty));
    let problem = null;
    if (left > 0) {
      if (!onSale) problem = 'OFF_SHELF';
      else if (it.qty > room) problem = 'LIMIT';
      else if (sku.stock !== null && sku.stock < left) problem = 'OUT_OF_STOCK'; // 要加件时原有的件数都还占着，只看新增部分
      else {
        lines.push({ skuId: sku.id, productId: sku.product_id, name: sku.name, spec: sku.spec_name, image, price: sku.price, qty: left, held: sku.stock === null ? 0 : 1 });
        subtotal += sku.price * left;
        if (it.price !== sku.price) changes.push({ skuId: sku.id, name: sku.name, spec: sku.spec_name, oldPrice: it.price, newPrice: sku.price });
      }
    }
    const row = {
      skuId: sku.id, productId: sku.product_id, name: sku.name, spec: sku.spec_name, image, qty: it.qty, price: sku.price, lockedQty, subtotal, problem,
      maxQty: onSale ? Math.max(lockedQty, Math.min(99, room, sku.stock === null ? 99 : lockedQty + sku.stock)) : lockedQty,
    };
    info.push(row);
    if (problem) problems.push(row);
  });
  // 库存净变化 = 新明细占用的 - 旧明细占用的；只算当初真扣过库存的
  const deltas = new Map();
  for (const l of lines) if (l.held) deltas.set(l.skuId, (deltas.get(l.skuId) || 0) + l.qty);
  for (const l of old) if (l.held) deltas.set(l.skuId, (deltas.get(l.skuId) || 0) - l.qty);
  // 一起买的优惠：从整单里减，不动每件的价。改单时原来那些都还在，就至少保住原来的优惠，活动过期了也不吃亏
  const sum = lines.reduce((n, l) => n + l.price * l.qty, 0), best = deals ? deals.best(lines, eventId, coupon) : { cut: 0, deal: null, near: null }, want = new Map(items.map((it) => [it.skuId, it.qty])), had = new Map();
  for (const l of old) had.set(l.skuId, (had.get(l.skuId) || 0) + l.qty);
  const kept = old.length > 0 && oldCut > best.cut && [...had].every(([id, n]) => (want.get(id) || 0) >= n), cut = Math.min(sum, kept ? oldCut : best.cut);
  // auto、coded：便宜的钱里，自动优惠和优惠码各占多少。alone：单看这个码够不够格、还差多少，用来告诉顾客为什么没用上
  const coded = kept ? 0 : best.coded || 0, alone = coupon && !coded ? deals.best(lines, eventId, coupon, true) : null;
  return { lines, info, problems, changes, deltas, cut, kept, coded, auto: kept ? 0 : best.auto || 0, alone, deal: kept ? '' : best.deal?.id || '', near: cut ? null : best.near ? { ...best.near, deal: best.near.deal.id } : null, total: sum - cut };
}
/** seen 是顾客看到的合计：优惠刚好到期、总价变高了，要他再确认一次 */
export function assertOk(q, seen, why = '') {
  if (q.problems.length) throw new HttpError(409, 'ITEM_UNAVAILABLE', '有商品下架、缺货或超出限购', { problems: q.problems });
  if (q.changes.length) throw new HttpError(409, 'PRICE_CHANGED', '价格有变动，请确认后再提交', { changes: q.changes, total: q.total });
  if (Number.isSafeInteger(seen) && q.total > seen) throw new HttpError(409, 'PRICE_CHANGED', '价格有变动，请确认后再提交', { changes: [], total: q.total, ...(why && { why }) });
}
