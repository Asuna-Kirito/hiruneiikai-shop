/* 订单：一行一笔，点开看细节。查码、核销、撤回、取消、归档、导出。取货员只看得到自己的展会。手机上左滑取货、右滑取消 */
import { $, $$, html, icon, patch, put, raw, when, yuan } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { api, can, ctx, eventBox, fail, loadEvents, none, opts, pagerBox, panel, RANGES, rangeBox, route, span, stand, sw, view, stay } from '/admin/js/core.js';
import { alertOn } from '/admin/js/push.js';
import { PAY, pickPay } from '/admin/js/booth.js';
import { billLines, byProduct } from '/js/lib/goods.js';
import { goods, loadProducts } from '/admin/js/products.js';
import { flush, keepList, lost, note, printList, queued, search, unnote } from '/admin/js/away.js';

const STATUS = { pending: '待取', picked_up: '已取', cancelled: '已取消' }, TABS = { ...STATUS, '': '全部', box: '归档' };
let filter = { q: '', status: 'pending', range: 'all', from: '', to: '', sort: 'new', product: '', event: '', page: 1 };
stay('orders', () => filter, (x) => { Object.assign(filter, x); });
/** 正在用本机留的名单（断网，或者网慢到半天没回应） */
let away = false;
const touchy = matchMedia('(hover: none)').matches;
let rows = [], outs = [], info = { total: 0, sum: 0, pages: 0 }, seq = 0, waiting = false;
export const fresh = new Set();
const sel = new Set(), wide = new Set(), shut = new Set(); // 勾选的、点开了细节的、自动展开后又收起的
const boxed = () => filter.status === 'box' && !filter.q.trim();

function query(csv) {
  const f = filter, q = f.q.trim(), [from, to] = span(f); if (stand()) f.event = String(stand().event);
  // 输入号码时在全部状态和时间里找，避免“明明有却搜不到”
  const p = q ? { q, event: f.event } : { ...(f.status === 'box' ? { shelf: '1' } : { status: f.status, shelf: '0' }), from, to, product: f.product, event: f.event };
  return new URLSearchParams(Object.entries({ ...p, sort: f.sort, page: csv ? '' : f.page }).filter(([, v]) => v));
}
export async function pageOrders() {
  put(view, html`<div class="head"><h1>订单</h1><button class="btn" data-act="till-open">${icon('plus')}开单</button>${can('admin') && sw('open', ctx.site.acceptingOrders !== false, '接单')}${can('lead') && html`<a class="ico" id="csv" href="#" download aria-label="导出表格" title="导出当前筛选">${icon('save')}</a>`}<button class="ico" data-act="o-print" aria-label="打印待取清单" title="打印待取清单，断网时照着发货">${icon('slip')}</button><button class="ico" data-act="alerts" aria-label="新订单提醒" title="新订单提醒：息屏也弹、响铃">${icon(alertOn() ? 'bell' : 'mute')}</button></div>
    <nav class="onsite" aria-label="现场">${[['busy', '忙时开单'], ['pack', '装箱'], ['close', '收摊对账']].map(([k, n]) => html`<a class="btn soft sm" href="/manage/field?b=a#${k}">${n}</a>`)}${can('lead') && html`<a class="btn soft sm" href="#/after">售后</a>`}</nav>
    <div class="codebox"><input id="q" inputmode="search" placeholder="取件码、订单号、邮箱" aria-label="取件码、订单号或邮箱" autocomplete="off" value="${filter.q}"><button class="ico" data-act="q-clear" aria-label="清空">${icon('x')}</button></div>
    <div class="bar"><div class="seg">${['pending', 'picked_up', 'cancelled', '', 'box'].map((k) => html`<button data-act="seg" data-s="${k}" aria-pressed="${String(k === filter.status)}">${TABS[k]}</button>`)}</div><div class="stat" id="stats"></div></div>
    <div class="filters" id="filters"></div><div id="away"></div><div id="outs"></div><div id="pill" style="display:contents"></div><div id="list"></div><div id="bulk"></div>`);
  let t;
  $('#q').oninput = (e) => { filter.q = e.target.value; filter.page = 1; clearTimeout(t); t = setTimeout(loadOrders, /^\d{4}$/.test(filter.q.trim()) ? 0 : 220); };
  if (matchMedia('(pointer: fine)').matches) $('#q').focus();
  if ($('#csv')) $('#csv').onclick = (e) => { e.currentTarget.href = '/api/admin/orders.csv?' + query(true); };
  $('#filters').onchange = (e) => { const k = e.target.dataset.r; if (!k) return; filter[k] = e.target.value; filter.page = 1; sel.clear(); if (k === 'range') drawFilters(); loadOrders(); };
  if ($('[name=open]')) $('[name=open]').onchange = () => ctx.askPause(); // 关：问一句话、几点恢复；开：马上恢复
  drawFilters(); loadOuts();
  Promise.all([loadEvents(), can('admin') && !goods.list.length && loadProducts()]).then(drawFilters).catch(() => {});
  loadOrders();
}
function drawFilters() {
  if (!$('#filters')) return;
  put($('#filters'), html`${ctx.events.length > 1 && eventBox(filter.event)}${rangeBox(filter, Object.keys(RANGES))}${can('admin') && html`<select data-r="product" aria-label="商品">${opts([['', '全部商品'], ...goods.list.map((p) => [p.id, p.name])], filter.product)}</select>`}<select data-r="sort" aria-label="排序">${opts([['new', '最新'], ['old', '最早'], ['high', '金额高'], ['low', '金额低']], filter.sort)}</select>`);
}
/** 手动标了售罄的：放在最上面，点一下就改回来 */
async function loadOuts() {
  if (!can('lead')) return;
  try { outs = (await api('GET', '/api/admin/sold-out')).list.filter((x) => !stand() || x.event === stand().event); } catch { return; }
  if ($('#outs')) put($('#outs'), outs.length ? html`<details class="outs"><summary>已标售罄 <b>${outs.length}</b> 件<span>到货了在这里改回来</span></summary><ul>${outs.map((x) => html`<li><span><b>${x.name}</b> ${x.spec}<small>${x.eventName}　原来${x.was === null ? '不限量' : `还剩 ${x.was} 件`}</small></span><button class="btn soft sm" data-act="o-back" data-e="${x.event}" data-sku="${x.sku}">恢复销售</button></li>`)}</ul></details>` : '');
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
  if (stand()) filter.event = String(stand().event); const r = search({ q: filter.q, event: filter.event });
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
  const list = filter.q.trim() ? [...rows].sort((a, b) => (b.status === 'pending') - (a.status === 'pending')) : rows, many = ctx.events.length > 1, act = (o) => (filter.status === 'pending' || !filter.status ? o.status === 'pending' : o.status !== 'pending');
  for (const id of sel) if (!rows.some((o) => o.id === id && act(o))) sel.delete(id);
  const folders = boxed() && !filter.event && info.folders, done = !boxed() && !filter.q.trim() && filter.status !== 'pending' && s.done > 0 && can('lead') && !away;
  patch($('#list'), folders ? shelf(folders) : list.length || filter.event && boxed() ? html`<div class="count">${boxed() && filter.event && html`<button class="btn soft sm" data-act="o-shelf" data-id="">${icon('left')}全部归档</button>`}<span class="mute">${info.total} 笔${info.sum !== undefined && `，共 ${yuan(info.sum)}`}</span>${done && html`<button class="btn soft sm" data-act="o-tidy">${icon('box')}${filter.event ? '这场' : ''}结束的 ${s.done} 笔都归档</button>`}${touchy && list.length > 0 && !boxed() && filter.status !== 'cancelled' && html`<span class="how mute">${filter.status === 'picked_up' ? '左滑撤回' : can('lead') && !away ? '左滑取货，右滑取消' : '左滑取货'}</span>`}</div><div class="cards ${many ? '' : 'one'}">${list.map((o) => card(o, many, act(o)))}</div>
    ${pagerBox(info.page, info.pages, 'page')}`
    : none(filter.q.trim() ? '没有找到' : boxed() ? '归档是空的' : '暂无订单', boxed() ? html`<p class="hint">已取、已取消的订单，过几天会自动收进来。天数在「设置 → 下单规则」里改。</p>` : done && html`<button class="btn soft sm" data-act="o-tidy">结束的 ${s.done} 笔都归档</button>`));
  $('#list').classList.toggle('can-cancel', can('lead') && !away);
  const picked = rows.filter((o) => sel.has(o.id)), live = picked.some((o) => o.status === 'pending');
  put($('#bulk'), sel.size ? html`<div class="bulk"><b class="num">${sel.size}</b>${live ? html`<button class="btn soft sm" data-act="sel-src">选同来源</button><button class="btn warn sm" data-act="bulk">批量取消</button>` : html`<button class="btn soft sm" data-act="bulk-box">${boxed() ? '放回列表' : '归档'}</button><button class="btn warn sm" data-act="bulk-del">删除</button>`}<button class="btn soft sm" data-act="sel-all">选这一页</button><button class="ico" data-act="sel-none" aria-label="取消选择">${icon('x')}</button></div>` : '');
}
/** 归档：每场一个文件夹，点进去看里面的 */
const shelf = (l) => (l.length ? html`<p class="mute count">共 ${info.total} 笔，按展会分好了。要找某一笔，直接在上面输号码。</p><div class="folders">${l.map((x) => html`<button data-act="o-shelf" data-id="${x.id}">${icon('box')}<b>${x.name || '已删除的展会'}</b><small>${[x.city, x.startsOn].filter(Boolean).join('　') || '没填日期'}</small><span class="num">${x.n} 笔</span><span>已取 ${x.picked}　取消 ${x.cancelled}</span><span class="num">${yuan(x.got)}</span></button>`)}</div>` : none('归档是空的', html`<p class="hint">已取、已取消的订单，过几天会自动收进来。天数在「设置 → 下单规则」里改。</p>`));
const state = (o) => (o.status === 'cancelled' && o.cancelBy === 'expired' ? '超时取消' : o.status === 'cancelled' && o.cancelBy === 'customer' ? '顾客取消' : STATUS[o.status]);
/** 一行一笔，各列对齐。待取的把要拿的东西写全；结束的只留一行，点开看细节 */
function card(o, many, pickable) {
  const p = o.status === 'pending', shop = o.via === 'booth', boss = can('lead') && !away, n = o.items.reduce((s, i) => s + i.qty, 0), auto = !!filter.q.trim() && p && rows.length <= 3, on = wide.has(o.id) || (auto && !shut.has(o.id));
  return html`<article data-id="${o.id}" class="card ${o.status} ${fresh.has(o.id) ? 'new' : ''} ${sel.has(o.id) ? 'sel' : ''} ${on ? 'open' : ''}"><div class="line-o">
    ${pickable && can('admin') && !away ? html`<label class="pick"><input type="checkbox" data-act="o-sel" data-id="${o.id}" aria-label="选中 ${o.pickupCode}" ${raw(sel.has(o.id) ? 'checked' : '')}></label>` : html`<i class="pick"></i>`}<span class="num c ${shop ? 'shop' : ''}">${shop ? '现场' : o.pickupCode}</span><span class="st">${state(o)}</span>
    <button class="what" data-act="o-open" data-id="${o.id}" aria-expanded="${String(on)}"><span>${o.items.length ? byProduct(o.items).map((g) => html`<span class="it">${g.name}${g.items.map((i) => html`<span class="sp">${i.say && html` <i>${i.say}</i>`}<b>×${i.qty}</b></span>`)}</span>`) : html`<span class="it mute">商品都拿掉了</span>`}</span>${o.note && html`<small>${o.note.split('\n').at(-1)}</small>`}</button>
    ${many && html`<span class="ev">${o.event?.name}</span>`}<span class="num sum">${yuan(o.totalAmount)}<small>${n} 件</small></span><time class="num">${when(o.pickedUpAt || o.cancelledAt || o.createdAt).slice(5)}</time>
    <span class="do">${p ? html`<button class="btn sm" data-act="o-pickup" data-id="${o.id}">${icon('check')}${o.totalAmount ? '收款取货' : '取货'}</button>${boss && html`<button class="ico" data-act="o-cancel" data-id="${o.id}" aria-label="取消订单" title="取消订单">${icon('x')}</button>`}` : html`${o.status === 'picked_up' && html`<button class="btn soft sm" data-act="o-undo" data-id="${o.id}">${shop ? '作废' : '撤回'}</button>${boss && html`<button class="btn soft sm" data-act="o-after" data-id="${o.id}" title="退款、退货、换货、补寄">售后</button>`}`}${boss && html`<button class="ico" data-act="o-box" data-id="${o.id}" aria-label="${o.archivedAt ? '放回列表' : '归档'}" title="${o.archivedAt ? '放回列表' : '归档'}">${icon(o.archivedAt ? 'undo' : 'box')}</button>`}`}</span>
    <button class="ico more" data-act="o-open" data-id="${o.id}" aria-label="细节" aria-expanded="${String(on)}">${icon('down')}</button></div>
    ${on && html`<div class="more-o"><div><ul>${billLines(o.items).map((i) => html`<li class="${i.head ? '' : 'more'}"><span>${i.head && i.name} <span class="mute">${i.say}</span></span><span class="num">${yuan(i.price)}</span><b>×${i.qty}</b>${p && boss && html`<button class="gone" data-act="o-gone" data-id="${o.id}" data-sku="${i.skuId}">没货</button>`}</li>`)}${o.cut > 0 && html`<li class="cut"><span>优惠</span><span class="num">−${yuan(o.cut)}</span></li>`}</ul>${o.note && html`<p class="note">${o.note}</p>`}${p && can('lead') && o.totalAmount > 0 && html`<button class="btn soft sm" data-act="o-less" data-id="${o.id}">抹零、改实收</button>`}</div>
      <dl><div><dt>订单号</dt><dd class="sel">${o.orderNo}</dd></div><div><dt>下单</dt><dd>${when(o.createdAt).slice(5)}${p && o.version > 1 && '，改过单'}</dd></div>${o.pay && html`<div><dt>收款</dt><dd>${PAY[o.pay]}</dd></div>`}${o.pickedUpAt && html`<div><dt>取货</dt><dd>${when(o.pickedUpAt).slice(5)}</dd></div>`}${o.cancelledAt && html`<div><dt>取消</dt><dd>${when(o.cancelledAt).slice(5)}</dd></div>`}${o.customerLabel && html`<div><dt>称呼</dt><dd>${o.customerLabel}</dd></div>`}${o.email && html`<div><dt>邮箱</dt><dd class="sel">${o.email}${can('admin') && !away && html` <button class="lnk" data-act="o-mail" data-id="${o.id}">删除</button>`}</dd></div>`}${o.source && html`<div><dt>来源</dt><dd>${o.source}</dd></div>`}</dl>
      ${o.log?.length > 0 && html`<ol class="hist">${o.log.map((l) => html`<li><time>${when(l.at).slice(5)}</time><b>${l.who || '系统'}</b><span>${l.action}${l.detail && html`<small>${l.detail}</small>`}</span></li>`)}</ol>`}
      ${!p && can('admin') && !away && html`<footer><button class="lost" data-act="o-del" data-id="${o.id}">${icon('trash')}删除这笔记录</button></footer>`}</div>`}</article>`;
}

/** 选个原因或自己写一句，顾客会在订单里看到；开了邮箱服务还会发邮件 */
function reason({ title, tip, chips, check = '', ok, run }) {
  panel({ title, data: { note: chips[0], soldOut: !!check }, saveText: ok,
    body: (p) => html`<p class="hint">${tip}顾客会在「我的订单」里看到你写的话${ctx.mail ? '，也会收到邮件' : ''}。</p><div class="why">${chips.map((c) => html`<button type="button" class="btn soft sm" data-why="${c}">${c}</button>`)}</div><label class="f">告诉顾客<textarea name="note" maxlength="100">${p.note}</textarea></label>${check && sw('soldOut', true, check)}`,
    setup(d, p) { d.addEventListener('click', (e) => { const c = e.target.closest('[data-why]')?.dataset.why; if (c) { p.note = c; $('[name=note]', d).value = c; } }); },
    save: (p) => run(p.note, p.soldOut) });
}
const row = (b) => rows.find((o) => o.id === Number(b.dataset.id));
async function undo(id) {
  try { const r = await api('POST', `/api/admin/orders/${id}/undo-pickup`, {}); toast(r.voided ? '这笔作废了，件数已退回' : r.codeChanged ? `已撤回，新取件码 ${r.order.pickupCode}` : '已撤回', r.codeChanged); } catch (e) { fail(e); }
  await loadOrders();
}
async function box(ids, on) { try { await api('POST', '/api/admin/orders/archive', { ids, on }); sel.clear(); } catch (e) { fail(e); } await loadOrders(); }
async function wipe(ids) {
  if (!(await ask({ title: ids.length > 1 ? `删除这 ${ids.length} 笔记录？` : '删除这笔记录？', body: '不能恢复。营业额、销量也会跟着减掉，顾客手机里的这笔也会消失。\n只是不想看到的话，归档就行。', ok: '彻底删除', cancel: '不删', danger: true }))) return;
  try { const { count } = await api('POST', '/api/admin/orders/delete', { ids }); toast(`已删除 ${count} 笔`); sel.clear(); } catch (e) { fail(e); }
  await loadOrders();
}
async function resell(event, sku) { try { await api('PUT', `/api/admin/events/${event}/sold-out`, { skuId: Number(sku), on: false }); toast('已恢复销售，前台能买了'); } catch (e) { fail(e); } await loadOuts(); }
export const orderActs = {
  'o-open'(b) { const id = Number(b.dataset.id); if (b.getAttribute('aria-expanded') === 'true') { wide.delete(id); shut.add(id); } else { wide.add(id); shut.delete(id); } draw(); },
  /** 顾客要求删掉邮箱 */
  async 'o-mail'(b) { if (!(await ask({ title: '删除这位顾客的邮箱？', body: '只删这一笔订单上的，取货不受影响。不能恢复', ok: '删除', danger: true }))) return; try { await api('POST', `/api/admin/orders/${b.dataset.id}/forget-mail`, {}); toast('邮箱已删除'); loadOrders(); } catch (e) { fail(e); } },
  'o-shelf'(b) { filter.event = b.dataset.id; filter.page = 1; sel.clear(); drawFilters(); scrollTo(0, 0); loadOrders(); },
  'o-box': (b) => busy(b, async () => { const o = row(b), on = !o.archivedAt; await box([o.id], on); toast(on ? `${o.pickupCode} 已归档` : '已放回', false, { label: '撤销', run: () => box([o.id], !on) }); }),
  'o-tidy': (b) => busy(b, async () => { try { const { count } = await api('POST', '/api/admin/orders/archive', { all: true, event: Number(filter.event) || 0 }); toast(`${count} 笔已归档，在「归档」里能找到`); } catch (e) { fail(e); } await loadOrders(); }),
  'o-del': (b) => wipe([Number(b.dataset.id)]),
  'o-back': (b) => busy(b, () => resell(b.dataset.e, b.dataset.sku)),
  'bulk-box': (b) => busy(b, async () => { const ids = [...sel], on = !boxed(); await box(ids, on); toast(on ? `${ids.length} 笔已归档` : `${ids.length} 笔已放回`); }),
  'bulk-del': () => wipe([...sel]),
  'sel-all'() { const live = rows.some((o) => sel.has(o.id) && o.status === 'pending'); for (const o of rows) if ((o.status === 'pending') === live) sel.add(o.id); draw(); },
  'o-print': (b) => busy(b, () => printList(filter.event)),
  seg(b) { filter = { ...filter, q: '', status: b.dataset.s, page: 1, ...(b.dataset.s === 'box' || filter.status === 'box' ? { event: '' } : {}) }; sel.clear(); wide.clear(); drawFilters(); $('#q').value = ''; $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); loadOrders(); },
  'q-clear'() { filter.q = ''; filter.page = 1; $('#q').value = ''; $('#q').focus(); loadOrders(); },
  fresh: () => loadOrders(),
  page(b) { filter.page = Number(b.dataset.p); scrollTo(0, 0); loadOrders(); },
  'o-sel'(b) { const id = Number(b.dataset.id); if (b.checked) sel.add(id); else sel.delete(id); draw(); },
  'sel-none'() { sel.clear(); draw(); },
  'sel-src'() { const src = new Set(rows.filter((o) => sel.has(o.id)).map((o) => o.source)); for (const o of rows) if (o.status === 'pending' && src.has(o.source)) sel.add(o.id); draw(); },
  async bulk(b) {
    if (!(await ask({ title: `取消这 ${sel.size} 笔？`, body: '不能恢复，件数会退回', ok: '全部取消', cancel: '保留', danger: true }))) return;
    await busy(b, () => api('POST', '/api/admin/orders/bulk-cancel', { ids: [...sel] }).then((r) => { toast(`已取消 ${r.cancelled} 笔`); sel.clear(); }).catch(fail));
    loadOrders();
  },
  /** 口头答应便宜点、抹零：改好实收再取货 */
  'o-less': (b) => orderActs['o-pickup'](b, true),
  'o-pickup': (b, less = false) => busy(b, async () => {
    const o = row(b); let how = {}; if ((ctx.askPay || less) && o.totalAmount) { how = await pickPay(o.pickupCode, o.totalAmount, ctx.askPay); if (!how) return; } const { pay = '', total } = how, said = total === undefined ? '' : `，实收 ${yuan(total)}`;
    const later = () => {
      note(o, pay, total); local();
      toast(`${o.pickupCode} 已取货${said}，先记在本机`, false, { label: '撤回', run: () => { unnote(o.id); loadOrders(); } });
      if (filter.q) orderActs['q-clear']();
    };
    if (away) return later();
    try {
      // 六秒没回应就先记下，不让顾客干等。其实已经交成功的话，补交时会认出来
      await Promise.race([api('POST', `/api/admin/orders/${o.id}/pickup`, { version: o.version, ...(pay && { pay }), ...(total !== undefined && { total }) }), new Promise((_, no) => setTimeout(() => no({ code: 'NETWORK' }), 6000))]);
      toast(`${o.pickupCode} 已取货${said}`, false, { label: '撤回', run: () => undo(o.id) });
      if (filter.q) orderActs['q-clear']();
    } catch (e) { if (lost(e)) return later(); fail(e); }
    await loadOrders();
  }),
  'o-undo': (b) => busy(b, async () => { const o = row(b); if (o?.via === 'booth' && !(await ask({ title: '这笔开单作废？', body: `${yuan(o.totalAmount)}，件数会退回。作废后不能恢复，钱要自己退给顾客`, ok: '作废', danger: true }))) return; await undo(Number(b.dataset.id)); }),
  'o-cancel'(b) {
    const o = row(b);
    reason({ title: `取消 ${o.pickupCode}`, tip: '整笔取消，不能恢复，件数会退回。', chips: ['没货了', '摊位有变动', '重复下单', '联系不上'], ok: '取消订单', run: async (note) => { await api('POST', `/api/admin/orders/${o.id}/cancel`, { note }); toast('已取消'); loadOrders(); } });
  },
  /** 只有其中一件没货：拿掉它，其余照常取 */
  'o-gone'(b) {
    const o = row(b), i = o.items.find((x) => x.skuId === Number(b.dataset.sku)), last = o.items.every((x) => x.skuId === i.skuId);
    reason({ title: `${i.name} ${i.spec} 没货`, tip: last ? '这笔订单只有这一件，拿掉后整笔取消。' : '从这笔订单里拿掉，金额自动重算，其余照常取。', chips: ['没货了', '有瑕疵', '改为网购'], check: '这一场标成售罄，别人不能再下单', ok: '拿掉',
      run: async (note, soldOut) => { await api('POST', `/api/admin/orders/${o.id}/remove-item`, { skuId: i.skuId, note, soldOut, version: o.version }); toast(soldOut ? `已拿掉，${i.name} 标成售罄` : '已拿掉，顾客那边会看到', false, soldOut && { label: '恢复销售', run: () => resell(o.event.id, i.skuId) }); loadOuts(); loadOrders(); } });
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

/* ---------- 滑动：左滑取货（已取的左滑是撤回），右滑取消。只认手指横着划，竖着划照常滚动 ---------- */
const FAR = 108; // 划过这么远才算数，没到就弹回
let drag = null;
const back = (el) => { el.style.transition = 'transform .25s cubic-bezier(.34, 1.4, .64, 1)'; el.style.transform = ''; delete el.dataset.go; setTimeout(() => { el.style.transition = ''; }, 260); };
document.addEventListener('pointerdown', (e) => {
  const el = e.pointerType !== 'mouse' && e.isPrimary && e.target.closest?.('#list .card');
  drag = el && !e.target.closest('input, .hist, .more-o') ? { el, x: e.clientX, y: e.clientY, d: 0, on: false } : null;
}, { passive: true });
document.addEventListener('pointermove', (e) => {
  if (!drag || !e.isPrimary) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y, { el } = drag;
  if (!drag.on) { if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } if (Math.abs(dx) < 14) return; drag.on = true; }
  const left = !!$('[data-act=o-pickup], [data-act=o-undo]', el), right = !!$('[data-act=o-cancel]', el);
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
  const b = $(d < 0 ? '[data-act=o-pickup], [data-act=o-undo]' : '[data-act=o-cancel]', el);
  if (!b) return back(el);
  if (d > 0) { back(el); return orderActs['o-cancel'](b); } // 取消要选原因，先弹回再打开
  if ($('[data-act=o-pickup]', el) && ctx.askPay) { back(el); return orderActs['o-pickup'](b); } // 还要选怎么收的款：先弹回来，选好了才算
  el.style.transition = 'transform .2s ease-in, opacity .2s'; el.style.transform = 'translateX(-110%)'; el.style.opacity = '0';
  orderActs[b.dataset.act](b)?.finally?.(() => { if (el.isConnected) { el.style.opacity = ''; back(el); } });
};
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, release);
