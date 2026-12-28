/* 后台入口：菜单、路由、点击分发、实时推送 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { ask, toast } from '/js/lib/ui.js';
import { fonts, offline } from '/js/lib/load.js';
import { api, can, ctx, fail, rawApi, route } from '/admin/js/core.js';
import { forget, lost, read } from '/admin/js/away.js';
import { audio } from '/admin/js/sound.js';
import { fresh, liveOrders, loadOrders, orderActs, pageOrders } from '/admin/js/orders.js';
import { pageStats, statActs } from '/admin/js/stats.js';
import { drawProducts, editProduct, goods, loadProducts, pageProducts, productActs } from '/admin/js/products.js';
import { eventActs, pageEvents } from '/admin/js/events.js';
import { dirty, homeActs, pageHome } from '/admin/js/home.js';
import { mediaActs, pageMedia } from '/admin/js/media.js';
import { feedbackActs, pageFeedback, refreshFeedback } from '/admin/js/feedback.js';
import { pageUsers, userActs } from '/admin/js/users.js';
import { meActs, pageMe } from '/admin/js/me.js';
import { pageSettings } from '/admin/js/settings.js';
import { pageTr, trActs } from '/admin/js/translate.js';

/* 名字、图标、最低权限、页面 */
const PAGES = {
  orders: ['订单', 'slip', 'staff', pageOrders], products: ['商品', 'grid', 'admin', pageProducts], events: ['展会', 'cal', 'lead', pageEvents], stats: ['数据', 'chart', 'lead', () => pageStats()],
  home: ['主页', 'home', 'admin', pageHome], media: ['图片', 'image', 'admin', pageMedia], feedback: ['反馈', 'talk', 'admin', pageFeedback], translate: ['翻译', 'globe', 'admin', pageTr], settings: ['设置', 'gear', 'admin', pageSettings], users: ['账号', 'users', 'admin', pageUsers], me: ['我的', 'user', 'staff', pageMe],
};
const MAIN = 4; // 手机底部放得下的个数，其余收进“更多”
const acts = {
  ...statActs, ...orderActs, ...productActs, ...eventActs, ...homeActs, ...mediaActs, ...feedbackActs, ...userActs, ...meActs, ...trActs,
  async logout() { if (read().queue.length && !(await ask({ title: `还有 ${read().queue.length} 笔取货没同步`, body: '现在退出会丢掉这些记录。等网络恢复、同步完再退。', ok: '仍然退出', danger: true }))) return; try { await api('POST', '/api/admin/logout', {}); } catch {} forget(); location.reload(); },
  more() { $('#menu').classList.toggle('open'); },
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-act=more]')) $('#menu').classList.remove('open');
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) Promise.resolve(acts[b.dataset.act]?.(b)).catch(() => {});
});

const where = () => { const r = route(); return Object.hasOwn(PAGES, r.a) && can(PAGES[r.a][2]) ? r.a : 'orders'; };
ctx.menu = () => {
  const cur = where(), list = Object.entries(PAGES).filter(([, p]) => can(p[2])), badge = { orders: ctx.pending, feedback: ctx.feedback }, few = list.length <= MAIN + 1;
  put($('#menu'), html`<span class="mark"><b>${ctx.site.name || '后台'}</b></span>${list.map(([k, [n, i]], x) => html`<a href="#/${k}" class="${!few && x >= MAIN ? 'sub' : ''}" style="--k:${x + 1};--all:${list.length}" ${raw(k === cur ? 'aria-current="page"' : '')}>${icon(i)}${n}${badge[k] > 0 && html`<span class="dot">${badge[k] > 999 ? '999+' : badge[k]}</span>`}</a>`)}${!few && html`<button class="more-btn" data-act="more" ${raw(list.findIndex(([k]) => k === cur) >= MAIN ? 'aria-current="page"' : '')}>${icon('more')}更多${ctx.feedback > 0 && html`<span class="dot">${ctx.feedback}</span>`}</button>`}`);
};
let last = '';
function render() {
  const { b } = route(), a = where();
  ctx.menu();
  if (a === 'products' && last === 'products' && goods.list.length) { if (b) editProduct(b); else $('dialog.panel')?.close(); return; }
  $$('dialog.panel').forEach((d) => d.remove());
  last = a; scrollTo(0, 0);
  PAGES[a][3](b);
}
addEventListener('hashchange', render);
addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });

/* ---------- 实时 ---------- */
/** 商品、展会列表换成最新的 */
let missed = false;
function relist() { missed = false; const a = route().a; if (a === 'products') loadProducts().then(drawProducts).catch(() => {}); else if (a === 'events') pageEvents(); }
addEventListener('panel-closed', (e) => { if (missed || e.detail) setTimeout(relist, 30); }); // 编辑时别人改过的，关掉编辑框再补上
let es, up = false, was = false, statTimer = 0;
const refresh = () => { loadOrders(); if (route().a === 'stats') pageStats(true); if (route().a === 'products' && !route().b) loadProducts().then(drawProducts).catch(() => {}); };
function connect() {
  es?.close();
  es = new EventSource('/api/admin/stream');
  es.onopen = () => { up = true; if (was) refresh(); was = true; };
  es.onerror = () => { up = false; if (es.readyState === 2) rawApi('GET', '/api/admin/me').catch((e) => { if (e.status === 401) location.reload(); }); };
  es.addEventListener('order', (e) => {
    const d = JSON.parse(e.data);
    if (ctx.me.events && !ctx.me.events.includes(d.event)) return; // 取货员只管自己的展会
    if (d.isNew) { fresh.add(d.id); audio.beep(); if (where() !== 'orders') toast('新订单', false, { label: '查看', run: () => { location.hash = '#/orders'; } }); setTimeout(() => fresh.delete(d.id), 60000); }
    liveOrders();
    if (route().a === 'stats' && !statTimer) statTimer = setTimeout(() => { statTimer = 0; if (route().a === 'stats') pageStats(true); }, 1500);
  });
  es.addEventListener('catalog', () => { if ($('dialog[open]')) missed = true; else if (!$('.lift')) relist(); });
  es.addEventListener('feedback', () => { if (can('admin')) refreshFeedback(); });
}
setInterval(() => { if (!document.hidden && !up) { loadOrders(); if (es?.readyState === 2) connect(); } }, 15000); // 长连接不通时改为轮询
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx.me) refresh(); });

addEventListener('online', () => { if (ctx.me) loadOrders(); });
addEventListener('offline', () => { if (ctx.me) loadOrders(); });
fonts(); offline();
const start = () => api('GET', '/api/admin/me').then(async ({ user }) => {
  ctx.me = user;
  if (can('admin')) { const s = await api('GET', '/api/admin/settings'); ctx.site = s.site; ctx.feedback = s.feedback; ctx.mail = s.mail; } else ctx.site = (await rawApi('GET', '/api/site')).site;
  render(); connect();
  if (where() !== 'orders') loadOrders();
}).catch((e) => {
  const a = read();
  if (!lost(e) || !a.me) return fail(e);
  if (!ctx.me) { ctx.me = a.me; ctx.site = a.site; render(); } // 没网时刷新了页面：先用本机名单干活，连上再换回来
  setTimeout(() => (navigator.onLine ? start() : addEventListener('online', start, { once: true })), 5000);
});
start();
