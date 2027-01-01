/* 售后：退款、退货、换货、补寄、快递赔款。能只退一部分；算在退的那天，不改以前的日报 */
import { bad, HttpError } from '../lib/http.js';
import { int, isId, list, text, today } from '../lib/validate.js';
import { HELD } from './ops.js';
import { NO } from './docs.js';

export const AFTER = { refund: '退款', back: '退货', swap: '换货', resend: '补寄', claim: '快递赔款' };
export function createAfter(db, { conf, ops, stock, money, sale }) {
  const need = () => { if (!conf.active()) throw new HttpError(409, 'ERP_OFF', '经营功能还没打开，或者还没开账'); };
  const row = (id) => (isId(id) && db.get('SELECT * FROM af_refunds WHERE id=?', id)) || (() => { throw new HttpError(404, 'NOT_FOUND', '没有这笔售后'); })();
  /** 找到原来那一单：实收多少、每行怎么分的、退过多少。scope 是这个账号能管的展会 */
  function source(kind, id, scope = null) {
    const no = () => { throw new HttpError(404, 'NOT_FOUND', '没有这一单'); }; let s;
    if (kind === 'order') { const o = db.get('SELECT * FROM orders WHERE id=?', id); if (!o || (scope && !scope.includes(o.event_id))) no(); if (o.status !== 'picked_up') throw bad('还没取货收钱的单，直接取消就行'); const op = ops.live('order', id, 'sale'); s = { no: o.order_no, event: o.event_id, channel: 'show', total: o.total_amount, pay: o.pay, op, place: stock.eventPlace(o.event_id) }; if (!op) s.lines = sale.spread(db.all('SELECT sku_id AS sku, price, SUM(qty) AS qty FROM order_items WHERE order_id=? GROUP BY sku_id, price', id), o.total_amount).flatMap((r) => stock.expand({ item: stock.ofSku(r.sku), qty: r.qty, net: r.net })).map((r) => ({ item: r.item.id, qty: r.qty, net: r.net, ...(sale.term(r.item.term_id)?.kind === 'direct' && { direct: r.item.term_id }) })); } // 直发的货退给工厂，不进我们的仓库
    else if (scope) no();
    else if (kind === 'ch') { const o = db.get('SELECT * FROM ch_orders WHERE id=?', id); if (!o) no(); const op = ops.live('ch', id, 'online'); if (!op) throw bad('这笔网店订单还没记账，先把商品对上'); s = { no: o.no, event: 0, channel: o.channel, total: o.paid, op, place: stock.main() }; }
    else if (kind === 'doc') { const d = db.get("SELECT * FROM wh_docs WHERE id=? AND kind='sale'", id); if (!d) no(); const op = ops.live('doc', id, 'sale'); if (!op) throw bad('这张单还没交货'); s = { no: d.no, event: d.event_id, channel: op.channel, op, place: d.from_id }; } else no();
    if (s.op) { const x = JSON.parse(s.op.data); s.lines = x.lines || []; s.total ??= x.total; s.to = x.to; }
    s.refunded = db.get("SELECT COALESCE(SUM(amount),0) AS n FROM af_refunds WHERE ref_kind=? AND ref_id=? AND state='done' AND kind<>'claim'", kind, id).n + (kind === 'ch' ? db.get('SELECT refund AS n FROM ch_orders WHERE id=?', id).n : 0);
    // 同一件货可能有好几行（单件加套装里的）：算账按行，给人看的合成一行
    s.recs = s.lines; s.st = sale.track(s.recs); s.pre = kind === 'ch' ? db.get('SELECT refund AS n FROM ch_orders WHERE id=?', id).n : 0; if (s.pre) sale.step(s.st, { amount: s.pre });
    const rows = Map.groupBy(db.all("SELECT r.id, l.item_id AS item, l.qty FROM af_lines l JOIN af_refunds r ON r.id=l.refund_id WHERE r.ref_kind=? AND r.ref_id=? AND r.state='done' AND l.qty>0 ORDER BY l.id", kind, id), (x) => x.id); for (const a of db.all("SELECT id, amount FROM af_refunds WHERE ref_kind=? AND ref_id=? AND state='done' AND kind<>'claim' ORDER BY id", kind, id)) sale.step(s.st, { amount: a.amount, back: rows.get(a.id) || [] });
    const by = new Map(); for (const { rec, qty } of s.st) { const y = by.get(rec.item) || { item: rec.item, qty: 0, net: 0, backed: 0 }; y.qty += rec.qty; y.net += rec.net; y.backed += qty; by.set(rec.item, y); } s.lines = [...by.values()]; s.ref = [kind, id]; s.got = s.op ? JSON.parse(s.op.data).shared || [] : []; return s;
  }
  const look = (kind, id, scope) => { need(); const s = source(kind, id, scope); return { no: s.no, event: s.event, total: s.total, refunded: s.refunded, lines: s.lines.map((l) => { const it = stock.itemBy(l.item); return { item: l.item, name: it.name, spec: it.spec, image: it.image, qty: l.qty, paid: l.net, backed: l.backed }; }), list: db.all('SELECT * FROM af_refunds WHERE ref_kind=? AND ref_id=? ORDER BY id DESC', kind, id).map(view) }; };
  const view = (r) => ({ id: r.id, no: r.no, kind: r.kind, ref: [r.ref_kind, r.ref_id], refNo: r.ref_no, event: r.event_id, channel: r.channel, amount: r.amount, state: r.state, day: r.day, note: r.note, who: r.who, at: r.created_at });
  function make(b, who = '', scope = null) {
    need(); if (!Object.hasOwn(AFTER, b.kind)) throw bad('售后类型不正确'); if (typeof b.k !== 'string' || b.k.length < 8) throw bad('缺少防重号');
    return db.tx(() => {
      const again = ops.byKey('after:' + b.k); if (again) return view(row(again.ref_id)); const [rk, rid] = Array.isArray(b.ref) ? b.ref : [], s = source(rk, rid, scope), amount = int(b.amount ?? 0, '金额', 0, 1e9), extra = int(b.extra ?? 0, '补的差价', 0, 1e9), post = int(b.post ?? 0, '快递费', 0, 1e7);
      const back = list(b.back ?? [], '退回来的', 50).filter((x) => x.qty).map((x) => ({ item: s.lines.find((l) => l.item === x.item)?.item || (() => { throw bad('这一单里没有这件'); })(), qty: int(x.qty, '件数', 1, 1e5), good: x.good !== false })), out = list(b.out ?? [], '寄出去的', 50).filter((x) => x.qty).map((x) => ({ item: stock.itemBy(x.item), qty: int(x.qty, '件数', 1, 1e5) }));
      if (b.kind === 'claim') { if (!amount) throw bad('填一下赔了多少'); } else if (amount + s.refunded > s.total) throw bad(`最多还能退 ${(s.total - s.refunded) / 100} 元`); if (b.kind === 'refund' && !amount) throw bad('填一下退多少钱'); if (['back', 'swap'].includes(b.kind) && !back.length) throw bad('选一下退回来的是哪件'); if (['swap', 'resend'].includes(b.kind) && !out.length) throw bad('选一下寄出去的是哪件'); if (b.kind === 'refund' && (back.length || out.length)) throw bad('有货退回来的，选「退货」');
      // 钱从哪退：原来进哪个账户就从哪出；平台、代摆的人代收的，从他们欠我们的里面扣
      const acc = b.account ? { account: money.must(b.account).id } : s.to?.due && money.dueRow(s.to.due).closed === 0 ? { due: s.to.due } : s.to?.account ? { account: s.to.account } : { account: money.forPay(s.pay || '', s.event) }, main = stock.main(), id = Number(db.run("INSERT INTO af_refunds(no,kind,ref_kind,ref_id,ref_no,event_id,channel,amount,account_id,day,note,who,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", NO(db, 'after', 'af_refunds'), b.kind, rk, rid, s.no, s.event, s.channel, b.kind === 'claim' ? amount : amount, acc.account || 0, today(), text(b.note, '备注', 120), who, Date.now(), Date.now()).lastInsertRowid);
      const r = ops.run({ k: 'after:' + b.k, kind: 'after', ref: ['after', id], event: s.event, channel: s.channel, who, note: s.no }, (o) => {
        if (b.kind === 'claim') return void o.fin({ ...acc, amount, cat: 'claim' });
        const was = s.st.map((x) => x.cash), { did, from } = sale.step(s.st, { amount, back }), paid = did.map((d) => d.cash), lines = new Map(), here = s.channel === 'show' && s.event && !ended(s.event) ? s.place : main; o.data.online = [];
        back.forEach((x, n) => { const place = x.good ? (b.place ? stock.placeBy(b.place).id : here) : stock.defect(), ev = stock.placeBy(place).event_id; let cash = 0;
          for (const [i, q, already] of from[n]) { const { rec } = s.st[i], m = paid[i]; paid[i] = 0; cash += m; sale.back(o, rec, { qty: q, already, place, good: x.good, sales: m }); const l = lines.get(i) || { item: rec.item, qty: 0, net: 0 }; l.qty -= q; l.net -= m; lines.set(i, l); }
          if (ev) stock.shelf(o, ev, stock.itemBy(x.item), x.qty); db.run('INSERT INTO af_lines(refund_id,item_id,qty,place_id,amount) VALUES(?,?,?,?,?)', id, x.item, x.qty, place, cash); });
        paid.forEach((m, i) => { if (!m) return; sale.back(o, s.st[i].rec, { qty: 0, place: s.place, sales: m }); const l = lines.get(i) || { item: s.st[i].rec.item, qty: 0, net: 0 }; l.net -= m; lines.set(i, l); }); // 只退钱的：这一款少卖了这么多钱
        for (const [i, l] of sale.claw(o, s.st, { ref: s.ref, got: s.got, was }).lines) lines.set(i, { ...l, ...lines.get(i), ...(l.term && { term: l.term, share: l.share }), ...(l.roy && { roy: l.roy }), ...(l.fee && { fee: l.fee }) }); o.data.lines = [...lines.values()];
        for (const x of out) { const place = b.from ? stock.placeBy(b.from).id : here; stock.hand(o, { item: x.item, place, qty: x.qty, reason: b.kind === 'swap' ? 'sale' : 'resend' }); db.run('INSERT INTO af_lines(refund_id,item_id,qty,place_id) VALUES(?,?,?,?)', id, x.item.id, -x.qty, place); }
        if (amount) o.fin({ ...acc, amount: -amount, cat: 'refund' }); if (extra) o.fin({ ...acc, amount: extra, cat: 'sale' }); if (post) o.fin({ account: b.postFrom ? money.must(b.postFrom).id : acc.account || money.of('unsorted'), amount: -post, cat: 'post' }); o.data.extra = extra;
      });
      db.run('UPDATE af_refunds SET op_id=? WHERE id=?', r.id, id); return view(row(id));
    });
  }
  const ended = (event) => { const e = db.get('SELECT ends_on FROM events WHERE id=?', event); return !!e?.ends_on && e.ends_on < today(); };
  function undo(id, who = '', scope = null) { return db.tx(() => { const r = row(id); if (scope && !scope.includes(r.event_id)) throw new HttpError(404, 'NOT_FOUND', '没有这笔售后'); if (r.state !== 'done') return view(r); const held = HELD(ops.byId(r.op_id)); ops.undo(r.op_id, { who, note: r.no }); if (!held) for (const l of db.all('SELECT * FROM af_lines WHERE refund_id=?', id)) { const ev = l.place_id && stock.placeBy(l.place_id).event_id; if (ev) stock.online(ev, stock.itemBy(l.item_id), -l.qty); } db.run("UPDATE af_refunds SET state='void', updated_at=? WHERE id=?", Date.now(), id); if (r.kind !== 'claim') reclaw(r.ref_kind, r.ref_id, who); return view(row(id)); }); }
  /** 按现在还算数的那几次退款，重新核一遍该要回多少；差的记一笔更正。返回改了哪几份 */
  function reclaw(kind, id, who = '') {
    if (kind === 'order' && db.get('SELECT status FROM orders WHERE id=?', id)?.status !== 'picked_up') return []; const s = source(kind, id); if (!s.op) return []; const { done } = sale.claw(null, s.st, { ref: s.ref, got: s.got }); if (!done.length) return [];
    ops.run({ kind: 'fix', ref: s.ref, event: s.event, channel: s.channel, who, note: s.no }, (o) => { o.data.lines = [...sale.claw(o, s.st, { ref: s.ref, got: s.got }).lines.values()]; }); return done;
  }
  function all({ before = Number.MAX_SAFE_INTEGER, scope = null } = {}) { const l = db.all(`SELECT * FROM af_refunds WHERE id<?${scope ? ` AND event_id IN (${scope.map(Number).join(',') || '-1'})` : ''} ORDER BY id DESC LIMIT 51`, before); return { list: l.slice(0, 50).map(view), more: l.length > 50 }; }
  return { look, make, undo, all, source, reclaw };
}
