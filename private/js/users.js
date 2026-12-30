/* 账号：超级管理员管所有人；管理员只能管取货员和场次负责人。新建时随机生成密码，只显示这一次 */
import { $, html, icon, patch, put, raw, when } from '/js/lib/dom.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { api, can, ctx, dayText, fail, field, input, loadEvents, opts, panel, popup, route, stop, view } from '/admin/js/core.js';
import { ua } from '/admin/js/me.js';

const LOCAL = ['staff', 'lead'];
const ROLES = { staff: ['取货员', '查取件码、点取货。看不到邮箱和营业额'], lead: ['场次负责人', '自己那几场的订单、缺货、取消、库存、数据、导出。看不到别的场次'], admin: ['管理员', '全部场次的订单、商品、展会、主页、数据，也能开前两种账号'], super: ['超级管理员', '再加上管理员账号、邮箱服务、操作记录'] };
let list = []; const f = { q: '', role: '' };
export async function pageUsers(b) {
  try { [list] = await Promise.all([api('GET', '/api/admin/users').then((r) => r.users), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a !== 'users') return;
  draw();
  if (b) edit(b);
}
const evName = (id) => ctx.events.find((e) => e.id === id)?.name;
const expired = (u) => u.expiresOn && u.expiresOn < dayText(Date.now()), soon = (u) => u.expiresOn && !expired(u) && u.expiresOn <= dayText(Date.now() + 3 * 864e5);
/** 多久以前。只说个大概，不用算到秒 */
const ago = (t) => { const m = Math.floor((Date.now() - t) / 6e4); return m < 6 ? '刚刚' : m < 60 ? `${m} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : m < 43200 ? `${Math.floor(m / 1440)} 天前` : when(t).slice(0, 10); };
const stateOf = (u) => (u.disabled ? ['no', '已停用'] : expired(u) ? ['no', `${u.expiresOn} 到期了`] : u.online ? ['on', '在线'] : !u.ready ? ['', '还没设密码'] : u.seenAt ? ['', `${ago(u.seenAt)}来过`] : ['', '没登录过']);
const hide = (e) => e.replace(/^(.)(.*?)(.?)@/, (_, x, m, z) => `${x}${m ? '***' : ''}${z}@`);
/** 有人上线、离开时只更新这一页，正开着编辑框就先不动 */
export async function people() { if (route().a !== 'users' || route().b || $('dialog[open]')) return; try { list = (await api('GET', '/api/admin/users')).users; } catch { return; } if (route().a === 'users') draw(); }
function draw() {
  if (!$('#ulist')) { put(view, html`<div class="head"><h1>账号</h1><a class="btn sm" href="#/users/new">${icon('plus')}新增</a></div><div class="filters" id="uf"><input data-r="q" type="search" placeholder="名字、登录名" aria-label="搜索账号" value="${f.q}"><select data-r="role" aria-label="看哪些">${opts([['', '所有人'], ['on', '在线的'], ...Object.entries(ROLES).map(([k, [n]]) => [k, n]), ['off', '停用和到期的']], f.role)}</select><span class="mute" id="un"></span></div><div class="people" id="ulist"></div>`); $('#uf').oninput = (e) => { f[e.target.dataset.r] = e.target.value; draw(); }; }
  const k = f.q.trim().toLowerCase(), off = (u) => u.disabled || expired(u), l = list.filter((u) => (!k || (u.name + ' ' + u.username).toLowerCase().includes(k)) && (!f.role || (f.role === 'on' ? u.online : f.role === 'off' ? off(u) : u.role === f.role))).sort((a, b) => off(a) - off(b) || b.online - a.online), on = list.filter((u) => u.online).length, tired = list.filter(soon).length;
  put($('#un'), html`共 ${list.length} 个，在线 ${on}${tired > 0 && html`，<b class="bad">${tired} 个三天内到期</b>`}`);
  patch($('#ulist'), l.length ? html`${l.map((u) => { const [c, say] = stateOf(u), me = u.id === ctx.me.id; return html`<article class="box ${off(u) ? 'off' : ''}" data-id="${u.id}"><header><i class="lamp ${c}" aria-hidden="true"></i><b>${u.name || u.username}${me && html`<small>我</small>`}</b><em class="${u.role}">${ROLES[u.role][0]}</em></header>
    <p><span class="st-u ${c}">${say}</span>${u.devices > 0 && html`<button class="lnk" data-act="u-dev" data-id="${u.id}">${u.devices} 台设备登录着</button>`}</p>
    <p class="mute">${u.did ? `最近：${u.did.action}，${ago(u.did.at)}` : '还没做过什么'}${u.took > 0 && `　今天取货 ${u.took} 笔`}</p>${u.events && html`<p>${u.events.map(evName).filter(Boolean).join('、') || '没有指定展会'}</p>`}
    <p class="mute">登录名 <span class="sel">${u.username}</span>${u.email ? html`　${hide(u.email)}` : u.role !== 'staff' && '　没留找回邮箱'}${u.expiresOn && !expired(u) && html`<br><span class="${soon(u) ? 'bad' : ''}">用到 ${u.expiresOn}</span>`}</p>
    <footer><a class="btn soft sm" href="#/users/${u.id}">编辑</a>${!me && html`<button class="btn soft sm" data-act="u-more" data-id="${u.id}">${icon('more')}管理</button>`}</footer></article>`; })}` : html`<p class="mute">没有找到</p>`);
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
const find = (b) => list.find((x) => x.id === Number(b.dataset.id)), nameOf = (u) => u.name || u.username;
async function kick(u) { try { const { kicked } = await api('POST', `/api/admin/users/${u.id}/kick`, {}); toast(kicked ? `${nameOf(u)} 的 ${kicked} 台设备都退出了` : '本来就没登录着'); await pageUsers(); } catch (e) { fail(e); } }
export const userActs = {
  /** 登录着的设备：只写是什么设备、什么时候用过，不显示 IP */
  async 'u-dev'(b) {
    const u = find(b); let l; try { l = (await api('GET', `/api/admin/users/${u.id}/devices`)).devices; } catch (e) { return fail(e); }
    const d = popup('doc', html`<h2>${nameOf(u)} 登录着的设备</h2><ul class="kvs">${l.map((x) => html`<li><span>${ua(x.agent)}</span><span>${ago(x.seenAt)}用过</span></li>`)}</ul>${u.id !== ctx.me.id && html`<div class="why"><button class="btn soft" data-r="kick">全部退出</button></div>`}`); d.addEventListener('click', (e) => { if (e.target.closest('[data-r=kick]')) { d.close(); kick(u); } });
  },
  'u-more'(b) {
    const u = find(b), d = popup('doc', html`<h2>${nameOf(u)}</h2><div class="why stack">${u.devices > 0 && html`<button class="btn soft" data-r="kick">让 TA 下线，要重新登录</button>`}${!u.disabled && html`<button class="btn soft" data-r="pass">${icon('key')}重置密码</button>`}<button class="btn ${u.disabled ? '' : 'warn'}" data-r="off">${u.disabled ? '重新启用' : '停用，马上退出登录'}</button></div>`);
    d.addEventListener('click', async (e) => { const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return; d.close(); if (r === 'kick') return kick(u); if (r === 'pass') return userActs['u-link'](b); try { await api('PATCH', '/api/admin/users/' + u.id, { disabled: !u.disabled }); toast(u.disabled ? '可以登录了' : '已停用'); await pageUsers(); } catch (x) { fail(x); } });
  },
  'u-link'(b) {
    const u = list.find((x) => x.id === Number(b.dataset.id)), d = popup('doc', html`<h2>重置 ${u.name || u.username} 的密码</h2><p class="mute">对方会从所有设备退出登录。</p><div class="why stack"><button class="btn" data-r="pw">生成一个随机密码</button><button class="btn soft" data-r="link">给一条链接，让对方自己设</button></div>`);
    d.addEventListener('click', (e) => { const r = e.target.closest('[data-r]'); if (r) busy(r, async () => { try { if (r.dataset.r === 'pw') { const { password } = await api('POST', `/api/admin/users/${u.id}/password`, {}); d.close(); await pageUsers(); showPass(u, password); } else { const { link } = await api('POST', `/api/admin/users/${u.id}/link`, {}); d.close(); showLink(u, link); } } catch (x) { fail(x); } }); });
  },
};
