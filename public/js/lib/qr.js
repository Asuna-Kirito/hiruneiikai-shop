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
/** 摊位海报。w h 是毫米，横的竖的都行，版面自己排 */
export async function poster(text, { name, sub, event, when, booth, tip = '扫码下单', note = '到摊位报四位取件码，付款取货', art, w = 148, h = 210 }) {
  const [PW, PH] = pixels(w, h), c = Object.assign(document.createElement('canvas'), { width: PW, height: PH }), g = c.getContext('2d'), F = (px) => `400 ${px}px Slant, SlantFull, 'PingFang SC', 'Microsoft YaHei', sans-serif`, N = (px) => `italic 700 ${px}px Chakra, Slant, SlantFull, sans-serif`;
  await Promise.all(['400 60px Slant', '400 60px SlantFull', 'italic 700 60px Chakra'].map((f) => document.fonts.load(f, [name, sub, event, booth, when, tip, note, '摊位'].join('')).catch(() => {})));
  // 统一按一套单位排：竖版宽 1748，横版高 1240，最后整体缩放
  const flat = h / w < .9, k = flat ? PH / 1240 : PW / 1748, W = PW / k, H = PH / k; g.scale(k, k); g.lineJoin = 'round';
  const S = flat ? Math.min(860, W * .5) : Math.max(480, Math.min(1300, H - 1050)), X = flat ? W - S - 90 : (W - S) / 2, Y = flat ? (1240 - S - 210) / 2 : H - 350 - S, room = flat ? X - 150 : W - 200; // room：左边文字能用多宽
  g.fillStyle = '#26305f'; g.fillRect(0, 0, W, H);
  const i = new Image(); i.src = art || own();
  if (await i.decode().then(() => true, () => false)) {
    const ah = flat ? H : Math.min(H, Y + 350), z = Math.max(W / i.naturalWidth, ah / i.naturalHeight), iw = i.naturalWidth * z, ih = i.naturalHeight * z; g.save(); g.beginPath(); g.rect(0, 0, W, ah); g.clip(); g.drawImage(i, -(iw - W) * .58, -(ih - ah) * .3, iw, ih); g.restore();
    const v = flat ? g.createLinearGradient(0, H * .35, 0, H) : g.createLinearGradient(0, Y - 330, 0, ah); v.addColorStop(0, 'rgb(38 48 95 / 0)'); v.addColorStop(1, flat ? 'rgb(38 48 95 / .8)' : '#26305f'); g.fillStyle = v; g.fillRect(0, 0, W, ah);
  }
  const fit = (t, font, px, max) => { while ((g.font = font(px)) && g.measureText(t).width > max && px > 20) px -= 2; return px; };
  const big = (t, x, y, px, font) => { px = fit(t, font, px, room); g.lineWidth = px * .16; g.strokeStyle = '#fff'; g.strokeText(t, x, y); const l = g.createLinearGradient(x, 0, x + g.measureText(t).width, 0); l.addColorStop(0, '#ef4d8d'); l.addColorStop(1, '#3f8fe8'); g.fillStyle = l; g.fillText(t, x, y); return px; };
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; const L = flat ? 70 : 96, top = flat ? 150 : 170, px = fit(name, F, top, room); big(name, L, 80 + px, px, F); if (sub) big(sub, L + 6, 80 + px + px * .59, px * .46, N);
  // 斜切的标签：哪一场、摊位号
  const tag = (x, y, wide, tall, fill) => { g.save(); g.translate(x, y); g.transform(1, 0, -.12, 1, 0, 0); g.fillStyle = fill; g.fillRect(12, 0, wide, tall); g.restore(); };
  g.textBaseline = 'middle'; const line = [event, when].filter(Boolean).join('  '), ly = flat ? H - 200 : Y - 190;
  if (line) { fit(line, F, 74, room - 130); tag(L, ly, g.measureText(line).width + 130, 124, '#fff'); g.fillStyle = '#27336f'; g.fillText(line, L + 58, ly + 66); }
  if (booth) { const bp = fit(booth, N, 96, Math.min(room, 900) - 260), w3 = g.measureText(booth).width; g.font = F(60); const w4 = g.measureText('摊位').width, bw = w3 + w4 + 130, bx = flat ? L : W - 96 - bw, by = ly - 170; tag(bx, by, bw, 134, '#ffcf5c'); g.fillStyle = '#27336f'; g.fillText('摊位', bx + 44, by + 70); g.font = N(bp); g.fillText(booth, bx + 64 + w4, by + 72); }
  // 白卡片，切角
  const cut = S * .054, m = S * .035; g.save(); g.shadowColor = 'rgb(10 14 40 / .45)'; g.shadowBlur = 70 * k; g.shadowOffsetY = 24 * k; g.beginPath(); for (const [a, b] of [[X + cut, Y], [X + S, Y], [X + S, Y + S - cut], [X + S - cut, Y + S], [X, Y + S], [X, Y + cut]]) g.lineTo(a, b); g.closePath(); const e = g.createLinearGradient(X, Y, X + S, Y + S); e.addColorStop(0, '#ffb3d2'); e.addColorStop(1, '#9fd4ff'); g.fillStyle = e; g.fill(); g.restore();
  await paintQr(g, text, X + m, Y + m, S - m * 2);
  g.fillStyle = '#ffb3d2'; g.beginPath(); g.moveTo(X + m, Y + m); g.lineTo(X + m + m * .75, Y + m); g.lineTo(X + m, Y + m + m * .75); g.fill(); // 切角在留白里，不碰到码
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const mid = X + S / 2, wide = flat ? S + 60 : W - 160; g.fillStyle = '#fff'; fit(tip, F, flat ? 92 : 120, wide); g.fillText(tip, mid, Y + S + (flat ? 112 : 132)); g.fillStyle = '#cfe6ff'; fit(note, F, flat ? 42 : 54, wide); g.fillText(note, mid, Y + S + (flat ? 178 : 215));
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
