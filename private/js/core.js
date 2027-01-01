/* 后台公共件：请求、当前账号、表单小组件、右侧编辑面板 */
import { $, html, icon, put, raw, when } from '/js/lib/dom.js';
import { api as rawApi } from '/js/lib/api.js';
import { store } from '/js/lib/store.js';
import { ask, toast } from '/js/lib/ui.js';

export { rawApi };
export const api = async (...a) => { try { return await rawApi(...a); } catch (e) { if (e.status === 401) location.reload(); throw e; } };
/** 保存。body.seen 是打开编辑时的版本：这期间别人改过，就先问用谁的，不会悄悄盖掉 */
export async function save(url, body) {
  try { return await api('PUT', url, body); } catch (e) {
    if (e.code !== 'EDIT_CONFLICT') throw e;
    const mine = await ask({ title: `${e.who || '有人'}刚刚也改了这里`, body: `${e.at ? when(e.at).slice(5) + ' 保存的。' : ''}\n用你的：对方那次修改会被盖掉。\n看最新的：放弃你这次的修改，重新打开。`, ok: '用我的', cancel: '看最新的', danger: true });
    if (mine) { const { seen, ...rest } = body; return api('PUT', url, rest); }
    throw Object.assign(new Error('没有保存，打开看看最新内容'), { stale: true });
  }
}
export const fail = (e) => toast(e.message, true);
export const ctx = { me: null, site: {}, events: [], pending: 0, feedback: 0, menu() {} };
export const RANK = { staff: 1, lead: 2, admin: 3, super: 4 };
/** 摊主模式：管理员临时当场次负责人用，只看选好的那一场。只是换个界面，账号、权限、操作记录都还是自己的。记在这台设备上 */
export const stand = () => { const s = store.get('stand'); return s && RANK[ctx.me?.role] >= RANK.admin && s.who === ctx.me.id ? s : null; };
export const can = (role) => (stand() ? RANK.lead : RANK[ctx.me?.role]) >= RANK[role];
export const view = $('#view');
/** 筛选条件：去经营后台、去现场再回来，或者刷新，都还在。只在这个标签页里记，隔了半小时就不算 */
const kept = (() => { try { const x = JSON.parse(sessionStorage.getItem('stay')); return x && Date.now() - x.at < 18e5 ? x : {}; } catch { return {}; } })(), holds = [];
export const stay = (k, get, set) => { if (kept[k]) set(kept[k]); holds.push([k, get]); }, unstay = () => { holds.length = 0; }; // 退出登录：换个人来不该看到上一个人的筛选
addEventListener('pagehide', () => { try { sessionStorage.setItem('stay', JSON.stringify({ at: Date.now(), ...Object.fromEntries(holds.map(([k, get]) => [k, get()])) })); } catch { /* 存不了就算了 */ } });
export const route = () => { const [, a = 'orders', b = ''] = location.hash.replace(/^#/, '').split('/'); return { a, b }; };
export async function loadEvents() {
  const l = (await api('GET', '/api/admin/events')).events, s = stand(); ctx.events = s ? l.filter((e) => e.id === s.event) : l;
  if (s && !ctx.events.some((e) => !e.ended)) { store.del('stand'); store.set('standOver', s.name); location.hash = '#/orders'; location.reload(); } // 那一场结束了、删了：自己切回来
  return ctx.events;
}

/* ---------- 时间：一律按北京时间 ---------- */
export const DAY = 864e5, today = () => Math.floor((Date.now() + 288e5) / DAY) * DAY - 288e5;
export const dayText = (t) => new Date(t + 288e5).toISOString().slice(0, 10), dayStart = (v) => Date.parse(v + 'T00:00:00+08:00');
export const RANGES = { all: '不限时间', today: '今天', yest: '昨天', week: '近 7 天', month: '近 30 天', pick: '自选' };
/** 每次查询时现算，后台开过零点“今天”也不会停在昨天 */
export const span = (f) => ({ today: [today(), 0], yest: [today() - DAY, today()], week: [today() - 6 * DAY, 0], month: [today() - 29 * DAY, 0], pick: [f.from ? dayStart(f.from) : 0, f.to ? dayStart(f.to) + DAY : 0] })[f.range] || [0, 0];

/* ---------- 小组件 ---------- */
export const none = (t, act = '') => html`<div class="none"><img src="/img/halo.svg" alt=""><p>${t}</p>${act}</div>`;
export const sw = (name, on, text = '', attrs = '') => html`<label class="sw"><input type="checkbox" role="switch" name="${name}" ${raw(on ? 'checked' : '')} ${raw(attrs)} ${text ? '' : raw('aria-label="开关"')}>${text}</label>`;
export const opts = (l, v) => l.map(([k, n]) => html`<option value="${k}" ${raw(String(k) === String(v) ? 'selected' : '')}>${n}</option>`);
export const rangeBox = (f, keys) => html`<select data-r="range" aria-label="时间">${opts(keys.map((k) => [k, RANGES[k]]), f.range)}</select>${f.range === 'pick' && html`<input type="date" data-r="from" aria-label="从" value="${f.from}"><input type="date" data-r="to" aria-label="到" value="${f.to}">`}`;
export const eventBox = (v, all = '全部展会') => html`<select data-r="event" aria-label="展会">${opts([['', all], ...ctx.events.map((e) => [e.id, e.name + (e.ended ? '（已结束）' : '')])], v)}</select>`;
/** 一行输入。tip 写在下面，讲清楚填什么 */
export const field = (label, input, tip = '') => html`<label class="f">${label}${input}${tip && html`<small>${tip}</small>`}</label>`;
export const input = (name, value = '', attrs = '') => html`<input name="${name}" value="${value}" ${raw(attrs)}>`;
/** "12.5" -> 1250，按字符串换算，不经过浮点 */
export function cents(s) {
  const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(String(s).trim().replace('。', '.'));
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : NaN;
}

/**
 * 右侧编辑面板。draft 给了键名时，填到一半刷新或误关都能恢复。
 * setup(d, data, keep) 里绑定自己的控件；save(data, d) 返回 false 或抛错表示没存成
 */
export function panel({ title, data, draft = '', body, foot = '', setup, save, saveText = '保存', closed }) {
  document.querySelector('dialog.panel')?.close();
  const key = draft && 'draft:' + draft, saved = key && store.get(key), base = JSON.stringify(data);
  const p = saved || structuredClone(data), keep = () => { if (key) store.set(key, p); };
  const d = Object.assign(document.createElement('dialog'), { className: 'panel' });
  put(d, html`<header><h2>${title}</h2><button class="ico" data-k="x" aria-label="关闭">${icon('x')}</button></header><div class="panel-in">${body(p)}</div><footer>${foot}${save && html`<button class="btn" data-k="save">${saveText}</button>`}</footer>`);
  d.addEventListener('input', (e) => { const t = e.target; if (!t.name || !(t.name in p)) return; p[t.name] = t.type === 'checkbox' ? t.checked : t.value; keep(); });
  let busy = false;
  d.addEventListener('click', async (e) => {
    const k = e.target === d ? 'x' : e.target.closest('[data-k]')?.dataset.k;
    if (k === 'x') return d.close();
    if (k !== 'save' || busy) return;
    const b = $('[data-k=save]', d);
    busy = true; b.disabled = true; b.classList.add('busy');
    try { if (await save(p, d) !== false) { if (key) store.del(key); d.close('saved'); } } catch (x) { fail(x); if (x.stale) { if (key) store.del(key); d.close('stale'); } } finally { busy = false; b.disabled = false; b.classList.remove('busy'); }
  });
  d.addEventListener('close', () => { const stale = d.returnValue === 'stale', tip = $('.toast', d); d.remove(); if (tip) { document.body.append(tip); tip.showPopover?.(); } // “已保存”挂在编辑框里，框关了要留下来
    if (!$('dialog.panel')) closed?.(); /* 已经开了新的编辑框，就别把地址改走、连累它 */ dispatchEvent(new CustomEvent('panel-closed', { detail: stale })); });
  document.body.append(d); d.showModal();
  setup?.(d, p, keep);
  if (saved && JSON.stringify(saved) !== base) toast('已恢复上次没保存的内容', false, { label: '丢弃', run: () => { store.del(key); d.close(); panel({ title, data, draft, body, foot, setup, save, saveText, closed }); } });
  return d;
}
/** 页码：首尾、前后各一页，中间省略 */
export function pagerBox(page, pages, act) {
  if (pages < 2) return '';
  const l = [...new Set([1, page - 1, page, page + 1, pages])].filter((x) => x >= 1 && x <= pages).sort((a, b) => a - b), out = [];
  l.forEach((x, i) => { if (i && x - l[i - 1] === 2) out.push(x - 1); else if (i && x - l[i - 1] > 2) out.push(0); out.push(x); });
  return html`<nav class="pager" aria-label="页码"><button class="ico" data-act="${act}" data-p="${page - 1}" aria-label="上一页" ${raw(page <= 1 ? 'disabled' : '')}>${icon('left')}</button>${out.map((x) => (x ? html`<button class="num" data-act="${act}" data-p="${x}" ${raw(x === page ? 'aria-current="page"' : '')}>${x}</button>` : html`<i>…</i>`))}<button class="ico" data-act="${act}" data-p="${page + 1}" aria-label="下一页" ${raw(page >= pages ? 'disabled' : '')}>${icon('right')}</button></nav>`;
}
/** 居中的小窗 */
export function popup(cls, body) {
  const d = Object.assign(document.createElement('dialog'), { className: 'pop ' + cls });
  put(d, html`<button class="ico pop-x" aria-label="关闭">${icon('x')}</button><div class="pop-in">${body}</div>`);
  d.addEventListener('close', () => d.remove()); d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.pop-x')) d.close(); });
  document.body.append(d); d.showModal();
  return d;
}
/** 必填没填对时：光标跳过去，并说明原因 */
export function stop(d, where, msg) { const el = d.querySelector(/^\w+$/.test(where) ? `[name=${where}]` : where); el?.focus(); el?.scrollIntoView({ block: 'center' }); toast(msg, true); return false; }
