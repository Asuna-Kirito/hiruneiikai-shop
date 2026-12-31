/* 防刷：恶意的 IP 自动临时封掉，到点自己放开。思路和 fail2ban 一样，但看得懂网站自己的情况。
   最怕的是误封：展馆 Wi-Fi、手机基站，几百个顾客共用一个 IP。所以分两种：
   - 浏览太多：只要这个 IP 上有人真开着网页（有实时连接），就只限流几秒，不封；一个人都没有却狂发的，才封
   - 明确的恶意行为才封：猜密码、猜订单号、刷下单、乱扫网址。在场的人越多，要攒得越多才封
   - 白名单、有人登录着后台的 IP、内网、Cloudflare 的地址，从来不自动封
   - 扫漏洞单独算：一天里试过三个「只有黑客才会去找」的网址（.env、wp-login 这些，本站根本没有）就封，慢慢扫也躲不掉
   - 公开的攻击者名单只用来加重，不单凭它封人
   - 刚被手动解封的，一天内不再自动封
   封的时候先由网站回一句“稍后再来”；还接着冲的、屡犯的、手动封的，写进 data/ban.txt，由服务器防火墙直接丢掉（deploy/guard.sh） */
import { renameSync, writeFileSync } from 'node:fs';
import { BlockList, isIP, isIPv6 } from 'node:net';
import path from 'node:path';
import { bad } from '../lib/http.js';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** 浏览，每分钟的额度。网页、接口一次算 1，图片脚本算 0.2，每发出 200 KB 再算 1；每个开着的网页多给 150 */
const FREE = 4000, EACH = 150, SLOW = 5000;
/** 恶意行为，十分钟里攒到 100 分就封；每个开着的网页多给 10 分 */
const EVIL = 100, EVIL_EACH = 10, SPAN = 10 * MIN;
/** /healthz 每分钟这么多次以内不计数、不拦：外部监控一两分钟才来一次，和别人共用 IP 也不能被连累 */
const PROBES = 60, HEALTH = /^\/healthz(\?|$)/;
/** 封多久，后台能改（分钟）。再犯按倍数加：别的七天内算再犯，扫漏洞三十天内算 */
export const DEFAULT_GUARD = { scan: 1440, other: 10, lists: true }, SCAN_FOR = [60, 1440, 10080, 43200], OTHER_FOR = [10, 60, 360, 1440];
const TIMES = { scan: [1, 7, 30], other: [1, 3, 12] }, LONGEST = 365 * DAY, SURE_NEED = 3;
const ROOM = 600, HARD = 500, MAX = 50000;
export const FOREVER = 253402300799000;
const STATIC = /^\/(uploads|img|fonts|a)\//, PROBE = /\.(php|env|git|aspx?|jsp|cgi|sql|bak|ya?ml)\b|\/(wp-|phpmyadmin|cgi-bin|\.(?!well-known\/))/i; // .well-known 是浏览器、证书续期正常要看的
/** 正常的浏览器、搜索引擎绝不会来要的：密码文件、别家程序的后门和管理页 */
const SURE = /\/\.(env|git|aws|ssh|svn|hg|docker|kube|npmrc|htpasswd|vscode)\b|\/(wp-login\.php|wp-config|xmlrpc\.php|phpmyadmin|pma\/|phpinfo|phpunit|eval-stdin|cgi-bin\/|boaform|hnap1|actuator\b|solr\/|manager\/html|server-status|telescope\/|_ignition|id_rsa|shell\.php|owa\/|autodiscover\/|geoserver|druid\/)|etc\/passwd|\.(sql|bak)(\.gz|\.zip)?$/i;

/* 封了会把所有人挡在外面的地址：内网、本机、Cloudflare 的出口（https://www.cloudflare.com/ips） */
const LOCAL = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '100.64.0.0/10', '0.0.0.0/8', '::/127', 'fc00::/7', 'fe80::/10'];
const CDN = ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'];

/** IPv6 按 /64 归并，否则一台机器能换出无数个地址。得到的是前四段，例如 2001:db8:1:2 */
export function ipKey(raw) {
  const ip = String(raw || '').trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '').replace(/%.*$/, '');
  if (!isIPv6(ip)) return ip;
  const [head, tail = ''] = ip.split('::'), h = head.split(':').filter(Boolean), t = tail.split(':').filter(Boolean);
  return [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t].slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(':');
}
export const ipText = (key) => (key.includes(':') ? key + '::/64' : key);

export function createGuard(db, { dataDir, streams, faults, on = true, trustProxy = false, imgHost = '', bad: badIps = null }) {
  const imgName = imgHost && new URL(imgHost).host; // 图片域名套着 CDN 是正常用法，从那边来的看到 CDN 的 IP 不奇怪
  const never = new BlockList(), cdn = new BlockList(), seen = new Map(), evil = new Map(), scans = new Map(), probes = new Map(), rooms = new Map(), staff = new Map(), banned = new Map();
  const put = (list, x) => { const [ip, n] = x.split('/'), v = isIP(ip); if (!v) return false; try { list.addSubnet(ip, n === undefined ? (v === 4 ? 32 : 128) : Number(n), 'ipv' + v); return true; } catch { return false; } };
  for (const x of LOCAL) put(never, x);
  for (const x of CDN) { put(never, x); put(cdn, x); }
  const inside = (list, key) => { const v6 = key.includes(':'); return list.check(v6 ? key + '::' : key, v6 ? 'ipv6' : 'ipv4'); };
  /* 白名单，后台里加的 */
  let allow = [], allowed = new BlockList();
  const loadAllow = () => { allow = JSON.parse(db.get("SELECT data FROM config WHERE k='allow'")?.data || '[]'); allowed = new BlockList(); for (const x of allow) put(allowed, x.ip); };
  loadAllow();
  const friend = (key) => allow.length > 0 && (key.includes(':') || isIP(key) > 0) && inside(allowed, key);
  const safe = (key) => !(key.includes(':') || isIP(key)) || inside(never, key) || friend(key);
  /** 这个 IP 上有多少人开着网页：取最近十分钟里最多的时候。锁屏、切到别的 App 会断开，不能只看这一刻 */
  function room(key) {
    const n = streams(key), r = rooms.get(key), now = Date.now();
    if (n && (!r || n >= r.n || now - r.at > SPAN)) { if (!r && rooms.size >= MAX) rooms.delete(rooms.keys().next().value); rooms.set(key, { n, at: now }); return Math.min(ROOM, n); }
    return r && now - r.at <= SPAN ? Math.min(ROOM, r.n) : 0;
  }
  /* 封多久 */
  let conf = DEFAULT_GUARD; const loadConf = () => { conf = { ...DEFAULT_GUARD, ...JSON.parse(db.get("SELECT data FROM config WHERE k='guard'")?.data || '{}') }; }; loadConf();
  const listed = (key) => conf.lists && !!badIps?.has(key);
  const isStaff = (key) => Date.now() - (staff.get(key) || 0) < 12 * HOUR;

  /* ---------- 交给防火墙的名单 ---------- */
  const file = path.join(dataDir, 'ban.txt');
  let timer = null, closed = false, written = '';
  function write() {
    timer = null;
    const now = Date.now(), text = [...banned].filter(([, b]) => b.hard && b.until > now).slice(-20000).map(([k, b]) => `${ipText(k)} ${Math.floor(b.until / 1000)}\n`).join('');
    if (text === written) return;
    try { writeFileSync(file + '.tmp', text); renameSync(file + '.tmp', file); written = text; } catch (e) { console.error('封禁名单写不进去', e.message); }
  }
  const soon = () => { if (!timer && !closed) { timer = setTimeout(write, 2000); timer.unref(); } };

  for (const b of db.all('SELECT id, ip, until, who FROM bans WHERE lifted_at=0 AND until>? ORDER BY id DESC LIMIT 20000', Date.now())) if (!banned.has(b.ip)) banned.set(b.ip, { id: b.id, until: b.until, hits: 0, saved: 0, hard: !!b.who });
  const past = new Map(db.all("SELECT ip, MAX(at) t FROM bans WHERE who='' AND lifted_at=0 AND at>? GROUP BY ip ORDER BY t DESC LIMIT 20000", Date.now() - 7 * DAY).map((x) => [x.ip, x.t])); // 前科
  written = null; write(); // 停机期间到期的，从名单里去掉

  function ban(key, ms, reason, who = '', hard = false) {
    const now = Date.now(), until = ms ? now + ms : FOREVER, id = Number(db.run('INSERT INTO bans(at,ip,until,reason,who) VALUES(?,?,?,?,?)', now, key, until, reason, who).lastInsertRowid);
    banned.set(key, { id, until, hits: 0, saved: 0, hard }); seen.delete(key); evil.delete(key); scans.delete(key); if (hard) soon();
    return id;
  }
  let minute = 0, many = 0;
  function trip(key, s, reason, kind = 'other', more = '') {
    s.done = true; // 这一轮不再重复判断
    const now = Date.now();
    if (!on || isStaff(key) || safe(key)) return;
    if (now - minute > MIN) { minute = now; many = 0; }
    try {
      if (++many > 200) { banned.set(key, { id: 0, until: now + conf[kind] * MIN, hits: 0, saved: 0, hard: true }); seen.delete(key); return soon(); } // 成百上千个 IP 一起来：只封不记，别让数据库跟着忙
      if (db.get('SELECT 1 x FROM bans WHERE ip=? AND lifted_at>? LIMIT 1', key, now - DAY)) return;
      const again = db.get("SELECT COUNT(*) n FROM bans WHERE ip=? AND who='' AND lifted_at=0 AND at>?", key, now - (kind === 'scan' ? 30 : 7) * DAY).n;
      ban(key, Math.min(LONGEST, conf[kind] * MIN * TIMES[kind][Math.min(again, 2)]), reason + more, '', kind === 'scan' || again > 0); past.set(key, now);
      faults.add('自动封了刷网站的 IP', reason.replace(/\d+/, '很多') + '。到时间自己放开，名单在下面的「封禁」里');
    } catch (e) { console.error('封禁没记上', e.message); banned.set(key, { id: 0, until: now + conf[kind] * MIN, hits: 0, saved: 0, hard: false }); }
  }
  function entry(map, key, span) {
    const now = Date.now(); let s = map.get(key);
    if (!s || now - s.at > span) { map.delete(key); if (map.size >= MAX) map.delete(map.keys().next().value); map.set(key, (s = { at: now, n: 0, reqs: 0, slow: 0, done: false })); }
    return s;
  }
  /** 浏览。返回要不要先缓几秒 */
  function browse(key, n) {
    const s = entry(seen, key, MIN); s.n += n;
    if (s.n <= FREE || s.done) return;
    const people = room(key), most = FREE + EACH * people;
    if (s.n <= most || safe(key) || isStaff(key)) return;
    if (people || !on) { s.slow = Date.now() + SLOW; s.n -= most / 12; } else trip(key, s, `没人开着网页，一分钟却请求了 ${s.reqs} 次`); // 缓五秒，再放出五秒的量
  }
  /** 几种恶意行为加在一起算：猜密码、猜订单、扫漏洞各来一点也会攒够。七天内被封过的，门槛减半 */
  function harm(key, n, reason) {
    const s = entry(evil, key, SPAN), why = (s.why ||= {}), most = past.has(key) || listed(key) ? EVIL / 2 : EVIL; s.n += n; why[reason] = (why[reason] || 0) + n;
    if (!s.done && s.n > most && s.n > most + EVIL_EACH * room(key)) trip(key, s, Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k).join('、'));
  }
  /** 扫漏洞：数一天里试过几个不同的。这个 IP 上开着网页的人越多，要得越多；名单里的、又没人开着网页的，一个就够 */
  function scan(key, what) {
    const s = entry(scans, key, DAY), l = (s.what ||= new Set()); if (l.size < 80) l.add(what); if (s.done) return;
    const people = room(key), listing = !people && listed(key); if (l.size < (listing ? 1 : SURE_NEED + 2 * people)) return;
    trip(key, s, '扫网站的漏洞', 'scan', `：找 ${[...l].slice(0, 4).join('、')}${l.size > 4 ? ' 等' : ''}${listing ? '，在公开的攻击者名单上' : ''}`); if (!banned.has(key)) s.done = false; // 没封成（白名单、刚解封）的，过后还要看
  }
  const live = (key) => { const b = banned.get(key); if (b && b.until <= Date.now()) { save(b); banned.delete(key); soon(); return null; } return b || null; };
  const save = (b) => { if (b.id && b.hits !== b.saved) { db.run('UPDATE bans SET hits=hits+? WHERE id=?', b.hits - b.saved, b.id); b.saved = b.hits; } };

  return {
    /** 每个请求先过这里，只查内存。返回还要等多少秒，0 是放行 */
    enter(key, req) {
      if (HEALTH.test(req.url) && (req.method === 'GET' || req.method === 'HEAD') && ++entry(probes, key, MIN).n <= PROBES) return 0;
      const b = banned.size ? live(key) : null;
      if (b) { if (++b.hits === HARD && !b.hard) { b.hard = true; soon(); } return Math.ceil((b.until - Date.now()) / 1000); }
      if (!trustProxy && req.headers['x-forwarded-for']) return 0; // 前面有反向代理却没告诉网站：看到的 IP 是代理的，封了等于关站
      const s = entry(seen, key, MIN), fixed = STATIC.test(req.url), left = s.slow - Date.now(); s.reqs++;
      if (left > 0) return Math.ceil(left / 1000);
      // 只有真的经过我们自己的 Cloudflare 才带 cf-ray；顾客用 WARP 这类加速上网，IP 也在它名下，那不是没配好
      if (!s.asked && !fixed && req.headers['cf-ray'] && !req.headers['cf-worker'] && !(imgName && req.headers.host === imgName)) { s.asked = true; if ((key.includes(':') || isIP(key)) && inside(cdn, key)) faults.add('看不到顾客的真实 IP', '网站前面开了 Cloudflare，但没有还原真实 IP，防刷不起作用。运行 sudo bash deploy.sh --cdn'); }
      browse(key, fixed ? 0.2 : 1);
      return 0;
    },
    /** 答完了：看看发出去多少、是不是在使坏 */
    leave(key, req, res) {
      if (banned.has(key) || (!trustProxy && req.headers['x-forwarded-for'])) return;
      const size = Number(res.getHeader('content-length') || 0), c = res.statusCode, u = req.url.split('?')[0]; if (size > 20000) browse(key, size / 2e5);
      const lured = req.headers['sec-fetch-site'] === 'cross-site'; // 别的网站故意在自己页面里塞本站的怪网址，想害访客被封：不算在访客头上
      const sure = !lured && SURE.exec(u); if (sure) { harm(key, 5, '扫网站的漏洞'); return scan(key, sure[0].replace(/^\//, '').slice(0, 24).toLowerCase()); }
      if (c < 400 || c >= 500 || STATIC.test(u)) return;
      if (u === '/api/admin/login') { if (c === 401 || c === 429) harm(key, 3, '猜后台密码'); }
      else if (u === '/api/orders') { if (c === 429) harm(key, 1, '刷下单'); }
      else if (/^\/api\/(orders\/|quote$)/.test(u)) { if (c === 404 || c === 429) harm(key, 1, '猜别人的订单'); }
      else if (lured) return;
      else if (PROBE.test(u)) harm(key, 5, '扫网站的漏洞');
      else if ([400, 404, 405, 413, 415].includes(c)) harm(key, 0.3, '乱试网址');
    },
    /** 按在场人数放宽别处的上限：base 是一个人都没有时的，each 是每个开着的网页再加多少 */
    room: (key, base, each) => base + Math.ceil(each * (friend(key) ? ROOM : room(key))),
    allow: () => allow,
    allowAdd(raw, note, who) {
      const v = String(raw || '').trim().toLowerCase(), [ip, n] = v.split('/'), v4 = isIP(ip) === 4;
      if (!isIP(ip) || (n !== undefined && !(/^\d{1,3}$/.test(n) && Number(n) >= (v4 ? 16 : 32) && Number(n) <= (v4 ? 32 : 128)))) throw bad('IP 地址不正确');
      const x = v4 ? (n === undefined || n === '32' ? ip : v) : Number(n ?? 128) >= 64 ? ipText(ipKey(ip)) : v;
      if (allow.length >= 200) throw bad('白名单最多 200 个');
      if (!allow.some((o) => o.ip === x)) db.run("INSERT INTO config(k,data) VALUES('allow',?) ON CONFLICT(k) DO UPDATE SET data=excluded.data", JSON.stringify([...allow, { ip: x, note, who, at: Date.now() }]));
      loadAllow(); for (const k of [...banned.keys()]) if (friend(k)) this.end(k, who);
      return x;
    },
    allowDrop(x) { const l = allow.filter((o) => o.ip !== x); if (l.length === allow.length) return false; db.run("UPDATE config SET data=? WHERE k='allow'", JSON.stringify(l)); loadAllow(); return true; },
    conf: () => ({ ...conf, list: badIps?.info() || { size: 0, at: 0 } }),
    setConf(b) {
      if (!SCAN_FOR.includes(b.scan) || !OTHER_FOR.includes(b.other) || typeof b.lists !== 'boolean') throw bad('封禁时长不正确');
      db.run("INSERT INTO config(k,data) VALUES('guard',?) ON CONFLICT(k) DO UPDATE SET data=excluded.data", JSON.stringify({ scan: b.scan, other: b.other, lists: b.lists })); loadConf(); return this.conf();
    },
    staff(key) { if (staff.size > 5000) staff.clear(); staff.set(key, Date.now()); },
    /** 手动封 */
    ban(raw, hours, reason, who, mine) {
      const key = ipKey(String(raw || '').replace(/\/64$/, ''));
      if (!(key.includes(':') ? isIPv6(key + '::') : isIP(key))) throw bad('IP 地址不正确');
      if (key === mine) throw bad('这是你自己现在用的 IP，封了会把自己关在外面');
      if (isStaff(key)) throw bad('有人正在这个 IP 上登录后台，不能封');
      if (friend(key)) throw bad('这个 IP 在白名单里，先从白名单拿掉');
      if (safe(key)) throw bad('这是内网或 CDN 的地址，封了会挡住所有人');
      const old = live(key); if (old) { save(old); db.run('UPDATE bans SET until=? WHERE id=?', Date.now(), old.id); } // 换成新的时长
      ban(key, hours * HOUR, reason, who, true);
      return key;
    },
    end(key, who) {
      const b = banned.get(key); if (b) { save(b); banned.delete(key); soon(); } seen.delete(key); evil.delete(key); scans.delete(key); past.delete(key);
      return db.run('UPDATE bans SET lifted_at=?, lifted_by=? WHERE ip=? AND lifted_at=0 AND until>?', Date.now(), who, key, Date.now()).changes;
    },
    list({ ip = '', before = Number.MAX_SAFE_INTEGER, limit = 10 }) {
      for (const b of banned.values()) save(b);
      const now = Date.now(), like = ipKey(ip.replace(/::\/64$|\/64$/, '')).replace(/[^0-9a-f.:]/g, ''), rows = db.all(`SELECT * FROM bans WHERE id<?${like ? ' AND ip LIKE ?' : ''} ORDER BY id DESC LIMIT ?`, before, ...(like ? [like + '%'] : []), limit + 1);
      const show = (b) => ({ id: b.id, ip: ipText(b.ip), at: b.at, until: b.until === FOREVER ? 0 : b.until, reason: b.reason, who: b.who, hits: b.hits, liftedAt: b.lifted_at, liftedBy: b.lifted_by, on: !b.lifted_at && b.until > now });
      return { bans: rows.slice(0, limit).map(show), more: rows.length > limit, active: [...banned.values()].filter((b) => b.until > now).length };
    },
    find: (id) => db.get('SELECT ip FROM bans WHERE id=?', id)?.ip,
    /** 这一分钟请求最多的几个，方便手动封 */
    busy() { const now = Date.now(); return [...seen].filter(([, s]) => now - s.at < MIN && s.reqs >= 200).sort((a, b) => b[1].reqs - a[1].reqs).slice(0, 5).map(([k, s]) => ({ ip: ipText(k), reqs: s.reqs, open: room(k), safe: safe(k) || isStaff(k) })); },
    flush() { for (const [k, b] of banned) { save(b); live(k); } const now = Date.now(); for (const [m, span] of [[seen, MIN], [probes, MIN], [evil, SPAN], [scans, DAY], [rooms, SPAN]]) for (const [k, s] of m) if (now - s.at > span) m.delete(k); for (const [k, at] of past) if (now - at > 7 * DAY) past.delete(k); },
    purge(before) { db.run('DELETE FROM bans WHERE at<? AND (lifted_at>0 OR until<?)', before, Date.now()); },
    close() { closed = true; clearTimeout(timer); try { for (const b of banned.values()) save(b); } catch { /* 数据库已经不在了 */ } write(); },
  };
}
