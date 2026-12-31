/* 公告：列表和写文章。编辑器有几百 KB，点开某一篇时才下载 */
import { $, html, icon, put, raw, when } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { article } from '/js/lib/article.js';
import { eachDay, eventDays, eventPlace, oneDay } from '/js/lib/goods.js';
import { facts, label, mark, stateOf, updates, eventDoc } from '/js/lib/news.js';
import { api, ctx, dayText, fail, field, input, loadEvents, none, opts, panel, popup, route, save, sw, view } from '/admin/js/core.js';
import { pickImages, pics } from '/admin/js/pics.js';

const TAGS = ['参展', '发售', '更新', '维护', '活动', '通知'];
const PROG = [['', '不标'], ['soon', '未开始'], ['on', '进行中'], ['done', '已完成'], ['changed', '有调整'], ['delayed', '延期'], ['off', '已取消']];
/** 展会空着就是按日期自动算 */
const progs = (e, v) => opts(PROG.map(([k, n]) => [k, k || !e ? n : `自动${stateOf({ event: e }) ? '（' + stateOf({ event: e })[1] + '）' : ''}`]), v || '');
const nameOf = (p) => p.title || p.event?.name || '';
const f = { q: '', tag: '', status: '', page: 1 }, SIZE = 20;
let list = [], cur = null, ed = null, dirtyAt = 0;
export const writing = () => !!cur?.changed && route().a === 'posts' && !!route().b;

/* ---------- 列表 ---------- */
export async function pagePosts(b) {
  stopEditor();
  if (b === 'tpls') return pageTpls();
  if (b) return write(b);
  put(view, html`<div class="head"><h1>公告</h1><button class="btn soft sm" data-act="shout">${icon('bell')}活动通知</button><a class="btn soft sm" href="#/posts/tpls">${icon('grid')}模板</a><a class="btn sm" href="#/posts/new">${icon('edit')}写公告</a></div><div class="filters" id="nf"></div><div id="nl"></div>`);
  $('#nl').onchange = async (e) => {
    const p = list.find((x) => x.id === e.target.dataset.prog); if (!p) return;
    const v = e.target.value;
    if (v === 'off' && p.event && !p.event.ended && !(await ask({ title: `「${nameOf(p)}」取消了？`, body: '这场会同时停止接单。已经下的单不会自动取消，要在订单里处理', ok: '标成已取消', danger: true }))) return draw();
    try { swap(p, (await api('PATCH', '/api/admin/posts/' + p.id, { state: v })).post); toast(p.status === 'on' ? '标好了，前台已更新' : '标好了，发布后看得到'); } catch (x) { fail(x); } draw();
  };
  $('#nf').oninput = (e) => { const k = e.target.dataset.r; if (k) { f[k] = e.target.value; f.page = 1; draw(); } };
  try { list = (await api('GET', '/api/admin/posts')).posts; } catch (e) { return fail(e); }
  if (route().a !== 'posts' || route().b) return;
  put($('#nf'), html`<input data-r="q" type="search" placeholder="搜索标题、内容" aria-label="搜索公告" value="${f.q}"><select data-r="tag" aria-label="分类">${opts([['', '全部分类'], ...[...new Set(list.map((p) => p.tag).filter(Boolean))].map((x) => [x, x])], f.tag)}</select><select data-r="status" aria-label="状态">${opts([['', '全部状态'], ['on', '已发布'], ['draft', '草稿']], f.status)}</select>`);
  draw();
}
const swap = (p, post) => Object.assign(p, post, { summary: p.summary });
function draw() {
  const k = f.q.trim().toLowerCase(), hit = list.filter((p) => (!k || (nameOf(p) + p.summary + (p.event?.name || '')).toLowerCase().includes(k)) && (!f.tag || p.tag === f.tag) && (!f.status || p.status === f.status)), pages = Math.max(1, Math.ceil(hit.length / SIZE));
  f.page = Math.min(f.page, pages);
  put($('#nl'), hit.length ? html`<div class="lines posts">${hit.slice((f.page - 1) * SIZE, f.page * SIZE).map((p) => html`<article class="line ${p.status}" data-id="${p.id}">${label(p)}<a href="#/posts/${p.id}"><b>${p.pin && html`<em>置顶</em>`}${nameOf(p)}</b><small>${p.event ? [eventDays(p.event) || '日期待定', eventPlace(p.event)].filter(Boolean).join('　') : p.summary || (p.url ? '点开跳到链接' : '只有标题')}</small></a><select class="prog-pick" data-prog="${p.id}" aria-label="进度标签：${nameOf(p)}" title="标题后面的标签，选了马上生效">${progs(p.event, p.state)}</select><time class="num">${p.date || '没填日期'}</time><span class="state">${p.status !== 'on' ? '草稿' : p.event?.status === 'off' ? '展会没显示' : '已发布'}</span>
    <span class="do"><button class="ico" data-act="n-say" data-id="${p.id}" aria-label="加一条更新" title="加一条更新">${icon('talk')}</button><button class="ico" data-act="n-flash" data-id="${p.id}" aria-pressed="${String(p.flash)}" aria-label="快讯" title="标成快讯：每一页顶上滚动显示">${icon('bell')}</button><button class="ico" data-act="n-pin" data-id="${p.id}" aria-pressed="${String(p.pin)}" aria-label="置顶" title="置顶">${icon('up')}</button><button class="ico" data-act="n-link" data-id="${p.id}" aria-label="复制网址" title="复制网址">${icon('link')}</button><button class="ico" data-act="n-copy" data-id="${p.id}" aria-label="复制一篇" title="复制一篇">${icon('copy')}</button>${p.event ? html`<button class="ico" data-act="n-hide" data-id="${p.id}" aria-label="${p.status === 'on' ? '撤下' : '发布'}" title="${p.status === 'on' ? '撤下，顾客看不到' : '发布'}">${icon(p.status === 'on' ? 'eye' : 'up')}</button>` : html`<button class="ico" data-act="n-del" data-id="${p.id}" aria-label="删除" title="删除">${icon('trash')}</button>`}</span></article>`)}</div>
    ${pages > 1 && html`<div class="pager"><button class="ico" data-act="n-page" data-d="-1" aria-label="上一页" ${raw(f.page <= 1 ? 'disabled' : '')}>${icon('left')}</button><span class="num">${f.page} / ${pages}</span><button class="ico" data-act="n-page" data-d="1" aria-label="下一页" ${raw(f.page >= pages ? 'disabled' : '')}>${icon('right')}</button></div>`}`
    : none(list.length ? '没有找到' : '还没有公告', !list.length && html`<p class="hint">参展、发售、维护都写在这里，可以排版、放图、放地图。</p><a class="btn" href="#/posts/new">写第一篇</a>`));
}

/* ---------- 起稿：几种常写的公告，先把架子搭好 ---------- */
const P = (...t) => ({ type: 'paragraph', content: t.filter(Boolean).map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x)) }), H = (t) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] }), B = (t) => ({ type: 'text', text: t, marks: [{ type: 'bold' }] });
const UL = (...l) => ({ type: 'bulletList', content: l.map((x) => ({ type: 'listItem', content: [P(x)] })) }), doc = (...content) => ({ type: 'doc', content });
const T = (head, ...rows) => ({ type: 'table', content: [head, ...rows].map((r, i) => ({ type: 'tableRow', content: r.map((c) => ({ type: i ? 'tableCell' : 'tableHeader', content: [c ? P(c) : { type: 'paragraph' }] })) })) });
const spot = (e) => (e?.place ? [{ type: 'place', attrs: { name: e.place, address: '', city: e.city } }] : []);
/** 每天不一样的写成“5月2日 A12，5月3日 B07” */
const per = (e, k) => { if (!e) return ''; const l = eachDay(e), all = new Set(l.map((x) => x[k])); return !e.days?.length || all.size < 2 ? l[0]?.[k] ?? e[k] : l.map((x) => `${oneDay(x.date)} ${x[k] || '待定'}`).join('，'); };
const spell = (e) => [`日期：${(e && eventDays(e)) || '【几月几日】'}`, `时间：${per(e, 'hours') || '【几点到几点】'}`, `摊位：${per(e, 'booth') || '【摊位号】'}`];
const START = {
  event: ['参展公告', (e) => ({ tag: '参展', title: e ? '' : '参展公告', body: doc(...(e ? eventDoc(e).content : [P('我们会参加 ', B('【展会名】'), '，欢迎来摊位玩。'), H('时间和地点'), UL(...spell()), H('怎么取货'), P('可以先在网站下单，到摊位报四位取件码，付款取货。')]), H('带什么来'), T(['制品', '价格', '备注'], ['【名称】', '¥', ''], ['', '', ''])) })],
  sale: ['发售公告', () => ({ tag: '发售', title: '新品发售', body: doc(P('【一句话介绍这次出什么】'), H('内容'), UL('【制品名】  ¥'), H('怎么买'), UL('现场：【哪一场】', '网购：【哪家店】【几月几日几点开售】'), H('说明'), P('')) })],
  maint: ['维护公告', () => ({ tag: '维护', state: 'soon', title: '网站维护通知', body: doc(P('网站会在下面的时间维护，期间打不开属于正常。'), T(['开始', '结束'], ['【几月几日 几点】', '【几月几日 几点】']), H('影响'), UL('维护时不能下单和修改订单', '已经下好的订单不受影响，到摊位报取件码照常取货'), P('提前完成会提前开放。')) })],
};
/* ---------- 模块：右边一排，拖进正文；手机上点「加模块」，插到光标后面 ---------- */
const near = () => { const l = ctx.events.filter((e) => !e.ended); return l.length === 1 ? l[0] : null; }; // 只有一场时，时间地点直接填好
const BLOCKS = {
  when: ['cal', '时间地点', () => { const e = near(); return [H('时间和地点'), UL(...spell(e)), ...spot(e)]; }],
  price: ['grid', '价格表', () => [H('带什么来'), T(['制品', '价格', '备注'], ['【名称】', '¥【价格】', ''], ['【名称】', '¥【价格】', ''])]],
  image: ['image', '图片'], place: ['pin', '地点地图'], button: ['link', '按钮链接'],
  pickup: ['slip', '怎么取货', () => [H('怎么取货'), { type: 'orderedList', content: ['在网站上选好要的，下单', '记下四位取件码', '到摊位报取件码，付款取货'].map((x) => ({ type: 'listItem', content: [P(x)] })) }]],
  online: ['home', '网购方式', () => [H('网购'), UL('店铺：【淘宝或拼多多店名】', '开售：【几月几日几点】', '发货：【什么时候发货】')]],
  plan: ['news', '时间安排', () => [H('时间安排'), T(['时间', '内容'], ['【几点】', '【做什么】'], ['【几点】', '【做什么】'])]],
  note: ['talk', '注意事项', () => [H('注意事项'), UL('【写一条】', '【写一条】')]],
  tip: ['bell', '提醒框', () => [{ type: 'blockquote', content: [P(B('提醒：'), '【要大家留意的事】')] }]],
  faq: ['talk', '问和答', () => [{ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '问：【问题】' }] }, P('答：【回答】')]],
  thanks: ['heart', '结尾', () => [{ type: 'horizontalRule' }, { type: 'paragraph', attrs: { align: 'center' }, content: [{ type: 'text', text: '【几月几日】，摊位见！' }] }]],
};
const mods = () => html`${Object.entries(BLOCKS).map(([k, [i, n]]) => html`<button type="button" draggable="true" data-act="n-mod" data-k="${k}">${icon(i)}<span>${n}</span></button>`)}`;
async function addBlock(k, at) {
  const e = ed; if (!e) return;
  if (k === 'image') { const l = await pickImages(); if (l.length && ed === e) e.kit.insert(l.map((src) => ({ type: 'image', attrs: { src } })), at); return; }
  if (k === 'place') return askPlace(null, at);
  if (k === 'button') return askButton(null, at);
  e.kit.insert(BLOCKS[k][2](), at);
}
// 点工具条时光标留在正文里：Safari 点按钮会把焦点抢走，接着打的字就不知道去哪了
document.addEventListener('mousedown', (e) => { if (e.target.closest?.('.tools-ed button')) e.preventDefault(); });
let held = ''; // 正在拖的模块。Safari 放手时读不到自定义的拖拽数据，自己记着最稳
document.addEventListener('dragstart', (e) => { const b = e.target.closest?.('[data-act=n-mod]'); if (b) { held = b.dataset.k; e.dataTransfer.setData('text/x-block', held); e.dataTransfer.effectAllowed = 'copy'; b.classList.add('gone-to'); } });
document.addEventListener('dragend', (e) => { held = ''; e.target.classList?.remove('gone-to'); });
function askButton(had, at) {
  const e = ed;
  panel({ title: '按钮', data: { text: had?.text || '', href: had?.href || '' }, body: (p) => html`${field('按钮上的字', input('text', p.text, 'maxlength="20" placeholder="去淘宝看看"'))}${field('点了打开哪个网址', input('href', p.href, 'inputmode="url" placeholder="https://"'))}`, saveText: '确定',
    save(p) { const m = /https?:\/\/\S+/i.exec(p.href.trim()) || (/^[\w-]+(\.[\w-]+)+/.test(p.href.trim()) ? ['https://' + p.href.trim()] : null); if (!p.text.trim() || !m) { toast(p.text.trim() ? '网址要以 https:// 开头' : '写一下按钮上的字', true); return false; } const v = { text: p.text.trim(), href: m[0].replace(/^http:/i, 'https:') }; if (had) e.kit.set(at, v); else e.kit.insert([{ type: 'button', attrs: v }], at); } });
}

/* 自己的模板。里面写了【展会名】【几月几日】【几点到几点】【摊位号】【场馆】【城市】的，用的时候按选的那一场自动填上 */
let tpls = [];
const loadTpls = async () => { tpls = (await api('GET', '/api/admin/post-templates')).templates; };
const FILL = { 展会名: (e) => e.name, 几月几日: (e) => eventDays(e), 几点到几点: (e) => per(e, 'hours'), 摊位号: (e) => per(e, 'booth'), 场馆: (e) => per(e, 'place'), 城市: (e) => e.city };
const fill = (v, e) => (e ? JSON.parse(JSON.stringify(v), (k, x) => (typeof x === 'string' ? x.replace(/【(.+?)】/g, (m, n) => FILL[n]?.(e) || m) : x)) : v);
const needs = (v) => new RegExp(`【(${Object.keys(FILL).join('|')})】`).test(JSON.stringify(v));
const starter = (k) => (START[k] ? { name: START[k][0], ask: k === 'event', make: START[k][1] } : (() => { const t = tpls.find((x) => x.id === k); return t && { name: t.name, ask: needs([t.title, t.body]), make: (e) => fill({ tag: t.tag, title: t.title, body: t.body }, e) }; })());
async function pageTpls() {
  try { await loadTpls(); } catch (e) { return fail(e); }
  if (route().b !== 'tpls') return;
  const card = (k, name, own, d) => html`<article class="line on" data-k="${k}"><a href="#/posts/${own ? 'tpl-' + k : 'tpl-new-' + k}"><b>${name}</b><small>${d.title || '没写标题'}</small></a><span class="state">${own ? '自己的' : '自带'}</span><span class="do"><a class="btn sm" href="#/posts/new-${k}">用它写</a>${own ? html`<a class="ico" href="#/posts/tpl-${k}" aria-label="修改" title="修改">${icon('edit')}</a>` : ''}<a class="ico" href="#/posts/tpl-new-${k}" aria-label="复制成新模板" title="复制成新模板">${icon('copy')}</a>${own ? html`<button class="ico" data-act="t-del" data-id="${k}" aria-label="删除" title="删除">${icon('trash')}</button>` : ''}</span></article>`;
  put(view, html`<div class="head"><a class="ico" href="#/posts" aria-label="返回公告列表">${icon('left')}</a><h1>公告模板</h1><a class="btn sm" href="#/posts/tpl-new">${icon('plus')}新建模板</a></div><p class="hint">常写的公告先把样子排好，下次点一下就能接着写。自带的不能改，复制一份就成了自己的。</p><div class="lines posts tpl-l">${tpls.map((t) => card(t.id, t.name, true, t))}${Object.entries(START).map(([k, [n, make]]) => card(k, n, false, make()))}</div>`);
}
/** 写模板：和写公告同一个编辑器，存到模板里 */
async function writeTpl(id) {
  try { await Promise.all([loadTpls(), loadEvents()]); } catch (e) { fail(e); return void location.replace('#/posts/tpls'); }
  if (route().b !== id) return;
  const mine = /^tpl-([0-9a-f]{8})$/.exec(id)?.[1], from = id.startsWith('tpl-new-') ? starter(id.slice(8)) : null, t = tpls.find((x) => x.id === mine);
  if (mine && !t) return void location.replace('#/posts/tpls');
  const v = t || (from ? { name: from.name + ' 副本', ...from.make() } : { name: '', title: '', tag: '', body: null }), saved = store.get('draft:post:' + id);
  cur = { id: mine || '', tpl: id, status: 'draft', data: { name: v.name, title: v.title, tag: v.tag, body: v.body, ...saved }, changed: !!saved }; delete cur.data.seen;
  const d = cur.data;
  put(view, html`<div class="head"><a class="ico" href="#/posts/tpls" aria-label="返回模板">${icon('left')}</a><h1>${mine ? '改模板' : '新建模板'}</h1><span class="mute" id="nstate">${saved ? '有没保存的内容' : ''}</span><span class="acts"><button class="btn soft sm" data-act="n-clear">${icon('trash')}清空重写</button><button class="btn soft sm" data-act="n-see">${icon('eye')}预览</button><button class="btn sm" data-act="t-save">保存模板</button></span></div>
    <div class="desk"><section class="paper-in"><input class="big" name="title" maxlength="80" placeholder="公告标题" aria-label="公告标题" value="${d.title}"><div class="tools-ed" role="toolbar" aria-label="排版"></div><div id="ed"></div></section>
      <aside><section class="box mods-box"><h2>模块</h2><p class="hint">拖进正文，或者点一下</p><div class="mods">${mods()}</div></section><section class="box">${field('模板名', input('name', d.name, 'maxlength="20" placeholder="例如 通贩公告"'))}${field('分类', input('tag', d.tag, 'maxlength="6" list="ntags" placeholder="例如 参展"'))}<datalist id="ntags">${TAGS.map((x) => html`<option value="${x}">`)}</datalist><div class="f">自动填的格子<p class="hint">点一下插到光标处。用这个模板时选一场展会，会换成那一场的内容。</p><div class="why">${Object.keys(FILL).map((k) => html`<button class="btn soft sm" data-act="t-fill" data-k="${k}">${k}</button>`)}</div></div></section></aside></div>`);
  $('.desk').addEventListener('input', (e) => { const x = e.target; if (!x.name || !(x.name in d)) return; d[x.name] = x.value; touch(); });
  tools(); await mount();
}
/* ---------- 写 ---------- */
const key = () => 'draft:post:' + (cur.tpl || cur.id || 'new');
/** 草稿存在这台设备上。清空了的就不留 */
function stash() { dirtyAt = 0; if (!cur?.changed) return; if (!cur.id && empty(cur.data)) store.del(key()); else store.set(key(), { ...cur.data, seen: cur.seen }); }
function touch() { cur.changed = true; clearTimeout(dirtyAt); dirtyAt = setTimeout(stash, 400); $('#nstate')?.replaceChildren('没保存'); }
function stopEditor() { if (dirtyAt) { clearTimeout(dirtyAt); stash(); } ed?.destroy(); // 刚打的几个字还没来得及存就翻走了，补存一次
  ed = null; cur = null; }
async function write(id) {
  if (id.startsWith('tpl-')) return writeTpl(id);
  const start = /^new-(\w+)$/.exec(id)?.[1]; if (start) id = 'new';
  let p = { title: '', tag: '', date: dayText(Date.now()), cover: '', url: '', pin: false, status: 'draft', body: null, state: '', eventId: 0, flash: false };
  try { if (id !== 'new') p = (await api('GET', '/api/admin/posts/' + id)).post; await Promise.all([loadEvents(), loadTpls()]); } catch (e) { fail(e); return void location.replace('#/posts'); }
  if (route().b !== (start ? 'new-' + start : id)) return;
  const saved = store.get('draft:post:' + id), { updatedAt, id: pid, event, log, touched, bumped, ...data } = p;
  if (event && !touched && !event.ended && !data.body) data.body = eventDoc(event); // 还没人动过的：把顾客现在看到的那份摆出来，直接改
  cur = { id: pid || '', seen: saved?.seen ?? updatedAt, status: p.status, data: saved ? { ...data, ...saved } : data, changed: !!saved, log: log || [], was: p.state }; delete cur.data.seen;
  const d = cur.data;
  put(view, html`<div class="head"><a class="ico" href="#/posts" aria-label="返回公告列表">${icon('left')}</a><h1>${pid ? '改公告' : '写公告'}</h1><span class="mute" id="nstate">${saved ? '有没保存的内容' : ''}</span><span class="acts"><button class="btn soft sm" data-act="n-clear">${icon('trash')}清空重写</button><button class="btn soft sm" data-act="n-see">${icon('eye')}预览</button><button class="btn soft sm" data-act="n-save" data-s="draft">${p.status === 'on' ? '撤下，存草稿' : '存草稿'}</button><button class="btn sm" data-act="n-save" data-s="on">${p.status === 'on' ? '保存' : '发布'}</button></span></div>
    <div class="desk"><section class="paper-in">${!pid && !saved && html`<div class="starts"><span>套个模板</span>${[...tpls.map((t) => [t.id, t.name]), ...Object.entries(START).map(([k, [n]]) => [k, n])].map(([k, n]) => html`<button class="btn soft sm" data-act="n-start" data-k="${k}">${n}</button>`)}<a class="btn soft sm" href="#/posts/tpl-new">${icon('plus')}新建模板</a></div>`}
      <input class="big" name="title" maxlength="80" placeholder="标题" aria-label="标题" value="${d.title}"><div id="nev"></div><div class="tools-ed" role="toolbar" aria-label="排版"></div><div id="ed"></div></section>
      <aside><section class="box" id="nprog"></section><section class="box mods-box"><h2>模块</h2><p class="hint">拖进正文，或者点一下</p><div class="mods">${mods()}</div></section><section class="box">${field('分类', input('tag', d.tag, 'maxlength="6" list="ntags" placeholder="例如 参展"'))}<datalist id="ntags">${TAGS.map((x) => html`<option value="${x}">`)}</datalist>${field('日期', input('date', d.date, 'type="date"'))}<div class="f">封面（选填）<div id="cv" class="fit"></div></div>${field('链接（选填）', input('url', d.url, 'inputmode="url" placeholder="https://"'), '文章末尾会多一个“打开链接”按钮')}<div class="f">${sw('pin', d.pin, '置顶')}</div><div class="f">${sw('flash', d.flash, '标成快讯')}<small>每一页顶上滚动显示 BREAKING NEWS，标题也会闪。挂七天自己下来，标成已完成马上下来</small></div><button class="btn soft sm" data-act="t-keep">${icon('save')}存成模板</button></section></aside></div>`);
  drawCover(); drawEvent();
  $('.desk').addEventListener('input', (e) => { const t = e.target; if (!t.name || !(t.name in d)) return; d[t.name] = t.type === 'checkbox' ? t.checked : t.name === 'eventId' ? Number(t.value) : t.value; if (t.name === 'eventId') drawEvent(); touch(); });
  tools();
  await mount();
  if (start) { history.replaceState(null, '', '#/posts/new'); if (starter(start)) return postActs['n-start']({ dataset: { k: start } }); }
  if (saved) toast('已恢复上次没保存的内容', false, { label: '丢弃', run: () => { cur.changed = false; store.del('draft:post:' + id); stopEditor(); write(id); } });
}
const eventNow = () => ctx.events.find((e) => e.id === cur?.data.eventId);
/** 连着展会的公告：正文上面有一块资料，跟着展会自动变；右边是进度标签和更新记录 */
function drawEvent() {
  const e = eventNow(), d = cur.data; if (!$('#nev')) return;
  $('[name=title]').placeholder = e ? `${e.name}（不填就用展会名）` : '标题';
  put($('#nev'), e && html`<div class="from-ev">${facts(e)}<p class="hint">这一块自动显示在公告最上面，展会改了它就跟着变。<a href="#/events/${e.id}">改日期、摊位、时间</a></p></div>`);
  put($('#nprog'), html`<h2>进度和更新</h2>${field('标题后面的标签', html`<select name="state">${progs(e, d.state)}</select>`)}${field('对应哪场展会', html`<select name="eventId">${opts([[0, '不对应'], ...ctx.events.filter((x) => !x.ended || x.id === d.eventId).map((x) => [x.id, x.name])], d.eventId)}</select>`)}${cur.id && html`<button class="btn soft sm" data-act="n-say" data-id="${cur.id}">${icon('talk')}加一条更新</button>${cur.log.length > 0 && html`<div class="had">${updates(cur.log)}<button class="btn soft sm" data-act="n-unsay">删掉写错的</button></div>`}`}`);
}
function drawCover() { const el = $('#cv'), d = cur?.data; if (!el) return; const l = d.cover ? [d.cover] : []; pics(el, l, 1, () => { d.cover = l[0] || ''; touch(); }); }
async function mount() {
  const at = $('#ed'), mine = cur;
  try {
    const { createEditor } = await import('/admin/js/vendor/editor.js');
    if (cur !== mine || !at.isConnected) return;
    ed = createEditor({ element: at, content: cur.data.body, placeholder: '从这里开始写，或者把右边的模块拖进来。也可以直接从 Word、网页粘贴', held: () => held, onBlock: addBlock, onEdit: (kind, attrs, pos) => (kind === 'place' ? askPlace : askButton)(attrs, pos), onChange: (v) => { cur.data.body = v; touch(); }, onState: marks });
    marks(ed);
  } catch (e) { put(at, html`<p class="warnbox">编辑器没加载出来，刷新再试。写好的内容还在。</p>`); console.error(e); }
}
const BTN = [['bold', '粗', '加粗'], ['italic', '斜', '斜体'], ['underline', '下', '下划线'], ['strike', '删', '删除线'], 0, ['h2', '大标题'], ['h3', '小标题'], 0, ['rose', '', '红字'], ['blue', '', '蓝字'], ['gold', '', '金字'], ['mute', '', '灰字'], 0, ['center', '居中'], ['right', '靠右'], 0, ['bulletList', '• 列表'], ['orderedList', '1. 列表'], ['blockquote', '引用'], ['hr', '分隔线'], 0, ['link', icon('link'), '链接'], ['image', icon('image'), '插入图片'], ['place', icon('pin'), '插入地点，带地图按钮'], ['table', '表格']];
function tools() {
  put($('.tools-ed'), html`<button class="add-mod" data-act="n-mods">${icon('plus')}加模块</button><button class="next-hole" data-act="n-ed" data-c="next" hidden></button><button data-act="n-ed" data-c="undo" aria-label="撤销" title="撤销">${icon('undo')}</button><i></i>${BTN.map((b) => (b ? html`<button data-act="n-ed" data-c="${b[0]}" ${raw(b[2] ? `aria-label="${b[2]}" title="${b[2]}"` : '')} class="k-${b[0]}">${b[1]}</button>` : html`<i></i>`))}<i></i><button data-act="n-ed" data-c="blkUp" aria-label="整块上移" title="整块上移">${icon('up')}</button><button data-act="n-ed" data-c="blkDown" aria-label="整块下移" title="整块下移"><span class="flip">${icon('up')}</span></button><button data-act="n-ed" data-c="blkDel" aria-label="删掉这一块" title="删掉这一块">${icon('trash')}</button><span id="tbl" hidden><button data-act="n-ed" data-c="rowAdd">加一行</button><button data-act="n-ed" data-c="colAdd">加一列</button><button data-act="n-ed" data-c="rowDel">删这行</button><button data-act="n-ed" data-c="colDel">删这列</button><button data-act="n-ed" data-c="tableDel">删表格</button></span>`);
}
const isOn = (e, c) => (c === 'h2' ? e.isActive('heading', { level: 2 }) : c === 'h3' ? e.isActive('heading', { level: 3 }) : ['rose', 'blue', 'gold', 'mute'].includes(c) ? e.isActive('tint', { color: c }) : ['center', 'right'].includes(c) ? e.isActive({ align: c }) : e.isActive(c));
function marks(e) { for (const b of document.querySelectorAll('.tools-ed [data-c]')) b.setAttribute('aria-pressed', String(isOn(e, b.dataset.c))); const t = $('#tbl'); if (t) t.hidden = !e.isActive('table'); const h = $('.next-hole'), n = e.kit?.holes() || 0; if (h) { h.hidden = !n; h.textContent = `还有 ${n} 处要填`; } }
function askLink() {
  const e = ed, had = e.getAttributes('link').href || '', { empty } = e.state.selection;
  panel({ title: '链接', data: { href: had, text: '' }, body: (p) => html`${field('网址', input('href', p.href, 'inputmode="url" placeholder="https://"'))}${empty && !had && field('显示的字', input('text', '', 'maxlength="80"'))}`, foot: had ? html`<button class="btn soft" data-k="un">去掉链接</button>` : '', saveText: '确定',
    setup(d) { d.addEventListener('click', (x) => { if (x.target.closest('[data-k=un]')) { e.chain().focus().extendMarkRange('link').unsetLink().run(); d.close(); } }); },
    save(p) {
      const m = /https?:\/\/\S+/i.exec(p.href.trim()) || (/^[\w-]+(\.[\w-]+)+/.test(p.href.trim()) ? ['https://' + p.href.trim()] : null);
      if (!m) { toast('网址要以 https:// 开头', true); return false; }
      const href = m[0].replace(/^http:/i, 'https:');
      if (empty && !had) e.chain().focus().insertContent({ type: 'text', text: p.text.trim() || href, marks: [{ type: 'link', attrs: { href } }] }).run(); else e.chain().focus().extendMarkRange('link').setLink({ href }).run();
    } });
}
function askPlace(had, pos) {
  const e = ed, at = ctx.events.filter((x) => x.place);
  panel({ title: had ? '改地点' : '插入地点', data: { name: '', address: '', city: '', ...had }, body: (p) => html`<p class="hint">顾客会看到一张地点卡片，点一下就在高德、百度或 Google 地图里打开。场馆平面图用“插入图片”放。</p>${at.length > 0 && html`<div class="why">${at.map((x) => html`<button type="button" class="btn soft sm" data-ev="${x.id}">${x.name}</button>`)}</div>`}${field('地点', input('name', p.name, 'maxlength="60" placeholder="国家会展中心（上海）"'))}<div class="two">${field('城市', input('city', p.city, 'maxlength="20" placeholder="上海"'))}${field('地址（选填）', input('address', p.address, 'maxlength="120" placeholder="崧泽大道 333 号"'))}</div>`, saveText: had ? '确定' : '插入',
    setup(d, p) { d.addEventListener('click', (x) => { const v = ctx.events.find((y) => String(y.id) === x.target.closest('[data-ev]')?.dataset.ev); if (v) { Object.assign(p, { name: v.place, city: v.city }); $('[name=name]', d).value = v.place; $('[name=city]', d).value = v.city; } }); },
    save(p) { if (!p.name.trim()) { toast('填一下地点', true); return false; } const v = { name: p.name.trim(), address: p.address.trim(), city: p.city.trim() }; if (had) e.kit.set(pos, v); else e.kit.insert([{ type: 'place', attrs: v }], pos); } });
}
const CMD = {
  h2: (c) => c.toggleHeading({ level: 2 }), h3: (c) => c.toggleHeading({ level: 3 }), hr: (c) => c.setHorizontalRule(), undo: (c) => c.undo(), table: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
  rowAdd: (c) => c.addRowAfter(), colAdd: (c) => c.addColumnAfter(), rowDel: (c) => c.deleteRow(), colDel: (c) => c.deleteColumn(), tableDel: (c) => c.deleteTable(),
  bold: (c) => c.toggleBold(), italic: (c) => c.toggleItalic(), underline: (c) => c.toggleUnderline(), strike: (c) => c.toggleStrike(), bulletList: (c) => c.toggleBulletList(), orderedList: (c) => c.toggleOrderedList(), blockquote: (c) => c.toggleBlockquote(),
};
const byId = (b) => list.find((p) => p.id === b.dataset.id), url = (p) => `${location.origin}/news?id=${p.id}`;
const empty = (d) => !d.title.trim() && !d.body;
export const postActs = {
  async 'n-ed'(b) {
    const k = b.dataset.c;
    if (!ed) return;
    if (k === 'link') return askLink();
    if (k === 'place' || k === 'image') return addBlock(k);
    if (k === 'next') return void ed.kit.next();
    if (k === 'blkUp' || k === 'blkDown') { if (!ed.kit.shift(k === 'blkUp' ? -1 : 1)) toast(k === 'blkUp' ? '已经在最上面' : '已经在最下面'); return; }
    if (k === 'blkDel') return ed.kit.drop();
    if (['rose', 'blue', 'gold', 'mute'].includes(k)) return void ed.chain().focus().setTint(isOn(ed, k) ? '' : k).run();
    if (['center', 'right'].includes(k)) return void ed.chain().focus().setAlign(isOn(ed, k) ? null : k).run();
    CMD[k](ed.chain().focus()).run();
  },
  async 'n-start'(b) {
    const t = starter(b.dataset.k), make = t?.make; if (!t) return;
    const live = ctx.events.filter((e) => !e.ended), use = async (e) => {
      if (e && ['参展', '展会'].includes(make(e).tag) && cur.data.eventId !== e.id) { // 每场只有一条公告。已经写过的去改那条，没动过的直接接着写
        const mine = cur; if (e.post && e.post !== cur.id) { try { const { post } = await api('GET', '/api/admin/posts/' + e.post); if (cur !== mine) return; if (post.touched) { if (await ask({ title: `「${e.name}」已经有公告了`, body: '一场展会一条公告，去改那一条就行', ok: '去改那条', cancel: '留在这里' })) location.hash = '#/posts/' + e.post; return; } } catch (x) { return fail(x); } }
        cur.data.eventId = e.id;
      }
      const v = make(e); Object.assign(cur.data, { title: v.title, tag: v.tag, body: v.body }); $('[name=title]').value = v.title; $('[name=tag]').value = v.tag; ed?.commands.setContent(v.body); if (v.state) cur.data.state = v.state; drawEvent(); touch();
    };
    if (!empty(cur.data) && !(await ask({ title: '换成这个模板？', body: '现在写的会被替换', ok: '替换', danger: true }))) return;
    if (!t.ask || !live.length) return use();
    if (live.length === 1) return use(live[0]);
    const d = popup('doc', html`<h2>哪一场</h2><div class="why">${live.map((e) => html`<button class="btn soft" data-ev="${e.id}">${e.name}</button>`)}</div>`);
    d.addEventListener('click', (x) => { const e = live.find((y) => String(y.id) === x.target.closest('[data-ev]')?.dataset.ev); if (e) { d.close(); use(e); } });
  },
  'n-mod'(b) { const d = b.closest('dialog'); d?.close(); addBlock(b.dataset.k); },
  'n-mods'() { popup('doc mods-pop', html`<h2>加模块</h2><p class="hint">点一下，加到光标后面</p><div class="mods">${mods()}</div>`); },
  /** 标题、分类、正文、封面、链接全部清掉；日期和置顶留着。能撤销 */
  async 'n-clear'() {
    const d = cur.data; if (empty(d) && !d.tag && !d.cover && !d.url) return toast('已经是空的');
    if (!(await ask({ title: '清空重写？', body: cur.status === 'on' ? '顾客看到的那一篇先不变，保存之后才换' : '标题和正文都会清掉', ok: '清空', danger: true }))) return;
    const mine = cur, old = structuredClone(d), set = (v) => { if (cur !== mine) return; Object.assign(d, v); for (const n of ['title', 'tag', 'url']) { const x = $(`.desk [name=${n}]`); if (x) x.value = d[n] || ''; } ed?.commands.setContent(d.body || { type: 'doc', content: [{ type: 'paragraph' }] }); drawCover(); touch(); };
    set({ title: '', tag: '', body: null, ...('cover' in d && { cover: '', url: '' }) }); $('.desk [name=title]').focus();
    toast('已清空', false, { label: '撤销', run: () => set(old) });
  },
  't-fill'(b) { ed?.chain().focus().insertContent(`【${b.dataset.k}】`).run(); },
  't-save': (b) => busy(b, async () => {
    const d = cur.data, was = cur;
    if (!d.name.trim()) { $('[name=name]').focus(); return toast('给模板起个名字', true); }
    try { const k = key(); await api(was.id ? 'PUT' : 'POST', '/api/admin/post-templates' + (was.id ? '/' + was.id : ''), d); store.del(k); if (cur === was) { cur.changed = false; clearTimeout(dirtyAt); dirtyAt = 0; } toast('模板已保存'); location.hash = '#/posts/tpls'; } catch (e) { fail(e); }
  }),
  /** 正在写的这篇存成模板 */
  't-keep'() { const d = cur.data; if (empty(d)) return toast('先写点内容', true); panel({ title: '存成模板', data: { name: d.title.slice(0, 20) }, body: (p) => field('模板名', input('name', p.name, 'maxlength="20"')), saveText: '保存', async save(p) { if (!p.name.trim()) { toast('给模板起个名字', true); return false; } await api('POST', '/api/admin/post-templates', { name: p.name, title: d.title, tag: d.tag, body: d.body }); toast('存好了，下次写公告时在最上面'); } }); },
  async 't-del'(b) { const t = tpls.find((x) => x.id === b.dataset.id); if (!(await ask({ title: `删除模板「${t.name}」？`, body: '用它写过的公告不受影响', ok: '删除', danger: true }))) return; try { await api('DELETE', '/api/admin/post-templates/' + t.id); store.del('draft:post:tpl-' + t.id); toast('已删除'); pageTpls(); } catch (e) { fail(e); } },
  'n-see'() { const d = cur.data; popup('doc notice-pop see', html`<p class="meta">${label(d)}<time>${d.date || ''}</time>${mark({ ...d, event: eventNow() })}</p><h2>${d.title || eventNow()?.name || '没写标题'}</h2>${eventNow() && facts(eventNow())}${updates(cur.log)}${article(d.body)}`); },
  'n-save': (b) => busy(b, async () => {
    const d = { ...cur.data, status: b.dataset.s }, was = cur;
    if (!d.title.trim() && !d.eventId) { $('[name=title]').focus(); return toast('还没写标题', true); }
    if (d.state === 'off' && d.eventId && was.was !== 'off' && !(await ask({ title: '这场取消了？', body: '保存后这场会同时停止接单。已经下的单不会自动取消，要在订单里处理', ok: '保存', danger: true }))) return;
    if (b.dataset.s === 'on' && /【[^】]*】/.test(d.title + JSON.stringify(d.body || '')) && !(await ask({ title: '还有【】没填', body: '模板里带【】的地方要换成你的内容', ok: '就这样发', cancel: '去填' }))) return;
    try {
      const k = key(), { post } = await (was.id ? save('/api/admin/posts/' + was.id, { ...d, seen: was.seen }) : api('POST', '/api/admin/posts', d));
      store.del(k); if (cur !== was) return;
      cur.changed = false; clearTimeout(dirtyAt); dirtyAt = 0;
      if (post.status === 'on') { toast(was.status === 'on' ? '已保存，前台已更新' : '已发布', false, { label: '去看看', run: () => open(url(post), '_blank') }); location.hash = '#/posts'; } else { toast('已存成草稿，顾客看不到'); if (!was.id) location.replace('#/posts/' + post.id); else { Object.assign(cur, { seen: post.updatedAt, status: 'draft', log: post.log, was: post.state }); drawEvent(); $('#nstate').replaceChildren('已保存 ' + when(Date.now()).slice(11)); } }
    } catch (e) { if (e.code === 'EVENT_HAS_POST') { toast('这场展会已经有公告了。去改那一条，或者把「对应哪场展会」改成不对应', true); return; } if (e.stale) { store.del(key()); write(was.id); } fail(e); }
  }),
  'n-page'(b) { f.page += Number(b.dataset.d); draw(); scrollTo(0, 0); },
  async 'n-pin'(b) { const p = byId(b); try { Object.assign(p, (await api('PATCH', '/api/admin/posts/' + p.id, { pin: !p.pin })).post, { summary: p.summary }); list = (await api('GET', '/api/admin/posts')).posts; draw(); toast(p.pin ? '已置顶' : '已取消置顶'); } catch (e) { fail(e); } },
  'n-link'(b) { const p = byId(b); copy(url(p), p.status === 'on' ? '网址已复制' : '网址已复制，发布后才打得开'); },
  'n-copy': (b) => busy(b, async () => { try { const { post: { id, updatedAt, event, eventId, state, log, flash, ...p } } = await api('GET', '/api/admin/posts/' + b.dataset.id), r = await api('POST', '/api/admin/posts', { ...p, title: [...(p.title || event?.name || '')].slice(0, 76).join('') + ' 副本', date: dayText(Date.now()), pin: false, status: 'draft' }); location.hash = '#/posts/' + r.post.id; toast('已复制成草稿'); } catch (e) { fail(e); } }),
  async 'n-flash'(b) { const p = byId(b), on = !p.flash; try { await api('PATCH', '/api/admin/posts/' + p.id, { flash: on }); list = (await api('GET', '/api/admin/posts')).posts; draw(); toast(!on ? '不再是快讯了' : p.status === 'on' ? '已标成快讯，每一页顶上都看得到' : '已标成快讯，发布后开始显示'); } catch (e) { fail(e); } },
  async 'n-hide'(b) { const p = byId(b), on = p.status !== 'on'; try { swap(p, (await api('PATCH', '/api/admin/posts/' + p.id, { status: on ? 'on' : 'draft' })).post); draw(); toast(on ? '已发布' : '已撤下，顾客看不到。展会照常能下单'); } catch (e) { fail(e); } },
  /** 加一条更新：不用打开整篇，发出去这条公告会排到前面 */
  'n-say'(b) {
    const id = b.dataset.id, mine = cur, p = mine ? { ...mine.data, event: eventNow() } : byId(b);
    panel({ title: '加一条更新', data: { text: '', state: p.state || '' }, draft: 'say:' + id, saveText: p.status === 'on' ? '发出去' : '保存',
      body: (d) => html`<p class="hint">${nameOf(p)}</p>${field('改了什么、有什么新消息', html`<textarea name="text" maxlength="200" placeholder="例如 5 月 3 日摊位换到 B07，时间不变">${d.text}</textarea>`, '带时间显示在公告最上面，原来的正文不动。这条公告会排到前面')}${field('标题后面的标签', html`<select name="state">${progs(p.event, d.state)}</select>`)}`,
      async save(d, el) {
        if (!d.text.trim()) { toast('写一句更新了什么', true); $('textarea', el).focus(); return false; }
        const { post } = await api('POST', `/api/admin/posts/${id}/log`, d); toast(post.status === 'on' ? '已更新，前台看得到了' : '已记下，发布后看得到');
        if (mine) { if (cur === mine) { Object.assign(cur, { seen: post.updatedAt, log: post.log, was: post.state }); cur.data.state = post.state; if (cur.changed) stash(); drawEvent(); } } else if (route().a === 'posts' && !route().b) { list = (await api('GET', '/api/admin/posts')).posts; draw(); }
      } });
  },
  'n-unsay'() {
    const mine = cur, d = popup('doc', html`<h2>删掉哪一条</h2><div class="dellog">${[...cur.log].reverse().map((x) => html`<div>${updates([x])}<button class="ico" data-at="${x.at}" aria-label="删除" title="删除">${icon('trash')}</button></div>`)}</div>`);
    d.addEventListener('click', async (e) => { const b = e.target.closest('[data-at]'); if (!b) return; try { const { post } = await api('DELETE', `/api/admin/posts/${mine.id}/log/${b.dataset.at}`); b.parentElement.remove(); if (cur === mine) { Object.assign(cur, { seen: post.updatedAt, log: post.log }); if (cur.changed) stash(); drawEvent(); } toast('已删除'); if (!post.log.length) d.close(); } catch (x) { fail(x); } });
  },
  async 'n-del'(b) { const p = byId(b); if (!(await ask({ title: `删除「${p.title}」？`, body: '不能恢复。只想先不显示，可以改成草稿', ok: '删除', danger: true }))) return; try { await api('DELETE', '/api/admin/posts/' + p.id); store.del('draft:post:' + p.id); list = list.filter((x) => x !== p); draw(); toast('已删除'); } catch (e) { fail(e); } },
};
