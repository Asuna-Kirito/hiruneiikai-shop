/* 经营后台公共件：请求、当前账号、实时刷新、格式、提示、确认 */
import { onBeforeUnmount, reactive, ref, shallowReactive, watch } from 'vue';

export const E = '/api/admin/erp';
/** 哪些编辑框里填了东西还没存 */
export const filling = new Set();
export const app = reactive({ me: null, on: false, opened: 0, active: false, started: false, paused: false, locked: '', status: null, route: { page: '', id: '' }, online: true });
const RANK = { staff: 1, lead: 2, admin: 3, super: 4 };
export const can = (role) => RANK[app.me?.role] >= RANK[role];
/** 防重号：一次填表一个，网慢重发、连点两下都只算一次 */
export const key = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/* ---------- 请求 ---------- */
export async function api(method, url, body, raw = false) {
  const u = url.startsWith('/api/') ? url : E + url; let r, j;
  for (let i = 0; ; i++) { // 读的遇到断网、5xx 再试两次；写的不偷偷重发
    try { r = await fetch(u, { method, headers: body && !raw ? { 'Content-Type': 'application/json' } : {}, body: raw ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(raw ? 300000 : 40000) }); j = await r.json().catch(() => null); app.online = true; if (r.status < 500 || method !== 'GET' || i > 1) break; } catch { if (method !== 'GET' || i > 1) { app.online = false; throw Object.assign(new Error('网络不通'), { code: 'NETWORK' }); } }
    await new Promise((ok) => setTimeout(ok, 500 * 2 ** i));
  }
  if (r.status === 401) { location.reload(); await new Promise(() => {}); }
  if (!r.ok || !j) throw Object.assign(new Error(j?.error?.message || '服务器没响应'), j?.error, { status: r.status }); return j;
}
export const get = (u) => api('GET', u), post = (u, b = {}) => api('POST', u, b), put = (u, b = {}) => api('PUT', u, b), del = (u) => api('DELETE', u);

/* ---------- 提示、确认 ---------- */
export const toasts = reactive([]);
export function toast(text, err = false, act = null) { const t = { id: key(), text, err, act }; toasts.push(t); if (toasts.length > 3) toasts.shift(); setTimeout(() => shut(t), err || act ? 5000 : 2200); }
export const shut = (t) => { const i = toasts.findIndex((x) => x.id === t.id); if (i >= 0) toasts.splice(i, 1); };
export const fail = (e) => toast(e.message, true);
export const asking = ref(null);
export const ask = (title, body = '', { ok = '确定', danger = false, cancel = '返回' } = {}) => new Promise((done) => { asking.value = { title, body, ok, danger, cancel, done(v) { asking.value = null; done(v); } }; });
/** 按钮：点了转圈，出错弹提示，不会连点两次 */
export function useBusy() { const busy = ref(false); return [busy, async (fn) => { if (busy.value) return; busy.value = true; try { return await fn(); } catch (e) { fail(e); return undefined; } finally { busy.value = false; } }]; }

/* ---------- 格式：钱都是整数的分；时间按北京时间 ---------- */
export const DAY = 864e5, dayOf = (t = Date.now()) => new Date(t + 288e5).toISOString().slice(0, 10), plus = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10), today = () => dayOf();
export const yuan = (c, sign = false) => (c === null || c === undefined ? '–' : (c < 0 ? '−' : sign && c > 0 ? '+' : '') + '¥' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const brief = (c) => (c === null || c === undefined ? '–' : Math.abs(c) >= 1e8 ? (c < 0 ? '−' : '') + '¥' + (Math.abs(c) / 1e6).toFixed(1) + ' 万' : yuan(c).replace(/\.00$/, ''));
export const pct = (v) => (v === null || v === undefined ? '–' : (v * 100).toFixed(1) + '%'), text = (c) => (c === null || c === undefined || c === '' ? '' : (c / 100).toString());
/** "12.5" → 1250。按字符串换算，不经过浮点；填错返回 NaN，空的返回 null */
export function cents(s) { const v = String(s ?? '').trim().replace('。', '.').replace(/[¥,，]/g, ''); if (!v) return null; const m = /^(-?)(\d{1,8})(?:\.(\d{1,2}))?$/.exec(v); return m ? (m[1] ? -1 : 1) * (Number(m[2]) * 100 + Number((m[3] || '').padEnd(2, '0'))) : NaN; }
/** 必填、填错就停下来说清楚 */
export function money(s, name = '金额', { need = true, zero = false } = {}) { const n = cents(s); if (n === null) { if (need) throw new Error(`填一下${name}`); return null; } if (Number.isNaN(n)) throw new Error(`${name}填一个数，例如 30 或 12.5`); if (!zero && need && n <= 0) throw new Error(`${name}要大于 0`); return n; }
export const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? '刚刚' : s < 3600 ? `${Math.floor(s / 60)} 分钟前` : s < 86400 ? `${Math.floor(s / 3600)} 小时前` : s < 86400 * 7 ? `${Math.floor(s / 86400)} 天前` : dayOf(t); };
export const time = (t) => new Date(t + 288e5).toISOString().slice(5, 16).replace('T', ' '), md = (d) => (d ? `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8))} 日` : ''), full = (i) => i.name + (i.spec ? ' ' + i.spec : ''), pic = (u) => (u?.startsWith('/uploads/') ? '/uploads/s/' + u.slice(9) : u);

/* ---------- 名单：展会、人、货品……用到才取，别处改了跟着刷新 ---------- */
export const lists = shallowReactive({ events: [], people: [], items: [], places: [], accounts: [], projects: [], terms: [] }); const loading = new Map();
const FROM = { events: ['/events', 'events'], people: ['/people', 'people'], items: ['/stock', 'items'], places: ['/places', 'places'], accounts: ['/accounts', 'accounts'], projects: ['/projects', 'projects'], terms: ['/terms', 'terms'] };
export function need(...names) { return Promise.all(names.map((n) => { if (!loading.has(n)) loading.set(n, get(FROM[n][0]).then((r) => { lists[n] = r[FROM[n][1]]; if (n === 'items') lists.places = r.places; }).catch((e) => { loading.delete(n); throw e; })); return loading.get(n); })); }
export const again = (...names) => { const l = names.length ? names : [...loading.keys()]; for (const n of l) loading.delete(n); return need(...l.filter((n) => lists[n].length || names.length)); };
const named = (l, id, no = '') => lists[l].find((x) => x.id === id)?.name || no;
export const eventName = (id) => (id ? named('events', id, '已删除的展会') : ''), person = (id) => (id ? named('people', id, '–') : ''), place = (id) => (id ? named('places', id, '–') : ''), projectName = (id) => (id ? named('projects', id, '') : ''), accountName = (id) => (id ? named('accounts', id, '–') : '');

/* ---------- 实时刷新：另一边（网站后台、别的手机）动了什么，这里马上跟着变 ---------- */
const hears = new Set(); let es = null, timer = 0, was = 0;
const shout = (kind) => { if (document.hidden) { was = 1; return; } clearTimeout(timer); timer = setTimeout(() => { loading.clear(); for (const fn of [...hears]) fn(kind); }, 350); };
export function listen() {
  es?.close(); es = new EventSource('/api/admin/stream'); let first = true; es.onopen = () => { app.online = true; if (!first) shout('back'); first = false; }; es.onerror = () => { app.online = navigator.onLine; }; for (const k of ['erp', 'order', 'catalog']) es.addEventListener(k, () => shout(k)); es.addEventListener('import', (e) => { const d = JSON.parse(e.data); progress[d.id] = d; }); // 断过又连上：重新取一遍最新的
}
export const progress = reactive({});
document.addEventListener('visibilitychange', () => { if (!document.hidden && was) { was = 0; shout('back'); } });
/** 页面用：进来取一次，之后跟着刷新。返回 { data, loading, load } */
export function useLive(fn, { on = ['erp', 'order', 'catalog', 'back'] } = {}) {
  const data = ref(null), loading1 = ref(true); let seq = 0, gone = false; const load = async () => { const my = ++seq; try { const r = await fn(); if (my === seq && !gone) data.value = r; } catch (e) { if (my === seq && !gone) fail(e); } finally { if (my === seq) loading1.value = false; } }, hear = (k) => on.includes(k) && load(); hears.add(hear); onBeforeUnmount(() => { gone = true; hears.delete(hear); }); load(); return { data, loading: loading1, load };
}
/* ---------- 发票：有票、没票、不用票 ---------- */
export function usePaper(kind) { const p = ref(null), take = (r) => { p.value = { have: new Set(r.have[kind]), no: new Set(r.no[kind]) }; }, load = () => (can('super') ? get('/paper').then(take).catch(() => {}) : null); load(); const of = (id) => (!p.value ? '' : p.value.have.has(id) ? 'have' : p.value.no.has(id) ? 'no' : 'miss'); return { of, load, async flip(id) { const s = of(id); if (s === 'have') return toast('发票在这一笔的附件里'); try { take(await put('/paper', { kind, id, no: s !== 'no' })); } catch (e) { fail(e); } } }; }
export const PAPER = { have: ['有票', 'ok'], miss: ['没票', 'warn'], no: ['不用票', ''] };
/* ---------- 地址 ---------- */
export const go = (p) => { location.hash = '#/' + p; };
/** 筛选条件、滚到哪：切去别的页、去网站后台再回来、刷新，都还在。只在这个标签页里记，隔了半小时就不算 */
const held = (() => { try { const x = JSON.parse(sessionStorage.getItem('erp:stay')); return x && Date.now() - x.at < 18e5 ? x : {}; } catch { return {}; } })(), memo = new Map(held.memo); export const places = new Map(held.places);
export const stay = (k, d) => { const r = ref(memo.has(k) ? memo.get(k) : d); watch(r, (v) => memo.set(k, v), { deep: true }); return r; };
export const unstay = () => { memo.clear(); places.clear(); app.route.page = ''; };
addEventListener('pagehide', () => { if (app.route.page) places.set(app.route.page, scrollY); try { sessionStorage.setItem('erp:stay', JSON.stringify({ at: Date.now(), memo: [...memo], places: [...places] })); } catch { /* 存不了就算了 */ } });
export const param = () => new URLSearchParams(location.hash.split('?')[1] || '');
/** Element Plus 的样式：第一次用到时取 */
let styled = null; export const elCss = () => (styled ??= new Promise((ok) => { const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: document.getElementById('app').dataset.el }); l.onload = l.onerror = ok; document.head.prepend(l); }));
/** 记在这台设备上的小设置 */
export const keep = { get(k, d) { try { return JSON.parse(localStorage.getItem('erp:' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('erp:' + k, JSON.stringify(v)); } catch { /* 存不了就算了 */ } } };
export const CAT = { sale: '卖货', agent: '代卖分给货主', refund: '退款', post_in: '收的邮费', claim: '快递赔款', other: '其他收入', spend: '摊位、路费等', draft: '稿费', sample: '打样', wage: '代摆工钱', fee: '手续费、抽成', royalty: '销量分成', post: '快递费', pack: '包材', share: '合伙分成', diff: '对账差额', buy: '货款', due: '收付欠款', move: '转账', own: '自己垫、拿走', open: '开账', wait: '待付稿费打样', prepaid: '跨月分摊' };
export const OUT = { gift: '无料、送人', bonus: '特典', sample: '样品', own: '自留', lost: '丢了', broken: '坏了', unpaid: '没收到钱', used: '用掉了' };
export const REASON = { ...OUT, sale: '卖出', back: '退货', fill: '对上批次', recost: '成本补差', in: '入库', open: '开账', move: '调拨', count: '盘点', resend: '补寄', return: '还货主' };
export const STAGE = { idea: '想法', draft: '约稿', sample: '打样', mass: '大货', done: '完成', stop: '停了' };
export const PEOPLE = { factory: '工厂', artist: '画师', owner: '代卖方', shop: '寄售店', helper: '代摆', client: '批发客户', partner: '合伙人', other: '其他' };
export const CHANNEL = { show: '展会', taobao: '淘宝', pdd: '拼多多', other: '其他网店', consign: '寄售', whole: '批发', hand: '零散卖出', direct: '直发' };
export const KIND = { in: '入库', pack: '装箱', move: '调拨', out: '送出报损', count: '盘点', sale: '手工卖出', close: '收摊' };
export const OP = { sale: '开单', undo: '撤销', open: '开账', in: '入库', pack: '装箱', move: '调拨', out: '送出报损', count: '盘点', gift: '送出', close: '收摊', bank: '现金拿回', back: '剩货退回', float: '备用零钱', order: '订货', recost: '成本重算', pay: '收付款', transfer: '转账', own: '自己垫、拿走', adjust: '核对余额', spend: '费用', online: '网店卖出', payout: '平台到账', ship: '发货', after: '售后', sheet: '结算单', invest: '出资', bill: '账单补记', return: '还货主', deposit: '收定金', owe: '记欠款', writeoff: '核销' };
export async function copyText(s) { try { await navigator.clipboard.writeText(s); toast('复制了'); } catch { toast('这里不让自动复制，手动选中复制', true); } }
