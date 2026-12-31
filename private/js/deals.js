/* 优惠：给商品打折（图角上有红斜条）；自动优惠（整单、满几件、满多少钱、几样搭配）；优惠码（要输入或扫码才有）。只管现场取货的价 */
import { $, cost, html, icon, patch, put, raw, yuan } from '/js/lib/dom.js';
import { ask, copy, pic, toast } from '/js/lib/ui.js';
import { artQr } from '/js/lib/qr.js';
import { alive, salePrice } from '/js/lib/deals.js';
import { dealText } from '/js/lib/goods.js';
import { api, cents, ctx, fail, field, input, loadEvents, opts, panel, popup, route, stop, sw, view } from '/admin/js/core.js';
import { goods, loadProducts } from '/admin/js/products.js';

let now = null;
const nameOf = (id) => goods.list.find((p) => p.id === id)?.name || '已删除的商品', text = (t) => new Date(t + 288e5).toISOString().slice(0, 16), time = (s) => (s ? Date.parse(s + ':00+08:00') : 0), till = (x) => (x.until ? `${text(x.until).slice(5).replace('T', ' ')} 截止` : '一直有效');
const money = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');
export async function pageDeals() {
  try { [now] = await Promise.all([api('GET', '/api/admin/deals').then((r) => r.deals), loadProducts(), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a === 'deals') draw();
}
const about = (d) => `${d.pids.length ? d.pids.slice(0, 6).map(nameOf).join(d.kind === 'set' ? ' + ' : '、') + (d.pids.length > 6 ? ` 等 ${d.pids.length} 件` : '') : '全部商品'}　${d.event ? ctx.events.find((e) => e.id === d.event)?.name || '已删除的展会' : '所有展会'}　${!d.on ? '没开' : alive(d) ? till(d) : '已经到期'}`;
function draw() {
  const sale = Object.entries(now.sale).filter(([id]) => goods.list.some((p) => p.id === Number(id)));
  if (!$('#dl')) put(view, html`<div class="head"><a class="ico" href="#/products" aria-label="返回商品">${icon('left')}</a><h1>优惠</h1></div><p class="hint">现场取货和现场开单按优惠价算，已经下好的订单不变。淘宝、拼多多里的价格要去店铺改。</p><div id="dl"></div>`);
  patch($('#dl'), html`<h2 class="sec">单件打折<small>图角上出现红斜条，原价划掉</small></h2><button class="btn sm" data-act="dl-sale">${icon('plus')}给商品打折</button>
    <div class="deal-l">${sale.map(([id, x]) => { const p = goods.list.find((y) => y.id === Number(id)), low = Math.min(...p.skus.map((k) => k.price)); return html`<section class="box" data-id="${id}">${pic(p.images[0])}<div><b>${p.name}</b><p>${x.off}% OFF　${cost(low)} → ${cost(salePrice(low, x.off))}　${alive(x) ? till(x) : '已经到期'}</p></div><button class="btn soft sm" data-act="dl-sale" data-id="${id}">改</button><button class="ico" data-act="dl-unsale" data-id="${id}" aria-label="取消打折">${icon('trash')}</button></section>`; })}</div>
    <h2 class="sec">自动优惠<small>不用扫码、不用填，够格就减。几条都够格时用最划算的一条</small></h2><div class="acts"><button class="btn sm" data-act="dl-event">${icon('plus')}场次默认优惠</button><button class="btn soft sm" data-act="dl-new">${icon('plus')}满减、搭配</button></div>
    <div class="deal-l">${now.list.map((d) => html`<section class="box" data-id="${d.id}"><div><b>${[d.name, dealText(d)].filter(Boolean).join('　')}</b><p>${about(d)}</p><p>${d.stack ? '能和优惠码一起用' : '不和优惠码一起用，哪个便宜用哪个'}</p></div><button class="btn soft sm" data-act="dl-edit" data-id="${d.id}">改</button><button class="ico" data-act="dl-del" data-id="${d.id}" aria-label="删除这条优惠">${icon('trash')}</button></section>`)}</div>
    <h2 class="sec">优惠码<small>顾客扫二维码自动带上，现场开单也能报码。一单用一个</small></h2><button class="btn sm" data-act="cp-new">${icon('plus')}新增优惠码</button>
    <div class="deal-l">${now.codes.map((c) => html`<section class="box cp" data-id="${c.id}"><div><b><span class="cp-c">${c.code}</span>　${dealText(c)}</b><p>${c.name && html`${c.name}　`}${about(c)}</p><p>用了 ${c.used}${c.limit ? ` / ${c.limit}` : ''} 次${c.saved ? `，共优惠 ${yuan(c.saved)}` : ''}${c.each ? `　每人 ${c.each} 次` : ''}</p></div><button class="btn sm" data-act="cp-qr" data-id="${c.id}">二维码</button><button class="btn soft sm" data-act="cp-edit" data-id="${c.id}">改</button><button class="ico" data-act="cp-del" data-id="${c.id}" aria-label="删除优惠码 ${c.code}">${icon('trash')}</button></section>`)}</div>`);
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
/** 自动优惠和优惠码共用一张表单，优惠码多了码、次数 */
function edit(id, coded = false, whole1 = false) {
  const x = (coded ? now.codes : now.list).find((d) => d.id === id), KIND = [['all', '整单', '不用凑，直接打折或减钱'], ['count', '满几件', '例如 满 3 件 9 折，每 3 件减 5 元'], ['amount', '满多少钱', '例如 满 100 减 10'], ['set', '几样搭配', '选两样以上，每样都买了才算一套']];
  panel({ title: coded ? (x ? '改优惠码' : '新增优惠码') : x ? '改优惠' : whole1 ? '场次默认优惠' : '新增优惠', data: { stack: !!x?.stack, code: x?.code || '', limit: x?.limit ? String(x.limit) : '', each: x?.each ? String(x.each) : '', kind: x?.kind || (coded || whole1 ? 'all' : 'count'), by: x?.by || 'off', need: x ? (x.kind === 'amount' ? money(x.need) : String(x.need || '')) : '3', value: x ? (x.by === 'off' ? String(x.value) : money(x.value)) : '10', name: x?.name || '', event: String(x?.event || (whole1 && ctx.events.find((e) => !e.ended)?.id) || ''), until: x?.until && alive(x) ? text(x.until) : '', on: x ? x.on : true, pids: [...(x?.pids || [])] },
    body: (p) => html`${coded && field('优惠码', input('code', p.code, 'maxlength="20" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="留空就自动生成 8 位"'), '字母、数字、汉字都行，不分大小写')}<div class="roles">${KIND.map(([k, n, tip]) => html`<label><input type="radio" name="kind" value="${k}" ${raw(k === p.kind ? 'checked' : '')}><span><b>${n}</b>${tip}</span></label>`)}</div><div class="two"><div data-need>${field('满多少', input('need', p.need, 'inputmode="decimal" maxlength="8"'))}</div>${field('怎么便宜', html`<select name="by">${opts([['off', '打折，填便宜百分之几'], ['minus', '减钱，填减多少元']], p.by)}</select>`)}</div>${field('便宜多少', input('value', p.value, 'inputmode="decimal" maxlength="8"'))}<p class="hint" data-say></p>
      ${coded ? html`<div class="two">${field('一共能用几次', input('limit', p.limit, 'inputmode="numeric" maxlength="7" placeholder="不限"'))}${field('每人能用几次', input('each', p.each, 'inputmode="numeric" maxlength="2" placeholder="不限"'), '按手机算，换手机能再用')}</div>${field('备注（选填）', input('name', p.name, 'maxlength="20" placeholder="例如 群友福利，顾客看不到"'))}` : field('活动名（选填）', input('name', p.name, 'maxlength="20" placeholder="例如 新年福袋"'))}${field('哪一场', html`<select name="event">${opts([['', '所有展会'], ...ctx.events.filter((e) => !e.ended || e.id === x?.event).map((e) => [e.id, e.name])], p.event)}</select>`)}${!coded && html`<div class="f">${sw('stack', p.stack, '能和优惠码一起用')}<small>打开：两个都减，先减这条，优惠码打折按剩下的钱算。关上：哪个便宜用哪个</small></div>`}${untilField(p.until)}<div class="f"><span data-which>哪些商品算（不勾就是全部）</span>${picker}</div>`,
    foot: html`${sw('on', x ? x.on : true, '开着')}`,
    setup(d, p) {
      picks(d, p); const say = () => { const v = read(p); $('[data-need]', d).hidden = ['set', 'all'].includes(p.kind); $('[data-need] input', d).closest('label').firstChild.textContent = p.kind === 'amount' ? '满多少元' : '满几件'; $('[data-which]', d).textContent = p.kind === 'set' ? '哪几样搭配（选 2 到 6 样）' : '哪些商品算（不勾就是全部）'; $('[data-say]', d).textContent = v ? '顾客看到：' + dealText(v) : ''; };
      say(); d.addEventListener('input', () => setTimeout(say)); d.addEventListener('change', () => setTimeout(say));
    },
    async save(p, d) {
      const v = read(p); if (!v) return stop(d, !['set', 'all'].includes(p.kind) && !(num(p.need, p.kind === 'amount') > 0) ? 'need' : 'value', '数字不对'); if (p.kind === 'set' && (p.pids.length < 2 || p.pids.length > 6)) { toast('搭配选 2 到 6 样商品', true); return false; }
      const body = { ...v, ...(x && { id: x.id }), name: p.name, event: Number(p.event) || 0, until: time(p.until), on: p.on, pids: p.pids };
      if (!coded) { now = (await api('POST', '/api/admin/deals', { ...body, stack: p.stack })).deals; toast('已保存，顾客马上看到'); return draw(); }
      const limit = p.limit.trim() ? whole(d, 'limit', p.limit, 1, 1e6, '填 1 以上的整数，不限就留空') : 0; if (limit === false) return false; const each = p.each.trim() ? whole(d, 'each', p.each, 1, 99, '填 1 到 99，不限就留空') : 0; if (each === false) return false;
      const r = await api('POST', '/api/admin/coupons', { ...body, code: p.code, limit, each }); now = r.deals; draw(); if (x) toast('已保存'); else setTimeout(() => qr(r.code.id)); // 刚建好就把二维码亮出来
    } });
}
/** 二维码：扫了打开商店，码自动带上。只能在某一场用的，顺便选好那一场 */
async function qr(id) {
  const c = now.codes.find((x) => x.id === id); if (!c) return; const url = `${location.origin}/shop?${new URLSearchParams({ ...(c.event && { e: c.event }), code: c.code })}`;
  const w = popup('cp-pop', html`<h2 class="cp-c">${c.code}</h2><p>${dealText(c)}</p><div class="cp-qr"></div><p class="mute">扫了打开商店，结算时自动减</p><div class="acts"><button class="btn sm" data-q="save">存图</button><button class="btn soft sm" data-q="link">复制链接</button><button class="btn soft sm" data-q="code">复制码</button></div>`);
  w.addEventListener('click', (e) => { const b = e.target.closest('[data-q]')?.dataset.q; if (b === 'link') copy(url); if (b === 'code') copy(c.code); if (b === 'save') $('canvas', w)?.toBlob((f) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: `优惠码 ${c.code}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }); });
  try { const x = await artQr(url, 900); x.setAttribute('role', 'img'); x.setAttribute('aria-label', `优惠码 ${c.code} 的二维码`); $('.cp-qr', w)?.append(x); } catch { toast('二维码没画出来，刷新再试', true); }
}
const num = (v, yuanIn) => (yuanIn ? cents(String(v).trim()) : /^\d+$/.test(String(v).trim()) ? Number(v) : NaN);
/** 表单里的变成一条优惠；没填对返回 null */
function read(p) { const free = ['set', 'all'].includes(p.kind), need = free ? 0 : num(p.need, p.kind === 'amount'), value = num(p.value, p.by === 'minus'); return (free || need > 0) && value > 0 && (p.by === 'minus' || value <= 95) ? { kind: p.kind, by: p.by, need, value, pids: p.pids } : null; }
export const dealActs = {
  'dl-sale': (b) => sale(Number(b.dataset.id) || 0), 'dl-new': () => edit(''), 'dl-event': () => edit('', false, true), 'dl-edit': (b) => edit(b.dataset.id),
  'cp-new': () => edit('', true), 'cp-edit': (b) => edit(b.dataset.id, true), 'cp-qr': (b) => qr(b.dataset.id),
  async 'cp-del'(b) { const c = now.codes.find((x) => x.id === b.dataset.id); if (!(await ask({ title: `删除优惠码 ${c.code}？`, body: '印出去的二维码会失效，已经下好的订单不变', ok: '删除', danger: true }))) return; try { now = (await api('DELETE', '/api/admin/coupons/' + c.id)).deals; draw(); toast('已删除'); } catch (e) { fail(e); } },
  async 'dl-unsale'(b) { const id = Number(b.dataset.id), x = now.sale[id]; try { now = (await api('PUT', '/api/admin/deals/sale', { ids: [id], off: 0 })).deals; draw(); toast('恢复原价了', false, { label: '撤销', async run() { try { now = (await api('PUT', '/api/admin/deals/sale', { ids: [id], off: x.off, text: x.text, until: alive(x) ? x.until : 0 })).deals; draw(); } catch (e) { fail(e); } } }); } catch (e) { fail(e); } },
  async 'dl-del'(b) { if (!(await ask({ title: '删除这条优惠？', body: '已经下好的订单不变', ok: '删除', danger: true }))) return; try { now = (await api('DELETE', '/api/admin/deals/' + b.dataset.id)).deals; draw(); toast('已删除'); } catch (e) { fail(e); } },
};
