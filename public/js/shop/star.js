/* 主推商品的特效，这场有主推时才加载。做成一张会发光的镭射闪卡：
   两颗彗星绕着卡片边跑，拖着长尾巴、一路掉星星，每跑完一圈在「主推」那角炸开一把；图上流过镭射彩光；卡片背后的光一呼一吸；鼠标移上去会跟着歪。
   画布不挡点击；滑出屏幕、切到后台就停。系统关了动画、顶栏关了特效的，只留一圈静止的彩边 */
import { calm, fxOn } from '/js/lib/motion.js';

const OUT = 12, CUT = 20, HUES = ['#ff3d8b', '#ff9a3d', '#ffd23d', '#3dc8ff', '#8a5bff'], css = `
#list .tile.star { isolation: isolate; clip-path: none; background: none; filter: none; }
.tile.star::before { content: ''; position: absolute; z-index: -2; inset: 0; background: linear-gradient(130deg, #ff3d8b, #ffd23d 35%, #3dc8ff 68%, #8a5bff); filter: blur(15px); opacity: .6; }
.tile.star > :not(i) { position: relative; z-index: 1; } .tile.star > .fav, .tile.star > .quick { position: absolute; }
.aura { position: absolute; z-index: -1; inset: 0; overflow: hidden; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 20px), calc(100% - 20px) 100%, 0 100%); } .aura::before { content: ''; position: absolute; left: 50%; top: 50%; width: 170%; min-height: 170%; aspect-ratio: 1; translate: -50% -50%; background: conic-gradient(#ff3d8b, #ffd23d, #3dc8ff, #8a5bff, #ff3d8b, #ffd23d, #3dc8ff, #8a5bff, #ff3d8b); } .aura::after { content: ''; position: absolute; inset: 5px; background: #fff; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%); }
.spark { position: absolute; z-index: 3; inset: -${OUT}px; pointer-events: none; } .spark canvas { display: block; width: 100%; height: 100%; }
.tile.star .shot::before, .tile.star .shot::after { content: ''; position: absolute; z-index: 1; pointer-events: none; opacity: 0; }
.tile.star .shot::before { inset: -60%; background: repeating-linear-gradient(115deg, #ff3d8b 0 6%, #ffd23d 12%, #7dffb0 18%, #3dc8ff 24%, #b06bff 30%, #ff3d8b 36%); mix-blend-mode: soft-light; } .tile.star .shot::after { inset: -20% auto -20% 0; width: 70%; background: linear-gradient(90deg, rgb(255 61 139 / 0), rgb(255 61 139 / .42) 22%, rgb(255 210 61 / .5) 36%, rgb(255 255 255 / .92) 48%, rgb(255 255 255 / .92) 52%, rgb(61 200 255 / .5) 64%, rgb(138 91 255 / .42) 78%, rgb(138 91 255 / 0)); }
.foil .flag.pick { background: linear-gradient(100deg, #e0407f, #8f55e8 40%, #ff5c9d 60%, #e0407f) 0 0 / 250% 100%; animation: star-tag 2.4s linear infinite; }
.foil.star::before { animation: star-breath 2.2s ease-in-out infinite alternate; } .foil .aura::before { animation: star-aura 4s linear infinite; }
.tile.foil .shot::before { opacity: .5; animation: star-foil 5s ease-in-out infinite alternate; } .tile.foil .shot::after { opacity: 1; animation: star-sweep 2.8s cubic-bezier(.5, 0, .3, 1) infinite; }
@media (hover: hover) { #list .tile.foil { transform: perspective(900px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); transition: transform .18s ease-out; } }
@keyframes star-aura { to { transform: rotate(1turn); } } @keyframes star-breath { from { opacity: .35; } to { opacity: .95; } } @keyframes star-tag { to { background-position: -250% 0; } }
@keyframes star-foil { from { transform: translate(-22%, -10%); } to { transform: translate(22%, 10%); } } @keyframes star-sweep { 0%, 30% { transform: translateX(-130%) skewX(-18deg); } 75%, 100% { transform: translateX(190%) skewX(-18deg); } }
`;
document.head.append(Object.assign(document.createElement('style'), { textContent: css }));

/** 沿着卡片边（右下角切掉一块）走了 d 之后在哪儿 */
function track(w, h) {
  const P = [[0, 0], [w, 0], [w, h - CUT], [w - CUT, h], [0, h]], L = P.map(([x, y], i) => { const [a, b] = P[(i + 1) % P.length]; return Math.hypot(a - x, b - y); }), all = L.reduce((a, b) => a + b, 0);
  return { all, at(d) { d = ((d % all) + all) % all; let i = 0; while (d > L[i]) d -= L[i++]; const [x, y] = P[i], [a, b] = P[(i + 1) % P.length], k = d / L[i]; return [x + (a - x) * k + OUT, y + (b - y) * k + OUT]; } };
}
const shape = (g, x, y, r, turn) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = turn + i * Math.PI / 4, k = i % 2 ? r * .3 : r; g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); } g.closePath(); g.fill(); };
const cards = new Map(); let raf = 0, last = 0;
const seen = new IntersectionObserver((l) => { for (const e of l) { const c = cards.get(e.target); if (c) c.on = e.isIntersecting; } wake(); });
const sized = new ResizeObserver((l) => { for (const e of l) { const c = cards.get(e.target); if (c) fit(c, e.target); } });
function fit(c, el) { const w = el.offsetWidth, h = el.offsetHeight, k = Math.min(2, devicePixelRatio || 1); c.pen.canvas.width = (w + OUT * 2) * k; c.pen.canvas.height = (h + OUT * 2) * k; c.pen.setTransform(k, 0, 0, k, 0, 0); c.w = w; c.h = h; c.road = track(w, h); }
/** 列表重画过：新来的主推装上，走了的收掉 */
export function attach() {
  const live = !calm && fxOn(), now = new Set(document.querySelectorAll('#list .tile.star'));
  for (const [el] of cards) if (!live || !now.has(el) || !el.querySelector('.spark canvas')) { seen.unobserve(el); sized.unobserve(el); el.classList.remove('foil'); el.querySelector('.spark canvas')?.remove(); cards.delete(el); }
  if (live) for (const el of now) { el.classList.add('foil'); if (cards.has(el)) continue; const v = document.createElement('canvas'), box = el.querySelector('.spark'); if (!box) continue; box.replaceChildren(v); const c = { pen: v.getContext('2d'), bits: [], d: Math.random() * 300, lap: 0, on: true }; cards.set(el, c); fit(c, el); seen.observe(el); sized.observe(el); }
  wake();
}
const drop = (c, x, y, n, force) => { for (let i = 0; i < n && c.bits.length < 70; i++) { const a = Math.random() * 6.283, v = force * (.3 + Math.random()); c.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - force * .35, r: 2.5 + Math.random() * (force > 40 ? 5 : 3.2), t: 0, live: .5 + Math.random() * .7, turn: Math.random() * 3, c: HUES[Math.random() * HUES.length | 0] }); } };
function paint(c, dt) {
  const { pen: g, w, h, road } = c; g.clearRect(0, 0, w + OUT * 2, h + OUT * 2); c.d += dt * road.all / 3.2; // 一圈 3.2 秒
  if (Math.floor(c.d / road.all) !== c.lap) { c.lap = Math.floor(c.d / road.all); drop(c, OUT + 26, OUT + 24, 22, 95); }
  g.lineCap = 'round';
  for (const side of [0, .5]) {
    const head = c.d + road.all * side, N = 26, tail = road.all * .24; let [px, py] = road.at(head - tail);
    for (let i = 1; i <= N; i++) { const k = i / N, [x, y] = road.at(head - tail * (1 - k)); g.globalAlpha = k * k; g.strokeStyle = HUES[Math.min(4, k * 5 | 0) * (side ? 1 : -1) + (side ? 0 : 4)]; g.lineWidth = 1 + k * 5; g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke(); px = x; py = y; }
    g.globalAlpha = 1; const glow = g.createRadialGradient(px, py, 0, px, py, 12); glow.addColorStop(0, '#fff'); glow.addColorStop(.3, side ? '#8a5bff' : '#ff3d8b'); glow.addColorStop(1, 'rgb(255 255 255 / 0)'); g.fillStyle = glow; g.fillRect(px - 12, py - 12, 24, 24); g.fillStyle = '#fff'; shape(g, px, py, 7, c.d / 40);
    if (Math.random() < dt * 26) drop(c, px, py, 1, 26);
  }
  c.bits = c.bits.filter((b) => (b.t += dt) < b.live);
  for (const b of c.bits) { b.vy += 60 * dt; b.x += b.vx * dt; b.y += b.vy * dt; const k = 1 - b.t / b.live; g.globalAlpha = Math.min(1, k * 1.6); g.fillStyle = b.c; shape(g, b.x, b.y, b.r * (.4 + k * .6), b.turn + b.t * 3); }
  g.globalAlpha = 1;
}
const moving = () => !document.hidden && [...cards.values()].some((c) => c.on);
function frame(t) { raf = 0; const dt = Math.min(.05, (t - last) / 1000); if (dt >= ([...cards.values()].filter((c) => c.on).length > 4 ? .03 : .015)) { last = t; /* 屏幕上同时有好多件主推：画得省一点，不卡手机 */ for (const [el, c] of cards) if (c.on && el.isConnected && c.w) paint(c, dt); } wake(); }
function wake() { if (!raf && moving()) raf = requestAnimationFrame(frame); }
document.addEventListener('visibilitychange', wake);
document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; for (const [el] of cards) { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5, on = Math.abs(x) < .5 && Math.abs(y) < .5; el.style.setProperty('--rx', on ? `${(-y * 11).toFixed(1)}deg` : '0deg'); el.style.setProperty('--ry', on ? `${(x * 13).toFixed(1)}deg` : '0deg'); } }, { passive: true });
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-fx]')) setTimeout(attach); });
