/* 图库：像文件管理器一样用。左边文件夹树，右边子文件夹和图片。
   右键出菜单；按住图片（可以多选）拖进文件夹；空白处拖出框来框选；Ctrl、Shift 连选；手机长按选中，再用底下的按钮。
   「图片」页和选图窗口用的是同一套，pick 是选图 */
import { $, $$, html, icon, put, raw, when } from '/js/lib/dom.js';
import { ask, busy, pic, toast } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { store } from '/js/lib/store.js';
import { api, fail, popup } from '/admin/js/core.js';
import { askName, menu } from '/admin/js/menu.js';
import { chooseFiles, uploadAll } from '/admin/js/upload.js';

const DRAG = 'application/x-shop-media', hover = matchMedia('(hover: hover)').matches;
const size = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

/** opts：pick 选图；max 最多几张；plain 传给上传（二维码不加水印）；done(urls) 选好了；extra 是管理时多出来的操作 */
export function library(root, { pick = false, max = Infinity, plain = false, done = () => {}, extra = [] } = {}) {
  let tree = { folders: [], loose: 0, total: 0 }, at = store.get('fmAt', 0), media = [], more = false, q = '', sel = [], anchor = '', seq = 0, loading = false, dead = false, shut = new Set(store.get('fmShut', []));
  const one = max === 1, byId = (id) => tree.folders.find((f) => f.id === id), kids = (id) => tree.folders.filter((f) => f.parent === id), nameOf = (id) => (id === 'all' ? '全部图片' : id ? byId(id)?.name || '' : '图库');
  const trail = (id) => { const l = []; for (let x = byId(id); x && l.length < 9; x = byId(x.parent)) l.unshift(x); return l; };
  const here = () => (at === 'all' ? 0 : at), find = (u) => media.find((m) => m.url === u) || sel.find((m) => m.url === u), on = (u) => sel.some((m) => m.url === u);

  root.classList.add('fm'); root.classList.toggle('picking', pick);
  put(root, html`<aside class="fm-side"><div class="fm-ok" ${raw(pick ? '' : 'hidden')}><button class="btn" data-f="ok" disabled>选图</button><div class="fm-chosen" aria-label="已选"></div></div>
      <div class="fm-new"><button class="btn soft sm" data-f="up">${icon('up')}上传</button><button class="btn soft sm" data-f="new">${icon('folder')}新建文件夹</button></div>
      <nav class="fm-tree" aria-label="文件夹"></nav></aside>
    <section class="fm-main"><header><nav class="fm-path" aria-label="当前位置"></nav><label class="fm-find">${icon('search')}<input type="search" placeholder="搜文件名、商品名" aria-label="搜索图片" autocomplete="off"></label></header>
      <div class="fm-grid" tabindex="-1"></div></section><div class="fm-act" hidden></div>`);
  const grid = $('.fm-grid', root), side = $('.fm-tree', root), bar = $('.fm-act', root), scroller = pick ? $('.fm-main', root) : null; // 选图时右边自己滚，管理页跟着整页滚

  /* ---------- 画 ---------- */
  function drawTree() {
    const node = (f) => { const l = kids(f.id), closed = shut.has(f.id); return html`<li><div class="fm-n" data-drop="${f.id}"><button class="tog" data-f="tog" data-id="${f.id}" ${raw(l.length ? '' : 'disabled')} aria-expanded="${String(!closed)}" aria-label="${closed ? '展开' : '收起'}${f.name}">${l.length ? icon('right') : ''}</button><button class="go" data-f="go" data-id="${f.id}" ${raw(at === f.id && !q ? 'aria-current="true"' : '')} ${raw(hover ? 'draggable="true"' : '')} title="${f.name}">${icon('folder')}<span>${f.name}</span><i class="num">${f.n || ''}</i></button></div>${l.length > 0 && !closed && html`<ul>${l.map(node)}</ul>`}</li>`; };
    const top = side.scrollTop;
    put(side, html`<ul><li><div class="fm-n"><button class="go" data-f="go" data-id="all" ${raw(at === 'all' && !q ? 'aria-current="true"' : '')}>${icon('image')}<span>全部图片</span><i class="num">${tree.total}</i></button></div></li>
      <li><div class="fm-n" data-drop="0"><button class="go" data-f="go" data-id="0" ${raw(at === 0 && !q ? 'aria-current="true"' : '')}>${icon('box')}<span>图库</span><i class="num">${tree.loose || ''}</i></button></div>${tree.folders.length > 0 && html`<ul>${kids(0).map(node)}</ul>`}</li></ul>`);
    side.scrollTop = top;
  }
  const drawPath = () => put($('.fm-path', root), q ? html`<b>找「${q}」</b>` : at === 'all' ? html`<b>全部图片</b>` : html`${at ? html`<button data-f="go" data-id="0" data-drop="0">图库</button>${trail(at).map((f, i, l) => (i === l.length - 1 ? html`${icon('right')}<b>${f.name}</b>` : html`${icon('right')}<button data-f="go" data-id="${f.id}" data-drop="${f.id}">${f.name}</button>`))}` : html`<b>图库</b>`}`);
  const cell = (m) => html`<div class="fm-i" data-u="${m.url}" title="${m.original}　${size(m.size || 0)}　${when(m.createdAt)}"><button class="pict" data-f="pic" aria-pressed="false" aria-label="${m.original}" ${raw(hover ? 'draggable="true"' : '')}>${pic(m.url)}</button><button class="tick" data-f="tick" tabindex="-1" aria-label="选中 ${m.original}">${icon('check')}</button>${hover && html`<button class="look" data-f="look" tabindex="-1" aria-label="看大图 ${m.original}">${icon('eye')}</button>`}<small>${m.original}</small></div>`;
  const dir = (f) => html`<div class="fm-d" data-id="${f.id}" data-drop="${f.id}"><button data-f="go" data-id="${f.id}" ${raw(hover ? 'draggable="true"' : '')} aria-label="文件夹 ${f.name}">${icon('folder')}<b>${f.name}</b><small>${[kids(f.id).length && `${kids(f.id).length} 个文件夹`, `${f.n} 张`].filter(Boolean).join('　')}</small></button><button class="ico" data-f="dots" data-id="${f.id}" aria-label="${f.name}的更多操作">${icon('more')}</button></div>`;
  const dirs = () => (q || at === 'all' ? [] : kids(at));
  function drawGrid() {
    const l = dirs();
    put(grid, html`${l.length > 0 && html`<div class="fm-dirs">${l.map(dir)}</div>`}${media.map(cell)}${!l.length && !media.length && !loading && html`<div class="fm-none">${q ? html`<p>没有找到</p>` : html`<p>${at ? '这个文件夹是空的' : '还没有图片'}</p><small>把图片拖进来，或者点「上传」</small>`}</div>`}${more && html`<div class="fm-more" aria-hidden="true"></div>`}`);
    mark(); watch();
  }
  /** 只改选中的样子，不重画：图不会闪，滚动位置不动 */
  function mark() {
    for (const el of $$('.fm-i', grid)) { const n = sel.findIndex((m) => m.url === el.dataset.u); el.classList.toggle('on', n >= 0); $('.pict', el).setAttribute('aria-pressed', String(n >= 0)); $('.tick', el).dataset.k = pick && !one && n >= 0 ? n + 1 : ''; }
    root.classList.toggle('some', sel.length > 0);
    if (pick) {
      const b = $('[data-f=ok]', root); b.disabled = !sel.length; b.textContent = sel.length > 1 ? `用这 ${sel.length} 张` : sel.length ? '用这张' : '选图';
      put($('.fm-chosen', root), one ? '' : sel.map((m) => html`<button data-f="drop" data-u="${m.url}" aria-label="不用 ${m.original}" title="点一下拿掉">${pic(m.url)}</button>`));
    }
    const acts = !pick && sel.length > 0; bar.hidden = !acts;
    if (acts) put(bar, html`<b class="num">${sel.length}</b>${sel.length === 1 && html`<button class="ico" data-f="see" aria-label="看大图" title="看大图">${icon('eye')}</button><button class="ico" data-f="ren" aria-label="重命名" title="重命名">${icon('edit')}</button>`}<button class="ico" data-f="move" aria-label="移动到文件夹" title="移动到文件夹">${icon('folder')}</button><button class="ico" data-f="del" aria-label="删除" title="删除">${icon('trash')}</button>${extra.map((x, i) => html`<button class="btn sm" data-f="extra" data-i="${i}">${x.text}</button>`)}<button class="ico" data-f="none" aria-label="取消选择" title="取消选择">${icon('x')}</button>`);
  }

  /* ---------- 取 ---------- */
  async function loadTree() { take(await api('GET', '/api/admin/folders')); }
  function take(r) { tree = { folders: r.folders, loose: r.loose, total: r.total }; if (at && at !== 'all' && !byId(at)) { at = 0; return open(0); } drawTree(); drawPath(); }
  const query = (last) => '/api/admin/media?' + new URLSearchParams({ ...(q ? { q } : at === 'all' ? {} : { folder: at }), ...(last && { before: `${last.createdAt}_${last.name}` }) });
  /** 重新取这一层。换得快时，先回来的旧结果不要 */
  async function reload(keep = false) {
    const my = ++seq; loading = true;
    if (!keep) { media = []; more = false; drawGrid(); grid.classList.add('wait'); }
    try {
      let l = [], hasMore = true; const want = keep ? Math.max(1, media.length) : 1; // 动过东西以后，原来看到第几张就还取到第几张
      while (hasMore && l.length < want) { const r = await api('GET', query(l.at(-1))); if (my !== seq || dead) return; l.push(...r.media); hasMore = r.hasMore; }
      media = l; more = hasMore; loading = false; drawGrid();
    } catch (e) { if (my === seq) { loading = false; fail(e); } } finally { if (my === seq) grid.classList.remove('wait'); }
  }
  async function next() {
    if (loading || !more || dead) return false;
    const my = seq; loading = true;
    try {
      const r = await api('GET', query(media.at(-1))); if (my !== seq || dead) return false;
      const had = new Set(media.map((m) => m.url)), add = r.media.filter((m) => !had.has(m.url)); media.push(...add); more = r.hasMore;
      const t = document.createElement('template'); t.innerHTML = String(html`${add.map(cell)}`); const end = $('.fm-more', grid); if (end) end.before(t.content); else grid.append(t.content); if (!more) end?.remove(); mark(); return true;
    } catch (e) { fail(e); return false; } finally { if (my === seq) { loading = false; if (more) setTimeout(watch); } }
  }
  const io = new IntersectionObserver((l) => { if (l.some((e) => e.isIntersecting)) next(); }, { root: scroller, rootMargin: '600px' });
  function watch() { io.disconnect(); const end = $('.fm-more', grid); if (end) io.observe(end); }
  const refresh = () => Promise.all([loadTree(), reload(true)]).catch(fail);
  function open(id) {
    at = id; q = ''; $('.fm-find input', root).value = ''; store.set('fmAt', id); if (!pick) sel = []; anchor = '';
    for (const f of trail(id).slice(0, -1)) shut.delete(f.id);
    drawTree(); drawPath(); mark(); if (scroller) scroller.scrollTop = 0; else if (scrollY > root.offsetTop) scrollTo(0, root.offsetTop); return reload();
  }

  /* ---------- 选 ---------- */
  function add(list) { for (const m of list) { if (!m || on(m.url)) continue; if (one) sel = []; if (sel.length >= max) { toast(`最多 ${max} 张`, true); break; } sel.push(m); } }
  const drop = (u) => { sel = sel.filter((m) => m.url !== u); };
  const flip = (u) => { if (on(u)) drop(u); else add([find(u)]); anchor = u; mark(); };
  const only = (u) => { sel = []; add([find(u)]); anchor = u; mark(); };
  function range(u) { const a = media.findIndex((m) => m.url === anchor), b = media.findIndex((m) => m.url === u); if (a < 0) return flip(u); if (!pick) sel = []; add(media.slice(Math.min(a, b), Math.max(a, b) + 1)); mark(); }
  async function all() { while (more && media.length < 5000 && await next()); if (!pick || max > media.length) { if (!pick) sel = []; add(media); } else add(media.slice(0, max)); mark(); }
  const none = () => { sel = []; mark(); };
  const see = (u) => { const l = media.map((m) => m.url), i = l.indexOf(u); lightbox(i < 0 ? [u] : l, Math.max(0, i), { from: (n) => { const el = $(`.fm-i[data-u="${i < 0 ? u : l[n]}"] img`, grid); return el; } }); };
  const ok = () => { if (sel.length) done(sel.map((m) => m.url)); };

  /* ---------- 做 ---------- */
  async function make(parent) {
    let made = null; const name = await askName({ title: parent ? `在「${nameOf(parent)}」里新建文件夹` : '新建文件夹', value: '', ok: '新建', label: '文件夹名', async save(name) { const r = await api('POST', '/api/admin/folders', { name, parent }); made = r.folder; shut.delete(parent); take(r); } });
    if (name && !dead) drawGrid(); return made;
  }
  const renameDir = (id) => askName({ title: '重命名文件夹', value: nameOf(id), label: '文件夹名', async save(name) { take(await api('PATCH', '/api/admin/folders/' + id, { name })); } }).then((x) => { if (x) drawGrid(); });
  const renamePic = (m) => askName({ title: '重命名', value: m.original, max: 100, async save(original) { await api('PATCH', '/api/admin/media/' + m.name, { original }); m.original = original; const s = media.find((x) => x.url === m.url); if (s) s.original = original; } }).then((x) => { if (x) drawGrid(); });
  async function removeDir(id) {
    const f = byId(id); if (!f) return; const up = f.parent ? `「${nameOf(f.parent)}」` : '图库';
    if (!(await ask({ title: `删除文件夹「${f.name}」？`, body: f.n || kids(id).length ? `里面的东西不会删，会挪到上一层（${up}）。` : '这个文件夹是空的。', ok: '删除', danger: true }))) return;
    try { const r = await api('DELETE', '/api/admin/folders/' + id); toast('文件夹已删除'); if (at === id) { at = f.parent; store.set('fmAt', at); } take(r); await reload(true); } catch (e) { fail(e); refresh(); }
  }
  /** 移动图片。能撤销：各自回到原来的文件夹 */
  async function moveTo(list, folder) {
    const go = list.filter((m) => m.folder !== folder); if (!go.length) return toast(`已经在${folder ? `「${nameOf(folder)}」` : '图库最外层'}了`);
    const was = Map.groupBy(go, (m) => m.folder), send = (l, f) => api('POST', '/api/admin/media/move', { names: l.map((m) => m.name), folder: f });
    try {
      let r; for (let i = 0; i < go.length; i += 500) r = await send(go.slice(i, i + 500), folder);
      for (const m of go) m.folder = folder; if (!pick) sel = []; take(r); await reload(true);
      toast(`${go.length} 张已移到${folder ? `「${nameOf(folder)}」` : '图库最外层'}`, false, { label: '撤销', async run() { try { for (const [f, l] of was) { for (let i = 0; i < l.length; i += 500) r = await send(l.slice(i, i + 500), f); for (const m of l) m.folder = f; } if (!dead) { take(r); await reload(true); } toast('已放回去'); } catch (e) { fail(e); if (!dead) refresh(); } } });
    } catch (e) { fail(e); refresh(); }
  }
  async function moveDir(id, parent) { if (id === parent || byId(id)?.parent === parent) return; try { take(await api('PATCH', '/api/admin/folders/' + id, { parent })); drawGrid(); toast(`「${nameOf(id)}」已移动`); } catch (e) { fail(e); refresh(); } }
  /** 手机上没法拖，用这个选去哪 */
  function pickDir(title, skip, run) {
    const d = popup('doc fm-to', html`<h2>${title}</h2><div></div><button class="btn soft" data-new>${icon('plus')}新建文件夹</button>`);
    const node = (f, deep) => (f.id === skip ? '' : html`<button data-to="${f.id}" style="--d:${deep}">${icon('folder')}${f.name}</button>${kids(f.id).map((x) => node(x, deep + 1))}`), draw = () => put($('.pop-in > div', d), html`<button data-to="0" style="--d:0">${icon('box')}图库最外层</button>${kids(0).map((f) => node(f, 1))}`);
    draw(); d.addEventListener('click', async (e) => { const b = e.target.closest('[data-to]'); if (b) { d.close(); run(Number(b.dataset.to)); } if (e.target.closest('[data-new]')) { const f = await make(0); if (f && d.isConnected) { d.close(); run(f.id); } } });
  }
  async function removePics(list) {
    if (!list.length || !(await ask({ title: `删除 ${list.length} 张图？`, body: '删了不能恢复。正在商品、公告、主页里用着的不会删。', ok: '删除', danger: true }))) return;
    const bad = []; let n = 0, i = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (i < list.length) { const m = list[i++]; try { await api('DELETE', '/api/admin/media/' + m.name); n++; drop(m.url); } catch (e) { if (e.status === 404) { n++; drop(m.url); } else bad.push([m, e.message]); } } }));
    if (dead) return; mark(); await refresh();
    if (bad.length) ask({ title: `${bad.length} 张没删${n ? `，删了 ${n} 张` : ''}`, body: bad.slice(0, 8).map(([m, x]) => `${m.original}：${x}`).join('\n') + (bad.length > 8 ? '\n…' : ''), ok: '知道了', cancel: '' }); else toast(`已删除 ${n} 张`);
  }
  async function send(files, folder = here()) {
    if (!files.length) return; const got = await uploadAll(one ? files.slice(0, 1) : files, plain, folder); if (dead || !got.length) return;
    if (at !== 'all' && at !== folder && !q) await loadTree(); else { await loadTree().catch(fail); await reload(true); }
    if (pick) { add(got.map((g) => media.find((m) => m.url === g.url) || { url: g.url, name: g.url.split('/').pop(), original: g.name, folder, createdAt: Date.now() })); mark(); }
  }

  /* ---------- 点 ---------- */
  const acts = {
    ok, up: async () => send(await chooseFiles(!one)), new: () => make(here()), none, all, move: () => pickDir(`把 ${sel.length} 张移到`, 0, (id) => moveTo(sel, id)), del: () => removePics([...sel]), ren: () => renamePic(sel[0]), see: () => see(sel[0].url),
    go: (b) => open(b.dataset.id === 'all' ? 'all' : Number(b.dataset.id)), drop(b) { drop(b.dataset.u); mark(); }, extra: (b) => busy(b, () => extra[b.dataset.i].run([...sel])),
    tog(b) { const id = Number(b.dataset.id); if (shut.has(id)) shut.delete(id); else shut.add(id); store.set('fmShut', [...shut].slice(-200)); drawTree(); },
    dots(b) { const r = b.getBoundingClientRect(); dirMenu(Number(b.dataset.id), r.left, r.bottom); },
    tick: (b) => flip(b.closest('.fm-i').dataset.u), look: (b) => see(b.closest('.fm-i').dataset.u),
  };
  let kind = 'mouse', held = false; // 长按刚触发过，松手时那一下点击不算
  root.addEventListener('click', (e) => {
    if (held) { held = false; return void e.preventDefault(); }
    const b = e.target.closest('[data-f]'); if (!b) return void (e.target.closest('.fm-main') && !pick && !banded && none());
    if (b.dataset.f !== 'pic') return acts[b.dataset.f]?.(b);
    const u = b.closest('.fm-i').dataset.u;
    if (e.shiftKey && !one) return range(u); if (pick || e.ctrlKey || e.metaKey) return flip(u);
    if (kind === 'touch') return sel.length ? flip(u) : see(u); // 手机：没在选的时候，点一下就是看图
    if (!e.detail) return flip(u); // 键盘按空格、回车
    only(u);
  });
  root.addEventListener('dblclick', (e) => { const i = e.target.closest('.pict')?.closest('.fm-i'); if (!i || kind === 'touch') return; if (one) { only(i.dataset.u); ok(); } else if (!pick) see(i.dataset.u); });

  /* ---------- 右键、长按 ---------- */
  const dirMenu = (id, x, y) => menu(x, y, [{ icon: 'folder', text: '打开', run: () => open(id) }, { icon: 'plus', text: '在里面新建文件夹', run: () => make(id) }, { icon: 'up', text: '上传到这里', run: async () => send(await chooseFiles(!one), id) }, null, { icon: 'edit', text: '重命名', run: () => renameDir(id) }, { icon: 'box', text: '移动到…', run: () => pickDir(`把「${nameOf(id)}」移到`, id, (to) => moveDir(id, to)) }, null, { icon: 'trash', text: '删除文件夹', danger: true, run: () => removeDir(id) }]);
  root.addEventListener('contextmenu', (e) => {
    if (e.target.closest('input')) return; e.preventDefault(); if (held || kind === 'touch') return; // 触屏长按由下面的计时处理
    const i = e.target.closest('.fm-i'), d = e.target.closest('[data-drop]'), x = e.clientX, y = e.clientY;
    if (i) {
      const u = i.dataset.u, l = !pick && on(u) ? [...sel] : [find(u)]; if (!pick && !on(u)) only(u);
      return menu(x, y, [{ icon: 'eye', text: '看大图', run: () => see(u) }, pick && { icon: 'check', text: on(u) ? '不选它' : '选它', run: () => flip(u) }, null, l.length === 1 && { icon: 'edit', text: '重命名', key: 'F2', run: () => renamePic(l[0]) }, { icon: 'folder', text: l.length > 1 ? `把 ${l.length} 张移到…` : '移动到…', run: () => pickDir(`把 ${l.length} 张移到`, 0, (id) => moveTo(l, id)) }, l.some((m) => m.folder) && { icon: 'box', text: '移出文件夹', run: () => moveTo(l, 0) }, ...(pick ? [] : extra.map((z) => ({ icon: 'grid', text: z.text, run: () => z.run(l) }))), null, { icon: 'trash', text: l.length > 1 ? `删除 ${l.length} 张` : '删除', key: 'Del', danger: true, run: () => removePics(l) }]);
    }
    if (d && Number(d.dataset.drop)) return dirMenu(Number(d.dataset.drop), x, y);
    const to = d ? 0 : here(); menu(x, y, [{ icon: 'folder', text: '新建文件夹', run: () => make(to) }, { icon: 'up', text: '上传到这里', run: async () => send(await chooseFiles(!one), to) }, null, !one && media.length > 0 && { icon: 'check', text: '全选', key: 'Ctrl A', run: all }, sel.length > 0 && { icon: 'x', text: '取消选择', run: none }]);
  });
  let press = 0, px = 0, py = 0;
  root.addEventListener('pointerdown', (e) => {
    kind = e.pointerType || 'mouse'; clearTimeout(press); held = false; if (kind !== 'touch' || !e.isPrimary) return; px = e.clientX; py = e.clientY;
    const i = e.target.closest('.fm-i'), d = e.target.closest('[data-drop]'); if (!i && !(d && Number(d.dataset.drop))) return;
    press = setTimeout(() => { held = true; navigator.vibrate?.(12); if (i) { if (pick) see(i.dataset.u); else flip(i.dataset.u); } else dirMenu(Number(d.dataset.drop), px, py); }, 450);
  });
  root.addEventListener('pointermove', (e) => { if (press && Math.hypot(e.clientX - px, e.clientY - py) > 9) { clearTimeout(press); press = 0; } });
  for (const ev of ['pointerup', 'pointercancel']) root.addEventListener(ev, () => { clearTimeout(press); press = 0; if (held) setTimeout(() => { held = false; }, 350); });

  /* ---------- 拖 ---------- */
  let drag = null; // { pics } 或 { dir }
  root.addEventListener('dragstart', (e) => {
    const i = e.target.closest?.('.fm-i'), g = e.target.closest?.('[data-f=go]'); if (!i && !g) return;
    if (i) { const u = i.dataset.u; if (!on(u) && !pick) only(u); drag = { pics: on(u) ? [...sel] : [find(u)] }; } else { const id = Number(g.dataset.id); if (!id) return e.preventDefault(); drag = { dir: id }; }
    e.dataTransfer.setData(DRAG, '1'); e.dataTransfer.effectAllowed = 'move'; const n = drag.pics?.length || 0, ghost = Object.assign(document.createElement('div'), { className: 'fm-ghost' }); put(ghost, n ? html`${pic(drag.pics[0].url, '', false)}${n > 1 && html`<b class="num">${n}</b>`}` : html`${icon('folder')}<span>${nameOf(drag.dir)}</span>`);
    ($$('dialog[open]').at(-1) || document.body).append(ghost); e.dataTransfer.setDragImage(ghost, 30, 30); setTimeout(() => ghost.remove()); root.classList.add('dragging');
  });
  const clear = () => { $$('.into', root).forEach((x) => x.classList.remove('into')); root.classList.remove('files'); };
  const inside = (id, top) => { for (let x = id, n = 0; x && n++ < 9; x = byId(x)?.parent) if (x === top) return true; return false; };
  /** 松手会落到哪个文件夹；不能放返回 null */
  function target(e) {
    const t = e.target.closest?.('[data-drop]'), files = !drag && e.dataTransfer.types.includes('Files'); if (!drag && !files) return null;
    if (!t) return files && e.target.closest?.('.fm-main') ? { id: here(), el: null } : null;
    const id = Number(t.dataset.drop); if (drag?.dir && (inside(id, drag.dir) || byId(drag.dir)?.parent === id)) return null; return { id, el: t };
  }
  root.addEventListener('dragover', (e) => { const t = target(e); clear(); if (!t) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = drag ? 'move' : 'copy'; if (t.el) t.el.classList.add('into'); else root.classList.add('files'); });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) clear(); });
  root.addEventListener('drop', (e) => { const t = target(e), d = drag; clear(); if (!t) return; e.preventDefault(); e.stopPropagation(); if (d?.pics) moveTo(d.pics, t.id); else if (d) moveDir(d.dir, t.id); else send([...e.dataTransfer.files], t.id); });
  root.addEventListener('dragend', () => { drag = null; clear(); root.classList.remove('dragging'); }); // 拖到一半按 Esc、拖出窗口松手，都从这里收尾

  /* ---------- 框选：鼠标在空白处按下再拖 ---------- */
  let banded = false;
  $('.fm-main', root).addEventListener('pointerdown', (e) => {
    banded = false; if (e.pointerType !== 'mouse' || e.button || one || e.target.closest('button, input, label, a, header')) return;
    e.preventDefault(); grid.focus({ preventScroll: true });
    const host = $('.fm-main', root), top = () => (scroller ? scroller.scrollTop : scrollY), x0 = e.clientX, y0 = e.clientY + top(), keep = pick || e.ctrlKey || e.metaKey || e.shiftKey ? [...sel] : []; let box = null, last = e, raf = 0;
    const step = () => {
      raf = 0; if (!box) { if (Math.hypot(last.clientX - x0, last.clientY + top() - y0) < 6) return; box = Object.assign(document.createElement('i'), { className: 'fm-band' }); host.append(box); banded = true; }
      const y1 = last.clientY, ya = y0 - top(), l = Math.min(x0, last.clientX), r = Math.max(x0, last.clientX), t = Math.min(ya, y1), b = Math.max(ya, y1); box.style.cssText = `left:${l}px;top:${t}px;width:${r - l}px;height:${b - t}px`;
      sel = [...keep]; const hit = []; for (const el of $$('.fm-i', grid)) { const c = el.getBoundingClientRect(); if (c.left < r && c.right > l && c.top < b && c.bottom > t) hit.push(find(el.dataset.u)); } add(hit.slice(0, Math.max(0, max - sel.length))); mark();
      const edge = scroller?.getBoundingClientRect() || { top: 0, bottom: innerHeight }, d = y1 < edge.top + 30 ? -14 : y1 > edge.bottom - 30 ? 14 : 0; if (d) { (scroller || window).scrollBy(0, d); raf = requestAnimationFrame(step); }
    };
    const move = (m) => { last = m; raf ||= requestAnimationFrame(step); }, end = () => { cancelAnimationFrame(raf); removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('blur', end); box?.remove(); setTimeout(() => { banded = false; }); };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('blur', end);
  });

  /* ---------- 键盘、搜索 ---------- */
  const key = (e) => {
    const top = $$('dialog[open]').at(-1); if (dead || !root.isConnected || (top && !top.contains(root)) || $('.ctx') || e.target.matches?.('input, textarea, select')) return;
    const f = e.target.closest?.('.fm-i'), u = f?.dataset.u, d = Number(e.target.closest?.('.go, .fm-d')?.dataset.id);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !one) { e.preventDefault(); all(); }
    else if (e.key === 'Delete') { if (d) removeDir(d); else if (!pick && sel.length) removePics([...sel]); }
    else if (e.key === 'F2') { e.preventDefault(); if (d) renameDir(d); else if (u || sel.length === 1) renamePic(u ? find(u) : sel[0]); }
    else if (e.key === 'Escape' && !pick && sel.length) none();
    else if (f && /^Arrow/.test(e.key)) { const l = $$('.fm-i', grid), i = l.indexOf(f), cols = l.filter((x) => x.offsetTop === l[0].offsetTop).length, n = l[i + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key]]; if (n) { e.preventDefault(); $('.pict', n).focus(); } }
  };
  addEventListener('keydown', key);
  let wait = 0; $('.fm-find input', root).addEventListener('input', (e) => { clearTimeout(wait); wait = setTimeout(() => { q = e.target.value.trim(); if (!pick) sel = []; drawTree(); drawPath(); mark(); reload(); }, 250); });

  drawTree(); drawPath(); mark(); grid.classList.add('wait');
  loadTree().then(() => (seq ? null : reload())).catch((e) => { grid.classList.remove('wait'); fail(e); });
  return { refresh, close() { dead = true; io.disconnect(); clearTimeout(wait); clearTimeout(press); removeEventListener('keydown', key); } };
}
