/* 设置：关注链接、下单规则、摊位码、邮箱服务 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { ask, busy, copy, toast } from '/js/lib/ui.js';
import { api, save, can, ctx, fail, field, input, loadEvents, opts, route, sw, view } from '/admin/js/core.js';
import { store } from '/js/lib/store.js';
import { pics } from '/admin/js/pics.js';
import { artQr, isWide, poster, toPdf } from '/js/lib/qr.js';
import { openPoster } from '/admin/js/poster.js';
import { pageUpdate } from '/admin/js/update.js';
import { pageDiag } from '/admin/js/diag.js';
import { atDay, eachDay, eventDays, oneDay } from '/js/lib/goods.js';

const TABS = { rules: '下单规则', booth: '摊位码', follow: '关注', mail: '邮箱服务', translator: '翻译接口', update: '更新', diag: '诊断' }, TOP = ['mail', 'translator', 'update', 'diag'];
let set = null;
export async function pageSettings(b) {
  const at = Object.hasOwn(TABS, b) && (!TOP.includes(b) || can('super')) ? b : 'rules';
  try { [set] = await Promise.all([api('GET', '/api/admin/settings'), loadEvents()]); } catch (e) { return fail(e); }
  if (route().a !== 'settings') return;
  put(view, html`<div class="head"><h1>设置</h1></div><div class="seg tabs-in">${Object.entries(TABS).filter(([k]) => !TOP.includes(k) || can('super')).map(([k, n]) => html`<a href="#/settings/${k}" ${raw(k === at ? 'aria-current="page"' : '')}>${n}</a>`)}</div><div id="st"></div>`);
  ({ follow, rules, booth, mail, translator, update: pageUpdate, diag: pageDiag })[at]($('#st'));
}
/** 表单通用：收集 name → 值，提交时存 */
const form = (el, h, save) => { put(el, html`<form>${h}<button class="btn save">保存</button></form>`); const f = $('form', el); f.onsubmit = (e) => { e.preventDefault(); busy($('.save', f), () => save(f).then((ok) => { if (ok !== false) toast('已保存'); }).catch(fail)); }; return f; };

function follow(el) {
  const f = set.follow, qr = {}, day = f.qq.kind === 'date' ? (f.qq.answers[0] || '').split('-') : ['', ''];
  const shop = (k, n) => html`<section class="box"><h2>${n}店</h2><div class="with-qr"><div class="fit" data-f="${k}"></div>${field('店铺链接', input(k + 'Url', f[k].url, 'inputmode="url" autocomplete="off" placeholder="整段粘贴分享文字也行"'), '左边的二维码不传也可以，会按链接自动生成')}</div></section>`;
  const form0 = form(el, html`${shop('taobao', '淘宝')}${shop('pdd', '拼多多')}<section class="box"><h2>QQ 群</h2><div class="with-qr"><div class="fit" data-f="qq"></div><div>${field('群号', input('no', f.qq.no, 'inputmode="numeric" maxlength="12"'))}${field('加群链接', input('qqUrl', f.qq.url, 'inputmode="url" autocomplete="off" placeholder="选填，群资料里点分享可以拿到"'))}</div></div>
    ${field('进群问题', input('question', f.qq.question, 'maxlength="60"'), '答对才看得到二维码和群号，答错直接拒绝。留空就不问')}${field('答案怎么填', html`<select name="kind">${opts([['date', '填几月几号（两个数字框）'], ['', '填文字']], f.qq.kind || '')}</select>`)}<div data-a="date" class="two">${field('月', input('am', day[0], 'inputmode="numeric" maxlength="2"'))}${field('日', input('ad', day[1], 'inputmode="numeric" maxlength="2"'))}</div><div data-a="text">${field('答案', input('answers', f.qq.kind === 'date' ? '' : f.qq.answers.join('，'), 'maxlength="300" placeholder="睡觉，午睡"'), '可以写好几个，用逗号隔开，对一个就行。不分大小写')}</div></section>`,
  async (x) => {
    const v = (n) => x[n].value.trim();
    await keep('follow', { taobao: { url: v('taobaoUrl'), qr: qr.taobao[0] || '' }, pdd: { url: v('pddUrl'), qr: qr.pdd[0] || '' }, qq: { no: v('no'), url: v('qqUrl'), qr: qr.qq[0] || '', kind: v('kind'), question: v('question'), answers: v('kind') === 'date' ? (v('am') && v('ad') ? [`${Number(v('am'))}-${Number(v('ad'))}`] : []) : v('answers').split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean) } });
  });
  const swap = () => { $('[data-a=date]', form0).hidden = form0.kind.value !== 'date'; $('[data-a=text]', form0).hidden = form0.kind.value === 'date'; };
  form0.kind.onchange = swap; swap();
  $$('[data-f]', form0).forEach((b) => pics(b, (qr[b.dataset.f] = f[b.dataset.f].qr ? [f[b.dataset.f].qr] : []), 1, () => {}, true));
}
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
    <section class="box"><h2>提醒和防刷</h2><div class="two">${n('lowStock', '库存剩几件时提醒', '显示在「数据」里')}${n('maxPerIp', '同一网络最多几笔没取的订单', '会场 WiFi 人多就调大')}</div></section>`,
  (x) => putRules({ askPay: x.askPay.checked, maxQty: whole(x, 'maxQty', '件数'), maxPending: whole(x, 'maxPending', '笔数'), expireHours: whole(x, 'expireHours', '小时数'), keepDays: whole(x, 'keepDays', '天数'), mailDays: whole(x, 'mailDays', '天数'), archiveDays: whole(x, 'archiveDays', '天数'), lowStock: whole(x, 'lowStock', '件数'), maxPerIp: whole(x, 'maxPerIp', '笔数') }));
}
let ev = '', evDay = '', pic = null, drawing = 0;
const PAPER = { a5: ['A5', 148, 210], a4: ['A4', 210, 297], a3: ['A3', 297, 420], card: ['卡片 90×54', 54, 90] };
/** 选好的纸：{ kind, wide 横版, w, h 自定义毫米 } → [宽, 高] */
const paper = () => ({ kind: 'a5', wide: false, w: 100, h: 150, ...store.get('poster', {}) });
const sizeOf = (p) => { if (p.kind === 'own') return [p.w, p.h]; const [, a, b] = PAPER[p.kind] || PAPER.a5; return p.wide ? [b, a] : [a, b]; };
function booth(el) {
  pic = null;
  const r = set.rules, evs = ctx.events.filter((e) => !e.ended);
  if (!evs.some((e) => String(e.id) === ev)) ev = String(evs[0]?.id || '');
  const q = new URLSearchParams({ ...(ev ? { e: ev } : {}), ...(r.boothOn ? { k: r.boothKey } : {}) }), url = `${location.origin}/shop${q.size ? '?' + q : ''}`;
  put(el, html`<section class="box"><h2>打印出来贴在摊位上</h2><p class="hint">顾客扫了直接进这一场。背景默认用主页第一张图，挡到脸了就点「换背景、调位置」。拿去打印店印，存 PDF 最省事，尺寸已经写在里面。</p>${evs.length > 1 && field('哪一场', html`<select id="bev">${opts(evs.map((e) => [e.id, e.name]), ev)}</select>`)}${evs.find((e) => String(e.id) === ev)?.days.length > 0 && field('哪一天', html`<select id="bday">${opts([['', '不分天'], ...eachDay(evs.find((e) => String(e.id) === ev)).map((x) => [x.date, [oneDay(x.date, true), x.booth].filter(Boolean).join('　')])], evDay)}</select>`, '每天摊位不一样，一天打一张')}<div class="qrbox"><div><p class="mute sel link-url">${url}</p><div class="sizes">${field('纸张', html`<select id="pk">${opts([...Object.entries(PAPER).map(([k, [n]]) => [k, n]), ['own', '自定义']], paper().kind)}</select>`)}<div id="pd" ${raw(paper().kind === 'own' ? 'hidden' : '')}>${field('方向', html`<select id="pw">${opts([['', '竖版'], ['1', '横版']], paper().wide ? '1' : '')}</select>`)}</div><div id="po" class="two" ${raw(paper().kind === 'own' ? '' : 'hidden')}>${field('宽（毫米）', input('pmw', paper().w, 'inputmode="numeric" maxlength="4"'))}${field('高（毫米）', input('pmh', paper().h, 'inputmode="numeric" maxlength="4"'))}</div></div><p class="hint" id="ps"></p><div class="add"><button class="btn sm" data-q="lay">${icon('move')}换背景、调位置</button></div><div class="add"><button class="btn soft sm" data-q="print">${icon('print')}打印</button><button class="btn soft sm" data-q="pdf">${icon('save')}存 PDF</button><button class="btn soft sm" data-q="poster">${icon('save')}存图片</button><button class="btn soft sm" data-q="save">${icon('save')}只存二维码</button><button class="btn soft sm" data-q="copy">${icon('copy')}链接</button></div></div></div></section>
    <section class="box"><h2>防止乱下单</h2>${sw('boothOn', r.boothOn, '只有扫码的人能下单')}<p class="hint">打开后，没扫过码的人只能看不能下单。遇到有人恶意占库存时用，展前预订要关掉。</p>${r.boothOn && html`<button class="btn warn sm" data-q="new">换一个新码</button>`}</section>`);
  const e0 = evs.find((e) => String(e.id) === ev), each = e0?.days.length ? eachDay(e0) : [], d0 = each.find((x) => x.date === evDay), size = d0 ? oneDay(d0.date) : e0 ? eventDays(e0) : '';
  const face = () => { const [w, h] = sizeOf(paper()), k = isWide(w, h) ? 'wide' : 'tall'; return { name: ctx.site.name, sub: ctx.site.circleName, event: e0?.name, when: size, booth: d0 ? d0.booth : e0 && atDay(e0, 'booth'), art: ctx.site.slides?.[0]?.image, w, h, k, lay: set.poster[k] }; };
  const draw = async () => {
    const me = ++drawing, [w, h] = sizeOf(paper()); pic = null; $('#ps', el).textContent = `${w} × ${h} 毫米，正在画…`;
    try {
      const [c, p] = await Promise.all([artQr(url, 1200), poster(url, face())]);
      if (me !== drawing || !el.isConnected || !$('.qrbox', el)) return;
      pic = { qr: c, poster: p, w, h }; for (const [x, n] of [[p, '摊位海报'], [c, '二维码']]) { x.setAttribute('role', 'img'); x.setAttribute('aria-label', n); } $$('.qrbox > canvas', el).forEach((x) => x.remove()); $('.qrbox', el).prepend(p, c); $('#ps', el).textContent = `${w} × ${h} 毫米，${p.width} × ${p.height} 像素`;
    } catch { if (me === drawing) toast('二维码没画出来，刷新再试', true); }
  };
  draw();
  let wait = 0;
  $('.sizes', el).oninput = () => {
    const mm = (n) => Number($(`[name=${n}]`, el).value), p = { kind: $('#pk', el).value, wide: $('#pw', el).value === '1', w: mm('pmw'), h: mm('pmh') }; $('#pd', el).hidden = p.kind === 'own'; $('#po', el).hidden = p.kind !== 'own';
    clearTimeout(wait); if (![p.w, p.h].every((x) => Number.isInteger(x) && x >= 40 && x <= 1200) || Math.max(p.w / p.h, p.h / p.w) > 3) { drawing++; pic = null; $('#ps', el).textContent = '宽和高填 40 到 1200 的整数，长边别超过短边的 3 倍'; return; }
    store.set('poster', p); wait = setTimeout(draw, p.kind === 'own' ? 500 : 0);
  };
  if ($('#bev')) $('#bev').onchange = (e) => { ev = e.target.value; evDay = ''; booth(el); };
  if ($('#bday')) $('#bday').onchange = (e) => { evDay = e.target.value; booth(el); };
  $('[name=boothOn]', el).onchange = async (e) => { try { await putRules({ boothOn: e.target.checked }); toast('已保存'); } catch (x) { fail(x); } booth(el); };
  el.onclick = async (e) => {
    const b = e.target.closest('[data-q]')?.dataset.q;
    if (b === 'copy') copy(url);
    if (b === 'lay') { const f = face(); return openPoster({ url, face: f, save: async (lay) => { await keep('poster', { ...set.poster, [f.k]: lay }); draw(); } }); }
    if (['save', 'poster', 'print', 'pdf'].includes(b) && !pic) return toast('还在画，等一下');
    const give = (x, name) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(x), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }, tail = `${e0?.name || ''}${b === 'save' ? '' : ` ${pic?.w}×${pic?.h}mm`}`;
    if (b === 'save') pic.qr.toBlob((x) => give(x, `摊位二维码 ${tail}.png`));
    if (b === 'poster') pic.poster.toBlob((x) => give(x, `摊位海报 ${tail}.png`));
    if (b === 'pdf') give(await toPdf(pic.poster, pic.w, pic.h), `摊位海报 ${tail}.pdf`);
    if (b === 'print') {
      const i = Object.assign(new Image(), { className: 'print-me', src: pic.poster.toDataURL('image/jpeg', .95) }), st = document.createElement('style'); st.textContent = `@page { size: ${pic.w}mm ${pic.h}mm; margin: 0 }`; await i.decode();
      document.head.append(st); document.body.append(i); document.body.classList.add('printing-one'); addEventListener('afterprint', () => { document.body.classList.remove('printing-one'); i.remove(); st.remove(); }, { once: true }); print();
    }
    if (b === 'new' && await ask({ title: '换新码？', body: '旧二维码立刻不能下单，要重新打印', ok: '换新', danger: true })) { try { await putRules({ renewKey: true }); toast('已换新'); } catch (x) { fail(x); } booth(el); }
  };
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
