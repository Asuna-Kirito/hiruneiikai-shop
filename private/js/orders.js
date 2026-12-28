/* 订单：查码、核销、撤回、取消、筛选、导出。取货员只看得到自己的展会。手机上右滑取货、左滑取消 */
import { $, $$, html, icon, put, raw, when, yuan } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { api, can, ctx, eventBox, fail, loadEvents, none, opts, panel, RANGES, rangeBox, route, span, sw, view } from '/admin/js/core.js';
import { audio } from '/admin/js/sound.js';
import { goods, loadProducts } from '/admin/js/products.js';
import { flush, keepList, lost, note, printList, queued, search, unnote } from '/admin/js/away.js';

const STATUS = { pending: '待取', picked_up: '已取', cancelled: '已取消' };
let filter = { q: '', status: 'pending', range: 'all', from: '', to: '', sort: 'new', product: '', event: '', page: 1 };
/** 正在用本机留的名单（断网，或者网慢到半天没回应） */
let away = false;
const touchy = matchMedia('(hover: none)').matches;
let rows = [], info = { total: 0, sum: 0, pages: 0 }, seq = 0, waiting = false;
export const fresh = new Set();
const sel = new Set(), logs = new Set(); // 勾选的、展开了记录的

function query(csv) {
  const f = filter, q = f.q.trim(), [from, to] = span(f);
  // 输入号码时在全部状态和时间里找，避免“明明有却搜不到”
  const p = q ? { q, event: f.event } : { status: f.status, from, to, product: f.product, event: f.event };
  return new URLSearchParams(Object.entries({ ...p, sort: f.sort, page: csv ? '' : f.page }).filter(([, v]) => v));
}
export async function pageOrders() {
  put(view, html`<div class="head"><h1>订单</h1>${can('admin') && sw('open', ctx.site.acceptingOrders !== false, '接单')}${can('lead') && html`<a class="ico" id="csv" href="#" download aria-label="导出表格" title="导出当前筛选">${icon('save')}</a>`}<button class="ico" data-act="o-print" aria-label="打印待取清单" title="打印待取清单，断网时照着发货">${icon('slip')}</button><button class="ico" data-act="sound" aria-label="提示音" title="新订单响铃" aria-pressed="${String(audio.on)}">${icon(audio.on ? 'bell' : 'mute')}</button></div>
    <div class="codebox"><input id="q" inputmode="search" placeholder="取件码、订单号、邮箱" aria-label="取件码、订单号或邮箱" autocomplete="off" value="${filter.q}"><button class="ico" data-act="q-clear" aria-label="清空">${icon('x')}</button></div>
    <div class="bar"><div class="seg">${[...Object.entries(STATUS), ['', '全部']].map(([k, v]) => html`<button data-act="seg" data-s="${k}" aria-pressed="${String(k === filter.status)}">${v}</button>`)}</div><div class="stat" id="stats"></div></div>
    <div class="filters" id="filters"></div><div id="away"></div><div id="pill" style="display:contents"></div><div id="list"></div><div id="bulk"></div>`);
  let t;
  $('#q').oninput = (e) => { filter.q = e.target.value; filter.page = 1; clearTimeout(t); t = setTimeout(loadOrders, /^\d{4}$/.test(filter.q.trim()) ? 0 : 220); };
  if (matchMedia('(pointer: fine)').matches) $('#q').focus();
  if ($('#csv')) $('#csv').onclick = (e) => { e.currentTarget.href = '/api/admin/orders.csv?' + query(true); };
  $('#filters').onchange = (e) => { const k = e.target.dataset.r; if (!k) return; filter[k] = e.target.value; filter.page = 1; sel.clear(); if (k === 'range') drawFilters(); loadOrders(); };
  if ($('[name=open]')) $('[name=open]').onchange = async (e) => {
    const on = e.target.checked;
    try { await api('PUT', '/api/admin/accepting', { on }); ctx.site.acceptingOrders = on; toast(on ? '开始接单' : '全部展会已暂停接单'); } catch (x) { e.target.checked = !on; fail(x); }
  };
  drawFilters();
  Promise.all([loadEvents(), can('admin') && !goods.list.length && loadProducts()]).then(drawFilters).catch(() => {});
  loadOrders();
}
function drawFilters() {
  if (!$('#filters')) return;
  put($('#filters'), html`${ctx.events.length > 1 && eventBox(filter.event)}${rangeBox(filter, Object.keys(RANGES))}${can('admin') && html`<select data-r="product" aria-label="商品">${opts([['', '全部商品'], ...goods.list.map((p) => [p.id, p.name])], filter.product)}</select>`}<select data-r="sort" aria-label="排序">${opts([['new', '最新'], ['old', '最早'], ['high', '金额高'], ['low', '金额低']], filter.sort)}</select>`);
}
export async function loadOrders() {
  const my = ++seq, slow = setTimeout(() => { if (my === seq) local(); }, 4000); // 四秒没回应就先看本机名单，顾客在等
  if (!navigator.onLine) local();
  try {
    const r = await api('GET', '/api/admin/orders?' + query());
    clearTimeout(slow);
    if (my !== seq) return;
    if (away) { away = false; put($('#away'), ''); }
    if (queued() && await flush()) return loadOrders();
    keepList();
    if (r.pages && filter.page > r.pages) { filter.page = r.pages; return loadOrders(); }
    waiting = false; if ($('#pill')) put($('#pill'), '');
    rows = r.orders; info = r; ctx.pending = r.stats.pending; ctx.menu();
    if (route().a === 'orders') draw();
  } catch (e) { clearTimeout(slow); if (my === seq) { if (lost(e)) local(); else fail(e); } }
}
/** 断网：用本机名单画。只能查待取的、点取货 */
function local() {
  const r = search({ q: filter.q, event: filter.event });
  if (!r.at || route().a !== 'orders') return;
  away = true; rows = r.rows.slice(0, 60); sel.clear();
  info = { total: r.rows.length, pages: 1, page: 1, stats: { pending: r.left, today: '–' } }; ctx.pending = r.left; ctx.menu();
  put($('#away'), html`<p class="away" role="status"><b>${icon('slip')}连不上网，正在用本机名单</b><span>截至 ${when(r.at).slice(5)}，之后的新订单看不到。照常点取货${queued() ? `，已记下 ${queued()} 笔` : ''}，恢复后自动同步。</span></p>`);
  draw();
}
function draw() {
  const s = info.stats;
  put($('#stats'), html`<span>待取<b>${s.pending}</b></span><span>今日<b>${s.today}</b></span>${s.todayPicked !== undefined && html`<span>今日已取<b>${yuan(s.todayPicked)}</b></span>`}`);
  // 不同展会、不同时间可能有相同的码，待取的排最前
  const list = filter.q.trim() ? [...rows].sort((a, b) => (b.status === 'pending') - (a.status === 'pending')) : rows, many = ctx.events.length > 1;
  for (const id of sel) if (!rows.some((o) => o.id === id && o.status === 'pending')) sel.delete(id);
  put($('#list'), list.length ? html`<p class="mute count">${touchy && filter.status !== 'cancelled' && html`<span class="how">${filter.status === 'picked_up' ? '右滑撤回' : can('lead') && !away ? '右滑取货，左滑取消' : '右滑取货'}</span>`}${info.total} 笔${info.sum !== undefined && `，共 ${yuan(info.sum)}`}</p><div class="cards">${list.map((o) => card(o, many))}</div>
    ${info.pages > 1 && html`<div class="pager"><button class="ico" data-act="page" data-d="-1" aria-label="上一页" ${raw(info.page <= 1 ? 'disabled' : '')}>${icon('left')}</button><span class="num">${info.page} / ${info.pages}</span><button class="ico" data-act="page" data-d="1" aria-label="下一页" ${raw(info.page >= info.pages ? 'disabled' : '')}>${icon('right')}</button></div>`}`
    : none(filter.q.trim() ? '没有找到' : '暂无订单'));
  $('#list').classList.toggle('can-cancel', can('lead') && !away);
  put($('#bulk'), sel.size ? html`<div class="bulk"><b class="num">${sel.size}</b><button class="btn soft sm" data-act="sel-src">选同来源</button><button class="btn warn sm" data-act="bulk">批量取消</button><button class="ico" data-act="sel-none" aria-label="取消选择">${icon('x')}</button></div>` : '');
}
const card = (o, many) => { const p = o.status === 'pending', boss = can('lead') && !away, n = o.items.reduce((s, i) => s + i.qty, 0); return html`<article data-id="${o.id}" class="card ${o.status} ${fresh.has(o.id) ? 'new' : ''} ${sel.has(o.id) ? 'sel' : ''}"><header>${p && can('admin') && !away && html`<label class="pick"><input type="checkbox" data-act="o-sel" data-id="${o.id}" aria-label="选中 ${o.pickupCode}" ${raw(sel.has(o.id) ? 'checked' : '')}></label>`}<span class="num c">${o.pickupCode}</span><span>${o.customerLabel}${!p && html`<br>${o.cancelBy === 'expired' ? '超时取消' : STATUS[o.status]}`}</span>${p && boss && html`<button class="ico" data-act="o-cancel" data-id="${o.id}" aria-label="取消订单">${icon('trash')}</button>`}</header>
    ${many && html`<p class="at-event">${o.event?.name}</p>`}<ul>${o.items.map((i) => html`<li><span>${i.name} <span class="mute">${i.spec}</span></span><b>×${i.qty}</b>${p && boss && html`<button class="gone" data-act="o-gone" data-id="${o.id}" data-sku="${i.skuId}">没货</button>`}</li>`)}</ul>${o.note && html`<p class="note">${o.note}</p>`}
    <footer><span class="num">${yuan(o.totalAmount)}<small>${n} 件</small></span>${p ? html`<button class="btn" data-act="o-pickup" data-id="${o.id}">${icon('check')}${o.totalAmount ? '收款取货' : '取货'}</button>` : o.status === 'picked_up' && html`<button class="btn soft sm" data-act="o-undo" data-id="${o.id}">撤回</button>`}</footer>
    <small>${o.orderNo}　${when(o.createdAt).slice(5)}${o.pickedUpAt && html` 取于 ${when(o.pickedUpAt).slice(5)}`}${p && o.version > 1 && '　改过单'}${o.email && html`<br><span class="sel">${o.email}</span>`}${o.source && html`　来源 ${o.source}`}</small>${o.log?.length > 0 && html`<div class="hist"><button data-act="o-log" data-id="${o.id}" aria-expanded="${String(logs.has(o.id))}">记录 ${o.log.length}${icon('down')}</button>${logs.has(o.id) && html`<ol>${o.log.map((l) => html`<li><time>${when(l.at).slice(5)}</time><b>${l.who || '系统'}</b><span>${l.action}${l.detail && html`<small>${l.detail}</small>`}</span></li>`)}</ol>`}</div>`}</article>`; };

/** 选个原因或自己写一句，顾客会在订单里看到；开了邮箱服务还会发邮件 */
function reason({ title, tip, chips, check = '', ok, run }) {
  panel({ title, data: { note: chips[0], soldOut: !!check }, saveText: ok,
    body: (p) => html`<p class="hint">${tip}顾客会在「我的订单」里看到你写的话${ctx.mail ? '，也会收到邮件' : ''}。</p><div class="why">${chips.map((c) => html`<button type="button" class="btn soft sm" data-why="${c}">${c}</button>`)}</div><label class="f">告诉顾客<textarea name="note" maxlength="100">${p.note}</textarea></label>${check && sw('soldOut', true, check)}`,
    setup(d, p) { d.addEventListener('click', (e) => { const c = e.target.closest('[data-why]')?.dataset.why; if (c) { p.note = c; $('[name=note]', d).value = c; } }); },
    save: (p) => run(p.note, p.soldOut) });
}
const row = (b) => rows.find((o) => o.id === Number(b.dataset.id));
async function undo(id) {
  try { const r = await api('POST', `/api/admin/orders/${id}/undo-pickup`, {}); toast(r.codeChanged ? `已撤回，新取件码 ${r.order.pickupCode}` : '已撤回', r.codeChanged); } catch (e) { fail(e); }
  await loadOrders();
}
export const orderActs = {
  'o-log'(b) { const id = Number(b.dataset.id); if (!logs.delete(id)) logs.add(id); draw(); },
  'o-print': (b) => busy(b, () => printList(filter.event)),
  seg(b) { filter = { ...filter, q: '', status: b.dataset.s, page: 1 }; sel.clear(); $('#q').value = ''; $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); loadOrders(); },
  'q-clear'() { filter.q = ''; filter.page = 1; $('#q').value = ''; $('#q').focus(); loadOrders(); },
  sound(b) { audio.toggle(); put(b, icon(audio.on ? 'bell' : 'mute')); toast(audio.on ? '新订单会响铃' : '已静音'); },
  fresh: () => loadOrders(),
  page(b) { filter.page += Number(b.dataset.d); scrollTo(0, 0); loadOrders(); },
  'o-sel'(b) { const id = Number(b.dataset.id); if (b.checked) sel.add(id); else sel.delete(id); draw(); },
  'sel-none'() { sel.clear(); draw(); },
  'sel-src'() { const src = new Set(rows.filter((o) => sel.has(o.id)).map((o) => o.source)); for (const o of rows) if (o.status === 'pending' && src.has(o.source)) sel.add(o.id); draw(); },
  async bulk(b) {
    if (!(await ask({ title: `取消这 ${sel.size} 笔？`, body: '不能恢复，库存会退回', ok: '全部取消', cancel: '保留', danger: true }))) return;
    await busy(b, () => api('POST', '/api/admin/orders/bulk-cancel', { ids: [...sel] }).then((r) => { toast(`已取消 ${r.cancelled} 笔`); sel.clear(); }).catch(fail));
    loadOrders();
  },
  'o-pickup': (b) => busy(b, async () => {
    const o = row(b), later = () => {
      note(o); local();
      toast(`${o.pickupCode} 已取货，先记在本机`, false, { label: '撤回', run: () => { unnote(o.id); loadOrders(); } });
      if (filter.q) orderActs['q-clear']();
    };
    if (away) return later();
    try {
      // 六秒没回应就先记下，不让顾客干等。其实已经交成功的话，补交时会认出来
      await Promise.race([api('POST', `/api/admin/orders/${o.id}/pickup`, { version: o.version }), new Promise((_, no) => setTimeout(() => no({ code: 'NETWORK' }), 6000))]);
      toast(`${o.pickupCode} 已取货`, false, { label: '撤回', run: () => undo(o.id) });
      if (filter.q) orderActs['q-clear']();
    } catch (e) { if (lost(e)) return later(); fail(e); }
    await loadOrders();
  }),
  'o-undo': (b) => busy(b, () => undo(Number(b.dataset.id))),
  'o-cancel'(b) {
    const o = row(b);
    reason({ title: `取消 ${o.pickupCode}`, tip: '整笔取消，不能恢复，库存会退回。', chips: ['没货了', '摊位有变动', '重复下单', '联系不上'], ok: '取消订单', run: async (note) => { await api('POST', `/api/admin/orders/${o.id}/cancel`, { note }); toast('已取消'); loadOrders(); } });
  },
  /** 只有其中一件没货：拿掉它，其余照常取 */
  'o-gone'(b) {
    const o = row(b), i = o.items.find((x) => x.skuId === Number(b.dataset.sku)), last = o.items.every((x) => x.skuId === i.skuId);
    reason({ title: `${i.name} ${i.spec} 没货`, tip: last ? '这笔订单只有这一件，拿掉后整笔取消。' : '从这笔订单里拿掉，金额自动重算，其余照常取。', chips: ['没货了', '有瑕疵', '改为网购'], check: '这一场标成售罄，别人不能再下单', ok: '拿掉',
      run: async (note, soldOut) => { await api('POST', `/api/admin/orders/${o.id}/remove-item`, { skuId: i.skuId, note, soldOut, version: o.version }); toast('已拿掉，顾客那边会看到'); loadOrders(); } });
  },
};

/* 手正放在列表上时不自动重排，否则卡片一挪就点成别人的单；先挂个提示，手移开或点它再刷新 */
let over = false, touchUntil = 0, timer = 0;
const settle = () => { if (waiting && !over && Date.now() >= touchUntil) loadOrders(); };
/** 高峰期一秒来好几单，合并成最多每 400 毫秒刷新一次 */
export const liveOrders = () => { timer ||= setTimeout(() => {
  timer = 0;
  if (route().a === 'orders' && (over || Date.now() < touchUntil)) { waiting = true; put($('#pill'), html`<button class="btn sm gold pill" data-act="fresh">${icon('bell')}有新变化</button>`); } else loadOrders();
}, 400); };
document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const was = over; over = !!e.target.closest?.('#list .card'); if (was && !over) settle(); }, { passive: true });
document.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && e.target.closest?.('#list')) { touchUntil = Date.now() + 2500; setTimeout(settle, 2600); } }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { over = false; settle(); });

/* ---------- 滑动：右滑取货（已取的右滑是撤回），左滑取消。只认手指横着划，竖着划照常滚动 ---------- */
const FAR = 108; // 划过这么远才算数，没到就弹回
let drag = null;
const back = (el) => { el.style.transition = 'transform .25s cubic-bezier(.34, 1.4, .64, 1)'; el.style.transform = ''; delete el.dataset.go; setTimeout(() => { el.style.transition = ''; }, 260); };
document.addEventListener('pointerdown', (e) => {
  const el = e.pointerType !== 'mouse' && e.isPrimary && e.target.closest?.('#list .card');
  drag = el && !e.target.closest('input, .hist') ? { el, x: e.clientX, y: e.clientY, d: 0, on: false } : null;
}, { passive: true });
document.addEventListener('pointermove', (e) => {
  if (!drag || !e.isPrimary) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y, { el } = drag;
  if (!drag.on) { if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } if (Math.abs(dx) < 14) return; drag.on = true; }
  const right = !!$('[data-act=o-pickup], [data-act=o-undo]', el), left = !!$('[data-act=o-cancel]', el);
  drag.d = dx > 0 ? (right ? dx : dx * .15) : left ? dx : dx * .15; // 没有对应操作的方向只能拽动一点
  el.style.transform = `translateX(${drag.d}px)`;
  const go = drag.d > FAR ? 'right' : drag.d < -FAR ? 'left' : '';
  if (go !== (el.dataset.go || '')) { if (go) { el.dataset.go = go; navigator.vibrate?.(12); } else delete el.dataset.go; }
}, { passive: true });
const release = (e) => {
  if (!drag) return;
  const { el, d, on } = drag; drag = null;
  if (!on) return;
  const eat = (c) => { c.stopPropagation(); c.preventDefault(); }; // 滑完手指底下正好是按钮，那一下不算点
  addEventListener('click', eat, true); setTimeout(() => removeEventListener('click', eat, true), 80);
  if (e.type === 'pointercancel' || Math.abs(d) < FAR) return back(el);
  const b = $(d > 0 ? '[data-act=o-pickup], [data-act=o-undo]' : '[data-act=o-cancel]', el);
  if (!b) return back(el);
  if (d < 0) { back(el); return orderActs['o-cancel'](b); } // 取消要选原因，先弹回再打开
  el.style.transition = 'transform .2s ease-in, opacity .2s'; el.style.transform = 'translateX(110%)'; el.style.opacity = '0';
  orderActs[b.dataset.act](b)?.finally?.(() => { if (el.isConnected) { el.style.opacity = ''; back(el); } });
};
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, release);
