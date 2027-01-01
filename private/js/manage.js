/* 经营后台 /manage：详细数据、账本，以后的仓库也放这里。和卖东西、管网站的 /admin 分开，账号通用 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { fonts } from '/js/lib/load.js';
import { api, can, ctx, fail, none, route, view } from '/admin/js/core.js';
import { pageStats, statActs } from '/admin/js/stats.js';
import { bookActs, pageBooks } from '/admin/js/books.js';

const pageStock = () => put(view, html`<div class="head"><h1>仓库</h1></div>${none('仓库还没开，位置先留在这里')}`);
/* 以后加新功能，在这里加一行：名字、图标、最低权限、页面 */
const PAGES = { stats: ['数据', 'chart', 'lead', () => pageStats()], books: ['账本', 'slip', 'super', pageBooks], stock: ['仓库', 'db', 'super', pageStock] };
const acts = { ...statActs, ...bookActs };
const where = () => { const { a } = route(); return Object.hasOwn(PAGES, a) && can(PAGES[a][2]) ? a : 'stats'; };
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) Promise.resolve(acts[b.dataset.act]?.(b)).catch(() => {}); });
ctx.menu = () => put($('#menu'), html`<span class="mark"><b>${ctx.site.name ? ctx.site.name + ' 经营' : '经营后台'}</b></span>${Object.entries(PAGES).filter(([, p]) => can(p[2])).map(([k, p]) => html`<a href="#/${k}" ${raw(k === where() ? 'aria-current="page"' : '')}>${icon(p[1])}${p[0]}</a>`)}<a class="out" href="/admin#/stats">${icon('left')}网站后台</a>`);
function render() {
  const a = where();
  if (a !== route().a) history.replaceState(history.state, '', '#/' + a);
  $$('dialog.panel, dialog.pop').forEach((d) => d.remove());
  ctx.menu(); scrollTo(0, 0); PAGES[a][3](route().b);
}
/** 有新订单、取货，数据页跟着动。正开着弹窗就先不动 */
let es, timer = 0;
const again = () => { timer = 0; if (where() === 'stats' && !$('dialog[open]')) pageStats(true); };
function connect() { es?.close(); es = new EventSource('/api/admin/stream'); es.addEventListener('order', () => { timer ||= setTimeout(again, 1500); }); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx.me) { if (es?.readyState === 2) connect(); again(); } });
fonts();
api('GET', '/api/admin/me').then(async ({ user }) => {
  ctx.me = user;
  if (user.mustChange || !can('lead')) return location.replace('/admin'); // 先改密码；取货员没有能看的
  if (can('admin')) { ctx.site = (await api('GET', '/api/admin/settings')).site; document.title = `${ctx.site.name} 经营后台`; } // 不用顾客那边的接口：维护时它不给
  addEventListener('hashchange', render); render(); connect();
}).catch(fail);
