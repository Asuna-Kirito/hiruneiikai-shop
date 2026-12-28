/* 主页、商店、后台共用的小工具 */
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* ---------- 安全的 HTML 模板：插值默认转义，raw() 才原样输出 ---------- */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
const out = (v) => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('')
  : v === null || v === undefined || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const html = (s, ...v) => new Raw(s.reduce((a, t, i) => a + out(v[i - 1]) + t));
export const put = (el, h) => { el.innerHTML = out(h); };

export const yuan = (c) => '¥' + (c / 100).toFixed(2).replace(/\.00$/, '');
/** 单价用：0 元显示“无料” */
export const cost = (c) => (c ? yuan(c) : '无料');

const ICONS = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', bag: 'M5 8h14l1 12H4zM9 8V6a3 3 0 0 1 6 0v2',
  slip: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', x: 'M6 6l12 12M18 6 6 18', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', check: 'M5 12.5l4.5 4.5L19 7.5', gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9 7 7 6 7 4.500S10 3 12 7c2-4 5-4 5-2.500S15 7 12 7',
  heart: 'M12 20C5 15 3 11.500 3 8.500A4.500 4.500 0 0 1 12 6.500a4.500 4.500 0 0 1 9 2C21 11.500 19 15 12 20z', chart: 'M4 20h16M7 17v-6M12 17V5M17 17v-9', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4', qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', drag: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', off: 'M4 4l16 16M10 5.200A10 10 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-3 3.600M6 7.500A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4-.8',
  up: 'M12 19V6M6 12l6-6 6 6', bell: 'M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4', mute: 'M4 4l16 16M8 7a6 6 0 0 0-2 4v5l-2 2h13M10 4.500A6 6 0 0 1 18 10v4M10 21h4', exit: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
};
export const icon = (n) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`);
/** 固定按北京时间显示，和订单号里的日期一致 */
export const when = (t) => new Date(t + 8 * 36e5).toISOString().slice(0, 16).replace('T', ' ');

/* ---------- 本地存储：隐私模式下 localStorage 会抛错，退回内存 ---------- */
const mem = {};
let ok = true;
try { localStorage.setItem('_', '1'); localStorage.removeItem('_'); } catch { ok = false; }
export const canStore = () => ok;
export const store = {
  get(k, d) { try { const v = k in mem && !ok ? mem[k] : localStorage.getItem(k) ?? mem[k]; return v == null ? d : JSON.parse(v); } catch { return d; } },
  /** 返回是否真的写进了浏览器；false 表示只在内存里，刷新会丢 */
  set(k, v) { const s = JSON.stringify(v); mem[k] = s; try { localStorage.setItem(k, s); return true; } catch { ok = false; return false; } },
  del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch {} },
};
/** 局域网 http 下没有 crypto.randomUUID，用 getRandomValues */
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export function visitorId() {
  let v = store.get('visitorId');
  if (!v) store.set('visitorId', (v = uid()));
  return v;
}

/* ---------- 请求 ---------- */
export class ApiError extends Error { constructor(e, status) { super(e.message); Object.assign(this, e, { status }); } }
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
/** GET 遇到断网或 5xx 自动重试两次；写操作由调用方决定，不在这里偷偷重发 */
export async function api(method, url, body, headers) {
  for (let i = 0; ; i++) {
    try { return await once(method, url, body, headers); } catch (e) {
      if (method !== 'GET' || i >= 2 || (e.status && e.status < 500)) throw e;
      await nap(500 * 2 ** i);
    }
  }
}
async function once(method, url, body, headers = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, {
      method, signal: ctl.signal,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new ApiError(j?.error || { code: 'HTTP', message: `服务器没响应（${r.status}）` }, r.status);
    return j;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError({ code: 'NETWORK', message: '网络不通' }, 0);
  } finally { clearTimeout(timer); }
}

/* ---------- 图片兜底：全站任何 img 加载失败都换成占位图 ---------- */
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName !== 'IMG' || t.dataset.failed) return;
  t.dataset.failed = '1';
  t.src = '/img/placeholder.svg';
}, true);
/** 列表用小图，弹层看原图 */
export const small = (u) => (u && u.startsWith('/uploads/') ? '/uploads/s/' + u.slice(9) : u);
export const pic = (src, alt = '', lazy = true) =>
  html`<img src="${small(src) || '/img/placeholder.svg'}" alt="${alt}" ${raw(lazy ? 'loading="lazy"' : '')} decoding="async" draggable="false">`;

/* ---------- 提示 ---------- */
let toastTimer;
/** action: { label, run } 时带一个按钮，例如“撤销” */
export function toast(msg, err = false, action = null) {
  $('.toast')?.remove();
  const d = document.createElement('div');
  d.className = 'toast' + (err ? ' err' : '');
  d.setAttribute('role', err ? 'alert' : 'status');
  put(d, html`<span>${msg}</span>${action && html`<button>${action.label}</button>`}`);
  if (action) $('button', d).onclick = () => { d.remove(); action.run(); };
  // 有对话框打开时外部元素不可点，要放进最上面那个对话框；popover 保证不被裁切
  ($$('dialog[open]').at(-1) || document.body).append(d);
  if (d.showPopover) { d.popover = 'manual'; d.showPopover(); }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => d.remove(), err || action ? 4500 : 2000);
}
export async function copy(text, done = '已复制') {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    t.style.cssText = 'position:fixed;opacity:0';
    ($$('dialog[open]').at(-1) || document.body).append(t);
    t.select(); t.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) return toast('复制失败，请长按复制', true);
  }
  toast(done);
}
/** 返回 true / false */
export function ask({ title, body = '', ok = '确定', cancel = '返回', danger = false }) {
  return new Promise((done) => {
    const d = document.createElement('dialog');
    d.className = 'ask';
    put(d, html`<h2>${title}</h2><div class="pre mute">${body}</div><form method="dialog">
      ${cancel && html`<button class="btn soft" value="no">${cancel}</button>`}<button class="btn ${danger ? 'warn' : ''}" value="ok">${ok}</button></form>`);
    document.body.append(d);
    const back = () => d.close('no'); // 按返回键等于选“返回”
    addEventListener('popstate', back);
    d.addEventListener('close', () => { removeEventListener('popstate', back); d.remove(); done(d.returnValue === 'ok'); });
    d.showModal();
  });
}
export async function busy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true; btn.classList.add('busy');
  try { return await fn(); } finally { btn.disabled = false; btn.classList.remove('busy'); }
}

/* ---------- 看图弹层：双指缩放、双击放大、拖动、左右切换、下滑关闭、返回键关闭 ---------- */
export function lightbox(images, index = 0, caption = '', qr = false) {
  if (!images.length) return;
  const before = document.activeElement;
  const el = document.createElement('dialog');
  el.className = 'lb' + (qr ? ' lb-qr' : '');
  el.setAttribute('aria-label', '查看大图');
  const many = images.length > 1;
  put(el, html`<img alt="" draggable="false"><button class="lb-x" aria-label="关闭">${icon('x')}</button>
    ${many && html`<button class="lb-prev" aria-label="上一张">${icon('left')}</button><button class="lb-next" aria-label="下一张">${icon('right')}</button>`}<p></p>`);
  const img = $('img', el);
  let s = 1, x = 0, y = 0;
  img.onload = () => el.classList.remove('wait');
  const pts = new Map();
  let start = null, moved = false, downAt = 0, lastTap = 0, tapTimer;

  const paint = (smooth) => {
    img.style.transition = smooth ? 'transform .2s ease-out' : 'none';
    img.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  };
  const clamp = () => {
    s = Math.min(5, Math.max(1, s));
    const mx = Math.max(0, (img.offsetWidth * s - innerWidth) / 2 + 20), my = Math.max(0, (img.offsetHeight * s - innerHeight) / 2 + 20);
    if (s === 1) x = y = 0; else { x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y)); }
  };
  const show = (i) => {
    index = (i + images.length) % images.length;
    s = 1; x = y = 0; paint();
    delete img.dataset.failed;
    el.classList.add('wait');
    img.src = images[index] || '/img/placeholder.svg';
    $('p', el).textContent = [caption, many ? `${index + 1} / ${images.length}` : ''].filter(Boolean).join('　');
  };
  /** 以屏幕上某一点为中心缩放 */
  const zoomAt = (ns, cx, cy) => {
    ns = Math.min(5, Math.max(1, ns));
    const dx = cx - innerWidth / 2 - x, dy = cy - innerHeight / 2 - y;
    x -= dx * (ns / s - 1); y -= dy * (ns / s - 1); s = ns;
  };
  const close = () => history.back(); // 统一走 popstate，浏览器返回键同样只关弹层
  const cleanup = () => {
    removeEventListener('popstate', cleanup); removeEventListener('keydown', key);
    clearTimeout(tapTimer); el.close(); el.remove(); document.documentElement.style.overflow = ''; before?.focus?.({ preventScroll: true });
  };
  const key = (e) => {
    if (many && e.key === 'ArrowLeft') show(index - 1);
    else if (many && e.key === 'ArrowRight') show(index + 1);
  };
  const snap = () => {
    const p = [...pts.values()];
    const [a, b] = p;
    start = { x, y, s, px: b ? (a.x + b.x) / 2 : a?.x, py: b ? (a.y + b.y) / 2 : a?.y, d: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 };
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    el.setPointerCapture(e.pointerId);
    if (!pts.size) { moved = false; downAt = Date.now(); }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, onImg: e.target === img });
    snap();
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...pts.values()];
    const cx = b ? (a.x + b.x) / 2 : a.x, cy = b ? (a.y + b.y) / 2 : a.y;
    if (Math.hypot(cx - start.px, cy - start.py) > 8 || b) moved = true;
    x = start.x; y = start.y; s = start.s;
    if (b && start.d) zoomAt(start.s * Math.hypot(a.x - b.x, a.y - b.y) / start.d, start.px, start.py);
    x += cx - start.px; y += cy - start.py;
    if (s === 1 && !b) el.style.backgroundColor = `rgb(12 15 42 / ${Math.max(.3, .95 - Math.abs(y) / 500)})`;
    paint();
  });
  const up = (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    pts.delete(e.pointerId);
    if (pts.size) return snap();
    el.style.backgroundColor = '';
    if (!moved && e.type === 'pointerup') {
      const now = Date.now();
      if (now - downAt > 400) return; // 长按识别二维码，不当成点击
      if (!p.onImg) return close();
      if (now - lastTap < 300) { clearTimeout(tapTimer); lastTap = 0; if (s > 1) s = 1; else zoomAt(2.5, e.clientX, e.clientY); clamp(); return paint(true); }
      lastTap = now;
      if (e.pointerType === 'touch' && s === 1) tapTimer = setTimeout(close, 310);
      return;
    }
    if (s === 1) {
      if (Math.abs(y) > 90 && Math.abs(y) > Math.abs(x)) return close();
      if (many && Math.abs(x) > 60 && Math.abs(x) > Math.abs(y)) return show(index + (x < 0 ? 1 : -1));
    }
    clamp(); paint(true);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(s * (e.deltaY < 0 ? 1.15 : .87), e.clientX, e.clientY); clamp(); paint(); }, { passive: false });
  $('.lb-x', el).onclick = close;
  if (many) { $('.lb-prev', el).onclick = () => show(index - 1); $('.lb-next', el).onclick = () => show(index + 1); }

  history.pushState({ lb: 1 }, '');
  addEventListener('popstate', cleanup); addEventListener('keydown', key);
  document.documentElement.style.overflow = 'hidden';
  document.body.append(el);
  el.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  el.showModal();
  show(index);
  $('.lb-x', el).focus();
}

/* ---------- 站点配置 + 宣传模块 ---------- */
export const conf = JSON.parse($('#boot')?.textContent || 'null') || { site: { blocks: [] }, promo: { enabled: false } };

export function renderPromo() {
  const box = $('#promo');
  const p = conf.promo;
  const folded = store.get('promoFolded', false);
  document.documentElement.classList.toggle('promo-on', p.enabled && !folded);
  box.className = p.enabled && !folded ? 'promo' : '';
  if (!p.enabled) return put(box, '');
  if (folded) return put(box, html`<button class="promo-open" data-promo="toggle" aria-expanded="false" aria-label="展开关注有礼">${icon('gift')}</button>`);
  const qr = (src, name) => src
    ? html`<button class="qr" data-promo="qr" data-src="${src}" data-name="${name}" aria-label="放大${name}二维码">${pic(src, name + '二维码')}${name}</button>`
    : html`<div class="qr"><i>${icon('qr')}</i>${name}</div>`;
  put(box, html`
    <header><h2>关注有礼</h2>${p.qqGroupNo && html`<button class="group" data-promo="copy" aria-label="复制 QQ 群号 ${p.qqGroupNo}">QQ群 <b class="num">${p.qqGroupNo}</b>${icon('copy')}</button>`}
      <button class="ico" data-promo="toggle" aria-expanded="true" aria-label="收起">${icon('x')}</button></header>
    <div class="promo-in"><div class="qrs">${qr(p.taobaoQr, '淘宝')}${qr(p.pddQr, '拼多多')}${qr(p.qqQr, 'QQ群')}</div>
      <p class="promo-text pre">${p.promoText}</p></div><p class="promo-note">自愿关注，不影响下单</p>`);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-promo]');
  if (!b) return;
  if (b.dataset.promo === 'toggle') { store.set('promoFolded', !store.get('promoFolded', false)); renderPromo(); $('#promo [data-promo=toggle]')?.focus({ preventScroll: true }); }
  if (b.dataset.promo === 'copy') copy(conf.promo.qqGroupNo, '群号已复制');
  if (b.dataset.promo === 'qr') lightbox([b.dataset.src], 0, `${b.dataset.name}　长按识别`, true);
});

/* ---------- 实时更新 ---------- */
/**
 * handlers: { catalog, site, order, resume }
 * 断线自动重连；有些网络或 CDN 会拦长连接，连不上时改为 20 秒轮询；锁屏回来补一次刷新
 */
export function live(handlers) {
  let es, first = true, hiddenAt = 0, up = false;
  const jitter = (fn) => fn && setTimeout(fn, Math.random() * 500); // 错开所有手机同时请求
  const all = () => { handlers.catalog?.(); handlers.site?.(); handlers.resume?.(); };
  const open = () => {
    es?.close();
    es = new EventSource('/api/events');
    es.onopen = () => { up = true; if (!first) all(); first = false; };
    es.onerror = () => { up = false; };
    es.addEventListener('catalog', () => jitter(handlers.catalog));
    es.addEventListener('stock', (e) => handlers.stock?.(JSON.parse(e.data)));
    es.addEventListener('site', () => jitter(handlers.site));
    es.addEventListener('order', (e) => handlers.order?.(JSON.parse(e.data).keys));
  };
  if ('EventSource' in window) open();
  setInterval(() => {
    if (document.hidden || up) return;
    all();
    if (es?.readyState === 2) open();
  }, 20000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Date.now() - hiddenAt > 5000) { all(); if (es?.readyState === 2) open(); }
  });
  addEventListener('pageshow', (e) => { if (e.persisted) { all(); open(); } }); // 从往返缓存恢复
  const net = document.createElement('div');
  net.className = 'net'; net.textContent = '已离线'; net.hidden = navigator.onLine; net.setAttribute('role', 'status');
  document.body.append(net);
  addEventListener('offline', () => { net.hidden = false; });
  addEventListener('online', () => { net.hidden = true; all(); });
}
export async function refreshSite() { Object.assign(conf, await api('GET', '/api/site')); renderPromo(); }

const NEW = 14 * 864e5, canHover = matchMedia('(hover: hover)').matches; // 触屏看不到悬停图，就不下载
const flag = (p) => soldOut(p) ? html`<span class="flag off">售罄</span>` : p.hot ? html`<span class="flag hot">HOT</span>`
  : p.skus.every((s) => s.price === 0) ? html`<span class="flag free">无料</span>` : Date.now() - p.createdAt < NEW ? html`<span class="flag">NEW</span>` : '';
/** 把推送来的库存写进内存里的商品，返回有没有变化 */
export function patchStock(products, diff) {
  let hit = false;
  for (const p of products || []) for (const s of p.skus) if (s.id in diff && s.stock !== diff[s.id]) { s.stock = diff[s.id]; hit = true; }
  return hit;
}
export const soldOut = (p) => p.skus.every((s) => s.stock === 0);
export function tile(p, extra = '') {
  const prices = p.skus.map((s) => s.price), min = Math.min(...prices), out = soldOut(p);
  return html`<div class="tile ${out ? 'out' : ''}" data-pid="${p.id}"><a href="/shop#/p/${p.id}"><span class="shot">${pic(p.images[0], p.name)}${canHover && p.images[1] && pic(p.images[1], '')}${flag(p)}</span>
    <h3>${p.name}</h3><span class="num">${cost(min)}${min !== Math.max(...prices) && html`<small>起</small>`}</span></a>${extra}</div>`;
}
/** 社团名与标志一致时用原字形，改了名就用文字 */
export const word = (name) => (name === 'HIRUNEIIKAI' ? html`<span class="word" role="img" aria-label="${name}"></span>` : html`<span class="word txt">${name}</span>`);
export function notice(el) {
  const s = conf.site, t = [s.acceptingOrders ? '' : '暂停接单', s.notice].filter(Boolean).join('　');
  el.hidden = !t; el.textContent = t;
}

/* ---------- 画面装饰 ---------- */
export const hd = (title, en, extra = '') => html`<div class="hd"><em aria-hidden="true"><span>${(en + ' ').repeat(8)}</span></em><h2>${title}</h2>${extra}</div>`;
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export function decorate() {
  document.documentElement.classList.add('js');
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/fonts/smiley.css' })); // 完整字库不挡首屏
  const box = $('#bits');
  if (box) {
    let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    put(box, Array.from({ length: innerWidth < 700 ? 9 : 18 }, (_, i) => html`<b class="${'asp'[i % 3]}" style="--x:${(r() * 100).toFixed(1)}%;--y:${(r() * 100).toFixed(1)}%;--w:${(10 + r() * 22).toFixed(0)}px;--c:${['#fff', '#ffc3da', '#ffe29a', '#fff', '#b9e1ff'][i % 5]};--t:${(5 + r() * 7).toFixed(1)}s;--d:-${(r() * 9).toFixed(1)}s;--mx:${(r() * 40 - 20).toFixed(0)}px;--my:${(-14 - r() * 40).toFixed(0)}px;--r:${(r() * 160 - 80).toFixed(0)}deg"></b>`));
  }
  if (calm) return;
  document.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || document.querySelectorAll('.tap').length > 4) return;
    const t = document.createElement('div');
    t.className = 'tap'; t.style.left = e.clientX + 'px'; t.style.top = e.clientY + 'px';
    for (let i = 0; i < 5; i++) {
      const b = document.createElement('i'), a = i / 5 * 6.28 + Math.random(), d = 24 + Math.random() * 20;
      b.style.background = ['#ff9cc3', '#7cc7ff', '#ffcf5c'][i % 3];
      t.append(b);
      b.animate([{ transform: 'scale(.4)' }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) rotate(${a * 90}deg) scale(1)`, opacity: 1, offset: .6 }, { transform: `translate(${Math.cos(a) * d * 1.25}px,${Math.sin(a) * d * 1.25}px) rotate(${a * 120}deg) scale(0)`, opacity: 0 }], { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
    }
    ($$('dialog[open]').at(-1) || document.body).append(t);
    setTimeout(() => t.remove(), 500);
  }, { passive: true });
}
/** 进入视野时加 .in；不支持就直接显示 */
const io = 'IntersectionObserver' in window ? new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' }) : null;
export const reveal = (root = document) => $$('.hd, .rv', root).forEach((el) => (io ? io.observe(el) : el.classList.add('in')));
/** 两个页面共用的导航 */
export function navs(cur, count = 0, bump = false, shop = false) {
  const on = (k) => raw(k === cur ? 'aria-current="page"' : ''), at = shop ? '' : '/shop';
  const dot = count > 0 && html`<span class="dot ${bump ? 'bump' : ''}">${count}</span>`;
  const l = html`<a href="/" ${on('home')}>${icon('home')}主页</a><a href="${at}#/" ${on('shop')}>${icon('grid')}商店</a><a href="${at}#/cart" ${on('cart')} aria-label="购物车 ${count} 件">${icon('bag')}购物车${dot}</a><a href="${at}#/orders" ${on('orders')}>${icon('slip')}订单</a>`;
  put($('#nav'), l); put($('#tabs'), l);
}
