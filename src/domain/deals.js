/* 打折和一起买优惠：哪几件便宜多少、到几点为止；满几件、满多少钱、几样一起买便宜多少。
   和展示设置一样放在 config 表的一行里，不改表结构。只管现场取货的价，淘宝这些店铺里的价格网站管不了 */
import { randomBytes } from 'node:crypto';
import { alive, bestDeal, salePrice } from '../../public/js/lib/deals.js';
import { bad } from '../lib/http.js';
import { int, isId, text } from '../lib/validate.js';

export function createDeals(db) {
  let kept = null; // 每次算价都要看，存在内存里；改了就重取
  const read = () => { if (!kept) { const r = db.get("SELECT data FROM config WHERE k='deals'"); kept = { sale: {}, list: [], ...(r && JSON.parse(r.data)) }; } return structuredClone(kept); };
  const write = (s) => { kept = null; db.run('INSERT INTO config(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data', 'deals', JSON.stringify(s)); };
  const until = (v) => { const t = int(v ?? 0, '截止时间', 0, Number.MAX_SAFE_INTEGER); if (t && t <= Date.now()) throw bad('截止时间已经过了，选晚一点的'); if (t > Date.now() + 730 * 864e5) throw bad('截止时间最远两年'); return t; };
  const pidsOf = (v, most) => { if (!Array.isArray(v) || v.length > most || !v.every(isId)) throw bad('选一下商品'); return [...new Set(v)]; };
  const saleOf = (id, now = Date.now()) => { const x = (kept || read()).sale[id]; return x && alive(x, now) ? x : null; };
  return {
    get: read, saleOf,
    /** 这件商品现在卖多少 */
    price: (id, base) => { const x = saleOf(id); return x ? salePrice(base, x.off) : base; },
    /** 这几行一共便宜多少 */
    best: (rows, eventId) => bestDeal(rows, read().list.filter((d) => d.on), eventId),
    /** 发给顾客的：只有开着、没过期的 */
    open: () => read().list.filter((d) => d.on && alive(d)).map(({ on, ...d }) => d),
    strings: () => { const s = read(); return [...Object.values(s.sale).map((x) => x.text), ...s.list.map((d) => d.name)].filter(Boolean); },
    /** 给这几件打折；off 为 0 是取消 */
    setSale(b) {
      const ids = pidsOf(b.ids, 1000), off = int(b.off, '便宜百分之几', 0, 95); if (!ids.length) throw bad('先选商品'); const s = read(), end = off ? until(b.until) : 0, said = text(b.text, '斜条上的字', 12);
      for (const id of ids) if (off) s.sale[id] = { off, until: end, text: said }; else delete s.sale[id];
      write(s); return read();
    },
    save(b) {
      const s = read(), i = b.id ? s.list.findIndex((d) => d.id === b.id) : -1; if (b.id && i < 0) throw bad('这条优惠已经被删掉了'); if (!b.id && s.list.length >= 30) throw bad('最多 30 条，先删掉不用的');
      if (!['count', 'amount', 'set'].includes(b.kind)) throw bad('优惠方式不正确'); if (!['off', 'minus'].includes(b.by)) throw bad('便宜的方式不正确'); if (typeof b.on !== 'boolean') throw bad('开关不正确');
      const pids = pidsOf(b.pids ?? [], b.kind === 'set' ? 6 : 1000); if (b.kind === 'set' && pids.length < 2) throw bad('一起买至少选两样商品');
      const d = { id: b.id || randomBytes(4).toString('hex'), on: b.on, name: text(b.name, '名字', 20), kind: b.kind, by: b.by, pids, event: b.event ? int(b.event, '展会', 1, Number.MAX_SAFE_INTEGER) : 0, until: until(b.until),
        need: b.kind === 'count' ? int(b.need, '满几件', 1, 99) : b.kind === 'amount' ? int(b.need, '满多少钱', 1, 1e8) : 0, value: b.by === 'off' ? int(b.value, '便宜百分之几', 1, 95) : int(b.value, '减多少钱', 1, 1e8) };
      if (d.kind === 'amount' && d.by === 'minus' && d.value > d.need) throw bad('减的钱不能比要满的还多');
      if (i < 0) s.list.push(d); else s.list[i] = d; write(s); return read();
    },
    drop(id) { const s = read(), d = s.list.find((x) => x.id === id); if (!d) throw bad('这条优惠已经被删掉了'); s.list = s.list.filter((x) => x !== d); write(s); return d; },
    /** 最近一个到期的时间，没有返回 0。到了要让顾客页面换回原价 */
    nextEnd() { const s = read(), now = Date.now(), l = [...Object.values(s.sale), ...s.list.filter((d) => d.on)].map((x) => x.until).filter((t) => t > now); return l.length ? Math.min(...l) : 0; },
  };
}
