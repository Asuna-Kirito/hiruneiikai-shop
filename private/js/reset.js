import { $ } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { busy } from '/js/lib/ui.js';
import { backdrop } from '/js/lib/backdrop.js';

backdrop($('#paper'));
const f = $('#f'), err = $('.err', f), token = location.hash.slice(1);
const dead = (m) => { for (const x of f.elements) if (x.type !== 'hidden') x.hidden = true; $('#who').textContent = m; };
api('POST', '/api/admin/reset/check', { token }).then((r) => { $('#who').textContent = '登录名 ' + r.username; f.user.value = r.username; f.password.focus(); }, (x) => dead(x.message));
f.addEventListener('submit', (e) => {
  e.preventDefault();
  err.textContent = '';
  if (f.password.value !== f.again.value) { err.textContent = '两次输入不一样'; return f.again.select(); }
  busy($('.btn', f), () => api('POST', '/api/admin/reset', { token, password: f.password.value }).then(() => location.replace('/admin')).catch((x) => { if (x.code === 'LINK_EXPIRED') dead(x.message); else err.textContent = x.message; }));
});
