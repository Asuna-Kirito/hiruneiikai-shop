/* 图片：整个图库。文件夹、拖动、右键都在 library.js */
import { $, html, put } from '/js/lib/dom.js';
import { toast } from '/js/lib/ui.js';
import { api, ctx, fail, sw, view } from '/admin/js/core.js';
import { library } from '/admin/js/library.js';
import { makeDrafts } from '/admin/js/products.js';

let lib = null;
export function pageMedia() {
  lib?.close();
  put(view, html`<div class="head"><h1>图片</h1><span class="acts">${sw('keep', !!ctx.img?.keep, '保留原图')}</span></div><details class="keep-tip"><summary>要不要保留原图</summary><p class="hint">关着（推荐）：上传时自动缩到网页够用的尺寸、高质量压缩，肉眼几乎看不出差别，省流量也省硬盘。打开：原样存一份，点开看大图时用它，拍摄信息也会留着；列表里仍然用小图。只影响以后上传的图，背景大图始终压缩。</p></details><div id="lib"></div>`);
  $('[name=keep]').onchange = async (e) => { const keep = e.target.checked; try { ctx.img = (await api('PUT', '/api/admin/image-options', { keep })).img; toast(keep ? '以后上传会保留原图' : '以后上传会自动压缩'); } catch (x) { e.target.checked = !keep; fail(x); } };
  lib = library($('#lib'), { extra: [{ text: '建成商品', run: (l) => makeDrafts(l.map((m) => ({ image: m.url, name: m.original.replace(/\.\w+$/, '') }))).catch(fail) }] });
}
/** 离开这一页：键盘快捷键不能还留着 */
export const leaveMedia = () => { lib?.close(); lib = null; };
