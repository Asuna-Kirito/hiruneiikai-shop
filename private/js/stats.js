/* 数据。网站后台 /admin 只放大概：订单、收款、各场、快没货的，加上服务器和记录；走势、排行、每天明细在经营后台 /manage */
import { $, $$, html, icon, put, raw, when, yuan } from '/js/lib/dom.js';
import { ask, toast } from '/js/lib/ui.js';
import { api, opts, sw, can, ctx, DAY, dayText, eventBox, fail, loadEvents, rangeBox, span, stand, view, route } from '/admin/js/core.js';
import { oneDay } from '/js/lib/goods.js';
import { chart } from '/admin/js/chart.js';
import { PAY } from '/admin/js/booth.js';

const f = { range: 'week', from: '', to: '', event: '' };
const deep = location.pathname === '/manage'; let seq = 0;
export async function pageStats(quiet) {
  if (quiet !== true) {
    if (!ctx.events.length) await loadEvents().catch(() => {});
    if (route().a !== 'stats') return; // 等的时候已经切到别的页了，别盖上去
    put(view, html`<div class="head"><h1>数据</h1>${!deep && !stand() && html`<a class="btn soft sm" href="/manage">${icon('chart')}${can('super') ? '详细数据、账本' : '详细数据'}</a>`}<div class="filters" id="sf"></div></div><div id="sb"></div>`);
    const bar = () => put($('#sf'), html`${ctx.events.length > 1 && eventBox(f.event)}${rangeBox(f, ['today', 'yest', 'week', 'month', 'all', 'pick'])}`);
    bar();
    $('#sf').onchange = (e) => { const k = e.target.dataset.r; if (k) { f[k] = e.target.value; if (k === 'range') bar(); pageStats(true); } };
  }
  if (stand()) f.event = String(stand().event);
  const my = ++seq, now = Date.now(), [from, to] = span(f);
  let d, sys;
  try { [d, sys] = await Promise.all([api('GET', `/api/admin/stats?from=${from || now - 1095 * DAY}&to=${to || now}&event=${f.event}`), can('admin') && !deep ? api('GET', '/api/admin/system') : null]); } catch (e) { return fail(e); }
  if (my !== seq || !$('#sb')) return;
  const logOn = $('#logs')?.open, faultOn = $('#faults')?.open, banOn = $('#bans')?.open, at = $('.showrow .showgrid')?.scrollLeft || 0, lowAt = $('#lows')?.scrollTop || 0;
  const num = (n, v) => html`<div><span>${n}</span><b>${v}</b></div>`, rank = (l, key) => { const max = l[0]?.[key] || 1; return html`<ul class="rank">${l.map((x) => html`<li><span>${x.name || '–'}</span><span class="num">${x[key]} ${key === 'qty' ? '件' : '笔'}　${yuan(x.amount)}</span><i style="--w:${(x[key] / max * 100).toFixed(1)}%"></i></li>`)}</ul>`; };
  const mb = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB'), hrs = (s) => (s > 86400 ? Math.floor(s / 86400) + ' 天' : Math.floor(s / 3600) + ' 小时');
  const line = (k, v, bad) => html`<li><span>${k}</span><span class="${bad ? 'bad' : ''}">${v}</span></li>`, nil = html`<p class="mute">暂无</p>`;
  put($('#sb'), html`<div class="nums">${num('订单', d.orders)}${num('金额', yuan(d.amount))}${num('客单价', yuan(d.average))}${num('已取', d.picked)}${num('待取', d.pending)}${num('取消', d.cancelled)}${num('平均取货', d.waitMs ? (d.waitMs < 36e5 ? Math.round(d.waitMs / 6e4) + ' 分' : d.waitMs < DAY ? (d.waitMs / 36e5).toFixed(1) + ' 时' : (d.waitMs / DAY).toFixed(1) + ' 天') : '–')}</div>
    ${till(d.till)}${shows(d.shows, d.archiveDays)}${deep && html`${days(d.byDay)}
    <div class="duo"><section><h2>订单数</h2><div class="plot" id="p1"></div></section><section><h2>金额</h2><div class="plot" id="p2"></div></section></div>`}
    <div class="duo">${deep && html`<section><h2>卖得最好</h2>${d.top.length ? rank(d.top, 'qty') : nil}</section>`}
      <section><h2>快没货了${d.low.length > 0 && html`<small class="mute">　${d.low.length} 种</small>`}</h2>${d.low.length ? html`<ul class="kvs ${d.low.length > 7 ? 'tall' : ''}" id="lows" tabindex="0" aria-label="快没货了">${d.low.map((x) => html`<li><a href="#/products/${x.id}">${x.name} ${x.spec}<small>${x.event}</small></a><span class="${x.stock ? '' : 'bad'}">${x.stock ? '剩 ' + x.stock : '售罄'}</span></li>`)}</ul>` : html`<p class="mute">库存充足</p>`}</section>
      ${sys && html`<section><h2>服务器</h2><ul class="kvs">${line('版本', [sys.version || '本地开发', { docker: 'Docker', host: '直接安装' }[sys.mode], 'Node ' + sys.node].filter(Boolean).join(' · '))}${line('状态', sys.healthy ? '正常' : '数据库写入失败', !sys.healthy)}${line('已运行', hrs(sys.uptime))}${line('在线访客', sys.online)}${line('响应延迟', sys.lagMs + ' ms', sys.lagMs > 200)}${line('内存', mb(sys.memory))}${line('处理器', sys.cpu + '%', sys.cpu > 80)}${line('数据库', `${sys.db === 'mariadb' ? 'MariaDB' : 'SQLite'} ${mb(sys.dbSize)}，${sys.orders} 笔，结构 v${sys.schema}`)}${sys.checked > 0 && line('数据库体检', sys.check === 'ok' ? `${when(sys.checked).slice(5, 10)} 正常` : sys.check.startsWith('没做完') ? '没做完，一小时后再查' : '有损坏，看下面的异常', sys.check !== 'ok')}${line('磁盘剩余', sys.diskFree == null ? '–' : mb(sys.diskFree), sys.diskFree < 1e9)}${line('最近备份', sys.backup ? sys.backup.slice(0, 10) : '还没有', !sys.backup)}${line('近 7 天异常', sys.faults ? sys.faults + ' 次，见下面' : '没有', sys.faults > 0)}${sys.mail && line('待发邮件', sys.mail.waiting + (sys.mail.lastError ? '，' + sys.mail.lastError : ''), !!sys.mail.lastError)}</ul>${sys.trend.length > 2 && trend(sys.trend)}</section>`}</div>
    ${can('super') && !deep && html`<details class="box logs" id="logs"><summary><h2>操作记录</h2><span class="mute">谁在什么时候做了什么，保存 3 个月</span></summary><div></div></details>`}
    ${sys && html`<details class="box logs" id="faults"><summary><h2>异常</h2><span class="mute">报错、写库失败、有人猜密码，保存 3 个月</span></summary><div></div></details>
    <details class="box logs" id="bans"><summary><h2>封禁</h2><span class="mute">猜密码、刷单、乱扫的 IP 会自动临时封掉，记录保存 30 天</span></summary><div></div></details>`}
    ${deep && html`<details class="tablebox"><summary>查看明细表</summary><table><tr><th>时间</th><th>订单</th><th>金额</th></tr>${d.series.map((x) => html`<tr><td>${d.hourly ? when(x.at) : dayText(x.at)}</td><td>${x.orders}</td><td>${yuan(x.amount)}</td></tr>`)}</table></details>`}`);
  if (lowAt && $('#lows')) $('#lows').scrollTop = lowAt; // 来了新订单会重画，别把正在看的地方弹回去
  if (logOn) $('#logs').open = true;
  if (faultOn && $('#faults')) $('#faults').open = true;
  if (banOn && $('#bans')) $('#bans').open = true;
  const row = $('.showrow .showgrid'); if (row) { row.scrollLeft = at; arrows(row); }
  if (deep) { chart($('#p1'), d, 'orders', (v) => v + ' 笔'); chart($('#p2'), d, 'amount', yuan); }
}
/** 点某一场只看这一场，再点一次看全部 */
const showCard = (x) => { const web = x.picked - (x.booth || 0), all = web + x.pending, pc = all ? Math.round(web / all * 100) : 0; /* 现场开的单当场就拿走，不算进提货率 */ return html`<button data-act="st-ev" data-id="${x.id}" aria-pressed="${String(String(x.id) === f.event)}"><b>${x.name || '–'}</b><small>${[x.city, x.startsOn && x.startsOn.slice(5) + (x.endsOn > x.startsOn ? ' 到 ' + x.endsOn.slice(5) : '')].filter(Boolean).join('　')}</small>
      <span class="pc"><strong class="num">${all ? pc + '%' : '–'}</strong>提货率</span><i class="bar" style="--p:${pc}%"></i><dl><div><dt>已取</dt><dd>${web}</dd></div>${x.booth > 0 && html`<div><dt>现场开单</dt><dd>${x.booth}</dd></div>`}<div><dt>待取</dt><dd>${x.pending}</dd></div><div><dt>取消</dt><dd>${x.cancelled}</dd></div><div><dt>已收</dt><dd>${yuan(x.got)}</dd></div><div><dt>待收</dt><dd>${yuan(x.due)}</dd></div></dl></button>`; };
/** 各场实时：没结束、或还有人没取的才摆出来；结束了的折起来；一场都没有就整块不显示 */
/** 好几天的展：按真正取货的那天，一天一行，最下面合计；还没取的单独写。每天卖了什么点开看 */
function days(x) {
  if (!x) return ''; const now = dayText(Date.now()), sum = (k) => x.days.reduce((n, d) => n + d[k], 0), name = (d) => html`${d.no ? html`<i class="dayno">DAY ${d.no}</i>` : html`<i class="dayno">展期外</i>`} ${oneDay(d.day, true)}${d.day === now ? '　今天' : ''}`, list = (l) => html`<ul class="kvs">${l.map((p) => html`<li><span>${p.name} ${p.spec}</span><b>${p.qty}</b></li>`)}</ul>`;
  return html`<section class="box byday-b"><h2>每一天<small>按取货那天算，看的是整场，不受上面选的时间影响</small></h2><div class="tw"><table><tr><th></th><th>取走</th><th>营业额</th><th>新下单</th></tr>${x.days.map((d) => html`<tr class="${d.day === now ? 'now' : d.day > now ? 'later' : ''}"><td>${name(d)}</td>${d.day > now ? html`<td>–</td><td>–</td><td>–</td>` : html`<td>${d.picked} 单</td><td>${yuan(d.got)}</td><td>${d.made} 单</td>`}</tr>`)}<tr class="all"><td>合计</td><td>${sum('picked')} 单</td><td>${yuan(sum('got'))}</td><td></td></tr></table></div>
    <p class="leftover">还有 <b>${x.left.orders}</b> 单没取，<b>${yuan(x.left.due)}</b> 没收</p>${(x.days.some((d) => d.sold.length) || x.left.need.length > 0) && html`<details><summary>每天卖了什么、还要备哪些货</summary><div class="packs">${x.days.filter((d) => d.sold.length).map((d) => html`<div><h3>${name(d)}</h3>${list(d.sold)}</div>`)}${x.left.need.length > 0 && html`<div><h3>还没取的单里有</h3>${list(x.left.need)}</div>`}</div></details>`}</section>`;
}
/** 收摊对账：按收钱那天算，每种方式各多少，网上预订和现场开单分开 */
function till(l) {
  if (!l?.length) return ''; const NAME = { ...PAY, '': '没记' }, of = (k, v) => l.find((x) => x.pay === k && x.via === v) || { n: 0, amount: 0 }, all = (v) => l.filter((x) => v === undefined || x.via === v).reduce((a, x) => ({ n: a.n + x.n, amount: a.amount + x.amount }), { n: 0, amount: 0 }), cell = (x) => (x.n ? html`${yuan(x.amount)}<small>${x.n} 笔</small>` : '–'), sum = (k) => ({ n: of(k, '').n + of(k, 'booth').n, amount: of(k, '').amount + of(k, 'booth').amount });
  return html`<section class="box tillbox"><h2>收了多少<small>按收钱的时间算</small></h2><div class="tw"><table><tr><th></th><th>网上预订</th><th>现场开单</th><th>合计</th></tr>${Object.keys(NAME).filter((k) => sum(k).n).map((k) => html`<tr><td>${NAME[k]}</td><td>${cell(of(k, ''))}</td><td>${cell(of(k, 'booth'))}</td><td>${cell(sum(k))}</td></tr>`)}<tr class="all"><td>合计</td><td>${cell(all(''))}</td><td>${cell(all('booth'))}</td><td>${cell(all())}</td></tr></table></div></section>`;
}
let oldOpen = false;
/** 横着一排，放不下就能左右滑，电脑上点箭头 */
const strip = (l) => html`<div class="showrow"><button class="ico" data-act="st-go" data-d="-1" aria-label="往左" hidden>${icon('left')}</button><div class="showgrid" tabindex="-1">${l.map(showCard)}</div><button class="ico" data-act="st-go" data-d="1" aria-label="往右" hidden>${icon('right')}</button></div>`;
function arrows(row) { const [a, b] = $$('[data-act=st-go]', row.parentElement), more = row.scrollWidth > row.clientWidth + 4; a.hidden = b.hidden = !more; a.disabled = row.scrollLeft < 4; b.disabled = row.scrollLeft + row.clientWidth > row.scrollWidth - 4; }
document.addEventListener('scroll', (e) => { if (e.target.matches?.('.showrow .showgrid')) arrows(e.target); }, { capture: true, passive: true });
addEventListener('resize', () => { const r = $('.showrow .showgrid'); if (r) arrows(r); });
/** 内存走势：每小时的最高值，30 天 */
function trend(l) {
  const max = Math.max(...l.map((x) => x.rss)) * 1.15, t0 = l[0].at, t1 = Math.max(l.at(-1).at, t0 + 1), pt = l.map((x) => `${((x.at - t0) / (t1 - t0) * 300).toFixed(1)},${(50 - x.rss / max * 50).toFixed(1)}`).join(' ');
  return html`<figure class="trend"><figcaption>内存走势，最近 ${Math.max(1, Math.ceil((t1 - t0) / DAY))} 天，最高 ${Math.round(Math.max(...l.map((x) => x.rss)) / 1e6)} MB</figcaption><svg viewBox="0 0 300 50" preserveAspectRatio="none" role="img" aria-label="内存走势"><polyline points="${pt}" vector-effect="non-scaling-stroke"/></svg></figure>`;
}
function shows(l, keep = 7) {
  const today = dayText(Date.now()), on = l.filter((x) => x.pending > 0 || (x.name && (!x.endsOn || x.endsOn >= today) && x.orders > 0)), ended = l.filter((x) => !on.includes(x)), late = dayText(Date.now() - keep * DAY), off = ended.filter((x) => !keep || !x.endsOn || x.endsOn >= late || String(x.id) === f.event), gone = ended.length - off.length; // 结束够久的，和订单一起进归档，这里不再摆
  if (!on.length && !off.length) return '';
  return html`<section class="box shows-b">${on.length > 0 && html`<h2>各场实时<small>有人下单、取货会自动更新</small></h2>${strip(on)}`}${off.length > 0 && html`<details class="oldshows" ${raw(oldOpen || off.some((x) => String(x.id) === f.event) ? 'open' : '')}><summary>已结束的 ${off.length} 场</summary><div class="showgrid wrap">${off.map(showCard)}</div></details>`}${gone > 0 && html`<p class="hint">更早的 ${gone} 场收起来了，在「订单 → 归档」里按展会看</p>`}</section>`;
}
/* 操作记录、异常：点开才取，按天分开，一次 10 条 */
let logRows = [], logWho = '', people = [], faultRows = [];
async function drawLogs(more) {
  const box = $('#logs > div');
  let r;
  try { r = await api('GET', '/api/admin/audit?' + new URLSearchParams({ ...(more && { before: logRows.at(-1).id }), ...(logWho && { who: logWho }) })); } catch (e) { return fail(e); }
  logRows = more ? [...logRows, ...r.audit] : r.audit;
  if (r.people) people = r.people;
  let day = '';
  put(box, html`<div class="filters"><select id="lw" aria-label="看谁的"><option value="">所有人</option>${people.map((n) => html`<option value="${n}" ${raw(n === logWho ? 'selected' : '')}>${n}</option>`)}</select><a class="btn soft sm" href="/api/admin/audit.xlsx${logWho ? '?who=' + encodeURIComponent(logWho) : ''}" download>${icon('save')}导出 Excel</a></div>${logRows.length ? html`<ul class="kvs log">${logRows.map((x) => { const at = when(x.at), head = at.slice(0, 10) !== day && (day = at.slice(0, 10)); return html`${head && html`<li class="d">${head}</li>`}<li><span>${at.slice(11)}　${x.who || '系统'}</span><span><b>${x.action}</b>${x.times > 1 && html` ×${x.times}`} ${x.detail}</span></li>`; })}</ul>${r.more && html`<button class="btn soft sm" data-act="st-more">再看 10 条</button>`}<p class="hint">满 3 个月自动删除，要留底就导出。Excel 里还有一页「订单经手」，写着每一笔是谁取货、撤回、取消的。</p>` : html`<p class="mute">还没有</p>`}`);
  if ($('#lw')) $('#lw').onchange = (e) => { logWho = e.target.value; drawLogs(); };
}
async function drawFaults(more) {
  const box = $('#faults > div');
  let r;
  try { r = await api('GET', '/api/admin/faults' + (more ? '?before=' + faultRows.at(-1).id : '')); } catch (e) { return fail(e); }
  faultRows = more ? [...faultRows, ...r.faults] : r.faults;
  put(box, faultRows.length ? html`<ul class="kvs log">${faultRows.map((x) => html`<li><span>${when(x.at)}</span><span><b>${x.kind}</b>${x.times > 1 && html` ×${x.times}`} ${x.detail}</span></li>`)}</ul>${r.more && html`<button class="btn soft sm" data-act="st-faults">再看 10 条</button>`}` : html`<p class="mute">一切正常</p>`);
}
/* ---------- 封禁 ---------- */
let banRows = [], banFind = '';
const HOURS = [[1, '1 小时'], [24, '1 天'], [168, '7 天'], [720, '30 天'], [0, '一直']];
const state = (b) => (b.on ? (b.until ? `封到 ${when(b.until)}` : '一直封着') : b.liftedAt ? `${b.liftedBy || ''} 已解封` : '已到期');
async function drawBans(more) {
  const box = $('#bans > div');
  let r;
  try { r = await api('GET', `/api/admin/bans?ip=${encodeURIComponent(banFind)}${more ? '&before=' + banRows.at(-1).id : ''}`); } catch (e) { return fail(e); }
  banRows = more ? [...banRows, ...r.bans] : r.bans;
  if (!$('#bf', box)) {
    put(box, html`<form class="filters banbar" id="bf"><input name="ip" aria-label="IP 地址" placeholder="IP 地址" maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" value="${banFind}"><button class="btn soft sm" type="submit">${icon('search')}查询</button><select name="hours" aria-label="封多久">${HOURS.map(([h, n]) => html`<option value="${h}" ${raw(h === 24 ? 'selected' : '')}>${n}</option>`)}</select><button class="btn sm" type="button" data-act="ban-add">封禁</button><button class="btn soft sm" type="button" data-act="allow-add">加白名单</button></form><div id="bl"></div>`);
    $('#bf').onsubmit = (e) => { e.preventDefault(); banFind = e.target.ip.value.trim(); drawBans(); };
  }
  put($('#bl'), html`${r.busy.length > 0 && html`<h3 class="mute">这一分钟请求最多</h3><ul class="kvs bans">${r.busy.map((x) => html`<li><span><b class="sel">${x.ip}</b><small>${x.reqs} 次，开着 ${x.open} 个网页</small></span>${!x.safe && html`<button class="btn soft sm" data-act="ban-add" data-ip="${x.ip}">封禁</button>`}</li>`)}</ul>`}
    ${banRows.length ? html`<ul class="kvs bans">${banRows.map((b) => html`<li class="${b.on ? 'on' : ''}"><span><b class="sel">${b.ip}</b><small>${when(b.at)}　${b.who ? b.who + ' 手动' : '自动'}${b.reason && '　' + b.reason}${b.hits > 0 && `　挡住 ${b.hits} 次`}</small></span><span class="${b.on ? 'bad' : ''}">${state(b)}</span>${b.on && html`<button class="btn soft sm" data-act="ban-end" data-id="${b.id}">解封</button>`}</li>`)}</ul>` : html`<p class="mute">${banFind ? '没查到这个 IP' : '没有封过谁'}</p>`}${r.more && html`<button class="btn soft sm" data-act="ban-more">再看 10 条</button>`}
    <h3 class="mute">自动封多久</h3><div class="filters banconf"><label>扫漏洞<select data-c="scan">${opts([[60, '1 小时'], [1440, '1 天'], [10080, '7 天'], [43200, '30 天']], r.conf.scan)}</select></label><label>猜密码、狂刷<select data-c="other">${opts([[10, '10 分钟'], [60, '1 小时'], [360, '6 小时'], [1440, '1 天']], r.conf.other)}</select></label>${sw('lists', r.conf.lists, '参考公开的攻击者名单', 'data-c="lists"')}</div>
    <p class="mute">再犯会成倍加长，扫漏洞最长一年。${r.conf.list.size > 0 ? `名单上有 ${r.conf.list.size} 条，${when(r.conf.list.at).slice(5, 16)} 更新，在服务器本机比对。` : '名单一天下载一次，在服务器本机比对。'}光是在名单上不会封，动手扫了才封。</p>
    <p class="mute">你现在的 IP 是 <span class="sel">${r.mine}</span>，登录着后台的 IP 不会被封</p>
    ${r.allow.length > 0 && html`<h3 class="mute">白名单，永远不封</h3><ul class="kvs bans">${r.allow.map((x) => html`<li><span><b class="sel">${x.ip}</b><small>${when(x.at)}　${x.who}</small></span><button class="btn soft sm" data-act="allow-drop" data-ip="${x.ip}">移出</button></li>`)}</ul>`}`);
}
const banActs = {
  'ban-more': () => drawBans(true),
  async 'ban-add'(b) {
    const f = $('#bf'), ip = b.dataset.ip || f.ip.value.trim(), hours = Number(f.hours.value);
    if (!ip) { f.ip.focus(); return toast('先填 IP 地址', true); }
    if (!(await ask({ title: `封禁 ${ip}？`, body: `${hours ? HOURS.find(([h]) => h === hours)[1] + '内' : ''}打不开网站。手机网络、会场 Wi-Fi 常常很多人共用一个 IP`, ok: '封禁', danger: true }))) return;
    try { await api('POST', '/api/admin/bans', { ip, hours }); f.ip.value = banFind = ''; toast('已封禁'); drawBans(); } catch (e) { fail(e); }
  },
  async 'allow-add'() {
    const f = $('#bf'), ip = f.ip.value.trim();
    if (!ip) { f.ip.focus(); return toast('先填 IP 地址', true); }
    try { await api('POST', '/api/admin/bans/allow', { ip }); f.ip.value = banFind = ''; toast('已加进白名单'); drawBans(); } catch (e) { fail(e); }
  },
  async 'allow-drop'(b) { try { await api('POST', '/api/admin/bans/allow/drop', { ip: b.dataset.ip }); toast('已移出'); drawBans(); } catch (e) { fail(e); } },
  async 'ban-end'(b) { try { await api('DELETE', '/api/admin/bans/' + b.dataset.id); toast('已解封，一天内不会再自动封'); drawBans(); } catch (e) { fail(e); } },
};
document.addEventListener('change', async (e) => { const box = e.target.matches?.('[data-c]') && e.target.closest('.banconf'); if (!box) return; const v = (k) => $(`[data-c=${k}]`, box); try { await api('PUT', '/api/admin/bans/conf', { scan: Number(v('scan').value), other: Number(v('other').value), lists: v('lists').checked }); toast('已保存，下次封的时候按新的来'); } catch (x) { fail(x); } });
document.addEventListener('toggle', (e) => { if (e.target.id === 'bans' && e.target.open) drawBans(); if (e.target.id === 'logs' && e.target.open) drawLogs(); if (e.target.id === 'faults' && e.target.open) drawFaults(); if (e.target.matches?.('.oldshows')) oldOpen = e.target.open; }, true);
export const statActs = { ...banActs, 'st-more': () => drawLogs(true), 'st-faults': () => drawFaults(true), 'st-go'(b) { const r = $('.showgrid', b.parentElement); r.scrollBy({ left: b.dataset.d * r.clientWidth * .8, behavior: 'smooth' }); }, 'st-ev'(b) { f.event = f.event === b.dataset.id ? '' : b.dataset.id; pageStats(); } };
