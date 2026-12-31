/* 好看的二维码：圆润的点、粉紫蓝渐变、三个角画成光环、中间放社团标志。
   容错用最高一档，标志只占很小一块；颜色都压得够深，旧手机、打印出来也扫得出 */
import { qrcode } from '/vendor/qrcode.js';
import { own } from '/js/lib/pic.js';

const INK = [[0, '#c81e63'], [.5, '#5a3aa8'], [1, '#174a9c']];
let mark = null;
/** 标志：矢量图按需要的大小画，颜色换深一点 */
const emblem = () => (mark ||= fetch('/img/logo.svg').then((r) => r.text()).then(async (s) => {
  const url = URL.createObjectURL(new Blob([s.replace('<svg ', '<svg width="800" height="800" ').replace('#ffd6e8', '#e0407f').replace('#c1e5ff', '#2f6fd0')], { type: 'image/svg+xml' })), i = new Image();
  i.src = url; await i.decode(); return i;
}).catch(() => { mark = null; return null; }));

function encode(text) {
  for (const level of ['H', 'Q', 'M']) { const q = qrcode(0, level); q.addData(text); q.make(); if (q.getModuleCount() <= 57 || level === 'M') return { q, n: q.getModuleCount(), level }; } // 网址特别长时降一档，点太密反而难扫
}
/** 在画布上画一个，(x, y) 左上角，s 边长，含四周留白 */
export async function paintQr(g, text, x, y, s) {
  const { q, n, level } = encode(text), u = s / (n + 8), at = (k) => (k + 4) * u, pic = await emblem(), hole = pic ? Math.floor(n * (level === 'H' ? .23 : .17) / 2) * 2 + 1 : 0, h0 = (n - hole) / 2, corner = (c, r) => (r < 7 && (c < 7 || c >= n - 7)) || (r >= n - 7 && c < 7);
  const on = (c, r) => c >= 0 && r >= 0 && c < n && r < n && !corner(c, r) && !(c >= h0 && c < h0 + hole && r >= h0 && r < h0 + hole) && q.isDark(r, c);
  g.save(); g.translate(x, y);
  g.fillStyle = '#fff'; g.fillRect(0, 0, s, s);
  const ink = g.createLinearGradient(at(0), at(0), at(n), at(n)); for (const [k, c] of INK) ink.addColorStop(k, c);
  g.fillStyle = g.strokeStyle = ink;
  // 点：单个是圆的，上下相邻的连成一条，像流下来的光
  const w = u * .84, m = (u - w) / 2;
  g.beginPath();
  for (let c = 0; c < n; c++) for (let r = 0; r < n; r++) { if (!on(c, r)) continue; let e = r; while (on(c, e + 1)) e++; g.roundRect(at(c) + m, at(r) + m, w, (e - r) * u + w, w / 2); r = e; }
  g.fill();
  // 三个角：外面一圈光环，里面一颗圆点
  for (const [c, r] of [[0, 0], [n - 7, 0], [0, n - 7]]) { const cx = at(c + 3.5), cy = at(r + 3.5); g.lineWidth = u; g.beginPath(); g.roundRect(at(c) + u / 2, at(r) + u / 2, u * 6, u * 6, u * 2.3); g.stroke(); g.beginPath(); g.arc(cx, cy, u * 1.62, 0, 7); g.fill(); }
  if (pic) { const k = hole * u * 1.06, o = s / 2 - k / 2; g.drawImage(pic, o, o, k, k); }
  g.restore();
}
/** 单独一张。px 是像素边长 */
export async function artQr(text, px = 720) {
  const c = Object.assign(document.createElement('canvas'), { width: px, height: px }); await paintQr(c.getContext('2d'), text, 0, 0, px); return c;
}
/** 毫米 → 像素。默认 300 dpi，特别大的降一点：手机浏览器的画布最大约 1600 万像素 */
export function pixels(w, h) { const dpi = Math.min(300, Math.sqrt(16.5e6 / (w * h / 645.16))); return [Math.round(w / 25.4 * dpi), Math.round(h / 25.4 * dpi)]; }
/** 海报分横竖两种版面：横的二维码在右边，竖的在下面 */
export const isWide = (w, h) => h / w < .9;
/** 背景的默认值：露出图的哪一块、放多大、压不压深色 */
export const BACK = { art: '', bx: 58, by: 30, z: 100, veil: true };
let shot = ['', null]; // 调位置时一秒要画好多次，图只读一次
async function photo(src) {
  if (shot[0] === src) return shot[1];
  const i = new Image(); i.src = src; const ok = await i.decode().then(() => true, () => false); if (ok) shot = [src, i]; return ok ? i : null;
}
const thumbs = new Map(); // 主推商品的小图，调位置时反复画，只读一次
async function thumb(src) { if (!thumbs.has(src)) { const i = new Image(); i.src = src; thumbs.set(src, i.decode().then(() => i, () => null)); } return thumbs.get(src); }
/** 摊位海报。deals 是这场的优惠（最多写两条），stars 是主推商品 [{ name, image }]（最多三张小图）；纸太小、会挤到二维码的，先不画小图，再不行优惠也不写。w h 是毫米，横的竖的都行，版面自己排；lay 是调过的背景和位置，见 settings.js 的 parsePoster。max 限制长边像素，调位置时用小的才跟得上手。
    画好的画布上带着 boxes（每一块在哪，按纸的比例）、slack（背景还能挪多少）、code（二维码多少毫米宽） */
export async function poster(text, { name, sub, event, when, booth, tip = '扫码下单', note = '到摊位报四位取件码，付款取货', art, w = 148, h = 210, lay = {}, max = 0, deals = [], stars = [] }) {
  let [PW, PH] = pixels(w, h); if (max) { const f = Math.min(1, max / Math.max(PW, PH)); PW = Math.round(PW * f); PH = Math.round(PH * f); }
  const c = Object.assign(document.createElement('canvas'), { width: PW, height: PH }), g = c.getContext('2d'), F = (px) => `400 ${px}px Slant, SlantFull, 'PingFang SC', 'Microsoft YaHei', sans-serif`, N = (px) => `italic 700 ${px}px Chakra, Slant, SlantFull, sans-serif`;
  await Promise.all(['400 60px Slant', '400 60px SlantFull', 'italic 700 60px Chakra'].map((f) => document.fonts.load(f, [name, sub, event, booth, when, tip, note, '摊位', '主推', ...deals].join('')).catch(() => {})));
  // 统一按一套单位排：竖版宽 1748，横版高 1240，最后整体缩放
  const flat = isWide(w, h), k = flat ? PH / 1240 : PW / 1748, W = PW / k, H = PH / k, B = { ...BACK, ...lay }; g.scale(k, k); g.lineJoin = 'round';
  const pics = w < 70 || h < 70 ? [] : (await Promise.all(stars.slice(0, 3).map((x) => x.image && thumb(x.image)))).filter(Boolean), said = deals.slice(0, 2);
  // 竖版：优惠和主推放在二维码下面，占的高度从二维码里匀，匀完至少还有原来的八成大；横版左边本来就空着，不动二维码
  const S0 = flat ? Math.min(860, W * .5) : Math.max(480, Math.min(1300, H - 1050)), left = (n) => Math.min(S0, H - 1050 - n), ok = (n) => left(n) >= S0 * .8, ONE = 150, ALL = 270;
  const show = !pics.length && !said.length ? '' : flat ? (pics.length ? 'all' : 'one') : pics.length && ok(ALL) ? 'all' : said.length && ok(ONE) ? 'one' : '', E = flat || !show ? 0 : show === 'all' ? ALL : ONE;
  const S = E ? left(E) : S0, X = flat ? W - S - 90 : (W - S) / 2, Y = flat ? (1240 - S - 210) / 2 : H - 350 - E - S, room = flat ? X - 150 : W - 200; // room：左边文字能用多宽
  g.fillStyle = '#26305f'; g.fillRect(0, 0, W, H);
  const i = await photo(B.art || art || own()) || await photo(own());
  if (i) {
    const ah = flat || !B.veil ? H : Math.min(H, Y + 350), z = Math.max(W / i.naturalWidth, ah / i.naturalHeight) * B.z / 100, iw = i.naturalWidth * z, ih = i.naturalHeight * z; g.save(); g.beginPath(); g.rect(0, 0, W, ah); g.clip(); g.drawImage(i, -(iw - W) * B.bx / 100, -(ih - ah) * B.by / 100, iw, ih); g.restore(); c.slack = [(iw - W) / W, (ih - ah) / H];
    if (B.veil) { const v = flat ? g.createLinearGradient(0, H * .35, 0, H) : g.createLinearGradient(0, Y - 330, 0, ah); v.addColorStop(0, 'rgb(38 48 95 / 0)'); v.addColorStop(1, flat ? 'rgb(38 48 95 / .8)' : '#26305f'); g.fillStyle = v; g.fillRect(0, 0, W, ah); }
  }
  c.slack ??= [0, 0]; c.boxes = {};
  /** 一块一块画。调过位置的，绕自己的中心放大、再挪过去；挪出纸外的拉回来 */
  const part = async (id, [x, y, bw, bh], draw) => {
    const p = lay[id], s = p ? Math.min(p.s / 100, W / bw, H / bh) : 1; let nx = x + bw * (1 - s) / 2, ny = y + bh * (1 - s) / 2;
    if (p) { nx = Math.max(0, Math.min(W - bw * s, nx + p.x / 100 * W)); ny = Math.max(0, Math.min(H - bh * s, ny + p.y / 100 * H)); }
    g.save(); g.translate(nx, ny); g.scale(s, s); g.translate(-x, -y); await draw(s); g.restore(); c.boxes[id] = [nx / W, ny / H, bw * s / W, bh * s / H];
  };
  const fit = (t, font, px, most) => { while ((g.font = font(px)) && g.measureText(t).width > most && px > 20) px -= 2; return px; }, long = (t, font) => { g.font = font; return g.measureText(t).width; };
  const big = (t, x, y, px, font) => { px = fit(t, font, px, room); g.lineWidth = px * .16; g.strokeStyle = '#fff'; g.strokeText(t, x, y); const l = g.createLinearGradient(x, 0, x + g.measureText(t).width, 0); l.addColorStop(0, '#ef4d8d'); l.addColorStop(1, '#3f8fe8'); g.fillStyle = l; g.fillText(t, x, y); };
  const L = flat ? 70 : 96, px = fit(name, F, flat ? 150 : 170, room), sp = sub ? fit(sub, N, px * .46, room) : 0;
  await part('name', [L - px * .08, 80 + px * .1, Math.max(long(name, F(px)), sub ? 6 + long(sub, N(sp)) : 0) + px * .16, px * (sub ? 1.65 : 1.1)], () => { g.textAlign = 'left'; g.textBaseline = 'alphabetic'; big(name, L, 80 + px, px, F); if (sub) big(sub, L + 6, 80 + px + px * .59, px * .46, N); });
  // 斜切的标签：哪一场、摊位号
  const tag = (x, y, wide, tall, fill) => { g.save(); g.translate(x, y); g.transform(1, 0, -.12, 1, 0, 0); g.fillStyle = fill; g.fillRect(12, 0, wide, tall); g.restore(); };
  const line = [event, when].filter(Boolean).join('  '), ly = flat ? H - 200 : Y - 190;
  if (line || booth) {
    const lp = line && fit(line, F, 74, room - 130), lw = line ? long(line, F(lp)) + 130 : 0, bp = booth && fit(booth, N, 96, Math.min(room, 900) - 260), w3 = booth ? long(booth, N(bp)) : 0, w4 = long('摊位', F(60)), bw = booth ? w3 + w4 + 130 : 0, bx = flat ? L : W - 96 - bw, by = ly - 170;
    const x0 = Math.min(line ? L : bx, booth ? bx : L) - 6, x1 = Math.max(line ? L + lw : 0, booth ? bx + bw : 0) + 12, y0 = booth ? by : ly, y1 = line ? ly + 124 : by + 134;
    await part('tag', [x0, y0, x1 - x0, y1 - y0], () => {
      g.textAlign = 'left'; g.textBaseline = 'middle';
      if (line) { tag(L, ly, lw, 124, '#fff'); g.font = F(lp); g.fillStyle = '#27336f'; g.fillText(line, L + 58, ly + 66); }
      if (booth) { tag(bx, by, bw, 134, '#ffcf5c'); g.fillStyle = '#27336f'; g.font = F(60); g.fillText('摊位', bx + 44, by + 70); g.font = N(bp); g.fillText(booth, bx + 64 + w4, by + 72); }
    });
  }
  if (show) {
    const T = show === 'all' ? pics : [], th = flat ? 170 : 220, gap = 22, tw = T.length ? T.length * (th + gap) - gap : 0, words = said.slice(0, flat ? 2 : T.length || said.length > 1 ? 2 : 1), most = flat ? room : W - 192 - (tw ? tw + 50 : 0);
    const sizes = words.map((t) => fit(t, F, flat ? 62 : T.length ? 74 : 84, (T.length || flat ? most : (most - 40) / words.length) - 80)), ws = words.map((t, n) => long(t, F(sizes[n])) + 80), row = !T.length && !flat, lh = flat ? 92 : T.length ? 100 : 118, dw = row ? ws.reduce((a, x) => a + x + 30, -30) : Math.max(0, ...ws), dh = words.length ? (row ? lh : words.length * (lh + 14) - 14) : 0;
    const bw = flat ? Math.max(dw, tw) + 16 : dw + (dw && tw ? 50 : 0) + tw + 16, bh = flat ? dh + (dh && tw ? 26 : 0) + (tw ? th : 0) : Math.max(dh, tw ? th : 0), bx = flat ? L : (W - bw) / 2, top = 80 + px * (sub ? 1.75 : 1.2), low = booth ? ly - 170 : ly, by = flat ? Math.max(top, Math.min(low - bh - 40, (top + low - bh) / 2)) : Y + S + 240 + (E - 30 - bh) / 2;
    await part('more', [bx, by, bw, bh], () => {
      g.textAlign = 'left'; g.textBaseline = 'middle'; let x = bx, y = flat ? by : by + (bh - dh) / 2;
      words.forEach((t, n) => { tag(x, y, ws[n], lh, '#d81f3f'); g.font = F(sizes[n]); g.fillStyle = '#fff'; g.fillText(t, x + 46, y + lh * .54); if (row) x += ws[n] + 30; else y += lh + 14; });
      T.forEach((im, n) => { const tx = (flat ? bx : bx + dw + (dw ? 50 : 0)) + n * (th + gap), ty = flat ? by + dh + (dh ? 26 : 0) : by + (bh - th) / 2, q = Math.min(im.naturalWidth, im.naturalHeight); g.fillStyle = '#fff'; g.fillRect(tx - 7, ty - 7, th + 14, th + 14); g.drawImage(im, (im.naturalWidth - q) / 2, (im.naturalHeight - q) / 2, q, q, tx, ty, th, th); if (!n) { g.font = F(40); const lw = long('主推', F(40)) + 34; g.fillStyle = '#ffcf5c'; g.fillRect(tx - 7, ty - 7, lw, 56); g.fillStyle = '#27336f'; g.fillText('主推', tx + 10, ty + 23); } });
    });
  }
  // 二维码最后画，别的字压不到它。白卡片，切角
  const cut = S * .054, m = S * .035, wide = flat ? S + 60 : W - 160, tp = fit(tip, F, flat ? 92 : 120, wide), np = fit(note, F, flat ? 42 : 54, wide), qw = Math.max(S, long(tip, F(tp)), long(note, F(np))) + 12;
  await part('qr', [X + S / 2 - qw / 2, Y, qw, S + (flat ? 195 : 235)], async (s) => {
    g.save(); g.shadowColor = 'rgb(10 14 40 / .45)'; g.shadowBlur = 70 * k * s; g.shadowOffsetY = 24 * k * s; g.beginPath(); for (const [a, b] of [[X + cut, Y], [X + S, Y], [X + S, Y + S - cut], [X + S - cut, Y + S], [X, Y + S], [X, Y + cut]]) g.lineTo(a, b); g.closePath(); const e = g.createLinearGradient(X, Y, X + S, Y + S); e.addColorStop(0, '#ffb3d2'); e.addColorStop(1, '#9fd4ff'); g.fillStyle = e; g.fill(); g.restore();
    await paintQr(g, text, X + m, Y + m, S - m * 2); c.code = (S - m * 2) * s / W * w;
    g.fillStyle = '#ffb3d2'; g.beginPath(); g.moveTo(X + m, Y + m); g.lineTo(X + m + m * .75, Y + m); g.lineTo(X + m, Y + m + m * .75); g.fill(); // 切角在留白里，不碰到码
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const mid = X + S / 2, words = (t, y, size, color) => { g.font = F(size); if (!B.veil || lay.qr) { g.lineWidth = size * .2; g.strokeStyle = '#27336f'; g.strokeText(t, mid, y); } g.fillStyle = color; g.fillText(t, mid, y); }; // 没有深色垫着时描个边，浅色背景上也看得清
    words(tip, Y + S + (flat ? 112 : 132), tp, '#fff'); words(note, Y + S + (flat ? 178 : 215), np, '#cfe6ff');
  });
  return c;
}
/** 画布 → PDF，一页一张，纸张大小就是选的毫米数，打印店直接能用 */
export async function toPdf(c, w, h) {
  const jpg = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', .95))).arrayBuffer()), pt = (x) => (x / 25.4 * 72).toFixed(2), enc = new TextEncoder(), parts = [], at = []; let n = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); n += b.length; }, obj = (i, x) => { at[i] = n; put(`${i} 0 obj\n${x}`); };
  put('%PDF-1.4\n%\u00e2\u00e3\n'); obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n'); obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pt(w)} ${pt(h)}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>\nendobj\n`);
  obj(4, `<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`); put(jpg); put('\nendstream\nendobj\n');
  const draw = `q ${pt(w)} 0 0 ${pt(h)} 0 0 cm /I Do Q`; obj(5, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream\nendobj\n`); const x = n; put(`xref\n0 6\n0000000000 65535 f \n${at.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
