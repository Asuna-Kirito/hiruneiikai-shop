import { $ } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { busy } from '/js/lib/ui.js';

const f = $('#f'), err = $('.err', f), token = location.hash.slice(1);
let verify = false, sentTo = ''; // 开了邮箱服务就要收验证码
const dead = (m) => { for (const x of f.elements) if (x.type !== 'hidden') x.hidden = true; $('#mail').hidden = true; $('#who').textContent = m; };
const say = (m, ok = false) => { err.classList.toggle('ok', ok); err.textContent = m; };
api('POST', '/api/admin/reset/check', { token }).then((r) => { $('#who').textContent = '登录名 ' + r.username; f.user.value = r.username; verify = r.mail; $('#mail').hidden = r.hasEmail; f.password.focus(); }, (x) => dead(x.message));
f.addEventListener('submit', (e) => {
  e.preventDefault();
  say('');
  if (f.password.value !== f.again.value) { say('两次输入不一样'); return f.again.select(); }
  const email = f.email.value.trim();
  busy($('.btn', f), async () => {
    try {
      if (email && verify && sentTo !== email) { await api('POST', '/api/admin/reset/email', { token, email }); sentTo = email; f.code.hidden = false; f.code.required = true; f.code.value = ''; f.code.focus(); return say('验证码已发到这个邮箱，填好再点保存', true); }
      await api('POST', '/api/admin/reset', { token, password: f.password.value, email, code: f.code.value });
      location.replace('/admin');
    } catch (x) { if (x.code === 'LINK_EXPIRED') dead(x.message); else say(x.message); }
  });
});
f.email.addEventListener('input', () => { if (!f.email.value.trim()) { f.code.hidden = true; f.code.required = false; } });
