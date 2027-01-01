/* 资金：账户、钱的流水、应收应付。余额和欠款一律从流水加出来 */
import { bad, HttpError } from '../lib/http.js';
import { date, int, isId, text } from '../lib/validate.js';

export const ACCOUNTS = { wechat: '微信', alipay: '支付宝', cash: '现金', bank: '银行卡', platform: '网店', box: '现金盒', unsorted: '还没分收款方式', other: '其他' };
/** 钱的分类。in 算收入，out 算费用，其余不影响赚了多少 */
export const IN = { sale: '卖货', agent: '代卖分给货主', refund: '退款', post_in: '收的邮费', claim: '快递赔款', other: '其他收入' };
export const COST = { spend: '摊位、路费等', draft: '稿费', sample: '打样', wage: '代摆工钱', fee: '手续费、抽成', royalty: '销量分成', post: '快递费', pack: '包材', share: '合伙分成', diff: '对账差额' };
/** 稿费、打样：说好了先记欠着，付款那天才算费用 */
const LATER = ['draft', 'sample'];

export function createMoney(db, conf) {
  const must = (id) => (isId(id) && db.get('SELECT * FROM fin_accounts WHERE id=?', id)) || (() => { throw new HttpError(404, 'NOT_FOUND', '没有这个账户'); })();
  const add = (name, kind, event = null) => Number(db.run('INSERT INTO fin_accounts(name,kind,event_id,sort,created_at) VALUES(?,?,?,?,?)', name, kind, event, Object.keys(ACCOUNTS).indexOf(kind), Date.now()).lastInsertRowid);
  const of = (kind) => db.get('SELECT id FROM fin_accounts WHERE kind=? AND off=0 ORDER BY id LIMIT 1', kind)?.id || add(ACCOUNTS[kind], kind);
  /** 第一次用：常用的几个账户建好 */
  const ensure = () => { for (const k of ['wechat', 'alipay', 'cash', 'bank', 'unsorted']) of(k); };
  const boxRow = (event) => db.get('SELECT * FROM fin_accounts WHERE event_id=?', event);
  /** 这一场的现金盒。收过摊、钱拿走了的，再有现金就直接进「现金」 */
  function box(event, make = true) { const b = boxRow(event); if (b) return b.off ? of('cash') : b.id; if (!make) return 0; const e = db.get('SELECT name FROM events WHERE id=?', event); return add(('现金盒 ' + (e?.name || '')).slice(0, 50), 'box', event); }
  /** 收款方式 → 进哪个账户 */
  const forPay = (pay, event) => (pay === 'wechat' || pay === 'alipay' ? of(pay) : pay === 'cash' ? (event ? box(event) : of('cash')) : of('unsorted'));
  const balance = (id) => db.get('SELECT COALESCE(SUM(amount),0) AS n FROM fin_moves WHERE account_id=?', id).n;
  /** 余额填过没有。一次填完期初的老库都算填过；现金盒、还没分方式的从 0 开始，不用填 */
  const blankOf = () => { const c = conf.get(); if (c.opened && c.step !== 2) return () => false; const done = new Set(db.all("SELECT ref_id AS id FROM erp_marks WHERE kind='account'").map((x) => x.id)); return (a) => !done.has(a.id) && !['box', 'unsorted'].includes(a.kind); };
  const accounts = () => { const blank = blankOf(), sum = new Map(db.all('SELECT account_id AS id, SUM(amount) AS n FROM fin_moves WHERE account_id IS NOT NULL GROUP BY account_id').map((x) => [x.id, x.n])); return db.all('SELECT * FROM fin_accounts ORDER BY off, sort, id').map((a) => ({ id: a.id, name: a.name, kind: a.kind, event: a.event_id || 0, off: !!a.off, note: a.note, balance: sum.get(a.id) || 0, ...(blank(a) && { blank: true }) })); };
  function saveAccount(id, b) {
    const name = text(b.name, '名字', 30, { required: true }), note = text(b.note, '备注', 100);
    if (id) { const a = must(id); if (b.off === true && balance(id)) throw bad('里面还有钱，先转走再停用'); db.run('UPDATE fin_accounts SET name=?, note=?, off=? WHERE id=?', name, note, b.off === true ? 1 : 0, a.id); return must(id); }
    if (!['wechat', 'alipay', 'cash', 'bank', 'platform', 'other'].includes(b.kind)) throw bad('选一下是什么账户'); return must(add(name, b.kind));
  }
  /* ---------- 应收应付 ---------- */
  const dueRow = (id) => (isId(id) && db.get('SELECT * FROM fin_dues WHERE id=?', id)) || (() => { throw new HttpError(404, 'NOT_FOUND', '没有这笔欠款'); })();
  const owed = (id) => db.get('SELECT COALESCE(SUM(amount),0) AS n FROM fin_moves WHERE due_id=?', id).n;
  const addDue = (d) => Number(db.run('INSERT INTO fin_dues(dir,kind,person_id,title,ref_kind,ref_id,event_id,project_id,due_on,op_id,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', d.dir, d.kind, d.person || 0, String(d.title || '').slice(0, 110), d.ref?.[0] || '', d.ref?.[1] || 0, d.event || 0, d.project || 0, d.on || '', d.op || 0, String(d.note || '').slice(0, 250), Date.now()).lastInsertRowid);
  /** 一直往上加的欠款（代卖、寄售、代摆、网店）：同一份约定只开一笔，出了结算单再开新的 */
  function running(kind, id, d) { return db.get('SELECT id FROM fin_dues WHERE ref_kind=? AND ref_id=? AND closed=0 ORDER BY id DESC LIMIT 1', kind, id)?.id || addDue({ ...d, ref: [kind, id] }); }
  /** 说好了要付 / 要收。稿费、打样先挂着，付款那天才算费用 */
  function plan(o, due, amount, cat, extra = {}) { const wait = LATER.includes(cat); o.fin({ due, amount, cat: wait ? 'wait' : cat, ...extra }); }
  /** 付一笔、收一笔。amount 正数；超过欠的不让付 */
  function pay(o, id, amount, account, { over = false } = {}) {
    const d = dueRow(id), left = owed(id), way = left > 0 ? 1 : -1; if (!left) throw bad('这笔已经结清了'); if (amount > Math.abs(left) && !over) throw bad(`最多 ${Math.abs(left) / 100} 元`);
    const x = { event: d.event_id, project: d.project_id }; o.fin({ account, amount: way * amount, cat: 'due', ...x }); o.fin({ due: id, amount: -way * amount, cat: 'due', ...x });
    if (LATER.includes(d.kind)) { o.fin({ amount, cat: 'wait', ...x }); o.fin({ amount: -amount, cat: d.kind, ...x }); }
  }
  const dueView = (d, left) => ({ id: d.id, dir: left ? (left > 0 ? 'in' : 'out') : d.dir, kind: d.kind, person: d.person_id, title: d.title, ref: [d.ref_kind, d.ref_id], event: d.event_id, project: d.project_id, on: d.due_on, closed: !!d.closed, left: Math.abs(left), note: d.note, at: d.created_at });
  function dues({ all = false, person = 0 } = {}) {
    const sum = new Map(db.all('SELECT due_id AS id, SUM(amount) AS n FROM fin_moves WHERE due_id IS NOT NULL GROUP BY due_id').map((x) => [x.id, x.n]));
    return db.all(`SELECT * FROM fin_dues WHERE 1=1${person ? ' AND person_id=' + Number(person) : ''} ORDER BY due_on='', due_on, id DESC LIMIT 3000`).map((d) => dueView(d, sum.get(d.id) || 0)).filter((d) => all || d.left);
  }
  function editDue(id, b) { const d = dueRow(id); db.run('UPDATE fin_dues SET due_on=?, note=? WHERE id=?', b.on === undefined ? d.due_on : date(b.on, '日期'), b.note === undefined ? d.note : text(b.note, '备注', 120), id); return dueView(dueRow(id), owed(id)); }
  const amount = (v, name = '金额') => int(v, name, 1, 1e10);
  return { must, of, ensure, box, boxRow, forPay, balance, accounts, saveAccount, dueRow, owed, addDue, running, plan, pay, dues, dueView, editDue, amount };
}
