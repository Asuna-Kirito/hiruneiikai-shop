import { $, $$, api, calm, conf, decorate, hd, html, icon, lightbox, live, navs, notice, patchStock, pic, put, raw, refreshSite, renderPromo, reveal, small, store, tile, word } from '/common.js';
import { LETTERS } from '/title.js';

let products = [];
const open = new Set(); // 已点过“全部”的图集
const link = (b, en) => hd(b.title, en, html`<a class="btn sm to" href="/shop">全部</a>`);

const BLOCK = {
  news: (b) => b.items.length > 0 && html`<section class="block pane">${hd(b.title, 'NEWS')}<ul class="news">${b.items.map((n) => { const row = html`<time>${n.date}</time>${n.tag ? html`<b>${n.tag}</b>` : html`<span></span>`}<p>${n.text}</p>`; return html`<li>${n.url ? html`<a href="${n.url}" target="_blank" rel="noopener noreferrer">${row}${icon('right')}</a>` : html`<div>${row}</div>`}</li>`; })}</ul></section>`,
  goods: (b) => products.length > 0 && html`<section class="block">${link(b, 'GOODS')}<div class="rail">${products.slice(0, 12).map((p) => tile(p))}</div></section>`,
  gallery: (b) => {
    if (!b.images.length) return '';
    const list = open.has(b.id) ? b.images : b.images.slice(0, 12);
    return html`<section class="block" data-id="${b.id}">${hd(b.title, 'GALLERY')}<div class="wall">${list.map((g, i) => html`<button class="rv" data-i="${i}" aria-label="放大 ${g.title}">${pic(g.image, g.title)}</button>`)}</div>
      ${list.length < b.images.length && html`<button class="btn more" data-more="${b.id}">全部 ${b.images.length} 张</button>`}</section>`;
  },
  events: (b) => b.items.length > 0 && html`<section class="block">${hd(b.title, 'EVENT')}<ul class="dates">${b.items.map((e) => html`<li><span class="num">${e.date}</span><div><b>${e.name}</b><span class="mute">${e.booth}</span></div></li>`)}</ul></section>`,
  text: (b) => (b.body || b.image) && html`<section class="block pane"><div class="say ${b.image && b.body ? 'pair' : ''}">${b.title && hd(b.title, 'ABOUT')}${b.image && pic(b.image, b.title)}${b.body && html`<p class="pre">${b.body}</p>`}</div></section>`,
  banner: (b) => b.image && html`<section class="block wide" data-id="${b.id}"><button data-i="0" aria-label="放大 ${b.title}"><img src="${b.image}" alt="${b.title}" loading="lazy" decoding="async"></button></section>`,
};

/* ---------- 首屏 ---------- */
/** 名字与标志一致时用原字形拼成艺术字：粉色错位、深蓝外描、白边、渐变填色 */
const logo = (name) => name !== 'HIRUNEIIKAI' ? word(name) : html`<svg viewBox="356 822 568 84" role="img" aria-label="${name}"><defs><linearGradient id="lg" gradientUnits="userSpaceOnUse" x1="369" y1="835" x2="911" y2="890"><stop stop-color="#ff86b5"/><stop offset=".5" stop-color="#b79bf0"/><stop offset="1" stop-color="#4db1ff"/></linearGradient></defs>
  ${raw(LETTERS.map((d, i) => `<g class="l" style="--i:${i}" stroke-linejoin="round" fill-rule="evenodd"><path d="${d}" transform="translate(2.500 3.500)" fill="#27336f" stroke="#27336f" stroke-width="13"/><path d="${d}" fill="#27336f" stroke="#27336f" stroke-width="13"/></g>`).join('')
    + LETTERS.map((d, i) => `<g class="l" style="--i:${i}" stroke-linejoin="round" fill-rule="evenodd"><path d="${d}" fill="#fff" stroke="#fff" stroke-width="8.500"/><path d="${d}" fill="url(#lg)"/></g>`).join(''))}</svg>`;
let slide = 0, timer = 0, ahead = 0;
const kvSize = (u) => (innerWidth * (devicePixelRatio || 1) > 900 ? u : small(u));
function showSlide(i) {
  const l = conf.site.slides, im = $$('#kv img');
  if (!im.length) return;
  slide = (i + l.length) % l.length;
  // 只取当前这张；下一张等这张稳定后再悄悄取，不一口气全下
  const want = (x) => { if (x?.dataset.src) { x.src = x.dataset.src; delete x.dataset.src; } };
  want(im[slide]); clearTimeout(ahead);
  ahead = setTimeout(() => want(im[(slide + 1) % l.length]), 2500);
  im.forEach((x, k) => { x.classList.toggle('now', k === slide); x.style.zIndex = k === slide ? 2 : k === (slide - 1 + l.length) % l.length ? 1 : 0; });
  $$('#kv [data-s]').forEach((x, k) => { if (k === slide) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
}
function play() {
  clearInterval(timer);
  if (conf.site.slides?.length > 1 && !calm) timer = setInterval(() => { if (!document.hidden && scrollY < innerHeight) showSlide(slide + 1); }, 5000);
}
let heroKey = '';
function renderHero() {
  const s = conf.site, slides = s.slides || [], key = JSON.stringify([s.circleName, slides, s.heroImage]);
  $('#tagline').textContent = s.tagline;
  const t = `${s.circleName} ★ ${s.tagline || s.circleName} ★ `;
  for (const id of ['#tape1', '#tape2']) $(id).textContent = t.repeat(12);
  if (key === heroKey) return;
  heroKey = key;
  put($('#name'), logo(s.circleName));
  const art = $('#art'), kv = $('#kv');
  art.hidden = !s.heroImage;
  if (s.heroImage) art.src = s.heroImage;
  kv.hidden = !slides.length;
  $('#hero').classList.toggle('has-art', !!s.heroImage);
  $('#hero').classList.toggle('has-kv', slides.length > 0);
  if (slides.length) {
    put(kv, html`<button data-kv aria-label="放大图片">${slides.map((x, i) => i ? html`<img data-src="${kvSize(x.image)}" alt="" decoding="async">` : html`<img src="${kvSize(x.image)}" alt="" fetchpriority="high" decoding="async">`)}</button>${slides.length > 1 && html`<ol>${slides.map((_, i) => html`<li><button data-s="${i}" aria-label="第 ${i + 1} 张"></button></li>`)}</ol>`}`);
    showSlide(0); play();
  }
}

let shown = [];
function render() {
  const s = conf.site;
  document.title = s.circleName;
  put($('#brand'), word(s.circleName));
  navs('home', (store.get('cart')?.items || []).reduce((n, i) => n + (i.qty || 0), 0));
  notice($('#notice'));
  renderHero();
  // 逐块比较，只换变了的那一块：别处的滑动位置、已加载的图片都不动
  const box = $('#blocks'), next = s.blocks.map((b) => [b.id, String(html`${BLOCK[b.type]?.(b)}`)]);
  if (next.map((x) => x[0]).join() !== shown.map((x) => x[0]).join()) {
    put(box, next.map(([id, h]) => html`<div data-b="${id}">${raw(h)}</div>`));
    reveal(box);
  } else next.forEach(([, h], i) => {
    if (h === shown[i][1]) return;
    const el = box.children[i], left = $('.rail', el)?.scrollLeft || 0;
    put(el, raw(h));
    if (left) $('.rail', el).scrollLeft = left;
    $$('.hd, .rv', el).forEach((x) => x.classList.add('in'));
  });
  shown = next;
  put($('#foot'), html`${s.icp && html`<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${s.icp}</a>`}${s.police && html`<a href="https://beian.mps.gov.cn/" target="_blank" rel="noopener noreferrer">${s.police}</a>`}`);
}
document.addEventListener('click', (e) => {
  const m = e.target.closest('[data-more]'), d = e.target.closest('[data-s]');
  if (m) { open.add(m.dataset.more); return render(); }
  if (d) { showSlide(Number(d.dataset.s)); return play(); }
  if (e.target.closest('[data-kv]')) return lightbox(conf.site.slides.map((x) => x.image), slide);
  const b = e.target.closest('#blocks [data-i]');
  if (!b) return;
  const block = conf.site.blocks.find((x) => x.id === b.closest('[data-id]').dataset.id);
  lightbox((block.images || [{ image: block.image }]).map((g) => g.image), Number(b.dataset.i));
});

async function goods() {
  try { products = (await api('GET', '/api/catalog')).products; render(); } catch { /* 拿不到商品时主页照常显示 */ }
}
decorate(); render(); renderPromo(); goods();
addEventListener('pageshow', (e) => { if (e.persisted) render(); });
addEventListener('storage', (e) => { if (e.key === 'cart') render(); });

if (new URLSearchParams(location.search).has('preview')) {
  // 后台预览：直接显示正在编辑、还没保存的内容
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'preview') return;
    conf.site = { ...e.data.site, blocks: e.data.site.blocks.filter((b) => b.on) };
    render();
  });
  parent.postMessage({ type: 'preview-ready' }, location.origin);
} else live({ catalog: goods, stock: (d) => { if (patchStock(products, d)) render(); }, site: () => refreshSite().then(render).catch(() => {}) });
