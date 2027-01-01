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
  /** 同一款已经退过多少 */
  const backed = (kind, id, item) => db.get("SELECT COALESCE(SUM(l.qty),0) AS n FROM af_lines l JOIN af_refunds r ON r.id=l.refund_id WHERE r.ref_kind=? AND r.ref_id=? AND r.state='done' AND l.item_id=? AND l.qty>0", kind, id, item).n;
  /** 退回来几件：回到原来那一批、原来的成本；分给别人的那份也按比例要回来 */
  function back(o, rec, { qty, amount, place, already = 0, good = true }) {
    const it = stock.itemBy(rec.item); if (qty + already > rec.qty) throw bad(`「${stock.full(it)}」最多还能退 ${rec.qty - already} 件`);
    const part = (n) => Math.round(n * (already + qty) / rec.qty) - Math.round(n * already / rec.qty), cost = part(rec.cost || 0), ch = o.channel;
    if (qty && !rec.direct) { const lot = (rec.lots || []).findLast((x) => x[0])?.[0] ?? null; if (good) { o.move({ item: it.id, lot, place, qty, cost, sales: -amount, reason: 'back', channel: ch }); stock.settle(o, it.id, place); } else { o.move({ item: it.id, lot, place, qty, cost: 0, sales: -amount, reason: 'back', channel: ch }); } }
    const ratio = rec.net ? amount / rec.net : 0; if (rec.share && amount) { const n = Math.min(rec.share, Math.round(rec.share * ratio)), t = term(rec.term); o.fin({ due: runDue(t, o), amount: n, cat: 'agent', channel: ch }); }
    for (const [id, n] of rec.roy || []) { const x = Math.min(n, Math.round(n * ratio)); if (x) o.fin({ due: runDue(term(id), o), amount: x, cat: 'royalty', channel: ch, project: it.project_id }); }
    if (rec.fee && amount) { const x = Math.min(rec.fee[1], Math.round(rec.fee[1] * ratio)); if (x) o.fin({ due: runDue(term(rec.fee[0]), o), amount: x, cat: 'fee', channel: ch }); }
  }
  return { post, spread, back, backed, helper, runDue, term, TITLES };
}
