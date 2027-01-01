/* 单据：入库、装箱、调拨、送出报损、盘点、手工记的卖出。
   改单 = 冲掉旧的，按新的再记一次，两步在同一个事务里；两次都留着 */
import { bad, HttpError } from '../lib/http.js';
import { date, int, isId, list, text, today } from '../lib/validate.js';
import { OUT, split, TIERS } from './stock.js';
import { HELD } from './ops.js';

const MARK = { in: 'RK', pack: 'ZX', move: 'DB', out: 'CK', count: 'PD', sale: 'XS', close: 'ST', buy: 'DH', sheet: 'JS', after: 'SH' };
export const DOCS = { in: '入库', pack: '装箱', move: '调拨', out: '送出报损', count: '盘点', sale: '手工卖出', close: '收摊' };
export const NO = (db, kind, table = 'wh_docs') => { const pre = MARK[kind] + today().slice(2).replaceAll('-', ''), last = db.get(`SELECT no FROM ${table} WHERE no LIKE ? ORDER BY LENGTH(no) DESC, no DESC LIMIT 1`, pre + '%')?.no; return pre + String((last ? Number(last.slice(pre.length)) : 0) + 1).padStart(2, '0'); };
const num = (v, d = 0) => (v === undefined || v === null || v === '' ? d : int(v, '编号', 0, Number.MAX_SAFE_INTEGER));

export function createDocs(db, { conf, ops, stock, money, sale }) {
  const row = (id) => (isId(id) && db.get('SELECT * FROM wh_docs WHERE id=?', id)) || (() => { throw new HttpError(404, 'NOT_FOUND', '没有这张单'); })();
  const linesOf = (id) => db.all('SELECT l.*, i.code, i.name, i.spec, i.image, i.box FROM wh_doc_lines l JOIN wh_items i ON i.id=l.item_id WHERE l.doc_id=? ORDER BY l.id', id);
  const view = (d, lines = null) => ({ id: d.id, no: d.no, kind: d.kind, state: d.state, from: d.from_id, to: d.to_id, person: d.person_id, event: d.event_id, project: d.project_id, op: d.op_id, day: d.day, note: d.note, data: JSON.parse(d.data), who: d.who, version: d.version, at: d.created_at, ...(lines && { lines: lines.map((l) => ({ item: l.item_id, code: l.code, name: l.name, spec: l.spec, image: l.image, box: l.box, qty: l.qty, amount: l.amount, seen: l.seen, reason: l.reason, note: l.note })) }) });
  const get = (id) => view(row(id), linesOf(id));
  function all({ kind = '', event = 0, before = Number.MAX_SAFE_INTEGER, limit = 40 } = {}) {
    const rows = db.all(`SELECT d.*, (SELECT COALESCE(SUM(ABS(l.qty)),0) FROM wh_doc_lines l WHERE l.doc_id=d.id) AS n, (SELECT COUNT(*) FROM wh_doc_lines l WHERE l.doc_id=d.id) AS kinds FROM wh_docs d WHERE d.id<?${Object.hasOwn(DOCS, kind) ? ` AND d.kind='${kind}'` : ''}${event ? ' AND d.event_id=' + Number(event) : ''} ORDER BY d.id DESC LIMIT ?`, before, limit + 1);
    return { docs: rows.slice(0, limit).map((d) => ({ ...view(d), count: d.n, kinds: d.kinds })), more: rows.length > limit };
  }
  const QTY = { in: [1, 1e6], pack: [1, 1e6], move: [1, 1e6], out: [1, 1e6], count: [-1e6, 1e6], sale: [1, 1e6] };
  function parseLines(kind, l) {
    list(l, '货品', 1000); if (!l.length) throw bad('还没选货品'); const seen = new Set();
    return l.map((x) => { const it = stock.itemBy(x.item); if (stock.kitOf(it.id).length && kind !== 'sale') throw bad(`「${stock.full(it)}」是套装，选里面的单件`); const key = it.id + '|' + (x.reason || ''); if (seen.has(key)) throw bad(`「${stock.full(it)}」写了两行，合成一行`); seen.add(key);
      let qty = x.qty, was = null; if (kind === 'count') { was = int(x.seen, '数出来几件', 0, 1e6); qty = was - int(x.base, '应该有几件', -1e6, 1e6); } // 存的是差几件：盘点中途前面又卖掉的，不会被盖掉
      if (kind === 'out' && x.reason && !Object.hasOwn(OUT, x.reason)) throw bad('原因不正确');
      return { item: it, qty: int(qty, '件数', ...QTY[kind]), amount: x.amount === undefined || x.amount === null ? null : int(x.amount, '金额', 0, 1e10), seen: was, reason: x.reason || '', note: text(x.note, '备注', 60) }; });
  }
  /** 钱从哪付、进哪：{ account } 一次付清，{ person, on } 先欠着，都不给就是不记钱 */
  function wayOf(m, need = false) { if (!m) { if (need) throw bad('选一下钱从哪走'); return null; } if (m.account) return { account: money.must(m.account).id }; if (m.person) { if (!db.get('SELECT 1 FROM pj_people WHERE id=?', m.person)) throw bad('往来名册里没有这个人'); return { person: m.person, on: date(m.on, '付款日期') }; } if (need) throw bad('选一下钱从哪走'); return null; }
  function payable(o, way, amount, cat, d, title) { if (!amount) return; if (way.account) return o.fin({ account: way.account, amount: -amount, cat }); const due = money.addDue({ dir: 'out', kind: cat, person: way.person, title, ref: ['doc', d.id], event: d.event, on: way.on, op: o.id }); o.fin({ due, amount: -amount, cat }); }

  const POST = {
    in(o, d, lines) {
      const sum = lines.reduce((n, l) => n + (l.amount || 0), 0), extra = d.data.ship || 0, more = split(extra, lines.map((l) => l.amount || 0)), way = d.data.money;
      lines.forEach((l, i) => stock.bring(o, { item: l.item, place: d.to, qty: l.qty, total: l.amount === null && !extra ? null : (l.amount || 0) + more[i], reason: way ? 'in' : 'open', no: d.no })); if (way) payable(o, way, sum + extra, 'buy', d, '货款 ' + d.no);
    },
    move(o, d, lines) {
      const a = stock.placeBy(d.from), b = stock.placeBy(d.to);
      for (const l of lines) { stock.shift(o, { item: l.item, from: d.from, to: d.to, qty: l.qty }); stock.shelf(o, a.event_id, l.item, -l.qty); stock.shelf(o, b.event_id, l.item, l.qty, d.data.shelf === true); }
    },
    out(o, d, lines) { const e = stock.placeBy(d.from).event_id || 0; for (const l of lines) { stock.out(o, { item: l.item, place: d.from, qty: l.qty, reason: l.reason || d.data.reason || 'gift', event: d.event || e, strict: !e }); stock.shelf(o, e, l.item, -l.qty); } },
    count(o, d, lines) { const e = stock.placeBy(d.from).event_id || 0; for (const l of lines) { if (l.qty > 0) stock.gain(o, { item: l.item, place: d.from, qty: l.qty }); else if (l.qty < 0) stock.out(o, { item: l.item, place: d.from, qty: -l.qty, reason: 'count' }); stock.shelf(o, e, l.item, l.qty); } },
    sale(o, d, lines) {
      const x = d.data, rows = lines.map((l) => ({ item: l.item, qty: l.qty, net: l.amount || 0 })), into = x.due ? { due: x.due } : { account: x.account };
      sale.post(o, { lines: rows, place: d.from, into: stock.placeBy(d.from).kind === 'consign' ? null : into, channel: x.channel || 'hand', strict: true }); // 寄售点卖掉的，钱在对方那里
      if (x.postIn) o.fin({ ...into, amount: x.postIn, cat: 'post_in' }); for (const [k, cat] of [['post', 'post'], ['pack', 'pack']]) if (x[k]) o.fin({ account: x.postFrom || money.of('unsorted'), amount: -x[k], cat });
    },
  };
  POST.pack = POST.move;

  /** 存一张单。done=false 只存草稿，不动货 */
  function save(kind, id, b, who = '') {
    if (!Object.hasOwn(POST, kind)) throw bad('单据类型不正确');
    return db.tx(() => {
      const old = id ? row(id) : null; if (!old && b.k) { const op = ops.byKey('doc:' + b.k); if (op) return get(op.ref_id); } if (old && old.kind !== kind) throw bad('单据类型不对'); if (old?.state === 'void') throw bad('这张单已经作废了'); if (old && kind === 'sale' && old.state === 'done' && db.get("SELECT 1 FROM af_refunds WHERE ref_kind='doc' AND ref_id=? AND state='done'", id)) throw bad('这张单有售后，先撤售后再改'); if (old && JSON.parse(old.data).buy) throw bad('到货单不能直接改，作废以后重新收一次');
      if (old && b.version !== old.version) throw new HttpError(409, 'EDIT_CONFLICT', `${old.who || '有人'}刚刚也改了这张单，看一眼最新的再改`);
      const lines = parseLines(kind, b.lines), was = old ? JSON.parse(old.data) : {}, d = { from: num(b.from), to: num(b.to), person: num(b.person), event: num(b.event), project: num(b.project), day: date(b.day, '日期') || old?.day || today(), note: text(b.note, '备注', 120), data: {} };
      if (kind === 'in') { d.to ||= stock.main(); d.data = { ship: int(b.ship ?? 0, '运费', 0, 1e9), money: wayOf(b.money) }; if (!d.data.money && lines.some((l) => l.item.owner_id && l.amount)) throw bad('帮别人卖的货不用填成本'); }
      if (kind === 'pack') { if (!isId(d.event) || !db.get("SELECT 1 FROM events WHERE id=? AND status<>'deleted'", d.event)) throw bad('选一下是哪场展会'); d.from ||= stock.main(); d.to = stock.eventPlace(d.event); d.data = { shelf: b.shelf === true, gear: list(b.gear ?? [], '用品', 200).map((g) => ({ name: text(g.name, '用品', 30, { required: true }), qty: int(g.qty ?? 1, '件数', 1, 9999), ok: g.ok === true })) }; }
      if (kind === 'move' && (!d.from || !d.to)) throw bad('选好从哪搬到哪'); if (['out', 'count', 'sale'].includes(kind)) d.from ||= d.event ? stock.eventPlace(d.event) : stock.main(); for (const p of [d.from, d.to]) if (p) { const x = stock.placeBy(p); if (x.kind === 'direct') throw bad('直发的货不进出仓库'); if (!d.event && x.event_id && kind !== 'move') d.event = x.event_id; }
      if (kind === 'out') { const r = b.reason || 'gift'; if (!Object.hasOwn(OUT, r)) throw bad('原因不正确'); d.data = { reason: r }; }
      if (kind === 'sale') saleData(b, d, was, lines, old);
      const go = b.done !== false; if (old && old.state !== 'draft' && !go && kind !== 'sale') throw bad('已经记过账的单不能变回草稿');
      const v = [d.from, d.to, d.person, d.event, d.project, d.day, d.note, JSON.stringify(d.data), who, Date.now()]; const no = old?.no || NO(db, kind);
      if (old) db.run('UPDATE wh_docs SET from_id=?,to_id=?,person_id=?,event_id=?,project_id=?,day=?,note=?,data=?,who=?,updated_at=?,version=version+1 WHERE id=?', ...v, id);
      else id = Number(db.run("INSERT INTO wh_docs(from_id,to_id,person_id,event_id,project_id,day,note,data,who,updated_at,no,kind,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", ...v, no, kind, Date.now()).lastInsertRowid);
      db.run('DELETE FROM wh_doc_lines WHERE doc_id=?', id); for (const l of lines) db.run('INSERT INTO wh_doc_lines(doc_id,item_id,qty,amount,seen,reason,note) VALUES(?,?,?,?,?,?,?)', id, l.item.id, l.qty, l.amount, l.seen, l.reason, l.note);
      if (!go) { if (kind === 'sale') deposit(id, no, d, was, who, b); else db.run("UPDATE wh_docs SET state='draft' WHERE id=?", id); return get(id); }
      post(id, no, kind, d, lines, { old, who, k: !old && b.k }); return get(id);
    });
  }
  function post(id, no, kind, d, lines, { old = null, who = '', k = '' } = {}) {
    if (old?.op_id) undoOp(old, who); const at = d.day === today() ? Date.now() : Date.parse(d.day + 'T12:00:00+08:00');
    const r = ops.run({ k: k ? 'doc:' + k : undefined, kind, ref: ['doc', id], event: d.event, project: d.project, channel: kind === 'sale' ? d.data.channel : '', at, day: conf.mustDay(d.day), who, note: no }, (o) => POST[kind](o, { ...d, id, no }, lines));
    db.run("UPDATE wh_docs SET op_id=?, state='done' WHERE id=?", r.id, id);
  }
  /** 冲掉一张单那次操作，连网上能下的件数一起退 */
  function undoOp(d, who) {
    const held = HELD(ops.byId(d.op_id)); ops.undo(d.op_id, { who, note: d.no }); const a = d.from_id ? stock.placeBy(d.from_id).event_id : 0, b = d.to_id ? stock.placeBy(d.to_id).event_id : 0;
    if (!held) for (const l of db.all('SELECT item_id, SUM(qty) AS qty FROM wh_moves WHERE op_id=? AND place_id=? GROUP BY item_id', d.op_id, d.from_id || 0)) if (['pack', 'move', 'out', 'count'].includes(d.kind)) stock.online(a, stock.itemBy(l.item_id), -l.qty);
    if (!held && ['pack', 'move'].includes(d.kind)) for (const l of db.all("SELECT item_id, SUM(qty) AS qty FROM wh_moves WHERE op_id=? AND place_id=? AND reason='move' GROUP BY item_id", d.op_id, d.to_id || 0)) stock.online(b, stock.itemBy(l.item_id), -l.qty);
    for (const x of db.all('SELECT id FROM fin_dues WHERE op_id=? AND closed=0', d.op_id)) if (!money.owed(x.id)) db.run('UPDATE fin_dues SET closed=1 WHERE id=?', x.id);
  }
  /** 批发、零散卖出、预售。没付清的挂应收；预售先收定金，交货时才算收入 */
  function saleData(b, d, was, lines, old) {
    const tier = b.tier && Object.hasOwn(TIERS, b.tier) ? b.tier : '', x = { channel: ['whole', 'consign', 'hand', 'direct'].includes(b.channel) ? b.channel : tier === 'whole' ? 'whole' : tier === 'consign' ? 'consign' : 'hand', tier, postIn: int(b.postIn ?? 0, '收的邮费', 0, 1e8), post: int(b.post ?? 0, '付的邮费', 0, 1e8), pack: int(b.pack ?? 0, '包材', 0, 1e8), track: text(b.track, '快递单号', 40), deposit: was.deposit || 0, due: was.due || 0 };
    if (x.post || x.pack) x.postFrom = money.must(b.postFrom || b.account || money.of('unsorted')).id; const at = stock.placeBy(d.from);
    if (at.kind === 'consign') { x.channel = 'consign'; d.person = at.person_id; x.due = 0; } else if (b.owe === true || b.done === false || x.due) { if (!d.person) throw bad('没付清的，选一下是谁'); if (!db.get('SELECT 1 FROM pj_people WHERE id=?', d.person)) throw bad('往来名册里没有这个人'); x.due ||= money.addDue({ dir: 'in', kind: 'sale', person: d.person, title: b.done === false ? '预售' : '货款', event: d.event, on: date(b.on, '付款日期') }); } else x.account = money.must(b.account).id;
    if (lines.some((l) => l.amount === null)) throw bad('填一下卖了多少钱'); d.data = x; if (old?.state === 'wait' && b.done !== false && !x.due) throw bad('预售单要先有应收');
  }
  /** 预售收定金：钱到了，记成欠顾客的货 */
  function deposit(id, no, d, was, who, b) {
    const n = int(b.deposit ?? 0, '定金', 0, 1e9), x = d.data, more = n - (was.deposit || 0); db.run("UPDATE wh_docs SET state='wait', data=? WHERE id=?", JSON.stringify({ ...x, deposit: n }), id); db.run("UPDATE fin_dues SET ref_kind='doc', ref_id=?, title=? WHERE id=?", id, '预售 ' + no, x.due);
    if (more) { const account = money.must(b.account).id; ops.run({ kind: 'deposit', ref: ['deposit', id], event: d.event, who, note: no }, (o) => { o.fin({ account, amount: more, cat: 'due' }); o.fin({ due: x.due, amount: -more, cat: 'due' }); }); }
  }
  /** 作废：流水冲掉，单子留着 */
  function drop(id, who = '') {
    return db.tx(() => { const d = row(id); if (d.state === 'void') return get(id); if (d.kind === 'close') throw bad('收摊单在收摊页撤销'); const x = JSON.parse(d.data); if (d.kind === 'sale' && db.get("SELECT 1 FROM af_refunds WHERE ref_kind='doc' AND ref_id=? AND state='done'", id)) throw bad('这张单有售后，先撤售后'); if (d.op_id) undoOp(d, who);
      for (const o of db.all("SELECT o.id FROM ops o WHERE o.ref_kind='deposit' AND o.ref_id=? AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)", id)) ops.undo(o.id, { who }); if (x.due) { const left = money.owed(x.due); if (left) throw bad(`对方已经付过 ${Math.abs(left) / 100} 元，先把钱退了、或者撤掉那笔收款`); db.run('UPDATE fin_dues SET closed=1 WHERE id=?', x.due); }
      db.run("UPDATE wh_docs SET state='void', op_id=0, version=version+1, updated_at=? WHERE id=?", Date.now(), id); return get(id); });
  }
  /** 开账：数一遍货、填余额、填欠款。只能做一次；没卖过东西之前可以重来 */
  function open(b, who = '') {
    return db.tx(() => {
      if (conf.get().opened) throw bad('已经开始记了'); money.ensure(); conf.set({ opened: Date.now(), on: true, step: 1 }); stock.adopt(); const main = stock.main(), now = Date.now(), lines = list(b.lines ?? [], '货品', 5000).filter((l) => l.qty);
      const r = ops.run({ k: 'opening', kind: 'open', ref: ['open', 1], at: now, who, note: '开账' }, (o) => {
        for (const l of lines) { const it = stock.itemBy(l.item), place = l.place ? stock.placeBy(l.place).id : main, cost = l.cost === undefined || l.cost === null || it.owner_id ? null : int(l.cost, '每件成本', 0, 1e8), qty = int(l.qty, '件数', 1, 1e6); stock.bring(o, { item: it, place, qty, total: it.owner_id ? 0 : cost === null ? null : cost * qty, reason: 'open', no: '开账' }); if (cost === null && !it.owner_id) db.run('UPDATE wh_items SET legacy=1 WHERE id=?', it.id); }
        for (const a of list(b.accounts ?? [], '账户', 50)) { const n = int(a.amount, '余额', -1e10, 1e10); if (n) o.fin({ account: money.must(a.id).id, amount: n, cat: 'open' }); }
        for (const x of list(b.dues ?? [], '欠款', 200)) { const n = money.amount(x.amount), dir = x.dir === 'in' ? 'in' : 'out'; if (x.person && !db.get('SELECT 1 FROM pj_people WHERE id=?', x.person)) throw bad('往来名册里没有这个人'); const due = money.addDue({ dir, kind: 'open', person: x.person || 0, title: text(x.title, '说明', 60) || (dir === 'in' ? '以前没收的' : '以前没付的'), on: date(x.on, '日期'), op: o.id }); o.fin({ due, amount: dir === 'in' ? n : -n, cat: 'open' }); }
      });
      conf.set({ opened: now, on: true, step: 1 }); return r.id;
    });
  }
  /** 填期初数：今天数一部分货，明天再填余额，都行。记的是差几件：页面上看到的（base）和数出来的（seen）差多少，填的当中又卖掉的不会被盖掉 */
  function fill(b, who = '') {
    if (typeof b.k !== 'string' || b.k.length < 8) throw bad('缺少防重号'); const lines = list(b.lines ?? [], '货品', 5000), accounts = list(b.accounts ?? [], '账户', 50), dues = list(b.dues ?? [], '欠款', 200); if (!lines.length && !accounts.length && !dues.length) throw bad('还没填');
    return db.tx(() => {
      const again = ops.byKey('fill:' + b.k); if (again) return again.id; const main = stock.main(); money.ensure();
      return ops.run({ k: 'fill:' + b.k, kind: 'open', ref: ['open', 2], who, note: '期初数' }, (o) => {
        o.data.marks = []; const seen = new Set(), mark = (kind, id) => { if (!stock.marked(kind, id)) { stock.mark(kind, id, who); o.data.marks.push([kind, id]); } };
        for (const l of lines) {
          const it = stock.itemBy(l.item), place = l.place ? stock.placeBy(l.place).id : main, key = it.id + '|' + place; if (seen.has(key)) throw bad(`「${stock.full(it)}」写了两行`); seen.add(key); if (stock.kitOf(it.id).length) throw bad(`「${stock.full(it)}」是套装，数里面的单件`); if (stock.placeBy(place).kind === 'direct') throw bad('直发的货不用数');
          const diff = int(l.seen, '数出来几件', 0, 1e6) - int(l.base ?? 0, '原来几件', -1e6, 1e6), cost = l.cost === undefined || l.cost === null || it.owner_id ? null : int(l.cost, '每件成本', 0, 1e8), first = !stock.filled(it.id), per = it.owner_id ? 0 : cost;
          if (diff > 0) stock.bring(o, { item: it, place, qty: diff, total: per === null ? null : per * diff, reason: 'open', no: '期初' }); else if (diff < 0) stock.out(o, { item: it, place, qty: -diff, reason: 'count' }); if (first) stock.cover(o, it, { except: place, per }); if (per === null) db.run('UPDATE wh_items SET legacy=1 WHERE id=?', it.id); mark('item', it.id);
        }
        for (const a of accounts) { const acc = money.must(a.id), n = int(a.real, '余额', -1e10, 1e10) - int(a.base ?? 0, '原来的余额', -1e11, 1e11); if (n) o.fin({ account: acc.id, amount: n, cat: 'open' }); mark('account', acc.id); }
        for (const x of dues) { const n = money.amount(x.amount), dir = x.dir === 'in' ? 'in' : 'out'; if (x.person && !db.get('SELECT 1 FROM pj_people WHERE id=?', x.person)) throw bad('往来名册里没有这个人'); const due = money.addDue({ dir, kind: 'open', person: x.person || 0, title: text(x.title, '说明', 60) || (dir === 'in' ? '以前没收的' : '以前没付的'), on: date(x.on, '日期'), op: o.id }); o.fin({ due, amount: dir === 'in' ? n : -n, cat: 'open' }); }
      }).id;
    });
  }
  /** 填错了，撤掉那一次：标记一起拿掉，变回“还没填” */
  function unfill(id, who = '') { return db.tx(() => { const o = ops.byId(id); if (!o || o.kind !== 'open' || o.ref_id !== 2) throw new HttpError(404, 'NOT_FOUND', '没有这一次'); ops.undo(id, { who, note: '期初数填错了' }); for (const [kind, x] of JSON.parse(o.data).marks || []) { stock.unmark(kind, x); if (kind === 'item') db.run('UPDATE wh_items SET legacy=0 WHERE id=?', x); } for (const d of db.all('SELECT id FROM fin_dues WHERE op_id=? AND closed=0', id)) if (!money.owed(d.id)) db.run('UPDATE fin_dues SET closed=1 WHERE id=?', d.id); }); }
  /** 填到哪了：每款货、每个账户填了没有，以前填过的几次 */
  function filling() {
    const c = conf.get(), blank = new Set(stock.blanks()), at = Map.groupBy(stock.onHand().filter((x) => x.qty), (x) => x.item), cost = new Map(db.all('SELECT sku_id, unit FROM costs').map((x) => [x.sku_id, x.unit])), accounts = money.accounts().filter((a) => !a.off && !['box', 'unsorted'].includes(a.kind));
    const items = db.all("SELECT i.id, i.code, i.name, i.spec, i.image, i.sku_id AS sku, i.owner_id AS owner, i.legacy FROM wh_items i LEFT JOIN skus s ON s.id=i.sku_id LEFT JOIN products p ON p.id=s.product_id WHERE i.off=0 AND i.kind='goods' AND NOT EXISTS (SELECT 1 FROM wh_kits k WHERE k.kit_id=i.id) AND (i.sku_id IS NULL OR (s.deleted=0 AND p.status<>'deleted')) ORDER BY i.name, i.id").map((i) => ({ ...i, sku: i.sku || 0, legacy: !!i.legacy, blank: blank.has(i.id), cost: cost.get(i.sku) ?? null, at: (at.get(i.id) || []).map(({ place, qty }) => ({ place, qty })) }));
    return { started: conf.started(), paused: conf.paused(), opened: c.opened, items, accounts, left: { items: items.filter((i) => i.blank).length, accounts: accounts.filter((a) => a.blank).length }, fills: db.all("SELECT o.id, o.made_at, o.who, o.data FROM ops o WHERE o.kind='open' AND o.ref_id=2 AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id) ORDER BY o.id DESC LIMIT 30").map((o) => ({ op: o.id, at: o.made_at, who: o.who, items: (JSON.parse(o.data).marks || []).filter((m) => m[0] === 'item').length, accounts: (JSON.parse(o.data).marks || []).filter((m) => m[0] === 'account').length })) };
  }
  /** 重新开账：还没记过别的账才行 */
  function reopen(who = '') { return db.tx(() => { const op = ops.byKey('opening'); if (!op) throw bad('还没开账'); for (const o of db.all("SELECT o.id FROM ops o WHERE o.kind='spend' AND instr(o.data, '\"late\":true')>0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)")) ops.undo(o.id, { who, note: '重新开账' }); const n = db.get("SELECT COUNT(*) AS n FROM ops o WHERE o.kind<>'undo' AND o.id<>? AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)", op.id).n; if (n) throw bad(`开账以后已经记了 ${n} 笔，不能重来。数错的用盘点更正`); ops.undo(op.id, { who, note: '重新开账' }); db.run("UPDATE ops SET k=? WHERE id=?", `opening:${op.id}`, op.id); conf.set({ opened: 0, step: 0 }); }); }
  /** 只改单子上的备注类内容（装箱核对），不动货 */
  const note = (id, data) => { db.run('UPDATE wh_docs SET data=?, updated_at=? WHERE id=?', JSON.stringify(data), Date.now(), id); };
  return { note, get, all, save, drop, open, reopen, fill, unfill, filling, row, linesOf, view, wayOf };
}
