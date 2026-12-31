/* 两个页面共用：站点配置、字标、顶栏、语言、页脚、说明页、反馈 */
import { $, html, icon, patch, put, raw, when } from '/js/lib/dom.js';
import { api } from '/js/lib/api.js';
import { store } from '/js/lib/store.js';
import { busy, toast } from '/js/lib/ui.js';
import { calm, fxOn, setFx } from '/js/lib/motion.js';
import { flash } from '/js/lib/flash.js';
import { boot, lang, LANGS, setLang, setTable, t, tx } from '/js/lib/i18n.js';

export const conf = boot.site ? boot : { site: { blocks: [], pages: [], links: [] }, rules: {}, follow: { taobao: {}, pdd: {}, qq: {} } };
/** 收下新的站点内容和译文 */
export const takeSite = (r) => { delete conf.pause; delete conf.flash; Object.assign(conf, r.site); setTable(r.tr); };
export async function refreshSite() {
  const [site, tr] = await Promise.all([api('GET', '/api/site'), lang === 'zh-CN' ? {} : api('GET', '/api/tr/' + lang)]);
  delete conf.pause; delete conf.flash; Object.assign(conf, site); setTable(tr);
}

/* ---------- 字标：中文在上、英文在下 ---------- */
const STOPS = [[255, 122, 176], [176, 140, 245], [64, 170, 255]];
/** 每个字取渐变上的一段颜色，拼起来就是一条粉到蓝的过渡 */
const tone = (k) => { const x = k * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(x)), f = x - i; return `rgb(${STOPS[i].map((v, j) => Math.round(v + (STOPS[i + 1][j] - v) * f)).join(' ')})`; };
const chars = (s) => { const l = [...s.replaceAll(' ', '\u00a0')]; return l.map((c, i) => html`<i style="--i:${i};--a:${tone(i / l.length)};--b:${tone((i + 1) / l.length)}" data-c="${c}"><s>${c}</s></i>`); };
/** 中文名大约几个字宽。英文名很长时缩到和它一样宽，不抢主角 */
const wide = (s) => (/^[\x20-\x7e]+$/.test(s) ? .326 : .82) * [...s].length;
/** 大字标，用在首屏和关注页 */
export const lockup = (cls = '', spot = () => '') => { const s = conf.site, name = tx(s.name), l2 = Math.max(.2, Math.min(.46, wide(name) * .97 / ([...s.circleName].length * .6 || 1))); return html`<span class="lockup ${cls}" style="--l2:${l2.toFixed(3)}em" role="img" aria-label="${name} ${s.circleName}"><b class="l1 ${/^[\x20-\x7e]+$/.test(name) ? 'latin' : ''}" ${spot('hero.name')} aria-hidden="true">${chars(name)}</b>${s.circleName && html`<b class="l2" ${spot('hero.en')} aria-hidden="true">${chars(s.circleName)}</b>`}</span>`; };
/** 小字标，用在顶栏、页脚、票据 */
export const mark = () => html`<span class="mark"><b>${tx(conf.site.name)}</b><small>${conf.site.circleName}</small></span>`;
/** 大字横条：份数按屏幕宽度算，再多两份。每轮只走两份的距离，头尾永远接得上，多宽的屏幕都不会断 */
const rows = Math.max(10, Math.ceil(Math.max(screen.width, innerWidth) / 220)) + 2;
export const hd = (title, en, extra = '', spot = '') => html`<div class="hd"><em aria-hidden="true"><span style="--n:${rows}">${(en + '\u00a0').repeat(rows)}</span></em><h2 ${spot}>${title}</h2>${extra}</div>`;

/** 换了展会，要滚的通知可能不一样 */
export const drawFlash = () => flash(conf.flash, calm || !fxOn());
let here = '';
export function chrome(cur = here) {
  here = cur;
  const s = conf.site, on = (k) => raw(k === cur ? 'aria-current="page"' : '');
  const news = s.blocks.some((b) => b.type === 'news'); // 公告这一页关掉了，入口也收起来
  patch($('#brand'), mark());
  patch($('#nav'), html`<a href="/" ${on('home')}>${icon('home')}${t('主页')}</a><a href="/shop#/" ${on('shop')}>${icon('grid')}${t('商店')}</a>${news && html`<a class="to-news" href="/news" ${on('news')}>${icon('news')}${t('公告')}</a>`}
    ${!calm && html`<button class="fx-btn" data-fx aria-pressed="${String(fxOn())}" aria-label="${t('特效')}" title="${fxOn() ? t('关闭特效') : t('打开特效')}">${icon(fxOn() ? 'spark' : 'spark0')}</button>`}<span class="lang"><button aria-haspopup="true" aria-expanded="false" aria-label="${t('语言')}" data-lang-open>${icon('globe')}<span>${{ 'zh-CN': '简', 'zh-TW': '繁', en: 'EN', ja: '日' }[lang]}</span></button><span class="lang-menu" hidden>${Object.entries(LANGS).map(([k, n]) => html`<button data-lang="${k}" lang="${k}" ${raw(k === lang ? 'aria-current="true"' : '')}>${n}</button>`)}</span></span>`);
  const n = $('#notice'), text = [s.acceptingOrders ? '' : [t('暂停接单'), tx(conf.pause?.text), conf.pause?.until > Date.now() && t('{t} 恢复', { t: when(conf.pause.until).slice(5, 16) })].filter(Boolean).join('　'), tx(s.notice)].filter(Boolean).join('　');
  n.hidden = !text; n.textContent = text;
  drawFlash();
  footer();
}
/** 页脚：主页跟在最后一页里带字标，商店只有一行 */
function footer() {
  const s = conf.site, year = new Date().getFullYear(), el = $('#foot');
  if (!el) return;
  patch(el, html`${el.dataset.kind === 'home' && mark()}<div class="legal"><p>© ${year} ${tx(s.name)} ${s.circleName}</p>${s.copyright && html`<p>${tx(s.copyright)}</p>`}</div>
    <nav aria-label="${t('页脚')}">${s.blocks.some((b) => b.type === 'news') && html`<a href="/news">${t('全部公告')}</a>`}${s.pages.map((p) => html`<button data-page="${p.id}">${tx(p.title)}</button>`)}<button data-feedback>${t('反馈问题')}</button>${s.statusUrl && html`<a href="${s.statusUrl}" target="_blank" rel="noopener noreferrer">${t('运行状态')}</a>`}${s.icp && html`<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${s.icp}</a>`}${s.police && html`<a href="https://beian.mps.gov.cn/" target="_blank" rel="noopener noreferrer">${s.police}</a>`}</nav>`);
}

/* ---------- 弹窗：说明页、反馈、关注、公告共用 ---------- */
export function popup(cls, body) {
  const d = document.createElement('dialog');
  d.className = 'pop ' + cls;
  put(d, html`<button class="ico pop-x" aria-label="${t('关闭')}">${icon('x')}</button><div class="pop-in">${body}</div>`);
  document.body.append(d);
  const back = () => d.close(); // 按返回键等于关掉
  addEventListener('popstate', back);
  d.addEventListener('close', () => { removeEventListener('popstate', back); d.remove(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.pop-x')) d.close(); });
  d.showModal();
  return d;
}
export function openPage(id) {
  const p = conf.site.pages.find((x) => x.id === id); if (!p) return;
  const days = (s) => s.replace(/\{(mailDays|keepDays)\}/g, (_, k) => conf.rules[k] || conf.rules.keepDays), d = popup('doc', html`<h2>${tx(p.title)}</h2><div class="pre">${p.body ? days(tx(p.body)) : '…'}</div>`), at = $('.pre', d);
  if (p.body === undefined) api('GET', `/api/pages/${encodeURIComponent(id)}?lang=${lang}`).then((r) => at.replaceChildren(days(r.body)), (e) => at.replaceChildren(e.message));
}

const errors = []; // 最近的脚本错误，随反馈一起发，方便定位
const note = (m) => {
  if (!m || errors.length >= 5 || errors.includes(String(m).slice(0, 300))) return;
  errors.push(String(m).slice(0, 300));
  if (!/EvalError|Content Security Policy|ResizeObserver|Script error|Load failed|Failed to fetch|NetworkError|AbortError/i.test(m)) fetch('/api/oops', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: String(m).slice(0, 300), page: location.pathname }) }).catch(() => {}); // 浏览器自带的噪音、断网不算；网站自己不用 eval，这类是顾客装的插件往页面里塞脚本被拦下了
};
addEventListener('error', (e) => { if ((e.filename || '').split(/[?#]/)[0] === location.href.split(/[?#]/)[0]) return; /* 网站的脚本都是单独的文件；出处写着网页本身的，是浏览器插件、别的 App 塞进来的 */ note(e.message && `${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`); });
addEventListener('unhandledrejection', (e) => note(e.reason?.message || e.reason));
function openFeedback() {
  const d = popup('fb', html`<h2>${t('反馈问题')}</h2><form><div class="pick" role="radiogroup" aria-label="${t('类型')}">${[['bug', t('出错了')], ['idea', t('建议')], ['other', t('其他')]].map(([k, n], i) => html`<label><input type="radio" name="kind" value="${k}" ${raw(i ? '' : 'checked')}><span>${n}</span></label>`)}</div>
    <textarea name="body" maxlength="1000" required placeholder="${t('在哪一页、点了什么、看到什么')}" aria-label="${t('内容')}">${store.get('fb', '')}</textarea><input name="contact" maxlength="100" placeholder="${t('邮箱，回复会发到这里')}" aria-label="${t('联系方式')}" autocomplete="email" autocapitalize="off"><p class="err" role="alert"></p><button class="btn">${t('发送')}</button></form>`), f = $('form', d);
  f.body.addEventListener('input', () => store.set('fb', f.body.value)); // 写到一半关掉也不丢
  let sure = false; // 没留邮箱的提醒一次，再点就照发
  f.contact.addEventListener('input', () => { if (sure) { sure = false; $('.err', f).textContent = ''; } });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!sure && !/[^\s@]+@[^\s@]+\.[^\s@]+/.test(f.contact.value)) { sure = true; $('.err', f).textContent = t('没留邮箱，收不到我们的回复。不用回复就再点一次发送'); return f.contact.focus(); }
    busy($('.btn', f), async () => {
      try {
        await api('POST', '/api/feedback', { kind: f.kind.value, body: f.body.value, contact: f.contact.value, page: location.pathname + location.hash + ` ${innerWidth}×${innerHeight} ${lang}`, errors });
        store.del('fb'); d.close(); toast(t('收到了，谢谢'));
      } catch (x) { $('.err', f).textContent = x.message; }
    });
  });
}
document.addEventListener('click', (e) => {
  const p = e.target.closest('[data-page]'), l = e.target.closest('[data-lang]'), menu = $('.lang-menu'), b = $('[data-lang-open]');
  if (p) openPage(p.dataset.page);
  if (e.target.closest('[data-feedback]')) openFeedback();
  if (l) return setLang(l.dataset.lang);
  if (e.target.closest('[data-fx]')) { setFx(!fxOn()); chrome(); }
  if (menu) { const show = !!e.target.closest('[data-lang-open]') && menu.hidden; menu.hidden = !show; b.setAttribute('aria-expanded', String(show)); }
});
document.addEventListener('keydown', (e) => { const m = $('.lang-menu'); if (e.key === 'Escape' && m && !m.hidden) { m.hidden = true; $('[data-lang-open]').focus(); } });
/** 分享出来的 /?page=privacy 直接打开说明页 */
export const openFromUrl = () => { const p = new URLSearchParams(location.search).get('page'); if (p) openPage(p); };
