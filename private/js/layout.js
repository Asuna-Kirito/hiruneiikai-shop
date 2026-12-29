/* 调整主页文字的位置：左边是真的主页，拖哪行就动哪行；右边能填数。电脑和手机各调各的。
   没动过的跟着默认排版走，字多字少会自己让位；动过的记下挪了多少 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { toast } from '/js/lib/ui.js';
import { apply, BLANK, get, keepIn } from '/js/lib/place.js';

const SCREENS = [['pc', '电脑', 1920, 1080], ['pc', '小笔记本', 1366, 768], ['phone', '手机', 390, 844], ['phone', '小手机', 360, 640], ['phone', '平板竖着', 820, 1180]];
const NAMES = { name: '中文名', en: '英文名', tagline: '白色条', intro: '社团介绍', next: '下一场', title: '标题', say: '正文' }, WIDE = ['intro', 'say'];
const FIELDS = [['x', '左右', -100, 100, '%'], ['y', '上下', -100, 100, '%'], ['s', '大小', 40, 250, '%'], ['w', '一行几个字', 0, 60, '']];
const round = (n) => Math.round(n * 10) / 10, clone = (x) => JSON.parse(JSON.stringify(x || {}));

/** site() 给出正在编辑的整份主页；pages 是能调的页 [[编号, 名字]]；done(place) 点「完成」时交回 */
export function openLayout({ site, pages, place, done }) {
  let now = clone(place), at = innerWidth < 760 ? 2 : 0, page = 'hero', pick = '', k = 1, raf = 0, dead = false, ready = false; const back = [];
  const d = Object.assign(document.createElement('dialog'), { className: 'lay' }), mode = () => SCREENS[at][0], first = JSON.stringify(now);
  put(d, html`<header><h2>调整文字位置</h2><div class="lay-scr" role="group" aria-label="屏幕">${SCREENS.map(([, n, w, h], i) => html`<button data-s="${i}" aria-pressed="false" title="${w} × ${h}">${n}</button>`)}</div><button class="ico" data-k="undo" aria-label="撤销" title="撤销（Ctrl Z）" disabled>${icon('back')}</button><button class="btn soft sm" data-k="x">不改了</button><button class="btn sm" data-k="ok">完成</button></header>
    <div class="lay-in"><div class="lay-stage"><div class="lay-frame"><iframe title="主页" src="/?preview&layout" tabindex="-1"></iframe><div class="lay-over" tabindex="0" aria-label="拖动文字，或用方向键微调"></div></div></div>
    <aside><p class="hint">按住文字拖到想要的位置，方向键微调。电脑和手机分开调，换个屏幕看看合不合适。</p>${pages.length > 1 && html`<div class="seg" role="group" aria-label="哪一页">${pages.map(([id, n]) => html`<button data-g="${id}" aria-pressed="false">${n}</button>`)}</div>`}<div class="lay-list"></div><div class="lay-form"></div><p class="lay-warn" role="status"></p><button class="lost" data-k="all">这个屏幕全部复位</button></aside></div>`);
  document.body.append(d); d.showModal();
  const frame = $('iframe', d), wrap = $('.lay-frame', d), over = $('.lay-over', d), win = () => frame.contentWindow, doc = () => frame.contentDocument;
  const pageEl = () => doc()?.getElementById(page), pieces = () => $$('[data-p]', pageEl() || document.createElement('i')).filter((el) => el.getClientRects().length && el.textContent.trim()), short = (key) => key.split('.')[1], el = (key) => pieces().find((x) => x.dataset.p === key);

  /* ---------- 屏幕大小 ---------- */
  function fit() {
    const [, , W, H] = SCREENS[at], s = $('.lay-stage', d), w = s.clientWidth - 34, h = s.clientHeight - 30; k = Math.max(.1, Math.min(w / W, h / H));
    frame.style.cssText = `width:${W}px;height:${H}px;transform:scale(${k})`; wrap.style.width = W * k + 'px'; wrap.style.height = H * k + 'px';
    $$('[data-s]', d).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.s) === at)));
  }
  const send = () => win()?.postMessage({ type: 'preview', site: { ...site(), place: now }, at: page }, location.origin);
  const onMsg = (e) => { if (e.source === win() && e.origin === location.origin && e.data?.type === 'preview-ready') { ready = true; send(); setTimeout(form, 700); } };
  const eye = new ResizeObserver(() => { if (!dead) fit(); }); // 窗口、右边（手机上是下面）那块的高矮一变，就重新摆好

  /* ---------- 改 ---------- */
  function remember() { const s = JSON.stringify(now); if (back.at(-1) !== s) back.push(s); if (back.length > 100) back.shift(); $('[data-k=undo]', d).disabled = false; }
  function set(key, part, lazy = false) {
    const m = mode(), p = { ...get(now, m, key), ...part };
    for (const [n, , lo, hi] of FIELDS) p[n] = round(Math.max(lo, Math.min(hi, Number.isFinite(p[n]) ? p[n] : BLANK[n])));
    (now[m] ??= {})[key] = p; if (Object.keys(BLANK).every((n) => p[n] === BLANK[n])) delete now[m][key];
    show(); if (!lazy) form(); else values();
  }
  /** 把现在的位置画到主页上 */
  function show() { const p = pageEl(); if (!p) return; for (const x of $$('[data-p]', p)) apply(x, now); keepIn(p); }
  function undo() { const s = back.pop(); if (!s) return; now = JSON.parse(s); $('[data-k=undo]', d).disabled = !back.length; show(); form(); }

  /* ---------- 右边 ---------- */
  function form() {
    if (dead) return; const l = pieces(); if (!l.some((x) => x.dataset.p === pick)) pick = l[0]?.dataset.p || '';
    put($('.lay-list', d), l.map((x) => { const key = x.dataset.p, moved = !!now[mode()]?.[key]; return html`<button data-pick="${key}" aria-pressed="${String(key === pick)}">${NAMES[short(key)]}${moved && html`<i title="调过"></i>`}</button>`; }));
    const p = pick && get(now, mode(), pick);
    put($('.lay-form', d), p ? html`${FIELDS.filter(([n]) => n !== 'w' || WIDE.includes(short(pick))).map(([n, t, lo, hi, u]) => html`<label class="lay-f"><span>${t}</span><input type="range" min="${n === 's' ? 40 : lo}" max="${hi}" step="${n === 'w' ? 1 : .5}" data-n="${n}" value="${p[n]}" aria-label="${t}"><input type="number" min="${lo}" max="${hi}" step="${n === 'w' ? 1 : .5}" data-n="${n}" value="${p[n]}" aria-label="${t}数值"><i>${u}</i></label>`)}${WIDE.includes(short(pick)) && html`<small>一行几个字填 0，就按默认的宽度</small>`}<button class="btn soft sm" data-k="one" ${raw(now[mode()]?.[pick] ? '' : 'disabled')}>「${NAMES[short(pick)]}」复位</button>` : html`<p class="hint">这一页现在没有能调的文字</p>`);
    $$('[data-g]', d).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.g === page)));
  }
  /** 拖的时候只改数字，不重画表单 */
  function values(skip = null) { const p = get(now, mode(), pick); $$('.lay-form [data-n]', d).forEach((i) => { if (i !== skip) i.value = p[i.dataset.n]; }); const b = $('[data-k=one]', d); if (b) b.disabled = !now[mode()]?.[pick]; }

  /* ---------- 左边的框 ---------- */
  let snap = [];
  function tick() {
    if (dead) return; raf = requestAnimationFrame(tick); if (!ready) return;
    const l = pieces(), r = l.map((x) => x.getBoundingClientRect()), key = JSON.stringify([k, pick, snap, r.map((b) => [b.left, b.top, b.width, b.height].map(Math.round))]); if (over.dataset.key === key) return; over.dataset.key = key;
    const [, , W, H] = SCREENS[at];
    put(over, html`${[10, 20, 30, 40, 50, 60, 70, 80, 90].map((n) => html`<i class="ax v ${n === 50 ? 'mid' : ''}" style="left:${n}%"><b>${n}</b></i><i class="ax h ${n === 50 ? 'mid' : ''}" style="top:${n}%"><b>${n}</b></i>`)}${snap.map(([v, n]) => html`<i class="guide ${v}" style="${v === 'v' ? 'left' : 'top'}:${n * k}px"></i>`)}${l.map((x, i) => html`<div class="lay-box ${x.dataset.p === pick ? 'on' : ''}" data-box="${x.dataset.p}" style="left:${r[i].left * k}px;top:${r[i].top * k}px;width:${r[i].width * k}px;height:${r[i].height * k}px"><span>${NAMES[short(x.dataset.p)]}${x.dataset.p === pick && html`　${Math.round((r[i].left + r[i].width / 2) / W * 100)}, ${Math.round((r[i].top + r[i].height / 2) / H * 100)}`}</span></div>`)}`);
    const hit = []; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const a = r[i], b = r[j], ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (ox > 6 && oy > Math.min(a.height, b.height) * .25) hit.push(`「${NAMES[short(l[i].dataset.p)]}」和「${NAMES[short(l[j].dataset.p)]}」叠在一起了`); }
    const w = $('.lay-warn', d), s = hit.join('；'); if (w.textContent !== s) w.textContent = s;
  }
  over.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-box]'); over.focus({ preventScroll: true }); if (!b || e.button) return;
    e.preventDefault(); if (pick !== b.dataset.box) { pick = b.dataset.box; form(); }
    const key = pick, p0 = get(now, mode(), key), r0 = el(key).getBoundingClientRect(), [, , W, H] = SCREENS[at], x0 = e.clientX, y0 = e.clientY, others = pieces().filter((x) => x.dataset.p !== key).map((x) => x.getBoundingClientRect()); let on = false;
    try { over.setPointerCapture(e.pointerId); } catch { /* 已经抬起来了 */ }
    const move = (m) => {
      if (!on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 3) return; on = true; remember(); over.classList.add('moving'); }
      let dx = (m.clientX - x0) / k, dy = (m.clientY - y0) / k; snap = [];
      if (!m.altKey) { // 靠近屏幕中线、别的字的边或中线时吸过去。按住 Alt 不吸
        const near = (list, mine, axis) => { let best = null; for (const [t, own] of list) { const off = t - own; if (Math.abs(off) * k < 6 && (!best || Math.abs(off) < Math.abs(best[0]))) best = [off, t]; } if (best) snap.push([axis, best[1]]); return best ? best[0] : 0; };
        const cx = r0.left + dx + r0.width / 2, cy = r0.top + dy + r0.height / 2; dx += near([[W / 2, cx], ...others.flatMap((o) => [[o.left, r0.left + dx], [o.left + o.width / 2, cx], [o.right, r0.right + dx]])], 0, 'v'); dy += near([[H / 2, cy], ...others.flatMap((o) => [[o.top + o.height / 2, cy]])], 0, 'h');
      }
      set(key, { x: p0.x + dx / W * 100, y: p0.y + dy / H * 100 }, true);
    };
    const end = () => { over.removeEventListener('pointermove', move); over.removeEventListener('pointerup', end); over.removeEventListener('pointercancel', end); over.classList.remove('moving'); snap = []; if (on) { settle(key, r0, p0, W, H); form(); } };
    over.addEventListener('pointermove', move); over.addEventListener('pointerup', end); over.addEventListener('pointercancel', end);
  });
  /** 拖出屏幕时页面会把它拉回来：数字也改成拉回来以后的，不然下次要拖很远才动 */
  function settle(key, r0, p0, W, H) { const x = el(key); if (!x || !(x.style.getPropertyValue('--ax') || x.style.getPropertyValue('--ay'))) return; const r = x.getBoundingClientRect(), p = get(now, mode(), key); set(key, { x: x.style.getPropertyValue('--ax') ? p0.x + (r.left - r0.left) / W * 100 : p.x, y: x.style.getPropertyValue('--ay') ? p0.y + (r.top - r0.top) / H * 100 : p.y }, true); }

  /* ---------- 点 ---------- */
  let hold = 0;
  d.addEventListener('input', (e) => { const n = e.target.dataset.n; if (!n || e.target.value === '') return; if (!hold) remember(); clearTimeout(hold); hold = setTimeout(() => { hold = 0; }, 600); const m = mode(), v = Number(e.target.value); set(pick, { [n]: v }, true); values(e.target); if (!now[m]) now[m] = {}; });
  d.addEventListener('change', (e) => { if (e.target.dataset.n) form(); });
  d.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const t = b.dataset;
    if (t.s) { at = Number(t.s); fit(); setTimeout(() => { if (!dead) { show(); form(); } }, 260); } else if (t.g) { page = t.g; pick = ''; send(); setTimeout(() => { if (!dead) form(); }, 120); } else if (t.pick) { pick = t.pick; form(); over.focus({ preventScroll: true }); }
    else if (t.k === 'undo') undo(); else if (t.k === 'one') { remember(); set(pick, BLANK); } else if (t.k === 'all') { if (!Object.keys(now[mode()] || {}).length) return toast('这个屏幕没调过'); remember(); delete now[mode()]; show(); form(); toast('已复位', false, { label: '撤销', run: undo }); }
    else if (t.k === 'x') d.close(); else if (t.k === 'ok') { for (const m of Object.keys(now)) if (!Object.keys(now[m]).length) delete now[m]; d.close(); if (JSON.stringify(now) !== first) done(now); }
  });
  d.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
    const v = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] }[e.key]; if (!v || !pick || e.target.matches('input')) return;
    e.preventDefault(); if (!e.repeat) remember(); set(pick, { [v[0]]: get(now, mode(), pick)[v[0]] + v[1] * (e.shiftKey ? 2 : .5) }, true);
  });
  d.addEventListener('cancel', (e) => { if (JSON.stringify(now) !== first) { e.preventDefault(); toast('点「完成」保存，或点「不改了」放弃', true); } });
  d.addEventListener('close', () => { dead = true; cancelAnimationFrame(raf); clearTimeout(hold); removeEventListener('message', onMsg); eye.disconnect(); d.remove(); });
  addEventListener('message', onMsg); eye.observe($('.lay-stage', d)); fit(); tick();
}
