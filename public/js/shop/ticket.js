/* 取件票：下单成功后像热敏打印机那样一段一段吐出来，撕下，再滚出取件码 */
import { $, html, icon, raw, when, yuan } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { calm, confetti, shatter } from '/js/lib/motion.js';
import { conf } from '/js/lib/site.js';
import { eventDays, eventPlace } from '/js/lib/goods.js';
import { changed, findSku, getEditing, S, setEvent } from '/js/shop/state.js';
import { empty, fill, go, isAt, page, sheetEl, show, title } from '/js/shop/sheet.js';
import { dropQuote } from '/js/shop/cart.js';
import { fresh } from '/js/shop/checkout.js';
import { dropOrder, getOrder, STATUS, syncOrder } from '/js/shop/mine.js';

const { gsap } = window, FEW = 3; // 明细超过这么多行就先收起来
function slip(o) {
  const p = o.status === 'pending', e = o.event, n = o.items.reduce((s, i) => s + i.qty, 0), line = (i) => html`<li><span>${i.name} <span class="mute">${i.spec} ×${i.qty}</span></span><b class="num">${yuan(i.price * i.qty)}</b></li>`;
  return html`<div class="slip ${p ? '' : 'shut'}"><header><b>${conf.site.circleName}</b><span>${e?.name}</span></header>
    <div class="ring"><span class="code" aria-label="取件码 ${o.pickupCode}">${[...o.pickupCode].map((c) => html`<i>${c}</i>`)}</span></div>
    <p class="state">${p ? '到摊位报这个码取货' : o.status === 'cancelled' ? (o.cancelBy === 'expired' ? '超时未取，已取消' : '已取消') : STATUS[o.status]}</p>
    ${e && (e.startsOn || e.place || e.booth || e.hours) && html`<dl class="where">${[['时间', [eventDays(e), e.hours].filter(Boolean).join(' ')], ['地点', eventPlace(e)]].map(([k, v]) => v && html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`}
    <hr><details class="bill" ${raw(o.items.length > FEW ? '' : 'open')}><summary>共 ${n} 件<b class="num">${yuan(o.totalAmount)}</b>${icon('down')}</summary><ul>${o.items.map(line)}</ul></details>
    <div class="keep"><button data-act="copy-no" data-no="${o.orderNo}"><small>订单号</small><b class="num">${o.orderNo}</b>${icon('copy')}</button><p>换了手机，用订单号${o.email && html`或 ${o.email}`} 找回</p>${p && o.holdUntil > 0 && html`<p>保留到 ${when(o.holdUntil - 1).slice(5)}</p>`}<p>${[o.customerLabel, when(o.createdAt).slice(5)].filter(Boolean).join('　')} 下单</p></div></div>`;
}
page('order', 'slip', (no) => {
  const o = getOrder(no);
  title('');
  if (!o) return fill(empty('这台设备上没有这笔订单', html`<a class="btn" href="#/orders">找回订单</a>`));
  const p = o.status === 'pending';
  fill(html`<div class="printer" aria-hidden="true"></div><div class="feed">${slip(o)}</div>`,
    p ? html`<button class="btn warn sm" data-act="cancel" data-no="${no}">取消</button><button class="btn soft sm" data-act="edit" data-no="${no}">修改</button><button class="btn sm" data-act="save-slip" data-no="${no}">${icon('save')}存图</button>` : html`<a class="btn soft" href="#/orders">返回订单</a>`);
  if (fresh.no === no) { fresh.no = ''; print(o); }
});

/** 走纸：转一段停一下，共 7 段；最后撕下来弹一弹，再滚出四位数字。点一下可以跳过走纸 */
function print(o) {
  if (calm) return;
  const el = $('.slip'), code = $('.code', el), digits = [...code.children], tl = gsap.timeline(), N = 7;
  sheetEl.dataset.printing = '1';
  gsap.set(el, { yPercent: -101 }); gsap.set(digits, { opacity: 0 });
  for (let i = 1; i <= N; i++) tl.to(el, { yPercent: -101 * (1 - i / N), duration: .15, ease: 'power2.inOut', onStart: () => navigator.vibrate?.(8) }, '+=.07');
  tl.to(el, { y: 16, rotation: 1.6, duration: .12, ease: 'power2.in' }).to(el, { y: 0, rotation: 0, duration: .7, ease: 'elastic.out(1.1, .45)' });
  const roll = tl.duration() - .5;
  tl.add(() => { delete sheetEl.dataset.printing; }, roll);
  tl.fromTo(digits, { y: 34, scale: .5, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: .45, stagger: .08, ease: 'back.out(2.4)' }, roll);
  digits.forEach((d, i) => tl.to(d, { duration: .5 + i * .16, scrambleText: { text: o.pickupCode[i], chars: '0123456789', speed: .9 }, ease: 'none' }, roll));
  tl.add(() => { if (!isAt('order', o.orderNo)) return; const r = code.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + r.height / 2); gsap.fromTo(digits, { scale: 1.22 }, { scale: 1, duration: .5, stagger: .04, ease: 'back.out(3)', clearProps: 'transform' }); });
  tl.eventCallback('onComplete', () => gsap.set(el, { clearProps: 'transform' }));
  const skip = () => { if (tl.time() < roll) tl.time(roll - .12); };
  sheetEl.addEventListener('pointerdown', skip, { once: true });
  (function watch() { if (!el.isConnected) return tl.kill(); if (tl.isActive()) requestAnimationFrame(watch); })(); // 中途关掉就停
}

/** 把取件单画成图片。微信、iOS 里不能直接下载，所以弹出来让人长按保存 */
async function slipImage(o) {
  await Promise.all(['italic 700 40px', '700 32px', '500 34px'].map((f) => document.fonts?.load(f + ' Chakra'))).catch(() => {});
  const e = o.event, info = e ? [e.name, [eventDays(e), e.hours].filter(Boolean).join(' '), eventPlace(e)].filter(Boolean) : [];
  const c = Object.assign(document.createElement('canvas'), { width: 900, height: 1010 + info.length * 48 + o.items.length * 56 }), g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, c.width, c.height);
  bg.addColorStop(0, '#ffc4dc'); bg.addColorStop(.45, '#dcd4fb'); bg.addColorStop(1, '#a5d8ff');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.fillRect(44, 44, c.width - 88, c.height - 88);
  const halo = new Image();
  await new Promise((r) => { halo.onload = halo.onerror = r; halo.src = '/img/halo-soft.svg'; });
  try { g.drawImage(halo, 170, 160, 560, 354); } catch {}
  const cn = '"PingFang SC","Microsoft YaHei",sans-serif', INK = '#27336f', MUTE = '#5d6899';
  const t = (s, x, y, font, color, align = 'center', max) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y, max); };
  t(conf.site.circleName, 450, 130, `italic 700 44px Chakra,${cn}`, INK);
  t(o.pickupCode, 450, 410, 'italic 700 210px Chakra', INK);
  t('取件码', 450, 560, `700 36px ${cn}`, INK);
  let y = 624;
  info.forEach((s, i) => { t(s, 450, y, `${i ? 400 : 700} ${i ? 30 : 36}px ${cn}`, i ? MUTE : INK, 'center', 740); y += 48; });
  t(`订单号 ${o.orderNo}`, 450, y + 14, `500 34px Chakra,${cn}`, INK); y += 90;
  g.fillStyle = '#ff9cc3'; g.fillRect(90, y - 30, 720, 3); y += 24;
  for (const i of o.items) { t(`${i.name} ${i.spec} ×${i.qty}`, 90, y, `30px ${cn}`, INK, 'left', 560); t(yuan(i.price * i.qty), 810, y, '700 32px Chakra', INK, 'right'); y += 56; }
  t(yuan(o.totalAmount), 810, y + 40, '700 54px Chakra', INK, 'right');
  t(when(o.createdAt), 90, y + 36, '500 28px Chakra', MUTE, 'left');
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(URL.createObjectURL(b)) : no(new Error('生成失败'))), 'image/png'));
}

export const ticketActs = {
  'copy-no': (b) => copy(b.dataset.no, '订单号已复制'),
  'save-slip': (b) => busy(b, async () => {
    try { const url = await slipImage(getOrder(b.dataset.no)); lightbox([url], 0, '长按图片保存'); setTimeout(() => URL.revokeObjectURL(url), 300000); } catch { toast('生成失败，请直接截图', true); }
  }),
  edit: (b) => busy(b, async () => {
    let o = getOrder(b.dataset.no);
    try { o = await syncOrder(o); } catch (e) { return toast(e.message, true); }
    if (o.status !== 'pending') { toast(STATUS[o.status] + '，不能改了', true); return show(); }
    const items = [], orig = {};
    for (const l of o.items) {
      orig[l.skuId] = (orig[l.skuId] || 0) + l.qty;
      const same = items.find((i) => i.skuId === l.skuId);
      if (same) same.qty += l.qty; else items.push({ ...l, price: findSku(l.skuId)[1]?.price ?? l.price }); // 只代表“现在看到的单价”
    }
    store.set('editing', { orderNo: o.orderNo, pickupCode: o.pickupCode, version: o.version, customerLabel: o.customerLabel, email: o.email, eventId: o.event.id, event: o.event, items, orig });
    S.mode = 'pickup'; setEvent(o.event.id); store.set('cartFold', false);
    dropQuote(); changed();
    go('#/cart');
  }),
  'edit-quit'() { const e = getEditing(); store.del('editing'); dropQuote(); changed(); if (e) go('#/order/' + e.orderNo); },
  async cancel(b) {
    const no = b.dataset.no, o = getOrder(no) || getEditing();
    if (!(await ask({ title: '取消订单？', body: '取件码会立刻失效', ok: '取消订单', cancel: '保留', danger: true }))) return;
    let done = false;
    await busy(b, async () => {
      try { await api('POST', `/api/orders/${encodeURIComponent(no)}/cancel`, { pickupCode: o.pickupCode }); done = true; } catch (e) { toast(e.message, true); await syncOrder(o).catch(() => {}); }
    });
    if (getEditing()?.orderNo === no && (done || getOrder(no)?.status !== 'pending')) { store.del('editing'); dropQuote(); changed(); }
    if (!done) return go('#/order/' + no);
    dropOrder(no);
    const el = $('.slip');
    if (el && isAt('order', no)) { shatter(el); el.style.visibility = 'hidden'; if (!calm) await new Promise((r) => setTimeout(r, 750)); }
    toast('已取消');
    if (isAt('order', no) || !sheetEl.open) go('#/orders');
  },
};
