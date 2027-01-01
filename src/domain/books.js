/* 账本：每件商品的成本、酒店摊位费这些开销、每天赚了多少。
   日报里只存“那天下单了什么、取走了什么、收了多少”，订单以后清掉了也还在；成本和费用是看的时候现算的，补填了成本，以前的日报跟着对。
   收入按取货收钱那天算，不是下单那天。金额都是整数“分” */
import { bad } from '../lib/http.js';
import { date, int, isId, text, today } from '../lib/validate.js';
import { docx } from '../lib/docx.js';
import { xlsx } from '../lib/xlsx.js';

const DAY = 864e5, at = (d) => Date.parse(d), dayOf = (t) => new Date(t).toISOString().slice(0, 10), plus = (d, n) => dayOf(at(d) + n * DAY);
const NONE = { made: { ev: {}, hours: {}, items: [] }, sold: { ev: {}, pay: {}, items: [] } }, sum = (l, k) => l.reduce((n, x) => n + x[k], 0);
/** 一笔费用摊到每天：除不尽的几分钱摊在前几天，加起来一分不差 */
export function share(s, day) {
  if (day < s.from || day > s.to) return 0; const n = (at(s.to) - at(s.from)) / DAY + 1, i = (at(day) - at(s.from)) / DAY, each = Math.floor(s.amount / n); return each + (i < s.amount - each * n ? 1 : 0);
}
export function createBooks(db, { reader, keepDays = () => 1095 }) {
  /* ---------- 商品成本 ---------- */
  const extrasOf = (v) => { if (!Array.isArray(v) || v.length > 12) throw bad('附加费用最多 12 项'); const l = v.map((x) => ({ name: text(x?.name, '附加费用的名目', 12, { required: true }), amount: int(x.amount, '附加费用', 0, 1e8) })); if (new Set(l.map((x) => x.name)).size < l.length) throw bad('附加费用有重名的，合成一项'); return l; };
  const costs = () => new Map(db.all('SELECT * FROM costs').map((r) => [r.sku_id, { unit: r.unit, ship: r.ship, extras: JSON.parse(r.extras) }]));
  function saveCosts(items) {
    if (!Array.isArray(items) || !items.length || items.length > 500) throw bad('先填成本'); const names = new Set();
    db.tx(() => { for (const b of items) {
      const k = isId(b?.skuId) && db.get('SELECT s.id, p.name FROM skus s JOIN products p ON p.id=s.product_id WHERE s.id=?', b.skuId); if (!k) throw bad('商品规格已经不存在');
      const unit = b.unit === null ? null : int(b.unit, '成本', 0, 1e8), ship = int(b.ship ?? 0, '邮费', 0, 1e8), extras = extrasOf(b.extras ?? []); names.add(k.name);
      db.run('DELETE FROM costs WHERE sku_id=?', k.id); if (unit !== null || ship || extras.length) db.run('INSERT INTO costs(sku_id,unit,ship,extras,updated_at) VALUES(?,?,?,?,?)', k.id, unit, ship, JSON.stringify(extras), Date.now());
    } });
    return [...names];
  }
  const costView = () => { const l = costs(); return { costs: Object.fromEntries(l), names: [...new Set([...l.values()].flatMap((c) => c.extras.map((x) => x.name)))] }; };
  /* ---------- 费用：摊位费、酒店、车票……也能记别处来的收入 ---------- */
  const seen = (r) => ({ id: r.id, name: r.name, amount: r.amount, income: !!r.income, event: r.event_id, from: r.from_day, to: r.to_day, note: r.note });
  const spends = () => db.all('SELECT * FROM spends ORDER BY from_day DESC, id DESC').map(seen);
  function saveSpend(b) {
    const s = { name: text(b.name, '名目', 20, { required: true }), amount: int(b.amount, '金额', 1, 1e8), note: text(b.note, '备注', 60), from: date(b.from, '开始日期'), to: date(b.to, '结束日期'), event: b.event ? int(b.event, '展会', 1, Number.MAX_SAFE_INTEGER) : 0 };
    if (typeof b.income !== 'boolean') throw bad('选一下是支出还是收入'); if (!s.from || !s.to) throw bad('填一下算在哪天'); if (s.to < s.from) throw bad('结束日期要晚于开始日期'); if (at(s.to) - at(s.from) > 365 * DAY) throw bad('最多摊一年');
    if (s.event && !db.get('SELECT 1 FROM events WHERE id=?', s.event)) throw bad('这场展会已经不存在'); const v = [s.name, s.amount, b.income ? 1 : 0, s.event, s.from, s.to, s.note, Date.now()];
    if (b.id) { if (!isId(b.id) || !db.run('UPDATE spends SET name=?,amount=?,income=?,event_id=?,from_day=?,to_day=?,note=?,updated_at=? WHERE id=?', ...v, b.id).changes) throw bad('这一笔已经被删掉了'); }
    else { if (db.get('SELECT COUNT(*) n FROM spends').n >= 5000) throw bad('记得太多了，先删掉一些旧的'); b.id = Number(db.run('INSERT INTO spends(name,amount,income,event_id,from_day,to_day,note,updated_at) VALUES(?,?,?,?,?,?,?,?)', ...v).lastInsertRowid); }
    return { ...s, id: b.id, income: !!b.income };
  }
  function dropSpend(id) { const s = isId(id) && db.get('SELECT * FROM spends WHERE id=?', id); if (!s) throw bad('这一笔已经被删掉了'); db.run('DELETE FROM spends WHERE id=?', id); return seen(s); }
  /* ---------- 每天的日报 ---------- */
  const freshFrom = () => plus(today(), keepDays() >= 180 ? -14 : -2); // 最近两周直接看订单（补点取货、撤回都算进来），更早的看存下来的
  /** 把前一天结成日报。关机错过的补上；第一次运行时，以前有订单的日子都补出来 */
  let closed = '', busy = null;
  async function make() {
    const last = plus(today(), -1); if (closed === last) return;
    const was = db.get("SELECT v FROM meta WHERE k='books_to'")?.v || '', first = db.get('SELECT MIN(created_at) t FROM orders').t; let from = was ? [plus(was, 1), freshFrom()].sort()[0] : first ? today(first) : last;
    while (from <= last) {
      const to = [plus(from, 30), last].sort()[0], got = await reader.call('daybook', { from, to });
      db.tx(() => { db.run('DELETE FROM day_books WHERE day>=? AND day<=?', from, to); for (const [d, x] of Object.entries(got)) db.run('INSERT INTO day_books(day,data,made_at) VALUES(?,?,?)', d, JSON.stringify(x), Date.now()); db.run("INSERT INTO meta(k,v) VALUES('books_to',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", to); }); from = plus(to, 1);
    }
    closed = last;
  }
  const close = () => (busy ??= make().finally(() => { busy = null; }));
  /** 从哪天到哪天的事实，日期 → 内容 */
  async function facts(from, to) {
    await close(); const line = freshFrom(), old = new Map(db.all('SELECT day, data FROM day_books WHERE day>=? AND day<=? AND day<?', from, to, line).map((r) => [r.day, JSON.parse(r.data)]));
    if (to >= line) for (const [d, x] of Object.entries(await reader.call('daybook', { from: from > line ? from : line, to }))) old.set(d, x);
    return real(old, from, to);
  }
  /** 开了账以后：成本用仓库里那一批真实的，别处的收支也带上；开账以前的照旧按填的成本算 */
  async function real(days, from, to) {
    const f = await reader.call('erp', { job: 'flow', arg: { from, to } }); if (!f) return days; const more = new Map(Object.entries(f.more));
    for (const [d, x] of days) { if (d < f.since) continue; const y = structuredClone(x); for (const i of y.sold.items) { const k = `${d}|${i.event}|${i.sku}`; if (f.costs[k]) { i.real = f.costs[k]; delete f.costs[k]; } } days.set(d, y); }
    for (const [k, c] of Object.entries(f.costs)) if (c.cost) { const [d, e] = k.split('|'); if (!more.has(d)) more.set(d, []); more.get(d).push({ event: Number(e), name: '成本补差', amount: -c.cost }); } // 套装拆开来减的、记在别的日子的
    for (const [d, l] of more) { const x = days.get(d) || structuredClone(NONE); days.set(d, { ...x, more: l }); }
    for (let d = from > f.since ? from : f.since; d <= to; d = plus(d, 1)) days.set(d, { ...(days.get(d) || structuredClone(NONE)), paid: f.spends[d] || [] }); return days; // 费用也从流水来：锁过账的月份改了费用，日报和月报动的是同一天
  }
  const nameOf = () => { const m = new Map(db.all('SELECT id, name FROM events').map((e) => [e.id, e.name])); return (id) => m.get(id) || '没写场次'; };
  /** 一组卖出去的东西花了多少成本。同一款合成一行 */
  function goodsOf(items, cost) {
    const by = new Map(); for (const i of items) { const g = by.get(i.sku); if (g) { g.qty += i.qty; g.amount += i.amount; g.orders += i.orders; if (i.real) { g.true = (g.true || 0) + i.real.cost; g.trueQty = (g.trueQty || 0) + i.qty; g.old ||= i.real.old; } } else by.set(i.sku, { ...i, ...(i.real && { true: i.real.cost, trueQty: i.qty, old: i.real.old }) }); }
    return [...by.values()].map(({ event, real: _, true: known, trueQty, old, ...g }) => { if (known !== undefined) { const c = cost.get(g.sku), rest = g.qty - trueQty, all = known + rest * ((c?.unit || 0) + (c?.ship || 0) + sum(c?.extras || [], 'amount')); return { ...g, real: true, unit: old ? null : Math.round(all / g.qty), ship: 0, extra: 0, cost: all, gross: g.amount - all }; } const c = cost.get(g.sku), extra = sum(c?.extras || [], 'amount'), each = (c?.unit || 0) + (c?.ship || 0) + extra; return { ...g, unit: c?.unit ?? null, ship: c?.ship || 0, extra, cost: each * g.qty, gross: g.amount - each * g.qty }; }).sort((a, b) => b.qty - a.qty || b.amount - a.amount);
  }
  const mine = (l, event) => (event ? l.filter((x) => x.event === event) : l), add = (ev, event) => Object.entries(ev).filter(([e]) => !event || Number(e) === event).map(([, v]) => v);
  /** 一天的账。event 为 0 是全部展会 */
  function reckon(day, x, { event = 0, cost = costs(), all = spends() } = {}) {
    const sold = add(x.sold.ev, event), made = add(x.made.ev, event), goods = goodsOf(mine(x.sold.items, event), cost), got = sum(sold, 'got'), extras = new Map();
    for (const g of goods) if (!g.real) for (const e of cost.get(g.sku)?.extras || []) extras.set(e.name, (extras.get(e.name) || 0) + e.amount * g.qty);
    const long = (s) => (at(s.to) - at(s.from)) / DAY + 1, own = (x.paid ? mine(x.paid, event).map((p) => { const s = all.find((y) => y.id === p.id) || { id: 0, name: p.name + '（已删）', amount: Math.abs(p.amount), from: day, to: day, note: '' }; return { ...s, event: p.event, income: p.amount > 0, full: s.amount, days: long(s), amount: Math.abs(p.amount) }; }) : mine(all, event).map((s) => ({ ...s, full: s.amount, days: long(s), amount: share(s, day) }))).filter((s) => s.amount).concat(mine(x.more || [], event).filter((m) => m.amount).map((m) => ({ id: 0, name: m.name, amount: Math.abs(m.amount), full: Math.abs(m.amount), days: 1, income: m.amount > 0, event: m.event, from: day, to: day, note: '', auto: true }))), out = own.filter((s) => !s.income), more = own.filter((s) => s.income), costAll = sum(goods, 'cost'), spent = sum(out, 'amount'), other = sum(more, 'amount');
    return { day, made: sum(made, 'n'), madeAmount: sum(made, 'amount'), off: sum(made, 'off'), sold: sum(sold, 'n'), booth: sum(sold, 'booth'), got, cut: sum(goods, 'amount') - got, other, cost: costAll, unit: goods.reduce((n, g) => n + (g.real ? g.cost : (g.unit || 0) * g.qty), 0), ship: goods.reduce((n, g) => n + g.ship * g.qty, 0), extras: [...extras], spent, net: got + other - costAll - spent, blank: goods.filter((g) => g.unit === null).length, goods, out, more };
  }
  const brief = ({ goods, out, more, extras, ...r }) => r;
  async function report(day, event = 0) {
    const from = plus(day, -30), got = await facts(from, day), cost = costs(), all = spends(), x = got.get(day) || NONE, name = nameOf(), r = reckon(day, x, { event, cost, all }), hours = Object.entries(x.made.hours).sort((a, b) => b[1] - a[1])[0];
    const ids = [...new Set([...Object.keys(x.sold.ev), ...Object.keys(x.made.ev)].map(Number).concat(r.out.concat(r.more).map((s) => s.event)))].filter(Boolean), days = []; for (let d = day; d >= from; d = plus(d, -1)) { const b = brief(reckon(d, got.get(d) || NONE, { event, cost, all })); if (b.made || b.off || b.sold || b.spent || b.other) days.push(b); }
    return { ...r, out: r.out.map((s) => ({ ...s, where: s.event ? name(s.event) : '' })), pay: event ? null : x.sold.pay, peak: !event && hours ? { hour: Number(hours[0]), n: hours[1] } : null, top: goodsOf(mine(x.made.items, event), cost).map(({ sku, name: n, spec, qty, orders, amount }) => ({ sku, name: n, spec, qty, orders, amount })),
      shows: event || ids.length < 2 ? [] : ids.map((id) => ({ id, name: name(id), ...brief(reckon(day, x, { event: id, cost, all })) })), shared: event ? all.filter((s) => !s.event && !s.income).reduce((n, s) => n + share(s, day), 0) : 0, prev: brief(reckon(plus(day, -1), got.get(plus(day, -1)) || NONE, { event, cost, all })), days };
  }
  /** 每场从头到尾：收了多少、花了多少。费用按全额算，不管摊到了哪天 */
  async function shows() {
    const got = await facts('2000-01-01', today()), cost = costs(), all = spends(), list = db.all("SELECT id, name, starts_on AS startsOn, ends_on AS endsOn, status FROM events ORDER BY starts_on DESC, id DESC"), due = new Map(db.all("SELECT event_id AS e, COUNT(*) n, SUM(total_amount) amount FROM orders WHERE status='pending' GROUP BY event_id").map((r) => [r.e, r]));
    const total = (event) => { const ev = [], items = []; let plusMore = 0, minusMore = 0; for (const x of got.values()) { for (const m of x.more || []) if (m.event === event) { if (m.amount > 0) plusMore += m.amount; else minusMore -= m.amount; } if (x.sold.ev[event]) ev.push(x.sold.ev[event]); items.push(...x.sold.items.filter((i) => i.event === event)); } const goods = goodsOf(items, cost), s = all.filter((y) => y.event === event), spent = sum(s.filter((y) => !y.income), 'amount') + minusMore, other = sum(s.filter((y) => y.income), 'amount') + plusMore, money = sum(ev, 'got'), c = sum(goods, 'cost'); return { sold: sum(ev, 'n'), got: money, other, cost: c, spent, net: money + other - c - spent, blank: goods.filter((g) => g.unit === null).length, best: goods.slice(0, 3).map(({ name, spec, qty }) => ({ name, spec, qty })) }; };
    const out = list.map(({ status, ...e }) => ({ ...e, ...total(e.id), left: due.get(e.id)?.n || 0, due: due.get(e.id)?.amount || 0 })).filter((e) => e.sold || e.spent || e.other || e.left), shared = all.filter((s) => !s.event), no = total(0);
    return { shows: out, shared: { spent: sum(shared.filter((s) => !s.income), 'amount'), other: sum(shared.filter((s) => s.income), 'amount') }, net: sum(out, 'net') + no.net };
  }
  /** Excel：每天一行的总账、卖了什么、下单了什么、费用 */
  async function book(from, to) {
    const got = await facts(from, to), cost = costs(), all = spends(), name = nameOf(), y = (n) => n / 100, rows = [], sold = [], made = [], out = [];
    for (let d = from; d <= to; d = plus(d, 1)) {
      const x = got.get(d) || NONE, r = reckon(d, x, { cost, all }); if (!(r.made || r.off || r.sold || r.spent || r.other)) continue;
      rows.push([d, r.made, r.off, r.sold, y(r.got), y(r.other), y(r.unit), y(r.ship), y(r.cost - r.unit - r.ship), y(r.spent), y(r.net), r.blank || '']);
      for (const g of r.goods) sold.push([d, g.name, g.spec, g.qty, y(g.amount), g.unit === null ? '没填' : y(g.unit), y(g.ship), y(g.extra), y(g.cost), y(g.gross)]); for (const g of goodsOf(x.made.items, cost)) made.push([d, g.name, g.spec, g.qty, g.orders, y(g.amount)]); for (const s of [...r.out, ...r.more]) out.push([d, s.name, s.income ? '收入' : '支出', y(s.amount), s.event ? name(s.event) : '不分场', y(s.full), `${s.from} 到 ${s.to}`, s.note]);
    }
    return xlsx([{ name: '每天盈亏', widths: [13, 10, 8, 10, 12, 12, 12, 10, 12, 12, 12, 16], rows: [['日期', '新下单', '取消', '取走', '收到(元)', '其他收入', '制作成本', '邮费', '附加费用', '当天费用', '净赚(元)', '几款没填成本'], ...rows] },
      { name: '卖出去的', widths: [13, 30, 24, 8, 12, 12, 10, 12, 12, 12], rows: [['日期', '商品', '规格', '件数', '原价合计(元)', '每件成本', '每件邮费', '每件附加', '成本合计', '毛利(没扣整单优惠)'], ...sold] },
      { name: '下单的', widths: [13, 30, 24, 8, 8, 12], rows: [['日期', '商品', '规格', '件数', '单数', '金额(元)'], ...made] },
      { name: '费用', widths: [13, 20, 8, 14, 24, 14, 26, 30], rows: [['日期', '名目', '类型', '摊到这天(元)', '展会', '总额(元)', '算在哪几天', '备注'], ...out] }]);
  }
  /** Word：一天的详细报告，页面上有的都在里面 */
  async function paper(day, event = 0) {
    const r = await report(day, event), y = (n) => (n < 0 ? '−' : '') + '¥' + (Math.abs(n) / 100).toFixed(2).replace(/\.00$/, ''), minus = (n) => (n ? '−' + y(n) : y(0)), full = (d) => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8))} 日`, spec = (g) => g.name + (g.spec && g.spec !== '默认' ? ' ' + g.spec : ''), PAYS = { wechat: '微信', alipay: '支付宝', cash: '现金', other: '其他', '': '没记' }, about = (s) => [s.where, s.days > 1 && `总共 ${y(s.full)}，摊 ${s.days} 天`, s.note].filter(Boolean).join('，');
    const b = [{ title: `${day.slice(0, 4)} 年 ${full(day)}日报` }, { p: [event ? nameOf()(event) : r.shows.map((s) => s.name).join('、') || '全部展会', day === today() && '这天还没过完，是到现在为止的'].filter(Boolean).join('　') }, { big: `${r.net < 0 ? '亏了' : '赚了'} ${y(Math.abs(r.net))}`, color: r.net < 0 ? 'C2183A' : '147A4D' }];
    if (r.blank) b.push({ p: `有 ${r.blank} 款卖出去的没填成本，按 0 算的，实际赚的比这个少` });
    b.push({ h: '怎么算出来的' }, { widths: [4, 3, 7], last: true, rows: [['项目', '金额', '说明'], ['收到的钱', y(r.got), `取走 ${r.sold} 单${r.booth ? `，其中现场开单 ${r.booth} 单` : ''}${r.cut > 0 ? `，优惠、抹零少收 ${y(r.cut)}` : ''}`], ...r.more.map((s) => [s.name, y(s.amount), about(s)]), ['商品成本', minus(r.unit), '只算卖出去的'], ...(r.ship ? [['邮费', minus(r.ship), '按件算']] : []), ...r.extras.filter(([, v]) => v).map(([k, v]) => [k, minus(v), '按件算']), ...r.out.map((s) => [s.name, minus(s.amount), about(s)]), [r.net < 0 ? '净亏' : '净赚', y(r.net), '']] });
    if (r.shared) b.push({ p: `只看这一场，没算不分场的费用 ${y(r.shared)}` });
    b.push({ h: '订单' }, { widths: [1, 1, 1, 1, 1], rows: [['', '新下单', '下单金额', '取走', '取消'], ['这天', r.made, y(r.madeAmount), r.sold, r.off], ['前一天', r.prev.made, y(r.prev.madeAmount), r.prev.sold, r.prev.off]] }); const pays = Object.entries(r.pay || {}).filter(([, v]) => v), more = [pays.length && '收款：' + pays.map(([k, v]) => `${PAYS[k] || k} ${y(v)}`).join('，'), r.peak && `下单最多的时候是 ${r.peak.hour} 点，${r.peak.n} 单`].filter(Boolean); for (const p of more) b.push({ p });
    if (r.top.length) b.push({ h: '下单最多' }, { widths: [8, 2, 2, 3], rows: [['商品', '件数', '单数', '金额'], ...r.top.slice(0, 200).map((x, i) => [`${i + 1}. ${spec(x)}`, x.qty, x.orders, y(x.amount)])] });
    if (r.goods.length) b.push({ h: '每款赚多少' }, { widths: [7, 2, 3, 3, 3, 3], rows: [['商品', '卖出', '收入', '每件成本', '成本合计', '赚'], ...r.goods.slice(0, 300).map((g) => [spec(g), g.qty, y(g.amount), g.unit === null ? '没填' : y(g.unit + g.ship + g.extra), y(g.cost), g.unit === null ? '–' : y(g.gross)])] }, { p: '赚 = 卖价减成本，还没扣整单优惠和费用' });
    if (r.shows.length) b.push({ h: '各场' }, { widths: [6, 2, 3, 3, 3, 3], rows: [['展会', '取走', '收到', '商品成本', '费用', '净赚'], ...r.shows.map((s) => [s.name, s.sold, y(s.got + s.other), y(s.cost), y(s.spent), y(s.net)])] });
    if (r.days.length) { const all = (f) => r.days.reduce((n, d) => n + f(d), 0); b.push({ h: '近一个月' }, { widths: [4, 2, 3, 3, 3], last: true, rows: [['日期', '下单', '收到', '成本和费用', '净赚'], ...r.days.map((d) => [full(d.day), d.made, y(d.got + d.other), y(d.cost + d.spent), y(d.net)]), ['合计', all((d) => d.made), y(all((d) => d.got + d.other)), y(all((d) => d.cost + d.spent)), y(all((d) => d.net))]] }); }
    return docx(b);
  }
  return { costs, paper, costView, saveCosts, spends, saveSpend, dropSpend, close, report, shows, book };
}
