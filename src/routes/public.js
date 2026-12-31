/* 访客接口：站点配置、商品、下单、找回、关注、反馈 */
import { PRI } from '../mail/mailer.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError, readJson } from '../lib/http.js';
import { send, sendJson } from '../lib/send.js';
import { email as checkEmail } from '../lib/validate.js';
import { ORDER_NO } from '../domain/orders.js';
import { findMail, orderMail } from '../mail/templates.js';

const MIN = 60000, HOUR = 60 * MIN;
const sha = (s) => createHash('sha256').update(String(s ?? '')).digest();

export function publicRoutes({ r, faults, orders, settings, users, feedback, limiter, mailer, deals, pub, live, ipTag, adm, guard, notify }) {
  r.add('GET', '/api/site', ({ req, res }) => sendJson(req, res, 200, settings.getPublic(), { 'Cache-Control': 'no-cache' }));
  r.add('GET', '/api/catalog', ({ req, res }) => send(req, res, 200, 'application/json; charset=utf-8', live.catalogJson(), { 'Cache-Control': 'no-cache' }));
  r.add('GET', '/api/sync', async ({ req, res, query }) => query.has('v') ? sendJson(req, res, 200, { build: live.build }, { 'Cache-Control': 'no-cache' }) : send(req, res, 200, 'application/json; charset=utf-8', await live.sync(query.get('lang') || 'zh-CN', query.get('c'), query.get('s')), { 'Cache-Control': 'no-cache' }));
  r.add('GET', '/api/products/:id', ({ params }) => ({ product: live.publicProduct(Number(params.id)) }));
  r.add('GET', '/api/posts/:id', async ({ req, res, params, query }) => sendJson(req, res, 200, await live.post(params.id, query.get('lang') || 'zh-CN'), { 'Cache-Control': 'no-cache' }));
  r.add('GET', '/api/pages/:id', async ({ req, res, params, query }) => sendJson(req, res, 200, await live.page(params.id, query.get('lang') || 'zh-CN'), { 'Cache-Control': 'no-cache' }));
  r.add('GET', '/api/tr/:lang', async ({ req, res, params }) => send(req, res, 200, 'application/json; charset=utf-8', await live.trJson(params.lang), { 'Cache-Control': 'no-cache' }));
  r.add('GET', '/api/stream', ({ req, res, ip }) => pub.connect(req, res, ip, 600));

  /** 凡是猜中了就能看到别人订单的接口都要走这里：只统计错的次数。
      one 是“同一来源 + 同一目标”，另有同一来源、全站两道总闸；会场几百人共用一个出口 IP，所以总闸放得宽 */
  const guarded = (ip, target, fn) => {
    const keys = [[`miss:${ip}:${(typeof target === 'string' ? target : '').trim().toUpperCase().slice(0, 100)}`, 10, 10 * MIN], ['miss:' + ip, guard.room(ip, 300, 2), 10 * MIN], ['miss-all', 20000, 10 * MIN]];
    for (const [k, n, ms] of keys) limiter.check(k, n, ms);
    try { return fn(); } catch (e) {
      if (e.code === 'ORDER_NOT_FOUND') for (const [k, , ms] of keys) limiter.hit(k, ms);
      throw e;
    }
  };

  /* ---------- 下单 ---------- */
  const visitorOf = (req) => { const v = String(req.headers['x-visitor-id'] || ''); return /^[\w-]{8,64}$/.test(v) ? v : ''; };
  /** 防止一个个试出优惠码：只统计不存在的。试太多就先不认码，价格照常算 */
  const CODES = (ip) => [['code-miss:' + ip, guard.room(ip, 300, 2)], ['code-miss-all', 20000]];
  const tooMany = (ip) => { try { for (const [k, n] of CODES(ip)) limiter.check(k, n, 10 * MIN); return false; } catch { return true; } };
  const missed = (ip, why) => { if (why === 'none') for (const [k] of CODES(ip)) limiter.hit(k, 10 * MIN); };
  r.add('POST', '/api/quote', async ({ req, ip }) => {
    const b = await readJson(req), { maxQty } = settings.getRules(), busy = !!b.code && tooMany(ip), code = b.code; if (busy) delete b.code;
    const run = () => orders.quote(b, maxQty, visitorOf(req)), q = b.orderNo ? guarded(ip, b.orderNo, run) : run(); missed(ip, q.coupon?.why);
    return busy && !q.coupon ? { ...q, coupon: { code: String(code).slice(0, 40), state: 'bad', why: 'busy' } } : q;
  });
  /** 输入或扫到一个码：能不能用、便宜多少。还没选展会也能先看 */
  r.add('POST', '/api/coupon', async ({ req, ip }) => {
    const b = await readJson(req), c = tooMany(ip) ? { code: '', deal: null, why: 'busy' } : deals.check(typeof b.code === 'string' ? b.code : '', { eventId: Number.isSafeInteger(b.eventId) ? b.eventId : 0, visitor: visitorOf(req) });
    missed(ip, c.why); return c.deal ? { code: c.code, deal: deals.shown(c.deal) } : { code: c.code, why: c.why || 'none' };
  });
  /** 每个收件人每小时最多 10 封：防止有人拿别人的邮箱反复下单来轰炸 */
  const mailOrder = live.mailOrder = (o, changed, byStall = false) => {
    const { email: to, lang } = orders.contactOf(o.id);
    if (!to) return; // 没留邮箱
    if (!mailer.ready() || !limiter.quiet('mail-to:' + to, 10, HOUR)) return;
    const m = orderMail(o, mailer.who(), changed, lang, live.translator(lang));
    // 摊主取消、拿掉商品的通知不受“下单改单发确认信”开关影响：不说一声，顾客会白跑一趟
    if (byStall) mailer.queue(to, m, { pri: PRI.notice }); else mailer.queueOrder(to, m);
  };
  const ROOMY = 256 * 1024; // 有一版页面会把一大堆商品误当成摊位码钥匙带上来，离线缓存里还留着它的设备也要能下单
  r.add('POST', '/api/orders', async ({ req, res, ip }) => {
    const body = await readJson(req, ROOMY);
    const again = orders.replay(body);
    if (again) return again;
    if (settings.resumeDue()) live.siteChanged();
    if (!settings.getSite().acceptingOrders) throw new HttpError(403, 'NOT_ACCEPTING', '暂停接单了，请稍后再试');
    const rules = settings.getRules();
    if (rules.boothOn && !timingSafeEqual(sha(body.boothKey), sha(rules.boothKey))) {
      limiter.take('booth:' + ip, guard.room(ip, 60, 2), 10 * MIN);
      throw new HttpError(403, 'BOOTH_ONLY', '请扫摊位上的二维码再下单');
    }
    // 会场 Wi-Fi、手机基站很多人共用一个出口 IP：开着网页的人越多，单 IP 上限越宽；全站再加一道总闸
    limiter.check('order:' + ip, guard.room(ip, 60, 3), MIN); limiter.check('order-h:' + ip, guard.room(ip, 600, 10), HOUR); limiter.check('order-all', 3000, MIN);
    const out = orders.create(body, { visitorId: visitorOf(req), ipTag: ipTag(ip), maxPending: rules.maxPending, maxPerIp: rules.maxPerIp && guard.room(ip, rules.maxPerIp, 10), maxQty: rules.maxQty });
    if (!out.replayed) {
      limiter.hit('order:' + ip, MIN); limiter.hit('order-h:' + ip, HOUR); limiter.hit('order-all', MIN);
      live.orderChanged(out.order, true);
      mailOrder(out.order);
    }
    sendJson(req, res, out.replayed ? 200 : 201, out);
  });
  r.add('POST', '/api/orders/recover', async ({ req, ip }) => { limiter.take('recover:' + ip, guard.room(ip, 300, 5), MIN); return { order: orders.recover((await readJson(req)).idempotencyKey) }; });
  r.add('PUT', '/api/orders/:no', async ({ req, params, ip }) => {
    const b = await readJson(req, ROOMY);
    limiter.take(`edit:${ip}:${params.no}`, 20, MIN);
    const order = guarded(ip, params.no, () => orders.update(params.no, b, settings.getRules().maxQty));
    live.orderChanged(order);
    if (limiter.quiet(`mail-edit:${order.id}`, 5, HOUR)) mailOrder(order, true); // 反复改单不会反复发信
    return { order };
  });
  r.add('POST', '/api/orders/:no/cancel', async ({ req, params, ip }) => {
    const b = await readJson(req);
    const order = guarded(ip, params.no, () => orders.cancelByCustomer(params.no, b.pickupCode));
    live.orderChanged(order);
    return { order };
  });

  /* ---------- 找回：订单号或邮箱，二选一 ---------- */
  r.add('POST', '/api/orders/lookup', async ({ req, ip }) => { const b = await readJson(req); return { order: guarded(ip, b.orderNo, () => orders.lookup(b.orderNo)) }; });
  r.add('POST', '/api/orders/find', async ({ req, ip }) => {
    const b = await readJson(req), str = (v) => (typeof v === 'string' ? v.trim().slice(0, 200) : ''), s = str(b.orderNo), to = str(b.email);
    if (s && to) return { kind: 'order', order: guarded(ip, s, () => orders.byBoth(s, to)) };
    if (!s && !to) throw new HttpError(400, 'BAD_REQUEST', '填订单号或邮箱');
    if (s) {
      const no = s.toUpperCase().replace(/[\s—–－_-]/g, '');
      if (!ORDER_NO.test(no.slice(0, 6) + '-' + no.slice(6))) throw new HttpError(400, /^\d{4}$/.test(no) ? 'IS_PICKUP_CODE' : 'BAD_ORDER_NO', /^\d{4}$/.test(no) ? '这是取件码，要填订单号' : '订单号是 6 位数字加 6 位字母数字，例如 260101-7K3M9Q');
      return { kind: 'order', order: guarded(ip, no, () => orders.lookup(no)) };
    }
    const mail = checkEmail(to);
    if (!mailer.ready()) {
      // 邮件还没开通：只告诉有哪些订单，不给取件码（知道别人邮箱的人太多了）
      limiter.take('find:' + ip, guard.room(ip, 60, 2), 10 * MIN); limiter.take('find-mail:' + mail, 20, HOUR);
      return { kind: 'hints', email: mail, orders: orders.hintsByEmail(mail) };
    }
    limiter.take('code:' + ip, guard.room(ip, 30, 2), HOUR); limiter.take('code-1:' + mail, 1, MIN, '刚发过，一分钟后再试'); limiter.take('code:' + mail, 6, HOUR);
    if (orders.byEmail(mail).length) { mailer.queue(mail, findMail(users.issueCode('find', mail), mailer.who(live.translator(b.lang)), b.lang), { ttl: 30 * MIN, pri: PRI.code }); }
    return { kind: 'code', email: mail }; // 有没有订单都这么回，不透露谁买过
  });
  r.add('POST', '/api/orders/find/code', async ({ req, ip }) => {
    const b = await readJson(req), mail = checkEmail(b.email);
    limiter.take('usecode:' + ip, guard.room(ip, 100, 2), 10 * MIN);
    users.useCode('find', mail, b.code);
    return { orders: orders.byEmail(mail) };
  });
  r.add('POST', '/api/orders/find/pickup', async ({ req, ip }) => {
    const b = await readJson(req), mail = checkEmail(b.email);
    limiter.check('open-mail:' + mail, 20, HOUR);
    try { return { order: guarded(ip, mail, () => orders.byEmailAndCode(mail, b.pickupCode)) }; } catch (e) { if (e.code === 'ORDER_NOT_FOUND') limiter.hit('open-mail:' + mail, HOUR); throw e; }
  });

  /* ---------- 关注与反馈 ---------- */
  r.add('POST', '/api/follow/qq', async ({ req, ip }) => {
    const { answer } = await readJson(req);
    limiter.check('qq:' + ip, guard.room(ip, 60, 3), 10 * MIN);
    const out = settings.openQq(answer);
    if (!out) { limiter.hit('qq:' + ip, 10 * MIN); throw new HttpError(403, 'WRONG_ANSWER', '不对哦，再想想'); }
    return out;
  });
  /** 顾客页面上的脚本报错。只收一行文字，数量有上限 */
  r.add('POST', '/api/oops', async ({ req, ip }) => {
    const { text, page } = await readJson(req, 4096);
    if (typeof text === 'string' && text && limiter.quiet('oops:' + ip, 20, HOUR) && limiter.quiet('oops-all', 300, HOUR)) faults.add('顾客页面报错', `${String(page || '').replace(/[^\w/#-]/g, '').slice(0, 40)} ${text.slice(0, 300)}`);
    return { ok: true };
  });
  r.add('POST', '/api/feedback', async ({ req, ip }) => {
    const b = await readJson(req);
    limiter.check('fb:' + ip, guard.room(ip, 10, 0.2), 10 * MIN); limiter.check('fb-all', 500, HOUR);
    const f = feedback.add(b, req.headers['user-agent']);
    limiter.hit('fb:' + ip, 10 * MIN); limiter.hit('fb-all', HOUR);
    adm.emit('feedback');
    notify.feedback(f);
    return { ok: true };
  });
}
