/* 取件票：下单成功后像热敏打印机那样一段一段吐出来，撕下，再滚出取件码 */
import { $, html, icon, raw, when, yuan } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { calm, confetti, gsap, tear } from '/js/lib/motion.js';
import { conf, mark } from '/js/lib/site.js';
import { t, tx } from '/js/lib/i18n.js';
import { billLines, dayLines, eventDays, eventPlace, specOf, whenWhere } from '/js/lib/goods.js';
import { changed, findSku, getEditing, PATHS, S, setEvent } from '/js/shop/state.js';
import { setMode } from '/js/shop/list.js';
import { empty, fill, go, isAt, page, sheetEl, show, title } from '/js/shop/sheet.js';
import { dropQuote } from '/js/shop/cart.js';
import { fresh } from '/js/shop/checkout.js';
import { dropOrder, getOrder, STATUS, syncOrder, why } from '/js/shop/mine.js';

const FEW = 3; // 明细超过这么多行就先收起来
function slip(o) {
  const p = o.status === 'pending', e = o.event, n = o.items.reduce((s, i) => s + i.qty, 0), line = (i) => html`<li class="${i.head ? '' : 'more'}"><span>${i.head && tx(i.name)} <span class="mute">${tx(i.say)} ×${i.qty}</span></span><b class="num">${yuan(i.price * i.qty)}</b></li>`;
  const info = whenWhere(e);
  return html`<div class="slip ${p ? '' : 'shut'}"><header>${mark()}<span>${tx(e?.name)}</span></header>
    <div class="ring"><span class="code" aria-label="${t('取件码')} ${o.pickupCode}">${[...o.pickupCode].map((c, i) => html`<i style="--i:${i}">${c}</i>`)}</span>${!p && html`<em class="stamp ${o.status}">${o.status === 'picked_up' ? t('取货完成') : STATUS.cancelled}</em>`}</div>
    <p class="state">${p ? t('到摊位报这个码取货') : o.status === 'picked_up' ? `${when(o.pickedUpAt).slice(5)} ${t('已取走，谢谢')}` : why(o)}</p>
    ${o.note && html`<p class="told"><b>${t('摊主留言')}</b>${o.note}</p>`}
    ${info.length > 0 && html`<dl class="where">${info.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`}
    <hr><details class="bill" ${raw(o.items.length > FEW ? '' : 'open')}><summary>${t('共 {n} 件', { n })}<b class="num">${yuan(o.totalAmount)}</b>${icon('down')}</summary><ul>${billLines(o.items).map(line)}${o.cut > 0 && html`<li class="cut"><span>${t('优惠')}${o.code && ` ${o.code}`}</span><b class="num">−${yuan(o.cut)}</b></li>`}</ul></details>
    <div class="keep"><button data-act="copy-no" data-no="${o.orderNo}"><small>${t('订单号')}</small><b class="num">${o.orderNo}</b>${icon('copy')}</button><p>${o.email ? html`${t('换了手机，用订单号和邮箱找回')}<br>${o.email}` : t('没留邮箱。存图或记下订单号，换手机时靠它找回')}</p>${p && o.holdUntil > 0 && html`<p>${t('保留到')} ${when(o.holdUntil - 1).slice(5)}</p>`}<p>${o.customerLabel && html`${o.customerLabel}　`}${t('下单时间')} ${when(o.createdAt).slice(5)}</p></div></div>`;
}
page('order', 'slip', (no) => {
  const o = getOrder(no);
  title('');
  if (!o) return fill(empty(t('这台设备上没有这笔订单'), html`<a class="btn" href="#/find/${no}">${t('找回订单')}</a>`));
  fill(html`<div class="printer" aria-hidden="true"></div><div class="feed">${slip(o)}</div>`,
    o.status === 'pending' ? html`<button class="btn" data-act="save-slip" data-no="${no}">${icon('save')}${t('存图')}</button>` : html`<a class="btn soft" href="#/orders">${t('我的订单')}</a>`);
  if (fresh.no === no) { fresh.no = ''; print(o); }
});

/** 走纸：转一段停一下，共 7 段；最后撕下来弹一弹，再滚出四位数字。点一下可以跳过走纸 */
function print(o) {
  if (calm || !gsap) return;
  const el = $('.slip'), code = $('.code', el), digits = [...code.children], tl = gsap.timeline(), N = 7;
  sheetEl.dataset.printing = '1';
  gsap.set(el, { yPercent: -101 }); gsap.set(digits, { opacity: 0 });
  for (let i = 1; i <= N; i++) tl.to(el, { yPercent: -101 * (1 - i / N), duration: .15, ease: 'power2.inOut', onStart: () => navigator.vibrate?.(8) }, '+=.07');
  tl.to(el, { y: 16, rotation: 1.6, duration: .12, ease: 'power2.in' }).to(el, { y: 0, rotation: 0, duration: .7, ease: 'elastic.out(1.1, .45)' });
  const roll = tl.duration() - .5;
  tl.add(() => { delete sheetEl.dataset.printing; }, roll);
  tl.fromTo(digits, { y: 34, scale: .5, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: .45, stagger: .08, ease: 'back.out(2.4)' }, roll);
  digits.forEach((d, i) => tl.to(d, { duration: .5 + i * .16, scrambleText: { text: o.pickupCode[i], chars: '0123456789', speed: .9 }, ease: 'none' }, roll));
  tl.add(() => { if (!isAt('order', o.orderNo)) return; const r = code.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + r.height / 2); code.classList.add('shine'); gsap.fromTo(digits, { scale: 1.22 }, { scale: 1, duration: .5, stagger: .04, ease: 'back.out(3)', clearProps: 'transform' }); });
  tl.eventCallback('onComplete', () => gsap.set(el, { clearProps: 'transform' }));
  const skip = () => { if (tl.time() < roll) tl.time(roll - .12); };
  sheetEl.addEventListener('pointerdown', skip, { once: true });
  (function watch() { if (!el.isConnected) return tl.kill(); if (tl.isActive()) requestAnimationFrame(watch); })(); // 中途关掉就停
}

/* ---------- 存图 ---------- */
async function slipImage(o) {
  await Promise.all(['italic 700 40px', '700 32px', '500 34px'].map((f) => document.fonts?.load(f + ' Chakra'))).catch(() => {});
  const e = o.event, info = e ? [tx(e.name), ...(e.days?.length ? [[eventDays(e), tx(e.city)].filter(Boolean).join(' '), ...dayLines(e)] : [[eventDays(e), tx(e.hours)].filter(Boolean).join(' '), eventPlace(e)])].filter(Boolean) : [];
  const c = Object.assign(document.createElement('canvas'), { width: 900, height: 1010 + info.length * 48 + o.items.length * 56 }), g = c.getContext('2d');
  const grad = (x0, x1, l) => { const x = g.createLinearGradient(x0, 0, x1, 0); l.forEach((v, i) => x.addColorStop(i / (l.length - 1), v)); return x; };
  g.fillStyle = grad(0, 900, ['#ffc4dc', '#dcd4fb', '#a5d8ff']); g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff70'; for (let y = 0; y < c.height; y += 18) for (let x = (y / 18 % 2) * 9; x < 900; x += 18) { g.beginPath(); g.arc(x, y, 3.4, 0, 7); g.fill(); }
  g.fillStyle = '#fff'; g.fillRect(44, 44, c.width - 88, c.height - 88);
  const halo = new Image();
  await new Promise((r) => { halo.onload = halo.onerror = r; halo.src = '/img/halo-soft.svg'; });
  try { g.drawImage(halo, 170, 160, 560, 354); } catch {}
  const cn = getComputedStyle(document.body).fontFamily, INK = '#27336f', MUTE = '#5d6899';
  const text = (s, x, y, font, color, align = 'center', max) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y, max); };
  text([tx(conf.site.name), conf.site.circleName].filter(Boolean).join('  '), 450, 130, `italic 700 40px Chakra,${cn}`, INK, 'center', 740);
  text(o.pickupCode, 450, 410, 'italic 700 210px Chakra', grad(220, 680, ['#ff5c9d', '#a06bf0', '#1f9bf5']));
  text(t('取件码'), 450, 560, `700 36px ${cn}`, INK);
  let y = 624;
  info.forEach((s, i) => { text(s, 450, y, `${i ? 400 : 700} ${i ? 30 : 36}px ${cn}`, i ? MUTE : INK, 'center', 740); y += 48; });
  text(`${t('订单号')} ${o.orderNo}`, 450, y + 14, `500 34px Chakra,${cn}`, INK); y += 90;
  g.fillStyle = '#ff9cc3'; g.fillRect(90, y - 30, 720, 3); y += 24;
  for (const i of o.items) { text([tx(i.name), tx(specOf(i.name, i.spec)), '×' + i.qty].filter(Boolean).join(' '), 90, y, `30px ${cn}`, INK, 'left', 560); text(yuan(i.price * i.qty), 810, y, '700 32px Chakra', INK, 'right'); y += 56; }
  if (o.cut > 0) { text([t('优惠'), o.code].filter(Boolean).join(' '), 90, y, `30px ${cn}`, INK, 'left'); text('−' + yuan(o.cut), 810, y, '700 32px Chakra', INK, 'right'); y += 56; }
  text(yuan(o.totalAmount), 810, y + 40, '700 54px Chakra', INK, 'right');
  text(when(o.createdAt), 90, y + 36, '500 28px Chakra', MUTE, 'left');
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/png'));
}
/** 电脑和安卓直接下载；苹果手机和 iPad 弹出系统菜单，点“存储图像”进相册；微信、QQ 里不让下载，只能长按 */
async function saveImage(blob, name) {
  const ua = navigator.userAgent, apple = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1), file = new File([blob], name, { type: 'image/png' }), url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), 300000);
  if (/MicroMessenger|\sQQ\//i.test(ua)) return lightbox([url], 0, { caption: t('长按图片保存'), save: true });
  if (apple && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; return lightbox([url], 0, { caption: t('长按图片保存'), save: true }); }
  }
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  toast(t('已保存到下载'));
}

export const ticketActs = {
  'copy-no': (b) => copy(b.dataset.no, t('订单号已复制')),
  'save-slip': (b) => busy(b, async () => { const o = getOrder(b.dataset.no); try { await saveImage(await slipImage(o), `${t('取件码')} ${o.pickupCode}.png`); } catch { toast(t('生成失败，请直接截图'), true); } }),
  edit: (b) => busy(b, async () => {
    let o = getOrder(b.dataset.no);
    try { o = await syncOrder(o); } catch (e) { return toast(e.message, true); }
    if (o.status !== 'pending') { toast(`${why(o)} ${t('不能改了')}`, true); return show(); }
    const items = [], orig = {};
    for (const l of o.items) {
      orig[l.skuId] = (orig[l.skuId] || 0) + l.qty;
      const same = items.find((i) => i.skuId === l.skuId);
      if (same) same.qty += l.qty; else items.push({ ...l, price: findSku(l.skuId)[1]?.price ?? l.price }); // 只代表“现在看到的单价”
    }
    store.set('editing', { orderNo: o.orderNo, pickupCode: o.pickupCode, version: o.version, customerLabel: o.customerLabel, email: o.email, eventId: o.event.id, event: o.event, items, orig, ...(o.code && { code: o.code }) });
    setEvent(o.event.id); store.set('cartFold', false); dropQuote();
    if (S.mode !== 'pickup') { history.replaceState(null, '', PATHS.pickup + location.hash); setMode('pickup', '', false); } else changed();
    go('#/cart');
  }),
  'edit-quit'() { const e = getEditing(); store.del('editing'); dropQuote(); changed(); if (e) go('#/orders'); },
  async cancel(b) {
    const no = b.dataset.no, o = getOrder(no) || getEditing();
    if (!(await ask({ title: t('取消订单？'), body: t('取件码会立刻失效'), ok: t('取消订单'), cancel: t('保留'), danger: true }))) return;
    let done = false;
    await busy(b, async () => {
      try { await api('POST', `/api/orders/${encodeURIComponent(no)}/cancel`, { pickupCode: o.pickupCode }); done = true; } catch (e) { toast(e.message, true); await syncOrder(o).catch(() => {}); }
    });
    if (getEditing()?.orderNo === no && (done || getOrder(no)?.status !== 'pending')) { store.del('editing'); dropQuote(); changed(); }
    if (!done) return show();
    dropOrder(no);
    const el = $(`.mine li[data-no="${no}"]`);
    if (el) { sheetEl.dataset.printing = '1'; await tear(el); delete sheetEl.dataset.printing; }
    toast(t('已取消'));
    if (isAt('orders', '') || !sheetEl.open) { if (isAt('orders', '')) show(); else go('#/orders'); }
  },
};
