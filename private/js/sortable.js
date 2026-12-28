/* 拖动排序：鼠标、触屏、键盘方向键 */
export function sortable(box, done) {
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
