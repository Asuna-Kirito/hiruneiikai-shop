import { $, html, icon, put } from '/js/lib/dom.js';
import { t } from '/js/lib/i18n.js';
import { small } from '/js/lib/ui.js';
import { far } from '/js/lib/far.js';

/* ---------- 看图弹层：双指缩放、双击放大、拖动、左右切换、下滑关闭、返回键关闭 ---------- */
export function lightbox(images, index = 0, caption = '', save = false) {
  if (!images.length) return;
  const before = document.activeElement;
  const el = document.createElement('dialog');
  el.className = 'lb' + (save ? ' can-save' : '');
  el.setAttribute('aria-label', t('查看大图'));
  const many = images.length > 1;
  put(el, html`<img alt="" draggable="false"><button class="lb-x" aria-label="${t('关闭')}">${icon('x')}</button>
    ${many && html`<button class="lb-prev" aria-label="${t('上一张')}">${icon('left')}</button><button class="lb-next" aria-label="${t('下一张')}">${icon('right')}</button>`}<p></p>`);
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
    // 先放小图（多半已经在手机里），原图到了再换，尺寸按原图撑好，不会跳
    const want = far(images[index]) || '/img/placeholder.svg', low = small(images[index]) || want, big = new Image(), now = index;
    img.classList.toggle('low', low !== want);
    img.src = low;
    if (low !== want) { big.onload = () => { if (el.isConnected && index === now) { img.classList.remove('low'); img.src = want; } }; big.src = want; }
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
/** 正文里的图点开看大图，可以左右翻 */
export function zoom(el) {
  el.addEventListener('click', (e) => { const i = e.target.closest?.('[data-zoom]'); if (!i) return; const all = [...i.closest('.article').querySelectorAll('[data-zoom]')]; lightbox(all.map((x) => x.dataset.zoom), all.indexOf(i)); });
}
