/* 看大图。从点的那张缩略图原位放大，关的时候缩回它现在所在的位置。
   点空白处、按 Esc、按返回键、手指往下（上）划都会关；左右划、方向键换图；双击、双指、滚轮放大，放大后可以拖。
   容易出毛病的几处：连点两下、动画放到一半又关、快速翻页、转屏、按返回键，都在下面单独处理 */
import { $, html, icon, put } from '/js/lib/dom.js';
import { t } from '/js/lib/i18n.js';
import { small } from '/js/lib/ui.js';
import { far } from '/js/lib/far.js';

const EASE = 'cubic-bezier(.22, 1, .36, 1)', still = matchMedia('(prefers-reduced-motion: reduce)');
let live = null; // 同一时间只有一个
/** from(n)：第 n 张在页面上对应的缩略图元素，没有就淡入淡出；onSwitch(n)：换到第 n 张时告诉页面 */
export function lightbox(images, index = 0, { caption = '', save = false, from = () => null, onSwitch = () => {} } = {}) {
  if (!images.length || live) return;
  const before = document.activeElement, many = images.length > 1, el = document.createElement('dialog'), born = performance.now();
  live = el; el.className = 'lb' + (save ? ' can-save' : ''); el.setAttribute('aria-label', t('查看大图'));
  put(el, html`<div class="lb-bg"></div><button class="lb-x" aria-label="${t('关闭')}">${icon('x')}</button>
    ${many && html`<button class="lb-prev" aria-label="${t('上一张')}">${icon('left')}</button><button class="lb-next" aria-label="${t('下一张')}">${icon('right')}</button>`}<p aria-live="polite"></p>`);
  const bg = $('.lb-bg', el);
  let img = null, cur = null, box = { w: 1, h: 1 }, s = 1, x = 0, y = 0, state = 'open', hidden = null, spin = 0;

  /* ---------- 摆放 ---------- */
  const at = () => `translate(${x}px, ${y}px) scale(${s})`;
  const paint = () => { img.style.transform = at(); el.classList.toggle('zoomed', s > 1.01); };
  /** 从现在的样子动到 to。中途被打断时，从半路上的样子接着走，不会跳 */
  function glide(node, to, ms, more = {}) {
    const c = getComputedStyle(node), start = { transform: c.transform === 'none' ? 'translate(0px, 0px)' : c.transform, clipPath: c.clipPath === 'none' ? 'inset(0px)' : c.clipPath, opacity: c.opacity, ...more };
    node.getAnimations().forEach((a) => a.cancel());
    const a = node.animate([start, { clipPath: 'inset(0px)', opacity: 1, ...to }], { duration: still.matches ? 0 : ms, easing: EASE, fill: 'both' });
    return a.finished.then(() => true, () => false); // 被打断返回 false
  }
  const rest = (node) => node.getAnimations().forEach((a) => a.cancel());
  /** 按图的比例算出摆多大。小图最多放大一半，免得糊成一片 */
  function fit(node = img) {
    const w = node.naturalWidth || 4, h = node.naturalHeight || 3, W = innerWidth, H = innerHeight, big = node.dataset.full === '1' || Math.max(w, h) < 470, k = Math.min(W * (W < 700 ? 1 : .92) / w, H * (H < 500 ? .96 : .84) / h, save ? 460 / w : Infinity, big ? 1.5 : Infinity);
    box = { w: Math.max(1, w * k), h: Math.max(1, h * k) };
    node.style.cssText += `;width:${box.w}px;height:${box.h}px;left:${(W - box.w) / 2}px;top:${(H - box.h) / 2}px`;
  }
  /** 缩略图现在在屏幕上的位置，换算成大图要变成的样子。看不见的返回 null */
  function spot(scroll = false) {
    const f = from(index); if (!f?.isConnected) return null;
    if (scroll) f.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    const r = f.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.right < 8 || r.bottom < 8 || r.left > innerWidth - 8 || r.top > innerHeight - 8) return null;
    const cover = getComputedStyle(f).objectFit === 'cover', k = Math[cover ? 'max' : 'min'](r.width / box.w, r.height / box.h), cx = Math.max(0, (box.w - r.width / k) / 2), cy = Math.max(0, (box.h - r.height / k) / 2);
    return { transform: `translate(${r.left + r.width / 2 - innerWidth / 2}px, ${r.top + r.height / 2 - innerHeight / 2}px) scale(${k})`, clipPath: cover ? `inset(${cy}px ${cx}px)` : 'inset(0px)' };
  }
  /** 放大以后，原来那张先藏起来，看着就是同一张图飞了出来 */
  function hide(f) { if (hidden === f) return; if (hidden) hidden.style.visibility = ''; hidden = f || null; if (hidden) hidden.style.visibility = 'hidden'; }

  /* ---------- 图 ---------- */
  /** 先用页面上已经有的小图，原图解码好了再换上，大小不变，不闪不跳 */
  function load(i) { // cur 是最后要的那张：翻得快时，先前要的取回来也不用了
    const node = Object.assign(new Image(), { alt: caption, draggable: false, decoding: 'sync' }), want = far(images[i]) || '/img/placeholder.svg', f = from(i), have = f?.complete && f.naturalWidth && !f.dataset?.failed ? f.currentSrc || f.src : '', low = have || small(images[i]) || want;
    cur = node; clearTimeout(spin); el.classList.remove('wait'); node.className = 'lb-img';
    const seen = new Promise((r) => { node.onload = () => r(); node.onerror = () => r(); }), slow = setTimeout(() => { if (cur === node) el.classList.add('wait'); }, 250); spin = slow;
    node.src = low; if (low === want) node.dataset.full = '1';
    if (low !== want) {
      const big = new Image(); big.src = want;
      big.decode().then(() => { if (cur !== node || state !== 'open') return; node.dataset.full = '1'; const was = box; node.src = want; node.decode().catch(() => {}).then(() => { if (img !== node || state !== 'open') return; fit(); if (Math.abs(box.w - was.w) > was.w * .02 && s === 1 && !node.getAnimations().length) glide(node, { transform: 'scale(1)' }, 220, { transform: `scale(${was.w / box.w})` }).then((ok) => ok && rest(node)); }); }, () => {}); // 原图取不到就一直用小图
    }
    return (node.complete && node.naturalWidth ? Promise.resolve() : seen).then(() => { clearTimeout(slow); if (cur === node) el.classList.remove('wait'); return node; });
  }
  const label = () => { $('p', el).textContent = [caption, many ? `${index + 1} / ${images.length}` : ''].filter(Boolean).join('　'); };
  /** 换图：旧的滑出去，新的滑进来。各走各的，按得再快也不用等 */
  function turn(d) {
    if (!many || state !== 'open') return;
    const old = img, ox = x; index = (index + d + images.length) % images.length; s = 1; x = y = 0; el.classList.remove('zoomed'); hide(null); onSwitch(index); label();
    if (old?.isConnected) { old.classList.add('gone'); glide(old, { transform: `translate(${-d * innerWidth}px, 0px)`, opacity: .4 }, 340).then(() => old.remove()); }
    img = null;
    load(index).then((n) => { if (state !== 'open' || cur !== n) return; img = n; bg.after(n); fit(n); paint(); glide(n, { transform: 'translate(0px, 0px)' }, 340, { transform: `translate(${d * innerWidth + (d > 0 ? Math.min(0, ox) : Math.max(0, ox))}px, 0px)` }).then((ok) => ok && rest(n)); hide(from(index)); for (const k of [1, -1]) new Image().src = far(images[(index + k + images.length) % images.length]); });
  }

  /* ---------- 开、关 ---------- */
  async function start() {
    label(); glide(bg, { opacity: 1 }, 260, { opacity: 0 });
    const n = await load(index); if (state !== 'open' || cur !== n) return;
    img = n; bg.after(n); fit(n); paint(); const a = spot(); if (a) hide(from(index));
    if (await glide(n, { transform: 'translate(0px, 0px) scale(1)' }, 380, a ? { ...a, opacity: 1 } : { transform: 'scale(.94)', opacity: 0 })) rest(n);
  }
  let backed = false;
  function close() {
    if (state !== 'open') return; state = 'close'; clearTimeout(tapTimer); clearTimeout(spin); el.classList.remove('wait'); el.classList.add('closing');
    if (!backed) { backed = true; history.back(); } // 打开时加过一条历史，这里还回去；那次 popstate 由下面的 onPop 吃掉
    const n = img?.isConnected ? img : null, a = n && spot(true); if (a) hide(from(index)); else hide(null);
    Promise.race([Promise.all([glide(bg, { opacity: 0 }, 260), n && glide(n, a || { transform: `translate(${x}px, ${y + (y > 0 ? 80 : 0)}px) scale(${s * .92})`, opacity: 0 }, a ? 320 : 220)]), new Promise((r) => setTimeout(r, 700))]).finally(finish); // 页面切到后台时动画不走，到点也要收尾
  }
  /** 收尾。不管怎么关的都会走到这里，而且只走一次 */
  function finish() {
    if (state === 'gone') return; state = 'gone'; hide(null); live = null;
    removeEventListener('keydown', key, true); removeEventListener('resize', relay); clearTimeout(tapTimer); clearTimeout(spin);
    if (el.open) el.close(); el.remove(); if (!backed) { backed = true; history.back(); }
    if (before?.isConnected) before.focus?.({ preventScroll: true });
  }
  /** 返回键只关大图，不连累下面开着的弹窗 */
  function onPop(e) { e.stopImmediatePropagation(); removeEventListener('popstate', onPop, true); if (!backed) { backed = true; close(); } }
  const relay = () => { if (state !== 'open' || !img?.isConnected) return; rest(img); s = 1; x = y = 0; fit(); paint(); };
  const key = (e) => {
    const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key], z = { '+': 1.4, '=': 1.4, '-': 1 / 1.4 }[e.key];
    if (go) turn(go); else if (z && !e.ctrlKey && !e.metaKey) { zoomAt(s * z, innerWidth / 2, innerHeight / 2); settle(); } else if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation(); // 背后的页面不跟着动
  };

  /* ---------- 放大、拖动 ---------- */
  const clamp = () => { s = Math.min(5, Math.max(1, s)); const mx = Math.max(0, (box.w * s - innerWidth) / 2), my = Math.max(0, (box.h * s - innerHeight) / 2); if (s === 1) x = y = 0; else { x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y)); } };
  const zoomAt = (ns, cx, cy) => { ns = Math.min(6, Math.max(.7, ns)); const dx = cx - innerWidth / 2 - x, dy = cy - innerHeight / 2 - y; x -= dx * (ns / s - 1); y -= dy * (ns / s - 1); s = ns; };
  /** 回到该在的位置 */
  function settle() { const n = img; if (!n?.isConnected) return; const was = getComputedStyle(n).transform; clamp(); glide(bg, { opacity: 1 }, 200); glide(n, { transform: at() }, 260, { transform: was === 'none' ? 'translate(0px, 0px)' : was }).then((ok) => { if (ok) { rest(n); if (img === n) paint(); } }); el.classList.toggle('zoomed', s > 1.01); }
  const pts = new Map(); let g = null, moved = false, downAt = 0, lastTap = 0, tapTimer = 0;
  const snap = () => { const [a, b] = [...pts.values()]; g = { x, y, s, px: b ? (a.x + b.x) / 2 : a?.x, py: b ? (a.y + b.y) / 2 : a?.y, d: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 }; };
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.button || state !== 'open') return;
    if (img?.isConnected && img.getAnimations().length) { rest(img); paint(); } // 还在动的时候按住：停在该在的地方
    try { el.setPointerCapture(e.pointerId); } catch { /* 手指已经抬起来了 */ }
    if (!pts.size) { moved = false; downAt = performance.now(); }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, onImg: e.target === img }); snap();
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p || state !== 'open' || !img?.isConnected) return; p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...pts.values()], cx = b ? (a.x + b.x) / 2 : a.x, cy = b ? (a.y + b.y) / 2 : a.y;
    if (Math.hypot(cx - g.px, cy - g.py) > 8 || b) moved = true; if (!moved) return;
    x = g.x; y = g.y; s = g.s; if (b && g.d) zoomAt(g.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d, g.px, g.py); x += cx - g.px; y += cy - g.py;
    if (s <= 1.01 && !b) { if (Math.abs(x) > Math.abs(y)) { y = 0; bg.style.opacity = ''; } else { x = 0; rest(bg); bg.style.opacity = Math.max(.25, 1 - Math.abs(y) / 420); } } paint();
  });
  const up = (e) => {
    const p = pts.get(e.pointerId); if (!p) return; pts.delete(e.pointerId); if (pts.size) return snap(); if (state !== 'open') return;
    const fade = bg.style.opacity; bg.style.opacity = ''; if (fade) glide(bg, { opacity: 1 }, 200, { opacity: fade });
    if (!moved) {
      const now = performance.now(); if (e.type !== 'pointerup' || now - downAt > 400 || now - born < 320) return; // 长按识别二维码、存图不算点击；连点两下打开时，第二下也不算
      if (!p.onImg) return close();
      if (e.pointerType === 'mouse') { if (now - lastTap < 350) return; lastTap = now; if (s > 1.01) s = 1; else zoomAt(2.5, e.clientX, e.clientY); return settle(); }
      if (now - lastTap < 300) { clearTimeout(tapTimer); lastTap = 0; if (s > 1.01) s = 1; else zoomAt(2.5, e.clientX, e.clientY); return settle(); }
      lastTap = now; if (s <= 1.01 && !save) tapTimer = setTimeout(close, 300); return;
    }
    const quick = performance.now() - downAt < 260;
    if (s <= 1.01) { if (Math.abs(y) > (quick ? 40 : 100)) return close(); if (many && Math.abs(x) > (quick ? 30 : innerWidth * .18)) return turn(x < 0 ? 1 : -1); }
    settle();
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  let wheel = 0;
  el.addEventListener('wheel', (e) => { e.preventDefault(); if (state !== 'open' || !img?.isConnected) return; rest(img); zoomAt(s * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 30 : 1))) * (e.ctrlKey ? .01 : .0035)), e.clientX, e.clientY); if (s < 1) s = 1; clamp(); paint(); clearTimeout(wheel); }, { passive: false });
  $('.lb-x', el).onclick = close; if (many) { $('.lb-prev', el).onclick = () => turn(-1); $('.lb-next', el).onclick = () => turn(1); }
  el.addEventListener('cancel', (e) => { if (e.target !== el) return; e.preventDefault(); close(); });
  el.addEventListener('close', finish); // 连按两次 Esc，浏览器会直接关掉对话框

  history.pushState({ lb: 1 }, ''); addEventListener('popstate', onPop, true); addEventListener('keydown', key, true); addEventListener('resize', relay);
  document.body.append(el); el.showModal(); $('.lb-x', el).focus({ preventScroll: true }); start();
}
/** 正文里的图点开看大图，可以左右翻 */
export function zoom(el) {
  el.addEventListener('click', (e) => { const i = e.target.closest?.('[data-zoom]'); if (!i) return; const all = [...i.closest('.article').querySelectorAll('[data-zoom]')], pic = (n) => (all[n]?.tagName === 'IMG' ? all[n] : all[n]?.querySelector('img')); lightbox(all.map((x) => x.dataset.zoom), all.indexOf(i), { from: pic }); });
}
