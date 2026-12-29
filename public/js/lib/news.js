/* 公告的整理和样式，主页那一栏和「全部公告」页共用 */
import { html, icon } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { article } from '/js/lib/article.js';
import { eventDays, eventPlace } from '/js/lib/goods.js';
import { pic } from '/js/lib/ui.js';
import { lang, t, tx } from '/js/lib/i18n.js';

const TONE = ['pink', 'blue', 'gold', 'violet'];
export const tone = (x) => ({ 发售: 'pink', 展会: 'blue', 参展: 'blue', 更新: 'gold', 维护: 'violet' })[x] || TONE[[...x].reduce((n, c) => n + c.charCodeAt(0), 0) % 4];
/** 展会自动变成一条公告，不用在后台再写一遍。置顶的在最前，其余新的在前 */
export function collect(block, events) {
  const auto = events.filter((e) => e.startsOn).map((e) => ({ id: 'e' + e.id, date: e.startsOn, tag: '展会', text: e.name, body: [eventDays(e) + (e.hours ? ' ' + tx(e.hours) : ''), eventPlace(e), tx(e.note)].filter(Boolean).join('\n'), event: e }));
  const own = block?.items || [];
  return [...own.filter((n) => n.pin), ...[...own.filter((n) => !n.pin), ...auto].sort((a, b) => (b.date || '').localeCompare(a.date || ''))];
}
/** 主页只放得下几条。展会的日期在以后，按日期排会一直压着刚发的公告：没开始的展会当作今天的，排在今天发的后面；自己写的至少留一半位置 */
export function pickHome(all, most) {
  const now = new Date(Date.now() + 288e5).toISOString().slice(0, 10), when = (n) => (n.event && n.date > now ? now : n.date || ''), own = all.filter((n) => !n.event), shows = all.filter((n) => n.event), soon = shows.filter((n) => n.date >= now).reverse(), past = shows.filter((n) => n.date < now);
  const mine = own.slice(0, Math.max(most - shows.length, Math.ceil(most / 2))), rest = [...soon, ...past].slice(0, most - mine.length), pos = new Map([...mine, ...rest].map((n, i) => [n, i]));
  return [...pos.keys()].sort((a, b) => !!b.pin - !!a.pin || when(b).localeCompare(when(a)) || pos.get(a) - pos.get(b));
}
export const label = (n) => (n.tag ? html`<i class="${tone(n.tag)}">${tx(n.tag)}</i>` : html`<i></i>`);

/* 正文点开才取，取过的留着 */
const got = new Map();
export const forget = () => got.clear();
export async function body(n) {
  if (!n.more) return;
  if (!got.has(n.id)) got.set(n.id, await api('GET', `/api/posts/${n.id}?lang=${lang}`));
}
/** 展开后的内容：封面、正文、按钮 */
export function detail(n) {
  const p = got.get(n.id);
  return html`${n.image && pic(n.image, tx(n.text), false)}${n.event ? html`<div class="pre">${n.body}</div>` : n.more && (p ? article(p.post.body, p.tr) : html`<p class="wait mute">${t('正在加载')}</p>`)}${n.event && html`<a class="btn" href="/shop?e=${n.event.id}#/">${t('看这场卖什么')}</a>`}${n.url && html`<a class="btn" href="${n.url}" target="_blank" rel="noopener noreferrer">${t('打开链接')}${icon('out')}</a>`}`;
}
