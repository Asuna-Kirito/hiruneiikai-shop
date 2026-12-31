/* 优惠：给商品打折（图角上有红斜条）；一起买优惠（满几件、满多少钱、几样搭配）。只管现场取货的价 */
import { $, cost, html, icon, patch, put, raw, yuan } from '/js/lib/dom.js';
import { ask, pic, toast } from '/js/lib/ui.js';
import { alive, salePrice } from '/js/lib/deals.js';
import { dealText } from '/js/lib/goods.js';
import { api, cents, ctx, fail, field, input, loadEvents, opts, panel, route, stop, sw, view } from '/admin/js/core.js';
import { goods, loadProducts } from '/admin/js/products.js';

let now = null;
const nameOf = (id) => goods.list.find((p) => p.id === id)?.name || '已删除的商品', text = (t) => new Date(t + 288e5).toISOString().slice(0, 16), time = (s) => (s ? Date.parse(s + ':00+08:00') : 0), till = (x) => (x.until ? `${text(x.until).slice(5).replace('T', ' ')} 截止` : '一直有效');
const money = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');
export async function pageDeals() {
  try { [now] = await Promise.all([api('GET', '/api/admin/deals').then((r) => r.deals), loadProducts(), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a === 'deals') draw();
}
function draw() {
  const sale = Object.entries(now.sale).filter(([id]) => goods.list.some((p) => p.id === Number(id)));
  if (!$('#dl')) put(view, html`<div class="head"><a class="ico" href="#/products" aria-label="返回商品">${icon('left')}</a><h1>优惠</h1></div><p class="hint">现场取货和现场开单按优惠价算，已经下好的订单不变。淘宝、拼多多里的价格要去店铺改。</p><div id="dl"></div>`);
  patch($('#dl'), html`<h2 class="sec">单件打折<small>图角上出现红斜条，原价划掉</small></h2><button class="btn sm" data-act="dl-sale">${icon('plus')}给商品打折</button>
    <div class="deal-l">${sale.map(([id, x]) => { const p = goods.list.find((y) => y.id === Number(id)), low = Math.min(...p.skus.map((k) => k.price)); return html`<section class="box" data-id="${id}">${pic(p.images[0])}<div><b>${p.name}</b><p>${x.off}% OFF　${cost(low)} → ${cost(salePrice(low, x.off))}　${alive(x) ? till(x) : '已经到期'}</p></div><button class="btn soft sm" data-act="dl-sale" data-id="${id}">改</button><button class="ico" data-act="dl-unsale" data-id="${id}" aria-label="取消打折">${icon('trash')}</button></section>`; })}</div>
    <h2 class="sec">一起买优惠<small>几条都够格时，自动用最划算的一条，不叠加</small></h2><button class="btn sm" data-act="dl-new">${icon('plus')}新增优惠</button>
    <div class="deal-l">${now.list.map((d) => html`<section class="box" data-id="${d.id}"><div><b>${[d.name, dealText(d)].filter(Boolean).join('　')}</b><p>${d.pids.length ? d.pids.slice(0, 6).map(nameOf).join(d.kind === 'set' ? ' + ' : '、') + (d.pids.length > 6 ? ` 等 ${d.pids.length} 件` : '') : '全部商品'}　${d.event ? ctx.events.find((e) => e.id === d.event)?.name || '已删除的展会' : '所有展会'}　${!d.on ? '没开' : alive(d) ? till(d) : '已经到期'}</p></div><button class="btn soft sm" data-act="dl-edit" data-id="${d.id}">改</button><button class="ico" data-act="dl-del" data-id="${d.id}" aria-label="删除这条优惠">${icon('trash')}</button></section>`)}</div>`);
}
/** 勾商品的列表，能搜。p.pids 就地改 */
const picker = html`<input type="search" data-find placeholder="搜索商品" aria-label="搜索商品"><div class="picks"></div>`;
function picks(d, p) {
  let q = ''; const show = () => put($('.picks', d), goods.list.filter((x) => x.status === 'on' || p.pids.includes(x.id)).filter((x) => !q || (x.name + x.category).toLowerCase().includes(q)).map((x) => html`<label><input type="checkbox" data-pid="${x.id}" ${raw(p.pids.includes(x.id) ? 'checked' : '')}>${pic(x.images[0])}<b>${x.name}</b><span class="num">${cost(Math.min(...x.skus.map((k) => k.price)))}</span></label>`));
  show(); d.addEventListener('input', (e) => { if (e.target.matches('[data-find]')) { q = e.target.value.trim().toLowerCase(); show(); } });
  d.addEventListener('change', (e) => { const id = Number(e.target.dataset.pid); if (id) p.pids = e.target.checked ? [...p.pids, id] : p.pids.filter((x) => x !== id); });
}
const untilField = (v) => field('到几点为止（选填，北京时间）', html`<input type="datetime-local" name="until" value="${v}" min="${text(Date.now())}">`, '到点自动恢复原价。留空是一直有效');
const whole = (d, name, v, lo, hi, said) => { const n = Number(String(v).trim()); if (!/^\d+$/.test(String(v).trim()) || n < lo || n > hi) return stop(d, name, said); return n; };
function sale(id) {
  const x = id && now.sale[id];
  panel({ title: x ? `「${nameOf(id)}」打折` : '给商品打折', saveText: '开始打折', data: { pids: id ? [id] : [], off: String(x?.off || 10), text: x?.text || '', until: x?.until && alive(x) ? text(x.until) : '' },
    body: (p) => html`${field('便宜百分之几', input('off', p.off, 'inputmode="numeric" maxlength="2"'), '填 10 就是 10% OFF（九折）')}<div class="why">${[5, 10, 15, 20, 30, 50].map((n) => html`<button type="button" class="btn soft sm" data-off="${n}">${n}% OFF</button>`)}</div>${field('斜条上面的小字', input('text', p.text, 'maxlength="12" placeholder="ON SALE"'))}${untilField(p.until)}${!id && html`<div class="f">哪些商品${picker}</div>`}`,
    setup(d, p) { if (!id) picks(d, p); d.addEventListener('click', (e) => { const n = e.target.closest('[data-off]')?.dataset.off; if (n) { p.off = n; $('[name=off]', d).value = n; } }); },
    async save(p, d) { const off = whole(d, 'off', p.off, 1, 95, '填 1 到 95'); if (off === false) return false; if (!p.pids.length) { toast('勾一下哪些商品打折', true); return false; } now = (await api('PUT', '/api/admin/deals/sale', { ids: p.pids, off, text: p.text, until: time(p.until) })).deals; toast(`${p.pids.length} 件开始打折了`); draw(); } });
}
function edit(id) {
  const x = now.list.find((d) => d.id === id), KIND = [['count', '满几件', '例如 满 3 件 9 折，每 3 件减 5 元'], ['amount', '满多少钱', '例如 满 100 减 10'], ['set', '几样搭配', '选两样以上，每样都买了才算一套']];
  panel({ title: x ? '改优惠' : '新增优惠', data: { kind: x?.kind || 'count', by: x?.by || 'off', need: x ? (x.kind === 'amount' ? money(x.need) : String(x.need || '')) : '3', value: x ? (x.by === 'off' ? String(x.value) : money(x.value)) : '10', name: x?.name || '', event: String(x?.event || ''), until: x?.until && alive(x) ? text(x.until) : '', on: x ? x.on : true, pids: [...(x?.pids || [])] },
    body: (p) => html`<div class="roles">${KIND.map(([k, n, tip]) => html`<label><input type="radio" name="kind" value="${k}" ${raw(k === p.kind ? 'checked' : '')}><span><b>${n}</b>${tip}</span></label>`)}</div><div class="two"><div data-need>${field('满多少', input('need', p.need, 'inputmode="decimal" maxlength="8"'))}</div>${field('怎么便宜', html`<select name="by">${opts([['off', '打折，填便宜百分之几'], ['minus', '减钱，填减多少元']], p.by)}</select>`)}</div>${field('便宜多少', input('value', p.value, 'inputmode="decimal" maxlength="8"'))}<p class="hint" data-say></p>
      ${field('活动名（选填）', input('name', p.name, 'maxlength="20" placeholder="例如 新年福袋"'))}${field('哪一场', html`<select name="event">${opts([['', '所有展会'], ...ctx.events.filter((e) => !e.ended || e.id === x?.event).map((e) => [e.id, e.name])], p.event)}</select>`)}${untilField(p.until)}<div class="f"><span data-which>哪些商品算（不勾就是全部）</span>${picker}</div>`,
    foot: html`${sw('on', x ? x.on : true, '开着')}`,
    setup(d, p) {
      picks(d, p); const say = () => { const v = read(p); $('[data-need]', d).hidden = p.kind === 'set'; $('[data-need] input', d).closest('label').firstChild.textContent = p.kind === 'amount' ? '满多少元' : '满几件'; $('[data-which]', d).textContent = p.kind === 'set' ? '哪几样搭配（选 2 到 6 样）' : '哪些商品算（不勾就是全部）'; $('[data-say]', d).textContent = v ? '顾客看到：' + dealText(v) : ''; };
      say(); d.addEventListener('input', () => setTimeout(say)); d.addEventListener('change', () => setTimeout(say));
    },
    async save(p, d) {
      const v = read(p); if (!v) return stop(d, p.kind !== 'set' && !(num(p.need, p.kind === 'amount') > 0) ? 'need' : 'value', '数字不对'); if (p.kind === 'set' && (p.pids.length < 2 || p.pids.length > 6)) { toast('搭配选 2 到 6 样商品', true); return false; }
      now = (await api('POST', '/api/admin/deals', { ...v, ...(x && { id: x.id }), name: p.name, event: Number(p.event) || 0, until: time(p.until), on: p.on, pids: p.pids })).deals; toast('已保存，顾客马上看到'); draw();
    } });
}
const num = (v, yuanIn) => (yuanIn ? cents(String(v).trim()) : /^\d+$/.test(String(v).trim()) ? Number(v) : NaN);
/** 表单里的变成一条优惠；没填对返回 null */
function read(p) { const need = p.kind === 'set' ? 0 : num(p.need, p.kind === 'amount'), value = num(p.value, p.by === 'minus'); return (p.kind === 'set' || need > 0) && value > 0 && (p.by === 'minus' || value <= 95) ? { kind: p.kind, by: p.by, need, value } : null; }
export const dealActs = {
  'dl-sale': (b) => sale(Number(b.dataset.id) || 0), 'dl-new': () => edit(''), 'dl-edit': (b) => edit(b.dataset.id),
  async 'dl-unsale'(b) { const id = Number(b.dataset.id), x = now.sale[id]; try { now = (await api('PUT', '/api/admin/deals/sale', { ids: [id], off: 0 })).deals; draw(); toast('恢复原价了', false, { label: '撤销', async run() { try { now = (await api('PUT', '/api/admin/deals/sale', { ids: [id], off: x.off, text: x.text, until: alive(x) ? x.until : 0 })).deals; draw(); } catch (e) { fail(e); } } }); } catch (e) { fail(e); } },
  async 'dl-del'(b) { if (!(await ask({ title: '删除这条优惠？', body: '已经下好的订单不变', ok: '删除', danger: true }))) return; try { now = (await api('DELETE', '/api/admin/deals/' + b.dataset.id)).deals; draw(); toast('已删除'); } catch (e) { fail(e); } },
};
