/* 展会现场：这场还剩几件、送出、备用零钱、收摊对账。
   收摊：漏记的货和多出来的钱放在一起看，差得不多就一起补上，标成“倒推”；差得多不猜，让人选 */
import { bad, HttpError } from '../lib/http.js';
import { date, int, list, text, today } from '../lib/validate.js';
import { OUT, split } from './stock.js';
import { NO } from './docs.js';
import { HELD } from './ops.js';

export function createField(db, { conf, ops, stock, money, docs, orders, deals }) {
  const eventOf = (id) => db.get("SELECT * FROM events WHERE id=? AND status<>'deleted'", id) || (() => { throw new HttpError(404, 'EVENT_NOT_FOUND', '展会不存在或已被删除'); })();
  const need = () => conf.need();
  const priceOf = (it) => { const k = it.sku_id && db.get('SELECT product_id, price FROM skus WHERE id=?', it.sku_id); return k ? deals.price(k.product_id, k.price, it.sku_id) : 0; };
  /** 这场的每款：应该剩几件、现在卖多少钱、有几件是网上订了还没取的 */
  function goods(event) {
    const place = stock.eventPlace(event), have = new Map(stock.onHand({ place }).map((x) => [x.item, x.qty])), due = new Map(db.all("SELECT i.sku_id AS sku, SUM(i.qty) AS qty FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.event_id=? AND o.status='pending' GROUP BY i.sku_id", event).map((x) => [x.sku, x.qty]));
    for (const { sku_id } of db.all('SELECT x.sku_id FROM event_skus x JOIN skus s ON s.id=x.sku_id AND s.deleted=0 WHERE x.event_id=?', event)) { const it = stock.ofSku(sku_id); if (!have.has(it.id)) have.set(it.id, 0); }
    const blank = new Set(stock.blanks()); return [...have].map(([id, qty]) => { const it = stock.itemBy(id); return { item: id, sku: it.sku_id || 0, code: it.code, name: it.name, spec: it.spec, image: it.image, box: it.box, qty, due: due.get(it.sku_id) || 0, price: priceOf(it), other: !!it.owner_id, ...(blank.has(id) && { blank: true }), ...(stock.kitOf(id).length && { kit: true }) }; }).filter((x) => x.qty || x.sku).sort((a, b) => a.name.localeCompare(b.name, 'zh') || a.item - b.item);
  }
  /** 当天各种方式已经记了多少；没分收款方式的一直攒着，收摊时分掉 */
  function till(event, day) {
    const sum = (kind) => db.get("SELECT COALESCE(SUM(f.amount),0) AS n FROM fin_moves f JOIN fin_accounts a ON a.id=f.account_id WHERE a.kind=? AND f.event_id=? AND f.day=? AND f.cat<>'move'", kind, event, day).n, b = money.boxRow(event), gifts = db.all("SELECT id FROM ops o WHERE o.kind='gift' AND o.event_id=? AND o.day=? AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)", event, day).length;
    const floats = b ? db.get("SELECT COALESCE(SUM(f.amount),0) AS n FROM fin_moves f JOIN ops o ON o.id=f.op_id WHERE f.account_id=? AND f.cat='move'", b.id).n : 0;
    // 当天开始记以前就卖掉的：流水里没有，但钱已经收了，对账时要算上
    const t0 = Date.parse(day + 'T00:00:00+08:00'), pre = Object.fromEntries(db.all("SELECT pay, SUM(total_amount) AS n FROM orders WHERE event_id=? AND status='picked_up' AND picked_up_at>=? AND picked_up_at<? AND picked_up_at<? GROUP BY pay", event, t0, t0 + 864e5, conf.get().opened || Number.MAX_SAFE_INTEGER).map((r) => [r.pay, Number(r.n)]));
    const out = { wechat: sum('wechat') + (pre.wechat || 0), alipay: sum('alipay') + (pre.alipay || 0), unsorted: db.get("SELECT COALESCE(SUM(f.amount),0) AS n FROM fin_moves f JOIN fin_accounts a ON a.id=f.account_id WHERE a.kind='unsorted' AND f.event_id=?", event).n, box: (b && !b.off ? money.balance(b.id) : 0) + (pre.cash || 0), float: floats, gifts, ...((pre[''] || pre.other) && { loose: (pre[''] || 0) + (pre.other || 0) }) }; return out;
  }
  function look(event, day = today()) { const e = eventOf(event), last = db.get("SELECT * FROM wh_docs WHERE kind='close' AND event_id=? AND state='done' ORDER BY id DESC LIMIT 1", event); return db.tx(() => ({ event: { id: e.id, name: e.name, startsOn: e.starts_on, endsOn: e.ends_on }, day, goods: goods(event), till: till(event, day), slack: conf.get().slack, float: conf.get().float, last: last ? docs.view(last) : null })); }
  /** 放备用零钱：自己的钱换个地方，不算收入。负数是拿回来 */
  function float(event, b, who) { need(); eventOf(event); const n = int(b.amount, '零钱', -1e7, 1e7); if (!n) throw bad('填一下多少钱'); return db.tx(() => ops.run({ k: b.k && 'float:' + b.k, kind: 'float', ref: ['event', event], event, who, note: n > 0 ? '放备用零钱' : '拿回零钱' }, (o) => { const box = money.box(event), cash = b.from ? money.must(b.from).id : money.of('cash'); if (box === cash) throw bad('这场已经收过摊了'); o.fin({ account: cash, amount: -n, cat: 'move' }); o.fin({ account: box, amount: n, cat: 'move' }); })); }
  /** 现场送出去的：点一下一件。断网时记下的，时间按当时的 */
  function gift(event, b, who) {
    need(); eventOf(event); const now = Date.now(), at = Number.isInteger(b.at) && b.at <= now && now - b.at < 3 * 864e5 ? b.at : now, reason = b.reason || 'gift'; if (!Object.hasOwn(OUT, reason)) throw bad('原因不正确'); if (typeof b.k !== 'string') throw bad('缺少防重号');
    return db.tx(() => { const r = ops.run({ k: 'gift:' + b.k, kind: 'gift', ref: ['event', event], event, at, who }, (o) => { const place = stock.eventPlace(event); for (const l of list(b.lines, '货品', 50)) { const it = l.sku ? stock.ofSku(l.sku) : stock.itemBy(l.item), qty = int(l.qty, '件数', 1, 999); stock.hand(o, { item: it, place, qty, reason }); o.data.lines = [...(o.data.lines || []), { item: it.id, qty }]; } }); return { id: r.id, replayed: !!r.replayed }; });
  }
  function ungift(event, id, who) { return db.tx(() => { const o = ops.byId(id); if (!o || o.kind !== 'gift' || o.event_id !== event) throw new HttpError(404, 'NOT_FOUND', '没有这一笔'); if (ops.undone(id)) return { ok: true }; ops.undo(id, { who }); if (!HELD(o)) for (const l of JSON.parse(o.data).lines || []) stock.online(event, stock.itemBy(l.item), l.qty); return { ok: true }; }); }

  /* ---------- 收摊 ---------- */
  const WHY = ['sale', 'gift', 'lost', 'broken', 'unpaid', 'own'];
  function figure(event, b) {
    const day = date(b.day, '日期') || today(), t = till(event, day), rows = list(b.counts ?? [], '数货', 3000).map((c) => { const it = stock.itemBy(c.item), diff = int(c.seen, '剩几件', 0, 1e6) - int(c.base, '应该剩几件', -1e6, 1e6), why = b.why?.[it.id] || (it.sku_id ? 'sale' : 'lost'); if (!WHY.includes(why)) throw bad('原因不正确'); return { it, seen: c.seen, diff, why, price: priceOf(it) }; });
    const got = (k, now) => (b[k] === null || b[k] === undefined ? 0 : int(b[k], '收款总额', 0, 1e10) - now), d = { wechat: got('wechat', t.wechat), alipay: got('alipay', t.alipay), cash: got('cash', t.box) };
    const counted = ['wechat', 'alipay', 'cash'].some((k) => b[k] !== null && b[k] !== undefined), extra = counted ? d.wechat + d.alipay + d.cash - t.unsorted - (t.loose || 0) : 0, miss = rows.filter((r) => r.diff < 0), worth = miss.filter((r) => r.why === 'sale').reduce((n, r) => n - r.diff * r.price, 0);
    return { day, t, rows, d, counted, extra, miss, worth, gap: extra - worth };
  }
  const shown = (f) => ({ day: f.day, extra: f.extra, worth: f.worth, gap: f.gap, diff: f.d, till: f.t, miss: f.miss.map((r) => ({ item: r.it.id, name: r.it.name, spec: r.it.spec, qty: -r.diff, price: r.price, why: r.why })), more: f.rows.filter((r) => r.diff > 0).map((r) => ({ item: r.it.id, name: r.it.name, spec: r.it.spec, qty: r.diff })) });
  const preview = (event, b) => { eventOf(event); return shown(figure(event, b)); };
  function close(event, b, who) {
    need(); eventOf(event); const key = 'close:' + b.k; if (typeof b.k !== 'string' || b.k.length < 8) throw bad('缺少防重号');
    return db.tx(() => {
      const again = ops.byKey(key); if (again) return docs.get(again.ref_id);
      const f = figure(event, b); if (f.counted && Math.abs(f.gap) > conf.get().slack && b.sure !== true) throw new HttpError(409, 'NEED_CHOICE', `漏记的货值 ${f.worth / 100} 元，多收 ${f.extra / 100} 元，差得有点多。看看是优惠了、送人了、没收到钱、丢了，还是要再数一遍`, { plan: shown(f) });
      const place = stock.eventPlace(event), main = stock.main(), now = Date.now(), at = f.day === today() ? now : Date.parse(f.day + 'T20:00:00+08:00'), id = Number(db.run("INSERT INTO wh_docs(no,kind,state,from_id,to_id,event_id,day,note,who,created_at,updated_at) VALUES(?,'close','done',?,?,?,?,?,?,?,?)", NO(db, 'close'), place, main, event, f.day, text(b.note, '备注', 120), who, now, now).lastInsertRowid);
      for (const r of f.rows) db.run('INSERT INTO wh_doc_lines(doc_id,item_id,qty,seen,reason) VALUES(?,?,?,?,?)', id, r.it.id, r.diff, r.seen, r.diff < 0 ? r.why : '');
      const made = [], did = [], sold = f.miss.filter((r) => r.why === 'sale'), total = f.counted ? Math.min(Math.max(0, f.extra), f.worth) : f.worth;
      // 漏记的补成订单：两边后台、报表都看得到；一单最多 50 款、每款 99 件，多了拆开
      const packs = []; for (const r of sold) { let left = -r.diff; for (let i = 0; left > 0; i++) { const q = Math.min(99, left); (packs[i] ??= []).push({ skuId: r.it.sku_id, qty: q, price: r.price }); left -= q; } }
      const chunks = packs.flatMap((p) => Array.from({ length: Math.ceil(p.length / 50) }, (_, i) => p.slice(i * 50, i * 50 + 50))), nets = split(total, chunks.map((c) => c.reduce((n, x) => n + x.qty * x.price, 0)));
      chunks.forEach((items, i) => { const r = orders.sell({ eventId: event, items, late: true, at: Math.max(at, now - 2.9 * 864e5), idempotencyKey: `${b.k}-${i}`.padStart(20, 'c'), total: nets[i] }, { boss: true, who, guess: true }); made.push(r.order.id); });
      const run = (kind, fn, k) => { const r = ops.run({ k, kind, ref: ['close', id], event, at, day: conf.mustDay(f.day), who, note: '收摊' }, fn); did.push(r.id); };
      const lost = f.miss.filter((r) => r.why !== 'sale'), more = f.rows.filter((r) => r.diff > 0), left = f.extra - (f.counted ? total : 0);
      run('close', (o) => {
        if (f.counted && f.t.loose) o.fin({ account: money.of('unsorted'), amount: f.t.loose, cat: 'open' }); // 开始记以前、没写收款方式就收了的钱，这次一起分到账户里
        o.data.online = []; for (const r of lost) stock.hand(o, { item: r.it, place, qty: -r.diff, reason: r.why });
        for (const r of more) for (const p of stock.expand({ item: r.it, qty: r.diff, net: 0 })) { if (!stock.filled(p.item.id)) { stock.gain(o, { item: p.item, place, qty: p.qty }); stock.shelf(o, event, p.item, 0); continue; } /* 没数过的货，这次数出来的就是期初数 */ const q = Math.min(p.qty, Math.max(0, stock.qtyAt(p.item.id, main))); if (q) stock.shift(o, { item: p.item, from: main, to: place, qty: q }); if (p.qty > q) stock.gain(o, { item: p.item, place, qty: p.qty - q }); stock.shelf(o, event, p.item, p.qty); } // 比应该剩的还多：多半是出发时漏装进清单的
        if (f.counted) { const u = money.of('unsorted'); if (left) o.fin({ account: u, amount: left, cat: 'diff' }); for (const [k, acc] of [['wechat', () => money.of('wechat')], ['alipay', () => money.of('alipay')], ['cash', () => money.box(event)]]) if (f.d[k]) { o.fin({ account: u, amount: -f.d[k], cat: 'move' }); o.fin({ account: acc(), amount: f.d[k], cat: 'move' }); } }
      }, key);
      let boxed = 0; if (b.bank === true) { const box = money.boxRow(event); if (box && !box.off) { const n = money.balance(box.id); if (n) run('bank', (o) => { o.fin({ account: box.id, amount: -n, cat: 'move' }); o.fin({ account: money.of('cash'), amount: n, cat: 'move' }); }); if (b.back === true) { db.run('UPDATE fin_accounts SET off=1 WHERE id=?', box.id); boxed = box.id; } } }
      const home = []; if (b.back === true) { const have = stock.onHand({ place }).filter((x) => x.qty > 0); if (have.length) run('back', (o) => { o.data.online = []; for (const x of have) { const it = stock.itemBy(x.item); stock.shift(o, { item: it, from: place, to: main, qty: x.qty }); stock.shelf(o, event, it, -x.qty); home.push([x.item, x.qty]); } }); }
      db.run('UPDATE wh_docs SET op_id=?, data=? WHERE id=?', did[0], JSON.stringify({ ...shown(f), total, left, back: b.back === true, bank: b.bank === true, orders: made, ops: did, home, boxed }), id); return docs.get(id);
    });
  }
  /** 撤销收摊：倒推的单作废，货和钱都回到收摊前 */
  function unclose(id, who) {
    return db.tx(() => {
      const d = docs.row(id); if (d.kind !== 'close' || d.state !== 'done') throw bad('这次收摊已经撤销了'); if (db.get("SELECT 1 FROM wh_docs WHERE kind='close' AND event_id=? AND state='done' AND id>?", d.event_id, id)) throw bad('后面还收过一次摊，先撤那一次');
      const x = JSON.parse(d.data), held = HELD(ops.byId(x.ops[0])); for (const o of x.orders) if (db.get("SELECT 1 FROM orders WHERE id=? AND status='picked_up'", o)) orders.undoPickup(o, null, who, true); /* 先把倒推的单退回来，货够了，再撤盘出来的 */ for (const o of [...x.ops].reverse()) ops.undo(o, { who, note: '撤销收摊' }); if (!held) for (const [item, qty] of x.home || []) stock.online(d.event_id, stock.itemBy(item), qty); if (!held) for (const m of x.miss) if (m.why !== 'sale') stock.online(d.event_id, stock.itemBy(m.item), m.qty);
      if (x.boxed) db.run('UPDATE fin_accounts SET off=0 WHERE id=?', x.boxed); db.run("UPDATE wh_docs SET state='void', version=version+1, updated_at=? WHERE id=?", Date.now(), id); return docs.get(id);
    });
  }
  /** 建议带多少：看最近三场每天卖掉几件，乘这场的天数，多带两成 */
  function suggest(event) {
    const e = eventOf(event), daysOf = (x) => (x.starts_on ? Math.max(1, (Date.parse(x.ends_on || x.starts_on) - Date.parse(x.starts_on)) / 864e5 + 1) : 1), past = db.all("SELECT * FROM events WHERE ends_on<>'' AND ends_on<? AND id<>? ORDER BY ends_on DESC LIMIT 3", today(), event), by = new Map();
    for (const p of past) for (const r of db.all("SELECT i.sku_id AS sku, SUM(i.qty) AS qty FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.event_id=? AND o.status='picked_up' GROUP BY i.sku_id", p.id)) { const x = by.get(r.sku) || { qty: 0, days: 0 }; x.qty += r.qty; x.days += daysOf(p); by.set(r.sku, x); }
    const main = stock.main(), due = new Map(db.all("SELECT i.sku_id AS sku, SUM(i.qty) AS qty FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.event_id=? AND o.status='pending' GROUP BY i.sku_id", event).map((r) => [r.sku, r.qty]));
    return db.all('SELECT x.sku_id FROM event_skus x JOIN skus s ON s.id=x.sku_id AND s.deleted=0 WHERE x.event_id=?', event).map(({ sku_id }) => { const it = stock.ofSku(sku_id), blank = !stock.kitOf(it.id).length && !stock.filled(it.id), h = by.get(sku_id), have = Math.max(0, stock.qtyAt(it.id, main)), want = Math.max(due.get(sku_id) || 0, Math.ceil((h ? h.qty / h.days : 0) * daysOf(e) * 1.2)); return { item: it.id, code: it.code, name: it.name, spec: it.spec, image: it.image, box: it.box, have, due: due.get(sku_id) || 0, past: h?.qty || 0, want: Math.min(have, want || have), short: blank ? 0 : Math.max(0, want - have), ...(blank && { blank }) }; });
  }
  return { look, goods, till, float, gift, ungift, preview, close, unclose, suggest };
}
