import { $ } from '/js/lib/dom.js';
import { api, sync } from '/js/lib/api.js';
import { live } from '/js/lib/live.js';
import { animate, decorate, paper } from '/js/lib/motion.js';
import { lean } from '/js/lib/net.js';
import { settled } from '/js/lib/load.js';
import { chrome, conf, openFromUrl, refreshSite, takeSite } from '/js/lib/site.js';
import { keepIn } from '/js/lib/place.js';
import '/js/lib/cycle.js';
import { watchDevice } from '/js/lib/fmt.js';
import { boot, tx } from '/js/lib/i18n.js';
import { data, focusPage, renderPages } from '/js/home/blocks.js';
import { createDeck } from '/js/home/deck.js';

const root = $('#deck'), foot = $('#foot'), preview = new URLSearchParams(location.search).has('preview');
if (new URLSearchParams(location.search).has('layout')) document.documentElement.classList.add('laying'); // 在编辑器里：不放进场动画，量位置才准
let deck = null;
function render() {
  const id = deck?.id;
  document.title = tx(conf.site.name);
  foot.remove(); // 页脚住在最后一页里，重画前先拿出来
  const cv = $('#paper'); if (cv) cv.dataset.base = conf.site.slides?.[0]?.image || '';
  const moved = renderPages(root);
  root.lastElementChild.querySelector('.page-in').append(foot);
  chrome('home');
  if (deck && moved) deck.keep(id); else deck?.refresh();
  tidy(); eye();
}
/** 挪过位置的文字，屏幕小了、字多了也不会跑出去 */
const tidy = () => { for (const p of root.children) keepIn(p); };
let sized = 0; addEventListener('resize', () => { cancelAnimationFrame(sized); sized = requestAnimationFrame(tidy); }); document.fonts?.ready.then(tidy); document.fonts?.addEventListener?.('loadingdone', tidy); addEventListener('load', tidy); // 字体是一批一批来的，每来一批字的宽窄高矮都会变，都要重新对准
/* 字体晚到、内容变长，字的宽窄变了：量到变化就重新对准。编辑器里由编辑器自己管 */
let late = 0; const watch = document.documentElement.classList.contains('laying') ? null : new ResizeObserver(() => { cancelAnimationFrame(late); late = requestAnimationFrame(tidy); });
const eye = () => { watch?.disconnect(); for (const e of root.querySelectorAll('[data-p]')) watch?.observe(e); };
async function goods() { try { Object.assign(data, await api('GET', '/api/catalog')); render(); } catch { /* 拿不到商品时主页照常显示 */ } }

watchDevice(); Object.assign(data, boot.catalog); decorate(); root.classList.add('flow'); if (lean()) root.classList.add('lean'); render(); openFromUrl();
let moved = false; // 人自己滚过。/#follow 这种链接会让浏览器自动滚，不算
const mark = (e) => { if (e.isTrusted) moved = true; };
for (const ev of ['wheel', 'touchmove']) addEventListener(ev, mark, { passive: true, once: true });
const paging = (async () => {
  // 内容已经显示了，动画库在后面跟着来。等太久、或者人已经自己往下滚了，这次就保持普通滚动，不半路换方式
  const ok = await Promise.race([animate(), new Promise((r) => setTimeout(r, 5000))]), page = ok && !moved;
  if (page) { scrollTo(0, 0); renderPages(root, true); root.lastElementChild.querySelector('.page-in').append(foot); }
  deck = createDeck(root, $('#dots'), (i, el) => { focusPage(el); document.body.dataset.page = el?.id || ''; if (el) keepIn(el); }, !page);
  deck.settle(); tidy(); eye();
  settled.then(() => paper?.ahead([...root.children].map((p) => p.dataset.bg))); // 网不忙了，把后面几页的图先取好
  if (location.hash.length > 1) deck.to(location.hash.slice(1), true); // /#follow 这类链接
})();

if (preview) {
  // 后台预览：直接显示正在编辑、还没保存的内容
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'preview') return;
    conf.site = { ...e.data.site, blocks: e.data.site.blocks.filter((b) => b.on) };
    render();
    if (e.data.at) paging.then(() => deck.to(e.data.at, true));
  });
  parent.postMessage({ type: 'preview-ready' }, location.origin);
} else {
  sync().then((r) => { if (r.catalog) Object.assign(data, r.catalog); if (r.site) takeSite(r); if (r.catalog || r.site) render(); }).catch(() => {});
  live({ catalog: goods, site: () => refreshSite().then(render).catch(() => {}) });
}
