/* 经营后台接口：资金、售后、结算、报表。带钱的只有超级管理员；售后场次负责人能处理自己那场的 */
import { bad, HttpError, readJson } from '../lib/http.js';
import { date, int, text, today } from '../lib/validate.js';
import { xlsx } from '../lib/xlsx.js';
import { TERMS } from '../erp/settle.js';

const BIG = 512 * 1024, P = '/api/admin/erp', S = 'super';
export function manageMoneyRoutes({ r, erp, live, audit, limiter, books, db }) {
  const { money, ops, conf, docs, channel, after, settle, project, ask } = erp, who = (req) => req.user.name || req.user.username, done = (goods = false) => { live.erpChanged(goods); return { ok: true }; }, need = () => conf.need();
  const file = (res, buf, name) => { res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="file.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx` }); res.end(buf); };
  const day = (v, no) => date(v || '', '日期') || no, num = (v) => Number(v) || 0;
  /* ---------- 总览 ---------- */
  let cache = new Map(); // 几秒内的多次变化合成一次，几个人同时开着也只算一遍
  r.add('GET', P + '/home', async ({ req }) => { const key = req.user.role + '|' + (req.user.events || []).join(','), old = cache.get(key), mark = `${db.get('SELECT MAX(id) AS n FROM ops').n}|${db.get('SELECT MAX(updated_at) AS n FROM orders').n}|${db.get('SELECT MAX(id) AS n FROM pj_todos').n}`; if (old && old.mark === mark && Date.now() - old.at < 60000) return old.out; const out = ask('home', { role: req.user.role, scope: req.user.events }); if (cache.size > 30) cache = new Map(); const x = { at: Date.now(), mark, out }; cache.set(key, x); out.catch(() => cache.delete(key)); return out; }, 'lead');
  /* ---------- 账户 ---------- */
  r.add('GET', P + '/accounts', () => { money.ensure(); return { accounts: money.accounts(), started: conf.started(), opened: conf.get().opened }; }, S);
  const saveAccount = async ({ req, params }) => { const a = money.saveAccount(num(params.id), await readJson(req)); audit(req, '改账户', a.name); return done(); }; r.add('POST', P + '/accounts', saveAccount, S); r.add('PUT', P + '/accounts/:id', saveAccount, S);
  r.add('GET', P + '/ledger', ({ query }) => ask('ledger', Object.fromEntries([...['account', 'due', 'event', 'project', 'before'].filter((k) => query.get(k)).map((k) => [k, num(query.get(k))]), ...['cat', 'from', 'to'].filter((k) => query.get(k)).map((k) => [k, query.get(k).slice(0, 20)])])), S);
  /** 转账、提现：只是换个地方。自己垫钱、拿走：只动余额，不算收入也不算亏 */
  r.add('POST', P + '/transfer', async ({ req }) => {
    need(); const b = await readJson(req), n = money.amount(b.amount), fee = int(b.fee ?? 0, '手续费', 0, 1e8), d = conf.mustDay(day(b.day, today())), kind = b.kind; if (!['move', 'in', 'out'].includes(kind)) throw bad('选一下是转账、垫钱还是拿走');
    db.tx(() => ops.run({ k: b.k && 'transfer:' + b.k, kind: kind === 'move' ? 'transfer' : 'own', day: d, who: who(req), note: text(b.note, '备注', 60) || { move: '转账', in: '自己垫进来', out: '自己拿走' }[kind] }, (o) => { const a = money.must(b.from || b.account).id; if (kind === 'move') { const t = money.must(b.to).id; if (a === t) throw bad('两个账户是同一个'); o.fin({ account: a, amount: -n, cat: 'move' }); o.fin({ account: t, amount: n, cat: 'move' }); if (fee) o.fin({ account: a, amount: -fee, cat: 'fee' }); } else o.fin({ account: a, amount: kind === 'in' ? n : -n, cat: 'own' }); }));
    audit(req, { move: '转账', in: '垫钱', out: '拿走' }[kind], `${n / 100} 元`); return done();
  }, S);
  /** 和实际余额核对：差多少记一笔“对账差额” */
  r.add('POST', P + '/accounts/:id/adjust', async ({ req, params }) => { need(); const a = money.must(num(params.id)), b = await readJson(req), real = int(b.real, '实际余额', -1e10, 1e10), blank = money.accounts().find((x) => x.id === a.id)?.blank; if (blank) { docs.fill({ k: b.k || 'adjust-' + Date.now(), accounts: [{ id: a.id, real, base: money.balance(a.id) }] }, who(req)); audit(req, '填余额', a.name); return { ...done(), diff: 0, first: true }; } /* 头一回填：是期初数，不是差额 */ const diff = real - money.balance(a.id); if (diff) db.tx(() => ops.run({ k: b.k && 'adjust:' + b.k, kind: 'adjust', who: who(req), note: text(b.note, '备注', 60) || '核对余额' }, (o) => o.fin({ account: a.id, amount: diff, cat: 'diff' }))); audit(req, '核对余额', `${a.name} 差 ${diff / 100} 元`); return { ...done(), diff }; }, S);
  /** 撤销一次：转账、付款、到账这些。卖货、单据、收摊有自己的撤法 */
  const CAN = new Set(['transfer', 'own', 'adjust', 'pay', 'payout', 'invest', 'float', 'writeoff', 'owe', 'return', 'ship']);
  r.add('POST', P + '/ops/:id/undo', ({ req, params }) => { const o = ops.byId(num(params.id)); if (!o) throw new HttpError(404, 'NOT_FOUND', '没有这次操作'); if (!CAN.has(o.kind)) throw bad('这一笔要到它自己那页去撤'); ops.undo(o.id, { who: who(req) }); audit(req, '撤销', o.note || o.kind); return done(true); }, S);
  /* ---------- 应收应付 ---------- */
  r.add('GET', P + '/dues', ({ query }) => ({ dues: money.dues({ all: query.get('all') === '1', person: num(query.get('person')) }).slice(0, 500) }), S);
  r.add('POST', P + '/dues', async ({ req }) => { need(); const b = await readJson(req), n = money.amount(b.amount), dir = b.dir === 'in' ? 'in' : 'out', cat = dir === 'in' ? 'other' : ['spend', 'draft', 'sample', 'post', 'pack', 'wage'].includes(b.cat) ? b.cat : 'spend', person = num(b.person), event = num(b.event), pid = num(b.project); if (person) project.person(person); if (pid) project.project(pid); if (event && !db.get('SELECT 1 FROM events WHERE id=?', event)) throw bad('没有这场展会'); db.tx(() => ops.run({ k: b.k && 'owe:' + b.k, kind: 'owe', event, project: pid, who: who(req), note: text(b.title, '说明', 60, { required: true }) }, (o) => { const due = money.addDue({ dir, kind: cat, person, title: text(b.title, '说明', 60), event, project: pid, on: day(b.on, ''), op: o.id }); if (dir === 'in') o.fin({ due, amount: n, cat }); else money.plan(o, due, -n, cat); })); audit(req, dir === 'in' ? '记应收' : '记应付', String(b.title).slice(0, 30)); return done(); }, S);
  r.add('PUT', P + '/dues/:id', async ({ req, params }) => { const d = money.editDue(num(params.id), await readJson(req)); done(); return { due: d }; }, S);
  r.add('POST', P + '/dues/:id/pay', async ({ req, params }) => { need(); const b = await readJson(req), id = num(params.id), d = money.dueRow(id), n = money.amount(b.amount); db.tx(() => ops.run({ k: b.k && 'pay:' + b.k, kind: 'pay', ref: ['due', id], event: d.event_id, project: d.project_id, day: conf.mustDay(day(b.day, today())), who: who(req), note: d.title || '付款' }, (o) => money.pay(o, id, n, money.must(b.account).id))); audit(req, '收付款', `${d.title} ${n / 100} 元`); return done(); }, S);
  /** 收不回来、不用付了 */
  r.add('POST', P + '/dues/:id/writeoff', async ({ req, params }) => { need(); const id = num(params.id), d = money.dueRow(id), left = money.owed(id); if (!left) throw bad('这笔已经结清了'); db.tx(() => ops.run({ kind: 'writeoff', ref: ['due', id], event: d.event_id, project: d.project_id, who: who(req), note: '不收不付了' }, (o) => { o.fin({ due: id, amount: -left, cat: ['draft', 'sample'].includes(d.kind) ? 'wait' : 'diff' }); })); audit(req, '核销欠款', `${d.title} ${left / 100} 元`); return done(); }, S);
  /* ---------- 费用：和账本里是同一份，多了从哪个账户付 ---------- */
  r.add('GET', P + '/spends', () => { const w = erp.spendWays(); return { spends: books.spends().map((s) => ({ ...s, ...(w[s.id] && { account: w[s.id].account, project: w[s.id].project, cat: w[s.id].cat }) })) }; }, S);
  r.add('POST', P + '/spends', async ({ req }) => { const b = await readJson(req), id = b.id; const s = db.tx(() => { if (num(b.account)) { need(); erp.start(who(req)); } /* 写了从哪个账户付的，就是动了钱 */ const x = books.saveSpend(b); erp.spent(x, { account: num(b.account), project: num(b.project), cat: b.cat, who: who(req) }); return x; }); audit(req, id ? '改费用' : '记费用', s.name); done(); return { id: s.id }; }, S);
  r.add('DELETE', P + '/spends/:id', ({ req, params }) => { const s = db.tx(() => { erp.unspent(num(params.id), who(req)); return books.dropSpend(num(params.id)); }); audit(req, '删费用', s.name); return done(); }, S);
  r.add('GET', P + '/budgets', async () => ({ budgets: await ask('budgets') }), S);
  r.add('PUT', P + '/budgets', async ({ req }) => { erp.budget(await readJson(req)); done(); return { budgets: await ask('budgets') }; }, S);
  /* ---------- 账单核对 ---------- */
  r.add('GET', P + '/bills', ({ query }) => channel.bills({ source: query.get('source') || '', state: query.get('state') || '', before: num(query.get('before')) || undefined }), S);
  r.add('POST', P + '/bills/match', async ({ req }) => { const n = channel.match('wechat') + channel.match('alipay'); audit(req, '账单配对', `${n} 笔`); done(); return { n }; }, S);
  r.add('POST', P + '/bills/:id', async ({ req, params }) => { need(); channel.settleBill(num(params.id), await readJson(req), who(req)); return done(); }, S);
  r.add('POST', P + '/payout', async ({ req }) => { need(); const b = await readJson(req); channel.payout(b.channel, b, who(req)); audit(req, '平台到账', `${b.amount / 100} 元`); return done(); }, S);
  /* ---------- 售后 ---------- */
  r.add('GET', P + '/after', ({ req, query }) => after.all({ before: num(query.get('before')) || undefined, scope: req.user.events }), 'lead');
  r.add('GET', P + '/after/:kind/:id', ({ req, params }) => { if (params.kind !== 'order' && req.user.role === 'lead') throw new HttpError(403, 'FORBIDDEN', '你的账号没有这个权限'); return after.look(params.kind, num(params.id), req.user.events); }, 'lead');
  r.add('POST', P + '/after', async ({ req }) => { const b = await readJson(req, BIG); if (req.user.role !== 'super') { delete b.account; delete b.postFrom; if (b.post || b.kind === 'claim') throw new HttpError(403, 'FORBIDDEN', '快递费和赔款只有超级管理员能记'); } const x = after.make(b, who(req), req.user.events); audit(req, '售后', `${x.no} ${x.refNo}`); live.catalogChanged(); done(true); return { after: x }; }, 'lead');
  r.add('DELETE', P + '/after/:id', ({ req, params }) => { const x = after.undo(num(params.id), who(req), req.user.events); audit(req, '撤销售后', x.no); live.catalogChanged(); done(true); return { after: x }; }, 'lead');
  /* ---------- 约定和结算 ---------- */
  r.add('GET', P + '/terms', () => ({ terms: settle.terms(), waiting: settle.waiting().map((t) => t.id), sheets: settle.sheets() }), S);
  const saveTerm = async ({ req, params }) => { const t = settle.saveTerm(num(params.id), await readJson(req)); audit(req, '改约定', TERMS[t.kind]); done(); return { term: t }; }; r.add('POST', P + '/terms', saveTerm, S); r.add('PUT', P + '/terms/:id', saveTerm, S);
  r.add('POST', P + '/terms/:id/draft', async ({ req, params }) => settle.draft(num(params.id), await readJson(req)), S);
  r.add('POST', P + '/terms/:id/sheet', async ({ req, params }) => { const s = settle.make(num(params.id), await readJson(req), who(req)); audit(req, '出结算单', s.no); done(); return { sheet: s }; }, S);
  r.add('POST', P + '/terms/:id/invest', async ({ req, params }) => { need(); settle.invest(num(params.id), await readJson(req), who(req)); return done(); }, S);
  r.add('GET', P + '/sheets/:id', ({ params }) => ({ sheet: settle.get(num(params.id)) }), S);
  r.add('DELETE', P + '/sheets/:id', ({ req, params }) => { const s = settle.drop(num(params.id), who(req)); audit(req, '撤结算单', s.no); done(); return { sheet: s }; }, S);
  r.add('POST', P + '/giveback/:id', async ({ req, params }) => { need(); settle.giveBack(num(params.id), await readJson(req), who(req)); audit(req, '还货主'); return done(true); }, S);
  /** 结算单、对账单导成表格，发给对方 */
  r.add('GET', P + '/sheets/:id/xlsx', ({ res, params }) => { const s = settle.get(num(params.id)), p = project.person(s.person), y = (n) => n / 100; file(res, xlsx([{ name: '结算单', widths: [34, 10, 10, 10, 14, 14, 14], rows: [[`${p.name} ${TERMS[s.kind]}结算单 ${s.no}`, '带来', '卖出', '退回', '卖了(元)', '抽成(元)', '小计(元)'], ...s.lines.map((l) => [l.name, l.brought || '', l.sold, l.back || '', y(l.gross), y(l.fee), y(Math.abs(l.amount))]), ...(s.adds || []).map((a) => [a.name, '', '', '', '', '', y(a.amount)]), [s.total > 0 ? '应转给我们' : '应付给你', '', '', '', '', '', y(Math.abs(s.total))], [`${s.from} 到 ${s.to}`, '', '', '', '', '', '']] }]), `结算单 ${p.name} ${s.no}`); }, S);
  /** 报价单：按批发价、寄售价列出来 */
  r.add('GET', P + '/quote.xlsx', async ({ res, query }) => { const tier = ['whole', 'consign', 'friend'].includes(query.get('tier')) ? query.get('tier') : 'whole', l = (await ask('stock', {})).filter((i) => !i.owner), price = new Map(db.all('SELECT item_id, price FROM wh_prices WHERE tier=?', tier).map((x) => [x.item_id, x.price])); file(res, xlsx([{ name: '报价单', widths: [14, 34, 24, 12, 12], rows: [['货号', '名字', '规格', '零售价', '给你的价'], ...l.filter((i) => price.has(i.id)).map((i) => [i.code, i.name, i.spec, (i.price || 0) / 100, price.get(i.id) / 100])] }]), `报价单 ${today()}`); }, S);
  /* ---------- 报表 ---------- */
  const range = (q) => { const to = day(q.get('to'), today()), from = day(q.get('from'), today().slice(0, 7) + '-01'); if (from > to || Date.parse(to) - Date.parse(from) > 1900 * 864e5) throw bad('时间范围不正确'); const by = ['day', 'month', 'year', 'event', 'project', 'channel'].includes(q.get('by')) ? q.get('by') : 'day'; return { from, to, by, event: num(q.get('event')), project: num(q.get('project')), channel: (q.get('channel') || '').slice(0, 16) }; };
  r.add('GET', P + '/report', ({ query }) => ask('span', range(query)), S);
  r.add('GET', P + '/report/items', async ({ query }) => ({ items: await ask('items', query.get('from') ? range(query) : {}) }), S);
  r.add('GET', P + '/report.xlsx', async ({ req, res, query }) => { limiter.take('csv:' + req.user.id, 10, 60000); const a = range(query), buf = await ask('book', a); audit(req, '导出报表', `${a.from} 到 ${a.to}`); file(res, buf, `经营报表 ${a.from} 到 ${a.to}`); }, S);
  r.add('PUT', P + '/days', async ({ req }) => { const b = await readJson(req), id = num(b.event), n = Number(b.days); if (!db.get('SELECT 1 FROM events WHERE id=?', id)) throw bad('没有这场展会'); if (!Number.isFinite(n) || n < 0 || n > 99) throw bad('天数不正确'); conf.set({ notes: { ...conf.get().notes, ['event:' + id]: { days: n } } }); return done(); }, S);
  r.add('PUT', P + '/lock', async ({ req }) => { const b = await readJson(req), c = conf.lock(String(b.month || '')); audit(req, c.locked ? '锁账' : '解锁账', c.locked); done(); return { locked: c.locked }; }, S);
}
