/* 经营后台接口：现场。取货员能开单、核对装箱、数货；差数怎么处理、收多少钱，要场次负责人以上。谁都看不到成本 */
import { bad, HttpError, readJson } from '../lib/http.js';
import { today } from '../lib/validate.js';

const BIG = 512 * 1024, P = '/api/admin/erp';
export function manageFieldRoutes({ r, erp, live, audit, events, books, db }) {
  const { field, docs, stock, conf } = erp, name = (u) => u.name || u.username, ev = (req, v) => { const id = Number(v); if (!Number.isSafeInteger(id) || (req.user.events && !req.user.events.includes(id))) throw new HttpError(404, 'EVENT_NOT_FOUND', '展会不存在或已被删除'); return id; };
  const boss = (req) => req.user.role !== 'staff', moved = () => live.erpChanged(true);
  /** 这个账号在经营后台能看到什么 */
  r.add('GET', P + '/me', ({ req }) => { const { session, ...u } = req.user; return { user: u, on: conf.get().on, opened: conf.get().opened, active: conf.active(), locked: conf.get().locked }; }, 'staff');
  r.add('GET', P + '/field/:event', ({ req, params }) => { const d = field.look(ev(req, params.event)); if (!boss(req)) { delete d.till; delete d.last; delete d.slack; } return d; }, 'staff');
  r.add('POST', P + '/field/:event/gift', async ({ req, params }) => { const out = field.gift(ev(req, params.event), await readJson(req), name(req.user)); if (!out.replayed) moved(); return out; }, 'staff');
  r.add('DELETE', P + '/field/:event/gift/:id', ({ req, params }) => { const out = field.ungift(ev(req, params.event), Number(params.id), name(req.user)); moved(); return out; }, 'staff');
  r.add('POST', P + '/field/:event/float', async ({ req, params }) => { const id = ev(req, params.event); field.float(id, await readJson(req), name(req.user)); audit(req, '放备用零钱', events.get(id).name); live.erpChanged(); return { till: field.look(id).till }; }, 'lead');
  /** 现场用现金买东西、给帮手垫钱：从这场的现金盒出，记成这场的费用 */
  r.add('POST', P + '/field/:event/paid', async ({ req, params }) => { const id = ev(req, params.event), b = await readJson(req), day = today(); if (!conf.active()) throw new HttpError(409, 'ERP_OFF', '经营功能还没打开，或者还没开账'); db.tx(() => { const k = 'paid:' + b.k; if (typeof b.k !== 'string' || b.k.length < 8) throw bad('缺少防重号'); if (erp.ops.byKey(k)) return; const box = erp.money.box(id), s = books.saveSpend({ name: b.name, amount: b.amount, income: false, event: id, from: day, to: day, note: '从现金盒付' }); erp.spent(s, { account: box, who: name(req.user) }); erp.ops.run({ k, kind: 'mark', ref: ['spend0', s.id], event: id, who: name(req.user) }, () => {}); }); audit(req, '记费用', String(b.name)); live.erpChanged(); return { till: field.look(id).till }; }, 'lead');
  /** 取货员只数货：存成一份点数，负责人打开收摊页接着做 */
  r.add('PUT', P + '/field/:event/count', async ({ req, params }) => { const id = ev(req, params.event), b = await readJson(req, BIG), l = (Array.isArray(b.counts) ? b.counts : []).slice(0, 3000).filter((c) => Number.isSafeInteger(c?.item) && Number.isSafeInteger(c?.seen) && Number.isSafeInteger(c?.base)).map(({ item, seen, base }) => ({ item, seen, base })); conf.set({ notes: { ...conf.get().notes, ['count:' + id]: { at: Date.now(), who: name(req.user), counts: l } } }); return { ok: true }; }, 'staff');
  r.add('GET', P + '/field/:event/count', ({ req, params }) => ({ count: conf.get().notes['count:' + ev(req, params.event)] || null }), 'staff');
  r.add('POST', P + '/field/:event/preview', async ({ req, params }) => ({ plan: field.preview(ev(req, params.event), await readJson(req, BIG)) }), 'lead');
  r.add('POST', P + '/field/:event/close', async ({ req, params }) => { const id = ev(req, params.event), doc = field.close(id, await readJson(req, BIG), name(req.user)), { ['count:' + id]: _, ...notes } = conf.get().notes; conf.set({ notes }); audit(req, '收摊对账', events.get(id).name); live.catalogChanged(); moved(); return { doc }; }, 'lead');
  r.add('POST', P + '/field/close/:id/undo', ({ req, params }) => { const d = docs.row(Number(params.id)); ev(req, d.event_id); const doc = field.unclose(d.id, name(req.user)); audit(req, '撤销收摊', d.no); live.catalogChanged(); moved(); return { doc }; }, 'lead');
  /* ---------- 装箱 ---------- */
  r.add('GET', P + '/pack/:event', ({ req, params }) => { const id = ev(req, params.event); return { packs: docs.all({ kind: 'pack', event: id, limit: 50 }).docs.map((d) => docs.get(d.id)), ...(boss(req) && { suggest: conf.active() ? field.suggest(id) : [] }) }; }, 'staff');
  r.add('PUT', P + '/pack/:event/check/:id', async ({ req, params }) => { const id = ev(req, params.event), d = docs.row(Number(params.id)); if (d.kind !== 'pack' || d.event_id !== id) throw new HttpError(404, 'NOT_FOUND', '没有这张单'); const b = await readJson(req, BIG), x = JSON.parse(d.data); x.ok = (Array.isArray(b.ok) ? b.ok : []).filter(Number.isSafeInteger).slice(0, 1000); x.gear = (x.gear || []).map((g, i) => ({ ...g, ok: Array.isArray(b.gear) && b.gear.includes(i) })); erp.docs.note(d.id, x); live.erpChanged(); return { ok: true }; }, 'staff');
  r.add('POST', P + '/pack/:event', async ({ req, params }) => { const id = ev(req, params.event), b = await readJson(req, BIG), doc = docs.save('pack', b.id || 0, { ...b, event: id }, name(req.user)); audit(req, b.done === false ? '存装箱清单' : '装箱出发', `${events.get(id).name} ${doc.no}`); live.catalogChanged(); moved(); return { doc }; }, 'lead');
}
