/* 顾客反馈 */
import { $, $$, html, icon, put, when } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { api, ctx, fail, none, route, view } from '/admin/js/core.js';

const KIND = { bug: '出错', idea: '建议', other: '其他' };
let done = false;
export async function pageFeedback() {
  put(view, html`<div class="head"><h1>反馈</h1></div><div class="bar"><div class="seg">${[['', '没处理'], ['1', '已处理']].map(([k, n]) => html`<button data-act="fb-seg" data-s="${k}" aria-pressed="${String(!!k === done)}">${n}</button>`)}</div></div><div id="fbs"></div>`);
  await load();
}
async function load() {
  let r;
  try { r = await api('GET', '/api/admin/feedback' + (done ? '?done=1' : '')); } catch (e) { return fail(e); }
  ctx.feedback = r.open; ctx.menu();
  if (route().a !== 'feedback') return;
  put($('#fbs'), r.feedback.length ? html`<div class="fbs">${r.feedback.map((f) => html`<article class="box"><header><b class="kind ${f.kind}">${KIND[f.kind]}</b><span class="mute">${when(f.at)}</span></header><p class="pre">${f.body}</p>${f.contact && html`<p>联系方式　<b class="sel">${f.contact}</b></p>`}
    <details><summary>设备信息</summary><p class="mute sel">${f.page}<br>${f.agent}</p>${f.errors && html`<p class="pre bad">${f.errors}</p>`}</details><footer><button class="btn sm ${done ? 'soft' : ''}" data-act="fb-done" data-id="${f.id}">${done ? '放回没处理' : '处理好了'}</button><button class="ico" data-act="fb-del" data-id="${f.id}" aria-label="删除">${icon('trash')}</button></footer></article>`)}</div>` : none(done ? '还没有处理过的' : '没有新反馈'));
}
export const refreshFeedback = () => { if (route().a === 'feedback') load(); else api('GET', '/api/admin/feedback').then((r) => { ctx.feedback = r.open; ctx.menu(); }).catch(() => {}); };
export const feedbackActs = {
  'fb-seg'(b) { done = !!b.dataset.s; $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); },
  'fb-done': (b) => busy(b, () => api('PATCH', '/api/admin/feedback/' + b.dataset.id, { done: !done }).then(load).catch(fail)),
  async 'fb-del'(b) { if (await ask({ title: '删除这条反馈？', ok: '删除', danger: true })) busy(b, () => api('DELETE', '/api/admin/feedback/' + b.dataset.id).then(() => { toast('已删除'); return load(); }).catch(fail)); },
};
