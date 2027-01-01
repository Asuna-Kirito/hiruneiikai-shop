/* 日报发出去的几种样子：一段文字、一张图、Word、Excel */
import { $, html, icon, when, yuan } from '/js/lib/dom.js';
import { copy, toast } from '/js/lib/ui.js';
import { oneDay } from '/js/lib/goods.js';
import { saveImage } from '/js/shop/slip.js';
import { ctx, DAY, dayText, popup } from '/admin/js/core.js';

const nameOf = (g) => g.name + (g.spec && g.spec !== '默认' ? ' ' + g.spec : ''), part = (r) => r.day === dayText(Date.now());
/** 场次：只看一场的写那一场，不然有几场写几场 */
const where = (r, event) => (event ? ctx.events.find((e) => String(e.id) === String(event))?.name || '' : r.shows.map((s) => s.name).join('、'));
/** 钱的那几行，文字和图片共用：[名目, 金额, 正负] */
const lines = (r) => [['收到的钱', r.got, 1], ...r.more.map((s) => [s.name, s.amount, 1]), ['商品成本', r.unit, -1], ...(r.ship ? [['邮费', r.ship, -1]] : []), ...r.extras.filter(([, v]) => v).map(([k, v]) => [k, v, -1]), ...r.out.map((s) => [s.name, s.amount, -1])];
const result = (r) => `${part(r) ? '到现在' : ''}${r.net < 0 ? '亏了' : '赚了'} ${yuan(Math.abs(r.net))}`;
export function briefText(r, event) {
  return [`【日报】${oneDay(r.day, true)}${where(r, event) && '　' + where(r, event)}`, result(r), '', `新下单 ${r.made} 单 ${yuan(r.madeAmount)}，取走 ${r.sold} 单${r.off ? `，取消 ${r.off} 单` : ''}`, ...lines(r).map(([k, v, s]) => `${k} ${s < 0 && v ? '−' : ''}${yuan(v)}`),
    ...(r.top.length ? ['', '下单最多', ...r.top.slice(0, 5).map((x, i) => `${i + 1}. ${nameOf(x)} ${x.qty} 件`)] : []), ...(r.shows.length ? ['', ...r.shows.map((s) => `${s.name}：收 ${yuan(s.got + s.other)}，${s.net < 0 ? '亏' : '赚'} ${yuan(Math.abs(s.net))}`)] : []), ...(r.blank ? ['', `有 ${r.blank} 款没填成本，按 0 算的`] : [])].join('\n');
}
async function briefImage(r, event) {
  await Promise.all(['700 32px', '700 90px'].map((f) => document.fonts?.load(f + ' Chakra'))).catch(() => {});
  const l = lines(r), top = r.top.slice(0, 10), W = 900, H = 420 + l.length * 54 + 60 + (top.length ? 100 + top.length * 62 : 0) + (r.shows.length ? 100 + r.shows.length * 54 : 0) + (r.blank ? 54 : 0) + 130, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d'), cn = getComputedStyle(document.body).fontFamily, INK = '#27336f', MUTE = '#5d6899', tone = r.net < 0 ? '#c2183a' : '#147a4d';
  const bg = g.createLinearGradient(0, 0, W, 0); ['#ffc4dc', '#dcd4fb', '#a5d8ff'].forEach((v, i) => bg.addColorStop(i / 2, v)); g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.fillRect(36, 36, W - 72, H - 72);
  /** 太长的字收成省略号，不压扁 */
  const fit = (s, max) => { if (g.measureText(s).width <= max) return s; const a = [...s]; while (a.length && g.measureText(a.join('') + '…').width > max) a.pop(); return a.join('') + '…'; }, text = (s, x, y1, font, color, align = 'left', max = 740) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(fit(s, max), x, y1); }, num = (px) => `700 ${px}px Chakra,${cn}`, head = (s) => { y += 34; g.fillStyle = '#ff9cc3'; g.fillRect(80, y, 740, 3); y += 54; text(s, 80, y, `700 32px ${cn}`, INK); y += 48; };
  let y = 110; text(`${oneDay(r.day, true)} 日报`, 80, y, `700 42px ${cn}`, INK); text(ctx.site.name || '', 820, y, `400 26px ${cn}`, MUTE, 'right', 340); y += 50; text(where(r, event) || ' ', 80, y, `400 26px ${cn}`, MUTE); y += 74; text(`${part(r) ? '到现在' : ''}${r.net < 0 ? '亏了' : '赚了'}`, 80, y, `400 32px ${cn}`, INK); y += 92; text(yuan(Math.abs(r.net)), 80, y, num(90), tone); y += 64;
  for (const [k, v, s] of l) { text(k, 80, y, `400 29px ${cn}`, INK, 'left', 480); text((s < 0 && v ? '−' : '') + yuan(v), 820, y, num(30), INK, 'right'); y += 54; } text(`新下单 ${r.made} 单，取走 ${r.sold} 单${r.off ? `，取消 ${r.off} 单` : ''}`, 80, y + 4, `400 25px ${cn}`, MUTE); y += 10;
  if (top.length) { head('下单最多'); for (const [i, x] of top.entries()) { text(`${i + 1}. ${nameOf(x)}`, 80, y, `400 28px ${cn}`, INK, 'left', 590); text(`${x.qty} 件`, 820, y, num(28), INK, 'right'); g.fillStyle = '#e8f1fb'; g.fillRect(80, y + 14, 740, 7); g.fillStyle = '#3b8fe0'; g.fillRect(80, y + 14, 740 * x.qty / top[0].qty, 7); y += 62; } y -= 20; }
  if (r.shows.length) { head('各场'); for (const s of r.shows) { text(s.name, 80, y, `400 28px ${cn}`, INK, 'left', 360); text(`收 ${yuan(s.got + s.other)}`, 630, y, num(26), MUTE, 'right', 190); text((s.net < 0 ? '−' : '+') + yuan(Math.abs(s.net)), 820, y, num(28), s.net < 0 ? '#c2183a' : '#147a4d', 'right', 180); y += 54; } y -= 20; }
  if (r.blank) text(`有 ${r.blank} 款没填成本，按 0 算的`, 80, y + 24, `400 25px ${cn}`, '#8a5a00'); text(when(Date.now()).slice(0, 16), 820, H - 62, num(22), MUTE, 'right');
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/png'));
}
export async function share(r, event) {
  const text = briefText(r, event), from = dayText(Date.parse(r.day + 'T00:00:00+08:00') - 30 * DAY); let blob = null, url = '';
  const w = popup('br-pop', html`<h2>发出去、存下来</h2><div class="br-img"></div><div class="acts"><button class="btn sm" data-b="img">${icon('image')}存图片</button><button class="btn sm" data-b="text">${icon('copy')}复制简报</button></div><details><summary>简报的文字</summary><pre>${text}</pre></details><div class="acts"><a class="btn soft sm" href="/api/admin/books.docx?day=${r.day}&event=${event || ''}" download>${icon('save')}详细报告 Word</a><a class="btn soft sm" href="/api/admin/books.xlsx?from=${from}&to=${r.day}" download>${icon('save')}近一个月 Excel</a></div>`);
  w.addEventListener('close', () => url && URL.revokeObjectURL(url)); w.addEventListener('click', (e) => { const b = e.target.closest('[data-b]')?.dataset.b; if (b === 'text') copy(text); if (b === 'img' && blob) saveImage(blob, `日报 ${r.day}.png`); });
  try { blob = await briefImage(r, event); url = URL.createObjectURL(blob); const i = Object.assign(new Image(), { src: url, alt: `${oneDay(r.day)}日报图片` }); $('.br-img', w)?.append(i); } catch { toast('图片没画出来，刷新再试', true); }
}
