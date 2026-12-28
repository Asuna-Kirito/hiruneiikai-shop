/* 商品卡、库存、标记 */
import { cost, html } from '/js/lib/dom.js';
import { pic } from '/js/lib/ui.js';
import { lang, t, tx } from '/js/lib/i18n.js';

const NEW = 14 * 864e5, canHover = matchMedia('(hover: hover)').matches; // 触屏看不到悬停图，就不下载
/** 在某一场的库存：undefined 不卖，null 不限，数字为剩余 */
export const stockAt = (p, eventId, skuId) => p.at[eventId]?.[skuId];
export const soldAt = (p, eventId) => !!p.at[eventId];
export const soldOut = (p, eventId) => soldAt(p, eventId) && p.skus.every((s) => { const n = stockAt(p, eventId, s.id); return n === 0 || n === undefined; });
export const online = (p) => Object.keys(p.links).some((k) => k !== 'otherName');
export const PLATFORMS = { taobao: ['淘宝', '淘'], pdd: ['拼多多', '拼'], booth: ['BOOTH', 'B'], amazon: ['亚马逊', 'A'], other: ['其他', '↗'] };
export const linksOf = (p) => ['taobao', 'pdd', 'booth', 'amazon', 'other'].filter((k) => p.links[k]).map((k) => ({ kind: k, url: p.links[k], name: k === 'other' ? tx(p.links.otherName) : t(PLATFORMS[k][0]), mark: PLATFORMS[k][1] }));

const flag = (p, out) => out ? html`<span class="flag off">${t('售罄')}</span>` : p.hot ? html`<span class="flag hot">HOT</span>`
  : p.skus.every((s) => s.price === 0) ? html`<span class="flag free">${t('无料')}</span>` : Date.now() - p.createdAt < NEW ? html`<span class="flag">NEW</span>` : '';
export function tile(p, { out = false, extra = '', first = false, href = '/shop#/p/' + p.id } = {}) {
  const prices = p.skus.map((s) => s.price), min = Math.min(...prices);
  return html`<div class="tile ${out ? 'out' : ''}" data-pid="${p.id}"><a href="${href}" draggable="false"><span class="shot">${pic(p.images[0], tx(p.name), true, first)}${canHover && p.images[1] && pic(p.images[1], '')}${flag(p, out)}</span>
    <h3>${tx(p.name)}</h3><span class="num">${cost(min)}${min !== Math.max(...prices) && html`<small>${t('起')}</small>`}</span></a>${extra}</div>`;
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
export const eventPlace = (e) => [e.city, e.place, e.booth].filter(Boolean).map(tx).join(' ');
export const shortDate = (d) => (d ? d.replaceAll('-', '.') : '');
