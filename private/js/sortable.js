/* 拖动排序：鼠标、触屏、键盘方向键。data-drag="hold" 的（一大片图片）在触屏上要先按住一下，不然手指划过就没法滚页面 */
export function sortable(box, done) {
  const items = () => [...box.children].filter((x) => x.querySelector('[data-drag]') || x.matches('[data-drag]'));
  const scrollerOf = (el) => { for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) if (x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return x; return null; };
  let holding = false; box.addEventListener('touchmove', (e) => { if (holding) e.preventDefault(); }, { passive: false }); // 要一开始就登记，临时加的拦不住滚动
  box.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('[data-drag]');
    if (!h || e.button || e.target.closest('button:not([data-drag])')) return;
    const it = items().find((x) => x.contains(h));
    box.dataset.held = ''; // 手按着的时候别的地方别来重画这个列表
    let x0 = e.clientX, y0 = e.clientY, on = false, timer = 0;
    const where = () => [...box.children].indexOf(it), before = where(), hold = h.dataset.drag === 'hold' && e.pointerType === 'touch', host = scrollerOf(box);
    const lift = (id) => { on = true; it.classList.add('lift'); try { it.setPointerCapture(id); } catch { /* 手指已经抬起来了 */ } };
    if (hold) timer = setTimeout(() => { timer = 0; holding = true; lift(e.pointerId); navigator.vibrate?.(12); }, 280);
    const move = (m) => {
      if (hold && !on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 9) stop(); return; }
      if (!on && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      if (!on) lift(m.pointerId);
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
      for (const h of box.querySelectorAll(':scope > [data-spot]')) { // 拖到小标题上：放进这一组（空的、折叠着的也行）
        const r = h.getBoundingClientRect(), over = m.clientX > r.left && m.clientX < r.right && m.clientY > r.top && m.clientY < r.bottom; h.classList.toggle('into', over); if (!over || h.nextElementSibling === it) continue;
        it.style.transform = ''; const a = it.getBoundingClientRect(); h.after(it); const b = it.getBoundingClientRect(); x0 += b.left - a.left; y0 += b.top - a.top;
      }
      it.style.transform = `translate(${m.clientX - x0}px,${m.clientY - y0}px)`;
      if (host) { const b = host.getBoundingClientRect(), was = host.scrollTop; if (m.clientY < b.top + 50) host.scrollBy(0, -10); else if (m.clientY > b.bottom - 50) host.scrollBy(0, 10); y0 -= host.scrollTop - was; }
      else if (m.clientY < 60) scrollBy(0, -12); else if (m.clientY > innerHeight - 90 && r0.bottom < document.documentElement.scrollHeight) scrollBy(0, 12);
    };
    const stop = () => { clearTimeout(timer); holding = false; removeEventListener('pointermove', move); delete box.dataset.held; };
    const end = () => {
      stop();
      const from = it.style.transform; it.classList.remove('lift'); it.style.transform = ''; if (on && from) it.animate([{ transform: from }, { transform: 'none' }], { duration: 160, easing: 'ease-out' }); // 滑进空位，不是一下子跳过去
      for (const h of box.querySelectorAll(':scope > .into')) h.classList.remove('into');
      if (on && where() !== before) done(items(), it); else dispatchEvent(new CustomEvent('panel-closed', { detail: false })); // 按着时错过的刷新，现在补上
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
    e.target.focus(); done(items(), it);
  });
}
