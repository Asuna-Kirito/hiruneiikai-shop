import { qrcode } from '/admin/vendor/qrcode.js';
import { $, $$, api as rawApi, ask, busy, conf, copy, cost, html, icon, lightbox, pic, put, raw, store, toast, uid, when, word, yuan } from '/common.js';

const view = $('#view');
const STATUS = { pending: '待取件', picked_up: '已取件', cancelled: '已取消' };
const TABS = { orders: ['订单', 'slip'], stats: ['数据', 'chart'], products: ['制品', 'grid'], home: ['主页', 'home'], media: ['图片', 'image'], promo: ['设置', 'gear'] };
const api = async (...a) => { try { return await rawApi(...a); } catch (e) { if (e.status === 401) location.reload(); throw e; } };
const fail = (e) => toast(e.message, true);
const route = () => { const [, a = 'orders', b = ''] = location.hash.replace(/^#/, '').split('/'); return { a: Object.hasOwn(TABS, a) ? a : 'orders', b }; };
const none = (t) => html`<div class="none"><img src="/img/halo.svg" alt="">${t}</div>`;
const sw = (name, on, text = '', attrs = '') => html`<label class="sw"><input type="checkbox" role="switch" name="${name}" ${raw(on ? 'checked' : '')} ${raw(attrs)} ${text ? '' : raw('aria-label="开关"')}>${text}</label>`;

/* ================= 图片上传 =================
   在浏览器里压缩并生成缩略图，服务器不需要图像库 */
async function resize(bmp, max, q, keep) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let b = await new Promise((r) => c.toBlob(r, 'image/webp', q));
  if (b?.type !== 'image/webp') b = await new Promise((r) => c.toBlob(r, keep ? 'image/png' : 'image/jpeg', q)); // Safari 不能编码 webp
  if (!b) throw new Error('图片处理失败');
  return b;
}
async function send(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': body.type || 'application/octet-stream' }, body });
  const j = await r.json().catch(() => null);
  if (r.status === 401) location.reload();
  if (!r.ok || !j) throw new Error(j?.error?.message || (r.status === 413 ? '图片太大' : '上传失败'));
  return j;
}
async function upload(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error(`${file.name} 打不开，换成 JPG 或 PNG`); }
  const alpha = /png|webp|gif/.test(file.type);
  const keep = file.type === 'image/gif' || (file.size < 900 * 1024 && /^image\/(png|jpeg|webp)$/.test(file.type));
  const { url } = await send('/api/admin/upload?name=' + encodeURIComponent(file.name), keep ? file : await resize(bmp, 2000, .88, alpha));
  const thumb = await resize(bmp, 640, .8, alpha);
  if (thumb.size < 1024 * 1024) await send(`/api/admin/upload/${url.split('/').pop()}/thumb`, thumb).catch(() => {});
  bmp.close();
  return url;
}
/** 三个并发，失败的自动重试一次。返回 [{ url, name }] */
async function uploadAll(files) {
  const list = [...files].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(f.name));
  if (!list.length) { toast('没有可用的图片', true); return []; }
  const out = [], errs = [];
  let next = 0, done = 0;
  const say = () => { if (list.length > 1) toast(`上传 ${done} / ${list.length}`); };
  say();
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < list.length) {
      const i = next++;
      for (let n = 0; ; n++) {
        try { out[i] = { url: await upload(list[i]), name: list[i].name.replace(/\.\w+$/, '') }; break; } catch (e) { if (n) { errs.push(e.message); break; } }
      }
      done++; say();
    }
  }));
  if (errs.length) toast(`${errs.length} 张没传上：${errs[0]}`, true); else toast('已上传');
  return out.filter(Boolean);
}
const chooseFiles = (multiple) => new Promise((ok) => {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple, hidden: true });
  document.body.append(i); // 有的浏览器不在页面里就不触发 change
  i.onchange = () => { ok([...i.files]); i.remove(); };
  i.oncancel = () => { ok([]); i.remove(); };
  i.click();
});
function dropzone(el, fn) {
  el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); el.classList.add('over'); } });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); el.classList.remove('over'); fn([...e.dataTransfer.files]); });
}
for (const t of ['dragover', 'drop']) addEventListener(t, (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }); // 拖歪了也不会离开页面

/* ================= 拖动排序：鼠标、触屏、键盘方向键 ================= */
function sortable(box, done) {
  const items = () => [...box.children].filter((x) => x.querySelector('[data-drag]') || x.matches('[data-drag]'));
  box.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('[data-drag]');
    if (!h || e.button || e.target.closest('button:not([data-drag])')) return;
    const it = items().find((x) => x.contains(h));
    let x0 = e.clientX, y0 = e.clientY, on = false;
    const before = items().indexOf(it);
    const move = (m) => {
      if (!on && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      if (!on) { on = true; it.classList.add('lift'); it.setPointerCapture(m.pointerId); }
      const r0 = it.getBoundingClientRect();
      for (const o of items()) {
        if (o === it) continue;
        const r = o.getBoundingClientRect();
        if (m.clientX > r.left && m.clientX < r.right && m.clientY > r.top + r.height * .25 && m.clientY < r.bottom - r.height * .25) {
          it.style.transform = '';
          const a = it.getBoundingClientRect();
          if (items().indexOf(o) > items().indexOf(it)) o.after(it); else o.before(it);
          const b = it.getBoundingClientRect();
          x0 += b.left - a.left; y0 += b.top - a.top;
          break;
        }
      }
      it.style.transform = `translate(${m.clientX - x0}px,${m.clientY - y0}px)`;
      if (m.clientY < 60) scrollBy(0, -12); else if (m.clientY > innerHeight - 90 && r0.bottom < document.documentElement.scrollHeight) scrollBy(0, 12);
    };
    const end = () => {
      removeEventListener('pointermove', move);
      it.classList.remove('lift'); it.style.transform = '';
      if (on && items().indexOf(it) !== before) done(items());
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end, { once: true }); addEventListener('pointercancel', end, { once: true });
  });
  box.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!d || !e.target.matches('[data-drag]')) return;
    const l = items(), it = l.find((x) => x.contains(e.target)), o = l[l.indexOf(it) + d];
    if (!o) return;
    e.preventDefault();
    if (d > 0) o.after(it); else o.before(it);
    e.target.focus(); done(items());
  });
}

/* ================= 选图：从图片库选，或现场上传 ================= */
function pickImages(max) {
  return new Promise((ok) => {
    const d = document.createElement('dialog');
    d.className = 'panel';
    let media = [], more = false;
    const sel = [];
    put(d, html`<header><h2>选图</h2><button class="ico" data-k="x" aria-label="关闭">${icon('x')}</button></header><div><button class="drop">${icon('up')}上传</button><div class="lib"></div></div><footer><button class="btn" data-k="ok" disabled>确定</button></footer>`);
    const draw = () => {
      put($('.lib', d), html`${media.map((m) => { const i = sel.indexOf(m.url); return html`<button data-u="${m.url}" data-k="${i + 1}" aria-pressed="${String(i >= 0)}" aria-label="${m.original}">${pic(m.url)}</button>`; })}${more && html`<button data-more aria-label="更多">${icon('plus')}</button>`}`);
      $('[data-k=ok]', d).disabled = !sel.length;
      $('[data-k=ok]', d).textContent = sel.length > 1 ? `用这 ${sel.length} 张` : '确定';
    };
    const toggle = (u) => { const i = sel.indexOf(u); if (i >= 0) sel.splice(i, 1); else { if (max === 1) sel.length = 0; if (sel.length >= max) return toast(`最多 ${max} 张`, true); sel.push(u); } };
    const get = async () => { const r = await api('GET', '/api/admin/media' + (media.length ? '?before=' + media.at(-1).createdAt : '')); media.push(...r.media); more = r.hasMore; draw(); };
    const add = async (files) => { const up = await uploadAll(files); for (const f of up) { media = [{ url: f.url, original: f.name, createdAt: Date.now() }, ...media.filter((m) => m.url !== f.url)]; if (!sel.includes(f.url)) toggle(f.url); } draw(); };
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (e.target === d || b?.dataset.k === 'x') return d.close();
      if (!b) return;
      if (b.matches('.drop')) return add(await chooseFiles(max > 1));
      if ('more' in b.dataset) return get().catch(fail);
      if (b.dataset.k === 'ok') { d.returnValue = 'ok'; return d.close('ok'); }
      if (b.dataset.u) { toggle(b.dataset.u); draw(); }
    });
    dropzone($('.drop', d), add);
    d.addEventListener('close', () => { d.remove(); ok(d.returnValue === 'ok' ? sel : []); });
    document.body.append(d); d.showModal();
    get().catch(fail);
  });
}
/** 图片字段。list 原地修改，变化后调用 changed */
function pics(el, list, max, changed) {
  const add = (urls) => { const room = max - list.length; if (urls.length > room) toast(`最多 ${max} 张`, true); list.push(...urls.slice(0, Math.max(0, room))); draw(); changed(); };
  const draw = () => {
    put(el, html`${list.map((u, i) => html`<div data-u="${u}"><span ${raw(max > 1 ? 'data-drag tabindex="0"' : '')}>${pic(u)}</span><button type="button" data-del="${i}" aria-label="移除">${icon('x')}</button></div>`)}${list.length < max && html`<button type="button" class="addpic" aria-label="选图">${icon('plus')}</button>`}`);
    const a = $('.addpic', el);
    if (a) { a.onclick = async () => { const u = await pickImages(max - list.length); if (u.length) add(u); }; dropzone(a, async (f) => add((await uploadAll(f)).map((x) => x.url))); }
    $$('[data-del]', el).forEach((b) => { b.onclick = () => { list.splice(Number(b.dataset.del), 1); draw(); changed(); }; });
  };
  el.classList.add('pics');
  if (max > 1) sortable(el, (items) => { const next = items.map((x) => x.dataset.u); list.splice(0, list.length, ...next); draw(); changed(); });
  draw();
}

/* ================= 订单 ================= */
const DAY = 864e5, today = () => Math.floor((Date.now() + 288e5) / DAY) * DAY - 288e5; // 北京时间今天零点
const dayText = (t) => new Date(t + 288e5).toISOString().slice(0, 10), dayStart = (v) => Date.parse(v + 'T00:00:00+08:00');
const RANGES = { all: '不限时间', today: '今天', yest: '昨天', week: '近 7 天', month: '近 30 天', pick: '自选' };
/** 每次查询时现算，后台开过零点“今天”也不会停在昨天 */
const span = (f) => ({ today: [today(), 0], yest: [today() - DAY, today()], week: [today() - 6 * DAY, 0], month: [today() - 29 * DAY, 0], pick: [f.from ? dayStart(f.from) : 0, f.to ? dayStart(f.to) + DAY : 0] })[f.range] || [0, 0];
const rangeBox = (f, keys) => html`<select data-r="range" aria-label="时间">${keys.map((k) => html`<option value="${k}" ${raw(k === f.range ? 'selected' : '')}>${RANGES[k]}</option>`)}</select>${f.range === 'pick' && html`<input type="date" data-r="from" aria-label="从" value="${f.from}"><input type="date" data-r="to" aria-label="到" value="${f.to}">`}`;

let filter = { q: '', status: 'pending', range: 'all', from: '', to: '', sort: 'new', product: '', page: 1 };
let rows = [], info = { total: 0, sum: 0, pages: 0 }, stats = {}, seq = 0, site = null;
const fresh = new Set(), sel = new Set();
function query(csv) {
  const f = filter, q = f.q.trim(), [from, to] = span(f);
  // 输入号码时在全部状态和时间里找，避免“明明有却搜不到”
  const p = q ? { q } : { status: f.status, from, to, product: f.product };
  return new URLSearchParams(Object.entries({ ...p, sort: f.sort, page: csv ? '' : f.page }).filter(([, v]) => v));
}
async function pageOrders() {
  put(view, html`<div class="head"><h1>订单</h1>${sw('open', conf.site.acceptingOrders !== false, '接单')}<a class="ico" id="csv" href="#" download aria-label="导出表格" title="导出当前筛选">${icon('save')}</a><button class="ico" data-act="sound" aria-label="提示音" aria-pressed="${String(!!audio)}">${icon(audio ? 'bell' : 'mute')}</button><button class="ico only-m" data-act="logout" aria-label="退出">${icon('exit')}</button></div>
    <div class="codebox"><input id="q" inputmode="search" placeholder="取件码 / 订单号 / 称呼" aria-label="取件码、订单号或称呼" autocomplete="off" value="${filter.q}"><button class="ico" data-act="q-clear" aria-label="清空">${icon('x')}</button></div>
    <div class="bar"><div class="seg">${[['pending', '待取'], ['picked_up', '已取'], ['cancelled', '取消'], ['', '全部']].map(([k, v]) => html`<button data-act="seg" data-s="${k}" aria-pressed="${String(k === filter.status)}">${v}</button>`)}</div><div class="stat" id="stats"></div></div>
    <div class="filters" id="filters"></div><div id="pill" style="display:contents"></div><div id="list"></div><div id="bulk"></div>`);
  let t;
  $('#q').oninput = (e) => { filter.q = e.target.value; filter.page = 1; clearTimeout(t); t = setTimeout(loadOrders, /^\d{4}$/.test(filter.q.trim()) ? 0 : 220); };
  if (matchMedia('(pointer: fine)').matches) $('#q').focus();
  $('#csv').onclick = (e) => { e.currentTarget.href = '/api/admin/orders.csv?' + query(true); };
  $('#filters').onchange = (e) => { const k = e.target.dataset.r; if (!k) return; filter[k] = e.target.value; filter.page = 1; sel.clear(); if (k === 'range') drawFilters(); loadOrders(); };
  $('[name=open]').onchange = async (e) => {
    const on = e.target.checked;
    try { await api('PUT', '/api/admin/accepting', { on }); conf.site.acceptingOrders = on; toast(on ? '开始接单' : '已暂停接单'); } catch (x) { e.target.checked = !on; fail(x); }
  };
  drawFilters();
  if (!prods.length) loadProducts().then(drawFilters).catch(() => {});
  loadOrders();
}
function drawFilters() {
  if (!$('#filters')) return;
  const opt = (l, v) => l.map(([k, n]) => html`<option value="${k}" ${raw(String(k) === String(v) ? 'selected' : '')}>${n}</option>`);
  put($('#filters'), html`${rangeBox(filter, Object.keys(RANGES))}<select data-r="product" aria-label="制品">${opt([['', '全部制品'], ...prods.map((p) => [p.id, p.name])], filter.product)}</select><select data-r="sort" aria-label="排序">${opt([['new', '最新'], ['old', '最早'], ['high', '金额高'], ['low', '金额低']], filter.sort)}</select>`);
}
async function loadOrders() {
  const my = ++seq;
  try {
    const r = await api('GET', '/api/admin/orders?' + query());
    if (my !== seq) return;
    if (r.pages && filter.page > r.pages) { filter.page = r.pages; return loadOrders(); }
    waiting = false; if ($('#pill')) put($('#pill'), '');
    rows = r.orders; info = r; stats = r.stats;
    menu();
    if (route().a === 'orders') drawOrders();
  } catch (e) { if (my === seq) fail(e); }
}
function drawOrders() {
  put($('#stats'), html`<span>待取<b>${stats.pending}</b></span><span>今日<b>${stats.today}</b></span><span>今日已取<b>${yuan(stats.todayPicked)}</b></span>`);
  // 同一取件码可能对应多笔旧订单，待取件的排最前
  const list = filter.q.trim() ? [...rows].sort((a, b) => (b.status === 'pending') - (a.status === 'pending')) : rows;
  for (const id of sel) if (!rows.some((o) => o.id === id && o.status === 'pending')) sel.delete(id);
  put($('#list'), list.length ? html`<p class="mute" style="margin-bottom:10px;font-size:14px">${info.total} 笔，共 ${yuan(info.sum)}</p><div class="cards">${list.map((o) => html`<article class="card ${o.status} ${fresh.has(o.id) ? 'new' : ''} ${sel.has(o.id) ? 'sel' : ''}"><header>${o.status === 'pending' && html`<label class="pick"><input type="checkbox" data-act="o-sel" data-id="${o.id}" aria-label="选中 ${o.pickupCode}" ${raw(sel.has(o.id) ? 'checked' : '')}></label>`}<span class="num c">${o.pickupCode}</span><span>${o.customerLabel}${o.status !== 'pending' && html`<br>${o.cancelBy === 'expired' ? '超时取消' : STATUS[o.status]}`}</span>${o.status === 'pending' && html`<button class="ico" data-act="o-cancel" data-id="${o.id}" aria-label="取消订单">${icon('trash')}</button>`}</header>
    <ul>${o.items.map((i) => html`<li><span>${i.name} <span class="mute">${i.spec}</span></span><b>×${i.qty}</b></li>`)}</ul>
    <footer><span class="num">${yuan(o.totalAmount)}</span>${o.status === 'pending' ? html`<button class="btn" data-act="o-pickup" data-id="${o.id}">${icon('check')}取件</button>` : o.status === 'picked_up' && html`<button class="btn soft sm" data-act="o-undo" data-id="${o.id}">撤回</button>`}</footer>
    <small>${o.orderNo}　${when(o.createdAt).slice(5)}${o.pickedUpAt && html` → ${when(o.pickedUpAt).slice(5)}`}${o.status === 'pending' && o.version > 1 && '　改过单'}　来源 ${o.source || '–'}</small></article>`)}</div>
    ${info.pages > 1 && html`<div class="pager"><button class="ico" data-act="page" data-d="-1" aria-label="上一页" ${raw(info.page <= 1 ? 'disabled' : '')}>${icon('left')}</button><span class="num">${info.page} / ${info.pages}</span><button class="ico" data-act="page" data-d="1" aria-label="下一页" ${raw(info.page >= info.pages ? 'disabled' : '')}>${icon('right')}</button></div>`}`
    : none(filter.q.trim() ? '没有找到' : '暂无订单'));
  put($('#bulk'), sel.size ? html`<div class="bulk"><b class="num">${sel.size}</b><button class="btn soft sm" data-act="sel-src">选同来源</button><button class="btn warn sm" data-act="bulk">批量取消</button><button class="ico" data-act="sel-none" aria-label="取消选择">${icon('x')}</button></div>` : '');
}

/* ================= 数据 ================= */
let sf = { range: 'week', from: '', to: '' }, statTimer = 0, statSeq = 0;
async function pageStats(quiet) {
  if (quiet !== true) {
    put(view, html`<div class="head"><h1>数据</h1><div class="filters" id="sf" style="margin:0"></div></div><div id="sb"></div>`);
    const f = () => put($('#sf'), rangeBox(sf, ['today', 'yest', 'week', 'month', 'all', 'pick']));
    f();
    $('#sf').onchange = (e) => { const k = e.target.dataset.r; if (k) { sf[k] = e.target.value; if (k === 'range') f(); pageStats(true); } };
  }
  const my = ++statSeq, now = Date.now(), [from, to] = span(sf);
  let d, sys;
  try { [d, sys] = await Promise.all([api('GET', `/api/admin/stats?from=${from || now - 1095 * DAY}&to=${to || now}`), api('GET', '/api/admin/system')]); } catch (e) { return fail(e); }
  if (my !== statSeq || !$('#sb')) return;
  const num = (n, v) => html`<div><span>${n}</span><b>${v}</b></div>`, max = d.top[0]?.qty || 1;
  const mb = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB'), hrs = (s) => (s > 86400 ? Math.floor(s / 86400) + ' 天' : Math.floor(s / 3600) + ' 小时');
  const line = (k, v, bad) => html`<li><span>${k}</span><span class="${bad ? 'bad' : ''}">${v}</span></li>`;
  put($('#sb'), html`<div class="nums">${num('订单', d.orders)}${num('金额', yuan(d.amount))}${num('客单价', yuan(d.average))}${num('已取', d.picked)}${num('待取', d.pending)}${num('取消', d.cancelled)}${num('平均取货', d.waitMs ? (d.waitMs < 36e5 ? Math.round(d.waitMs / 6e4) + ' 分' : (d.waitMs / 36e5).toFixed(1) + ' 时') : '–')}</div>
    <div class="duo"><section><h2>订单数</h2><div class="plot" id="p1"></div></section><section><h2>金额</h2><div class="plot" id="p2"></div></section></div>
    <div class="duo"><section><h2>卖得最好</h2>${d.top.length ? html`<ul class="rank">${d.top.map((x) => html`<li><span>${x.name}</span><span class="num">${x.qty} 件　${yuan(x.amount)}</span><i style="--w:${(x.qty / max * 100).toFixed(1)}%"></i></li>`)}</ul>` : html`<p class="mute">暂无</p>`}</section>
      <section><h2>快没货了</h2>${d.low.length ? html`<ul class="kvs">${d.low.map((x) => html`<li><a href="#/products/${x.id}">${x.name} ${x.spec}</a><span class="${x.stock ? '' : 'bad'}">${x.stock ? '剩 ' + x.stock : '售罄'}</span></li>`)}</ul>` : html`<p class="mute">库存充足</p>`}</section>
      <section><h2>服务器</h2><ul class="kvs">${line('状态', sys.healthy ? '正常' : '数据库写入失败', !sys.healthy)}${line('已运行', hrs(sys.uptime))}${line('在线访客', sys.online)}${line('响应延迟', sys.lagMs + ' ms', sys.lagMs > 200)}${line('内存', mb(sys.memory))}${line('数据库', `${mb(sys.dbSize)}，${sys.orders} 笔`)}${line('磁盘剩余', sys.diskFree == null ? '–' : mb(sys.diskFree), sys.diskFree < 1e9)}${line('最近备份', sys.backup ? sys.backup.slice(0, 10) : '还没有', !sys.backup)}</ul></section>
      <section><h2>操作记录</h2>${d.audit.length ? html`<ul class="kvs">${d.audit.slice(0, 12).map((x) => html`<li><span>${when(x.at).slice(5)}</span><span>${x.action} ${x.detail}</span></li>`)}</ul>` : html`<p class="mute">暂无</p>`}</section></div>
    <details><summary>查看明细表</summary><table><tr><th>时间</th><th>订单</th><th>金额</th></tr>${d.series.map((x) => html`<tr><td>${d.hourly ? when(x.at) : dayText(x.at)}</td><td>${x.orders}</td><td>${yuan(x.amount)}</td></tr>`)}</table></details>`);
  chart($('#p1'), d, 'orders', (v) => v + ' 笔');
  chart($('#p2'), d, 'amount', yuan);
}
/** 单色柱图。时间段太长时自动按周或按月合并，柱子不会挤成一团 */
function chart(el, d, key, fmt) {
  const first = d.series[0]?.at;
  if (first === undefined) return put(el, html`<p class="mute">这段时间没有订单</p>`);
  const lead = Math.floor((d.from + 288e5) / d.step) * d.step - 288e5, start = d.to - d.from < 62 * DAY ? lead : Math.max(first, lead), days = Math.ceil((d.to - start) / d.step), group = Math.max(1, Math.ceil(days / 40));
  const bins = Array.from({ length: Math.ceil(days / group) }, (_, i) => ({ at: start + i * group * d.step, v: 0 }));
  for (const x of d.series) { const b = bins[Math.floor((x.at - start) / d.step / group)]; if (b) b.v += x[key]; }
  const top = Math.max(1, ...bins.map((b) => b.v)), pow = 10 ** Math.floor(Math.log10(top)), nice = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((k) => k >= top);
  const W = el.clientWidth, H = 190, L = 44, B = 22, T = 8, w = (W - L) / bins.length, bw = Math.min(26, Math.max(2, w - 3)), y = (v) => T + (H - T - B) * (1 - v / nice);
  const name = (b) => { const s = when(b.at); return d.hourly ? s.slice(5) : group > 1 ? `${s.slice(5, 10)} 起 ${group} 天` : s.slice(5, 10); };
  const every = Math.ceil(bins.length / Math.max(2, Math.floor((W - L) / 64)));
  const axis = (v) => key === 'amount' ? (v >= 1e6 ? +(v / 1e6).toFixed(1) + '万' : String(+(v / 100).toFixed(1))) : String(+v.toFixed(1));
  put(el, raw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="柱图，明细见下方表格">${[0, .5, 1].map((k) => `<line x1="${L}" x2="${W}" y1="${y(nice * k)}" y2="${y(nice * k)}"/><text x="${L - 8}" y="${y(nice * k) + 4}" text-anchor="end">${axis(nice * k)}</text>`).join('')}
    ${bins.map((b, i) => { const x = L + i * w + (w - bw) / 2, h = y(0) - y(b.v), q = Math.min(4, h, bw / 2); return `<g data-i="${i}">${b.v ? `<path class="bar" d="M${x} ${y(0)}V${y(b.v) + q}q0-${q} ${q}-${q}h${bw - 2 * q}q${q} 0 ${q} ${q}V${y(0)}Z"/>` : ''}<rect class="hit" x="${L + i * w}" y="0" width="${w}" height="${H - B}"/>${i % every === 0 ? `<text x="${L + i * w + w / 2}" y="${H - 5}" text-anchor="middle">${d.hourly ? when(b.at).slice(11, 13) + '时' : when(b.at).slice(5, 10)}</text>` : ''}</g>`; }).join('')}</svg><div class="tip" hidden></div>`));
  const tip = $('.tip', el);
  el.onpointermove = (e) => {
    const g = e.target.closest('g[data-i]');
    tip.hidden = !g;
    if (!g) return;
    const i = Number(g.dataset.i), b = bins[i];
    tip.textContent = `${name(b)}　${fmt(b.v)}`;
    tip.style.left = Math.min(W - 60, Math.max(60, L + (i + .5) * w)) + 'px'; tip.style.top = Math.max(26, y(b.v)) + 'px';
  };
  el.onpointerleave = () => { tip.hidden = true; };
}

/* ================= 制品 ================= */
let prods = [];
async function loadProducts() { prods = (await api('GET', '/api/admin/products')).products; }
function drawProducts() {
  if (route().a !== 'products') return;
  put(view, html`<div class="head"><h1>制品</h1><button class="btn soft sm" data-act="p-bulk">批量传图</button><a class="btn sm" href="#/products/new">${icon('plus')}新增</a></div>
    ${prods.length ? html`<div class="rows" id="rows">${prods.map((p) => { const pr = p.skus.map((s) => s.price), st = p.skus.every((s) => s.stock !== null) ? p.skus.reduce((n, s) => n + s.stock, 0) : null; return html`<div class="row ${p.status}" data-id="${p.id}"><button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button><a href="#/products/${p.id}">${pic(p.images[0])}</a><a href="#/products/${p.id}"><h3>${p.name}</h3><p><span class="num">${p.status === 'off' && !Math.max(...pr) ? '未定价' : cost(Math.min(...pr))}${Math.max(...pr) > Math.min(...pr) && ' 起'}</span>　${st === null ? `${p.skus.length} 个规格` : st ? `库存 ${st}` : '售罄'}${p.category && `　${p.category}`}</p></a>${sw('on', p.status === 'on', '', `data-act="p-toggle" data-id="${p.id}"`)}</div>`; })}</div>` : none('还没有制品')}`);
  if ($('#rows')) sortable($('#rows'), async (items) => {
    const ids = items.map((x) => Number(x.dataset.id));
    prods.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    try { await api('PUT', '/api/admin/products/order', { ids }); } catch (e) { fail(e); await loadProducts().catch(() => {}); drawProducts(); }
  });
}
async function pageProducts(b) {
  if (!prods.length) put(view, '');
  try { await loadProducts(); } catch (e) { fail(e); }
  drawProducts();
  if (b && route().b === b) editProduct(b);
}
/** "12.5" -> 1250，按字符串换算，不经过浮点 */
function cents(s) {
  const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(String(s).trim().replace('。', '.'));
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : NaN;
}
function editProduct(id) {
  $('#pe')?.remove();
  const src = prods.find((x) => x.id === Number(id));
  if (id !== 'new' && !src) { toast('制品不存在', true); return void (location.hash = '#/products'); }
  const key = 'draft:p:' + id;
  const blank = { name: '', category: '', description: '', limit: '', on: true, images: [], skus: [{ specName: '默认', price: '', stock: '' }] };
  const base = src ? { name: src.name, category: src.category, description: src.description, limit: src.limit || '', on: src.status === 'on', images: src.images, skus: src.skus.map((s) => ({ id: s.id, specName: s.specName, price: (s.price / 100).toFixed(2).replace(/\.00$/, ''), stock: s.stock ?? '', stock0: s.stock ?? '' })) } : blank;
  const saved = store.get(key);
  const p = saved || structuredClone(base);
  const keep = () => store.set(key, p);
  const d = Object.assign(document.createElement('dialog'), { id: 'pe', className: 'panel' });
  put(d, html`<header><h2>${src ? '编辑' : '新增'}</h2><button class="ico" data-k="x" aria-label="关闭">${icon('x')}</button></header>
    <div><div class="f">图片<div id="pi"></div></div>
      <div class="two"><label class="f">名称<input name="name" maxlength="80" value="${p.name}"></label><label class="f">分类<input name="category" maxlength="12" list="cats" value="${p.category}"></label></div><datalist id="cats">${[...new Set(prods.map((x) => x.category).filter(Boolean))].map((c) => html`<option value="${c}">`)}</datalist>
      <div class="f">规格<div class="sku sku-h"><span>名称</span><span>价格</span><span>库存</span></div><div id="skus"></div><button class="btn soft sm" data-k="add" style="margin-top:10px">${icon('plus')}规格</button></div>
      <label class="f">每单限购<input name="limit" inputmode="numeric" maxlength="2" placeholder="不限" value="${p.limit}"></label>
      <label class="f">介绍<textarea name="description" maxlength="3000">${p.description}</textarea></label></div>
    <footer>${src && html`<button class="ico" data-k="del" aria-label="删除">${icon('trash')}</button>`}${sw('on', p.on, '上架')}<button class="btn" data-k="save">保存</button></footer>`);
  const skus = () => put($('#skus', d), p.skus.map((s, i) => html`<div class="sku" data-i="${i}"><input data-n="specName" maxlength="60" aria-label="规格名" value="${s.specName}"><input data-n="price" inputmode="decimal" aria-label="价格（元）" placeholder="¥" value="${s.price}"><input data-n="stock" inputmode="numeric" aria-label="库存" placeholder="不限" value="${s.stock}"><button class="ico" data-k="rm" aria-label="删除规格">${icon('x')}</button></div>`));
  skus();
  pics($('#pi', d), p.images, 9, keep);
  d.addEventListener('input', (e) => {
    const t = e.target, r = t.closest('[data-i]');
    if (r && t.dataset.n) p.skus[r.dataset.i][t.dataset.n] = t.value; else if (t.type === 'checkbox') p[t.name] = t.checked; else if (t.name) p[t.name] = t.value; else return;
    keep();
  });
  const close = () => { d.close(); };
  d.addEventListener('close', () => { d.remove(); if (route().a === 'products' && route().b) location.replace('#/products'); });
  d.addEventListener('click', async (e) => {
    if (e.target === d) return close();
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const k = b.dataset.k;
    if (k === 'x') return close();
    if (k === 'add') { p.skus.push({ specName: '', price: p.skus.at(-1)?.price ?? '', stock: '' }); skus(); keep(); $('.sku:last-child input', $('#skus', d)).focus(); }
    if (k === 'rm') { if (p.skus.length === 1) return toast('至少留一个规格', true); p.skus.splice(Number(b.closest('[data-i]').dataset.i), 1); skus(); keep(); }
    if (k === 'del' && await ask({ title: `删除「${src.name}」？`, body: '已下的订单不受影响', ok: '删除', danger: true })) {
      try { await api('DELETE', '/api/admin/products/' + src.id); store.del(key); close(); toast('已删除'); await loadProducts(); drawProducts(); } catch (x) { fail(x); }
    }
    if (k === 'save') {
      if (!p.name.trim()) { $('[name=name]', d).focus(); return toast('还没填名称', true); }
      const list = [];
      for (const [i, s] of p.skus.entries()) {
        const at = (n) => $(`#skus [data-i="${i}"] [data-n=${n}]`, d), st = String(s.stock).trim(), c = cents(s.price);
        if (!s.specName.trim()) { at('specName').focus(); return toast('还没填规格名', true); }
        if (Number.isNaN(c)) { at('price').focus(); return toast('价格填数字，最多两位小数', true); }
        if (st && !/^\d{1,6}$/.test(st)) { at('stock').focus(); return toast('库存填整数，留空为不限', true); }
        const o = { specName: s.specName, price: c };
        if (s.id) o.id = s.id;
        if (!s.id || st !== String(s.stock0)) o.stock = st === '' ? null : Number(st); // 没动过库存就不传，避免覆盖刚卖掉的数量
        list.push(o);
      }
      if (!/^\d{0,2}$/.test(String(p.limit).trim())) { $('[name=limit]', d).focus(); return toast('限购填 1 到 99，留空为不限', true); }
      const body = { name: p.name, limit: Number(p.limit) || 0, category: p.category, description: p.description, images: p.images, status: p.on ? 'on' : 'off', sort: src?.sort ?? (Math.max(0, ...prods.map((x) => x.sort)) + 1), skus: list };
      await busy(b, async () => {
        try { await api(src ? 'PUT' : 'POST', '/api/admin/products' + (src ? '/' + src.id : ''), body); store.del(key); close(); toast('已保存'); await loadProducts(); drawProducts(); } catch (x) { fail(x); }
      });
    }
  });
  document.body.append(d); d.showModal();
  if (saved && JSON.stringify(saved) !== JSON.stringify(base)) toast('已恢复没保存的内容', false, { label: '丢弃', run: () => { store.del(key); editProduct(id); } });
}

/* ================= 主页：板块编辑 + 实时预览 ================= */
const TYPES = { news: '动态', goods: '制品', gallery: '图集', text: '图文', banner: '横幅', events: '日程' };
let doc = null, opened = '';
const preview = () => $('#pv')?.contentWindow?.postMessage({ type: 'preview', site: doc }, location.origin);
function touch() { store.set('draft:site', doc); preview(); $('.savebar')?.removeAttribute('hidden'); }
async function pageHome() {
  try { site = (await api('GET', '/api/admin/settings')).site; } catch (e) { return fail(e); }
  if (route().a !== 'home') return;
  const saved = store.get('draft:site');
  doc = saved?.blocks ? { ...saved, acceptingOrders: site.acceptingOrders } : structuredClone(site);
  const dirty = JSON.stringify(doc) !== JSON.stringify(site);
  put(view, html`<div class="head"><h1>主页</h1><a class="ico" href="/" target="_blank" aria-label="打开主页">${icon('eye')}</a></div>
    <div class="stage on"><div><div class="box"><div class="two"><label class="f">社团名<input name="circleName" maxlength="24" value="${doc.circleName}"></label><label class="f">副标题<input name="tagline" maxlength="40" value="${doc.tagline}"></label></div>
      <label class="f">公告<input name="notice" maxlength="60" value="${doc.notice}"></label><div class="f">首屏轮播<div id="slides"></div></div><div class="f">立绘（透明底，没有轮播时显示）<div id="hero" class="fit"></div></div></div>
      <div id="blks"></div><div class="add">${Object.entries(TYPES).map(([k, v]) => html`<button class="btn soft sm" data-act="b-add" data-t="${k}">${icon('plus')}${v}</button>`)}</div>
      <div class="box" style="margin-top:22px"><div class="two"><label class="f">ICP 备案号<input name="icp" maxlength="50" value="${doc.icp}"></label><label class="f">公安备案号<input name="police" maxlength="50" value="${doc.police}"></label></div></div>
      <div class="savebar" ${raw(dirty ? '' : 'hidden')}><button class="btn soft" data-act="s-reset">放弃</button><button class="btn" data-act="s-save">发布</button></div></div>
    <div class="phone">${matchMedia('(min-width: 1160px)').matches && html`<iframe id="pv" src="/?preview" title="主页预览"></iframe>`}</div></div>`);
  const hero = doc.heroImage ? [doc.heroImage] : [];
  const slides = (doc.slides ||= []).map((x) => x.image);
  pics($('#slides'), slides, 8, () => { doc.slides = slides.map((image) => ({ image })); touch(); });
  pics($('#hero'), hero, 1, () => { doc.heroImage = hero[0] || ''; touch(); });
  $('.stage').addEventListener('input', (e) => { if (e.target.name in doc) { doc[e.target.name] = e.target.value; touch(); } });
  sortable($('#blks'), (items) => { const ids = items.map((x) => x.dataset.id); doc.blocks.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); touch(); });
  drawBlocks();
  if (saved && dirty) toast('已恢复没发布的修改');
}
addEventListener('message', (e) => { if (e.origin === location.origin && e.data?.type === 'preview-ready') preview(); });
function drawBlocks() {
  put($('#blks'), doc.blocks.map((b) => html`<section class="blk ${b.on ? '' : 'off'}" data-id="${b.id}"><header><button class="grip" data-drag aria-label="拖动排序，也可用方向键">${icon('drag')}</button><button data-act="b-open" data-id="${b.id}" aria-expanded="${String(opened === b.id)}">${b.title || TYPES[b.type]}<small>${b.type === 'gallery' ? `${b.images.length} 张` : b.title && b.title !== TYPES[b.type] ? TYPES[b.type] : ''}</small></button>
    <button class="ico" data-act="b-show" data-id="${b.id}" aria-label="${b.on ? '隐藏' : '显示'}">${icon(b.on ? 'eye' : 'off')}</button><button class="ico" data-act="b-del" data-id="${b.id}" aria-label="删除">${icon('trash')}</button></header>${opened === b.id && html`<div></div>`}</section>`));
  const b = doc.blocks.find((x) => x.id === opened), el = b && $(`.blk[data-id="${b.id}"] > div`);
  if (!el) return;
  put(el, html`<label class="f">标题<input data-b="title" maxlength="30" value="${b.title}"></label>${b.type === 'text' && html`<label class="f">正文<textarea data-b="body" maxlength="3000">${b.body}</textarea></label>`}${'image' in b && html`<div class="f">图片<div data-pics></div></div>`}${b.type === 'gallery' && html`<div class="f">图片<div data-pics></div></div>`}${b.type === 'events' && html`<div data-ev></div><button class="btn soft sm" data-act="ev-add" style="margin-top:10px">${icon('plus')}一场</button>`}${b.type === 'news' && html`<div data-nw></div><button class="btn soft sm" data-act="nw-add" style="margin-top:10px">${icon('plus')}一条</button>`}`);
  el.oninput = (e) => {
    if (e.target.dataset.b) b[e.target.dataset.b] = e.target.value;
    else if (e.target.dataset.e) b.items[e.target.closest('[data-i]').dataset.i][e.target.dataset.e] = e.target.value;
    else return;
    touch();
  };
  const box = $('[data-pics]', el);
  if (box && b.type === 'gallery') {
    const l = b.images.map((g) => g.image);
    pics(box, l, 300, () => { const old = new Map(b.images.map((g) => [g.image, g])); b.images = l.map((u) => old.get(u) || { image: u, title: '' }); touch(); });
  } else if (box) { const l = b.image ? [b.image] : []; pics(box, l, 1, () => { b.image = l[0] || ''; touch(); }); }
  if (b.type === 'news') put($('[data-nw]', el), b.items.map((e, i) => html`<div class="nw" data-i="${i}"><input data-e="date" maxlength="20" placeholder="日期" aria-label="日期" value="${e.date}"><input data-e="tag" maxlength="6" placeholder="标签" aria-label="标签" value="${e.tag}"><button class="ico" data-act="ev-del" data-i="${i}" aria-label="删除">${icon('x')}</button><input class="w" data-e="text" maxlength="80" placeholder="内容" aria-label="内容" value="${e.text}"><input class="w" data-e="url" maxlength="300" placeholder="链接 https://（选填）" aria-label="链接" value="${e.url}"></div>`));
  if (b.type === 'events') put($('[data-ev]', el), b.items.map((e, i) => html`<div class="ev" data-i="${i}"><input data-e="date" maxlength="30" placeholder="日期" aria-label="日期" value="${e.date}"><input data-e="name" maxlength="60" placeholder="活动" aria-label="活动" value="${e.name}"><input data-e="booth" maxlength="40" placeholder="摊位" aria-label="摊位" value="${e.booth}"><button class="ico" data-act="ev-del" data-i="${i}" aria-label="删除">${icon('x')}</button></div>`));
}

/* ================= 图片库 ================= */
let media = [], mediaMore = false;
const chosen = [];
async function pageMedia() {
  put(view, html`<div class="head"><h1>图片</h1></div><button class="drop" data-act="m-up">${icon('up')}拖进来，或点这里上传</button><div class="lib" id="lib"></div><div id="act"></div>`);
  dropzone($('.drop'), mediaAdd);
  chosen.length = 0; media = [];
  await mediaGet();
}
async function mediaGet() {
  try { const r = await api('GET', '/api/admin/media' + (media.length ? '?before=' + media.at(-1).createdAt : '')); media.push(...r.media); mediaMore = r.hasMore; drawMedia(); } catch (e) { fail(e); }
}
async function mediaAdd(files) { await uploadAll(files); media = []; await mediaGet(); }
function drawMedia() {
  if (!$('#lib')) return;
  put($('#lib'), html`${media.map((m) => { const i = chosen.indexOf(m.url); return html`<button data-act="m-sel" data-u="${m.url}" data-k="${i + 1}" aria-pressed="${String(i >= 0)}" aria-label="${m.original}" title="${m.original}">${pic(m.url)}</button>`; })}${mediaMore && html`<button data-act="m-more" aria-label="更多">${icon('plus')}</button>`}`);
  put($('#act'), chosen.length ? html`<div class="act"><b class="num">${chosen.length}</b>${chosen.length === 1 && html`<button class="ico" data-act="m-view" aria-label="看大图">${icon('eye')}</button>`}<button class="ico" data-act="m-del" aria-label="删除">${icon('trash')}</button><button class="btn sm" data-act="m-make">建成制品</button></div>` : '');
}
async function makeDrafts(items) {
  for (let i = 0; i < items.length; i += 50) await api('POST', '/api/admin/products/drafts', { items: items.slice(i, i + 50) });
  toast(`已建 ${items.length} 个，填好价格再上架`);
  location.hash = '#/products';
  if (route().a === 'products') pageProducts();
}

/* ================= 设置 ================= */
async function pagePromo() {
  let p, rules;
  try { ({ promo: p, rules } = await api('GET', '/api/admin/settings')); } catch (e) { return fail(e); }
  if (route().a !== 'promo') return;
  const qr = {};
  put(view, html`<div class="head"><h1>设置</h1></div><div class="box"><div class="bar" style="margin:0"><h2>关注有礼</h2>${sw('enabled', p.enabled, '显示')}</div><div style="display:flex;flex-wrap:wrap;gap:0 26px">${[['taobaoQr', '淘宝'], ['pddQr', '拼多多'], ['qqQr', 'QQ群']].map(([k, n]) => html`<div class="f">${n}<div class="fit" data-f="${k}"></div></div>`)}</div>
    <label class="f">QQ 群号<input name="qqGroupNo" inputmode="numeric" maxlength="12" value="${p.qqGroupNo}"></label><label class="f">文案<textarea name="promoText" maxlength="300">${p.promoText}</textarea></label><button class="btn" id="ps" style="margin-top:16px">保存</button></div>
    <div class="box"><h2>下单规则</h2><div class="two"><label class="f">订单保留（小时，0 为不自动取消）<input name="expireHours" inputmode="numeric" value="${rules.expireHours}"></label><label class="f">每人最多待取（笔）<input name="maxPending" inputmode="numeric" value="${rules.maxPending}"></label>
      <label class="f">每种制品每单最多（件，单独设了限购的除外）<input name="maxQty" inputmode="numeric" value="${rules.maxQty}"></label><label class="f">同一网络最多待取（笔，会场 WiFi 人多就调大）<input name="maxPerIp" inputmode="numeric" value="${rules.maxPerIp}"></label>
      <label class="f">库存低于多少提醒<input name="lowStock" inputmode="numeric" value="${rules.lowStock}"></label><label class="f">订单保存（天，1095 为三年）<input name="keepDays" inputmode="numeric" value="${rules.keepDays}"></label></div><button class="btn" id="rs" style="margin-top:16px">保存</button></div>
    <div class="box"><div class="bar" style="margin:0"><h2>摊位二维码</h2>${sw('boothOn', rules.boothOn, '只有扫码的人能下单')}</div><div class="qrbox" id="booth"></div></div>`);
  const v = (n) => $(`[name=${n}]`);
  const save = () => api('PUT', '/api/admin/promo', { enabled: v('enabled').checked, qqGroupNo: v('qqGroupNo').value, promoText: v('promoText').value, taobaoQr: qr.taobaoQr[0] || '', pddQr: qr.pddQr[0] || '', qqQr: qr.qqQr[0] || '' }).then(() => toast('已保存')).catch(fail);
  $$('[data-f]').forEach((el) => pics(el, (qr[el.dataset.f] = p[el.dataset.f] ? [p[el.dataset.f]] : []), 1, save));
  v('enabled').onchange = save;
  $('#ps').onclick = (e) => busy(e.currentTarget, save);
  const saveRules = async (over = {}) => {
    const n = (k) => (/^\d+$/.test(v(k).value.trim()) ? Number(v(k).value) : NaN);
    try { rules = (await api('PUT', '/api/admin/rules', { boothOn: v('boothOn').checked, expireHours: n('expireHours'), maxPending: n('maxPending'), maxPerIp: n('maxPerIp'), maxQty: n('maxQty'), keepDays: n('keepDays'), lowStock: n('lowStock'), ...over })).rules; toast('已保存'); drawBooth(); } catch (e) { v('boothOn').checked = rules.boothOn; fail(e); }
  };
  $('#rs').onclick = (e) => busy(e.currentTarget, () => saveRules());
  v('boothOn').onchange = () => saveRules();
  const drawBooth = () => {
    const url = location.origin + '/shop' + (rules.boothOn ? '?k=' + rules.boothKey : ''), q = qrcode(0, 'M');
    q.addData(url); q.make();
    const n = q.getModuleCount(), k = 16, c = Object.assign(document.createElement('canvas'), { width: (n + 8) * k, height: (n + 8) * k }), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#27336f';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * k, (y + 4) * k, k, k);
    put($('#booth'), html`<div><p class="mute" style="word-break:break-all;font-size:14px">${url}</p><div class="add" style="margin-top:12px"><button class="btn sm" data-q="save">${icon('save')}存图打印</button><button class="btn soft sm" data-q="copy">${icon('copy')}链接</button>${rules.boothOn && html`<button class="btn warn sm" data-q="new">换新码</button>`}</div></div>`);
    $('#booth').prepend(c);
    $('#booth').onclick = async (e) => {
      const b = e.target.closest('[data-q]')?.dataset.q;
      if (b === 'copy') copy(url);
      if (b === 'save') c.toBlob((x) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(x), download: '摊位二维码.png' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); });
      if (b === 'new' && await ask({ title: '换新码？', body: '旧二维码立刻不能下单，要重新打印', ok: '换新', danger: true })) saveRules({ renewKey: true });
    };
  };
  drawBooth();
}

/* ================= 操作 ================= */
const row = (b) => rows.find((o) => o.id === Number(b.dataset.id));
const blk = (b) => doc.blocks.find((x) => x.id === b.dataset.id);
const acts = {
  seg(b) { filter = { ...filter, q: '', status: b.dataset.s, page: 1 }; sel.clear(); $('#q').value = ''; $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); loadOrders(); },
  'q-clear'() { filter.q = ''; filter.page = 1; $('#q').value = ''; $('#q').focus(); loadOrders(); },
  sound(b) {
    if (audio) { audio.close(); audio = null; } else { audio = new (window.AudioContext || window.webkitAudioContext)(); beep(); }
    put(b, icon(audio ? 'bell' : 'mute')); toast(audio ? '新订单会响铃' : '已静音');
  },
  fresh: () => loadOrders(),
  page(b) { filter.page += Number(b.dataset.d); scrollTo(0, 0); loadOrders(); },
  'o-sel'(b) { const id = Number(b.dataset.id); if (b.checked) sel.add(id); else sel.delete(id); drawOrders(); },
  'sel-none'() { sel.clear(); drawOrders(); },
  'sel-src'() { const src = new Set(rows.filter((o) => sel.has(o.id)).map((o) => o.source)); for (const o of rows) if (o.status === 'pending' && src.has(o.source)) sel.add(o.id); drawOrders(); },
  async bulk(b) {
    if (!(await ask({ title: `取消这 ${sel.size} 笔？`, body: '不能恢复，库存会退回', ok: '全部取消', cancel: '保留', danger: true }))) return;
    await busy(b, () => api('POST', '/api/admin/orders/bulk-cancel', { ids: [...sel] }).then((r) => { toast(`已取消 ${r.cancelled} 笔`); sel.clear(); }).catch(fail));
    loadOrders();
  },
  'o-pickup': (b) => busy(b, async () => {
    const o = row(b);
    try {
      await api('POST', `/api/admin/orders/${o.id}/pickup`, { version: o.version });
      toast(`${o.pickupCode} 已取件`, false, { label: '撤回', run: () => undo(o.id) });
      if (filter.q) acts['q-clear']();
    } catch (e) { fail(e); }
    await loadOrders();
  }),
  'o-undo': (b) => busy(b, () => undo(Number(b.dataset.id))),
  async 'o-cancel'(b) {
    const o = row(b);
    if (!(await ask({ title: `取消 ${o.pickupCode}？`, body: '不能恢复，库存会退回', ok: '取消订单', cancel: '保留', danger: true }))) return;
    await busy(b, () => api('POST', `/api/admin/orders/${o.id}/cancel`, {}).then(() => toast('已取消')).catch(fail));
    loadOrders();
  },
  async 'p-toggle'(b) {
    const p = prods.find((x) => x.id === Number(b.dataset.id)), on = b.checked;
    if (on && p.skus.some((s) => s.price === 0) && !(await ask({ title: '价格是 0', body: '会显示为“无料”', ok: '上架', cancel: '先改价' }))) { b.checked = false; return; }
    try { await api('PATCH', `/api/admin/products/${p.id}/status`, { status: on ? 'on' : 'off' }); p.status = on ? 'on' : 'off'; b.closest('.row').className = 'row ' + p.status; } catch (e) { b.checked = !on; fail(e); }
  },
  async 'p-bulk'() { const up = await uploadAll(await chooseFiles(true).then((f) => (f.length ? f : Promise.reject()))); if (up.length) await makeDrafts(up.map((x) => ({ name: x.name, image: x.url }))).catch(fail); },
  'b-open'(b) { opened = opened === b.dataset.id ? '' : b.dataset.id; drawBlocks(); },
  'b-show'(b) { const x = blk(b); x.on = !x.on; drawBlocks(); touch(); },
  'b-del'(b) {
    const x = blk(b), i = doc.blocks.indexOf(x);
    doc.blocks.splice(i, 1); drawBlocks(); touch();
    toast('已删除', false, { label: '撤销', run: () => { doc.blocks.splice(i, 0, x); drawBlocks(); touch(); } });
  },
  'b-add'(b) {
    const t = b.dataset.t, id = t + '-' + uid().slice(0, 8);
    doc.blocks.push({ id, type: t, on: true, title: t === 'banner' ? '' : TYPES[t], ...(t === 'gallery' ? { images: [] } : t === 'news' ? { items: [{ date: dayText(Date.now()).slice(5).replace('-', '.'), tag: '', text: '', url: '' }] } : t === 'events' ? { items: [{ date: '', name: '', booth: '' }] } : t === 'text' ? { body: '', image: '' } : t === 'banner' ? { image: '' } : {}) });
    opened = id; drawBlocks(); touch();
    $(`.blk[data-id="${id}"]`).scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
  'ev-add'() { const x = doc.blocks.find((y) => y.id === opened); x.items.push({ date: '', name: '', booth: '' }); drawBlocks(); touch(); $('.ev:last-child input').focus(); },
  'nw-add'() { const x = doc.blocks.find((y) => y.id === opened); x.items.unshift({ date: dayText(Date.now()).slice(5).replace('-', '.'), tag: '', text: '', url: '' }); drawBlocks(); touch(); $('.nw [data-e=text]').focus(); },
  'ev-del'(b) { const x = doc.blocks.find((y) => y.id === opened); x.items.splice(Number(b.dataset.i), 1); drawBlocks(); touch(); },
  's-save': (b) => busy(b, async () => {
    // 空的日程行直接忽略，不拿报错烦人
    const body = { ...doc, blocks: doc.blocks.map((x) => (x.type === 'events' ? { ...x, items: x.items.filter((e) => e.name.trim() || e.date.trim() || e.booth.trim()) } : x.type === 'news' ? { ...x, items: x.items.filter((e) => e.text.trim()) } : x)) };
    try { site = (await api('PUT', '/api/admin/site', body)).site; Object.assign(conf.site, site); store.del('draft:site'); toast('已发布'); $('.savebar').hidden = true; menu(); } catch (e) { fail(e); }
  }),
  async 's-reset'() { if (await ask({ title: '放弃修改？', ok: '放弃', cancel: '继续编辑', danger: true })) { store.del('draft:site'); pageHome(); } },
  'm-up': async () => { const f = await chooseFiles(true); if (f.length) mediaAdd(f); },
  'm-more': mediaGet,
  'm-sel'(b) { const u = b.dataset.u, i = chosen.indexOf(u); if (i >= 0) chosen.splice(i, 1); else chosen.push(u); drawMedia(); $(`#lib [data-u="${u}"]`)?.focus({ preventScroll: true }); },
  'm-view': () => lightbox([chosen[0]]),
  async 'm-del'(b) {
    if (!(await ask({ title: `删除 ${chosen.length} 张？`, body: '不能恢复', ok: '删除', danger: true }))) return;
    await busy(b, async () => {
      let n = 0, err;
      for (const u of [...chosen]) { try { await api('DELETE', '/api/admin/media/' + u.split('/').pop()); n++; media = media.filter((m) => m.url !== u); chosen.splice(chosen.indexOf(u), 1); } catch (e) { err = e; } }
      if (err) toast(`${chosen.length} 张没删：${err.message}`, true); else toast(`已删除 ${n} 张`);
    });
    drawMedia();
  },
  'm-make': (b) => busy(b, () => makeDrafts(chosen.map((u) => ({ image: u, name: (media.find((m) => m.url === u)?.original || '').replace(/\.\w+$/, '') }))).catch(fail)),
  async logout() { try { await api('POST', '/api/admin/logout', {}); } catch {} location.reload(); },
};
async function undo(id) {
  try { const r = await api('POST', `/api/admin/orders/${id}/undo-pickup`, {}); toast(r.codeChanged ? `已撤回，新取件码 ${r.order.pickupCode}` : '已撤回', r.codeChanged); } catch (e) { fail(e); }
  await loadOrders();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  Promise.resolve(acts[b.dataset.act]?.(b)).catch(() => {});
});

/* ================= 实时 ================= */
let audio = null;
const beep = () => {
  if (!audio) return;
  audio.resume?.();
  [880, 1318].forEach((hz, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .14;
    o.frequency.value = hz; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .32);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .32);
  });
};
let es, up = false, was = false, ordTimer = 0;
/** 高峰期一秒来好几单，合并成最多每 400 毫秒刷新一次 */
const liveOrders = () => { ordTimer ||= setTimeout(() => {
  ordTimer = 0;
  // 手正放在列表上时不自动重排，否则卡片一挪就点成别人的单；先挂个提示，手移开或点它再刷新
  if (route().a === 'orders' && (over || Date.now() < touchUntil)) { waiting = true; put($('#pill'), html`<button class="btn sm gold pill" data-act="fresh">${icon('bell')}有新变化</button>`); } else loadOrders();
}, 400); };
let over = false, touchUntil = 0, waiting = false;
const settle = () => { if (waiting && !over && Date.now() >= touchUntil) loadOrders(); };
document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const was = over; over = !!e.target.closest?.('#list .card'); if (was && !over) settle(); }, { passive: true });
document.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && e.target.closest?.('#list')) { touchUntil = Date.now() + 2500; setTimeout(settle, 2600); } }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { over = false; settle(); });
const refresh = () => { loadOrders(); if (route().a === 'stats') pageStats(true); if (route().a === 'products' && !route().b) loadProducts().then(drawProducts).catch(() => {}); };
function connect() {
  es?.close();
  es = new EventSource('/api/admin/events');
  es.onopen = () => { up = true; if (was) refresh(); was = true; };
  es.onerror = () => { up = false; if (es.readyState === 2) rawApi('GET', '/api/admin/settings').catch((e) => { if (e.status === 401) location.reload(); }); };
  es.addEventListener('order', (e) => {
    const d = JSON.parse(e.data);
    if (d.isNew) { fresh.add(d.id); beep(); if (route().a !== 'orders') toast('新订单', false, { label: '查看', run: () => { location.hash = '#/orders'; } }); setTimeout(() => fresh.delete(d.id), 60000); }
    liveOrders();
    if (route().a === 'stats' && !statTimer) statTimer = setTimeout(() => { statTimer = 0; if (route().a === 'stats') pageStats(true); }, 1500);
  });
  es.addEventListener('catalog', () => { if (route().a === 'products' && !$('.lift') && !$('dialog[open]')) loadProducts().then(drawProducts).catch(() => {}); });
}
connect();
setInterval(() => { if (!document.hidden && !up) { loadOrders(); if (es.readyState === 2) connect(); } }, 15000); // 长连接不通时改为轮询
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

/* ================= 外框 ================= */
function menu() {
  const { a } = route();
  put($('#menu'), html`${word(conf.site.circleName || '后台')}${Object.entries(TABS).map(([k, [n, i]]) => html`<a href="#/${k}" ${raw(k === a ? 'aria-current="page"' : '')}>${icon(i)}${n}${k === 'orders' && stats.pending > 0 && html`<span class="dot">${stats.pending}</span>`}</a>`)}<span class="sp"></span><button data-act="logout">${icon('exit')}退出</button>`);
}
let last = '';
function render() {
  const { a, b } = route();
  menu();
  if (a === 'products' && last === 'products' && prods.length) { if (b) editProduct(b); else if ($('#pe')) $('#pe').close(); return; }
  $$('dialog.panel').forEach((d) => d.remove());
  last = a;
  scrollTo(0, 0);
  ({ orders: pageOrders, stats: pageStats, products: () => pageProducts(b), home: pageHome, media: pageMedia, promo: pagePromo })[a]();
}
addEventListener('hashchange', render);
addEventListener('beforeunload', (e) => { if (doc && route().a === 'home' && !$('.savebar')?.hidden) e.preventDefault(); });
api('GET', '/api/admin/settings').then((r) => { conf.site = r.site; render(); if (route().a !== 'orders') loadOrders(); }).catch(fail);
