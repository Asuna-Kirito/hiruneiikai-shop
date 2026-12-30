/* 图片字段：从图片库选，或现场上传；可拖动排序 */
import { $, $$, html, icon, patch, put, raw } from '/js/lib/dom.js';
import { lightbox } from '/js/lib/lightbox.js';
import { pic, toast } from '/js/lib/ui.js';
import { library } from '/admin/js/library.js';
import { sortable } from '/admin/js/sortable.js';
import { chooseFiles, dropzone, uploadAll } from '/admin/js/upload.js';

/** 选图窗口：左边是「用这几张」的按钮和文件夹，右边是图。plain：二维码这类图不加水印 */
export function pickImages(max = Infinity, plain = false) {
  return new Promise((ok) => {
    const d = Object.assign(document.createElement('dialog'), { className: 'panel picker' }); let out = [];
    put(d, html`<header><h2>选图</h2><button class="ico" data-k="x" aria-label="关闭">${icon('x')}</button></header><div></div>`);
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-k=x]')) d.close(); });
    document.body.append(d); d.showModal();
    const lib = library($('div', d), { pick: true, max, plain, done(urls) { out = urls; d.close(); } });
    d.addEventListener('close', () => { lib.close(); d.remove(); ok(out); });
  });
}
/** 图片字段。list 原地修改，变化后调用 changed。max 是 Infinity 就不限张数。点图看大图，按住拖动换顺序 */
export function pics(el, list, max, changed, plain = false) {
  const add = (urls) => { const room = max - list.length; if (urls.length > room) toast(`最多 ${max} 张`, true); list.push(...urls.slice(0, Math.max(0, room))); draw(); changed(); };
  const ready = new WeakSet(), draw = () => {
    patch(el, html`${list.map((u, i) => html`<div data-u="${u}"><span ${raw(max > 1 ? 'data-drag="hold" tabindex="0"' : '')}>${pic(u)}</span><button type="button" data-del="${i}" aria-label="移除">${icon('x')}</button></div>`)}${list.length < max && html`<button type="button" class="addpic" aria-label="选图">${icon('plus')}</button>`}`);
    const a = $('.addpic', el);
    if (a && !ready.has(a)) { ready.add(a); a.onclick = async () => { const u = await pickImages(max - list.length, plain); if (u.length) add(u); }; dropzone(a, async (f) => add((await uploadAll(f, plain)).map((x) => x.url))); }
    $$('[data-del]', el).forEach((b) => { b.onclick = () => { list.splice(Number(b.dataset.del), 1); draw(); changed(); }; });
  };
  el.classList.add('pics');
  el.addEventListener('click', (e) => { const i = e.target.closest('[data-u] > span'); if (!i) return; const all = $$('[data-u] > span img', el); lightbox(list, list.indexOf(i.parentNode.dataset.u), { from: (n) => all[n] }); });
  if (max > 1) sortable(el, (items) => { const next = items.map((x) => x.dataset.u); list.splice(0, list.length, ...next); draw(); changed(); });
  draw();
}
