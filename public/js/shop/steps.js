/* 加减数量：页面上任何地方放一个 <div class="step" data-sku>，数量始终等于购物车里的数 */
import { $, $$, html, icon, put } from '/js/lib/dom.js';
import { bump, flyTo } from '/js/lib/motion.js';
import { toast } from '/js/lib/ui.js';
import { t, tx } from '/js/lib/i18n.js';
import { active, changeCart, easy, findSku, maxOf, onCart, qtyOf, setQty } from '/js/shop/state.js';

export const step = (skuId, name = '') => html`<div class="step" data-sku="${skuId}" data-keep="${skuId}" data-name="${name}" role="group" aria-label="${name} ${t('数量')}"></div>`;

export function drawSteps(root = document) {
  for (const el of $$('.step', root)) {
    const id = Number(el.dataset.sku), n = qtyOf(id), [p] = findSku(id), { max } = p ? maxOf(p, id) : { max: n }, key = `${n}/${max}`;
    if (el.dataset.k === key) continue;
    const first = el.dataset.k === undefined, had = Number((el.dataset.k || '0').split('/')[0]), input = $('input', el);
    el.dataset.k = key;
    el.classList.toggle('has', n > 0);
    if (n && input) { // 只改数字和按钮状态，不换元素：连点不丢焦点，正在输入也不会被打断
      if (document.activeElement !== input || input.dataset.done) input.value = n;
      $('[data-act=inc]', el).classList.toggle('max', n >= max);
      if (had !== n) bump(input);
      continue;
    }
    const focus = el.contains(document.activeElement);
    put(el, n ? html`<button data-act="dec" aria-label="${t('减少')}">${icon('minus')}</button><input inputmode="numeric" maxlength="2" value="${n}" aria-label="${el.dataset.name} ${t('数量')}"><button data-act="inc" class="${n >= max ? 'max' : ''}" aria-label="${t('增加')}">${icon('plus')}</button>`
      : max ? html`<button data-act="inc" class="add" aria-label="${t('加入购物车')} ${el.dataset.name}">${icon('plus')}${easy && html`<span>${t('要买')}</span>`}</button>` : html`<span class="none">${t('售罄')}</span>`);
    if (!first) el.classList.add('grow');
    if (focus) $(n ? '[data-act=inc]' : 'button', el)?.focus({ preventScroll: true });
  }
}
onCart(() => drawSteps());

/** 减到 0 就移除，给一次撤销 */
export function removeSku(id) {
  const at = active().items.findIndex((i) => i.skuId === id), it = active().items[at];
  if (!it) return;
  setQty(id, 0);
  toast(t('已移除 {name}', { name: tx(it.name) }), false, { label: t('撤销'), run: () => changeCart((c) => { if (!c.items.some((i) => i.skuId === id)) c.items.splice(at, 0, it); }) });
}
const skuOf = (el) => Number(el.closest('.step').dataset.sku);
export const stepActs = {
  inc(b) {
    // 先记下图在哪儿：数量一变，按钮会被换掉，那时再找就找到别的商品上去了
    const id = skuOf(b), had = qtyOf(id), img = b.closest('.cart') ? null : $('.sku-pic img', b.closest('li') || b) || $('.shot img, .shots img', b.closest('.tile, .sheet')), from = img && { src: img.currentSrc || img.src, rect: img.getBoundingClientRect() };
    if (setQty(id, had + 1) > had) flyTo(from, $('#cart:not([hidden]) .bagbox') || $('#carttab:not([hidden])'));
  },
  dec(b) { const id = skuOf(b), n = qtyOf(id); if (n <= 1) removeSku(id); else setQty(id, n - 1); },
};
function commit(input) {
  const id = skuOf(input), v = input.value.trim(), had = qtyOf(id);
  input.dataset.done = '1';
  if (v === '' || !/^\d+$/.test(v)) input.value = had; else if (Number(v) === 0) removeSku(id); else { setQty(id, Number(v)); if (input.isConnected) input.value = qtyOf(id); }
  delete input.dataset.done;
}
document.addEventListener('focusin', (e) => { if (e.target.matches?.('.step input')) e.target.select(); });
document.addEventListener('input', (e) => { if (e.target.matches?.('.step input')) e.target.value = e.target.value.replace(/\D/g, ''); });
document.addEventListener('change', (e) => { if (e.target.matches?.('.step input')) commit(e.target); });
document.addEventListener('keydown', (e) => {
  if (!e.target.matches?.('.step input')) return;
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  const d = { ArrowUp: 1, ArrowDown: -1 }[e.key];
  if (d) { e.preventDefault(); const id = skuOf(e.target), n = qtyOf(id) + d; if (n > 0) { setQty(id, n); e.target.value = qtyOf(id); } }
});
