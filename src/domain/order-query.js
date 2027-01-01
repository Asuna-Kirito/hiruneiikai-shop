/* 后台的查询、统计、导出。条件都落在索引上，三年数据也只扫需要的部分；在报表线程里跑 */
import { isId } from '../lib/validate.js';
import { PAY } from './orders.js';
import { xlsx } from '../lib/xlsx.js';

const SORT = { new: 'o.id DESC', old: 'o.id ASC', high: 'o.total_amount DESC, o.id DESC', low: 'o.total_amount ASC, o.id DESC' };
const NAMES = { pending: '待取件', picked_up: '已取件', cancelled: '已取消' };
const like = (q) => q.replace(/[\\%_]/g, '\\$&');

export function createOrderQuery(db, view) {
  /** scope：取货员只能看到自己那几场；null 为不限 */
  function where({ q = '', status = '', shelf = '', from = 0, to = 0, product = 0, event = 0, scope = null }) {
    const w = [], a = [];
    q = q.trim();
    const Q = q.toUpperCase();
    if (/^\d{4}$/.test(q)) { w.push('o.pickup_code=?'); a.push(q); }
    else if (/^\d{6}(-[0-9A-Z]{0,6})?$/.test(Q)) { w.push('o.order_no>=? AND o.order_no<?'); a.push(Q, Q + '~'); }
    else if (/^[0-9A-Z]{6}$/.test(Q)) { w.push("(substr(o.order_no, 8)=? OR (o.customer_label<>'' AND o.customer_label=?))"); a.push(Q, q); }
    else if (q.includes('@')) { const e = q.toLowerCase(); w.push("o.email<>'' AND o.email>=? AND o.email<?"); a.push(e, e + '\uffff'); }
    else if (q) { w.push("((o.customer_label<>'' AND o.customer_label LIKE ? ESCAPE '\\') OR (o.email<>'' AND o.email LIKE ? ESCAPE '\\'))"); a.push('%' + like(q) + '%', like(q.toLowerCase()) + '%'); }
    if (Object.hasOwn(NAMES, status)) { w.push('o.status=?'); a.push(status); }
    if (shelf === '1') w.push('o.archived_at>0'); else if (shelf === '0') w.push('o.archived_at=0');
    if (from > 0) { w.push('o.created_at>=?'); a.push(from); }
    if (to > 0) { w.push('o.created_at<?'); a.push(to); }
    if (isId(event)) { w.push('o.event_id=?'); a.push(event); }
    if (scope) { w.push(`o.event_id IN (${scope.map(Number).join(',') || '-1'})`); }
    if (isId(product)) { w.push('o.id IN (SELECT order_id FROM order_items WHERE product_id=?)'); a.push(product); }
    return { sql: w.length ? 'WHERE ' + w.join(' AND ') : '', args: a };
  }
  function search(f) {
    const { sql, args } = where(f), size = 30, page = Math.min(Math.max(1, f.page || 1), 100000);
    const { n, sum } = db.get(`SELECT COUNT(*) n, COALESCE(SUM(o.total_amount),0) sum FROM orders o ${sql}`, ...args);
    const rows = db.all(`SELECT o.* FROM orders o ${sql} ORDER BY ${Object.hasOwn(SORT, f.sort) ? SORT[f.sort] : SORT.new} LIMIT ? OFFSET ?`, ...args, size, (page - 1) * size);
    const logs = Map.groupBy(rows.length ? db.all(`SELECT order_id, at, who, action, detail FROM order_log WHERE order_id IN (${rows.map((o) => o.id).join(',')}) ORDER BY id`) : [], (l) => l.order_id);
    return { orders: rows.map((o) => ({ ...view(o, { full: true }), log: (logs.get(o.id) || []).map(({ order_id, ...l }) => l), visitor: o.visitor_id.slice(0, 8), source: o.ip_tag.slice(0, 6) })), total: n, sum, page, pages: Math.ceil(n / size), stats: counts(f.scope, f.event), ...(f.shelf === '1' && !f.event && !f.q ? { folders: folders(f) } : {}) };
  }
  /** 归档按展会分成一个个文件夹：每场多少笔、收了多少 */
  function folders(f) {
    const { sql, args } = where({ ...f, q: '' });
    return db.all(`SELECT t.*, e.name, e.city, e.starts_on AS startsOn, e.ends_on AS endsOn FROM (SELECT o.event_id AS id, COUNT(*) n, SUM(o.status='picked_up') picked, SUM(o.status='cancelled') cancelled, SUM(CASE WHEN o.status='picked_up' THEN o.total_amount ELSE 0 END) got, MAX(o.id) last FROM orders o ${sql} GROUP BY o.event_id) t LEFT JOIN events e ON e.id=t.id ORDER BY t.last DESC LIMIT 200`, ...args);
  }
  /** 店员设备上留的待取名单，断网时查码用。只给取货需要的，不含邮箱 */
  function pending({ scope }) {
    const rows = db.all(`SELECT o.id, o.version, o.order_no, o.pickup_code, o.customer_label, o.total_amount, o.created_at, o.event_id, (SELECT name FROM events WHERE id=o.event_id) AS event FROM orders o WHERE o.status='pending'${only(scope, 0).replace('event_id', 'o.event_id')} ORDER BY o.id DESC LIMIT 3000`);
    const items = Map.groupBy(rows.length ? db.all("SELECT order_id, name, spec, qty FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE status='pending' AND id>=?) ORDER BY id", rows.at(-1).id) : [], (l) => l.order_id);
    return rows.map((o) => ({ id: o.id, version: o.version, orderNo: o.order_no, pickupCode: o.pickup_code, customerLabel: o.customer_label, totalAmount: o.total_amount, createdAt: o.created_at, status: 'pending', event: { id: o.event_id, name: o.event || '' }, items: (items.get(o.id) || []).map(({ name, spec, qty }) => ({ name, spec, qty })) }));
  }
  /** 每次产出 1000 行 CSV 和下一批的起点；last 为 0 表示开头，返回 0 表示结束 */
  function csv({ f, last }) {
    const time = (t) => (t ? new Date(t + 288e5).toISOString().slice(0, 19).replace('T', ' ') : '');
    // 以 = + - @ 开头的内容前面加 '，防止在 Excel 里被当成公式执行
    const line = (r) => r.map((v) => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }).join(',') + '\r\n';
    const head = last ? '' : '\ufeff' + line(['订单号', '取件码', '展会', '称呼', '邮箱', '状态', '商品明细', '总价(元)', '下单时间', '取件时间', '来源', '收款方式']);
    const { sql, args } = where(f);
    const rows = db.all(`SELECT o.*, (SELECT name FROM events WHERE id=o.event_id) AS event FROM orders o ${sql ? sql + ' AND' : 'WHERE'} o.id<? ORDER BY o.id DESC LIMIT 1000`, ...args, last || Number.MAX_SAFE_INTEGER);
    const items = rows.length ? Map.groupBy(db.all('SELECT order_id, name, spec, price, qty FROM order_items WHERE order_id BETWEEN ? AND ? ORDER BY id', rows.at(-1).id, rows[0].id), (l) => l.order_id) : new Map(); // 一次取回这批的全部明细，不逐单查
    return {
      text: head + rows.map((o) => line([o.order_no, o.pickup_code, o.event || '', o.customer_label, o.email, NAMES[o.status],
        (items.get(o.id) || []).map((l) => `${l.name}/${l.spec}×${l.qty}@${(l.price / 100).toFixed(2)}`).join('；'),
        (o.total_amount / 100).toFixed(2), time(o.created_at), time(o.picked_up_at), o.via === 'booth' ? '现场' : '网上', PAY[o.pay] || ''])).join(''),
      last: rows.length === 1000 ? rows.at(-1).id : 0,
    };
  }
  const only = (scope, event) => (isId(event) ? ` AND event_id=${event}` : '') + (scope ? ` AND event_id IN (${scope.map(Number).join(',') || '-1'})` : '');
  function counts(scope = null, event = 0) {
    const since = Math.floor((Date.now() + 288e5) / 864e5) * 864e5 - 288e5, at = only(scope, event); // 北京时间今天零点
    return {
      pending: db.get(`SELECT COUNT(*) n FROM orders WHERE status='pending'${at}`).n,
      done: db.get(`SELECT COUNT(*) n FROM orders WHERE archived_at=0 AND status<>'pending'${at}`).n,
      today: db.get(`SELECT COUNT(*) n FROM orders WHERE created_at>=? AND status<>'cancelled'${at}`, since).n,
      todayPicked: db.get(`SELECT COALESCE(SUM(total_amount),0) n FROM orders WHERE picked_up_at>=?${at}`, since).n,
    };
  }
  /** 好几天的展，按真正取货的那天看：每天取走多少单、收了多少、卖了哪些，还剩多少没取。看的是整场，不受时间范围影响 */
  function byDay(event, scope) {
    if (!isId(event) || (scope && !scope.includes(event))) return null;
    const e = db.get('SELECT starts_on, ends_on FROM events WHERE id=?', event); if (!e || !(e.ends_on > e.starts_on)) return null;
    const at = (b) => new Date(b * 864e5).toISOString().slice(0, 10), got = new Map(db.all("SELECT (picked_up_at+28800000)/86400000 b, COUNT(*) n, SUM(total_amount) amount FROM orders WHERE event_id=? AND status='picked_up' GROUP BY b", event).map((r) => [at(r.b), r]));
    const made = new Map(db.all("SELECT (created_at+28800000)/86400000 b, COUNT(*) n FROM orders WHERE event_id=? AND status<>'cancelled' GROUP BY b", event).map((r) => [at(r.b), r.n]));
    const sold = Map.groupBy(db.all("SELECT (o.picked_up_at+28800000)/86400000 b, i.name, i.spec, SUM(i.qty) qty, SUM(i.qty*i.price) amount FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.event_id=? AND o.status='picked_up' GROUP BY b, i.sku_id, i.name, i.spec ORDER BY qty DESC LIMIT 2000", event), (r) => at(r.b));
    const days = []; for (let t = Date.parse(e.starts_on); t <= Date.parse(e.ends_on) && days.length < 31; t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
    const all = [...new Set([...days, ...got.keys()])].sort(), left = db.get("SELECT COUNT(*) n, COALESCE(SUM(total_amount),0) amount FROM orders WHERE event_id=? AND status='pending'", event); // 展期外取走的也列出来，合计才对得上
    const need = db.all("SELECT i.name, i.spec, SUM(i.qty) qty FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.event_id=? AND o.status='pending' GROUP BY i.sku_id, i.name, i.spec ORDER BY qty DESC LIMIT 500", event);
    return { days: all.map((d) => ({ day: d, no: days.indexOf(d) + 1, made: made.get(d) || 0, picked: got.get(d)?.n || 0, got: got.get(d)?.amount || 0, sold: (sold.get(d) || []).map(({ name, spec, qty, amount }) => ({ name, spec, qty, amount })) })), left: { orders: left.n, due: left.amount, need } };
  }
  /** 统计区间内的走势和排行，按北京时间分桶 */
  function stats({ from, to, event = 0, scope = null }) {
    const hourly = to - from <= 2 * 864e5, step = hourly ? 36e5 : 864e5, at = only(scope, event), oat = at.replaceAll('event_id', 'o.event_id');
    const series = db.all(`SELECT (created_at+28800000)/${step} b, COUNT(*) orders, SUM(total_amount) amount FROM orders INDEXED BY ix_orders_time
      WHERE created_at>=? AND created_at<? AND status<>'cancelled'${at} GROUP BY b ORDER BY b`, from, to).map((r) => ({ at: r.b * step - 288e5, orders: r.orders, amount: r.amount }));
    const by = Object.fromEntries(db.all(`SELECT status, COUNT(*) n, SUM(total_amount) amount FROM orders INDEXED BY ix_orders_time WHERE created_at>=? AND created_at<?${at} GROUP BY status`, from, to).map((r) => [r.status, r]));
    const get = (k, f) => by[k]?.[f] || 0;
    const top = db.all(`SELECT t.*, (SELECT name FROM order_items WHERE product_id=t.productId ORDER BY order_id DESC LIMIT 1) AS name FROM (
      SELECT i.product_id AS productId, SUM(i.qty) qty, SUM(i.qty*i.price) amount FROM orders o INDEXED BY ix_orders_time CROSS JOIN order_items i ON i.order_id=o.id
      WHERE o.created_at>=? AND o.created_at<? AND o.status<>'cancelled'${oat} GROUP BY i.product_id ORDER BY qty DESC LIMIT 10) t`, from, to);
    const places = db.all(`SELECT t.*, e.name FROM (SELECT event_id, COUNT(*) orders, SUM(total_amount) amount FROM orders INDEXED BY ix_orders_time
      WHERE created_at>=? AND created_at<? AND status<>'cancelled'${at} GROUP BY event_id) t LEFT JOIN events e ON e.id=t.event_id ORDER BY t.orders DESC LIMIT 20`, from, to);
    // 每一场：下单、已取、待取、已收、待收。提货率 = 已取 ÷（已取 + 待取）
    const shows = db.all(`SELECT t.*, e.name, e.city, e.starts_on AS startsOn, e.ends_on AS endsOn FROM (SELECT event_id AS id, SUM(status<>'cancelled') orders, SUM(status='picked_up') picked, SUM(status='picked_up' AND via='booth') booth, SUM(status='pending') pending, SUM(status='cancelled') cancelled,
      SUM(CASE WHEN status='picked_up' THEN total_amount ELSE 0 END) got, SUM(CASE WHEN status='pending' THEN total_amount ELSE 0 END) due FROM orders INDEXED BY ix_orders_time WHERE created_at>=? AND created_at<?${at} GROUP BY event_id) t LEFT JOIN events e ON e.id=t.id ORDER BY t.pending>0 DESC, t.orders DESC LIMIT 50`, from, to);
    const wait = db.get(`SELECT AVG(picked_up_at-created_at) n FROM orders INDEXED BY ix_orders_time WHERE created_at>=? AND created_at<? AND status='picked_up' AND picked_up_at>created_at${at}`, from, to).n; // 现场开的单当场就拿走，不算进等待
    // 对账：按收钱那天算，不是下单那天
    const till = db.all(`SELECT pay, via, COUNT(*) n, SUM(total_amount) amount FROM orders WHERE picked_up_at>=? AND picked_up_at<?${at} GROUP BY pay, via`, from, to);
    const orders = get('pending', 'n') + get('picked_up', 'n'), amount = get('pending', 'amount') + get('picked_up', 'amount');
    return {
      hourly, step, till, series, top, places, shows, byDay: byDay(event, scope), orders, amount, picked: get('picked_up', 'n'), pickedAmount: get('picked_up', 'amount'), pending: get('pending', 'n'),
      cancelled: get('cancelled', 'n'), average: orders ? Math.round(amount / orders) : 0, waitMs: Math.round(wait || 0),
    };
  }
  /** 从哪天到哪天（北京时间），每天下单了什么、取走了什么、收了多少。没动静的日子不给。账本用 */
  function daybook({ from, to }) {
    const a = Date.parse(from + 'T00:00:00+08:00'), z = Date.parse(to + 'T00:00:00+08:00') + 864e5, out = {}, by = (c) => `(o.${c}+28800000)/86400000`, on = (b) => (out[new Date(b * 864e5).toISOString().slice(0, 10)] ??= { made: { ev: {}, hours: {}, items: [] }, sold: { ev: {}, pay: {}, items: [] } });
    const items = (c, ok) => db.all(`SELECT ${by(c)} b, o.event_id AS event, i.sku_id AS sku, MAX(i.product_id) AS product, MAX(i.name) AS name, MAX(i.spec) AS spec, SUM(i.qty) AS qty, COUNT(DISTINCT o.id) AS orders, SUM(i.qty*i.price) AS amount FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.${c}>=? AND o.${c}<? AND ${ok} GROUP BY b, o.event_id, i.sku_id ORDER BY qty DESC`, a, z);
    for (const r of db.all(`SELECT ${by('created_at')} b, o.event_id AS event, SUM(o.status<>'cancelled') AS n, SUM(CASE WHEN o.status<>'cancelled' THEN o.total_amount ELSE 0 END) AS amount, SUM(o.status='cancelled') AS gone FROM orders o WHERE o.created_at>=? AND o.created_at<? GROUP BY b, o.event_id`, a, z)) on(r.b).made.ev[r.event] = { n: Number(r.n), amount: Number(r.amount), off: Number(r.gone) };
    for (const r of db.all("SELECT (o.created_at+28800000)/3600000 h, COUNT(*) AS n FROM orders o WHERE o.created_at>=? AND o.created_at<? AND o.status<>'cancelled' GROUP BY h", a, z)) on(Math.floor(r.h / 24)).made.hours[r.h % 24] = r.n;
    for (const { b, ...r } of items('created_at', "o.status<>'cancelled'")) on(b).made.items.push({ ...r, qty: Number(r.qty), amount: Number(r.amount) });
    for (const r of db.all(`SELECT ${by('picked_up_at')} b, o.event_id AS event, o.pay, o.via, COUNT(*) AS n, SUM(o.total_amount) AS amount FROM orders o WHERE o.picked_up_at>=? AND o.picked_up_at<? AND o.status='picked_up' GROUP BY b, o.event_id, o.pay, o.via`, a, z)) { const s = on(r.b).sold, e = (s.ev[r.event] ??= { n: 0, booth: 0, got: 0 }); const amount = Number(r.amount); e.n += r.n; e.got += amount; if (r.via === 'booth') e.booth += r.n; s.pay[r.pay] = (s.pay[r.pay] || 0) + amount; }
    for (const { b, ...r } of items('picked_up_at', "o.status='picked_up'")) on(b).sold.items.push({ ...r, qty: Number(r.qty), amount: Number(r.amount) });
    return out;
  }
  /** 操作记录的 Excel。who 是登录名，空着就是所有人；每页最多 5 万行 */
  function book({ who = '' }) {
    const time = (t) => new Date(t + 288e5).toISOString().slice(0, 19).replace('T', ' '), since = Date.now() - 90 * 864e5, MAX = 50000;
    const names = new Map(db.all('SELECT username, name FROM users').map((u) => [u.username, u.name])), one = who && (names.get(who) || who); // 订单经过里记的是名字，操作记录里是登录名
    const ops = db.all(`SELECT at, who, action, detail, times FROM audit WHERE at>?${who ? ' AND who=?' : ''} ORDER BY id DESC LIMIT ${MAX}`, since, ...(who ? [who] : []));
    const did = db.all(`SELECT l.at, l.who, l.action, l.detail, o.order_no, o.total_amount, (SELECT name FROM events WHERE id=o.event_id) AS event FROM order_log l JOIN orders o ON o.id=l.order_id WHERE l.at>? AND l.who NOT IN ('', '顾客')${who ? ' AND l.who IN (?,?)' : ''} ORDER BY l.id DESC LIMIT ${MAX}`, since, ...(who ? [who, one] : []));
    const odd = who ? [] : db.all(`SELECT at, kind, detail, times FROM faults WHERE at>? ORDER BY id DESC LIMIT ${MAX}`, since);
    return xlsx([
      { name: '操作记录', widths: [20, 16, 14, 18, 60, 8], rows: [['时间', '登录名', '名字', '做了什么', '内容', '次数'], ...ops.map((x) => [time(x.at), x.who || '系统', names.get(x.who) || '', x.action, x.detail, x.times])] },
      { name: '订单经手', widths: [20, 16, 14, 18, 24, 12, 50], rows: [['时间', '谁', '做了什么', '订单号', '展会', '金额(元)', '内容'], ...did.map((x) => [time(x.at), x.who, x.action, x.order_no, x.event || '', x.total_amount / 100, x.detail])] },
      ...(who ? [] : [{ name: '异常', widths: [20, 20, 90, 8], rows: [['最近一次', '类型', '内容', '次数'], ...odd.map((x) => [time(x.at), x.kind, x.detail, x.times])] }]),
    ]);
  }
  return { search, stats, csv, pending, book, daybook };
}
