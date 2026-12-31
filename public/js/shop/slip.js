/* 取件单存成图片。不在首屏里，见 ticket.js 的 ready */
import { when, yuan } from '/js/lib/dom.js';
import { toast } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { conf } from '/js/lib/site.js';
import { t, tx } from '/js/lib/i18n.js';
import { dayLines, eventDays, eventPlace, specOf } from '/js/lib/goods.js';

export async function slipImage(o) {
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
export async function saveImage(blob, name) {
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
