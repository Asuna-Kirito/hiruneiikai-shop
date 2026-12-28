/* 公告：列表和写文章。编辑器有几百 KB，点开某一篇时才下载 */
import { $, html, icon, put, raw, when } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { article } from '/js/lib/article.js';
import { eventDays } from '/js/lib/goods.js';
import { label } from '/js/lib/news.js';
import { api, ctx, dayText, fail, field, input, loadEvents, none, opts, panel, popup, route, save, sw, view } from '/admin/js/core.js';
import { pickImages, pics } from '/admin/js/pics.js';

const TAGS = ['参展', '发售', '更新', '维护', '活动', '通知'];
const f = { q: '', tag: '', status: '', page: 1 }, SIZE = 20;
let list = [], cur = null, ed = null, dirtyAt = 0;
export const writing = () => !!cur?.changed && route().a === 'posts' && !!route().b;

/* ---------- 列表 ---------- */
export async function pagePosts(b) {
  stopEditor();
  if (b) return write(b);
  put(view, html`<div class="head"><h1>公告</h1><a class="btn sm" href="#/posts/new">${icon('edit')}写公告</a></div><div class="filters" id="nf"></div><div id="nl"></div>`);
  $('#nf').oninput = (e) => { const k = e.target.dataset.r; if (k) { f[k] = e.target.value; f.page = 1; draw(); } };
  try { list = (await api('GET', '/api/admin/posts')).posts; } catch (e) { return fail(e); }
  if (route().a !== 'posts' || route().b) return;
  put($('#nf'), html`<input data-r="q" type="search" placeholder="搜索标题、内容" aria-label="搜索公告" value="${f.q}"><select data-r="tag" aria-label="分类">${opts([['', '全部分类'], ...[...new Set(list.map((p) => p.tag).filter(Boolean))].map((x) => [x, x])], f.tag)}</select><select data-r="status" aria-label="状态">${opts([['', '全部状态'], ['on', '已发布'], ['draft', '草稿']], f.status)}</select>`);
  draw();
}
function draw() {
  const k = f.q.trim().toLowerCase(), hit = list.filter((p) => (!k || (p.title + p.summary).toLowerCase().includes(k)) && (!f.tag || p.tag === f.tag) && (!f.status || p.status === f.status)), pages = Math.max(1, Math.ceil(hit.length / SIZE));
  f.page = Math.min(f.page, pages);
  put($('#nl'), hit.length ? html`<div class="lines posts">${hit.slice((f.page - 1) * SIZE, f.page * SIZE).map((p) => html`<article class="line ${p.status}" data-id="${p.id}">${label(p)}<a href="#/posts/${p.id}"><b>${p.pin && html`<em>置顶</em>`}${p.title}</b><small>${p.summary || (p.url ? '点开跳到链接' : '只有标题')}</small></a><time class="num">${p.date || '没填日期'}</time><span class="state">${p.status === 'on' ? '已发布' : '草稿'}</span>
    <span class="do"><button class="ico" data-act="n-pin" data-id="${p.id}" aria-pressed="${String(p.pin)}" aria-label="置顶" title="置顶">${icon('up')}</button><button class="ico" data-act="n-link" data-id="${p.id}" aria-label="复制网址" title="复制网址">${icon('link')}</button><button class="ico" data-act="n-copy" data-id="${p.id}" aria-label="复制一篇" title="复制一篇">${icon('copy')}</button><button class="ico" data-act="n-del" data-id="${p.id}" aria-label="删除" title="删除">${icon('trash')}</button></span></article>`)}</div>
    ${pages > 1 && html`<div class="pager"><button class="ico" data-act="n-page" data-d="-1" aria-label="上一页" ${raw(f.page <= 1 ? 'disabled' : '')}>${icon('left')}</button><span class="num">${f.page} / ${pages}</span><button class="ico" data-act="n-page" data-d="1" aria-label="下一页" ${raw(f.page >= pages ? 'disabled' : '')}>${icon('right')}</button></div>`}`
    : none(list.length ? '没有找到' : '还没有公告', !list.length && html`<p class="hint">参展、发售、维护都写在这里，可以排版、放图、放地图。</p><a class="btn" href="#/posts/new">写第一篇</a>`));
}

/* ---------- 起稿：几种常写的公告，先把架子搭好 ---------- */
const P = (...t) => ({ type: 'paragraph', content: t.filter(Boolean).map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x)) }), H = (t) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] }), B = (t) => ({ type: 'text', text: t, marks: [{ type: 'bold' }] });
const UL = (...l) => ({ type: 'bulletList', content: l.map((x) => ({ type: 'listItem', content: [P(x)] })) }), doc = (...content) => ({ type: 'doc', content });
const T = (head, ...rows) => ({ type: 'table', content: [head, ...rows].map((r, i) => ({ type: 'tableRow', content: r.map((c) => ({ type: i ? 'tableCell' : 'tableHeader', content: [c ? P(c) : { type: 'paragraph' }] })) })) });
const spot = (e) => (e?.place ? [{ type: 'place', attrs: { name: e.place, address: '', city: e.city } }] : []);
const START = {
  event: ['参展公告', (e) => ({ tag: '参展', title: e ? `${e.name} 参展公告` : '参展公告', body: doc(P('我们会参加 ', B(e?.name || '【展会名】'), '，欢迎来摊位玩。'), H('时间和地点'), UL(`日期：${(e && eventDays(e)) || '【几月几日】'}`, `时间：${e?.hours || '【几点到几点】'}`, `摊位：${e?.booth || '【摊位号】'}`), ...spot(e), H('带什么来'), T(['制品', '价格', '备注'], ['【名称】', '¥', ''], ['', '', '']), H('怎么取货'), P('可以先在网站下单，到摊位报四位取件码，付款取货。')) })],
  sale: ['发售公告', () => ({ tag: '发售', title: '新品发售', body: doc(P('【一句话介绍这次出什么】'), H('内容'), UL('【制品名】  ¥'), H('怎么买'), UL('现场：【哪一场】', '网购：【哪家店】【几月几日几点开售】'), H('说明'), P('')) })],
  maint: ['维护公告', () => ({ tag: '维护', title: '网站维护通知', body: doc(P('网站会在下面的时间维护，期间打不开属于正常。'), T(['开始', '结束'], ['【几月几日 几点】', '【几月几日 几点】']), H('影响'), UL('维护时不能下单和修改订单', '已经下好的订单不受影响，到摊位报取件码照常取货'), P('提前完成会提前开放。')) })],
};
/* ---------- 写 ---------- */
const key = () => 'draft:post:' + (cur.id || 'new');
function touch() { cur.changed = true; clearTimeout(dirtyAt); dirtyAt = setTimeout(() => cur && store.set(key(), { ...cur.data, seen: cur.seen }), 400); $('#nstate')?.replaceChildren('没保存'); }
function stopEditor() { clearTimeout(dirtyAt); ed?.destroy(); ed = null; cur = null; }
async function write(id) {
  let p = { title: '', tag: '', date: dayText(Date.now()), cover: '', url: '', pin: false, status: 'draft', body: null };
  try { if (id !== 'new') p = (await api('GET', '/api/admin/posts/' + id)).post; await loadEvents(); } catch (e) { fail(e); return void location.replace('#/posts'); }
  if (route().b !== id) return;
  const saved = store.get('draft:post:' + id), { updatedAt, id: pid, ...data } = p;
  cur = { id: pid || '', seen: saved?.seen ?? updatedAt, status: p.status, data: saved ? { ...data, ...saved } : data, changed: !!saved }; delete cur.data.seen;
  const d = cur.data;
  put(view, html`<div class="head"><a class="ico" href="#/posts" aria-label="返回公告列表">${icon('left')}</a><h1>${pid ? '改公告' : '写公告'}</h1><span class="mute" id="nstate">${saved ? '有没保存的内容' : ''}</span><span class="acts"><button class="btn soft sm" data-act="n-see">${icon('eye')}预览</button><button class="btn soft sm" data-act="n-save" data-s="draft">${p.status === 'on' ? '撤下，存草稿' : '存草稿'}</button><button class="btn sm" data-act="n-save" data-s="on">${p.status === 'on' ? '保存' : '发布'}</button></span></div>
    <div class="desk"><section class="paper-in">${!pid && !saved && html`<div class="starts"><span>套个架子</span>${Object.entries(START).map(([k, [n]]) => html`<button class="btn soft sm" data-act="n-start" data-k="${k}">${n}</button>`)}</div>`}
      <input class="big" name="title" maxlength="80" placeholder="标题" aria-label="标题" value="${d.title}"><div class="tools-ed" role="toolbar" aria-label="排版"></div><div id="ed"></div></section>
      <aside class="box">${field('分类', input('tag', d.tag, 'maxlength="6" list="ntags" placeholder="例如 参展"'))}<datalist id="ntags">${TAGS.map((x) => html`<option value="${x}">`)}</datalist>${field('日期', input('date', d.date, 'type="date"'))}<div class="f">封面（选填）<div id="cv" class="fit"></div></div>${field('链接（选填）', input('url', d.url, 'inputmode="url" placeholder="https://"'), '文章末尾会多一个“打开链接”按钮')}<div class="f">${sw('pin', d.pin, '置顶')}</div></aside></div>`);
  const cover = d.cover ? [d.cover] : [];
  pics($('#cv'), cover, 1, () => { d.cover = cover[0] || ''; touch(); });
  $('.desk').addEventListener('input', (e) => { const t = e.target; if (!t.name || !(t.name in d)) return; d[t.name] = t.type === 'checkbox' ? t.checked : t.value; touch(); });
  tools();
  await mount();
  if (saved) toast('已恢复上次没保存的内容', false, { label: '丢弃', run: () => { store.del('draft:post:' + id); stopEditor(); write(id); } });
}
async function mount() {
  const at = $('#ed'), mine = cur;
  try {
    const { createEditor } = await import('/admin/js/vendor/editor.js');
    if (cur !== mine || !at.isConnected) return;
    ed = createEditor({ element: at, content: cur.data.body, placeholder: '从这里开始写。可以直接从 Word、网页粘贴', onChange: (v) => { cur.data.body = v; touch(); }, onState: marks });
    marks(ed);
  } catch (e) { put(at, html`<p class="warnbox">编辑器没加载出来，刷新再试。写好的内容还在。</p>`); console.error(e); }
}
const BTN = [['bold', '粗', '加粗'], ['italic', '斜', '斜体'], ['underline', '下', '下划线'], ['strike', '删', '删除线'], 0, ['h2', '大标题'], ['h3', '小标题'], 0, ['rose', '', '红字'], ['blue', '', '蓝字'], ['gold', '', '金字'], ['mute', '', '灰字'], 0, ['center', '居中'], ['right', '靠右'], 0, ['bulletList', '• 列表'], ['orderedList', '1. 列表'], ['blockquote', '引用'], ['hr', '分隔线'], 0, ['link', icon('link'), '链接'], ['image', icon('image'), '插入图片'], ['place', icon('pin'), '插入地点，带地图按钮'], ['table', '表格']];
function tools() {
  put($('.tools-ed'), html`<button data-act="n-ed" data-c="undo" aria-label="撤销" title="撤销">${icon('undo')}</button><i></i>${BTN.map((b) => (b ? html`<button data-act="n-ed" data-c="${b[0]}" ${raw(b[2] ? `aria-label="${b[2]}" title="${b[2]}"` : '')} class="k-${b[0]}">${b[1]}</button>` : html`<i></i>`))}<span id="tbl" hidden><button data-act="n-ed" data-c="rowAdd">加一行</button><button data-act="n-ed" data-c="colAdd">加一列</button><button data-act="n-ed" data-c="rowDel">删这行</button><button data-act="n-ed" data-c="colDel">删这列</button><button data-act="n-ed" data-c="tableDel">删表格</button></span>`);
}
const isOn = (e, c) => (c === 'h2' ? e.isActive('heading', { level: 2 }) : c === 'h3' ? e.isActive('heading', { level: 3 }) : ['rose', 'blue', 'gold', 'mute'].includes(c) ? e.isActive('tint', { color: c }) : ['center', 'right'].includes(c) ? e.isActive({ align: c }) : e.isActive(c));
function marks(e) { for (const b of document.querySelectorAll('.tools-ed [data-c]')) b.setAttribute('aria-pressed', String(isOn(e, b.dataset.c))); const t = $('#tbl'); if (t) t.hidden = !e.isActive('table'); }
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
function askPlace() {
  const e = ed, at = ctx.events.filter((x) => x.place);
  panel({ title: '插入地点', data: { name: '', address: '', city: '' }, body: (p) => html`<p class="hint">顾客会看到一张地点卡片，点一下就在高德、百度或 Google 地图里打开。场馆平面图用“插入图片”放。</p>${at.length > 0 && html`<div class="why">${at.map((x) => html`<button type="button" class="btn soft sm" data-ev="${x.id}">${x.name}</button>`)}</div>`}${field('地点', input('name', p.name, 'maxlength="60" placeholder="国家会展中心（上海）"'))}<div class="two">${field('城市', input('city', p.city, 'maxlength="20" placeholder="上海"'))}${field('地址（选填）', input('address', p.address, 'maxlength="120" placeholder="崧泽大道 333 号"'))}</div>`, saveText: '插入',
    setup(d, p) { d.addEventListener('click', (x) => { const v = ctx.events.find((y) => String(y.id) === x.target.closest('[data-ev]')?.dataset.ev); if (v) { Object.assign(p, { name: v.place, city: v.city }); $('[name=name]', d).value = v.place; $('[name=city]', d).value = v.city; } }); },
    save(p) { if (!p.name.trim()) { toast('填一下地点', true); return false; } e.chain().focus().insertContent({ type: 'place', attrs: { name: p.name.trim(), address: p.address.trim(), city: p.city.trim() } }).run(); } });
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
    if (k === 'place') return askPlace();
    if (k === 'image') { const at = ed.state.selection.to, l = await pickImages(9); if (l.length && ed) ed.chain().focus().insertContentAt(at, l.map((src) => ({ type: 'image', attrs: { src } }))).run(); return; }
    if (['rose', 'blue', 'gold', 'mute'].includes(k)) return void ed.chain().focus().setTint(isOn(ed, k) ? '' : k).run();
    if (['center', 'right'].includes(k)) return void ed.chain().focus().setAlign(isOn(ed, k) ? null : k).run();
    CMD[k](ed.chain().focus()).run();
  },
  async 'n-start'(b) {
    const [, make] = START[b.dataset.k], live = ctx.events.filter((e) => !e.ended), use = (e) => {
      const v = make(e); Object.assign(cur.data, { title: v.title, tag: v.tag, body: v.body }); $('[name=title]').value = v.title; $('[name=tag]').value = v.tag; ed?.commands.setContent(v.body); touch();
    };
    if (!empty(cur.data) && !(await ask({ title: '换成这个架子？', body: '现在写的会被替换', ok: '替换', danger: true }))) return;
    if (b.dataset.k !== 'event' || !live.length) return use();
    if (live.length === 1) return use(live[0]);
    const d = popup('doc', html`<h2>哪一场</h2><div class="why">${live.map((e) => html`<button class="btn soft" data-ev="${e.id}">${e.name}</button>`)}</div>`);
    d.addEventListener('click', (x) => { const e = live.find((y) => String(y.id) === x.target.closest('[data-ev]')?.dataset.ev); if (e) { d.close(); use(e); } });
  },
  'n-see'() { const d = cur.data; popup('doc notice-pop see', html`<p class="meta">${label(d)}<time>${d.date}</time></p><h2>${d.title || '没写标题'}</h2>${article(d.body)}`); },
  'n-save': (b) => busy(b, async () => {
    const d = { ...cur.data, status: b.dataset.s }, was = cur;
    if (!d.title.trim()) { $('[name=title]').focus(); return toast('还没写标题', true); }
    if (b.dataset.s === 'on' && /【[^】]*】/.test(d.title + JSON.stringify(d.body || '')) && !(await ask({ title: '还有【】没填', body: '架子里带【】的地方要换成你的内容', ok: '就这样发', cancel: '去填' }))) return;
    try {
      const k = key(), { post } = await (was.id ? save('/api/admin/posts/' + was.id, { ...d, seen: was.seen }) : api('POST', '/api/admin/posts', d));
      store.del(k); if (cur !== was) return;
      cur.changed = false; clearTimeout(dirtyAt);
      if (post.status === 'on') { toast(was.status === 'on' ? '已保存，前台已更新' : '已发布', false, { label: '去看看', run: () => open(url(post), '_blank') }); location.hash = '#/posts'; } else { toast('已存成草稿，顾客看不到'); if (!was.id) location.replace('#/posts/' + post.id); else { Object.assign(cur, { seen: post.updatedAt, status: 'draft' }); $('#nstate').replaceChildren('已保存 ' + when(Date.now()).slice(11)); } }
    } catch (e) { if (e.stale) { store.del(key()); write(was.id); } fail(e); }
  }),
  'n-page'(b) { f.page += Number(b.dataset.d); draw(); scrollTo(0, 0); },
  async 'n-pin'(b) { const p = byId(b); try { Object.assign(p, (await api('PATCH', '/api/admin/posts/' + p.id, { pin: !p.pin })).post, { summary: p.summary }); list.sort((x, y) => y.pin - x.pin || y.date.localeCompare(x.date)); draw(); toast(p.pin ? '已置顶' : '已取消置顶'); } catch (e) { fail(e); } },
  'n-link'(b) { const p = byId(b); copy(url(p), p.status === 'on' ? '网址已复制' : '网址已复制，发布后才打得开'); },
  'n-copy': (b) => busy(b, async () => { try { const { post: { id, updatedAt, ...p } } = await api('GET', '/api/admin/posts/' + b.dataset.id), r = await api('POST', '/api/admin/posts', { ...p, title: [...p.title].slice(0, 76).join('') + ' 副本', date: dayText(Date.now()), pin: false, status: 'draft' }); location.hash = '#/posts/' + r.post.id; toast('已复制成草稿'); } catch (e) { fail(e); } }),
  async 'n-del'(b) { const p = byId(b); if (!(await ask({ title: `删除「${p.title}」？`, body: '不能恢复。只想先不显示，可以改成草稿', ok: '删除', danger: true }))) return; try { await api('DELETE', '/api/admin/posts/' + p.id); store.del('draft:post:' + p.id); list = list.filter((x) => x !== p); draw(); toast('已删除'); } catch (e) { fail(e); } },
};
