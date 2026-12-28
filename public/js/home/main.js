import { api } from '/js/lib/api.js';
import { live } from '/js/lib/live.js';
import { decorate } from '/js/lib/motion.js';
import { chrome, conf, openFromUrl, refreshSite } from '/js/lib/site.js';
import { data, renderBlocks } from '/js/home/blocks.js';
import { renderHero } from '/js/home/hero.js';

function render() {
  document.title = conf.site.circleName;
  chrome('home');
  renderHero();
  renderBlocks();
}
async function goods() {
  try { Object.assign(data, await api('GET', '/api/catalog')); renderBlocks(); } catch { /* 拿不到商品时主页照常显示 */ }
}
decorate(); render(); openFromUrl();
goods().then(() => { if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }); // /#news 这类链接，等板块画出来再跳

if (new URLSearchParams(location.search).has('preview')) {
  // 后台预览：直接显示正在编辑、还没保存的内容
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'preview') return;
    conf.site = { ...e.data.site, blocks: e.data.site.blocks.filter((b) => b.on) };
    render();
  });
  parent.postMessage({ type: 'preview-ready' }, location.origin);
} else live({ catalog: goods, site: () => refreshSite().then(render).catch(() => {}) });
