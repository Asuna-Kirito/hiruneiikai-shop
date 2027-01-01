/* 售后：找到那一单 → 退款、退货、换货、补寄、快递赔款，能只退一部分。算在今天，不改以前的日报。货和钱跟着走 */
import { $, html, icon, put, raw, when, yuan } from '/js/lib/dom.js';
import { ask, small, toast } from '/js/lib/ui.js';
import { api, can, cents, fail, field, input, none, opts, panel, route, view } from '/admin/js/core.js';

const P = '/api/admin/erp/after', KIND = { refund: '只退钱', back: '退货', swap: '换货', resend: '补寄', claim: '快递赔款' }, full = (i) => i.name + (i.spec ? ' ' + i.spec : ''), uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
let q = '', hits = null, list = null, more = false;
export async function pageAfter(b) {
  put(view, html`<div class="head"><h1>售后</h1></div><div class="codebox"><input id="aq" inputmode="search" placeholder="订单号、取件码、邮箱" aria-label="找那一单" autocomplete="off" value="${q}"><button class="btn sm" data-act="af-find">${icon('search')}找那一单</button></div><div id="ahits"></div><div id="alist"></div>`);
  $('#aq').onkeydown = (e) => { if (e.key === 'Enter') find(); }; if (hits) drawHits(); load(); const m = /^(order|ch|doc)-(\d+)$/.exec(b || ''); if (m) open(m[1], Number(m[2]), b);
}
async function load(old = false) {
  let r; try { r = await api('GET', P + (old ? '?before=' + list.at(-1).id : '')); } catch (e) { return fail(e); } list = old ? [...list, ...r.list] : r.list; more = r.more; if (!$('#alist')) return;
  put($('#alist'), list.length ? html`<ul class="kvs afters">${list.map((x) => html`<li class="${x.state === 'void' ? 'off' : ''}"><span><b>${KIND[x.kind]}</b>　${x.refNo}<small>${when(x.at).slice(5)}　${x.who}${x.note && '　' + x.note}　${x.no}</small></span><span class="num">${x.amount ? (x.kind === 'claim' ? '+' : '−') + yuan(x.amount) : ''}</span>${x.state === 'void' ? html`<span class="mute">撤了</span>` : html`<button class="btn soft sm" data-act="af-undo" data-id="${x.id}">撤销</button>`}</li>`)}</ul>${more && html`<button class="btn soft" data-act="af-more">再往前看</button>`}` : none('还没有售后', html`<p class="hint">在上面输订单号、取件码，找到那一单就能退款、退货、换货、补寄。</p>`));
}
async function find() { q = $('#aq').value.trim(); if (!q) return $('#aq').focus(); try { hits = (await api('GET', `/api/admin/orders?status=picked_up&q=${encodeURIComponent(q)}`)).orders.filter((o) => o.status === 'picked_up').slice(0, 12); drawHits(); } catch (e) { fail(e); } }
function drawHits() { if ($('#ahits')) put($('#ahits'), html`<section class="box"><h2>选一单</h2>${hits.length ? html`<ul class="kvs">${hits.map((o) => html`<li><span><b>${o.orderNo}</b><small>${o.items.map((i) => `${i.name} ${i.spec}×${i.qty}`).join('、')}</small></span><span class="num">${yuan(o.totalAmount)}</span><a class="btn sm" href="#/after/order-${o.id}">做售后</a></li>`)}</ul>` : html`<p class="mute">没找到取走了的单。还没取的，在「订单」里直接取消</p>`}</section>`); }
async function open(kind, id, at) {
  let one, goods = [], accounts = []; try { one = await api('GET', `${P}/${kind}/${id}`); if (can('admin')) goods = (await api('GET', '/api/admin/erp/stock')).items.filter((i) => !i.off); if (can('super')) accounts = (await api('GET', '/api/admin/erp/accounts')).accounts.filter((a) => !a.off); } catch (e) { fail(e); return void location.replace('#/after'); }
  if (route().b !== at) return; const most = one.total - one.refunded, key = uid(), money = (c) => (c / 100).toString(), pick = can('admin') ? goods.map((g) => [g.id, full(g)]) : one.lines.map((l) => [l.item, full(l)]);
  panel({
    title: '售后 ' + one.no, saveText: '记好了', data: { kind: 'refund', amount: '', extra: '', post: '', note: '', account: '0', back: one.lines.map(() => ({ n: 0, bad: false })), out: [{ item: String(one.lines[0]?.item || pick[0]?.[0] || ''), n: 1 }] },
    body: () => html`<p class="hint">实收 ${yuan(one.total)}${one.refunded ? `，已经退过 ${yuan(one.refunded)}，最多还能退 ${yuan(most)}` : ''}</p><div class="seg wrap" id="ak"></div><div id="ab"></div>`,
    setup(d, p) {
      const draw = () => { const goodsIn = ['back', 'swap'].includes(p.kind), goodsOut = ['swap', 'resend'].includes(p.kind);
        put($('#ak', d), Object.entries(KIND).filter(([k]) => k !== 'claim' || can('super')).map(([k, n]) => html`<button type="button" data-ak="${k}" aria-pressed="${String(k === p.kind)}">${n}</button>`));
        put($('#ab', d), html`${goodsIn && html`<h3>退回来的</h3><ul class="kvs">${one.lines.map((l, i) => html`<li><span>${l.image && html`<img class="af-pic" src="${small(l.image)}" alt="">`}<b>${full(l)}</b><small>买了 ${l.qty}${l.backed ? `，退过 ${l.backed}` : ''}</small></span><input class="af-n" type="number" min="0" max="${l.qty - l.backed}" inputmode="numeric" data-back="${i}" value="${p.back[i].n}" aria-label="${full(l)} 退几件"><label class="check"><input type="checkbox" data-bad="${i}" ${raw(p.back[i].bad ? 'checked' : '')}>坏的</label></li>`)}</ul>`}
          ${goodsOut && html`<h3>寄出去、换出去的</h3>${p.out.map((o, i) => html`<div class="two af-out"><select data-out="${i}" aria-label="哪款货">${opts(pick, o.item)}</select><input type="number" min="1" inputmode="numeric" data-outn="${i}" value="${o.n}" aria-label="几件"></div>`)}<button type="button" class="btn soft sm" data-ak2="add">${icon('plus')}再加一款</button>`}
          ${['refund', 'back', 'claim'].includes(p.kind) && field(p.kind === 'claim' ? '赔了多少（元）' : `退多少（元），最多 ${yuan(most)}`, input('amount', p.amount, 'inputmode="decimal" autocomplete="off"'))}${p.kind === 'swap' && field('顾客补的差价（元）', input('extra', p.extra, 'inputmode="decimal" autocomplete="off" placeholder="没有就空着"'))}${can('super') && p.kind !== 'claim' && field('我们付的快递费（元）', input('post', p.post, 'inputmode="decimal" autocomplete="off" placeholder="没有就空着"'))}${can('super') && field(p.kind === 'claim' ? '进哪个账户' : '从哪个账户退', html`<select name="account">${opts([['0', '原来进哪就从哪退'], ...accounts.map((a) => [a.id, a.name])], p.account)}</select>`)}${field('为什么', input('note', p.note, 'maxlength="120"'))}<p class="hint">算在今天，不改以前的日报。现场还没结束的，货退回现场；结束了的退回总仓，坏的进次品区</p>`); };
      const sum = () => { if (p.kind !== 'back') return; p.amount = money(Math.min(most, one.lines.reduce((n, l, i) => n + Math.round(l.paid * p.back[i].n / l.qty), 0))) || ''; if (p.amount === '0') p.amount = ''; const el = $('[name=amount]', d); if (el) el.value = p.amount; };
      draw(); d.addEventListener('click', (e) => { const k = e.target.closest('[data-ak]')?.dataset.ak; if (k) { p.kind = k; draw(); sum(); } if (e.target.closest('[data-ak2]')) { p.out.push({ item: String(pick[0][0]), n: 1 }); draw(); } });
      d.addEventListener('input', (e) => { const x = e.target.dataset; if (x.back) { p.back[x.back].n = Math.max(0, Math.trunc(Number(e.target.value)) || 0); sum(); } if (x.outn) p.out[x.outn].n = Math.max(1, Math.trunc(Number(e.target.value)) || 1); }); d.addEventListener('change', (e) => { const x = e.target.dataset; if (x.bad) p.back[x.bad].bad = e.target.checked; if (x.out) p.out[x.out].item = e.target.value; });
    },
    async save(p) {
      const num = (v, n) => { const s = String(v).trim(); if (!s) return 0; const c = cents(s); if (Number.isNaN(c)) throw new Error(`${n}填一个数，例如 30 或 12.5`); return c; }, acc = Number(p.account) || undefined;
      await api('POST', P, { k: key, kind: p.kind, ref: [kind, id], note: p.note, account: acc, postFrom: acc, amount: ['refund', 'back', 'claim'].includes(p.kind) ? num(p.amount, '金额') : 0, extra: p.kind === 'swap' ? num(p.extra, '差价') : 0, post: p.kind === 'claim' ? 0 : num(p.post, '快递费'), back: ['back', 'swap'].includes(p.kind) ? one.lines.map((l, i) => ({ item: l.item, qty: p.back[i].n, good: !p.back[i].bad })).filter((x) => x.qty) : [], out: ['swap', 'resend'].includes(p.kind) ? p.out.map((o) => ({ item: Number(o.item), qty: o.n })) : [] });
      toast('记好了'); load();
    },
    closed: () => { if (route().a === 'after' && route().b === at) { if (history.length > 1 && sessionStorage.afterFrom) { delete sessionStorage.afterFrom; history.back(); } else location.replace('#/after'); } },
  });
}
export const afterActs = {
  'af-find': find, 'af-more': () => load(true),
  async 'af-undo'(b) { const x = list.find((y) => y.id === Number(b.dataset.id)); if (!(await ask({ title: '撤销这笔售后？', body: `${KIND[x.kind]}　${x.refNo}，货和钱都退回原来的样子`, ok: '撤销', danger: true }))) return; try { await api('DELETE', `${P}/${x.id}`); toast('撤销了'); load(); } catch (e) { fail(e); } },
  'o-after'(b) { sessionStorage.afterFrom = '1'; location.hash = '#/after/order-' + b.dataset.id; },
};
