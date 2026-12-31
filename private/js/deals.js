/* 优惠：给商品打折（图角上有红斜条）；自动优惠（整单、满几件、满多少钱、几样搭配）；优惠码（要输入或扫码才有）。只管现场取货的价 */
import { $, cost, html, icon, patch, put, raw, yuan } from '/js/lib/dom.js';
import { ask, copy, pic, toast } from '/js/lib/ui.js';
import { artQr } from '/js/lib/qr.js';
import { salePrice } from '/js/lib/deals.js';
import { dealText } from '/js/lib/goods.js';
import { api, cents, ctx, fail, field, input, loadEvents, opts, panel, popup, route, stop, sw, view } from '/admin/js/core.js';
import { goods, loadProducts } from '/admin/js/products.js';

let now = null, at = 0; // at：正在看哪一场，0 是所有展会都有的
const nameOf = (id) => goods.list.find((p) => p.id === id)?.name || '已删除的商品', text = (t) => new Date(t + 288e5).toISOString().slice(0, 16), time = (s) => (s ? Date.parse(s + ':00+08:00') : 0), clock = (t) => text(t).slice(5).replace('T', ' '), gone = (x) => !!x.until && x.until <= Date.now(), till = (x) => (x.from > Date.now() ? `${clock(x.from)} 开始${x.until ? `，${clock(x.until)} 截止` : ''}` : x.until ? `${clock(x.until)} 截止` : '一直有效');
const money = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');
const evs = () => ctx.events.filter((e) => !e.ended && e.status !== 'deleted');
export async function pageDeals(b) {
  try { [now] = await Promise.all([api('GET', '/api/admin/deals').then((r) => r.deals), loadProducts(), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a !== 'deals') return;
  at = b === 'all' ? 0 : evs().some((e) => e.id === Number(b)) ? Number(b) : evs()[0]?.id || 0; $('#dl')?.remove(); draw();
}
const what = (d) => (d.pids.length ? d.pids.slice(0, 6).map(nameOf).join(d.kind === 'set' ? ' + ' : '、') + (d.pids.length > 6 ? ` 等 ${d.pids.length} 件` : '') : '全部商品');
/** 到什么时候 */
const ends = (d) => (!d.on ? '没开' : d.over ? (gone(d) ? '已经到期' : '展会结束，已经停了') : d.until || d.soon ? till(d) : d.event ? '展会结束自动停' : '一直有效');
const deal = (d) => html`<section class="box ${d.on && !d.over ? '' : 'idle'}" data-id="${d.id}"><div><b>${[d.name, dealText(d)].filter(Boolean).join('　')}</b><p>${d.soon && html`<i class="soon-t">没开始</i>`}${what(d)}　${!d.event && at ? '所有展会　' : ''}${ends(d)}</p><p>${d.quiet ? '没贴标，结算时才看到' : '展会和商品上贴着标'}　${d.stack ? '能和优惠码一起用' : '不和优惠码一起用'}</p></div>${d.quiet && !d.over && html`<button class="btn sm" data-act="dl-show" data-id="${d.id}">贴上标</button>`}<button class="btn soft sm" data-act="dl-edit" data-id="${d.id}">改</button><button class="ico" data-act="dl-del" data-id="${d.id}" aria-label="删除这条优惠">${icon('trash')}</button></section>`;
const coup = (c) => html`<section class="box cp ${c.on && !c.over ? '' : 'idle'}" data-id="${c.id}"><div><b><span class="cp-c">${c.code}</span>　${dealText(c)}</b><p>${c.name && html`${c.name}　`}${c.soon && html`<i class="soon-t">没开始</i>`}${what(c)}　${!c.event && at ? '所有展会　' : ''}${ends(c)}</p><p>用了 ${c.used}${c.limit ? ` / ${c.limit}` : ''} 次${c.saved ? `，共优惠 ${yuan(c.saved)}` : ''}${c.each ? `　每人 ${c.each} 次` : ''}</p></div>${!c.over && html`<button class="btn sm" data-act="cp-qr" data-id="${c.id}">二维码</button>`}<button class="btn soft sm" data-act="cp-edit" data-id="${c.id}">改</button><button class="ico" data-act="cp-del" data-id="${c.id}" aria-label="删除优惠码 ${c.code}">${icon('trash')}</button></section>`;
function draw() {
  const sale = Object.entries(now.sale).filter(([id]) => goods.list.some((p) => p.id === Number(id))), mine = (d) => !d.over && (!d.event || d.event === at), auto = now.list.filter(mine), codes = now.codes.filter(mine), old = [...now.list, ...now.codes].filter((d) => d.over);
  if (!$('#dl')) put(view, html`<div class="head"><a class="ico" href="#/products" aria-label="返回商品">${icon('left')}</a><h1>优惠</h1></div><div class="seg tabs-in">${evs().map((e) => html`<a href="#/deals/${e.id}" ${raw(e.id === at ? 'aria-current="page"' : '')}>${e.name}</a>`)}<a href="#/deals/all" ${raw(at ? '' : 'aria-current="page"')}>所有展会</a></div><div id="dl"></div>`);
  patch($('#dl'), html`<h2 class="sec">${at ? '这场的优惠' : '每场都有的优惠'}<small>设好就自动减，顾客不用填、不用扫，下多少单都减。一单只用最划算的一条，不会重复减</small></h2><button class="btn sm" data-act="dl-new">${icon('plus')}加优惠</button>
    <div class="deal-l">${auto.map(deal)}</div>
    <h2 class="sec">优惠码<small>只给拿到码的人。扫二维码自动带上，现场开单也能报码。一单用一个</small></h2><button class="btn soft sm" data-act="cp-new">${icon('plus')}新增优惠码</button>
    <div class="deal-l">${codes.map(coup)}</div>
    <h2 class="sec">单件打折<small>商店里人人看得到：图角上有红斜条，原价划掉。每场都一样</small></h2><button class="btn soft sm" data-act="dl-sale">${icon('plus')}给商品打折</button>
    <div class="deal-l">${sale.map(([id, x]) => { const p = goods.list.find((y) => y.id === Number(id)), low = Math.min(...p.skus.map((k) => k.price)); return html`<section class="box" data-id="${id}">${pic(p.images[0])}<div><b>${p.name}</b><p>${x.off}% OFF　${cost(low)} → ${cost(salePrice(low, x.off))}　${gone(x) ? '已经到期' : till(x)}</p></div><button class="btn soft sm" data-act="dl-sale" data-id="${id}">改</button><button class="ico" data-act="dl-unsale" data-id="${id}" aria-label="取消打折">${icon('trash')}</button></section>`; })}</div>
    ${old.length > 0 ? html`<details class="old"><summary>已经停了的 ${old.length} 条</summary><div class="deal-l">${old.map((d) => (d.code ? coup(d) : deal(d)))}</div></details>` : ''}
    <p class="hint">只管现场取货和现场开单，已经下好的订单不变。淘宝、拼多多里的价格要去店铺改。</p>`);
}
/** 勾商品的列表，能搜。p.pids 就地改 */
const picker = html`<input type="search" data-find placeholder="搜索商品" aria-label="搜索商品"><div class="picks"></div>`;
function picks(d, p) {
  let q = ''; const show = () => put($('.picks', d), goods.list.filter((x) => x.status === 'on' || p.pids.includes(x.id)).filter((x) => !q || (x.name + x.category).toLowerCase().includes(q)).map((x) => html`<label><input type="checkbox" data-pid="${x.id}" ${raw(p.pids.includes(x.id) ? 'checked' : '')}>${pic(x.images[0])}<b>${x.name}</b><span class="num">${cost(Math.min(...x.skus.map((k) => k.price)))}</span></label>`));
  show(); d.addEventListener('input', (e) => { if (e.target.matches('[data-find]')) { q = e.target.value.trim().toLowerCase(); show(); } });
  d.addEventListener('change', (e) => { const id = Number(e.target.dataset.pid); if (id) p.pids = e.target.checked ? [...p.pids, id] : p.pids.filter((x) => x !== id); });
}
const spanFields = (p, tip) => html`<div class="two">${field('几点开始（选填）', html`<input type="datetime-local" name="from" value="${p.from}">`, '不填就是马上')}${field('几点结束（选填）', html`<input type="datetime-local" name="until" value="${p.until}" min="${text(Date.now())}">`, tip)}</div><p class="hint">都是北京时间，到点自动开始、自动贴标，到点自动恢复</p>`;
const spanOf = (x) => ({ from: x?.from > Date.now() ? text(x.from) : '', until: x?.until && !gone(x) ? text(x.until) : '' });
/** 填反了就停在那儿 */
const spanOk = (p, d) => { const f = time(p.from), u = time(p.until); if (u && u <= Math.max(f, Date.now())) { stop(d, 'until', f >= u ? '结束要晚于开始' : '结束时间已经过了'); return false; } return true; };
const whole = (d, name, v, lo, hi, said) => { const n = Number(String(v).trim()); if (!/^\d+$/.test(String(v).trim()) || n < lo || n > hi) return stop(d, name, said); return n; };
function sale(id) {
  const x = id && now.sale[id];
  panel({ title: x ? `「${nameOf(id)}」打折` : '给商品打折', saveText: '保存', data: { pids: id ? [id] : [], off: String(x?.off || 10), text: x?.text || '', ...spanOf(x) },
    body: (p) => html`${field('便宜百分之几', input('off', p.off, 'inputmode="numeric" maxlength="2"'), '填 10 就是 10% OFF（九折）')}<div class="why">${[5, 10, 15, 20, 30, 50].map((n) => html`<button type="button" class="btn soft sm" data-off="${n}">${n}% OFF</button>`)}</div>${field('斜条上面的小字', input('text', p.text, 'maxlength="12" placeholder="ON SALE"'))}${spanFields(p, '不填一直有效')}${!id && html`<div class="f">哪些商品${picker}</div>`}`,
    setup(d, p) { if (!id) picks(d, p); d.addEventListener('click', (e) => { const n = e.target.closest('[data-off]')?.dataset.off; if (n) { p.off = n; $('[name=off]', d).value = n; } }); },
    async save(p, d) { const off = whole(d, 'off', p.off, 1, 95, '填 1 到 95'); if (off === false) return false; if (!p.pids.length) { toast('勾一下哪些商品打折', true); return false; } if (!spanOk(p, d)) return false; now = (await api('PUT', '/api/admin/deals/sale', { ids: p.pids, off, text: p.text, until: time(p.until), from: time(p.from) })).deals; toast(time(p.from) > Date.now() ? `${p.pids.length} 件，${clock(time(p.from))} 开始打折` : `${p.pids.length} 件开始打折了`); draw(); } });
}
/* 五种类型。「指定商品」存成“每 1 件”，减钱就是每件都减 */
const KIND = [['all', '整单优惠', '整单打折，或者直接减钱'], ['amount', '满减', '例如 满 100 减 10，也能满 100 打 9 折'], ['item', '指定商品', '只有勾选的商品打折，或者每件减钱'], ['count', '买够几件', '例如 满 3 件 9 折，每 3 件减 5 元'], ['set', '搭配凑单', '选 2 到 6 样，每样都买了才算一套']];
const kindOf = (x) => (x.kind === 'count' && x.need === 1 ? 'item' : x.kind);
/** 自动优惠和优惠码共用一张表单，优惠码多了码、次数 */
function edit(id, coded = false) {
  const x = (coded ? now.codes : now.list).find((d) => d.id === id), kind = x ? kindOf(x) : 'all';
  panel({ title: coded ? (x ? '改优惠码' : '新增优惠码') : x ? '改优惠' : '加优惠', data: { stack: !!x?.stack, show: x?.quiet ? 'pay' : 'shop', skip: x ? !!x.skip : true, code: x?.code || '', limit: x ? (x.limit ? String(x.limit) : '') : '1', each: x?.each ? String(x.each) : '', kind, by: x?.by || 'off', need: x?.need && kind !== 'item' ? (x.kind === 'amount' ? money(x.need) : String(x.need)) : '', value: x ? (x.by === 'off' ? String(x.value) : money(x.value)) : '10', name: x?.name || '', event: String(x ? x.event || '' : at || ''), ...spanOf(x), on: x ? x.on : true, pids: [...(x?.pids || [])] },
    body: (p) => html`${coded && field('优惠码', input('code', p.code, 'maxlength="20" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="留空就自动生成 8 位"'), '字母、数字、汉字都行，不分大小写')}<div class="roles">${KIND.map(([k, n, tip]) => html`<label><input type="radio" name="kind" value="${k}" ${raw(k === p.kind ? 'checked' : '')}><span><b>${n}</b>${tip}</span></label>`)}</div>
      <div class="two"><div data-need>${field('满多少', input('need', p.need, 'inputmode="decimal" maxlength="8"'))}</div>${field('怎么便宜', html`<select name="by">${opts([['off', '打折'], ['minus', '减钱']], p.by)}</select>`)}${field('便宜多少', input('value', p.value, 'inputmode="decimal" maxlength="8"'))}</div><p class="hint" data-say></p>
      <div class="f" data-goods><span data-which></span>${picker}</div>${field('哪一场', html`<select name="event">${opts([['', '所有展会'], ...ctx.events.filter((e) => !e.ended || e.id === x?.event).map((e) => [e.id, e.name])], p.event)}</select>`)}
      ${!coded && html`${field('顾客在哪儿看到', html`<select name="show">${opts([['shop', '贴标：展会和每件商品上都有折扣标'], ['pay', '不贴标：到结算时才看到']], p.show)}</select>`, '折扣标只在选的那一场出现，别的场同一件商品没有')}<div class="f">${sw('stack', p.stack, '能和优惠码一起用')}<small>打开：先减这条，再减优惠码。关上：哪个便宜用哪个，不重复减</small></div>`}<div class="f">${sw('skip', p.skip, '单件打过折的不再减')}<small>打开：有红斜条的商品不参加，不会折上折</small></div>
      ${coded && html`<div class="two">${field('一共能用几次', input('limit', p.limit, 'inputmode="numeric" maxlength="7" placeholder="不限"'), '默认只能用 1 次，用掉就作废。想发给很多人就改大，留空是不限')}${field('每人能用几次', input('each', p.each, 'inputmode="numeric" maxlength="2" placeholder="不限"'), '按手机算，换手机能再用')}</div>`}
      ${spanFields(p, '不填就到那场结束')}${field(coded ? '备注（选填）' : '活动名（选填）', input('name', p.name, `maxlength="20" placeholder="${coded ? '例如 群友福利，顾客看不到' : '例如 新年福袋'}"`))}`,
    foot: html`${sw('on', x ? x.on : true, '开着')}`,
    setup(d, p) {
      picks(d, p); const label = (n, s) => { $(`[name=${n}]`, d).closest('label').firstChild.textContent = s; };
      const say = () => {
        const v = read(p); $('[data-need]', d).hidden = !['amount', 'count'].includes(p.kind); label('need', p.kind === 'amount' ? '满多少元' : '满几件'); label('value', p.by === 'off' ? '便宜百分之几（10 就是 9 折）' : p.kind === 'item' ? '每件减多少元' : '减多少元');
        $('[data-goods]', d).hidden = p.kind === 'all' && !p.pids.length; $('[data-which]', d).textContent = p.kind === 'set' ? '哪几样搭配（选 2 到 6 样）' : p.kind === 'item' ? '哪些商品' : '哪些商品算（不勾就是全部）'; $('[data-say]', d).textContent = v ? '顾客看到：' + dealText(v) : '';
      };
      say(); d.addEventListener('input', () => setTimeout(say)); d.addEventListener('change', () => setTimeout(say));
    },
    async save(p, d) {
      const v = read(p); if (!v) return stop(d, ['amount', 'count'].includes(p.kind) && !(num(p.need, p.kind === 'amount') > 0) ? 'need' : 'value', '数字不对'); if (p.kind === 'set' && (p.pids.length < 2 || p.pids.length > 6)) { toast('搭配选 2 到 6 样商品', true); return false; } if (p.kind === 'item' && !p.pids.length) { toast('勾一下哪些商品', true); return false; }
      if (!spanOk(p, d)) return false; const body = { ...v, ...(x && { id: x.id }), name: p.name, event: Number(p.event) || 0, until: time(p.until), from: time(p.from), on: p.on, skip: p.skip };
      if (!coded) { now = (await api('POST', '/api/admin/deals', { ...body, stack: p.stack, quiet: p.show === 'pay' })).deals; toast(time(p.from) > Date.now() ? `已保存，${clock(time(p.from))} 自动开始` : '已保存，马上生效'); return draw(); }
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
function read(p) {
  const need = p.kind === 'item' ? 1 : ['set', 'all'].includes(p.kind) ? 0 : num(p.need, p.kind === 'amount'), value = num(p.value, p.by === 'minus');
  return (need > 0 || ['set', 'all'].includes(p.kind)) && value > 0 && (p.by === 'minus' || value <= 95) ? { kind: p.kind === 'item' ? 'count' : p.kind, by: p.by, need, value, pids: p.pids } : null;
}
export const dealActs = {
  'dl-sale': (b) => sale(Number(b.dataset.id) || 0), 'dl-new': () => edit(''), 'dl-edit': (b) => edit(b.dataset.id),
  'cp-new': () => edit('', true), 'cp-edit': (b) => edit(b.dataset.id, true), 'cp-qr': (b) => qr(b.dataset.id),
  async 'cp-del'(b) { const c = now.codes.find((x) => x.id === b.dataset.id); if (!(await ask({ title: `删除优惠码 ${c.code}？`, body: '印出去的二维码会失效，已经下好的订单不变', ok: '删除', danger: true }))) return; try { now = (await api('DELETE', '/api/admin/coupons/' + c.id)).deals; draw(); toast('已删除'); } catch (e) { fail(e); } },
  async 'dl-unsale'(b) { const id = Number(b.dataset.id), x = now.sale[id]; try { now = (await api('PUT', '/api/admin/deals/sale', { ids: [id], off: 0 })).deals; draw(); toast('恢复原价了', false, { label: '撤销', async run() { try { now = (await api('PUT', '/api/admin/deals/sale', { ids: [id], off: x.off, text: x.text, until: gone(x) ? 0 : x.until, from: x.from || 0 })).deals; draw(); } catch (e) { fail(e); } } }); } catch (e) { fail(e); } },
  async 'dl-show'(b) { const { over, soon, ...d } = now.list.find((x) => x.id === b.dataset.id); try { now = (await api('POST', '/api/admin/deals', { ...d, until: gone(d) ? 0 : d.until, quiet: false })).deals; draw(); toast('贴上了，展会和商品上都有标'); } catch (e) { fail(e); } },
  async 'dl-del'(b) { if (!(await ask({ title: '删除这条优惠？', body: '已经下好的订单不变', ok: '删除', danger: true }))) return; try { now = (await api('DELETE', '/api/admin/deals/' + b.dataset.id)).deals; draw(); toast('已删除'); } catch (e) { fail(e); } },
};
