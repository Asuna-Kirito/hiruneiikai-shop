import { $ } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { busy } from '/js/lib/ui.js';


const f = $('#f'), g = $('#g'), swap = (on) => { g.hidden = !on; f.hidden = on; $('input', on ? g : f).focus(); };
f.addEventListener('submit', (e) => {
  e.preventDefault();
  $('.err', f).textContent = '';
  busy($('.btn', f), () => api('POST', '/api/admin/login', { user: f.user.value, password: f.password.value }).then(() => location.replace('/admin' + location.hash)).catch((x) => {
    $('.err', f).textContent = x.message + (x.retryAfter ? `，${Math.ceil(x.retryAfter / 60)} 分钟后再试` : '');
    f.password.select();
  }));
});
if (sessionStorage.said) { const e = $('.err', f); e.classList.add('ok'); e.textContent = sessionStorage.said; delete sessionStorage.said; f.addEventListener('submit', () => e.classList.remove('ok'), { once: true }); }
$('#lost').onclick = () => swap(true);
$('#back').onclick = () => swap(false);
g.addEventListener('submit', (e) => {
  e.preventDefault();
  const err = $('.err', g);
  err.textContent = '';
  busy($('.btn', g), () => api('POST', '/api/admin/forgot', { email: g.email.value }).then((r) => {
    err.classList.toggle('ok', r.mail);
    err.textContent = r.mail ? '如果这个邮箱绑定过账号，链接已经发过去了' : '还没开通邮箱服务。找超级管理员在「账号」里点「重设密码」，会给你一条链接。';
  }).catch((x) => { err.classList.remove('ok'); err.textContent = x.message; }));
});
