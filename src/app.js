/* 组装：建库 → 各业务模块 → 路由 → HTTP 服务。业务规则在 domain/，接口在 routes/ */
import http from 'node:http';
import path from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db/index.js';
import { createReader } from './db/reader.js';
import { bad, HttpError, Router } from './lib/http.js';
import { sendJson } from './lib/send.js';
import { Hub } from './lib/hub.js';
import { Limiter } from './lib/limiter.js';
import { createEvents } from './domain/events.js';
import { createCatalog } from './domain/catalog.js';
import { createOrders } from './domain/orders.js';
import { createSettings } from './domain/settings.js';
import { createUsers, RANK } from './domain/users.js';
import { createFeedback } from './domain/feedback.js';
import { createMedia } from './domain/media.js';
import { seed } from './domain/seed.js';
import { createMailer } from './mail/mailer.js';
import { createLive } from './live.js';
import { publicRoutes } from './routes/public.js';
import { accountRoutes, OPEN_ADMIN } from './routes/account.js';
import { adminOrderRoutes } from './routes/admin-orders.js';
import { adminGoodsRoutes } from './routes/admin-goods.js';
import { adminSiteRoutes } from './routes/admin-site.js';
import { CDN_PATH, createPages } from './routes/pages.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIN = 60000;

export function createApp({ dataDir, adminUser = 'admin', adminPassword, trustProxy = false, withSeed = true, orderOptions, mailOptions, imgHost = '' }) {
  if (imgHost && !/^https?:\/\/[\w.-]+(:\d+)?$/.test(imgHost)) throw new Error('IMG_HOST 要写成 https://img.example.com，后面不带斜杠');
  if (!adminPassword) throw new Error('缺少 ADMIN_PASSWORD');
  mkdirSync(dataDir, { recursive: true });
  const dbFile = path.join(dataDir, 'shop.db'), db = openDb(dbFile);
  db.run('INSERT OR IGNORE INTO meta(k,v) VALUES(?,?)', 'salt', randomBytes(16).toString('hex'));
  const salt = db.get("SELECT v FROM meta WHERE k='salt'").v; // 盐只在本机数据库里

  const limiter = new Limiter(), pub = new Hub(), adm = new Hub(100);
  const settings = createSettings(db), events = createEvents(db), catalog = createCatalog(db, events);
  const orders = createOrders(db, events, { rules: settings.getRules, ...orderOptions });
  const users = createUsers(db, { envUser: adminUser, envPassword: adminPassword, limiter, salt });
  const media = createMedia(db, path.join(dataDir, 'uploads'), settings), feedback = createFeedback(db), mailer = createMailer(db, settings, mailOptions);
  if (withSeed) seed(db, catalog, events);
  const reader = createReader(dbFile); // 后台的重查询都走独立线程
  const live = createLive({ catalog, events, settings, pub, adm });

  const secure = (req) => trustProxy && req.headers['x-forwarded-proto'] === 'https';
  const ipTag = (ip) => createHmac('sha256', salt).update(ip).digest('hex').slice(0, 12); // 加盐哈希，还原不出 IP
  const audit = (req, action, detail = '') => db.run('INSERT INTO audit(at,who,action,detail) VALUES(?,?,?,?)', Date.now(), req.user?.username || '', action, String(detail).slice(0, 300));
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  const health = { ok: true };

  const r = new Router();
  const ctx = { r, db, dataDir, root, limiter, pub, adm, settings, events, catalog, orders, users, media, feedback, mailer, reader, live, secure, ipTag, audit, lag, health, imgHost };
  for (const routes of [publicRoutes, accountRoutes, adminOrderRoutes, adminGoodsRoutes, adminSiteRoutes]) routes(ctx);
  const servePage = createPages(ctx);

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
    try { url = new URL(req.url, 'http://x'); p = decodeURIComponent(url.pathname); } catch { throw bad('网址不正确'); }
    if (p.includes('\0')) throw bad('网址不正确');
    if (imgHost && req.headers.host === new URL(imgHost).host && !CDN_PATH.test(p)) throw new HttpError(404, 'NOT_FOUND', '这里只有图片'); // 图片域名不提供网页和接口，免得被 CDN 缓存、被绕过限流
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (!p.startsWith('/api/')) {
      if (!isRead) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不支持');
      return servePage(req, res, p, url);
    }
    const ip = clientIp(req);
    limiter.take('api:' + ip, 6000, MIN); // 会场几百人共用一个出口 IP，只拦明显异常的
    if (!isRead && req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'CROSS_SITE', '拒绝跨站请求');
    const m = r.match(req.method, p);
    if (p.startsWith('/api/admin/') && !OPEN_ADMIN.has(p)) {
      req.user = users.check(req);
      if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', '请先登录');
      if (m?.handler && RANK[req.user.role] < RANK[m.role]) throw new HttpError(403, 'FORBIDDEN', '你的账号没有这个权限');
    }
    if (!m) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
    if (m.notAllowed) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不支持');
    const out = await m.handler({ req, res, params: m.params, query: url.searchParams, ip });
    if (out !== undefined && !res.headersSent) sendJson(req, res, 200, out);
  }

  /* ---------- 自检与维护 ---------- */
  /** 真的写一次库：磁盘满、文件只读、数据库损坏都会在这里暴露，/healthz 随之变 503 */
  const beat = () => {
    try { db.run("INSERT INTO meta(k,v) VALUES('beat',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(Date.now())); health.ok = true; } catch (e) {
      if (health.ok) console.error('自检失败', e);
      health.ok = false;
    }
  };
  beat();
  let closed = false;
  async function maintain() {
    try {
      for (let done; (done = orders.expire()).length;) { done.forEach((o) => live.orderChanged(o)); await new Promise(setImmediate); }
      const before = Date.now() - settings.getRules().keepDays * 864e5;
      while (orders.purge(before)) await new Promise(setImmediate); // 小批量删，中间让出，不阻塞下单
      const { mailDays } = settings.getRules();
      if (mailDays) while (orders.forget(Date.now() - mailDays * 864e5)) await new Promise(setImmediate);
      db.run('DELETE FROM audit WHERE at<?', before);
      feedback.purge(before);
      users.sweep();
      db.optimize();
    } catch (e) { if (!closed) console.error('维护任务失败', e); }
  }
  const timers = [setInterval(beat, 30000), setInterval(() => { if (!closed) maintain(); }, 10 * MIN)];
  timers.forEach((t) => t.unref());

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN'); // 后台要内嵌主页做预览
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', `default-src 'self'${imgHost && ' ' + imgHost}; connect-src 'self'${imgHost && ' ' + imgHost}; img-src 'self' data: blob:${imgHost && ' ' + imgHost}; style-src 'self' 'unsafe-inline'${imgHost && ' ' + imgHost}; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'`);
    try { await handle(req, res); } catch (e) {
      const known = e instanceof HttpError;
      if (!known) console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e);
      if (res.headersSent) return res.destroy();
      if (e.status === 413) res.setHeader('Connection', 'close');
      if (e.extra?.retryAfter) res.setHeader('Retry-After', e.extra.retryAfter);
      sendJson(req, res, known ? e.status : 500, { error: { code: known ? e.code : 'INTERNAL', message: known ? e.message : '服务器出了点问题，请稍后再试', ...(known ? e.extra : {}) } });
    }
  });
  server.requestTimeout = 60000;   // 慢速发包攻击：一分钟发不完就断
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 65000; // 略长于 Nginx 的 60 秒，避免复用到刚关闭的连接
  server.maxConnections = 8000;

  return {
    server, db, maintain, mailer,
    close: () => new Promise((ok) => {
      closed = true; timers.forEach(clearInterval); live.close(); lag.disable(); pub.close(); adm.close(); limiter.close();
      server.close(async () => { await mailer.close(); await reader.close(); db.close(); ok(); });
      server.closeAllConnections();
    }),
  };
}
