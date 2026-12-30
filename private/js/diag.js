/* 设置 → 诊断：网站出了问题，点一下复制报告，发给帮忙修的人或 AI。也能生成一把只读钥匙，让它自己来读 */
import { $, html, icon, put, when } from '/js/lib/dom.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { api, fail, field, input, opts, panel, rawApi, route } from '/admin/js/core.js';

const here = () => route().a === 'settings' && route().b === 'diag' && !!$('#diag');
let d = null, secret = '';
export async function pageDiag(el) { secret = ''; put(el, html`<div id="diag"><section class="box"><p class="mute">正在检查</p></section></div>`); await load(); }
async function load() { try { d = await api('GET', '/api/admin/diag'); } catch (e) { return fail(e); } if (here()) draw(); }
const how = () => `读一下我网站的诊断报告，告诉我哪里有问题、怎么修。这把钥匙只能读这份报告：\n\ncurl -H "Authorization: Bearer ${secret}" ${location.origin}/api/diag`;
function draw() {
  const open = $('#diag details')?.open;
  put($('#diag'), html`<section class="box"><h2>诊断报告</h2><p class="hint">网站哪里不对劲，复制这份发给帮你修的人或 AI。里面有版本、内存、数据库、备份、更新、报错这些，没有顾客资料、账号、IP 和密码。</p><div class="add"><button class="btn" data-act="dg-copy">${icon('copy')}复制报告</button><button class="btn soft" data-act="dg-again">重新检查</button></div><details class="upd-now" ${open ? 'open' : ''}><summary>看看里面写了什么${icon('down')}</summary><pre class="upd-log" tabindex="0" aria-label="诊断报告">${d.text}</pre></details></section>
    <section class="box"><h2>只读钥匙</h2><p class="hint">不想每次复制，就生成一把钥匙，让 AI 自己来读。它只能读上面这份报告，看不到别的，也改不了任何东西。谁拿到都能读，别发到公开的地方。</p>${secret ? html`<p class="warnbox">只显示这一次。整段复制下来，发给 AI 就行。</p><pre class="upd-log" tabindex="0" aria-label="发给 AI 的话">${how()}</pre>` : ''}${d.key ? html`<ul class="kvs"><li><span>有效到</span><span>${when(d.key.until)}</span></li><li><span>上次来读</span><span>${d.key.used ? when(d.key.used) : '还没来过'}</span></li></ul>` : ''}
      <div class="add">${secret ? html`<button class="btn" data-act="dg-how">${icon('copy')}复制这段话</button>` : html`<button class="btn soft" data-act="dg-key">${d.key ? '换一把新的' : '生成钥匙'}</button>`}${d.key ? html`<button class="btn warn" data-act="dg-drop">作废</button>` : ''}</div></section>`);
}
export const diagActs = {
  'dg-copy': () => copy(d.text), 'dg-how': () => copy(how()),
  'dg-again': (b) => busy(b, () => load().then(() => toast('是最新的了'))),
  'dg-key'() {
    panel({ title: d.key ? '换一把新钥匙' : '生成只读钥匙', data: { days: '30', password: '' }, saveText: '生成', body: (p) => html`${d.key ? html`<p class="hint">旧的那把马上作废。</p>` : ''}${field('多久后自动过期', html`<select name="days">${opts([['1', '1 天'], ['7', '7 天'], ['30', '30 天'], ['90', '90 天']], p.days)}</select>`)}${field('你现在的登录密码', input('password', '', 'type="password" autocomplete="current-password" required'), '确认是你本人')}`,
      async save(p) { if (!p.password) throw new Error('先输入密码'); const r = await rawApi('POST', '/api/admin/diag/key', { days: Number(p.days), password: p.password }); secret = r.secret; d.key = r.key; if (here()) draw(); toast('生成好了'); } });
  },
  async 'dg-drop'(b) { if (!(await ask({ title: '作废这把钥匙？', body: '拿着它的马上就读不到了。', ok: '作废', danger: true }))) return; await busy(b, () => api('DELETE', '/api/admin/diag/key').then(() => { secret = ''; d.key = null; draw(); toast('作废了'); }).catch(fail)); },
};
