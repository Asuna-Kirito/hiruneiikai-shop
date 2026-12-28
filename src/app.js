import http from 'node:http';
import path from 'node:path';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { mkdirSync } from 'node:fs';
import { readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { bad, HttpError, Hub, Limiter, readBody, readJson, Router, send, sendJson, serveFile } from './http.js';
import { createCatalog } from './catalog.js';
import { createOrders } from './orders.js';
import { createSettings } from './settings.js';
import { createAuth } from './auth.js';
import { seed } from './seed.js';
import { createReader } from './reader.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PRIVATE = path.join(ROOT, 'private');
const MIN = 60000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 用文件头判断真实类型，不信任扩展名和 Content-Type。不收 SVG（可内嵌脚本） */
function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1'))) return 'gif';
  return null;
}

export function createApp({ dataDir, adminUser = 'admin', adminPassword, trustProxy = false, withSeed = true, orderOptions }) {
  if (!adminPassword) throw new Error('缺少 ADMIN_PASSWORD');
  const uploads = path.join(dataDir, 'uploads');
  mkdirSync(uploads, { recursive: true });

  const db = openDb(path.join(dataDir, 'shop.db'));
  const catalog = createCatalog(db);
  const orders = createOrders(db, orderOptions);
  const settings = createSettings(db);
  const auth = createAuth(db, { user: adminUser, password: adminPassword });
  if (withSeed) seed(db, catalog);

  const reader = createReader(path.join(dataDir, 'shop.db')); // 后台的重查询都走独立线程
  const pub = new Hub();
  const adm = new Hub(50);
  const limiter = new Limiter();
  const r = new Router();

  // 来源标记：加盐哈希，盐只在本机数据库里
  db.run('INSERT OR IGNORE INTO meta(k,v) VALUES(?,?)', 'salt', randomBytes(16).toString('hex'));
  const salt = db.get("SELECT v FROM meta WHERE k='salt'").v;
  const ipTag = (ip) => createHmac('sha256', salt).update(ip).digest('hex').slice(0, 12);
  const audit = (action, detail = '') => db.run('INSERT INTO audit(at,action,detail) VALUES(?,?,?)', Date.now(), action, String(detail).slice(0, 300));

  let catalogCache = null;
  const catalogChanged = () => { catalogCache = null; pub.emitSoon('catalog'); adm.emitSoon('catalog'); };
  /** 下单只影响库存：把变化的数字直接推下去，不让几百台手机同时来重新拉商品 */
  const stocks = () => new Map(db.all("SELECT s.id, s.stock FROM skus s JOIN products p ON p.id=s.product_id WHERE p.status='on' AND s.deleted=0 AND s.stock IS NOT NULL").map((r) => [r.id, r.stock]));
  let known = stocks(), stockTimer = 0;
  const stockChanged = () => {
    catalogCache = null;
    stockTimer ||= setTimeout(() => {
      stockTimer = 0;
      const now = stocks(), diff = [...now].filter(([id, n]) => known.get(id) !== n);
      known = now;
      if (diff.length) { pub.emit('stock', Object.fromEntries(diff)); adm.emitSoon('catalog'); }
    }, 500);
  };
  const siteChanged = () => pub.emit('site');
  const orderKeys = new Set();
  let keyTimer = 0;
  const orderChanged = (o, isNew = false) => {
    orderKeys.add(o.watchKey);
    keyTimer ||= setTimeout(() => { keyTimer = 0; pub.emit('order', { keys: [...orderKeys] }); orderKeys.clear(); }, 300); // 合并推送，刷改单也放大不了
    adm.emit('order', { id: o.id, isNew });
    stockChanged();
  };
  const secure = (req) => trustProxy && req.headers['x-forwarded-proto'] === 'https';

  /* ---------- 访客接口 ---------- */
  r.add('GET', '/api/site', ({ req, res }) => sendJson(req, res, 200, settings.getPublic(), { 'Cache-Control': 'no-cache' }));
  r.add('GET', '/api/catalog', ({ req, res }) => {
    catalogCache ??= JSON.stringify({ products: catalog.list() });
    send(req, res, 200, 'application/json; charset=utf-8', catalogCache, { 'Cache-Control': 'no-cache' });
  });
  r.add('GET', '/api/products/:id', ({ params }) => ({ product: catalog.getPublic(Number(params.id)) }));
  r.add('GET', '/api/events', ({ req, res, ip }) => pub.connect(req, res, ip, 300));
  /** 凡是用“订单号＋取件码”的接口都要走这里：只统计错的次数，防止穷举取件码。
      同一网络对同一单最多错 10 次；全网络合计放宽，免得一个人输错连累整个会场 */
  const guarded = (ip, no, fn) => {
    const one = `lookup:${ip}:${String(typeof no === 'string' ? no : '').trim().toUpperCase().slice(0, 20)}`;
    limiter.check(one, 10, 10 * MIN);
    limiter.check('lookup:' + ip, 300, 10 * MIN);
    try { return fn(); } catch (e) {
      if (e.code === 'ORDER_NOT_FOUND') { limiter.hit(one, 10 * MIN); limiter.hit('lookup:' + ip, 10 * MIN); }
      throw e;
    }
  };
  r.add('POST', '/api/quote', async ({ req, ip }) => {
    const b = await readJson(req), { maxQty } = settings.getRules();
    return b.orderNo ? guarded(ip, b.orderNo, () => orders.quote(b, maxQty)) : orders.quote(b, maxQty);
  });

  r.add('POST', '/api/orders', async ({ req, res, ip }) => {
    const body = await readJson(req, req.admin ? 512 * 1024 : undefined);
    const again = orders.replay(body);
    if (again) return again;
    if (!settings.getSite().acceptingOrders) throw new HttpError(403, 'NOT_ACCEPTING', '摊主暂停接单了，请稍后再试');
    const rules = settings.getRules();
    if (rules.boothOn) {
      const a = createHash('sha256').update(String(body.boothKey ?? '')).digest(), b = createHash('sha256').update(rules.boothKey).digest();
      if (!timingSafeEqual(a, b)) { limiter.take('booth:' + ip, 60, 10 * MIN); throw new HttpError(403, 'BOOTH_ONLY', '请扫摊位上的二维码再下单'); }
    }
    // 会场里很多人共用一个出口 IP，所以单 IP 上限放得比较宽；全站再加一道总闸
    limiter.check('order:' + ip, 60, MIN);
    limiter.check('order-h:' + ip, 600, 60 * MIN);
    limiter.check('order-all', 300, MIN);
    const vid = String(req.headers['x-visitor-id'] || '');
    const out = orders.create(body, { visitorId: /^[\w-]{8,64}$/.test(vid) ? vid : '', ipTag: ipTag(ip), maxPending: rules.maxPending, maxPerIp: rules.maxPerIp, maxQty: rules.maxQty });
    if (!out.replayed) {
      limiter.hit('order:' + ip, MIN); limiter.hit('order-h:' + ip, 60 * MIN); limiter.hit('order-all', MIN);
      orderChanged(out.order, true);
    }
    sendJson(req, res, out.replayed ? 200 : 201, out);
  });

  r.add('POST', '/api/orders/lookup', async ({ req, ip }) => {
    const b = await readJson(req, req.admin ? 512 * 1024 : undefined);
    return { order: guarded(ip, b.orderNo, () => orders.lookup(b.orderNo, b.pickupCode)) };
  });
  r.add('POST', '/api/orders/recover', async ({ req, ip }) => {
    limiter.take('recover:' + ip, 300, MIN);
    return { order: orders.recover((await readJson(req, req.admin ? 512 * 1024 : undefined)).idempotencyKey) };
  });
  r.add('PUT', '/api/orders/:no', async ({ req, params, ip }) => {
    const b = await readJson(req, req.admin ? 512 * 1024 : undefined);
    limiter.take(`edit:${ip}:${params.no}`, 20, MIN);
    const order = guarded(ip, params.no, () => orders.update(params.no, b, settings.getRules().maxQty));
    orderChanged(order);
    return { order };
  });
  r.add('POST', '/api/orders/:no/cancel', async ({ req, params, ip }) => {
    const b = await readJson(req, req.admin ? 512 * 1024 : undefined);
    const order = guarded(ip, params.no, () => orders.cancelByCustomer(params.no, b.pickupCode));
    orderChanged(order);
    return { order };
  });

  /* ---------- 登录 ---------- */
  r.add('POST', '/api/admin/login', async ({ req, res, ip }) => {
    const b = await readJson(req);
    limiter.check('login:' + ip, 10, 15 * MIN); // 必须在读完请求体之后、和计数在同一拍里，否则并发能绕过
    const token = auth.login(b.user, b.password);
    if (!token) { limiter.hit('login:' + ip, 15 * MIN); throw new HttpError(401, 'BAD_LOGIN', '账号或密码不正确'); }
    res.setHeader('Set-Cookie', auth.cookie(token, secure(req)));
    return { ok: true };
  });
  r.add('POST', '/api/admin/logout', ({ req, res }) => {
    auth.logout(req);
    res.setHeader('Set-Cookie', auth.cookie('', secure(req)));
    return { ok: true };
  });

  /* ---------- 管理接口（统一在 handle() 里鉴权，新增接口不会漏） ---------- */
  r.add('GET', '/api/admin/events', ({ req, res }) => adm.connect(req, res));
  r.add('GET', '/api/admin/products', () => ({ products: catalog.list({ admin: true }) }));
  r.add('POST', '/api/admin/products', async ({ req }) => {
    const product = catalog.save(null, await readJson(req, req.admin ? 512 * 1024 : undefined)); catalogChanged(); audit('新增制品', product.name); return { product };
  });
  r.add('POST', '/api/admin/products/drafts', async ({ req }) => {
    const products = catalog.drafts((await readJson(req, req.admin ? 512 * 1024 : undefined)).items); catalogChanged(); return { products };
  });
  r.add('PUT', '/api/admin/products/order', async ({ req }) => {
    catalog.reorder((await readJson(req, req.admin ? 512 * 1024 : undefined)).ids); catalogChanged(); return { ok: true };
  });
  r.add('PUT', '/api/admin/products/:id', async ({ req, params }) => {
    const b = await readJson(req, req.admin ? 512 * 1024 : undefined);
    const id = Number(params.id);
    const old = catalog.get(id);
    const product = catalog.save(id, b); catalogChanged();
    const moved = product.skus.flatMap((k) => { const o = old.skus.find((x) => x.id === k.id); return o && o.price !== k.price ? [`${k.specName} ${o.price / 100}→${k.price / 100}`] : []; });
    audit(moved.length ? '改价' : '编辑制品', [product.name, ...moved].join(' '));
    return { product };
  });
  r.add('PATCH', '/api/admin/products/:id/status', async ({ req, params }) => {
    const { status } = await readJson(req, req.admin ? 512 * 1024 : undefined);
    if (!['on', 'off'].includes(status)) throw bad('状态只能是 on 或 off');
    const p = catalog.get(Number(params.id));
    catalog.setStatus(p.id, status); catalogChanged(); audit(status === 'on' ? '上架' : '下架', p.name); return { ok: true };
  });
  r.add('DELETE', '/api/admin/products/:id', ({ params }) => {
    const p = catalog.get(Number(params.id));
    catalog.setStatus(p.id, 'deleted'); catalogChanged(); audit('删除制品', p.name); return { ok: true };
  });

  const orderFilter = (query) => ({
    q: (query.get('q') || '').slice(0, 40), status: query.get('status') || '', sort: query.get('sort') || 'new',
    from: Number(query.get('from')) || 0, to: Number(query.get('to')) || 0, product: Number(query.get('product')) || 0, page: Number(query.get('page')) || 1,
  });
  r.add('GET', '/api/admin/orders', ({ query }) => reader.call('search', orderFilter(query)));
  r.add('GET', '/api/admin/orders.csv', async ({ req, res, query }) => {
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="orders.csv"' });
    const f = orderFilter(query);
    for (let last = 0; ;) {
      const part = await reader.call('csv', { f, last });
      if (res.destroyed) return;
      if (!res.write(part.text)) await new Promise((ok) => { const go = () => { res.off('drain', go); res.off('close', go); ok(); }; res.on('drain', go); res.on('close', go); });
      if (!(last = part.last)) break;
    }
    res.end();
  });
  r.add('POST', '/api/admin/orders/bulk-cancel', async ({ req }) => {
    const done = orders.bulkCancel((await readJson(req, req.admin ? 512 * 1024 : undefined)).ids);
    done.forEach((o) => orderChanged(o));
    audit('批量取消', `${done.length} 笔`);
    return { cancelled: done.length };
  });
  r.add('GET', '/api/admin/stats', async ({ query }) => {
    const now = Date.now(), to = Number(query.get('to')) || now, from = Number(query.get('from')) || to - 7 * 864e5;
    if (!(from < to) || to - from > 1100 * 864e5) throw bad('时间范围不正确');
    const { lowStock } = settings.getRules();
    return {
      ...await reader.call('stats', { from, to }), from, to, lowStock,
      low: db.all("SELECT p.id, p.name, s.spec_name AS spec, s.stock FROM skus s JOIN products p ON p.id=s.product_id WHERE p.status='on' AND s.deleted=0 AND s.stock IS NOT NULL AND s.stock<=? ORDER BY s.stock, p.id LIMIT 20", lowStock),
      audit: db.all('SELECT at, action, detail FROM audit ORDER BY id DESC LIMIT 30'),
    };
  });
  r.add('POST', '/api/admin/orders/:id/pickup', async ({ req, params }) => {
    const { version } = await readJson(req, req.admin ? 512 * 1024 : undefined);
    const order = orders.pickup(Number(params.id), version); orderChanged(order); return { order };
  });
  r.add('POST', '/api/admin/orders/:id/undo-pickup', ({ params }) => {
    const out = orders.undoPickup(Number(params.id)); orderChanged(out.order); return out;
  });
  r.add('POST', '/api/admin/orders/:id/cancel', ({ params }) => {
    const order = orders.cancelByAdmin(Number(params.id)); orderChanged(order); audit('取消订单', order.orderNo); return { order };
  });

  r.add('GET', '/api/admin/settings', () => ({ site: settings.getSite(), promo: settings.getPromo(), rules: settings.getRules() }));
  r.add('PUT', '/api/admin/rules', async ({ req }) => { const rules = settings.saveRules(await readJson(req, req.admin ? 512 * 1024 : undefined)); siteChanged(); audit('修改规则'); return { rules }; });
  r.add('GET', '/api/admin/system', async () => {
    const size = (f) => stat(f).then((x) => x.size, () => 0);
    const disk = await statfs(dataDir).catch(() => null);
    const last = (await readdir(path.join(ROOT, 'backups')).catch(() => [])).filter((d) => /^\d{4}-/.test(d)).sort().at(-1) || '';
    return {
      uptime: Math.round(process.uptime()), node: process.version, memory: process.memoryUsage().rss, lagMs: Math.round(lag.percentile(99) / 1e4) / 100,
      dbSize: (await size(path.join(dataDir, 'shop.db'))) + (await size(path.join(dataDir, 'shop.db-wal'))),
      diskFree: disk ? disk.bavail * disk.bsize : null, orders: db.get('SELECT COUNT(*) n FROM orders').n, online: pub.clients.size, healthy: health.ok, backup: last,
    };
  });
  r.add('PUT', '/api/admin/site', async ({ req }) => { const site = settings.saveSite(await readJson(req, req.admin ? 512 * 1024 : undefined)); siteChanged(); audit('发布主页'); return { site }; });
  r.add('PUT', '/api/admin/accepting', async ({ req }) => { const { on } = await readJson(req); settings.setAccepting(on); siteChanged(); audit(on ? '开始接单' : '暂停接单'); return { ok: true }; });
  r.add('PUT', '/api/admin/promo', async ({ req }) => { const promo = settings.savePromo(await readJson(req, req.admin ? 512 * 1024 : undefined)); siteChanged(); audit('修改推广'); return { promo }; });
  r.add('POST', '/api/admin/upload', async ({ req, query }) => {
    const buf = await readBody(req, 8 * 1024 * 1024);
    const ext = sniffImage(buf);
    if (!ext) throw bad('只支持 JPG、PNG、WebP、GIF 图片');
    const name = createHash('sha256').update(buf).digest('hex').slice(0, 32) + '.' + ext;
    // 先写临时文件再改名：写到一半断电或磁盘满，不会留下半张图
    const tmp = path.join(uploads, `.${randomBytes(6).toString('hex')}.tmp`);
    try { await writeFile(tmp, buf); await rename(tmp, path.join(uploads, name)); } catch (e) { await rm(tmp, { force: true }); throw e; }
    db.run('INSERT INTO media(name,original,size,created_at) VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET created_at=excluded.created_at',
      name, (query.get('name') || '').slice(0, 200), buf.length, Date.now());
    return { url: '/uploads/' + name };
  });
  /** 缩略图由后台页面在浏览器里生成后一起上传，服务器不装图像库 */
  r.add('POST', '/api/admin/upload/:name/thumb', async ({ req, params }) => {
    if (!db.get('SELECT 1 FROM media WHERE name=?', params.name)) throw new HttpError(404, 'NOT_FOUND', '原图不存在');
    const buf = await readBody(req, 1024 * 1024);
    if (!sniffImage(buf)) throw bad('缩略图格式不正确');
    const tmp = path.join(uploads, `.${randomBytes(6).toString('hex')}.tmp`);
    try { await writeFile(tmp, buf); await rename(tmp, path.join(uploads, params.name + '.thumb')); } catch (e) { await rm(tmp, { force: true }); throw e; }
    return { ok: true };
  });
  r.add('GET', '/api/admin/media', ({ query }) => {
    const before = Number(query.get('before')) || Number.MAX_SAFE_INTEGER;
    const rows = db.all('SELECT name, original, size, created_at AS createdAt FROM media WHERE created_at<? ORDER BY created_at DESC, name LIMIT 121', before);
    return { media: rows.slice(0, 120).map((m) => ({ ...m, url: '/uploads/' + m.name })), hasMore: rows.length > 120 };
  });
  r.add('DELETE', '/api/admin/media/:name', async ({ params }) => {
    const { name } = params;
    if (!db.get('SELECT 1 FROM media WHERE name=?', name)) throw new HttpError(404, 'NOT_FOUND', '图片不存在');
    const url = '/uploads/' + name;
    const used = JSON.stringify([settings.getSite(), settings.getPromo()]).includes(url)
      || db.get("SELECT 1 FROM products WHERE status<>'deleted' AND instr(images, ?)", url);
    if (used) throw new HttpError(409, 'IN_USE', '图片正在使用，先从商品或主页里移除');
    db.run('DELETE FROM media WHERE name=?', name);
    await Promise.all([name, name + '.thumb'].map((f) => rm(path.join(uploads, f), { force: true })));
    return { ok: true };
  });

  /* ---------- 页面 ---------- */
  /** HTML 里直接带上站点配置：分享卡片标题正确，首屏也少一次请求 */
  async function page(req, res, file) {
    const data = settings.getPublic();
    const boot = JSON.stringify(data).replace(/</g, '\\u003c');
    const vars = { title: esc(data.site.circleName), desc: esc(data.site.tagline), boot };
    const html = (await readFile(file, 'utf8')).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
    send(req, res, 200, 'text/html; charset=utf-8', html, { 'Cache-Control': 'no-cache' });
  }

  /** IPv6 按 /64 归并，否则一台机器能换出无数个地址 */
  function clientIp(req) {
    const raw = (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress || '';
    const ip = raw.replace(/^::ffff:/, '');
    if (!isIPv6(ip)) return ip;
    const [head, tail = ''] = ip.split('::'), h = head.split(':').filter(Boolean), t = tail.split(':').filter(Boolean);
    return [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t].slice(0, 4).join(':');
  }

  async function handle(req, res) {
    let url, p;
    try { url = new URL(req.url, 'http://x'); } catch { throw bad('网址不正确'); }
    try { p = decodeURIComponent(url.pathname); } catch { throw bad('网址不正确'); }
    if (p.includes('\0')) throw bad('网址不正确');
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    const ip = clientIp(req);

    if (p.startsWith('/api/')) {
      limiter.take('api:' + ip, 6000, MIN); // 会场几百人共用一个出口 IP，只拦明显异常的
      if (!isRead && req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'CROSS_SITE', '拒绝跨站请求');
      if (p.startsWith('/api/admin/') && p !== '/api/admin/login') { auth.require(req); req.admin = true; } // 登录后的请求体放宽到 512KB，访客只给 16KB
      const m = r.match(req.method, p);
      if (!m) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
      if (m.notAllowed) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不支持');
      const out = await m.handler({ req, res, params: m.params, query: url.searchParams, ip });
      if (out !== undefined && !res.headersSent) sendJson(req, res, 200, out);
      return;
    }
    if (!isRead) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不支持');
    if (p === '/') return page(req, res, path.join(PUBLIC, 'home.html'));
    if (p === '/shop') return page(req, res, path.join(PUBLIC, 'shop.html'));
    if (p === '/healthz') return sendJson(req, res, health.ok ? 200 : 503, { ok: health.ok });
    if (p === '/admin') {
      return void (await serveFile(req, res, PRIVATE, auth.check(req) ? 'admin.html' : 'login.html', 'no-store'));
    }
    if (p.startsWith('/admin/')) {
      const f = p.slice(7);
      if (f !== 'login.js' && !auth.check(req)) return void res.writeHead(302, { Location: '/admin' }).end();
      if (await serveFile(req, res, PRIVATE, f, 'no-store')) return;
    } else if (p.startsWith('/uploads/s/')) {
      // 小图：有缩略图给缩略图，没有就给原图
      const name = p.slice(11);
      if (!/^[a-f0-9]{32}\.\w+$/.test(name)) throw new HttpError(404, 'NOT_FOUND', '图片不存在');
      const buf = await readFile(path.join(uploads, name + '.thumb')).catch(() => null);
      if (buf) return send(req, res, 200, 'image/' + sniffImage(buf).replace('jpg', 'jpeg'), buf, { 'Cache-Control': 'public, max-age=31536000, immutable' });
      if (await serveFile(req, res, uploads, name, 'no-cache')) return;
    } else if (p.startsWith('/uploads/')) {
      if (await serveFile(req, res, uploads, p.slice(9), 'public, max-age=31536000, immutable')) return;
    } else if (!p.endsWith('.html')) {
      const cc = /^\/fonts\/(s\/|chakra)/.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache'; // 会重新生成的字体文件不能长缓存
      if (await serveFile(req, res, PUBLIC, p.slice(1), cc)) return;
    }
    if ((req.headers.accept || '').includes('text/html')) return void res.writeHead(302, { Location: '/' }).end();
    send(req, res, 404, 'text/plain; charset=utf-8', '页面不存在');
  }

  /* ---------- 自检与维护 ---------- */
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  const health = { ok: true };
  /** 真的写一次库：磁盘满、文件只读、数据库损坏都会在这里暴露，/healthz 随之变 503 */
  const beat = () => {
    try { db.run("INSERT INTO meta(k,v) VALUES('beat',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(Date.now())); health.ok = true; } catch (e) {
      if (health.ok) console.error('自检失败', e);
      health.ok = false;
    }
  };
  beat();
  async function maintain() {
    try {
      const { expireHours, keepDays } = settings.getRules();
      if (expireHours) for (let done; (done = orders.expire(Date.now() - expireHours * 36e5)).length;) { done.forEach((o) => orderChanged(o)); await new Promise(setImmediate); }
      const before = Date.now() - keepDays * 864e5;
      while (orders.purge(before)) await new Promise(setImmediate); // 小批量删，中间让出，不阻塞下单
      db.run('DELETE FROM audit WHERE at<?', before);
      db.run('DELETE FROM sessions WHERE expires_at<?', Date.now());
      db.optimize();
    } catch (e) { if (!closed) console.error('维护任务失败', e); }
  }
  let closed = false;
  const timers = [setInterval(beat, 30000), setInterval(() => { if (!closed) maintain(); }, 10 * MIN)];
  timers.forEach((t) => t.unref());

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN'); // 后台要内嵌主页做预览
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'");
    try {
      await handle(req, res);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e);
      if (res.headersSent) return res.destroy();
      const known = e instanceof HttpError;
      if (e.status === 413) res.setHeader('Connection', 'close');
      sendJson(req, res, known ? e.status : 500, {
        error: { code: known ? e.code : 'INTERNAL', message: known ? e.message : '服务器出了点问题，请稍后再试', ...(known ? e.extra : {}) },
      });
    }
  });
  server.requestTimeout = 60000;   // 慢速发包攻击：一分钟发不完就断
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 65000; // 略长于 Nginx 的 60 秒，避免复用到刚关闭的连接
  server.maxConnections = 8000;

  return {
    server, db, maintain,
    close: () => new Promise((ok) => {
      closed = true; timers.forEach(clearInterval); clearTimeout(stockTimer); clearTimeout(keyTimer); lag.disable();
      pub.close(); adm.close(); limiter.close();
      server.close(async () => { await reader.close(); db.close(); ok(); });
      server.closeAllConnections();
    }),
  };
}
