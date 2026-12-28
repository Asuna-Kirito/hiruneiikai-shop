/* 翻译：把顾客看得到的文字列出来，填英文和日文。常用词自带译法，剩下的可以一键自动翻；繁体自动转换，不用填 */
import { $, html, icon, put, raw } from '/js/lib/dom.js';
import { busy, toast } from '/js/lib/ui.js';
import { api, can, fail, none, pagerBox, route, view } from '/admin/js/core.js';

const LANG = { en: ['English', '英文'], ja: ['日本語', '日文'] }, SIZE = 40;
let data = null, show = 'miss', q = '', page = 1, edits = { en: {}, ja: {} };
export const trDirty = () => route().a === 'translate' && Object.values(edits).some((o) => Object.keys(o).length);
/** 现在显示的译文：刚改的 → 存过的 → 常用词表 */
const val = (l, s) => edits[l][s] ?? (data.tr[l][s] || data.dict[s]?.[l] || '');
const miss = (s) => ['en', 'ja'].some((l) => !val(l, s).trim()), robot = (s) => ['en', 'ja'].some((l) => data.machine[l]?.[s] && edits[l][s] === undefined);
export async function pageTr() {
  edits = { en: {}, ja: {} }; page = 1;
  try { data = await api('GET', '/api/admin/tr'); } catch (e) { return fail(e); }
  if (route().a !== 'translate') return;
  const n = data.strings.filter(miss).length;
  if (!n && show === 'miss') show = 'all';
  put(view, html`<div class="head"><h1>翻译</h1><span class="acts"><button class="btn soft" data-act="tr-auto" ${raw(n ? '' : 'disabled')}>${icon('globe')}${n ? `自动翻译剩下的 ${n} 条` : '都译好了'}</button><button class="btn" data-act="tr-save">保存</button></span></div><p class="hint">商品名、公告、展会这些你自己写的内容在这里翻。一样的字只出现一次；色纸、立牌、A 款这类常用词已经自带译法。繁体中文自动转换。没填的显示中文。</p><div id="trsay"></div>
    <div class="bar"><div class="seg" id="trseg"></div><div class="filters"><input type="search" id="tq" placeholder="搜索" aria-label="搜索" value="${q}"></div></div><div id="trl"></div>`);
  $('#tq').oninput = (e) => { q = e.target.value.trim(); page = 1; draw(); };
  $('#trl').oninput = (e) => { const t = e.target, s = data.strings[t.dataset.i]; if (t.dataset.l) edits[t.dataset.l][s] = t.value; };
  draw(); if (data.auto.running) watch();
}
function draw() {
  const n = { miss: data.strings.filter(miss).length, robot: data.strings.filter(robot).length, all: data.strings.length };
  put($('#trseg'), html`${[['miss', '没译完的'], ['robot', '机器翻的'], ['all', '全部']].map(([k, t]) => html`<button data-act="tr-show" data-v="${k}" aria-pressed="${String(k === show)}">${t} ${n[k]}</button>`)}`);
  const list = data.strings.map((s, i) => [s, i]).filter(([s]) => (show === 'all' || (show === 'miss' ? ['en', 'ja'].some((l) => !(data.tr[l][s] || data.dict[s]?.[l] || '').trim()) : robot(s))) && (!q || [s, val('en', s), val('ja', s)].join(' ').toLowerCase().includes(q.toLowerCase()))), pages = Math.max(1, Math.ceil(list.length / SIZE));
  page = Math.min(page, pages);
  put($('#trl'), list.length ? html`<ul class="trs"><li class="head-l"><span>中文</span><span>English</span><span>日本語</span></li>${list.slice((page - 1) * SIZE, page * SIZE).map(([s, i]) => html`<li class="${miss(s) ? 'miss' : ''}"><p>${s}${robot(s) && html`<em>机翻</em>`}</p>${['en', 'ja'].map((l) => html`<textarea data-l="${l}" data-i="${i}" lang="${l}" rows="1" placeholder="${LANG[l][0]}" aria-label="${LANG[l][1]}">${val(l, s)}</textarea>`)}</li>`)}</ul>${pagerBox(page, pages, 'tr-page')}` : none(show === 'miss' && !q ? '都译好了' : show === 'robot' && !q ? '没有机器翻的' : '没有找到'));
}
async function store(patch, machine = false) {
  const r = await api('PATCH', '/api/admin/tr', { ...patch, ...(machine && { machine: true }) });
  data.tr = r.tr; data.machine = r.machine;
}
const say = (h) => put($('#trsay'), h ? html`<p class="tipbox" role="status">${h}</p>` : '');
/** 翻译接口在服务器上慢慢跑，这边隔一秒看一眼 */
async function watch() {
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    if (route().a !== 'translate') return;
    let a; try { a = (await api('GET', '/api/admin/tr/auto')).auto; } catch { continue; }
    if (a.running) { say(`正在翻译，${a.done} / ${a.total}`); continue; }
    await pageTr(); if (a.error) say(`翻到一半停了：${a.error}`); else { show = 'robot'; draw(); say('翻好了，前台已经生效。扫一眼，不对的直接改。'); }
    return;
  }
}
/** 没填翻译接口时，用浏览器自带的翻译（电脑版 Chrome 138 以上，网站要是 https） */
async function byBrowser() {
  const T = self.Translator;
  for (const l of ['en', 'ja']) {
    const todo = data.strings.filter((s) => !val(l, s).trim()), opt = { sourceLanguage: 'zh', targetLanguage: l };
    if (!todo.length) continue;
    if (await T.availability(opt) === 'unavailable') throw new Error(`这个浏览器翻不了${LANG[l][1]}`);
    const t = await T.create({ ...opt, monitor: (m) => m.addEventListener('downloadprogress', (e) => say(`第一次用，正在下载${LANG[l][1]}词库 ${Math.round(e.loaded * 100)}%`)) }), out = {};
    try { for (const [i, s] of todo.entries()) { if (route().a !== 'translate') return; say(`${LANG[l][1]} ${i + 1} / ${todo.length}`); out[s] = (await Promise.all(s.split('\n').map((x) => (x.trim() ? t.translate(x) : '')))).join('\n'); } } finally { t.destroy?.(); }
    await store({ [l]: out }, true);
  }
}
export const trActs = {
  'tr-show'(b) { show = b.dataset.v; page = 1; draw(); },
  'tr-page'(b) { page = Number(b.dataset.p); draw(); scrollTo(0, 0); },
  'tr-save': (b) => busy(b, async () => { if (!trDirty()) return toast('没有改动'); try { await store(edits); edits = { en: {}, ja: {} }; toast('已保存，前台已更新'); draw(); } catch (e) { fail(e); } }),
  'tr-auto': (b) => busy(b, async () => {
    try {
      if (trDirty()) { await store(edits); edits = { en: {}, ja: {} }; }
      if (data.auto.ready) { await api('POST', '/api/admin/tr/auto', {}); say('正在翻译'); await watch(); return; }
      if ('Translator' in self) { await byBrowser(); await pageTr(); show = 'robot'; draw(); return say('翻好了，前台已经生效。扫一眼，不对的直接改。'); }
      say(html`这个浏览器没有自带翻译。两个办法：用电脑版 Chrome 打开后台再点一次（网站要有 https）；或者${can('super') ? html`在 <a href="#/settings/translator">设置 → 翻译接口</a> 填一个密钥` : '请超级管理员在「设置 → 翻译接口」填一个密钥'}，以后新内容会自己翻好。`);
    } catch (e) { say(''); fail(e); }
  }),
};
