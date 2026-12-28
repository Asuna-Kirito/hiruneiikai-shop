/* 我的账号：名字、邮箱、密码、登录设备 */
import { $, html, icon, put, when } from '/js/lib/dom.js';
import { busy, toast } from '/js/lib/ui.js';
import { api, ctx, fail, field, input, route, view } from '/admin/js/core.js';

const ua = (s) => (/iPhone|iPad/.test(s) ? '苹果手机或平板' : /Android/.test(s) ? '安卓手机' : /Mac/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows 电脑' : '其他设备') + (/MicroMessenger/.test(s) ? '，微信' : /Edg/.test(s) ? '，Edge' : /Chrome/.test(s) ? '，Chrome' : /Firefox/.test(s) ? '，Firefox' : /Safari/.test(s) ? '，Safari' : '');
export async function pageMe() {
  let r;
  try { r = await api('GET', '/api/admin/me'); } catch (e) { return fail(e); }
  if (route().a !== 'me') return;
  ctx.me = r.user;
  put(view, html`<div class="head"><h1>我的账号</h1><button class="btn soft sm" data-act="logout">${icon('exit')}退出</button></div><div class="duo"><section><h2>资料</h2><form id="mf">${field('登录名', html`<input value="${r.user.username}" disabled>`)}${field('名字', input('name', r.user.name, 'maxlength="20"'))}${field('邮箱', input('email', r.user.email, 'type="email" maxlength="100" autocomplete="email"'), '用来登录、找回密码')}<div id="ec"></div><button class="btn">保存</button></form></section>
    <section><h2>改密码</h2><form id="pf">${field('现在的密码', input('old', '', 'type="password" autocomplete="current-password" required'))}${field('新密码', input('password', '', 'type="password" autocomplete="new-password" minlength="8" required'), '至少 8 位。改完后其他设备会退出登录')}<button class="btn">改密码</button></form></section>
    <section><h2>登录中的设备</h2><ul class="kvs">${r.sessions.map((s) => html`<li><span>${ua(s.agent)}</span><span>${s.current ? '这台' : when(s.seenAt).slice(5)}</span></li>`)}</ul>${r.sessions.length > 1 && html`<button class="btn soft sm" data-act="kick" style="margin-top:12px">退出其他设备</button>`}</section></div>`);
  $('#mf').onsubmit = (e) => { e.preventDefault(); const f = e.target; busy($('.btn', f), async () => {
    try {
      if (f.code) { await api('POST', '/api/admin/me/email/code', { code: f.code.value }); toast('邮箱已绑定'); return pageMe(); }
      await api('PUT', '/api/admin/me', { name: f.name.value });
      const { done } = await api('PUT', '/api/admin/me/email', { email: f.email.value });
      if (done) { toast('已保存'); return pageMe(); }
      put($('#ec'), field('验证码', input('code', '', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code" required'), `已发到 ${f.email.value}，30 分钟内有效`)); f.code.focus();
    } catch (x) { fail(x); }
  }); };
  $('#pf').onsubmit = (e) => { e.preventDefault(); const f = e.target; busy($('.btn', f), () => api('PUT', '/api/admin/me/password', { old: f.old.value, password: f.password.value }).then(() => { toast('密码已改'); return pageMe(); }).catch(fail)); };
}
export const meActs = { kick: (b) => busy(b, () => api('POST', '/api/admin/me/kick', {}).then((r) => { toast(`已退出 ${r.kicked} 台`); return pageMe(); }).catch(fail)) };
