/* 勾商品：能搜、能展开只勾其中几款。选好的放在 p.pids：正数是整件商品，负数是其中一个规格 */
import { $, $$, cost, html, icon, patch, raw } from '/js/lib/dom.js';
import { pic } from '/js/lib/ui.js';
import { goods } from '/admin/js/products.js';

export const picker = html`<div class="pk-top"><label class="pk-find">${icon('search')}<input type="search" data-find placeholder="搜商品名、规格" aria-label="搜索商品" autocomplete="off"></label><p><span data-n></span><button type="button" class="btn soft sm" data-pk="mine">只看已选</button><button type="button" class="btn soft sm" data-pk="none">清空</button></p><small>勾商品那一行，整件都算；点「选规格」，只勾其中几款</small></div><div class="picks"></div>`;
/** only：只列这一件（改某件商品的折扣时用） */
export function picks(d, p, only = 0) {
  let q = '', mine = false; const open = new Map(only ? [[only, true]] : []), on = (id) => p.pids.includes(id), part = (x) => x.skus.filter((k) => on(-k.id)), any = (x) => on(x.id) || part(x).length > 0;
  const has = (s) => s.toLowerCase().includes(q), money = (x) => { const l = x.skus.map((k) => k.price), low = Math.min(...l); return html`<span class="num">${cost(low)}${low !== Math.max(...l) && html`<small> 起</small>`}</span>`; };
  const said = (x) => { const l = part(x); return on(x.id) ? (p.kind === 'set' ? '哪款都行' : `${x.skus.length} 款全选`) : l.length ? `只选了 ${l.map((k) => k.specName).join('、')}` : `${x.skus.length} 款`; };
  const show = () => {
    const l = goods.list.filter((x) => (only ? x.id === only : x.status === 'on' || any(x)) && (!mine || any(x)) && (!q || has(x.name + ' ' + x.category) || x.skus.some((k) => has(k.specName))));
    patch($('.picks', d), l.length ? html`${l.map((x) => { const many = x.skus.length > 1, wide = many && (open.get(x.id) ?? ((!!q && !has(x.name) && x.skus.some((k) => has(k.specName))) || (part(x).length > 0))); return html`<div class="pk" data-row="${x.id}"><label><input type="checkbox" data-pid="${x.id}">${pic(x.images[0])}<b>${x.name}${many && html`<small>${said(x)}</small>`}</b>${money(x)}</label>${many && html`<button type="button" class="btn soft sm" data-open="${x.id}" aria-expanded="${String(wide)}" aria-label="${wide ? '收起' : '展开'} ${x.name} 的规格">${wide ? '收起' : '选规格'}${icon('down')}</button>`}</div>${wide && html`<div class="pk-s" data-of="${x.id}">${x.skus.map((k) => html`<label><input type="checkbox" data-sku="${k.id}">${k.image && pic(k.image)}<b>${k.specName}</b><span class="num">${cost(k.price)}</span></label>`)}</div>`}`; })}` : html`<p class="empty">${mine && !q ? '还没勾' : '没找到，换个词试试'}</p>`);
    for (const el of $$('[data-pid]', d)) { const x = goods.list.find((y) => y.id === Number(el.dataset.pid)); el.checked = on(x.id); el.indeterminate = !el.checked && part(x).length > 0; }
    for (const el of $$('.pk-s', d)) for (const c of $$('[data-sku]', el)) c.checked = on(-c.dataset.sku) || (p.kind !== 'set' && on(Number(el.dataset.of)));
    $('[data-n]', d).textContent = p.pids.length ? `已选 ${p.pids.length} 样` : '还没选'; $('[data-pk=mine]', d).setAttribute('aria-pressed', String(mine)); $('[data-pk=none]', d).hidden = $('[data-pk=mine]', d).hidden = !p.pids.length && !mine;
  };
  show(); if (only) $('.pk-top', d).hidden = true;
  d.addEventListener('input', (e) => { if (e.target.matches('[data-find]')) { q = e.target.value.trim().toLowerCase(); show(); } });
  d.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'), b = e.target.closest('[data-pk]')?.dataset.pk;
    if (o) { open.set(Number(o.dataset.open), o.getAttribute('aria-expanded') !== 'true'); show(); } else if (b) { if (b === 'mine') mine = !mine; else { p.pids = []; mine = false; } show(); }
  });
  d.addEventListener('change', (e) => {
    const c = e.target, all = Number(c.dataset.pid), sku = Number(c.dataset.sku); if (c.name === 'kind') return setTimeout(show); if (!all && !sku) return;
    const x = goods.list.find((y) => (all ? y.id === all : y.skus.some((k) => k.id === sku))), set = p.kind === 'set', was = on(x.id) && !set ? x.skus.map((k) => -k.id) : part(x).map((k) => -k.id), rest = p.pids.filter((id) => id !== x.id && !x.skus.some((k) => k.id === -id));
    if (all) { p.pids = c.checked ? [...rest, x.id] : rest; if (x.skus.length > 1 && c.checked && !open.has(x.id)) open.set(x.id, false); } // 勾整件的不用再摊开
    else { const now = c.checked ? [...was, -sku] : was.filter((id) => id !== -sku); open.set(x.id, true); p.pids = [...rest, ...(!set && now.length === x.skus.length ? [x.id] : now)]; } // 每款都勾了就是整件；搭配里一款算一样，不合并
    show();
  });
}
