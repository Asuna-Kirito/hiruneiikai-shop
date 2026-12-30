/* 快讯：顶栏下面一条滚动的 BREAKING NEWS。后台逐条开，挂七天、标成已完成、或者对方点了叉就收起来 */
import { $, html, icon, patch } from '/js/lib/dom.js';
import { collect, hot } from '/js/lib/news.js';
import { store } from '/js/lib/store.js';
import { t, tx } from '/js/lib/i18n.js';

/** still 为真时不滚，只显示最新的一条 */
export function flash(site, still) {
  let el = $('#flash'); if (!el) { el = document.createElement('div'); el.id = 'flash'; el.className = 'flash'; $('#notice').after(el); }
  const seen = store.get('flashOff', ''), l = collect(site.blocks.find((b) => b.type === 'news')).filter(hot), key = l.map((n) => n.id + n.flash).join(); el.hidden = !l.length || seen === key; el.dataset.key = key;
  if (el.hidden) return el.replaceChildren();
  const one = (n, more) => html`<a href="/news?id=${n.id}" ${more ? 'tabindex=-1' : ''}>${tx(n.text)}</a>`, size = l.reduce((k, n) => k + [...tx(n.text)].length, 0), times = Math.max(2, Math.ceil(innerWidth / Math.max(60, size * 17 + l.length * 60)) + 1); // 铺满还多一份，头尾接得上
  el.classList.toggle('still', !!still);
  patch(el, html`<b class="air"><i aria-hidden="true"></i>BREAKING<span> NEWS</span></b><div class="run">${still ? one(l[0]) : html`<div style="--n:${times};--t:${Math.max(9, size * .45 + l.length * 3)}s">${Array.from({ length: times }, (_, i) => html`<span ${i ? 'aria-hidden=true' : ''}>${l.map((n) => one(n, i))}</span>`)}</div>`}</div><button class="ico" data-flash-x aria-label="${t('关闭')}">${icon('x')}</button>`);
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-flash-x]'); if (!b) return; const el = b.closest('.flash'); store.set('flashOff', el.dataset.key); el.hidden = true; dispatchEvent(new Event('resize')); });
