/* 结算：核对取货地点和商品 → 邮箱选填 → 再确认一次 → 提交。断网、刷新、连点都不会多单 */
import { $, html, icon, patch, put, raw, yuan } from '/js/lib/dom.js';
import { store, uid } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { ask, pic, toast } from '/js/lib/ui.js';
import { dealText, eventDays, soldAt, specOf, whenWhere } from '/js/lib/goods.js';
import { lang, t, tx } from '/js/lib/i18n.js';
import { conf } from '/js/lib/site.js';
import { active, changed, event, getCart, getEditing, product, putCart, S, saveActive } from '/js/shop/state.js';
import { empty, fill, go, lock, page, route, show, title } from '/js/shop/sheet.js';
import { blocked, dealsAtPay, dropQuote, lines, loadQuote, nearText, onQuote, saving, total, wire } from '/js/shop/cart.js';
import { dealLine } from '/js/shop/list.js';
import { codeNow, dropCode, visitor, whyNot } from '/js/shop/coupon.js';
import { saveOrder, syncOrder } from '/js/shop/mine.js';

/** 和服务器用同一条规则：11@11、a@b 这种不算邮箱 */
export const okMail = (v) => v.length <= 100 && /^[^\s@<>"',;:\\()[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(v);
const mask = (e) => e.replace(/^(.)(.*?)(.?)@/, (_, x, m, z) => `${x}${m ? '***' : ''}${z}@`);
export const fresh = { no: '' }; // 刚提交成功的订单号，票据页据此播放出票动画

/* 称呼和邮箱记在这台设备上，下次自动填好。改单时先带出原来的；本机记得的邮箱对得上，就显示完整的 */
function field(k) {
  const e = getEditing(), own = store.get(k, '');
  if (!e) return own;
  if (k === 'email') return e.newEmail ?? (own && mask(own) === e.email ? own : '');
  return e[k] ?? '';
}
const setField = (k, v) => { const e = getEditing(); if (e) store.set('editing', { ...e, [k === 'email' ? 'newEmail' : k]: v }); else store.set(k, v); };

/** 本场优惠：有哪几条、这单用上了哪条、还差多少。顾客不用填，自动减 */
function here(sv) {
  const l = dealsAtPay().filter((d) => !d.pids.length || d.pids.some((id) => product(id) && soldAt(product(id), S.event))); if (!l.length) return '';
  return html`<section class="here"><h3>${t('本场优惠')}</h3><ul>${l.map((d) => { const on = sv.auto > 0 && sv.deal?.id === d.id, more = !on && sv.near?.deal?.id === d.id && nearText(sv.near); return html`<li class="${on ? 'on' : ''}">${dealLine(d)}${on ? html`<em>${icon('check')}${t('已减 {m}', { m: yuan(sv.auto) })}</em>` : more ? html`<small>${more}</small>` : ''}</li>`; })}</ul></section>`;
}
function goods() {
  const ls = lines(), n = ls.reduce((s, l) => s + l.qty, 0), many = ls.length > 3, sv = saving(true);
  return html`${here(sv)}<details class="bill-box" ${raw(many ? '' : 'open')}><summary>${t('共 {n} 件', { n })}<b class="num">${yuan(total(true))}</b>${icon('down')}</summary><ul>${ls.map((l) => html`<li>${pic(l.image, tx(l.name))}<span>${tx(l.name)}<small>${tx(specOf(l.name, l.spec))} ×${l.qty}</small>${l.bad && html`<small class="bad">${l.bad}</small>`}</span><b class="num">${yuan(l.sub)}</b></li>`)}${sv.auto > 0 && html`<li class="cut"><span>${sv.deal ? dealText(sv.deal) : t('优惠')}</span><b class="num">−${yuan(sv.auto)}</b></li>`}${sv.coded > 0 && html`<li class="cut"><span>${t('优惠码')} ${codeNow()}</span><b class="num">−${yuan(sv.coded)}</b></li>`}</ul></details>`;
}
page('checkout', 'mid', (_, first) => {
  const e = getEditing(), at = e?.event || event(), c = active();
  title(e ? t('确认修改') : t('确认订单'));
  if (!c.items.length || (!at && S.products)) return fill(empty(t('购物车是空的'), html`<button class="btn" data-act="close">${t('去逛逛')}</button>`));
  if (!at) return fill(html`<div class="ghost"></div>`);
  if (!first && $('#who')) { const open = $('.bill-box').open; put($('#bill'), goods()); $('.bill-box').open = open; return drawFoot(); } // 只更新金额，不碰正在填的框
  fill(html`<div class="check"><div><section class="take"><h3>${icon('pin')}${tx(at.name)}</h3><dl>${whenWhere(at).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></section>
      <form id="who" novalidate><label>${t('邮箱')}<em>${t('选填')}</em><input id="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" enterkeyhint="done" maxlength="100" value="${field('email')}" placeholder="${e?.email || 'name@example.com'}"></label><p class="err" id="mail-err" role="alert"></p>
        <p class="vow">${icon('lock')}<span>${conf.mail ? t('只用来找回订单，并发一份取件码给你。') : t('只用来找回订单。')}${t('不发广告，不给任何人。')}${conf.rules.mailDays > 0 && t('订单结束 {n} 天后自动删除。', { n: conf.rules.mailDays })}<br>${t('不填也行，下单后把取件码截个图。')}</span></p></form></div><div id="bill">${goods()}</div></div>`);
  drawFoot();
});
function drawFoot() {
  const e = getEditing();
  patch($('#sfoot'), html`<div class="sum"><small>${t('到场付款')}</small><b class="num">${yuan(total(true))}</b></div><button class="btn ${lock.busy ? 'busy' : ''}" data-act="submit" ${raw(blocked() || lock.busy ? 'disabled' : '')}>${e ? t('保存修改') : t('确认下单')}</button>`);
}
const redraw = () => { if (route().a === 'checkout') show(); };
onQuote(redraw);
document.addEventListener('input', (e) => {
  if (e.target.id === 'email') { setField('email', e.target.value.trim()); $('#mail-err').textContent = ''; }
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
        toast(t('刚才的订单已提交成功'));
        fresh.no = order.orderNo;
        go('#/order/' + order.orderNo);
      } else if (!(Date.now() - at < 60000)) setSent(key, 0); // 一分钟后仍不存在，说明确实没提交上
    }
  } catch { /* 还没恢复网络，下次再试 */ } finally { recovering = false; }
}

async function submit() {
  if (lock.busy) return;
  const edit = getEditing(), at = edit?.event || event(), mail = $('#email').value.trim();
  if (mail && !okMail(mail)) { $('#mail-err').textContent = t('邮箱格式不对，改一下或清空'); return $('#email').focus(); }
  if (!navigator.onLine) return toast(t('已离线，联网后再提交'), true);
  const n = lines().reduce((s, l) => s + l.qty, 0);
  let next = '', seen = total(true); // 以确认框里写的数为准：框开着时价格变了，提交时会再问一次
  lock.busy = true; // 确认框开着时就上锁，连点也只会有一个
  if (!(await ask({ title: edit ? t('保存修改？') : t('确认下单？'), ok: edit ? t('保存') : t('下单'), cancel: t('再看看'), body: html`<dl class="sure"><div><dt>${t('取货')}</dt><dd>${tx(at.name)}<br>${[eventDays(at), tx(at.city)].filter(Boolean).join(' ')}</dd></div><div><dt>${t('商品')}</dt><dd>${t('共 {n} 件', { n })}　${yuan(seen)}</dd></div>${(mail || edit?.email) && html`<div><dt>${t('邮箱')}</dt><dd>${mail || edit.email}</dd></div>`}</dl>` }))) { lock.busy = false; return; }
  document.activeElement?.blur?.();
  drawFoot();
  try {
    for (let tries = 0; ;) {
      const c = active(), e = getEditing(), ev = S.event;
      if (!e && !c.key) { c.key = uid(); saveActive(c); } // 先存下来再发，刷新后重试仍是同一个键
      if (!e) setSent(c.key, ev);
      const body = { items: wire(c.items), customerLabel: e?.customerLabel || '', email: mail, boothKey: boothKey(), lang, seen, ...(codeNow() && { code: codeNow() }) };
      try {
        const r = e ? await api('PUT', '/api/orders/' + encodeURIComponent(e.orderNo), { ...body, pickupCode: e.pickupCode, version: e.version }, visitor())
          : await api('POST', '/api/orders', { ...body, eventId: ev, idempotencyKey: c.key }, visitor());
        if (!e) setSent(c.key, 0);
        saveOrder(r.order);
        if (e) store.del('editing'); else putCart(ev, { items: [], key: '' });
        dropQuote(); if (r.order.code) dropCode(); // 用掉了；没用上的留着下次用
        fresh.no = r.order.orderNo;
        next = '#/order/' + r.order.orderNo;
        break;
      } catch (err) {
        const unsure = err.status === 0 || err.status >= 500; // 不知道服务端收到没有
        if (!e && !unsure) setSent(c.key, 0);
        if (!e && unsure && ++tries < 3) { await new Promise((ok) => setTimeout(ok, 700 * tries)); continue; } // 幂等，重发不会多单
        if (err.code === 'PRICE_CHANGED') {
          const ok = await ask({ title: t('价格变了'), ok: t('按新价提交'), cancel: t('再看看'), body: html`${err.why && `${whyNot(err.why)}\n`}${err.changes.map((x) => html`${tx(x.name)} ${tx(x.spec)}  ${yuan(x.oldPrice)} → ${yuan(x.newPrice)}\n`)}${t('合计')} ${yuan(err.total)}` });
          if (!ok) break;
          seen = err.total; const c2 = active();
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
        toast(unsure ? t('没有收到回应，再点一次，不会重复下单') : err.message, true);
        break;
      }
    }
  } finally { lock.busy = false; changed(); }
  if (next) go(next); else { loadQuote(); redraw(); }
}
/** 只认文字：这里要是混进别的东西，宁可当没有，也不能让整单发不出去 */
function boothKey() { const k = store.get('booth', ''); return typeof k === 'string' ? k.slice(0, 40) : ''; }
export const checkoutActs = {
  submit,
};
