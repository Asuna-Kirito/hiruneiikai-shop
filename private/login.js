import { $, api, busy } from '/common.js';
$('#f').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  $('#err').textContent = '';
  busy($('.btn', f), () => api('POST', '/api/admin/login', { user: f.user.value, password: f.password.value })
    .then(() => location.replace('/admin' + location.hash)).catch((x) => { $('#err').textContent = x.message; }));
});
