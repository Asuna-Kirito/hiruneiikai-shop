/* 商品：列表、上下架、排序、编辑。编辑面板分三步：是什么 → 多少钱 → 在哪儿卖 */
import { specOf } from '/js/lib/goods.js';
import { $, cost, html, icon, patch, put, raw } from '/js/lib/dom.js';
import { ask, busy, pic, toast } from '/js/lib/ui.js';
import { api, cents, ctx, fail, field, input, loadEvents, none, opts, panel, popup, route, save as save409, stop, sw, view, stay } from '/admin/js/core.js';
import { pickImages, pics } from '/admin/js/pics.js';
import { store } from '/js/lib/store.js';
import { sortable } from '/admin/js/sortable.js';
import { chooseFiles, uploadAll } from '/admin/js/upload.js';

export const goods = { list: [] };
const SHOWN = { on: '在卖', off: '下架', due: '定时上架', offs: '定了下架', out: '有售罄的', none: '没设置在哪儿卖' }, SORTS = { '': '我排的顺序', new: '最新', name: '名字', low: '价格低到高', high: '价格高到低' };
const f = { q: '', event: '', show: '', sort: '' }, sel = new Set(), shut = new Set(store.get('pShut', []));
stay('products', () => f, (x) => { Object.assign(f, x); });
let flat = store.get('pFlat', false), last = 0; // 不分组；上一个勾的，按住 Shift 勾一片用
const lowest = (p) => Math.min(...p.skus.map((x) => x.price)), openAt = (p) => ctx.events.filter((e) => p.at[e.id] && !e.ended), groupOf = (p) => p.category || '';
const isOut = (p) => openAt(p).some((e) => Object.values(p.at[e.id]).some((n) => n === 0));
function found() {
  const k = f.q.trim().toLowerCase(), no = /^#?(\d+)$/.exec(k)?.[1], l = goods.list.filter((p) => (!k || String(p.id) === no || [p.name, p.category, ...p.skus.map((x) => x.specName)].join('\n').toLowerCase().includes(k)) && (!f.event || (f.event === 'web' ? p.online : p.at[f.event])) && (!f.show || { on: p.status === 'on', off: p.status === 'off' && !p.onAt, due: p.onAt > 0, offs: p.offAt > Date.now(), out: isOut(p), none: !p.online && !openAt(p).length }[f.show]));
  return f.sort ? [...l].sort({ new: (a, b) => b.id - a.id, name: (a, b) => a.name.localeCompare(b.name, 'zh'), low: (a, b) => lowest(a) - lowest(b), high: (a, b) => lowest(b) - lowest(a) }[f.sort]) : l;
}
/** 分类就是分组：顾客在商店里看到的也是它。顺序按每组第一件排在哪 */
/** 新建了还没放东西的分类，记在这台设备上，放进第一件就成了真的 */
let blank = store.get('pNew', []);
const groups = (l, empty = false) => { const m = new Map(empty ? blank.map((g) => [g, []]) : []); for (const p of l) { const g = groupOf(p); if (!m.has(g)) m.set(g, []); m.get(g).push(p); } return [...m]; };
/** 每场现场有几件（仓库里记过的才有）：{ 展会: { 规格: { have, due } } } */
export let onsite = {}, stockItem = {};
export const loadOnsite = async () => { try { const r = await api('GET', '/api/admin/erp/onsite'); onsite = r.at; stockItem = r.items; } catch { onsite = {}; stockItem = {}; } };
/** 输入框旁边那句：现场有几件、填多了没有 */
export const onsiteTip = (e, sku, v) => { const x = sku && onsite[e]?.[sku]; if (!x) return ''; const free = Math.max(0, x.have - x.due), n = String(v ?? '').trim(); return html`<small class="${n !== '' && Number(n) > free ? 'warn-t' : 'mute'}">现场有 ${x.have}${x.due > 0 ? `，订了没取 ${x.due}` : ''}${n !== '' && Number(n) > free ? `，最多能卖 ${free}，填多了可能卖超` : ''}</small>`; };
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

const sorting = new WeakSet(); let inGroups = false;
export function drawProducts() {
  if (route().a !== 'products') return;
  if (!$('#rows-box')) {
    put(view, html`<div class="head"><h1>商品</h1><span class="acts"><a class="btn soft sm" href="#/shelf">${icon('spark')}展示顺序</a><a class="btn soft sm" href="#/deals">${icon('gift')}优惠</a><button class="btn soft sm" data-act="p-bulk">批量传图</button><button class="btn soft sm" data-act="p-tpl">从模板新增</button><button class="btn soft sm" data-act="g-new">${icon('folder')}新建分类</button><a class="btn sm" href="#/products/new">${icon('plus')}新增</a></span></div>
      <div class="filters" id="pf"></div><div id="rows-box"></div><div id="bulk"></div>`);
    $('#pf').oninput = (e) => { const k = e.target.dataset.r; if (!k) return; f[k] = e.target.value; drawProducts(); };
    $('#rows-box').addEventListener('click', (e) => { const c = e.target.closest('input[data-sel]'); if (!c) return; const id = Number(c.dataset.sel), ids = [...document.querySelectorAll('#rows [data-sel]')].map((x) => Number(x.dataset.sel)); if (e.shiftKey && last && ids.includes(last)) { const [x, y] = [ids.indexOf(last), ids.indexOf(id)].sort((m, n) => m - n); for (const i of ids.slice(x, y + 1)) if (c.checked) sel.add(i); else sel.delete(i); } else if (c.checked) sel.add(id); else sel.delete(id); last = id; marks(); });
  }
  for (const id of sel) if (!goods.list.some((p) => p.id === id)) sel.delete(id);
  if (!$('#pf').children.length || !$('#pf').contains(document.activeElement)) put($('#pf'), html`<input data-r="q" type="search" placeholder="名字、规格、编号" aria-label="搜索商品" value="${f.q}"><select data-r="event" aria-label="在哪儿卖">${opts([['', '所有地方'], ['web', '网购'], ...ctx.events.map((e) => [e.id, e.name + (e.ended ? '（已结束）' : '')])], f.event)}</select><select data-r="show" aria-label="状态">${opts([['', '全部状态'], ...Object.entries(SHOWN)], f.show)}</select><select data-r="sort" aria-label="排序">${opts(Object.entries(SORTS), f.sort)}</select><button class="btn soft sm" data-act="p-flat" aria-pressed="${String(!flat)}">${icon('folder')}按分类收起来</button>`);
  else $('[data-act=p-flat]')?.setAttribute('aria-pressed', String(!flat));
  blank = blank.filter((g) => !goods.list.some((p) => groupOf(p) === g)); const list = found(), some = f.q.trim() || f.event || f.show, drag = !some && !f.sort, on = list.filter((p) => p.status === 'on').length, gs = !flat && !f.sort ? groups(list, drag) : [];
  const grouped = gs.length > 1 || (gs.length === 1 && gs[0][0] !== ''), shown = grouped ? gs : [['', list]];
  patch($('#rows-box'), list.length ? html`<p class="pcount mute"><label class="check"><input type="checkbox" data-all="*" aria-label="全选">全选</label>${list.length} 件，在卖 ${on}${drag ? '。按住左边的点拖动，能换顺序，也能拖进别的分类；勾了几件，拖一件就一起走' : ''}</p><div class="rows" id="rows">${shown.map(([g, l], i) => html`${grouped && head(g, l, i, shown.length, drag, some)}${!(grouped && shut.has(g) && !some) && l.map((p) => row(p, drag))}`)}</div>`
    : none(goods.list.length ? '没有找到' : '还没有商品', !goods.list.length && html`<a class="btn" href="#/products/new">新增第一个</a>`));
  inGroups = grouped; const rows = $('#rows'); if (drag && rows && !sorting.has(rows)) { sorting.add(rows); sortable(rows, (items, it) => dropped(it, inGroups)); } // 列表原地更新，只登记一次
  marks();
}
const head = (g, l, i, n, drag, some) => html`<div class="pgrp" data-g="${g}" ${raw(drag ? 'data-spot' : '')}><input type="checkbox" data-all="${g}" aria-label="选中「${g || '未分类'}」全部"><button class="fold" data-act="p-fold" data-g="${g}" aria-expanded="${String(!shut.has(g) || !!some)}">${icon('right')}<b>${g || '未分类'}</b><span class="mute">${l.length ? `${l.length} 件` : '空的，把商品拖到这里'}</span></button><span class="do">${drag && html`<button class="ico" data-act="g-move" data-g="${g}" data-d="-1" aria-label="这组往前" title="这组往前" ${raw(i ? '' : 'disabled')}>${icon('up')}</button><button class="ico" data-act="g-move" data-g="${g}" data-d="1" aria-label="这组往后" title="这组往后" ${raw(i < n - 1 ? '' : 'disabled')}><span class="flip">${icon('up')}</span></button>`}<button class="ico" data-act="g-name" data-g="${g}" aria-label="改分类名" title="${g ? '改分类名' : '给它们起个分类'}">${icon('edit')}</button>${g && html`<button class="ico" data-act="g-del" data-g="${g}" aria-label="去掉这个分类" title="去掉这个分类，商品留着">${icon('trash')}</button>`}</span></div>`;
/** 勾选的样子和底下的操作条，不重画列表 */
function marks() {
  for (const c of document.querySelectorAll('#rows [data-sel]')) { c.checked = sel.has(Number(c.dataset.sel)); c.closest('.row').classList.toggle('sel', c.checked); }
  const l = found(); for (const c of document.querySelectorAll('[data-all]')) { const g = c.dataset.all, m = g === '*' ? l : l.filter((p) => groupOf(p) === g), n = m.filter((p) => sel.has(p.id)).length; c.checked = n > 0 && n === m.length; c.indeterminate = n > 0 && n < m.length; c.onchange = () => { for (const p of m) if (c.checked) sel.add(p.id); else sel.delete(p.id); marks(); }; }
  put($('#bulk'), sel.size ? html`<div class="bulk goods-bulk"><b class="num">${sel.size}</b>${[['on', '上架'], ['off', '下架'], ['cat', '改分类'], ['event', '展会'], ['price', '改价'], ['more', '更多']].map(([k, n]) => html`<button class="btn soft sm" data-act="b-do" data-k="${k}">${n}</button>`)}<button class="btn warn sm" data-act="b-do" data-k="del">删除</button><button class="ico" data-act="b-none" aria-label="取消选择">${icon('x')}</button></div>` : '');
}
/** 拖完：顺序存起来；落到别的分类里的，分类跟着换。拖的是勾着的，就把勾着的一起带过去，排在它后面 */
async function dropped(it, grouped) {
  const me = Number(it.dataset.id), team = sel.has(me) && sel.size > 1 ? goods.list.filter((p) => sel.has(p.id) && p.id !== me).map((p) => p.id) : [], was = new Map(goods.list.map((p) => [p.id, groupOf(p)])), order = []; let g = '', to = null;
  for (const el of $('#rows').children) { if (el.matches('.pgrp')) { g = el.dataset.g; if (shut.has(g)) order.push(...goods.list.filter((p) => groupOf(p) === g && p.id !== me && !team.includes(p.id)).map((p) => p.id)); continue; } const id = Number(el.dataset.id); if (id === me) { to = g; order.push(me, ...team); } else if (!team.includes(id)) order.push(id); }
  const seen = new Set(order), ids = [...order, ...goods.list.filter((p) => !seen.has(p.id)).map((p) => p.id)], moved = grouped ? [me, ...team].filter((id) => was.get(id) !== to) : [];
  try { if (moved.length) await api('POST', '/api/admin/products/bulk', { ids: moved, do: 'category', value: to }); await api('PUT', '/api/admin/products/order', { ids }); } catch (e) { fail(e); }
  if (moved.length) toast(`${moved.length > 1 ? `${moved.length} 件` : ''}移到「${to || '未分类'}」了`); await again();
}
const again = async () => { await loadProducts().catch(fail); drawProducts(); };
/** 批量改一下，说清楚改了几件 */
async function doBulk(what, said) { const ids = [...sel]; try { const { count } = await api('POST', '/api/admin/products/bulk', { ids, ...what }); toast(`${count} 件${said}`); if (what.do === 'delete') sel.clear(); await again(); return true; } catch (e) { fail(e); return false; } }
const cats = () => [...new Set(goods.list.map(groupOf).filter(Boolean))];
const BULK = {
  async on() { const l = goods.list.filter((p) => sel.has(p.id) && p.skus.some((x) => x.price === 0)); if (l.length && !(await ask({ title: `有 ${l.length} 件价格是 0`, body: '会显示成“无料”', ok: '都上架', cancel: '先改价' }))) return; await doBulk({ do: 'status', value: 'on' }, '上架了'); },
  off: () => doBulk({ do: 'status', value: 'off' }, '下架了'),
  async del() { if (await ask({ title: `删除选中的 ${sel.size} 件？`, body: '不能恢复。以前的订单不受影响。只想先不卖，可以下架', ok: '删除', danger: true })) await doBulk({ do: 'delete' }, '删掉了'); },
  cat() { const d = panel({ title: `${sel.size} 件改分类`, data: { value: '' }, body: (p) => html`${cats().length > 0 && html`<div class="why">${cats().map((c) => html`<button type="button" class="btn soft sm" data-c="${c}">${c}</button>`)}</div>`}${field('分类', input('value', p.value, 'maxlength="12" placeholder="例如 色纸，留空是不分类"'), '顾客在商店里也按它筛选')}`, setup(d, p) { d.addEventListener('click', (e) => { const c = e.target.closest('[data-c]')?.dataset.c; if (c) { p.value = c; $('[name=value]', d).value = c; } }); }, save: (p) => doBulk({ do: 'category', value: p.value.trim() }, p.value.trim() ? `归到「${p.value.trim()}」了` : '不分类了') }); return d; },
  event() {
    const evs = ctx.events.filter((e) => !e.ended); if (!evs.length) return toast('还没有展会，先去建一场', true);
    panel({ title: `${sel.size} 件在哪场卖`, data: { do: 'join', event: String(evs[0].id), stock: '' }, saveText: '确定', body: (p) => html`<div class="roles">${[['join', '加到这一场', '已经在卖的不受影响'], ['leave', '从这一场拿掉', '这场就不卖了，别的场次照旧']].map(([k, n, x]) => html`<label><input type="radio" name="do" value="${k}" ${raw(k === p.do ? 'checked' : '')}><span><b>${n}</b>${x}</span></label>`)}</div>${field('哪一场', html`<select name="event">${opts(evs.map((e) => [e.id, e.name]), p.event)}</select>`)}${field('每个规格网上还能订几件', input('stock', p.stock, 'inputmode="numeric" maxlength="6" placeholder="留空：不限，已经填过的不动"'))}`,
      async save(p) { const v = String(p.stock).trim(), e = evs.find((x) => String(x.id) === p.event); if (p.do === 'join' && v && !/^\d{1,6}$/.test(v)) { toast('数量填整数', true); return false; } return doBulk({ do: p.do, event: Number(p.event), ...(p.do === 'join' && v && { stock: Number(v) }) }, p.do === 'join' ? `加到「${e.name}」了` : `从「${e.name}」拿掉了`); } });
  },
  price() {
    panel({ title: `${sel.size} 件改价`, data: { mode: 'rate', value: '' }, saveText: '改价', body: (p) => html`<div class="roles">${[['rate', '打折、涨价', '填百分之几，90 就是九折'], ['add', '都加减多少元', '填 5 是加 5 元，-5 是减 5 元'], ['set', '都改成同一个价', '所有规格都变成这个价']].map(([k, n, x]) => html`<label><input type="radio" name="mode" value="${k}" ${raw(k === p.mode ? 'checked' : '')}><span><b>${n}</b>${x}</span></label>`)}</div>${field('数字', input('value', p.value, 'inputmode="decimal" maxlength="8"'), '每个规格都改。无料的打折、加减都不动。已经下好的订单按原价')}`,
      async save(p) { const v = String(p.value).trim(), neg = p.mode === 'add' && v.startsWith('-'), n = p.mode === 'rate' ? (/^\d{1,3}$/.test(v) ? Number(v) : NaN) : cents(v.replace(/^[-+]/, '')) * (neg ? -1 : 1); if (Number.isNaN(n) || (p.mode === 'rate' && !n)) { toast('数字不对', true); return false; } return doBulk({ do: 'price', mode: p.mode, value: n }, '改好价了'); } });
  },
  more() {
    const d = popup('doc', html`<h2>${sel.size} 件</h2><div class="why stack"><button class="btn soft" data-m="web1">打开网购</button><button class="btn soft" data-m="web0">关掉网购</button><button class="btn soft" data-m="limit">每单限购</button><button class="btn soft" data-m="offAt">预计下架时间</button><button class="btn soft" data-m="top">排到最前面</button><button class="btn soft" data-m="end">排到最后面</button></div>`);
    d.addEventListener('click', async (e) => {
      const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; d.close(); if (m === 'web1' || m === 'web0') return doBulk({ do: 'online', value: m === 'web1' }, m === 'web1' ? '打开网购了' : '关掉网购了');
      if (m === 'offAt') return panel({ title: `${sel.size} 件几点下架`, data: { at: '' }, body: (p) => field('到这个时间自动下架（北京时间）', html`<input type="datetime-local" name="at" value="${p.at}" min="${bjText(Date.now())}">`, '空着就是取消，不定时下架了。已经下的订单不受影响'), async save(p) { const t = p.at ? bjTime(p.at) : 0; if (Number.isNaN(t) || (t && t <= Date.now())) { toast('选一个以后的时间', true); return false; } return doBulk({ do: 'offAt', value: t }, t ? `会在 ${say(t)} 下架` : '不定时下架了'); } });
      if (m === 'limit') return panel({ title: '每单限购', data: { n: '' }, body: (p) => field('一单最多几件', input('n', p.n, 'inputmode="numeric" maxlength="2" placeholder="留空为不限"')), save(p) { const n = Number(String(p.n).trim() || 0); if (!Number.isInteger(n) || n < 0) { toast('填整数', true); return false; } return doBulk({ do: 'limit', value: n }, n ? `每单限购 ${n} 件` : '不限购了'); } });
      const on = goods.list.filter((p) => sel.has(p.id)).map((p) => p.id), off = goods.list.filter((p) => !sel.has(p.id)).map((p) => p.id); try { await api('PUT', '/api/admin/products/order', { ids: m === 'top' ? [...on, ...off] : [...off, ...on] }); toast('排好了'); await again(); } catch (x) { fail(x); }
    });
  },
};
function row(p, drag) {
  const pr = p.skus.map((s) => s.price), at = ctx.events.filter((e) => p.at[e.id] && !e.ended), links = Object.keys(NAMES).filter((k) => p.links[k]).map((k) => NAMES[k]).concat(p.links.other ? p.links.otherName : []), web = p.online ? links : [];
  return html`<div class="row ${p.status}" data-id="${p.id}"><label class="pick"><input type="checkbox" data-sel="${p.id}" aria-label="选中 ${p.name}"></label>${drag ? html`<button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button>` : html`<span></span>`}<a href="#/products/${p.id}">${pic(p.images[0])}</a><a href="#/products/${p.id}"><h3>${p.name}</h3><p><span class="num">${p.status === 'off' && !Math.max(...pr) ? '未定价' : cost(Math.min(...pr))}${Math.max(...pr) > Math.min(...pr) && ' 起'}</span>${(flat || f.sort) && p.category && html`<span>${p.category}</span>`}<span class="pno">#${p.id}</span></p>
    <p class="tags">${p.onAt > 0 && html`<i class="due">${icon('clock')}${say(p.onAt)} 上架</i>`}${p.offAt > Date.now() && html`<i class="due">${icon('clock')}${say(p.offAt)} 下架</i>`}${at.map((e) => { const n = Object.values(p.at[e.id]), left = n.every((x) => x !== null) ? n.reduce((a, b) => a + b, 0) : null; return html`<i class="${left === 0 ? 'zero' : ''}">${e.name}${left !== null && html` <b>${left || '售罄'}</b>`}</i>`; })}${web.map((n) => html`<i class="web">${n}</i>`)}${p.online && !links.length && html`<i class="wait">网购，还没填链接</i>`}${!at.length && !p.online && html`<i class="zero">没有设置在哪儿卖</i>`}</p></a><span class="do"><a class="ico" href="#/products/copy-${p.id}" aria-label="复制 ${p.name}" title="复制一个，改改图和价格就行">${icon('copy')}</a>${sw('on', p.status === 'on', '', `data-act="p-toggle" data-id="${p.id}"`)}</span></div>`;
}
export async function pageProducts(b) {
  if (!goods.list.length) put(view, '');
  try { await Promise.all([loadProducts(), loadEvents()]); } catch (e) { fail(e); }
  drawProducts();
  if (b && route().b === b) editProduct(b);
}

/** id：数字是改，new 是新增，copy-数字 是照着某个商品新增，tpl-序号 是用模板新增 */
export async function editProduct(id) {
  const mine = location.hash;
  const from = /^copy-(\d+)$/.exec(id), t = /^tpl-(\d+)$/.exec(id), base = from && goods.list.find((x) => x.id === Number(from[1])), mould = t && [...BASIC, ...await loadTpl().catch(() => [])][Number(t[1])];
  if ((from && !base) || (t && !mould)) id = 'new';
  const src = goods.list.find((x) => x.id === Number(id)), evs = ctx.events.filter((e) => !e.ended || src?.at[e.id]);
  if (id !== 'new' && !src && !base && !mould) { toast('商品不存在', true); return void (location.hash = '#/products'); }
  const money = (c) => (c / 100).toFixed(2).replace(/\.00$/, ''), like = base || src;
  const data = mould ? { name: '', category: mould.category, description: mould.description, limit: mould.limit || '', when: 'on', at: '', offAt: '', online: mould.online, images: [], taobao: '', pdd: '', booth: '', amazon: '', other: '', otherName: '', events: evs.length === 1 ? [evs[0].id] : [], skus: mould.skus.map((s) => ({ specName: s.specName, price: money(s.price), image: '', stock: {} })) }
    : base ? { ...shape(base), name: [...base.name].slice(0, 76).join('') + ' 副本', seen: undefined, skus: shape(base).skus.map(({ id: _, was, ...s }) => s) } : src ? shape(src)
    : { name: '', category: '', description: '', limit: '', when: 'on', at: '', offAt: '', online: false, images: [], taobao: '', pdd: '', booth: '', amazon: '', other: '', otherName: '', events: evs.length === 1 ? [evs[0].id] : [], skus: [{ specName: '默认', price: '', image: '', stock: {} }] };
  function shape(src) { return { name: src.name, category: src.category, description: src.description, limit: src.limit || '', when: src.onAt ? 'at' : src.status === 'on' ? 'on' : 'off', at: src.onAt ? bjText(src.onAt) : '', offAt: src.offAt > Date.now() ? bjText(src.offAt) : '', online: src.online, images: [...src.images], taobao: src.links.taobao || '', pdd: src.links.pdd || '', booth: src.links.booth || '', amazon: src.links.amazon || '', seen: src.updatedAt, other: src.links.other || '', otherName: src.links.otherName || '', events: evs.filter((e) => src.at[e.id]).map((e) => e.id),
    skus: src.skus.map((s) => { const stock = Object.fromEntries(evs.map((e) => [e.id, src.at[e.id]?.[s.id] ?? ''])); return { id: s.id, specName: s.specName, price: money(s.price), image: s.image || '', stock, was: { ...stock } }; }) }; }
  const old = store.get('draft:p3:' + id); // 上一版没保存完的草稿接着用
  if (old?.skus) { store.del('draft:p3:' + id); if (!store.get('draft:p4:' + id)) store.set('draft:p4:' + id, { ...data, ...old, when: old.on === false ? 'off' : 'on', at: '', skus: old.skus.map((s) => ({ image: '', ...s })) }); }
  let again = false;
  panel({
    title: src ? '编辑商品' : base ? '复制商品' : '新增商品', data, draft: 'p4:' + id,
    body: (p) => html`${base && html`<p class="hint tipbox">照着「${base.name}」复制的，所有内容都带过来了。换图、改名字和价格，保存就多一个新商品，原来那个不受影响。</p>`}<section class="part"><h3>是什么</h3><div class="f">图片<div id="pi"></div><small>第一张当封面，按住可以拖动换顺序，点一下看大图。张数不限</small></div>
        <div class="two">${field('名称', input('name', p.name, 'maxlength="80"'))}${field('分类', input('category', p.category, 'maxlength="12" list="cats" placeholder="例如 纸制品"'))}</div><datalist id="cats">${[...new Set(goods.list.map((x) => x.category).filter(Boolean))].map((c) => html`<option value="${c}">`)}</datalist>
        ${field('介绍', html`<textarea name="description" maxlength="3000">${p.description}</textarea>`)}</section>
      <section class="part"><h3>规格和价格</h3><p class="hint">只有一种的，填价格就行。有好几种的点「加一个规格」，左边的方框给每种配图：顾客点哪种，前面的大图就换成哪种。</p><div id="skus"></div><button type="button" class="btn soft sm" data-k="add">${icon('plus')}加一个规格</button></section>
      <section class="part"><h3>现场取货</h3><div id="where"></div>${field('每单限购', input('limit', p.limit, 'inputmode="numeric" maxlength="2" placeholder="不限"'))}</section>
      <section class="part"><h3>什么时候下架</h3>${field('预计下架（选填，北京时间）', html`<input type="datetime-local" name="offAt" value="${p.offAt || ''}">`, '到点自动下架，顾客页面会写“预计几月几日下架”。已经下的订单照常取。不填就一直卖')}</section>
      <section class="part"><h3>网购</h3>${sw('online', p.online, '网上也卖')}<p class="hint">打开就会出现在商店的「网购」里。链接可以晚点再补，没补之前显示“链接准备中”。</p><div id="web" ${raw(p.online ? '' : 'hidden')}><p class="hint">在 App 里点分享、复制链接，整段粘贴进来就行。没有的留空。</p>${Object.entries(NAMES).map(([k, n]) => field(n, input(k, p[k], 'inputmode="url" autocomplete="off"')))}${like?.links.other && html`<div class="two other">${field('其他，叫什么', input('otherName', p.otherName, 'maxlength="12" placeholder="例如 微店"'))}${field('链接', input('other', p.other, 'inputmode="url" autocomplete="off"'))}</div>`}</div></section>
      <div id="to-stock"></div><button type="button" class="lost" data-k="tpl">${icon('copy')}把规格、价格、介绍存成模板</button>`,
    foot: html`${src && html`<button class="ico" data-k="del" aria-label="删除商品">${icon('trash')}</button>`}<div class="sched"></div><select name="when" aria-label="上架"></select>${!src && html`<button class="btn soft" data-k="again" title="保存后照着这个再开一个">保存并再加一个</button>`}`,
    setup(d, p, keep) {
      const only = () => p.skus.length === 1, shownName = (s) => (only() && !specOf(p.name, s.specName) ? '' : s.specName); // 只有一种时，“默认”和抄了一遍商品名的都不摆出来；存着的不动
      const skus = () => put($('#skus', d), html`<div class="sku sku-h ${only() ? 'one' : ''}"><span></span><span>${only() ? '规格名（只有一种就不用填）' : '规格'}</span><span>价格（元，0 为无料）</span></div>${p.skus.map((s, i) => html`<div class="sku ${only() ? 'one' : ''}" data-i="${i}"><button type="button" class="sku-img ${s.image ? 'has' : ''}" data-k="img" aria-label="${s.specName || '这个规格'}的配图" title="${s.image ? '换图' : '配图（选填）'}">${s.image ? pic(s.image) : icon('image')}</button><input data-n="specName" maxlength="60" aria-label="规格名" placeholder="${only() ? '不用填' : '例如 A 款'}" value="${shownName(s)}"><input data-n="price" inputmode="decimal" aria-label="价格（元）" value="${s.price}"><button type="button" class="ico" data-k="rm" aria-label="删除规格">${icon('x')}</button></div>`)}`);
      const where = () => put($('#where', d), evs.length ? html`<p class="hint">勾上在哪几场卖，再填「网上还能订」：顾客现在还能下几件，留空就是不限。这个数只管网上，不动仓库；带货去现场用「装箱」，数实物用「盘点」。</p>${evs.map((e) => html`<div class="spot ${p.events.includes(e.id) ? 'on' : ''}"><label class="check"><input type="checkbox" data-e="${e.id}" ${raw(p.events.includes(e.id) ? 'checked' : '')}><b>${e.name}</b><span>${e.city}</span></label>${p.events.includes(e.id) && html`<div class="stocks">${p.skus.map((s, i) => html`<label>${only() ? '网上还能订' : html`${s.specName || '未命名'}<em>网上还能订</em>`}<input data-s="${i}" data-e2="${e.id}" inputmode="numeric" maxlength="6" placeholder="不限" value="${s.stock[e.id] ?? ''}"><span data-tip="${i}-${e.id}">${onsiteTip(e.id, s.id, s.stock[e.id])}</span></label>`)}</div>`}</div>`)}` : html`<p class="hint">还没有展会。先去「展会」里建一场，或只填网购链接。</p>`);
      skus(); where(); if (src) loadOnsite().then(() => { if (!d.isConnected) return; where(); const id = stockItem[src.skus[0].id]; if (id) put($('#to-stock', d), html`<a class="lost" href="/manage#/stock/${id}">${icon('box')}看它的仓库：一共有几件、每场带了几件</a>`); }); pics($('#pi', d), p.images, Infinity, keep);
      // 什么时候上架
      const when = $('[name=when]', d), box = $('.sched', d);
      put(when, opts([['on', '现在上架'], ['at', '定时上架'], ['off', '先不上架']], p.when));
      const sched = () => { box.hidden = p.when !== 'at'; $('[data-k=save]', d).textContent = p.when === 'at' ? '定好了' : '保存'; if (p.when === 'at') put(box, html`<label>几点上架（北京时间）<input type="datetime-local" name="at" value="${p.at}" min="${bjText(Date.now())}"></label><span>${QUICK.map(([n], i) => html`<button type="button" data-k="quick" data-i="${i}">${typeof n === 'function' ? n() : n}</button>`)}</span>`); };
      sched(); when.addEventListener('change', () => { p.when = when.value; if (p.when === 'at' && !p.at) p.at = bjText(QUICK[1][1]()); keep(); sched(); });
      d.addEventListener('input', (e) => {
        const t = e.target, r = t.closest('[data-i]');
        if (r && t.dataset.n) { p.skus[r.dataset.i][t.dataset.n] = t.value; if (t.dataset.n === 'specName') where(); keep(); }
        if (t.dataset.s) { const k = p.skus[t.dataset.s]; k.stock[t.dataset.e2] = t.value; put($(`[data-tip="${t.dataset.s}-${t.dataset.e2}"]`, d), onsiteTip(t.dataset.e2, k.id, t.value)); keep(); }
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
      const skus = [], only = p.skus.length === 1; // 只有一种的不逼人填规格名
      for (const [i, s] of p.skus.entries()) {
        const at = (n) => `#skus [data-i="${i}"] [data-n=${n}]`, c = cents(s.price), stock = {};
        if (!s.specName.trim() && !only) return stop(d, at('specName'), '还没填规格名');
        if (Number.isNaN(c)) return stop(d, at('price'), '价格填数字，最多两位小数');
        for (const e of p.events) {
          const v = String(s.stock[e] ?? '').trim();
          if (v && !/^\d{1,6}$/.test(v)) return stop(d, `[data-s="${i}"][data-e2="${e}"]`, '网上还能订几件，填整数，留空为不限');
          if (!s.id || !src.at[e] || v !== String(s.was?.[e] ?? '')) stock[e] = v === '' ? null : Number(v); // 没动过库存就不传，避免覆盖刚卖掉的数量
        }
        skus.push({ ...(s.id ? { id: s.id } : {}), specName: s.specName.trim() || '默认', price: c, image: s.image || '', stock });
      }
      if (!/^\d{0,2}$/.test(String(p.limit).trim())) return stop(d, 'limit', '限购填 1 到 99，留空为不限');
      const onAt = p.when === 'at' ? bjTime(p.at) : 0;
      if (Number.isNaN(onAt)) return stop(d, 'at', '选一下几点上架');
      if (onAt && onAt <= Date.now()) return stop(d, 'at', '这个时间已经过了，选晚一点的');
      const offAt = p.offAt ? bjTime(p.offAt) : 0; if (Number.isNaN(offAt)) return stop(d, 'offAt', '下架时间不对'); if (offAt && offAt <= Date.now()) return stop(d, 'offAt', '下架时间已经过了，选晚一点的'); if (offAt && offAt <= onAt) return stop(d, 'offAt', '下架时间要晚于上架时间');
      if (p.when !== 'off' && skus.some((s) => s.price === 0) && !src?.skus.some((s) => s.price === 0) && !(await ask({ title: '价格是 0', body: '会显示为“无料”', ok: '就是无料', cancel: '去改价' }))) return false;
      const kept = src ? Object.keys(src.at).map(Number).filter((e) => !evs.some((x) => x.id === e)) : []; // 已结束的展会不在表单里，原样保留
      const body = { name: p.name, category: p.category, description: p.description, images: p.images, online: p.online, limit: Number(p.limit) || 0, status: p.when === 'on' ? 'on' : 'off', onAt, offAt, sort: src?.sort ?? Math.max(0, ...goods.list.map((x) => x.sort)) + 1, skus, events: [...p.events, ...kept], links: { taobao: p.taobao, pdd: p.pdd, booth: p.booth, amazon: p.amazon, other: p.other, otherName: p.otherName } };
      const { product } = await (src ? save409('/api/admin/products/' + src.id, { ...body, seen: p.seen }) : api('POST', '/api/admin/products', body));
      toast(product.onAt ? `已保存，${say(product.onAt)} 自动上架` : '已保存'); await loadProducts(); drawProducts();
      if (more) setTimeout(() => { location.hash = '#/products/copy-' + product.id; }, 60);
    },
    closed: () => { if (location.hash === mine && route().b) location.replace('#/products'); }, // 已经去了别处就不动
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
  if (skus.length === 1 && !skus[0].specName) skus[0].specName = '默认'; if (skus.some((s) => !s.specName || Number.isNaN(s.price))) return toast('先把规格和价格填好', true);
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
  'p-flat'() { flat = !flat; store.set('pFlat', flat); drawProducts(); },
  'p-fold'(b) { const g = b.dataset.g; if (shut.has(g)) shut.delete(g); else shut.add(g); store.set('pShut', [...shut]); drawProducts(); },
  'g-new'() { panel({ title: '新建分类', data: { value: '' }, body: (p) => field('分类名', input('value', p.value, 'maxlength="12" placeholder="例如 色纸"'), sel.size ? `勾着的 ${sel.size} 件会直接放进去` : '建好以后把商品拖进去。顾客在商店里也按它筛选'), saveText: '新建', async save(p) { const g = p.value.trim(); if (!g) { toast('起个名字', true); return false; } if (cats().includes(g) || blank.includes(g)) { toast('已经有这个分类了', true); return false; } flat = false; store.set('pFlat', false); shut.delete(g); if (sel.size) { const ids = [...sel]; await api('POST', '/api/admin/products/bulk', { ids, do: 'category', value: g }); sel.clear(); toast(`${ids.length} 件放进「${g}」了`); return void await again(); } blank = [g, ...blank]; store.set('pNew', blank); Object.assign(f, { q: '', event: '', show: '', sort: '' }); $('#pf').replaceChildren(); drawProducts(); toast('建好了，把商品拖进去'); } }); },
  async 'g-del'(b) { const g = b.dataset.g, ids = goods.list.filter((p) => groupOf(p) === g).map((p) => p.id); if (ids.length) { if (!(await ask({ title: `去掉分类「${g}」？`, body: `里面的 ${ids.length} 件变成未分类，商品都在`, ok: '去掉' }))) return; try { await api('POST', '/api/admin/products/bulk', { ids, do: 'category', value: '' }); } catch (e) { return fail(e); } } blank = blank.filter((x) => x !== g); store.set('pNew', blank); await again(); },
  'b-none'() { sel.clear(); marks(); },
  'b-do': (b) => busy(b, () => BULK[b.dataset.k]()),
  async 'g-move'(b) { const l = groups(goods.list), i = l.findIndex(([g]) => g === b.dataset.g), j = i + Number(b.dataset.d); if (!l[j]) return; [l[i], l[j]] = [l[j], l[i]]; try { await api('PUT', '/api/admin/products/order', { ids: l.flatMap(([, x]) => x.map((p) => p.id)) }); } catch (e) { fail(e); } await again(); },
  'g-name'(b) { const g = b.dataset.g, ids = goods.list.filter((p) => groupOf(p) === g).map((p) => p.id); panel({ title: g ? '改分类名' : '起个分类', data: { value: g }, body: (p) => field('分类', input('value', p.value, 'maxlength="12"'), `${ids.length} 件一起改。改成已有的名字就是合并，留空是不分类`), async save(p) { const v = p.value.trim(); if (blank.includes(g)) { blank = blank.map((x) => (x === g ? v : x)).filter(Boolean); store.set('pNew', blank); } if (ids.length) await api('POST', '/api/admin/products/bulk', { ids, do: 'category', value: v }); toast('改好了'); await again(); } }); },
  'p-tpl': (b) => busy(b, pickTpl),
  async 'p-toggle'(b) {
    const p = goods.list.find((x) => x.id === Number(b.dataset.id)), on = b.checked;
    if (on && p.onAt && !(await ask({ title: '现在就上架？', body: `原来定的是 ${say(p.onAt)}，现在上架后定时就取消了`, ok: '现在上架', cancel: '再等等' }))) { b.checked = false; return; }
    if (on && p.skus.some((s) => s.price === 0) && !(await ask({ title: '价格是 0', body: '会显示为“无料”', ok: '上架', cancel: '先改价' }))) { b.checked = false; return; }
    try { await api('PATCH', `/api/admin/products/${p.id}/status`, { status: on ? 'on' : 'off' }); p.status = on ? 'on' : 'off'; p.onAt = 0; if (on && p.offAt <= Date.now()) p.offAt = 0; drawProducts(); } catch (e) { b.checked = !on; fail(e); }
  },
  async 'p-bulk'() { const files = await chooseFiles(true); if (!files.length) return; const up = await uploadAll(files); if (up.length) await makeDrafts(up.map((x) => ({ name: x.name, image: x.url }))).catch(fail); },
};
