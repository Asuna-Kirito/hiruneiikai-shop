/* 备份：自动备份、立即备份、导出全部数据、导入全部数据 */
import { $, html, icon, put, raw, when } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { api, ctx, fail, field, input, opts, panel, rawApi, route, view } from '/admin/js/core.js';

const mb = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const EVERY = [[1, '每天'], [3, '每 3 天'], [7, '每周'], [10, '每 10 天'], [30, '每月'], [0, '不自动备份']], KEEP = [1, 2, 3, 5, 7, 14].map((n) => [n, `最新 ${n} 份`]);
const WHY = { update: '更新前自动存的', auto: '定期自动存的', hand: '手动存的', '': '旧版本存的，没记来由' }, WEEK = '日一二三四五六', PLAN = ['every', 'dow', 'dom', 'at', 'keep'];
let d = null, sending = null;
const here = () => route().a === 'backup';

export async function pageBackup() {
  try { d = await api('GET', '/api/admin/backup'); } catch (e) { return fail(e); }
  if (!here()) return;
  const last = d.list[0], more = (l, v, f) => (l.some(([k]) => k === v) ? l : [...l, [v, f(v)]]);
  put(view, html`<div class="head"><h1>备份</h1></div><div class="bk">
    <section class="box"><h2>备份</h2><p class="bk-now ${last ? '' : 'bad'}"><b>${last ? when(last.at).slice(0, 16) : '还没有备份'}</b><span>${last ? '最近一次' : '点下面的按钮，马上存一份'}</span></p><button class="btn" data-act="bk-now">${icon('save')}立即备份</button>
      <div class="two">${field('自动备份', html`<select id="bk-e">${opts(more(EVERY, d.every, (n) => `每 ${n} 天`), d.every)}</select>`)}${d.every === 7 ? field('星期几', html`<select id="bk-w">${opts([1, 2, 3, 4, 5, 6, 0].map((n) => [n, '周' + WEEK[n]]), d.dow)}</select>`) : d.every === 30 ? field('几号', html`<select id="bk-d">${opts(Array.from({ length: 28 }, (_, i) => [i + 1, `${i + 1} 号`]), d.dom)}</select>`) : ''}${d.every ? field('几点（北京时间）', html`<input type="time" id="bk-t" value="${d.at}" required>`) : ''}${field('留几份', html`<select id="bk-k">${opts(more(KEEP, d.keep, (n) => `最新 ${n} 份`), d.keep)}</select>`)}</div><p class="hint">${d.next ? html`下次在 <b>${when(d.next).slice(0, 16)}（周${WEEK[new Date(d.next + 288e5).getUTCDay()]}）</b>。那时服务器关着，开机后会补上。` : ''}存在这台服务器上，存好新的才删旧的。服务器整台坏掉时会一起没，重要的时候再导出一份到自己电脑上。</p></section>
    <section class="box"><h2>服务器上的备份</h2>${d.list.length ? html`<ul class="bk-l">${d.list.map((x) => html`<li><span><b class="num">${when(x.at).slice(0, 16)}</b><small>${[WHY[x.why], mb(x.size)].filter(Boolean).join('　')}</small></span><a class="ico" href="/api/admin/export?name=${x.name}" download aria-label="下载" title="下载">${icon('save')}</a><button class="ico" data-act="bk-use" data-n="${x.name}" aria-label="恢复成这一份" title="恢复成这一份">${icon('undo')}</button><button class="ico" data-act="bk-del" data-n="${x.name}" aria-label="删除" title="删除">${icon('trash')}</button></li>`)}</ul>` : html`<p class="mute">还没有</p>`}<p class="hint">每次更新网站前会自动存一份，万一有问题能退回，只留最近两份，不占「留几份」的数。图片和正在用的共用一份空间，不会翻倍占硬盘。磁盘还剩 ${mb(d.free)}。</p></section>
    <section class="box"><h2>导出全部数据</h2><p class="hint">换服务器用。商品、图片、展会、订单、公告、账号、设置、历史记录，全部打成一个压缩包下载，现在大约 ${mb(d.data)}。点了才打包。</p><a class="btn" href="/api/admin/export" download data-act="bk-out">${icon('save')}导出全部数据</a><p class="hint">包里有顾客邮箱和账号信息，别发给别人。</p></section>
    <section class="box" id="bk-in"></section></div>`);
  const pick = { every: '#bk-e', dow: '#bk-w', dom: '#bk-d', at: '#bk-t', keep: '#bk-k' };
  for (const k of PLAN) if ($(pick[k])) $(pick[k]).onchange = async (e) => { if (!e.target.value) return; try { await api('PUT', '/api/admin/backup', Object.fromEntries(PLAN.map((x) => { const v = $(pick[x])?.value || d[x]; return [x, x === 'at' ? v : Number(v)]; }))); toast('已保存'); pageBackup(); } catch (x) { fail(x); } };
  drawIn();
  if (['check', 'swap'].includes(d.restore.step)) watch();
}
/** 导入这一块：选文件 → 上传 → 核对 → 看一眼里面有什么 → 换上 */
function drawIn() {
  const el = $('#bk-in'), s = d.restore; if (!el) return;
  const pc = s.total ? Math.floor((s.have || 0) / s.total * 100) : 0, i = s.info;
  put(el, html`<h2>导入全部数据</h2>${sending || s.step === 'check' || s.step === 'swap' ? html`<p class="bk-go"><b>${s.step === 'swap' ? '正在换数据' : s.step === 'check' ? '正在核对' : `上传中 ${pc}%`}</b><i class="bar2" style="--p:${s.step === 'upload' ? pc : 100}%"></i></p>${s.step === 'upload' && html`<p class="hint">别关这个页面。断网了会自己接着传。</p><button class="btn soft sm" data-act="bk-stop">取消</button>`}`
    : s.step === 'ready' ? html`<ul class="kvs"><li><span>数据时间</span><span>${i.at ? when(i.at).slice(0, 16) : '服务器上的备份'}</span></li>${i.from && html`<li><span>来自</span><span>${i.from}</span></li>`}<li><span>订单</span><span>${i.orders} 笔</span></li><li><span>商品、展会</span><span>${i.products} 个、${i.events} 场</span></li><li><span>图片、公告</span><span>${i.images} 张、${i.posts} 篇</span></li><li><span>账号</span><span>${i.users} 个</span></li>${i.was < i.version && html`<li><span>旧版本的数据</span><span>已经升级好</span></li>`}${i.lost > 0 && html`<li><span>缺的图片</span><span class="bad">${i.lost} 张，导出时就没有</span></li>`}</ul>
      <p class="hint">核对没问题。换上后，现在的数据整个被它替换；现在的会留一份，30 天内能换回来。</p><div class="add"><button class="btn" data-act="bk-apply">换上这份数据</button><button class="btn soft" data-act="bk-stop">不换了</button></div>`
      : html`${s.step === 'error' && html`<p class="warnbox">${s.error}</p>`}<p class="hint">选之前导出的压缩包。先上传、核对，确认之后才会替换现在的数据。旧版本导出的包会自动升级。</p><label class="btn soft">${icon('up')}选数据包<input type="file" id="bk-f" accept=".gz,.tgz,application/gzip" hidden></label>`}
    ${d.undo > 0 && !sending && s.step === 'none' && html`<p class="hint bk-undo">${when(d.undo).slice(0, 16)} 导入之前的数据还在。<button class="lnk" data-act="bk-undo">换回去</button></p>`}`);
  const f = $('#bk-f'); if (f) f.onchange = () => f.files[0] && send(f.files[0]);
}
async function send(file) {
  const mine = sending = { stop: false }; let at = 0, tries = 0;
  const say = (have) => { d.restore = { step: 'upload', total: file.size, have }; drawIn(); };
  say(0);
  try {
    const r = await api('POST', '/api/admin/restore', { id: `${file.name}|${file.size}|${file.lastModified}`, size: file.size }); at = r.have;
    while (at < file.size && !mine.stop) {
      try {
        const x = await fetch('/api/admin/restore?at=' + at, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(at, at + r.piece) }), j = await x.json().catch(() => ({}));
        if (!x.ok) throw Object.assign(new Error(j.error?.message || '上传失败'), { status: x.status });
        at = j.have; tries = 0; say(at);
      } catch (e) { if ((e.status && e.status < 500 && e.status !== 409 && e.status !== 429) || e.message === '重新选一次文件' || ++tries > 40) throw e; await wait(Math.min(10000, 700 * tries)); } // 断网、超时：等一下接着传
    }
    if (mine.stop) return;
    sending = null; d.restore = { step: 'check' }; drawIn(); await watch();
  } catch (e) { fail(e); d.restore = { step: 'none' }; } finally { if (sending === mine) sending = null; drawIn(); }
}
let watching = false;
async function watch() {
  if (watching) return; watching = true;
  try { while (here() && d.restore.step === 'check') { await wait(700); try { d.restore = (await api('GET', '/api/admin/restore')).restore; } catch { /* 下次再看 */ } } } finally { watching = false; }
  drawIn();
}
/** 换数据要再输一次密码 */
function apply(undo) {
  panel({ title: undo ? '换回导入前的数据' : '换上这份数据', data: { password: '' }, saveText: '确定替换', body: () => html`<p class="hint">${undo ? '导入之后新下的订单、新改的内容会没有。' : '现在的订单、商品、账号都会换成包里的。'}网站会停几秒钟，然后用${undo ? '原来' : '包里'}的账号重新登录。</p>${field('你现在的登录密码', input('password', '', 'type="password" autocomplete="current-password" required'))}`,
    async save(p) {
      await rawApi('POST', '/api/admin/restore/apply', { password: p.password, undo });
      d.restore = { step: 'swap' }; drawIn(); dispatchEvent(new Event('leaving'));
      await wait(1500); for (let i = 0; i < 60; i++) { if (await fetch('/healthz', { cache: 'no-store' }).then((r) => r.json()).then((h) => h.ok || ['disk_low', 'db_corrupt'].includes(h.code), () => false)) break; await wait(1000); }
      location.href = '/admin';
    } });
}
export const backupActs = {
  'bk-now': (b) => busy(b, async () => { try { await rawApi('POST', '/api/admin/backup', {}); toast('备份好了'); pageBackup(); } catch (e) { fail(e); } }),
  'bk-out'() { toast('开始打包，浏览器会自己下载'); },
  async 'bk-del'(b) { if (!(await ask({ title: '删除这份备份？', body: '不能恢复', ok: '删除', danger: true }))) return; try { await api('DELETE', '/api/admin/backup/' + b.dataset.n); toast('已删除'); pageBackup(); } catch (e) { fail(e); } },
  async 'bk-use'(b) { try { await api('POST', '/api/admin/restore/from', { name: b.dataset.n }); d.restore = { step: 'check' }; drawIn(); $('#bk-in').scrollIntoView({ block: 'center', behavior: 'smooth' }); watch(); } catch (e) { fail(e); } },
  async 'bk-stop'() { if (sending) sending.stop = true; sending = null; try { await api('DELETE', '/api/admin/restore'); } catch (e) { fail(e); } d.restore = { step: 'none' }; drawIn(); },
  'bk-apply': () => apply(false), 'bk-undo': () => apply(true),
};
export const uploading = () => !!sending;
