/* 主页：首屏、板块、说明页、页脚。右边是实时预览，点“发布”才生效 */
import { pageFollow } from '/admin/js/follow.js';
import { $, html, icon, put, raw } from '/js/lib/dom.js';
import { store, uid } from '/js/lib/store.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { api, save, ctx, fail, field, input, loadEvents, route, sw, view } from '/admin/js/core.js';
import { pickImages, pics } from '/admin/js/pics.js';
import { aimPic } from '/admin/js/aim.js';
import { openLayout } from '/admin/js/layout.js';
import { upgrade } from '/js/lib/place.js';
import { sortable } from '/admin/js/sortable.js';

const TYPES = { news: '公告', goods: '商店', follow: '关注', gallery: '图集', text: '图文', banner: '横幅' };
const AUTO = { goods: '自动显示所有上架的商品，循环滑动。', follow: '店铺、QQ 群在上面的「关注」里改。页脚固定在这一页最下面。', news: '内容在左边「公告」里写。「展会」里填了日期的场次会自动有一条，也在「公告」里改。' }, ONE = ['goods', 'follow', 'news']; // 这三种只能有一个
let policy = '', doc = null, site = null, opened = '';
export const dirty = () => !!doc && route().a === 'home' && !$('.savebar')?.hidden;
let posts = [];
const preview = (at) => $('#pv')?.contentWindow?.postMessage({ type: 'preview', site: { ...doc, blocks: doc.blocks.map((b) => (b.type === 'news' ? { ...b, items: posts } : b)) }, at }, location.origin);
function touch() { store.set('draft:site3', doc); preview(); $('.savebar')?.removeAttribute('hidden'); }
addEventListener('message', (e) => { if (e.origin === location.origin && e.data?.type === 'preview-ready') preview(); });

const tabs = (at) => html`<div class="seg tabs-in">${[['', '主页'], ['follow', '关注']].map(([k, n]) => html`<a href="#/home${k && '/' + k}" ${raw(k === at ? 'aria-current="page"' : '')}>${n}</a>`)}</div>`;
export async function pageHome(b) {
  if (b === 'follow') { put(view, html`<div class="head"><h1>主页</h1></div>${tabs('follow')}<p class="hint">淘宝、拼多多、QQ 群，显示在主页最下面那一页。</p><div id="fl"></div>`); return pageFollow($('#fl')); }
  try { const [r, pub] = await Promise.all([api('GET', '/api/admin/settings'), api('GET', '/api/admin/posts'), loadEvents()]); posts = pub.index; site = { ...r.site, extras: r.site.extras || [], fmt: r.site.fmt || {}, place: upgrade(r.site.place), seen: r.seen.site }; policy = r.privacy; } catch (e) { return fail(e); }
  if (route().a !== 'home') return;
  const saved = store.get('draft:site3');
  doc = saved?.blocks && saved.name ? { statusUrl: site.statusUrl, extras: site.extras || [], fmt: site.fmt || {}, ...saved, place: upgrade(saved.place), acceptingOrders: site.acceptingOrders } : structuredClone(site);
  const changed = JSON.stringify(doc) !== JSON.stringify(site);
  put(view, html`<div class="head"><h1>主页</h1><a class="ico" href="/" target="_blank" aria-label="打开主页" title="打开主页">${icon('eye')}</a></div>${tabs('')}
    <div class="stage on"><div><section class="box"><h2>每一页的图</h2><p class="hint">往下滑一页换一张，翻页时旧图碎成粒子，再拼出下一张。第一张最要紧，后面没传的会用它的不同位置；一张都不传就是默认夜空。横图、宽 2560 左右最清楚。</p><div id="bgs"></div><button class="btn soft sm" data-act="bg-all">${icon('up')}一次选几张，按顺序放到每一页</button>
        <details class="more-slides" ${raw(doc.slides.length > 1 ? 'open' : '')}><summary>让首屏自己轮流换几张（选填）</summary><div id="slides" class="fit"></div><div id="slx"></div><small>这里的图只在第一页上每 9 秒换一张，和往下滑没有关系。只想每页一张的，这里留一张就行</small></details></section>
      <section class="box"><h2>首屏文字</h2><div class="two">${field('中文名', input('name', doc.name, 'maxlength="16"'))}${field('英文名', input('circleName', doc.circleName, 'maxlength="24"'))}</div>${field('白色条里的字', input('tagline', doc.tagline, 'maxlength="40"'))}
        ${field('社团介绍', html`<textarea name="intro" maxlength="300">${doc.intro}</textarea>`)}<button class="btn soft" data-act="lay">${icon('move')}编辑主页</button><button class="btn soft" data-act="hero-fit">${icon('spark')}首屏用推荐排版</button><p class="hint">直接在主页上拖位置、改字、加图片和按钮。电脑、平板、手机各调各的。</p>${sw('watermark', doc.watermark, '以后上传的图自动加水印')}<p class="hint">默认只上传压缩过的版本，要不要留原图在「图片」里选；别的网站引用、直接打开图片地址都会被拒绝。截图拦不住，介意就打开水印。</p>${field('顶部横条', input('notice', doc.notice, 'maxlength="60" placeholder="显示在每页最上面，留空就不显示"'))}</section>
      <h2 class="sec">往下的每一页<small>按住左边拖动换顺序，没有内容的不显示</small></h2><div id="blks"></div><div class="add">${Object.entries(TYPES).map(([k, v]) => html`<button class="btn soft sm" data-act="b-add" data-t="${k}">${icon('plus')}${v}</button>`)}</div>
      <h2 class="sec">说明页<small>页脚里的小字链接</small></h2><div id="pgs"></div><div class="add"><button class="btn soft sm" data-act="pg-add">${icon('plus')}说明页</button></div>
      <section class="box foot-set"><h2>页脚</h2>${field('版权声明', html`<textarea name="copyright" maxlength="600">${doc.copyright}</textarea>`)}<div class="two">${field('ICP 备案号', input('icp', doc.icp, 'maxlength="50"'))}${field('公安备案号', input('police', doc.police, 'maxlength="50"'))}</div><div class="f">其他链接<div id="lnk"></div><button class="btn soft sm" data-act="ln-add">${icon('plus')}链接</button><small>例如 B 站、微博、BOOTH 店铺，会显示在页脚「关注」下面</small></div>${field('运行状态页链接', input('statusUrl', doc.statusUrl, 'inputmode="url" placeholder="https://status.你的域名"'), '选填。填了，页脚会多一个「运行状态」，点开是新标签页')}</section>
      <div class="savebar" ${raw(changed ? '' : 'hidden')}><button class="btn soft" data-act="s-reset">放弃</button><button class="btn" data-act="s-save">发布</button></div></div>
    <div class="phone">${matchMedia('(min-width: 1160px)').matches && html`<iframe id="pv" src="/?preview" title="主页预览"></iframe>`}</div></div>`);
  drawBgs();
  drawSlides();
  $('.stage').addEventListener('input', (e) => { if (e.target.name in doc) { doc[e.target.name] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; touch(); } });
  sortable($('#blks'), (items) => { const ids = items.map((x) => x.dataset.id); doc.blocks.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); drawBgs(); touch(); });
  drawBlocks(); drawPages(); drawLinks();
  if (saved && changed) toast('已恢复没发布的修改');
}
/** 会显示出来的每一页，第一个是首屏。get / set 是这一页的图 */
const sheets = () => [{ id: '', name: '首屏', get: () => doc.slides[0]?.image || '', set(u) { if (u) doc.slides[0] = { image: u, x: 55 }; else doc.slides.shift(); }, kind: 'hero', at: () => { const s = doc.slides[0]; return { x: s.x, y: s.y ?? 50, z: s.z ?? 100 }; }, aim(v) { Object.assign(doc.slides[0], v); } }, ...doc.blocks.map((b) => ({ id: b.id, name: b.title || TYPES[b.type], off: !b.on || (b.type === 'gallery' ? !b.images.length : b.type === 'text' ? !(b.body || b.image) : b.type === 'banner' ? !b.image : b.type === 'news' && !posts.length && !ctx.events.some((e) => (e.startsOn || e.place || e.booth) && !e.ended && e.status === 'on')), get: () => b.bg || '', set(u) { b.bg = u; b.bgx = 50; b.bgy = 50; b.bgz = 100; }, kind: ['news', 'goods', 'follow'].includes(b.type) ? b.type : 'page', at: () => ({ x: b.bgx ?? 50, y: b.bgy ?? 50, z: b.bgz ?? 100 }), aim(v) { b.bgx = v.x; b.bgy = v.y; b.bgz = v.z; } }))];
function drawBgs() {
  put($('#bgs'), sheets().map((s, i) => html`<figure class="${s.off ? 'off' : ''}"><button data-act="bg-one" data-i="${i}" aria-label="${s.name}：${s.get() ? '换一张' : '选图'}">${s.get() ? html`<img src="${s.get()}" alt="">` : html`<span>${icon('plus')}${i ? '跟着首屏' : '默认夜空'}</span>`}</button><figcaption><b class="num">${i + 1}</b>${s.name}${s.off && html`<small>没内容，不显示</small>`}${s.get() && html`<button class="ico" data-act="bg-del" data-i="${i}" aria-label="移除${s.name}的图">${icon('x')}</button>`}</figcaption>${s.get() && html`<button class="btn soft sm" data-act="bg-aim" data-i="${i}">${icon('move')}调位置</button>`}</figure>`));
}
/** 首屏轮流换的那几张 */
function drawSlides() {
  const slides = doc.slides.map((x) => x.image);
  const focus = () => put($('#slx'), doc.slides.map((x, i) => html`<label class="focus"><img src="${x.image}" alt="" style="object-position:${x.x}% 50%"><span>手机上看哪一段</span><input type="range" min="0" max="100" value="${x.x}" data-fx="${i}" aria-label="第 ${i + 1} 张在手机上显示的位置"></label>`));
  pics($('#slides'), slides, 8, () => { const old = new Map(doc.slides.map((x) => [x.image, x])); doc.slides = slides.map((image) => old.get(image) || { image, x: 55 }); focus(); drawBgs(); touch(); }, 'wide');
  focus(); $('#slx').oninput = (e) => { const i = e.target.dataset.fx; doc.slides[i].x = Number(e.target.value); e.target.closest('label').querySelector('img').style.objectPosition = `${e.target.value}% 50%`; touch(); };
}
/** 换了某一页的图：只重画相关的几块，右边的预览不用重新打开 */
function bgsDone() { drawBgs(); drawSlides(); drawBlocks(); touch(); }
function drawBlocks() {
  put($('#blks'), doc.blocks.map((b) => html`<section class="blk ${b.on ? '' : 'off'}" data-id="${b.id}"><header><button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button><button data-act="b-open" data-id="${b.id}" aria-expanded="${String(opened === b.id)}">${b.title || TYPES[b.type]}<small>${b.type === 'gallery' ? `${b.images.length} 张` : b.title && b.title !== TYPES[b.type] ? TYPES[b.type] : ''}</small></button>
    <button class="ico" data-act="b-show" data-id="${b.id}" aria-label="${b.on ? '隐藏' : '显示'}" title="${b.on ? '隐藏' : '显示'}">${icon(b.on ? 'eye' : 'off')}</button><button class="ico" data-act="b-del" data-id="${b.id}" aria-label="删除">${icon('trash')}</button></header>${opened === b.id && html`<div></div>`}</section>`));
  const b = doc.blocks.find((x) => x.id === opened), el = b && $(`.blk[data-id="${b.id}"] > div`);
  if (!el) return;
  put(el, html`<div class="f">这一页的背景图<div data-bgpic class="fit"></div><div data-bgx></div></div>${field('标题', html`<input data-b="title" maxlength="30" value="${b.title}">`)}${AUTO[b.type] && html`<p class="hint">${AUTO[b.type]}</p>`}${b.type === 'text' && field('正文', html`<textarea data-b="body" maxlength="3000">${b.body}</textarea>`)}${('image' in b || b.type === 'gallery') && html`<div class="f">图片<div data-pics></div></div>`}${b.type === 'news' && html`<a class="btn soft sm" href="#/posts">${icon('edit')}去写公告</a>`}`);
  el.oninput = (e) => {
    if (e.target.dataset.b) b[e.target.dataset.b] = e.target.value;
    else return;
    touch();
  };
  const bg = b.bg ? [b.bg] : [], spot = () => put($('[data-bgx]', el), b.bg ? html`<label class="focus"><img src="${b.bg}" alt="" style="object-position:${b.bgx ?? 50}% 50%"><span>手机上看哪一段</span><input type="range" min="0" max="100" value="${b.bgx ?? 50}" aria-label="手机上显示的位置"></label>` : '');
  pics($('[data-bgpic]', el), bg, 1, () => { b.bg = bg[0] || ''; b.bgx ??= 50; spot(); drawBgs(); touch(); }, 'wide'); spot();
  $('[data-bgx]', el).oninput = (e) => { b.bgx = Number(e.target.value); $('[data-bgx] img', el).style.objectPosition = `${b.bgx}% 50%`; touch(); e.stopPropagation(); };
  const box = $('[data-pics]', el);
  if (box && b.type === 'gallery') {
    const l = b.images.map((g) => g.image);
    pics(box, l, 300, () => { const old = new Map(b.images.map((g) => [g.image, g])); b.images = l.map((u) => old.get(u) || { image: u, title: '' }); touch(); });
  } else if (box) { const l = b.image ? [b.image] : []; pics(box, l, 1, () => { b.image = l[0] || ''; touch(); }); }
}
function drawPages() {
  put($('#pgs'), doc.pages.map((p, i) => html`<section class="blk" data-i="${i}"><header><button class="pg" data-act="pg-open" data-id="${p.id}" aria-expanded="${String(opened === p.id)}">${p.title || '未命名'}</button><button class="ico" data-act="pg-del" data-i="${i}" aria-label="删除">${icon('trash')}</button></header>${opened === p.id && html`<div>${field('标题', html`<input data-p="title" maxlength="20" value="${p.title}">`)}${field('内容', html`<textarea data-p="body" maxlength="12000" style="min-height:200px">${p.body}</textarea>`)}${(p.id === 'privacy' || /隐私/.test(p.title)) && p.body !== policy && html`<button class="btn soft sm" data-act="pg-std" data-i="${i}">换成正式的隐私政策</button>`}</div>`}</section>`));
  $('#pgs').oninput = (e) => { const k = e.target.dataset.p; if (!k) return; doc.pages[e.target.closest('[data-i]').dataset.i][k] = e.target.value; touch(); };
}
function drawLinks() {
  put($('#lnk'), doc.links.map((l, i) => html`<div class="ln" data-i="${i}"><input data-l="name" maxlength="12" placeholder="名字" aria-label="名字" value="${l.name}"><input data-l="url" placeholder="网址" aria-label="网址" value="${l.url}"><button class="ico" data-act="ln-del" data-i="${i}" aria-label="删除">${icon('x')}</button></div>`));
  $('#lnk').oninput = (e) => { const k = e.target.dataset.l; if (!k) return; doc.links[e.target.closest('[data-i]').dataset.i][k] = e.target.value; touch(); };
}
/** 去掉只给预览用的、空着的，剩下的才发给网站 */
const bare = (x) => ({ ...x, links: x.links.filter((l) => l.name.trim() || l.url.trim()), blocks: x.blocks.map(({ items, ...b }) => b) });
/** 编辑器里存：只把那边改过的合进去马上发布。这个页面上没发布的别的改动原样留着，不会被顺带发出去 */
async function saveLayout({ blocks, ...change }) {
  const into = (x) => { Object.assign(x, structuredClone(change)); for (const { id, ...c } of blocks) Object.assign(x.blocks.find((b) => b.id === id) || {}, c); return x; }, draft = JSON.stringify(doc) !== JSON.stringify(site), fresh = doc.blocks.some((b) => !site.blocks.some((o) => o.id === b.id));
  const r = await save('/api/admin/site', bare(into(structuredClone(site)))); site = { ...r.site, seen: r.seen }; Object.assign(ctx.site, r.site);
  if (draft) { into(doc); doc.seen = r.seen; store.set('draft:site3', doc); if (fresh) toast('新加的页还没发布，那一页上的要回去点「发布」才生效'); } else { doc = structuredClone(site); store.del('draft:site3'); }
}
const blk = (b) => doc.blocks.find((x) => x.id === b.dataset.id);
const drop = (list, i, draw) => { const [x] = list.splice(i, 1); draw(); touch(); toast('已删除', false, { label: '撤销', run: () => { list.splice(i, 0, x); draw(); touch(); } }); };
export const homeActs = {
  lay() {
    openLayout({ doc, look: (x) => ({ ...x, blocks: x.blocks.filter((b) => b.on).map((b) => (b.type === 'news' ? { ...b, items: posts } : b)) }), pages: sheets().filter((x) => !x.off).map((x) => [x.id || 'hero', x.name]), save: saveLayout, closed(done) { if (done) pageHome(); } });
  },
  /** 首屏的名字、白条、介绍、场次卡回到默认的位置，六种设备一起；自己拖进去的组件不动。发布前先在右边看 */
  'hero-fit'() {
    const old = structuredClone(doc.place), mine = /^hero\.(name|en|tagline|intro|next)$/; let n = 0;
    for (const o of Object.values(doc.place)) if (o && typeof o === 'object') for (const k of Object.keys(o)) if (mine.test(k)) { delete o[k]; n++; }
    if (!n) return toast('首屏已经是推荐排版了'); touch(); preview('hero'); toast('换好了，六种屏幕都是。点「发布」生效', false, { label: '撤销', run() { doc.place = old; touch(); preview('hero'); } });
  },
  async 'bg-one'(b) { const i = Number(b.dataset.i), [u] = await pickImages(1, 'wide'); if (u) { sheets()[i].set(u); bgsDone(); preview(sheets()[i].id || 'hero'); } },
  async 'bg-aim'(b) { const s = sheets()[Number(b.dataset.i)], v = await aimPic(s.get(), s.kind, s.name, s.at()); if (!v) return; s.aim(v); bgsDone(); preview(s.id || 'hero'); toast('调好了，点「发布」生效'); },
  'bg-del'(b) { const s = sheets()[Number(b.dataset.i)], old = s.get(); s.set(''); bgsDone(); toast('已移除', false, { label: '撤销', run() { s.set(old); bgsDone(); } }); },
  async 'bg-all'() { const on = sheets().filter((s) => !s.off), l = await pickImages(on.length, 'wide'); if (!l.length) return; l.forEach((u, k) => on[k].set(u)); bgsDone(); toast(`${l.length} 张已按顺序放好，点「发布」生效`); },
  'b-open'(b) { opened = opened === b.dataset.id ? '' : b.dataset.id; drawBlocks(); drawPages(); if (opened) preview(opened); },
  'b-show'(b) { const x = blk(b); x.on = !x.on; drawBlocks(); drawBgs(); touch(); },
  'b-del': (b) => drop(doc.blocks, doc.blocks.indexOf(blk(b)), () => { drawBlocks(); drawBgs(); }),
  'b-add'(b) {
    const t = b.dataset.t, id = t + '-' + uid().slice(0, 8);
    if (ONE.includes(t) && doc.blocks.some((x) => x.type === t)) return toast(`「${TYPES[t]}」已经有一个了`, true);
    doc.blocks.push({ id, type: t, on: true, title: t === 'banner' ? '' : TYPES[t], ...(t === 'gallery' ? { images: [] } : t === 'text' ? { body: '', image: '' } : t === 'banner' ? { image: '' } : {}) });
    opened = id; drawBlocks(); drawBgs(); drawPages(); touch();
    $(`.blk[data-id="${id}"]`).scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
  'pg-open'(b) { opened = opened === b.dataset.id ? '' : b.dataset.id; drawBlocks(); drawPages(); },
  'pg-add'() { const id = 'page-' + uid().slice(0, 8); doc.pages.push({ id, title: '新说明页', body: '' }); opened = id; drawBlocks(); drawPages(); touch(); },
  async 'pg-std'(b) { const p = doc.pages[Number(b.dataset.i)], old = { ...p }; Object.assign(p, { title: '隐私政策', body: policy }); drawPages(); touch(); toast('已换上，发布后生效', false, { label: '撤销', run() { Object.assign(p, old); drawPages(); touch(); } }); },
  'pg-del': (b) => drop(doc.pages, Number(b.dataset.i), drawPages),
  'ln-add'() { doc.links.push({ name: '', url: '' }); drawLinks(); $('.ln:last-child input').focus(); },
  'ln-del': (b) => drop(doc.links, Number(b.dataset.i), drawLinks),
  's-save': (b) => busy(b, async () => {
    // 空的动态、空的链接直接忽略，不拿报错烦人
    try { const r = await save('/api/admin/site', bare(doc)); site = { ...r.site, seen: r.seen }; Object.assign(ctx.site, r.site); doc = structuredClone(site); store.del('draft:site3'); drawBlocks(); drawPages(); drawLinks(); toast('已发布'); $('.savebar').hidden = true; ctx.menu(); } catch (e) { fail(e); if (e.stale) { store.del('draft:site3'); pageHome(); } }
  }),
  async 's-reset'() { if (await ask({ title: '放弃修改？', ok: '放弃', cancel: '继续编辑', danger: true })) { store.del('draft:site3'); pageHome(); } },
};
