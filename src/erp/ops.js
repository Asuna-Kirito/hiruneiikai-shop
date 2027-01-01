/* 操作：经营后台所有改动的入口。一次点击一个操作编号，货和钱的流水都带着它。
   防重号一样的只算一次；撤销是把那次的流水各加一条相反的；流水从来不改、不删 */
import { randomUUID } from 'node:crypto';
import { bad, HttpError } from '../lib/http.js';

/** 两边要正好抵消的分类：due 欠款和账户之间，move 账户和账户之间 */
const EVEN = ['due', 'move'];
export class Unbalanced extends Error { constructor(m) { super(m); this.name = 'Unbalanced'; } }

export function createOps(db, conf) {
  const byId = (id) => db.get('SELECT * FROM ops WHERE id=?', id), byKey = (k) => db.get('SELECT * FROM ops WHERE k=?', k);
  const keyOf = (k) => { if (k === undefined || k === null || k === '') return randomUUID(); if (typeof k !== 'string' || !/^[\w:-]{6,90}$/.test(k)) throw bad('防重号不正确'); return k; };
  const undone = (id) => !!db.get('SELECT 1 FROM ops WHERE undo_of=?', id);
  /** 某张单据现在算数的那次操作 */
  const live = (kind, id, op = '') => db.get(`SELECT o.* FROM ops o WHERE o.ref_kind=? AND o.ref_id=?${op ? ' AND o.kind=?' : ''} AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id) ORDER BY o.id DESC LIMIT 1`, kind, id, ...(op ? [op] : []));
  /** 开一次操作。fn 里用 o.move、o.fin 记流水；记完核对两边相等，不等就整笔退回。k 用过的直接返回那一次 */
  function run({ k, kind, ref = ['', 0], event = 0, project = 0, channel = '', at = Date.now(), day = '', who = '', note = '', data = {}, undoOf = null }, fn) {
    const key = keyOf(k);
    return db.tx(() => {
      const old = byKey(key); if (old) return { id: old.id, replayed: true, op: old };
      const d = day || conf.dayOf(at), id = Number(db.run('INSERT INTO ops(k,kind,ref_kind,ref_id,event_id,project_id,channel,day,at,made_at,who,undo_of,note,data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', key, kind, ref[0], ref[1], event, project, channel, d, at, Date.now(), String(who).slice(0, 60), undoOf, String(note).slice(0, 250), '{}').lastInsertRowid);
      const moves = [], fins = [], o = {
        id, day: d, event, project, channel, data: { ...data }, moves, fins,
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
      const out = fn(o); tidy(o); check(o);
      db.run('UPDATE ops SET data=? WHERE id=?', JSON.stringify(o.data), id);
      return { id, out, op: byId(id) };
    });
  }
  /** 一批货在一个地方清零了，钱也要清零：撤销、补运费留下的零头补进卖掉的成本 */
  function tidy(o) {
    const seen = new Set(); for (const m of [...o.moves]) { const key = `${m.item}|${m.place}|${m.lot}`; if (seen.has(key)) continue; seen.add(key); const r = db.get(`SELECT COALESCE(SUM(qty),0) AS q, COALESCE(SUM(cost),0) AS c FROM wh_moves WHERE item_id=? AND place_id=? AND ${m.lot ? 'lot_id=?' : 'lot_id IS NULL'}`, m.item, m.place, ...(m.lot ? [m.lot] : [])); if (!r.q && r.c) o.move({ item: m.item, lot: m.lot, place: m.place, qty: 0, cost: -r.c, reason: 'recost' }); }
  }
  function check({ moves, fins }) {
    for (const c of EVEN) { const n = fins.reduce((a, f) => a + (f.cat === c ? f.amount : 0), 0); if (n) throw new Unbalanced(`${c === 'due' ? '欠款' : '转账'}两边差 ${n / 100} 元`); }
    const by = new Map(); for (const m of moves) if (m.reason === 'move') { const x = by.get(m.item) || [0, 0]; x[0] += m.qty; x[1] += m.cost; by.set(m.item, x); } for (const [q, c] of by.values()) if (q || c) throw new Unbalanced('调拨两边的件数对不上');
  }
  /** 撤销。货已经又卖掉、又搬走的，撤了会变成负数，先拦下 */
  function undo(id, { who = '', k, note = '撤销', force = false } = {}) {
    return db.tx(() => {
      const old = byId(id); if (!old) throw new HttpError(404, 'OP_NOT_FOUND', '没有这次操作'); if (old.undo_of) throw bad('这是一次撤销，不能再撤'); const done = db.get('SELECT * FROM ops WHERE undo_of=?', id); if (done) return { id: done.id, replayed: true, op: done };
      const moves = db.all('SELECT * FROM wh_moves WHERE op_id=? ORDER BY id', id), fins = db.all('SELECT * FROM fin_moves WHERE op_id=? ORDER BY id', id);
      if (!force) {
        const need = new Map(); for (const m of moves) if (m.lot_id) { const key = `${m.item_id}|${m.place_id}|${m.lot_id}`; need.set(key, (need.get(key) || 0) + m.qty); }
        for (const [key, q] of need) if (q > 0) { const [i, p, l] = key.split('|').map(Number), now = db.get('SELECT COALESCE(SUM(qty),0) n FROM wh_moves WHERE item_id=? AND place_id=? AND lot_id=?', i, p, l).n; if (now < q) { const it = db.get('SELECT name, spec FROM wh_items WHERE id=?', i); throw new HttpError(409, 'USED', `「${it.name}${it.spec ? ' ' + it.spec : ''}」已经卖掉或搬走了 ${q - now} 件，不能整笔撤销。用盘点或报损来更正`); } }
      }
      const locked = conf.dayOf(old.at) !== old.day; // 锁了账的月份不动，更正记在今天
      return run({ k: k || `undo:${id}`, kind: 'undo', ref: [old.ref_kind, old.ref_id], event: old.event_id, project: old.project_id, channel: old.channel, day: conf.mustDay(old.day), who, note, undoOf: id, data: { kind: old.kind, ...(locked && { from: old.day }) } }, (o) => {
        const day = (d) => conf.mustDay(d);
        for (const m of moves) o.move({ item: m.item_id, lot: m.lot_id, place: m.place_id, qty: -m.qty, cost: -m.cost, sales: -m.sales, reason: m.reason, event: m.event_id, channel: m.channel, day: day(m.day) });
        for (const f of fins) o.fin({ account: f.account_id, due: f.due_id, amount: -f.amount, cat: f.cat, event: f.event_id, project: f.project_id, channel: f.channel, day: day(f.day), note: f.note });
      });
    });
  }
  return { run, undo, byId, byKey, live, undone };
}
