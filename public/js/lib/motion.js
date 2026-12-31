/* 动效：点击、纸花、撕票、飞入购物车、列表切换。用 GSAP 和 canvas-confetti；减弱动态或库没加载到时全部静止 */
import { $$ } from '/js/lib/dom.js';
import { scene } from '/js/lib/scene.js';
import { lean } from '/js/lib/net.js';
import { store } from '/js/lib/store.js';
import { boot, t } from '/js/lib/i18n.js';
import { toast } from '/js/lib/ui.js';
import { fonts, offline, script, settled, worth } from '/js/lib/load.js';

/** 用户要求减弱动态，或者开着商店的简易版 */
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || store.get('easy', false) === true;
/** 顶栏的特效开关：粒子、视差、点击、纸花。记在这台设备上 */
let fx = store.get('fx', null) ?? !lean(); // 没自己选过，就看网络
export const fxOn = () => fx;
export function setFx(on) { fx = on; store.set('fx', on); paper?.fx(on); }
/** 动画库，页面显示出来之后才加载。没到之前是空的，用到它的地方一律跳过动画 */
export let gsap = window.gsap;
let loading, paperBits = null;
/** 返回动画库有没有到位 */
export const animate = () => (loading ||= (async () => {
  if (calm || !(await worth(boot.libs || []))) return false;
  try { for (const s of boot.libs) await script(s); } catch { return false; }
  if (!window.gsap) return false;
  gsap = window.gsap;
  gsap.registerPlugin(...['Draggable', 'InertiaPlugin', 'ScrambleTextPlugin'].map((n) => window[n]).filter(Boolean));
  clicks();
  import('/vendor/confetti.js').then((m) => { paperBits = m; }, () => {});
  return true;
})());
export const OUT = 'cubic-bezier(.16,1,.3,1)';
const COLORS = ['#ff9cc3', '#7cc7ff', '#ffcf5c', '#ffffff', '#b79bf0'];
const topLayer = () => $$('dialog[open]').at(-1) || document.body; // 有弹窗时要画在弹窗里，否则会被盖住

/** 进入视野时加 .in；不支持就直接显示 */
const io = 'IntersectionObserver' in window ? new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' }) : null;
export const reveal = (root = document) => $$('.hd, .rv', root).forEach((el) => (io ? io.observe(el) : el.classList.add('in')));

export let paper = null; // 背景画，只有主页有
export function decorate() {
  document.documentElement.classList.add('js');
  const c = document.querySelector('#paper');
  if (c && !calm) { paper = scene(c); paper?.fx(fx && !document.documentElement.classList.contains('laying')); if (paper) c.classList.add('on'); }
  fonts(); offline();
  if (lean() && !sessionStorage.lean) { try { sessionStorage.lean = 1; } catch {} settled.then(() => toast(t('网络较慢，已自动关闭特效'), false, { label: t('打开'), run: () => { setFx(true); location.reload(); } })); }
}

/** 点击：一圈网点从指尖散开，越远越小。元素提前建好反复用，不会边点边创建 */
function clicks() {
  const N = 12, pool = Array.from({ length: 4 }, () => {
    const box = document.createElement('div');
    box.className = 'tap'; box.innerHTML = '<b></b>' + '<i></i>'.repeat(N);
    const [ring, ...dots] = box.children;
    dots.forEach((d, i) => { d.style.background = COLORS[[0, 1, 2][i % 3]]; });
    return { box, ring, dots, tl: null };
  });
  let k = 0;
  addEventListener('pointerdown', (e) => {
    if (!fx || !e.isPrimary || e.button || e.target.closest?.('input, textarea, select')) return;
    const p = pool[k++ % pool.length], hit = !!e.target.closest?.('button, a, label, summary'), R = hit ? 40 : 26;
    p.tl?.kill();
    topLayer().append(p.box); gsap.set(p.box, { x: e.clientX, y: e.clientY, autoAlpha: 1 });
    p.tl = gsap.timeline({ onComplete: () => p.box.remove() })
      .fromTo(p.ring, { scale: .1, opacity: .9 }, { scale: hit ? 1 : .7, opacity: 0, duration: .5, ease: 'power3.out' }, 0)
      .fromTo(p.dots, { x: 0, y: 0, scale: 1 }, { x: (i) => Math.cos(i / N * 6.283) * R * (i % 2 ? 1 : .62), y: (i) => Math.sin(i / N * 6.283) * R * (i % 2 ? 1 : .62), scale: 0, duration: .55, ease: 'power2.out' }, 0);
  }, { passive: true, capture: true });
}

/** 彩色三角纸花，从某一点迸开 */
export function confetti(x, y, n = 90) {
  if (calm || !fx || !paperBits) return;
  const c = document.createElement('canvas'), { create, shapeFromPath } = paperBits;
  c.className = 'fx'; topLayer().append(c);
  const fire = create(c, { resize: true, useWorker: false }), tri = shapeFromPath({ path: 'M0 10L5 0L10 10Z' }); // 不开 worker：安全策略不允许 blob 脚本
  const o = { ticks: 170, gravity: 1.05, decay: .92, colors: COLORS, disableForReducedMotion: true, origin: { x: x / innerWidth, y: y / innerHeight }, shapes: [tri, 'circle', 'square'] };
  Promise.all([fire({ ...o, particleCount: n * .45, spread: 70, startVelocity: 42, scalar: 1.15 }), fire({ ...o, particleCount: n * .35, spread: 115, startVelocity: 30, scalar: .85 }), fire({ ...o, particleCount: n * .2, spread: 150, startVelocity: 20, scalar: 1.4, decay: .9 })]).then(() => c.remove()); setTimeout(() => { fire.reset(); c.remove(); }, 4500); // 慢的手机上按帧算会拖很久，到点就收
}

/* 撕票的裂口：每一片都是整张票的复制品，用多边形裁出自己那块，所以撕开后上面的字还在 */
const PIECES = [
  ['0 0,52 0,47 9,53 19,44 31,0 37', -1, -.5], ['52 0,100 0,100 33,72 29,44 31,53 19,47 9', 1, -.6], ['0 37,44 31,51 44,40 56,46 63,0 68', -1.1, .1],
  ['44 31,72 29,100 33,100 65,71 61,46 63,40 56,51 44', 1.1, 0], ['0 68,46 63,54 76,45 88,50 100,0 100', -.7, .7], ['46 63,71 61,100 65,100 100,50 100,45 88,54 76', .8, .8],
];
/** 撕碎：先裂一条缝，再各自翻转落下。只有 6 片、只动位移和旋转，手机上也不掉帧 */
export function tear(el) {
  if (calm || !gsap) return Promise.resolve();
  const r = el.getBoundingClientRect(), box = document.createElement(el.parentElement.tagName);
  box.className = `tear ${el.parentElement.className}`; // 套上原来父级的类名，复制品的样式才不会丢
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  const bits = PIECES.map(([poly]) => { const c = el.cloneNode(true); c.removeAttribute('style'); c.style.clipPath = `polygon(${poly.split(',').map((p) => p.split(' ').map((v) => v + '%').join(' ')).join(',')})`; box.append(c); return c; });
  topLayer().append(box); el.style.visibility = 'hidden';
  PIECES.forEach(([poly], i) => { const p = poly.split(',').map((q) => q.split(' ').map(Number)); gsap.set(bits[i], { transformOrigin: `${p.reduce((n, q) => n + q[0], 0) / p.length}% ${p.reduce((n, q) => n + q[1], 0) / p.length}%`, force3D: true }); });
  confettiPaper(r);
  return new Promise((ok) => {
    gsap.timeline({ onComplete() { box.remove(); ok(); } })
      .to(bits, { x: (i) => PIECES[i][1] * 7, y: (i) => PIECES[i][2] * 5, rotation: (i) => PIECES[i][1] * 1.6, duration: .16, ease: 'power3.out' })
      .to(bits, { x: (i) => PIECES[i][1] * (90 + i * 16), rotation: (i) => PIECES[i][1] * (24 + i * 7), duration: 1.05, ease: 'power1.out' }, '+=.07')
      .to(bits, { y: (i) => innerHeight * .75 + i * 30, duration: 1.05, ease: 'power2.in' }, '<')
      .to(bits, { opacity: 0, duration: .3 }, '-=.35');
  });
}
/** 裂口处掉的碎纸屑 */
function confettiPaper(r) {
  if (!paperBits) return;
  const c = document.createElement('canvas');
  c.className = 'fx'; topLayer().append(c);
  paperBits.create(c, { resize: true, useWorker: false })({ particleCount: 34, spread: 170, startVelocity: 16, gravity: 1.3, ticks: 90, decay: .9, scalar: .7, shapes: ['square'], colors: ['#ffffff', '#ffd3e4', '#cfe8ff', '#27336f'], origin: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height * .42) / innerHeight } }).then(() => c.remove());
}

/** 商品图飞进购物车：横向匀速、纵向先抬再落，合起来是一条抛物线。from 要在界面更新之前取好 */
export function flyTo(from, to) {
  if (calm || !gsap || !from || !to) return;
  const a = from.rect || from.getBoundingClientRect(), b = to.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const s = Math.min(a.width, 130), el = document.createElement('div'), img = Object.assign(new Image(), { src: from.src, alt: '' });
  el.className = 'fly'; el.style.cssText = `left:${a.left + a.width / 2 - s / 2}px;top:${a.top + a.height / 2 - s / 2}px;width:${s}px;height:${s}px`;
  el.append(img); topLayer().append(el);
  const dy = b.top + b.height / 2 - a.top - a.height / 2;
  gsap.timeline({ onComplete() { el.remove(); bump(to); } }).to(el, { x: b.left + b.width / 2 - a.left - a.width / 2, duration: .62, ease: 'power1.in' }, 0)
    .to(img, { y: Math.min(dy * .2, 0) - 60, rotation: -8, scale: .85, duration: .24, ease: 'power2.out' }, 0).to(img, { y: dy, scale: .14, rotation: 24, duration: .38, ease: 'power2.in' }, .24);
}
export const bump = (el) => { if (!calm) el?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.28)' }, { transform: 'scale(1)' }], { duration: 320, easing: OUT }); };
/** 列表换内容：整块从左或右滑入。只动一个元素，几十格也不卡 */
export function swap(el, dir = 1) { if (!calm) el?.animate([{ transform: `translateX(${dir * 40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: OUT }); }
