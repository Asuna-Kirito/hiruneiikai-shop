/* 操作：经营后台所有改动的入口。一次点击一个操作编号，货和钱的流水都带着它。
   防重号一样的只算一次；撤销是把那次的流水各加一条相反的；流水从来不改、不删 */
import { randomUUID } from 'node:crypto';
import { bad, HttpError } from '../lib/http.js';
import { split } from './stock.js';

/** 两边要正好抵消的分类：due 欠款和账户之间，move 账户和账户之间 */
const EVEN = ['due', 'move'];
export const HELD = (op) => Array.isArray(JSON.parse(op?.data || '{}').online);
export class Unbalanced extends Error { constructor(m) { super(m); this.name = 'Unbalanced'; } }

export function createOps(db, conf) {
  let online = () => {}, begin = () => {}, keep = () => () => {};
  const byId = (id) => db.get('SELECT * FROM ops WHERE id=?', id), byKey = (k) => db.get('SELECT * FROM ops WHERE k=?', k);
  const keyOf = (k) => { if (k === undefined || k === null || k === '') return randomUUID(); if (typeof k !== 'string' || !/^[\w:-]{6,90}$/.test(k)) throw bad('防重号不正确'); return k; };
  const undone = (id) => !!db.get('SELECT 1 FROM ops WHERE undo_of=?', id);
  /** 某张单据现在算数的那次操作 */
  const live = (kind, id, op = '') => db.get(`SELECT o.* FROM ops o WHERE o.ref_kind=? AND o.ref_id=?${op ? ' AND o.kind=?' : ''} AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id) ORDER BY o.id DESC LIMIT 1`, kind, id, ...(op ? [op] : []));
  /** 开一次操作。fn 里用 o.move、o.fin 记流水；记完核对两边相等，不等就整笔退回。k 用过的直接返回那一次 */
  function run({ k, kind, ref = ['', 0], event = 0, project = 0, channel = '', at = Date.now(), day = '', who = '', note = '', data = {}, undoOf = null, fix = false, calm = false }, fn) {
    const key = keyOf(k);
    return db.tx(() => {
      const old = byKey(key); if (old) return { id: old.id, replayed: true, op: old }; if (!calm && !fix) { conf.need(); if (!conf.started() && kind !== 'mark') begin(who); } // 第一次动货动钱：从这一刻开始记
      const d = day || conf.dayOf(at), id = Number(db.run('INSERT INTO ops(k,kind,ref_kind,ref_id,event_id,project_id,channel,day,at,made_at,who,undo_of,note,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', key, kind, ref[0], ref[1], event, project, channel, d, at, Date.now(), String(who).slice(0, 60), undoOf, String(note).slice(0, 250), '{}').lastInsertRowid);
      const moves = [], fins = [], o = {
        id, day: d, event, project, channel, fix, undo: !!undoOf, data: { ...data }, moves, fins,
        move(m) {
          const v = { item: m.item, lot: m.lot ?? null, place: m.place, qty: m.qty, cost: m.cost || 0, sales: m.sales || 0, reason: m.reason, event: m.event ?? event, channel: m.channel ?? channel, day: m.day || d };
          if (![v.qty, v.cost, v.sales].every(Number.isSafeInteger)) throw new Unbalanced('件数或成本不是整数'); if (!v.qty && !v.cost && !v.sales) return; moves.push(v);
          db.run('INSERT INTO wh_moves(op_id,item_id,lot_id,place_id,qty,cost,sales,reason,event_id,channel,day) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, v.item, v.lot, v.place, v.qty, v.cost, v.sales, v.reason, v.event, v.channel, v.day);
        },
        fin(f) {
          const v = { account: f.account || null, due: f.due || null, amount: f.amount, cat: f.cat, event: f.event ?? event, project: f.project ?? project, channel: f.channel ?? channel, day: f.day || d };
          if (!Number.isSafeInteger(v.amount)) throw new Unbalanced('金额不是整数'); if (!v.amount) return; fins.push(v);
          db.run('INSERT INTO fin_moves(op_id,account_id,due_id,amount,cat,event_id,project_id,channel,day,note) VALUES(?,?,?,?,?,?,?,?,?,?)', id, v.account, v.due, v.amount, v.cat, v.event, v.project, v.channel, v.day, String(f.note || '').slice(0, 110));
        },
      };
      const out = fn(o); level(o); check(o);
      db.run('UPDATE ops SET data=? WHERE id=?', JSON.stringify(o.data), id);
      return { id, out, op: byId(id) };
    });
  }
  /** 每次操作的最后一步：把碰过的货品拉平。不管先卖后到、撤销、退货、补运费按什么顺序来，最后都一样：
      1 先卖后到、欠着批次的，那个地方有货了就对上；2 反过来，卖掉的又回来了，当初对上的那几件还给那一批；
      3 件数清零了钱也清零；4 一批货剩下几件，就值几件的钱（这一批的总成本 × 剩下的 ÷ 总数），差的补进卖掉的成本 */
  function level(o, { items = null, all = false } = {}) {
    const ids = items || [...new Set(o.moves.map((m) => m.item))]; if (!ids.length) return; const kinds = new Map(), place = (id) => { if (!kinds.has(id)) kinds.set(id, db.get('SELECT kind, event_id FROM wh_places WHERE id=?', id)); return kinds.get(id); };
    for (const item of ids) {
      const rows = new Map(), at = (p, l) => { const key = `${p}|${l || 0}`; if (!rows.has(key)) rows.set(key, { place: p, lot: l || null, qty: 0, cost: 0 }); return rows.get(key); }; for (const r of db.all('SELECT place_id AS p, lot_id AS l, SUM(qty) AS q, SUM(cost) AS c FROM wh_moves WHERE item_id=? GROUP BY place_id, lot_id', item)) Object.assign(at(r.p, r.l), { qty: Number(r.q), cost: Number(r.c) });
      const mv = (r, qty, cost, reason, x = {}) => { o.move({ item, lot: r.lot, place: r.place, qty, cost, reason, ...x }); r.qty += qty; r.cost += cost; }, part = (c, q, n) => (q === n ? c : Math.round(c * q / n)), list = () => [...rows.values()];
      // 撤的那一批不在这儿了、这儿是别的批：两批对调一下地方
      for (const x of list().filter((r) => r.lot && r.qty < 0)) for (const y of list().filter((r) => r.lot && r.lot !== x.lot && r.place === x.place && r.qty > 0)) for (const z of list().filter((r) => r.lot === x.lot && r.qty > 0)) { const q = Math.min(-x.qty, y.qty, z.qty); if (q <= 0) continue; const a = part(z.cost, q, z.qty), b = part(y.cost, q, y.qty); mv(z, -q, -a, 'move'); mv(x, q, a, 'move'); mv(y, -q, -b, 'move'); mv(at(z.place, y.lot), q, b, 'move'); }
      for (const x of list().filter((r) => r.lot && r.qty < 0)) { for (const y of list().filter((r) => r.lot && r.place === x.place && r.qty > 0)) { const q = Math.min(-x.qty, y.qty); if (q <= 0) break; const a = part(-x.cost, q, -x.qty), b = part(y.cost, q, y.qty); mv(x, q, a, 'fill'); mv(y, -q, -b, 'fill'); } if (x.qty < 0) { const q = -x.qty, a = -x.cost; mv(x, q, a, 'fill'); mv(at(x.place, 0), -q, -a, 'fill'); } } // 那批已经没了：改挂到这儿有的批次，都没有就先欠着
      for (const owe of list().filter((r) => !r.lot && r.qty < 0)) { const ev = place(owe.place).event_id, x = ev ? { event: ev, channel: 'show' } : {}; for (const l of list().filter((r) => r.lot && r.place === owe.place && r.qty > 0).sort((a, b) => a.lot - b.lot)) { const q = Math.min(-owe.qty, l.qty); if (!q) break; const cost = part(l.cost, q, l.qty), est = part(-owe.cost, q, -owe.qty); mv(l, -q, -cost, 'fill', x); mv(owe, q, est, 'fill', x); } }
      const more = list().filter((r) => !r.lot && r.qty > 0 && place(r.place).kind !== 'defect');
      if (more.length) {
        const was = db.all("SELECT lot_id AS lot, event_id AS event, channel, day, SUM(qty) AS q, SUM(cost) AS c FROM wh_moves WHERE item_id=? AND reason='fill' AND lot_id IS NOT NULL GROUP BY lot_id, event_id, channel, day", item).map((r) => ({ ...r, q: -Number(r.q), c: -Number(r.c) })), net = new Map(); for (const f of was) net.set(f.lot, (net.get(f.lot) || 0) + f.q);
        was.sort((a, b) => (b.event === o.event) - (a.event === o.event) || b.lot - a.lot || (a.day < b.day ? 1 : -1)); for (const r of more) for (const f of was) { const q = Math.min(r.qty, f.q, net.get(f.lot)); if (q <= 0) continue; const cost = part(f.c, q, f.q), est = part(r.cost, q, r.qty), x = { event: f.event, channel: f.channel, day: o.fix ? o.day : conf.dayFor(f.day) }; mv(at(r.place, f.lot), q, cost, 'fill', x); mv(r, -q, -est, 'fill', x); f.q -= q; f.c -= cost; net.set(f.lot, net.get(f.lot) - q); }
      }
      // 先撤了卖出、后撤了装箱，这一批多还了一件、那一批少还了一件：对调过来
      if (o.undo || all) { const net = new Map(); for (const f of db.all("SELECT lot_id AS lot, SUM(qty) AS q, SUM(cost) AS c FROM wh_moves WHERE item_id=? AND reason='fill' AND lot_id IS NOT NULL GROUP BY lot_id", item)) net.set(f.lot, [Number(f.q), Number(f.c)]); for (const [lot, a] of net) for (const r of list().filter((x) => a[0] > 0 && x.lot === lot && x.qty > 0)) for (const [to, b] of net) { const q = Math.min(a[0], r.qty, -b[0]); if (q <= 0) continue; const c1 = part(r.cost, q, r.qty), c2 = part(-b[1], q, -b[0]); mv(r, -q, -c1, 'fill'); mv(at(r.place, to), q, c2, 'fill'); a[0] -= q; b[0] += q; b[1] += c2; } }
      for (const r of list()) if (!r.qty && r.cost) mv(r, 0, -r.cost, 'recost');
      const lots = new Set(all ? list().filter((r) => r.lot).map((r) => r.lot) : o.moves.filter((m) => m.item === item && m.lot).map((m) => m.lot)); if (!all && !o.undo && o.moves.every((m) => m.qty < 0)) continue; // 只是卖出去、送出去，按剩下的平均成本减，不会歪
      for (const lot of lots) {
        let q0 = 0, c0 = 0, have = 0, cost = 0; const good = []; for (const r of db.all("SELECT place_id AS p, SUM(qty) AS q, SUM(cost) AS c, SUM(CASE WHEN reason IN ('in','open') THEN qty ELSE 0 END) AS q0, SUM(CASE WHEN reason IN ('in','open') THEN cost ELSE 0 END) AS c0 FROM wh_moves WHERE lot_id=? GROUP BY place_id", lot)) { q0 += Number(r.q0); c0 += Number(r.c0); if (place(r.p).kind === 'defect') continue; have += Number(r.q); cost += Number(r.c); if (Number(r.q) > 0) good.push(at(r.p, lot)); }
        if (q0 <= 0 || !good.length) continue; const all0 = Math.round(c0 * have / q0), to = split(all0, good.map((g) => g.qty)); // 分在几个地方的，每处按件数各担一份，不压在一处
        if (have === q0 ? all0 !== cost : good.some((g, i) => Math.abs(to[i] - g.cost) > 2)) good.forEach((g, i) => mv(g, 0, to[i] - g.cost, 'recost'));
      }
    }
  }
  function check({ moves, fins }) {
    for (const c of EVEN) { const n = fins.reduce((a, f) => a + (f.cat === c ? f.amount : 0), 0); if (n) throw new Unbalanced(`${c === 'due' ? '欠款' : '转账'}两边差 ${n / 100} 元`); }
    const by = new Map(); for (const m of moves) if (m.reason === 'move') { const x = by.get(m.item) || [0, 0]; x[0] += m.qty; x[1] += m.cost; by.set(m.item, x); } for (const [q, c] of by.values()) if (q || c) throw new Unbalanced('调拨两边的件数对不上');
  }
  /** 撤销。货已经又卖掉、又搬走的，撤了会变成负数，先拦下 */
  function undo(id, { who = '', k, note = '撤销', force = false, calm = false } = {}) {
    return db.tx(() => {
      const old = byId(id); if (!old) throw new HttpError(404, 'OP_NOT_FOUND', '没有这次操作'); if (old.undo_of) throw bad('这是一次撤销，不能再撤'); const done = db.get('SELECT * FROM ops WHERE undo_of=?', id); if (done) return { id: done.id, replayed: true, op: done };
      const moves = db.all('SELECT * FROM wh_moves WHERE op_id=? ORDER BY id', id), fins = db.all('SELECT * FROM fin_moves WHERE op_id=? ORDER BY id', id);
      if (!force) {
        // 撤完以后，那个地方不能比当初做这一步之前还缺（现场本来就先卖后到、记着负数的，允许回到那个负数）；撤进货，那一批得都还在手上。具体是哪一批在那儿不要紧，会自动对调
        const at = new Map(), lot = new Map(), add = (m, k, q) => m.set(k, (m.get(k) || 0) + q), n = (w, ...a) => Number(db.get(`SELECT COALESCE(SUM(qty),0) n FROM wh_moves WHERE item_id=? AND ${w}`, ...a).n); const born = new Set(moves.filter((m) => m.lot_id && ['in', 'open'].includes(m.reason)).map((m) => m.lot_id)); for (const m of moves) { add(at, `${m.item_id}|${m.place_id}`, m.qty); if (born.has(m.lot_id)) add(lot, `${m.item_id}|${m.lot_id}`, m.qty); } /* 这一步自己拿去补了以前先卖的，会一起撤回来，不算卖掉 */
        const stop = (i, q) => { const it = db.get('SELECT name, spec FROM wh_items WHERE id=?', i); throw new HttpError(409, 'USED', `「${it.name}${it.spec ? ' ' + it.spec : ''}」已经卖掉或搬走了 ${q} 件，不能整笔撤销。用盘点或报损来更正`); };
        for (const [key, q] of at) if (q > 0) { const [i, p] = key.split('|').map(Number), left = n('place_id=?', i, p) - q; if (left < 0) { const was = Math.min(0, n('place_id=? AND op_id<? AND op_id IN (SELECT o.id FROM ops o WHERE COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id))', i, p, id)); if (left < was) stop(i, was - left); } }
        for (const [key, q] of lot) if (q > 0) { const [i, l] = key.split('|').map(Number), now = n('lot_id=?', i, l); if (now < q) stop(i, q - Math.max(0, now)); }
      }
      const locked = conf.dayOf(old.at) !== old.day; // 锁了账的月份不动，更正记在今天
      return run({ k: k || `undo:${id}`, kind: 'undo', ref: [old.ref_kind, old.ref_id], event: old.event_id, project: old.project_id, channel: old.channel, day: conf.dayFor(old.day), who, note, undoOf: id, calm, data: { kind: old.kind, ...(locked && { from: old.day }) } }, (o) => {
        const day = (d) => conf.dayFor(d), tidy = keep(old, moves);
        for (const m of moves) o.move({ item: m.item_id, lot: m.lot_id, place: m.place_id, qty: -m.qty, cost: -m.cost, sales: -m.sales, reason: m.reason, event: m.event_id, channel: m.channel, day: day(m.day) });
        for (const f of fins) o.fin({ account: f.account_id, due: f.due_id, amount: -f.amount, cat: f.cat, event: f.event_id, project: f.project_id, channel: f.channel, day: day(f.day), note: f.note });
        for (const [event, item, n] of JSON.parse(old.data).online || []) online(event, item, -n); // 网上能下的件数，当时动了几件就还几件
        tidy(); // 中间又多卖了的，只还到现场能卖的为止
      });
    });
  }
  return { run, undo, byId, byKey, live, undone, level, link(f, g, h) { online = f; begin = g; keep = h; } };
}
