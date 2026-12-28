/* 主页各板块。加新类型：这里加渲染，src/domain/settings.js 加校验，private/js/home.js 加表单 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { pic } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { reveal } from '/js/lib/motion.js';
import { conf, hd } from '/js/lib/site.js';
import { eventDays, eventPlace } from '/js/lib/goods.js';
import { FOLLOW } from '/js/lib/follow.js';
import { belt } from '/js/home/belt.js';

export const data = { products: [], events: [] };
const open = new Set(); // 已点过“全部”的图集

const BLOCK = {
  goods: (b) => data.products.length > 0 && html`<section class="block goods" id="goods">${hd(b.title, 'SHOP', html`<a class="btn to" href="/shop#/">全部商品${icon('right')}</a>`)}<div data-belt></div></section>`,
  follow(b) {
    const f = conf.follow, has = { taobao: f.taobao.url || f.taobao.qr, pdd: f.pdd.url || f.pdd.qr, qq: f.qq.on };
    return html`<section class="block follow" id="follow"><i class="sun" aria-hidden="true"></i><div>${hd(b.title, 'FOLLOW')}<div class="doors">${Object.entries(FOLLOW).map(([k, [n, m]]) => html`<button class="door ${k} rv" data-follow="${k}"><b aria-hidden="true" data-t="${m}">${m}</b><span>${n}</span><small>${has[k] ? { taobao: '逛店铺', pdd: '逛店铺', qq: f.qq.question ? '答题进群' : '进群' }[k] : '准备中'}</small></button>`)}</div></div></section>`;
  },
  events: (b) => data.events.some((e) => e.startsOn || e.place) && html`<section class="block" id="events">${hd(b.title, 'EVENT')}<ul class="dates">${data.events.map((e) => html`<li class="rv"><a href="/shop?e=${e.id}#/"><span class="num">${eventDays(e) || '待定'}</span><div><b>${e.name}</b><span class="mute">${eventPlace(e)}</span></div>${icon('right')}</a></li>`)}</ul></section>`,
  news: (b) => b.items.length > 0 && html`<section class="block pane" id="news">${hd(b.title, 'NEWS')}<ul class="news">${b.items.map((n) => { const row = html`<time>${n.date}</time>${n.tag ? html`<b>${n.tag}</b>` : html`<span></span>`}<p>${n.text}</p>`; return html`<li>${n.url ? html`<a href="${n.url}" target="_blank" rel="noopener noreferrer">${row}${icon('right')}</a>` : html`<div>${row}</div>`}</li>`; })}</ul></section>`,
  gallery(b) {
    if (!b.images.length) return '';
    const list = open.has(b.id) ? b.images : b.images.slice(0, 12);
    return html`<section class="block" data-id="${b.id}">${hd(b.title, 'GALLERY')}<div class="wall">${list.map((g, i) => html`<button class="rv" data-i="${i}" aria-label="放大 ${g.title}">${pic(g.image, g.title)}</button>`)}</div>
      ${list.length < b.images.length && html`<button class="btn more" data-more="${b.id}">全部 ${b.images.length} 张</button>`}</section>`;
  },
  text: (b) => (b.body || b.image) && html`<section class="block pane"><div class="say ${b.image && b.body ? 'pair' : ''}">${b.title && hd(b.title, 'ABOUT')}${b.image && pic(b.image, b.title)}${b.body && html`<p class="pre">${b.body}</p>`}</div></section>`,
  banner: (b) => b.image && html`<section class="block wide" data-id="${b.id}"><button data-i="0" aria-label="放大 ${b.title}"><img src="${b.image}" alt="${b.title}" loading="lazy" decoding="async"></button></section>`,
};

let shown = [], goods = null, goodsKey = '';
/** 逐块比较，只换变了的那一块：别处的位置、已加载的图片都不动 */
export function renderBlocks() {
  const box = $('#blocks'), next = conf.site.blocks.map((b) => [b.id, String(html`${BLOCK[b.type]?.(b)}`)]);
  if (next.map((x) => x[0]).join() !== shown.map((x) => x[0]).join()) {
    goods = null;
    put(box, next.map(([id, h]) => html`<div data-b="${id}">${raw(h)}</div>`));
    reveal(box);
  } else next.forEach(([, h], i) => {
    if (h === shown[i][1]) return;
    const el = box.children[i];
    if ($('[data-belt]', el)) goods = null;
    put(el, raw(h));
    $$('.hd, .rv', el).forEach((x) => x.classList.add('in'));
  });
  shown = next;
  const slot = $('[data-belt]', box), key = JSON.stringify(data.products.map((p) => [p.id, p.name, p.images, p.skus]));
  if (slot && !goods) goods = belt(slot, data.products); else if (goods && key !== goodsKey) goods.update(data.products);
  goodsKey = key;
}
document.addEventListener('click', (e) => {
  const m = e.target.closest('[data-more]'), b = e.target.closest('#blocks [data-i]');
  if (m) { open.add(m.dataset.more); return renderBlocks(); }
  if (!b) return;
  const block = conf.site.blocks.find((x) => x.id === b.closest('[data-id]').dataset.id);
  lightbox((block.images || [{ image: block.image }]).map((g) => g.image), Number(b.dataset.i));
});
