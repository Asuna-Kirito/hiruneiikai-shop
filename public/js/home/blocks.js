/* 主页的每一页。加新类型：这里加渲染，src/domain/settings.js 加校验，private/js/home.js 加表单 */
import { $, html, icon, put, raw } from '/js/lib/dom.js';
import { pic } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { conf, hd, lockup } from '/js/lib/site.js';
import { t, tx } from '/js/lib/i18n.js';
import { FOLLOW } from '/js/lib/follow.js';
import { arrange } from '/js/lib/goods.js';
import { spot } from '/js/lib/place.js';
import { dress, rich } from '/js/lib/fmt.js';
import { extras, fill } from '/js/home/extras.js';
import { belt } from '/js/home/belt.js';
import { heroPage, startHero } from '/js/home/hero.js';
import { newsPage } from '/js/home/news.js';

export const data = { products: [], events: [], shelf: null };
const page = (b, cls, body) => html`<section class="page ${cls}" id="${b.id}" data-bg="${b.bg}" data-bgx="${b.bgx}" data-bgy="${b.bgy ?? 50}" data-bgz="${b.bgz ?? 100}" data-name="${tx(b.title) || t('图片')}"><div class="page-in">${body}</div></section>`;
const wrap = (id, h) => (h ? h.replace(/<\/section>\s*$/, () => `${extras(conf.site, id, data)}</section>`) : h);

const BLOCK = {
  news: (b) => newsPage(b, data.events),
  goods: (b) => data.products.length > 0 && page(b, 'goods', html`${hd(tx(b.title), 'SHOP', html`<a class="btn to up" href="/shop#/">${t('全部商品')}${icon('right')}</a>`, spot(conf.site.place, b.id + '.title'))}<div class="up" data-belt></div>`),
  gallery: (b) => b.images.length > 0 && page(b, 'gallery', html`${hd(tx(b.title), 'GALLERY', '', spot(conf.site.place, b.id + '.title'))}<div class="wall">${b.images.map((g, i) => html`<button class="up" data-i="${i}" aria-label="${t('放大图片')} ${tx(g.title)}">${pic(g.image, tx(g.title))}</button>`)}</div>`),
  text: (b) => (b.body || b.image) && page(b, 'text', html`${b.title && hd(tx(b.title), 'ABOUT', '', spot(conf.site.place, b.id + '.title'))}<div class="say ${b.image && b.body ? 'pair' : ''} up">${b.body && html`<p class="pre" ${spot(conf.site.place, b.id + '.say')}>${rich(tx(b.body))}</p>`}${b.image && pic(b.image, tx(b.title))}</div>`),
  banner: (b) => b.image && page(b, 'banner', html`<button data-i="0" aria-label="${t('放大图片')}"><img src="${b.image}" alt="${tx(b.title)}" decoding="async" draggable="false"></button>`),
  follow(b) {
    const f = conf.follow, has = { taobao: f.taobao.url || f.taobao.qr, pdd: f.pdd.url || f.pdd.qr, qq: f.qq.on };
    return page(b, 'follow', html`<div class="crest up"><i aria-hidden="true"></i>${lockup('small')}</div>
      <div class="ways"><div class="ways-h up"><h2>${tx(b.title)}</h2><span aria-hidden="true">FOLLOW US</span></div><div class="doors">${Object.entries(FOLLOW).map(([k, [n, m]]) => html`<button class="door ${k} up" data-follow="${k}"><b aria-hidden="true" data-t="${m}">${m}</b><span>${t(n)}</span><small>${!has[k] ? t('准备中') : k !== 'qq' ? t('逛店铺') : f.qq.question ? t('答题进群') : t('进群')}</small></button>`)}</div>
      ${conf.site.links.length > 0 && html`<p class="more-links up">${conf.site.links.map((l) => html`<a href="${l.url}" target="_blank" rel="noopener noreferrer">${tx(l.name)}</a>`)}</p>`}</div>`);
  },
};

let shown = [], goods = null, goodsKey = '';
/** 逐页比较，只换变了的那一页：别处的位置、已加载的图片都不动。返回页的增减有没有变化 */
export function renderPages(root, belts = false) {
  dress(conf.site.fmt, conf.site.place);
  const next = [['hero', wrap('hero', String(heroPage(data.events)))], ...conf.site.blocks.map((b) => [b.id, wrap(b.id, String(html`${BLOCK[b.type]?.(b)}`))])].filter(([, h]) => h), same = next.map((x) => x[0]).join() === shown.map((x) => x[0]).join();
  const make = (h) => { const d = document.createElement('div'); put(d, raw(h)); return d.firstElementChild; };
  if (!same) { goods?.stop(); goods = null; root.replaceChildren(...next.map(([, h]) => make(h))); startHero(); } else next.forEach(([id, h], i) => {
    if (h === shown[i][1]) return;
    const old = root.children[i], el = make(h);
    if (old.classList.contains('in')) el.classList.add('in');
    if ($('[data-belt]', el)) { goods?.stop(); goods = null; }
    el.style.cssText = old.style.cssText; el.inert = old.inert; old.replaceWith(el);
    if (id === 'hero') startHero();
  });
  shown = next; fill(root);
  const slot = $('[data-belt]', root), line = arrange(data.products, data.shelf, 'home'), key = JSON.stringify(line.map((p) => [p.id, p.name, p.images, p.skus, p.hot, p.fresh]));
  if (belts) { goods?.stop(); goods = null; } // 动画库到了，商品带换成会走的
  if (slot && !goods) goods = belt(slot, line); else if (goods && key !== goodsKey) goods.update(line);
  goodsKey = key;
  return !same;
}
/** 翻到别的页时，商品带停下来省电 */
export const focusPage = (el) => goods?.active(!!el && !!$('[data-belt]', el));
document.addEventListener('click', (e) => {
  const b = e.target.closest('.page [data-i]');
  if (!b) return;
  const block = conf.site.blocks.find((x) => x.id === b.closest('.page').id);
  lightbox((block.images || [{ image: block.image }]).map((g) => g.image), Number(b.dataset.i), { from: (n) => $(`#${CSS.escape(block.id)} [data-i="${n}"] img`) });
});
