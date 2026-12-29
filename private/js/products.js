/* 商品：列表、上下架、排序、编辑。编辑面板分三步：是什么 → 多少钱 → 在哪儿卖 */
import { $, cost, html, icon, put, raw } from '/js/lib/dom.js';
import { ask, busy, pic, toast } from '/js/lib/ui.js';
import { api, cents, ctx, eventBox, fail, field, input, loadEvents, none, opts, panel, popup, route, save as save409, stop, sw, view } from '/admin/js/core.js';
import { pickImages, pics } from '/admin/js/pics.js';
import { store } from '/js/lib/store.js';
import { sortable } from '/admin/js/sortable.js';
import { chooseFiles, uploadAll } from '/admin/js/upload.js';

export const goods = { list: [] };
const f = { q: '', event: '' };
export async function loadProducts() { goods.list = (await api('GET', '/api/admin/products')).products; }
/* 模板：常做的几类先把规格架子搭好，自己的商品也能存成模板 */
let tpl = null;
const loadTpl = async () => (tpl ??= (await api('GET', '/api/admin/templates')).templates);
const S = (...l) => l.map(([specName, price]) => ({ specName, price })), BASIC = [
  ['色纸', '纸制品', S(['单张', 1500], ['签绘', 6800])], ['立牌', '周边', S(['A 款', 3800], ['B 款', 3800], ['一套', 7000])], ['徽章', '周边', S(['58mm', 1200], ['75mm', 1500])], ['镭射票', '纸制品', S(['单张', 800], ['一套 5 张', 3500])], ['插画本', '纸制品', S(['单本', 5800], ['特典版', 6800])], ['无料', '无料', S(['随机', 0])],
].map(([title, category, skus]) => ({ title, category, skus, description: '', limit: 0, online: false }));
/* 定时上架：输入框里一律是北京时间，人在国外、电脑时区不对也不会错 */
const bjText = (t) => new Date(t + 288e5).toISOString().slice(0, 16), bjTime = (s) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) ? Date.parse(s + ':00+08:00') : NaN);
const say = (t) => { const [d, h] = bjText(t).split('T'), [y, m, n] = d.split('-').map(Number), today = bjText(Date.now()).slice(0, 10), tmr = bjText(Date.now() + 864e5).slice(0, 10); return `${d === today ? '今天' : d === tmr ? '明天' : `${y === Number(today.slice(0, 4)) ? '' : y + '年'}${m}月${n}日`} ${h}`; };
/** 常用的几个时间，点一下就填好 */
const QUICK = [['1 小时后', () => Date.now() + 36e5], [() => (Date.now() + 6e4 < bjTime(bjText(Date.now()).slice(0, 10) + 'T20:00') ? '今晚 8 点' : '明晚 8 点'), () => { const t = bjTime(bjText(Date.now()).slice(0, 10) + 'T20:00'); return t > Date.now() + 6e4 ? t : t + 864e5; }], ['明天中午', () => bjTime(bjText(Date.now() + 864e5).slice(0, 10) + 'T12:00')]];
const NAMES = { taobao: '淘宝', pdd: '拼多多', booth: 'BOOTH', amazon: '亚马逊' };

export function drawProducts() {
  if (route().a !== 'products') return;
  if (!$('#rows-box')) {
    put(view, html`<div class="head"><h1>商品</h1><span class="acts"><button class="btn soft sm" data-act="p-bulk">批量传图</button><button class="btn soft sm" data-act="p-tpl">从模板新增</button><a class="btn sm" href="#/products/new">${icon('plus')}新增</a></span></div>
      <div class="filters" id="pf"></div><div id="rows-box"></div>`);
    $('#pf').oninput = (e) => { f[e.target.dataset.r] = e.target.value; drawProducts(); };
  }
  if (!$('#pf').children.length || !$('#pf').contains(document.activeElement)) put($('#pf'), html`<input data-r="q" type="search" placeholder="搜索" aria-label="搜索商品" value="${f.q}">${eventBox(f.event, '所有地方')}`);
  const k = f.q.trim().toLowerCase(), list = goods.list.filter((p) => (!k || (p.name + p.category).toLowerCase().includes(k)) && (!f.event || p.at[f.event])), all = !k && !f.event;
  put($('#rows-box'), list.length ? html`<div class="rows" id="rows">${list.map((p) => row(p, all))}</div>` : none(goods.list.length ? '没有找到' : '还没有商品', !goods.list.length && html`<a class="btn" href="#/products/new">新增第一个</a>`));
  if (all && $('#rows')) sortable($('#rows'), async (items) => {
    const ids = items.map((x) => Number(x.dataset.id));
    goods.list.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    try { await api('PUT', '/api/admin/products/order', { ids }); } catch (e) { fail(e); await loadProducts().catch(() => {}); drawProducts(); }
  });
}
function row(p, all) {
  const pr = p.skus.map((s) => s.price), at = ctx.events.filter((e) => p.at[e.id] && !e.ended), links = Object.keys(NAMES).filter((k) => p.links[k]).map((k) => NAMES[k]).concat(p.links.other ? p.links.otherName : []), web = p.online ? links : [];
  return html`<div class="row ${p.status}" data-id="${p.id}">${all ? html`<button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button>` : html`<span></span>`}<a href="#/products/${p.id}">${pic(p.images[0])}</a><a href="#/products/${p.id}"><h3>${p.name}</h3><p><span class="num">${p.status === 'off' && !Math.max(...pr) ? '未定价' : cost(Math.min(...pr))}${Math.max(...pr) > Math.min(...pr) && ' 起'}</span>${p.category && html`<span>${p.category}</span>`}</p>
    <p class="tags">${p.onAt > 0 && html`<i class="due">${icon('clock')}${say(p.onAt)} 上架</i>`}${at.map((e) => { const n = Object.values(p.at[e.id]), left = n.every((x) => x !== null) ? n.reduce((a, b) => a + b, 0) : null; return html`<i class="${left === 0 ? 'zero' : ''}">${e.name}${left !== null && html` <b>${left || '售罄'}</b>`}</i>`; })}${web.map((n) => html`<i class="web">${n}</i>`)}${p.online && !links.length && html`<i class="wait">网购，还没填链接</i>`}${!at.length && !p.online && html`<i class="zero">没有设置在哪儿卖</i>`}</p></a><span class="do"><a class="ico" href="#/products/copy-${p.id}" aria-label="复制 ${p.name}" title="复制一个，改改图和价格就行">${icon('copy')}</a>${sw('on', p.status === 'on', '', `data-act="p-toggle" data-id="${p.id}"`)}</span></div>`;
}
export async function pageProducts(b) {
  if (!goods.list.length) put(view, '');
  try { await Promise.all([loadProducts(), loadEvents()]); } catch (e) { fail(e); }
  drawProducts();
  if (b && route().b === b) editProduct(b);
}

/** id：数字是改，new 是新增，copy-数字 是照着某个商品新增，tpl-序号 是用模板新增 */
export async function editProduct(id) {
  const from = /^copy-(\d+)$/.exec(id), t = /^tpl-(\d+)$/.exec(id), base = from && goods.list.find((x) => x.id === Number(from[1])), mould = t && [...BASIC, ...await loadTpl().catch(() => [])][Number(t[1])];
  if ((from && !base) || (t && !mould)) id = 'new';
  const src = goods.list.find((x) => x.id === Number(id)), evs = ctx.events.filter((e) => !e.ended || src?.at[e.id]);
  if (id !== 'new' && !src && !base && !mould) { toast('商品不存在', true); return void (location.hash = '#/products'); }
  const money = (c) => (c / 100).toFixed(2).replace(/\.00$/, ''), like = base || src;
  const data = mould ? { name: '', category: mould.category, description: mould.description, limit: mould.limit || '', when: 'on', at: '', online: mould.online, images: [], taobao: '', pdd: '', booth: '', amazon: '', other: '', otherName: '', events: evs.length === 1 ? [evs[0].id] : [], skus: mould.skus.map((s) => ({ specName: s.specName, price: money(s.price), image: '', stock: {} })) }
    : base ? { ...shape(base), name: [...base.name].slice(0, 76).join('') + ' 副本', seen: undefined, skus: shape(base).skus.map(({ id: _, was, ...s }) => s) } : src ? shape(src)
    : { name: '', category: '', description: '', limit: '', when: 'on', at: '', online: false, images: [], taobao: '', pdd: '', booth: '', amazon: '', other: '', otherName: '', events: evs.length === 1 ? [evs[0].id] : [], skus: [{ specName: '默认', price: '', image: '', stock: {} }] };
  function shape(src) { return { name: src.name, category: src.category, description: src.description, limit: src.limit || '', when: src.onAt ? 'at' : src.status === 'on' ? 'on' : 'off', at: src.onAt ? bjText(src.onAt) : '', online: src.online, images: [...src.images], taobao: src.links.taobao || '', pdd: src.links.pdd || '', booth: src.links.booth || '', amazon: src.links.amazon || '', seen: src.updatedAt, other: src.links.other || '', otherName: src.links.otherName || '', events: evs.filter((e) => src.at[e.id]).map((e) => e.id),
    skus: src.skus.map((s) => { const stock = Object.fromEntries(evs.map((e) => [e.id, src.at[e.id]?.[s.id] ?? ''])); return { id: s.id, specName: s.specName, price: money(s.price), image: s.image || '', stock, was: { ...stock } }; }) }; }
  const old = store.get('draft:p3:' + id); // 上一版没保存完的草稿接着用
  if (old?.skus) { store.del('draft:p3:' + id); if (!store.get('draft:p4:' + id)) store.set('draft:p4:' + id, { ...data, ...old, when: old.on === false ? 'off' : 'on', at: '', skus: old.skus.map((s) => ({ image: '', ...s })) }); }
  let again = false;
  panel({
    title: src ? '编辑商品' : base ? '复制商品' : '新增商品', data, draft: 'p4:' + id,
    body: (p) => html`${base && html`<p class="hint tipbox">照着「${base.name}」复制的，所有内容都带过来了。换图、改名字和价格，保存就多一个新商品，原来那个不受影响。</p>`}<section class="part"><h3>是什么</h3><div class="f">图片<div id="pi"></div><small>第一张当封面，按住可以拖动换顺序，点一下看大图。张数不限</small></div>
        <div class="two">${field('名称', input('name', p.name, 'maxlength="80"'))}${field('分类', input('category', p.category, 'maxlength="12" list="cats" placeholder="例如 纸制品"'))}</div><datalist id="cats">${[...new Set(goods.list.map((x) => x.category).filter(Boolean))].map((c) => html`<option value="${c}">`)}</datalist>
        ${field('介绍', html`<textarea name="description" maxlength="3000">${p.description}</textarea>`)}</section>
      <section class="part"><h3>规格和价格</h3><p class="hint">左边的方框可以给规格配图，选填。直接从这个商品的图里挑，不用再传一次。</p><div id="skus"></div><button type="button" class="btn soft sm" data-k="add">${icon('plus')}加一个规格</button></section>
      <section class="part"><h3>现场取货</h3><div id="where"></div>${field('每单限购', input('limit', p.limit, 'inputmode="numeric" maxlength="2" placeholder="不限"'))}</section>
      <section class="part"><h3>网购</h3>${sw('online', p.online, '网上也卖')}<p class="hint">打开就会出现在商店的「网购」里。链接可以晚点再补，没补之前显示“链接准备中”。</p><div id="web" ${raw(p.online ? '' : 'hidden')}><p class="hint">在 App 里点分享、复制链接，整段粘贴进来就行。没有的留空。</p>${Object.entries(NAMES).map(([k, n]) => field(n, input(k, p[k], 'inputmode="url" autocomplete="off"')))}${like?.links.other && html`<div class="two other">${field('其他，叫什么', input('otherName', p.otherName, 'maxlength="12" placeholder="例如 微店"'))}${field('链接', input('other', p.other, 'inputmode="url" autocomplete="off"'))}</div>`}</div></section>
      <button type="button" class="lost" data-k="tpl">${icon('copy')}把规格、价格、介绍存成模板</button>`,
    foot: html`${src && html`<button class="ico" data-k="del" aria-label="删除商品">${icon('trash')}</button>`}<div class="sched"></div><select name="when" aria-label="上架"></select>${!src && html`<button class="btn soft" data-k="again" title="保存后照着这个再开一个">保存并再加一个</button>`}`,
    setup(d, p, keep) {
      const skus = () => put($('#skus', d), html`<div class="sku sku-h"><span></span><span>规格</span><span>价格（元，0 为无料）</span></div>${p.skus.map((s, i) => html`<div class="sku" data-i="${i}"><button type="button" class="sku-img ${s.image ? 'has' : ''}" data-k="img" aria-label="${s.specName || '这个规格'}的配图" title="${s.image ? '换图' : '配图（选填）'}">${s.image ? pic(s.image) : icon('image')}</button><input data-n="specName" maxlength="60" aria-label="规格名" value="${s.specName}"><input data-n="price" inputmode="decimal" aria-label="价格（元）" value="${s.price}"><button type="button" class="ico" data-k="rm" aria-label="删除规格">${icon('x')}</button></div>`)}`);
      const where = () => put($('#where', d), evs.length ? html`<p class="hint">勾上在哪几场卖，再填带去的数量。数量留空就是不限。</p>${evs.map((e) => html`<div class="spot ${p.events.includes(e.id) ? 'on' : ''}"><label class="check"><input type="checkbox" data-e="${e.id}" ${raw(p.events.includes(e.id) ? 'checked' : '')}><b>${e.name}</b><span>${e.city}</span></label>${p.events.includes(e.id) && html`<div class="stocks">${p.skus.map((s, i) => html`<label>${s.specName || '未命名'}<input data-s="${i}" data-e2="${e.id}" inputmode="numeric" maxlength="6" placeholder="不限" value="${s.stock[e.id] ?? ''}"></label>`)}</div>`}</div>`)}` : html`<p class="hint">还没有展会。先去「展会」里建一场，或只填网购链接。</p>`);
      skus(); where(); pics($('#pi', d), p.images, Infinity, keep);
      // 什么时候上架
      const when = $('[name=when]', d), box = $('.sched', d);
      put(when, opts([['on', '现在上架'], ['at', '定时上架'], ['off', '先不上架']], p.when));
      const sched = () => { box.hidden = p.when !== 'at'; $('[data-k=save]', d).textContent = p.when === 'at' ? '定好了' : '保存'; if (p.when === 'at') put(box, html`<label>几点上架（北京时间）<input type="datetime-local" name="at" value="${p.at}" min="${bjText(Date.now())}"></label><span>${QUICK.map(([n], i) => html`<button type="button" data-k="quick" data-i="${i}">${typeof n === 'function' ? n() : n}</button>`)}</span>`); };
      sched(); when.addEventListener('change', () => { p.when = when.value; if (p.when === 'at' && !p.at) p.at = bjText(QUICK[1][1]()); keep(); sched(); });
      d.addEventListener('input', (e) => {
        const t = e.target, r = t.closest('[data-i]');
        if (r && t.dataset.n) { p.skus[r.dataset.i][t.dataset.n] = t.value; if (t.dataset.n === 'specName') where(); keep(); }
        if (t.dataset.s) { p.skus[t.dataset.s].stock[t.dataset.e2] = t.value; keep(); }
      });
      const web = (on) => { $('#web', d).hidden = !on; };
      for (const k of [...Object.keys(NAMES), 'other']) $(`[name=${k}]`, d)?.addEventListener('input', (e) => { if (e.target.value.trim() && !p.online) { p.online = true; $('[name=online]', d).checked = true; web(true); keep(); } });
      $('[name=online]', d).addEventListener('change', (e) => web(e.target.checked));
      d.addEventListener('change', (e) => { const id = Number(e.target.dataset.e); if (!id) return; p.events = e.target.checked ? [...p.events, id] : p.events.filter((x) => x !== id); keep(); where(); });
      d.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-k]'), k = b?.dataset.k;
        if (k === 'add') { p.skus.push({ specName: '', price: p.skus.at(-1)?.price ?? '', image: '', stock: {} }); skus(); where(); keep(); $('.sku:last-child input', $('#skus', d)).focus(); }
        if (k === 'rm') { if (p.skus.length === 1) return toast('至少留一个规格', true); p.skus.splice(Number(b.closest('[data-i]').dataset.i), 1); skus(); where(); keep(); }
        if (k === 'quick') { p.at = bjText(QUICK[b.dataset.i][1]()); $('[name=at]', d).value = p.at; keep(); }
        if (k === 'img') { const s = p.skus[b.closest('[data-i]').dataset.i], u = await skuImage(s, p.images); if (u !== null) { s.image = u; skus(); keep(); } }
        if (k === 'again') { again = true; $('[data-k=save]', d).click(); }
        if (k === 'tpl') busy(b, () => keepTpl(p));
        if (k === 'del' && await ask({ title: `删除「${src.name}」？`, body: '已下的订单不受影响', ok: '删除', danger: true })) try { await api('DELETE', '/api/admin/products/' + src.id); d.close(); toast('已删除'); await loadProducts(); drawProducts(); } catch (x) { fail(x); }
      });
    },
    async save(p, d) {
      const more = again; again = false;
      if (!p.name.trim()) return stop(d, 'name', '还没填名称');
      const skus = [];
      for (const [i, s] of p.skus.entries()) {
        const at = (n) => `#skus [data-i="${i}"] [data-n=${n}]`, c = cents(s.price), stock = {};
        if (!s.specName.trim()) return stop(d, at('specName'), '还没填规格名');
        if (Number.isNaN(c)) return stop(d, at('price'), '价格填数字，最多两位小数');
        for (const e of p.events) {
          const v = String(s.stock[e] ?? '').trim();
          if (v && !/^\d{1,6}$/.test(v)) return stop(d, `[data-s="${i}"][data-e2="${e}"]`, '库存填整数，留空为不限');
          if (!s.id || !src.at[e] || v !== String(s.was?.[e] ?? '')) stock[e] = v === '' ? null : Number(v); // 没动过库存就不传，避免覆盖刚卖掉的数量
        }
        skus.push({ ...(s.id ? { id: s.id } : {}), specName: s.specName, price: c, image: s.image || '', stock });
      }
      if (!/^\d{0,2}$/.test(String(p.limit).trim())) return stop(d, 'limit', '限购填 1 到 99，留空为不限');
      const onAt = p.when === 'at' ? bjTime(p.at) : 0;
      if (Number.isNaN(onAt)) return stop(d, 'at', '选一下几点上架');
      if (onAt && onAt <= Date.now()) return stop(d, 'at', '这个时间已经过了，选晚一点的');
      if (p.when !== 'off' && skus.some((s) => s.price === 0) && !src?.skus.some((s) => s.price === 0) && !(await ask({ title: '价格是 0', body: '会显示为“无料”', ok: '就是无料', cancel: '去改价' }))) return false;
      const kept = src ? Object.keys(src.at).map(Number).filter((e) => !evs.some((x) => x.id === e)) : []; // 已结束的展会不在表单里，原样保留
      const body = { name: p.name, category: p.category, description: p.description, images: p.images, online: p.online, limit: Number(p.limit) || 0, status: p.when === 'on' ? 'on' : 'off', onAt, sort: src?.sort ?? Math.max(0, ...goods.list.map((x) => x.sort)) + 1, skus, events: [...p.events, ...kept], links: { taobao: p.taobao, pdd: p.pdd, booth: p.booth, amazon: p.amazon, other: p.other, otherName: p.otherName } };
      const { product } = await (src ? save409('/api/admin/products/' + src.id, { ...body, seen: p.seen }) : api('POST', '/api/admin/products', body));
      toast(product.onAt ? `已保存，${say(product.onAt)} 自动上架` : '已保存'); await loadProducts(); drawProducts();
      if (more) setTimeout(() => { location.hash = '#/products/copy-' + product.id; }, 60);
    },
    closed: () => { if (route().a === 'products' && route().b) location.replace('#/products'); },
  });
}
/** 给规格选图：先列出这个商品已有的图，也能去图库挑。返回网址，'' 是不配图，取消返回 null */
function skuImage(s, images) {
  return new Promise((ok) => {
    let out = null; const all = [...new Set([...images, s.image].filter(Boolean))], d = popup('doc sku-pop', html`<h2>「${s.specName || '这个规格'}」配哪张图</h2><p class="mute">顾客选到这个规格时，上面的大图会换成它。</p>${all.length ? html`<div class="lib">${all.map((u, i) => html`<button data-u="${u}" aria-label="第 ${i + 1} 张" aria-pressed="${String(u === s.image)}">${pic(u)}</button>`)}</div>` : html`<p class="hint">这个商品还没有图，从图库里选一张。</p>`}<div class="why"><button class="btn soft sm" data-g="lib">${icon('folder')}从图库选</button>${s.image && html`<button class="btn soft sm" data-g="none">不配图</button>`}</div>`);
    d.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-u]')?.dataset.u, g = e.target.closest('[data-g]')?.dataset.g;
      if (u) { out = u; d.close(); } else if (g === 'none') { out = ''; d.close(); } else if (g === 'lib') { const [x] = await pickImages(1); if (x) { out = x; d.close(); } }
    });
    d.addEventListener('close', () => ok(out));
  });
}
/** 存成模板：不带图、不带链接，下次新增时一点就填好 */
async function keepTpl(p) {
  const skus = p.skus.map((s) => ({ specName: s.specName.trim(), price: cents(s.price) }));
  if (skus.some((s) => !s.specName || Number.isNaN(s.price))) return toast('先把规格和价格填好', true);
  const title = [...(p.name.replace(/ 副本$/, '').trim() || p.category || '模板')].slice(0, 20).join('');
  try { await loadTpl(); tpl = (await api('PUT', '/api/admin/templates', { templates: [...tpl.filter((x) => x.title !== title), { title, category: p.category, description: p.description, limit: Number(p.limit) || 0, online: p.online, skus }] })).templates; toast(`已存成模板「${title}」`); } catch (e) { fail(e); }
}
async function pickTpl() {
  try { await loadTpl(); } catch (e) { return fail(e); }
  const d = popup('doc tpls', html`<div></div>`), draw = () => put($('.pop-in > div', d), html`<h2>从模板新增</h2><p class="mute">先把分类、规格、价格填好，你再改。</p><h3>常见的</h3><div class="why">${BASIC.map((x, i) => html`<button class="btn soft" data-i="${i}">${x.title}</button>`)}</div><h3>自己存的</h3>${tpl.length ? html`<ul>${tpl.map((x, i) => html`<li><button data-i="${BASIC.length + i}"><b>${x.title}</b><small>${x.skus.map((s) => `${s.specName} ${cost(s.price)}`).join('　')}</small></button><button class="ico" data-rm="${x.id}" aria-label="删除模板 ${x.title}">${icon('trash')}</button></li>`)}</ul>` : html`<p class="mute">还没有。编辑商品时，拉到最下面点“存成模板”。</p>`}`);
  draw();
  d.addEventListener('click', async (e) => {
    const i = e.target.closest('[data-i]')?.dataset.i, rm = e.target.closest('[data-rm]')?.dataset.rm;
    if (i) { d.close(); location.hash = '#/products/tpl-' + i; }
    if (rm) try { tpl = (await api('PUT', '/api/admin/templates', { templates: tpl.filter((x) => x.id !== rm) })).templates; draw(); } catch (x) { fail(x); }
  });
}
export async function makeDrafts(items) {
  for (let i = 0; i < items.length; i += 50) await api('POST', '/api/admin/products/drafts', { items: items.slice(i, i + 50) });
  toast(`已建 ${items.length} 个，填好价格再上架`);
  if (route().a === 'products') pageProducts(); else location.hash = '#/products';
}
export const productActs = {
  'p-tpl': (b) => busy(b, pickTpl),
  async 'p-toggle'(b) {
    const p = goods.list.find((x) => x.id === Number(b.dataset.id)), on = b.checked;
    if (on && p.onAt && !(await ask({ title: '现在就上架？', body: `原来定的是 ${say(p.onAt)}，现在上架后定时就取消了`, ok: '现在上架', cancel: '再等等' }))) { b.checked = false; return; }
    if (on && p.skus.some((s) => s.price === 0) && !(await ask({ title: '价格是 0', body: '会显示为“无料”', ok: '上架', cancel: '先改价' }))) { b.checked = false; return; }
    try { await api('PATCH', `/api/admin/products/${p.id}/status`, { status: on ? 'on' : 'off' }); p.status = on ? 'on' : 'off'; p.onAt = 0; drawProducts(); } catch (e) { b.checked = !on; fail(e); }
  },
  async 'p-bulk'() { const files = await chooseFiles(true); if (!files.length) return; const up = await uploadAll(files); if (up.length) await makeDrafts(up.map((x) => ({ name: x.name, image: x.url }))).catch(fail); },
};
