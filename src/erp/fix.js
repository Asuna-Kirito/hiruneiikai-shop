/* 更正旧账：以前的版本算错过的地方，升级后自动补一次。流水只加不改，每处都记成“更正”，做了什么列给人看；
   拿不准的不动，只列出来。做过的记在设置的 fixed 里，不会再做第二遍 */
import { OUT } from './stock.js';

const V = 1, yuan = (n) => `${(n / 100).toFixed(2)} 元`;
export function createFix(db, { conf, ops, stock, sale, after, spent, late }) {
  const name = (id) => stock.full(stock.itemBy(id)), hand = (id) => { const r = db.get("SELECT COALESCE(SUM(m.qty),0) AS q, COALESCE(SUM(m.cost),0) AS c FROM wh_moves m JOIN wh_places p ON p.id=m.place_id AND p.kind<>'defect' WHERE m.item_id=?", id); return [Number(r.q), Number(r.c)]; };
  /** 套装被当成单件送出去、补寄出去过：改成减里面的单件 */
  function kits(done, doubt) {
    for (const { id } of db.all('SELECT DISTINCT kit_id AS id FROM wh_kits ORDER BY kit_id')) {
      const rows = db.all('SELECT m.place_id AS place, m.lot_id AS lot, m.reason, m.event_id AS event, m.channel, SUM(m.qty) AS qty, SUM(m.cost) AS cost, SUM(m.sales) AS sales FROM wh_moves m WHERE m.item_id=? GROUP BY m.place_id, m.lot_id, m.reason, m.event_id, m.channel', id).map((r) => ({ ...r, qty: Number(r.qty), cost: Number(r.cost), sales: Number(r.sales) })).filter((r) => r.qty || r.cost || r.sales), total = new Map(); for (const r of rows) total.set(r.place, (total.get(r.place) || 0) + r.qty);
      if (![...total.values()].some(Boolean)) continue; const sure = rows.every((r) => !r.lot && r.qty < 0 && (Object.hasOwn(OUT, r.reason) || ['resend', 'sale'].includes(r.reason)));
      if (!sure) { doubt.push(`套装「${name(id)}」自己记着 ${[...total.values()].reduce((a, b) => a + b, 0)} 件库存，分不清是哪来的。到「盘点」核对一下里面的单件`); continue; }
      ops.run({ kind: 'fix', ref: ['item', id], who: '系统更正', note: '套装拆成单件', fix: true }, (o) => { for (const r of rows) { const x = { event: r.event, channel: r.channel }; o.move({ item: id, lot: null, place: r.place, qty: -r.qty, cost: -r.cost, sales: -r.sales, reason: r.reason, ...x }); for (const p of stock.expand({ item: stock.itemBy(id), qty: -r.qty, net: 0 })) { const got = stock.take(p.item.id, r.place, p.qty); for (const g of got) o.move({ item: p.item.id, lot: g.lot, place: r.place, qty: -g.qty, cost: -g.cost, reason: r.reason, ...x }); } } });
      done.push(`套装「${name(id)}」送出、补寄过 ${-rows.reduce((n, r) => n + r.qty, 0)} 份，里面的单件当时没减，现在按套装里有什么补减了`);
    }
  }
  /** 先卖后到货再撤回、补过运费再退货：成本没跟着回来的 */
  function costs(done) {
    const ids = db.all('SELECT DISTINCT item_id AS id FROM wh_moves ORDER BY item_id').map((x) => x.id), was = new Map(ids.map((id) => [id, hand(id)])); let moved = 0;
    // 先试一遍，全都对就不留空的操作
    const dirty = ids.filter((id) => { let n = 0; db.tx(() => ops.level({ event: 0, moves: [], day: conf.dayOf(), fix: true, move() { n++; } }, { items: [id], all: true })); return n; }); if (!dirty.length) return;
    for (let i = 0; i < dirty.length; i += 50) ops.run({ kind: 'fix', who: '系统更正', note: '成本更正', fix: true }, (o) => ops.level(o, { items: dirty.slice(i, i + 50), all: true }));
    for (const id of dirty) { const [q, c] = hand(id), d = c - was.get(id)[1]; if (Math.abs(d) >= 10) done.push(`「${name(id)}」剩 ${q} 件，压着的成本从 ${yuan(was.get(id)[1])}改成 ${yuan(c)}${d > 0 ? '，多算进卖掉成本的退回来了' : ''}`); else moved++; } if (moved) done.push(`另有 ${moved} 款的成本差几分钱，抹平了`);
  }
  /** 退过款的单：该给画师、货主、寄售店的没退干净 */
  function owed(done, doubt) {
    for (const r of db.all("SELECT DISTINCT ref_kind AS kind, ref_id AS id, ref_no AS no FROM af_refunds WHERE state='done' AND kind<>'claim'")) {
      try { for (const [term, , n] of after.reclaw(r.kind, r.id, '系统更正')) { const t = sale.term(term), who = db.get('SELECT name FROM pj_people WHERE id=?', t.person_id)?.name || '对方'; done.push(`订单 ${r.no} 退过款，该给「${who}」的${n > 0 ? '多' : '少'}算了 ${yuan(Math.abs(n))}，已经${n > 0 ? '减掉' : '补上'}`); } } catch (e) { doubt.push(`订单 ${r.no} 的退款没法自动核对：${e.message}`); }
    }
  }
  /** 跨几天的费用，以前按月记在头一天：改成按天摊，和日报一样 */
  function spends(done) {
    let n = 0; for (const o of db.all("SELECT o.id, o.data, s.* , s.id AS sid FROM ops o JOIN spends s ON s.id=o.ref_id WHERE o.ref_kind='spend' AND s.from_day<s.to_day AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)")) { const x = JSON.parse(o.data); if (x.v === 2) continue; spent({ id: o.sid, name: o.name, amount: o.amount, income: !!o.income, event: o.event_id, from: o.from_day, to: o.to_day }, { account: x.account, project: x.project, cat: x.cat, who: '系统更正' }); n++; }
    const more = late(); if (more) done.push(`${more} 笔开账前付的费用，摊到开账以后的那几天没算进月报，补进来了（账户余额没动）`);
    if (n) done.push(`${n} 笔跨几天的费用，月报里原来记在头一天，改成按天摊，和日报一致。总数没变`);
  }
  function run() {
    if (!conf.get().opened) return null; const done = [], doubt = [];
    db.tx(() => { spends(done); kits(done, doubt); costs(done); owed(done, doubt); conf.set({ fixed: { v: V, at: Date.now(), done: done.slice(0, 200), doubt: doubt.slice(0, 200), seen: !done.length && !doubt.length } }); }); return conf.get().fixed;
  }
  return { V, run };
}
