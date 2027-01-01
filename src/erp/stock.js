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
  function guess(item, qty) { const l = db.get('SELECT qty, total FROM wh_lots WHERE item_id=? AND total IS NOT NULL AND qty>0 ORDER BY id DESC LIMIT 1', item); return l ? Math.round(l.total * qty / l.qty) : 0; }
  /** 拿走 n 件：老批次先走。不够的先欠着（lot 空），标成负数，等货到了再对上。strict 时不够就不让拿 */
  function take(item, place, n, { strict = false, name = '' } = {}) {
    const out = []; let left = n;
    for (const l of lots(item, place)) { if (!left) break; if (l.qty <= 0) continue; const q = Math.min(left, l.qty), cost = q === l.qty ? l.cost : Math.round(l.cost * q / l.qty); out.push({ lot: l.lot, qty: q, cost }); left -= q; }
    if (left && strict) throw new HttpError(409, 'NOT_ENOUGH', `「${name}」只有 ${n - left} 件，不够 ${n} 件`);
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
    const lot = Number(db.run('INSERT INTO wh_lots(item_id,op_id,buy_id,no,qty,total,day,created_at) VALUES(?,?,?,?,?,?,?,?)', item.id, o.id, buy, no, qty, total, o.day, Date.now()).lastInsertRowid);
    o.move({ item: item.id, lot, place, qty, cost: total || 0, reason }); settle(o, item.id, place); return lot;
  }
  /** 从一个地方搬到另一个地方，批次和成本跟着走 */
  function shift(o, { item, from, to, qty, strict = true }) {
    if (from === to) throw bad('两个地点是同一个'); for (const x of take(item.id, from, qty, { strict, name: full(item) })) { o.move({ item: item.id, lot: x.lot, place: from, qty: -x.qty, cost: -x.cost, reason: 'move' }); o.move({ item: item.id, lot: x.lot, place: to, qty: x.qty, cost: x.cost, reason: 'move' }); } settle(o, item.id, to);
  }
  /** 货到了：把之前先卖出去、欠着批次的那几件对上。当时估的成本和真的差多少，差额补进卖掉的成本 */
  function settle(o, item, place) {
    const all = lots(item, place), owe = all.find((x) => !x.lot); if (!owe || owe.qty >= 0) return; let left = -owe.qty, est = -owe.cost;
    for (const l of all) { if (!left) break; if (!l.lot || l.qty <= 0) continue; const q = Math.min(left, l.qty), cost = q === l.qty ? l.cost : Math.round(l.cost * q / l.qty), e = q === left ? est : Math.round(est * q / left); o.move({ item, lot: l.lot, place, qty: -q, cost: -cost, reason: 'fill' }); o.move({ item, lot: null, place, qty: q, cost: e, reason: 'fill' }); left -= q; est -= e; }
  }
  /** 多出来的：并进最近一批，成本按那一批算 */
  function gain(o, { item, place, qty, reason = 'count' }) { const l = db.get('SELECT id FROM wh_lots WHERE item_id=? ORDER BY id DESC LIMIT 1', item.id); o.move({ item: item.id, lot: l?.id ?? null, place, qty, cost: guess(item.id, qty), reason }); settle(o, item.id, place); }
  /** 运费账单晚到，只重算这一批：还在手上的改成本，已经卖掉的把差额补进去 */
  function recost(o, lotId, total) {
    const l = db.get('SELECT * FROM wh_lots WHERE id=?', lotId), diff = total - (l.total || 0); if (l.total === null) throw bad('老货没有成本，不用重算'); if (!diff) return;
    const first = db.get("SELECT place_id AS p FROM wh_moves WHERE lot_id=? AND reason='in' ORDER BY id LIMIT 1", lotId).p, at = db.all('SELECT place_id AS p, SUM(qty) AS q FROM wh_moves WHERE lot_id=? GROUP BY place_id HAVING SUM(qty)>0', lotId), used = db.all("SELECT event_id AS e, channel AS c, reason AS r, -SUM(qty) AS q FROM wh_moves WHERE lot_id=? AND reason NOT IN ('in','move','open') GROUP BY event_id, channel, reason HAVING SUM(qty)<0", lotId);
    const rows = [...at, ...used], part = split(diff, rows.map((x) => Number(x.q)));
    o.move({ item: l.item_id, lot: lotId, place: first, qty: 0, cost: diff, reason: 'in' });
    rows.forEach((x, i) => { if (x.p) { if (x.p !== first) { o.move({ item: l.item_id, lot: lotId, place: first, qty: 0, cost: -part[i], reason: 'move' }); o.move({ item: l.item_id, lot: lotId, place: x.p, qty: 0, cost: part[i], reason: 'move' }); } } else o.move({ item: l.item_id, lot: lotId, place: first, qty: 0, cost: -part[i], reason: ['sale', 'back', 'fill'].includes(x.r) ? 'recost' : x.r, event: x.e, channel: x.c }); });
    db.run('UPDATE wh_lots SET total=? WHERE id=?', total, lotId);
  }
  /* ---------- 网上能下几件：货到了展会、离开展会，跟着加减 ---------- */
  function online(event, item, diff, add = false) {
    if (!event || !item.sku_id || !diff) return; const x = db.get('SELECT * FROM event_skus WHERE event_id=? AND sku_id=?', event, item.sku_id);
    if (!x) { if (add && diff > 0 && db.get('SELECT 1 FROM skus WHERE id=? AND deleted=0', item.sku_id)) db.run('INSERT INTO event_skus(event_id,sku_id,stock) VALUES(?,?,?)', event, item.sku_id, diff); return; }
    if (x.out_at > 0) { if (x.was !== null) db.run('UPDATE event_skus SET was=? WHERE event_id=? AND sku_id=?', Math.max(0, x.was + diff), event, item.sku_id); } else if (x.stock !== null) db.run('UPDATE event_skus SET stock=? WHERE event_id=? AND sku_id=?', Math.max(0, x.stock + diff), event, item.sku_id);
  }
  return { placeBy, places, savePlace, main, defect, direct, eventPlace, itemBy, ofSku, adopt, follow, saveItem, kitOf, pricesOf, expand, lots, qtyAt, onHand, guess, take, out, bring, shift, settle, gain, recost, online, full, newCode };
}
