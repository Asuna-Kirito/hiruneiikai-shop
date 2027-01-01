/* 商品卡、库存、标记 */
import { cost, html, raw, yuan } from '/js/lib/dom.js';
import { pic } from '/js/lib/ui.js';
import { lang, t, tx } from '/js/lib/i18n.js';
import { bestDeal, hits, liveAt } from '/js/lib/deals.js';

/** 在某一场的库存：undefined 不卖，null 不限，数字为剩余 */
export const stockAt = (p, eventId, skuId) => p.at[eventId]?.[skuId];
export const soldAt = (p, eventId) => !!p.at[eventId];
export const soldOut = (p, eventId) => soldAt(p, eventId) && p.skus.every((s) => { const n = stockAt(p, eventId, s.id); return n === 0 || n === undefined; });
/** 快没了：这场全部规格加起来还剩几件，没到提醒线、有不限量的都返回 0。数字是真库存 */
export const fewLeft = (p, eventId, low = 10) => { if (!soldAt(p, eventId)) return 0; const l = p.skus.map((s) => stockAt(p, eventId, s.id)).filter((n) => n !== undefined), n = l.includes(null) ? 0 : l.reduce((a, b) => a + b, 0); return n <= low ? n : 0; };
/** 推荐顺序。place 是展会编号或 web：后台给这里单独排过就照排的来（还没排进去的新商品放最前）；没排过的，热卖、新品往前，其余按后台「商品」里的顺序 */
export function arrange(list, shelf, place) {
  const line = shelf?.lines?.[place], stars = shelf?.stars?.[place];
  if (stars?.length) { const { [place]: _, ...rest } = shelf.stars, top = stars.map((id) => list.find((p) => p.id === id)).filter(Boolean); return [...top, ...arrange(list.filter((p) => !top.includes(p)), { ...shelf, stars: rest }, place)]; } // 主推的永远在最前
  if (line) { const at = new Map(line.map((id, i) => [id, i])); return [...list].sort((a, b) => (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1)); }
  const up = (p) => (p.hot && shelf?.hotFirst !== false ? 2 : 0) + (p.fresh && shelf?.newFirst !== false ? 1 : 0); return [...list].sort((a, b) => up(b) - up(a));
}
/** 能看到的全部图：商品图在前，规格自己的图不在里面的接在后面 */
export const gallery = (p) => [...new Set([...p.images, ...p.skus.map((s) => s.image).filter(Boolean)])];
export const online = (p) => !!p.online;
export const PLATFORMS = { taobao: ['淘宝', '淘'], pdd: ['拼多多', '拼'], booth: ['BOOTH', 'B'], amazon: ['亚马逊', 'A'], other: ['其他', '↗'] };
export const linksOf = (p) => ['taobao', 'pdd', 'booth', 'amazon', 'other'].filter((k) => p.links[k]).map((k) => ({ kind: k, url: p.links[k], name: k === 'other' ? tx(p.links.otherName) : t(PLATFORMS[k][0]), mark: PLATFORMS[k][1] }));

const flag = (p, out) => out ? html`<span class="flag off">${t('售罄')}</span>` : p.label ? html`<span class="flag own" data-c="${p.label.color}">${tx(p.label.text)}</span>` : p.hot ? html`<span class="flag hot">HOT</span>`
  : p.skus.every((s) => s.price === 0) ? html`<span class="flag free">${t('无料')}</span>` : p.fresh ? html`<span class="flag">NEW</span>` : '';
/** 优惠里指定的一样东西：正数是整件商品，负数是其中一款（skus 里只留它，s 也是它）。找不到返回空 */
export const partOf = (list, id) => { const own = (s) => s.id === -id, p = list?.find((x) => x.id === id || x.skus.some(own)), s = p?.skus.find(own); return s ? { ...p, skus: [s], s } : p; };
export const partName = (list, id) => { const x = partOf(list, id); return x ? [x.name, x.s && specOf(x.name, x.s.specName)].filter(Boolean).map(tx).join(' ') : ''; };
/** 这场还卖不卖。left：还要有货 */
export const partHere = (list, id, event, left) => { const x = partOf(list, id); return !!x?.skus.some((s) => { const n = x.at[event]?.[s.id]; return n !== undefined && !(left && n === 0); }); };
/** 这件商品在这场贴什么折扣标。只有其中几款便宜的，上面一行写「部分规格」。单买就便宜的最先（打折、每件减），其次整单减、满减、满几件、搭配；要凑的，上面一行写着条件，不会看成单件就减 */
export function offTag(p, deals, event) {
  if (p.sale) return null; const on = (d) => p.skus.filter((s) => !d.pids.length || hits(d, p.id, s.id)), l = liveAt(deals, event).filter((d) => on(d).length), one = l.filter((d) => (d.kind === 'count' && d.need === 1) || (d.kind === 'all' && d.by === 'off'));
  const k = one.flatMap(on).filter((s) => s.price).sort((a, b) => a.price - b.price)[0], d = (k && bestDeal([{ productId: p.id, skuId: k.id, price: k.price, qty: 1 }], one, event).deal) || ['all', 'amount', 'count', 'set'].map((k) => l.find((x) => x.kind === k && !one.includes(x))).find(Boolean); if (!d || p.skus.every((s) => !s.price)) return null;
  return { text: one.includes(d) ? (on(d).length < p.skus.length ? t('部分规格') : d.name) : d.kind === 'all' ? t('整单') : d.kind === 'amount' ? t('满 {n}', { n: yuan(d.need) }) : d.kind === 'set' ? t('一起买') : t(d.by === 'off' ? '满 {n} 件' : '每 {n} 件', { n: d.need }), off: d.by === 'off' ? `${d.value}% OFF` : `−${yuan(d.value)}` };
}
/** 展会名字旁边的折扣标：整单打几折直接写，别的写一句，没有返回空 */
export function eventTag(deals, event) {
  const l = liveAt(deals, event), whole = l.filter((d) => d.kind === 'all' && d.by === 'off' && !d.pids.length).sort((a, b) => b.value - a.value)[0], plain = l.find((d) => ['all', 'amount'].includes(d.kind) && !d.pids.length);
  return whole ? `${whole.value}% OFF` : plain ? dealText(plain) : l.length ? t('有优惠') : '';
}
/** 图角上的红斜条 */
const ribbon = (x) => html`<span class="ribbon" aria-label="${x.off}"><i>${x.text ? tx(x.text) : 'ON SALE'}</i><b>${x.off}</b></span>`;
/** 现价，打折的后面跟着划掉的原价。web 是网购那边：店铺里卖多少网站管不了，只写原价 */
export const priceTag = (s, web = false) => (web ? cost(s.was ?? s.price) : html`${cost(s.price)}${s.was && html`<s>${yuan(s.was)}</s>`}`);
/** 一条优惠怎么说：满 3 件 9 折、每 3 件减 ¥5、满 ¥100 减 ¥10、一起买减 ¥5 */
export function dealText(d) {
  const zh = lang.startsWith('zh'), less = d.by === 'off' ? (zh ? t('{z} 折', { z: (100 - d.value) / 10 }) : `${d.value}% OFF`) : t('减 {m}', { m: yuan(d.value) });
  if (d.kind === 'count' && d.need === 1) return `${d.pids.length ? t('指定商品') : t('整单')} ${d.by === 'minus' ? t('每件') + ' ' : ''}${less}`;
  if (d.kind === 'all') return `${d.pids.length ? t('指定商品') : t('整单')} ${less}`;
  return `${d.kind === 'set' ? t('一起买') : d.kind === 'amount' ? t('满 {n}', { n: yuan(d.need) }) : d.by === 'off' ? t('满 {n} 件', { n: d.need }) : t('每 {n} 件', { n: d.need })} ${less}`;
}
export function tile(p, { out = false, left = 0, web = false, extra = '', first = false, star = false, tag = null, href = '/shop#/p/' + p.id } = {}) {
  const strip = !web && !out && (p.sale ? { text: p.sale.part ? t('部分规格') : p.sale.text, off: `${p.sale.off}% OFF` } : tag), sale = !!strip, prices = p.skus.map((s) => (web ? s.was ?? s.price : s.price)), min = Math.min(...prices), was = sale && p.sale && p.skus.find((s) => s.price === min)?.was, more = gallery(p).slice(1, 12);
  const few = left > 0 && !out && html`<span class="few">${t('只剩 {n} 件', { n: left })}</span>`; // 主推能和限定、HOT、NEW 一起标；有红斜条时都挪到图下面排成一行
  return html`<div class="tile ${out ? 'out' : ''} ${sale ? 'sale' : ''} ${star && !out ? 'star' : ''}" data-pid="${p.id}">${star && !out && html`<i class="aura" aria-hidden="true"></i>`}<a href="${href}" draggable="false"><span class="shot" ${more.length > 0 && raw(`data-more="${more.join(' ')}"`)}>${pic(p.images[0], tx(p.name), true, first)}${sale && ribbon(strip)}${star && !out ? html`<span class="flags"><span class="flag pick">${t('主推')}</span>${flag(p, out)}${sale && few}</span>${!sale && few}` : html`${flag(p, out)}${few}`}</span>
    <h3>${tx(p.name)}</h3><span class="num">${cost(min)}${min !== Math.max(...prices) && html`<small>${t('起')}</small>`}${was && html`<s>${yuan(was)}</s>`}</span></a>${extra}</div>`;
}
/** 把推送来的库存写进内存里的商品。键是“展会:规格”，返回动到了哪些商品 */
export function patchStock(products, diff) {
  const hit = [];
  for (const p of products || []) {
    let moved = false;
    for (const s of p.skus) for (const e in p.at) { const k = `${e}:${s.id}`; if (k in diff && p.at[e][s.id] !== diff[k]) { p.at[e][s.id] = diff[k]; moved = true; } }
    if (moved) hit.push(p);
  }
  return hit;
}
const md = (d, o = { month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat(lang === 'zh-CN' ? 'zh-CN' : lang, { ...o, timeZone: 'UTC' }).format(new Date(d));
/** 5月2日–3日 / May 2–3；没填日期返回空 */
export function eventDays(e) {
  if (!e.startsOn) return '';
  if (!e.endsOn || e.endsOn === e.startsOn) return md(e.startsOn);
  const same = e.endsOn.slice(0, 7) === e.startsOn.slice(0, 7), day = Number(e.endsOn.slice(8));
  return `${md(e.startsOn)}–${!same ? md(e.endsOn) : lang === 'en' ? day : day + '日'}`;
}
/** 一天一行：没单独写的用整场的。和 src/domain/events.js 里的 eachDay 是同一个意思 */
export function eachDay(e) {
  const out = [];
  for (let d = Date.parse(e.startsOn); e.startsOn && d <= Date.parse(e.endsOn || e.startsOn) && out.length < 31; d += 864e5) {
    const date = new Date(d).toISOString().slice(0, 10), own = e.days?.find((x) => x.date === date) || {};
    out.push({ date, no: out.length + 1, booth: own.booth || e.booth, place: own.place || e.place, hours: own.hours || e.hours });
  }
  return out;
}
export const todayText = () => new Date(Date.now() + 288e5).toISOString().slice(0, 10), oneDay = (d, week) => md(d, { month: 'short', day: 'numeric', ...(week && { weekday: 'short' }) });
/** 好几天的展才分 DAY 几 */
export const multi = (e) => !!e?.startsOn && e.endsOn > e.startsOn;
/** 还没过的那几天 */
export const daysLeft = (e) => (multi(e) ? eachDay(e).filter((x) => x.date >= todayText()) : []);
export const dayName = (e, date) => { const x = multi(e) && eachDay(e).find((y) => y.date === date); return x ? `DAY ${x.no}` : ''; };
/** 摊位、地点、时间各一句。每天不一样的：正在开的只说今天，没开始的把几天的都列出来 */
export function atDay(e, k) {
  if (!e.days?.length) return tx(e[k]);
  const l = eachDay(e), now = l.find((x) => x.date === todayText()), all = [...new Set(l.map((x) => x[k]).filter(Boolean))];
  return all.length < 2 ? tx(all[0] || '') : now ? (k === 'booth' ? t('今天') + ' ' : '') + tx(now[k]) : all.map(tx).join(' / ');
}
export const eventPlace = (e) => [tx(e.city), atDay(e, 'place'), atDay(e, 'booth')].filter(Boolean).join(' ');
/** 每天不一样时的一张小表，过了的天不再显示；整场都结束了就全列出来。每天都一样就什么都不画 */
export const dayTable = (e) => { if (!e.days?.length) return ''; const left = daysLeft(e), l = left.length ? left : eachDay(e); return html`<ul class="byday">${l.map((x) => html`<li ${raw(x.date === todayText() ? 'class="now"' : '')}><i>DAY ${x.no}</i><time>${oneDay(x.date, true)}</time>${x.booth && html`<b>${tx(x.booth)}</b>`}${[x.hours, x.place].filter(Boolean).map((v) => html`<span>${tx(v)}</span>`)}</li>`)}</ul>`; };
/** 时间、地点两行，票据和下单页共用。每天不一样的，下面跟着那张表 */
export const whenWhere = (e) => (e ? [[t('时间'), [eventDays(e), !e.days?.length && tx(e.hours)].filter(Boolean).join(' ')], [t('地点'), e.days?.length ? html`${tx(e.city)}${dayTable(e)}` : eventPlace(e)]].filter(([, v]) => String(v)) : []);
export const dayLines = (e) => (daysLeft(e).length ? daysLeft(e) : eachDay(e)).map((x) => [`DAY ${x.no}`, oneDay(x.date), x.hours, x.place, x.booth].filter(Boolean).map(tx).join(' '));
export const shortDate = (d) => (d ? d.replaceAll('-', '.') : '');
/* ---------- 商品名和规格怎么一起写 ---------- */
const bare = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s·、，,.&＆+\-_/|()（）【】\[\]「」]/g, '');
/** 只有一种的商品，规格名常常就是商品名抄一遍：重复的不再写。没填规格名的存的是“默认”，也不写。“A 款”这种短的照写，不然分不清是哪个 */
export const specOf = (name, spec) => { const a = bare(name), b = bare(spec); return b && (b === '默认' || a === b || (b.length >= 4 && b.length * 2 >= a.length && a.includes(b))) ? '' : spec || ''; };
/** 一单里同一个商品的几种规格归到一起，商品名只写一次。返回 [{ name, items: [{ …, say 要写的规格 }] }]，顺序照原来的 */
export function byProduct(items) {
  const m = new Map(); for (const i of items) { const k = i.productId ? i.productId + i.name : i.name; if (!m.has(k)) m.set(k, { name: i.name, items: [] }); m.get(k).items.push(i); }
  return [...m.values()].map((g) => ({ name: g.name, items: g.items.map((i) => ({ ...i, say: g.items.length > 1 ? i.spec : specOf(i.name, i.spec) })) }));
}
/** 一行一种，同一商品只有第一行写名字 */
export const billLines = (items) => byProduct(items).flatMap((g) => g.items.map((i, n) => ({ ...i, head: n === 0 })));
