/* 翻译：把顾客看得到的文字全列出来，一行一条，填英文和日文。繁体自动转换，不用填 */
import { $, html, put } from '/js/lib/dom.js';
import { busy, toast } from '/js/lib/ui.js';
import { api, save, fail, none, route, view } from '/admin/js/core.js';

let data = null, only = true, q = '';
export async function pageTr() {
  try { data = await api('GET', '/api/admin/tr'); } catch (e) { return fail(e); }
  if (route().a !== 'translate') return;
  put(view, html`<div class="head"><h1>翻译</h1><button class="btn" data-act="tr-save">保存</button></div><p class="hint">商品名、公告、展会这些你自己写的内容，英文和日文在这里填；没填的会显示中文。繁体中文自动转换。按钮和提示语已经译好，不在这里。</p>
    <div class="bar"><div class="seg"><button data-act="tr-only" data-v="1" aria-pressed="${String(only)}">没译完的</button><button data-act="tr-only" data-v="" aria-pressed="${String(!only)}">全部</button></div><div class="filters"><input type="search" id="tq" placeholder="搜索" aria-label="搜索" value="${q}"></div></div><div id="trl"></div>`);
  $('#tq').oninput = (e) => { q = e.target.value.trim(); draw(); };
  $('#trl').oninput = (e) => { const t = e.target; if (t.dataset.l) data.tr[t.dataset.l][data.strings[t.dataset.i]] = t.value; };
  draw();
}
function draw() {
  const miss = (s) => !data.tr.en[s]?.trim() || !data.tr.ja[s]?.trim(), list = data.strings.map((s, i) => [s, i]).filter(([s]) => (!only || miss(s)) && (!q || [s, data.tr.en[s], data.tr.ja[s]].join(' ').toLowerCase().includes(q.toLowerCase())));
  put($('#trl'), list.length ? html`<ul class="trs"><li class="head-l"><span>中文</span><span>English</span><span>日本語</span></li>${list.map(([s, i]) => html`<li class="${miss(s) ? 'miss' : ''}"><p>${s}</p>${['en', 'ja'].map((l) => html`<textarea data-l="${l}" data-i="${i}" lang="${l}" rows="1" placeholder="${l === 'en' ? 'English' : '日本語'}" aria-label="${l === 'en' ? '英文' : '日文'}">${data.tr[l][s] || ''}</textarea>`)}</li>`)}</ul>` : none(only && !q ? '都译好了' : '没有找到'));
}
export const trActs = {
  'tr-only'(b) { only = !!b.dataset.v; document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); draw(); },
  'tr-save': (b) => busy(b, () => save('/api/admin/tr', { ...data.tr, seen: data.seen }).then((r) => { data.tr = r.tr; data.seen = r.seen; toast('已保存，前台已更新'); draw(); }).catch(fail)),
};
