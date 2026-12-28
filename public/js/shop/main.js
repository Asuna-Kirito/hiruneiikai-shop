/* 商店入口：取数据、分发点击、接实时推送 */
import { canStore, store, visitorId } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { toast } from '/js/lib/ui.js';
import { live } from '/js/lib/live.js';
import { decorate } from '/js/lib/motion.js';
import { chrome, refreshSite } from '/js/lib/site.js';
import { patchStock } from '/js/lib/goods.js';
import '/js/lib/follow.js';
import { active, changed, event, getEditing, product, S, setEvent } from '/js/shop/state.js';
import { close, isAt, lock, onRoute, route, show } from '/js/shop/sheet.js';
import { stepActs } from '/js/shop/steps.js';
import { drawList, listActs, redraw } from '/js/shop/list.js';
import { detailActs, forget } from '/js/shop/detail.js';
import { cartActs, drawCart, dropQuote, loadQuote, startCart } from '/js/shop/cart.js';
import { checkoutActs, recover } from '/js/shop/checkout.js';
import { getOrders, mineActs, syncMine, syncOrder } from '/js/shop/mine.js';
import { ticketActs } from '/js/shop/ticket.js';

const acts = { close, reload() { S.failed = null; drawList(); load(); }, ...listActs, ...stepActs, ...detailActs, ...cartActs, ...checkoutActs, ...mineActs, ...ticketActs };
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) acts[b.dataset.act]?.(b); });

let shown = '';
async function load() {
  try {
    const next = await api('GET', '/api/catalog'), key = JSON.stringify(next), first = !S.products;
    S.failed = null;
    if (key === shown) { if (route().a === 'p' && !product(Number(route().b))) { forget(); show(); } return; } // 正在看一件列表里没有的，它可能又变了
    const id = route().a === 'p' ? Number(route().b) : 0, pick = (l) => JSON.stringify((l || []).find((x) => x.id === id)), same = !first && id > 0 && pick(S.products) === pick(next.products);
    shown = key; Object.assign(S, next); forget();
    const edit = getEditing();
    if (edit) setEvent(edit.eventId); else if (S.events.length === 1 && !event()) setEvent(S.events[0].id); // 只有一场就不用选
    if (!event() && !edit && !S.events.length && S.products.some((p) => Object.keys(p.links).length) && first) S.mode = 'online'; // 没有展会时直接看网购
    drawList();
    if (first) startCart(); else { changed(); }
    if (!same && ['p', 'events', 'checkout'].includes(route().a) && !lock.busy) show(); // 正在看的这件没变，不重画弹层，免得打断滑图
  } catch (e) {
    if (S.products) return; // 已有内容就继续用旧的
    S.failed = e.message;
    drawList(); if (route().a === 'p') show();
  }
}
const site = () => refreshSite().then(() => { chrome('shop'); drawCart(); if (route().a === 'checkout' && !lock.busy) show(); }).catch(() => {});
onRoute((a, b, fresh) => { if (fresh && (a === 'order' || a === 'orders')) syncMine(b); });

visitorId(); store.del('cart'); decorate(); chrome('shop');
if (getEditing()) { S.mode = 'pickup'; S.event = getEditing().eventId; }
drawList(); load(); show(true); recover();
if (!canStore()) toast('无痕模式下刷新会清空购物车', true);
addEventListener('storage', (e) => { // 多个标签页同步
  if (lock.busy || !['carts', 'editing', 'orders', null].includes(e.key)) return;
  dropQuote(); changed(); if (['orders', 'order', 'checkout'].includes(route().a)) show();
});
live({
  catalog: load, site,
  stock(d) {
    const hit = patchStock(S.products, d);
    if (!hit.length) return;
    shown = JSON.stringify({ events: S.events, products: S.products });
    if (S.mode === 'pickup' && event()) redraw(hit);
    if (hit.some((p) => isAt('p', String(p.id)))) show();
    if (!lock.busy && active().items.some((i) => hit.some((p) => p.id === i.productId))) loadQuote();
  },
  resume() { recover(); syncMine(); },
  async order(keys) {
    const o = getOrders().find((x) => keys.includes(x.watchKey));
    if (!o || lock.busy) return;
    const now = await syncOrder(o).catch(() => null);
    if (!now) return;
    if (o.status === 'pending' && now.status === 'picked_up') toast('已取货，谢谢');
    if (['order', 'orders'].includes(route().a)) show();
  },
});
