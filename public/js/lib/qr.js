/* 好看的二维码：圆润的点、粉紫蓝渐变、三个角画成光环、中间放社团标志。
   容错用最高一档，标志只占很小一块；颜色都压得够深，旧手机、打印出来也扫得出 */
import { qrcode } from '/vendor/qrcode.js';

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
/** 摊位海报，A5 竖版，300 dpi */
export async function poster(text, { name, sub, event, when, booth, tip = '扫码下单', note = '到摊位报四位取件码，付款取货', art }) {
  const W = 1748, H = 2480, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d'), F = (px, w = 400) => `${w} ${px}px Slant, SlantFull, 'PingFang SC', 'Microsoft YaHei', sans-serif`;
  await Promise.all(['400 60px Slant', '400 60px SlantFull', 'italic 700 60px Chakra'].map((f) => document.fonts.load(f, [name, sub, event, booth, tip, note, '摊位'].join('')).catch(() => {})));
  const fit = (s, px, max) => { do g.font = F(px); while (g.measureText(s).width > max && (px -= 4) > 40); };
  g.fillStyle = '#26305f'; g.fillRect(0, 0, W, H);
  const i = new Image(); i.src = art || '/img/scene/hoshino-2.webp';
  if (await i.decode().then(() => true, () => false)) { const h = 1180, k = Math.max(W / i.naturalWidth, h / i.naturalHeight), w2 = i.naturalWidth * k; g.drawImage(i, -(w2 - W) * .58, 0, w2, i.naturalHeight * k); }
  const v = g.createLinearGradient(0, 500, 0, 1200); v.addColorStop(0, 'rgb(38 48 95 / 0)'); v.addColorStop(1, '#26305f'); g.fillStyle = v; g.fillRect(0, 500, W, 720);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const big = (s, x, y, px, font) => { g.font = font || F(px); g.lineWidth = px * .16; g.strokeStyle = '#fff'; g.strokeText(s, x, y); const t = g.createLinearGradient(x, 0, x + g.measureText(s).width, 0); t.addColorStop(0, '#ef4d8d'); t.addColorStop(1, '#3f8fe8'); g.fillStyle = t; g.fillText(s, x, y); };
  big(name, 96, 250, 170); if (sub) big(sub, 102, 350, 78, 'italic 700 78px Chakra, sans-serif');
  // 白卡片，切角
  const X = 224, Y = 830, S = 1300, cut = 70; g.save(); g.shadowColor = 'rgb(10 14 40 / .45)'; g.shadowBlur = 70; g.shadowOffsetY = 24; g.beginPath(); for (const [a, b] of [[X + cut, Y], [X + S, Y], [X + S, Y + S - cut], [X + S - cut, Y + S], [X, Y + S], [X, Y + cut]]) g.lineTo(a, b); g.closePath(); const e = g.createLinearGradient(X, Y, X + S, Y + S); e.addColorStop(0, '#ffb3d2'); e.addColorStop(1, '#9fd4ff'); g.fillStyle = e; g.fill(); g.restore();
  await paintQr(g, text, X + 46, Y + 46, S - 92);
  // 切掉的两个角在留白里，不碰到码
  g.fillStyle = '#ffb3d2'; g.beginPath(); g.moveTo(X + 46, Y + 46); g.lineTo(X + 46 + 34, Y + 46); g.lineTo(X + 46, Y + 46 + 34); g.fill();
  g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = F(120); g.fillText(tip, W / 2, 2262); g.font = F(54); g.fillStyle = '#cfe6ff'; g.fillText(note, W / 2, 2345);
  // 哪一场、摊位号
  const line = [event, when].filter(Boolean).join('  '); if (line) { fit(line, 74, 1300); const w2 = Math.min(1500, g.measureText(line).width + 130), y = 640; g.save(); g.translate(96, y); g.transform(1, 0, -.12, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(12, 0, w2, 124); g.restore(); g.textAlign = 'left'; g.fillStyle = '#27336f'; g.textBaseline = 'middle'; g.fillText(line, 96 + 58, y + 66); }
  if (booth) { g.textBaseline = 'middle'; g.font = 'italic 700 96px Chakra, Slant, SlantFull, sans-serif'; const w3 = g.measureText(booth).width; g.font = F(60); const w4 = g.measureText('摊位').width, w = w3 + w4 + 130, x = W - 96 - w; g.save(); g.translate(x, 470); g.transform(1, 0, -.12, 1, 0, 0); g.fillStyle = '#ffcf5c'; g.fillRect(12, 0, w, 134); g.restore(); g.textAlign = 'left'; g.fillStyle = '#27336f'; g.fillText('摊位', x + 44, 540); g.font = 'italic 700 96px Chakra, Slant, SlantFull, sans-serif'; g.fillText(booth, x + 64 + w4, 542); }
  return c;
}
