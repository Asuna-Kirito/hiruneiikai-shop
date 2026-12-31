/* 商店的全部状态：选了哪场展会、筛选、购物车。每场展会各有一个购物车。
   购物车是数量的唯一来源：卡片、详情、侧栏都从这里读，改了就通知所有人重画 */
import { store } from '/js/lib/store.js';
import { conf } from '/js/lib/site.js';
import { toast } from '/js/lib/ui.js';
import { online, soldAt, stockAt } from '/js/lib/goods.js';
import { t } from '/js/lib/i18n.js';
import { tidyCode } from '/js/lib/deals.js';

/* sure：手上的展会列表是不是刚从服务器来的。页面从本机缓存秒开时带的是上次的，核对完之前不能据此替顾客改选展会 */
/* sure：手上的商品、展会是不是最新的。有离线脚本在管的页面，可能是本机存的旧页，要等核对完。
   不能看 workerStart：Safari 有时不报，会把旧页当成新的，扫了新一场的摊位码却停在旧的那场 */
export const S = { sure: !navigator.serviceWorker?.controller, products: null, events: [], failed: null, mode: 'pickup', event: 0, q: '', cat: '', sort: '', page: 1 };
export const FAV = '♥';
/** 简易版开着没有 */
export const easy = store.get('easy', false) === true;
document.documentElement.classList.toggle('easy', easy);
if (easy) import('/js/shop/easy.js').catch(() => {}).finally(() => document.documentElement.classList.add('easy-in')); // 没下载到也照样能用，只是字没那么大
/* 现场取货和网购各有自己的网址，可以直接分享 */
export const PATHS = { pickup: '/shop', online: '/shop/online' };
export const modeOf = (path = location.pathname) => (path.startsWith(PATHS.online) ? 'online' : 'pickup');
try { const { mode, q, cat, sort, page } = JSON.parse(sessionStorage.shop || '{}'); if (mode === modeOf()) Object.assign(S, { q: q || '', cat: cat || '', sort: sort || '', page: page || 1 }); } catch {}
S.mode = modeOf();
export const keepFilter = () => { try { sessionStorage.shop = JSON.stringify({ mode: S.mode, q: S.q, cat: S.cat, sort: S.sort, page: S.page }); } catch {} }; // 去主页再回来，筛选还在
S.event = Number(store.get('event', 0)) || 0;

/* 网址参数：?k= 摊位码，?e= 展会，?code= 优惠码，?s=1 简易版（在 lib/store.js 里认）。记下来后从网址里去掉 */
const url = new URLSearchParams(location.search);
if (typeof store.get('booth', '') !== 'string') store.del('booth'); // 后台的开单页有一版把商品存进了这里，会让下单一直失败：发现了就清掉
if (url.get('k')) store.set('booth', url.get('k').slice(0, 40));
if (/^\d+$/.test(url.get('e') || '')) { S.event = Number(url.get('e')); store.set('event', S.event); }
S.scan = url.get('code') ? tidyCode(url.get('code')) : ''; // 扫优惠码进来的：先带上，连上服务器再核对
if (S.scan) store.set('coupon', S.scan);
if (location.search) history.replaceState(history.state, '', location.pathname + location.hash);

export const event = (id = S.event) => S.events.find((e) => e.id === id);
export const getFav = () => { const l = store.get('fav', []); return Array.isArray(l) ? l : []; };
export const product = (id) => (S.products || []).find((p) => p.id === id);
export const inMode = (p) => (S.mode === 'online' ? online(p) : soldAt(p, S.event));
export function findSku(id) { for (const p of S.products || []) { const s = p.skus.find((x) => x.id === id); if (s) return [p, s]; } return []; }

/* ---------- 购物车 ---------- */
const clean = (c) => (c && Array.isArray(c.items) ? { ...c, items: c.items.filter((i) => i && Number.isInteger(i.skuId) && Number.isInteger(i.qty) && i.qty > 0 && i.qty < 100 && Number.isInteger(i.price)) } : null);
const carts = () => { const c = store.get('carts', {}); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; }; // 数据被改坏也不会让页面打不开
export const getCart = (id = S.event) => clean(carts()[id]) || { items: [], key: '' };
export function putCart(id, c) {
  const all = carts();
  if (c.items.length || c.key) all[id] = c; else delete all[id];
  return store.set('carts', all);
}
/** 改单时用独立的一份，不动原购物车 */
export const getEditing = () => { const e = clean(store.get('editing')); return e?.orderNo && e.eventId ? e : null; };
export const active = () => getEditing() || getCart();
export const saveActive = (c) => (getEditing() ? store.set('editing', c) : putCart(S.event, c));
export const count = () => active().items.reduce((n, i) => n + i.qty, 0);
export const qtyOf = (skuId) => active().items.find((i) => i.skuId === skuId)?.qty || 0;
export const countOf = (pid) => active().items.reduce((n, i) => n + (i.productId === pid ? i.qty : 0), 0);

const listeners = new Set();
export const onCart = (fn) => listeners.add(fn);
export const changed = () => listeners.forEach((fn) => fn());
let warned = false;
export function changeCart(fn) {
  const c = active();
  fn(c);
  c.key = ''; // 内容变了就是另一笔订单，换新的幂等键；只确认新价格时不走这里
  if (!saveActive(c) && !warned) { warned = true; toast(t('浏览器不让保存数据，提交前别刷新'), true); }
  changed();
}
/** 这个规格最多能放几件，以及卡在哪一条上 */
export function maxOf(p, skuId) {
  const e = getEditing(), others = active().items.reduce((n, i) => n + (i.productId === p.id && i.skuId !== skuId ? i.qty : 0), 0);
  const left = stockAt(p, S.event, skuId), kept = e?.orig?.[skuId] || 0; // 改单时原来的件数已经占着库存
  const stock = left === undefined ? kept : left === null ? 99 : left + kept, limit = (p.limit || conf.rules.maxQty || 99) - others;
  const max = Math.max(0, Math.min(99, stock, limit));
  return { max, why: stock <= limit ? (stock ? t('只剩 {n} 件', { n: stock }) : t('售罄')) : t('每单最多 {n} 件', { n: p.limit || conf.rules.maxQty || 99 }) };
}
/** 把某个规格的数量改成 n。超了就放到能放的最多，并说明原因 */
export function setQty(skuId, n) {
  const [p, s] = findSku(skuId), had = qtyOf(skuId), it = active().items.find((i) => i.skuId === skuId);
  if (n < 1) { if (had) changeCart((c) => { c.items = c.items.filter((i) => i.skuId !== skuId); }); return 0; }
  if (!s) { if (it && n < had) { changeCart((c) => { c.items.find((i) => i.skuId === skuId).qty = n; }); return n; } toast(t('这件刚刚下架了'), true); return had; }
  if (!had && active().items.length >= 50) { toast(t('一单最多 50 种'), true); return 0; }
  const { max, why } = maxOf(p, skuId), next = Math.min(n, max);
  if (next < n) toast(why, true);
  if (next === had || (next < 1 && !had)) { if (next < n) changed(); return had; }
  if (next < 1) return had;
  changeCart((c) => {
    const x = c.items.find((i) => i.skuId === skuId);
    if (x) x.qty = next; else c.items.push({ skuId, productId: p.id, name: p.name, spec: s.specName, image: s.image || p.images[0] || '', price: s.price, qty: next });
  });
  if (next > had) navigator.vibrate?.(12);
  return next;
}
export function setEvent(id) { S.event = id; S.page = 1; store.set('event', id); }
