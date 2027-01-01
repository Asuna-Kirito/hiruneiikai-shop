/* 展会：时间、地点、摊位，以及每场卖什么、带多少 */
import { $, cost, html, icon, patch, put, raw } from '/js/lib/dom.js';
import { ask, busy, copy, pic, toast } from '/js/lib/ui.js';
import { eventDays, eventPlace, oneDay } from '/js/lib/goods.js';
import { api, can, ctx, fail, field, input, loadEvents, none, panel, route, save as store409, stop, sw, view } from '/admin/js/core.js';
import { pageStand } from '/admin/js/stand.js';
import { goods, loadOnsite, loadProducts, onsiteTip } from '/admin/js/products.js';

const url = (e) => `${location.origin}/shop?e=${e.id}`;
/** 摊位码单独一页，从每场的卡片点进来 */
function code(b) {
  const l = ctx.events.filter((e) => !e.ended), id = Number(b.slice(4)) || l[0]?.id;
  if (!ctx.events.some((e) => e.id === id)) return void location.replace('#/events');
  put(view, html`<div class="head"><a class="ico" href="#/events" aria-label="返回展会">${icon('left')}</a><h1>摊位码</h1></div><div id="stand"></div>`); pageStand($('#stand'), id);
}
export async function pageEvents(b) {
  try { await Promise.all([loadEvents(), goods.list.length || loadProducts()]); } catch (e) { return fail(e); }
  if (route().a !== 'events') return;
  if (b?.startsWith('code')) return code(b);
  draw();
  if (b && can('admin')) edit(b);
}
function draw() {
  const now = ctx.events.filter((e) => !e.ended), old = ctx.events.filter((e) => e.ended);
  patch(view, html`<div class="head"><h1>展会</h1>${can('admin') && html`<a class="btn sm" href="#/events/new">${icon('plus')}新增</a>`}</div>
    ${now.length ? html`<div class="venues">${now.map(card)}</div>` : none(can('admin') ? '还没有展会' : '没有分给你的展会', can('admin') ? html`<p class="hint">建一场，填上时间地点，再选卖哪些，前台马上就能下单。</p><a class="btn" href="#/events/new">新建一场</a>` : html`<p class="hint">让管理员在「账号」里把场次分给你</p>`)}
    ${old.length > 0 && html`<details class="old"><summary>已结束 ${old.length} 场</summary><div class="venues">${old.map(card)}</div></details>`}`);
}
const card = (e) => html`<article class="venue ${e.status} ${e.ended ? 'ended' : ''}"><header><span class="num">${eventDays(e) || '没填日期'}</span>${e.ended ? html`<em>已结束</em>` : e.status === 'off' ? html`<em>没显示</em>` : !e.accepting && html`<em class="warn">暂停接单</em>`}</header>
  <h2>${e.name}</h2><p>${eventPlace(e) || '没填地点'}</p><p>${e.days.length ? '每天的摊位或时间不一样' : e.hours}</p><ul><li><b class="num">${e.goods}</b>种商品</li><li><b class="num">${e.pending}</b>笔待取</li></ul>
  <footer>${can('admin') && html`<a class="btn soft sm" href="#/events/${e.id}">编辑</a>`}<button class="btn sm" data-act="e-goods" data-id="${e.id}">选商品</button>${!e.ended && html`<a class="btn soft sm" href="#/events/code${e.id}" title="二维码和海报，打印贴在摊位上">${icon('qr')}摊位码</a>`}${!e.ended && can('admin') && html`<a class="btn soft sm" href="#/deals/${e.id}">${icon('gift')}优惠</a><button class="btn soft sm" data-act="shout" data-id="${e.id}">${icon('bell')}发通知</button>`}${can('admin') && html`<button class="ico" data-act="e-copy" data-id="${e.id}" aria-label="复制一场" title="复制一场">${icon('copy')}</button>${can('super') && html`<a class="ico" href="/manage#/shows/${e.id}" aria-label="这场的总账" title="这场的总账">${icon('chart')}</a>`}${e.post && html`<a class="ico" href="#/posts/${e.post}" aria-label="这场的公告" title="这场的公告">${icon('news')}</a>`}`}<button class="ico" data-act="e-link" data-id="${e.id}" aria-label="复制这场的网址" title="复制网址">${icon('link')}</button>${!e.ended && sw('acc', e.accepting, '接单', `data-act="e-acc" data-id="${e.id}"`)}</footer></article>`;

/** 最近的几场，地点、时间、备注能照搬 */
const past = () => [...ctx.events].filter((e) => e.place || e.city).sort((a, b) => b.id - a.id).slice(0, 4);
function edit(id) {
  const mine = location.hash;
  const src = ctx.events.find((x) => x.id === Number(id));
  if (id !== 'new' && !src) return void (location.hash = '#/events');
  const data = src ? { name: src.name, city: src.city, place: src.place, booth: src.booth, hours: src.hours, note: src.note, startsOn: src.startsOn, endsOn: src.endsOn, on: src.status === 'on', seen: src.updatedAt, byDay: src.days.length > 0, days: Object.fromEntries(src.days.map((x) => [x.date, x])), tell: true } : { name: '', city: '', place: '', booth: '', hours: '', note: '', startsOn: '', endsOn: '', on: true, byDay: false, days: {} };
  panel({
    title: src ? '编辑展会' : '新增展会', data, draft: 'e:' + id,
    body: (p) => html`<section class="part">${!src && past().length > 0 && html`<div class="why like"><span>照着以前的填</span>${past().map((e) => html`<button type="button" class="btn soft sm" data-like="${e.id}">${e.name}</button>`)}</div>`}${field('展会名称', input('name', p.name, 'maxlength="40" placeholder="例如 CP32"'))}
      <div class="two">${field('开始日期', input('startsOn', p.startsOn, 'type="date"'))}${field('结束日期', input('endsOn', p.endsOn, 'type="date"'), '过了这天，前台自动不再显示')}</div>
      <div class="two">${field('城市', input('city', p.city, 'maxlength="12" placeholder="上海"'))}${field('摊位号', input('booth', p.booth, 'maxlength="30" placeholder="A12"'))}</div>
      ${field('取货地点', input('place', p.place, 'maxlength="80" placeholder="国家会展中心 3 号馆"'))}${field('取货时间', input('hours', p.hours, 'maxlength="40" placeholder="10:00–16:30"'))}${field('备注', input('note', p.note, 'maxlength="200" placeholder="选填，顾客选展会时看得到"'))}<div id="byday"></div>${src?.post && src.status === 'on' && src.startsOn && !src.ended && html`<div class="f">${sw('tell', p.tell, '日期、摊位、时间改了，在公告里记一条')}<small>顾客在公告里看得到从哪改到哪。只是改错别字就关掉</small></div>`}</section>`,
    foot: html`${src && html`<button class="ico" data-k="del" aria-label="删除展会">${icon('trash')}</button>`}${sw('on', data.on, '前台显示')}`,
    saveText: src ? '保存' : '保存，去选商品',
    setup(d, p, keep) {
      /** 好几天的展：打开开关，一天一行。没填的和上面一样 */
      const dates = () => { const a = p.startsOn || p.endsOn, b = p.endsOn || a, out = []; if (a) for (let x = Date.parse(a); x <= Date.parse(b) && out.length < 31; x += 864e5) out.push(new Date(x).toISOString().slice(0, 10)); return out; };
      const rows = () => { const l = dates(); patch($('#byday', d), l.length > 1 && html`${sw('byDay', p.byDay, '每天的摊位或时间不一样')}${p.byDay && html`<p class="hint">只填不一样的，空着的和上面一样。</p><div class="daytab"><span></span><b>摊位号</b><b>时间</b><b>地点</b>${l.map((x, i) => html`<span><i class="dayno">DAY ${i + 1}</i>${oneDay(x, true)}</span>${[['booth', '摊位号', p.booth, 30], ['hours', '时间', p.hours, 40], ['place', '地点', p.place, 80]].map(([k, n, same, max]) => html`<input data-day="${x}" data-k="${k}" aria-label="DAY ${i + 1} ${n}" maxlength="${max}" value="${p.days[x]?.[k] || ''}" placeholder="${same || '没填'}">`)}`)}</div>`}`); };
      rows();
      d.addEventListener('click', (e) => { const o = ctx.events.find((x) => String(x.id) === e.target.closest('[data-like]')?.dataset.like); if (!o) return; for (const k of ['city', 'place', 'hours', 'note']) { p[k] = o[k]; $(`[name=${k}]`, d).value = o[k]; } keep(); rows(); toast('地点和时间填好了，改一下名称、日期、摊位号'); });
      d.addEventListener('input', (e) => { const t = e.target; if (!t.dataset.day) return; (p.days[t.dataset.day] ??= { date: t.dataset.day })[t.dataset.k] = t.value; keep(); });
      d.addEventListener('change', (e) => { if (['startsOn', 'endsOn', 'byDay', 'booth', 'hours', 'place'].includes(e.target.name)) rows(); });
      d.addEventListener('click', async (e) => {
        if (e.target.closest('[data-k]')?.dataset.k !== 'del' || !(await ask({ title: `删除「${src.name}」？`, body: '以前的订单还能查到。这场的公告会一起删，写过内容的留成草稿', ok: '删除', danger: true }))) return;
        try { await api('DELETE', '/api/admin/events/' + src.id); d.close(); toast('已删除'); await loadEvents(); draw(); } catch (x) { fail(x); }
      });
    },
    async save(p, d) {
      if (!p.name.trim()) return stop(d, 'name', '还没填展会名称');
      if (p.startsOn && p.endsOn && p.endsOn < p.startsOn) return stop(d, 'endsOn', '结束日期早于开始日期');
      const body = { ...p, days: p.byDay ? Object.values(p.days) : [], status: p.on ? 'on' : 'off', accepting: src?.accepting ?? true }, { event } = await (src ? store409('/api/admin/events/' + src.id, body) : api('POST', '/api/admin/events', body));
      toast('已保存'); await loadEvents(); draw();
      if (!src) setTimeout(() => pickGoods(event.id), 50);
    },
    closed: () => { if (location.hash === mine && route().b) location.replace('#/events'); }, // 已经去了别处就不动
  });
}
const others = (id) => ctx.events.filter((x) => x.id !== id && x.goods > 0).sort((a, b) => b.id - a.id).slice(0, 4);
/** 勾选这场卖哪些，顺手填带去的数量 */
async function pickGoods(id) {
  const e = ctx.events.find((x) => x.id === id);
  let had;
  try { had = (await api('GET', `/api/admin/events/${id}/goods`)).goods; await Promise.all([loadProducts(), loadOnsite()]); } catch (x) { return fail(x); }
  const was = new Map(had.map((g) => [g.skuId, g.stock ?? '']));
  panel({
    title: `${e.name} 卖什么`, draft: '', data: { on: goods.list.filter((p) => p.skus.some((s) => was.has(s.id))).map((p) => p.id), stock: Object.fromEntries(was), q: '' },
    body: () => html`<div class="pick-bar"><input type="search" id="gq" placeholder="搜索" aria-label="搜索商品"><button type="button" class="btn soft sm" data-g="all">全选</button><button type="button" class="btn soft sm" data-g="none">全不选</button></div>${others(id).length > 0 && html`<div class="why like"><span>和这场卖一样的</span>${others(id).map((x) => html`<button type="button" class="btn soft sm" data-same="${x.id}">${x.name}</button>`)}</div>`}<p class="hint">勾上就会出现在这一场。后面填「网上还能订」：顾客现在还能下几件，留空为不限。只管网上，不动仓库；带货去现场用「装箱」，数实物用「盘点」。</p><div id="gl"></div>`,
    setup(d, p) {
      const list = () => goods.list.filter((x) => !p.q || (x.name + x.category).toLowerCase().includes(p.q.toLowerCase()));
      const show = () => put($('#gl', d), list().map((x) => { const on = p.on.includes(x.id); return html`<div class="spot ${on ? 'on' : ''}"><label class="check"><input type="checkbox" data-p="${x.id}" ${raw(on ? 'checked' : '')}>${pic(x.images[0])}<b>${x.name}</b><span>${x.status === 'off' ? '已下架' : cost(Math.min(...x.skus.map((s) => s.price)))}</span></label>${on && html`<div class="stocks">${x.skus.map((s) => html`<label>${s.specName}<em>网上还能订</em><input data-s="${s.id}" inputmode="numeric" maxlength="6" placeholder="不限" value="${p.stock[s.id] ?? ''}"><span data-tip="${s.id}">${onsiteTip(id, s.id, p.stock[s.id])}</span></label>`)}</div>`}</div>`; }));
      show();
      d.addEventListener('input', (ev) => { const t = ev.target; if (t.id === 'gq') { p.q = t.value.trim(); show(); } if (t.dataset.s) { p.stock[t.dataset.s] = t.value; put($(`[data-tip="${t.dataset.s}"]`, d), onsiteTip(id, Number(t.dataset.s), t.value)); } });
      d.addEventListener('change', (ev) => { const x = Number(ev.target.dataset.p); if (!x) return; p.on = ev.target.checked ? [...p.on, x] : p.on.filter((y) => y !== x); show(); });
      d.addEventListener('click', (ev) => { const o = Number(ev.target.closest('[data-same]')?.dataset.same); if (o) { p.on = goods.list.filter((x) => x.at[o]).map((x) => x.id); show(); return toast('勾好了，网上还能订几件要另外填'); } const g = ev.target.closest('[data-g]')?.dataset.g; if (!g) return; const ids = list().map((x) => x.id); p.on = g === 'all' ? [...new Set([...p.on, ...ids])] : p.on.filter((x) => !ids.includes(x)); show(); });
    },
    async save(p, d) {
      const out = [];
      for (const x of goods.list.filter((y) => p.on.includes(y.id))) for (const s of x.skus) {
        const v = String(p.stock[s.id] ?? '').trim();
        if (v && !/^\d{1,6}$/.test(v)) return stop(d, `[data-s="${s.id}"]`, '数量填整数，留空为不限');
        out.push({ skuId: s.id, ...(was.has(s.id) && v === String(was.get(s.id)) ? {} : { stock: v === '' ? null : Number(v) }) }); // 没动过就不传，避免覆盖刚卖掉的
      }
      await api('PUT', `/api/admin/events/${id}/goods`, { goods: out });
      toast('已保存，前台已更新'); await Promise.all([loadEvents(), loadProducts()]); draw();
    },
  });
}
const byId = (b) => ctx.events.find((e) => e.id === Number(b.dataset.id));
export const eventActs = {
  'e-goods': (b) => busy(b, () => pickGoods(Number(b.dataset.id))),
  'e-copy': (b) => busy(b, async () => { try { const { event } = await api('POST', `/api/admin/events/${b.dataset.id}/copy`, {}); await loadEvents(); location.hash = '#/events/' + event.id; toast('已复制，改好日期地点再显示'); } catch (e) { fail(e); } }),
  'e-link': (b) => copy(url(byId(b)), '这场的网址已复制'),
  async 'e-acc'(b) { const e = byId(b), on = b.checked; try { await api('PUT', `/api/admin/events/${e.id}/accepting`, { on }); e.accepting = on; draw(); toast(on ? `${e.name} 开始接单` : `${e.name} 暂停接单`); } catch (x) { b.checked = !on; fail(x); } },
};
