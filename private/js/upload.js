/* 选图、上传。在浏览器里压缩并生成缩略图，服务器不需要图像库 */
import { toast } from '/js/lib/ui.js';
import { ctx } from '/admin/js/core.js';

/** 斜着铺满的浅色字，截图、裁边都带得走 */
function watermark(g, w, h) {
  const text = [ctx.site.name, ctx.site.circleName].filter(Boolean).join(' '), size = Math.max(14, Math.round(Math.min(w, h) / 22));
  g.save(); g.font = `700 ${size}px sans-serif`; g.fillStyle = 'rgb(255 255 255 / .26)'; g.strokeStyle = 'rgb(39 51 111 / .14)'; g.lineWidth = 1.5; g.rotate(-.42);
  const step = g.measureText(text).width + size * 4;
  for (let y = -h; y < h * 2; y += size * 6) for (let x = -w; x < w * 2; x += step) { const at = x + (Math.round(y / (size * 6)) % 2) * step / 2; g.strokeText(text, at, y); g.fillText(text, at, y); }
  g.restore();
}
async function resize(bmp, max, q, mark = false) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  const g = c.getContext('2d');
  g.drawImage(bmp, 0, 0, c.width, c.height);
  if (mark) watermark(g, c.width, c.height);
  let b = await new Promise((r) => c.toBlob(r, 'image/webp', q));
  if (b?.type !== 'image/webp') { // 苹果设备不能编码 WebP，会给出好几 MB 的 PNG：改成 JPEG，透明的地方垫白
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    b = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
  }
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
async function upload(file, plain) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error(`${file.name} 打不开，换成 JPG 或 PNG`); }
  // 原图不离开这台电脑：传上去的一律是缩到 1280 像素、重新压缩过的，拍摄信息也一并去掉。动图没法重压，原样传
  const { url } = await send('/api/admin/upload?name=' + encodeURIComponent(file.name), file.type === 'image/gif' ? file : await resize(bmp, plain === 'wide' ? 2560 : 1280, plain === 'wide' ? .86 : .78, plain !== true && ctx.site.watermark));
  for (const [size, max, q] of [['s', 480, .68], ['xs', 240, .55], ...(plain === 'wide' ? [['m', 1600, .8]] : [])]) { // 列表图、弱网小图
    const b = await resize(bmp, max, q, plain !== true && ctx.site.watermark);
    if (b.size < 1024 * 1024) await send(`/api/admin/upload/${url.split('/').pop()}/thumb?size=${size}`, b).catch(() => {});
  }
  bmp.close();
  return url;
}
/** 三个并发，失败的自动重试一次。返回 [{ url, name }] */
export async function uploadAll(files, plain = false) {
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
        try { out[i] = { url: await upload(list[i], plain), name: list[i].name.replace(/\.\w+$/, '') }; break; } catch (e) { if (n) { errs.push(e.message); break; } }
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
