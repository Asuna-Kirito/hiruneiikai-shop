/* 首屏：社团名、介绍、设定图轮播 */
import { $, $$, html, put, raw } from '/js/lib/dom.js';
import { small } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { calm } from '/js/lib/motion.js';
import { conf, word } from '/js/lib/site.js';
import { LETTERS } from '/js/home/letters.js';

/** 名字与标志一致时用原字形拼成艺术字：深蓝外描、白边、渐变填色 */
const logo = (name) => name !== 'HIRUNEIIKAI' ? word(name) : html`<svg viewBox="356 822 568 84" role="img" aria-label="${name}"><defs><linearGradient id="lg" gradientUnits="userSpaceOnUse" x1="369" y1="835" x2="911" y2="890"><stop stop-color="#ff86b5"/><stop offset=".5" stop-color="#b79bf0"/><stop offset="1" stop-color="#4db1ff"/></linearGradient></defs>
  ${raw(LETTERS.map((d, i) => `<g class="l" style="--i:${i}" stroke-linejoin="round" fill-rule="evenodd"><path d="${d}" transform="translate(2.500 3.500)" fill="#27336f" stroke="#27336f" stroke-width="13"/><path d="${d}" fill="#27336f" stroke="#27336f" stroke-width="13"/></g>`).join('')
    + LETTERS.map((d, i) => `<g class="l" style="--i:${i}" stroke-linejoin="round" fill-rule="evenodd"><path d="${d}" fill="#fff" stroke="#fff" stroke-width="8.500"/><path d="${d}" fill="url(#lg)"/></g>`).join(''))}</svg>`;

let slide = 0, timer = 0, ahead = 0, key = '';
const size = (u) => (innerWidth * (devicePixelRatio || 1) > 900 ? u : small(u));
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
  if (conf.site.slides.length > 1 && !calm) timer = setInterval(() => { if (!document.hidden && scrollY < innerHeight && !$('#kv:hover')) show(slide + 1); }, 5000);
}
export function renderHero() {
  const s = conf.site, slides = s.slides || [], now = JSON.stringify([s.circleName, slides]);
  $('#tagline').textContent = s.tagline;
  $('#intro').textContent = s.intro;
  if (now === key) return;
  key = now;
  put($('#name'), logo(s.circleName));
  put($('#kv'), slides.length ? html`<button data-kv aria-label="放大设定图">${slides.map((x, i) => i ? html`<img data-src="${size(x.image)}" alt="" decoding="async">` : html`<img src="${size(x.image)}" alt="" fetchpriority="high" decoding="async">`)}</button>${slides.length > 1 && html`<ol>${slides.map((_, i) => html`<li><button data-s="${i}" aria-label="第 ${i + 1} 张"></button></li>`)}</ol>`}` : html`<img class="now ph" src="/img/placeholder.svg" alt="">`);
  show(0); play();
}
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-s]');
  if (d) { show(Number(d.dataset.s)); return play(); }
  if (e.target.closest('[data-kv]')) lightbox(conf.site.slides.map((x) => x.image), slide);
  if (e.target.closest('#next')) $('#blocks').firstElementChild?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
});
