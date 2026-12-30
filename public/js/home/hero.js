/* 首屏：社团名和介绍压在背景画上 */
import { $, html, icon } from '/js/lib/dom.js';
import { paper } from '/js/lib/motion.js';
import { conf, lockup } from '/js/lib/site.js';
import { atDay, eventDays } from '/js/lib/goods.js';
import { t, tx } from '/js/lib/i18n.js';
import { choose, grab } from '/js/lib/pic.js';
import { spot } from '/js/lib/place.js';
import { rich } from '/js/lib/fmt.js';

/** 能在后台挪位置的 */
const at = (key) => spot(conf.site.place, key);

let timer = 0;
/** 右下角的下一场：最近的一场，点了直接去那一场下单 */
const nextShow = (e) => e && html`<a class="soonest" ${at('hero.next')} href="/shop?e=${e.id}#/"><small>${t('下一场')}</small><span class="num">${eventDays(e) || t('待定')}</span><b>${tx(e.name)}</b><em>${[tx(e.city), atDay(e, 'booth') && `${t('摊位')} ${atDay(e, 'booth')}`].filter(Boolean).join('　')}</em>${icon('right')}</a>`;
export function heroPage(events = []) {
  const s = conf.site;
  return html`<section class="page hero" id="hero" data-name="${tx(s.name)}"><div class="page-in">
    <div class="who"><h1>${lockup('', at)}</h1>${s.tagline && html`<p class="rib" ${at('hero.tagline')}>${tx(s.tagline)}</p>`}${s.intro && html`<p class="intro pre" ${at('hero.intro')}>${rich(tx(s.intro))}</p>`}</div>${nextShow(events.find((e) => e.startsOn && e.accepting !== false))}</div>
    <button class="next" data-next aria-label="${t('往下看')}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg></button></section>`;
}
let pic = '';
/** 动画库没到、或者关了特效时，首屏当普通背景显示 */
export function cover() {
  const d = $('#deck'), el = $('#hero'), src = choose(el.dataset.bg);
  if (src === pic || !d.classList.contains('flow')) return;
  pic = src; const own = !el.dataset.bg, x = `${el.dataset.bgx}%`;
  grab(src).then((u) => { if (pic === src) { d.classList.toggle('own', own); d.style.setProperty('--pic', `url("${u}")`); d.style.setProperty('--px', own ? '0%' : x); } }, () => { pic = ''; });
}
/** 首屏传了好几张时轮流换 */
export function startHero() {
  const l = conf.site.slides || [], el = $('#hero'); let at = 0; clearInterval(timer);
  const use = (x) => { el.dataset.bg = x?.image || ''; el.dataset.bgx = x?.x ?? 55; };
  use(l[0]); cover();
  if (l.length > 1) timer = setInterval(() => { if (paper?.shot !== 'hero' || document.hidden || $('dialog[open]') || !el.isConnected) return; use(l[at = (at + 1) % l.length]); paper.show('hero', 1, { url: el.dataset.bg, x: el.dataset.bgx / 100 }); }, 9000);
}
