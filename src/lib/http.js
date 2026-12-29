export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    Object.assign(this, { status, code, extra });
  }
}
export const bad = (msg) => new HttpError(400, 'BAD_REQUEST', msg);

/* ---------- 路由 ----------
   第四个参数是最低角色：staff / admin / super；/api/admin/ 下不写就是 admin，新增接口不会漏权限 */
export class Router {
  routes = [];
  add(method, pattern, handler, role = 'admin') {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    this.routes.push({ method, re, keys, handler, role, name: method + ' ' + pattern.replace('/api/admin', '') });
  }
  match(method, pathname) {
    let pathHit = false;
    for (const r of this.routes) {
      const m = r.re.exec(pathname);
      if (!m) continue;
      pathHit = true;
      if (r.method !== method) continue;
      return { handler: r.handler, role: r.role, name: r.name, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])) };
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
