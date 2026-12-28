/* 循环滑动的商品带：一直往左走，鼠标放上、键盘聚焦、手指按住都会停；可以拖着甩，也能用箭头翻 */
import { $, $$, html, icon, put } from '/js/lib/dom.js';
import { tile } from '/js/lib/goods.js';
import { t as say } from '/js/lib/i18n.js';
import { calm, gsap } from '/js/lib/motion.js';

const SPEED = 46; // 每秒像素
export function belt(root, products) {
  root.classList.add('belt');
  put(root, html`<div class="belt-view"><div class="belt-run"></div></div>${products.length > 1 && html`<div class="belt-btn"><button class="ico" data-d="-1" aria-label="${say('往前')}">${icon('left')}</button><button class="ico" data-d="1" aria-label="${say('往后')}">${icon('right')}</button></div>`}`);
  const view = $('.belt-view', root), run = $('.belt-run', root);
  const { Draggable } = window;
  if (calm || !gsap || !Draggable) { // 减弱动态、动画库没到：普通横向滚动
    const draw = () => put(run, products.map((p) => tile(p)));
    view.classList.add('still'); draw();
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) view.scrollBy({ left: b.dataset.d * view.clientWidth * .8 }); });
    return { update(next) { products = next; draw(); }, active() {}, stop() {} };
  }
  let loop = null, w = 0, holds = new Set();
  const wrap = gsap.utils.wrap(0, 1), play = () => gsap.to(loop, { timeScale: holds.size ? 0 : 1, duration: .5, overwrite: true });
  const hold = (why, on) => { if (on) holds.add(why); else holds.delete(why); play(); };
  function build() {
    const at = loop?.progress() || 0;
    loop?.kill(); gsap.set(run, { x: 0 });
    put(run, products.map((p) => tile(p)));
    w = run.scrollWidth;
    if (!w) return;
    const copies = Math.ceil(view.clientWidth / w) + 1; // 铺满屏幕再多一份，首尾才接得上
    put(run, Array.from({ length: copies }, () => products.map((p) => tile(p))));
    $$('.tile', run).slice(products.length).forEach((t) => { t.setAttribute('aria-hidden', 'true'); $('a', t).tabIndex = -1; });
    w = run.scrollWidth / copies;
    loop = gsap.to(run, { x: -w, duration: w / SPEED, ease: 'none', repeat: -1 }).progress(at);
    loop.timeScale(holds.size ? 0 : 1);
  }
  build();
  root.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hold('hover', true); });
  root.addEventListener('pointerleave', () => hold('hover', false));
  root.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) hold('focus', true); });
  root.addEventListener('focusout', () => hold('focus', false));
  // 拖的是一个看不见的替身，再换算成循环进度，所以怎么甩都接得上
  let from = 0;
  const proxy = document.createElement('div'), follow = function () { loop.progress(wrap(from + (this.startX - this.x) / w)); };
  const [drag] = Draggable.create(proxy, { type: 'x', trigger: view, inertia: true, minimumMovement: 6, onPress() { gsap.killTweensOf(proxy); gsap.set(proxy, { x: 0 }); this.update(); from = loop.progress(); hold('drag', true); }, onDrag: follow, onThrowUpdate: follow, onRelease() { if (!this.isThrowing) hold('drag', false); }, onThrowComplete: () => hold('drag', false) });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const step = $('.tile', run).offsetWidth + 18, s = { p: loop.progress() }, to = s.p + b.dataset.d * step * Math.max(1, Math.floor(view.clientWidth / 420)) / w;
    gsap.to(s, { p: to, duration: .7, ease: 'power3.out', onUpdate: () => loop.progress(wrap(s.p)) });
  });
  const wide = () => innerWidth + '/' + $('.tile', run)?.offsetWidth; let t, seen = wide();
  const resize = () => { clearTimeout(t); t = setTimeout(() => { if (wide() !== seen) { build(); seen = wide(); } }, 200); }; // 卡片大小跟着窗口高度变，也要重建；手机地址栏伸缩不改卡片，不重建
  addEventListener('resize', resize);
  return { update(next) { products = next; build(); }, active(on) { hold('away', !on); }, stop() { loop?.kill(); drag.kill(); removeEventListener('resize', resize); } };
}
