/* 快讯、活动通知：顶栏下面一条滚动的 BREAKING NEWS，每一页都有，和主页开没开「公告」那一页无关。
   后台发了就滚，挂七天、标成已完成、或者对方点了叉就收起来；只发给某一场的，在商店里选了别的场就不出现，那场结束了自己收 */
import { $, html, icon, patch } from '/js/lib/dom.js';
import { hot } from '/js/lib/news.js';
import { todayText } from '/js/lib/goods.js';
import { toast } from '/js/lib/ui.js';
import { store } from '/js/lib/store.js';
import { t, tx } from '/js/lib/i18n.js';

const shop = location.pathname.startsWith('/shop'); let last = null, now = [];
const words = (n) => `${n.to && !(shop && Number(store.get('event', 0)) === n.to.id) ? `${tx(n.to.name)}：` : ''}${tx(n.text)}`;
/** 它一直贴在顶栏下面，别的吸顶的东西要往下让：高度写进 --fl */
let eye = null; const root = document.documentElement;
function watch(el) { if (eye) return; const size = () => root.style.setProperty('--fl', (el.hidden ? 0 : el.offsetHeight) + 'px'); eye = new ResizeObserver(size); eye.observe(el); size(); }
/** still 为真时不滚；简易版不滚也不省略，一条一行全写出来 */
export function flash(list, still) {
  let el = $('#flash'); if (!el) { el = document.createElement('div'); el.id = 'flash'; el.className = 'flash'; $('#notice').after(el); }
  const mine = shop ? Number(store.get('event', 0)) || 0 : 0, l = now = (list || []).filter((n) => hot(n) && !(n.to && ((n.to.endsOn && n.to.endsOn < todayText()) || (mine && n.to.id !== mine)))), seen = store.get('flashOff', ''), key = l.map((n) => n.id + n.flash).join(); el.hidden = !l.length || seen === key; el.dataset.key = key;
  // 页面开着时来了新的：顶上那条可能早就滚过去了，再弹一下
  const add = last && l.find((n) => !last.has(n.id + n.flash)); last = new Set([...(last || []), ...(list || []).map((n) => n.id + n.flash)]); if (add) toast(words(add), false, { label: t('看看'), run() { location.href = '/news?id=' + add.id; } });
  watch(el); if (el.hidden) return el.replaceChildren();
  const easy = root.classList.contains('easy'), one = (n, more) => html`<a href="/news?id=${n.id}" ${more ? 'tabindex=-1' : ''}>${words(n)}</a>`, size = l.reduce((k, n) => k + [...words(n)].length, 0), times = Math.max(2, Math.ceil(innerWidth / Math.max(60, size * 17 + l.length * 60)) + 1); // 铺满还多一份，头尾接得上
  el.classList.toggle('still', !!still);
  patch(el, html`<b class="air"><i aria-hidden="true"></i>BREAKING<span> NEWS</span></b><div class="run">${easy ? l.map((n) => one(n)) : still ? one(l[0]) : html`<div style="--n:${times};--t:${Math.max(9, size * .45 + l.length * 3)}s">${Array.from({ length: times }, (_, i) => html`<span ${i ? 'aria-hidden=true' : ''}>${l.map((n) => one(n, i))}</span>`)}</div>`}</div><button class="ico" data-flash-x aria-label="${t('关闭')}">${icon('x')}</button>`);
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-flash-x]'); if (!b) return; const el = b.closest('.flash'); store.set('flashOff', el.dataset.key); el.hidden = true; dispatchEvent(new Event('resize')); });
