/* 商店主体：取货/网购切换、选展会、分类搜索排序、商品格、页码 */
import { $, $$, cost, html, icon, put, raw } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { swap } from '/js/lib/motion.js';
import { hd } from '/js/lib/site.js';
import { eventDays, eventPlace, linksOf, soldOut, tile } from '/js/lib/goods.js';
import { countOf, event, FAV, getEditing, getFav, inMode, keepFilter, onCart, product, S, setEvent } from '/js/shop/state.js';
import { close, empty, fill, go, page, title } from '/js/shop/sheet.js';
import { drawSteps, step } from '/js/shop/steps.js';

const SIZE = 20, SORTS = { '': '推荐', new: '最新', low: '价格低', high: '价格高' };
const view = $('#view');
let openSpec = 0, city = '', shown = ''; // shown：上次画的是哪一批，变了才播动画

/* ---------- 头部 ---------- */
export function drawHead() {
  const e = event(), edit = getEditing(), multi = S.events.length > 1 && !edit, choosing = S.mode === 'pickup' && S.products && !e; // 还没选展会时，分类和搜索没有意义
  if (!$('.hd', $('#band'))) { put($('#band'), html`${hd('商店', 'SHOP')}<a class="btn mine-open" href="#/orders">${icon('slip')}我的订单</a>`); $('.hd', $('#band')).classList.add('in'); }
  const el = document.activeElement?.id === 'q' ? document.activeElement : null;
  if (el) return drawChips();
  put($('#tools'), html`<div class="seg" role="tablist">${[['pickup', '现场取货'], ['online', '网购']].map(([k, n]) => html`<button role="tab" data-act="mode" data-m="${k}" aria-selected="${String(S.mode === k)}" ${raw(edit && k !== 'pickup' ? 'disabled' : '')}>${n}</button>`)}</div>
    ${S.mode === 'pickup' && e && html`<${raw(multi ? 'button data-act="events"' : 'div')} class="place">${icon('pin')}<span><b>${e.name}</b><small>${[eventDays(e), eventPlace(e)].filter(Boolean).join('　')}</small></span>${multi && html`<em>换一场</em>`}</${raw(multi ? 'button' : 'div')}>`}
    ${choosing ? '' : html`<div class="chips" id="chips"></div>
    <label class="find">${icon('search')}<input id="q" type="search" value="${S.q}" placeholder="搜索" aria-label="搜索" enterkeyhint="search" autocomplete="off"></label>
    <select class="sort" id="sort" aria-label="排序">${Object.entries(SORTS).map(([k, v]) => html`<option value="${k}" ${raw(k === S.sort ? 'selected' : '')}>${v}</option>`)}</select>`}`);
  if (!choosing) drawChips();
}
function drawChips() {
  const cats = [...new Set((S.products || []).filter(inMode).map((p) => p.category).filter(Boolean))];
  if (S.cat && S.cat !== FAV && S.products && !cats.includes(S.cat)) S.cat = '';
  put($('#chips'), html`${['', ...cats].map((c) => html`<button class="chip" data-act="cat" data-c="${c}" aria-pressed="${String(c === S.cat)}">${c || '全部'}</button>`)}<button class="chip" data-act="cat" data-c="${FAV}" aria-pressed="${String(S.cat === FAV)}">${icon('heart')}喜欢</button>`);
}

/* ---------- 选展会 ---------- */
const cities = () => [...new Set(S.events.map((e) => e.city).filter(Boolean))];
function pickEvent() {
  const cs = cities();
  if (city && !cs.includes(city)) city = '';
  return html`${cs.length > 1 && html`<div class="chips">${['', ...cs].map((c) => html`<button class="chip" data-act="city" data-c="${c}" aria-pressed="${String(c === city)}">${c || '全部城市'}</button>`)}</div>`}
    <ul class="shows">${S.events.filter((e) => !city || e.city === city).map((e) => html`<li><button data-act="pick-event" data-id="${e.id}" class="${e.id === S.event ? 'on' : ''}"><span class="num">${eventDays(e) || '待定'}</span><b>${e.name}</b><span>${eventPlace(e)}</span>${e.hours && html`<span>${e.hours}</span>`}${e.note && html`<small>${e.note}</small>`}${!e.accepting && html`<em>暂停接单</em>`}</button></li>`)}</ul>`;
}
page('events', 'mid', () => { title('在哪儿取货'); fill(pickEvent()); });

/* ---------- 商品格 ---------- */
function extra(p, fav) {
  const like = html`<button class="fav" data-act="fav" data-id="${p.id}" aria-pressed="${String(fav.has(p.id))}" aria-label="喜欢 ${p.name}">${icon('heart')}</button>`;
  if (S.mode === 'online') return html`${like}<div class="buys">${linksOf(p).map((l) => html`<button class="buy ${l.kind}" data-leave="${l.url}" data-name="${l.name}" data-kind="${l.kind}">${l.name}</button>`)}</div>`;
  if (soldOut(p, S.event)) return like;
  if (p.skus.length === 1) return html`${like}<div class="quick">${step(p.skus[0].id, p.name)}</div>`;
  return html`${like}<div class="quick"><button class="spec" data-act="spec" data-id="${p.id}" aria-expanded="${String(openSpec === p.id)}"></button></div>${openSpec === p.id && html`<div class="specs">${specs(p)}</div>`}`;
}
const specs = (p) => html`<ul>${p.skus.map((s) => html`<li><span>${s.specName}<b class="num">${cost(s.price)}</b></span>${step(s.id, `${p.name} ${s.specName}`)}</li>`)}</ul><button class="ico" data-act="spec" data-id="${p.id}" aria-label="收起规格">${icon('x')}</button>`;
const card = (p, fav = new Set(getFav())) => tile(p, { out: S.mode === 'pickup' && soldOut(p, S.event), extra: extra(p, fav), href: '#/p/' + p.id });
function drawSpecs() { // 多规格的按钮上显示这件商品一共加了几件
  for (const b of $$('.spec', view)) { const n = countOf(Number(b.dataset.id)); if (b.dataset.n === String(n)) continue; b.dataset.n = n; put(b, html`选规格${n > 0 && html`<span class="dot">${n}</span>`}`); }
}
onCart(drawSpecs);

function matches() {
  const k = S.q.trim().toLowerCase(), fav = new Set(getFav()), low = (p) => Math.min(...p.skus.map((s) => s.price));
  const hit = S.products.filter((p) => inMode(p) && (!S.cat || (S.cat === FAV ? fav.has(p.id) : p.category === S.cat)) && (!k || (p.name + ' ' + p.category + ' ' + p.skus.map((s) => s.specName).join(' ')).toLowerCase().includes(k)));
  const by = { new: (a, b) => b.createdAt - a.createdAt || b.id - a.id, low: (a, b) => low(a) - low(b), high: (a, b) => low(b) - low(a) }[S.sort];
  if (by) hit.sort(by);
  if (S.mode === 'pickup') hit.sort((a, b) => soldOut(a, S.event) - soldOut(b, S.event)); // 售罄的排最后
  return hit;
}
function pager(n) {
  if (n < 2) return '';
  const l = [...new Set([1, S.page - 1, S.page, S.page + 1, n])].filter((x) => x >= 1 && x <= n).sort((a, b) => a - b), out = [];
  l.forEach((x, i) => { if (i && x - l[i - 1] === 2) out.push(x - 1); else if (i && x - l[i - 1] > 2) out.push(0); out.push(x); });
  return html`<nav class="pager" aria-label="页码"><button class="ico" data-act="page" data-p="${S.page - 1}" aria-label="上一页" ${raw(S.page <= 1 ? 'disabled' : '')}>${icon('left')}</button>${out.map((x) => (x ? html`<button class="num" data-act="page" data-p="${x}" ${raw(x === S.page ? 'aria-current="page"' : '')}>${x}</button>` : html`<i>…</i>`))}<button class="ico" data-act="page" data-p="${S.page + 1}" aria-label="下一页" ${raw(S.page >= n ? 'disabled' : '')}>${icon('right')}</button>${n > 5 && html`<form id="jump"><input inputmode="numeric" maxlength="3" aria-label="跳到第几页" placeholder="${S.page}"><button class="btn sm soft">跳转</button></form>`}</nav>`;
}
export function drawList(dir = 1) {
  keepFilter(); drawHead();
  if (!S.products) return put(view, S.failed ? empty(S.failed, html`<button class="btn" data-act="reload">重试</button>`) : html`<div class="grid" aria-busy="true">${Array(10).fill(html`<div class="ghost"></div>`)}</div>`);
  if (S.mode === 'pickup' && !event()) {
    if (getEditing()) return put(view, empty('这场已经结束，不能再加商品'));
    if (S.event && S.events.length) setEvent(0); // 上次选的那场结束了
    if (S.events.length) { shown = 'events'; put(view, html`<h2 class="ask-h">在哪儿取货？</h2>${pickEvent()}`); return swap($$('.shows li', view), dir); }
    return put(view, empty('最近没有展会', html`<button class="btn" data-act="mode" data-m="online">去网购</button>`));
  }
  const hit = matches(), pages = Math.max(1, Math.ceil(hit.length / SIZE)), fav = new Set(getFav());
  S.page = Math.min(Math.max(1, S.page), pages);
  const now = hit.slice((S.page - 1) * SIZE, S.page * SIZE), key = [S.mode, S.event, S.cat, S.sort, S.page].join();
  if (!now.some((p) => p.id === openSpec)) openSpec = 0;
  const some = S.products.some(inMode);
  put(view, now.length ? html`<div class="grid" id="list">${now.map((p) => card(p, fav))}</div>${pager(pages)}`
    : empty(!some ? (S.mode === 'online' ? '网店还没上架' : '这场还没上架') : S.cat === FAV && !S.q ? '还没有喜欢的' : '没有找到', !some ? '' : html`<button class="btn soft" data-act="clear">清空条件</button>`));
  drawSteps(view); drawSpecs();
  if (shown !== key) { shown = key; swap($$('#list .tile'), dir); }
}
/** 只换受影响的几格，别处不动 */
export function redraw(products) {
  for (const p of products) for (const t of $$(`#list .tile[data-pid="${p.id}"]`)) { const n = document.createElement('div'); put(n, card(p)); t.replaceWith(n.firstElementChild); }
  drawSteps(view); drawSpecs();
}
const toTop = () => { const y = view.getBoundingClientRect().top + scrollY - $('#shead').offsetHeight - 80; if (scrollY > y) scrollTo({ top: Math.max(0, y), behavior: 'instant' }); };
export const goPage = (n) => { const dir = n < S.page ? -1 : 1; S.page = n; drawList(dir); toTop(); };

export const listActs = {
  mode(b) { if (b.dataset.m === S.mode) return; const dir = b.dataset.m === 'online' ? 1 : -1; S.mode = b.dataset.m; S.page = 1; S.cat = ''; openSpec = 0; drawList(dir); toTop(); },
  events: () => go('#/events'),
  city(b) { city = b.dataset.c; if ($('#sheet').open) fill(pickEvent()); else { shown = ''; drawList(); } },
  'pick-event'(b) { setEvent(Number(b.dataset.id)); S.cat = ''; if ($('#sheet').open) close(); drawList(); scrollTo({ top: 0, behavior: 'instant' }); },
  cat(b) { S.cat = b.dataset.c; S.page = 1; drawList(); toTop(); },
  clear() { S.cat = ''; S.q = ''; S.page = 1; drawList(); },
  page: (b) => goPage(Number(b.dataset.p)),
  spec(b) {
    const id = Number(b.dataset.id), was = openSpec;
    openSpec = was === id ? 0 : id;
    redraw([was, id].filter((x, i, l) => x && l.indexOf(x) === i).map(product).filter(Boolean));
    $(openSpec ? `.tile[data-pid="${id}"] .specs button` : `.spec[data-id="${id}"]`)?.focus({ preventScroll: true });
  },
  fav(b) {
    const id = Number(b.dataset.id), l = getFav(), on = !l.includes(id);
    store.set('fav', on ? [id, ...l].slice(0, 300) : l.filter((x) => x !== id));
    b.setAttribute('aria-pressed', String(on));
    if (!on && S.cat === FAV) drawList();
  },
};
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { S.q = e.target.value; S.page = 1; shown = ''; drawList(); }
  if (e.target.id === 'sort') { S.sort = e.target.value; S.page = 1; drawList(); }
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'jump') return;
  e.preventDefault();
  const n = Number($('input', e.target).value);
  if (n > 0) goPage(n);
});
document.addEventListener('pointerdown', (e) => { if (openSpec && !e.target.closest('.tile, .cart, .toast')) { const p = product(openSpec); openSpec = 0; if (p) redraw([p]); } }); // 点别处收起规格
