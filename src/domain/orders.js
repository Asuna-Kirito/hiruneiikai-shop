import { eventView } from './events.js';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { bad, HttpError } from '../lib/http.js';
import { dayEnd, email, isId, maskEmail, text } from '../lib/validate.js';
import { assertOk, parseItems, price } from './pricing.js';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 个字符，去掉 0/O/1/I
const rand = (n) => Array.from(randomBytes(n), (b) => ALPHABET[b & 31]).join('');
const pad4 = (n) => String(n).padStart(4, '0');
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: '2-digit', month: '2-digit', day: '2-digit' });
export const ORDER_NO = /^\d{6}-[2-9A-HJ-NP-Z]{6}$/;
/** 收款方式。只是记账用，网站不碰钱 */
export const PAY = { wechat: '微信', alipay: '支付宝', cash: '现金', other: '其他' };
/** 取货员开错了单，多久之内能自己作废 */
const VOID_FOR = 30 * 6e4;
const MAX_PENDING = 8000; // 每场待取件上限：取件码一共一万个，留些余量

export function createOrders(db, events, { pickCode = () => pad4(randomInt(10000)), rules = () => ({ expireHours: 168 }), deals = null } = {}) {
  /** 经营后台接在这里：取走了、撤回了各叫一声，在同一个事务里。没接就什么都不做 */
  let erp = null;
  /* ---------- 编号 ---------- */
  function newOrderNo() {
    for (;;) {
      const no = `${day.format(new Date()).replace(/\D/g, '')}-${rand(6)}`;
      if (!db.get('SELECT 1 FROM orders WHERE order_no=?', no)) return no;
    }
  }
  /** 必须在事务内调用。随机撞码就重试；待取件很多时改为直接从空闲码里抽 */
  function newPickupCode(eventId) {
    for (let i = 0; i < 20; i++) {
      const c = pickCode();
      if (!db.get("SELECT 1 FROM orders WHERE event_id=? AND pickup_code=? AND status='pending'", eventId, c)) return c;
    }
    const used = new Set(db.all("SELECT pickup_code AS c FROM orders WHERE event_id=? AND status='pending'", eventId).map((r) => r.c));
    const free = [];
    for (let i = 0; i < 10000; i++) if (!used.has(pad4(i))) free.push(pad4(i));
    if (!free.length) throw new HttpError(503, 'CODE_EXHAUSTED', '待取件订单已满，请联系摊主');
    return free[randomInt(free.length)];
  }

  /* ---------- 读取 ---------- */
  const itemsOf = (id) => db.all('SELECT sku_id AS skuId, product_id AS productId, name, spec, image, price, qty, held FROM order_items WHERE order_id=? ORDER BY id', id);
  /** 有结束日期的展会，订单留到那天结束；没写日期的按保留时长算。0 = 一直留着 */
  const holdUntil = (o, e) => (e?.ends_on ? dayEnd(e.ends_on) : rules().expireHours ? Math.max(o.created_at, o.pending_since) + rules().expireHours * 36e5 : 0);
  const eventOf = (id) => db.get('SELECT * FROM events WHERE id=?', id);
  /** 这单减了多少：每件的价加起来，和实收差多少 */
  const cutOf = (o, items = itemsOf(o.id)) => Math.max(0, items.reduce((n, l) => n + l.price * l.qty, 0) - o.total_amount);
  /** 给顾客看的邮箱打码：拿着订单号的人不一定是本人 */
  const view = (o, { full = false } = {}) => {
    const e = eventOf(o.event_id), items = itemsOf(o.id), cut = items.length ? cutOf(o, items) : 0, code = cut > 0 && db.get('SELECT code FROM coupon_uses WHERE order_id=?', o.id)?.code;
    return {
      id: o.id, orderNo: o.order_no, pickupCode: o.pickup_code, watchKey: o.watch_key, customerLabel: o.customer_label, email: full ? o.email : maskEmail(o.email),
      event: e ? (({ id, name, city, place, booth, hours, startsOn, endsOn, days }) => ({ id, name, city, place, booth, hours, startsOn, endsOn, ...(days.length && { days }) }))(eventView(e)) : null, holdUntil: holdUntil(o, e),
      items: items.map(({ held, ...i }) => i), totalAmount: o.total_amount, ...(cut > 0 && { cut }), ...(code && { code }), status: o.status, version: o.version,
      cancelBy: o.cancel_by, note: o.note, createdAt: o.created_at, updatedAt: o.updated_at, pickedUpAt: o.picked_up_at, cancelledAt: o.cancelled_at, archivedAt: o.archived_at, ...(o.via && { via: o.via }), ...(o.pay && { pay: o.pay }),
    };
  };
  const byId = (id) => {
    const o = isId(id) && db.get('SELECT * FROM orders WHERE id=?', id);
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', '订单不存在');
    return o;
  };
  const tidyNo = (v) => {
    if (typeof v !== 'string') throw bad('订单号格式不正确');
    const s = v.toUpperCase().replace(/[\s—–－_-]/g, '');
    return s.length === 12 ? s.slice(0, 6) + '-' + s.slice(6) : s;
  };
  function byNo(orderNo) {
    const o = db.get('SELECT * FROM orders WHERE order_no=?', tidyNo(orderNo));
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', '没有找到这个订单号');
    return o;
  }
  /** 改单、取消要订单号和取件码都对；哪个错了不区分提示，避免被试探 */
  function mine(orderNo, pickupCode) {
    if (typeof pickupCode !== 'string') throw bad('取件码格式不正确');
    const o = db.get('SELECT * FROM orders WHERE order_no=? AND pickup_code=?', tidyNo(orderNo), pickupCode.trim());
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', '没有找到订单，请核对订单号和取件码');
    return o;
  }
  /** 一个邮箱对应的全部订单，新的在前；取消的不列 */
  const rowsByEmail = (e) => db.all("SELECT * FROM orders WHERE email=? AND status<>'cancelled' ORDER BY id DESC LIMIT 50", email(e));
  const byEmail = (e) => rowsByEmail(e).map((o) => view(o));
  /** 邮件服务还没接上时用：只给看有哪些，不给码 */
  const hintsByEmail = (e) => rowsByEmail(e).map((o) => ({ event: eventOf(o.event_id)?.name || '', createdAt: o.created_at, status: o.status, tail: o.order_no.slice(0, 7) + '****' + o.order_no.slice(-2) }));
  function byEmailAndCode(e, code) {
    const o = typeof code === 'string' && db.get("SELECT * FROM orders WHERE email=? AND pickup_code=? AND status<>'cancelled' ORDER BY id DESC LIMIT 1", email(e), code.trim());
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', '取件码不对');
    return view(o);
  }

  /* ---------- 写入 ---------- */
  function moveStock(eventId, deltas) {
    for (const [skuId, d] of deltas) if (d) {
      db.run('UPDATE event_skus SET stock = stock - ? WHERE event_id=? AND sku_id=? AND stock IS NOT NULL AND out_at=0', d, eventId, skuId);
      db.run('UPDATE event_skus SET was = MAX(0, was - ?) WHERE event_id=? AND sku_id=? AND was IS NOT NULL AND out_at>0', d, eventId, skuId); // 标了售罄的：退回来的先记着，不会自己又开卖
    }
  }
  function writeItems(orderId, eventId, q) {
    for (const l of q.lines) {
      db.run('INSERT INTO order_items(order_id,sku_id,product_id,name,spec,image,price,qty,held) VALUES(?,?,?,?,?,?,?,?,?)', orderId, l.skuId, l.productId, l.name, l.spec, l.image, l.price, l.qty, l.held);
    }
    moveStock(eventId, q.deltas);
  }
  /** 留痕：和改动在同一个事务里写，要么都成，要么都没有 */
  const log = (id, who, action, detail = '', at = Date.now()) => db.run('INSERT INTO order_log(order_id,at,who,action,detail) VALUES(?,?,?,?,?)', id, at, who, action, String(detail).slice(0, 300));
  const brief = (id) => itemsOf(id).map((l) => `${l.name} ${l.spec}×${l.qty}`).join('、');
  const yuan = (c) => `¥${(c / 100).toFixed(2).replace(/\.00$/, '')}`;
  const mustPending = (o) => {
    if (o.status === 'picked_up') throw new HttpError(409, 'ORDER_CLOSED', '订单已取件，不能再改动', { now: o.status });
    if (o.status === 'cancelled') throw new HttpError(409, 'ORDER_CLOSED', '订单已取消，不能再改动', { now: o.status });
  };
  const mustVersion = (o, v) => {
    if (v !== o.version) throw new HttpError(409, 'ORDER_CHANGED', '订单内容刚刚变动过，请查看最新内容后再操作');
  };

  /* ---------- 访客操作 ---------- */
  /** 这笔要用的优惠码：改单时原来用着的接着用，否则看顾客给的 */
  const NONE = { code: '', deal: null, why: '' };
  function couponOf(body, eventId, visitor, o = null) {
    const h = o && deals?.held(o.id); if (h) return { ...h, why: '', held: true };
    const c = deals && typeof body.code === 'string' ? deals.check(body.code, { eventId, visitor }) : NONE; return { ...c, coupon: c.deal?.id, visitor };
  }
  /** 码用上了就记一笔，没用上就让出名额 */
  const settle = (id, c, q) => { if (deals) deals.use(id, c.coupon && (q.coded || (c.held && q.kept)) ? c : null, q.kept ? c.worth : q.coded); };
  /** 记录里写这单便宜在哪 */
  const saidCut = (c, q) => [q.cut > q.coded && `优惠 ${yuan(q.cut - q.coded)}`, q.coded > 0 && `优惠码 ${c.code} ${yuan(q.coded)}`].filter(Boolean).join('，');
  function quote(body, maxQty, visitor = '') {
    const items = parseItems(body.items), o = body.orderNo ? mine(body.orderNo, body.pickupCode) : null;
    if (!o && !isId(body.eventId)) throw bad('还没选展会');
    const at = o ? o.event_id : body.eventId, c = couponOf(body, at, visitor, o), q = price(db, { items, eventId: at, old: o ? itemsOf(o.id) : [], maxQty, deals, oldCut: o ? cutOf(o) : 0, coupon: c.deal });
    // state：ok 用上了；short 还不够格（near 是差多少，没有就是没买到指定的商品）；other 自动的优惠更便宜；bad 用不了（why）
    const state = c.why ? 'bad' : q.coded || (c.held && q.kept) ? 'ok' : q.alone?.cut || q.kept ? 'other' : 'short', near = state === 'short' && q.alone?.short, worth = q.kept ? c.worth || 0 : q.coded;
    return { items: q.info, changes: q.changes, total: q.total, cut: q.cut, auto: q.cut - worth, coded: worth, deal: q.deal, near: q.near, ...(deals?.quiet(at).length && { here: deals.quiet(at) }), ...(c.code && { coupon: { code: c.code, state, ...(c.why && { why: c.why }), ...(c.held && { held: true }), ...(c.deal && { deal: deals.shown(c.deal) }), ...(near && { near }) } }) };
  }
  const hashOf = (body, items) => createHash('sha256').update(JSON.stringify([body.eventId, items.map((i) => [i.skuId, i.qty]).sort((a, b) => a[0] - b[0])])).digest('hex');
  /** 这个键已经下过单就返回原订单。要放在暂停接单、限流等检查之前：重试一笔已成功的订单，任何时候都该拿到结果 */
  function replay(body) {
    const key = body.idempotencyKey;
    if (typeof key !== 'string' || !/^[\w-]{16,64}$/.test(key)) throw bad('缺少有效的 idempotencyKey');
    const dup = db.get('SELECT * FROM orders WHERE idempotency_key=?', key);
    if (!dup) return null;
    if (dup.request_hash !== hashOf(body, parseItems(body.items))) throw new HttpError(422, 'IDEMPOTENCY_MISMATCH', '这次提交与之前的订单不一致，请刷新购物车后重试');
    return { order: view(dup), replayed: true };
  }
  const LANGS = new Set(['zh-CN', 'zh-TW', 'en', 'ja']), langOf = (v) => (LANGS.has(v) ? v : 'zh-CN');
  function create(body, { visitorId = '', ipTag = '', maxPending = 0, maxPerIp = 0, maxQty = 99 } = {}) {
    const items = parseItems(body.items), label = text(body.customerLabel, '称呼', 20), mail = email(body.email, { required: false }); // 邮箱选填，不填就靠订单号找回
    if (!isId(body.eventId)) throw bad('还没选展会');
    return db.tx(() => {
      const dup = replay(body);
      if (dup) return dup;
      const e = events.mustOpen(body.eventId);
      const pending = (col, v) => db.get(`SELECT COUNT(*) n FROM orders WHERE status='pending' AND ${col}=?`, v).n;
      if (maxPending && visitorId && pending('visitor_id', visitorId) >= maxPending) throw new HttpError(429, 'TOO_MANY_PENDING', `最多同时有 ${maxPending} 笔待取订单，先取货或取消`);
      if (maxPerIp && ipTag && pending('ip_tag', ipTag) >= maxPerIp) throw new HttpError(429, 'TOO_MANY_PENDING', '这个网络的待取订单太多了，请找摊主');
      if (pending('event_id', e.id) >= MAX_PENDING) throw new HttpError(503, 'CODE_EXHAUSTED', '待取订单已满，请找摊主');
      const c = couponOf(body, e.id, visitorId), q = price(db, { items, eventId: e.id, maxQty, deals, coupon: c.deal });
      assertOk(q, body.seen, c.why);
      const now = Date.now();
      const id = Number(db.run(
        `INSERT INTO orders(order_no,event_id,pickup_code,watch_key,visitor_id,ip_tag,customer_label,email,total_amount,idempotency_key,request_hash,lang,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        newOrderNo(), e.id, newPickupCode(e.id), rand(16), visitorId, ipTag, label, mail, q.total, body.idempotencyKey, hashOf(body, items), langOf(body.lang), now, now).lastInsertRowid);
      writeItems(id, e.id, q); settle(id, c, q);
      log(id, '顾客', '下单', `${brief(id)}，${q.cut ? saidCut(c, q) + '，' : ''}${yuan(q.total)}`, now);
      return { order: view(byId(id)), replayed: false };
    });
  }

  /** 改单：场次不能换；邮箱不传就不动 */
  function update(orderNo, body, maxQty) {
    const items = parseItems(body.items), label = text(body.customerLabel, '称呼', 20), mail = body.email ? email(body.email) : null;
    return db.tx(() => {
      const o = mine(orderNo, body.pickupCode);
      mustPending(o);
      mustVersion(o, body.version);
      const c = couponOf(body, o.event_id, o.visitor_id, o), q = price(db, { items, eventId: o.event_id, old: itemsOf(o.id), maxQty, deals, oldCut: cutOf(o), coupon: c.deal });
      assertOk(q, body.seen, c.why);
      db.run('DELETE FROM order_items WHERE order_id=?', o.id);
      writeItems(o.id, o.event_id, q); settle(o.id, c, q);
      db.run('UPDATE orders SET customer_label=?, email=?, total_amount=?, version=version+1, updated_at=? WHERE id=?', label, mail ?? o.email, q.total, Date.now(), o.id);
      log(o.id, '顾客', '改单', `${brief(o.id)}，${q.coded && !c.held ? `优惠码 ${c.code}，` : ''}${yuan(o.total_amount)}→${yuan(q.total)}`);
      return view(byId(o.id));
    });
  }

  function cancelRow(o, by, note = '', who = '') {
    mustPending(o);
    const back = new Map();
    for (const l of itemsOf(o.id)) if (l.held) back.set(l.skuId, (back.get(l.skuId) || 0) - l.qty);
    moveStock(o.event_id, back); deals?.use(o.id, null);
    const now = Date.now();
    db.run("UPDATE orders SET status='cancelled', cancelled_at=?, cancel_by=?, note=?, updated_at=?, version=version+1 WHERE id=?", now, by, note, now, o.id); erp?.cap(o.event_id, back);
    log(o.id, who || (by === 'customer' ? '顾客' : '系统'), by === 'expired' ? '超时取消' : '取消', note);
    return view(byId(o.id));
  }
  const cancelByCustomer = (orderNo, code) => db.tx(() => cancelRow(mine(orderNo, code), 'customer'));

  /* ---------- 管理端操作。scope 为 null 表示不限展会，否则只能动列出的几场 ---------- */
  const inScope = (id, scope) => {
    const o = byId(id);
    if (scope && !scope.includes(o.event_id)) throw new HttpError(404, 'ORDER_NOT_FOUND', '订单不存在');
    return o;
  };
  const cancelByAdmin = (id, note, who, scope = null) => db.tx(() => cancelRow(inScope(id, scope), 'admin', text(note, '留言', 100), who));
  /** 某件没货了：从这笔订单里拿掉，写一句原因给顾客看。soldOut 时库存不退回，并把这一场标成售罄；全拿光了就等于取消 */
  const removeItem = (id, { skuId, note, soldOut = true, version }, who, scope = null) => db.tx(() => {
    const o = inScope(id, scope), why = text(note, '留言', 100);
    mustPending(o); mustVersion(o, version);
    const all = itemsOf(o.id), gone = all.filter((l) => l.skuId === skuId), left = all.filter((l) => l.skuId !== skuId);
    if (!gone.length) throw new HttpError(404, 'SKU_NOT_FOUND', '订单里没有这件商品');
    const told = `${gone[0].name} ${gone[0].spec} ×${gone.reduce((n, l) => n + l.qty, 0)}${why ? `：${why}` : ''}`;
    if (soldOut) events.markOut(o.event_id, skuId, true);
    const back = new Map(soldOut ? [] : [[skuId, -gone.filter((l) => l.held).reduce((n, l) => n + l.qty, 0)]]); moveStock(o.event_id, back);
    db.run('DELETE FROM order_items WHERE order_id=? AND sku_id=?', o.id, skuId); erp?.cap(o.event_id, back);
    log(o.id, who, '拿掉缺货', told);
    if (!left.length) return cancelRow(o, 'admin', told, who);
    const worth = (l) => l.reduce((n, x) => n + x.price * x.qty, 0), cut = worth(all) ? Math.round(cutOf(o, all) * worth(left) / worth(all) / 10) * 10 : 0; // 是我们没货，不是顾客不要：优惠按剩下的比例留着
    const was = cutOf(o, all), u = was > 0 && db.get('SELECT cut FROM coupon_uses WHERE order_id=?', o.id); if (u) db.run('UPDATE coupon_uses SET cut=? WHERE order_id=?', Math.min(cut, Math.round(u.cut * cut / was / 10) * 10), o.id);
    db.run('UPDATE orders SET total_amount=?, note=?, version=version+1, updated_at=? WHERE id=?', Math.max(0, worth(left) - cut), [o.note, told].filter(Boolean).join('\n').slice(-600), Date.now(), o.id);
    return view(byId(o.id));
  });
  const payOf = (v, must = false) => { if (v === undefined || v === '' ? must : !Object.hasOwn(PAY, v)) throw bad('选一下怎么收的款'); return v || ''; };
  /** 断网时记下的时间：三天内的才认 */
  const madeAt = (at, now, from = 0) => (Number.isInteger(at) && at >= from && at <= now && now - at < 3 * 864e5 ? at : now);
  /** 现场开单：路人当场付钱拿走，下单和取货一步完成。和网上预订扣同一份库存。
      late：断网时先记在店员设备上、现在补交的。东西和钱都已经交割了，所以一定要记下来：价格按当时看到的，库存不够就扣到 0，差的件数报出来 */
  function sell(b, { scope = null, boss = false, who = '', guess = false } = {}) {
    const items = parseItems(b.items), late = b.late === true, quick = b.quick === true && late, pay = payOf(b.pay, !quick && !guess); if (!isId(b.eventId)) throw bad('还没选展会');
    return db.tx(() => {
      const dup = replay(b); if (dup) return { ...dup, over: [] };
      const e = events.get(b.eventId), over = [], notes = [], now = Date.now(), at = late ? madeAt(b.at, now) : now; if (scope && !scope.includes(e.id)) throw new HttpError(404, 'EVENT_NOT_FOUND', '展会不存在或已被删除');
      if (!late && e.ended) throw new HttpError(409, 'EVENT_CLOSED', '这场已经结束，换一场');
      let q, c = couponOf(b, e.id, '');
      if (!late && c.why) throw new HttpError(409, 'COUPON_BAD', `优惠码${{ none: '不对', late: '过期了', early: '还没开始', event: '不能在这场用', full: '已经用完了' }[c.why]}，重新算一下总价`);
      if (late) { const x = b.code && deals?.byCode(b.code); c = x ? { coupon: x.id, code: x.code } : NONE; } // 东西已经交割了，码后来过期、用完也照实记
      if (!late) { q = price(db, { items, eventId: e.id, free: true, deals, coupon: c.deal }); assertOk(q); if (b.total === undefined && Number.isSafeInteger(b.seen) && b.seen !== q.total) throw new HttpError(409, 'PRICE_CHANGED', '价格刚刚变了，看一眼新的总价再收', { changes: [], total: q.total }); } else {
        const lines = [], deltas = new Map();
        for (const it of items) {
          const k = db.get('SELECT s.id, s.product_id, s.spec_name, s.price, s.image, p.name, p.images, CASE WHEN x.out_at>0 THEN x.was ELSE x.stock END AS stock, x.event_id IS NOT NULL AS here FROM skus s JOIN products p ON p.id=s.product_id LEFT JOIN event_skus x ON x.sku_id=s.id AND x.event_id=? WHERE s.id=?', e.id, it.skuId);
          if (!k) throw new HttpError(404, 'SKU_NOT_FOUND', '有商品规格已经不存在', { skuId: it.skuId });
          const base = { skuId: k.id, productId: k.product_id, name: k.name, spec: k.spec_name, image: k.image || JSON.parse(k.images)[0] || '', price: it.price }, held = k.here && k.stock !== null ? Math.min(it.qty, k.stock) : 0, short = k.here && k.stock !== null ? it.qty - held : 0;
          if (held) { lines.push({ ...base, qty: held, held: 1 }); deltas.set(k.id, held); } if (it.qty > held) lines.push({ ...base, qty: it.qty - held, held: 0 });
          if (short) over.push({ name: k.name, spec: k.spec_name, qty: short }); const cur = deals ? deals.price(k.product_id, k.price, k.id) : k.price; if (it.price !== cur) notes.push(`${k.name} ${k.spec_name} 按当时的价 ${yuan(it.price)}，现在是 ${yuan(cur)}`);
        }
        const sum = lines.reduce((n, l) => n + l.price * l.qty, 0), cut = Number.isSafeInteger(b.cut) && b.cut > 0 ? Math.min(b.cut, sum) : 0; if (quick) notes.push('忙时开单，收款方式收摊时分'); if (guess) notes.push('收摊倒推，不是当场开的'); q = { lines, deltas, cut, coded: c.coupon ? Math.min(cut, Number.isSafeInteger(b.coded) && b.coded > 0 ? b.coded : cut) : 0, total: sum - cut }; // 断网时已经按优惠收了钱，照实记
      }
      const total = b.total ?? q.total; if (!Number.isSafeInteger(total) || total < 0 || total > q.total) throw bad('改后的总价要在 0 和原价之间');
      if (total !== q.total) { if (!boss) throw bad('改价要场次负责人以上'); notes.unshift(`原价 ${yuan(q.total)}，改成 ${yuan(total)}`); }
      if (q.cut) notes.unshift(saidCut(c, q));
      if (over.length) notes.push('超卖 ' + over.map((x) => `${x.name} ${x.spec}×${x.qty}`).join('、')); if (at !== now) notes.push('断网时开的，后来补交');
      const id = Number(db.run("INSERT INTO orders(order_no,event_id,pickup_code,watch_key,total_amount,status,idempotency_key,request_hash,created_at,updated_at,picked_up_at,via,pay) VALUES(?,?,'----',?,?,'picked_up',?,?,?,?,?,'booth',?)", newOrderNo(), e.id, rand(16), total, b.idempotencyKey, hashOf(b, items), at, now, at, pay).lastInsertRowid);
      writeItems(id, e.id, q); settle(id, c, q); log(id, who, '现场开单', [`${brief(id)}，${yuan(total)}，${PAY[pay] || '没分收款方式'}`, ...notes].join('；'), at); if (guess) db.run("UPDATE orders SET customer_label='收摊倒推' WHERE id=?", id); erp?.sold(id, { who, quick });
      return { order: view(byId(id)), replayed: false, over };
    });
  }
  /** at：断网时先在店员设备上记下的取货时间，恢复后补交 */
  const pickup = (id, version, scope = null, at = 0, who = '', pay = '', { total, boss = true } = {}) => db.tx(() => {
    const o = inScope(id, scope);
    mustPending(o);
    mustVersion(o, version); // 顾客刚改过单时，不让店员按旧内容核销
    const now = Date.now(), when = madeAt(at, now, o.created_at), how = payOf(pay), got = total ?? o.total_amount, less = o.total_amount - got;
    if (!Number.isSafeInteger(got) || got < 0 || less < 0) throw bad('实收要在 0 和原价之间'); if (less && !boss) throw bad('改实收要场次负责人以上');
    if (less) { db.run('DELETE FROM round_offs WHERE order_id=?', id); db.run('INSERT INTO round_offs(order_id,amount) VALUES(?,?)', id, less); db.run('UPDATE orders SET total_amount=? WHERE id=?', got, id); } // 记下少收了多少，撤回取货时加回去
    db.run("UPDATE orders SET status='picked_up', picked_up_at=?, pay=?, updated_at=?, version=version+1 WHERE id=?", when, how, now, id);
    log(id, who, '收款取货', yuan(got) + (less ? `，原价 ${yuan(o.total_amount)}，少收 ${yuan(less)}` : '') + (how && `，${PAY[how]}`) + (when === now ? '' : '，断网时记下，后来补交'), when); erp?.sold(id, { who });
    return view(byId(id));
  });
  /** 误点“已取件”时撤回；原码若已被新订单占用则换一个新码 */
  const undoPickup = (id, scope = null, who = '', boss = true) => db.tx(() => {
    const o = inScope(id, scope);
    if (o.status !== 'picked_up') throw new HttpError(409, 'NOT_PICKED_UP', '只有已取件的订单可以撤回');
    if (o.via === 'booth' && !boss && Date.now() - o.updated_at > VOID_FOR) throw bad('开了超过半小时的，要场次负责人来作废'); // 钱已经收了，不能事后随便抹掉一笔
    if (o.via === 'booth') { // 现场开的单没有“待取”这回事：撤回就是作废，库存退回
      const back = new Map(), now = Date.now(); for (const l of itemsOf(o.id)) if (l.held) back.set(l.skuId, (back.get(l.skuId) || 0) - l.qty); moveStock(o.event_id, back); deals?.use(o.id, null);
      db.run("UPDATE orders SET status='cancelled', picked_up_at=NULL, cancelled_at=?, cancel_by='admin', updated_at=?, version=version+1 WHERE id=?", now, now, id); erp?.unsold(id, { who }); erp?.cap(o.event_id, back); log(id, who, '撤销开单', `${yuan(o.total_amount)}，件数已退回`);
      return { order: view(byId(id)), codeChanged: false, voided: true };
    }
    const less = db.get('SELECT amount FROM round_offs WHERE order_id=?', id)?.amount; if (less) { db.run('UPDATE orders SET total_amount=total_amount+? WHERE id=?', less, id); db.run('DELETE FROM round_offs WHERE order_id=?', id); }
    const taken = db.get("SELECT 1 FROM orders WHERE event_id=? AND pickup_code=? AND status='pending'", o.event_id, o.pickup_code);
    db.run("UPDATE orders SET status='pending', picked_up_at=NULL, pay='', archived_at=0, pending_since=?, pickup_code=?, updated_at=?, version=version+1 WHERE id=?",
      Date.now(), taken ? newPickupCode(o.event_id) : o.pickup_code, Date.now(), id);
    log(id, who, '撤回取货', taken ? '原取件码已被占用，换了新码' : ''); erp?.unsold(id, { who });
    return { order: view(byId(id)), codeChanged: !!taken };
  });
  const bulkCancel = (ids, note, who) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isId)) throw bad('一次最多取消 200 笔');
    return db.tx(() => [...new Set(ids)].map((id) => db.get("SELECT * FROM orders WHERE id=? AND status='pending'", id)).filter(Boolean).map((o) => cancelRow(o, 'admin', text(note, '留言', 100), who)));
  };

  /* ---------- 归档：结束了的收起来，平时的列表只剩要处理的 ---------- */
  const DONE = "status<>'pending'";
  const ids200 = (ids) => { if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isId)) throw bad('一次最多 200 笔'); return [...new Set(ids)]; };
  const archive = (ids, on, scope = null) => db.tx(() => ids200(ids).map((id) => inScope(id, scope)).filter((o) => o.status !== 'pending' && !!o.archived_at !== on)
    .reduce((n, o) => { db.run('UPDATE orders SET archived_at=? WHERE id=?', on ? Date.now() : 0, o.id); return n + 1; }, 0));
  /** 一次收起全部已取、已取消的；给了展会就只收那一场 */
  const archiveAll = (event, scope = null) => Number(db.run(`UPDATE orders SET archived_at=? WHERE ${DONE} AND archived_at=0${isId(event) ? ' AND event_id=' + event : ''}${scope ? ` AND event_id IN (${scope.map(Number).join(',') || '-1'})` : ''}`, Date.now()).changes);
  /** 结束满几天的自动归档。0 = 不自动 */
  const autoArchive = (days, now = Date.now()) => (days ? Number(db.run(`UPDATE orders SET archived_at=? WHERE id IN (SELECT id FROM orders INDEXED BY ix_orders_shelf WHERE ${DONE} AND archived_at=0 AND updated_at<? LIMIT 500)`, now, now - days * 864e5).changes) : 0);
  const wipe = (id) => { db.run('DELETE FROM round_offs WHERE order_id=?', id); db.run('DELETE FROM order_items WHERE order_id=?', id); db.run('DELETE FROM order_log WHERE order_id=?', id); db.run('DELETE FROM orders WHERE id=?', id); };
  /** 彻底删掉记录，测试单用。待取的不能删，先取消 */
  const remove = (ids) => db.tx(() => ids200(ids).map(byId).map((o) => { if (o.status === 'pending') throw new HttpError(409, 'STILL_PENDING', `${o.pickup_code} 还没取，先取消再删`); const v = view(o); erp?.unsold(o.id); wipe(o.id); db.run('DELETE FROM coupon_uses WHERE order_id=?', o.id); return v; }));
  /** 定时整理做到哪了：这之前的都弄好了，下次只看新的，不用每十分钟把全部订单翻一遍。每天、每次重启都从头核对一次，服务器时间调过也不会漏 */
  const tidied = { log: 0, mail: 0, at: 0 }, done = (k) => { const now = Date.now(); if (now < tidied.at || now - tidied.at > 864e5) Object.assign(tidied, { log: 0, mail: 0, at: now }); return tidied[k]; };
  /** 早就结束的订单，把一步一步的记录并成一条，省地方。关键的人、时间、动作都还在 */
  const squeeze = (before) => db.tx(() => {
    const rows = db.all(`SELECT o.id FROM orders o WHERE o.${DONE} AND o.updated_at>=? AND o.updated_at<? AND (SELECT COUNT(*) FROM order_log l WHERE l.order_id=o.id)>1 LIMIT 200`, done('log'), before);
    if (!rows.length) tidied.log = Math.max(tidied.log, before);
    const at = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    for (const { id } of rows) {
      const l = db.all('SELECT * FROM order_log WHERE order_id=? ORDER BY id', id), last = l.at(-1);
      db.run('DELETE FROM order_log WHERE order_id=?', id);
      db.run('INSERT INTO order_log(order_id,at,who,action,detail) VALUES(?,?,?,?,?)', id, last.at, '', '经过', l.map((x) => `${at.format(x.at).replace('/', '-')} ${x.who || '系统'} ${x.action}`).join(' → ').slice(0, 600));
    }
    return rows.length;
  });

  /* ---------- 维护 ---------- */
  /** 过期没取的自动取消、退回库存；每次最多 100 笔，不长时间占锁。
      有日期的展会多等一天再清，给摊主留出补点“已取件”的时间 */
  const expire = (now = Date.now()) => db.tx(() => {
    const ended = new Date(now + 288e5 - 864e5).toISOString().slice(0, 10), hours = rules().expireHours, before = hours ? now - hours * 36e5 : 0;
    return db.all(`SELECT o.* FROM orders o LEFT JOIN events e ON e.id=o.event_id WHERE o.status='pending' AND o.pending_since<?
      AND CASE WHEN COALESCE(e.ends_on,'')<>'' THEN e.ends_on<? ELSE o.created_at<? AND o.pending_since<? END ORDER BY o.id LIMIT 100`, now - 864e5, ended, before, before).map((o) => cancelRow(o, 'expired'));
  });
  /** 清理超过保存期的已结束订单，返回这一批删掉的数量 */
  const purge = (before) => db.tx(() => {
    const ids = db.all("SELECT id FROM orders WHERE created_at<? AND status<>'pending' ORDER BY created_at LIMIT 300", before);
    for (const { id } of ids) { wipe(id); db.run("UPDATE coupon_uses SET visitor='' WHERE order_id=?", id); } // 用过几次还要算数，只抹掉是谁
    return ids.length;
  });
  /** 订单结束一段时间后，抹掉邮箱：找回早就用不上了，留着只有泄露的风险。返回这一批抹了几笔 */
  /** 顾客要求删掉邮箱：只抹这一笔的，订单照常 */
  function dropMail(id, who) { if (!db.run("UPDATE orders SET email='', customer_label='' WHERE id=? AND email<>''", id).changes) throw bad('这笔订单没有邮箱'); log(id, who, '删除邮箱'); return view(db.get('SELECT * FROM orders WHERE id=?', id), { full: true }); }
  function forget(before) {
    const n = Number(db.run("UPDATE orders SET email='', customer_label='' WHERE id IN (SELECT id FROM orders WHERE email<>'' AND status<>'pending' AND updated_at>=? AND updated_at<? LIMIT 300)", done('mail'), before).changes);
    if (!n) tidied.mail = Math.max(tidied.mail, before); return n;
  }
  /** 用幂等键找回：顾客提交后刷新或断网，没看到结果时用 */
  function recover(key) {
    const o = typeof key === 'string' && db.get('SELECT * FROM orders WHERE idempotency_key=?', key);
    return o ? view(o) : null;
  }
  const lookup = (no) => view(byNo(no));
  /** 订单号和邮箱都对得上才给 */
  function byBoth(no, e) {
    const o = db.get('SELECT * FROM orders WHERE order_no=? AND email=?', tidyNo(no), email(e));
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', '订单号和邮箱对不上，核对一下');
    return view(o);
  }
  const contactOf = (id) => { const o = byId(id); return { email: o.email, lang: o.lang }; };
  return { link(x) { erp = x; }, recover, replay, quote, create, update, lookup, byEmail, hintsByEmail, byEmailAndCode, byBoth, contactOf, removeItem, cancelByCustomer, cancelByAdmin, pickup, sell, undoPickup, bulkCancel, archive, archiveAll, autoArchive, remove, squeeze, expire, purge, forget, dropMail, view };
}
