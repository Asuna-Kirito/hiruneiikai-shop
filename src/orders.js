import { createHash, randomBytes, randomInt } from 'node:crypto';
import { bad, HttpError } from './http.js';
import { isId, text } from './catalog.js';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 个字符，去掉 0/O/1/I
const rand = (n) => Array.from(randomBytes(n), (b) => ALPHABET[b & 31]).join('');
const pad4 = (n) => String(n).padStart(4, '0');
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: '2-digit', month: '2-digit', day: '2-digit' });

export function createOrders(db, { pickCode = () => pad4(randomInt(10000)) } = {}) {
  /* ---------- 编号 ---------- */
  function newOrderNo() {
    for (;;) {
      const no = `${day.format(new Date()).replace(/\D/g, '')}-${rand(6)}`;
      if (!db.get('SELECT 1 FROM orders WHERE order_no=?', no)) return no;
    }
  }
  /** 必须在事务内调用。随机撞码就重试；待取件很多时改为直接从空闲码里抽 */
  function newPickupCode() {
    for (let i = 0; i < 20; i++) {
      const c = pickCode();
      if (!db.get("SELECT 1 FROM orders WHERE pickup_code=? AND status='pending'", c)) return c;
    }
    const used = new Set(db.all("SELECT pickup_code AS c FROM orders WHERE status='pending'").map((r) => r.c));
    const free = [];
    for (let i = 0; i < 10000; i++) if (!used.has(pad4(i))) free.push(pad4(i));
    if (!free.length) throw new HttpError(503, 'CODE_EXHAUSTED', '待取件订单已满，请联系摊主');
    return free[randomInt(free.length)];
  }

  /* ---------- 读取 ---------- */
  const itemsOf = (id) =>
    db.all('SELECT sku_id AS skuId, product_id AS productId, name, spec, image, price, qty, held FROM order_items WHERE order_id=? ORDER BY id', id);
  const view = (o) => ({
    id: o.id, orderNo: o.order_no, pickupCode: o.pickup_code, watchKey: o.watch_key, customerLabel: o.customer_label,
    items: itemsOf(o.id).map(({ held, ...i }) => i), totalAmount: o.total_amount, status: o.status, version: o.version,
    cancelBy: o.cancel_by, pendingSince: o.pending_since, createdAt: o.created_at, updatedAt: o.updated_at, pickedUpAt: o.picked_up_at, cancelledAt: o.cancelled_at,
  });
  const byId = (id) => {
    const o = isId(id) && db.get('SELECT * FROM orders WHERE id=?', id);
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', '订单不存在');
    return o;
  };
  /** 订单号 + 取件码两者都对才算本人；哪个错了不区分提示，避免被试探 */
  function findRow(orderNo, pickupCode) {
    if (typeof orderNo !== 'string' || typeof pickupCode !== 'string') throw bad('订单号或取件码格式不正确');
    const no = orderNo.trim().toUpperCase(), code = pickupCode.trim();
    const o = db.get('SELECT * FROM orders WHERE order_no=? AND pickup_code=?', no, code);
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', '没有找到订单，请核对订单号和取件码');
    return o;
  }

  /* ---------- 校验与计价 ---------- */
  function parseItems(items) {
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
   * 改单时：原订单里已有的件数沿用成交价，多出来的件数按现价，并检查库存与上架状态。
   */
  function price(items, order = null, maxQty = 99) {
    const old = order ? itemsOf(order.id) : [];
    const lines = [], info = [], problems = [], changes = [];
    const skus = items.map((it) => {
      const sku = db.get('SELECT s.*, p.name, p.images, p.status, p.buy_limit, p.listed FROM skus s JOIN products p ON p.id=s.product_id WHERE s.id=?', it.skuId);
      if (!sku || !sku.listed) throw new HttpError(404, 'SKU_NOT_FOUND', '有商品规格不存在，请移出购物车后重试', { skuId: it.skuId });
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
      const lockedQty = it.qty - left, image = JSON.parse(sku.images)[0] || '', onSale = sku.status === 'on' && !sku.deleted;
      const room = Math.max(0, (sku.buy_limit || maxQty) - (totals.get(sku.product_id) - it.qty));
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
    return { lines, info, problems, changes, deltas, total: lines.reduce((n, l) => n + l.price * l.qty, 0) };
  }
  function assertOk(q) {
    if (q.problems.length) throw new HttpError(409, 'ITEM_UNAVAILABLE', '有制品下架、缺货或超出限购', { problems: q.problems });
    if (q.changes.length) throw new HttpError(409, 'PRICE_CHANGED', '价格有变动，请确认后再提交', { changes: q.changes, total: q.total });
  }
  function writeItems(orderId, q) {
    for (const l of q.lines) {
      db.run('INSERT INTO order_items(order_id,sku_id,product_id,name,spec,image,price,qty,held) VALUES(?,?,?,?,?,?,?,?,?)',
        orderId, l.skuId, l.productId, l.name, l.spec, l.image, l.price, l.qty, l.held);
    }
    moveStock(q.deltas);
  }
  function moveStock(deltas) {
    for (const [skuId, d] of deltas) if (d) db.run('UPDATE skus SET stock = stock - ? WHERE id=? AND stock IS NOT NULL', d, skuId);
  }
  const mustPending = (o) => {
    if (o.status === 'picked_up') throw new HttpError(409, 'ORDER_CLOSED', '订单已取件，不能再改动');
    if (o.status === 'cancelled') throw new HttpError(409, 'ORDER_CLOSED', '订单已取消，不能再改动');
  };
  const mustVersion = (o, v) => {
    if (v !== o.version) throw new HttpError(409, 'ORDER_CHANGED', '订单内容刚刚变动过，请查看最新内容后再操作');
  };

  /* ---------- 访客操作 ---------- */
  function quote(body, maxQty) {
    const items = parseItems(body.items);
    const order = body.orderNo ? findRow(body.orderNo, body.pickupCode) : null;
    const q = price(items, order, maxQty);
    return { items: q.info, changes: q.changes, total: q.total };
  }

  const MAX_PENDING = 8000; // 全站待取件上限：取件码一共一万个，留些余量
  const hashOf = (items) => createHash('sha256').update(JSON.stringify(items.map((i) => [i.skuId, i.qty]).sort((a, b) => a[0] - b[0]))).digest('hex');
  /** 这个键已经下过单就返回原订单。要放在暂停接单、限流等检查之前：重试一笔已成功的订单，任何时候都该拿到结果 */
  function replay(body) {
    const key = body.idempotencyKey;
    if (typeof key !== 'string' || !/^[\w-]{16,64}$/.test(key)) throw bad('缺少有效的 idempotencyKey');
    const dup = db.get('SELECT * FROM orders WHERE idempotency_key=?', key);
    if (!dup) return null;
    if (dup.request_hash !== hashOf(parseItems(body.items))) throw new HttpError(422, 'IDEMPOTENCY_MISMATCH', '这次提交与之前的订单不一致，请刷新购物车后重试');
    return { order: view(dup), replayed: true };
  }
  function create(body, { visitorId = '', ipTag = '', maxPending = 0, maxPerIp = 0, maxQty = 99 } = {}) {
    const items = parseItems(body.items);
    const label = text(body.customerLabel, '称呼', 20);
    return db.tx(() => {
      const dup = replay(body);
      if (dup) return dup;
      const key = body.idempotencyKey, hash = hashOf(items);
      const pending = (col, v) => db.get(`SELECT COUNT(*) n FROM orders WHERE status='pending' AND ${col}=?`, v).n;
      if (maxPending && visitorId && pending('visitor_id', visitorId) >= maxPending) throw new HttpError(429, 'TOO_MANY_PENDING', `最多同时有 ${maxPending} 笔待取订单，先取货或取消`);
      if (maxPerIp && ipTag && pending('ip_tag', ipTag) >= maxPerIp) throw new HttpError(429, 'TOO_MANY_PENDING', '这个网络的待取订单太多了，请找摊主');
      if (db.get("SELECT COUNT(*) n FROM orders WHERE status='pending'").n >= MAX_PENDING) throw new HttpError(503, 'CODE_EXHAUSTED', '待取订单已满，请找摊主');
      const q = price(items, null, maxQty);
      assertOk(q);
      const now = Date.now();
      const id = Number(db.run(
        `INSERT INTO orders(order_no,pickup_code,watch_key,visitor_id,ip_tag,customer_label,total_amount,idempotency_key,request_hash,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        newOrderNo(), newPickupCode(), rand(16), visitorId, ipTag, label, q.total, key, hash, now, now).lastInsertRowid);
      writeItems(id, q);
      return { order: view(byId(id)), replayed: false };
    });
  }

  function update(orderNo, body, maxQty) {
    const items = parseItems(body.items);
    const label = text(body.customerLabel, '称呼', 20);
    return db.tx(() => {
      const o = findRow(orderNo, body.pickupCode);
      mustPending(o);
      mustVersion(o, body.version);
      const q = price(items, o, maxQty);
      assertOk(q);
      db.run('DELETE FROM order_items WHERE order_id=?', o.id);
      writeItems(o.id, q);
      db.run('UPDATE orders SET customer_label=?, total_amount=?, version=version+1, updated_at=? WHERE id=?', label, q.total, Date.now(), o.id);
      return view(byId(o.id));
    });
  }

  function cancelRow(o, by) {
    mustPending(o);
    const back = new Map();
    for (const l of itemsOf(o.id)) if (l.held) back.set(l.skuId, (back.get(l.skuId) || 0) - l.qty);
    moveStock(back);
    const now = Date.now();
    db.run("UPDATE orders SET status='cancelled', cancelled_at=?, cancel_by=?, updated_at=?, version=version+1 WHERE id=?", now, by, now, o.id);
    return view(byId(o.id));
  }
  const cancelByCustomer = (orderNo, code) => db.tx(() => cancelRow(findRow(orderNo, code), 'customer'));

  /* ---------- 管理端操作 ---------- */
  const cancelByAdmin = (id) => db.tx(() => cancelRow(byId(id), 'admin'));
  const pickup = (id, version) => db.tx(() => {
    const o = byId(id);
    mustPending(o);
    mustVersion(o, version); // 顾客刚改过单时，不让店员按旧内容核销
    const now = Date.now();
    db.run("UPDATE orders SET status='picked_up', picked_up_at=?, updated_at=?, version=version+1 WHERE id=?", now, now, id);
    return view(byId(id));
  });
  /** 误点“已取件”时撤回；原码若已被新订单占用则换一个新码 */
  const undoPickup = (id) => db.tx(() => {
    const o = byId(id);
    if (o.status !== 'picked_up') throw new HttpError(409, 'NOT_PICKED_UP', '只有已取件的订单可以撤回');
    const taken = db.get("SELECT 1 FROM orders WHERE pickup_code=? AND status='pending'", o.pickup_code);
    db.run("UPDATE orders SET status='pending', picked_up_at=NULL, pending_since=?, pickup_code=?, updated_at=?, version=version+1 WHERE id=?",
      Date.now(), taken ? newPickupCode() : o.pickup_code, Date.now(), id);
    return { order: view(byId(id)), codeChanged: !!taken };
  });

  /* ---------- 查询：条件都落在索引上，三年数据也只扫需要的部分 ---------- */
  function where({ q = '', status = '', from = 0, to = 0, product = 0 }) {
    const w = [], a = [];
    q = q.trim();
    const Q = q.toUpperCase();
    if (/^\d{4}$/.test(q)) { w.push('o.pickup_code=?'); a.push(q); }
    else if (/^\d{6}(-[0-9A-Z]{0,6})?$/.test(Q)) { w.push('o.order_no>=? AND o.order_no<?'); a.push(Q, Q + '~'); }
    else if (/^[0-9A-Z]{6}$/.test(Q)) { w.push('substr(o.order_no, 8)=?'); a.push(Q); }
    else if (q) { w.push("o.customer_label<>'' AND o.customer_label LIKE ? ESCAPE '\\'"); a.push('%' + q.replace(/[\\%_]/g, '\\$&') + '%'); }
    if (['pending', 'picked_up', 'cancelled'].includes(status)) { w.push('o.status=?'); a.push(status); }
    if (from > 0) { w.push('o.created_at>=?'); a.push(from); }
    if (to > 0) { w.push('o.created_at<?'); a.push(to); }
    if (isId(product)) { w.push('o.id IN (SELECT order_id FROM order_items WHERE product_id=?)'); a.push(product); }
    return { sql: w.length ? 'WHERE ' + w.join(' AND ') : '', args: a };
  }
  const SORT = { new: 'o.id DESC', old: 'o.id ASC', high: 'o.total_amount DESC, o.id DESC', low: 'o.total_amount ASC, o.id DESC' };
  function search(f) {
    const { sql, args } = where(f), size = 30, page = Math.min(Math.max(1, f.page || 1), 100000);
    const { n, sum } = db.get(`SELECT COUNT(*) n, COALESCE(SUM(o.total_amount),0) sum FROM orders o ${sql}`, ...args);
    const rows = db.all(`SELECT o.* FROM orders o ${sql} ORDER BY ${Object.hasOwn(SORT, f.sort) ? SORT[f.sort] : SORT.new} LIMIT ? OFFSET ?`, ...args, size, (page - 1) * size);
    return { orders: rows.map((o) => ({ ...view(o), visitor: o.visitor_id.slice(0, 8), source: o.ip_tag.slice(0, 6) })), total: n, sum, page, pages: Math.ceil(n / size) };
  }
  /** 每次产出 1000 行 CSV 和下一批的起点；last 为 0 表示开头，返回 0 表示结束 */
  function csv({ f, last }) {
    const names = { pending: '待取件', picked_up: '已取件', cancelled: '已取消' };
    const time = (t) => (t ? new Date(t + 288e5).toISOString().slice(0, 19).replace('T', ' ') : '');
    // 以 = + - @ 开头的内容前面加 '，防止在 Excel 里被当成公式执行
    const line = (r) => r.map((v) => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }).join(',') + '\r\n';
    const head = last ? '' : '\ufeff' + line(['订单号', '取件码', '称呼', '状态', '商品明细', '总价(元)', '下单时间', '取件时间']);
    const { sql, args } = where(f);
    const rows = db.all(`SELECT o.* FROM orders o ${sql ? sql + ' AND' : 'WHERE'} o.id<? ORDER BY o.id DESC LIMIT 1000`, ...args, last || Number.MAX_SAFE_INTEGER);
    const items = new Map(); // 一次取回这批的全部明细，不逐单查
    if (rows.length) for (const l of db.all('SELECT order_id, name, spec, price, qty FROM order_items WHERE order_id BETWEEN ? AND ? ORDER BY id', rows.at(-1).id, rows[0].id)) { const g = items.get(l.order_id); if (g) g.push(l); else items.set(l.order_id, [l]); }
    return {
      text: head + rows.map((o) => line([o.order_no, o.pickup_code, o.customer_label, names[o.status],
        (items.get(o.id) || []).map((l) => `${l.name}/${l.spec}×${l.qty}@${(l.price / 100).toFixed(2)}`).join('；'),
        (o.total_amount / 100).toFixed(2), time(o.created_at), time(o.picked_up_at)])).join(''),
      last: rows.length === 1000 ? rows.at(-1).id : 0,
    };
  }
  function counts() {
    const since = Math.floor((Date.now() + 288e5) / 864e5) * 864e5 - 288e5; // 北京时间今天零点
    return {
      pending: db.get("SELECT COUNT(*) n FROM orders WHERE status='pending'").n,
      today: db.get("SELECT COUNT(*) n FROM orders WHERE created_at>=? AND status<>'cancelled'", since).n,
      todayPicked: db.get("SELECT COALESCE(SUM(total_amount),0) n FROM orders WHERE picked_up_at>=?", since).n,
    };
  }
  /** 统计区间内的走势和排行，按北京时间分桶 */
  function stats({ from, to }) {
    const hourly = to - from <= 2 * 864e5, step = hourly ? 36e5 : 864e5;
    const series = db.all(`SELECT (created_at+28800000)/${step} b, COUNT(*) orders, SUM(total_amount) amount FROM orders INDEXED BY ix_orders_time
      WHERE created_at>=? AND created_at<? AND status<>'cancelled' GROUP BY b ORDER BY b`, from, to).map((r) => ({ at: r.b * step - 288e5, orders: r.orders, amount: r.amount }));
    const by = Object.fromEntries(db.all('SELECT status, COUNT(*) n, SUM(total_amount) amount FROM orders INDEXED BY ix_orders_time WHERE created_at>=? AND created_at<? GROUP BY status', from, to).map((r) => [r.status, r]));
    const get = (k, f) => by[k]?.[f] || 0;
    const top = db.all(`SELECT t.*, (SELECT name FROM order_items WHERE product_id=t.productId ORDER BY order_id DESC LIMIT 1) AS name FROM (
      SELECT i.product_id AS productId, SUM(i.qty) qty, SUM(i.qty*i.price) amount FROM orders o INDEXED BY ix_orders_time CROSS JOIN order_items i ON i.order_id=o.id
      WHERE o.created_at>=? AND o.created_at<? AND o.status<>'cancelled' GROUP BY i.product_id ORDER BY qty DESC LIMIT 10) t`, from, to);
    const wait = db.get("SELECT AVG(picked_up_at-created_at) n FROM orders INDEXED BY ix_orders_time WHERE created_at>=? AND created_at<? AND status='picked_up'", from, to).n;
    const orders = get('pending', 'n') + get('picked_up', 'n'), amount = get('pending', 'amount') + get('picked_up', 'amount');
    return {
      hourly, step, series, top, orders, amount, picked: get('picked_up', 'n'), pickedAmount: get('picked_up', 'amount'), pending: get('pending', 'n'),
      cancelled: get('cancelled', 'n'), average: orders ? Math.round(amount / orders) : 0, waitMs: Math.round(wait || 0),
    };
  }

  /* ---------- 维护 ---------- */
  const bulkCancel = (ids) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isId)) throw bad('一次最多取消 200 笔');
    return db.tx(() => [...new Set(ids)].map((id) => db.get("SELECT * FROM orders WHERE id=? AND status='pending'", id)).filter(Boolean).map((o) => cancelRow(o, 'admin')));
  };
  /** 过期没取的自动取消、退回库存。每次最多 100 笔，不长时间占锁 */
  const expire = (before) => db.tx(() => db.all("SELECT * FROM orders WHERE status='pending' AND created_at<? AND pending_since<? ORDER BY id LIMIT 100", before, before).map((o) => cancelRow(o, 'expired')));
  /** 清理超过保存期的已结束订单，返回这一批删掉的数量 */
  const purge = (before) => db.tx(() => {
    const ids = db.all("SELECT id FROM orders WHERE created_at<? AND status<>'pending' ORDER BY created_at LIMIT 300", before);
    for (const { id } of ids) { db.run('DELETE FROM order_items WHERE order_id=?', id); db.run('DELETE FROM orders WHERE id=?', id); }
    return ids.length;
  });
  /** 用幂等键找回：顾客提交后刷新或断网，没看到结果时用 */
  function recover(key) {
    const o = typeof key === 'string' && db.get('SELECT * FROM orders WHERE idempotency_key=?', key);
    return o ? view(o) : null;
  }
  return { recover, replay, quote, create, update, lookup: (n, c) => view(findRow(n, c)), cancelByCustomer, cancelByAdmin, pickup, undoPickup, search, stats, counts, csv, bulkCancel, expire, purge };
}
