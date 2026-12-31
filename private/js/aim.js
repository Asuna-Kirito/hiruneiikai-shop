/* 背景图看哪一块：在图上按住拖，滑块放大。电脑、手机两个画面一起变，和主页用同一套算法；白的是顶栏，框是会盖在上面的内容 */
import { $, $$, html, icon, put } from '/js/lib/dom.js';
import { camera, frameOf } from '/js/lib/aim.js';
import { mid } from '/js/lib/ui.js';
import { popup } from '/admin/js/core.js';

const BOX = { hero: [[[4, 12, 38, 36], [74, 78, 23, 17]], [[14, 10, 72, 16], [6, 62, 88, 24]]], news: [[[6, 27, 54, 52], [63, 26, 31, 54]], [[4, 36, 92, 32], [4, 72, 92, 22]]], goods: [[[5, 20, 60, 14], [0, 42, 100, 46]], [[5, 44, 60, 8], [0, 56, 100, 38]]], follow: [[[6, 30, 30, 40], [42, 26, 52, 50]], [[20, 14, 60, 22], [5, 42, 90, 36]]], page: [[[8, 18, 84, 66]], [[5, 14, 90, 70]]] };
/** at 是 { x, y, z }，都是百分数。改好了返回新的，取消返回 null */
export function aimPic(url, kind, name, at) {
  return new Promise((ok) => {
    const v = { x: 50, y: 50, z: 100, ...at }, page = BOX[kind] ? kind : 'page'; let done = null, ratio = 16 / 9;
    const d = popup('doc aimpop', html`<h2>「${name}」的图看哪一块</h2><p class="mute">在画面上按住拖，把最想露出来的地方拖到空的位置。白条是顶栏，框是盖在上面的内容。</p><div class="aims">${[['电脑', 'w'], ['手机', 't']].map(([n, k]) => html`<figure><div class="aim ${k}"><img src="${mid(url)}" alt="" draggable="false"><i class="bar"></i>${BOX[page][k === 't' ? 1 : 0].map(([x, y, w, h]) => html`<u style="left:${x}%;top:${y}%;width:${w}%;height:${h}%"></u>`)}</div><figcaption>${n}</figcaption></figure>`)}</div>
      <label class="lay-f"><span>放大</span><input type="range" min="100" max="300" step="1" data-z value="${v.z}" aria-label="放大"><i data-zt></i></label><div class="why"><button class="btn" data-k="ok">就这样</button><button class="btn soft" data-k="mid">回到正中</button></div>`), img = $('img', d);
    const size = { w: [1600, 900, 64], t: [390, 844, 62] }, shown = (k) => { const [W, H, bar] = size[k]; const c = frameOf(kind, { url, x: v.x / 100, y: v.y / 100, z: v.z / 100 }, k === 't'); return [c, camera(c, ratio, W, H, bar, 1.02)]; };
    const draw = () => { for (const el of $$('.aim', d)) { const k = el.classList.contains('t') ? 't' : 'w', [c, [cx, cy, vw, vh]] = shown(k), i = $('img', el), H = (c.b - c.t) * 100; i.style.cssText = `width:${100 / vw}%;height:${H / vh}%;left:${-(cx - vw / 2) / vw * 100}%;top:${c.t * 100 - (cy - vh / 2) / vh * H}%`; el.style.setProperty('--cut', `${100 - c.b * 100}%`); } $('[data-zt]', d).textContent = (v.z / 100).toFixed(1) + ' 倍'; $('[data-z]', d).value = v.z; };
    if (img.complete && img.naturalWidth) ratio = img.naturalWidth / img.naturalHeight; img.addEventListener('load', () => { ratio = img.naturalWidth / img.naturalHeight; draw(); }); draw();
    for (const el of $$('.aim', d)) el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); el.setPointerCapture(e.pointerId); const k = el.classList.contains('t') ? 't' : 'w', [c, [cx, cy, vw, vh]] = shown(k), x0 = e.clientX, y0 = e.clientY, r = el.getBoundingClientRect(), keep = (n) => Math.round(Math.max(0, Math.min(100, n)));
      const [W, H, bar] = size[k], part = H * (c.b - c.t), hid = c.under ? bar : 0, real = vh * (part - hid) / part, my = cy + (vh - real) / 2, mx = cx + ((c.at ?? .5) - .5) * vw; // 现在正中露出来的是哪一点
      const move = (m) => { if (vw < .985) v.x = keep((mx - (m.clientX - x0) / r.width * vw) * 100); if (real < .985) v.y = keep((my - (m.clientY - y0) / (r.height * (c.b - c.t)) * vh) * 100); draw(); }, end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    });
    $('[data-z]', d).addEventListener('input', (e) => { v.z = Number(e.target.value); draw(); });
    d.addEventListener('click', (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k === 'mid') { Object.assign(v, { x: 50, y: 50, z: 100 }); draw(); } if (k === 'ok') { done = v; d.close(); } });
    d.addEventListener('close', () => ok(done));
  });
}
