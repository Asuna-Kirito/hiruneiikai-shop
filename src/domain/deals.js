/* 打折、一起买优惠、优惠码：哪几件便宜多少、到几点为止；整单、满几件、满多少钱、几样一起买便宜多少。
   优惠码单独放在 codes 里，不会跟着商品发给顾客；谁用过、用了几次记在 coupon_uses 表，一笔订单最多一行，取消就删掉。
   和展示设置一样放在 config 表的一行里，不改表结构。只管现场取货的价，淘宝这些店铺里的价格网站管不了 */
import { randomBytes, randomInt } from 'node:crypto';
import { alive, bestDeal, salePrice, tidyCode } from '../../public/js/lib/deals.js';
import { bad } from '../lib/http.js';
import { int, isId, text, today } from '../lib/validate.js';

export function createDeals(db) {
  let kept = null; // 每次算价都要看，存在内存里；改了就重取
  const read = () => { if (!kept) { const r = db.get("SELECT data FROM config WHERE k='deals'"); kept = { sale: {}, list: [], codes: [], ...(r && JSON.parse(r.data)) }; } return structuredClone(kept); };
  const write = (s) => { kept = null; db.run('INSERT INTO config(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data', 'deals', JSON.stringify(s)); };
  const until = (v) => { const t = int(v ?? 0, '截止时间', 0, Number.MAX_SAFE_INTEGER); if (t && t <= Date.now()) throw bad('截止时间已经过了，选晚一点的'); if (t > Date.now() + 730 * 864e5) throw bad('截止时间最远两年'); return t; };
  /** 几点开始、几点结束。已经开始了的，开始时间留着没关系 */
  const span = (b) => { const t = until(b.until), f = int(b.from ?? 0, '开始时间', 0, Number.MAX_SAFE_INTEGER); if (f > Date.now() + 730 * 864e5) throw bad('开始时间最远两年'); if (t && f >= t) throw bad('开始时间要早于结束时间'); return { until: t, ...(f && { from: f }) }; };
  const gone = (x) => !!x.until && x.until <= Date.now();
  const pidsOf = (v, most) => { if (!Array.isArray(v) || v.length > most || !v.every((id) => Number.isInteger(id) && isId(Math.abs(id)))) throw bad('选一下商品'); const l = [...new Set(v)]; return l.filter((id) => id > 0 || !l.includes(db.get('SELECT product_id AS p FROM skus WHERE id=?', -id)?.p)); }; // 负数是其中一个规格；整件都选了，就不用再记里面的规格
  /** 这一款正在打的折：单独给它设过就用它的，没有再看整件商品的 */
  const saleOf = (id, sku = 0, now = Date.now()) => { if (!kept) read(); const { sale } = kept; return [sale[-sku], sale[id]].find((x) => x && alive(x, now)) || null; };
  /** 一条优惠的内容，自动的和优惠码通用 */
  function rule(b) {
    if (!['all', 'count', 'amount', 'set'].includes(b.kind)) throw bad('优惠方式不正确'); if (!['off', 'minus'].includes(b.by)) throw bad('便宜的方式不正确'); if (typeof b.on !== 'boolean') throw bad('开关不正确');
    const pids = pidsOf(b.pids ?? [], b.kind === 'set' ? 6 : 1000); if (b.kind === 'set' && pids.length < 2) throw bad('一起买至少选两样商品');
    const d = { on: b.on, name: text(b.name, '名字', 20), kind: b.kind, by: b.by, pids, event: b.event ? int(b.event, '展会', 1, Number.MAX_SAFE_INTEGER) : 0, ...span(b),
      need: b.kind === 'count' ? int(b.need, '满几件', 1, 99) : b.kind === 'amount' ? int(b.need, '满多少钱', 1, 1e8) : 0, value: b.by === 'off' ? int(b.value, '便宜百分之几', 1, 95) : int(b.value, '减多少钱', 1, 1e8) };
    if (d.kind === 'amount' && d.by === 'minus' && d.value > d.need) throw bad('减的钱不能比要满的还多');
    for (const k of ['skip', 'quiet', 'stack']) if (b[k] !== undefined && typeof b[k] !== 'boolean') throw bad('开关不正确'); d.skip = b.skip === true; return d; // skip：单件打过折的不再减
  }
  const newId = () => randomBytes(4).toString('hex');
  /** 这场结束了、删掉了：只给这场用的优惠跟着停。展会改了日期、又开了，优惠也跟着回来 */
  const over = (id) => { if (!id) return false; const e = db.get('SELECT status, ends_on FROM events WHERE id=?', id); return !e || e.status === 'deleted' || (!!e.ends_on && e.ends_on < today()); };
  /** 正在生效的自动优惠 */
  const live = () => read().list.filter((d) => d.on && alive(d) && !over(d.event));
  /** 给后台看的：每个码用了几次、一共便宜了多少 */
  const view = () => { const s = read(), n = new Map(db.all('SELECT coupon, COUNT(*) AS n, SUM(cut) AS cut FROM coupon_uses GROUP BY coupon').map((r) => [r.coupon, r])); s.codes = s.codes.map((c) => ({ ...c, used: n.get(c.id)?.n || 0, saved: Number(n.get(c.id)?.cut || 0) })); for (const d of [...s.list, ...s.codes]) { if (gone(d) || over(d.event)) d.over = true; else if (d.from > Date.now()) d.soon = true; } return s; };
  /** 能告诉顾客的部分 */
  const shown = ({ id, kind, by, need, value, pids, event, until: t, from, stack, skip }) => ({ id, kind, by, need, value, pids, event, until: t, ...(from && { from }), ...(stack && { stack }), ...(skip && { skip }) });
  const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 去掉 0 O 1 I，念起来、抄起来不会错
  return {
    get: view, saleOf, shown,
    /** 这件商品现在卖多少 */
    price: (id, base, sku) => { const x = saleOf(id, sku); return x ? salePrice(base, x.off) : base; },
    /** 这几行一共便宜多少 */
    best: (rows, eventId, coupon = null, alone = false) => bestDeal(rows.map((r) => ({ ...r, sale: !!saleOf(r.productId, r.skuId) })), alone ? [] : read().list.filter((d) => d.on), eventId, Date.now(), coupon),
    /** 这个码现在能不能用。能用给 deal，不能用给 why：none 没有、late 过期、event 别的场次、full 用完、used 这个人用过了 */
    check(v, { eventId = 0, visitor = '' } = {}) {
      const code = tidyCode(v), c = code && read().codes.find((x) => x.code === code); if (!code) return { code: '', deal: null, why: '' };
      if (!c || !c.on) return { code, deal: null, why: 'none' }; if (gone(c) || over(c.event)) return { code, deal: null, why: 'late' }; if (!alive(c)) return { code, deal: null, why: 'early' }; if (c.event && eventId && c.event !== eventId) return { code, deal: null, why: 'event' };
      if (c.limit && db.get('SELECT COUNT(*) AS n FROM coupon_uses WHERE coupon=?', c.id).n >= c.limit) return { code, deal: null, why: 'full' };
      if (c.each && visitor && db.get('SELECT COUNT(*) AS n FROM coupon_uses WHERE coupon=? AND visitor=?', c.id, visitor).n >= c.each) return { code, deal: null, why: 'used' };
      return { code, deal: c, why: '' };
    },
    /** 订单已经用着的那个码：过期、用完、关掉都照样算它的。码被删了就只剩当时的金额 */
    held(orderId) { const u = db.get('SELECT coupon, code, visitor, cut AS worth FROM coupon_uses WHERE order_id=?', orderId); if (!u) return null; const c = read().codes.find((x) => x.id === u.coupon); return { ...u, deal: c ? { ...c, until: 0, from: 0 } : null }; },
    /** 记下这笔订单用了哪个码；u 为空就是不用了，名额让出来 */
    use(orderId, u, cut = 0) { db.run('DELETE FROM coupon_uses WHERE order_id=?', orderId); if (u) db.run('INSERT INTO coupon_uses(order_id,coupon,code,visitor,cut,at) VALUES(?,?,?,?,?,?)', orderId, u.coupon, u.code, u.visitor || '', cut, Date.now()); },
    /** 这一场现在能用的码，印摊位二维码时选 */
    forEvent: (id) => read().codes.filter((c) => c.on && !gone(c) && !over(c.event) && (!c.event || c.event === id)).map((c) => ({ code: c.code, deal: shown(c) })),
    byCode: (v) => read().codes.find((x) => x.code === tidyCode(v)) || null,
    /** 新建、改一个码。code 留空就生成八位 */
    saveCode(b) {
      const s = read(), i = b.id ? s.codes.findIndex((c) => c.id === b.id) : -1; if (b.id && i < 0) throw bad('这个优惠码已经被删掉了'); if (!b.id && s.codes.length >= 200) throw bad('最多 200 个码，先删掉不用的');
      if (b.code !== undefined && typeof b.code !== 'string') throw bad('优惠码不正确'); let code = tidyCode(b.code); const taken = (x) => s.codes.some((c, n) => n !== i && c.code === x);
      if (!code) do code = Array.from({ length: 8 }, () => LETTERS[randomInt(32)]).join(''); while (taken(code));
      if (!/^[\p{L}\p{N}_-]{2,20}$/u.test(code)) throw bad('优惠码用 2 到 20 个字母、数字或汉字'); if (taken(code)) throw bad(`已经有「${code}」这个码了，换一个`);
      const c = { id: b.id || newId(), code, ...rule(b), limit: int(b.limit ?? 0, '一共能用几次', 0, 1e6), each: int(b.each ?? 0, '每人能用几次', 0, 99) };
      if (i < 0) s.codes.push(c); else s.codes[i] = c; write(s); return { deals: view(), code: c };
    },
    dropCode(id) { const s = read(), c = s.codes.find((x) => x.id === id); if (!c) throw bad('这个优惠码已经被删掉了'); s.codes = s.codes.filter((x) => x !== c); write(s); return c; },
    /** 发给顾客的：只有开着、没过期、这场没结束的。设了“结算时才看到”的（quiet）不在里面 */
    open: () => live().filter((d) => !d.quiet).map(({ on, quiet, ...d }) => d),
    /** 这一场结算时才说的那几条 */
    quiet: (event) => live().filter((d) => d.quiet && (!d.event || d.event === event)).map(shown),
    /** 现场开单用：全部 */
    till: (event) => live().filter((d) => !d.event || d.event === event).map(({ on, ...d }) => d),
    strings: () => { const s = read(); return [...Object.values(s.sale).map((x) => x.text), ...s.list.filter((d) => !d.quiet).map((d) => d.name)].filter(Boolean); },
    /** 给这几样打折；off 为 0 是取消。drop：顺便取消的。整件重新设了，里面单独设过的跟着换成新的 */
    setSale(b) {
      const ids = pidsOf(b.ids, 1000), off = int(b.off, '便宜百分之几', 0, 95); if (!ids.length) throw bad('先选商品'); const s = read(), end = off ? span(b) : {}, said = text(b.text, '斜条上的字', 12);
      for (const id of b.drop === undefined ? [] : pidsOf(b.drop, 1000)) delete s.sale[id];
      if (off) for (const id of ids) if (id > 0) for (const k of db.all('SELECT id FROM skus WHERE product_id=?', id)) delete s.sale[-k.id];
      for (const id of ids) if (off) s.sale[id] = { off, ...end, text: said }; else delete s.sale[id];
      write(s); return view();
    },
    save(b) {
      const s = read(), i = b.id ? s.list.findIndex((d) => d.id === b.id) : -1; if (b.id && i < 0) throw bad('这条优惠已经被删掉了'); if (!b.id && s.list.length >= 30) throw bad('最多 30 条，先删掉不用的');
      const d = { id: b.id || newId(), ...rule(b), stack: b.stack === true, quiet: b.quiet === true }, same = (x) => JSON.stringify([x.kind, x.by, x.need, x.value, x.event, x.from || 0, x.until, [...x.pids].sort()]);
      if (d.on && s.list.some((x, n) => n !== i && x.on && !gone(x) && same(x) === same(d))) throw bad('已经有一条一样的优惠了，改那一条就行'); // stack：能和优惠码一起用
      if (i < 0) s.list.push(d); else s.list[i] = d; write(s); return view();
    },
    drop(id) { const s = read(), d = s.list.find((x) => x.id === id); if (!d) throw bad('这条优惠已经被删掉了'); s.list = s.list.filter((x) => x !== d); write(s); return d; },
    /** 最近一个开始或到期的时间，没有返回 0。到了要让顾客页面换回原价 */
    nextEnd() { const s = read(), now = Date.now(), l = [...Object.values(s.sale), ...s.list.filter((d) => d.on)].flatMap((x) => [x.from, x.until]).filter((t) => t > now); return l.length ? Math.min(...l) : 0; },
  };
}
