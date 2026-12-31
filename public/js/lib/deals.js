/* 打折和一起买优惠怎么算。顾客页面、开单页、服务器用的是同一份，算出来一定一样；最后收多少以服务器为准。金额都是整数“分” */

/** 单件打折后的价：off 是便宜百分之几，四舍五入到角，最低一角；本来就是无料的还是无料 */
export const salePrice = (price, off) => (off > 0 && price > 0 ? Math.max(10, Math.round(price * (100 - off) / 1000) * 10) : price);
export const alive = (x, now = Date.now()) => !x.until || x.until > now;

/** 一条优惠在这几行商品上能便宜多少，够不够格。rows：[{ productId, price, qty }] */
function work(d, rows) {
  const l = rows.filter((r) => r.price > 0 && r.qty > 0 && (!d.pids.length || d.pids.includes(r.productId))), n = l.reduce((a, r) => a + r.qty, 0), sum = l.reduce((a, r) => a + r.price * r.qty, 0), pct = (x) => Math.round(x * d.value / 1000) * 10;
  if (d.kind === 'amount') return sum >= d.need ? { cut: d.by === 'off' ? pct(sum) : d.value } : { cut: 0, near: sum > 0 ? { money: d.need - sum } : null };
  if (d.kind === 'count') return n >= d.need ? { cut: d.by === 'off' ? pct(sum) : d.value * Math.floor(n / d.need) } : { cut: 0, near: n > 0 ? { n: d.need - n } : null };
  // set：这几件商品每样至少一件才算一套，买几套便宜几份
  const each = d.pids.map((id) => { const m = l.filter((r) => r.productId === id); return { id, n: m.reduce((a, r) => a + r.qty, 0), low: Math.min(...m.map((r) => r.price)) }; }), sets = each.length ? Math.min(...each.map((x) => x.n)) : 0;
  if (sets > 0) return { cut: d.by === 'off' ? pct(each.reduce((a, x) => a + x.low, 0)) * sets : d.value * sets };
  const lack = each.filter((x) => !x.n); return { cut: 0, near: lack.length < each.length ? { ids: lack.map((x) => x.id) } : null };
}
/** 几条都够格时只用最划算的一条，不叠加。返回 { cut 便宜多少, deal 用的哪条, near 差一点就够的那条 } */
export function bestDeal(rows, deals, eventId, now = Date.now()) {
  const total = rows.reduce((a, r) => a + r.price * r.qty, 0); let best = { cut: 0, deal: null }, near = null;
  for (const d of deals || []) {
    if ((d.event && d.event !== eventId) || !alive(d, now)) continue;
    const r = work(d, rows), cut = Math.min(r.cut, total);
    if (cut > best.cut) best = { cut, deal: d }; else if (!cut && r.near && !near) near = { deal: d, ...r.near };
  }
  return { ...best, near: best.deal ? null : near };
}
