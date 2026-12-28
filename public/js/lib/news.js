/* 公告的整理和样式，主页那一栏和「全部公告」页共用 */
import { html, icon } from '/js/lib/dom.js';
import { eventDays, eventPlace } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';

const TONE = ['pink', 'blue', 'gold', 'violet'];
export const tone = (x) => ({ 发售: 'pink', 展会: 'blue', 更新: 'gold' })[x] || TONE[[...x].reduce((n, c) => n + c.charCodeAt(0), 0) % 4];
/** 展会自动变成一条公告，不用在后台再写一遍。置顶的在最前，其余新的在前 */
export function collect(block, events) {
  const auto = events.filter((e) => e.startsOn).map((e) => ({ id: 'e' + e.id, date: e.startsOn, tag: '展会', text: e.name, body: [eventDays(e) + (e.hours ? ' ' + tx(e.hours) : ''), eventPlace(e), tx(e.note)].filter(Boolean).join('\n'), event: e }));
  const own = (block?.items || []).map((n, i) => ({ ...n, id: n.id || 'n' + i })); // 老公告没有编号，重新发布一次主页就有了
  return [...own.filter((n) => n.pin), ...[...own.filter((n) => !n.pin), ...auto].sort((a, b) => (b.date || '').localeCompare(a.date || ''))];
}
export const label = (n) => (n.tag ? html`<i class="${tone(n.tag)}">${tx(n.tag)}</i>` : html`<i></i>`);
/** 展开后的内容：正文、按钮 */
export const detail = (n) => html`${n.body && html`<div class="pre">${n.event ? n.body : tx(n.body)}</div>`}${n.event && html`<a class="btn" href="/shop?e=${n.event.id}#/">${t('看这场卖什么')}</a>`}${n.url && html`<a class="btn" href="${n.url}" target="_blank" rel="noopener noreferrer">${t('打开链接')}${icon('out')}</a>`}`;
