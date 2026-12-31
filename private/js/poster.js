/* 摊位海报的背景和位置：左边就是海报，拖哪块动哪块，拖空白处挪背景；右边能填数。横版、竖版各存各的 */
import { $, $$, html, icon, patch, put, raw } from '/js/lib/dom.js';
import { busy, toast } from '/js/lib/ui.js';
import { BACK, poster } from '/js/lib/qr.js';
import { fail, sw } from '/admin/js/core.js';
import { pickImages } from '/admin/js/pics.js';
import { finish, grabAll, typed } from '/admin/js/typed.js';

const NAMES = { qr: '二维码', name: '社名', tag: '展会和摊位号', more: '优惠和主推', bg: '背景' }, ZERO = { x: 0, y: 0, s: 100 };
const PART = [['x', '左右', -100, 100], ['y', '上下', -100, 100], ['s', '大小', 40, 200]], BG = [['z', '放大', 100, 400], ['bx', '左右', 0, 100], ['by', '上下', 0, 100]];
const round = (n) => Math.round(n * 10) / 10, clone = (x) => JSON.parse(JSON.stringify(x));

/** face 是画海报要的那些字和纸张；save(lay) 存好了才关窗口 */
export function openPoster({ url, face, save }) {
  let now = { ...BACK, ...clone(face.lay || {}) }, pick = 'qr', view = null, drawing = false, again = false, dead = false; const back = [], first = JSON.stringify(now), changed = () => JSON.stringify(now) !== first;
  const d = Object.assign(document.createElement('dialog'), { className: 'lay' });
  put(d, html`<header><h2>海报背景和位置</h2><span class="mute">${face.k === 'wide' ? '横版' : '竖版'} ${face.w} × ${face.h} 毫米</span><button class="ico" data-k="undo" aria-label="撤销" title="撤销（Ctrl Z）" disabled>${icon('back')}</button><button class="btn soft sm" data-k="x">不改了</button><button class="btn sm" data-k="ok">保存</button></header>
    <div class="lay-in"><div class="lay-stage"><div class="lay-frame"><canvas class="lay-pic" role="img" aria-label="海报"></canvas><div class="lay-over" tabindex="0" aria-label="拖动，或用方向键微调"></div></div></div>
    <aside><p class="hint">按住二维码、文字拖到想要的位置，拖空白处挪背景，方向键微调。横版和竖版分开存。</p><div class="add"><button class="btn soft sm" data-k="art">${icon('image')}换背景图</button><button class="lnk" data-k="home">用回主页那张</button></div>${sw('veil', now.veil, '下面压一层深色')}<div class="lay-list"></div><div class="lay-form"></div><p class="lay-warn" role="status"></p><button class="lost" data-k="all">位置全部复位</button></aside></div>`);
  document.body.append(d); d.showModal();
  const frame = $('.lay-frame', d), over = $('.lay-over', d), pic = $('.lay-pic', d), stage = $('.lay-stage', d);
  function size() { const k = Math.max(.01, Math.min((stage.clientWidth - 34) / face.w, (stage.clientHeight - 44) / face.h)); frame.style.width = face.w * k + 'px'; frame.style.height = face.h * k + 'px'; }

  /* ---------- 画：上一次没画完就等它，画完再画最新的，不堆着 ---------- */
  async function draw() {
    if (drawing) { again = true; return; } drawing = true;
    try { do { again = false; const c = await poster(url, { ...face, lay: now, max: 1100 }); if (dead) return; if (pic.width !== c.width || pic.height !== c.height) { pic.width = c.width; pic.height = c.height; } pic.getContext('2d').drawImage(c, 0, 0); view = c; boxes(); } while (again); } catch { if (!dead) toast('海报没画出来，刷新再试', true); } finally { drawing = false; }
  }
  function boxes() {
    patch(over, Object.entries(view.boxes).map(([id, [x, y, w, h]]) => html`<div class="lay-box ${id === pick ? 'on' : ''}" data-box="${id}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"><span>${NAMES[id]}</span></div>`));
    const { qr, ...rest } = view.boxes, hit = Object.entries(rest).filter(([, b]) => Math.min(b[0] + b[2], qr[0] + qr[2]) - Math.max(b[0], qr[0]) > .01 && Math.min(b[1] + b[3], qr[1] + qr[3]) - Math.max(b[1], qr[1]) > .01).map(([id]) => `「${NAMES[id]}」和二维码叠在一起了`);
    if (view.code < 25) hit.push(`二维码只有 ${Math.round(view.code)} 毫米宽，远一点就扫不到`);
    const w = $('.lay-warn', d), s = hit.join('；'); if (w.textContent !== s) w.textContent = s;
  }

  /* ---------- 改 ---------- */
  const get = (id) => (id === 'bg' ? now : { ...ZERO, ...now[id] }), fields = () => (pick === 'bg' ? BG : PART);
  function remember() { const s = JSON.stringify(now); if (back.at(-1) !== s) back.push(s); if (back.length > 100) back.shift(); $('[data-k=undo]', d).disabled = false; }
  function set(id, part, skip = null) {
    const p = { ...get(id), ...part }; for (const [n, , lo, hi] of id === 'bg' ? BG : PART) p[n] = round(Math.max(lo, Math.min(hi, Number.isFinite(p[n]) ? p[n] : lo)));
    if (id === 'bg') now = p; else { now = { ...now, [id]: p }; if (!p.x && !p.y && p.s === 100) delete now[id]; }
    values(skip); draw();
  }
  function undo() { const s = back.pop(); if (!s) return; now = JSON.parse(s); $('[data-k=undo]', d).disabled = !back.length; form(); draw(); }
  function form() {
    put($('.lay-list', d), Object.entries(NAMES).filter(([id]) => (id !== 'more' || face.deals?.length || face.stars?.length)).filter(([id]) => id === 'bg' || id !== 'tag' || face.event || face.booth || face.when).map(([id, n]) => html`<button data-pick="${id}" aria-pressed="${String(id === pick)}">${n}</button>`));
    const p = get(pick); put($('.lay-form', d), html`${fields().map(([n, t, lo, hi]) => html`<label class="lay-f"><span>${t}</span><input type="range" min="${lo}" max="${hi}" step=".5" data-n="${n}" value="${p[n]}" aria-label="${t}"><input inputmode="decimal" maxlength="6" data-n="${n}" value="${p[n]}" aria-label="${t}数值"><i>%</i></label>`)}${pick === 'bg' && html`<small>左右或上下挪不动，是图刚好铺满，放大一点就能挪</small>`}`);
    $('[name=veil]', d).checked = now.veil; $('[data-k=home]', d).hidden = !now.art;
  }
  function values(skip = null) { const p = get(pick); $$('.lay-form [data-n]', d).forEach((i) => { if (i !== skip) i.value = p[i.dataset.n]; }); }

  /* ---------- 拖 ---------- */
  over.addEventListener('pointerdown', (e) => {
    if (e.button || !view) return; e.preventDefault(); over.focus({ preventScroll: true });
    const id = e.target.closest('[data-box]')?.dataset.box || 'bg'; if (id !== pick) { pick = id; form(); boxes(); }
    const p0 = clone(get(id)), b0 = view.boxes[id], [sx, sy] = view.slack, r = over.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let on = false;
    try { over.setPointerCapture(e.pointerId); } catch { /* 已经抬起来了 */ }
    const move = (m) => {
      if (m.pointerId !== e.pointerId) return; if (!on) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < 3) return; on = true; remember(); over.classList.add('moving'); }
      let dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height;
      if (id === 'bg') return set('bg', { bx: sx > .002 ? p0.bx - dx / sx * 100 : p0.bx, by: sy > .002 ? p0.by - dy / sy * 100 : p0.by });
      dx = Math.max(-b0[0], Math.min(1 - b0[2] - b0[0], dx)); dy = Math.max(-b0[1], Math.min(1 - b0[3] - b0[1], dy)); // 到纸边就停，松手再拖不会空走一截
      set(id, { x: p0.x + dx * 100, y: p0.y + dy * 100 });
    };
    const end = (m) => { if (m.pointerId !== e.pointerId) return; over.removeEventListener('pointermove', move); over.removeEventListener('pointerup', end); over.removeEventListener('pointercancel', end); over.classList.remove('moving'); };
    over.addEventListener('pointermove', move); over.addEventListener('pointerup', end); over.addEventListener('pointercancel', end);
  });

  /* ---------- 点、填、键盘 ---------- */
  grabAll(d);
  let hold = 0;
  d.addEventListener('input', (e) => {
    if (e.target.name === 'veil') { remember(); now = { ...now, veil: e.target.checked }; return draw(); }
    const n = e.target.dataset.n; if (!n) return; const v = e.target.type === 'range' ? Number(e.target.value) : typed(e.target.value, ...fields().find((f) => f[0] === n).slice(2)); if (v === null) return; if (!hold) remember(); clearTimeout(hold); hold = setTimeout(() => { hold = 0; }, 600); set(pick, { [n]: v }, e.target);
  });
  d.addEventListener('change', (e) => { const t = e.target, n = t.dataset.n; if (!n) return; if (t.type !== 'range') finish(t, fields().find((f) => f[0] === n), get(pick)[n], (v) => { remember(); set(pick, { [n]: v }); }); values(); });
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const t = b.dataset;
    if (t.pick) { pick = t.pick; form(); if (view) boxes(); over.focus({ preventScroll: true }); } else if (t.k === 'undo') undo(); else if (t.k === 'x') d.close();
    else if (t.k === 'art') { const [u] = await pickImages(1, true); if (!u || dead) return; remember(); now = { ...now, art: u, bx: 50, by: 50, z: 100, veil: false }; pick = 'bg'; form(); draw(); } // 专门做的背景整张露出来，不压深色；想压再打开
    else if (t.k === 'home') { remember(); now = { ...now, ...BACK }; form(); draw(); } else if (t.k === 'all') { remember(); const { qr, name, tag, more, ...rest } = now; now = { ...rest, z: 100, bx: rest.art ? 50 : BACK.bx, by: rest.art ? 50 : BACK.by }; form(); draw(); }
    else if (t.k === 'ok') { if (!changed()) return d.close(); await busy(b, async () => { try { await save(now); d.close(); toast('已保存'); } catch (x) { fail(x); } }); }
  });
  d.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
    const v = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] }[e.key]; if (!v || e.target.matches('input')) return;
    e.preventDefault(); if (!e.repeat) remember(); const n = pick === 'bg' ? 'b' + v[0] : v[0]; set(pick, { [n]: get(pick)[n] + v[1] * (pick === 'bg' ? -1 : 1) * (e.shiftKey ? 2 : .5) });
  });
  d.addEventListener('cancel', (e) => { if (e.target === d && changed()) { e.preventDefault(); toast('点「保存」存下，或点「不改了」放弃', true); } });
  const eye = new ResizeObserver(() => { if (!dead) size(); });
  d.addEventListener('close', (e) => { if (e.target !== d) return; dead = true; clearTimeout(hold); eye.disconnect(); d.remove(); });
  eye.observe(stage); size(); form(); draw();
}
