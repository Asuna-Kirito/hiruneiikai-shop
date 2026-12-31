/* 翻页：一屏一页，带阻尼。滚一下只会把页面“拽”动一点，松手弹回；接着多滚几下才翻过去。
   一页里内容放不下时，先在页内滚到头，再开始计算阻尼。减弱动态时就是普通的上下滚动 */
import { $, $$, html, put, raw } from '/js/lib/dom.js';
import { far } from '/js/lib/far.js';
import { lean } from '/js/lib/net.js';
import { mid } from '/js/lib/ui.js';
import { calm, gsap, paper } from '/js/lib/motion.js';
import { cover } from '/js/home/hero.js';

/** 这一页背景画的镜头停在哪 */
const shotOf = (p) => ['hero', 'news', 'goods', 'follow'].find((c) => p.classList.contains(c)) || 'page';
/** 后台给这一页配的图 */
const bgOf = (p) => (p.dataset.bg ? { url: p.dataset.bg, x: (Number(p.dataset.bgx) || 0) / 100, y: Number(p.dataset.bgy ?? 50) / 100, z: (Number(p.dataset.bgz) || 100) / 100 } : null);
const NEED = 90; // 滚轮一格约 100：轻轻一滚就翻
export function createDeck(root, dots, onChange = () => {}, plain = false) {
  let size = 0, want = -1, at = 0, pull = 0, lock = false, quiet = 0, last = 0, relax = 0;
  const pages = () => [...root.children];
  const flow = plain || calm || !gsap;
  root.classList.toggle('flow', flow); if (flow) { paper?.off(); if (lean()) root.classList.add('lean'); if (pages().length) cover(); }
  const scroller = (p) => p.querySelector('.page-in');
  const canScroll = (p, dir) => { const s = scroller(p); return dir > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 2; };
  const modal = () => !!document.querySelector('dialog[open]');

  function drawDots() {
    put(dots, pages().map((p, i) => html`<button data-to="${i}" ${raw(i === at ? 'aria-current="true"' : '')} aria-label="${p.dataset.name}"><span>${p.dataset.name}</span></button>`));
  }
  function meter(k) { dots.style.setProperty('--pull', Math.min(1, Math.abs(k))); dots.dataset.dir = k < 0 ? 'up' : 'down'; $('.next')?.style.setProperty('--pull', k > 0 ? Math.min(1, k) : 0); }
  /** 只有当前页能操作，其他页对键盘和读屏隐藏 */
  function settle() {
    pages().forEach((p, i) => { p.inert = !flow && i !== at; if (!flow) gsap.set(p, { autoAlpha: i === at ? 1 : 0, yPercent: 0, y: 0, clearProps: i === at ? 'transform' : '' }); });
    pages()[at]?.classList.add('in'); drawDots(); if (!flow && pages()[at]) paper?.show(shotOf(pages()[at]), 1, bgOf(pages()[at]), 1); onChange(at, pages()[at]);
  }
  function back() { pull = 0; meter(0); const p = pages()[at]; if (p) gsap.to(p, { y: 0, duration: .7, ease: 'elastic.out(1, .55)', overwrite: true }); }
  function tug(d) {
    const p = pages()[at], edge = !pages()[at + Math.sign(d)];
    gsap.to(p, { y: -Math.sign(d) * (edge ? 26 : 74) * (1 - Math.exp(-Math.abs(d) / 260)), duration: .25, ease: 'power2.out', overwrite: true }); // 越拽越沉
    meter(edge ? 0 : d / NEED);
  }
  function go(i, instant = false) {
    const list = pages(), to = Math.max(0, Math.min(list.length - 1, i));
    if (flow) return list[to]?.scrollIntoView();
    if (lock) { want = to; return; } // 正在翻：记下来，翻完接着去
    if (to === at) return back();
    const a = list[at], b = list[to], dir = Math.sign(to - at);
    pull = 0; meter(0); at = to; scroller(b).scrollTop = dir > 0 ? 0 : scroller(b).scrollHeight;
    if (instant) { paper?.show(shotOf(b), dir, bgOf(b), 1); return settle(); }
    lock = true; quiet = 1; paper?.show(shotOf(b), dir, bgOf(b));
    b.classList.add('in'); drawDots(); onChange(at, b);
    gsap.killTweensOf([a, b]);
    gsap.timeline({ onComplete() { lock = false; settle(); if (want >= 0) { const w = want; want = -1; if (w !== at) go(w); } } })
      .set(b, { autoAlpha: 1, zIndex: 2 }).set(a, { zIndex: 1 })
      .fromTo(b, { yPercent: dir * 100, y: 0 }, { yPercent: 0, duration: .8, ease: 'expo.inOut' }, 0)
      .to(a, { yPercent: dir * -32, y: 0, opacity: 0, duration: .85, ease: 'expo.inOut' }, 0)
      .fromTo($$('.up', b), { y: dir * 60, opacity: 0 }, { y: 0, opacity: 1, duration: .7, stagger: .07, ease: 'power3.out', clearProps: 'transform,opacity' }, .42)
      .set([a, b], { zIndex: '' });
  }

  if (!flow) {
    addEventListener('wheel', (e) => {
      if (e.ctrlKey || modal() || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY) return;
      const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1), dir = Math.sign(dy), p = pages()[at], now = e.timeStamp, gap = now - last;
      last = now;
      if (!p) return;
      if (e.target.closest?.('[data-scroll]')) { const s = e.target.closest('[data-scroll]'); if (dir > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 2) return; } // 公告列表自己能滚
      if (canScroll(p, dir) && !lock) { pull = 0; return; }
      e.preventDefault();
      if (lock) { size = Math.abs(dy); return; }
      if (quiet) { if (gap < 160 || (gap < 500 && Math.abs(dy) < size)) { size = Math.abs(dy); return; } quiet = 0; } // 翻完页后触控板的余力不算数，停一下才重新计
      if (Math.sign(pull) !== dir) pull = 0;
      pull += Math.max(-140, Math.min(140, dy));
      clearTimeout(relax);
      if (Math.abs(pull) >= NEED && pages()[at + dir]) return go(at + dir);
      tug(pull); relax = setTimeout(back, 260);
    }, { passive: false });

    let y0 = 0, x0 = 0, mode = '', d = 0, t0 = 0;
    root.addEventListener('touchstart', (e) => { if (e.touches.length > 1) { mode = 'no'; return; } mode = ''; d = 0; y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = e.timeStamp; }, { passive: true });
    root.addEventListener('touchmove', (e) => {
      if (mode === 'no' || lock || modal()) return;
      const dy = y0 - e.touches[0].clientY, dx = x0 - e.touches[0].clientX, dir = Math.sign(dy);
      if (!mode) { if (Math.hypot(dx, dy) < 8) return; const s = e.target.closest?.('[data-scroll]'); mode = Math.abs(dx) > Math.abs(dy) || canScroll(pages()[at], dir) || (s && (dir > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 2)) ? 'no' : 'pull'; }
      if (mode !== 'pull') return;
      e.preventDefault(); d = dy; tug(d * 1.6);
    }, { passive: false });
    const end = (e) => { if (mode !== 'pull') return; mode = 'no'; const quick = Math.abs(d) > 24 && Math.abs(d) / Math.max(1, e.timeStamp - t0) > .3, dir = Math.sign(d); if ((Math.abs(d) > 60 || quick) && pages()[at + dir]) go(at + dir); else back(); };
    root.addEventListener('touchend', end); root.addEventListener('touchcancel', end);

    addEventListener('keydown', (e) => {
      if (modal() || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
      const dir = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[e.key] || (e.key === ' ' && !e.target.closest?.('button, a, summary') ? (e.shiftKey ? -1 : 1) : 0), p = pages()[at];
      if (e.key === 'Home') go(0); else if (e.key === 'End') go(pages().length - 1); else if (dir) { e.preventDefault(); if (canScroll(p, dir)) scroller(p).scrollBy({ top: dir * scroller(p).clientHeight * .8, behavior: 'smooth' }); else go(at + dir); }
    });
  } else {
    const io = new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { at = pages().indexOf(e.target); e.target.classList.add('in'); const u = e.target.dataset.bg; if (u && e.target.id !== 'hero') e.target.style.background = `linear-gradient(#1c245866, #1c245866), url("${far(mid(u))}") ${e.target.dataset.bgx || 50}% ${e.target.dataset.bgy || 50}%/cover`; drawDots(); } }), { threshold: .5 });
    new MutationObserver(() => pages().forEach((p) => io.observe(p))).observe(root, { childList: true });
    pages().forEach((p) => io.observe(p));
  }
  dots.addEventListener('click', (e) => { const b = e.target.closest('[data-to]'); if (b) go(Number(b.dataset.to)); });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-next]')) go(at + 1); });
  return {
    go, settle,
    /** 后台换了当前这页的图：就地换上 */
    refresh() { const p = pages()[at]; if (p && !flow && !lock) paper?.show(shotOf(p), 1, bgOf(p)); },
    /** 按名字跳，例如 /#follow */
    to(id, instant) { const i = pages().findIndex((p) => p.id === id); if (i >= 0) go(i, instant); },
    /** 页数变了以后，尽量留在原来那页 */
    keep(id) { const i = pages().findIndex((p) => p.id === id); at = i < 0 ? Math.min(at, pages().length - 1) : i; settle(); },
    get id() { return pages()[at]?.id; },
  };
}
