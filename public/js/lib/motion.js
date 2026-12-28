/* 动效：云层视差、纸花、碎纸、飞入购物车。用 GSAP 和 canvas-confetti；减弱动态或库没加载到时全部静止 */
import { $$ } from '/js/lib/dom.js';
import { create, shapeFromPath } from '/vendor/confetti.js';

const { gsap } = window;
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || !gsap;
export const OUT = 'cubic-bezier(.16,1,.3,1)';
const COLORS = ['#ff9cc3', '#7cc7ff', '#ffcf5c', '#fff', '#b79bf0'];
const topLayer = () => $$('dialog[open]').at(-1) || document.body; // 有弹窗时要画在弹窗里，否则会被盖住

/** 进入视野时加 .in；不支持就直接显示 */
const io = 'IntersectionObserver' in window ? new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' }) : null;
export const reveal = (root = document) => $$('.hd, .rv', root).forEach((el) => (io ? io.observe(el) : el.classList.add('in')));

export function decorate() {
  document.documentElement.classList.add('js');
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/fonts/smiley.css' })); // 完整字库不挡首屏
  if (calm) return;
  gsap.registerPlugin(...['ScrollTrigger', 'Draggable', 'InertiaPlugin', 'ScrambleTextPlugin', 'Physics2DPlugin', 'CustomEase'].map((n) => window[n]).filter(Boolean));
  sky();
}
/** 云：各层以不同速度慢慢飘，再随鼠标和滚动错开一点，拉出远近 */
function sky() {
  for (const el of $$('.sky .cl')) {
    const t = Number(el.dataset.t);
    gsap.fromTo(el, { xPercent: 0, x: () => -el.offsetWidth - 40 }, { x: () => innerWidth + 40, duration: t, ease: 'none', repeat: -1, repeatRefresh: true }).progress(Number(el.dataset.at));
  }
  for (const el of $$('.bank i')) gsap.fromTo(el, { xPercent: -Number(el.dataset.d) }, { xPercent: Number(el.dataset.d), duration: 60, ease: 'sine.inOut', yoyo: true, repeat: -1 }).progress(.5);
  if (window.ScrollTrigger) for (const box of $$('.bank')) for (const el of $$('b', box)) gsap.fromTo(el, { yPercent: 0 }, { yPercent: Number(el.dataset.y), ease: 'none', scrollTrigger: { trigger: box, start: box.dataset.start || 'bottom bottom', end: 'bottom top', scrub: .6 } });
  if (!matchMedia('(hover: hover)').matches) return;
  const layers = $$('.bank b').map((el) => [gsap.quickTo(el, 'x', { duration: 1.4, ease: 'power3' }), Number(el.dataset.m)]);
  addEventListener('pointermove', (e) => { const k = e.clientX / innerWidth - .5; for (const [to, m] of layers) to(k * m); }, { passive: true });
}

/** 彩色三角纸花，从某一点迸开 */
const CONE = { ticks: 170, gravity: 1.05, decay: .92, colors: COLORS, disableForReducedMotion: true };
export function confetti(x, y, n = 90) {
  if (calm) return;
  const c = document.createElement('canvas');
  c.className = 'fx'; topLayer().append(c);
  const fire = create(c, { resize: true, useWorker: false }); // 不开 worker：安全策略不允许 blob 脚本
  const origin = { x: x / innerWidth, y: y / innerHeight }, tri = shapeFromPath({ path: 'M0 10L5 0L10 10Z' }), o = { ...CONE, origin, shapes: [tri, tri, 'square'] };
  Promise.all([fire({ ...o, particleCount: n * .45, spread: 70, startVelocity: 42, scalar: 1.15 }), fire({ ...o, particleCount: n * .35, spread: 115, startVelocity: 30, scalar: .85 }), fire({ ...o, particleCount: n * .2, spread: 150, startVelocity: 20, scalar: 1.4, decay: .9 })]).then(() => c.remove());
}
/** 把一张票撕碎：切成小块，各自带着速度落下去 */
export function shatter(el) {
  if (calm) return;
  const r = el.getBoundingClientRect(), box = document.createElement('div'), cols = 8, rows = Math.max(7, Math.round(r.height / r.width * 8)), w = r.width / cols, h = r.height / rows, bits = [];
  box.className = 'bits-fx';
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const d = document.createElement('i'), roll = Math.random(), p = () => Math.round(Math.random() * 26);
    d.style.cssText = `left:${r.left + j * w}px;top:${r.top + i * h}px;width:${w + 1}px;height:${h + 1}px;background:${i < 4 && roll < .25 ? '#27336f' : roll < .18 ? '#ffd3e4' : roll > .9 ? '#cfe8ff' : '#fff'};clip-path:polygon(${p()}% 0,100% ${p()}%,${100 - p()}% 100%,0 ${100 - p()}%)`;
    box.append(d); bits.push(d);
  }
  topLayer().append(box);
  const cx = r.left + r.width / 2, cy = r.top + r.height * .4, at = (d) => { const b = d.getBoundingClientRect(); return [b.left + b.width / 2 - cx, b.top + b.height / 2 - cy]; };
  gsap.to(bits, { duration: 1.5, physics2D: { velocity: () => gsap.utils.random(140, 460), angle: (i, d) => Math.atan2(at(d)[1], at(d)[0]) * 57.3 - 12, gravity: 900 }, rotation: () => gsap.utils.random(-320, 320), rotationX: () => gsap.utils.random(180, 720), ease: 'none', onComplete: () => box.remove() });
  gsap.to(bits, { opacity: 0, duration: .5, delay: .9, stagger: { amount: .25, from: 'random' } });
}
/** 商品图飞进购物车：横向匀速、纵向先抬再落，合起来是一条抛物线 */
export function flyTo(from, to) {
  if (calm || !from || !to) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const s = Math.min(a.width, 130), el = document.createElement('div'), img = from.cloneNode();
  el.className = 'fly'; el.style.cssText = `left:${a.left + a.width / 2 - s / 2}px;top:${a.top + a.height / 2 - s / 2}px;width:${s}px;height:${s}px`;
  img.removeAttribute('id'); img.removeAttribute('loading'); el.append(img); topLayer().append(el);
  const dy = b.top + b.height / 2 - a.top - a.height / 2;
  gsap.timeline({ onComplete() { el.remove(); bump(to); } }).to(el, { x: b.left + b.width / 2 - a.left - a.width / 2, duration: .62, ease: 'power1.in' }, 0)
    .to(img, { y: Math.min(dy * .2, 0) - 60, rotation: -8, scale: .85, duration: .24, ease: 'power2.out' }, 0).to(img, { y: dy, scale: .14, rotation: 24, duration: .38, ease: 'power2.in' }, .24);
}
export const bump = (el) => { if (!calm) el?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.28)' }, { transform: 'scale(1)' }], { duration: 320, easing: OUT }); };
/** 列表换内容：从左或右错落滑入。连续点也不会卡住 */
export function swap(items, dir = 1) {
  if (calm) return;
  items.slice(0, 24).forEach((el, i) => el.animate([{ transform: `translateX(${dir * 46}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: Math.min(i, 9) * 26, easing: OUT, fill: 'backwards' }));
}
