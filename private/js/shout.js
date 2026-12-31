/* 活动通知：写一句话，每一页顶上马上滚起来，商店里也有。展会卡片、公告页、摊主模式里都能发 */
import { $, html, put } from '/js/lib/dom.js';
import { toast } from '/js/lib/ui.js';
import { api, ctx, fail, field, loadEvents, opts, panel, stand, stop } from '/admin/js/core.js';

const QUICK = ['现在开始打折，结算自动减', '签售马上开始，来摊位排队', '新到一批货，先到先得', '摊位临时换到【】', '还有半小时收摊'];
export async function shout(event = 0) {
  let on; try { [{ live: on }] = await Promise.all([api('GET', '/api/admin/shout'), !ctx.events.length && loadEvents()]); } catch (e) { return fail(e); }
  const s = stand(), mine = () => on.filter((x) => !s || !x.to || x.to.id === s.event);
  const list = (d) => put($('[data-on]', d), mine().length ? html`<h3>正在滚的</h3><ul class="kvs">${mine().map((x) => html`<li><span>${x.to ? `${x.to.name}：` : ''}${x.text}</span><button type="button" class="btn soft sm" data-down="${x.id}">撤下</button></li>`)}</ul>` : '');
  panel({ title: '发活动通知', data: { text: '', event: String(s?.event || event || '') }, saveText: '马上发出去',
    body: (p) => html`${field('通知内容', html`<textarea name="text" maxlength="80" placeholder="例如 下午两点抽奖，凭取件码参加">${p.text}</textarea>`, '一句话说清楚。主页、公告、商店每一页顶上滚动显示，开着的页面也会马上弹一下')}<div class="why">${QUICK.map((x) => html`<button type="button" class="btn soft sm" data-t="${x}">${x}</button>`)}</div>${field('发给谁', html`<select name="event">${opts([...(s ? [] : [['', '所有人']]), ...ctx.events.filter((e) => !e.ended).map((e) => [e.id, `${e.name} 的顾客`])], p.event)}</select>`, '只发给一场的，在商店里选了别的场就看不到；那场结束自己撤下。发给所有人的挂七天')}<div data-on></div>`,
    setup(d, p) {
      list(d); d.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-t]')?.dataset.t, x = e.target.closest('[data-down]'); if (t) { p.text = t; const i = $('[name=text]', d); i.value = t; i.focus(); const at = t.indexOf('【】'); if (at >= 0) i.setSelectionRange(at, at + 2); }
        if (x) { x.disabled = true; try { await api('PATCH', '/api/admin/posts/' + x.dataset.down, { flash: false }); on = on.filter((y) => y.id !== x.dataset.down); list(d); toast('撤下了'); } catch (y) { fail(y); x.disabled = false; } }
      });
    },
    async save(p, d) { if (!p.text.trim() || p.text.includes('【】')) return stop(d, 'text', p.text.trim() ? '把【】里的填上' : '写一句话'); await api('POST', '/api/admin/shout', { text: p.text, eventId: Number(p.event) || 0 }); toast('发出去了，顾客马上看到'); dispatchEvent(new Event('shouted')); } });
}
export const shoutActs = { shout: (b) => shout(Number(b.dataset.id) || 0) };
