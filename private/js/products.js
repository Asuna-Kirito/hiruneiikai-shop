/* 商品：列表、上下架、排序、编辑。编辑面板分三步：是什么 → 多少钱 → 在哪儿卖 */
import { $, cost, html, icon, put, raw } from '/js/lib/dom.js';
import { ask, pic, toast } from '/js/lib/ui.js';
import { api, cents, ctx, eventBox, fail, field, input, loadEvents, none, panel, route, save as save409, stop, sw, view } from '/admin/js/core.js';
import { pics } from '/admin/js/pics.js';
import { sortable } from '/admin/js/sortable.js';
import { chooseFiles, uploadAll } from '/admin/js/upload.js';

export const goods = { list: [] };
const f = { q: '', event: '' };
export async function loadProducts() { goods.list = (await api('GET', '/api/admin/products')).products; }
const NAMES = { taobao: '淘宝', pdd: '拼多多', booth: 'BOOTH', amazon: '亚马逊' };

export function drawProducts() {
  if (route().a !== 'products') return;
  if (!$('#rows-box')) {
    put(view, html`<div class="head"><h1>商品</h1><button class="btn soft sm" data-act="p-bulk">批量传图</button><a class="btn sm" href="#/products/new">${icon('plus')}新增</a></div>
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
  const pr = p.skus.map((s) => s.price), at = ctx.events.filter((e) => p.at[e.id] && !e.ended), links = Object.keys(NAMES).filter((k) => p.links[k]).map((k) => NAMES[k]).concat(p.links.other ? p.links.otherName : []);
  return html`<div class="row ${p.status}" data-id="${p.id}">${all ? html`<button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button>` : html`<span></span>`}<a href="#/products/${p.id}">${pic(p.images[0])}</a><a href="#/products/${p.id}"><h3>${p.name}</h3><p><span class="num">${p.status === 'off' && !Math.max(...pr) ? '未定价' : cost(Math.min(...pr))}${Math.max(...pr) > Math.min(...pr) && ' 起'}</span>${p.category && html`<span>${p.category}</span>`}</p>
    <p class="tags">${at.map((e) => { const n = Object.values(p.at[e.id]), left = n.every((x) => x !== null) ? n.reduce((a, b) => a + b, 0) : null; return html`<i class="${left === 0 ? 'zero' : ''}">${e.name}${left !== null && html` <b>${left || '售罄'}</b>`}</i>`; })}${links.map((n) => html`<i class="web">${n}</i>`)}${!at.length && !links.length && html`<i class="zero">没有设置在哪儿卖</i>`}</p></a>${sw('on', p.status === 'on', '', `data-act="p-toggle" data-id="${p.id}"`)}</div>`;
}
export async function pageProducts(b) {
  if (!goods.list.length) put(view, '');
  try { await Promise.all([loadProducts(), loadEvents()]); } catch (e) { fail(e); }
  drawProducts();
  if (b && route().b === b) editProduct(b);
}

export function editProduct(id) {
  const src = goods.list.find((x) => x.id === Number(id)), evs = ctx.events.filter((e) => !e.ended || src?.at[e.id]);
  if (id !== 'new' && !src) { toast('商品不存在', true); return void (location.hash = '#/products'); }
  const data = src ? { name: src.name, category: src.category, description: src.description, limit: src.limit || '', on: src.status === 'on', images: src.images, taobao: src.links.taobao || '', pdd: src.links.pdd || '', booth: src.links.booth || '', amazon: src.links.amazon || '', seen: src.updatedAt, other: src.links.other || '', otherName: src.links.otherName || '', events: evs.filter((e) => src.at[e.id]).map((e) => e.id),
    skus: src.skus.map((s) => { const stock = Object.fromEntries(evs.map((e) => [e.id, src.at[e.id]?.[s.id] ?? ''])); return { id: s.id, specName: s.specName, price: (s.price / 100).toFixed(2).replace(/\.00$/, ''), stock, was: { ...stock } }; }) }
    : { name: '', category: '', description: '', limit: '', on: true, images: [], taobao: '', pdd: '', booth: '', amazon: '', other: '', otherName: '', events: evs.length === 1 ? [evs[0].id] : [], skus: [{ specName: '默认', price: '', stock: {} }] };
  panel({
    title: src ? '编辑商品' : '新增商品', data, draft: 'p2:' + id,
    body: (p) => html`<section class="part"><h3>是什么</h3><div class="f">图片<div id="pi"></div><small>第一张当封面，按住可以拖动换顺序</small></div>
        <div class="two">${field('名称', input('name', p.name, 'maxlength="80"'))}${field('分类', input('category', p.category, 'maxlength="12" list="cats" placeholder="例如 纸制品"'))}</div><datalist id="cats">${[...new Set(goods.list.map((x) => x.category).filter(Boolean))].map((c) => html`<option value="${c}">`)}</datalist>
        ${field('介绍', html`<textarea name="description" maxlength="3000">${p.description}</textarea>`)}</section>
      <section class="part"><h3>规格和价格</h3><div id="skus"></div><button type="button" class="btn soft sm" data-k="add">${icon('plus')}加一个规格</button></section>
      <section class="part"><h3>现场取货</h3><div id="where"></div>${field('每单限购', input('limit', p.limit, 'inputmode="numeric" maxlength="2" placeholder="不限"'))}</section>
      <section class="part"><h3>网购链接</h3><p class="hint">在 App 里点分享、复制链接，整段粘贴进来就行。没有的留空。</p>${Object.entries(NAMES).map(([k, n]) => field(n, input(k, p[k], 'inputmode="url" autocomplete="off"')))}${src?.links.other && html`<div class="two other">${field('其他，叫什么', input('otherName', p.otherName, 'maxlength="12" placeholder="例如 微店"'))}${field('链接', input('other', p.other, 'inputmode="url" autocomplete="off"'))}</div>`}</section>`,
    foot: html`${src && html`<button class="ico" data-k="del" aria-label="删除商品">${icon('trash')}</button>`}${sw('on', data.on, '上架')}`,
    setup(d, p, keep) {
      const skus = () => put($('#skus', d), html`<div class="sku sku-h"><span>规格</span><span>价格（元，0 为无料）</span></div>${p.skus.map((s, i) => html`<div class="sku" data-i="${i}"><input data-n="specName" maxlength="60" aria-label="规格名" value="${s.specName}"><input data-n="price" inputmode="decimal" aria-label="价格（元）" value="${s.price}"><button type="button" class="ico" data-k="rm" aria-label="删除规格">${icon('x')}</button></div>`)}`);
      const where = () => put($('#where', d), evs.length ? html`<p class="hint">勾上在哪几场卖，再填带去的数量。数量留空就是不限。</p>${evs.map((e) => html`<div class="spot ${p.events.includes(e.id) ? 'on' : ''}"><label class="check"><input type="checkbox" data-e="${e.id}" ${raw(p.events.includes(e.id) ? 'checked' : '')}><b>${e.name}</b><span>${e.city}</span></label>${p.events.includes(e.id) && html`<div class="stocks">${p.skus.map((s, i) => html`<label>${s.specName || '未命名'}<input data-s="${i}" data-e2="${e.id}" inputmode="numeric" maxlength="6" placeholder="不限" value="${s.stock[e.id] ?? ''}"></label>`)}</div>`}</div>`)}` : html`<p class="hint">还没有展会。先去「展会」里建一场，或只填网购链接。</p>`);
      skus(); where(); pics($('#pi', d), p.images, 9, keep);
      d.addEventListener('input', (e) => {
        const t = e.target, r = t.closest('[data-i]');
        if (r && t.dataset.n) { p.skus[r.dataset.i][t.dataset.n] = t.value; if (t.dataset.n === 'specName') where(); keep(); }
        if (t.dataset.s) { p.skus[t.dataset.s].stock[t.dataset.e2] = t.value; keep(); }
      });
      d.addEventListener('change', (e) => { const id = Number(e.target.dataset.e); if (!id) return; p.events = e.target.checked ? [...p.events, id] : p.events.filter((x) => x !== id); keep(); where(); });
      d.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-k]'), k = b?.dataset.k;
        if (k === 'add') { p.skus.push({ specName: '', price: p.skus.at(-1)?.price ?? '', stock: {} }); skus(); where(); keep(); $('.sku:last-child input', $('#skus', d)).focus(); }
        if (k === 'rm') { if (p.skus.length === 1) return toast('至少留一个规格', true); p.skus.splice(Number(b.closest('[data-i]').dataset.i), 1); skus(); where(); keep(); }
        if (k === 'del' && await ask({ title: `删除「${src.name}」？`, body: '已下的订单不受影响', ok: '删除', danger: true })) try { await api('DELETE', '/api/admin/products/' + src.id); d.close(); toast('已删除'); await loadProducts(); drawProducts(); } catch (x) { fail(x); }
      });
    },
    async save(p, d) {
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
        skus.push({ ...(s.id ? { id: s.id } : {}), specName: s.specName, price: c, stock });
      }
      if (!/^\d{0,2}$/.test(String(p.limit).trim())) return stop(d, 'limit', '限购填 1 到 99，留空为不限');
      if (p.on && skus.some((s) => s.price === 0) && !src?.skus.some((s) => s.price === 0) && !(await ask({ title: '价格是 0', body: '会显示为“无料”', ok: '就是无料', cancel: '去改价' }))) return false;
      const kept = src ? Object.keys(src.at).map(Number).filter((e) => !evs.some((x) => x.id === e)) : []; // 已结束的展会不在表单里，原样保留
      const body = { name: p.name, category: p.category, description: p.description, images: p.images, limit: Number(p.limit) || 0, status: p.on ? 'on' : 'off', sort: src?.sort ?? Math.max(0, ...goods.list.map((x) => x.sort)) + 1, skus, events: [...p.events, ...kept], links: { taobao: p.taobao, pdd: p.pdd, booth: p.booth, amazon: p.amazon, other: p.other, otherName: p.otherName } };
      await (src ? save409('/api/admin/products/' + src.id, { ...body, seen: p.seen }) : api('POST', '/api/admin/products', body));
      toast('已保存'); await loadProducts(); drawProducts();
    },
    closed: () => { if (route().a === 'products' && route().b) location.replace('#/products'); },
  });
}
export async function makeDrafts(items) {
  for (let i = 0; i < items.length; i += 50) await api('POST', '/api/admin/products/drafts', { items: items.slice(i, i + 50) });
  toast(`已建 ${items.length} 个，填好价格再上架`);
  if (route().a === 'products') pageProducts(); else location.hash = '#/products';
}
export const productActs = {
  async 'p-toggle'(b) {
    const p = goods.list.find((x) => x.id === Number(b.dataset.id)), on = b.checked;
    if (on && p.skus.some((s) => s.price === 0) && !(await ask({ title: '价格是 0', body: '会显示为“无料”', ok: '上架', cancel: '先改价' }))) { b.checked = false; return; }
    try { await api('PATCH', `/api/admin/products/${p.id}/status`, { status: on ? 'on' : 'off' }); p.status = on ? 'on' : 'off'; b.closest('.row').className = 'row ' + p.status; } catch (e) { b.checked = !on; fail(e); }
  },
  async 'p-bulk'() { const files = await chooseFiles(true); if (!files.length) return; const up = await uploadAll(files); if (up.length) await makeDrafts(up.map((x) => ({ name: x.name, image: x.url }))).catch(fail); },
};
