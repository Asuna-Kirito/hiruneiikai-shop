/* 主页：首屏、板块、说明页、页脚。右边是实时预览，点“发布”才生效 */
import { $, html, icon, put, raw } from '/js/lib/dom.js';
import { store, uid } from '/js/lib/store.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { api, ctx, dayText, fail, field, input, route, view } from '/admin/js/core.js';
import { pics } from '/admin/js/pics.js';
import { sortable } from '/admin/js/sortable.js';

const TYPES = { goods: '商店', follow: '关注', events: '日程', news: '动态', gallery: '图集', text: '图文', banner: '横幅' };
const AUTO = { goods: '自动显示所有上架的商品，循环滑动', follow: '内容在「设置」的关注链接里改', events: '自动显示「展会」里的场次' }; // 这几种不用填内容
let doc = null, site = null, opened = '';
export const dirty = () => !!doc && route().a === 'home' && !$('.savebar')?.hidden;
const preview = () => $('#pv')?.contentWindow?.postMessage({ type: 'preview', site: doc }, location.origin);
function touch() { store.set('draft:site2', doc); preview(); $('.savebar')?.removeAttribute('hidden'); }
addEventListener('message', (e) => { if (e.origin === location.origin && e.data?.type === 'preview-ready') preview(); });

export async function pageHome() {
  try { site = (await api('GET', '/api/admin/settings')).site; } catch (e) { return fail(e); }
  if (route().a !== 'home') return;
  const saved = store.get('draft:site2');
  doc = saved?.blocks && saved.pages ? { ...saved, acceptingOrders: site.acceptingOrders } : structuredClone(site);
  const changed = JSON.stringify(doc) !== JSON.stringify(site);
  put(view, html`<div class="head"><h1>主页</h1><a class="ico" href="/" target="_blank" aria-label="打开主页" title="打开主页">${icon('eye')}</a></div>
    <div class="stage on"><div><section class="box"><h2>首屏</h2><div class="two">${field('社团名', input('circleName', doc.circleName, 'maxlength="24"'))}${field('副标题', input('tagline', doc.tagline, 'maxlength="40"'))}</div>
        ${field('社团介绍', html`<textarea name="intro" maxlength="300">${doc.intro}</textarea>`)}<div class="f">设定图<div id="slides" class="fit"></div><small>最多 8 张，横图效果最好，多张会自动轮播</small></div>${field('公告', input('notice', doc.notice, 'maxlength="60" placeholder="显示在每页最上面，留空就不显示"'))}</section>
      <h2 class="sec">板块<small>按住左边拖动换顺序</small></h2><div id="blks"></div><div class="add">${Object.entries(TYPES).map(([k, v]) => html`<button class="btn soft sm" data-act="b-add" data-t="${k}">${icon('plus')}${v}</button>`)}</div>
      <h2 class="sec">说明页<small>页脚里的小字链接</small></h2><div id="pgs"></div><div class="add"><button class="btn soft sm" data-act="pg-add">${icon('plus')}说明页</button></div>
      <section class="box foot-set"><h2>页脚</h2>${field('版权声明', html`<textarea name="copyright" maxlength="600">${doc.copyright}</textarea>`)}<div class="two">${field('ICP 备案号', input('icp', doc.icp, 'maxlength="50"'))}${field('公安备案号', input('police', doc.police, 'maxlength="50"'))}</div><div class="f">其他链接<div id="lnk"></div><button class="btn soft sm" data-act="ln-add">${icon('plus')}链接</button><small>例如 B 站、微博、BOOTH 店铺，会显示在页脚「关注」下面</small></div></section>
      <div class="savebar" ${raw(changed ? '' : 'hidden')}><button class="btn soft" data-act="s-reset">放弃</button><button class="btn" data-act="s-save">发布</button></div></div>
    <div class="phone">${matchMedia('(min-width: 1160px)').matches && html`<iframe id="pv" src="/?preview" title="主页预览"></iframe>`}</div></div>`);
  const slides = doc.slides.map((x) => x.image);
  pics($('#slides'), slides, 8, () => { doc.slides = slides.map((image) => ({ image })); touch(); });
  $('.stage').addEventListener('input', (e) => { if (e.target.name in doc) { doc[e.target.name] = e.target.value; touch(); } });
  sortable($('#blks'), (items) => { const ids = items.map((x) => x.dataset.id); doc.blocks.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); touch(); });
  drawBlocks(); drawPages(); drawLinks();
  if (saved && changed) toast('已恢复没发布的修改');
}
function drawBlocks() {
  put($('#blks'), doc.blocks.map((b) => html`<section class="blk ${b.on ? '' : 'off'}" data-id="${b.id}"><header><button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button><button data-act="b-open" data-id="${b.id}" aria-expanded="${String(opened === b.id)}">${b.title || TYPES[b.type]}<small>${b.type === 'gallery' ? `${b.images.length} 张` : b.title && b.title !== TYPES[b.type] ? TYPES[b.type] : ''}</small></button>
    <button class="ico" data-act="b-show" data-id="${b.id}" aria-label="${b.on ? '隐藏' : '显示'}" title="${b.on ? '隐藏' : '显示'}">${icon(b.on ? 'eye' : 'off')}</button><button class="ico" data-act="b-del" data-id="${b.id}" aria-label="删除">${icon('trash')}</button></header>${opened === b.id && html`<div></div>`}</section>`));
  const b = doc.blocks.find((x) => x.id === opened), el = b && $(`.blk[data-id="${b.id}"] > div`);
  if (!el) return;
  put(el, html`${field('标题', html`<input data-b="title" maxlength="30" value="${b.title}">`)}${AUTO[b.type] && html`<p class="hint">${AUTO[b.type]}</p>`}${b.type === 'text' && field('正文', html`<textarea data-b="body" maxlength="3000">${b.body}</textarea>`)}${('image' in b || b.type === 'gallery') && html`<div class="f">图片<div data-pics></div></div>`}${b.type === 'news' && html`<div data-nw></div><button class="btn soft sm" data-act="nw-add" style="margin-top:10px">${icon('plus')}一条</button>`}`);
  el.oninput = (e) => {
    if (e.target.dataset.b) b[e.target.dataset.b] = e.target.value;
    else if (e.target.dataset.e) b.items[e.target.closest('[data-i]').dataset.i][e.target.dataset.e] = e.target.value;
    else return;
    touch();
  };
  const box = $('[data-pics]', el);
  if (box && b.type === 'gallery') {
    const l = b.images.map((g) => g.image);
    pics(box, l, 300, () => { const old = new Map(b.images.map((g) => [g.image, g])); b.images = l.map((u) => old.get(u) || { image: u, title: '' }); touch(); });
  } else if (box) { const l = b.image ? [b.image] : []; pics(box, l, 1, () => { b.image = l[0] || ''; touch(); }); }
  if (b.type === 'news') put($('[data-nw]', el), b.items.map((e, i) => html`<div class="nw" data-i="${i}"><input data-e="date" maxlength="20" placeholder="日期" aria-label="日期" value="${e.date}"><input data-e="tag" maxlength="6" placeholder="标签" aria-label="标签" value="${e.tag}"><button class="ico" data-act="nw-del" data-i="${i}" aria-label="删除">${icon('x')}</button><input class="w" data-e="text" maxlength="80" placeholder="内容" aria-label="内容" value="${e.text}"><input class="w" data-e="url" placeholder="点了去哪个网址（选填）" aria-label="链接" value="${e.url}"></div>`));
}
function drawPages() {
  put($('#pgs'), doc.pages.map((p, i) => html`<section class="blk" data-i="${i}"><header><button class="pg" data-act="pg-open" data-id="${p.id}" aria-expanded="${String(opened === p.id)}">${p.title || '未命名'}</button><button class="ico" data-act="pg-del" data-i="${i}" aria-label="删除">${icon('trash')}</button></header>${opened === p.id && html`<div>${field('标题', html`<input data-p="title" maxlength="20" value="${p.title}">`)}${field('内容', html`<textarea data-p="body" maxlength="5000" style="min-height:200px">${p.body}</textarea>`)}</div>`}</section>`));
  $('#pgs').oninput = (e) => { const k = e.target.dataset.p; if (!k) return; doc.pages[e.target.closest('[data-i]').dataset.i][k] = e.target.value; touch(); };
}
function drawLinks() {
  put($('#lnk'), doc.links.map((l, i) => html`<div class="ln" data-i="${i}"><input data-l="name" maxlength="12" placeholder="名字" aria-label="名字" value="${l.name}"><input data-l="url" placeholder="网址" aria-label="网址" value="${l.url}"><button class="ico" data-act="ln-del" data-i="${i}" aria-label="删除">${icon('x')}</button></div>`));
  $('#lnk').oninput = (e) => { const k = e.target.dataset.l; if (!k) return; doc.links[e.target.closest('[data-i]').dataset.i][k] = e.target.value; touch(); };
}
const blk = (b) => doc.blocks.find((x) => x.id === b.dataset.id), day = () => dayText(Date.now()).slice(5).replace('-', '.');
const drop = (list, i, draw) => { const [x] = list.splice(i, 1); draw(); touch(); toast('已删除', false, { label: '撤销', run: () => { list.splice(i, 0, x); draw(); touch(); } }); };
export const homeActs = {
  'b-open'(b) { opened = opened === b.dataset.id ? '' : b.dataset.id; drawBlocks(); drawPages(); },
  'b-show'(b) { const x = blk(b); x.on = !x.on; drawBlocks(); touch(); },
  'b-del': (b) => drop(doc.blocks, doc.blocks.indexOf(blk(b)), drawBlocks),
  'b-add'(b) {
    const t = b.dataset.t, id = t + '-' + uid().slice(0, 8);
    if (AUTO[t] && doc.blocks.some((x) => x.type === t)) return toast(`「${TYPES[t]}」已经有一个了`, true);
    doc.blocks.push({ id, type: t, on: true, title: t === 'banner' ? '' : TYPES[t], ...(t === 'gallery' ? { images: [] } : t === 'news' ? { items: [{ date: day(), tag: '', text: '', url: '' }] } : t === 'text' ? { body: '', image: '' } : t === 'banner' ? { image: '' } : {}) });
    opened = id; drawBlocks(); drawPages(); touch();
    $(`.blk[data-id="${id}"]`).scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
  'nw-add'() { doc.blocks.find((y) => y.id === opened).items.unshift({ date: day(), tag: '', text: '', url: '' }); drawBlocks(); touch(); $('.nw [data-e=text]').focus(); },
  'nw-del': (b) => drop(doc.blocks.find((y) => y.id === opened).items, Number(b.dataset.i), drawBlocks),
  'pg-open'(b) { opened = opened === b.dataset.id ? '' : b.dataset.id; drawBlocks(); drawPages(); },
  'pg-add'() { const id = 'page-' + uid().slice(0, 8); doc.pages.push({ id, title: '新说明页', body: '' }); opened = id; drawBlocks(); drawPages(); touch(); },
  'pg-del': (b) => drop(doc.pages, Number(b.dataset.i), drawPages),
  'ln-add'() { doc.links.push({ name: '', url: '' }); drawLinks(); $('.ln:last-child input').focus(); },
  'ln-del': (b) => drop(doc.links, Number(b.dataset.i), drawLinks),
  's-save': (b) => busy(b, async () => {
    // 空的动态、空的链接直接忽略，不拿报错烦人
    const body = { ...doc, links: doc.links.filter((l) => l.name.trim() || l.url.trim()), blocks: doc.blocks.map((x) => (x.type === 'news' ? { ...x, items: x.items.filter((e) => e.text.trim()) } : x)) };
    try { site = (await api('PUT', '/api/admin/site', body)).site; Object.assign(ctx.site, site); doc = structuredClone(site); store.del('draft:site2'); drawBlocks(); drawPages(); drawLinks(); toast('已发布'); $('.savebar').hidden = true; ctx.menu(); } catch (e) { fail(e); }
  }),
  async 's-reset'() { if (await ask({ title: '放弃修改？', ok: '放弃', cancel: '继续编辑', danger: true })) { store.del('draft:site2'); pageHome(); } },
};
