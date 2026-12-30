/* 登录、找回密码、我的账号、账号管理 */
import { PRI } from '../mail/mailer.js';
import { bad, HttpError, readJson } from '../lib/http.js';
import { sendJson } from '../lib/send.js';
import { INVITE_TTL, RESET_TTL } from '../domain/users.js';
import { emailMail, passMail, resetMail } from '../mail/templates.js';
import { email as checkEmail } from '../lib/validate.js';

const MIN = 60000, HOUR = 60 * MIN;
/** 不用登录就能访问的后台接口，只有这几个 */
export const OPEN_ADMIN = new Set(['/api/admin/login', '/api/admin/forgot', '/api/admin/reset', '/api/admin/reset/check', '/api/admin/reset/email']);

export function accountRoutes({ r, push, users, adm, limiter, mailer, settings, secure, audit, faults }) {
  const me = ({ session, ...u }) => u;
  /** 发绑定邮箱用的验证码。没开邮箱服务返回 false */
  function sendCode(u, mail) {
    users.freeEmail(u.id, mail);
    if (!mailer.ready()) return false;
    limiter.take('bind-1:' + u.id, 1, MIN, '刚发过，一分钟后再试'); limiter.take('bind:' + u.id, 5, HOUR);
    return mailer.queue(mail, emailMail(users.issueCode('email', String(u.id), mail), u, mailer.who()), { ttl: RESET_TTL, pri: PRI.code });
  }
  r.add('POST', '/api/admin/login', async ({ req, res, ip }) => {
    const b = await readJson(req);
    const { user, token, device } = await users.login(req, ip, b.user, b.password).catch((e) => {
      if (e.status === 429) faults.add('有人在猜密码', `登录名 ${String(b.user ?? '').slice(0, 30)}，已经暂时拦住`); // 只记登录名，不记填的密码
      throw e;
    });
    res.setHeader('Set-Cookie', [users.cookie(token, secure(req)), users.deviceCookie(device, secure(req))]);
    audit({ user }, '登录');
    sendJson(req, res, 200, { user: me(user) });
  });
  r.add('POST', '/api/admin/logout', ({ req, res }) => { users.logout(req); res.setHeader('Set-Cookie', users.cookie('', secure(req))); return { ok: true }; }, 'staff');
  r.add('POST', '/api/admin/forgot', async ({ req, ip }) => {
    const mail = checkEmail((await readJson(req)).email);
    if (!mailer.ready()) return { mail: false }; // 没开通邮件：让超级管理员在「账号」里生成链接
    limiter.take('forgot:' + ip, 10, HOUR); limiter.take('forgot:' + mail, 3, HOUR);
    const u = users.byEmail(mail);
    if (u) { mailer.queue(mail, resetMail(u, `${settings.getMail().siteUrl}/admin/reset#${users.passwordLink(u.id, RESET_TTL)}`, mailer.who()), { ttl: RESET_TTL, pri: PRI.code }); audit({ user: u }, '申请重设密码'); }
    return { mail: true }; // 有没有这个账号都这么回
  });
  r.add('POST', '/api/admin/reset/check', async ({ req, ip }) => { limiter.take('reset:' + ip, 60, 10 * MIN); const u = users.readLink((await readJson(req)).token); return { username: u.username, hasEmail: !!u.email, mail: mailer.ready() }; });
  /** 设密码时顺手绑找回邮箱：先把验证码发过去 */
  r.add('POST', '/api/admin/reset/email', async ({ req, ip }) => {
    limiter.take('reset:' + ip, 60, 10 * MIN);
    const b = await readJson(req), u = users.readLink(b.token), mail = checkEmail(b.email);
    return { sent: sendCode(u, mail) };
  });
  r.add('POST', '/api/admin/reset', async ({ req, ip }) => {
    limiter.take('reset:' + ip, 60, 10 * MIN);
    const b = await readJson(req), mail = checkEmail(b.email, { required: false });
    // 开了邮箱服务就要验证码；没开的话没法验证，直接记下
    const u = await users.useLink(b.token, b.password, (u) => { if (!mail || u.email) return; if (mailer.ready()) { if (users.useCode('email', String(u.id), b.code) !== mail) throw bad('邮箱改过了，重新获取验证码'); } users.setEmail(u.id, mail); });
    audit({ user: u }, '重设密码');
    return { username: u.username };
  });

  /* ---------- 我的账号 ---------- */
  r.add('GET', '/api/admin/me', ({ req }) => ({ user: me(req.user), sessions: users.sessions(req.user), mail: mailer.ready(), askPay: settings.getRules().askPay }), 'staff');
  r.add('PUT', '/api/admin/me', async ({ req }) => { const b = await readJson(req); if (b.username !== undefined && b.username !== req.user.username) { users.setUsername(req.user.id, b.username); audit(req, '改登录名', String(b.username)); } users.setName(req.user.id, b.name); return { ok: true }; }, 'staff');
  r.add('POST', '/api/admin/me/nudged', ({ req }) => { users.nudged(req.user.id); return { ok: true }; }, 'staff');
  r.add('PUT', '/api/admin/me/password', async ({ req }) => { const b = await readJson(req); const out = await (b.code !== undefined ? users.changeByCode(req.user, b.code, b.password) : users.changePassword(req.user, b.old, b.password)); adm.prune(users.alive); audit(req, '改密码'); return out; }, 'staff');
  /** 忘了现在的密码：往绑定的邮箱发验证码。发到哪由库里的邮箱定，不听请求里的 */
  r.add('POST', '/api/admin/me/password/code', async ({ req }) => {
    const u = req.user; if (!u.email || !mailer.ready()) throw new HttpError(409, 'NO_MAIL', '没有能收验证码的邮箱');
    limiter.take('pwcode-1:' + u.id, 1, MIN, '刚发过，一分钟后再试'); limiter.take('pwcode:' + u.id, 5, HOUR);
    mailer.queue(u.email, passMail(users.issueCode('pw', String(u.id), u.email), u, mailer.who()), { ttl: RESET_TTL, pri: PRI.code }); audit(req, '要改密码的验证码'); return { sent: true };
  }, 'staff');
  /** 已经绑了邮箱的，要换得先输现在的密码：不然谁碰到一台没锁屏的电脑，都能换成自己的邮箱再重设密码 */
  r.add('PUT', '/api/admin/me/email', async ({ req }) => {
    const b = await readJson(req), mail = checkEmail(b.email, { required: false });
    if (mail === req.user.email) return { done: true };
    if (req.user.email) await users.confirm(req.user, b.password);
    if (!mail || !mailer.ready()) { users.setEmail(req.user.id, mail); audit(req, '改邮箱'); return { done: true }; }
    sendCode(req.user, mail);
    return { done: false };
  }, 'staff');
  r.add('POST', '/api/admin/me/email/code', async ({ req }) => { users.setEmail(req.user.id, users.useCode('email', String(req.user.id), (await readJson(req)).code)); audit(req, '改邮箱'); return { ok: true }; }, 'staff');
  r.add('POST', '/api/admin/me/kick', ({ req }) => { const kicked = users.kickOthers(req.user); adm.prune(users.alive); return { kicked }; }, 'staff');

  /* ---------- 息屏提醒：每台设备自己开关 ---------- */
  r.add('GET', '/api/admin/push', ({ req }) => ({ key: push.key(), on: push.has(req.user.session) }), 'staff');
  r.add('POST', '/api/admin/push', async ({ req }) => { push.save(req.user, await readJson(req), req.headers.host); return { ok: true }; }, 'staff');
  r.add('DELETE', '/api/admin/push', ({ req }) => { push.drop(req.user.session); return { ok: true }; }, 'staff');
  r.add('POST', '/api/admin/push/test', ({ req }) => { limiter.take('push-test:' + req.user.id, 6, MIN); push.test(req.user.session, 5000); return { ok: true }; }, 'staff');

  /* ---------- 账号管理：只有超级管理员 ---------- */
  const invite = (id, ttl) => ({ path: '/admin/reset#' + users.passwordLink(id, ttl), minutes: ttl / MIN });
  /** 超级管理员管所有人；管理员只能开、改、删取货员和场次负责人 */
  const mayTouch = (req, role) => req.user.role === 'super' || role === 'staff' || role === 'lead';
  const roleOf = (id) => users.list().find((u) => u.id === id)?.role;
  const guard = (req, ...roles) => { if (!roles.every((x) => mayTouch(req, x))) throw new HttpError(403, 'FORBIDDEN', '你只能管取货员和场次负责人的账号'); };
  r.add('GET', '/api/admin/users', ({ req }) => { const on = adm.who(), doing = users.doings(); return { users: users.list().filter((u) => mayTouch(req, u.role)).map((u) => ({ ...u, online: on.has(u.id), ...doing(u) })) }; }, 'admin');
  /** 登录状态变了：已经失效的页面马上断开 */
  const prune = () => adm.prune(users.alive), one = (req, id) => { const u = users.list().find((x) => x.id === Number(id)); if (!u) throw new HttpError(404, 'USER_NOT_FOUND', '账号不存在'); guard(req, u.role); return u; };
  r.add('GET', '/api/admin/users/:id/devices', ({ req, params }) => ({ devices: users.sessions({ id: one(req, params.id).id }).map(({ agent, createdAt, seenAt }) => ({ agent, createdAt, seenAt })) }), 'admin');
  r.add('POST', '/api/admin/users/:id/kick', ({ req, params }) => { const u = one(req, params.id); if (u.id === req.user.id) throw bad('自己的在「我的」里退出'); const kicked = users.kick(u.id); prune(); audit(req, '让人下线', u.username); return { kicked }; }, 'admin');
  r.add('POST', '/api/admin/users/bulk', async ({ req }) => {
    const b = await readJson(req); if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 200) throw bad('一次最多改 200 个'); const l = [...new Set(b.ids)].map((id) => one(req, id));
    const count = users.bulk(l.map((u) => u.id), b, req.user.id); prune(); audit(req, '批量改账号', `${{ team: `分组改成「${b.value || '没分组'}」`, expires: b.value ? `用到 ${b.value}` : '改成长期', disabled: b.value ? '停用' : '启用', kick: '下线', events: '安排展会' }[b.do]}：${l.map((u) => u.username).join('、')}`); return { count };
  }, 'admin');
  r.add('PATCH', '/api/admin/users/:id', async ({ req, params }) => { const u = one(req, params.id), { disabled } = await readJson(req); if (u.id === req.user.id) throw bad('不能停用自己'); const user = users.setDisabled(u.id, disabled); prune(); audit(req, disabled ? '停用账号' : '启用账号', u.username); return { user }; }, 'admin');
  r.add('POST', '/api/admin/users', async ({ req }) => { const b = await readJson(req); guard(req, b.role); const user = users.save(null, b); audit(req, '新建账号', user.username); const password = await users.givePassword(user.id); return { user, password, link: invite(user.id, INVITE_TTL) }; }, 'admin'); // 密码和链接二选一：用了一个，另一个作废
  r.add('POST', '/api/admin/users/:id/password', async ({ req, params }) => {
    const u = users.list().find((x) => x.id === Number(params.id));
    if (!u) throw new HttpError(404, 'USER_NOT_FOUND', '账号不存在');
    guard(req, u.role);
    if (u.id === req.user.id) throw bad('自己的密码在「我的」里改');
    if (u.disabled) throw bad('账号已停用');
    const password = await users.givePassword(u.id); prune(); audit(req, '重置密码', u.username);
    return { password };
  }, 'admin');
  r.add('PUT', '/api/admin/users/:id', async ({ req, params }) => {
    const id = Number(params.id), b = await readJson(req);
    guard(req, b.role, roleOf(id));
    if (id === req.user.id && (b.role !== 'super' || b.disabled)) throw bad('不能停用自己，也不能改自己的权限');
    const user = users.save(id, b); prune(); audit(req, '编辑账号', user.username); return { user };
  }, 'admin');
  r.add('POST', '/api/admin/users/:id/link', ({ req, params }) => {
    const u = users.list().find((x) => x.id === Number(params.id));
    if (!u) throw new HttpError(404, 'USER_NOT_FOUND', '账号不存在');
    guard(req, u.role);
    if (u.disabled) throw bad('账号已停用');
    audit(req, '生成设密码链接', u.username);
    return { link: invite(u.id, u.ready ? RESET_TTL : INVITE_TTL) };
  }, 'admin');
  r.add('DELETE', '/api/admin/users/:id', ({ req, params }) => {
    if (Number(params.id) === req.user.id) throw bad('不能删除自己');
    guard(req, roleOf(Number(params.id)));
    audit(req, '删除账号', users.remove(Number(params.id)).username); prune();
    return { ok: true };
  }, 'admin');
}
