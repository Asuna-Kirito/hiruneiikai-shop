/* 后台入口：菜单、路由、点击分发、实时推送 */
import { $, $$, html, icon, put, raw, when } from '/js/lib/dom.js';
import { ask, toast } from '/js/lib/ui.js';
import { store } from '/js/lib/store.js';
import { fonts, offline } from '/js/lib/load.js';
import { api, can, ctx, fail, field, input, loadEvents, panel, popup, rawApi, route, stand, stay, unstay } from '/admin/js/core.js';
import { todayText } from '/js/lib/goods.js';
import { forget, lost, queued, read } from '/admin/js/away.js';
import { audio } from '/admin/js/sound.js';
import { boothActs, boothFresh } from '/admin/js/booth.js';
import { alertActs, keepPush } from '/admin/js/push.js';
import { fresh, liveOrders, loadOrders, orderActs, pageOrders } from '/admin/js/orders.js';
import { pageStats, statActs } from '/admin/js/stats.js';
import { afterActs, pageAfter } from '/admin/js/after.js';
import { drawProducts, editProduct, goods, loadProducts, pageProducts, productActs } from '/admin/js/products.js';
import { dealActs, pageDeals } from '/admin/js/deals.js';
import { pageShelf, shelfActs } from '/admin/js/shelf.js';
import { shoutActs } from '/admin/js/shout.js';
import { eventActs, pageEvents } from '/admin/js/events.js';
import { dirty, homeActs, pageHome } from '/admin/js/home.js';
import { leaveMedia, pageMedia } from '/admin/js/media.js';
import { updateActs } from '/admin/js/update.js';
import { diagActs } from '/admin/js/diag.js';
import { pagePosts, postActs, writing } from '/admin/js/posts.js';
import { feedbackActs, pageFeedback, refreshFeedback } from '/admin/js/feedback.js';
import { pageUsers, people, userActs } from '/admin/js/users.js';
import { backupActs, pageBackup, uploading } from '/admin/js/backup.js';
import { askMail, forceChange, meActs, nudge, pageMe } from '/admin/js/me.js';
import { pageSettings } from '/admin/js/settings.js';
import { pageTr, trActs, trDirty } from '/admin/js/translate.js';

/* 名字、图标、最低权限、页面 */
const PAGES = {
  orders: ['订单', 'slip', 'staff', pageOrders], products: ['商品', 'grid', 'admin', pageProducts], events: ['展会', 'cal', 'lead', pageEvents], after: ['售后', 'undo', 'lead', pageAfter], stats: ['数据', 'chart', 'lead', (b) => pageStats(false, b)],
  shelf: ['展示顺序', 'grid', 'admin', pageShelf], deals: ['优惠', 'gift', 'admin', pageDeals], // 从「商品」里点进来，菜单上不单列
  posts: ['公告', 'news', 'admin', pagePosts], home: ['主页', 'home', 'admin', pageHome], media: ['图片', 'image', 'admin', pageMedia], translate: ['翻译', 'globe', 'admin', pageTr],
  feedback: ['反馈', 'talk', 'admin', pageFeedback], users: ['账号', 'users', 'admin', pageUsers], settings: ['设置', 'gear', 'admin', pageSettings], backup: ['备份', 'db', 'super', pageBackup], me: ['我的', 'user', 'staff', pageMe],
};
/** 按用途分组：天天用的卖货在最上，其次是顾客看到的内容，最后是偶尔才动的管理 */
const GROUPS = { 卖货: ['orders', 'after', 'products', 'events', 'stats'], 内容: ['posts', 'home', 'media', 'translate'], 管理: ['feedback', 'users', 'settings', 'backup', 'me'] };
const acts = {
  ...alertActs, ...afterActs, ...boothActs, ...diagActs, ...statActs, ...orderActs, ...productActs, ...shelfActs, ...dealActs, ...eventActs, ...shoutActs, ...homeActs, ...postActs, maint, pause: () => pause(), 'pause-edit': () => pause(true), ...feedbackActs, ...userActs, ...meActs, ...trActs, ...backupActs, ...updateActs,
  async logout() {
    if ((dirty() || writing() || trDirty()) && !(await ask({ title: '还有没保存的内容', body: '现在退出，这些修改只留在这台设备上。', ok: '仍然退出', danger: true }))) return;
    if (queued() && !(await ask({ title: `还有 ${queued()} 笔没同步`, body: '现在退出会丢掉这些记录。等网络恢复、同步完再退。', ok: '仍然退出', danger: true }))) return; try { await api('POST', '/api/admin/logout', {}); } catch {} forget(); unstay(); leaving = true; location.reload(); },
  /** 维护中看看改得怎么样：这台设备半小时内能照常看网站 */
  peek() { document.cookie = 'peek=1; Path=/; Max-Age=1800; SameSite=Strict' + (location.protocol === 'https:' ? '; Secure' : ''); open('/', '_blank'); },
  more() { $('#menu').classList.toggle('open'); },
  fold(b) { const l = store.get('folds', []), g = b.dataset.g; store.set('folds', l.includes(g) ? l.filter((x) => x !== g) : [...l, g]); ctx.menu(); $(`#menu [data-g="${g}"]`)?.focus(); },
  /** 摊主模式、暂停接单、一键维护，收在一个按钮里 */
  modes() {
    const on = ctx.maint?.on, stop = ctx.site.acceptingOrders === false, row = (act, ic, name, tip, hot) => html`<button data-act="${act}" class="${hot ? 'on' : ''}">${icon(ic)}<span><b>${name}</b><small>${tip}</small></span></button>`;
    const w = popup('modes-pop', html`<h2>营业开关</h2><div class="modes">${row('stand-in', 'user', '摊主模式', '后台只留一场的订单、开单和数据，随时切回来')}${row('pause', 'bag', stop ? '恢复接单' : '暂停接单', stop ? '现在顾客能看不能下单，点一下恢复' : '网站照常能看，只是不能下新单', stop)}${can('super') && row('maint', 'tool', on ? '恢复开放' : '一键维护', on ? '现在所有人看到的都是维护页，点一下恢复' : '整个网站换成升级中的页面', on)}</div>`);
    w.addEventListener('click', (e) => { if (e.target.closest('[data-act]')) w.close(); });
  },
  /** 摊主模式：选一场，后台只剩现场要用的；再点一下切回来 */
  async 'stand-in'() {
    let l; try { l = (await loadEvents()).filter((e) => !e.ended && e.status === 'on'); } catch (e) { return fail(e); }
    if (!l.length) return toast('没有正在办的展会，先去「展会」里建一场', true); const now = todayText(), on = (e) => !!e.startsOn && e.startsOn <= now && (e.endsOn || e.startsOn) >= now;
    const w = popup('stand-pop', html`<h2>摊主模式</h2><p class="mute">只留订单、开单和这场的数据，别的先收起来。还是你自己的账号，随时一键切回来</p><div class="stand-l">${[...l].sort((a, b) => on(b) - on(a)).map((e) => html`<button class="btn ${on(e) ? '' : 'soft'}" data-ev="${e.id}">${e.name}${on(e) ? '（今天）' : ''}</button>`)}</div>`);
    w.addEventListener('click', (e) => { const ev = l.find((x) => x.id === Number(e.target.closest('[data-ev]')?.dataset.ev)); if (!ev) return; store.set('stand', { who: ctx.me.id, event: ev.id, name: ev.name }); w.close(); location.hash = '#/orders'; location.reload(); });
  },
  'stand-out'() { store.del('stand'); location.reload(); },
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-act=more], [data-act=fold]')) $('#menu').classList.remove('open');
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) Promise.resolve(acts[b.dataset.act]?.(b)).catch(() => {});
});

/** 左下角去经营后台：跳到对应的那一页，不是都去首页 */
const MANAGE = { products: '/manage#/stock', events: '/manage#/shows', stats: '/manage#/stats', backup: '/manage#/backup' };
const where = () => { const r = route(); return Object.hasOwn(PAGES, r.a) && can(PAGES[r.a][2]) ? r.a : 'orders'; };
ctx.menu = () => {
  const cur = ['shelf', 'deals'].includes(where()) ? 'products' : where(), badge = { orders: ctx.pending, feedback: ctx.feedback }, all = Object.values(GROUPS).flat().filter((k) => can(PAGES[k][2])), few = all.length <= 3, on = ctx.maint?.on, stop = ctx.site.acceptingOrders === false;
  const one = (k) => html`<a href="#/${k}" ${raw(k === cur ? 'aria-current="page"' : '')}>${icon(PAGES[k][1])}${PAGES[k][0]}${badge[k] > 0 && html`<span class="dot">${badge[k] > 999 ? '999+' : badge[k]}</span>`}</a>`;
  /* 现场（忙时开单、装箱、收摊）是单独一页，断网也能用；手机底栏放不下的收进「更多」 */
  const field = (cls = '') => html`<a class="${cls}" href="/manage/field?b=a">${icon('bag')}现场</a>`, manage = can('lead') && !stand() && html`<a class="manage" href="${MANAGE[cur] || '/manage'}">${icon('chart')}<span>经营后台<small>仓库、账本</small></span>${icon('right')}</a>`;
  /* 折起来的组只留正在看的那一页；里面有没看的，数字挂在组名上。手机底部那几个不受影响 */
  const shut = store.get('folds', []), head = (n, l) => { const off = shut.includes(n), hid = off ? l.filter((k) => k !== cur).reduce((m, k) => m + (badge[k] || 0), 0) : 0; return html`<button class="grp" data-act="fold" data-g="${n}" aria-expanded="${String(!off)}">${n}${hid > 0 && html`<span class="dot">${hid > 999 ? '999+' : hid}</span>`}${icon('down')}</button>`; };
  const part = (n, l) => html`${head(n, l)}<div class="fold ${shut.includes(n) ? 'shut' : ''}">${l.map((k) => (k === 'after' ? html`${field('wide-only')}<span class="wide-only">${one(k)}</span>` : one(k)))}</div>`;
  const [first, ...rest] = Object.entries(GROUPS).map(([n, l]) => [n, l.filter((k) => can(PAGES[k][2]))]);
  put($('#menu'), html`<span class="mark"><b>${ctx.site.name || '后台'}</b></span>${few ? html`${all.map(one)}${field()}<button class="maint out" data-act="logout">${icon('exit')}退出</button>` : html`${part(...first)}<div class="subs"><div class="narrow-only">${field()}${first[1].includes('after') && one('after')}</div>${rest.map((x) => part(...x))}<a class="site" href="/" target="_blank" rel="noopener">${icon('eye')}查看主站</a>${can('admin') && html`<button class="maint two ${on || stop ? 'on' : ''}" data-act="modes" aria-haspopup="dialog">${icon('tool')}${on ? '维护中' : stop ? '暂停接单中' : '营业开关'}</button>`}<button class="${can('admin') ? 'out' : 'maint out'}" data-act="logout">${icon('exit')}退出登录</button>${manage}</div><button class="more-btn" data-act="more" ${raw(!first[1].includes(cur) || cur === 'after' ? 'aria-current="page"' : '')}>${icon('more')}更多${ctx.feedback > 0 && html`<span class="dot">${ctx.feedback}</span>`}</button>`}`);
  const s = stand(); put($('#maintbar'), s ? html`<p class="soft">${icon('bag')}<span><b>摊主模式</b>　${s.name}${on ? '。网站维护中，顾客下不了单' : stop ? '。暂停接单中' : ''}</span><button class="btn soft sm" data-act="shout">发通知</button><button class="btn sm" data-act="stand-out">切回来</button></p>` : on && can('admin') ? html`<p>${icon('tool')}<span><b>网站维护中</b>，所有人打开网站都是维护页，不能下单，你自己打开也是。</span><button class="btn soft sm" data-act="peek">预览网站</button>${can('super') ? html`<button class="btn sm" data-act="maint">恢复开放</button>` : '要超级管理员来恢复'}</p>` : stop && can('admin') ? html`<p class="soft">${icon('bag')}<span><b>暂停接单中</b>，顾客能看不能下单。${ctx.pause?.text && `写着：${ctx.pause.text}。`}${ctx.pause?.until > Date.now() ? `${when(ctx.pause.until).slice(5, 16)} 自己恢复。` : '要你自己来恢复。'}</span><button class="btn soft sm" data-act="pause-edit">改一下</button><button class="btn sm" data-act="pause">恢复接单</button></p>` : '');
};
/** 暂停接单：网站照常能看，只是不能下新单。已经下好的能改能取 */
async function pause(edit = false) {
  const put1 = async (body) => { const r = await api('PUT', '/api/admin/accepting', body); ctx.site.acceptingOrders = r.on; ctx.pause = r.pause; ctx.menu(); const sw = $('[name=open]'); if (sw) sw.checked = r.on; };
  if (ctx.site.acceptingOrders === false && !edit) { try { await put1({ on: true }); toast('开始接单了', false, { label: '撤销', run: () => pause(true) }); } catch (e) { fail(e); } return; }
  const d8 = (t) => new Date(t + 288e5).toISOString().slice(0, 16), hours = (h) => Date.now() + h * 36e5, morning = Date.parse(d8(Date.now() + 864e5).slice(0, 10) + 'T10:00:00+08:00'), at = ctx.pause?.until > Date.now() ? d8(ctx.pause.until) : '';
  const d = panel({ title: '暂停接单', data: { text: ctx.pause?.text || '', at }, saveText: edit ? '保存' : '暂停接单', body: (p) => html`<p class="hint">网站照常能看，全部展会都不能下新订单。已经下好的照常改、照常取，网购链接也照常能点。只想停一场的，去「展会」里关那一场。</p>
      ${field('告诉顾客的话（选填）', input('text', p.text, 'maxlength="60" placeholder="例如 忙不过来了，歇一会儿"'))}<div class="quick">${['忙不过来了，歇一会儿', '今天的卖完了', '正在补货', '休息中'].map((x) => html`<button type="button" data-say="${x}">${x}</button>`)}</div>
      ${field('几点自己恢复（选填，北京时间）', html`<input type="datetime-local" name="at" value="${p.at}">`, '不填就一直停着，等你来恢复')}<div class="quick">${[['30 分钟后', hours(.5)], ['1 小时后', hours(1)], ['3 小时后', hours(3)], ['明早 10 点', morning]].map(([n, v]) => html`<button type="button" data-at="${d8(v)}">${n}</button>`)}<button type="button" data-at="">不定时</button></div>`,
    async save(p) { await put1({ on: false, text: p.text, until: p.at ? Date.parse(p.at + ':00+08:00') : 0 }); toast('暂停接单了，顾客马上看到'); }, closed() { const sw = $('[name=open]'); if (sw) sw.checked = ctx.site.acceptingOrders !== false; } });
  (d || $('dialog.panel')).addEventListener('click', (e) => { const b = e.target.closest('[data-say], [data-at]'); if (!b) return; const f = $('dialog.panel'), i = $(b.dataset.say !== undefined ? '[name=text]' : '[name=at]', f); i.value = b.dataset.say ?? b.dataset.at; i.dispatchEvent(new Event('input', { bubbles: true })); });
}
ctx.askPause = pause;
/** 一键维护：开的时候可以写一句话，关的时候一点就开放 */
async function maint() {
  const put1 = async (body) => { ctx.maint = (await api('PUT', '/api/admin/maintenance', body)).maint; ctx.menu(); };
  if (ctx.maint?.on) { if (await ask({ title: '恢复开放？', body: '顾客马上就能看到网站、下单', ok: '恢复', cancel: '先不' })) try { await put1({ on: false }); toast('网站已恢复'); } catch (e) { fail(e); } return; }
  panel({ title: '一键维护', data: { text: ctx.maint?.text || '' }, saveText: '开始维护', body: (p) => html`<p class="hint">打开后，主页和商店都换成“网站升级中”，会显示已经升级了多久，顾客不能下单。已经下好的订单不受影响，后台取货照常。</p>${field('告诉顾客的话（选填）', html`<textarea name="text" maxlength="200" placeholder="例如 预计今晚 10 点恢复。已经下好的订单照常取货">${p.text}</textarea>`)}`,
    async save(p) { await put1({ on: true, text: p.text }); document.cookie = 'peek=; Path=/; Max-Age=0';
      // 不带登录信息去打开一次主页，确认顾客看到的真是维护页
      const r = await fetch('/', { credentials: 'omit', cache: 'no-store' }).catch(() => null);
      if (r && r.status !== 503) toast('已进入维护，但前面的 CDN 还在给旧页面，去 CDN 后台清一下缓存', true); else toast('已进入维护，顾客看到的已经是维护页'); } });
}
let last = '', leaving = false, back = ['back_forward', 'reload'].includes(performance.getEntriesByType('navigation')[0]?.type) || /\/manage/.test(document.referrer); const spots = new Map(); stay('spots', () => { if (last) spots.set(last, scrollY); return [...spots]; }, (x) => { for (const [k, y] of x) spots.set(k, y); });
addEventListener('popstate', () => { back = true; });
function render() {
  if (location.hash.length > 2 && where() !== route().a) history.replaceState(history.state, '', '#/orders'); // 没有这一页、或者现在不该看的：真的回到订单页，不然列表认不出自己在哪一页
  const { b } = route(), a = where();
  ctx.menu();
  if (a === 'products' && last === 'products' && goods.list.length) { if (b) editProduct(b); else $('dialog.panel')?.close(); return; }
  $$('dialog.panel, dialog.pop').forEach((d) => d.remove()); // 换页（包括按返回）时，上一页的弹窗不留着
  if (last === 'media') leaveMedia();
  if (last) spots.set(last, scrollY); const y = back ? spots.get(a) || 0 : 0; back = false; last = a; scrollTo(0, 0);
  PAGES[a][3](b); if (y) { let n = 0; const go = () => { if (document.documentElement.scrollHeight - innerHeight >= y - 4 || ++n > 40) return scrollTo(0, y); setTimeout(go, 50); }; go(); } // 按返回回来的，停在刚才看的地方
}
addEventListener('hashchange', () => { $('#menu').classList.remove('open'); render(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#menu').classList.remove('open'); });
addEventListener('leaving', () => { leaving = true; });
addEventListener('beforeunload', (e) => { if (!leaving && (uploading() || dirty() || writing() || trDirty())) e.preventDefault(); });

/* ---------- 实时 ---------- */
/** 商品、展会列表换成最新的 */
let missed = false;
function relist() { missed = false; const a = route().a; if (a === 'products') loadProducts().then(drawProducts).catch(() => {}); else if (a === 'events' && !route().b?.startsWith('code')) pageEvents(); } // 正在打印摊位码的不打扰
addEventListener('till-closed', () => { if (missed) setTimeout(relist, 30); if (ctx.me) loadOrders(); });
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
    if ((ctx.me.events && !ctx.me.events.includes(d.event)) || (stand() && stand().event !== d.event)) return; // 取货员只管自己的展会
    if (d.isNew) { fresh.add(d.id); audio.beep(); if (where() !== 'orders') toast('新订单', false, { label: '查看', run: () => { location.hash = '#/orders'; } }); setTimeout(() => fresh.delete(d.id), 60000); }
    liveOrders();
    if (route().a === 'stats' && !statTimer) statTimer = setTimeout(() => { statTimer = 0; if (route().a === 'stats') pageStats(true); }, 1500);
  });
  es.addEventListener('people', people);
  es.addEventListener('catalog', () => { boothFresh(); if ($('dialog[open], [data-held]')) missed = true; else relist(); });
  es.addEventListener('feedback', () => { if (can('admin')) refreshFeedback(); });
}
setInterval(() => { if (!document.hidden && !up) { loadOrders(); if (es?.readyState === 2) connect(); } }, 15000); // 长连接不通时改为轮询
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx.me) refresh(); });

addEventListener('online', () => { if (ctx.me) loadOrders(); });
addEventListener('offline', () => { if (ctx.me) loadOrders(); });
fonts(); offline();
const start = () => api('GET', '/api/admin/me').then(async ({ user, askPay }) => {
  ctx.me = user; ctx.askPay = askPay; store.set('askPay', askPay);
  if (user.mustChange) return forceChange(user);
  if (can('admin') || stand()) { const s = await api('GET', '/api/admin/settings'); ctx.site = s.site; ctx.feedback = s.feedback; ctx.mail = s.mail; ctx.maint = s.maint; ctx.img = s.img; ctx.pause = s.pause; } else ctx.site = (await rawApi('GET', '/api/site')).site;
  render(); connect(); keepPush(); if (store.get('standOver')) { toast(`「${store.get('standOver')}」结束了，已经切回来`); store.del('standOver'); } if (stand()) loadEvents().catch(() => {}); // 核对一下这场还在不在
  if (where() !== 'orders') loadOrders();
  if (stand()) return; // 正在摆摊，不弹别的
  if (user.nudge) nudge(); else setTimeout(askMail, 600);
}).catch((e) => {
  const a = read();
  if (!lost(e) || !a.me) return fail(e);
  if (!ctx.me) { ctx.me = a.me; ctx.askPay = store.get('askPay', true); ctx.site = a.site; render(); } // 没网时刷新了页面：先用本机名单干活，连上再换回来
  setTimeout(() => (navigator.onLine ? start() : addEventListener('online', start, { once: true })), 5000);
});
start();
