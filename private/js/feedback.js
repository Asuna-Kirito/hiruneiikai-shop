/* 顾客反馈 */
import { $, $$, html, icon, put, when } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { store } from '/js/lib/store.js';
import { api, can, ctx, fail, none, route, view } from '/admin/js/core.js';

const STATE = { wait: '正在发', sent: '已发出', fail: '没发出去，可以再发一封' };
const KIND = { bug: '出错', idea: '建议', other: '其他' };
let done = false;
export async function pageFeedback() {
  put(view, html`<div class="head"><h1>反馈</h1></div><div class="bar"><div class="seg">${[['', '没处理'], ['1', '已处理']].map(([k, n]) => html`<button data-act="fb-seg" data-s="${k}" aria-pressed="${String(!!k === done)}">${n}</button>`)}</div></div><div id="fbs"></div>`);
  const box = $('#fbs');
  box.oninput = (e) => { const f = e.target.closest('.answer'); if (f) store.set('re:' + f.dataset.id, e.target.value); }; // 写到一半刷新、来了新反馈，都不丢
  box.onsubmit = (e) => {
    e.preventDefault(); const f = e.target, id = f.dataset.id;
    busy($('.btn', f), async () => {
      try { await api('POST', `/api/admin/feedback/${id}/reply`, { body: f.body.value }); store.del('re:' + id); toast('回信已交给邮箱服务，这条收进「已处理」'); await load(); } catch (x) { if (x.code === 'MAIL_OFF') toast(x.message, true, can('super') ? { label: '去打开', run: () => { location.hash = '#/settings/mail'; } } : null); else fail(x); }
    });
  };
  await load();
}
async function load() {
  let r;
  try { r = await api('GET', '/api/admin/feedback' + (done ? '?done=1' : '')); } catch (e) { return fail(e); }
  ctx.feedback = r.open; ctx.menu();
  if (route().a !== 'feedback') return;
  const at = document.activeElement?.closest?.('.answer')?.dataset.id, pos = document.activeElement?.selectionStart;
  put($('#fbs'), r.feedback.length ? html`<div class="fbs">${r.feedback.map((f) => html`<article class="box"><header><b class="kind ${f.kind}">${KIND[f.kind]}</b><span class="mute">${when(f.at)}</span></header><p class="pre">${f.body}</p>${f.contact && html`<p>联系方式　<b class="sel">${f.contact}</b></p>`}
    ${f.replies.length > 0 && html`<ul class="said">${f.replies.map((r) => html`<li class="${r.state}"><p class="pre">${r.body}</p><small>${r.who}　${when(r.at)}　${STATE[r.state]}</small></li>`)}</ul>`}
    ${f.mail ? html`<form class="answer" data-id="${f.id}"><textarea name="body" maxlength="3000" required aria-label="回信" placeholder="写回信，发到 ${f.mail}">${store.get('re:' + f.id, '')}</textarea><button class="btn sm">${icon('mail')}${f.replies.length ? '再发一封' : '发送回信'}</button></form>` : html`<p class="hint">${f.contact ? '没留邮箱，按上面的联系方式找对方' : '没留联系方式'}</p>`}
    <details><summary>设备信息</summary><p class="mute sel">${f.page}<br>${f.agent}</p>${f.errors && html`<p class="pre bad">${f.errors}</p>`}</details><footer><button class="btn sm ${done ? 'soft' : ''}" data-act="fb-done" data-id="${f.id}">${done ? '放回没处理' : '处理好了'}</button><button class="ico" data-act="fb-del" data-id="${f.id}" aria-label="删除">${icon('trash')}</button></footer></article>`)}</div>` : none(done ? '还没有处理过的' : '没有新反馈'));
  const now = at && $(`.answer[data-id="${at}"] textarea`); if (now) { now.focus(); now.setSelectionRange(pos, pos); } // 正在写的时候来了新反馈：光标留在原处
}
export const refreshFeedback = () => { if (route().a === 'feedback') load(); else api('GET', '/api/admin/feedback').then((r) => { ctx.feedback = r.open; ctx.menu(); }).catch(() => {}); };
export const feedbackActs = {
  'fb-seg'(b) { done = !!b.dataset.s; $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); },
  'fb-done': (b) => busy(b, () => api('PATCH', '/api/admin/feedback/' + b.dataset.id, { done: !done }).then(load).catch(fail)),
  async 'fb-del'(b) { if (await ask({ title: '删除这条反馈？', ok: '删除', danger: true })) busy(b, () => api('DELETE', '/api/admin/feedback/' + b.dataset.id).then(() => { toast('已删除'); return load(); }).catch(fail)); },
};
