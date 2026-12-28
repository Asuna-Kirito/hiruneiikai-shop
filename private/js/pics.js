/* 图片字段：从图片库选，或现场上传；可拖动排序 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { pic, toast } from '/js/lib/ui.js';
import { api, fail } from '/admin/js/core.js';
import { sortable } from '/admin/js/sortable.js';
import { chooseFiles, dropzone, uploadAll } from '/admin/js/upload.js';

/** plain：二维码这类图不加水印 */
export function pickImages(max, plain = false) {
  return new Promise((ok) => {
    const d = document.createElement('dialog');
    d.className = 'panel';
    let media = [], more = false;
    const sel = [];
    put(d, html`<header><h2>选图</h2><button class="ico" data-k="x" aria-label="关闭">${icon('x')}</button></header><div><button class="drop">${icon('up')}上传</button><div class="lib"></div></div><footer><button class="btn" data-k="ok" disabled>确定</button></footer>`);
    const draw = () => {
      put($('.lib', d), html`${media.map((m) => { const i = sel.indexOf(m.url); return html`<button data-u="${m.url}" data-k="${i + 1}" aria-pressed="${String(i >= 0)}" aria-label="${m.original}">${pic(m.url)}</button>`; })}${more && html`<button data-more aria-label="更多">${icon('plus')}</button>`}`);
      $('[data-k=ok]', d).disabled = !sel.length;
      $('[data-k=ok]', d).textContent = sel.length > 1 ? `用这 ${sel.length} 张` : '确定';
    };
    const toggle = (u) => { const i = sel.indexOf(u); if (i >= 0) sel.splice(i, 1); else { if (max === 1) sel.length = 0; if (sel.length >= max) return toast(`最多 ${max} 张`, true); sel.push(u); } };
    const get = async () => { const r = await api('GET', '/api/admin/media' + (media.length ? '?before=' + media.at(-1).createdAt : '')); media.push(...r.media); more = r.hasMore; draw(); };
    const add = async (files) => { const up = await uploadAll(files, plain); for (const f of up) { media = [{ url: f.url, original: f.name, createdAt: Date.now() }, ...media.filter((m) => m.url !== f.url)]; if (!sel.includes(f.url)) toggle(f.url); } draw(); };
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (e.target === d || b?.dataset.k === 'x') return d.close();
      if (!b) return;
      if (b.matches('.drop')) return add(await chooseFiles(max > 1));
      if ('more' in b.dataset) return get().catch(fail);
      if (b.dataset.k === 'ok') { d.returnValue = 'ok'; return d.close('ok'); }
      if (b.dataset.u) { toggle(b.dataset.u); draw(); }
    });
    dropzone($('.drop', d), add);
    d.addEventListener('close', () => { d.remove(); ok(d.returnValue === 'ok' ? sel : []); });
    document.body.append(d); d.showModal();
    get().catch(fail);
  });
}
/** 图片字段。list 原地修改，变化后调用 changed */
export function pics(el, list, max, changed, plain = false) {
  const add = (urls) => { const room = max - list.length; if (urls.length > room) toast(`最多 ${max} 张`, true); list.push(...urls.slice(0, Math.max(0, room))); draw(); changed(); };
  const draw = () => {
    put(el, html`${list.map((u, i) => html`<div data-u="${u}"><span ${raw(max > 1 ? 'data-drag tabindex="0"' : '')}>${pic(u)}</span><button type="button" data-del="${i}" aria-label="移除">${icon('x')}</button></div>`)}${list.length < max && html`<button type="button" class="addpic" aria-label="选图">${icon('plus')}</button>`}`);
    const a = $('.addpic', el);
    if (a) { a.onclick = async () => { const u = await pickImages(max - list.length, plain); if (u.length) add(u); }; dropzone(a, async (f) => add((await uploadAll(f, plain)).map((x) => x.url))); }
    $$('[data-del]', el).forEach((b) => { b.onclick = () => { list.splice(Number(b.dataset.del), 1); draw(); changed(); }; });
  };
  el.classList.add('pics');
  if (max > 1) sortable(el, (items) => { const next = items.map((x) => x.dataset.u); list.splice(0, list.length, ...next); draw(); changed(); });
  draw();
}
