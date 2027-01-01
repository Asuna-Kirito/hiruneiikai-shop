/* 现场：开单、忙时开单、装箱、收摊。普通写法、不用框架，旧手机也快；断网时先记在本机 */
import { $, $$, html, put, raw } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { fonts, offline } from '/js/lib/load.js';
import { toast } from '/js/lib/ui.js';
import { ctx, fail, opts, RANK, rawApi } from '/admin/js/core.js';
import { boothActs, boothFresh } from '/admin/js/booth.js';
import { flush, lost, queued, read } from '/admin/js/away.js';
import { busy } from '/admin/js/field/busy.js';
import { pack } from '/admin/js/field/pack.js';
import { close } from '/admin/js/field/close.js';
import { send, waiting } from '/admin/js/field/queue.js';

/** 从哪来的就回哪去：网站后台、经营后台都有入口。刷新、切标签以后还记得 */
const from = new URLSearchParams(location.search).get('b'); if (from === 'a' || from === 'm') sessionStorage.fdBack = from;
const home = () => (sessionStorage.fdBack === 'm' && RANK[ctx.me?.role] >= RANK.lead ? '/manage' : '/admin');
export const fd = { event: 0, active: false, boss: () => RANK[ctx.me?.role] >= RANK.lead, sup: () => ctx.me?.role === 'super' };
const view = $('#view'), TABS = [['till', '开单', till], ['busy', '忙时开单', busy], ['pack', '装箱', pack], ['close', '收摊', close]];
const at = () => { const [a, b] = location.hash.slice(1).split('/'), t = TABS.find((x) => x[0] === a) || TABS[0]; return { tab: t, event: Number(b) || 0 }; };
function bar() {
  const { tab } = at(), n = queued() + waiting(), evs = ctx.events;
  put($('#menu'), html`<a class="fd-home" href="${home()}" data-back aria-label="返回"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></a>${evs.length > 1 ? html`<select id="fd-ev" aria-label="哪一场">${opts(evs.map((e) => [e.id, e.name + (e.ended ? '（已结束）' : '')]), fd.event)}</select>` : html`<b>${evs[0]?.name || '现场'}</b>`}<span class="fd-net ${n || !navigator.onLine ? 'on' : ''}">${n ? `${n} 笔等着同步` : navigator.onLine ? '' : '没有网'}</span>
    <div class="fd-tabs">${TABS.map((t) => html`<a href="#${t[0]}" ${raw(t === tab ? 'aria-current="page"' : '')}>${t[1]}</a>`)}</div>`);
}
/** 开单：和网站后台同一个开单窗口 */
function till() {
  put(view, html`<section class="fd-card fd-mid"><h1>开单</h1><p>点商品，选怎么收的款，一单就完了</p><button class="btn" id="fd-open">打开开单</button><a class="btn soft" href="#busy">人多的时候用忙时开单</a></section>`); $('#fd-open').onclick = () => boothActs['till-open'](); boothActs['till-open']();
}
/* 是从后台点进来的，就用浏览器的返回：停在刚才那一页、那个位置；直接打开的才跳首页 */
$('#menu').addEventListener('click', (e) => { if (!e.target.closest('[data-back]')) return; let ok = false; try { const r = new URL(document.referrer); ok = r.origin === location.origin && ['/admin', '/manage'].includes(r.pathname) && Number(sessionStorage.fdDeep || 0) >= 0; } catch { /* 没有来路 */ } if (ok) { e.preventDefault(); history.go(-1 - Number(sessionStorage.fdDeep || 0)); } });
if (performance.getEntriesByType('navigation')[0]?.type === 'navigate') sessionStorage.fdDeep = 0; addEventListener('hashchange', () => { const n = history.state?.fd; if (n === undefined) { sessionStorage.fdDeep = Number(sessionStorage.fdDeep || 0) + 1; history.replaceState({ fd: Number(sessionStorage.fdDeep) }, ''); } else sessionStorage.fdDeep = n; }); if (history.state?.fd === undefined) history.replaceState({ fd: 0 }, '');
let leave = null;
export function render() { if (!ctx.me) return; const { tab, event } = at(); if (event && ctx.events.some((e) => e.id === event)) fd.event = event; $$('dialog').forEach((d) => d.remove()); leave?.(); leave = null; bar(); scrollTo(0, 0); if (!ctx.events.length) return put(view, html`<section class="fd-card fd-mid"><h1>还没有展会</h1><p>先在网站后台建一场，或者找管理员分给你</p></section>`); leave = tab[2](view, fd) || null; }
addEventListener('hashchange', render); $('#menu').addEventListener('change', (e) => { if (e.target.id === 'fd-ev') { fd.event = Number(e.target.value); store.set('fdev', fd.event); const { tab } = at(); history.replaceState(null, '', '#' + tab[0]); render(); } });
addEventListener('fd-queue', bar); addEventListener('flushed', bar);
const sync = () => { if (!ctx.me) return; flush().catch(() => {}); send().finally(bar); };
addEventListener('online', sync); addEventListener('offline', bar); setInterval(() => { if (!document.hidden && queued() + waiting()) sync(); }, 15000);
let es = null; const live = () => { es?.close(); es = new EventSource('/api/admin/stream'); for (const k of ['order', 'catalog', 'erp']) es.addEventListener(k, () => { boothFresh(); dispatchEvent(new Event('fd-live')); }); };
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx.me) { sync(); dispatchEvent(new Event('fd-live')); } });

async function start() {
  try {
    const [me, evs] = await Promise.all([rawApi('GET', '/api/admin/erp/me'), rawApi('GET', '/api/admin/events')]), now = new Date(Date.now() + 288e5).toISOString().slice(0, 10), keepFor = (e) => !e.ended || (Date.parse(now) - Date.parse(e.endsOn || now)) < 30 * 864e5; // 结束了的留一个月：收摊常常是回家以后才做
    ctx.me = me.user; fd.active = me.active; ctx.events = evs.events.filter((e) => e.status !== 'off' && keepFor(e)); store.set('fdme', { me: me.user, active: me.active, events: ctx.events });
  } catch (e) {
    const o = store.get('fdme'); if (e.status === 401) return location.reload(); if (!lost(e) || !o) { fail(e); return void setTimeout(start, 5000); } ctx.me = o.me; fd.active = o.active; ctx.events = o.events; setTimeout(() => start(), 20000); // 没网：用上次存的先干活
  }
  const today = new Date(Date.now() + 288e5).toISOString().slice(0, 10), on = ctx.events.find((e) => e.startsOn && e.startsOn <= today && (e.endsOn || e.startsOn) >= today) || ctx.events.find((e) => e.id === store.get('fdev')) || ctx.events.find((e) => !e.ended) || ctx.events[0]; if (!ctx.events.some((e) => e.id === fd.event)) fd.event = on?.id || 0;
  if (!start.done) { start.done = true; render(); if (read().me?.id === ctx.me.id || waiting()) sync(); live(); fonts(); offline(); } else bar();
}
start(); void toast;
