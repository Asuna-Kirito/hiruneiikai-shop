/* 打包、拆包：标准的 tar，系统自带的解压软件也能打开。一边读一边写，几个 GB 也不占内存 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

const oct = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
function head(name, size) {
  if (Buffer.byteLength(name) > 100 || size >= 8 ** 11) throw new Error('文件名或文件太长：' + name);
  const h = Buffer.alloc(512);
  h.write(name, 0); h.write(oct(0o644, 8), 100); h.write(oct(0, 8), 108); h.write(oct(0, 8), 116); h.write(oct(size, 12), 124); h.write(oct(Math.floor(Date.now() / 1000), 12), 136); h.write('        ', 148); h.write('0', 156); h.write('ustar\x0000', 257, 'latin1');
  h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}
const pad = (n) => Buffer.alloc((512 - n % 512) % 512);

/** files: [[包里的名字, 磁盘路径]]。最后一个文件是清单，写着每个文件的大小和校验值：包没传完整一眼就能看出来 */
export async function* pack(files, info) {
  const sums = {};
  for (const [name, file] of files) {
    const size = await stat(file).then((x) => x.size, () => -1); // 打包途中被删掉的图跳过
    if (size < 0) continue;
    const h = createHash('sha256'); let n = 0;
    yield head(name, size);
    if (size) for await (const c of createReadStream(file, { end: size - 1, highWaterMark: 1 << 18 })) { h.update(c); n += c.length; yield c; }
    if (n !== size) throw new Error('打包时文件变了：' + name);
    if (size % 512) yield pad(size);
    sums[name] = [size, h.digest('hex')];
  }
  const m = Buffer.from(JSON.stringify({ ...info, files: sums }));
  yield head('manifest.json', m.length); yield m; if (m.length % 512) yield pad(m.length); yield Buffer.alloc(1024);
}

/** 拆包。open(name, size) 决定要不要：返回 { write(chunk), end() }，不认得的直接抛错 */
export async function unpack(source, open) {
  let buf = Buffer.alloc(0), left = 0, skip = 0, out = null, done = false;
  for await (let c of source) {
    while (c.length && !done) {
      if (left) { const k = c.subarray(0, left); out.write(k); left -= k.length; c = c.subarray(k.length); if (!left) { out.end(); out = null; } continue; }
      if (skip) { const k = Math.min(skip, c.length); skip -= k; c = c.subarray(k); continue; }
      const need = 512 - buf.length; buf = Buffer.concat([buf, c.subarray(0, need)]); c = c.subarray(need);
      if (buf.length < 512) continue;
      const h = buf; buf = Buffer.alloc(0);
      if (!h[0]) { done = true; break; } // 结尾的空块
      const sum = parseInt(h.toString('latin1', 148, 156), 8), size = parseInt(h.toString('latin1', 124, 136), 8), kind = h[156];
      if (sum !== h.reduce((a, b, i) => a + (i >= 148 && i < 156 ? 32 : b), 0) || !(size >= 0)) throw new Error('包坏了');
      if (kind !== 48 && kind !== 0) throw new Error('包里有不认识的东西');
      const end = h.indexOf(0); out = open(h.toString('utf8', 0, end < 0 || end > 100 ? 100 : end), size);
      left = size; skip = (512 - size % 512) % 512;
      if (!size) { out.end(); out = null; }
    }
  }
  if (left || buf.length || !done) throw new Error('包不完整');
}
