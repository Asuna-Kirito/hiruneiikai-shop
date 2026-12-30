/* 我的账号：名字、邮箱、密码、登录设备 */
import { $, html, icon, put, when } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { store } from '/js/lib/store.js';
import { api, ctx, fail, field, input, popup, rawApi, route, view } from '/admin/js/core.js';

/** 找回密码用的邮箱：填 → 收验证码 → 绑上。没开邮箱服务时直接记下。改密码、换初始密码、提醒框都用它 */
export const mailField = (tip = '') => html`<div class="mf-mail">${field('找回密码用的邮箱', input('email', '', 'type="email" maxlength="100" autocomplete="email" placeholder="忘记密码时，重设链接发到这里"'), tip || '强烈建议填。也能用它登录')}<div data-code></div></div>`;
/** 表单提交时先调它。返回 true 是可以接着往下走，false 是停在这里等填验证码 */
export async function bindMail(f, call = api) {
  const mail = f.email?.value.trim();
  if (!f.email) return true;
  if (!mail) return ask({ title: '不填邮箱？', body: '以后忘了密码，只能找超级管理员重置。要是你就是唯一的超级管理员，得到服务器上去改。', ok: '先不填', cancel: '去填上' }).then((skip) => { if (!skip) f.email.focus(); return skip; });
  if (f.dataset.bound === mail) return true; // 邮箱已经绑好了，只是后面那步没成
  if (f.code && f.code.dataset.for === mail) { await call('POST', '/api/admin/me/email/code', { code: f.code.value }); f.dataset.bound = mail; return true; }
  const { done } = await call('PUT', '/api/admin/me/email', { email: mail });
  if (done) return true;
  put($('[data-code]', f), field('验证码', input('code', '', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code" required'), `已发到 ${mail}，30 分钟内有效。填好再点一次按钮`)); f.code.dataset.for = mail; f.code.focus();
  return false;
}
export const ua = (s) => (/iPhone|iPad/.test(s) ? '苹果手机或平板' : /Android/.test(s) ? '安卓手机' : /Mac/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows 电脑' : '其他设备') + (/MicroMessenger/.test(s) ? '，微信' : /Edg/.test(s) ? '，Edge' : /Chrome/.test(s) ? '，Chrome' : /Firefox/.test(s) ? '，Firefox' : /Safari/.test(s) ? '，Safari' : '');
export async function pageMe() {
  let r;
  try { r = await api('GET', '/api/admin/me'); } catch (e) { return fail(e); }
  if (route().a !== 'me') return;
  ctx.me = r.user;
  put(view, html`<div class="head"><h1>我的账号</h1><button class="btn soft sm" data-act="logout">${icon('exit')}退出</button></div><div class="duo"><section><h2>资料</h2><form id="mf">${field('登录名', input('username', r.user.username, 'maxlength="30" autocomplete="username" autocapitalize="off" spellcheck="false" required'), '字母、数字，登录时用')}${field('名字', input('name', r.user.name, 'maxlength="20"'))}${field('邮箱', input('email', r.user.email, 'type="email" maxlength="100" autocomplete="email"'), r.user.email ? '用来登录、找回密码' : '还没填。用来登录、找回密码，忘了密码全靠它')}<div id="ep"></div><div id="ec"></div><button class="btn">保存</button></form></section>
    <section><h2>改密码</h2><form id="pf"><div id="po">${field('现在的密码', input('old', '', 'type="password" autocomplete="current-password" required'))}<button type="button" class="lost" id="pl">忘了现在的密码</button></div>${field('新密码', input('password', '', 'type="password" autocomplete="new-password" minlength="8" required'), '至少 8 位。改完后其他设备会退出登录')}${!r.user.email && mailField()}<button class="btn">改密码</button></form></section>
    <section><h2>新订单提醒</h2><p class="mute">手机息屏也能弹出来，每台设备各开各的</p><button class="btn soft sm" data-act="alerts" style="margin-top:12px">${icon('bell')}设置提醒</button></section>
    <section><h2>登录中的设备</h2><ul class="kvs">${r.sessions.map((s) => html`<li><span>${ua(s.agent)}</span><span>${s.current ? '这台' : when(s.seenAt).slice(5)}</span></li>`)}</ul>${r.sessions.length > 1 && html`<button class="btn soft sm" data-act="kick" style="margin-top:12px">退出其他设备</button>`}</section></div>`);
  /* 换掉已经绑好的邮箱，要先输现在的密码 */
  $('#mf [name=email]').oninput = (e) => { const need = !!r.user.email && e.target.value.trim().toLowerCase() !== r.user.email, on = !!$('#ep input'); if (need !== on) put($('#ep'), need && field('现在的密码', input('password', '', 'type="password" autocomplete="current-password" required'), '换邮箱要确认是你本人')); };
  $('#pl').onclick = (e) => busy(e.currentTarget, async () => {
    if (!r.user.email || !r.mail) return void popup('doc', html`<h2>忘了现在的密码</h2>${!r.user.email ? html`<p>你还没绑邮箱，收不了验证码。</p>` : html`<p>网站还没开通邮箱服务，发不了验证码。</p>`}<p class="mute">${r.user.role === 'super' ? '请另一位超级管理员在「账号」里给你重置。只有你一个的话，在服务器上运行 sudo shop-update --reset-password' : '请超级管理员在「账号」里给你重置密码。'}</p>`);
    try { await api('POST', '/api/admin/me/password/code', {}); } catch (x) { return fail(x); }
    put($('#po'), html`${field('验证码', input('code', '', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code" required'), `已发到 ${r.user.email}，30 分钟内有效`)}<button type="button" class="lost" id="pb">想起来了，用现在的密码</button>`); $('#pf [name=code]').focus(); $('#pb').onclick = () => pageMe();
  });
  $('#mf').onsubmit = (e) => { e.preventDefault(); const f = e.target; busy($('.btn', f), async () => {
    try {
      if (f.code) { await api('POST', '/api/admin/me/email/code', { code: f.code.value }); toast('邮箱已绑定'); return pageMe(); }
      await api('PUT', '/api/admin/me', { username: f.username.value.trim(), name: f.name.value });
      const { done } = await api('PUT', '/api/admin/me/email', { email: f.email.value, password: f.password?.value });
      if (done) { toast('已保存'); return pageMe(); }
      put($('#ec'), field('验证码', input('code', '', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code" required'), `已发到 ${f.email.value}，30 分钟内有效`)); f.code.focus();
    } catch (x) { fail(x); }
  }); };
  $('#pf').onsubmit = (e) => { e.preventDefault(); const f = e.target; busy($('.btn', f), async () => { try { if (!(await bindMail(f))) return; await api('PUT', '/api/admin/me/password', { ...(f.code && !f.old ? { code: f.code.value } : { old: f.old.value }), password: f.password.value }); toast('密码已改，其他设备都退出了'); await pageMe(); } catch (x) { fail(x); } }); };
}
/** 初始密码：不改完什么都做不了，改完用新密码重新登录 */
export function forceChange(user) {
  document.body.classList.add('locked');
  put(view, html`<div class="must"><form class="box" id="mc"><h1>先换掉初始密码</h1><p class="hint">现在用的是安装时生成的密码。换成只有你知道的，再用新密码登录。</p><input name="user" value="${user.username}" autocomplete="username" hidden>${field('现在的密码', input('old', '', 'type="password" autocomplete="current-password" required'))}${field('新密码', input('password', '', 'type="password" autocomplete="new-password" minlength="8" required'), '至少 8 位，不要和别的网站一样')}${field('再输一遍', input('again', '', 'type="password" autocomplete="new-password" minlength="8" required'))}${!user.email && mailField()}<p class="err" role="alert"></p><button class="btn">换密码</button><button type="button" class="lost" id="mx">退出</button></form></div>`);
  const f = $('#mc'), err = $('.err', f); f.old.focus();
  $('#mx').onclick = () => rawApi('POST', '/api/admin/logout', {}).finally(() => location.reload());
  f.onsubmit = (e) => { e.preventDefault(); err.textContent = ''; if (f.password.value !== f.again.value) { err.textContent = '两次输入不一样'; return f.again.select(); } busy($('.btn', f), async () => { try { if (!(await bindMail(f, rawApi))) return; await rawApi('PUT', '/api/admin/me/password', { old: f.old.value, password: f.password.value }); sessionStorage.said = '密码换好了，用新密码登录'; location.replace('/admin'); } catch (x) { err.textContent = x.message; } }); };
}
/** 登录后还没有找回邮箱的，提醒填上。点了“以后再说”，这台设备七天内不再问 */
export function askMail() {
  if (ctx.me.email || $('dialog[open]') || Date.now() - store.get('noMail', 0) < 7 * 864e5) return;
  const d = popup('doc ask-mail', html`<h2>留一个找回密码的邮箱</h2><p class="mute">忘记密码时，重设链接会发到这里。不填的话，只能找超级管理员重置。</p><form>${field('邮箱', input('email', '', 'type="email" maxlength="100" autocomplete="email" required'))}<div data-code></div><button class="btn">保存</button><button type="button" class="lost" data-n>以后再说</button></form>`), f = $('form', d);
  f.email.focus();
  $('[data-n]', d).onclick = () => { store.set('noMail', Date.now()); d.close(); };
  f.onsubmit = (e) => { e.preventDefault(); busy($('.btn', f), async () => { try { if (!(await bindMail(f))) return; ctx.me.email = f.email.value.trim(); d.close(); toast('邮箱已绑定'); if (route().a === 'me') pageMe(); } catch (x) { fail(x); } }); };
}
/** 别人给的随机密码：提醒一次，改不改都行，以后不再弹 */
export function nudge() {
  const d = popup('doc', html`<h2>要不要换个自己的密码？</h2><p class="mute">现在用的是别人发给你的随机密码。换成自己的更安全，不换也能用，以后可以在「我的」里改。</p><div class="why stack"><button class="btn" data-n="1">现在换</button><button class="btn soft" data-n="">不用，先用着</button></div>`);
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) { d.close(); if (b.dataset.n) location.hash = '#/me'; } });
  d.addEventListener('close', () => api('POST', '/api/admin/me/nudged', {}).catch(() => {})); // 不接着弹留邮箱的框，下次登录再问
}
export const meActs = { kick: (b) => busy(b, () => api('POST', '/api/admin/me/kick', {}).then((r) => { toast(`已退出 ${r.kicked} 台`); return pageMe(); }).catch(fail)) };
