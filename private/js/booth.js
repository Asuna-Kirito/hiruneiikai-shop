/* 现场开单：点商品、点怎么收的款，一单就完了。和网上预订一份库存。没信号时先记在这台设备上，有网自动补交 */
import { $, html, icon, patch, raw, yuan } from '/js/lib/dom.js';
import { store, uid } from '/js/lib/store.js';
import { small, toast } from '/js/lib/ui.js';
import { api, can, cents, ctx, fail, input, loadEvents, opts, popup, stand } from '/admin/js/core.js';
import { lost, queued, sold, unsold } from '/admin/js/away.js';
import { bestDeal } from '/js/lib/deals.js';
import { arrange, dealText, specOf, todayText } from '/js/lib/goods.js';

export const PAY = { wechat: '微信', alipay: '支付宝', cash: '现金', other: '其他' };
const KEY = 'till', WAIT = 6000; // 和商店同一个浏览器共用存储：不能叫 booth，那是商店存摊位码钥匙的
if (typeof store.get('booth', '') !== 'string') store.del('booth'); // 早先存错地方的，清掉
let d = null, s = null, timer = 0;
const kept = () => store.get(KEY) || {};
/** 收款方式的一排按钮 */
const pays = (off) => html`<div class="pays">${Object.entries(PAY).map(([k, n]) => html`<button type="button" class="btn ${k === 'other' ? 'soft' : ''}" data-pay="${k}" ${raw(off ? 'disabled' : '')}>${n}</button>`)}</div>`;
/** 抹零的几个现成数：抹到元、到 5 块、到 10 块 */
const rounds = (v) => [...new Set([100, 500, 1000].map((k) => Math.floor(v / k) * k))].filter((x) => x > 0 && x < v);
const chips = (v) => (rounds(v).length ? html`<div class="why">${rounds(v).map((x) => html`<button type="button" class="btn soft sm" data-to="${x}">抹零 ${yuan(x)}</button>`)}</div>` : '');
/** 取货时问一下怎么收的，负责人以上能抹零、改实收。返回 { pay, total }，关掉窗口返回 null，不算取货 */
export function pickPay(code, amount, ask = true) {
  return new Promise((ok) => {
    let v = null, got = amount; const boss = can('lead'), w = popup('paypop', html`<h2>${code}　收 <span class="got">${yuan(amount)}</span></h2>${boss ? html`${chips(amount)}<label class="f">实收，要改就填${input('v', (amount / 100).toString(), 'inputmode="decimal" maxlength="8" autocomplete="off"')}</label>` : ''}${ask ? pays() : html`<button type="button" class="btn" data-pay="">收款取货</button>`}`), f = $('[name=v]', w);
    const set = (x) => { got = x; $('.got', w).textContent = Number.isNaN(x) ? '？' : yuan(x); };
    f?.addEventListener('input', () => set(cents(f.value)));
    w.addEventListener('click', (e) => { const to = e.target.closest('[data-to]'), b = e.target.closest('[data-pay]'); if (to) { set(Number(to.dataset.to)); f.value = (got / 100).toString(); } if (!b) return; if (Number.isNaN(got)) return toast('实收填一个数，例如 30 或 12.5', true); if (got > amount) return toast('实收不能比原价高', true); v = { pay: b.dataset.pay, ...(got !== amount && { total: got }) }; w.close(); });
    w.addEventListener('close', () => ok(v)); document.activeElement?.blur?.(); // 手机上别一打开就弹键盘
  });
}
const lines = () => s.goods.filter((g) => s.cart.get(g.skuId)).map((g) => ({ ...g, qty: s.cart.get(g.skuId) })), full = () => lines().reduce((n, l) => n + l.price * l.qty, 0), best = () => bestDeal(lines(), s.deals, s.event, Date.now(), s.code?.deal), coded = () => best().coded > 0, net = () => full() - best().cut, due = () => (s.total !== null && s.total <= net() ? s.total : net());
const clear = () => { s.cart.clear(); s.total = null; s.code = null; s.key = uid(); };

async function load(quiet) {
  const id = s.event, my = (s.seq = (s.seq || 0) + 1);
  try { const r = await api('GET', '/api/admin/booth/' + id); if (!d || my !== s.seq) return; s.goods = r.goods = inOrder(r, id); s.deals = r.deals || []; s.off = false; store.set(KEY, { ...kept(), [id]: { at: Date.now(), goods: r.goods, deals: s.deals } }); } catch (e) {
    if (!d || my !== s.seq) return; if (!lost(e)) return fail(e); s.off = true; if (!quiet || !s.goods.length) { s.goods = kept()[id]?.goods || []; s.deals = kept()[id]?.deals || []; }
  }
  if (!quiet) s.gone = new Set(s.goods.filter((g) => g.stock === 0).map((g) => g.skuId)); draw();
}
/** 库存动了（网上有人下单、别的手机开了单）：开着的话跟着变 */
export const boothFresh = () => { if (d) timer ||= setTimeout(() => { timer = 0; if (d && !s.busy) load(true); }, 400); };

addEventListener('flushed', boothFresh);

/** 和顾客看到的商店一个顺序：主推在前，拖过的照拖的来 */
function inOrder(r, id) { const ps = [...new Map(r.goods.map((g) => [g.productId, { id: g.productId, hot: g.hot, fresh: g.fresh }])).values()], at = new Map(arrange(ps, r.shelf, id).map((p, i) => [p.id, i])); return [...r.goods].sort((a, b) => at.get(a.productId) - at.get(b.productId)); }
/** 一件商品一组，组里只写规格；挨着的几件单规格商品并成一排。打开时就没货的排到组尾，开单中途卖完的不挪，免得手底下的格子突然换了 */
function groups(l) {
  const by = new Map(), out = []; for (const g of l) by.set(g.productId, [...(by.get(g.productId) || []), g]);
  for (const [id, x] of by) { if (s.goods.filter((g) => g.productId === id).length > 1) out.push([id, x[0].name, x.sort((a, b) => s.gone.has(a.skuId) - s.gone.has(b.skuId))]); else if (out.at(-1)?.[1] === '') out.at(-1)[2].push(...x); else out.push(['s' + id, '', [...x]]); }
  return out;
}
function tile(g, inGroup) {
  const n = s.cart.get(g.skuId) || 0, out = g.stock === 0;
  return html`<div data-sku="${g.skuId}" data-p="${g.productId}" class="tl ${n ? 'on' : ''} ${out ? 'out' : ''}"><button type="button" class="tl-add" data-sku="${g.skuId}" data-add="${g.skuId}" ${raw(out ? 'disabled' : '')} aria-label="加一件 ${g.name} ${g.spec}">${g.image ? html`<img src="${small(g.image)}" alt="" loading="lazy" draggable="false">` : html`<i class="tl-no"></i>`}${inGroup ? html`<b>${g.spec}</b>` : html`<b>${g.name}</b><small>${specOf(g.name, g.spec)}</small>`}<span class="num">${yuan(g.price)}<em>${out ? '没了' : g.stock === null ? '' : `剩 ${g.stock}`}</em></span></button>${n > 0 && html`<span class="tl-n num">${n}</span><button type="button" class="ico tl-less" data-less="${g.skuId}" aria-label="减一件 ${g.name} ${g.spec}">${icon('minus')}</button>`}</div>`;
}
function draw() {
  if (!d) return;
  const k = s.q.trim().toLowerCase(), cats = [...new Set(s.goods.map((g) => g.category).filter(Boolean))], l = s.goods.filter((g) => (!s.cat || g.category === s.cat) && (!k || `${g.name} ${g.spec}`.toLowerCase().includes(k))), n = lines().reduce((a, x) => a + x.qty, 0), sum = due(), off = best(), evs = s.events, gs = groups(l), ps = [...l.reduce((m, g) => m.set(g.productId, [...(m.get(g.productId) || []), g]), new Map())];
  patch(d.firstElementChild, html`<header><h2>开单</h2>${evs.length > 1 ? html`<select data-ev aria-label="哪一场">${opts(evs.map((e) => [e.id, e.name]), s.event)}</select>` : html`<span class="mute">${evs[0]?.name}</span>`}<button type="button" class="ico" data-x aria-label="关闭">${icon('x')}</button></header>
    ${s.off || queued() > 0 ? html`<p class="away" role="status"><b>${s.off ? '没有网，先记在这台设备上' : '有记录在等着同步'}</b><span>${queued() ? `已记下 ${queued()} 笔，` : ''}有网自动补交</span></p>` : ''}
    ${s.goods.length > 9 ? html`<div class="till-f"><input type="search" data-q placeholder="找商品" aria-label="找商品" value="${s.q}">${cats.length > 1 ? html`<div class="chips">${['', ...cats].map((c) => html`<button type="button" data-cat="${c}" aria-pressed="${String(c === s.cat)}">${c || '全部'}</button>`)}</div>` : ''}</div>` : ''}
    ${ps.length > 2 ? html`<nav class="till-j" aria-label="跳到哪件商品">${ps.map(([id, x]) => { const n = x.reduce((a, g) => a + (s.cart.get(g.skuId) || 0), 0); return html`<button type="button" data-jump="${id}">${x[0].name}${n ? html`<i>${n}</i>` : ''}</button>`; })}</nav>` : ''}
    <div class="till-in">${s.loading ? html`<p class="mute">正在取商品</p>` : l.length ? gs.map(([id, name, x]) => html`<section class="tg ${name ? '' : 'solo'}" data-g="${id}">${name && html`<h3>${name}</h3>`}<div class="tls">${x.map((g) => tile(g, !!name))}</div></section>`) : html`<p class="mute">${s.goods.length ? '没有找到' : s.off ? '这台设备还没存过这场的商品，连上网打开一次就有了' : can('lead') ? '这场还没有在卖的商品，去「展会」里选' : '这场还没有在卖的商品，找场次负责人'}</p>`}</div>
    <footer>${s.code ? html`<p class="till-cp"><span>优惠码 <b>${s.code.code}</b>　${dealText(s.code.deal)}${coded() || !n ? '' : off.cut ? '，自动优惠更便宜，没用这个码' : '，还不够格'}${coded() ? html`　<b class="num">−${yuan(off.coded)}</b>` : ''}</span><button type="button" class="lnk" data-uncode>去掉</button></p>` : ''}${off.auto > 0 ? html`<p class="till-cut">${off.deal.name ? off.deal.name + '　' : ''}${dealText(off.deal)}<b class="num">−${yuan(off.auto)}</b></p>` : ''}<div class="till-sum"><span>${n} 件</span><b class="num">${yuan(sum)}</b>${sum !== full() ? html`<s class="num">${yuan(full())}</s>` : ''}${s.code ? '' : html`<button type="button" class="lnk" data-code>优惠码</button>`}${n > 0 ? html`${can('lead') ? html`<button type="button" class="lnk" data-cut>改总价</button>` : ''}<button type="button" class="lnk" data-clear>清空</button>` : ''}</div>${pays(!n || s.busy)}</footer>`);
}
async function pay(how) {
  if (s.busy || !lines().length) return; s.busy = true; draw();
  const l = lines(), sum = due(), body = { eventId: s.event, idempotencyKey: s.key, pay: how, items: l.map((x) => ({ skuId: x.skuId, qty: x.qty, price: x.price })), ...(coded() && { code: s.code.code }), ...(sum !== net() ? { total: sum } : { seen: sum }) }, less = best().cut, own = best().coded, said = `${PAY[how]} 收 ${yuan(sum)}`;
  const took = (sign) => { for (const x of l) { const g = s.goods.find((y) => y.skuId === x.skuId); if (g && g.stock !== null) g.stock = Math.max(0, g.stock + sign * x.qty); } store.set(KEY, { ...kept(), [s.event]: { ...kept()[s.event], goods: s.goods } }); };
  try {
    // 六秒没回应就先记下，不让顾客干等。编号一样，其实已经成功的话，补交时会认出来
    const r = await Promise.race([api('POST', '/api/admin/booth', body), new Promise((_, no) => setTimeout(() => no({ code: 'NETWORK' }), WAIT))]);
    took(-1); clear(); navigator.vibrate?.(12);
    toast(said, false, { label: '撤销', run: async () => { try { await api('POST', `/api/admin/orders/${r.order.id}/undo-pickup`, {}); toast('这笔作废了，件数已退回'); load(true); } catch (e) { fail(e); } } });
  } catch (e) {
    if (lost(e)) { const at = Date.now(), key = body.idempotencyKey; const safe = sold({ ...body, ...(less && { cut: less }), ...(own && { coded: own }), late: true, at }); s.off = true; took(-1); clear(); toast(safe ? `${said}，先记在本机` : `${said}。这台设备存不住，同步完之前别关页面`, !safe, { label: '撤销', run: () => { if (unsold(key)) { if (s) took(1); toast('撤销了'); } else toast('已经同步上去了，到订单里撤销', true); draw(); } }); } else { fail(e); if (e.code === 'COUPON_BAD') s.code = null; if (['ITEM_UNAVAILABLE', 'PRICE_CHANGED', 'COUPON_BAD'].includes(e.code)) { s.total = null; await load(true); } }
  } finally { if (s) s.busy = false; draw(); }
}
/** 抹零、便宜点。只能往低改，记录里会写原价和谁改的 */
function cut() {
  const w = popup('paypop', html`<h2>改总价</h2><p class="mute">现在 ${yuan(net())}。只能往低改，记录里会写是你改的。</p>${chips(net())}<form><label class="f">实收${input('v', (due() / 100).toString(), 'inputmode="decimal" maxlength="8" autocomplete="off"')}</label><button class="btn">改好了</button></form>`), f = $('form', w); f.v.select();
  w.addEventListener('click', (e) => { const to = e.target.closest('[data-to]'); if (to) { s.total = Number(to.dataset.to); w.close(); draw(); } });
  f.onsubmit = (e) => { e.preventDefault(); const v = cents(f.v.value); if (Number.isNaN(v)) return toast('填一个数，例如 30 或 12.5', true); if (v > net()) return toast('不能比现在的价高', true); s.total = v; w.close(); draw(); };
}
/** 顾客报码，或者用扫码枪扫他的二维码：扫出来是网址也认 */
function code() {
  if (s.off) return toast('没有网，验不了优惠码', true);
  const w = popup('paypop', html`<h2>优惠码</h2><p class="mute">让顾客报码，或用扫码枪扫</p><form><label class="f">优惠码${input('v', '', 'maxlength="200" autocapitalize="characters" autocomplete="off" spellcheck="false"')}</label><button class="btn">用上</button></form>`), f = $('form', w); f.v.focus();
  f.onsubmit = async (e) => { e.preventDefault(); if (!f.v.value.trim()) return f.v.focus(); const b = $('button', f), ev = s.event; b.disabled = true; try { const r = await api('POST', `/api/admin/booth/${ev}/code`, { code: f.v.value }); if (d && s.event === ev) { s.code = r; s.total = null; draw(); } w.close(); } catch (x) { fail(x); b.disabled = false; f.v.select(); } };
}
function add(id) {
  const g = s.goods.find((x) => x.skuId === id), n = s.cart.get(id) || 0; if (!g) return;
  if (g.stock !== null && n >= g.stock) return toast('没有更多了。桌上还有的话，是网上预订的人的', true); if (n >= 99) return;
  s.cart.set(id, n + 1); s.total = null; navigator.vibrate?.(8); draw();
}
async function open() {
  if (d) return; if (!ctx.events.length) await loadEvents().catch(() => {});
  const now = todayText(), all = ctx.events.length ? ctx.events.filter((e) => !e.ended && e.status !== 'off').map((e) => ({ id: e.id, name: e.name, startsOn: e.startsOn, endsOn: e.endsOn })) : (kept().events || []).filter((e) => !stand() || e.id === stand().event);
  if (!all.length) return toast(ctx.events.length ? can('admin') ? '没有正在办的展会，先去「展会」里建一场' : '现在没有分给你的展会，找管理员' : '连上网打开一次，之后没网也能开单', true); if (ctx.events.length && !stand()) store.set(KEY, { ...kept(), events: all });
  const on = all.find((e) => e.startsOn && e.startsOn <= now && (e.endsOn || e.startsOn) >= now) || all.find((e) => e.id === kept().last) || all[0];
  s = { events: all, event: on.id, goods: [], gone: new Set(), deals: [], cart: new Map(), code: null, total: null, key: uid(), q: '', cat: '', busy: false, off: false, loading: true };
  d = Object.assign(document.createElement('dialog'), { className: 'till' }); d.innerHTML = '<div class="till-box"></div>'; document.body.append(d);
  d.addEventListener('close', () => { d.remove(); d = s = null; spare = !!history.state?.till; dispatchEvent(new Event('till-closed')); });
  d.addEventListener('cancel', (e) => { if (s.cart.size && !s.sure) { e.preventDefault(); toast('还有没收款的商品，再按一次关掉', true); s.sure = true; } });
  d.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { s.q = e.target.value; draw(); } });
  d.addEventListener('change', (e) => { if (e.target.matches('[data-ev]')) { s.event = Number(e.target.value); store.set(KEY, { ...kept(), last: s.event }); clear(); s.goods = []; s.loading = true; draw(); load().finally(() => { if (s) { s.loading = false; draw(); } }); } });
  d.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return; const x = b.dataset;
    if (x.add) add(Number(x.add)); else if (x.less) { const id = Number(x.less), n = s.cart.get(id) - 1; if (n > 0) s.cart.set(id, n); else s.cart.delete(id); s.total = null; draw(); } else if (x.pay) pay(x.pay); else if ('jump' in x) { const box = $('.till-in', d), g = $(`.tg[data-g="${x.jump}"]`, box) || $(`.tl[data-p="${x.jump}"]`, box); if (g) box.scrollTop += g.getBoundingClientRect().top - box.getBoundingClientRect().top; } else if ('cat' in x) { s.cat = x.cat; draw(); } else if ('cut' in x) cut(); else if ('code' in x) code(); else if ('uncode' in x) { s.code = null; s.total = null; draw(); } else if ('clear' in x) { clear(); draw(); }
    else if ('x' in x) { if (s.cart.size && !s.sure) { s.sure = true; return toast('还有没收款的商品，再点一次关掉', true); } d.close(); }
  });
  draw(); d.showModal(); step(); await load(); if (s) { s.loading = false; draw(); }
}
/* 手机上习惯按返回来关：打开时多记一步，返回就是关掉它。还有没收款的，先提醒一次 */
/* 用叉关掉的，多记的那一步留着不退：后退是慢半拍的，这时正好点了别的菜单会被拽回来。下次按返回时再顺手多退一步 */
let spare = false, at = '';
const step = () => { at = location.hash; if (spare) history.replaceState({ till: 1 }, ''); else history.pushState({ till: 1 }, ''); spare = false; };
addEventListener('popstate', () => { if (!d) { const back = spare && location.hash === at; spare = false; if (back) history.back(); return; } /* 地址变了是去了别的页，不是按返回 */ if (history.state?.till) return; if (s.cart.size && !s.sure) { s.sure = true; step(); return toast('还有没收款的商品，再按一次返回就关掉', true); } d.close(); });
addEventListener('hashchange', () => { if (d) d.close(); spare = false; }); // 去了别的页，不能还盖在上面
export const boothActs = { 'till-open': () => open() };
