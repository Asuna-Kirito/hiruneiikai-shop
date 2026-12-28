import { $ } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { live } from '/js/lib/live.js';
import { decorate } from '/js/lib/motion.js';
import { chrome, conf, openFromUrl, refreshSite } from '/js/lib/site.js';
import { tx } from '/js/lib/i18n.js';
import { data, focusPage, renderPages } from '/js/home/blocks.js';
import { createDeck } from '/js/home/deck.js';

const root = $('#deck'), foot = $('#foot');
let deck = null;
function render() {
  const id = deck?.id;
  document.title = [tx(conf.site.name), conf.site.circleName].filter(Boolean).join(' ');
  foot.remove(); // 页脚住在最后一页里，重画前先拿出来
  const moved = renderPages(root);
  root.lastElementChild.querySelector('.page-in').append(foot);
  chrome('home');
  if (!deck) { deck = createDeck(root, $('#dots'), (i, el) => { focusPage(el); document.body.dataset.page = el?.id || ''; }); deck.settle(); } else if (moved) deck.keep(id);
}
async function goods() { try { Object.assign(data, await api('GET', '/api/catalog')); render(); } catch { /* 拿不到商品时主页照常显示 */ } }
decorate(); render(); openFromUrl();
goods().then(() => { if (location.hash.length > 1) deck.to(location.hash.slice(1), true); }); // /#follow 这类链接

if (new URLSearchParams(location.search).has('preview')) {
  // 后台预览：直接显示正在编辑、还没保存的内容
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'preview') return;
    conf.site = { ...e.data.site, blocks: e.data.site.blocks.filter((b) => b.on) };
    render();
    if (e.data.at) deck.to(e.data.at, true);
  });
  parent.postMessage({ type: 'preview-ready' }, location.origin);
} else live({ catalog: goods, site: () => refreshSite().then(render).catch(() => {}) });
