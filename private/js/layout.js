/* 编辑主页：左边是真的主页，拖哪样动哪样，双击直接改字，右边能把新组件拖进去。
   六种设备各存各的：在哪个设备上调，只影响哪个设备。字、图、组件本身是共用的，摆在哪、多大、显不显示各管各的 */
import { $, $$, html, icon, patch, put, raw } from '/js/lib/dom.js';
import { uid } from '/js/lib/store.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { apply, BLANK, deviceOf, keepIn, leader, LETTERS, ratio, resolve } from '/js/lib/place.js';
import { api, fail, opts } from '/admin/js/core.js';
import { pickImages } from '/admin/js/pics.js';
import { dropzone, uploadAll } from '/admin/js/upload.js';
import { arrange, magnet, magnetSize, union } from '/admin/js/snap.js';
import { COLORS, ICONS, KITS, SHAPES, WIDGETS } from '/admin/js/widgets.js';
import { finish, grabAll, typed } from '/admin/js/typed.js';
import { dress } from '/js/lib/fmt.js';
import { FMT_NUMS, fmtBox, penBar, picBox, shapeBox, wrapText } from '/admin/js/fmtbox.js';

/** 尺寸要落在 home.css 里各设备的分界线内 */
const SIZES = [['pc', '电脑', 1920, 1080], ['laptop', '小笔记本', 1366, 768], ['tablet', '平板', 820, 1180], ['phone', '手机', 390, 844], ['small', '小手机', 360, 640], ['land', '手机横着', 844, 390]];
const NAMES = { name: '中文名', en: '英文名', tagline: '白色条', intro: '社团介绍', next: '场次卡', title: '标题', say: '正文' }, WIDE = ['intro', 'say'];
const FIELDS = [['x', '左右', 0, 100, '%'], ['y', '上下', 0, 100, '%'], ['s', '缩放', 5, 500, '%'], ['r', '旋转', -180, 180, '°'], ['w', '一行几个字', 0, 60, '']], FS = ['fs', '字号', 6, 400, 'px'], NUM = (n) => (n === 'fs' ? FS : FIELDS.find((f) => f[0] === n)), FIXED = '.x-img, .x-line, .x-shape';
/** 可以加跳转的 */
const LINKS = ['text', 'image', 'count', 'icon', 'shape', 'event'];
/** 能直接改的字：存在哪一项、最多多少字、能不能换行 */
const TEXTS = { 'hero.name': ['name', 16], 'hero.en': ['circleName', 24], 'hero.tagline': ['tagline', 40], 'hero.intro': ['intro', 300, true] };
const SHARED = ['name', 'circleName', 'tagline', 'intro', 'slides', 'extras', 'fmt'], round = (n) => Math.round(n * 10) / 10, clone = (x) => JSON.parse(JSON.stringify(x ?? null)), same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** doc 是主页现在的内容；look(内容) 补上公告这些只读的；save(改了什么) 存到网站，存好返回；closed(存过没有) */
export function openLayout({ doc: from, look, pages, save, closed }) {
  /** 你自己的窗口属于哪种设备，那种就按你窗口的大小预览：和你打开主页看到的一模一样 */
  const SCREENS = SIZES.map(([m, n, w, h]) => (m === deviceOf(window) ? [m, n, innerWidth, innerHeight, true] : [m, n, w, h]));
  const take = (x) => clone({ place: x.place, ...Object.fromEntries(SHARED.map((k) => [k, x[k] ?? (k === 'extras' ? [] : k === 'fmt' ? {} : '')])), blocks: x.blocks.map(({ id, title, body, bg, bgx, bgy, bgz }) => ({ id, title, body, bg, bgx, bgy, bgz })) });
  let now = take(from), base = clone(now), at = Math.max(0, SIZES.findIndex(([m]) => m === deviceOf(window))), page = 'hero', pick = '', k = 1, raf = 0, dead = false, ready = false, saved = false, typing = null, goods = [], shows = [], only = true, brush = null, sel = new Set(), zoom = 1, clip = []; const back = [], fwd = [], open = new Set();
  const dev = () => SCREENS[at][0], devName = () => SCREENS[at][1];
  const d = Object.assign(document.createElement('dialog'), { className: 'lay' });
  put(d, html`<header><h2>编辑主页</h2><div class="lay-scr" role="group" aria-label="设备">${SCREENS.map(([, n, w, h, me], i) => html`<button data-s="${i}" aria-pressed="false" title="${w} × ${h}${me ? '，就是你现在的窗口' : ''}">${n}</button>`)}</div><div class="seg lay-all" role="group" aria-label="改动影响哪些设备"><button data-only="1" aria-pressed="true" title="位置、字号、格式、显不显示，都只改眼前这个设备">只改当前</button><button data-only="" aria-pressed="false" title="改一次，六种设备一起改">所有设备</button></div><button class="ico" data-k="undo" aria-label="撤销" title="撤销（Ctrl Z）" disabled>${icon('back')}</button><button class="ico flip" data-k="redo" aria-label="重做" title="重做（Ctrl Y）" disabled>${icon('back')}</button><span class="lay-zoom"><button data-k="z-" aria-label="缩小画布" title="缩小画布（Ctrl −）">−</button><button data-k="z0" title="回到刚好放下（Ctrl 0）">100%</button><button data-k="z+" aria-label="放大画布" title="放大画布（Ctrl +）">+</button></span><button class="btn soft sm" data-k="x">关闭</button><button class="btn soft sm" data-k="all-save" hidden>全部保存</button><button class="btn sm" data-k="save"></button></header>
    <div class="lay-in"><div class="lay-stage"><div class="lay-frame"><iframe title="主页" src="/?preview&layout" tabindex="-1"></iframe><div class="lay-over" tabindex="0" aria-label="拖动，双击改字，方向键微调"></div><div class="pen-bar" hidden role="toolbar" aria-label="选中的字">${penBar()}</div><div class="lay-mq" hidden></div><textarea class="lay-edit" hidden aria-label="改字"></textarea></div></div>
    <aside data-tab="set"><div class="seg lay-tabs" role="group" aria-label="右边显示什么"><button data-tab="set" aria-pressed="true">调整</button><button data-tab="new" aria-pressed="false">加组件</button></div>${pages.length > 1 && html`<label class="f lay-page">正在编辑<select data-page aria-label="哪一页">${opts(pages, 'hero')}</select></label>`}
      <div class="lay-set"><p class="lay-auto" hidden></p><div class="lay-list"></div><div class="lay-form"></div><p class="lay-warn" role="status"></p><p class="hint">拖动会自动对齐，文字碰到别的会自己让开，按住 Alt 不吸，按住 Shift 走直线。按住 Shift 点，或在空处框一圈，能选好几个。双击改字，方向键一次一像素。</p>
        <details class="lay-box0"><summary>整页</summary><label class="f">照搬别的设备的摆法<select data-copy aria-label="照搬哪个设备"></select></label><div class="add"><button class="btn soft sm" data-k="bg">${icon('image')}换这一页的背景</button><button class="btn soft sm" data-k="reset">这一页恢复自动</button></div></details><details class="lay-box0"><summary>快捷键</summary><p class="hint">Ctrl C / X / V 复制、剪切、粘贴，能贴到别的页<br>Ctrl D 再来一份，Delete 删掉<br>Ctrl Z 撤销，Ctrl Y 重做<br>Ctrl B / I / U 加粗、斜体、下划线<br>Ctrl ] 和 [ 字大一点、小一点<br>Ctrl Shift C / V 复制格式、套用<br>Ctrl L 锁住，Ctrl + − 0 缩放画布<br>Ctrl S 保存</p></details></div>
      <div class="lay-add"><p class="hint">拖到主页上，或者点一下放在正中。只在现在这个设备上显示，别的设备要用，切过去打开「显示」。</p><div class="lay-new">${Object.entries(WIDGETS).map(([id, [n, i]]) => html`<button data-new="${id}">${icon(i)}${n}</button>`)}</div><h3>现成模板</h3><div class="lay-new kits">${Object.entries(KITS).map(([id, [n, l]]) => html`<button data-new="kit:${id}"><b>${n}</b>${l.map(([w]) => WIDGETS[w][0]).join('、')}</button>`)}</div></div></aside></div>`);
  document.body.append(d); d.showModal();
  const frame = $('iframe', d), wrap = $('.lay-frame', d), over = $('.lay-over', d), pen = $('.lay-edit', d), win = () => frame.contentWindow, doc = () => frame.contentDocument;
  const pageEl = () => doc()?.getElementById(page), els = () => $$('[data-p]', pageEl() || document.createElement('i')), key2 = (key) => key.slice(key.indexOf('.') + 1), extra = (key) => now.extras.find((x) => `${x.at}.${x.id}` === key), block = (id = page) => now.blocks.find((b) => b.id === id);
  const seen = (el) => el.getClientRects().length > 0 && win().getComputedStyle(el).visibility !== 'hidden' && (el.matches('.x') || !!el.textContent.trim()), pieces = () => els().filter(seen), el = (key) => els().find((x) => x.dataset.p === key);
  const label = (key) => { const x = extra(key); return x ? ([...(x.text || '').replace(/\s+/g, ' ')].slice(0, 8).join('') || kindOf(x)) : NAMES[key2(key)]; }, kindOf = (x) => ({ image: '图片', icon: '图标', line: '分隔线', shape: '形状', goods: goods.find((p) => p.id === x.pid)?.name || '商品卡', event: '下一场', qr: '二维码', count: '倒计时' })[x.type] || '组件';

  /* ---------- 屏幕大小 ---------- */
  function fit() {
    const [, , W, H] = SCREENS[at], s = $('.lay-stage', d), w = s.clientWidth - 34, h = s.clientHeight - 30; k = Math.max(.1, Math.min(w / W, h / H)) * zoom; s.classList.toggle('big', zoom > 1); $('[data-k=z0]', d).textContent = Math.round(zoom * 100) + '%';
    frame.style.cssText = `width:${W}px;height:${H}px;transform:scale(${k})`; wrap.style.width = W * k + 'px'; wrap.style.height = H * k + 'px';
  }
  /** 页面上要显示的整份主页 */
  const whole = () => look({ ...from, ...Object.fromEntries(SHARED.map((n) => [n, now[n]])), place: now.place, blocks: from.blocks.map((b) => ({ ...b, ...Object.fromEntries(Object.entries(block(b.id)).filter(([, v]) => v !== undefined && v !== null)) })) });
  let sending = 0; const sendSoon = () => { sending ||= requestAnimationFrame(() => { sending = 0; if (!dead) send(); }); }; // 打字时一帧最多发一次
  const send = () => win()?.postMessage({ type: 'preview', site: whole(), at: page }, location.origin);
  const later = (ms = 120) => setTimeout(() => { if (!dead) { show(); if (Object.keys(now.place[dev()] || {}).some((key) => key.startsWith(page + '.') && now.place[dev()][key].at)) { pin(); show(); } form(); } }, ms);
  const onMsg = (e) => { if (e.source === win() && e.origin === location.origin && e.data?.type === 'preview-ready') { ready = true; send(); later(700); doc().fonts?.addEventListener?.('loadingdone', () => { if (!dead) show(); }); } };
  const eye = new ResizeObserver(() => { if (!dead) fit(); }); // 窗口、右边（手机上是下面）那块的高矮一变，就重新摆好

  /* ---------- 改 ---------- */
  /** 这一页现在跟着哪个设备，自己调过的是空 */
  const follows = (m = dev()) => leader(now.place, m, page), at1 = (key, m = dev()) => now.place[follows(m) || m]?.[key], raw0 = (key) => ({ ...BLANK, ...at1(key) });
  /** 「点了去哪」里现成的 */
  const spots = () => [['/shop', '商店'], ['/shop/online', '网购'], ['/news', '全部公告'], ['/#follow', '关注我们'], ...shows.map((e) => [`/shop?e=${e.id}#/`, `展会：${e.name}`]), ...goods.map((p) => [`/shop#/p/${p.id}`, `商品：${p.name}`])];
  /** 要动手了：跟着别人的先抄一份过来，从此自己管自己的 */
  function own(m = dev()) { const from = follows(m); if (!from) return; for (const [key, p] of Object.entries(now.place[from])) if (key.startsWith(page + '.')) (now.place[m] ??= {})[key] = clone(p); for (const [key, f] of Object.entries(now.fmt)) if (key.startsWith(page + '.') && f[from]) f[m] = { ...clone(f[from]), ...f[m] }; }
  /** 「所有设备」：眼前这个改完，把改了的那几项照样用到别的设备上。位置用同样的百分比，字号按同样的倍数 */
  let before = null;
  const shot = () => clone(Object.fromEntries(Object.entries(now.place[dev()] || {}).filter(([key]) => key.startsWith(page + '.'))));
  function echo() {
    if (only || !before) return; const after = shot();
    for (const [key, a] of Object.entries(after)) {
      const b = before[key]; if (a.z || !a.at || (b && same(a, b))) continue; const moved = !b?.at || Math.abs(a.at[0] - b.at[0]) > .05 || Math.abs(a.at[1] - b.at[1]) > .05, big = b?.at?.[4] && a.at[4] ? a.at[4] * a.s / (b.at[4] * b.s) * ratio(a.at, win(), pageEl().getBoundingClientRect()) / ratio(b.at, win(), pageEl().getBoundingClientRect()) : a.s / (b?.s ?? 100);
      for (const [m, , W, H] of SCREENS) {
        if (m === dev() || follows(m) === dev()) continue; own(m); const p = (now.place[m] ??= {})[key] ??= { ...BLANK }; delete p.z;
        if (moved) p.at = [a.at[0], a.at[1], ...(p.at ? p.at.slice(2) : [W, H, 0, 0])]; if (Math.abs(big - 1) > .005) p.s = round(Math.max(5, Math.min(500, p.s * big)));
        for (const n of ['r', 'w', 'd']) if (a[n] !== (b?.[n] ?? BLANK[n])) p[n] = a[n]; for (const n of ['o', 'l']) if ((a[n] || 0) !== (b?.[n] || 0)) { if (a[n]) p[n] = 1; else delete p[n]; }
      }
    }
    before = after;
  }
  function remember() { const s = JSON.stringify(now); if (back.at(-1) !== s) back.push(s); if (back.length > 100) back.shift(); fwd.length = 0; steps(); if (!only) { pin(); before = shot(); } }
  const steps = () => { $('[data-k=undo]', d).disabled = !back.length; $('[data-k=redo]', d).disabled = !fwd.length; };
  /** 一样东西现在的样子。x y 是中心在预览画面的百分之几，和尺子上的数一样 */
  function get(key) {
    const p = raw0(key), r = pageEl()?.getBoundingClientRect(), [, , W, H] = SCREENS[at]; if (!r) return { ...p, x: 50, y: 50 };
    if (p.at) return { ...p, x: round((r.left + p.at[0] / 100 * r.width) / W * 100), y: round((r.top + p.at[1] / 100 * r.height) / H * 100) };
    const b = el(key)?.getBoundingClientRect(); return b?.width ? { ...p, x: round((b.left + b.width / 2) / W * 100), y: round((b.top + b.height / 2) / H * 100) } : { ...p, x: 50, y: 50 };
  }
  /** 记下它现在在画面的哪里、多大：以后换个窗口也照这个样子摆 */
  function anchor(key, cx, cy) {
    const x = el(key), r = pageEl().getBoundingClientRect(), b = x.getBoundingClientRect(), old = at1(key), [, , W, H] = SCREENS[at], am = parseFloat(x.style.getPropertyValue('--am')) || 1, sc = x.matches(LETTERS) ? (old?.s ?? 100) / 100 : 1, fs = (parseFloat(win().getComputedStyle(x).fontSize) || 16) * am / sc, r2 = (n) => Math.round(n * 100) / 100;
    const mid = [cx ?? (b.width ? (b.left + b.width / 2 - r.left) / r.width * 100 : 50), cy ?? (b.height ? (b.top + b.height / 2 - r.top) / r.height * 100 : 50)].map(r2);
    if (old?.at) return [...mid, ...(old.at[4] || !b.width ? old.at.slice(2) : [W, H, r2(fs), x.matches(FIXED) ? r2(x.offsetWidth * am) : 0])];
    return [...mid, W, H, b.width ? r2(fs) : 0, (WIDE.includes(key2(key)) || x.matches(FIXED)) && x.offsetWidth ? r2(x.offsetWidth * am / sc) : 0];
  }
  /** 动了这一页上的一样，同一页别的也按现在的样子定住：不然换个窗口，动过的和没动过的会错开 */
  function pin() { own(); const m = dev(); for (const x of pieces()) { const key = x.dataset.p, p = now.place[m]?.[key]; if (p?.at) { if (!p.at[4]) p.at = anchor(key, p.at[0], p.at[1]); continue; } (now.place[m] ??= {})[key] = { ...raw0(key), x: 0, y: 0, at: anchor(key), ...(!p && { z: 1 }) }; } }
  /** 只有 movers 里的会让开别的，没给就是正在改的这一个 */
  let movers = null;
  function set(key, part, lazy = false, skip = null) {
    pin(); const m = dev(), r = pageEl().getBoundingClientRect(), [, , W, H] = SCREENS[at], { z, at: spot, ...p } = { ...get(key), ...part };
    for (const [n, , lo, hi] of FIELDS) { const v = Math.max(lo, Math.min(hi, Number.isFinite(p[n]) ? p[n] : BLANK[n])); p[n] = n === 'x' || n === 'y' ? v : round(v); }
    const moved = 'x' in part || 'y' in part, cx = (p.x / 100 * W - r.left) / r.width * 100, cy = (p.y / 100 * H - r.top) / r.height * 100;
    (now.place[m] ??= {})[key] = { ...p, x: 0, y: 0, at: moved || !spot ? anchor(key, ...(moved ? [cx, cy] : [])) : spot };
    if (quiet) return; show(movers || [key]); if (lazy) { values(skip); soon(); } else { form(); marks(); }
  }
  /** 一次挪好几个：都算完再画一次。拖动时「哪些还没存」过一会儿再查，不每一下都查 */
  let quiet = false, wait = 0; const soon = () => { wait ||= setTimeout(() => { wait = 0; if (!dead) marks(); }, 160); };
  function setAll(list) { quiet = true; try { for (const [key, part] of list) set(key, part, true); } finally { quiet = false; } show(movers || list.map((x) => x[0])); values(); soon(); }
  /** 是文字的就调字号：真的把字变大，一行放不下自动换行。图、按钮、倒计时这些整块缩放 */
  const sized = (key) => !!text(key) && !['image', 'count', 'qr', 'button'].includes(extra(key)?.type);
  /** 现在画面上的字有多大（像素） */
  function fsOf(key) { const x = el(key), p = at1(key); if (!x) return 16; const cs = parseFloat(win().getComputedStyle(x).fontSize) || 16; return round(p?.at?.[4] ? Math.max(p.at[4] * p.s / 100 * ratio(p.at, win(), pageEl().getBoundingClientRect()), 0) : cs); }
  function size(key, v, lazy = false, skip = null) {
    pin(); const p = now.place[dev()]?.[key], x = el(key), [, , W, H] = SCREENS[at]; if (!p?.at || !x) return; v = Math.max(FS[2], Math.min(FS[3], round(v)));
    const r = pageEl().getBoundingClientRect(), f0 = fsOf(key), wide = p.at[5] ? Math.min(r.width * .92, p.at[5] * ratio(p.at, win(), r) * p.s / 100 * v / f0) : 0; // 框跟着变宽，到画面边上为止，再大就换行
    p.s = 100; p.at = [p.at[0], p.at[1], W, H, v, Math.round(wide * 100) / 100]; delete p.z; show(movers || [key]); if (lazy) { values(skip); soon(); } else { form(); marks(); }
  }
  /** 一起选中的文字，格式一起改 */
  const styled = () => { const l = picked().filter((key) => kindFmt(key) === kindFmt(pick)); return l.length ? l : [pick]; };
  /** 用哪种格式面板 */
  const kindFmt = (key) => { const t = extra(key)?.type; return t === 'image' ? 'pic' : ['shape', 'icon', 'line'].includes(t) ? 'shape' : text(key) ? 'text' : ''; };
  const locked = (key) => !!at1(key)?.l;
  function bigger(k2) { const l = styled().filter((key) => sized(key) && !locked(key)); if (!l.length) return; once(); for (const key of l) { const v = fsOf(key); size(key, k2 > 0 ? Math.max(v + 1, v * 1.1) : Math.min(v - 1, v / 1.1), true); } bake(l); form(); }
  /** 这一页上没有一样是真动过的，就全放开，回到默认排版 */
  function tidyUp() { const p = now.place[dev()]; if (!p) return; const keys = Object.keys(p).filter((key) => key.startsWith(page + '.')); if (keys.every((key) => p[key].z)) for (const key of keys) delete p[key]; if (!Object.keys(p).length) delete now.place[dev()]; }
  /** 把现在的位置画到主页上 */
  function show(movers = null) { const p = pageEl(); if (!p) return; dress(now.fmt, now.place, doc()); const full = resolve(now.place, true); for (const x of els()) apply(x, full); keepIn(p, movers); wake(); }
  function undo() { if (typing) write(false); const s = back.pop(); if (!s) return; fwd.push(JSON.stringify(now)); jump(s); }
  function redo() { if (typing) return; const s = fwd.pop(); if (!s) return; back.push(JSON.stringify(now)); jump(s); }
  function jump(s) { now = JSON.parse(s); sel.clear(); steps(); send(); show(); form(); later(); }

  /* ---------- 文字格式 ---------- */
  /** 现在这个设备上实际生效的 */
  const fmtOf = (key) => ({ ...now.fmt[key]?.all, ...now.fmt[key]?.[dev()] });
  /** part 里给 null 是去掉这一项。only 为真只改眼前这个设备，不然改所有设备共用的，同一项单独设过的以新的为准 */
  function format(key, part, lazy = false) {
    const f = (now.fmt[key] ??= {}), to = only ? dev() : 'all', put1 = (d, k, v) => { if (v === null) { if (f[d]) delete f[d][k]; if (only && d === dev() && f.all && k in f.all) { const old = f.all[k]; delete f.all[k]; for (const [m] of SCREENS) if (m !== d && f[m]?.[k] === undefined) (f[m] ??= {})[k] = old; } } else (f[d] ??= {})[k] = v; }; // 只在这个设备上去掉大家共用的：共用的拆开，别的设备各留一份
    for (const [k, v] of Object.entries(part)) { put1(to, k, v); if (!only) put1(dev(), k, null); }
    for (const d of Object.keys(f)) if (!Object.keys(f[d]).length) delete f[d]; if (!Object.keys(f).length) delete now.fmt[key];
    show([key]); marks(); if (!lazy) form();
  }
  const formatAll = (part, lazy) => { for (const key of styled()) format(key, part, true); if (!lazy) form(); };

  /* ---------- 哪些还没存 ---------- */
  const styles = (x, m) => Object.fromEntries(Object.entries(x.fmt || {}).filter(([, v]) => v[m]).map(([key, v]) => [key, v[m]])), both = (x) => styles(x, 'all');
  const moved = (m) => !same(now.place[m], base.place[m]) || !same(styles(now, m), styles(base, m)), shared = () => SHARED.some((n) => (n === 'fmt' ? !same(both(now), both(base)) : !same(now[n], base[n]))) || !same(now.blocks, base.blocks), dirty = () => shared() || SCREENS.some(([m]) => moved(m));
  function marks() {
    SCREENS.forEach(([m], i) => { const b = $(`[data-s="${i}"]`, d); b.setAttribute('aria-pressed', String(i === at)); b.classList.toggle('dirty', moved(m)); });
    const s = $('[data-k=save]', d), others = SCREENS.some(([m]) => m !== dev() && moved(m)); s.textContent = only ? `保存「${devName()}」` : '保存所有设备'; s.disabled = only ? !moved(dev()) && !shared() : !dirty(); $('[data-k=all-save]', d).hidden = !others || !only;
  }
  /** 存到网站，马上生效。all 不为真就只存眼前这个设备的摆法；字、图、组件是共用的，一起存 */
  async function store(all) {
    if (typing) write(true);
    const place = all ? clone(now.place) : clone(base.place); if (!all) { if (now.place[dev()]) place[dev()] = clone(now.place[dev()]); else delete place[dev()]; } place.v = 2;
    const fmt = {}; for (const key of new Set([...Object.keys(now.fmt), ...Object.keys(base.fmt)])) for (const m of ['all', ...SCREENS.map((x) => x[0])]) { let v = (all || m === 'all' || m === dev() ? now : base).fmt[key]?.[m]; if (!all && m !== 'all' && m !== dev()) { const a = base.fmt[key]?.all, b = now.fmt[key]?.all || {}, mine = now.fmt[key]?.[m] || {}; for (const n of Object.keys(a || {})) if (!(n in b) && n in mine && !(v && n in v)) v = { ...v, [n]: mine[n] }; } if (v) (fmt[key] ??= {})[m] = clone(v); }
    const change = { place, blocks: [] }; for (const n of SHARED) if (n === 'fmt' ? !same(fmt, base.fmt) : !same(now[n], base[n])) change[n] = n === 'fmt' ? fmt : clone(now[n]);
    for (const b of now.blocks) { const o = base.blocks.find((x) => x.id === b.id), c = Object.fromEntries(Object.keys(b).filter((n) => !same(b[n], o[n])).map((n) => [n, b[n]])); if (Object.keys(c).length) change.blocks.push({ id: b.id, ...c }); }
    const mine = clone(now); await save(change); saved = true; base = { ...mine, place, fmt }; marks(); toast(all ? '全部保存了，顾客那边已经是新的' : `「${devName()}」保存了，顾客那边已经是新的`);
  }

  /* ---------- 右边 ---------- */
  function form() {
    if (dead) return; echo(); const l = els(), on = pieces(); if (!l.some((x) => x.dataset.p === pick)) pick = on[0]?.dataset.p || l[0]?.dataset.p || '';
    patch($('.lay-list', d), l.length ? l.map((x) => { const key = x.dataset.p; return html`<button data-pick="${key}" class="${on.includes(x) ? '' : 'off'}" aria-pressed="${String(key === pick)}" title="${on.includes(x) ? '' : '这个设备上没显示'}">${locked(key) && icon('lock')}${label(key)}${!follows() && at1(key) && !at1(key).z && !extra(key) && html`<i title="调过"></i>`}</button>`; }) : html`<p class="hint">这一页还没有能调的，从上面拖一个进来</p>`);
    const p = pick && get(pick), x = extra(pick), t = text(pick), vis = on.some((o) => o.dataset.p === pick), look0 = { only, dev: devName(), brush: !!brush, own: !!now.fmt[pick]?.[dev()] };
    patch($('.lay-form', d), p ? html`${t ? html`<label class="f">文字${t[1] ? html`<textarea data-t maxlength="${t[0]}">${read(pick)}</textarea>` : html`<input data-t maxlength="${t[0]}" value="${read(pick)}">`}</label>` : key2(pick) === 'next' && html`<p class="hint">内容来自「展会」，在那边改。</p>`}
      ${x && ('url' in x || LINKS.includes(x.type)) && html`<label class="f">${x.type === 'qr' ? '扫了去哪' : '点了去哪'}<select data-e="url" aria-label="常用的去处">${opts([['', '从这里选，或在下面填网址'], ...spots()], spots().some(([u]) => u === x.url) ? x.url : '')}</select><input data-e="url" maxlength="600" value="${x.url || ''}" aria-label="网址" placeholder="https:// 或 /shop"><small>${x.type === 'event' ? '不填就是点哪场去哪场。填了，整块都去这里' : ['qr', 'button'].includes(x.type) ? '站内写 /shop、/news，别的网站写完整网址' : '不填就只是摆着看，点不了'}</small></label>`}
      ${x?.type === 'count' && html`<label class="f">倒数到（北京时间）<input type="datetime-local" data-e="to" value="${x.to}"></label><label class="f">到点以后显示<input data-e="done" maxlength="40" value="${x.done}"></label>`}
      ${x?.type === 'goods' && html`<label class="f">哪件商品<select data-e="pid">${opts(goods.map((p) => [p.id, p.name]), x.pid)}</select></label>`}${x?.type === 'event' && html`<p class="hint">自动显示正在办和接下来的展会，最多三场，一场一行。没有就不出现。</p>`}
      ${x?.type === 'icon' && html`<div class="lay-c icons" role="group" aria-label="图标">${ICONS.map(([c, n]) => html`<button data-i="${c}" aria-label="${n}" title="${n}" aria-pressed="${String(c === x.icon)}">${icon(c)}</button>`)}</div>`}${x?.type === 'button' && html`<div class="lay-c" role="group" aria-label="样子">${[['main', '彩色'], ['dark', '深色'], ['soft', '浅色']].map(([c, n]) => html`<button data-l="${c}" aria-pressed="${String(c === (x.look || 'main'))}">${n}</button>`)}</div>`}
      ${x?.type === 'shape' && html`<div class="lay-c" role="group" aria-label="形状">${SHAPES.map(([c, n]) => html`<button data-l="${c}" aria-pressed="${String(c === x.look)}">${n}</button>`)}</div>`}${x && (['icon', 'line', 'shape'].includes(x.type) || (x.type === 'text' && x.look !== 'rib')) && html`<div class="lay-c" role="group" aria-label="颜色">${COLORS.map(([c, n]) => html`<button data-c="${c}" aria-pressed="${String(c === x.color)}">${n}</button>`)}</div>`}
      ${vis && html`<div class="lay-al" role="group" aria-label="对齐">${[['l', '左边对齐'], ['c', '左右居中'], ['r', '右边对齐'], ['t', '上边对齐'], ['m', '上下居中'], ['b', '下边对齐']].map(([a, n]) => html`<button data-al="${a}" title="${n}${sel.size > 1 ? '' : '（对着画面）'}" aria-label="${n}"><i class="al-${a}" aria-hidden="true"></i></button>`)}${sel.size > 2 && html`<button data-al="dx">横向等距</button><button data-al="dy">竖向等距</button>`}</div>${sel.size > 1 && html`<p class="hint">选了 ${sel.size} 个，一起拖、一起对齐。</p>`}`}
      ${vis && { text: () => fmtBox(fmtOf(pick), { ...look0, many: !!t[1], plain: !el(pick)?.matches('.rib, .card, .badge, .btn, .x-count, .x-qr'), size: sized(pick) && html`<div class="lay-f size"><span>字号</span><input type="range" min="6" max="200" step="1" data-n="fs" value="${fsOf(pick)}" aria-label="字号"><input inputmode="decimal" maxlength="6" data-n="fs" value="${fsOf(pick)}" aria-label="字号数值"><i>px</i><button type="button" data-k="fs-" title="小一点（Ctrl [）" aria-label="字小一点">A−</button><button type="button" data-k="fs+" title="大一点（Ctrl ]）" aria-label="字大一点">A+</button></div>` }), pic: () => picBox(fmtOf(pick), look0), shape: () => shapeBox(fmtOf(pick), { ...look0, kind: x.type }) }[kindFmt(pick)]?.()}
      <div class="sws"><label class="sw"><input type="checkbox" role="switch" data-vis ${raw(vis ? 'checked' : '')} title="在「${devName()}」上显不显示">显示</label>
      ${vis && !el(pick)?.matches('.x-img, .x-icon, .x-line, .x-shape, .badge') && html`<label class="sw"><input type="checkbox" role="switch" data-over ${raw(raw0(pick).o ? 'checked' : '')} title="允许叠在别的文字上面，不自动让开">可以叠放</label>`}${vis && html`<label class="sw"><input type="checkbox" role="switch" data-lock ${raw(locked(pick) ? 'checked' : '')}>锁住</label>`}</div>
      ${vis && FIELDS.filter(([n]) => (n === 's' ? !sized(pick) : n !== 'w' || wraps(pick))).map(([n, nm, lo, hi, u]) => html`<label class="lay-f"><span>${nm}</span><input type="range" min="${lo}" max="${hi}" step="${n === 'w' ? 1 : .5}" data-n="${n}" value="${p[n]}" aria-label="${nm}"><input inputmode="decimal" maxlength="6" data-n="${n}" value="${p[n]}" aria-label="${nm}数值"><i>${u}</i></label>`)}
      <div class="add">${x?.type === 'image' && html`<button class="btn soft sm" data-k="pic">换图</button>`}${x && html`<button class="btn soft sm" data-k="twin">${icon('copy')}复制</button><button class="btn soft sm" data-k="up1">上移一层</button><button class="btn soft sm" data-k="down1">下移一层</button><button class="btn soft sm" data-k="up">放到最上面</button><button class="btn soft sm" data-k="down">放到最下面</button>`}${x ? html`<button class="btn soft sm" data-k="del">${icon('trash')}删掉</button>` : html`<button class="btn soft sm" data-k="one" ${raw(at1(pick) && !at1(pick).z ? '' : 'disabled')}>复位</button>`}</div>` : '');
    const from = follows(), auto = $('.lay-auto', d), kin = SCREENS.filter(([m]) => m !== dev() && follows(m) === dev()).map((x) => x[1]); auto.hidden = !from && !kin.length; put(auto, from ? html`「${devName()}」自动跟着「${SCREENS.find((x) => x[0] === from)[1]}」，不用单独调。在这里动一下，就从此自己管自己的。` : kin.length ? html`${kin.map((n) => `「${n}」`).join('')}没单独调过，会自动跟着这里变。` : '');
    sync();
    put($('[data-copy]', d), opts([['', '选一个'], ...SCREENS.filter(([m]) => m !== dev()).map(([m, n]) => [m, n])], '')); marks();
  }
  /** 表单只改变了的地方，正在点、正在填的框不会被换掉；框里的值在这里对一遍 */
  function sync() {
    for (const x of $$('.lay-form [data-fold]', d)) x.open = open.has(x.dataset.fold) || x.hasAttribute('open'); if (!pick) return; const now1 = document.activeElement, x = extra(pick), f = fmtOf(pick), to = (i, v) => { if (i && i !== now1 && i.value !== String(v)) i.value = v; };
    values(now1); to($('.lay-form [data-t]', d), read(pick)); for (const i of $$('.lay-form [data-e]', d)) to(i, x?.[i.dataset.e] ?? ''); for (const i of $$('.lay-form [data-fs]', d)) i.value = String(f[i.dataset.fs] ?? ''); for (const i of $$('.lay-form [data-fc]', d)) if (f[i.dataset.fc]) to(i, f[i.dataset.fc]);
    const vis = pieces().some((o) => o.dataset.p === pick), p = at1(pick); for (const [n, v] of [['vis', vis], ['over', !!p?.o], ['lock', !!p?.l]]) { const i = $(`.lay-form [data-${n}]`, d); if (i) i.checked = v; }
  }
  /** 能定一行几个字的 */
  const wraps = (key) => WIDE.includes(key2(key)) || key2(key) === 'tagline' || extra(key)?.type === 'text' && extra(key).look !== 'badge';
  /** 拖的时候只改数字，不重画表单 */
  function values(skip = null) { const f = fmtOf(pick); $$('.lay-form [data-fn]', d).forEach((i) => { if (i !== skip) i.value = f[i.dataset.fn] ?? FMT_NUMS[i.dataset.fn][3]; }); const p = get(pick); $$('.lay-form [data-n]', d).forEach((i) => { if (i !== skip) i.value = i.dataset.n === 'fs' ? fsOf(pick) : p[i.dataset.n]; }); const b = $('[data-k=one]', d); if (b) b.disabled = !at1(pick) || !!at1(pick).z; }

  function tab(n) { $('aside', d).dataset.tab = n; $$('.lay-tabs button', d).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === n))); $('aside', d).scrollTop = 0; }

  /* ---------- 改字 ---------- */
  /** [最多几个字, 能不能换行]，不能改的给 null */
  function text(key) { if (!key) return null; const x = extra(key); if (x) return { image: x.look === 'photo' ? [30] : null, icon: null, line: null, goods: null, event: null, button: [20], count: [40], qr: [30] }[x.type] ?? (x.type === 'text' ? [['rib', 'badge'].includes(x.look) ? 60 : 300, !['rib', 'badge'].includes(x.look)] : null); if (TEXTS[key]) return TEXTS[key].slice(1); return key2(key) === 'title' ? [30] : key2(key) === 'say' ? [3000, true] : null; }
  const read = (key) => extra(key)?.text ?? (TEXTS[key] ? now[TEXTS[key][0]] : block(key.split('.')[0])?.[key2(key) === 'say' ? 'body' : 'title']) ?? '';
  /** 这些不能空着，空了就等于没有这个东西 */
  const must = (key) => key === 'hero.name' || ['text', 'button'].includes(extra(key)?.type);
  function wording(key, v) { const x = extra(key); if (x) x.text = v; else if (TEXTS[key]) now[TEXTS[key][0]] = v; else block(key.split('.')[0])[key2(key) === 'say' ? 'body' : 'title'] = v; sendSoon(); soon(); wake(); }
  function type(key) { const t = text(key); if (!t) return toast(key2(key) === 'next' ? '内容来自「展会」，在那边改' : '这个没有字，在右边改'); if (typing) write(true); remember(); typing = { key, was: read(key), many: !!t[1] }; pen.maxLength = t[0]; pen.value = typing.was; pen.hidden = false; $('.pen-bar', d).hidden = !typing.many; over.dataset.key = ''; pen.focus(); pen.select(); }
  /** 写完了。ok 为假是不要了；名字不能空着 */
  function write(ok) { if (!typing) return; const { key, was } = typing; typing = null; pen.hidden = true; $('.pen-bar', d).hidden = true; if (!ok) wording(key, was); else if (!read(key).trim() && must(key)) { wording(key, was); toast('不能空着，不要了就点「删掉」或关掉「显示」', true); } if (read(key) === was) { back.pop(); $('[data-k=undo]', d).disabled = !back.length; } form(); later(); }
  pen.addEventListener('input', () => { if (!typing.many) pen.value = pen.value.replace(/\n/g, ''); wording(typing.key, pen.value); });
  pen.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing) return; const mark = (e.ctrlKey || e.metaKey) && { b: '**', i: '^^', u: '__' }[e.key.toLowerCase()]; if (mark && typing.many) { e.preventDefault(); return wrapText(pen, mark); } if (e.key === 'Escape') { e.preventDefault(); write(false); } else if (e.key === 'Enter' && (!typing.many || e.ctrlKey || e.metaKey)) { e.preventDefault(); write(true); } });
  const bar = $('.pen-bar', d); pen.addEventListener('blur', (e) => { if (!bar.contains(e.relatedTarget)) write(true); });
  bar.addEventListener('focusout', (e) => { if (e.relatedTarget !== pen && !bar.contains(e.relatedTarget)) write(true); });
  bar.addEventListener('change', (e) => { const t = e.target, v = t.value; if (!t.dataset.pen || !typing) return; if (v && !wrapText(pen, t.dataset.pen === 'mark' ? '底' + v : v)) toast('先选中几个字', true); if (t.dataset.pen === 'size') t.value = ''; pen.focus(); });

  /* ---------- 拖进新组件 ---------- */
  /** px py 是预览里的坐标；不给就放正中。只在眼前这个设备上显示，别的设备要用再去打开。l 是 [组件, 横向纵向偏多少, 内容, 位置] */
  function add(l, px, py) {
    const r = pageEl()?.getBoundingClientRect(), [, , W, H] = SCREENS[at]; if (!r) return; if (now.extras.length + l.length > 60) return toast('最多 60 个组件', true);
    const here = Object.entries(now.place[follows() || dev()] || {}).filter(([key]) => key.startsWith(page + '.x-')).map(([, p]) => p); let shift = 0; while (px === undefined && shift < 40 && here.some((p) => p.at && Math.abs(p.at[0] - 50 - shift) < 1 && Math.abs(p.at[1] - 50 - shift) < 1)) shift += 4; // 点一下放正中：那儿已经有了就错开一点
    const x0 = px === undefined ? shift : (px - r.left) / r.width * 100 - 50, y0 = py === undefined ? shift : (py - r.top) / r.height * 100 - 50, near = (v) => round(Math.max(-60, Math.min(60, v))); remember(); own();
    for (const [kind, dx = 0, dy = 0, more, pos] of l) { const x = { id: 'x-' + uid().slice(0, 8), at: page, text: '', color: 'white', ...WIDGETS[kind][2](), ...more }; now.extras.push(x); pick = `${page}.${x.id}`; (now.place[dev()] ??= {})[pick] = { ...BLANK, ...pos, d: 1, at: [50 + near(x0 + dx), 50 + near(y0 + dy), W, H, 0, 0] }; }
    const fresh = now.extras.slice(-l.length).map((x) => `${x.at}.${x.id}`); tab('set'); send(); marks(); later(); setTimeout(() => { if (dead) return; pin(); show(fresh); bake(fresh); form(); }, 260); setTimeout(() => { if (!dead) over.focus({ preventScroll: true }); }, 150);
  }
  async function place(kind, px, py) {
    if (kind.startsWith('kit:')) { add(KITS[kind.slice(4)][1], px, py); return toast('放好了，双击改字', false, { label: '撤销', run: undo }); }
    let more; const w = WIDGETS[kind][2](); if (w.type === 'image') { const [u] = await pickImages(1, true); if (!u || dead) return; more = { image: u }; }
    if (w.type === 'goods') { if (!goods.length) return toast('还没有上架的商品', true); more = { pid: goods[0].id }; } if (w.type === 'event' && !shows.some((e) => e.startsOn && e.accepting !== false)) return toast('现在没有填了日期、正在接单的展会', true); add([[kind, 0, 0, more]], px, py);
  }
  d.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-new]'); if (!b || e.button) return; e.preventDefault(); const kind = b.dataset.new, ghost = Object.assign(document.createElement('div'), { className: 'lay-ghost', textContent: (kind.startsWith('kit:') ? KITS[kind.slice(4)] : WIDGETS[kind])[0] }), x0 = e.clientX, y0 = e.clientY; let on = false; try { b.setPointerCapture(e.pointerId); } catch { /* 已经抬起来了 */ }
    const inside = (m) => { const r = over.getBoundingClientRect(); return m.clientX > r.left && m.clientX < r.right && m.clientY > r.top && m.clientY < r.bottom ? [(m.clientX - r.left) / k, (m.clientY - r.top) / k] : null; };
    const move = (m) => { if (!on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return; on = true; d.append(ghost); } ghost.style.translate = `${m.clientX}px ${m.clientY}px`; over.classList.toggle('drop', !!inside(m)); };
    const end = (m) => { b.removeEventListener('pointermove', move); b.removeEventListener('pointerup', end); b.removeEventListener('pointercancel', end); ghost.remove(); over.classList.remove('drop'); if (m.type === 'pointercancel') return; const p = inside(m); if (on ? p : true) place(kind, ...(on ? p : [])); };
    b.addEventListener('pointermove', move); b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
  });
  let drop = [0, 0]; over.addEventListener('dragover', (e) => { const r = over.getBoundingClientRect(); drop = [(e.clientX - r.left) / k, (e.clientY - r.top) / k]; });
  dropzone(over, async (f) => { const at0 = drop, l = await uploadAll(f, true); if (!dead && l.length) add(l.map((x, i) => ['image', i * 3, i * 3, { image: x.url }]), ...at0); }); // 电脑里的图直接拖进来

  /* ---------- 左边的框 ---------- */
  let guide = null, stir = 0, looked = 0; // 正在拖的时候要画的参考线；最近一次有动静是什么时候
  function wake() { stir = performance.now(); }
  for (const n of ['pointerdown', 'pointermove', 'keydown', 'input', 'click', 'scroll']) d.addEventListener(n, wake, true);
  const picked = () => { const on = new Set(pieces().map((x) => x.dataset.p)); return [...new Set([pick, ...sel])].filter((key) => on.has(key)); };
  function tick() {
    if (dead) return; raf = requestAnimationFrame(tick); const t0 = performance.now(); if (!ready || (t0 - stir > 500 && t0 - looked < 300)) return; looked = t0; // 没人动它时一秒只看三次，不白占处理器
    const l = pieces(), r = l.map((x) => x.getBoundingClientRect()), key = JSON.stringify([k, at, pick, [...sel], guide, l.map((x) => locked(x.dataset.p)), l.map((x) => x.dataset.p), r.map((b) => [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 2)))]); if (over.dataset.key === key) return; over.dataset.key = key;
    const [, , W, H] = SCREENS[at], one = sel.size < 2, px = (o) => (o.axis === 'x' ? `left:${o.at * k}px;top:${o.a * k}px;height:${(o.b - o.a) * k}px` : `top:${o.at * k}px;left:${o.a * k}px;width:${(o.b - o.a) * k}px`), gp = (o) => (o.axis === 'x' ? `top:${o.at * k}px;left:${o.a * k}px;width:${(o.b - o.a) * k}px` : `left:${o.at * k}px;top:${o.a * k}px;height:${(o.b - o.a) * k}px`);
    patch(over, html`${[10, 20, 30, 40, 50, 60, 70, 80, 90].map((n) => html`<i class="ax v ${n === 50 ? 'mid' : ''}" style="left:${n}%"><b>${n}</b></i><i class="ax h ${n === 50 ? 'mid' : ''}" style="top:${n}%"><b>${n}</b></i>`)}${l.map((x, i) => html`<div class="lay-box ${x.dataset.p === pick ? 'on' : sel.has(x.dataset.p) ? 'also' : ''}" data-box="${x.dataset.p}" ${raw(locked(x.dataset.p) ? 'data-lock' : '')} style="left:${r[i].left * k}px;top:${r[i].top * k}px;width:${r[i].width * k}px;height:${r[i].height * k}px"><span>${label(x.dataset.p)}${x.dataset.p === pick && html`　${Math.round((r[i].left + r[i].width / 2) / W * 100)}, ${Math.round((r[i].top + r[i].height / 2) / H * 100)}`}</span>${x.dataset.p === pick && one && !locked(pick) && html`<b class="turn" data-h="r" title="按住转"></b><b class="pull" data-h="s" title="按住拉大小"></b>${wraps(pick) && html`<b class="side" data-h="w" title="按住拉宽窄，字自动换行"></b>`}`}</div>`)}${guide && html`${guide.lines.map((o) => html`<i class="mag ${o.axis} ${o.page ? 'page' : ''}" style="${px(o)}"></i>`)}${guide.gaps.map((o) => html`<i class="gap ${o.axis}" style="${gp(o)}"><b>${o.n}</b></i>`)}`}`);
    if (typing) { const i = l.findIndex((x) => x.dataset.p === typing.key), b = i < 0 ? { left: W / 2 - 100, top: H / 2, width: 200, height: 60 } : r[i], w = Math.max(200, b.width * k + 24), h = Math.max(typing.many ? 90 : 44, b.height * k + 10); pen.style.cssText = `left:${Math.max(0, Math.min(W * k - w, b.left * k - 12))}px;top:${Math.max(0, Math.min(H * k - h, b.top * k - 5))}px;width:${w}px;height:${h}px`; const bar = $('.pen-bar', d), top = Math.max(0, Math.min(H * k - h, b.top * k - 5)); bar.style.left = `${Math.max(0, Math.min(W * k - 330, b.left * k - 12))}px`; bar.style.top = `${top > 50 ? top - 46 : top + h + 4}px`; }
    const hit = []; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const a = r[i], b = r[j], ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (ox > 6 && oy > Math.min(a.height, b.height) * .25 && ![l[i], l[j]].some((x) => x.matches('.x-img, .x-icon, .x-line, .card, .badge'))) hit.push(`「${label(l[i].dataset.p)}」和「${label(l[j].dataset.p)}」叠在一起了`); }
    const w = $('.lay-warn', d), s = hit.join('；'); const e0 = el(pick), p0 = at1(pick), shrunk = e0 && p0?.at?.[4] && sized(pick) && parseFloat(e0.style.getPropertyValue('--am')) < ratio(p0.at, win(), pageEl().getBoundingClientRect()) * .985;
    const said = [s, shrunk && `「${label(pick)}」在这个画面里放不下，已经自动缩小显示。换行、调小或者挪开别的字就好`].filter(Boolean).join('；'); if (w.textContent !== said) w.textContent = said;
  }
  /** 上面的圆点是转，右下角的方块是拉大小。都绕着自己的中心 */
  over.addEventListener('pointerdown', (e) => {
    const h = e.target.dataset.h; if (!h || e.button) return; e.preventDefault(); e.stopImmediatePropagation(); if (typing) write(true); over.focus({ preventScroll: true });
    const key = pick, p0 = get(key), b = el(key).getBoundingClientRect(), o = over.getBoundingClientRect(), cx = o.left + (b.left + b.width / 2) * k, cy = o.top + (b.top + b.height / 2) * k, ang = (m) => Math.atan2(m.clientY - cy, m.clientX - cx) * 180 / Math.PI, len = (m) => Math.max(4, Math.hypot(m.clientX - cx, m.clientY - cy)), f0 = fsOf(key), tilt = ((parseFloat(win().getComputedStyle(el(key)).rotate) || 0) * Math.PI) / 180, side = (m) => Math.abs((m.clientX - cx) * Math.cos(tilt) + (m.clientY - cy) * Math.sin(tilt)) / k * 2, a0 = ang(e), l0 = len(e), rest = pieces().filter((x) => x.dataset.p !== key).map((x) => x.getBoundingClientRect()), cs = win().getComputedStyle(el(key)), inset = cs.boxSizing === 'content-box' ? parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) : 0; let on = false;
    try { over.setPointerCapture(e.pointerId); } catch { /* 已经抬起来了 */ }
    const move = framed((m) => { if (m.pointerId !== e.pointerId) return; if (!on) { on = true; remember(); over.classList.add('moving'); } if (h === 'w') return set(key, { w: Math.max(1, Math.min(60, (side(m) - inset) / f0)) }, true); if (h === 's') { const n = m.altKey ? len(m) / l0 : magnetSize(b, len(m) / l0, rest, SCREENS[at][2], SCREENS[at][3], 6 / k); return sized(key) ? size(key, f0 * n, true) : set(key, { s: p0.s * n }, true); } let r = p0.r + ang(m) - a0; r = ((r + 540) % 360) - 180; const to = Math.round(r / 15) * 15; if (m.shiftKey || (!m.altKey && Math.abs(r - to) < 3)) r = to; set(key, { r: r === -180 ? 180 : r }, true); }); // 接近 15 度的整倍数时吸过去，按住 Alt 不吸
    const end = (m) => { if (m.pointerId !== e.pointerId) return; for (const n of ['pointerup', 'pointercancel']) over.removeEventListener(n, end); over.removeEventListener('pointermove', move); move.flush(); over.classList.remove('moving'); if (on) bake([key]); form(); };
    over.addEventListener('pointermove', move); for (const n of ['pointerup', 'pointercancel']) over.addEventListener(n, end);
  });
  /** 鼠标一帧能报好几次位置，只算最后那次 */
  function framed(fn) { let id = 0, last = null; const run = () => { id = 0; const e = last; last = null; if (e && !dead) fn(e); }; return Object.assign((e) => { last = e; id ||= requestAnimationFrame(run); }, { flush() { if (id) { cancelAnimationFrame(id); run(); } } }); }
  let tap = [0, ''];
  const choose = (key, more) => { if (more) { if (!sel.size) sel.add(pick); if (sel.has(key) && sel.size > 1) { sel.delete(key); if (pick === key) pick = [...sel][0]; } else { sel.add(key); pick = key; } } else { sel.clear(); pick = key; } if (sel.size === 1) sel.clear(); form(); };
  over.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-box]'); if (typing) write(true); over.focus({ preventScroll: true }); if (e.button) return; e.preventDefault(); if (!b) return marquee(e);
    const key = b.dataset.box; if (e.shiftKey || e.ctrlKey || e.metaKey) return choose(key, true); const inside = sel.has(key); if (!inside) { if (pick !== key || sel.size) choose(key); } else if (pick !== key) { pick = key; form(); }
    const twice = e.timeStamp - tap[0] < 400 && tap[1] === key; tap = [e.timeStamp, key];
    const mine = picked().filter((id) => !locked(id)); if (!mine.length) { if (twice) { tap = [0, '']; type(key); } return; } const start = mine.map((id) => [id, get(id)]), r0 = union(mine.map((id) => el(id).getBoundingClientRect())), [, , W, H] = SCREENS[at], x0 = e.clientX, y0 = e.clientY, others = pieces().filter((x) => !mine.includes(x.dataset.p)).map((x) => x.getBoundingClientRect()); let on = false;
    try { over.setPointerCapture(e.pointerId); } catch { /* 已经抬起来了 */ }
    const move = framed((m) => {
      if (m.pointerId !== e.pointerId) return; if (!on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 3) return; on = true; remember(); over.classList.add('moving'); }
      let dx = (m.clientX - x0) / k, dy = (m.clientY - y0) / k, axis = ''; if (m.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) { dy = 0; axis = 'x'; } else { dx = 0; axis = 'y'; } } // 按住 Shift 只横着或只竖着走
      guide = m.altKey ? null : magnet({ left: r0.left + dx, right: r0.right + dx, top: r0.top + dy, bottom: r0.bottom + dy, width: r0.width, height: r0.height }, others, W, H, 6 / k, axis); if (guide) { dx += guide.dx; dy += guide.dy; } // 按住 Alt 不吸
      movers = mine; setAll(start.map(([id, p]) => [id, { x: p.x0 + dx / W * 100, y: p.y0 + dy / H * 100 }])); movers = null;
    });
    for (const x of start) { const q = el(x[0]).getBoundingClientRect(); x[1].x0 = (q.left + q.width / 2) / W * 100; x[1].y0 = (q.top + q.height / 2) / H * 100; }
    const end = (m) => { if (m.pointerId !== e.pointerId) return; over.removeEventListener('pointermove', move); over.removeEventListener('pointerup', end); over.removeEventListener('pointercancel', end); move.flush(); over.classList.remove('moving'); guide = null; if (on) { tap = [0, '']; bake(mine); form(); } else if (m.type === 'pointerup') { if (twice) { tap = [0, '']; type(key); } else if (inside && sel.size) choose(key); } };
    over.addEventListener('pointermove', move); over.addEventListener('pointerup', end); over.addEventListener('pointercancel', end);
  });
  /** 在空的地方拖：框到的都选上 */
  function marquee(e) {
    const mq = $('.lay-mq', d), o = over.getBoundingClientRect(), x0 = e.clientX - o.left, y0 = e.clientY - o.top; let on = false; try { over.setPointerCapture(e.pointerId); } catch { /* 已经抬起来了 */ }
    const rect = (m) => { const x = Math.max(0, Math.min(o.width, m.clientX - o.left)), y = Math.max(0, Math.min(o.height, m.clientY - o.top)); return { l: Math.min(x, x0), t: Math.min(y, y0), r: Math.max(x, x0), b: Math.max(y, y0) }; };
    const move = (m) => { if (m.pointerId !== e.pointerId) return; const r = rect(m); if (!on && Math.hypot(r.r - r.l, r.b - r.t) < 4) return; on = true; mq.hidden = false; mq.style.cssText = `left:${r.l}px;top:${r.t}px;width:${r.r - r.l}px;height:${r.b - r.t}px`; };
    const end = (m) => { if (m.pointerId !== e.pointerId) return; over.removeEventListener('pointermove', move); over.removeEventListener('pointerup', end); over.removeEventListener('pointercancel', end); mq.hidden = true; if (!on || m.type === 'pointercancel') { if (sel.size) { sel.clear(); form(); } return; } const r = rect(m), hit = pieces().filter((x) => { const b = x.getBoundingClientRect(); return b.right * k > r.l && b.left * k < r.r && b.bottom * k > r.t && b.top * k < r.b; }).map((x) => x.dataset.p); if (!hit.length) return; sel = new Set(hit.length > 1 ? hit : []); pick = hit[0]; form(); };
    over.addEventListener('pointermove', move); over.addEventListener('pointerup', end); over.addEventListener('pointercancel', end);
  }
  /** 拖出画面时页面会把它拉回来：数字也改成拉回来以后的，不然下次要拖很远才动 */
  /** 让开、拉回来以后停在哪，就存哪：顾客那边看到的才一样 */
  function bake(keys) { const [, , W, H] = SCREENS[at], l = keys.map((key) => [key, el(key)?.getBoundingClientRect()]).filter((x) => x[1]?.width); if (!l.length) return; movers = keys; setAll(l.map(([key, b]) => [key, { x: (b.left + b.width / 2) / W * 100, y: (b.top + b.height / 2) / H * 100 }])); movers = null; echo(); }
  function settle(key) { const x = el(key), b = x?.getBoundingClientRect(), [, , W, H] = SCREENS[at]; if (b?.width) set(key, { x: (b.left + b.width / 2) / W * 100, y: (b.top + b.height / 2) / H * 100 }, true); }
  function shiftBy(list) { list = list.filter(([key]) => !locked(key)); const [, , W, H] = SCREENS[at]; for (const [key, dx, dy] of list) { const b = el(key).getBoundingClientRect(); if (dx || dy) { movers = picked(); set(key, { x: (b.left + b.width / 2 + dx) / W * 100, y: (b.top + b.height / 2 + dy) / H * 100 }, true); movers = null; } } bake(picked()); form(); }
  /** 复制一份组件，偏一点放 */
  function twin() { const l = picked().map(extra).filter(Boolean); if (!l.length) return toast('只有自己加的组件能复制', true); if (now.extras.length + l.length > 60) return toast('最多 60 个组件', true); remember(); const fresh = []; for (const x of l) { const y = { ...clone(x), id: 'x-' + uid().slice(0, 8) }, a = `${x.at}.${x.id}`, b = `${y.at}.${y.id}`; now.extras.push(y); if (now.fmt[a]) now.fmt[b] = clone(now.fmt[a]); for (const [m] of SCREENS) { const p = now.place[m]?.[a]; if (p) now.place[m][b] = { ...clone(p), ...(p.at && { at: [p.at[0] + 2, p.at[1] + 3, ...p.at.slice(2)] }) }; } fresh.push(b); } pick = fresh[0]; sel = new Set(fresh.length > 1 ? fresh : []); send(); marks(); later(); }
  /** 叠在一起时谁在上面 */
  function layer(top) { const l = picked().map(extra).filter(Boolean); if (!l.length) return; remember(); const rest = now.extras.filter((x) => !l.includes(x)); now.extras = top ? [...rest, ...l] : [...l, ...rest]; send(); marks(); later(); }

  /** 在同一页的组件里上下移一层 */
  function step1(up) { const l = picked().map(extra).filter(Boolean); if (!l.length) return; remember(); const a = now.extras, go = (i, j) => { [a[i], a[j]] = [a[j], a[i]]; }, idx = l.map((x) => a.indexOf(x)).sort((x, y) => (up ? y - x : x - y)); for (const i of idx) { let j = i + (up ? 1 : -1); while (a[j] && a[j].at !== page) j += up ? 1 : -1; if (a[j] && !l.includes(a[j])) go(i, j); } send(); marks(); later(); }
  /** 复制的是组件本身、格式和各设备的摆法，能贴到别的页 */
  function copyOut(cut) { const l = picked().map(extra).filter(Boolean); if (!l.length) return toast('只有自己加的组件能复制', true); clip = l.map((x) => { const key = `${x.at}.${x.id}`; return clone({ x, fmt: now.fmt[key], place: Object.fromEntries(SCREENS.map(([m]) => [m, now.place[m]?.[key]]).filter(([, p]) => p)) }); }); if (cut) remove(); else toast(`复制了 ${l.length} 个，Ctrl V 贴出来`); }
  function pasteIn() { if (!clip.length) return; if (now.extras.length + clip.length > 60) return toast('最多 60 个组件', true); remember(); own(); const fresh = []; for (const c of clone(clip)) { const y = { ...c.x, id: 'x-' + uid().slice(0, 8), at: page }, b = `${page}.${y.id}`, shift = c.x.at === page ? 2 : 0; now.extras.push(y); if (c.fmt) now.fmt[b] = c.fmt; for (const [m, p] of Object.entries(c.place)) (own(m), 1) && ((now.place[m] ??= {})[b] = { ...p, ...(p.at && { at: [Math.min(140, p.at[0] + shift), Math.min(140, p.at[1] + shift), ...p.at.slice(2)] }) }); const p = (now.place[dev()] ??= {}); p[b] ??= { ...BLANK, d: 1, at: [50, 50, SCREENS[at][2], SCREENS[at][3], 0, 0] }; p[b].d = 1; fresh.push(b); } pick = fresh[0]; sel = new Set(fresh.length > 1 ? fresh : []); send(); marks(); later(); }
  function lock(on) { remember(); pin(); for (const key of picked()) { const p = (now.place[dev()] ??= {})[key] ??= { ...BLANK }; if (on) { p.l = 1; delete p.z; } else delete p.l; } marks(); form(); }
  function zoomTo(z) { zoom = Math.max(1, Math.min(4, Math.round(z * 100) / 100)); over.dataset.key = ''; fit(); }
  $('.lay-stage', d).addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });
  d.addEventListener('toggle', (e) => { const n = e.target.dataset?.fold; if (n) open[e.target.open ? 'add' : 'delete'](n); }, true); // 展开着的那几栏，换一样东西也还展开

  /* ---------- 点、填 ---------- */
  grabAll(d);
  let hold = 0; const once = () => { if (!hold) remember(); clearTimeout(hold); hold = setTimeout(() => { hold = 0; }, 700); }; // 连着改算一步
  function remove() { const gone = picked().filter(extra); if (!gone.length && extra(pick)) gone.push(pick); if (!gone.length) return; remember(); now.extras = now.extras.filter((o) => !gone.includes(`${o.at}.${o.id}`)); for (const key of gone) delete now.fmt[key]; sel.clear(); for (const [m] of SCREENS) if (now.place[m]) { for (const key of gone) delete now.place[m][key]; if (!Object.keys(now.place[m]).length) delete now.place[m]; } pick = ''; send(); later(); toast('已删掉，所有设备上都没有了', false, { label: '撤销', run: undo }); }
  d.addEventListener('input', (e) => {
    const t = e.target; if (t === pen || t.dataset.pen) return;
    if (t.dataset.t !== undefined) { once(); return wording(pick, t.value); } if (t.dataset.e) { if (t.dataset.e === 'to' && !t.value) return; once(); extra(pick)[t.dataset.e] = t.dataset.e === 'pid' ? Number(t.value) : t.value.trim(); send(); if (t.tagName === 'SELECT') form(); return marks(); }
    if (t.dataset.fn) { const [, lo, hi] = FMT_NUMS[t.dataset.fn], v = t.type === 'range' ? Number(t.value) : typed(t.value, lo, hi); if (v === null) return; once(); formatAll({ [t.dataset.fn]: v }, true); return values(t); }
    if (t.dataset.fc) { once(); const f = fmtOf(pick), c = t.dataset.fc, more = c === 'bg' && kindFmt(pick) === 'text' && f.pd === undefined ? { pd: 0.6 } : c === 'g1' && !f.g2 ? { g2: '#7cc7ff' } : c === 'g2' && !f.g1 ? { g1: '#ff9cc3' } : c === 'sc' && !f.sw ? { sw: 0.06 } : c === 'bc' && !f.bw ? { bw: 4 } : c === 'hc' && f.hx === undefined && kindFmt(pick) !== 'text' ? { hx: 0, hy: 0.12, hb: 0.5 } : {}; return formatAll({ [c]: t.value, ...more }, true); }
    const n = t.dataset.n; if (!n) return; const v = t.type === 'range' ? Number(t.value) : typed(t.value, ...NUM(n).slice(2, 4)); if (v === null) return; once(); if (n === 'fs') { for (const key of styled().filter(sized)) size(key, v, true, t); return; } set(pick, { [n]: v }, true, t); // 没打完、超出范围时先不动，离开输入框再说
  });
  d.addEventListener('change', (e) => {
    const t = e.target; if (t.dataset.fn) { const [nm, lo, hi, z] = FMT_NUMS[t.dataset.fn]; if (t.type !== 'range') finish(t, [0, nm, lo, hi], fmtOf(pick)[t.dataset.fn] ?? z, (v) => { remember(); formatAll({ [t.dataset.fn]: v }, true); }); bake(styled()); return values(); }
    if (t.dataset.fc) return form(); if (t.dataset.fs) { remember(); return formatAll({ [t.dataset.fs]: t.value === '' ? null : t.dataset.fs === 'b' ? Number(t.value) : t.value }); }
    if (t.dataset.n) { if (t.type !== 'range') finish(t, NUM(t.dataset.n), t.dataset.n === 'fs' ? fsOf(pick) : get(pick)[t.dataset.n], (v) => { remember(); if (t.dataset.n === 'fs') size(pick, v, true); else set(pick, { [t.dataset.n]: v }, true); }); bake(t.dataset.n === 'fs' ? styled() : [pick]); return values(); } if (t.dataset.t !== undefined) { if (!t.value.trim() && must(pick)) { undo(); toast('不能空着，不要了就点「删掉」或关掉「显示」', true); } else form(); return; }
    if (t.dataset.over !== undefined) { remember(); set(pick, { o: t.checked ? 1 : 0 }); if (!t.checked) { delete now.place[dev()]?.[pick]?.o; show([pick]); bake([pick]); } return form(); }
    if (t.dataset.lock !== undefined) return lock(t.checked);
    if (t.dataset.vis !== undefined) { remember(); set(pick, { d: t.checked ? (extra(pick) || raw0(pick).d === 0 ? 1 : 0) : extra(pick) ? 0 : -1 }); if (t.checked && !seen(el(pick))) set(pick, { d: 1 }); return form(); }
    if (t.dataset.page !== undefined) { if (typing) write(true); page = t.value; pick = ''; sel.clear(); send(); return later(200); }
    if (t.dataset.copy !== undefined && t.value) { const m = t.value, from = resolve(now.place, true)[m], [, , W1, H1] = SCREENS[at], mine = (o) => Object.fromEntries(Object.entries(o || {}).filter(([key]) => key.startsWith(page + '.')).map(([key, p]) => [key, p.at ? { ...p, at: [p.at[0], p.at[1], W1, H1, 0, 0] } : p])); /* 只搬在哪、转多少，字号照这个设备自己的 */ remember(); const rest = Object.fromEntries(Object.entries(now.place[dev()] || {}).filter(([key]) => !key.startsWith(page + '.'))), all = { ...rest, ...clone(mine(from)) }; if (Object.keys(all).length) now.place[dev()] = all; else delete now.place[dev()]; show(); form(); toast(`这一页照「${SCREENS.find((s) => s[0] === m)[1]}」摆好了`, false, { label: '撤销', run: undo }); }
  });
  /** 工具栏上的按钮 */
  function fmtClick(k, v) {
    const f = fmtOf(pick);
    if (k === 'copy') { brush = clone(f); form(); return toast('格式记下了，选另一段字再点「套用」'); }
    remember();
    if (k === 'paste') { const none = Object.fromEntries(Object.keys(f).map((n) => [n, null])); return formatAll({ ...none, ...brush }); }
    if (k === 'clear') { for (const key of styled()) { if (only) format(key, Object.fromEntries(Object.keys(fmtOf(key)).map((n) => [n, null])), true); else delete now.fmt[key]; } show(); marks(); form(); return toast('格式清掉了，回到原来的样子', false, { label: '撤销', run: undo }); }
    if (k === 'a') return formatAll({ a: f.a === v ? null : v }); const none = { nobg: ['bg', 'bo', 'pd', ...(kindFmt(pick) === 'text' ? ['rd'] : [])], noc: ['c'], noh: ['hc', 'hx', 'hy', 'hb'], nog: ['g1', 'g2', 'ga'], nocol: ['br', 'ct', 'sa', 'hu', 'bl'] }[k]; if (none) return formatAll(Object.fromEntries(none.map((n) => [n, null])));
    if (k === 'ar') return formatAll(v ? { ar: Number(v) } : { ar: null, ox: null, oy: null }); if (k === 'gray') return formatAll({ sa: f.sa === 0 ? null : 0 });
    if (k === 'b') return formatAll({ b: f.b >= 700 ? 400 : 900 }); formatAll({ [k]: f[k] ? 0 : 1 }); // 明确关掉，原来就是斜的也能变正
  }
  $('.pen-bar', d).addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-w]'); if (!b) return; e.preventDefault(); if (typing?.many && !wrapText(pen, b.dataset.w)) toast('先选中几个字', true); }); // 不抢焦点，选中的字还在
  const guard = async () => !dirty() || ask({ title: '还没保存', body: '关掉的话，没保存的改动就没有了', ok: '不要了', cancel: '接着改', danger: true });
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || !d.contains(b) || b.dataset.new) return; const t = b.dataset;
    if (t.only !== undefined) { only = !!t.only; before = null; $$('[data-only]', d).forEach((x) => x.setAttribute('aria-pressed', String(!!x.dataset.only === only))); return form(); } if (t.fb) return fmtClick(t.fb, t.v); if (t.al) { remember(); return shiftBy(arrange(t.al, picked().map((key) => [key, el(key).getBoundingClientRect()]), SCREENS[at][2], SCREENS[at][3])); } if (t.k === 'twin') return twin(); if (t.k === 'up' || t.k === 'down') return layer(t.k === 'up'); if (t.k === 'up1' || t.k === 'down1') return step1(t.k === 'up1'); if (t.k === 'redo') return redo(); if (t.k === 'fs+' || t.k === 'fs-') return bigger(t.k === 'fs+' ? 1 : -1); if (t.k?.[0] === 'z' && t.k.length === 2) return zoomTo(t.k === 'z0' ? 1 : zoom * (t.k === 'z+' ? 1.25 : 0.8)); if (t.s) { if (typing) write(true); at = Number(t.s); sel.clear(); over.dataset.key = ''; fit(); marks(); later(260); } else if (t.tab) tab(t.tab); else if (t.pick) { choose(t.pick, e.shiftKey || e.ctrlKey || e.metaKey); over.focus({ preventScroll: true }); }
    else if (t.c || t.i || t.l) { remember(); Object.assign(extra(pick), t.c ? { color: t.c } : t.i ? { icon: t.i } : { look: t.l }); send(); form(); later(); } else if (t.k === 'undo') undo(); else if (t.k === 'one') { remember(); own(); delete now.place[dev()]?.[pick]; tidyUp(); show(); form(); } else if (t.k === 'del') remove();
    else if (t.k === 'pic') { const x = extra(pick), [u] = await pickImages(1, true); if (u && !dead) { remember(); extra(`${x.at}.${x.id}`).image = u; send(); marks(); later(); } }
    else if (t.k === 'bg') { const [u] = await pickImages(1, 'wide'); if (!u || dead) return; remember(); if (page === 'hero') now.slides = [{ image: u, x: 55 }, ...(now.slides || []).slice(1)]; else Object.assign(block(), { bg: u, bgx: 50, bgy: 50, bgz: 100 }); send(); marks(); }
    else if (t.k === 'reset') { const p = now.place[dev()], keys = Object.keys(p || {}).filter((key) => key.startsWith(page + '.')); if (!keys.length) return toast(follows() ? '这一页本来就是自动的' : '这一页在这个设备上没调过'); remember(); const lead = leader({ ...now.place, [dev()]: {} }, dev(), page); if (lead) { for (const key of keys) delete p[key]; for (const [key, f] of Object.entries(now.fmt)) if (key.startsWith(page + '.')) delete f[dev()]; } else for (const key of keys) { if (extra(key)) p[key] = { ...BLANK, d: p[key].d, at: [50, 50, ...SCREENS[at].slice(2, 4), 0, 0] }; else delete p[key]; } if (!lead) tidyUp(); before = null; show(); form(); toast(`「${devName()}」的这一页${lead ? '又自动跟着「' + SCREENS.find((x) => x[0] === lead)[1] + '」了' : '复位了'}`, false, { label: '撤销', run: undo }); }
    else if (t.k === 'x') { if (typing) write(true); if (await guard()) d.close(); } else if (t.k === 'save' || t.k === 'all-save') busy(b, () => store(t.k === 'all-save' || !only).catch(fail)).then?.(marks);
  });
  d.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); return $('[data-k=save]', d).click(); }
    if (e.target.matches('input:not([type=range], [type=checkbox], [type=color]), textarea, select')) return;
    if (e.ctrlKey || e.metaKey) { // 和 Word、PS 一样的几个
      const c = e.key.toLowerCase(), doIt = e.shiftKey ? { z: redo, c: () => pick && kindFmt(pick) && fmtClick('copy'), v: () => brush && kindFmt(pick) && fmtClick('paste') }[c] : { z: undo, y: redo, c: () => copyOut(false), x: () => copyOut(true), v: pasteIn, l: () => pick && lock(!locked(pick)), ']': () => bigger(1), '[': () => bigger(-1), '=': () => zoomTo(zoom * 1.25), '+': () => zoomTo(zoom * 1.25), '-': () => zoomTo(zoom * .8), 0: () => zoomTo(1), ...(pick && kindFmt(pick) === 'text' && { b: () => fmtClick('b'), i: () => fmtClick('i'), u: () => fmtClick('u') }) }[c];
      if (doIt) { e.preventDefault(); return doIt(); }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); return twin(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && e.target === over) { e.preventDefault(); const l = pieces().map((x) => x.dataset.p); sel = new Set(l.length > 1 ? l : []); pick = l[0] || ''; return form(); }
    if (!pick || e.target.matches('input')) return; if ((e.key === 'Delete' || e.key === 'Backspace') && extra(pick)) { e.preventDefault(); return remove(); } if (e.key === 'Enter' && e.target === over) { e.preventDefault(); return type(pick); }
    const v = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] }[e.key]; if (!v) return;
    e.preventDefault(); if (!e.repeat) remember(); const step = v[1] * (e.shiftKey ? 10 : 1); for (const key of picked().filter((x) => !locked(x))) { const b = el(key).getBoundingClientRect(), [, , W, H] = SCREENS[at]; set(key, v[0] === 'x' ? { x: (b.left + b.width / 2 + step) / W * 100, y: (b.top + b.height / 2) / H * 100 } : { x: (b.left + b.width / 2) / W * 100, y: (b.top + b.height / 2 + step) / H * 100 }, true); } // 一次一像素，按住 Shift 十像素
  });
  d.addEventListener('cancel', async (e) => { if (e.target !== d) return; e.preventDefault(); if (await guard()) d.close(); });
  d.addEventListener('close', (e) => { if (e.target !== d) return; dead = true; typing = null; cancelAnimationFrame(raf); clearTimeout(hold); removeEventListener('message', onMsg); eye.disconnect(); d.remove(); closed(saved); });
  api('GET', '/api/catalog').then((c) => { goods = c.products; shows = c.events; if (!dead) form(); }, () => {});
  addEventListener('message', onMsg); eye.observe($('.lay-stage', d)); fit(); marks(); tick();
}
