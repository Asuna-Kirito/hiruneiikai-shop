/* 图片库 */
import { $, html, icon, put } from '/js/lib/dom.js';
import { ask, busy, pic, toast } from '/js/lib/ui.js';
import { lightbox } from '/js/lib/lightbox.js';
import { api, ctx, fail, sw, view } from '/admin/js/core.js';
import { chooseFiles, dropzone, uploadAll } from '/admin/js/upload.js';
import { makeDrafts } from '/admin/js/products.js';

let media = [], mediaMore = false;
const chosen = [];
export async function pageMedia() {
  put(view, html`<div class="head"><h1>图片</h1></div><section class="box">${sw('keep', !!ctx.img?.keep, '保留原图')}<p class="hint">关着（推荐）：上传时自动缩到网页够用的尺寸、高质量压缩，肉眼几乎看不出差别，省流量也省硬盘。打开：原样存一份，点开看大图时用它，拍摄信息也会留着；列表里仍然用小图。只影响以后上传的图，背景大图始终压缩。</p></section><button class="drop" data-act="m-up">${icon('up')}拖进来，或点这里上传</button><div class="lib" id="lib"></div><div id="act"></div>`);
  $('[name=keep]').onchange = async (e) => { const keep = e.target.checked; try { ctx.img = (await api('PUT', '/api/admin/image-options', { keep })).img; toast(keep ? '以后上传会保留原图' : '以后上传会自动压缩'); } catch (x) { e.target.checked = !keep; fail(x); } };
  dropzone($('.drop'), mediaAdd);
  chosen.length = 0; media = [];
  await mediaGet();
}
async function mediaGet() {
  try { const r = await api('GET', '/api/admin/media' + (media.length ? '?before=' + media.at(-1).createdAt : '')); media.push(...r.media); mediaMore = r.hasMore; drawMedia(); } catch (e) { fail(e); }
}
async function mediaAdd(files) { await uploadAll(files); media = []; await mediaGet(); }
function drawMedia() {
  if (!$('#lib')) return;
  put($('#lib'), html`${media.map((m) => { const i = chosen.indexOf(m.url); return html`<button data-act="m-sel" data-u="${m.url}" data-k="${i + 1}" aria-pressed="${String(i >= 0)}" aria-label="${m.original}" title="${m.original}">${pic(m.url)}</button>`; })}${mediaMore && html`<button data-act="m-more" aria-label="更多">${icon('plus')}</button>`}`);
  put($('#act'), chosen.length ? html`<div class="act"><b class="num">${chosen.length}</b>${chosen.length === 1 && html`<button class="ico" data-act="m-view" aria-label="看大图">${icon('eye')}</button>`}<button class="ico" data-act="m-del" aria-label="删除">${icon('trash')}</button><button class="btn sm" data-act="m-make">建成商品</button></div>` : '');
}

export const mediaActs = {
  'm-up': async () => { const f = await chooseFiles(true); if (f.length) mediaAdd(f); },
  'm-more': mediaGet,
  'm-sel'(b) { const u = b.dataset.u, i = chosen.indexOf(u); if (i >= 0) chosen.splice(i, 1); else chosen.push(u); drawMedia(); $(`#lib [data-u="${u}"]`)?.focus({ preventScroll: true }); },
  'm-view': () => lightbox([chosen[0]]),
  async 'm-del'(b) {
    if (!(await ask({ title: `删除 ${chosen.length} 张？`, body: '不能恢复', ok: '删除', danger: true }))) return;
    await busy(b, async () => {
      let n = 0, err;
      for (const u of [...chosen]) { try { await api('DELETE', '/api/admin/media/' + u.split('/').pop()); n++; media = media.filter((m) => m.url !== u); chosen.splice(chosen.indexOf(u), 1); } catch (e) { err = e; } }
      if (err) toast(`${chosen.length} 张没删：${err.message}`, true); else toast(`已删除 ${n} 张`);
    });
    drawMedia();
  },
  'm-make': (b) => busy(b, () => makeDrafts(chosen.map((u) => ({ image: u, name: (media.find((m) => m.url === u)?.original || '').replace(/\.\w+$/, '') }))).catch(fail)),
};
