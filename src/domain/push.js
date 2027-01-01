/* 新订单提醒推到手机，息屏、关掉网页也收得到。每台设备自己开，跟着登录走：退出、被下线、停用就收不到 */
import { createHash } from 'node:crypto';
import { bad } from '../lib/http.js';
import { goodKeys, newKeys, pushUrl, seal, signer } from '../lib/webpush.js';

const DAY = 864e5, GAP = 15000, LANES = 20;
/** 登录七天就过期，提醒多留一阵，不然预售期间会不声不响地断掉 */
export const PUSH_DAYS = 60;
export function createPush({ db, settings, faults, fetcher = (...a) => fetch(...a), gap = GAP, retry = 5000 }) {
  let keys = null, stamp = null, from = 'https://example.com'; const waiting = new Map(), timers = new Set(); let closed = false;
  function ready() {
    if (keys) return keys;
    db.run('INSERT OR IGNORE INTO meta(k,v) VALUES(?,?)', 'push', JSON.stringify(newKeys())); keys = JSON.parse(db.get("SELECT v FROM meta WHERE k='push'").v); stamp = signer(keys); return keys;
  }
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!closed) fn(); }, ms); t.unref(); timers.add(t); };
  const id = (endpoint) => createHash('sha256').update(endpoint).digest('hex');
  const has = (session) => !!db.get('SELECT 1 FROM pushes WHERE session=?', session);
  function save(user, b, host) {
    const url = pushUrl(b?.endpoint), k = { p256dh: String(b?.keys?.p256dh ?? ''), auth: String(b?.keys?.auth ?? '') };
    if (!url || !goodKeys(k)) throw bad('这个浏览器的推送用不了，换系统自带的浏览器试试');
    ready(); if (/^[\w.-]+$/.test(host || '')) db.run("INSERT INTO meta(k,v) VALUES('host',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", host);
    db.tx(() => { db.run('DELETE FROM pushes WHERE id=? OR session=?', id(url.href), user.session); db.run('INSERT INTO pushes(id,session,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?,?)', id(url.href), user.session, url.href, k.p256dh, k.auth, Date.now()); });
  }
  const drop = (session) => db.run('DELETE FROM pushes WHERE session=?', session);
  const LIVE = 'FROM pushes p JOIN sessions s ON s.token_hash=p.session JOIN users u ON u.id=s.user_id WHERE u.disabled=0 AND (u.expires_at=0 OR u.expires_at>?) AND s.created_at>?';
  /** 管理员收全部，取货员和负责人只收自己那几场 */
  const whoFor = (event) => { const now = Date.now(); return db.all(`SELECT p.* ${LIVE} AND (u.role<>'staff' OR EXISTS(SELECT 1 FROM user_events e WHERE e.user_id=u.id AND e.event_id=?))`, now, now - PUSH_DAYS * DAY, event); };
  async function one(p, body, again = true) {
    const url = pushUrl(p.endpoint); if (!url || closed) return false;
    let status = 0;
    try {
      let sub = from; try { const site = settings.getMail().siteUrl, host = db.get("SELECT v FROM meta WHERE k='host'")?.v; sub = from = /^https:/.test(site) ? new URL(site).origin : `https://${host || 'example.com'}`; } catch { /* 数据库出了故障，正要推的就是这个：用上次记着的 */ } // 推送服务要求写明是哪个网站发的
      const r = await fetcher(url.href, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: stamp(url.origin, sub), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' }, body: seal(JSON.stringify(body), p) });
      status = r.status; r.body?.cancel?.().catch?.(() => {});
    } catch { /* 连不上：下面再试一次 */ }
    if (closed || (status >= 200 && status < 300)) return status > 0;
    if (status === 404 || status === 410) { db.run('DELETE FROM pushes WHERE id=?', p.id); return false; } // 手机那边关掉了，或者卸了
    if (again && (!status || status === 429 || status >= 500)) { later(() => one(p, body, false).catch(() => {}), retry); return false; }
    faults.add('手机提醒没推出去', `${url.hostname} ${status || '连不上'}`); return false;
  }
  async function send(list, body) { ready(); const l = [...list]; await Promise.all(Array.from({ length: Math.min(LANES, l.length) }, async () => { for (let p; (p = l.shift());) await one(p, body).catch(() => {}); })); }
  function flush(event) {
    const w = waiting.get(event); if (!w) return;
    if (!w.n) return void waiting.delete(event); // 这一阵没有新的了
    const { n, sum, qty, name } = w; Object.assign(w, { n: 0, sum: 0, qty: 0 }); later(() => flush(event), gap);
    try { const l = whoFor(event); if (l.length) send(l, { title: n > 1 ? `${n} 笔新订单` : '新订单', body: `${name ? name + '　' : ''}${qty} 件　¥${(sum / 100).toFixed(2).replace(/\.00$/, '')}`, tag: 'order-' + event }).catch(() => {}); } catch { /* 数据库正好在重启：少一条提醒，不能影响下单 */ }
  }
  /* ---------- 出故障：只推给超级管理员。同一件事没好之前，一天最多推一次 ---------- */
  const told = new Map(); let bosses = []; // 数据库写不进、读不出时也要推得出去，所以平时先记下推给谁
  const BOSS = (now) => db.all(`SELECT p.* ${LIVE} AND u.role='super'`, now, now - PUSH_DAYS * DAY);
  const saidAt = (key) => { if (told.has(key)) return told.get(key); try { return Number(db.get('SELECT v FROM meta WHERE k=?', 'alert:' + key)?.v) || 0; } catch { return 0; } };
  return {
    /** 每半分钟顺手更新一次名单 */
    bosses() { bosses = BOSS(Date.now()); if (bosses.length) ready(); },
    alert(key, title, body = '') {
      const now = Date.now(); if (closed || now - saidAt(key) < DAY) return false; told.set(key, now);
      try { db.run('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', 'alert:' + key, String(now)); } catch { /* 写不进也要推 */ }
      let l = bosses; try { l = BOSS(now); } catch { /* 读不出就用记着的名单 */ } if (l.length) send(l, { title, body: String(body).slice(0, 120), tag: 'alert-' + key }).catch(() => {}); return true;
    },
    /** 每天的汇总：只给超级管理员，一天最多一条由调用的人管 */
    tell(title, body, tag) { if (closed) return 0; const l = BOSS(Date.now()); if (l.length) send(l, { title, body: String(body).slice(0, 180), tag }).catch(() => {}); return l.length; },
    /** 好了：下次再坏，马上推 */
    calm(key) { if (!saidAt(key)) return; told.set(key, 0); try { db.run('DELETE FROM meta WHERE k=?', 'alert:' + key); } catch { /* 下次再清 */ } },
    key: () => ready().pub, has, save, drop,
    /** 第一笔马上推；接着 15 秒里的合成一条，抢购时手机不会响个不停。不带取件码、邮箱：锁屏上谁都看得见 */
    order(o) {
      const e = o.event?.id || 0, first = !waiting.has(e), w = waiting.get(e) || { n: 0, sum: 0, qty: 0 }; w.name = o.event?.name || ''; w.n++; w.sum += o.totalAmount; w.qty += o.items.reduce((a, i) => a + i.qty, 0); waiting.set(e, w);
      if (first) setImmediate(() => { if (!closed) flush(e); });
    },
    /** 只发给这台设备。等几秒再发，来得及把屏幕锁上 */
    test(session, ms) { const l = db.all('SELECT * FROM pushes WHERE session=?', session); if (!l.length) throw bad('这台设备还没打开提醒'); later(() => send(l, { title: '提醒是好的', body: '有新订单就会这样弹出来', tag: 'test' }).catch(() => {}), ms); },
    close() { closed = true; for (const t of timers) clearTimeout(t); },
  };
}
