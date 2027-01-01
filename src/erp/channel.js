/* 网店和账单：表格拖进来 → 第一次自己对一次列，以后记住 → 认商品 → 减货、记平台欠款。
   没有真实的导出文件，所以列名不写死，只按常见的叫法先猜一遍。买家的名字、电话、地址一概不读进来 */
import { createHash } from 'node:crypto';
import { bad, HttpError } from '../lib/http.js';
import { int, isId, list, text, today } from '../lib/validate.js';
import { split } from './stock.js';

export const CHANNELS = { taobao: '淘宝', pdd: '拼多多', other: '其他网店' }, SOURCES = { wechat: '微信', alipay: '支付宝' };
/** 要的每一列：叫法、是不是必须 */
export const FIELDS = {
  order: { no: ['订单号', true, /订单编号|订单号|主订单编号/], name: ['商品名', true, /^(商品|宝贝)?(标题|名称)$|商品标题|宝贝标题|商品名称|^商品$/], spec: ['规格', false, /规格|商品属性|SKU名|颜色分类/i], code: ['商家编码', false, /商家编码|外部编码|货号|商家SKU/i], qty: ['件数', true, /数量|件数|购买数/], amount: ['这一行实付', true, /买家实际支付金额|实付|实收|商家实收|用户实付/], state: ['订单状态', false, /订单状态|交易状态/], refund: ['退款金额', false, /退款金额/], refunded: ['退款状态', false, /退款状态|售后状态/], fee: ['手续费', false, /手续费|服务费|佣金/], ship: ['邮费', false, /运费|邮费/], at: ['付款时间', true, /付款时间|支付时间|成交时间|创建时间|确认时间/], track: ['快递单号', false, /快递单号|物流单号|运单号/] },
  bill: { no: ['交易单号', true, /交易单号|交易号|流水号|订单号/], at: ['时间', true, /交易时间|付款时间|创建时间|时间/], amount: ['金额', true, /^金额|交易金额|收入/], way: ['收还是支', false, /收\/支|收支|资金流向/], state: ['状态', false, /状态/], kind: ['类型', false, /交易类型|交易分类|业务类型/] },
};
const PRIVATE = /买家|收件|收货|姓名|电话|手机|地址|昵称|会员|对方|身份证|旺旺|支付宝账[号户]|留言|备注/;
/** 猜哪一列是什么。带买家信息的列名不猜，界面上也标出来 */
export function guessCols(kind, head, saved = {}) { const out = {}, used = new Set(); for (const k of Object.keys(FIELDS[kind])) if (saved[k] && head.includes(saved[k])) { out[k] = saved[k]; used.add(saved[k]); } for (const [k, [, , re]] of Object.entries(FIELDS[kind])) if (!out[k]) { const h = head.find((x) => !used.has(x) && (!PRIVATE.test(x) || /买家实际支付|买家应付/.test(x)) && re.test(x)); if (h) { out[k] = h; used.add(h); } } return out; }
/** "¥1,234.50" → 分 */
export const fen = (v) => { const s = String(v ?? '').replace(/[¥￥,\s元]/g, ''), m = /^([-+]?)(\d{1,9})(?:\.(\d+))?$/.exec(s); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 100 + Math.round(Number(('0.' + (m[3] || '0'))) * 100)) : NaN; };
export const timeOf = (v) => { const s = String(v || '').trim().replace(/[年月/.]/g, '-').replace(/日/g, ' ').replace(/\s+/g, ' '), m = /^(20\d\d)-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d\d)(?::(\d\d))?)?/.exec(s); if (!m) return NaN; const p = (x, d = '00') => String(x ?? d).padStart(2, '0'); return Date.parse(`${m[1]}-${p(m[2])}-${p(m[3])}T${p(m[4])}:${p(m[5])}:${p(m[6])}+08:00`); };
/** 订单状态：付了没、发了没、关了没 */
const stateOf = (v, back) => (/待付款|等待买家付款|未付款|未支付/.test(v) ? 'unpaid' : /关闭|取消/.test(v) || (/退款成功|已退款|全额退款/.test(back) && /待发货|未发货|等待卖家发货/.test(v)) ? 'closed' : /待发货|未发货|等待卖家发货|等待发货/.test(v) ? 'wait' : 'sent');

/** 把表格的每一行整理成订单、账单。在后台线程里跑，几千行也不卡 */
export function parseOrders({ head, rows }, cols) {
  const at = Object.fromEntries(Object.entries(cols).map(([k, h]) => [k, head.indexOf(h)])), get = (r, k) => (at[k] >= 0 ? r[at[k]] ?? '' : ''), by = new Map(), wrong = [];
  rows.forEach((r, i) => {
    const no = get(r, 'no').replace(/[^\w-]/g, '').slice(0, 64), qty = Number(get(r, 'qty')), amount = fen(get(r, 'amount') || 0), t = timeOf(get(r, 'at')), state = stateOf(get(r, 'state'), get(r, 'refunded')); if (!no) return; if (/^\d(\.\d+)?E\+?\d+$/i.test(get(r, 'no'))) return wrong.push([i + 2, '订单号变成了科学计数，用原来的文件导']); if (state === 'unpaid') return;
    if (!Number.isInteger(qty) || qty < 1 || qty > 99999) return wrong.push([i + 2, '件数看不懂']); if (Number.isNaN(amount) || amount < 0) return wrong.push([i + 2, '金额看不懂']); if (Number.isNaN(t)) { if (state === 'closed') return; return wrong.push([i + 2, '时间看不懂']); } const zero = (v) => { const n = fen(v || 0); return Number.isNaN(n) ? 0 : Math.abs(n); };
    const o = by.get(no) || { no, at: t, state, lines: [], refund: 0, fee: 0, ship: 0, track: get(r, 'track').replace(/[^\w-]/g, '').slice(0, 60) }; if (!by.has(no)) by.set(no, o); o.lines.push({ name: (get(r, 'name') || '没写商品名').slice(0, 190), spec: get(r, 'spec').slice(0, 190), code: get(r, 'code').slice(0, 60), qty, amount }); o.refund += zero(get(r, 'refund')); o.fee += zero(get(r, 'fee')); o.ship = Math.max(o.ship, zero(get(r, 'ship'))); if (state === 'wait') o.state = 'wait';
  }); return { orders: [...by.values()], wrong: wrong.slice(0, 50), bad: wrong.length };
}
export function parseBills({ head, rows }, cols) {
  const at = Object.fromEntries(Object.entries(cols).map(([k, h]) => [k, head.indexOf(h)])), get = (r, k) => (at[k] >= 0 ? r[at[k]] ?? '' : ''), out = [], wrong = [];
  rows.forEach((r, i) => { const no = get(r, 'no').replace(/[^\w-]/g, '').slice(0, 90); let n = fen(get(r, 'amount')); const t = timeOf(get(r, 'at')), way = get(r, 'way'), state = get(r, 'state'); if (!no) return; if (Number.isNaN(n) || Number.isNaN(t)) return wrong.push([i + 2, '金额或时间看不懂']); if (/关闭|失败/.test(state) || (way && /不计|中性|^\/$/.test(way))) return; if (/支出|^支$/.test(way)) n = -Math.abs(n); if (n) out.push({ no, at: t, amount: n, kind: PRIVATE.test(get(r, 'kind')) ? '' : get(r, 'kind').slice(0, 40) }); });
  return { bills: out, wrong: wrong.slice(0, 50), bad: wrong.length };
}

export function createChannel(db, { conf, ops, stock, money, sale }) {
  const keyOf = (l) => createHash('sha256').update([l.name, l.spec, l.code || ''].join('\n')).digest('hex').slice(0, 40);
  const chOf = (c) => { if (!Object.hasOwn(CHANNELS, c)) throw bad('选一下是哪个网店'); return c; }, row = (id) => (isId(id) && db.get('SELECT * FROM ch_orders WHERE id=?', id)) || (() => { throw new HttpError(404, 'NOT_FOUND', '没有这笔网店订单'); })();
  /** 平台还欠我们多少：一直往上加的一笔应收，到账了再减 */
  const dueOf = (c) => money.running('channel', Object.keys(CHANNELS).indexOf(c) + 1, { dir: 'in', kind: 'platform', title: CHANNELS[c] + '还没到账' });
  /** 第一次见到的商品：商家编码和货号一样就自动对上，名字规格完全一样的也对上 */
  function mapOf(c, l) {
    const k = keyOf(l), m = db.get('SELECT * FROM ch_maps WHERE channel=? AND k=?', c, k); if (m) return m; let it = l.code && db.get('SELECT id FROM wh_items WHERE code=? AND off=0', l.code.toUpperCase()); if (!it) { const same = db.all('SELECT id FROM wh_items WHERE name=? AND spec=? AND off=0 LIMIT 2', l.name, l.spec); it = same.length === 1 ? same[0] : null; }
    return db.get('SELECT * FROM ch_maps WHERE id=?', Number(db.run('INSERT INTO ch_maps(channel,k,name,spec,item_id,updated_at) VALUES(?,?,?,?,?,?)', c, k, l.name, l.spec, it?.id || 0, Date.now()).lastInsertRowid));
  }
  /** 记一笔：减总仓的货，平台欠我们多少。没对上商品的先不记，对上以后自动补 */
  function post(id, who) {
    if (!conf.active()) return false; const o = row(id); if (o.op_id || o.state === 'closed' || o.at < conf.get().opened) return false; const ls = db.all('SELECT l.*, m.item_id, m.qty AS each_qty, m.skip FROM ch_lines l JOIN ch_maps m ON m.id=l.map_id WHERE l.order_id=? ORDER BY l.line_no', id); if (ls.some((l) => !l.item_id && !l.skip)) return false;
    const c = o.channel, due = dueOf(c), goods = ls.filter((l) => !l.skip), sum = goods.reduce((n, l) => n + l.amount, 0);
    const r = ops.run({ kind: 'online', ref: ['ch', id], channel: c, at: o.at, who, note: o.no }, (op) => {
      if (goods.length) sale.post(op, { lines: goods.map((l) => ({ item: stock.itemBy(l.item_id), qty: l.qty * l.each_qty, net: l.amount })), place: stock.main(), into: { due }, channel: c });
      if (goods.length && o.refund) { const st = sale.track(op.data.lines), { did } = sale.step(st, { amount: o.refund }); did.forEach((d, i) => d.cash && sale.back(op, st[i].rec, { qty: 0, place: stock.main(), sales: d.cash })); op.data.shared = sale.claw(op, st).done; } // 平台已经退掉的那部分，分出去的也少给
      const rest = o.paid - sum; if (rest) op.fin({ due, amount: rest, cat: rest === o.ship ? 'post_in' : 'other' }); if (o.fee) op.fin({ due, amount: -o.fee, cat: 'fee' }); if (o.refund) op.fin({ due, amount: -o.refund, cat: 'refund' });
    }); db.run('UPDATE ch_orders SET op_id=? WHERE id=?', r.id, id); return true;
  }
  const unpost = (o, who) => { if (!o.op_id) return; if (db.get("SELECT 1 FROM af_refunds WHERE ref_kind='ch' AND ref_id=? AND state='done'", o.id)) throw bad(`订单 ${o.no} 有售后，先撤售后`); ops.undo(o.op_id, { who, force: true }); db.run('UPDATE ch_orders SET op_id=0 WHERE id=?', o.id); };
  /** 存一批订单。平台 + 订单号认同一笔：一样的跳过，变了的（发货、退款）冲掉重记。一次几十笔，中间让别人开单 */
  function put(c, batch, orders, who) {
    return db.tx(() => { let added = 0, changed = 0; for (const x of orders) {
      const sum = x.lines.reduce((n, l) => n + l.amount, 0), v = { paid: sum, refund: Math.min(x.refund, sum), ship: x.ship, fee: x.fee }, hash = createHash('sha256').update(JSON.stringify([x.state, v, x.at, x.lines])).digest('hex').slice(0, 40), old = db.get('SELECT * FROM ch_orders WHERE channel=? AND no=?', c, x.no); if (old?.hash === hash) { if (x.track && !old.track) db.run('UPDATE ch_orders SET track=? WHERE id=?', x.track, old.id); continue; }
      if (old && db.get("SELECT 1 FROM af_refunds WHERE ref_kind='ch' AND ref_id=? AND state='done'", old.id)) continue; // 已经手工做过售后的，以手工的为准
      let id = old?.id; if (old) { unpost(old, who); db.run('DELETE FROM ch_lines WHERE order_id=?', id); db.run('UPDATE ch_orders SET state=?,paid=?,refund=?,ship=?,fee=?,day=?,at=?,track=?,hash=?,updated_at=? WHERE id=?', x.state, v.paid, v.refund, v.ship, v.fee, today(x.at), x.at, x.track || old.track, hash, Date.now(), id); changed++; }
      else { id = Number(db.run('INSERT INTO ch_orders(channel,no,state,paid,refund,ship,fee,day,at,batch_id,track,hash,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', c, x.no, x.state, v.paid, v.refund, v.ship, v.fee, today(x.at), x.at, batch, x.track, hash, Date.now()).lastInsertRowid); added++; }
      x.lines.forEach((l, i) => db.run('INSERT INTO ch_lines(order_id,line_no,map_id,name,spec,qty,amount) VALUES(?,?,?,?,?,?,?)', id, i + 1, mapOf(c, l).id, l.name, l.spec, l.qty, l.amount)); post(id, who);
    } db.run('UPDATE ch_batches SET added=added+?, changed=changed+? WHERE id=?', added, changed, batch); return { added, changed }; });
  }
  const batch = (c, kind, name, n, who) => Number(db.run('INSERT INTO ch_batches(channel,kind,name,rows_n,who,created_at) VALUES(?,?,?,?,?,?)', c, kind, String(name).slice(0, 150), n, who, Date.now()).lastInsertRowid);
  const batches = () => db.all('SELECT * FROM ch_batches ORDER BY id DESC LIMIT 60').map((b) => ({ id: b.id, channel: b.channel, kind: b.kind, name: b.name, rows: b.rows_n, added: b.added, changed: b.changed, state: b.state, who: b.who, at: b.created_at }));
  /** 整批撤回：这批新加的订单全部冲掉、删掉；只是被它更新过的不动 */
  function undoBatch(id, who) {
    return db.tx(() => { const b = db.get('SELECT * FROM ch_batches WHERE id=?', id); if (!b) throw bad('没有这一批'); if (b.state === 'undone') return b; if (b.kind === 'bill') { if (db.get("SELECT 1 FROM fin_bills WHERE batch_id=? AND state='made' LIMIT 1", id)) throw bad('这批账单里有补记过的，先撤补记'); db.run('DELETE FROM fin_bills WHERE batch_id=?', id); }
      else { const l = db.all('SELECT * FROM ch_orders WHERE batch_id=?', id), sent = l.find((o) => o.sent_at); if (sent) throw bad(`订单 ${sent.no} 已经标过发货，不能整批撤`); for (const o of l) { unpost(o, who); db.run('DELETE FROM ch_lines WHERE order_id=?', o.id); db.run('DELETE FROM ch_orders WHERE id=?', o.id); } } db.run("UPDATE ch_batches SET state='undone' WHERE id=?", id); return b; });
  }
  /* ---------- 商品对应 ---------- */
  const maps = (c = '') => db.all(`SELECT m.*, (SELECT COUNT(*) FROM ch_lines l WHERE l.map_id=m.id) AS used FROM ch_maps m${c ? ' WHERE m.channel=?' : ''} ORDER BY m.item_id>0 OR m.skip>0, m.id DESC LIMIT 1000`, ...(c ? [c] : [])).map((m) => ({ id: m.id, channel: m.channel, name: m.name, spec: m.spec, item: m.item_id, qty: m.qty, skip: !!m.skip, used: m.used }));
  /** 对上了：还没记过的订单跟着补记。以前已经记过的，也按新的重记 */
  function saveMap(id, b, who) {
    return db.tx(() => { const m = db.get('SELECT * FROM ch_maps WHERE id=?', id); if (!m) throw bad('没有这一条'); const item = b.skip === true ? 0 : stock.itemBy(b.item).id, qty = int(b.qty ?? 1, '一份几件', 1, 9999); db.run('UPDATE ch_maps SET item_id=?, qty=?, skip=?, updated_at=? WHERE id=?', item, qty, b.skip === true ? 1 : 0, Date.now(), id);
      const l = db.all('SELECT DISTINCT o.* FROM ch_orders o JOIN ch_lines l ON l.order_id=o.id WHERE l.map_id=? LIMIT 3000', id); let n = 0; for (const o of l) { if (o.op_id) { if (db.get("SELECT 1 FROM af_refunds WHERE ref_kind='ch' AND ref_id=? AND state='done'", o.id)) continue; unpost(o, who); } if (post(o.id, who)) n++; } return n; });
  }
  /** 开账、打开开关以后，把等着的补上 */
  const catchUp = () => { let n = 0; for (const o of db.all("SELECT id FROM ch_orders o WHERE o.op_id=0 AND o.state<>'closed' AND o.at>=? AND NOT EXISTS (SELECT 1 FROM ch_lines l JOIN ch_maps m ON m.id=l.map_id WHERE l.order_id=o.id AND m.item_id=0 AND m.skip=0) LIMIT 200", conf.get().opened)) if (db.tx(() => post(o.id, '系统补记'))) n++; return n; };
  /* ---------- 订单和发货 ---------- */
  const view = (o, ls) => ({ id: o.id, channel: o.channel, no: o.no, state: o.state, paid: o.paid, refund: o.refund, ship: o.ship, fee: o.fee, day: o.day, at: o.at, track: o.track, sent: o.sent_at, booked: !!o.op_id, lines: ls.map((l) => ({ name: l.name, spec: l.spec, qty: l.qty, amount: l.amount, map: l.map_id, item: l.item_id, each: l.each_qty, skip: !!l.skip, direct: l.tk === 'direct' })) });
  const withLines = (rows) => { const by = Map.groupBy(rows.length ? db.all(`SELECT l.*, m.item_id, m.qty AS each_qty, m.skip, t.kind AS tk FROM ch_lines l JOIN ch_maps m ON m.id=l.map_id LEFT JOIN wh_items i ON i.id=m.item_id LEFT JOIN st_terms t ON t.id=i.term_id WHERE l.order_id IN (${rows.map((o) => o.id).join(',')}) ORDER BY l.line_no`) : [], (l) => l.order_id); return rows.map((o) => view(o, by.get(o.id) || [])); };
  function orders({ channel = '', state = '', q = '', before = Number.MAX_SAFE_INTEGER } = {}) { const w = ['o.id<?'], a = [before]; if (Object.hasOwn(CHANNELS, channel)) { w.push('o.channel=?'); a.push(channel); } if (state === 'todo') w.push("o.op_id=0 AND o.state<>'closed'"); else if (['wait', 'sent', 'closed'].includes(state)) { w.push('o.state=?'); a.push(state); } if (q) { w.push('o.no LIKE ?'); a.push('%' + q.replace(/[%_\\]/g, '') + '%'); } const l = db.all(`SELECT o.* FROM ch_orders o WHERE ${w.join(' AND ')} ORDER BY o.id DESC LIMIT 51`, ...a); return { orders: withLines(l.slice(0, 50)), more: l.length > 50 }; }
  /** 发货清单：合在一起要拿哪些货，再按单分；直发的单独列出来给工厂 */
  function picking() {
    const all = withLines(db.all("SELECT * FROM ch_orders WHERE state='wait' AND sent_at=0 ORDER BY at LIMIT 500")), by = new Map(), ours = [], factory = [];
    for (const o of all) { const a = o.lines.filter((l) => !l.direct && !l.skip), b = o.lines.filter((l) => l.direct); if (a.length) ours.push({ ...o, lines: a }); if (b.length) factory.push({ ...o, lines: b }); for (const l of a) if (l.item) for (const x of stock.expand({ item: stock.itemBy(l.item), qty: l.qty * l.each, net: 0 })) { const y = by.get(x.item.id) || { item: x.item.id, code: x.item.code, name: x.item.name, spec: x.item.spec, image: x.item.image, box: x.item.box, qty: 0 }; y.qty += x.qty; by.set(x.item.id, y); } }
    const main = stock.main(); return { take: [...by.values()].map((x) => ({ ...x, have: stock.qtyAt(x.item, main) })).sort((a, b) => a.box.localeCompare(b.box, 'zh') || a.name.localeCompare(b.name, 'zh')), orders: ours, factory };
  }
  /** 标成发了。包材、快递费记到这一单 */
  function ship(l, who) { return db.tx(() => { let n = 0; for (const x of list(l, '订单', 500)) { const o = row(x.id); if (o.sent_at) continue; db.run("UPDATE ch_orders SET state='sent', sent_at=?, track=? WHERE id=?", Date.now(), text(x.track, '快递单号', 40).replace(/[^\w-]/g, '') || o.track, o.id); n++; const post1 = int(x.post ?? 0, '快递费', 0, 1e7), pack = int(x.pack ?? 0, '包材', 0, 1e7); if ((post1 || pack) && conf.active()) { const account = money.must(x.account).id; ops.run({ kind: 'ship', ref: ['ship', o.id], channel: o.channel, who, note: o.no }, (op) => { op.fin({ account, amount: -post1, cat: 'post' }); op.fin({ account, amount: -pack, cat: 'pack' }); }); } } return n; }); }
  /** 平台的钱到账了 */
  function payout(c, b, who) { chOf(c); const n = money.amount(b.amount), account = money.must(b.account).id; return db.tx(() => ops.run({ k: b.k && 'payout:' + b.k, kind: 'payout', channel: c, ref: ['channel', Object.keys(CHANNELS).indexOf(c) + 1], who, note: CHANNELS[c] + '到账' }, (o) => { const due = dueOf(c); o.fin({ account, amount: n, cat: 'due' }); o.fin({ due, amount: -n, cat: 'due' }); })); }
  const owes = () => Object.keys(CHANNELS).map((c, i) => { const d = db.get("SELECT id FROM fin_dues WHERE ref_kind='channel' AND ref_id=? AND closed=0 ORDER BY id DESC LIMIT 1", i + 1); return { channel: c, name: CHANNELS[c], left: d ? money.owed(d.id) : 0 }; });

  /* ---------- 微信、支付宝账单：和记下的收款自动配对 ---------- */
  function putBills(source, batchId, bills) { return db.tx(() => { let n = 0; for (const b of bills) n += Number(db.run('INSERT OR IGNORE INTO fin_bills(batch_id,source,no,at,amount,kind) VALUES(?,?,?,?,?,?)', batchId, source, b.no, b.at, b.amount, b.kind).changes); db.run('UPDATE ch_batches SET added=added+? WHERE id=?', n, batchId); return n; }); }
  /** 金额一样、前后十分钟内、收款方式对得上（或者没分方式）的，算同一笔。一对一，离得最近的先配 */
  function match(source) {
    return db.tx(() => {
      const bills = db.all("SELECT * FROM fin_bills WHERE source=? AND state='' AND amount>0 ORDER BY at LIMIT 5000", source); if (!bills.length) return 0; const from = bills[0].at - 6e5, to = bills.at(-1).at + 6e5;
      const used = new Set(db.all("SELECT ref_id AS id FROM fin_bills WHERE ref_kind='order' AND at>=? AND at<=?", from - 864e5, to + 864e5).map((x) => x.id)), rows = db.all("SELECT id, picked_up_at AS at, total_amount AS amount, event_id AS event, pay FROM orders WHERE status='picked_up' AND picked_up_at>=? AND picked_up_at<=? AND (pay=? OR pay='' OR pay='other')", from, to, source).filter((o) => !used.has(o.id)), by = Map.groupBy(rows, (o) => o.amount), pairs = [];
      for (const b of bills) for (const o of by.get(b.amount) || []) { const gap = Math.abs(b.at - o.at); if (gap <= 6e5) pairs.push([gap + (o.pay === source ? 0 : 6e4), b, o]); } pairs.sort((a, b) => a[0] - b[0]); const done = new Set(); let n = 0;
      for (const [, b, o] of pairs) { if (done.has('b' + b.id) || done.has('o' + o.id)) continue; done.add('b' + b.id); done.add('o' + o.id); db.run("UPDATE fin_bills SET state='match', ref_kind='order', ref_id=?, event_id=? WHERE id=?", o.id, o.event, b.id); n++; } return n;
    });
  }
  function bills({ source = '', state = '', before = Number.MAX_SAFE_INTEGER } = {}) { const w = ['id<?'], a = [before]; if (Object.hasOwn(SOURCES, source)) { w.push('source=?'); a.push(source); } if (state === 'left') w.push("state=''"); else if (['match', 'made', 'skip'].includes(state)) { w.push('state=?'); a.push(state); } const l = db.all(`SELECT * FROM fin_bills WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT 101`, ...a); return { bills: l.slice(0, 100).map((b) => ({ id: b.id, source: b.source, at: b.at, amount: b.amount, kind: b.kind, state: b.state, ref: [b.ref_kind, b.ref_id], event: b.event_id, note: b.note })), more: l.length > 100, sum: db.all("SELECT source, state, COUNT(*) AS n, SUM(amount) AS amount FROM fin_bills GROUP BY source, state") }; }
  /** 账单里有、没记过的：不算、或者补记成一笔收支 */
  function settleBill(id, b, who) {
    return db.tx(() => { const x = db.get('SELECT * FROM fin_bills WHERE id=?', id); if (!x) throw bad('没有这一笔'); if (b.do === 'undo') { if (x.state === 'made') ops.undo(x.ref_id, { who }); db.run("UPDATE fin_bills SET state='', ref_kind='', ref_id=0, note='' WHERE id=?", id); return; } if (x.state) throw bad('这一笔已经处理过了'); if (b.do === 'skip') { db.run("UPDATE fin_bills SET state='skip', note=? WHERE id=?", text(b.note, '备注', 60), id); return; }
      if (b.do !== 'make') throw bad('不认识的操作'); const cats = x.amount > 0 ? ['sale', 'other', 'own', 'diff'] : ['spend', 'pack', 'post', 'own', 'diff', 'refund'], cat = b.cat; if (!cats.includes(cat)) throw bad('选一下这是什么钱'); const event = b.event ? int(b.event, '展会', 1, Number.MAX_SAFE_INTEGER) : 0; const r = ops.run({ kind: 'bill', ref: ['bill', id], event, at: x.at, who, note: text(b.note, '备注', 60) || `${SOURCES[x.source]}账单补记` }, (o) => o.fin({ account: money.of(x.source), amount: x.amount, cat })); db.run("UPDATE fin_bills SET state='made', ref_kind='op', ref_id=?, event_id=?, note=? WHERE id=?", r.id, event, text(b.note, '备注', 60), id); });
  }
  return { chOf, row, put, batch, batches, undoBatch, maps, saveMap, catchUp, orders, picking, ship, payout, owes, putBills, match, bills, settleBill, withLines };
}
