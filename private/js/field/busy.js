/* 忙时开单：点一下图就算卖出一件，收款方式先空着，收摊时再分。点错马上能撤；送人的先打开「送出」再点 */
import { $, html, patch, put, raw, yuan } from '/js/lib/dom.js';
import { store } from '/js/lib/store.js';
import { small, toast } from '/js/lib/ui.js';
import { api, fail } from '/admin/js/core.js';
import { lost } from '/admin/js/away.js';
import { add, recent, undo } from '/admin/js/field/queue.js';
import { specOf } from '/js/lib/goods.js';

const key = (e) => 'fdg:' + e;
export function busy(view, fd) {
  let goods = store.get(key(fd.event)) || [], gift = false, off = false, q = '', gone = false; const ev = fd.event, hits = new Map();
  const load = async () => { try { const r = await api('GET', '/api/admin/booth/' + ev); if (gone) return; goods = r.goods; off = false; store.set(key(ev), goods.map(({ skuId, productId, name, spec, price, image, stock }) => ({ skuId, productId, name, spec, price, image, stock }))); } catch (e) { if (!lost(e)) return fail(e); off = true; } draw(); };
  put(view, html`<div class="fd-busy"></div>`); const box = $('.fd-busy', view);
  function draw() {
    if (gone) return; const l = recent(ev), ok = l.filter((x) => !x.bad), n = new Map(); for (const x of ok) n.set(x.sku, (n.get(x.sku) || 0) + 1); const sold = ok.filter((x) => x.t === 'sale'), k = q.trim().toLowerCase(), bad = l.filter((x) => x.bad), show = goods.filter((g) => !k || (g.name + g.spec).toLowerCase().includes(k));
    patch(box, html`<div class="fd-top"><div class="fd-seg"><button type="button" data-m="sale" aria-pressed="${String(!gift)}">卖出</button><button type="button" data-m="gift" aria-pressed="${String(gift)}">送出</button></div><input type="search" data-q placeholder="找商品" aria-label="找商品" value="${q}"><span class="fd-say">${off ? '没有网，先记在本机' : gift ? '点一下，送出一件' : '点一下，卖出一件'}</span></div>
      ${bad.length ? html`<div class="fd-bad"><b>有 ${bad.length} 笔没记上</b>${bad.map((x) => html`<p>${x.name} ${x.spec}：${x.bad} <button type="button" class="lnk" data-undo="${x.k}">知道了</button></p>`)}</div>` : ''}
      <div class="fd-grid ${gift ? 'gift' : ''}">${show.map((g) => html`<button type="button" class="fd-tile" data-sku="${g.skuId}" aria-label="${gift ? '送出' : '卖出'} ${g.name} ${g.spec}">${g.image ? html`<img src="${small(g.image)}" alt="" loading="lazy" draggable="false">` : html`<i></i>`}<b>${g.name}</b><small>${specOf(g.name, g.spec)}</small><span>${gift ? '不收钱' : yuan(g.price)}</span>${hits.get(g.skuId) ? html`<em>${hits.get(g.skuId)}</em>` : ''}</button>`)}</div>${show.length ? '' : html`<p class="fd-none">${goods.length ? '没有找到' : '这场还没有在卖的商品'}</p>`}
      <div class="fd-log"><div><b>刚才</b>　${sold.length ? html`卖了 ${sold.length} 件，${yuan(sold.reduce((a, x) => a + x.price, 0))}` : '还没点'}${ok.length > sold.length ? `，送出 ${ok.length - sold.length} 件` : ''}</div><ul>${ok.slice(0, 6).map((x) => html`<li data-id="${x.k}"><span>${x.t === 'gift' ? '送 ' : ''}${x.name} ${specOf(x.name, x.spec)}</span><small>${x.done ? '' : '等着同步'}</small><button type="button" data-undo="${x.k}">撤</button></li>`)}</ul></div>`);
  }
  box.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value; draw(); } });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; if (b.dataset.m) { gift = b.dataset.m === 'gift'; return draw(); }
    if (b.dataset.sku) { const g = goods.find((x) => x.skuId === Number(b.dataset.sku)); if (!g) return; navigator.vibrate?.(10); hits.set(g.skuId, (hits.get(g.skuId) || 0) + 1); if (!add(ev, gift ? 'gift' : 'sale', g)) toast('这台设备存不住，同步完之前别关页面', true); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); return draw(); }
    if (b.dataset.undo) { b.disabled = true; const x = recent(ev).find((y) => y.k === b.dataset.undo); try { await undo(b.dataset.undo); if (x && hits.get(x.sku)) hits.set(x.sku, hits.get(x.sku) - 1); } catch (x1) { fail(x1); } draw(); }
  });
  const on = () => draw(); addEventListener('fd-queue', on); addEventListener('fd-live', load); draw(); load(); return () => { gone = true; removeEventListener('fd-queue', on); removeEventListener('fd-live', load); }; void raw;
}
