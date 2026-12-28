/* 账号：超级管理员管所有人；管理员只能管取货员和场次负责人。新建时随机生成密码，只显示这一次 */
import { $, html, icon, put, raw, when } from '/js/lib/dom.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { api, can, ctx, dayText, fail, field, input, loadEvents, panel, popup, route, stop, view } from '/admin/js/core.js';

const LOCAL = ['staff', 'lead'];
const ROLES = { staff: ['取货员', '查取件码、点取货。看不到邮箱和营业额'], lead: ['场次负责人', '自己那几场的订单、缺货、取消、库存、数据、导出。看不到别的场次'], admin: ['管理员', '全部场次的订单、商品、展会、主页、数据，也能开前两种账号'], super: ['超级管理员', '再加上管理员账号、邮箱服务、操作记录'] };
let list = [];
export async function pageUsers(b) {
  try { [list] = await Promise.all([api('GET', '/api/admin/users').then((r) => r.users), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a !== 'users') return;
  draw();
  if (b) edit(b);
}
const evName = (id) => ctx.events.find((e) => e.id === id)?.name;
function draw() {
  put(view, html`<div class="head"><h1>账号</h1><a class="btn sm" href="#/users/new">${icon('plus')}新增</a></div><div class="people">${list.map((u) => html`<article class="box ${u.disabled ? 'off' : ''}"><header><b>${u.name || u.username}</b><em class="${u.role}">${ROLES[u.role][0]}</em></header>
    <p>登录名　<span class="sel">${u.username}</span>${u.email && html`<br><span class="sel">${u.email}</span>`}</p>${u.events && html`<p>${u.events.map(evName).filter(Boolean).join('、') || '没有指定展会'}</p>`}<p class="mute">${u.disabled ? '已停用' : u.expiresOn && u.expiresOn < dayText(Date.now()) ? `${u.expiresOn} 到期了` : !u.ready ? '还没设密码' : u.loginAt ? `上次登录 ${when(u.loginAt).slice(5)}` : '没登录过'}${u.expiresOn && u.expiresOn >= dayText(Date.now()) && `　用到 ${u.expiresOn}`}</p>
    <footer><a class="btn soft sm" href="#/users/${u.id}">编辑</a>${!u.disabled && u.id !== ctx.me.id && html`<button class="btn soft sm" data-act="u-link" data-id="${u.id}">${icon('key')}重置密码</button>`}</footer></article>`)}</div>`);
}
function edit(id) {
  const src = list.find((x) => x.id === Number(id)), self = src?.id === ctx.me.id;
  if (id !== 'new' && !src) return void (location.hash = '#/users');
  const evs = ctx.events.filter((e) => !e.ended || src?.events?.includes(e.id));
  panel({
    title: src ? '编辑账号' : '新增账号', data: src ? { username: src.username, name: src.name, email: src.email, role: src.role, events: src.events || [], expiresOn: src.expiresOn, disabled: src.disabled } : { username: '', name: '', email: '', role: 'staff', events: evs.length === 1 ? [evs[0].id] : [], expiresOn: '', disabled: false },
    body: (p) => html`<section class="part"><div class="f">权限${self && html`<small>自己的权限自己改不了，要由另一个超级管理员来改，免得把自己锁在外面。</small>`}<div class="roles">${Object.entries(ROLES).filter(([k]) => (self ? k === p.role : can('super') || LOCAL.includes(k))).map(([k, [n, t]]) => html`<label><input type="radio" name="role" value="${k}" ${raw(k === p.role ? 'checked' : '')} ${raw(self ? 'disabled' : '')}><span><b>${n}</b>${t}</span></label>`)}</div></div>
      <div class="f" id="uev"></div><div class="two">${field('登录名', input('username', p.username, 'maxlength="30" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="字母、数字"'))}${field('名字', input('name', p.name, 'maxlength="20" autocomplete="off"'))}</div>
      ${field('邮箱', input('email', p.email, 'type="email" maxlength="100" autocomplete="off"'), '选填。填了可以用邮箱登录，忘记密码也能自己找回')}${!self && field('用到哪天', input('expiresOn', p.expiresOn, 'type="date"'), '临时帮忙的填上，过了这天自动不能登录。留空为长期')}${src && !self && html`<label class="sw"><input type="checkbox" role="switch" name="disabled" ${raw(p.disabled ? 'checked' : '')}>停用这个账号</label>`}</section>`,
    foot: src && !self ? html`<button class="ico" data-k="del" aria-label="删除账号">${icon('trash')}</button>` : '',
    saveText: src ? '保存' : '新建',
    setup(d, p) {
      const show = () => put($('#uev', d), LOCAL.includes(p.role) ? html`负责哪几场${evs.length ? evs.map((e) => html`<label class="check"><input type="checkbox" data-e="${e.id}" ${raw(p.events.includes(e.id) ? 'checked' : '')}><b>${e.name}</b><span>${e.city}</span></label>`) : html`<p class="hint">还没有展会，先去建一场</p>`}` : '');
      show();
      d.addEventListener('change', (ev) => { const t = ev.target; if (t.name === 'role') { p.role = t.value; show(); } const x = Number(t.dataset.e); if (x) p.events = t.checked ? [...p.events, x] : p.events.filter((y) => y !== x); });
      d.addEventListener('click', async (ev) => {
        if (ev.target.closest('[data-k]')?.dataset.k !== 'del' || !(await ask({ title: `删除「${src.name || src.username}」？`, body: '会立刻被退出登录', ok: '删除', danger: true }))) return;
        try { await api('DELETE', '/api/admin/users/' + src.id); d.close(); toast('已删除'); pageUsers(); } catch (e) { fail(e); }
      });
    },
    async save(p, d) {
      if (!/^[\w.-]{2,30}$/.test(p.username.trim())) return stop(d, 'username', '登录名用 2 到 30 位字母、数字');
      if (LOCAL.includes(p.role) && !p.events.length) return stop(d, '#uev input', '至少要选一场展会');
      const r = await api(src ? 'PUT' : 'POST', '/api/admin/users' + (src ? '/' + src.id : ''), p);
      toast('已保存'); await pageUsers();
      if (r.password) setTimeout(() => showPass(r.user, r.password, r.link), 50);
    },
    closed: () => { if (route().a === 'users' && route().b) location.replace('#/users'); },
  });
}
/** 密码在库里只存哈希，关掉这个框就再也看不到了 */
function showPass(u, password, link) {
  const text = `后台 ${location.origin}/admin\n登录名 ${u.username}\n初始密码 ${password}`, url = link && location.origin + link.path;
  const d = popup('doc give-pop', html`<h2>发给 ${u.name || u.username}</h2><p class="mute">${link ? '两种选一种发就行，用了其中一种，另一种马上作废。' : ''}只显示这一次，关掉就看不到了。</p><section><h3>初始密码</h3><p class="give sel">${text}</p><button class="btn soft" data-c="pw">${icon('copy')}复制</button><small>对方登录后会提醒改成自己的，也可以不改</small></section>${link && html`<section><h3>设密码链接</h3><p class="give sel">${url}</p><button class="btn soft" data-c="url">${icon('copy')}复制</button><small>对方打开后直接设自己的密码，${link.minutes / 60} 小时内有效，只能用一次</small></section>`}`);
  d.addEventListener('click', (e) => { const c = e.target.closest('[data-c]')?.dataset.c; if (c) copy(c === 'pw' ? text : url, '已复制，发给对方就行'); });
}
async function showLink(u, link) {
  const url = location.origin + link.path;
  if (await ask({ title: '把链接发给对方', ok: '复制链接', cancel: '关闭', body: html`${u.name || u.username} 打开后自己设密码。${link.minutes >= 60 ? `${link.minutes / 60} 小时` : `${link.minutes} 分钟`}内有效，只能用一次。<br><span class="sel link-url">${url}</span>` })) copy(url, '链接已复制');
}
export const userActs = {
  'u-link'(b) {
    const u = list.find((x) => x.id === Number(b.dataset.id)), d = popup('doc', html`<h2>重置 ${u.name || u.username} 的密码</h2><p class="mute">对方会从所有设备退出登录。</p><div class="why stack"><button class="btn" data-r="pw">生成一个随机密码</button><button class="btn soft" data-r="link">给一条链接，让对方自己设</button></div>`);
    d.addEventListener('click', (e) => { const r = e.target.closest('[data-r]'); if (r) busy(r, async () => { try { if (r.dataset.r === 'pw') { const { password } = await api('POST', `/api/admin/users/${u.id}/password`, {}); d.close(); await pageUsers(); showPass(u, password); } else { const { link } = await api('POST', `/api/admin/users/${u.id}/link`, {}); d.close(); showLink(u, link); } } catch (x) { fail(x); } }); });
  },
};
