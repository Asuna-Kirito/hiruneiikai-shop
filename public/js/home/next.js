/* 接下来去哪摆摊：主页右下角那张卡，和后台拖进来的「场次卡」共用。
   只有一场就是一张大的；同一天、挨着好几场就一场一行，各点各的；正在办的写「今天」 */
import { html, icon, raw } from '/js/lib/dom.js';
import { atDay, dayName, eventDays, todayText } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';

const MOST = 3, gap = (e) => Math.round((Date.parse(e.startsOn) - Date.parse(todayText())) / 864e5);
/** 填了日期、在接单的。正在办的排最前，其余近的在前 */
export const coming = (events) => { const d = todayText(), on = (e) => e.startsOn <= d; return (events || []).filter((e) => e.startsOn && e.accepting !== false).sort((a, b) => on(b) - on(a) || a.startsOn.localeCompare(b.startsOn)); };
/** 今天 / 明天 / 还有几天；太远的不说 */
export const soonText = (e) => { const n = gap(e); return n <= 0 ? [t('今天'), dayName(e, todayText())].filter(Boolean).join(' ') : n === 1 ? t('明天') : n <= 30 ? t('还有 {n} 天', { n }) : ''; };
const shop = (e) => raw(`href="/shop?e=${e.id}#/"`), booth = (e) => atDay(e, 'booth') && `${t('摊位')} ${atDay(e, 'booth')}`;
/** 返回 [标签, 类名, 里面, 标签上的属性]；没有要去的场次返回空 */
export function nextCard(events) {
  const l = coming(events), e = l[0]; if (!e) return null;
  if (l.length === 1) return ['a', '', html`<small>${gap(e) <= 0 ? soonText(e) : t('下一场')}</small><span class="num">${eventDays(e)}</span><b>${tx(e.name)}</b><em>${[tx(e.city), booth(e), gap(e) > 0 && soonText(e)].filter(Boolean).join('　')}</em>${icon('right')}`, shop(e)];
  const some = l.slice(0, MOST);
  return ['div', 'many', html`<p><small>${t('接下来的展会')}</small>${l.length > MOST && html`<a href="/shop#/events">${t('全部 {n} 场', { n: l.length })}</a>`}</p><ul>${some.map((x) => html`<li><a ${shop(x)}><span class="num">${eventDays(x)}</span><b>${tx(x.name)}</b><em class="${gap(x) <= 0 ? 'now' : ''}">${gap(x) <= 1 ? soonText(x) : ''}</em><i>${[tx(x.city), booth(x)].filter(Boolean).join('　')}</i>${icon('right')}</a></li>`)}</ul>`, ''];
}
