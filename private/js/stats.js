/* 数据：走势、排行、各场对比、库存预警、服务器状态 */
import { $, html, put, raw, when, yuan } from '/js/lib/dom.js';
import { api, can, ctx, DAY, dayText, eventBox, fail, loadEvents, rangeBox, span, view } from '/admin/js/core.js';
import { chart } from '/admin/js/chart.js';

const f = { range: 'week', from: '', to: '', event: '' };
let seq = 0;
export async function pageStats(quiet) {
  if (quiet !== true) {
    if (!ctx.events.length) await loadEvents().catch(() => {});
    put(view, html`<div class="head"><h1>数据</h1><div class="filters" id="sf"></div></div><div id="sb"></div>`);
    const bar = () => put($('#sf'), html`${ctx.events.length > 1 && eventBox(f.event)}${rangeBox(f, ['today', 'yest', 'week', 'month', 'all', 'pick'])}`);
    bar();
    $('#sf').onchange = (e) => { const k = e.target.dataset.r; if (k) { f[k] = e.target.value; if (k === 'range') bar(); pageStats(true); } };
  }
  const my = ++seq, now = Date.now(), [from, to] = span(f);
  let d, sys;
  try { [d, sys] = await Promise.all([api('GET', `/api/admin/stats?from=${from || now - 1095 * DAY}&to=${to || now}&event=${f.event}`), can('admin') ? api('GET', '/api/admin/system') : null]); } catch (e) { return fail(e); }
  if (my !== seq || !$('#sb')) return;
  const logOn = $('#logs')?.open;
  const num = (n, v) => html`<div><span>${n}</span><b>${v}</b></div>`, rank = (l, key) => { const max = l[0]?.[key] || 1; return html`<ul class="rank">${l.map((x) => html`<li><span>${x.name || '–'}</span><span class="num">${x[key]} ${key === 'qty' ? '件' : '笔'}　${yuan(x.amount)}</span><i style="--w:${(x[key] / max * 100).toFixed(1)}%"></i></li>`)}</ul>`; };
  const mb = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB'), hrs = (s) => (s > 86400 ? Math.floor(s / 86400) + ' 天' : Math.floor(s / 3600) + ' 小时');
  const line = (k, v, bad) => html`<li><span>${k}</span><span class="${bad ? 'bad' : ''}">${v}</span></li>`, nil = html`<p class="mute">暂无</p>`;
  put($('#sb'), html`<div class="nums">${num('订单', d.orders)}${num('金额', yuan(d.amount))}${num('客单价', yuan(d.average))}${num('已取', d.picked)}${num('待取', d.pending)}${num('取消', d.cancelled)}${num('平均取货', d.waitMs ? (d.waitMs < 36e5 ? Math.round(d.waitMs / 6e4) + ' 分' : d.waitMs < DAY ? (d.waitMs / 36e5).toFixed(1) + ' 时' : (d.waitMs / DAY).toFixed(1) + ' 天') : '–')}</div>
    ${shows(d.shows)}
    <div class="duo"><section><h2>订单数</h2><div class="plot" id="p1"></div></section><section><h2>金额</h2><div class="plot" id="p2"></div></section></div>
    <div class="duo"><section><h2>卖得最好</h2>${d.top.length ? rank(d.top, 'qty') : nil}</section>
      <section><h2>快没货了</h2>${d.low.length ? html`<ul class="kvs">${d.low.map((x) => html`<li><a href="#/products/${x.id}">${x.name} ${x.spec}<small>${x.event}</small></a><span class="${x.stock ? '' : 'bad'}">${x.stock ? '剩 ' + x.stock : '售罄'}</span></li>`)}</ul>` : html`<p class="mute">库存充足</p>`}</section>
      ${sys && html`<section><h2>服务器</h2><ul class="kvs">${line('状态', sys.healthy ? '正常' : '数据库写入失败', !sys.healthy)}${line('已运行', hrs(sys.uptime))}${line('在线访客', sys.online)}${line('响应延迟', sys.lagMs + ' ms', sys.lagMs > 200)}${line('内存', mb(sys.memory))}${line('数据库', `${mb(sys.dbSize)}，${sys.orders} 笔`)}${line('磁盘剩余', sys.diskFree == null ? '–' : mb(sys.diskFree), sys.diskFree < 1e9)}${line('最近备份', sys.backup ? sys.backup.slice(0, 10) : '还没有', !sys.backup)}${sys.mail && line('待发邮件', sys.mail.waiting + (sys.mail.lastError ? '，' + sys.mail.lastError : ''), !!sys.mail.lastError)}</ul></section>`}</div>
    ${can('super') && html`<details class="box logs" id="logs"><summary><h2>操作记录</h2><span class="mute">谁改了价、删了什么、发了什么</span></summary><div></div></details>`}
    <details class="tablebox"><summary>查看明细表</summary><table><tr><th>时间</th><th>订单</th><th>金额</th></tr>${d.series.map((x) => html`<tr><td>${d.hourly ? when(x.at) : dayText(x.at)}</td><td>${x.orders}</td><td>${yuan(x.amount)}</td></tr>`)}</table></details>`);
  if (logOn) $('#logs').open = true;
  chart($('#p1'), d, 'orders', (v) => v + ' 笔');
  chart($('#p2'), d, 'amount', yuan);
}
/** 点某一场只看这一场，再点一次看全部 */
const showCard = (x) => { const all = x.picked + x.pending, pc = all ? Math.round(x.picked / all * 100) : 0; return html`<button data-act="st-ev" data-id="${x.id}" aria-pressed="${String(String(x.id) === f.event)}"><b>${x.name || '–'}</b><small>${[x.city, x.startsOn && x.startsOn.slice(5) + (x.endsOn > x.startsOn ? ' 到 ' + x.endsOn.slice(5) : '')].filter(Boolean).join('　')}</small>
      <span class="pc"><strong class="num">${pc}%</strong>提货率</span><i class="bar" style="--p:${pc}%"></i><dl><div><dt>已取</dt><dd>${x.picked}</dd></div><div><dt>待取</dt><dd>${x.pending}</dd></div><div><dt>取消</dt><dd>${x.cancelled}</dd></div><div><dt>已收</dt><dd>${yuan(x.got)}</dd></div><div><dt>待收</dt><dd>${yuan(x.due)}</dd></div></dl></button>`; };
/** 各场实时：没结束、或还有人没取的才摆出来；结束了的折起来；一场都没有就整块不显示 */
let oldOpen = false;
function shows(l) {
  const today = dayText(Date.now()), on = l.filter((x) => x.pending > 0 || (x.name && (!x.endsOn || x.endsOn >= today) && x.orders > 0)), off = l.filter((x) => !on.includes(x));
  if (!l.length) return '';
  return html`<section class="box shows-b">${on.length > 0 && html`<h2>各场实时<small>有人下单、取货会自动更新</small></h2><div class="showgrid">${on.map(showCard)}</div>`}${off.length > 0 && html`<details class="oldshows" ${raw(oldOpen || off.some((x) => String(x.id) === f.event) ? 'open' : '')}><summary>已结束的 ${off.length} 场</summary><div class="showgrid">${off.map(showCard)}</div></details>`}</section>`;
}
/* 操作记录：点开才取，按天分开，一次 40 条 */
let logRows = [];
async function drawLogs(more) {
  const box = $('#logs > div');
  let r;
  try { r = await api('GET', '/api/admin/audit' + (more ? '?before=' + logRows.at(-1).id : '')); } catch (e) { return fail(e); }
  logRows = more ? [...logRows, ...r.audit] : r.audit;
  let day = '';
  put(box, logRows.length ? html`<ul class="kvs log">${logRows.map((x) => { const at = when(x.at), head = at.slice(0, 10) !== day && (day = at.slice(0, 10)); return html`${head && html`<li class="d">${head}</li>`}<li><span>${at.slice(11)}　${x.who || '系统'}</span><span><b>${x.action}</b>${x.times > 1 && html` ×${x.times}`} ${x.detail}</span></li>`; })}</ul>${r.more && html`<button class="btn soft sm" data-act="st-more">再看 40 条</button>`}<p class="hint">只记关键操作。普通操作留 3 个月，删除、改价、账号这类和订单一样久。每笔订单的经过在订单里看。</p>` : html`<p class="mute">还没有</p>`);
}
document.addEventListener('toggle', (e) => { if (e.target.id === 'logs' && e.target.open) drawLogs(); if (e.target.matches?.('.oldshows')) oldOpen = e.target.open; }, true);
export const statActs = { 'st-more': () => drawLogs(true), 'st-ev'(b) { f.event = f.event === b.dataset.id ? '' : b.dataset.id; pageStats(); } };
