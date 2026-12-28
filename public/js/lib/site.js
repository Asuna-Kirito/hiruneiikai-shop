/* 两个页面共用：站点配置、顶栏、页脚、说明页、反馈 */
import { $, html, icon, put, raw } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { store } from '/js/lib/store.js';
import { busy, toast } from '/js/lib/ui.js';

export const conf = JSON.parse($('#boot')?.textContent || 'null') || { site: { blocks: [], pages: [], links: [] }, rules: {}, follow: { taobao: {}, pdd: {}, qq: {} } };
export async function refreshSite() { Object.assign(conf, await api('GET', '/api/site')); }

/** 社团名与标志一致时用原字形，改了名就用文字 */
export const word = (name) => (name === 'HIRUNEIIKAI' ? html`<span class="word" role="img" aria-label="${name}"></span>` : html`<span class="word txt">${name}</span>`);
export const hd = (title, en, extra = '') => html`<div class="hd"><em aria-hidden="true"><span>${(en + ' ').repeat(8)}</span></em><h2>${title}</h2>${extra}</div>`;

export function chrome(cur) {
  const s = conf.site, on = (k) => raw(k === cur ? 'aria-current="page"' : '');
  put($('#brand'), word(s.circleName));
  put($('#nav'), html`<a href="/" ${on('home')}>${icon('home')}主页</a><a href="/shop#/" ${on('shop')}>${icon('grid')}商店</a>`);
  const n = $('#notice'), t = [s.acceptingOrders ? '' : '暂停接单', s.notice].filter(Boolean).join('　');
  n.hidden = !t; n.textContent = t;
  footer();
}

function footer() {
  const s = conf.site, f = conf.follow, year = new Date().getFullYear(), page = (id) => s.pages.find((p) => p.id === id);
  const p = (x) => x && html`<li><button data-page="${x.id}">${x.title}</button></li>`;
  const known = ['guide', 'join', 'privacy'];
  put($('#foot'), html`<div class="foot-in"><div class="foot-brand">${word(s.circleName)}<p>${s.tagline}</p></div>
    <nav aria-label="页脚"><div><h3>社团</h3><ul>${s.blocks.some((b) => b.type === 'news') && html`<li><a href="/#news">动态</a></li>`}${p(page('join'))}${s.pages.filter((x) => !known.includes(x.id)).map(p)}</ul></div>
      <div><h3>购物</h3><ul><li><a href="/shop?go=pickup#/">现场取货</a></li><li><a href="/shop?go=online#/">网购</a></li><li><a href="/shop#/orders">找回订单</a></li>${p(page('guide'))}</ul></div>
      <div><h3>关注</h3><ul>${(f.taobao.url || f.taobao.qr) && html`<li><button data-follow="taobao">淘宝</button></li>`}${(f.pdd.url || f.pdd.qr) && html`<li><button data-follow="pdd">拼多多</button></li>`}${f.qq.on && html`<li><button data-follow="qq">QQ 群</button></li>`}${s.links.map((l) => html`<li><a href="${l.url}" target="_blank" rel="noopener noreferrer">${l.name}</a></li>`)}</ul></div>
      <div><h3>帮助</h3><ul><li><button data-feedback>反馈问题</button></li>${p(page('privacy'))}</ul></div></nav></div>
    <div class="foot-end"><p>© ${year} ${s.circleName}</p>${s.copyright && html`<p class="pre">${s.copyright}</p>`}${(s.icp || s.police) && html`<p>${s.icp && html`<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${s.icp}</a>`}${s.police && html`<a href="https://beian.mps.gov.cn/" target="_blank" rel="noopener noreferrer">${s.police}</a>`}</p>`}</div>`);
}

/* ---------- 弹窗：说明页、反馈、关注共用 ---------- */
export function popup(cls, body) {
  const d = document.createElement('dialog');
  d.className = 'pop ' + cls;
  put(d, html`<button class="ico pop-x" aria-label="关闭">${icon('x')}</button>${body}`);
  document.body.append(d);
  const back = () => d.close(); // 按返回键等于关掉
  addEventListener('popstate', back);
  d.addEventListener('close', () => { removeEventListener('popstate', back); d.remove(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.pop-x')) d.close(); });
  d.showModal();
  return d;
}
export function openPage(id) { const p = conf.site.pages.find((x) => x.id === id); if (p) popup('doc', html`<h2>${p.title}</h2><div class="pre">${p.body}</div>`); }

const errors = []; // 最近的脚本错误，随反馈一起发，方便定位
const note = (m) => { if (m && errors.length < 5) errors.push(String(m).slice(0, 300)); };
addEventListener('error', (e) => note(e.message && `${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
addEventListener('unhandledrejection', (e) => note(e.reason?.message || e.reason));
function openFeedback() {
  const d = popup('fb', html`<h2>反馈</h2><form><div class="pick" role="radiogroup" aria-label="类型">${[['bug', '出错了'], ['idea', '建议'], ['other', '其他']].map(([k, n], i) => html`<label><input type="radio" name="kind" value="${k}" ${raw(i ? '' : 'checked')}><span>${n}</span></label>`)}</div>
    <textarea name="body" maxlength="1000" required placeholder="在哪一页、点了什么、看到什么" aria-label="内容">${store.get('fb', '')}</textarea><input name="contact" maxlength="100" placeholder="邮箱或 QQ，想收到回复再填" aria-label="联系方式" autocomplete="off"><p class="err" role="alert"></p><button class="btn">发送</button></form>`), f = $('form', d);
  f.body.addEventListener('input', () => store.set('fb', f.body.value)); // 写到一半关掉也不丢
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn', f), async () => {
      try {
        await api('POST', '/api/feedback', { kind: f.kind.value, body: f.body.value, contact: f.contact.value, page: location.pathname + location.hash + ` ${innerWidth}×${innerHeight}`, errors });
        store.del('fb'); d.close(); toast('收到了，谢谢');
      } catch (x) { $('.err', f).textContent = x.message; }
    });
  });
}
document.addEventListener('click', (e) => {
  const p = e.target.closest('[data-page]');
  if (p) openPage(p.dataset.page);
  if (e.target.closest('[data-feedback]')) openFeedback();
});
/** 分享出来的 /?page=join 直接打开说明页 */
export const openFromUrl = () => { const p = new URLSearchParams(location.search).get('page'); if (p) openPage(p); };
