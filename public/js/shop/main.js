/* 商店入口：取数据、分发点击、接实时推送 */
import { canStore, store, visitorId } from '/js/lib/store.js';
import { api, sync } from '/js/lib/api.js';
import { toast } from '/js/lib/ui.js';
import { live } from '/js/lib/live.js';
import { animate, decorate } from '/js/lib/motion.js';
import { settled } from '/js/lib/load.js';
import { chrome, refreshSite, takeSite } from '/js/lib/site.js';
import { patchStock } from '/js/lib/goods.js';
import '/js/lib/follow.js';
import '/js/lib/cycle.js';
import { boot, t } from '/js/lib/i18n.js';
import { active, changed, count, event, getEditing, product, S, setEvent } from '/js/shop/state.js';
import { close, isAt, lock, onRoute, route, show } from '/js/shop/sheet.js';
import { stepActs } from '/js/shop/steps.js';
import { drawList, listActs, redraw } from '/js/shop/list.js';
import { detailActs, forget } from '/js/shop/detail.js';
import { cartActs, drawCart, dropQuote, loadQuote, startCart } from '/js/shop/cart.js';
import { codeNow, takeCode } from '/js/shop/coupon.js';
import { checkoutActs, recover } from '/js/shop/checkout.js';
import { getGone, getOrders, mineActs, syncGone, syncMine, syncOrder } from '/js/shop/mine.js';
import { ticketActs } from '/js/shop/ticket.js';

const acts = { close, reload() { S.failed = null; drawList(); load(); }, ...listActs, ...stepActs, ...detailActs, ...cartActs, ...checkoutActs, ...mineActs, ...ticketActs };
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) acts[b.dataset.act]?.(b); });

let shown = '', auto = 0;
/** 换上新的商品数据：页面自带的、核对回来的、推送后重新取的，都走这里 */
async function load(given) {
  try {
    const next = given?.products ? given : await api('GET', '/api/catalog'), key = JSON.stringify(next), first = !S.products;
    S.failed = null;
    if (key === shown) { if (route().a === 'p' && !product(Number(route().b))) { forget(); show(); } return; } // 正在看一件列表里没有的，它可能又变了
    const id = route().a === 'p' ? Number(route().b) : 0, pick = (o) => JSON.stringify([o.deals, (o.products || []).find((x) => x.id === id)]), same = !first && id > 0 && pick(S) === pick(next);
    shown = key; Object.assign(S, next); forget();
    const edit = getEditing();
    if (edit) setEvent(edit.eventId); else if (S.events.length === 1 && !event() && (S.sure || !S.event)) { setEvent(S.events[0].id); auto = S.sure ? 0 : S.event; } // 只有一场就不用选
    else if (auto && auto === S.event && S.events.length > 1 && !count()) { setEvent(0); auto = 0; } // 按旧列表替顾客选的，新列表里不止一场，还给顾客自己选
    drawList();
    if (first) startCart(); else { changed(); }
    if (!same && ['p', 'buy', 'events', 'checkout'].includes(route().a) && !lock.busy) show(); // 正在看的这件没变，不重画弹层，免得打断滑图
  } catch (e) {
    if (S.products) return; // 已有内容就继续用旧的
    S.failed = e.message;
    drawList(); if (route().a === 'p') show();
  }
}
const redo = () => { chrome('shop'); drawCart(); if (route().a === 'checkout' && !lock.busy) show(); }, site = () => refreshSite().then(redo).catch(() => {});
onRoute((a, b, fresh) => { if (fresh && (a === 'order' || a === 'orders')) syncMine(b); });

visitorId(); store.del('cart'); decorate(); chrome('shop');
if (getEditing()) { S.event = getEditing().eventId; if (S.mode !== 'pickup') { S.mode = 'pickup'; history.replaceState(null, '', '/shop' + location.hash); } }
if (boot.catalog) load(boot.catalog); else drawList();
show(true); recover();
sync().then(async (r) => { S.sure = true; if (r.site) { takeSite(r); redo(); } if (r.catalog) await load(r.catalog); else if (S.products && !event()) drawList(); }).catch(() => { S.sure = true; if (S.products) drawList(); else load(); });
{ const c = S.scan || (!getEditing() && codeNow()); if (c) takeCode(c, !!S.scan).then((ok) => { if (S.products) drawList(); if (ok || S.scan) changed(); }); }
settled.then(animate);
if (!canStore()) toast(t('无痕模式下刷新会清空购物车'), true);
addEventListener('storage', (e) => { // 多个标签页同步
  if (lock.busy || !['carts', 'editing', 'orders', 'coupon', null].includes(e.key)) return;
  dropQuote(); changed(); if (['orders', 'order', 'checkout'].includes(route().a)) show();
});
/** 只在结算时才说的优惠不在商品数据里，改了也看不出来：手上有东西就再问一次价 */
const ask1 = () => { if (count() && !lock.busy) loadQuote(); };
live({
  catalog: () => load().then(ask1), site,
  stock(d) {
    const hit = patchStock(S.products, d);
    if (!hit.length) return;
    shown = JSON.stringify({ events: S.events, products: S.products, shelf: S.shelf, deals: S.deals });
    if (S.mode === 'pickup' && event()) redraw(hit);
    if (hit.some((p) => isAt('p', String(p.id)))) show();
    if (!lock.busy && active().items.some((i) => hit.some((p) => p.id === i.productId))) loadQuote();
  },
  resume() { recover(); syncMine(); ask1(); },
  async order(keys) {
    const back = getGone().find((x) => keys.includes(x.watchKey));
    if (back && !lock.busy) return void syncGone(back).catch(() => {});
    const o = getOrders().find((x) => keys.includes(x.watchKey));
    if (!o || lock.busy) return;
    const now = await syncOrder(o).catch(() => null);
    if (!now) return;
    if (o.status === 'pending' && now.status === 'picked_up') toast(t('取货完成，谢谢'));
    if (o.status === 'picked_up' && now.status === 'pending') toast(t('摊主撤回了取货，这笔又是待取'), true);
    if (['order', 'orders'].includes(route().a)) show();
  },
});

