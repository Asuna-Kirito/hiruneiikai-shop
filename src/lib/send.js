import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants as Z } from 'node:zlib';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/* ---------- 响应（ETag + br/gzip） ---------- */
/** 按总字节数封顶的缓存，满了先丢最早的。库存一变页面就变，按条数算会越占越多 */
class Bytes extends Map {
  size0 = 0;
  constructor(max) { super(); this.max = max; }
  keep(k, v, n) { this.drop(k); super.set(k, { v, n }); this.size0 += n; for (const [o] of this) { if (this.size0 <= this.max || o === k) break; this.drop(o); } return v; }
  drop(k) { const x = super.get(k); if (x) { this.size0 -= x.n; this.delete(k); } }
}
const packed = new Bytes(8 * 1024 * 1024); // etag|enc -> Buffer
function pack(buf, enc, etag) {
  const key = etag + enc;
  let hit = packed.get(key)?.v;
  if (!hit) {
    hit = enc === 'br' ? brotliCompressSync(buf, { params: { [Z.BROTLI_PARAM_QUALITY]: 6 } }) : gzipSync(buf);
    const own = Buffer.allocUnsafeSlow(hit.length); hit.copy(own); hit = own; // 压缩出来的 2 KB 背后占着 64 KB：另开一块刚好大的再存（Buffer.from 也是从共用的大块里切，没用），不然 8 MB 的缓存实际要吃掉一百多 MB
    packed.keep(key, hit, hit.length);
  }
  return hit;
}
const etagOf = (buf) => `W/"${createHash('sha1').update(buf).digest('base64url')}"`;
export function send(req, res, status, type, body, headers = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const h = { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers };
  const cacheable = h['Cache-Control'] !== 'no-store';
  const etag = cacheable ? headers.ETag || etagOf(buf) : '';
  if (cacheable) {
    h.ETag = etag;
    if (req.headers['if-none-match'] === etag) return void res.writeHead(304, h).end();
  }
  if (cacheable && buf.length > 1024 && /text|json|javascript|svg/.test(type)) {
    h.Vary = [h.Vary, 'Accept-Encoding'].filter(Boolean).join(', ');
    const accept = req.headers['accept-encoding'] || '';
    const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '';
    if (enc) { buf = pack(buf, enc, etag); h['Content-Encoding'] = enc; }
  }
  // 后台的数据每次都不一样，不进缓存，现压现发：四十 KB 压完四五 KB，花不到半毫秒
  if (!cacheable && buf.length > 2048 && /json|text/.test(type) && !h['Content-Encoding'] && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { buf = gzipSync(buf, { level: 3 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = buf.length;
  res.writeHead(status, h);
  res.end(req.method === 'HEAD' ? undefined : buf);
}
export const sendJson = (req, res, status, obj, headers) =>
  send(req, res, status, 'application/json; charset=utf-8', JSON.stringify(obj), headers);

/* ---------- 静态文件 ---------- */
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
/** 命中返回 true。只服务白名单扩展名，且解析后的路径必须仍在 root 内。
    小文件进内存缓存（按修改时间失效），大图片流式发送，不整张读进内存。
    扩展名看不出类型的（缩略图），传 typeOf 按内容认，认不出就当没有这个文件 */
const files = new Bytes(24 * 1024 * 1024);
export async function serveFile(req, res, root, rel, cacheControl, typeOf = null) {
  const base = path.resolve(root);
  const file = path.resolve(base, '.' + path.sep + rel);
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!(type || typeOf) || !file.startsWith(base + path.sep)) return false;
  let st;
  try { st = await stat(file); } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false;
    throw e;
  }
  if (!st.isFile()) return false;
  if (!typeOf && st.size > 256 * 1024) {
    const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
    const h = { 'Content-Type': type, 'Cache-Control': cacheControl, ETag: etag };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h).end(); return true; }
    res.writeHead(200, { ...h, 'Content-Length': st.size });
    if (req.method === 'HEAD') { res.end(); return true; }
    const s = createReadStream(file);
    s.on('error', () => res.destroy());
    res.on('close', () => s.destroy()); // 顾客中途关页面时立刻释放文件句柄
    s.pipe(res);
    return true;
  }
  let hit = files.get(file)?.v;
  if (!hit || hit.at !== st.mtimeMs || hit.buf.length !== st.size) {
    const buf = await readFile(file); hit = { at: st.mtimeMs, buf, etag: etagOf(buf), type: typeOf ? typeOf(buf) : type }; files.keep(file, hit, buf.length);
  }
  if (!hit.type) return false;
  send(req, res, 200, hit.type, hit.buf, { 'Cache-Control': cacheControl, ETag: hit.etag });
  return true;
}
