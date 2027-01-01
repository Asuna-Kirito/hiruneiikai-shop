/* 企划：往来名册、企划、制品、订货单（约稿、打样、大货）、到货、待办和日历。一键变成商品 */
import { bad, HttpError } from '../lib/http.js';
import { date, image, int, isId, list, text, today } from '../lib/validate.js';
import { split } from './stock.js';
import { NO } from './docs.js';

export const STAGES = { idea: '想法', draft: '约稿', sample: '打样', mass: '大货', done: '完成', stop: '停了' };
export const BUYS = { draft: '约稿', sample: '打样', mass: '大货' };
export const PEOPLE = { factory: '工厂', artist: '画师', owner: '代卖方', shop: '寄售店', helper: '代摆', client: '批发客户', partner: '合伙人', other: '其他' };
const MAXID = Number.MAX_SAFE_INTEGER;

export function createProject(db, { conf, ops, stock, money, catalog, posts }) {
  const pick = (t, n) => (id) => (isId(id) && db.get(`SELECT * FROM ${t} WHERE id=?`, id)) || (() => { throw new HttpError(404, 'NOT_FOUND', `没有这个${n}`); })();
  const person = pick('pj_people', '人'), project = pick('pj_projects', '企划'), work = pick('pj_works', '制品'), buy = pick('pj_buys', '订货单');
  const same = (old, b) => { if (b.version !== old.version) throw new HttpError(409, 'EDIT_CONFLICT', '有人刚刚也改了，看一眼最新的再改'); };
  /* ---------- 往来名册 ---------- */
  const personView = (p) => ({ id: p.id, name: p.name, kinds: p.kinds.split(',').filter(Boolean), contact: p.contact, note: p.note, off: !!p.off, version: p.version });
  const people = () => db.all('SELECT * FROM pj_people ORDER BY off, name').map(personView);
  function savePerson(id, b) {
    const kinds = [...new Set(Array.isArray(b.kinds) ? b.kinds.slice(0, 8) : [])]; if (!kinds.every((k) => Object.hasOwn(PEOPLE, k))) throw bad('身份不正确'); const v = [text(b.name, '名字', 30, { required: true }), kinds.join(','), text(b.contact, '联系方式', 120), text(b.note, '备注', 1000), b.off === true ? 1 : 0, Date.now()];
    if (id) { same(person(id), b); db.run('UPDATE pj_people SET name=?,kinds=?,contact=?,note=?,off=?,updated_at=?,version=version+1 WHERE id=?', ...v, id); } else id = Number(db.run('INSERT INTO pj_people(name,kinds,contact,note,off,updated_at,created_at) VALUES(?,?,?,?,?,?,?)', ...v, Date.now()).lastInsertRowid); return personView(person(id));
  }
  /** 没用过的能删；用过的只能停用 */
  function dropPerson(id) { const p = person(id); for (const [t, c] of [['pj_buys', 'person_id'], ['fin_dues', 'person_id'], ['st_terms', 'person_id'], ['st_sheets', 'person_id'], ['wh_docs', 'person_id'], ['wh_places', 'person_id'], ['wh_items', 'owner_id']]) if (db.get(`SELECT 1 FROM ${t} WHERE ${c}=? LIMIT 1`, id)) throw bad('和这个人有过往来，不能删，可以停用'); db.run('DELETE FROM pj_people WHERE id=?', id); return p; }
  /* ---------- 企划和制品 ---------- */
  const workView = (w) => ({ id: w.id, project: w.project_id, name: w.name, spec: w.spec, plan: w.plan, price: w.price, image: w.image, item: w.item_id, product: w.product_id, note: w.note });
  const projectView = (p) => ({ id: p.id, name: p.name, state: p.state, cover: p.cover, startsOn: p.starts_on, dueOn: p.due_on, event: p.event_id, days: p.days / 10, note: p.note, version: p.version, updatedAt: p.updated_at });
  const projects = () => { const n = new Map(db.all('SELECT project_id AS p, COUNT(*) AS n, MAX(image) AS image FROM pj_works GROUP BY project_id').map((x) => [x.p, x])); return db.all("SELECT * FROM pj_projects ORDER BY CASE state WHEN 'done' THEN 1 WHEN 'stop' THEN 2 ELSE 0 END, updated_at DESC").map((p) => ({ ...projectView(p), works: n.get(p.id)?.n || 0, image: p.cover || n.get(p.id)?.image || '' })); };
  const getProject = (id) => ({ ...projectView(project(id)), works: db.all('SELECT * FROM pj_works WHERE project_id=? ORDER BY sort, id', id).map(workView), buys: db.all('SELECT * FROM pj_buys WHERE project_id=? ORDER BY id DESC', id).map(buyView), todos: todos({ project: id, all: true }) });
  function saveProject(id, b) {
    return db.tx(() => {
      const state = b.state || 'idea'; if (!Object.hasOwn(STAGES, state)) throw bad('进度不正确'); const event = int(b.event || 0, '展会', 0, MAXID); if (event && !db.get('SELECT 1 FROM events WHERE id=?', event)) throw bad('没有这场展会');
      const days = Number(b.days ?? 0); if (!Number.isFinite(days) || days < 0 || days > 999) throw bad('天数不正确'); const v = [text(b.name, '企划名', 40, { required: true }), state, image(b.cover, '封面'), date(b.startsOn, '开始日期'), date(b.dueOn, '截止日期'), event, Math.round(days * 10), text(b.note, '备注', 3000), Date.now()];
      if (id) { same(project(id), b); db.run('UPDATE pj_projects SET name=?,state=?,cover=?,starts_on=?,due_on=?,event_id=?,days=?,note=?,updated_at=?,version=version+1 WHERE id=?', ...v, id); } else id = Number(db.run('INSERT INTO pj_projects(name,state,cover,starts_on,due_on,event_id,days,note,updated_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', ...v, Date.now()).lastInsertRowid);
      if (b.works !== undefined) { const keep = new Set(); list(b.works, '制品', 100).forEach((w, i) => { const x = [text(w.name, '制品名', 40, { required: true }), text(w.spec, '规格', 60), int(w.plan ?? 0, '计划件数', 0, 1e6), int(w.price ?? 0, '售价', 0, 1e8), image(w.image, '图'), text(w.note, '备注', 120), i]; if (w.id) { if (work(w.id).project_id !== id) throw bad('制品不在这个企划里'); db.run('UPDATE pj_works SET name=?,spec=?,plan=?,price=?,image=?,note=?,sort=? WHERE id=?', ...x, w.id); keep.add(w.id); } else keep.add(Number(db.run('INSERT INTO pj_works(name,spec,plan,price,image,note,sort,project_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)', ...x, id, Date.now()).lastInsertRowid)); });
        for (const w of db.all('SELECT * FROM pj_works WHERE project_id=?', id)) if (!keep.has(w.id)) { if (w.item_id || db.get('SELECT 1 FROM pj_buys WHERE project_id=? AND instr(data, ?) LIMIT 1', id, `"work":${w.id},`)) throw bad(`「${w.name}」已经下过单或到过货，不能删`); db.run('DELETE FROM pj_works WHERE id=?', w.id); } }
      return getProject(id);
    });
  }
  function dropProject(id) { return db.tx(() => { const p = project(id); if (db.get("SELECT 1 FROM pj_buys WHERE project_id=? AND state<>'quote' LIMIT 1", id) || db.get('SELECT 1 FROM fin_moves WHERE project_id=? LIMIT 1', id) || db.get('SELECT 1 FROM pj_works WHERE project_id=? AND item_id>0 LIMIT 1', id) || db.get('SELECT 1 FROM wh_items WHERE project_id=? LIMIT 1', id)) throw bad('已经花过钱或到过货，不能删，可以标成「停了」'); for (const t of ['pj_works', 'pj_buys', 'pj_todos']) db.run(`DELETE FROM ${t} WHERE project_id=?`, id); db.run("DELETE FROM fin_budgets WHERE ref_kind='project' AND ref_id=?", id); db.run('DELETE FROM pj_projects WHERE id=?', id); return p; }); }
  /** 制品对应的货品，第一次到货时建 */
  function itemOf(workId) { const w = work(workId); if (w.item_id) return stock.itemBy(w.item_id); const p = project(w.project_id), it = stock.saveItem(0, { name: w.name, spec: w.spec, image: w.image, project: p.id }); db.run('UPDATE wh_items SET work_id=? WHERE id=?', w.id, it.id); db.run('UPDATE pj_works SET item_id=? WHERE id=?', it.id, w.id); return it; }
  /* ---------- 订货单 ---------- */
  function buyView(r) { const d = JSON.parse(r.data); return { id: r.id, no: r.no, kind: r.kind, state: r.state, project: r.project_id, person: r.person_id, title: r.title, total: r.total, ship: r.ship, dueOn: r.due_on, untilOn: r.until_on, note: r.note, lines: d.lines || [], plan: (d.plan || []).map((p) => ({ ...p, left: p.due ? Math.abs(money.owed(p.due)) : p.amount })), scope: d.scope || '', version: r.version, at: r.created_at, got: r.kind === 'mass' && !['quote', 'void'].includes(r.state) ? got(r) : [] }; }
  const buys = ({ kind = '', open = false } = {}) => db.all(`SELECT * FROM pj_buys WHERE 1=1${Object.hasOwn(BUYS, kind) ? ` AND kind='${kind}'` : ''}${open ? " AND state IN ('order','part')" : ''} ORDER BY id DESC LIMIT 500`).map(buyView);
  /** 每样到了几件、已经算进多少成本 */
  const came = (buyId, item) => db.get("SELECT COALESCE(SUM(m.qty),0) AS qty, COALESCE(SUM(m.cost),0) AS cost FROM wh_moves m JOIN wh_lots l ON l.id=m.lot_id WHERE l.buy_id=? AND m.item_id=? AND m.reason='in'", buyId, item);
  const got = (r) => (JSON.parse(r.data).lines || []).map((l) => { const w = l.work && db.get('SELECT item_id FROM pj_works WHERE id=?', l.work), item = l.item || w?.item_id; return item ? came(r.id, item).qty : 0; });
  function saveBuy(id, b, who = '') {
    return db.tx(() => {
      const old = id ? buy(id) : null, kind = old ? old.kind : b.kind; if (!Object.hasOwn(BUYS, kind)) throw bad('单子类型不正确'); if (old) { same(old, b); if (old.state === 'void') throw bad('这张单已经作废了'); }
      const pid = int(b.project || 0, '企划', 0, MAXID), who1 = int(b.person || 0, '对方', 0, MAXID); if (pid) project(pid); if (who1) person(who1); const was = old ? JSON.parse(old.data) : {}, ship = int(b.ship ?? 0, '运费', 0, 1e9), seen = new Set();
      const lines = list(b.lines ?? [], '明细', 100).map((l) => { const x = { work: l.work ? work(l.work).id : 0, item: l.item ? stock.itemBy(l.item).id : 0, name: text(l.name, '名目', 60), qty: int(l.qty ?? 1, '件数', 1, 1e6), amount: int(l.amount ?? 0, '金额', 0, 1e9) }; if (x.work && !x.name) { const w = work(x.work); x.name = w.name + (w.spec ? ' ' + w.spec : ''); } if (x.item && !x.name) x.name = stock.full(stock.itemBy(x.item)); if (kind === 'mass') { if (!x.work && !x.item) throw bad('大货要选是哪样制品'); if (x.item && stock.kitOf(x.item).length && !(was.lines || []).some((y) => y.item === x.item)) throw bad(`「${x.name}」是套装，选里面的单件`); const k = x.work ? 'w' + x.work : 'i' + x.item; if (seen.has(k)) throw bad(`「${x.name}」写了两行`); seen.add(k); const o = (was.lines || []).find((y) => (x.work ? y.work === x.work : y.item === x.item)); if (o?.over) x.over = true; } return x; });
      const total = lines.length ? lines.reduce((n, l) => n + l.amount, 0) : int(b.total ?? 0, '金额', 0, 1e9), sum = total + ship; let plan = list(b.plan ?? [], '付款计划', 12).map((p) => ({ name: text(p.name, '款项', 12) || '货款', amount: int(p.amount, '金额', 0, 1e9), on: date(p.on, '付款日期'), ...(p.due && { due: int(p.due, '欠款', 1, MAXID) }) })).filter((p) => p.amount || p.due);
      const left = sum - plan.reduce((n, p) => n + p.amount, 0); if (left < 0) throw bad(`付款计划加起来比总价多 ${-left / 100} 元`); if (left) plan.push({ name: plan.length ? '尾款' : '全款', amount: left, on: date(b.dueOn, '交期') });
      const go = b.order === true || (old && old.state !== 'quote'), v = [pid, who1, text(b.title, '标题', 60), total, ship, date(b.dueOn, '交期'), date(b.untilOn, '授权到期'), text(b.note, '备注', 2000), Date.now()];
      if (go && !who1) throw bad('定下来之前，选一下和谁订的');
      if (old) db.run('UPDATE pj_buys SET project_id=?,person_id=?,title=?,total=?,ship=?,due_on=?,until_on=?,note=?,updated_at=?,version=version+1 WHERE id=?', ...v, id); else id = Number(db.run('INSERT INTO pj_buys(project_id,person_id,title,total,ship,due_on,until_on,note,updated_at,no,kind,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ...v, NO(db, 'buy', 'pj_buys'), kind, Date.now()).lastInsertRowid);
      if (old && old.state !== 'quote' && kind === 'mass') for (const [i, l] of (was.lines || []).entries()) if (got({ ...old, id })[i] && !lines.some((x) => (x.work && x.work === l.work) || (x.item && x.item === l.item))) throw bad(`「${l.name}」已经到过货，不能从单子里拿掉`);
      if (go) plan = settleDues(id, kind, plan, was.plan || [], { project: pid, person: who1, who, title: text(b.title, '标题', 60) || BUYS[kind] });
      db.run("UPDATE pj_buys SET data=?, state=CASE WHEN state='quote' AND ?=1 THEN 'order' ELSE state END WHERE id=?", JSON.stringify({ lines, plan, scope: text(b.scope, '授权范围', 200) }), go ? 1 : 0, id);
      if (go && kind === 'mass') { recost(id, who); refresh(id); } return buyView(buy(id));
    });
  }
  /** 欠款跟着付款计划走：改了的只记差额，已经付掉的不能改到更少 */
  function settleDues(id, kind, plan, was, { project: pid, person: p, who, title }) {
    const cat = kind === 'mass' ? 'buy' : kind, out = [], r = buy(id);
    ops.run({ kind: 'order', ref: ['buy', id], project: pid, who, note: r.no }, (o) => {
      for (const x of was) if (x.due && !plan.some((y) => y.due === x.due)) { const left = -money.owed(x.due), paid = x.amount - left; if (paid > 0) throw bad(`「${x.name}」已经付过 ${paid / 100} 元，不能删`); if (left) money.plan(o, x.due, left, cat); db.run('UPDATE fin_dues SET closed=1 WHERE id=?', x.due); }
      for (const x of plan) { const prev = x.due ? was.find((y) => y.due === x.due) : null; if (x.due && !prev) throw bad('付款计划不对，刷新后重试'); const due = prev ? prev.due : money.addDue({ dir: 'out', kind: cat, person: p, title: `${title} ${x.name}`, ref: ['buy', id], project: pid, on: x.on, op: o.id }); if (prev) { const paid = prev.amount + money.owed(due); if (x.amount < paid) throw bad(`「${x.name}」已经付过 ${paid / 100} 元，不能改到更少`); db.run('UPDATE fin_dues SET due_on=?, person_id=?, project_id=?, title=? WHERE id=?', x.on, p, pid, `${title} ${x.name}`.slice(0, 110), due); } const diff = x.amount - (prev?.amount || 0); if (diff) money.plan(o, due, -diff, cat); out.push({ ...x, due }); }
    }); return out;
  }
  /** 总价、运费改了：已经到的那几批重算成本 */
  function shares(r) { const d = JSON.parse(r.data), ship = split(r.ship, d.lines.map((l) => l.amount)); return d.lines.map((l, i) => ({ ...l, all: l.amount + ship[i] })); }
  function recost(id, who) {
    const r = buy(id), todo = []; for (const l of shares(r)) { const item = l.item || (l.work && work(l.work).item_id); if (!item) continue; const c = came(id, item); if (!c.qty) continue; const want = r.state === 'done' || c.qty >= l.qty ? l.all : Math.round(l.all * c.qty / l.qty); if (want === c.cost) continue; const lots = db.all("SELECT l.id, l.total, SUM(m.qty) AS qty FROM wh_lots l JOIN wh_moves m ON m.lot_id=l.id AND m.reason='in' WHERE l.buy_id=? AND l.item_id=? AND l.total>0 GROUP BY l.id, l.total HAVING SUM(m.qty)>0 ORDER BY l.id", id, item), parts = split(want, lots.map((x) => Number(x.qty))); lots.forEach((x, i) => todo.push([x.id, parts[i]])); }
    if (todo.length) ops.run({ kind: 'recost', ref: ['buy', id], project: r.project_id, who, note: `${r.no} 成本重算` }, (o) => { for (const [lot, n] of todo) stock.recost(o, lot, n); });
  }
  const refresh = (id) => { const r = buy(id); if (['quote', 'void'].includes(r.state)) return; const d = JSON.parse(r.data), g = got(r), all = d.lines.every((l, i) => g[i] >= l.qty || l.over); db.run('UPDATE pj_buys SET state=? WHERE id=?', all && d.lines.length ? 'done' : g.some((x) => x > 0) ? 'part' : 'order', id); };
  /** 到货：好的进总仓，次品进次品区；钱摊到合格的那些上。分几批到就收几次 */
  function receive(id, b, who = '') {
    return db.tx(() => {
      const r = buy(id); if (r.kind !== 'mass') throw bad('只有大货才要收货'); if (!['order', 'part', 'done'].includes(r.state)) throw bad('先把单子定下来'); if (b.k) { const o = ops.byKey('recv:' + b.k); if (o) return buyView(r); }
      const ls = shares(r), d = JSON.parse(r.data), place = b.place ? stock.placeBy(b.place).id : stock.main(), day = date(b.day, '日期') || today(); let n = 0; const shown = [];
      const res = ops.run({ k: b.k && 'recv:' + b.k, kind: 'in', ref: ['recv', id], project: r.project_id, day: conf.mustDay(day), who, note: r.no }, (o) => {
        for (const x of list(b.lines, '到货', 100)) { const l = ls[x.i]; if (!l) throw bad('到货的货品不在单子里'); const good = int(x.good ?? 0, '好的件数', 0, 1e6), broke = int(x.bad ?? 0, '次品件数', 0, 1e6), sum = good + broke; if (!sum && x.over !== true) continue; const it = l.item ? stock.itemBy(l.item) : itemOf(l.work), c = came(id, it.id); n += sum; if (x.over === true) d.lines[x.i].over = true;
          const want = x.over === true || c.qty + sum >= l.qty ? l.all : Math.round(l.all * (c.qty + sum) / l.qty), cost = Math.max(0, want - c.cost); if (good) stock.bring(o, { item: it, place, qty: good, total: cost, buy: id, no: r.no }); if (broke) stock.bring(o, { item: it, place: stock.defect(), qty: broke, total: good ? 0 : cost, buy: id, no: r.no + ' 次品' }); if (sum) shown.push({ item: it.id, qty: sum, amount: cost }); }
        if (!n && !d.lines.some((l) => l.over)) throw bad('填一下到了几件');
      });
      const no = NO(db, 'in'), doc = Number(db.run("INSERT INTO wh_docs(no,kind,state,to_id,person_id,project_id,op_id,day,note,data,who,created_at,updated_at) VALUES(?,'in','done',?,?,?,?,?,?,?,?,?,?)", no, place, r.person_id, r.project_id, res.id, day, r.no + ' 到货', JSON.stringify({ buy: id }), who, Date.now(), Date.now()).lastInsertRowid); for (const x of shown) db.run('INSERT INTO wh_doc_lines(doc_id,item_id,qty,amount) VALUES(?,?,?,?)', doc, x.item, x.qty, x.amount);
      db.run('UPDATE pj_buys SET data=?, updated_at=? WHERE id=?', JSON.stringify(d), Date.now(), id); refresh(id); return buyView(buy(id));
    });
  }
  /** 撤掉一次到货：先撤补过的运费差额，再撤这次到货，剩下的批次重新算 */
  function unreceive(doc, drop, who = '') {
    return db.tx(() => {
      const id = JSON.parse(doc.data).buy; for (const o of db.all("SELECT o.id FROM ops o WHERE o.ref_kind='buy' AND o.ref_id=? AND o.kind='recost' AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id) ORDER BY o.id DESC", id)) ops.undo(o.id, { who, force: true });
      for (const l of db.all("SELECT l.id, COALESCE(SUM(m.cost),0) AS c FROM wh_lots l JOIN wh_moves m ON m.lot_id=l.id AND m.reason='in' WHERE l.buy_id=? GROUP BY l.id", id)) db.run('UPDATE wh_lots SET total=? WHERE id=?', l.c, l.id); drop(); db.run("UPDATE wh_lots SET total=0 WHERE buy_id=? AND op_id=?", id, doc.op_id);
      const r = buy(id), d = JSON.parse(r.data); for (const l of d.lines) delete l.over; db.run('UPDATE pj_buys SET data=? WHERE id=?', JSON.stringify(d), id); refresh(id); recost(id, who); return buyView(buy(id));
    });
  }
  /** 约稿、打样交了 */
  function finish(id, on = true) { const r = buy(id); if (r.kind === 'mass' || ['quote', 'void'].includes(r.state)) throw bad('这张单不能这样标'); db.run('UPDATE pj_buys SET state=?, updated_at=? WHERE id=?', on ? 'done' : 'order', Date.now(), id); return buyView(buy(id)); }
  function voidBuy(id, who = '') {
    return db.tx(() => { const r = buy(id), d = JSON.parse(r.data); if (r.state === 'void') return buyView(r); if (got(r).some((x) => x > 0)) throw bad('已经到过货，不能作废'); if (r.state !== 'quote') for (const p of d.plan || []) { if (!p.due) continue; const left = -money.owed(p.due); if (p.amount !== left) throw bad(`「${p.name}」已经付过钱，先把付款撤了`); }
      if (r.state !== 'quote') d.plan = settleDues(id, r.kind, [], d.plan || [], { project: r.project_id, person: r.person_id, who, title: '' }); db.run("UPDATE pj_buys SET state='void', data=?, updated_at=?, version=version+1 WHERE id=?", JSON.stringify(d), Date.now(), id); return buyView(buy(id)); });
  }
  /* ---------- 一键变成商品：建好草稿，货号、库存、公告草稿都连上，等你看一眼再上架 ---------- */
  function publish(id, b, images = []) {
    return db.tx(() => {
      const p = project(id), ws = list(b.works, '制品', 30).map((x) => ({ w: work(x.id), name: text(x.name, '规格名', 60) })); if (!ws.length) throw bad('选一下哪几样做成商品'); if (ws.some((x) => x.w.project_id !== id)) throw bad('制品不在这个企划里'); const done = ws.find((x) => x.w.product_id); if (done) throw bad(`「${done.w.name}」已经做成商品了`);
      const one = ws.length === 1, pics = [...new Set([...images, ...ws.map((x) => x.w.image)].filter(Boolean))], product = catalog.save(null, { name: text(b.name, '商品名', 80) || (one ? ws[0].w.name : p.name), description: text(b.description, '介绍', 3000), category: text(b.category, '分类', 12), images: pics, status: 'off', sort: 0, events: p.event_id && db.get("SELECT 1 FROM events WHERE id=? AND status<>'deleted'", p.event_id) ? [p.event_id] : [], skus: ws.map((x) => ({ specName: x.name || (one ? x.w.spec || '默认' : [x.w.name, x.w.spec].filter(Boolean).join(' ')), price: x.w.price, image: x.w.image })) });
      ws.forEach((x, i) => { const sku = product.skus[i].id; if (x.w.item_id) db.run('UPDATE wh_items SET sku_id=?, version=version+1, updated_at=? WHERE id=?', sku, Date.now(), x.w.item_id); else { const it = stock.ofSku(sku); db.run('UPDATE wh_items SET project_id=?, work_id=? WHERE id=?', id, x.w.id, it.id); db.run('UPDATE pj_works SET item_id=? WHERE id=?', it.id, x.w.id); } db.run('UPDATE pj_works SET product_id=? WHERE id=?', product.id, x.w.id); });
      const post = b.post === true ? posts.save(null, { title: `新品：${product.name}`.slice(0, 80), tag: '新品', date: today(), cover: pics[0] || '', url: '', body: null, status: 'draft' }) : null; return { product: product.id, post: post?.id || '' };
    });
  }
  /* ---------- 待办和日历 ---------- */
  const todoView = (t) => ({ id: t.id, title: t.title, on: t.due_on, done: !!t.done_at, project: t.project_id, event: t.event_id, note: t.note });
  const todos = ({ project: p = 0, all = false } = {}) => db.all(`SELECT * FROM pj_todos WHERE 1=1${p ? ' AND project_id=' + Number(p) : ''}${all ? '' : ' AND done_at=0'} ORDER BY done_at>0, due_on='', due_on, id LIMIT 500`).map(todoView);
  function saveTodo(id, b, who = '') { if (id && !db.get('SELECT 1 FROM pj_todos WHERE id=?', id)) throw bad('这条待办已经没有了'); const v = [text(b.title, '待办', 60, { required: true }), date(b.on, '日期'), b.done === true ? Date.now() : 0, int(b.project || 0, '企划', 0, MAXID), int(b.event || 0, '展会', 0, MAXID), text(b.note, '备注', 120), who]; if (id) db.run('UPDATE pj_todos SET title=?,due_on=?,done_at=?,project_id=?,event_id=?,note=?,who=? WHERE id=?', ...v, id); else { if (db.get('SELECT COUNT(*) AS n FROM pj_todos').n > 5000) throw bad('待办太多了'); id = Number(db.run('INSERT INTO pj_todos(title,due_on,done_at,project_id,event_id,note,who,created_at) VALUES(?,?,?,?,?,?,?,?)', ...v, Date.now()).lastInsertRowid); } return todoView(db.get('SELECT * FROM pj_todos WHERE id=?', id)); }
  const dropTodo = (id) => { db.run('DELETE FROM pj_todos WHERE id=?', id); };
  /** 从哪天到哪天要做的事。money 为 false 时不带金额和欠款 */
  function calendar(from, to, { cash = false } = {}) {
    const out = [], add = (on, kind, title, ref, more = {}) => on && on >= from && on <= to && out.push({ on, kind, title, ref, late: on < today(), ...more }), names = new Map(db.all('SELECT id, name FROM pj_people').map((x) => [x.id, x.name]));
    for (const t of todos()) add(t.on, 'todo', t.title, ['todo', t.id]); for (const e of db.all("SELECT id, name, starts_on, ends_on FROM events WHERE status<>'deleted' AND starts_on<>''")) add(e.starts_on, 'show', e.name, ['event', e.id], { to: e.ends_on, late: false });
    for (const p of db.all("SELECT id, name, due_on FROM pj_projects WHERE state NOT IN ('done','stop')")) add(p.due_on, 'project', `${p.name} 截止`, ['project', p.id]);
    for (const r of db.all("SELECT * FROM pj_buys WHERE state IN ('order','part','done')")) { const n = r.title || names.get(r.person_id) || r.no; if (r.state !== 'done') add(r.due_on, r.kind === 'mass' ? 'goods' : 'draft', `${n} ${r.kind === 'mass' ? '到货' : r.kind === 'draft' ? '交稿' : '出样'}`, ['buy', r.id]); add(r.until_on, 'licence', `${n} 授权到期`, ['buy', r.id]); }
    if (cash) for (const d of money.dues()) add(d.on, d.dir === 'in' ? 'collect' : 'pay', `${d.dir === 'in' ? '收' : '付'} ${names.get(d.person) || ''} ${d.title}`.trim(), ['due', d.id], { amount: d.left }); return out.sort((a, b) => a.on.localeCompare(b.on));
  }
  return { people, person, personView, savePerson, dropPerson, projects, project, getProject, saveProject, dropProject, buys, buy, buyView, saveBuy, receive, unreceive, finish, voidBuy, publish, refresh, todos, saveTodo, dropTodo, calendar };
}
