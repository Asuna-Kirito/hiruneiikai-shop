/* 首屏：社团名、介绍、设定图轮播 */
import { $, $$, html } from '/js/lib/dom.js';
import { small } from '/js/lib/ui.js';
import { level } from '/js/lib/net.js';
import { lightbox } from '/js/lib/lightbox.js';
import { calm } from '/js/lib/motion.js';
import { conf, lockup } from '/js/lib/site.js';
import { t, tx } from '/js/lib/i18n.js';

let slide = 0, timer = 0, ahead = 0;
const size = (u) => (innerWidth * (devicePixelRatio || 1) > 700 && level() === 0 ? u : small(u));
function show(i) {
  const im = $$('#kv img'), n = conf.site.slides.length;
  if (!im.length || !n) return;
  slide = (i + n) % n;
  // 只取当前这张；下一张等这张稳定后再悄悄取，不一口气全下
  const want = (x) => { if (x?.dataset.src) { x.src = x.dataset.src; delete x.dataset.src; } };
  want(im[slide]); clearTimeout(ahead);
  ahead = setTimeout(() => want(im[(slide + 1) % n]), 2500);
  im.forEach((x, k) => { x.classList.toggle('now', k === slide); x.style.zIndex = k === slide ? 2 : k === (slide - 1 + n) % n ? 1 : 0; });
  $$('#kv [data-s]').forEach((x, k) => { if (k === slide) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
}
function play() {
  clearInterval(timer);
  if (conf.site.slides.length > 1 && !calm) timer = setInterval(() => { if (!document.hidden && !$('#hero').inert && !$('#kv:hover')) show(slide + 1); }, 5000);
}
export function heroPage() {
  const s = conf.site, l = s.slides || [];
  return html`<section class="page hero" id="hero" data-name="${tx(s.name)}"><div class="page-in">
    <div class="who"><h1>${lockup()}</h1>${s.tagline && html`<p class="rib">${tx(s.tagline)}</p>`}${s.intro && html`<p class="intro pre">${tx(s.intro)}</p>`}</div>
    <div class="kv" id="kv">${l.length ? html`<button data-kv aria-label="${t('放大图片')}">${l.map((x, i) => i ? html`<img data-src="${size(x.image)}" alt="" decoding="async" draggable="false">` : html`<img src="${size(x.image)}" alt="" fetchpriority="high" decoding="async" draggable="false">`)}</button>${l.length > 1 && html`<ol>${l.map((_, i) => html`<li><button data-s="${i}" aria-label="${i + 1} / ${l.length}"></button></li>`)}</ol>`}` : html`<img class="now ph" src="/img/placeholder.svg" alt="">`}</div></div>
    <button class="next" data-next aria-label="${t('往下看')}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg></button></section>`;
}
export function startHero() { slide = 0; show(0); play(); }
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-s]');
  if (d) { show(Number(d.dataset.s)); return play(); }
  if (e.target.closest('[data-kv]')) lightbox(conf.site.slides.map((x) => x.image), slide);
});
