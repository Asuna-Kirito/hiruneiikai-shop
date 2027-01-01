/* 组装：建库 → 各业务模块 → 路由 → HTTP 服务。业务规则在 domain/，接口在 routes/ */
import http from 'node:http';
import path from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { mkdirSync, statfsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { openDb } from './db/index.js';
import { createReader } from './db/reader.js';
import { bad, cookies, HttpError, Router } from './lib/http.js';
import { sendJson } from './lib/send.js';
import { Hub } from './lib/hub.js';
import { Limiter } from './lib/limiter.js';
import { createBadIps } from './domain/badips.js';
import { createGuard, ipKey } from './domain/guard.js';
import { createEvents } from './domain/events.js';
import { createCatalog } from './domain/catalog.js';
import { createShelf } from './domain/shelf.js';
import { createDeals } from './domain/deals.js';
import { createBooks } from './domain/books.js';
import { createOrders } from './domain/orders.js';
import { createSettings } from './domain/settings.js';
import { createUsers, RANK } from './domain/users.js';
import { createPosts } from './domain/posts.js';
import { createFeedback } from './domain/feedback.js';
import { placeArt } from './domain/art.js';
import { createFaults } from './domain/faults.js';
import { createVitals } from './domain/vitals.js';
import { createFolders } from './domain/folders.js';
import { createMedia } from './domain/media.js';
import { createNotify } from './domain/notify.js';
import { createPush } from './domain/push.js';
import { seed } from './domain/seed.js';
import { createMailer } from './mail/mailer.js';
import { createLive } from './live.js';
import { createAbout } from './domain/about.js';
import { BROKEN, createHealth, UNDONE } from './domain/health.js';
import { publicRoutes } from './routes/public.js';
import { accountRoutes, OPEN_ADMIN } from './routes/account.js';
import { adminOrderRoutes } from './routes/admin-orders.js';
import { adminGoodsRoutes } from './routes/admin-goods.js';
import { adminBookRoutes } from './routes/admin-books.js';
import { adminPostRoutes } from './routes/admin-posts.js';
import { diagRoutes } from './routes/admin-diag.js';
import { createTally } from './domain/diag.js';
import { adminSiteRoutes } from './routes/admin-site.js';
import { adminBackupRoutes } from './routes/admin-backup.js';
import { adminUpdateRoutes } from './routes/admin-update.js';
import { manageFieldRoutes } from './routes/manage-field.js';
import { manageStockRoutes } from './routes/manage-stock.js';
import { manageMoneyRoutes } from './routes/manage-money.js';
import { manageSystemRoutes } from './routes/manage-system.js';
import { createErp } from './erp/index.js';
import { createVault } from './lib/vault.js';
import { createFar } from './backup/far.js';
import { olds } from './backup/swap.js';
import { work } from './backup/job.js';
import { CDN_PATH, createPages } from './routes/pages.js';

/** 剩余空间低于这么多就算快满了 */
const LOW = 1e9;
const freeSpace = (dir) => { const d = statfsSync(dir); return d.bavail * d.bsize; };

const root = fileURLToPath(new URL('..', import.meta.url));
const MIN = 60000;
/** 还没改掉初始密码时，只放行这几个 */
const CHANGE_OK = new Set(['/api/admin/me', '/api/admin/me/password', '/api/admin/me/email', '/api/admin/me/email/code', '/api/admin/logout']);
/** 操作记录、异常保存多久 */
const LOG_DAYS = 90;
/** 接口自己没写记录的，按这里的名字补一条。看都不用看的（缩略图、验证码、自己的会话）不记 */
const NAMES = { 'POST /logout': '退出登录', 'PUT /me': '改自己的资料', 'POST /me/kick': '让其他设备退出', 'PUT /templates': '修改商品模板', 'PUT /products/order': '调整商品顺序', 'POST /orders/archive': '归档或放回订单', 'POST /orders/:id/pickup': '收款取货', 'POST /orders/:id/undo-pickup': '撤回取货', 'POST /tr/auto': '自动翻译', 'POST /mail/test': '发测试邮件', 'POST /upload': '上传图片', 'DELETE /media/:name': '删除图片', 'PATCH /feedback/:id': '处理反馈', 'DELETE /feedback/:id': '删除反馈', 'PATCH /posts/:id': '置顶公告', 'POST /folders': '新建图片文件夹', 'PATCH /folders/:id': '改图片文件夹', 'DELETE /folders/:id': '删除图片文件夹', 'POST /media/move': '移动图片' };

export function createApp(opts) {
  const { dataDir, imgHost = '', adminPassword } = opts;
  if (imgHost && !/^https?:\/\/[\w.-]+(:\d+)?$/.test(imgHost)) throw new Error('IMG_HOST 要写成 https://img.example.com，后面不带斜杠');
  if (!adminPassword) throw new Error('缺少 ADMIN_PASSWORD');
  mkdirSync(dataDir, { recursive: true });
  const dbFile = path.join(dataDir, 'shop.db'), db = openDb(dbFile, opts.dbUrl); // 给了 dbUrl 就用 MariaDB，没给用这个 SQLite 文件
  try { return assemble(opts, db, dbFile); } catch (e) { db.close(); throw e; }
}
function assemble({ dataDir, adminUser = 'admin', adminPassword, trustProxy = false, withSeed = true, orderOptions, mailOptions, imgHost = '', fetcher, forceChange = true, backupDir = path.join(root, 'backups'), autoBackup = false, onSwap = null, pushOptions, dbUrl = '', artFile = '', guard: guardOn = true, updateDir = '/var/lib/shop-update', farRate }, db, dbFile) {
  db.run('INSERT OR IGNORE INTO meta(k,v) VALUES(?,?)', 'salt', randomBytes(16).toString('hex'));
  const salt = db.get("SELECT v FROM meta WHERE k='salt'").v; // 盐只在本机数据库里

  const limiter = new Limiter(), pub = new Hub(), adm = new Hub(100);
  const posts = createPosts(db), vault = createVault(dataDir), settings = createSettings(db, posts, vault), events = createEvents(db), shelf = createShelf(db), deals = createDeals(db), catalog = createCatalog(db, events, shelf, deals);
  const orders = createOrders(db, events, { rules: settings.getRules, deals, ...orderOptions });
  const users = createUsers(db, { envUser: adminUser, envPassword: adminPassword, limiter, salt, forceChange });
  const folders = createFolders(db), media = createMedia(db, path.join(dataDir, 'uploads'), settings, posts, folders), feedback = createFeedback(db), faults = createFaults(db), mailer = createMailer(db, settings, { ...mailOptions, onFault: (m) => faults.add('邮件发不出去', m) });
  const notify = createNotify({ settings, mailer, limiter }), push = createPush({ db, settings, faults, ...pushOptions });
  if (withSeed) seed(db, catalog, events);
  posts.ensure();
  const badIps = createBadIps(dataDir, { fetcher, on: autoBackup }), guard = createGuard(db, { bad: badIps, dataDir, faults, trustProxy, imgHost, on: guardOn, streams: (ip) => pub.ips.get(ip) || 0 });
  placeArt(db, settings, dataDir, artFile);
  const reader = createReader(dbFile, (e) => faults.add('统计出错', e.message), dbUrl); // 后台的重查询都走独立线程
  const books = createBooks(db, { reader, keepDays: () => settings.getRules().keepDays });
  const erp = createErp({ db, dataDir, orders, deals, catalog, posts, reader, faults, push }), far = createFar({ db, settings, dataDir, dbUrl, push, faults, rate: farRate }); media.link(erp.uses);
  // 出故障推给超级管理员。同一件事没好之前一天最多推一次
  const ALERTS = { 自动备份失败: 'backup', 备份失败: 'backup', 异地备份失败: 'r2', 异地备份试恢复没通过: 'r2try', 磁盘快满了: 'disk', 数据库写不进去: 'db', 数据库体检没通过: 'verify', 对账没对上: 'check' };
  faults.on((kind, detail) => { if (Object.hasOwn(ALERTS, kind)) push.alert(ALERTS[kind], kind, detail); });
  const live = createLive({ catalog, shelf, deals, events, settings, posts, pub, adm, push, fetcher });

  const secure = (req) => trustProxy && req.headers['x-forwarded-proto'] === 'https';
  const ipTag = (ip) => createHmac('sha256', salt).update(ip).digest('hex').slice(0, 12); // 加盐哈希，还原不出 IP
  /** 操作记录只记关键的。同一个人半小时内反复做同一件事，合成一条记次数。单笔订单的经过在订单自己的记录里，这里不重复 */
  const audit = (req, action, detail = '') => {
    req.noted = true;
    const now = Date.now(), who = req.user?.username || '', d = String(detail).slice(0, 300), last = db.get('SELECT * FROM audit ORDER BY id DESC LIMIT 1');
    if (last && last.who === who && last.action === action && last.detail === d && now - last.at < 30 * MIN) db.run('UPDATE audit SET at=?, times=times+1 WHERE id=?', now, last.id);
    else db.run('INSERT INTO audit(at,who,action,detail) VALUES(?,?,?,?)', now, who, action, d);
  };
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  let closed = false;
  const health = createHealth({ db, settings, mailer }), vitals = createVitals(db, { lag, online: () => pub.clients.size, faults });
  if (db.get("SELECT v FROM meta WHERE k='alive'")?.v === '1') faults.add('上次没有正常关闭', '断电、被强行结束，或程序崩溃后自动重启');
  db.run("INSERT INTO meta(k,v) VALUES('alive','1') ON CONFLICT(k) DO UPDATE SET v='1'");

  const r = new Router();
  const ctx = { r, db, dataDir, root, limiter, pub, adm, settings, events, catalog, shelf, deals, books, posts, orders, users, media, folders, feedback, notify, push, mailer, reader, live, secure, ipTag, audit, faults, vitals, health, about: createAbout(root, db), imgHost, peeking, backupDir, onSwap, dbUrl, guard, autoBackup, erp, far, costs: books.costs };
  for (const routes of [publicRoutes, accountRoutes, adminOrderRoutes, adminGoodsRoutes, adminBookRoutes, adminPostRoutes, adminSiteRoutes]) routes(ctx);
  const tally = createTally(); diagRoutes({ ...ctx, tally, update: adminUpdateRoutes({ ...ctx, updateDir, fetcher }) });
  const backups = adminBackupRoutes(ctx); for (const routes of [manageFieldRoutes, manageStockRoutes, manageMoneyRoutes, manageSystemRoutes]) routes({ ...ctx, backups });
  for (const n of settings.lostKeys()) faults.add('换了服务器，密钥要重新填', n);
  const servePage = createPages(ctx);

  const clientIp = (req) => ipKey((trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress);
  /** 被封、被限流的：只回一句纯文字，不查数据库、不渲染页面 */
  function refuse(req, res, left) {
    const api = req.url.startsWith('/api/'), n = left < 60 ? [`${left} 秒`, `${left}s`, `${left} 秒`] : [`${Math.ceil(left / 60)} 分钟`, `${Math.ceil(left / 60)} min`, `${Math.ceil(left / 60)} 分`];
    const body = api ? JSON.stringify({ error: { code: 'RATE_LIMITED', message: '操作太频繁，请稍后再试', retryAfter: left } }) : `请求太多了，${n[0]}后再来\nToo many requests, try again in ${n[1]}\nアクセスが多すぎます。${n[2]}後にお試しください\n`;
    res.writeHead(429, { 'Content-Type': (api ? 'application/json' : 'text/plain') + '; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': left, 'Content-Length': Buffer.byteLength(body), ...(!trustProxy && { Connection: 'close' }) }).end(req.method === 'HEAD' ? undefined : body);
  }

  /** 维护时谁还能看到网站：登录着后台，并且点了「预览网站」，或者是后台自己在用（主页预览、写公告） */
  function peeking(req, url) {
    let from = null; try { from = new URL(req.headers.referer || ''); } catch { /* 没带来源 */ }
    const inside = from?.host === req.headers.host && (/^\/admin\b/.test(from.pathname) || from.searchParams.has('preview'));
    return (cookies(req).peek === '1' || url.searchParams.has('preview') || inside) && !!users.check(req);
  }

  async function handle(req, res, ip) {
    let url, p;
    try { url = new URL(req.url, 'http://x'); p = decodeURIComponent(url.pathname); } catch { throw bad('网址不正确'); }
    if (p.includes('\0')) throw bad('网址不正确');
    if (imgHost && req.headers.host === new URL(imgHost).host && !CDN_PATH.test(p)) throw new HttpError(404, 'NOT_FOUND', '这里只有图片'); // 图片域名不提供网页和接口，免得被 CDN 缓存、被绕过限流
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (!p.startsWith('/api/')) {
      if (!isRead) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不支持');
      return servePage(req, res, p, url);
    }
    if (settings.getMaint().on && !p.startsWith('/api/admin/') && p !== '/api/diag' && !peeking(req, url)) throw new HttpError(503, 'MAINTENANCE', '网站维护中，一会儿再来', { retryAfter: 60 });
    limiter.take('api:' + ip, guard.room(ip, 6000, 60), MIN); // 会场、基站几百人共用一个出口 IP，只拦明显异常的
    if (!isRead && req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'CROSS_SITE', '拒绝跨站请求');
    const m = r.match(req.method, p); if (m?.name && !m.name.endsWith('/stream')) { const t0 = performance.now(); res.on('finish', () => tally.hit(m.name, performance.now() - t0, res.statusCode)); }
    if (p.startsWith('/api/admin/') && !OPEN_ADMIN.has(p)) {
      req.user = users.check(req);
      if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', '请先登录');
      guard.staff(ip);
      if (req.user.mustChange && !CHANGE_OK.has(p)) throw new HttpError(403, 'MUST_CHANGE_PASSWORD', '先把初始密码改掉');
      if (m?.handler && RANK[req.user.role] < RANK[m.role]) throw new HttpError(403, 'FORBIDDEN', '你的账号没有这个权限');
    }
    if (!m) throw new HttpError(404, 'NOT_FOUND', '接口不存在');
    if (m.notAllowed) throw new HttpError(405, 'METHOD_NOT_ALLOWED', '请求方法不支持');
    const out = await m.handler({ req, res, params: m.params, query: url.searchParams, ip });
    if (req.user && !isRead && !req.noted && NAMES[m.name]) audit(req, NAMES[m.name]);
    if (out !== undefined && !res.headersSent) sendJson(req, res, 200, out);
  }

  /* ---------- 定时上架 ---------- */
  let dueTimer = null;
  function plan() {
    const now = Date.now(); clearTimeout(dueTimer); if (ends && ends <= now) late = true; // 刚到点、还没来得及通知顾客，别被这次重新计时盖过去
    let t = 0; try { t = catalog.nextDue(); ends = deals.nextEnd(now); /* 用同一个时间：中途跨过那一刻就会漏掉 */ if (ends && (!t || ends < t)) t = ends; if (late) t = Date.now(); } catch { t = Date.now() + 30000; } // 数据库正好在重启：过会儿再看
    if (t) { dueTimer = setTimeout(publish, Math.max(0, Math.min(t - Date.now(), 2 ** 31 - 1))); dueTimer.unref(); }
  }
  function publish() {
    if (closed) return;
    try { for (const n of catalog.publishDue()) { audit({}, '定时上架', n); late = true; } for (const n of catalog.retireDue()) { audit({}, '定时下架', n); late = true; } } catch (e) { console.error('定时上架', e); clearTimeout(dueTimer); dueTimer = setTimeout(publish, 5000); dueTimer.unref(); return; }
    if (ends && ends <= Date.now()) late = true; // 有打折、优惠到点了：顾客页面换回原价
    if (late) { late = false; live.catalogChanged(); } else plan();
  }
  let late = false, ends = 0;
  live.onCatalog = () => { plan(); try { erp.stock.follow(); } catch (e) { faults.add('货品名字没跟上', e.message); } };

  /* ---------- 自检与维护 ---------- */
  /** 真的写一次库：磁盘满、文件只读、数据库损坏都会在这里暴露，/healthz 随之变 503 */
  const beat = () => {
    try { const d = freeSpace(dataDir); health.low = d < LOW; } catch { /* 看不到剩多少，不当成故障 */ }
    try { db.run("INSERT INTO meta(k,v) VALUES('beat',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(Date.now())); health.ok = true; if (settings.resumeDue()) { live.siteChanged(); audit({}, '开始接单', '到点自动恢复'); } faults.flush(); guard.flush(); push.bosses(); push.calm('db'); if (!health.low) push.calm('disk'); plan(); /* 服务器校过时间，定时上架也跟着重新算 */ } catch (e) {
      if (health.ok) { console.error('自检失败', e); faults.add('数据库写不进去', e.message); }
      health.ok = false;
    }
  };
  beat();
  async function maintain() {
    try {
      settings.sealOld(); // 以前存成明文的密码、密钥，换成加密的
      await erp.tick(); if (closed) return;
      await books.close(); // 过了零点，把前一天结成日报。要在清理旧订单之前
      for (let done; (done = orders.expire()).length;) { done.forEach((o) => live.orderChanged(o)); await new Promise(setImmediate); }
      const before = Date.now() - settings.getRules().keepDays * 864e5;
      while (orders.purge(before)) await new Promise(setImmediate); // 小批量删，中间让出，不阻塞下单
      const { mailDays } = settings.getRules();
      if (mailDays) while (orders.forget(Date.now() - mailDays * 864e5)) await new Promise(setImmediate);
      const { archiveDays } = settings.getRules();
      while (orders.autoArchive(archiveDays)) await new Promise(setImmediate);
      while (orders.squeeze(Date.now() - 180 * 864e5)) await new Promise(setImmediate); // 半年前的订单，经过并成一条
      const old = Date.now() - LOG_DAYS * 864e5;
      db.run('DELETE FROM audit WHERE at<?', old); faults.purge(old); guard.purge(Date.now() - 30 * 864e5);
      db.run('DELETE FROM audit WHERE id<=(SELECT id FROM audit ORDER BY id DESC LIMIT 1 OFFSET 100000)');
      feedback.purge(before);
      users.sweep();
      vitals.sample();
      if (autoBackup && !closed) await backups.auto(); if (!closed) await far.tick();
      const seen = Number(db.get("SELECT v FROM meta WHERE k='checked'")?.v || 0);
      if (!closed && Date.now() - seen > (health.check === 'ok' ? 7 * 864e5 : 36e5)) { // 每周一次；上次没通过、没做完的，每小时再查，修好了 /healthz 才能跟着恢复
        const r = await work('verify', { file: dbFile, url: dbUrl }).catch((e) => ({ result: (BROKEN.test(e.message) ? '' : UNDONE) + e.message }));
        if (closed) return;
        db.run("INSERT INTO meta(k,v) VALUES('checked',?),('check',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(Date.now()), r.result);
        health.check = r.result;
        if (r.result.startsWith(UNDONE)) faults.add('数据库体检没做完', r.result);
        else if (r.result !== 'ok') { console.error('数据库体检没通过', r.result); faults.add('数据库体检没通过', '马上导出一份数据，再从最近的备份恢复。' + r.result); }
      }
      for (const d of olds(dataDir)) if (Date.now() - Number(d.slice(7)) > 30 * 864e5) await rm(path.join(dataDir, d), { recursive: true, force: true }); // 导入前的旧数据，留 30 天
      db.sweep?.(); // 换下来超过 30 天的旧库
      if (health.low) faults.add('磁盘快满了', '剩余不到 1 GB');
      if (db.spare && !closed && new Date(Date.now() + 288e5).getUTCHours() === 4 && pub.clients.size < 5) { const x = db.spare(); if (x.bytes > 20e6 && x.part > .3) await work('compact', { file: dbFile }).catch(() => {}); } // 凌晨四点没人时整理，空得多才做
      db.optimize();
    } catch (e) { if (!closed) { console.error('维护任务失败', e); faults.add('定时整理失败', e.message); } }
  }
  publish(); // 关机期间到点的，现在补上
  const timers = [setInterval(beat, 30000), setInterval(() => { if (!closed) maintain(); }, 10 * MIN)];
  const soon = setTimeout(() => { if (!closed) erp.tick(true).then((n) => n && live.erpChanged()).catch((e) => faults.add('补记没做完', e.message)); }, 20000); soon.unref(); // 刚更新上来：更正旧账、补上旧版那阵子卖的，不用等十分钟
  timers.forEach((t) => t.unref());

  const server = http.createServer(async (req, res) => {
    const ip = clientIp(req), left = guard.enter(ip, req);
    if (left) return refuse(req, res, left);
    res.on('close', () => { if (!closed) guard.leave(ip, req, res); });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN'); // 后台要内嵌主页做预览
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', `default-src 'self'${imgHost && ' ' + imgHost}; connect-src 'self'${imgHost && ' ' + imgHost}; img-src 'self' data: blob:${imgHost && ' ' + imgHost}; style-src 'self' 'unsafe-inline'${imgHost && ' ' + imgHost}; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'`);
    try { await handle(req, res, ip); } catch (e) {
      const known = e instanceof HttpError;
      if (!known && !req.destroyed) { console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e); faults.add('程序出错', `${req.method} ${req.url.split('?')[0].replace(/\d{3,}|[\w-]{16,}/g, '…')} ${e?.message || e} ${String(e?.stack || '').split('\n')[1] || ''}`); }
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

  let ending = null; // 关两次也只关一次
  return {
    server, db, erp, maintain, beat, mailer, faults, note: (action, detail) => audit({}, action, detail),
    close: () => ending ||= new Promise((ok) => {
      closed = true; timers.forEach(clearInterval); clearTimeout(soon); clearTimeout(dueTimer); live.close(); push.close(); far.close(); badIps.close(); backups.stop(); lag.disable(); pub.close(); adm.close(); limiter.close();
      server.close(async () => { await mailer.close(); await reader.close(); guard.close(); db.run("UPDATE meta SET v='0' WHERE k='alive'"); db.close(); ok(); });
      server.closeAllConnections();
    }),
  };
}
