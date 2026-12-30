import { createHash, createHmac, randomBytes, randomInt, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { bad, cookies, HttpError } from '../lib/http.js';
import { PUSH_DAYS } from './push.js';
import { date, dayEnd, email as checkEmail, isId, text } from '../lib/validate.js';

const DAY = 864e5, MIN = 60000, TTL = 7 * DAY;
export const RESET_TTL = 30 * MIN, INVITE_TTL = DAY;
/** 取货员 < 场次负责人 < 管理员 < 超级管理员。前两种只看得到分给自己的展会 */
export const RANK = { staff: 1, lead: 2, admin: 3, super: 4 };
const scryptAsync = promisify(scrypt), COST = { N: 16384, r: 8, p: 1 };
const sha = (s) => createHash('sha256').update(s).digest('hex');
const pack = (salt, key) => `s1$${salt.toString('base64url')}$${key.toString('base64url')}`;
const hashSync = (pw) => { const salt = randomBytes(16); return pack(salt, scryptSync(pw, salt, 32, COST)); };
async function hash(pw) { const salt = randomBytes(16); return pack(salt, await scryptAsync(pw, salt, 32, COST)); }
async function verify(pw, stored) {
  const [, salt, key] = stored.split('$');
  return timingSafeEqual(await scryptAsync(pw, Buffer.from(salt, 'base64url'), 32, COST), Buffer.from(key, 'base64url'));
}
/** 随机密码：好念好抄，去掉分不清的 0O1lI */
const EASY = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRTUVWXY34679';
export const randomPassword = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => EASY[randomInt(EASY.length)]).join('')).join('-');
const DUMMY = hashSync(randomBytes(16).toString('hex')); // 账号不存在时也算一遍，免得从响应快慢看出有没有这个账号

const COMMON = new Set('password password1 passw0rd 12345678 123456789 1234567890 11111111 88888888 00000000 87654321 qwertyui qwerty123 1q2w3e4r 1qaz2wsx abc12345 abcd1234 a1234567 a123456789 iloveyou admin123 admin888 12341234 11223344 66666666 asdfghjkl zxcvbnm123 woaini1314 woaini520 5201314520 hoshino123 takanashi'.split(' '));
export function checkPassword(pw, user) {
  if (typeof pw !== 'string' || pw.length < 8) throw bad('密码至少 8 位');
  if (pw.length > 200) throw bad('密码太长');
  const low = pw.toLowerCase();
  if (COMMON.has(low) || /^(.)\1+$/.test(pw) || (user.username.length > 3 && low.includes(user.username.toLowerCase()))) throw bad('这个密码太容易猜到，换一个');
  return pw;
}

export function createUsers(db, { envUser, envPassword, limiter, salt, forceChange = true }) {
  const secret = (s) => createHmac('sha256', salt).update(s).digest('base64url');
  const row = (id) => isId(id) && db.get('SELECT * FROM users WHERE id=?', id);
  const eventsOf = (id) => db.all('SELECT event_id FROM user_events WHERE user_id=?', id).map((r) => r.event_id);
  const view = (u) => ({ id: u.id, username: u.username, name: u.name, email: u.email, role: u.role === 'staff' && u.lead ? 'lead' : u.role, disabled: !!u.disabled, expiresOn: u.expires_at ? new Date(u.expires_at + 288e5 - 1).toISOString().slice(0, 10) : '', ready: !!u.password, mustChange: !!u.must_change, nudge: !!u.nudge, createdAt: u.created_at, loginAt: u.login_at, team: u.team, events: u.role === 'staff' ? eventsOf(u.id) : null });
  const must = (id) => { const u = row(id); if (!u) throw new HttpError(404, 'USER_NOT_FOUND', '账号不存在'); return u; };

  /* .env 里的密码只用来建第一个超级管理员；之后改了它再重启，等于把超级管理员的密码重置成新的（忘记密码时的后路） */
  (() => {
    const tag = secret('env:' + envPassword);
    // 数据刚从别的服务器搬过来：账号密码都用搬来的，不拿这台机器 .env 里的初始密码去覆盖
    if (db.get("SELECT v FROM meta WHERE k='imported'")?.v === '1' && db.get("SELECT 1 FROM users WHERE role='super' AND disabled=0 AND password<>''")) db.tx(() => { db.run("INSERT INTO meta(k,v) VALUES('env_password',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", tag); db.run("DELETE FROM meta WHERE k='imported'"); });
    const last = db.get("SELECT v FROM meta WHERE k='env_password'")?.v;
    if (last === tag) {
      // 以前装的：如果还在用 .env 里那个初始密码，也要求改掉
      const s = forceChange && db.get("SELECT * FROM users WHERE role='super' AND must_change=0 AND password<>'' AND (username=? OR id=(SELECT MIN(id) FROM users WHERE role='super')) LIMIT 1", envUser);
      if (s) { const [, sa, key] = s.password.split('$'); if (timingSafeEqual(scryptSync(envPassword, Buffer.from(sa, 'base64url'), 32, COST), Buffer.from(key, 'base64url'))) db.run('UPDATE users SET must_change=1 WHERE id=?', s.id); }
      return;
    }
    const u = db.get('SELECT * FROM users WHERE username=?', envUser) || db.get("SELECT * FROM users WHERE role='super' ORDER BY id LIMIT 1");
    db.tx(() => {
      if (u) { db.run("UPDATE users SET password=?, disabled=0, role='super', must_change=? WHERE id=?", hashSync(envPassword), forceChange ? 1 : 0, u.id); db.run('DELETE FROM sessions WHERE user_id=?', u.id); }
      else db.run("INSERT INTO users(username,name,role,password,must_change,created_at) VALUES(?,'','super',?,?,?)", envUser, hashSync(envPassword), forceChange ? 1 : 0, Date.now());
      db.run("INSERT INTO meta(k,v) VALUES('env_password',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", tag);
    });
  })();

  /* ---------- 登录 ----------
     三道限制：同一来源、同一账号、认得的设备。同一账号被人乱试锁住时，本人用登录过的设备仍能进 */
  const deviceTag = (id, nonce) => `${id}.${nonce}.${secret(`dev:${id}:${nonce}`)}`;
  function knownDevice(req, id) {
    const [uid, nonce] = (cookies(req).dev || '').split('.');
    return uid === String(id) && !!nonce && cookies(req).dev === deviceTag(id, nonce);
  }
  async function login(req, ip, name, pw) {
    name = String(name ?? '').trim().slice(0, 100); pw = String(pw ?? '').slice(0, 200);
    const u = db.get('SELECT * FROM users WHERE username=? OR (email<>\'\' AND email=?)', name, name.toLowerCase()); // 邮箱存的是小写；手机输入法爱把第一个字母变大写
    const keys = u && knownDevice(req, u.id) ? ['login-dev:' + u.id] : ['login:' + ip, 'login-user:' + (u?.id ?? name.toLowerCase())]; // 认得的设备不受同一个基站、Wi-Fi 里别人乱猜的影响
    for (const k of keys) limiter.check(k, 10, 15 * MIN);
    for (const k of keys) limiter.hit(k, 15 * MIN); // 先记上再去算哈希，并发一起猜也数得到；成功了再退回来
    const ok = await verify(pw, u?.password || DUMMY);
    if (!u || !ok || !u.password || u.disabled) throw new HttpError(401, 'BAD_LOGIN', '账号或密码不正确');
    if (u.expires_at && u.expires_at <= Date.now()) throw new HttpError(401, 'ACCOUNT_EXPIRED', '这个临时账号到期了，找管理员延长');
    for (const k of keys) limiter.undo(k);
    const now = Date.now();
    db.run('UPDATE users SET login_at=? WHERE id=?', now, u.id);
    if (u.nudge) db.run("DELETE FROM tokens WHERE kind='password' AND subject=?", String(u.id)); // 用初始密码登录了，一起给的那条链接就作废
    return { user: view(u), token: open(req, u.id), device: deviceTag(u.id, randomBytes(9).toString('base64url')) };
  }
  function open(req, id) {
    const token = randomBytes(32).toString('base64url'), now = Date.now();
    db.run('INSERT INTO sessions(token_hash,user_id,agent,created_at,seen_at,expires_at) VALUES(?,?,?,?,?,?)', sha(token), id, String(req.headers['user-agent'] || '').slice(0, 200), now, now, now + TTL);
    return token;
  }
  /** 返回当前登录的人；没登录返回 null */
  function check(req) {
    const t = cookies(req).sid;
    if (!t) return null;
    const h = sha(t), now = Date.now();
    const s = db.get('SELECT s.seen_at, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0 AND (u.expires_at=0 OR u.expires_at>?)', h, now, now);
    if (!s) return null;
    if (now - s.seen_at > 5 * MIN) db.run('UPDATE sessions SET seen_at=? WHERE token_hash=?', now, h);
    return { ...view(s), session: h };
  }
  const logout = (req) => { const t = cookies(req).sid; if (t) db.run('DELETE FROM sessions WHERE token_hash=?', sha(t)); };
  const cookie = (token, secure) => `sid=${token || ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? TTL / 1000 : 0}${secure ? '; Secure' : ''}`;
  const deviceCookie = (v, secure) => `dev=${v}; Path=/api/admin/login; HttpOnly; SameSite=Strict; Max-Age=31536000${secure ? '; Secure' : ''}`;
  const sessions = (me) => db.all('SELECT token_hash, agent, created_at AS createdAt, seen_at AS seenAt FROM sessions WHERE user_id=? AND expires_at>? ORDER BY seen_at DESC LIMIT 30', me.id, Date.now())
    .map(({ token_hash, ...s }) => ({ ...s, current: token_hash === me.session }));
  const alive = (h) => !!db.get('SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled=0', h, Date.now());
  const kick = (id) => { must(id); return Number(db.run('DELETE FROM sessions WHERE user_id=?', id).changes); };
  /** 每个人登录着几台设备、最近一次在是什么时候、最后做了什么、今天点了多少笔取货。不含 IP */
  function doings() {
    const now = Date.now(), day = Math.floor((now + 288e5) / DAY) * DAY - 288e5, by = (l, k) => new Map(l.map((x) => [x[k], x]));
    const at = by(db.all('SELECT user_id, COUNT(*) n, MAX(seen_at) seen FROM sessions WHERE expires_at>? GROUP BY user_id', now), 'user_id'), did = by(db.all("SELECT who, action, at FROM audit WHERE id IN (SELECT MAX(id) FROM audit WHERE who<>'' GROUP BY who)"), 'who');
    const top = db.get('SELECT MAX(id) n FROM order_log').n || 0, took = by(db.all("SELECT who, COUNT(*) n FROM order_log WHERE id>? AND at>=? AND action IN ('收款取货','现场开单') GROUP BY who", top - 50000, day), 'who');
    return (u) => ({ devices: at.get(u.id)?.n || 0, seenAt: at.get(u.id)?.seen || u.loginAt || 0, did: did.get(u.username) ? { action: did.get(u.username).action, at: did.get(u.username).at } : null, took: took.get(u.name || u.username)?.n || 0 });
  }
  function setDisabled(id, on) { if (typeof on !== 'boolean') throw bad('开关不正确'); return db.tx(() => { const u = must(id); db.run('UPDATE users SET disabled=? WHERE id=?', on ? 1 : 0, id); if (on) { db.run('DELETE FROM sessions WHERE user_id=?', id); if (u.role === 'super' && !supers()) throw new HttpError(409, 'LAST_SUPER', '至少留一个能登录的超级管理员'); } return view(row(id)); }); }
  const kickOthers = (me) => Number(db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', me.id, me.session).changes);

  /* ---------- 一次性链接与验证码：只存哈希 ---------- */
  function passwordLink(id, ttl) {
    must(id);
    const token = randomBytes(24).toString('base64url');
    db.tx(() => {
      db.run("DELETE FROM tokens WHERE kind='password' AND subject=?", String(id)); // 新链接一出，旧的作废
      db.run("INSERT INTO tokens(hash,kind,subject,expires_at) VALUES(?,'password',?,?)", sha(token), String(id), Date.now() + ttl);
    });
    return token;
  }
  const readLink = (token) => {
    const t = typeof token === 'string' && db.get("SELECT * FROM tokens WHERE hash=? AND kind='password' AND expires_at>?", sha(token), Date.now());
    const u = t && row(Number(t.subject));
    if (!u || u.disabled) throw new HttpError(410, 'LINK_EXPIRED', '链接已过期或用过了，重新要一个');
    return u;
  };
  /** bind 在同一个事务里做，用来顺手绑上找回邮箱：验证码不对，密码也不改 */
  async function useLink(token, pw, bind = () => {}) {
    const u = readLink(token), next = await hash(checkPassword(pw, u));
    db.tx(() => {
      readLink(token); // 算哈希的时候可能已被用掉
      bind(u);
      db.run('UPDATE users SET password=?, must_change=0, nudge=0 WHERE id=?', next, u.id);
      db.run("DELETE FROM tokens WHERE kind='password' AND subject=?", String(u.id));
      db.run('DELETE FROM sessions WHERE user_id=?', u.id); // 其他设备全部下线
    });
    limiter.clear('login-user:' + u.id);
    return view(u);
  }
  function issueCode(kind, subject, data = '') {
    const code = String(randomInt(1e6)).padStart(6, '0');
    db.tx(() => {
      db.run('DELETE FROM tokens WHERE kind=? AND subject=?', kind, subject);
      db.run('INSERT INTO tokens(hash,kind,subject,data,expires_at) VALUES(?,?,?,?,?)', secret(`${kind}|${subject}|${code}`), kind, subject, data, Date.now() + RESET_TTL);
    });
    return code;
  }
  /** 错 5 次作废。对了返回当初存的 data */
  function useCode(kind, subject, code) {
    const t = db.get('SELECT * FROM tokens WHERE kind=? AND subject=? AND expires_at>?', kind, subject, Date.now());
    if (t && t.tries < 5 && t.hash === secret(`${kind}|${subject}|${String(code ?? '').trim()}`)) { db.run('DELETE FROM tokens WHERE hash=?', t.hash); return t.data; }
    if (t) db.run('UPDATE tokens SET tries=tries+1 WHERE hash=?', t.hash);
    throw new HttpError(400, 'BAD_CODE', !t || t.tries >= 4 ? '验证码已失效，重新获取' : '验证码不对');
  }

  /* ---------- 账号管理 ---------- */
  const list = () => db.all("SELECT * FROM users ORDER BY CASE role WHEN 'super' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, id").map(view);
  const supers = () => db.get("SELECT COUNT(*) n FROM users WHERE role='super' AND disabled=0 AND password<>''").n;
  function save(id, b) {
    const username = text(b.username, '登录名', 30, { required: true });
    if (!/^[\w.-]{2,30}$/.test(username)) throw bad('登录名用 2 到 30 位字母、数字');
    const name = text(b.name, '名字', 20), mail = checkEmail(b.email, { required: false });
    if (!Object.hasOwn(RANK, b.role)) throw bad('权限不正确');
    const local = b.role === 'staff' || b.role === 'lead', role = local ? 'staff' : b.role, lead = b.role === 'lead' ? 1 : 0, until = b.expiresOn && b.role !== 'super' ? dayEnd(date(b.expiresOn, '到期日期')) : 0;
    const evs = local ? [...new Set(Array.isArray(b.events) ? b.events : [])] : [];
    if (!evs.every((e) => isId(e) && db.get("SELECT 1 FROM events WHERE id=? AND status<>'deleted'", e))) throw bad('展会不正确');
    if (local && !evs.length) throw bad('至少要选一场展会');
    const team = b.team === undefined ? (id ? must(id).team : '') : text(b.team, '分组', 12);
    return db.tx(() => {
      if (db.get('SELECT 1 FROM users WHERE username=? AND id<>?', username, id || 0)) throw bad('这个登录名有人用了');
      if (mail && db.get('SELECT 1 FROM users WHERE email=? AND id<>?', mail, id || 0)) throw bad('这个邮箱有人用了');
      const disabled = b.disabled === true ? 1 : 0;
      if (id) {
        const u = must(id);
        db.run('UPDATE users SET username=?, name=?, email=?, role=?, lead=?, expires_at=?, disabled=?, team=? WHERE id=?', username, name, mail, role, lead, until, disabled, team, id);
        if (u.role === 'super' && !u.disabled && u.password && !supers()) throw new HttpError(409, 'LAST_SUPER', '至少留一个能登录的超级管理员');
        if (disabled || u.role !== role || u.lead !== lead) db.run('DELETE FROM sessions WHERE user_id=?', id);
      } else id = Number(db.run('INSERT INTO users(username,name,email,role,lead,expires_at,team,created_at) VALUES(?,?,?,?,?,?,?,?)', username, name, mail, role, lead, until, team, Date.now()).lastInsertRowid);
      db.run('DELETE FROM user_events WHERE user_id=?', id);
      for (const e of evs) db.run('INSERT INTO user_events(user_id,event_id) VALUES(?,?)', id, e);
      return view(row(id));
    });
  }
  /** 一次改几个人：分组、负责的展会、到期日、停用、下线。me 是自己，停用和下线碰不到自己。返回真正改了几个 */
  function bulk(ids, b, me) {
    const team = b.do === 'team' ? text(b.value, '分组', 12) : '', until = b.do === 'expires' && b.value ? dayEnd(date(b.value, '到期日期')) : 0, evs = b.do === 'events' ? [...new Set(Array.isArray(b.value) ? b.value : [])] : [];
    if (b.do === 'events' && (!evs.length || !evs.every((e) => isId(e) && db.get("SELECT 1 FROM events WHERE id=? AND status<>'deleted'", e)))) throw bad('至少要选一场展会');
    const DO = { team: (u) => db.run('UPDATE users SET team=? WHERE id=?', team, u.id), expires: (u) => u.role !== 'super' && db.run('UPDATE users SET expires_at=? WHERE id=?', until, u.id), disabled: (u) => u.id !== me && setDisabled(u.id, b.value), kick: (u) => u.id !== me && kick(u.id) > 0,
      events: (u) => { if (u.role !== 'staff') return false; db.run('DELETE FROM user_events WHERE user_id=?', u.id); for (const e of evs) db.run('INSERT INTO user_events(user_id,event_id) VALUES(?,?)', u.id, e); return true; } }[Object.hasOwn({ team: 1, expires: 1, disabled: 1, kick: 1, events: 1 }, b.do) ? b.do : '']; if (!DO) throw bad('不认识的操作');
    return db.tx(() => ids.map(must).filter((u) => DO(u)).length);
  }
  const remove = (id) => db.tx(() => {
    const u = must(id);
    db.run('DELETE FROM users WHERE id=?', id);
    if (u.role === 'super' && !supers()) throw new HttpError(409, 'LAST_SUPER', '至少留一个能登录的超级管理员');
    db.run("DELETE FROM tokens WHERE kind IN ('password','email','pw') AND subject=?", String(id));
    return view(u);
  });
  async function changePassword(me, old, pw) {
    const u = must(me.id), key = 'pw:' + u.id;
    limiter.check(key, 5, 15 * MIN); limiter.hit(key, 15 * MIN);
    if (!(await verify(String(old ?? '').slice(0, 200), u.password))) throw new HttpError(400, 'BAD_PASSWORD', '现在的密码不对');
    limiter.undo(key);
    if (old === pw) throw bad('新密码和现在的一样，换一个');
    return putPassword(me, u, pw);
  }
  /** 忘了现在的密码：用发到绑定邮箱的验证码代替。先看新密码行不行，不白白用掉验证码 */
  async function changeByCode(me, code, pw) { const u = must(me.id); checkPassword(pw, u); if (!u.email || useCode('pw', String(u.id), code) !== u.email) throw bad('邮箱改过了，重新获取验证码'); limiter.clear('pw:' + u.id); return putPassword(me, u, pw); }
  async function putPassword(me, u, pw) {
    const next = await hash(checkPassword(pw, u));
    db.run('UPDATE users SET password=?, must_change=0, nudge=0 WHERE id=?', next, u.id);
    db.run("DELETE FROM tokens WHERE kind='password' AND subject=?", String(u.id));
    if (u.must_change) db.run('DELETE FROM sessions WHERE user_id=?', u.id); else kickOthers(me); // 初始密码改掉后，要用新密码重新登录
    return { again: !!u.must_change };
  }
  /** 做大动作之前再核对一次本人的密码。和改密码共用一个次数限制 */
  async function confirm(me, pw) {
    const key = 'pw:' + me.id;
    limiter.check(key, 5, 15 * MIN); limiter.hit(key, 15 * MIN);
    if (!(await verify(String(pw ?? '').slice(0, 200), must(me.id).password))) throw new HttpError(400, 'BAD_PASSWORD', '密码不对');
    limiter.undo(key);
  }
  /** 给别人的账号发一个随机密码。库里只存哈希，明文只在这一次返回 */
  async function givePassword(id) {
    const u = must(id), pw = randomPassword(), next = await hash(pw);
    db.tx(() => {
      db.run('UPDATE users SET password=?, nudge=1, must_change=0 WHERE id=?', next, u.id);
      db.run('DELETE FROM sessions WHERE user_id=?', u.id); db.run("DELETE FROM tokens WHERE kind='password' AND subject=?", String(u.id));
    });
    limiter.clear('login-user:' + u.id);
    return pw;
  }
  const nudged = (id) => db.run('UPDATE users SET nudge=0 WHERE id=?', id);
  function setUsername(id, v) {
    const username = text(v, '登录名', 30, { required: true });
    if (!/^[\w.-]{2,30}$/.test(username)) throw bad('登录名用 2 到 30 位字母、数字');
    if (db.get('SELECT 1 FROM users WHERE username=? AND id<>?', username, id)) throw bad('这个登录名有人用了');
    db.run('UPDATE users SET username=? WHERE id=?', username, id);
  }
  function setName(id, name) { db.run('UPDATE users SET name=? WHERE id=?', text(name, '名字', 20), id); }
  const freeEmail = (id, mail) => { if (mail && db.get('SELECT 1 FROM users WHERE email=? AND id<>?', mail, id)) throw bad('这个邮箱有人用了'); };
  function setEmail(id, v) {
    const mail = checkEmail(v, { required: false });
    freeEmail(id, mail);
    db.run('UPDATE users SET email=? WHERE id=?', mail, id);
  }
  const byEmail = (e) => db.get("SELECT * FROM users WHERE email<>'' AND email=? AND disabled=0", e);
  const sweep = () => { const n = Date.now(); db.run('DELETE FROM sessions WHERE expires_at<? AND (created_at<? OR token_hash NOT IN (SELECT session FROM pushes))', n, n - PUSH_DAYS * DAY); /* 开着手机提醒的多留一阵：登录照样算过期，只是还收得到提醒 */ db.run('DELETE FROM tokens WHERE expires_at<?', n); };
  return { confirm, login, check, logout, cookie, deviceCookie, sessions, alive, kick, doings, setDisabled, kickOthers, passwordLink, readLink, useLink, issueCode, useCode, list, save, remove, bulk, changePassword, changeByCode, givePassword, nudged, setUsername, setName, setEmail, freeEmail, byEmail, sweep };
}
