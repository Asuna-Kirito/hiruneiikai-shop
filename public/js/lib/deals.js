/* 打折和一起买优惠怎么算。顾客页面、开单页、服务器用的是同一份，算出来一定一样；最后收多少以服务器为准。金额都是整数“分” */

/** 单件打折后的价：off 是便宜百分之几，四舍五入到角，最低一角；本来就是无料的还是无料 */
export const salePrice = (price, off) => (off > 0 && price > 0 ? Math.max(10, Math.round(price * (100 - off) / 1000) * 10) : price);
/** 优惠码统一成一种写法：全角变半角、去空格、变大写。粘进来的是二维码里的网址，就取里面的码 */
export function tidyCode(v) {
  let s = String(v ?? '').trim(); const m = /[?&]code=([^&#\s]+)/.exec(s); if (m) try { s = decodeURIComponent(m[1]); } catch { s = m[1]; }
  return s.normalize('NFKC').replace(/\s+/g, '').toUpperCase().slice(0, 40);
}
/** 正在生效：开始了、还没到期。from、until 是毫秒，0 是没写 */
export const alive = (x, now = Date.now()) => (x.from || 0) <= now && (!x.until || x.until > now);

/** 这一场现在生效的 */
export const liveAt = (l, event) => (l || []).filter((d) => (!d.event || d.event === event) && alive(d));
/** 优惠指定的商品 pids：正数是整件商品，负数是其中一个规格（-规格编号）。老版本不认识负数，只会当作没有，不会算成全部商品 */
export const hits = (d, pid, sku) => d.pids.includes(pid) || d.pids.includes(-sku);
/** 一条优惠在这几行商品上能便宜多少，够不够格。最多减到这几样的钱减完，不会吃掉别的商品的钱。
    rows：[{ productId, skuId, price, qty, sale }]，sale 是这件本来就在单件打折；优惠设了 skip 的，打过折的不再算 */
function work(d, rows) { const r = count(d, rows); return { ...r, cut: Math.min(r.cut, r.most) }; }
function count(d, rows) {
  const l = rows.filter((r) => r.price > 0 && r.qty > 0 && !(d.skip && r.sale) && (!d.pids.length || hits(d, r.productId, r.skuId))), n = l.reduce((a, r) => a + r.qty, 0), sum = l.reduce((a, r) => a + r.price * r.qty, 0), pct = (x) => Math.round(x * d.value / 1000) * 10;
  if (d.kind === 'all') return { most: sum, cut: d.by === 'off' ? pct(sum) : sum > 0 ? d.value : 0 };
  if (d.kind === 'amount') return sum >= d.need ? { most: sum, cut: d.by === 'off' ? pct(sum) : d.value } : { most: 0, cut: 0, near: sum > 0 ? { money: d.need - sum } : null };
  if (d.kind === 'count') return n >= d.need ? { most: sum, cut: d.by === 'off' ? pct(sum) : d.value * Math.floor(n / d.need) } : { most: 0, cut: 0, near: n > 0 ? { n: d.need - n } : null };
  // set：这几件商品每样至少一件才算一套，买几套便宜几份
  const each = d.pids.map((id) => { const m = l.filter((r) => (id > 0 ? r.productId === id : r.skuId === -id)); return { id, n: m.reduce((a, r) => a + r.qty, 0), low: Math.min(...m.map((r) => r.price)) }; }), sets = each.length ? Math.min(...each.map((x) => x.n)) : 0;
  if (sets > 0) return { most: sum, cut: d.by === 'off' ? pct(each.reduce((a, x) => a + x.low, 0)) * sets : d.value * sets };
  const lack = each.filter((x) => !x.n); return { most: 0, cut: 0, near: lack.length < each.length ? { ids: lack.map((x) => x.id) } : null };
}
/** 自动优惠几条都够格时只用最划算的一条。带了优惠码（coupon）时，再看三种付法哪种最便宜：只用自动的、只用码、
    两个一起用（那条自动优惠要设了 stack）。一起用是先减自动的，码打折按剩下的钱算；够不够格都看优惠前的钱和件数。一样便宜时不动用码。
    返回 { cut 一共便宜多少, auto 其中自动优惠的, coded 其中优惠码的, deal 用的哪条自动优惠, near 差一点就够的那条, short 码还差多少 } */
export function bestDeal(rows, deals, eventId, now = Date.now(), coupon = null) {
  const total = rows.reduce((a, r) => a + r.price * r.qty, 0), here = (d) => (!d.event || d.event === eventId) && alive(d, now), own = coupon && here(coupon) ? work(coupon, rows) : null, code = own ? Math.min(own.cut, total) : 0;
  let best = { cut: 0, auto: 0, coded: 0, deal: null }, near = null; const beat = (x) => { if (x.cut > best.cut) best = x; };
  const able = (deals || []).filter(here).map((d) => { const r = work(d, rows), cut = Math.min(r.cut, total); if (!cut && r.near && !near) near = { deal: d, ...r.near }; return { d, cut }; }).filter((x) => x.cut > 0);
  for (const { d, cut } of able) beat({ cut, auto: cut, coded: 0, deal: d });
  if (code) {
    beat({ cut: code, auto: 0, coded: code, deal: null });
    for (const { d, cut } of able) if (d.stack) { const more = Math.min(total - cut, coupon.by === 'off' ? Math.round(code * (total - cut) / total / 10) * 10 : code); beat({ cut: cut + more, auto: cut, coded: more, deal: d }); }
  }
  return { ...best, near: best.deal || best.coded ? null : near, short: own && !code ? own.near || null : null };
}
