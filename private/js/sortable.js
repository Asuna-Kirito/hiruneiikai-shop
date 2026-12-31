/* 拖动排序：鼠标、触屏、键盘方向键。data-drag="hold" 的（一大片图片）在触屏上要先按住一下，不然手指划过就没法滚页面 */
const boxes = new WeakMap(); // 一个列表只装一套。以前靠属性做记号，列表一重画记号就没了，会装上两套，两边抢着挪
export function sortable(box, fn) {
  const had = boxes.has(box); boxes.set(box, fn); if (had) return; const done = (...a) => boxes.get(box)(...a);
  const items = () => [...box.children].filter((x) => x.querySelector('[data-drag]') || x.matches('[data-drag]'));
  const scrollerOf = (el) => { for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) if (x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return x; return null; };
  let holding = false; box.addEventListener('touchmove', (e) => { if (holding) e.preventDefault(); }, { passive: false }); // 要一开始就登记，临时加的拦不住滚动
  box.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('[data-drag]');
    if (!h || e.button || e.target.closest('button:not([data-drag])')) return;
    const it = items().find((x) => x.contains(h));
    box.dataset.held = ''; // 手按着的时候别的地方别来重画这个列表
    let x0 = e.clientX, y0 = e.clientY, on = false, timer = 0, raf = 0, at = e, gx = 0, gy = 0, tx = 0, ty = 0, most = 0;
    const where = () => [...box.children].indexOf(it), before = where(), hold = h.dataset.drag === 'hold' && e.pointerType === 'touch', host = scrollerOf(box);
    /** 被拖的这件不挪开时本来在哪儿 */
    const home = () => { const r = it.getBoundingClientRect(); return { left: r.left - tx, top: r.top - ty, width: r.width }; }; // 减掉挪开的那段来算，不能先摆回去再量：页面会跟着变矮，滚到底时就被拽走了
    /** 让抓住的那一点永远在手指底下。每次都按它现在的位置重新算，页面滚了、别的行挪了、行高不一样，都不会越偏越远 */
    const stick = () => { const r = home(); tx = at.clientX - gx - r.left; ty = at.clientY - gy - r.top; it.style.transform = `translate(${tx}px,${ty}px)`; };
    const lift = (id) => { on = true; const r = it.getBoundingClientRect(), el = host || document.scrollingElement; most = el.scrollHeight - el.clientHeight; /* 本来能滚到哪儿：拖出去的那件会把页面撑长，不能跟着没完没了地滚 */ gx = x0 - r.left; gy = y0 - r.top; it.classList.add('lift'); try { it.setPointerCapture(id); } catch { /* 手指已经抬起来了 */ } raf = requestAnimationFrame(roll); };
    if (hold) timer = setTimeout(() => { timer = 0; holding = true; lift(e.pointerId); navigator.vibrate?.(12); }, 280);
    /** 手指到了哪件的位置，就和它换 */
    const swap = () => {
      const l = items(), mine = l.indexOf(it), r0 = home(), { clientX: x, clientY: y } = at;
      for (const o of l) {
        if (o === it) continue; const r = o.getBoundingClientRect(); if (x <= r.left || x >= r.right || y <= r.top || y >= r.bottom) continue;
        const after = l.indexOf(o) > mine, row = Math.abs(r.left - r0.left) < 4 && Math.abs(r.width - r0.width) < 4; // 一行一件的：走到那件的四成才换，高矮不一样也不会来回跳；一排好几件的：进到中间才换
        if (row ? (after ? y > r.top + r.height * .4 : y < r.top + r.height * .6) : y > r.top + r.height * .25 && y < r.bottom - r.height * .25) { if (after) o.after(it); else o.before(it); return; }
      }
      for (const s of box.querySelectorAll(':scope > [data-spot]')) { // 拖到小标题上：放进这一组（空的、折叠着的也行）
        const r = s.getBoundingClientRect(), over = x > r.left && x < r.right && y > r.top && y < r.bottom; s.classList.toggle('into', over); if (over && s.nextElementSibling !== it) s.after(it);
      }
    };
    /** 到了上下边上，页面自己滚：越靠边越快，手指停着不动也接着滚 */
    const roll = () => {
      const bar = document.querySelector('#menu')?.getBoundingClientRect(), b = host ? host.getBoundingClientRect() : { top: 0, bottom: bar && bar.top > innerHeight / 2 ? bar.top : innerHeight }, y = at.clientY, up = b.top + 70 - y, down = y - (b.bottom - 70), v = up > 0 ? -Math.min(16, 3 + up / 5) : down > 0 ? Math.min(16, 3 + down / 5) : 0;
      if (v) { const el = host || document.scrollingElement, was = el.scrollTop; el.scrollTop = Math.min(Math.max(most, was), was + v); if (el.scrollTop !== was) { swap(); stick(); } }
      raf = requestAnimationFrame(roll);
    };
    const move = (m) => {
      if (m.pointerId !== e.pointerId) return; // 另一根手指碰到了，不管
      if (hold && !on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 9) stop(); return; }
      if (!on && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      at = m; if (!on) lift(m.pointerId); swap(); stick();
    };
    const stop = () => { clearTimeout(timer); cancelAnimationFrame(raf); holding = false; for (const [k, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) removeEventListener(k, fn); delete box.dataset.held; };
    const end = (u) => {
      if (u.pointerId !== e.pointerId) return; stop();
      const from = it.style.transform; it.classList.remove('lift'); it.style.transform = ''; if (on && from) it.animate([{ transform: from }, { transform: 'none' }], { duration: 160, easing: 'ease-out' }); // 滑进空位，不是一下子跳过去
      for (const h of box.querySelectorAll(':scope > .into')) h.classList.remove('into');
      if (on && where() !== before) done(items(), it); else dispatchEvent(new CustomEvent('panel-closed', { detail: false })); // 按着时错过的刷新，现在补上
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end); addEventListener('pointercancel', end);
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
