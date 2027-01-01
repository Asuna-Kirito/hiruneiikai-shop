/* 设置：下单规则、邮箱服务、翻译接口、更新、诊断。关注在「主页」，摊位码在「展会」 */
import { $, html, put, raw } from '/js/lib/dom.js';
import { ask, busy, toast } from '/js/lib/ui.js';
import { api, save, can, ctx, fail, field, input, loadEvents, opts, route, sw, view } from '/admin/js/core.js';
import { pageUpdate } from '/admin/js/update.js';
import { pageDiag } from '/admin/js/diag.js';

const TABS = { rules: '下单规则', mail: '邮箱服务', translator: '翻译接口', update: '更新', diag: '诊断' }, TOP = ['mail', 'translator', 'update', 'diag'];
let set = null;
export async function pageSettings(b) {
  if (b === 'follow') return location.replace('#/home/follow'); if (b === 'booth') return location.replace('#/events/code'); // 以前在这里，收藏过的还能用
  const at = Object.hasOwn(TABS, b) && (!TOP.includes(b) || can('super')) ? b : 'rules';
  try { [set] = await Promise.all([api('GET', '/api/admin/settings'), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a !== 'settings') return;
  put(view, html`<div class="head"><h1>设置</h1></div><div class="seg tabs-in">${Object.entries(TABS).filter(([k]) => !TOP.includes(k) || can('super')).map(([k, n]) => html`<a href="#/settings/${k}" ${raw(k === at ? 'aria-current="page"' : '')}>${n}</a>`)}</div><div id="st"></div>`);
  ({ rules, mail, translator, update: pageUpdate, diag: pageDiag })[at]($('#st'));
}
/** 表单通用：收集 name → 值，提交时存 */
const form = (el, h, save) => { put(el, html`<form>${h}<button class="btn save">保存</button></form>`); const f = $('form', el); f.onsubmit = (e) => { e.preventDefault(); busy($('.save', f), () => save(f).then((ok) => { if (ok !== false) toast('已保存'); }).catch(fail)); }; return f; };

/** 存一份配置，记下新版本；别人刚改过又选了看最新的，就整页重取 */
async function keep(k, body) {
  try { const r = await save('/api/admin/' + k, { ...body, seen: set.seen[k] }); set[k] = r[k]; set.seen[k] = r.seen; } catch (e) { if (e.stale) pageSettings(route().b); throw e; }
}
const whole = (x, n, name) => { const s = x[n].value.trim(); if (!/^\d+$/.test(s)) { x[n].focus(); throw new Error(`${name}填整数`); } return Number(s); };
const putRules = async (over) => { await keep('rules', { ...set.rules, ...over }); ctx.askPay = set.rules.askPay; };
function rules(el) {
  const r = set.rules, n = (k, label, tip) => field(label, input(k, r[k], 'inputmode="numeric" maxlength="5"'), tip);
  form(el, html`<section class="box"><h2>数量</h2><div class="two">${n('maxQty', '每种商品每单最多几件', '单独设了限购的商品按它自己的')}${n('maxPending', '每人最多几笔没取的订单', '取了货或取消后能再下')}</div></section>
    <section class="box"><h2>保留</h2><div class="two">${n('expireHours', '订单保留几小时', '只管没填日期的展会；填了日期的，保留到展会结束。0 为一直保留')}${n('keepDays', '订单记录存几天', '1095 天是三年，到期自动删除')}</div><div class="two">${n('archiveDays', '订单结束几天后自动归档', '已取、已取消的收进「归档」，随时能找回来。0 为不自动')}${n('mailDays', '订单结束几天后抹掉邮箱', '下单页会把这个天数告诉顾客。0 为不抹')}</div></section>
    <section class="box"><h2>收款</h2>${sw('askPay', r.askPay !== false, '取货时选怎么收的款')}<p class="hint">微信、支付宝、现金，点一下就行，收摊在「数据」里按方式合计。关掉就一步取货。只是记账，网站不经手钱。</p></section>
    <section class="box"><h2>防止乱下单</h2>${sw('boothOn', r.boothOn, '只有扫码的人能下单')}<p class="hint">打开后，没扫过摊位码的人只能看不能下单。遇到有人恶意占货时用，展前预订要关掉。摊位码在「展会」里每一场的卡片上。</p>${r.boothOn && html`<button type="button" class="btn warn sm" data-q="new">换一个新码</button>`}</section>
    <section class="box"><h2>提醒和防刷</h2><div class="two">${n('lowStock', '剩几件算快没货', '「数据」和经营后台的总览、提醒都用这个数。单独一款想不一样，在经营后台「库存」里改它的补货线')}${n('maxPerIp', '同一网络最多几笔没取的订单', '会场 WiFi 人多就调大')}</div></section>`,
  (x) => putRules({ askPay: x.askPay.checked, boothOn: x.boothOn.checked, maxQty: whole(x, 'maxQty', '件数'), maxPending: whole(x, 'maxPending', '笔数'), expireHours: whole(x, 'expireHours', '小时数'), keepDays: whole(x, 'keepDays', '天数'), mailDays: whole(x, 'mailDays', '天数'), archiveDays: whole(x, 'archiveDays', '天数'), lowStock: whole(x, 'lowStock', '件数'), maxPerIp: whole(x, 'maxPerIp', '笔数') }).then(() => { rules(el); }));
  const nw = $('[data-q=new]', el); if (nw) nw.onclick = async () => { if (await ask({ title: '换新码？', body: '旧二维码立刻不能下单，要重新打印', ok: '换新', danger: true })) try { await putRules({ renewKey: true }); toast('已换新，去「展会」重新打印'); } catch (e) { fail(e); } };
}
const HOSTS = { 'qq.com': 'smtp.qq.com', 'foxmail.com': 'smtp.qq.com', '163.com': 'smtp.163.com', '126.com': 'smtp.126.com', 'gmail.com': 'smtp.gmail.com' };
async function mail(el) {
  let r;
  try { r = await api('GET', '/api/admin/mail'); } catch (e) { return fail(e); }
  const m = r.mail, s = r.status;
  const f = form(el, html`<section class="box"><h2>发信</h2>${sw('on', m.on, '开启邮箱服务')}<p class="hint">没开也不影响下单。开了以后，用邮箱找回订单要先收验证码，后台账号能自己重设密码。</p>${s.lastError && html`<p class="warnbox">最近一封没发出去：${s.lastError}</p>`}
      <div class="two">${field('发件地址', input('from', m.from, 'type="email" placeholder="noreply@你的域名"'))}${field('网站地址', input('siteUrl', m.siteUrl || location.origin, 'inputmode="url"'), '邮件里的链接用它开头')}</div>
      <div class="two">${field('SMTP 服务器', input('host', m.host, 'autocomplete="off" placeholder="smtp.example.com"'))}${field('端口', input('port', m.port, 'inputmode="numeric" maxlength="5"'), '一般是 465')}</div>
      <div class="two">${field('登录账号', input('user', m.user, 'autocomplete="off"'), '通常就是发件地址')}${field('密码或授权码', input('pass', '', `type="password" autocomplete="new-password" placeholder="${m.hasPass ? '已保存，不改就留空' : ''}"`), 'QQ、163 邮箱要填授权码，不是登录密码')}</div></section>
    <section class="box"><h2>给顾客的确认信</h2><p class="mailnow"><b class="num">${s.sent}</b>封　最近 24 小时发出${s.orders > 0 && `，其中确认信 ${s.orders} 封`}${s.waiting > 0 && `，还有 ${s.waiting} 封在排队`}</p>${sw('orders', m.orders, '下单、改单时发确认信')}<p class="hint">关掉后，验证码、重设密码、摊主取消订单的通知照常发。</p>
      ${field('24 小时内最多发几封', input('orderMax', m.orderMax, 'inputmode="numeric" maxlength="6"'), '到了就自动停发确认信，把剩下的额度留给验证码和重设密码。Brevo 免费版一天 300 封，建议填 250；0 为不限')}</section>
    <section class="box"><h2>反馈</h2>${field('发到哪个邮箱', input('notify', m.notify, 'type="email" placeholder="admin@你的域名" autocomplete="off"'), '留空就不发，后台照样看得到')}<div class="sws">${sw('onFeedback', m.onFeedback, '有新反馈时通知我')}</div><p class="hint">一小时最多 10 封。网站宕机、出错不从这里发信，用外部监控盯着 /healthz。</p>
      ${field('回信用哪个地址发', input('replyFrom', m.replyFrom, 'type="email" placeholder="跟发件地址一样" autocomplete="off"'), '在「反馈」里写的回信用它发出，对方再回复会到上面那个邮箱。用 Brevo 的话，先在它的 Senders 里加上这个地址')}</section>`,
  async (x) => { await api('PUT', '/api/admin/mail', { on: x.on.checked, host: x.host.value.trim(), port: whole(x, 'port', '端口'), user: x.user.value.trim(), pass: x.pass.value, from: x.from.value.trim(), siteUrl: x.siteUrl.value, orders: x.orders.checked, orderMax: whole(x, 'orderMax', '封数'), notify: x.notify.value.trim(), onFeedback: x.onFeedback.checked, replyFrom: x.replyFrom.value.trim() }); ctx.mail = x.on.checked; await mail(el); });
  f.from.onchange = () => { const d = f.from.value.split('@')[1]; if (HOSTS[d] && !f.host.value) f.host.value = HOSTS[d]; if (!f.user.value) f.user.value = f.from.value; };
  const box = document.createElement('section');
  box.className = 'box';
  put(box, html`<h2>试发一封</h2><p class="hint">先保存上面的设置，再点发送。</p><form class="codes">${input('to', m.notify || ctx.me.email, 'type="email" required aria-label="收件地址" placeholder="你自己的邮箱"')}${m.replyFrom && html`<select name="reply" aria-label="用哪个地址发">${opts([['', '用发件地址发'], ['1', '用回信地址发']], '')}</select>`}<button class="btn sm">发送</button></form>`);
  el.append(box);
  $('form', box).onsubmit = (e) => { e.preventDefault(); busy($('.btn', box), () => api('POST', '/api/admin/mail/test', { to: e.target.to.value, reply: e.target.reply?.value === '1' }).then(() => toast('发出去了，看看收件箱')).catch(fail)); };
}
/** 翻译接口：填了以后，新写的内容会自己翻成英文、日文 */
const READY = { deepseek: ['DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat'], qwen: ['通义千问', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'], other: ['其他（兼容 OpenAI 格式）', '', ''] };
async function translator(el) {
  let t;
  try { t = (await api('GET', '/api/admin/translator')).translator; } catch (e) { return fail(e); }
  const at = t.kind === 'openai' ? Object.keys(READY).find((k) => READY[k][1] && READY[k][1] === t.url) || 'other' : t.kind;
  const f = form(el, html`<section class="box"><h2>翻译接口</h2><p class="hint">不填也行：翻译页会改用电脑版 Chrome 自带的翻译。填了以后，新写的商品、公告过几秒会自己翻好，你填过的译文不会被改。要翻的文字会发给你选的这家。</p>${field('用哪家', html`<select name="pick">${opts([['', '不用'], ['deepl', 'DeepL'], ...Object.entries(READY).map(([k, [n]]) => [k, n])], at)}</select>`)}
      <div data-o class="two">${field('接口地址', input('url', t.url, 'inputmode="url" autocomplete="off" placeholder="https://…/v1"'))}${field('模型', input('model', t.model, 'autocomplete="off"'), '以这家官网现在的模型名为准')}</div><div data-k>${field('密钥', input('key', '', `type="password" autocomplete="new-password" placeholder="${t.hasKey ? '已保存，不改就留空' : ''}"`), '只存在服务器上，这里不会再显示出来')}${sw('auto', t.auto, '新内容自动翻译')}</div></section>`,
  async (x) => { const k = x.pick.value; await api('PUT', '/api/admin/translator', { kind: k === 'deepl' ? 'deepl' : k ? 'openai' : '', url: x.url.value, model: x.model.value, key: x.key.value.trim(), auto: x.auto.checked }); await translator(el); });
  const swap = () => { const k = f.pick.value; $('[data-o]', f).hidden = !READY[k]; $('[data-k]', f).hidden = !k; };
  f.pick.onchange = () => { const r = READY[f.pick.value]; if (r) { f.url.value = r[1]; f.model.value = r[2]; } swap(); };
  swap();
}
