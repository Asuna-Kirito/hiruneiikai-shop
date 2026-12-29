/* 顾客反馈 */
import { $, $$, html, icon, put, when } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { store } from '/js/lib/store.js';
import { api, can, ctx, fail, none, route, view } from '/admin/js/core.js';

const STATE = { wait: '正在发', sent: '已发出', fail: '没发出去' };
const KIND = { bug: '出错', idea: '建议', other: '其他' };
/** 常用的开头，点一下填进去再改 */
const QUICK = [['收到了', '您好，您的反馈我们已经收到，正在核实，有结果后会再回信告诉您。'], ['修好了', '您好，您反馈的问题已经修复，请刷新页面后再试一次。如果还有问题，欢迎继续告诉我们。'], ['谢谢建议', '您好，谢谢您的建议，我们已经记下，会在之后的更新中考虑。'], ['想了解更多', '您好，为了查清楚您遇到的问题，想请您补充几点：\n1. 用的是什么手机或电脑、什么浏览器？\n2. 当时点了什么？\n3. 方便的话附一张截图，直接回复这封邮件即可。']];
let done = false, mail = {};
export async function pageFeedback() {
  put(view, html`<div class="head"><h1>反馈</h1></div><div class="bar"><div class="seg">${[['', '没处理'], ['1', '已处理']].map(([k, n]) => html`<button data-act="fb-seg" data-s="${k}" aria-pressed="${String(!!k === done)}">${n}</button>`)}</div></div><div id="fbs"></div>`);
  const box = $('#fbs');
  box.oninput = (e) => { const f = e.target.closest('.answer'); if (f && ['body', 'mail'].includes(e.target.name)) store.set((e.target.name === 'mail' ? 'to:' : 're:') + f.dataset.id, e.target.value); }; // 写到一半刷新、来了新反馈，都不丢
  box.onsubmit = (e) => {
    e.preventDefault(); const f = e.target, id = f.dataset.id, end = f.end.checked;
    busy($('.btn', f), async () => {
      try { await api('POST', `/api/admin/feedback/${id}/reply`, { body: f.body.value, mail: f.mail.value.trim(), done: end }); store.del('re:' + id); store.del('to:' + id); toast(end && !done ? '回信发出去了，这条收进「已处理」' : '回信发出去了'); await load(); setTimeout(load, 4000); } catch (x) { if (x.code === 'MAIL_OFF') toast(x.message, true, can('super') ? { label: '去打开', run: () => { location.hash = '#/settings/mail'; } } : null); else fail(x); }
    });
  };
  await load();
}
async function load() {
  let r;
  try { r = await api('GET', '/api/admin/feedback' + (done ? '?done=1' : '')); } catch (e) { return fail(e); }
  ctx.feedback = r.open; ctx.menu(); mail = r.mail;
  if (route().a !== 'feedback') return;
  const at = document.activeElement?.closest?.('.answer')?.dataset.id, name = document.activeElement?.name, pos = document.activeElement?.selectionStart;
  put($('#fbs'), html`${!mail.on && html`<p class="warnbox">邮箱服务没开，回信发不出去。${can('super') ? html`<a href="#/settings/mail">去打开</a>` : '请超级管理员在「设置 → 邮箱服务」里打开'}</p>`}${mail.error && html`<p class="warnbox">最近一封信没发出去：${mail.error}</p>`}${r.feedback.length ? html`<div class="tks">${r.feedback.map(ticket)}</div>` : none(done ? '还没有处理过的' : '没有新反馈')}`);
  const now = at && ['body', 'mail'].includes(name) && $(`.answer[data-id="${at}"] [name=${name}]`); if (now) { now.focus(); try { now.setSelectionRange(pos, pos); } catch { /* 邮箱框不支持 */ } } // 正在写的时候来了新反馈：光标留在原处
}
/** 一条反馈就是一张工单：左边是对方说的，右边是我们回的，最下面写回信 */
function ticket(f) {
  const to = store.get('to:' + f.id, '') || f.mail || f.guess, last = f.replies.at(-1);
  return html`<article class="box tk"><header><b class="num">#${f.id}</b><b class="kind ${f.kind}">${KIND[f.kind]}</b>${last && html`<b class="kind ok">已回复</b>`}<span class="mute">${when(f.at)}</span><button class="btn sm soft" data-act="fb-done" data-id="${f.id}">${done ? '放回没处理' : '处理好了'}</button><button class="ico" data-act="fb-del" data-id="${f.id}" aria-label="删除" title="删除">${icon('trash')}</button></header>
    <div class="talk"><div class="from"><p class="pre">${f.body}</p><small>${f.contact ? html`对方留的：<b class="sel">${f.contact}</b>` : '对方没留联系方式'}</small><details><summary>设备信息</summary><p class="mute sel">${f.page}<br>${f.agent}</p>${f.errors && html`<p class="pre bad">${f.errors}</p>`}</details></div>
      ${f.replies.map((r) => html`<div class="us ${r.state}"><p class="pre">${r.body}</p><small>${r.who} 回给 ${r.mailTo}　${when(r.at)}　<b>${STATE[r.state]}</b>${r.state === 'fail' && html`　<button class="lnk" data-act="fb-again" data-id="${f.id}" data-r="${r.id}">重新写进回信框</button>`}</small></div>`)}</div>
    <form class="answer" data-id="${f.id}"><label class="to"><span>发到</span><input name="mail" type="email" required maxlength="100" value="${to}" placeholder="对方的邮箱" aria-label="对方的邮箱" autocomplete="off"></label>${!f.mail && html`<p class="hint">${f.guess ? '对方只留了 QQ，这是按 QQ 号猜的邮箱，不对就改。' : '对方没留邮箱。你知道的话就填上，不知道就直接点「处理好了」。'}</p>`}
      <div class="quick">${QUICK.map(([n], i) => html`<button type="button" data-act="fb-quick" data-i="${i}">${n}</button>`)}</div><textarea name="body" maxlength="3000" required aria-label="回信" placeholder="写回信。开头的称呼、对方原来的话、社团落款会自动带上">${store.get('re:' + f.id, '')}</textarea>
      <div class="send"><button class="btn sm">${icon('mail')}${last ? '再发一封' : '发送回信'}</button><label class="check"><input type="checkbox" name="end" checked>发完就算处理好</label>${mail.from && html`<small class="mute">从 ${mail.from} 发出${mail.back && html`，对方再回会到 ${mail.back}`}</small>`}</div></form></article>`;
}
export const refreshFeedback = () => { if (route().a === 'feedback') load(); else api('GET', '/api/admin/feedback').then((r) => { ctx.feedback = r.open; ctx.menu(); }).catch(() => {}); };
export const feedbackActs = {
  'fb-quick'(b) { const a = b.closest('.answer').body, v = QUICK[Number(b.dataset.i)][1]; a.value = a.value.trim() ? a.value.trimEnd() + '\n\n' + v : v; a.dispatchEvent(new Event('input', { bubbles: true })); a.focus(); },
  'fb-again'(b) { const a = b.closest('.tk').querySelector('.answer').body; a.value = b.closest('.us').querySelector('p').textContent; a.dispatchEvent(new Event('input', { bubbles: true })); a.focus(); },
  'fb-seg'(b) { done = !!b.dataset.s; $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); load(); },
  'fb-done': (b) => busy(b, () => api('PATCH', '/api/admin/feedback/' + b.dataset.id, { done: !done }).then(load).catch(fail)),
  async 'fb-del'(b) { if (await ask({ title: '删除这条反馈？', ok: '删除', danger: true })) busy(b, () => api('DELETE', '/api/admin/feedback/' + b.dataset.id).then(() => { toast('已删除'); return load(); }).catch(fail)); },
};
