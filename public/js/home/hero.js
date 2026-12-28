/* 首屏：社团名和介绍压在背景画上。点画里的她会换个表情；后台传了自己的图就轮流换 */
import { $, html, icon } from '/js/lib/dom.js';
import { paper } from '/js/lib/motion.js';
import { tall } from '/js/lib/scene.js';
import { conf, lockup } from '/js/lib/site.js';
import { eventDays } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';

let timer = 0, at = 0, shown = null;
/** 右下角的下一场：最近的一场，点了直接去那一场下单 */
const nextShow = (e) => e && html`<a class="soonest" href="/shop?e=${e.id}#/"><small>${t('下一场')}</small><span class="num">${eventDays(e) || t('待定')}</span><b>${tx(e.name)}</b><em>${[e.city, e.booth && `${t('摊位')} ${tx(e.booth)}`].filter(Boolean).map((x) => tx(x)).join('　')}</em>${icon('right')}</a>`;
export function heroPage(events = []) {
  const s = conf.site;
  return html`<section class="page hero" id="hero" data-name="${tx(s.name)}"><div class="page-in">
    <div class="who"><h1>${lockup()}</h1>${s.tagline && html`<p class="rib">${tx(s.tagline)}</p>`}${s.intro && html`<p class="intro pre">${tx(s.intro)}</p>`}</div>${nextShow(events.find((e) => e.startsOn && e.accepting !== false))}</div>
    <button class="next" data-next aria-label="${t('往下看')}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg></button></section>`;
}
const onHero = () => paper?.shot === 'hero' && !document.hidden && !$('dialog[open]');
/** 背景用哪幅：后台传的，没传就用内置的星野 */
export function startHero() {
  const l = conf.site.slides || [], key = JSON.stringify(l);
  if (!paper || key === shown) return;
  shown = key; at = 0; clearInterval(timer);
  paper.open(l[0]?.image, l[0]?.x);
  if (l.length > 1) timer = setInterval(() => { if (!onHero()) return; at = (at + 1) % l.length; paper.open(l[at].image, l[at].x); }, 9000);
  else if (!l.length) timer = setTimeout(() => onHero() && paper.wink(innerWidth * (tall() ? .5 : .66), innerHeight * .5), 4500); // 打个招呼
}
let down = null;
addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }, { passive: true });
document.addEventListener('click', (e) => {
  if (!onHero() || (conf.site.slides || []).length || !e.target.closest('#hero') || e.target.closest('button, a')) return;
  if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 12) return; // 滑动不算点
  clearTimeout(timer); paper.wink(e.clientX, e.clientY);
});
