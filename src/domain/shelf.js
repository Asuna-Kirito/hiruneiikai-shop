/* 商品怎么摆给顾客看：每一场（和网购）各排各的；NEW、HOT 怎么标；剩几件开始告诉顾客。
   都放在 config 表的一行里，不改表结构：升级、退回旧版都不用动数据 */
import { randomBytes } from 'node:crypto';
import { bad } from '../lib/http.js';
import { int, isId, text } from '../lib/validate.js';

const DAY = 864e5, cst = (t) => Math.floor((t + 288e5) / DAY); // 北京时间的第几天
export const DEFAULT_SHELF = { newDays: 14, newFirst: true, hotOn: true, hotDays: 30, hotMin: 5, hotMax: 3, hotFirst: true, low: 10, lines: {}, stars: {}, marks: {}, since: {}, labels: [{ id: 'l-limit', text: '场贩限定', color: 'violet' }, { id: 'l-bonus', text: '特典', color: 'gold' }] };
export const COLORS = ['pink', 'gold', 'blue', 'violet', 'ink'];
const MARKS = ['new', 'hot', 'none'];
const isPlace = (v) => v === 'web' || (/^\d{1,15}$/.test(v) && isId(Number(v)));

export function createShelf(db) {
  let hot = new Map(), hotAt = 0; // 十分钟算一次，不必每单都算
  const read = () => { const r = db.get("SELECT data FROM config WHERE k='shelf'"); return { ...structuredClone(DEFAULT_SHELF), ...(r && JSON.parse(r.data)) }; };
  const write = (s) => { db.run('INSERT INTO config(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data', 'shelf', JSON.stringify(s)); hotAt = 0; };

  /** 有多少笔单买了它：数的是单数，一个人一次买二十件只算一次；不分哪一场；无料的不算 */
  function sold(s) {
    if (Date.now() - hotAt < 6e5) return hot;
    hot = new Map(db.all(`SELECT i.product_id AS id, COUNT(DISTINCT o.id) AS n FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id AND p.status='on'
      WHERE o.created_at>=? AND o.status<>'cancelled' AND i.price>0 GROUP BY i.product_id ORDER BY n DESC, SUM(i.qty) DESC, i.product_id`, Date.now() - s.hotDays * DAY).map((r) => [Number(r.id), Number(r.n)]));
    hotAt = Date.now(); return hot;
  }
  /** 每件商品该标什么。自己指定过的照指定的 */
  function tags(products) {
    const s = read(), n = sold(s), top = new Set(s.hotOn ? [...n].filter(([, k]) => k >= s.hotMin).slice(0, s.hotMax).map(([id]) => id) : []), today = cst(Date.now());
    return new Map(products.map((p) => { const m = s.marks[p.id]; const own = s.labels.find((l) => l.id === m); return [p.id, { ...(own && { label: { text: own.text, color: own.color } }), hot: m ? m === 'hot' : top.has(p.id), fresh: m ? m === 'new' : s.newDays > 0 && today - cst(s.since[p.id] || p.createdAt) < s.newDays, orders: n.get(p.id) || 0 }]; }));
  }
  return {
    get: read, tags,
    /** 随商品一起发给顾客的：只有还开着的场次、还在卖的商品 */
    open(products, events) {
      const { low, newFirst, hotFirst, lines, stars } = read(), on = new Set(products.map((p) => p.id)), at = new Set(['web', ...events.map((e) => String(e.id))]);
      const here = (o) => Object.entries(o).filter(([k]) => at.has(k)).map(([k, l]) => [k, l.filter((id) => on.has(id))]), top = here(stars).filter(([, l]) => l.length);
      return { low, newFirst, hotFirst, lines: Object.fromEntries(here(lines)), ...(top.length && { stars: Object.fromEntries(top) }) };
    },
    save(b) {
      const o = read(), flag = (k) => { const v = b[k] ?? o[k]; if (typeof v !== 'boolean') throw bad('开关不正确'); return v; };
      write({ ...o, newDays: int(b.newDays ?? o.newDays, 'NEW 标几天', 0, 90), newFirst: flag('newFirst'), hotOn: flag('hotOn'), hotDays: int(b.hotDays ?? o.hotDays, 'HOT 看最近几天', 1, 365), hotMin: int(b.hotMin ?? o.hotMin, '几单才算 HOT', 1, 9999), hotMax: int(b.hotMax ?? o.hotMax, 'HOT 最多几件', 1, 50), hotFirst: flag('hotFirst'), low: int(b.low ?? o.low, '剩几件时提醒', 0, 999) });
      return read();
    },
    /** 某一场自己的顺序；ids 给 null 是回到自动 */
    line(place, ids) {
      if (!isPlace(String(place))) throw bad('不知道是哪一场');
      const s = read();
      if (ids === null) delete s.lines[place];
      else { if (!Array.isArray(ids) || ids.length > 5000 || !ids.every(isId)) throw bad('排序数据不正确'); s.lines[place] = [...new Set(ids)]; if (s.stars[place]) { const at = new Map(ids.map((id, i) => [id, i])); s.stars[place].sort((a, b) => (at.get(a) ?? 1e9) - (at.get(b) ?? 1e9)); } } // 主推的几件之间，也照拖的顺序
      write(s); return read();
    },
    /** 主推：几件都行，永远排最前 */
    star(place, id, on) {
      if (!isPlace(String(place)) || !isId(id) || typeof on !== 'boolean') throw bad('主推不正确'); const s = read(), l = (s.stars[place] || []).filter((x) => x !== id);
      if (on) { l.push(id); } if (l.length) s.stars[place] = l; else delete s.stars[place]; write(s); return read();
    },
    /** 这一场的主推，印在摊位海报上 */
    starsOf: (place) => read().stars[place] || [],
    mark(id, m) { if (!isId(id)) throw bad('商品不正确'); const s = read(); if (m && !MARKS.includes(m) && !s.labels.some((l) => l.id === m)) throw bad('标签不正确'); if (m) s.marks[id] = m; else delete s.marks[id]; write(s); return read(); },
    /** 自己的标签：加一个、改一个；删掉的，用着它的商品回到自动 */
    label(b) {
      const s = read(), i = s.labels.findIndex((l) => l.id === b.id); if (b.id && i < 0) throw bad('这个标签已经被删掉了'); if (!b.id && s.labels.length >= 20) throw bad('最多 20 个标签');
      const l = { id: b.id || 'l-' + randomBytes(4).toString('hex'), text: text(b.text, '标签上的字', 8, { required: true }), color: COLORS.includes(b.color) ? b.color : 'pink' }; if (s.labels.some((x) => x.id !== l.id && x.text === l.text)) throw bad('已经有这个标签了');
      if (i < 0) s.labels.push(l); else s.labels[i] = l; write(s); return l;
    },
    dropLabel(id) { const s = read(), l = s.labels.find((x) => x.id === id); if (!l) throw bad('这个标签已经被删掉了'); s.labels = s.labels.filter((x) => x !== l); for (const [k, v] of Object.entries(s.marks)) if (v === id) delete s.marks[k]; write(s); return l; },
    strings: () => read().labels.map((l) => l.text),
    /** 第一次上架：NEW 从这时候算，不从建草稿那天算 */
    listed(id, now = Date.now()) { const s = read(); s.since = Object.fromEntries(Object.entries(s.since).filter(([, t]) => now - t < 100 * DAY)); s.since[id] = now; write(s); },
    copy(from, to) { const s = read(); if (!s.lines[from] && !s.stars[from]) return; for (const k of ['lines', 'stars']) if (s[k][from]) s[k][to] = s[k][from]; write(s); },
    forget(place) { const s = read(); if (!s.lines[place] && !s.stars[place]) return; delete s.lines[place]; delete s.stars[place]; write(s); },
  };
}
