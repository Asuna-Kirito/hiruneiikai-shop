import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants as Z } from 'node:zlib';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    Object.assign(this, { status, code, extra });
  }
}
export const bad = (msg) => new HttpError(400, 'BAD_REQUEST', msg);

/* ---------- 路由 ---------- */
export class Router {
  routes = [];
  add(method, pattern, handler) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    this.routes.push({ method, re, keys, handler });
  }
  match(method, pathname) {
    let pathHit = false;
    for (const r of this.routes) {
      const m = r.re.exec(pathname);
      if (!m) continue;
      pathHit = true;
      if (r.method !== method) continue;
      return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])) };
    }
    return pathHit ? { notAllowed: true } : null;
  }
}

/* ---------- 请求体 ---------- */
export async function readBody(req, limit) {
  if (Number(req.headers['content-length'] || 0) > limit) throw new HttpError(413, 'TOO_LARGE', '内容太大');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'TOO_LARGE', '内容太大');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
export async function readJson(req, limit = 16 * 1024) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    throw new HttpError(415, 'BAD_CONTENT_TYPE', '请求格式应为 JSON');
  }
  let v;
  try { v = JSON.parse((await readBody(req, limit)).toString('utf8')); } catch (e) {
    if (e instanceof HttpError) throw e;
    throw bad('JSON 解析失败');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('请求体应为对象');
  return v;
}
export function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/* ---------- 响应（ETag + br/gzip） ---------- */
const packed = new Map(); // etag|enc -> Buffer
function pack(buf, enc, etag) {
  const key = etag + enc;
  let hit = packed.get(key);
  if (!hit) {
    hit = enc === 'br' ? brotliCompressSync(buf, { params: { [Z.BROTLI_PARAM_QUALITY]: 6 } }) : gzipSync(buf);
    if (packed.size > 300) packed.clear();
    packed.set(key, hit);
  }
  return hit;
}
export function send(req, res, status, type, body, headers = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const h = { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers };
  const cacheable = h['Cache-Control'] !== 'no-store';
  const etag = cacheable ? `W/"${createHash('sha1').update(buf).digest('base64url')}"` : '';
  if (cacheable) {
    h.ETag = etag;
    if (req.headers['if-none-match'] === etag) return void res.writeHead(304, h).end();
  }
  if (cacheable && buf.length > 1024 && /text|json|javascript|svg/.test(type)) {
    h.Vary = 'Accept-Encoding';
    const accept = req.headers['accept-encoding'] || '';
    const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '';
    if (enc) { buf = pack(buf, enc, etag); h['Content-Encoding'] = enc; }
  }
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
    小文件进内存缓存（按修改时间失效），大图片流式发送，不整张读进内存 */
const files = new Map();
export async function serveFile(req, res, root, rel, cacheControl) {
  const base = path.resolve(root);
  const file = path.resolve(base, '.' + path.sep + rel);
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type || !file.startsWith(base + path.sep)) return false;
  let st;
  try { st = await stat(file); } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false;
    throw e;
  }
  if (!st.isFile()) return false;
  if (st.size > 256 * 1024) {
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
  let hit = files.get(file);
  if (!hit || hit.at !== st.mtimeMs || hit.buf.length !== st.size) {
    if (files.size > 400) files.clear();
    files.set(file, (hit = { at: st.mtimeMs, buf: await readFile(file) }));
  }
  send(req, res, 200, type, hit.buf, { 'Cache-Control': cacheControl });
  return true;
}

/* ---------- 实时推送 SSE ---------- */
export class Hub {
  clients = new Set();
  timers = new Map();
  ips = new Map();
  constructor(max = 2000) {
    this.max = max;
    this.beat = setInterval(() => this.write(': ping\n\n'), 25000);
    this.beat.unref();
  }
  /** 收得太慢的连接直接断开，否则待发数据会在内存里越堆越多；对方会自动重连 */
  write(s) { for (const r of this.clients) if (r.writableLength > 65536) r.destroy(); else r.write(s); }
  connect(req, res, ip = '', perIp = Infinity) {
    const same = this.ips.get(ip) || 0;
    if (this.clients.size >= this.max || same >= perIp) throw new HttpError(503, 'BUSY', '实时连接已满');
    this.ips.set(ip, same + 1);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    this.clients.add(res);
    res.on('close', () => { this.clients.delete(res); const n = this.ips.get(ip) - 1; if (n > 0) this.ips.set(ip, n); else this.ips.delete(ip); });
  }
  emit(event, data = {}) { this.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
  /** 合并短时间内的重复通知，避免连续下单时所有手机反复刷新 */
  emitSoon(event, ms = 600) {
    if (this.timers.has(event)) return;
    this.timers.set(event, setTimeout(() => { this.timers.delete(event); this.emit(event); }, ms));
  }
  close() {
    clearInterval(this.beat);
    for (const t of this.timers.values()) clearTimeout(t);
    for (const r of this.clients) r.end();
  }
}

/* ---------- 限流（单进程内存版） ---------- */
export class Limiter {
  m = new Map();
  constructor() {
    this.t = setInterval(() => { const n = Date.now(); for (const [k, v] of this.m) if (v.reset < n) this.m.delete(k); }, 60000);
    this.t.unref();
  }
  entry(key, windowMs) {
    const n = Date.now();
    let e = this.m.get(key);
    if (!e && this.m.size > 50000) this.m.clear(); // 海量伪造来源时封顶内存
    if (!e || e.reset < n) this.m.set(key, (e = { count: 0, reset: n + windowMs }));
    return e;
  }
  check(key, limit, windowMs) {
    if (this.entry(key, windowMs).count >= limit) throw new HttpError(429, 'RATE_LIMITED', '操作太频繁，请稍后再试');
  }
  /** 先查再记 */
  take(key, limit, windowMs) { this.check(key, limit, windowMs); this.hit(key, windowMs); }
  hit(key, windowMs) { this.entry(key, windowMs).count++; }
  close() { clearInterval(this.t); }
}
