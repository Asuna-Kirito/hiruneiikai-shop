/* 卖出去一笔，货和钱怎么走。所有卖法都走这里：自己卖、代卖、寄售、直发、批发、合摊、代摆、分成。
   每一行只问四件事：货是谁的、货在哪、钱先到谁手里、各分多少 */
import { bad } from '../lib/http.js';
import { split } from './stock.js';

/** 按约定，卖了 net 元、qty 件，归对方多少 */
export const shareOf = (t, net, qty) => (t.mode === 'each' ? Math.min(Math.max(0, net), t.value * qty) : Math.round(net * t.value / 10000));
export function createSale(db, { stock, money }) {
  const term = (id) => (id ? db.get('SELECT * FROM st_terms WHERE id=?', id) : null);
  /** 谁帮我们摆这一场 */
  const helper = (event) => (event ? db.get("SELECT * FROM st_terms WHERE kind='helper' AND event_id=? AND off=0 ORDER BY id DESC LIMIT 1", event) : null);
  const TITLES = { agent: '代卖货款', joint: '合摊货款', consign: '寄售货款', helper: '代摆结算', royalty: '销量分成', direct: '直发货款', partner: '合伙分成' };
  const runDue = (t, o) => money.running('term', t.id, { dir: ['consign', 'helper'].includes(t.kind) ? 'in' : 'out', kind: t.kind, person: t.person_id, title: t.title || TITLES[t.kind], event: t.event_id, project: t.project_id, op: o.id });
  /** 卖一件分多少给画师：约定挂在这件货上，或者挂在它的企划上 */
  const royalties = (it) => db.all("SELECT * FROM st_terms WHERE kind='royalty' AND off=0 AND (item_id=? OR (item_id=0 AND project_id>0 AND project_id=?))", it.id, it.project_id);
  /** lines: [{ item, qty, net }]，net 是这一行实收。pay 是收款方式；into 指定钱进哪：{ account } 或 { due }。
      返回每行怎么分的，退货时照着退 */
  function post(o, { lines, place, pay = '', into = null, channel = '', total, strict = false, reason = 'sale' }) {
    const all = lines.flatMap((l) => stock.expand(l)), at = stock.placeBy(place), t0 = at.kind === 'consign' ? term(at.term_id) : null, sum = all.reduce((n, l) => n + l.net, 0); if (total !== undefined && sum !== total) throw new Error('每行的钱加起来和总价对不上'); const done = [];
    for (const l of all) {
      const it = l.item, t = term(it.term_id), rec = { item: it.id, qty: l.qty, net: l.net, ...(l.kit && { kit: l.kit }) };
      if (t?.kind === 'direct') { // 厂家直发：货不进我们的仓库，进一件出一件，欠工厂货款
        const p = stock.direct(t.person_id), cost = t.value * l.qty, due = runDue(t, o);
        o.move({ item: it.id, place: p, qty: l.qty, cost, reason: 'in', channel }); o.move({ item: it.id, place: p, qty: -l.qty, cost: -cost, sales: l.net, reason, channel }); o.fin({ due, amount: -cost, cat: 'buy', channel }); Object.assign(rec, { direct: t.id, cost });
      } else {
        const x = stock.out(o, { item: it, place, qty: l.qty, reason, net: l.net, strict }); rec.cost = x.cost; rec.lots = x.got.map((y) => [y.lot, y.qty, y.cost]);
        if (t && (t.kind === 'agent' || t.kind === 'joint') && l.net) { const mine = t.kind === 'joint' ? 0 : shareOf(t, l.net, l.qty), theirs = l.net - mine; if (theirs) { o.fin({ due: runDue(t, o), amount: -theirs, cat: 'agent', channel }); Object.assign(rec, { term: t.id, share: theirs }); } }
      }
      const roy = []; if (!it.owner_id) for (const r of royalties(it)) { const n = shareOf(r, l.net, l.qty); if (n) { o.fin({ due: runDue(r, o), amount: -n, cat: 'royalty', channel, project: it.project_id || o.project }); roy.push([r.id, n]); } } if (roy.length) rec.roy = roy;
      if (t0?.kind === 'consign' && l.net) { const fee = shareOf(t0, l.net, l.qty); if (fee) { o.fin({ due: runDue(t0, o), amount: -fee, cat: 'fee', channel }); rec.fee = [t0.id, fee]; } }
      done.push(rec);
    }
    const h = helper(o.event); let to = into; // 代摆的人自己收着的那几种钱，记成他欠我们
    if (!to && t0?.kind === 'consign') to = { due: runDue(t0, o) };
    if (!to && h && (JSON.parse(h.data).hold || []).includes(pay || 'other')) to = { due: runDue(h, o) };
    to ??= { account: money.forPay(pay, o.event) };
    const byProject = new Map(); all.forEach((l) => byProject.set(l.item.project_id || o.project, (byProject.get(l.item.project_id || o.project) || 0) + l.net)); // 收入按企划分开记，回本才算得出来
    for (const [project, n] of byProject) o.fin({ ...to, amount: n, cat: 'sale', channel, project });
    o.data.lines = done; o.data.to = to; o.data.total = sum; return done;
  }
  /** 一张订单的总价摊到每一行：优惠、抹零按各行的钱分 */
  const spread = (rows, total) => { const n = split(total, rows.map((r) => r.price * r.qty)); return rows.map((r, i) => ({ ...r, net: n[i] })); };
  /* ---------- 退回来 ----------
     一单里每一行各退了几件、退了多少钱，从头按顺序排一遍算出来（不另外存），所以分几次退、中间撤过一次，结果都一样 */
  const track = (lines) => lines.map((rec) => ({ rec, qty: 0, cash: 0 }));
  /** 再退一次：back 是 [{ item, qty }]，钱摊到退的那几行，没有退货就按各行还没退的钱摊。返回每一行这次退了多少 */
  function step(st, { amount = 0, back = [] }) {
    const did = st.map(() => ({ qty: 0, cash: 0 })), from = back.map(() => []);
    back.forEach((b, n) => { let left = b.qty; st.forEach((x, i) => { const q = x.rec.item === b.item ? Math.min(left, x.rec.qty - x.qty) : 0; if (q > 0) { from[n].push([i, q, x.qty]); x.qty += q; did[i].qty += q; left -= q; } }); if (left) { const it = stock.itemBy(b.item); throw bad(`「${stock.full(it)}」最多还能退 ${b.qty - left} 件`); } });
    let left = amount; const pour = (w) => { const can = st.map((x) => Math.max(0, x.rec.net - x.cash)), on = can.map((c, i) => (c ? w(st[i], i) : 0)); if (!left || !on.some(Boolean)) return; split(Math.min(left, can.reduce((n, c, i) => n + (on[i] ? c : 0), 0)), on).forEach((n, i) => { const x = Math.min(n, can[i]); st[i].cash += x; did[i].cash += x; left -= x; }); };
    for (let i = 0; i < 3 && left && did.some((d) => d.qty); i++) pour((x, n) => Math.round(x.rec.net * did[n].qty / x.rec.qty)); for (let i = 0; left && i < st.length + 2; i++) pour((x) => x.rec.net - x.cash); return { did, from, left };
  }
  /** 分给别人的那几份。同一份约定、同一种钱合在一起算 */
  function shares(x) { const { rec } = x, out = []; if (rec.share) out.push([rec.term, 'agent', rec.share]); for (const [id, n] of rec.roy || []) out.push([id, 'royalty', n]); if (rec.fee) out.push([rec.fee[0], 'fee', rec.fee[1]]); return out.map(([id, cat, n]) => ({ id, cat, due: x.rec.net ? Math.round(n * x.cash / x.rec.net) : 0, full: n })); }
  /** 退了钱，分出去的也要回来：按累计退了多少算应该要回多少，减掉已经要回的。全退完一定正好是 0 */
  function claw(o, st, { ref = null, got = [], was = null } = {}) {
    const want = new Map(); st.forEach((x, i) => { const pid = stock.itemBy(x.rec.item).project_id, b = was ? shares({ rec: x.rec, cash: was[i] }) : []; shares(x).forEach((s, n) => { const key = `${s.id}|${s.cat}`, y = want.get(key) || { id: s.id, cat: s.cat, n: 0, project: s.cat === 'royalty' ? pid : o?.project || 0, lines: [] }; y.n += s.due; y.lines.push([i, s.due - (b[n]?.due || 0)]); want.set(key, y); }); });
    const lines = new Map(), done = []; for (const y of want.values()) {
      const have = (ref ? Number(db.get("SELECT COALESCE(SUM(f.amount),0) AS n FROM fin_moves f JOIN af_refunds r ON r.op_id=f.op_id JOIN fin_dues d ON d.id=f.due_id WHERE r.ref_kind=? AND r.ref_id=? AND r.state='done' AND f.cat=? AND d.ref_kind='term' AND d.ref_id=?", ref[0], ref[1], y.cat, y.id).n) + Number(db.get("SELECT COALESCE(SUM(f.amount),0) AS n FROM fin_moves f JOIN ops o ON o.id=f.op_id JOIN fin_dues d ON d.id=f.due_id WHERE o.kind='fix' AND o.ref_kind=? AND o.ref_id=? AND f.cat=? AND d.ref_kind='term' AND d.ref_id=? AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)", ref[0], ref[1], y.cat, y.id).n) : 0) + got.filter((g) => g[0] === y.id && g[1] === y.cat).reduce((n, g) => n + g[2], 0), n = y.n - have; if (!n) continue; if (!o) { done.push([y.id, y.cat, n]); continue; } // 只看差多少
      o.fin({ due: runDue(term(y.id), o), amount: n, cat: y.cat, project: y.project }); done.push([y.id, y.cat, n]); let rest = n; y.lines.forEach(([i, m], k) => { const x = k === y.lines.length - 1 ? rest : m; rest -= x; if (!x) return; const l = lines.get(i) || { item: st[i].rec.item, qty: 0, net: 0 }; if (y.cat === 'agent') Object.assign(l, { term: y.id, share: -x }); else if (y.cat === 'fee') l.fee = [y.id, -x]; else (l.roy ||= []).push([y.id, -x]); lines.set(i, l); });
    } return { done, lines };
  }
  /** 退回来几件：从最后拿走的那批往回退，各回各的批次、各自的成本。次品不带成本，算亏掉的 */
  function back(o, rec, { qty, already = 0, place, good = true, sales = 0 }) {
    if (rec.direct || !qty) { if (sales) o.move({ item: rec.item, lot: null, place, qty: 0, sales: -sales, reason: 'back' }); return; }
    const out = []; let skip = already, left = qty; for (const [lot, q, c] of (rec.lots?.length ? rec.lots : [[null, rec.qty, rec.cost || 0]]).toReversed()) { const s = Math.min(skip, q), n = Math.min(left, q - s); skip -= s; left -= n; if (n) out.push([lot, n, Math.round(c * (s + n) / q) - Math.round(c * s / q)]); if (!left) break; }
    const nets = split(sales, out.map((x) => x[1])); out.forEach(([lot, n, c], i) => o.move({ item: rec.item, lot, place, qty: n, cost: good ? c : 0, sales: -nets[i], reason: 'back' }));
  }
  return { post, spread, track, step, claw, back, helper, runDue, term, TITLES };
}
