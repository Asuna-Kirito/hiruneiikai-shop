/* 展示顺序：每一场和网购各排各的，看到的就是顾客看到的；NEW、HOT、只剩几件怎么标也在这里 */
import { $, cost, html, icon, patch, put, raw } from '/js/lib/dom.js';
import { ask, busy, pic, toast } from '/js/lib/ui.js';
import { arrange } from '/js/lib/goods.js';
import { api, ctx, fail, field, input, loadEvents, none, opts, panel, route, stop, sw, view } from '/admin/js/core.js';
import { goods, loadProducts } from '/admin/js/products.js';
import { sortable } from '/admin/js/sortable.js';

let now = null, place = '';
const spots = () => [...ctx.events.filter((e) => !e.ended).map((e) => [String(e.id), e.name]), ['web', '网购']];
const here = () => goods.list.filter((p) => p.status === 'on' && (place === 'web' ? p.online : p.at[place])).map((p) => ({ ...p, ...now.tags[p.id] }));
export async function pageShelf(b) {
  try { [now] = await Promise.all([api('GET', '/api/admin/shelf'), loadProducts(), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a !== 'shelf') return;
  place = spots().some(([k]) => k === b) ? b : spots()[0][0];
  put(view, html`<div class="head"><a class="ico" href="#/products" aria-label="返回商品">${icon('left')}</a><h1>展示顺序</h1></div>
    <div class="seg tabs-in">${spots().map(([k, n]) => html`<a href="#/shelf/${k}" ${raw(k === place ? 'aria-current="page"' : '')}>${n}</a>`)}</div><div id="line"></div><div id="tagset"></div>`);
  draw(); form();
}
const wired = new WeakSet(); let late = false;
addEventListener('panel-closed', () => { if (late && route().a === 'shelf') draw(); }); // 拖着的时候来的新数据，放手再画
function draw() {
  late = $('#shrows')?.dataset.held !== undefined; if (late) return;
  const mine = !!now.shelf.lines[place], l = arrange(here(), now.shelf, place), { hotFirst, newFirst, hotOn } = now.shelf, up = [hotOn && hotFirst && '热卖', newFirst && '新品'].filter(Boolean).join('、');
  patch($('#line'), html`<p class="hint shelf-say">${mine ? html`这里是你自己排的，不会自动变。新上架的会先放在最前面。<button class="btn soft sm" data-act="sh-auto">恢复自动</button>` : html`${up ? `自动：${up}在前，其余` : ''}按「商品」里的顺序。按住左边的点拖一下，这里就改成你自己排，别的场不受影响。`}</p>
    <p class="hint">点「主推」：排到最前，商品卡带流光特效，还会印在这场的摊位海报上。几件都行，拖动能排它们的先后；海报上放前三件。能和右边的限定、HOT 这些标签一起用。</p>${l.length ? html`<div class="rows" id="shrows">${l.map((p) => html`<div class="row sh" data-id="${p.id}"><button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button>${pic(p.images[0])}<div><h3>${p.name}</h3><p class="tags">${p.label ? html`<i class="t-new">${p.label.text}</i>` : ''}${p.hot && html`<i class="t-hot">HOT</i>`}${p.fresh && html`<i class="t-new">NEW</i>`}<span class="num">${cost(Math.min(...p.skus.map((s) => s.price)))}</span>${p.orders > 0 && html`<span>${p.orders} 单</span>`}</p></div><button class="btn sm ${star(p.id) ? 'gold' : 'soft'}" data-act="sh-star" data-id="${p.id}" aria-pressed="${String(star(p.id))}">${star(p.id) ? '主推中' : '主推'}</button><select data-mark="${p.id}" aria-label="${p.name} 标什么">${opts([['', '自动'], ['new', '标 NEW'], ['hot', '标 HOT'], ['none', '不标'], ...now.shelf.labels.map((l) => [l.id, '标 ' + l.text])], now.shelf.marks[p.id] || '')}</select></div>`)}</div>` : none('这里还没有在卖的商品', html`<a class="btn" href="#/${place === 'web' ? 'products' : 'events'}">去加</a>`)}`);
  const rows = $('#shrows'); if (!rows) return; const fresh = !wired.has(rows); wired.add(rows);
  sortable(rows, (items, it) => {
    const ids = items.map((x) => Number(x.dataset.id)), id = Number(it.dataset.id), i = ids.indexOf(id), stuck = star(id) ? ids.slice(0, i).some((x) => !star(x)) : ids.slice(i + 1).some(star);
    put1('order', { place, ids }, stuck ? (star(id) ? '主推的固定在最前面，想放下面先取消主推' : '主推的固定在最前面，这件排在它们后面') : now.shelf.lines[place] ? '' : '这里改成你自己排的了');
  });
  if (fresh) rows.addEventListener('change', (e) => { const id = Number(e.target.dataset.mark); if (id) put1('mark', { id, mark: e.target.value }); });
}
const star = (id) => !!now.shelf.stars?.[place]?.includes(id);
async function put1(what, body, said = '') { try { now = await api('PUT', '/api/admin/shelf/' + what, body); if (said) toast(said); } catch (e) { fail(e); } if (route().a === 'shelf') draw(); }
function form() {
  const s = now.shelf, n = (k, label, tip) => field(label, input(k, s[k], 'inputmode="numeric" maxlength="4"'), tip), all = Object.values(now.tags).filter((x) => x.fresh).length, on = goods.list.filter((p) => p.status === 'on').length;
  put($('#tagset'), html`<section class="box"><h2>自己的标签</h2><p class="hint">点一个能改字、换颜色。建好以后，在上面每件商品右边选它。</p><div class="labs">${s.labels.map((l) => html`<button data-act="sh-label" data-id="${l.id}" data-c="${l.color}">${l.text}</button>`)}</div><button class="btn soft sm" data-act="sh-label">${icon('plus')}新标签</button></section><form><section class="box"><h2>NEW</h2>${n('newDays', '上架几天内标 NEW', '从第一次上架那天算，0 为不标')}${sw('newFirst', s.newFirst, '新品自动排前面')}${on > 3 && all > on / 2 && html`<p class="hint">现在大半商品都是 NEW，等于没标。把天数改小，或在上面把老商品改成「不标」。</p>`}</section>
    <section class="box"><h2>HOT</h2>${sw('hotOn', s.hotOn, '卖得好的自动标 HOT')}<div class="two">${n('hotDays', '看最近几天的订单', '所有展会合起来算，取消的、无料的不算')}${n('hotMin', '至少几笔订单', '一个人一次买很多件，只算一笔')}</div><div class="two">${n('hotMax', '最多标几件', '标太多就不显眼了')}</div>${sw('hotFirst', s.hotFirst, '热卖自动排前面')}</section>
    <section class="box"><h2>只剩几件</h2>${n('low', '剩几件时告诉顾客', '显示网上还能订几件。没填数量的（不限）不会显示，0 为不显示')}</section><button class="btn save">保存</button></form>`);
  const f = $('#tagset form'); f.onsubmit = (e) => { e.preventDefault(); busy($('.save', f), async () => {
    const body = { newFirst: f.newFirst.checked, hotOn: f.hotOn.checked, hotFirst: f.hotFirst.checked };
    for (const k of ['newDays', 'hotDays', 'hotMin', 'hotMax', 'low']) { const v = f[k].value.trim(); if (!/^\d+$/.test(v)) { f[k].focus(); return toast('这里填整数', true); } body[k] = Number(v); }
    try { now = await api('PUT', '/api/admin/shelf', body); toast('已保存'); draw(); form(); } catch (x) { fail(x); }
  }); };
}
function label(id) {
  const l = now.shelf.labels.find((x) => x.id === id);
  panel({ title: l ? '改标签' : '新标签', data: { text: l?.text || '', color: l?.color || 'pink' }, body: (p) => html`${field('标签上的字', input('text', p.text, 'maxlength="8" placeholder="例如 场贩限定"'))}<div class="why">${['场贩限定', '限定', '特典', '再版', '预售', 'LIMITED'].map((x) => html`<button type="button" class="btn soft sm" data-t="${x}">${x}</button>`)}</div>${field('颜色', html`<select name="color">${opts([['pink', '粉'], ['gold', '金'], ['blue', '蓝'], ['violet', '紫'], ['ink', '深蓝']], p.color)}</select>`)}`, foot: l && html`<button class="ico" data-k="del" aria-label="删除标签">${icon('trash')}</button>`,
    setup(d, p) { d.addEventListener('click', async (e) => { const t = e.target.closest('[data-t]')?.dataset.t; if (t) { p.text = t; $('[name=text]', d).value = t; } if (e.target.closest('[data-k=del]') && await ask({ title: `删除「${l.text}」？`, body: '标着它的商品回到自动', ok: '删除', danger: true })) try { now = await api('DELETE', '/api/admin/shelf/labels/' + l.id); d.close(); draw(); form(); toast('已删除'); } catch (x) { fail(x); } }); },
    async save(p, d) { if (!p.text.trim()) return stop(d, 'text', '写几个字'); now = await api('POST', '/api/admin/shelf/labels', { ...(l && { id: l.id }), text: p.text, color: p.color }); draw(); form(); toast('已保存'); } });
}
export const shelfActs = {
  'sh-star': (b) => busy(b, () => put1('star', { place, id: Number(b.dataset.id), on: !star(Number(b.dataset.id)) }, star(Number(b.dataset.id)) ? '不主推了' : '主推了，顾客马上看到')),
  'sh-label': (b) => label(b.dataset.id),
  'sh-auto': (b) => busy(b, () => put1('order', { place, ids: null }, '恢复自动了')) };
