/* 结算：核对取货地点和商品 → 填称呼、邮箱 → 再确认一次 → 提交。断网、刷新、连点都不会多单 */
import { $, html, icon, put, raw, yuan } from '/js/lib/dom.js';
import { store, uid, visitorId } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { ask, pic, toast } from '/js/lib/ui.js';
import { eventDays, eventPlace } from '/js/lib/goods.js';
import { active, changed, event, getCart, getEditing, putCart, S, saveActive } from '/js/shop/state.js';
import { empty, fill, go, lock, page, route, show, title } from '/js/shop/sheet.js';
import { blocked, dropQuote, lines, loadQuote, onQuote, total, wire } from '/js/shop/cart.js';
import { saveOrder, syncOrder } from '/js/shop/mine.js';

const MAILS = ['qq.com', '163.com', 'gmail.com', 'outlook.com', '126.com'];
const TYPOS = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.cn': 'gmail.com', 'qq.con': 'qq.com', 'qq.cm': 'qq.com', 'qq.cn': 'qq.com', '163.con': '163.com', '136.com': '163.com', 'outlok.com': 'outlook.com', 'hotmial.com': 'hotmail.com' };
const okMail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
export const fresh = { no: '' }; // 刚提交成功的订单号，票据页据此播放出票动画

/* 称呼和邮箱记在本机，下次不用再填；改单时单独存 */
const field = (k, d = '') => { const e = getEditing(); return e ? e[k] ?? '' : store.get(k, d); };
const setField = (k, v) => { const e = getEditing(); if (e) store.set('editing', { ...e, [k]: v }); else store.set(k, v); };

function hint(v) {
  const [name, host] = v.trim().split('@');
  if (!name || (host && !TYPOS[host.toLowerCase()] && (okMail(v) || !MAILS.some((m) => m.startsWith(host.toLowerCase()))))) return '';
  const l = TYPOS[host?.toLowerCase()] ? [TYPOS[host.toLowerCase()]] : MAILS.filter((m) => !host || m.startsWith(host.toLowerCase())).slice(0, 4);
  return html`${TYPOS[host?.toLowerCase()] && '是不是：'}${l.map((m) => html`<button type="button" data-act="mail" data-v="${name}@${m}">@${m}</button>`)}`;
}
function goods() {
  const ls = lines(), n = ls.reduce((s, l) => s + l.qty, 0), many = ls.length > 3;
  return html`<details class="bill-box" ${raw(many ? '' : 'open')}><summary>共 ${n} 件<b class="num">${yuan(total())}</b>${icon('down')}</summary><ul>${ls.map((l) => html`<li>${pic(l.image, l.name)}<span>${l.name}<small>${l.spec} ×${l.qty}</small>${l.bad && html`<small class="bad">${l.bad}</small>`}</span><b class="num">${yuan(l.sub)}</b></li>`)}</ul></details>`;
}
page('checkout', 'mid', (_, first) => {
  const e = getEditing(), at = e?.event || event(), c = active();
  title(e ? '确认修改' : '确认订单');
  if (!c.items.length || (!at && S.products)) return fill(empty('购物车是空的', html`<button class="btn" data-act="close">去逛逛</button>`));
  if (!at) return fill(html`<div class="ghost"></div>`);
  if (!first && $('#who')) { const open = $('.bill-box').open; put($('#bill'), goods()); $('.bill-box').open = open; return drawFoot(); } // 只更新金额，不碰正在填的框
  fill(html`<div class="check"><div><section class="take"><h3>${icon('pin')}${at.name}</h3><dl>${[['时间', [eventDays(at), at.hours].filter(Boolean).join(' ')], ['地点', eventPlace(at)]].map(([k, v]) => v && html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></section>
      <form id="who" novalidate><label>邮箱<em>必填，用来找回订单</em><input id="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="100" value="${e ? '' : field('email')}" placeholder="${e ? e.email || '' : 'name@example.com'}"></label><div class="mails" id="mails"></div><p class="err" id="mail-err" role="alert"></p>
        <label>称呼<em>选填</em><input id="customerLabel" maxlength="20" autocomplete="nickname" enterkeyhint="done" value="${field('customerLabel')}"></label></form></div><div id="bill">${goods()}</div></div>`);
  drawFoot();
  if (innerWidth >= 760 && !$('#email').value && !e) $('#email').focus();
});
function drawFoot() {
  const e = getEditing();
  put($('#sfoot'), html`<div class="sum"><small>到场付款</small><b class="num">${yuan(total())}</b></div><button class="btn ${lock.busy ? 'busy' : ''}" data-act="submit" ${raw(blocked() || lock.busy ? 'disabled' : '')}>${e ? '保存修改' : '确认下单'}</button>`);
}
const redraw = () => { if (route().a === 'checkout') show(); };
onQuote(redraw);
document.addEventListener('input', (e) => {
  if (e.target.id === 'customerLabel') setField('customerLabel', e.target.value);
  if (e.target.id === 'email') { if (getEditing()) setField('newEmail', e.target.value.trim()); else setField('email', e.target.value.trim()); $('#mail-err').textContent = ''; put($('#mails'), hint(e.target.value)); }
});
document.addEventListener('submit', (e) => { if (e.target.id === 'who') { e.preventDefault(); $('[data-act=submit]').click(); } });

/* ---------- 没有结果的提交：刷新、断网、杀掉浏览器之后都能找回 ---------- */
const getSent = () => { const s = store.get('sent', {}); return s && typeof s === 'object' ? s : {}; };
const setSent = (key, ev) => { const s = getSent(); if (ev) s[key] = { at: Date.now(), ev }; else delete s[key]; store.set('sent', s); };
let recovering = false;
export async function recover() {
  if (recovering || lock.busy) return;
  recovering = true;
  try {
    for (const [key, { at, ev } = {}] of Object.entries(getSent())) {
      const { order } = await api('POST', '/api/orders/recover', { idempotencyKey: key });
      if (order) {
        saveOrder(order);
        if (getCart(ev).key === key) { putCart(ev, { items: [], key: '' }); changed(); }
        setSent(key, 0);
        toast('刚才的订单已提交成功');
        fresh.no = order.orderNo;
        go('#/order/' + order.orderNo);
      } else if (!(Date.now() - at < 60000)) setSent(key, 0); // 一分钟后仍不存在，说明确实没提交上
    }
  } catch { /* 还没恢复网络，下次再试 */ } finally { recovering = false; }
}

async function submit() {
  if (lock.busy) return;
  const edit = getEditing(), at = edit?.event || event(), mail = $('#email').value.trim(), need = !edit || mail;
  if (need && !okMail(mail)) { $('#mail-err').textContent = mail ? '邮箱格式不对' : '填一下邮箱，之后靠它找回订单'; return $('#email').focus(); }
  if (!navigator.onLine) return toast('已离线，联网后再提交', true);
  const n = lines().reduce((s, l) => s + l.qty, 0);
  lock.busy = true; // 确认框开着时就上锁，连点也只会有一个
  if (!(await ask({ title: edit ? '保存修改？' : '确认下单？', ok: edit ? '保存' : '下单', cancel: '再看看', body: html`<dl class="sure"><div><dt>取货</dt><dd>${at.name}<br>${[eventDays(at), at.city].filter(Boolean).join(' ')}</dd></div><div><dt>商品</dt><dd>${n} 件，${yuan(total())}</dd></div><div><dt>邮箱</dt><dd>${mail || edit.email}</dd></div></dl>` }))) { lock.busy = false; return; }
  document.activeElement?.blur?.();
  drawFoot();
  let next = '';
  try {
    for (let tries = 0; ;) {
      const c = active(), e = getEditing(), ev = S.event;
      if (!e && !c.key) { c.key = uid(); saveActive(c); } // 先存下来再发，刷新后重试仍是同一个键
      if (!e) setSent(c.key, ev);
      const body = { items: wire(c.items), customerLabel: field('customerLabel').slice(0, 20), email: mail, boothKey: store.get('booth', '') };
      try {
        const r = e ? await api('PUT', '/api/orders/' + encodeURIComponent(e.orderNo), { ...body, pickupCode: e.pickupCode, version: e.version })
          : await api('POST', '/api/orders', { ...body, eventId: ev, idempotencyKey: c.key }, { 'X-Visitor-Id': visitorId() });
        if (!e) setSent(c.key, 0);
        saveOrder(r.order);
        if (e) store.del('editing'); else putCart(ev, { items: [], key: '' });
        dropQuote();
        fresh.no = r.order.orderNo;
        next = '#/order/' + r.order.orderNo;
        break;
      } catch (err) {
        const unsure = err.status === 0 || err.status >= 500; // 不知道服务端收到没有
        if (!e && !unsure) setSent(c.key, 0);
        if (!e && unsure && ++tries < 3) { await new Promise((ok) => setTimeout(ok, 700 * tries)); continue; } // 幂等，重发不会多单
        if (err.code === 'PRICE_CHANGED') {
          const ok = await ask({ title: '价格变了', ok: '按新价提交', cancel: '再看看', body: html`${err.changes.map((x) => html`${x.name} ${x.spec}  ${yuan(x.oldPrice)} → ${yuan(x.newPrice)}\n`)}合计 ${yuan(err.total)}` });
          if (!ok) break;
          const c2 = active();
          for (const x of err.changes) { const it = c2.items.find((i) => i.skuId === x.skuId); if (it) it.price = x.newPrice; }
          saveActive(c2); // 幂等键不变
          continue;
        }
        if (e && ['ORDER_CHANGED', 'ORDER_CLOSED', 'ORDER_NOT_FOUND'].includes(err.code)) {
          store.del('editing'); dropQuote();
          await syncOrder(e).catch(() => {});
          next = '#/order/' + e.orderNo;
        }
        if (err.code === 'IDEMPOTENCY_MISMATCH') { c.key = ''; saveActive(c); }
        toast(unsure ? '没有收到回应，再点一次，不会重复下单' : err.message, true);
        break;
      }
    }
  } finally { lock.busy = false; changed(); }
  if (next) go(next); else { loadQuote(); redraw(); }
}
export const checkoutActs = {
  submit,
  mail(b) { const i = $('#email'); i.value = b.dataset.v; i.dispatchEvent(new Event('input', { bubbles: true })); $('#customerLabel').focus(); },
};
