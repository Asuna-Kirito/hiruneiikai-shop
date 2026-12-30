/* 设置 → 更新：看有没有新版、点一下更新、看着它跑完。更新时网站会重启几秒，这里断了会自己接上 */
import { $, html, icon, put, when } from '/js/lib/dom.js';
import { busy, toast } from '/js/lib/ui.js';
import { api, fail, field, input, panel, rawApi, route } from '/admin/js/core.js';

const here = () => route().a === 'settings' && route().b === 'update' && !!$('#upd'), rest = (ms) => new Promise((r) => setTimeout(r, ms));
let d = null, watching = false, openLog = false;
export async function pageUpdate(el) {
  put(el, html`<section class="box" id="upd"><p class="mute">正在看</p></section>`);
  try { d = await api('GET', '/api/admin/update'); } catch (e) { return fail(e); }
  if (!here()) return; draw(); if (['running', 'waiting'].includes(d.state)) watch(); else check(true);
}
async function check(quiet = false) { try { d = await api('POST', '/api/admin/update/check', {}); if (!here()) return; draw(); if (!quiet) toast(fresh() ? `有新版 ${d.latest.version}` : '已经是最新版'); } catch (e) { if (!quiet) fail(e); else if (here()) { d.offline = e.message; draw(); } } }
const fresh = () => d.latest && d.latest.version !== d.version;
/** 更新说明是 Markdown，只认标题、列表和加粗，别的照原样 */
const notes = (s) => html`<div class="upd-notes">${s.split('\n').filter((l) => l.trim()).map((l) => { const m = /^(\s*)[-*] (.*)$/.exec(l), t = (m ? m[2] : l.replace(/^#+ /, '')).split('**').map((x, i) => (i % 2 ? html`<b>${x}</b>` : x.replace(/`/g, ''))); return html`<p class="${m ? (m[1] ? 'li in' : 'li') : ''}">${t}</p>`; })}</div>`;
const SAY = { waiting: ['正在叫系统开始', ''], running: ['正在更新，别关服务器。这个页面关了也不影响', ''], ok: ['更新成功', 'good'], fail: ['没更新成，网站还是原来的版本，数据没动', 'bad'], silent: ['系统没有反应。到服务器上运行 sudo shop-update 更新一次，之后这里就能用了', 'bad'] };
function draw() {
  const on = ['running', 'waiting'].includes(d.state), say = SAY[d.state], box = $('#upd .upd-log'), end = !box || box.scrollTop + box.clientHeight > box.scrollHeight - 30, top = box?.scrollTop || 0;
  put($('#upd'), html`<h2>更新网站</h2><ul class="kvs"><li><span>现在的版本</span><span>${d.version || '本地开发'}</span></li><li><span>最新的版本</span><span>${d.latest ? html`${d.latest.version}${!fresh() && '，已经是最新'}` : d.offline || '正在看'}</span></li></ul>
    ${d.able ? html`<div class="add"><button class="btn" data-act="up-go" ${on || !fresh() ? 'disabled' : ''}>${icon('up')}${on ? '正在更新' : fresh() ? `更新到 ${d.latest.version}` : '没有新版'}</button><button class="btn soft" data-act="up-check" ${on ? 'disabled' : ''}>重新看一下</button></div><p class="hint">更新前会自动备份，新版起不来会自动退回。中间网站有几秒打不开，挑人少的时候点。</p>`
    : html`<p class="warnbox">${d.docker ? '用 Docker 装的，这里不能直接更新。' : '这台服务器还没装上网页更新。'}在服务器上运行 <b class="sel">sudo shop-update</b>${!d.docker && '，更新一次以后这里就能用'}</p>`}
    ${say && (on || d.state === 'silent' ? html`<p class="upd-say ${say[1]}" role="status">${on && html`<i class="spin" aria-hidden="true"></i>`}<b>${say[0]}</b></p>${d.log && html`<pre class="upd-log" tabindex="0" aria-label="输出">${d.log}</pre>`}`
    : html`<details class="upd-last" ${d.state === 'fail' || openLog ? 'open' : ''}><summary class="upd-say ${say[1]}"><b>${say[0]}</b>${d.state === 'ok' && d.from && html`<span>${d.from === d.to ? d.to : `${d.from} → ${d.to}`}</span>`}<small>${d.at > 0 && when(d.at).slice(5, 16)}</small>${icon('down')}</summary>${d.log && html`<pre class="upd-log" tabindex="0" aria-label="输出">${d.log}</pre><button class="btn soft sm" data-act="up-copy">${icon('copy')}复制输出</button>`}</details>`)}
    ${!on && d.latest?.notes && (fresh() ? html`<h3>新版改了什么</h3>${notes(d.latest.notes)}` : html`<details class="upd-now"><summary>这一版改了什么${icon('down')}</summary>${notes(d.latest.notes)}</details>`)}`);
  $('#upd .upd-last')?.addEventListener('toggle', (e) => { openLog = e.target.open; const l = $('.upd-log', e.target); if (openLog && l) l.scrollTop = l.scrollHeight; });
  const now = $('#upd .upd-log'); if (now) now.scrollTop = end ? now.scrollHeight : top; // 自己往上翻着看的时候不抢
}
/** 每秒看一眼。网站重启时会断，接着等就行 */
async function watch() {
  if (watching) return; watching = true; const was = d.version; let lost = 0;
  try {
    while (here()) {
      await rest(1000); if (!here()) return;
      try { const x = await rawApi('GET', '/api/admin/update'); lost = 0; d = { ...x, latest: x.latest || d.latest }; draw(); } catch (e) { if (e.status === 401) return location.reload(); if (++lost === 2 && here()) { const b = $('#upd .upd-say b'); if (b) b.textContent = '网站正在重启，马上回来'; } if (lost > 180) { toast('三分钟都连不上，到服务器上看 sudo tail -n 40 /var/log/shop-update.log', true); return; } continue; }
      if (['running', 'waiting'].includes(d.state)) continue;
      if (d.state === 'ok' && d.version !== was) { toast(`更新好了，现在是 ${d.version}，马上刷新`); await rest(2500); if (here()) location.reload(); } return;
    }
  } finally { watching = false; }
}
export const updateActs = {
  'up-check': (b) => busy(b, () => check()),
  'up-copy': () => navigator.clipboard.writeText(d.log).then(() => toast('已复制'), () => toast('复制不了，手动选中复制', true)),
  /** 防误触：先说清楚会怎样，再输一次密码 */
  'up-go'() {
    panel({ title: '更新网站', data: { password: '' }, saveText: `更新到 ${d.latest.version}`, body: () => html`<p class="hint">从 ${d.version || '现在的版本'} 更新到 ${d.latest.version}。会先备份，商品、订单、图片、设置都不动。中间网站有几秒打不开。</p>${field('你现在的登录密码', input('password', '', 'type="password" autocomplete="current-password" required'), '防止点错')}`,
      async save(p) { if (!p.password) throw new Error('先输入密码'); d = { ...d, ...(await rawApi('POST', '/api/admin/update', { password: p.password })) }; draw(); watch(); } });
  },
};
