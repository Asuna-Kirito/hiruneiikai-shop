/* 公告的整理和样式，主页那一栏和「全部公告」页共用 */
import { html, icon, when } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { article } from '/js/lib/article.js';
import { dayTable, eventDays, oneDay, shortDate, todayText } from '/js/lib/goods.js';
import { pic } from '/js/lib/ui.js';
import { lang, t, tx } from '/js/lib/i18n.js';

const TONE = ['pink', 'blue', 'gold', 'violet'];
export const tone = (x) => ({ 发售: 'pink', 展会: 'blue', 参展: 'blue', 更新: 'gold', 维护: 'violet' })[x] || TONE[[...x].reduce((n, c) => n + c.charCodeAt(0), 0) % 4];
/** 目录由服务器排好：置顶的在最前，其余新的在前。每场展会都有自己的一条，时间地点跟着展会走 */
export const collect = (block) => block?.items || [];
/** 排在哪一年下面：和服务器排序用同一个日子，更新过的按更新那天，写到以后的按今天，结束了的展会不算更新 */
export const yearOf = (n) => { const now = todayText(), d = n.date > now ? now : n.date || '', b = n.at && !(n.event?.endsOn && n.event.endsOn < now) ? new Date(n.at + 288e5).toISOString().slice(0, 10) : ''; return (b > d ? b : d).slice(0, 4); };
/** 标题后面的进度标签：自己标的优先；展会没标就按日期算，结束了的不会还写着“进行中” */
export function stateOf(n) {
  const e = n.event, d = todayText(), over = !!e?.endsOn && e.endsOn < d, s = n.state && !(over && ['soon', 'on', 'changed'].includes(n.state)) ? n.state : !e?.startsOn ? '' : over ? 'done' : d < e.startsOn ? 'soon' : 'on';
  return s && [s, { soon: t('未开始'), on: t('进行中'), done: e ? t('已结束') : t('已完成'), changed: t('有调整'), delayed: t('延期'), off: t('已取消') }[s]];
}
export const mark = (n) => { const s = stateOf(n); return s && html`<small class="prog prog-${s[0]}">${s[1]}</small>`; };
/** 还挂着的快讯：七天内标的，事情完了、展会结束了就不再闪 */
export const hot = (n) => n.flash > Date.now() - 7 * 864e5 && stateOf(n)?.[0] !== 'done';
export const siren = (n) => hot(n) && html`<u class="siren" aria-label="${t('快讯')}">BREAKING</u>`;
/** 右边的日期。快开的展会写哪天开；更新过的写最近一次更新的日子 */
export const stamp = (n, soon = false) => { if (soon && n.near) return html`<time class="at">${eventDays(n.event)}</time>`; const d = n.at ? new Date(n.at + 288e5).toISOString().slice(0, 10) : ''; return d > n.date ? html`<time>${shortDate(d)} ${t('更新')}</time>` : html`<time>${shortDate(n.date)}</time>`; };
export const label = (n) => (n.tag ? html`<i class="${tone(n.tag)}">${tx(n.tag)}</i>` : html`<i></i>`);

/* 正文点开才取，取过的留着 */
const got = new Map();
export const forget = () => got.clear();
export async function body(n) {
  if (!n.more) return;
  if (!got.has(n.id)) got.set(n.id, await api('GET', `/api/posts/${n.id}?lang=${lang}`));
}
/** 展会公告最上面的一块：日期、时间、地点、摊位，每天不一样的一天一行 */
export function facts(e) {
  const same = !e.days?.length, l = [[t('日期'), eventDays(e) || t('待定')], [t('时间'), same && tx(e.hours)], [t('地点'), [e.city, same && e.place].filter(Boolean).map(tx).join(' ')], [t('摊位'), same && tx(e.booth)]];
  return html`<div class="facts"><dl>${l.map(([k, v]) => v && html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>${dayTable(e)}${e.note && html`<p class="pre">${tx(e.note)}</p>`}</div>`;
}
/** 参展公告的正文。自动生成的、套模板的、点开来改的，都是这一份，只在这里写一次 */
export function eventDoc(e, T = (s) => s) {
  const p = (...c) => ({ type: 'paragraph', content: c.map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x)) }), h = (s) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: s }] });
  return { type: 'doc', content: [p(T('欢迎来摊位玩。时间、地点、摊位号看上面。')), ...(e.place && !e.days?.some((d) => d.place) ? [{ type: 'place', attrs: { name: e.place, address: '', city: e.city || '' } }] : []), ...(e.shut || e.accepting === false ? [] : [h(T('怎么取货')), p(T('可以先在网站下单，到摊位报四位取件码，付款取货。'))])] };
}
const past = (n) => (n.event.endsOn && n.event.endsOn < todayText()) || n.state === 'off';
/** 没写过正文的参展公告，用上面那份 */
const own = (n, body) => (body ? '' : n.event && !past(n) ? article(eventDoc({ ...n.event, place: tx(n.event.place), city: tx(n.event.city) }, t)) : '');
/** 更新记录，新的在上 */
export function updates(log, tr = {}) {
  if (!log?.length) return '';
  const say = (s) => tr[s?.trim()] || tx(s), days = (v) => (v ? eventDays({ startsOn: v[0], endsOn: v[1] }) : t('待定')), name = { date: t('日期'), booth: t('摊位'), hours: t('时间'), place: t('地点'), city: t('城市') };
  const line = (x) => (x.text ? say(x.text) : x.k ? html`${x.d && oneDay(x.d) + ' '}${name[x.k]}${lang === 'zh-CN' || lang === 'zh-TW' ? '' : ':'} ${x.from && html`<s>${x.k === 'date' ? days(x.from) : say(x.from)}</s> `}<b>${x.k === 'date' ? days(x.to) : say(x.to) || t('待定')}</b>` : mark(x));
  return html`<section class="upd"><h3>${t('更新记录')}</h3><ol>${[...log].reverse().map((x) => html`<li><time>${when(x.at).slice(5)}</time><p>${line(x)}</p></li>`)}</ol></section>`;
}
/** 展开后的内容：封面、展会资料、更新记录、正文、按钮 */
export function detail(n) {
  const p = got.get(n.id);
  return html`${n.image && pic(n.image, tx(n.text), false)}${n.event && facts(n.event)}${n.more && (p ? html`${updates(p.post.log, p.tr)}${p.post.body && article(p.post.body, p.tr)}${own(n, p.post.body)}` : html`<p class="wait mute">${t('正在加载')}</p>`)}${!n.more && own(n)}${n.event && !past(n) && html`<a class="btn" href="/shop?e=${n.event.id}#/">${t('看这场卖什么')}</a>`}${n.url && html`<a class="btn" href="${n.url}" target="_blank" rel="noopener noreferrer">${t('打开链接')}${icon('out')}</a>`}`;
}
