/* 仓库：货品、地点、批次、货的流水。剩几件一律从流水加出来，没有另外存一份“当前库存” */
import { bad, HttpError } from '../lib/http.js';
import { image, int, isId, list, text } from '../lib/validate.js';

export const PLACES = { main: '总仓', event: '展会', consign: '寄售点', factory: '工厂', defect: '次品区', lent: '借出去的', person: '别人手里', other: '其他', direct: '厂家直发' };
export const KINDS = { goods: '商品', gear: '设备', supply: '用品' };
/** 送出、报损的原因。都不算收入，成本照扣 */
export const OUT = { gift: '无料、送人', bonus: '特典', sample: '样品', own: '自留', lost: '丢了', broken: '坏了', unpaid: '没收到钱', used: '用掉了' };
export const TIERS = { whole: '批发', consign: '寄售', friend: '朋友' };
/** 现场算“卖掉了”的流水：成本从这里来 */
export const SOLD = ['sale', 'back', 'fill', 'recost'];

/** 把 total 按 weights 的比例分成整数，加起来一分不差 */
export function split(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0), w = sum > 0 ? weights : weights.map(() => 1), s = sum > 0 ? sum : w.length; let seen = 0, used = 0;
  return w.map((x) => { seen += x; const upto = Math.round(total * seen / s), got = upto - used; used = upto; return got; });
}

export function createStock(db, conf) {
  const gone = (n) => new HttpError(404, 'NOT_FOUND', `${n}不存在或已经停用`);
  /* ---------- 地点 ---------- */
  const placeBy = (id) => (isId(id) && db.get('SELECT * FROM wh_places WHERE id=?', id)) || (() => { throw gone('这个地点'); })();
  const addPlace = (name, kind, o = {}) => Number(db.run('INSERT INTO wh_places(name,kind,event_id,person_id,term_id,note,created_at) VALUES(?,?,?,?,?,?,?)', name, kind, o.event || null, o.person || 0, o.term || 0, o.note || '', Date.now()).lastInsertRowid);
  const only = (kind) => db.get('SELECT id FROM wh_places WHERE kind=? AND person_id=0 ORDER BY id LIMIT 1', kind)?.id || addPlace(PLACES[kind], kind);
  const main = () => only('main'), defect = () => only('defect');
  const direct = (person) => db.get("SELECT id FROM wh_places WHERE kind='direct' AND person_id=?", person)?.id || addPlace('厂家直发', 'direct', { person });
  /** 每场展会一个地点，用到时自动建 */
  const eventPlace = (event) => { if (!event) return main(); const p = db.get('SELECT id FROM wh_places WHERE event_id=?', event); if (p) return p.id; const e = db.get('SELECT name FROM events WHERE id=?', event); return addPlace(e?.name || `展会 ${event}`, 'event', { event }); };
  const placeView = (p) => ({ id: p.id, name: p.kind === 'event' ? p.event_name || p.name : p.name, kind: p.kind, event: p.event_id || 0, person: p.person_id, term: p.term_id, off: !!p.off, note: p.note });
  const places = () => { main(); return db.all("SELECT p.*, e.name AS event_name FROM wh_places p LEFT JOIN events e ON e.id=p.event_id WHERE p.kind<>'direct' ORDER BY p.off, CASE p.kind WHEN 'main' THEN 0 WHEN 'event' THEN 1 ELSE 2 END, p.id DESC").map(placeView); };
  function savePlace(id, b) {
    const old = id ? placeBy(id) : null, name = text(b.name, '名字', 30, { required: true }), note = text(b.note, '备注', 100), kind = old ? old.kind : b.kind; if (!old && !['consign', 'factory', 'lent', 'person', 'other', 'main'].includes(kind)) throw bad('选一下是什么地方');
    const person = b.person ? int(b.person, '人', 1, Number.MAX_SAFE_INTEGER) : 0; if (person && !db.get('SELECT 1 FROM pj_people WHERE id=?', person)) throw bad('往来名册里没有这个人'); const term = b.term ? int(b.term, '约定', 1, Number.MAX_SAFE_INTEGER) : 0; if (term && !db.get('SELECT 1 FROM st_terms WHERE id=?', term)) throw bad('没有这份约定'); if (kind === 'consign' && !term && !old) throw bad('寄售点要先选一份寄售约定');
    if (old) { if (b.off === true && onHand({ place: id }).some((x) => x.qty)) throw bad('那里还有货，先搬走再停用'); db.run('UPDATE wh_places SET name=?, note=?, person_id=?, term_id=?, off=? WHERE id=?', name, note, person, term, b.off === true ? 1 : 0, id); } else id = addPlace(name, kind, { person, term, note });
    return placeView(placeBy(id));
  }
  /* ---------- 货品 ---------- */
  const itemBy = (id) => (isId(id) && db.get('SELECT * FROM wh_items WHERE id=?', id)) || (() => { throw gone('这个货品'); })();
  function newCode(pre = 'HN') { let n = db.get('SELECT COALESCE(MAX(id),0)+1 n FROM wh_items').n; for (;; n++) { const c = pre + String(n).padStart(4, '0'); if (!db.get('SELECT 1 FROM wh_items WHERE code=?', c)) return c; } }
  const codeOf = (v, id = 0) => { const c = text(v, '货号', 30).toUpperCase(); if (!c) return ''; if (!/^[\w.\-/\u4e00-\u9fff]+$/.test(c)) throw bad('货号只能用字母、数字、中文和 - _ . /'); if (db.get('SELECT 1 FROM wh_items WHERE code=? AND id<>?', c, id)) throw new HttpError(409, 'CODE_TAKEN', `货号 ${c} 已经有了，换一个`); return c; };
  /** 网站上的规格对应的货品。第一次用到时自动建，货号自动编 */
  function ofSku(skuId) {
    const it = db.get('SELECT * FROM wh_items WHERE sku_id=?', skuId); if (it) return it;
    const k = db.get('SELECT s.spec_name, s.image, p.name, p.images FROM skus s JOIN products p ON p.id=s.product_id WHERE s.id=?', skuId); if (!k) throw gone('这个规格'); const now = Date.now();
    return itemBy(Number(db.run('INSERT INTO wh_items(code,name,spec,sku_id,image,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', newCode(), k.name, k.spec_name === '默认' ? '' : k.spec_name, skuId, k.image || JSON.parse(k.images)[0] || '', now, now).lastInsertRowid));
  }
  /** 把还没有货品的规格都建出来。开账、打开仓库时用 */
  const adopt = () => db.tx(() => { const l = db.all("SELECT s.id FROM skus s JOIN products p ON p.id=s.product_id WHERE s.deleted=0 AND p.status<>'deleted' AND NOT EXISTS (SELECT 1 FROM wh_items i WHERE i.sku_id=s.id) ORDER BY s.id LIMIT 2000"); for (const { id } of l) ofSku(id); follow(); return l.length; });
  /** 商品在网站后台改了名字、规格、图片，货品跟着变：单子、清单里看到的都是现在的名字 */
  function follow() { for (const r of db.all("SELECT i.id, i.image AS had, p.name, s.spec_name AS spec, s.image, p.images FROM wh_items i JOIN skus s ON s.id=i.sku_id JOIN products p ON p.id=s.product_id WHERE p.status<>'deleted' AND s.deleted=0 AND (i.name<>p.name OR i.spec<>CASE WHEN s.spec_name='默认' THEN '' ELSE s.spec_name END OR i.image='' OR instr(p.images, i.image)=0)")) { const img = r.image || JSON.parse(r.images)[0] || ''; db.run('UPDATE wh_items SET name=?, spec=?, image=? WHERE id=?', r.name, r.spec === '默认' ? '' : r.spec, img, r.id); } }
  function saveItem(id, b) {
    return db.tx(() => {
      const old = id ? itemBy(id) : null, now = Date.now(); if (old && b.version !== undefined && b.version !== old.version) throw new HttpError(409, 'EDIT_CONFLICT', '有人刚刚也改了这个货品');
      const g = (k, d) => (b[k] === undefined ? (old ? old[k] : d) : b[k]), kind = old ? old.kind : b.kind || 'goods'; if (!Object.hasOwn(KINDS, kind)) throw bad('货品类型不正确');
      const v = { code: codeOf(b.code ?? old?.code ?? '', id || 0) || old?.code || newCode({ gear: 'SB', supply: 'YP' }[kind]), name: text(g('name', ''), '名字', 80, { required: true }), spec: text(g('spec', ''), '规格', 60), image: b.image === undefined ? old?.image || '' : image(b.image, '图'), low: g('low', null) === null ? null : int(g('low'), '补货线', 0, 1e6), box: text(g('box', ''), '箱号', 30), note: text(g('note', ''), '备注', 120), owner: int(b.owner ?? old?.owner_id ?? 0, '货主', 0, Number.MAX_SAFE_INTEGER), term: int(b.term ?? old?.term_id ?? 0, '约定', 0, Number.MAX_SAFE_INTEGER), project: int(b.project ?? old?.project_id ?? 0, '企划', 0, Number.MAX_SAFE_INTEGER), off: (b.off ?? !!old?.off) === true ? 1 : 0, legacy: (b.legacy ?? !!old?.legacy) === true ? 1 : 0 };
      const t = v.term && db.get('SELECT * FROM st_terms WHERE id=?', v.term); if (v.term && !t) throw bad('没有这份约定'); if (t) { if (!['agent', 'joint', 'direct'].includes(t.kind)) throw bad('货品上只能挂代卖、合摊、直发的约定'); v.owner = t.kind === 'direct' ? 0 : t.person_id; } else v.owner = 0;
      if (old && (old.owner_id !== v.owner || old.term_id !== v.term) && onHand({ item: id }).some((x) => x.qty)) throw bad('手上还有货的时候不能换货主，先清空或者另建一个货品');
      if (v.off && old && !old.off && onHand({ item: id }).some((x) => x.qty)) throw bad('还有货，不能停用'); if (v.project && !db.get('SELECT 1 FROM pj_projects WHERE id=?', v.project)) throw bad('没有这个企划');
      if (old) db.run('UPDATE wh_items SET code=?,name=?,spec=?,image=?,low=?,box=?,note=?,owner_id=?,term_id=?,project_id=?,off=?,legacy=?,version=version+1,updated_at=? WHERE id=?', v.code, v.name, v.spec, v.image, v.low, v.box, v.note, v.owner, v.term, v.project, v.off, v.legacy, now, id);
      else id = Number(db.run('INSERT INTO wh_items(code,name,spec,image,low,box,note,owner_id,term_id,project_id,off,legacy,kind,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', v.code, v.name, v.spec, v.image, v.low, v.box, v.note, v.owner, v.term, v.project, v.off, v.legacy, kind, now, now).lastInsertRowid);
      if (b.kit !== undefined) setKit(id, b.kit); if (b.prices !== undefined) setPrices(id, b.prices); return itemBy(id);
    });
  }
  const kitOf = (id) => db.all('SELECT item_id AS item, qty FROM wh_kits WHERE kit_id=? ORDER BY item_id', id);
  function setKit(id, l) {
    list(l, '套装', 30); const seen = new Set(); if (l.length && onHand({ item: id }).some((x) => x.qty)) throw bad('这个货品自己有库存，先清空才能改成套装');
    db.run('DELETE FROM wh_kits WHERE kit_id=?', id); for (const x of l) { const it = itemBy(x.item); if (it.id === id || kitOf(it.id).length || seen.has(it.id)) throw bad('套装里不能再放套装，也不能重复'); seen.add(it.id); db.run('INSERT INTO wh_kits(kit_id,item_id,qty) VALUES(?,?,?)', id, it.id, int(x.qty, '件数', 1, 999)); }
    if (l.length && db.get('SELECT 1 FROM wh_kits WHERE item_id=?', id)) throw bad('它已经在别的套装里了');
  }
  function setPrices(id, p) { for (const k of Object.keys(TIERS)) { if (!Object.hasOwn(p, k)) continue; db.run('DELETE FROM wh_prices WHERE item_id=? AND tier=?', id, k); if (p[k] !== null) db.run('INSERT INTO wh_prices(item_id,tier,price) VALUES(?,?,?)', id, k, int(p[k], TIERS[k] + '价', 0, 1e8)); } }
  const pricesOf = (id) => Object.fromEntries(db.all('SELECT tier, price FROM wh_prices WHERE item_id=?', id).map((x) => [x.tier, x.price]));
  /** 卖一份套装，其实减的是里面那几件。钱按零售价的比例分，没有零售价的按件数分 */
  function expand({ item, qty, net }) {
    const k = kitOf(item.id); if (!k.length) return [{ item, qty, net }];
    const parts = k.map((x) => ({ item: itemBy(x.item), qty: x.qty * qty, unit: x.qty })), price = parts.map((x) => (x.item.sku_id ? db.get('SELECT price FROM skus WHERE id=?', x.item.sku_id)?.price || 0 : 0) * x.unit), nets = split(net, price.some(Boolean) ? price : parts.map((x) => x.unit));
    return parts.map((x, i) => ({ item: x.item, qty: x.qty, net: nets[i], kit: item.id }));
  }
  /* ---------- 剩几件 ---------- */
  /** 一个货品在一个地方，各批还剩多少、值多少。老的在前 */
  const lots = (item, place) => db.all('SELECT lot_id AS lot, SUM(qty) AS qty, SUM(cost) AS cost FROM wh_moves WHERE item_id=? AND place_id=? GROUP BY lot_id', item, place).sort((a, b) => (a.lot || 0) - (b.lot || 0));
  const qtyAt = (item, place) => db.get('SELECT COALESCE(SUM(qty),0) AS n FROM wh_moves WHERE item_id=? AND place_id=?', item, place).n;
  function onHand({ item = 0, place = 0 } = {}) { return db.all(`SELECT item_id AS item, place_id AS place, SUM(qty) AS qty, SUM(cost) AS cost FROM wh_moves WHERE 1=1${item ? ' AND item_id=' + Number(item) : ''}${place ? ' AND place_id=' + Number(place) : ''} GROUP BY item_id, place_id`); }
  /** 估一件多少钱：最近一批的。现场先卖了、货还没入库时先用它 */
  const last = (item) => db.get('SELECT id, qty, total FROM wh_lots WHERE item_id=? AND total>0 AND qty>0 ORDER BY id DESC LIMIT 1', item); // 次品那批记的是 0 元，不能拿来估
  function guess(item, qty) { const l = last(item); if (l) return Math.round(l.total * qty / l.qty); if (db.get('SELECT 1 FROM wh_lots WHERE item_id=? LIMIT 1', item)) return 0; const c = db.get('SELECT c.unit, c.ship, c.extras FROM wh_items i JOIN costs c ON c.sku_id=i.sku_id WHERE i.id=? AND i.owner_id=0', item); return c ? qty * ((c.unit || 0) + (c.ship || 0) + JSON.parse(c.extras).reduce((n, x) => n + x.amount, 0)) : 0; } // 还没数过、没进过货：先用「商品成本」里填过的，数了以后对上真的
  /** 拿走 n 件：老批次先走。不够的先欠着（lot 空），标成负数，等货到了再对上。strict 时不够就不让拿 */
  function take(item, place, n, { strict = false, name = '' } = {}) {
    const out = []; let left = n;
    for (const l of lots(item, place)) { if (!left) break; if (l.qty <= 0) continue; const q = Math.min(left, l.qty), cost = q === l.qty ? l.cost : Math.round(l.cost * q / l.qty); out.push({ lot: l.lot, qty: q, cost }); left -= q; }
    if (left && strict) throw filled(item) ? new HttpError(409, 'NOT_ENOUGH', `「${name}」只有 ${n - left} 件，不够 ${n} 件`) : new HttpError(409, 'NOT_FILLED', `「${name}」还没填过有几件，先到「期初数」或「盘点」填一下`);
    if (left) out.push({ lot: null, qty: left, cost: guess(item, left) }); return out;
  }
  const full = (it) => it.name + (it.spec ? ' ' + it.spec : '');
  /** 减货。net 是这几件卖了多少钱，跟着分到每一批 */
  function out(o, { item, place, qty, reason, net = 0, event, strict = false }) {
    const got = take(item.id, place, qty, { strict, name: full(item) }), nets = split(net, got.map((x) => x.qty)); let cost = 0;
    got.forEach((x, i) => { o.move({ item: item.id, lot: x.lot, place, qty: -x.qty, cost: -x.cost, sales: nets[i], reason, event }); cost += x.cost; }); return { cost, got };
  }
  /** 新到一批。total 是这批的总成本，null = 老货，不知道 */
  function bring(o, { item, place, qty, total = null, buy = 0, no = '', reason = 'in' }) {
    if (kitOf(item.id).length) throw bad(`「${full(item)}」是套装，选里面的单件`);
    const lot = Number(db.run('INSERT INTO wh_lots(item_id,op_id,buy_id,no,qty,total,day,created_at) VALUES(?,?,?,?,?,?,?,?)', item.id, o.id, buy, no, qty, total, o.day, Date.now()).lastInsertRowid);
    o.move({ item: item.id, lot, place, qty, cost: total || 0, reason }); return lot;
  }
  /** 从一个地方搬到另一个地方，批次和成本跟着走 */
  function shift(o, { item, from, to, qty, strict = true }) {
    if (from === to) throw bad('两个地点是同一个'); for (const x of take(item.id, from, qty, { strict, name: full(item) })) { o.move({ item: item.id, lot: x.lot, place: from, qty: -x.qty, cost: -x.cost, reason: 'move' }); o.move({ item: item.id, lot: x.lot, place: to, qty: x.qty, cost: x.cost, reason: 'move' }); }
  }
  const marked = (kind, id) => !!db.get('SELECT 1 FROM erp_marks WHERE kind=? AND ref_id=?', kind, id), mark = (kind, id, who = '', v = '') => { db.run('DELETE FROM erp_marks WHERE kind=? AND ref_id=?', kind, id); db.run('INSERT INTO erp_marks(kind,ref_id,v,who,at) VALUES(?,?,?,?,?)', kind, id, v, String(who).slice(0, 60), Date.now()); }, unmark = (kind, id) => db.run('DELETE FROM erp_marks WHERE kind=? AND ref_id=?', kind, id);
  const BLANK = "i.kind='goods' AND i.off=0 AND NOT EXISTS (SELECT 1 FROM erp_marks k WHERE k.kind='item' AND k.ref_id=i.id) AND NOT EXISTS (SELECT 1 FROM wh_moves m JOIN ops o ON o.id=m.op_id WHERE m.item_id=i.id AND m.reason IN ('in','open','count') AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)) AND NOT EXISTS (SELECT 1 FROM wh_kits t WHERE t.kit_id=i.id) AND NOT EXISTS (SELECT 1 FROM st_terms t WHERE t.id=i.term_id AND t.kind='direct')";
  /** 还没数过有几件的货。一次填完期初的老库（step 不是 2）没有这一说 */
  const blanks = () => (conf.get().opened && conf.get().step !== 2 ? [] : db.all(`SELECT i.id FROM wh_items i WHERE ${BLANK}`).map((x) => x.id)), filled = (id) => (conf.get().opened && conf.get().step !== 2) || !db.get(`SELECT 1 FROM wh_items i WHERE i.id=? AND ${BLANK}`, id);
  /** 第一次数这款：以前没数就先卖掉、送掉的那几件，也是从老货里出去的，一起补成期初，别处不留负数 */
  function cover(o, item, { total = null, per = null, except = 0 } = {}) { for (const r of db.all("SELECT m.place_id AS p, SUM(m.qty) AS q FROM wh_moves m JOIN wh_places x ON x.id=m.place_id WHERE m.item_id=? AND x.kind<>'direct' GROUP BY m.place_id HAVING SUM(m.qty)<0", item.id)) if (r.p !== except) bring(o, { item, place: r.p, qty: -Number(r.q), total: per === null ? total : per * -Number(r.q), no: '期初', reason: 'open' }); }
  /** 多出来的：并进最近一批有成本的，成本按那一批算。一批都没有的，当成没追成本的老货 */
  function gain(o, { item, place, qty, reason = 'count' }) { if (!db.get('SELECT 1 FROM wh_lots WHERE item_id=? LIMIT 1', item.id)) { const first = !filled(item.id); bring(o, { item, place, qty, total: item.owner_id ? 0 : null, no: '盘点', reason: 'open' }); if (first) cover(o, item, { except: place, total: item.owner_id ? 0 : null }); if (!item.owner_id) db.run('UPDATE wh_items SET legacy=1 WHERE id=?', item.id); return; } const l = last(item.id) || db.get('SELECT id FROM wh_lots WHERE item_id=? ORDER BY id DESC LIMIT 1', item.id); o.move({ item: item.id, lot: l?.id ?? null, place, qty, cost: guess(item.id, qty), reason }); }
  /** 运费账单晚到，只重算这一批：还在手上的改成本，已经卖掉的把差额补进去 */
  function recost(o, lotId, total) {
    const l = db.get('SELECT * FROM wh_lots WHERE id=?', lotId), diff = total - (l.total || 0); if (l.total === null) throw bad('老货没有成本，不用重算'); if (!diff) return;
    const first = db.get("SELECT place_id AS p FROM wh_moves WHERE lot_id=? AND reason='in' ORDER BY id LIMIT 1", lotId).p, at = db.all('SELECT place_id AS p, SUM(qty) AS q FROM wh_moves WHERE lot_id=? GROUP BY place_id HAVING SUM(qty)>0', lotId), used = db.all("SELECT event_id AS e, channel AS c, reason AS r, -SUM(qty) AS q FROM wh_moves WHERE lot_id=? AND reason NOT IN ('in','move','open') GROUP BY event_id, channel, reason HAVING SUM(qty)<>0", lotId);
    const rows = [...at, ...used], part = split(diff, rows.map((x) => Number(x.q)));
    o.move({ item: l.item_id, lot: lotId, place: first, qty: 0, cost: diff, reason: 'in' });
    rows.forEach((x, i) => { if (x.p) { if (x.p !== first) { o.move({ item: l.item_id, lot: lotId, place: first, qty: 0, cost: -part[i], reason: 'move' }); o.move({ item: l.item_id, lot: lotId, place: x.p, qty: 0, cost: part[i], reason: 'move' }); } } else o.move({ item: l.item_id, lot: lotId, place: first, qty: 0, cost: -part[i], reason: ['sale', 'back', 'fill'].includes(x.r) ? 'recost' : x.r, event: x.e, channel: x.c }); });
    db.run('UPDATE wh_lots SET total=? WHERE id=?', total, lotId);
  }
  /* ---------- 网上能下几件：货到了展会、离开展会，跟着加减 ---------- */
  /** 返回真的动了几件：已经是 0 的减不下去，撤销时也不能多还 */
  function online(event, item, diff, add = false) {
    if (!event || !item.sku_id || !diff) return 0; const x = db.get('SELECT * FROM event_skus WHERE event_id=? AND sku_id=?', event, item.sku_id);
    if (!x) { if (!add || diff < 0 || !db.get('SELECT 1 FROM skus WHERE id=? AND deleted=0', item.sku_id)) return 0; db.run('INSERT INTO event_skus(event_id,sku_id,stock) VALUES(?,?,?)', event, item.sku_id, diff); return diff; }
    const col = x.out_at > 0 ? 'was' : 'stock'; if (x[col] === null) return 0; const now = Math.max(0, x[col] + diff); db.run(`UPDATE event_skus SET ${col}=? WHERE event_id=? AND sku_id=?`, now, event, item.sku_id); return now - x[col];
  }
  /** 网上订了还没来取的几件：已经从“还能订”里减过，货还在现场 */
  const held = (event, sku) => Number(db.get("SELECT COALESCE(SUM(i.qty),0) AS n FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.event_id=? AND o.status='pending' AND i.sku_id=?", event, sku).n);
  /** 这场有没有认真记过这款带了几件（装箱、盘点、入库过）。没记过的，现场件数不可信，只按加减走 */
  const counted = (item, place) => !!db.get("SELECT 1 FROM wh_moves WHERE item_id=? AND place_id=? AND qty>0 AND reason IN ('move','in','open','count') LIMIT 1", item, place);
  /** 现场的货多了、少了，网上还能订的跟着变。记在操作上，撤销时原样还回去。
      能订的最多 = 现场有 − 订了没取。加：先在网站上填过数、这次才头一回装箱的，那个数就是要带去的，不再加一遍；少：只把超出现场的压下来，主人特意少放的不动 */
  function shelf(o, event, item, diff, add = false) {
    o.data.online ||= []; if (!event || !item.sku_id || !diff) return; const x = db.get('SELECT * FROM event_skus WHERE event_id=? AND sku_id=?', event, item.sku_id), place = eventPlace(event); let n = diff;
    if (x && counted(item.id, place)) { const now = x.out_at > 0 ? x.was : x.stock; if (now === null) return; const have = qtyAt(item.id, place), free = Math.max(0, have - held(event, item.sku_id)); if (diff > 0) n = have - diff <= 0 && now > 0 ? 0 : Math.max(0, Math.min(diff, free - now)); else n = Math.min(0, free - now); if (diff > 0 && have - diff <= 0 && now > 0) (o.data.first ||= []).push([event, item.id]); }
    n = online(event, item, n, add); if (n) o.data.online.push([event, item.id, n]);
  }
  /** 这场这款现在：网上还能订几件、最多该有几件。不限的、没认真记过带了几件的，没有上限 */
  function room(event, item) {
    const x = item?.sku_id && event && conf.active() && db.get('SELECT stock, was, out_at FROM event_skus WHERE event_id=? AND sku_id=?', event, item.sku_id), place = x && db.get('SELECT id FROM wh_places WHERE event_id=?', event)?.id; if (!place || !counted(item.id, place)) return null;
    const now = x.out_at > 0 ? x.was : x.stock; return now === null ? null : { now, free: Math.max(0, qtyAt(item.id, place) - held(event, item.sku_id)) };
  }
  /** 取消、作废、撤销时件数要还回网上。中间又多卖了的话，还回去就会比现场有的多，顾客会订到没有的货：只还到现场能卖的为止。
      back 是刚还了几件；主人本来就填得比现场多的，不动 */
  function cap(event, sku, back) { const item = db.get('SELECT * FROM wh_items WHERE sku_id=?', sku), r = room(event, item); if (r && back > 0 && r.now > r.free && r.now - back <= r.free) online(event, item, r.free - r.now); }
  /** 撤销一次操作以前先看一眼，撤完再比：原来没超、撤完超了的，压回来。头一回装箱前就填好数的，撤了装箱还是那个数 */
  function keep(old, moves) {
    const d = JSON.parse(old.data), first = new Set((d.first || []).map((x) => x.join('|'))), at = new Map(); for (const [e, i] of d.online || []) at.set(`${e}|${i}`, [e, i]); for (const m of moves) { const e = db.get('SELECT event_id FROM wh_places WHERE id=?', m.place_id)?.event_id; if (e) at.set(`${e}|${m.item_id}`, [e, m.item_id]); }
    const was = [...at].filter(([key]) => !first.has(key)).map(([, [e, i]]) => [e, itemBy(i)]).filter(([e, it]) => { const r = room(e, it); return r && r.now <= r.free; }); return () => { for (const [e, it] of was) { const r = room(e, it); if (r && r.now > r.free) online(e, it, r.free - r.now); } };
  }
  /** 一件货在每一场：带去、卖了、送出、现场有、订了没取、网上还能订 */
  function shows(item) {
    const rows = db.all("SELECT p.event_id AS e, m.reason, SUM(m.qty) AS q FROM wh_moves m JOIN wh_places p ON p.id=m.place_id WHERE m.item_id=? AND p.event_id>0 GROUP BY p.event_id, m.reason", item.id), by = new Map(), at = (e) => by.get(e) || by.set(e, { event: e, brought: 0, sold: 0, given: 0, have: 0, due: 0, online: undefined, out: false }).get(e);
    for (const r of rows) { const x = at(r.e), q = Number(r.q); x.have += q; if (['move', 'in', 'open', 'count', 'return'].includes(r.reason)) x.brought += q; else if (['sale', 'back'].includes(r.reason)) x.sold -= q; else if (!['fill', 'recost'].includes(r.reason)) x.given -= q; }
    if (item.sku_id) { for (const r of db.all('SELECT event_id AS e, stock, out_at FROM event_skus WHERE sku_id=?', item.sku_id)) { const x = at(r.e); x.online = r.stock; x.out = r.out_at > 0; } for (const r of db.all("SELECT o.event_id AS e, SUM(i.qty) AS q FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.status='pending' AND i.sku_id=? GROUP BY o.event_id", item.sku_id)) at(r.e).due = Number(r.q); }
    return [...by.values()].map((x) => { const place = db.get('SELECT id FROM wh_places WHERE event_id=?', x.event)?.id, known = !!place && counted(item.id, place), free = Math.max(0, x.have - x.due); return { ...x, known, why: x.online === undefined ? '这场没在网上卖' : x.out ? '手动标了售罄' : x.online === null ? '不限件数' : !known ? '还没记过带了几件' : x.online > free ? `比现场能卖的多 ${x.online - free} 件` : x.online < free ? `少放了 ${free - x.online} 件` : '' }; }).sort((a, b) => b.event - a.event);
  }
  /** 拿出去一份：送人、补寄、丢了。套装拆开来减里面的单件，网上能下的件数一起减 */
  function hand(o, { item, place, qty, reason }) { const ev = placeBy(place).event_id || 0, parts = expand({ item, qty, net: 0 }); for (const p of parts) { out(o, { item: p.item, place, qty: p.qty, reason }); shelf(o, ev, p.item, -p.qty); } if (parts[0].kit) shelf(o, ev, item, -qty); }
  /** 这款货是网站上的哪件商品，没有就是 0 */
  const productOf = (it) => (it.sku_id && db.get("SELECT p.id FROM skus s JOIN products p ON p.id=s.product_id AND p.status<>'deleted' WHERE s.id=?", it.sku_id)?.id) || 0;
  return { productOf, placeBy, places, savePlace, main, defect, direct, eventPlace, itemBy, ofSku, adopt, follow, saveItem, kitOf, pricesOf, expand, lots, qtyAt, onHand, guess, take, out, bring, shift, gain, cover, marked, mark, unmark, blanks, filled, recost, online, shelf, cap, keep, hand, held, counted, shows, full, newCode };
}
