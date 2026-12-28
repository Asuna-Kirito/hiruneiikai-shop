/* 选图、上传。在浏览器里压缩并生成缩略图，服务器不需要图像库 */
import { toast } from '/js/lib/ui.js';

async function resize(bmp, max, q, keep) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let b = await new Promise((r) => c.toBlob(r, 'image/webp', q));
  if (b?.type !== 'image/webp') b = await new Promise((r) => c.toBlob(r, keep ? 'image/png' : 'image/jpeg', q)); // Safari 不能编码 webp
  if (!b) throw new Error('图片处理失败');
  return b;
}
async function send(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': body.type || 'application/octet-stream' }, body });
  const j = await r.json().catch(() => null);
  if (r.status === 401) location.reload();
  if (!r.ok || !j) throw new Error(j?.error?.message || (r.status === 413 ? '图片太大' : '上传失败'));
  return j;
}
async function upload(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error(`${file.name} 打不开，换成 JPG 或 PNG`); }
  const alpha = /png|webp|gif/.test(file.type);
  const keep = file.type === 'image/gif' || (file.size < 900 * 1024 && /^image\/(png|jpeg|webp)$/.test(file.type));
  const { url } = await send('/api/admin/upload?name=' + encodeURIComponent(file.name), keep ? file : await resize(bmp, 2000, .88, alpha));
  const thumb = await resize(bmp, 640, .8, alpha);
  if (thumb.size < 1024 * 1024) await send(`/api/admin/upload/${url.split('/').pop()}/thumb`, thumb).catch(() => {});
  bmp.close();
  return url;
}
/** 三个并发，失败的自动重试一次。返回 [{ url, name }] */
export async function uploadAll(files) {
  const list = [...files].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(f.name));
  if (!list.length) { toast('没有可用的图片', true); return []; }
  const out = [], errs = [];
  let next = 0, done = 0;
  const say = () => { if (list.length > 1) toast(`上传 ${done} / ${list.length}`); };
  say();
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < list.length) {
      const i = next++;
      for (let n = 0; ; n++) {
        try { out[i] = { url: await upload(list[i]), name: list[i].name.replace(/\.\w+$/, '') }; break; } catch (e) { if (n) { errs.push(e.message); break; } }
      }
      done++; say();
    }
  }));
  if (errs.length) toast(`${errs.length} 张没传上：${errs[0]}`, true); else toast('已上传');
  return out.filter(Boolean);
}
export const chooseFiles = (multiple) => new Promise((ok) => {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple, hidden: true });
  document.body.append(i); // 有的浏览器不在页面里就不触发 change
  i.onchange = () => { ok([...i.files]); i.remove(); };
  i.oncancel = () => { ok([]); i.remove(); };
  i.click();
});
export function dropzone(el, fn) {
  el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); el.classList.add('over'); } });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); el.classList.remove('over'); fn([...e.dataTransfer.files]); });
}
for (const t of ['dragover', 'drop']) addEventListener(t, (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }); // 拖歪了也不会离开页面
