import { DEFAULT_BACKUP } from '../backup/plan.js';
import { PRIVACY_V1 } from '../db/migrate.js';
import { PRIVACY } from './privacy.js';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DEFAULT_TR } from './translate.js';
import { parseDoc } from './doc.js';
import { bad } from '../lib/http.js';
import { isSealed } from '../lib/vault.js';
import { date, email, image, int, link, list, text } from '../lib/validate.js';

export const DEFAULT_SITE = {
  name: '午睡委员会',
  circleName: 'HIRUNEIIKAI',
  tagline: '小鸟游星野 同人社团',
  intro: '画喜欢的星野，做能带回家的东西。\n色纸、插画本、立牌、徽章、镭射票。',
  slides: [],
  place: {}, // 挪了多少，见 parsePlace
  extras: [], // 拖进主页的组件，见 parseExtras
  fmt: {}, // 文字格式，见 parseFmt
  watermark: false,
  notice: '',
  acceptingOrders: true,
  icp: '',
  police: '',
  copyright: '站内制品图版权完全归本社团所有，请勿转载或用于商业用途。',
  links: [],
  statusUrl: '', // 运行状态页，例如 https://status.example.com
  pages: [
    { id: 'privacy', title: '隐私政策', body: PRIVACY },
  ],
  blocks: [
    { id: 'news', type: 'news', on: true, title: '公告' },
    { id: 'goods', type: 'goods', on: true, title: '商店' },
    { id: 'gallery', type: 'gallery', on: true, title: '图集', images: [] },
    { id: 'about', type: 'text', on: true, title: '关于', body: '', image: '' },
    { id: 'follow', type: 'follow', on: true, title: '关注' },
  ],
};

/* 主页上每样东西的位置，六种设备各存各的：{ v: 2, pc: { 'hero.name': { x, y, s, r, w, d } }, laptop: {…}, tablet, phone, small, land }。
   x、y 是往右、往下挪了屏幕宽高的百分之几，s 是放大到百分之几，r 是转了几度，w 是一行最多几个字，d 是 1 显示、-1 不显示。at 是在画面的哪里，有它就不看 x y。没动过的不存，跟着默认排版走。含义见 public/js/lib/place.js */
export const DEVICES = ['pc', 'laptop', 'tablet', 'phone', 'small', 'land'];
/** 早先只有 pc、phone 两套：抄给同类的设备 */
export function upPlace(p) {
  if (!p || typeof p !== 'object' || p.v || !(p.pc || p.phone)) return p || {};
  return { v: 2, ...Object.fromEntries(DEVICES.map((d) => [d, structuredClone(['pc', 'laptop'].includes(d) ? p.pc : p.phone)]).filter(([, x]) => x)) };
}
export function parsePlace(v, ids, extras = []) {
  const out = { v: 2 }, src = upPlace(v), mine = new Set(extras.map((x) => `${x.at}.${x.id}`));
  for (const k of DEVICES) for (const [id, p] of Object.entries(src[k] && typeof src[k] === 'object' ? src[k] : {}).slice(0, 200)) {
    const at = /^([\w-]{1,40})\.(name|en|tagline|intro|next|title|say|x-[a-z0-9]{8})$/.exec(id);
    if (!at || !(at[1] === 'hero' || ids.has(at[1])) || (at[2].startsWith('x-') && !mine.has(id)) || !p || typeof p !== 'object') continue; // 板块、组件删掉了，它的位置也不留
    const num = (x, lo, hi, d) => { if (x === undefined || x === null) return d; if (typeof x !== 'number' || !Number.isFinite(x) || x < lo || x > hi) throw bad('位置不正确'); return Math.round(x * 10) / 10; };
    const o = { x: num(p.x, -100, 100, 0), y: num(p.y, -100, 100, 0), s: num(p.s, 5, 500, 100), r: num(p.r, -180, 180, 0), w: num(p.w, 0, 60, 0), d: Math.sign(num(p.d, -1, 1, 0)) };
    if (p.at !== undefined && p.at !== null) { const lim = [[-50, 150], [-50, 150], [100, 20000], [100, 20000], [0, 2000], [0, 20000]]; if (!Array.isArray(p.at) || p.at.length !== 6 || p.at.some((x, i) => typeof x !== 'number' || !Number.isFinite(x) || x < lim[i][0] || x > lim[i][1])) throw bad('位置不正确'); o.at = p.at.map((x) => Math.round(x * 100) / 100); if (p.z === 1) o.z = 1; }
    if (p.o === 1) o.o = 1; if (p.l === 1) o.l = 1;
    if (o.at || o.o || o.l || o.x || o.y || o.s !== 100 || o.r || o.w || o.d) (out[k] ??= {})[id] = o;
  }
  return out;
}
/** 站内的写 /shop 这样，别处的写完整网址 */
const goTo = (v, label) => { const u = text(v, label, 600), url = /^\/(?!\/)[^\s"'<>\\]*$/.test(u) ? u : link(u, label); if (!url) throw bad(`${label}还没填`); return url; };
/** 背景图上下看哪、放大多少：没调过的不存 */
const aimed = (y, z, ky, kz) => ({ ...(Number.isInteger(y) && y >= 0 && y <= 100 && y !== 50 && { [ky]: y }), ...(Number.isInteger(z) && z > 100 && z <= 300 && { [kz]: z }) });
/** 点了去哪，可以不填 */
const may = (x) => (x.url ? { url: goTo(x.url, '点了去哪') } : {});
const one = (v, l) => (l.includes(v) ? v : l[0]);
/** 拖进主页的组件。加新类型：这里加校验，public/js/home/extras.js 加样子，private/js/widgets.js 加到工具栏 */
const EXTRA = {
  text: (x) => ({ look: one(x.look, ['text', 'big', 'rib', 'badge', 'card']), ...may(x) }),
  image: (x) => ({ look: one(x.look, ['plain', 'photo', 'round']), image: image(x.image, '组件图片'), ...may(x) }),
  button: (x) => ({ look: one(x.look, ['main', 'dark', 'soft']), url: goTo(x.url, `按钮「${String(x.text || '').slice(0, 20)}」点了去哪`) }),
  count(x) { if (typeof x.to !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(x.to) || Number.isNaN(Date.parse(x.to + ':00+08:00'))) throw bad('倒计时的时间不正确'); return { to: x.to, done: text(x.done, '倒计时结束后的字', 40) || '已经开始了', ...may(x) }; },
  qr: (x) => ({ url: goTo(x.url, '二维码的网址') }),
  goods: (x) => ({ pid: int(x.pid, '商品', 1, Number.MAX_SAFE_INTEGER) }),
  icon: (x) => ({ icon: one(x.icon, ['heart', 'spark', 'gift', 'bell', 'bag', 'pin', 'clock', 'image', 'news', 'right']), ...may(x) }),
  shape: (x) => ({ look: one(x.look, ['rect', 'round', 'tri', 'star', 'slant']), ...may(x) }),
  event: may, line: () => ({}),
};
/** at 在哪一页。摆在哪由 place 管，每种设备各一份 */
function parseExtras(v, ids) {
  const seen = new Set();
  return list(v, '组件', 60).filter((x) => x.at === 'hero' || ids.has(x.at)).map((x) => {
    if (typeof x.id !== 'string' || !/^x-[a-z0-9]{8}$/.test(x.id) || seen.has(x.id)) throw bad('组件 ID 不正确'); seen.add(x.id);
    if (!Object.hasOwn(EXTRA, x.type)) throw bad('组件类型不正确');
    return { id: x.id, at: x.at, type: x.type, text: text(x.text, '组件的文字', 300), color: one(x.color, ['white', 'ink', 'pink', 'blue', 'gold']), ...EXTRA[x.type](x) };
  }).filter((x) => (x.type === 'image' ? x.image : !['text', 'button'].includes(x.type) || x.text));
}
/* 文字的格式：{ 'hero.intro': { all: {…}, phone: {…} } }。all 是所有设备都用的，单独给某种设备设的盖在上面。含义和取值见 public/js/lib/fmt.js */
const RGB = (v) => { if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw bad('颜色不正确'); return v.toLowerCase(); };
const within = (lo, hi) => (v) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw bad('文字格式不正确'); return Math.round(v * 100) / 100; };
const among = (...l) => (v) => { if (!l.includes(v)) throw bad('文字格式不正确'); return v; };
const FMT = { f: among('art', 'hei', 'song', 'kai', 'yuan', 'mono', 'num'), a: among('left', 'center', 'right', 'justify'), b: among(300, 400, 500, 600, 700, 900), i: among(0, 1), u: among(0, 1), k: among(0, 1), v: among(0, 1), c: RGB, sp: within(-0.2, 2), lh: within(0.8, 5), pg: within(0, 5), ti: within(0, 8), fx: among('none', 'soft', 'white', 'dark', 'glow'), bg: RGB, bo: within(0, 100), pd: within(0, 4), rd: within(0, 300), op: within(5, 100),
  sc: RGB, sw: within(0, 0.3), hc: RGB, hx: within(-1, 1), hy: within(-1, 1), hb: within(0, 2), g1: RGB, g2: RGB, ga: within(0, 360),
  ar: within(0.1, 10), ox: within(0, 100), oy: within(0, 100), fh: among(0, 1), fv: among(0, 1), br: within(0, 300), ct: within(0, 300), sa: within(0, 300), hu: within(-180, 180), bl: within(0, 40), bw: within(0, 40), bc: RGB, mx: among('multiply', 'screen', 'overlay', 'soft-light', 'darken', 'lighten') };
export function parseFmt(v, ids, extras = []) {
  const out = {}, mine = new Set(extras.map((x) => `${x.at}.${x.id}`)); if (v !== undefined && v !== null && (typeof v !== 'object' || Array.isArray(v))) throw bad('文字格式不正确');
  for (const [id, one] of Object.entries(v || {}).slice(0, 300)) {
    const at = /^([\w-]{1,40})\.(name|en|tagline|intro|next|title|say|x-[a-z0-9]{8})$/.exec(id); if (!at || !(at[1] === 'hero' || ids.has(at[1])) || (at[2].startsWith('x-') && !mine.has(id)) || !one || typeof one !== 'object') continue;
    for (const d of ['all', ...DEVICES]) { if (!one[d] || typeof one[d] !== 'object') continue; const o = {}; for (const [k, check] of Object.entries(FMT)) if (Object.hasOwn(one[d], k) && one[d][k] !== null) o[k] = check(one[d][k]); if (Object.keys(o).length) (out[id] ??= {})[d] = o; }
  }
  return out;
}
/* 摊位海报。横版 wide、竖版 tall 分开存：art 背景图（空的用主页第一张），bx by 露出图的哪一块（%），z 放大到百分之几，veil 要不要压一层深色；
   qr 二维码、name 社名、tag 展会和摊位号、more 优惠和主推：x y 是挪了纸宽纸高的百分之几，s 是放大到百分之几。没调过的不存 */
export function parsePoster(v) {
  const num = (x, lo, hi, d) => { if (x === undefined || x === null) return d; if (typeof x !== 'number' || !Number.isFinite(x) || x < lo || x > hi) throw bad('海报位置不正确'); return Math.round(x * 10) / 10; }, out = {};
  for (const k of ['wide', 'tall']) {
    const p = v?.[k]; if (!p || typeof p !== 'object') continue;
    const o = { art: image(p.art, '海报背景'), bx: num(p.bx, 0, 100, 58), by: num(p.by, 0, 100, 30), z: num(p.z, 100, 400, 100), veil: p.veil !== false };
    for (const n of ['qr', 'name', 'tag', 'more']) { const q = p[n]; if (!q || typeof q !== 'object') continue; const r = { x: num(q.x, -100, 100, 0), y: num(q.y, -100, 100, 0), s: num(q.s, 40, 200, 100) }; if (r.x || r.y || r.s !== 100) o[n] = r; }
    if (o.art || o.bx !== 58 || o.by !== 30 || o.z !== 100 || !o.veil || o.qr || o.name || o.tag || o.more) out[k] = o;
  }
  return out;
}
/** 主页板块。加新类型：这里加校验，public/js/home/blocks.js 加渲染，private/js/home.js 加表单 */
const BLOCKS = {
  goods: () => ({}),
  follow: () => ({}),
  gallery: (b) => ({
    images: list(b.images, '图集', 300).map((g) => ({ image: image(g.image, '图集'), title: text(g.title, '图片标题', 40) })).filter((g) => g.image),
  }),
  text: (b) => ({ body: text(b.body, '正文', 3000), image: image(b.image, '配图') }),
  banner: (b) => ({ image: image(b.image, '横幅') }),
  news: () => ({}), // 内容在公告表里，见 posts.js
};

/** 下单规则。只有管理端能看到，不下发给访客 */
export const DEFAULT_RULES = { boothOn: false, boothKey: '', expireHours: 168, maxPending: 5, maxPerIp: 500, maxQty: 20, keepDays: 1095, mailDays: 30, lowStock: 5, archiveDays: 7, askPay: true };
const DEFAULT_FOLLOW = { taobao: { url: '', qr: '' }, pdd: { url: '', qr: '' }, qq: { no: '', url: '', qr: '', kind: 'date', question: '星野的生日是几月几号？', answers: ['1-2'] } };
export const DEFAULT_R2 = { on: false, endpoint: '', bucket: '', id: '', secret: '', code: '', keep: 30 };
const DEFAULT_MAINT = { on: false, text: '', since: 0 };
export const DEFAULT_AUTO = { kind: '', url: '', model: '', key: '', auto: true };
/** orders 下单改单时发确认信，orderMax 24 小时内最多发几封（0 不限）；notify 新反馈发到哪，replyFrom 给顾客回信用的地址 */
export const DEFAULT_MAIL = { on: false, host: '', port: 465, user: '', pass: '', from: '', siteUrl: '', orders: true, orderMax: 250, notify: '', onFeedback: true, replyFrom: '' };
const newKey = () => Array.from({ length: 8 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');
/** 答案不计较大小写、全半角、空格 */
const plain = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');

/** 不给钥匙就按原样存，单独跑工具、测试时用 */
const PLAIN = { seal: (v) => v, open: (v) => v || '', lost: () => false };
/** 要加密存的：哪份配置的哪一格 */
const SECRETS = [['mail', 'pass', '邮箱密码'], ['auto', 'key', '翻译接口的密钥'], ['r2', 'secret', 'R2 的密钥'], ['r2', 'code', '备份的恢复码']];
export function createSettings(db, posts, vault = PLAIN) {
  const cache = new Map();
  const read = (k, d) => { if (!cache.has(k)) { const r = db.get('SELECT data FROM config WHERE k=?', k); cache.set(k, r ? JSON.parse(r.data) : null); } const v = cache.get(k); return structuredClone(v ? { ...d, ...v } : d); }; // 存着的和默认的分开：谁先来问，都不影响后面的人拿到默认值
  const write = (k, v) => { db.run('INSERT INTO config(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data', k, JSON.stringify(v)); cache.delete(k); };
  if (!db.get("SELECT 1 FROM config WHERE k='rules'")) write('rules', { ...DEFAULT_RULES, boothKey: newKey() });

  // 隐私说明没自己改过的，换成正式版；改过的不动，想换在「主页 → 说明页」里点一下
  const s0 = read('site', null), p0 = s0?.pages?.find((x) => x.body === PRIVACY_V1);
  if (p0) { p0.body = PRIVACY; if (p0.title === '隐私说明') p0.title = '隐私政策'; write('site', s0); }

  /** 单份配置的版本：两个人同时改时，后保存的能发现 */
  const rev = (k) => createHash('sha1').update(JSON.stringify({ ...read(k, { site: DEFAULT_SITE, rules: DEFAULT_RULES, follow: DEFAULT_FOLLOW }[k] ?? null), acceptingOrders: 0 })).digest('hex').slice(0, 12);
  const getSite = () => { const s = read('site', DEFAULT_SITE); s.place = upPlace(s.place); return s; };
  /** 暂停接单时告诉顾客的话，和几点自己恢复（0 是手动恢复） */
  const getPause = () => read('pause', { text: '', until: 0 });
  const getRules = () => read('rules', DEFAULT_RULES);
  const getFollow = () => read('follow', DEFAULT_FOLLOW);
  const secret = (k, f, d) => { const v = read(k, d); return { ...v, [f]: vault.open(v[f], `${k}.${f}`) }; }, hide = (k, f, v) => ({ ...v, [f]: vault.seal(v[f], `${k}.${f}`) });
  const getMail = () => secret('mail', 'pass', DEFAULT_MAIL);
  /** 以前存成明文的，换成加密的。升级后先跑十分钟再换：更新没成功退回旧版时，旧版还读得出来 */
  const sealOld = () => { for (const [k, f] of SECRETS) { const v = read(k, null); if (v?.[f] && !isSealed(v[f])) write(k, hide(k, f, v)); } };
  /** 存着、但这台服务器解不开的（换过服务器）：要重新填 */
  const lostKeys = () => SECRETS.filter(([k, f]) => vault.lost(read(k, null)?.[f], `${k}.${f}`)).map((x) => x[2]);
  /** 内容翻译：{ en: { 原文: 译文 }, ja: …, 'zh-TW': … }。繁体平时自动转换，这里只放手动改过的 */
  const getTr = () => { const t = read('tr', {}); return Object.fromEntries(['zh-TW', 'en', 'ja'].map((l) => [l, { ...DEFAULT_TR[l], ...t[l] }])); };
  function saveTr(b) {
    const out = {};
    for (const l of ['zh-TW', 'en', 'ja']) {
      const e = Object.entries(b[l] ?? {});
      if (e.length > 5000) throw bad('翻译太多了');
      out[l] = Object.fromEntries(e.map(([k, v]) => [text(k, '原文', 12000), text(v, '译文', 12000)]).filter(([k, v]) => k && (v || DEFAULT_TR[l][k])));
    }
    const was = read('tr', {}).auto || {}; // 哪些是机器翻的：人改过就不再算
    write('tr', { ...out, auto: Object.fromEntries(['en', 'ja'].map((l) => [l, Object.fromEntries(Object.entries(was[l] || {}).filter(([k, v]) => out[l][k] === v))])) });
    return getTr();
  }
  /** 只改几条，别的不动：两个人同时翻不会互相盖掉。auto 表示是机器翻的，不盖掉人填的 */
  function mergeTr(b, auto = false) {
    const t = read('tr', {}), out = { ...t, auto: { en: { ...t.auto?.en }, ja: { ...t.auto?.ja } } };
    for (const l of ['zh-TW', 'en', 'ja']) for (const [k0, v0] of Object.entries(b[l] ?? {})) {
      const k = text(k0, '原文', 12000), v = text(v0, '译文', 12000);
      if (!k) continue;
      out[l] = { ...out[l] };
      if (auto && out[l][k]) continue;
      if (v || DEFAULT_TR[l][k]) out[l][k] = v; else delete out[l][k];
      if (l !== 'zh-TW') { if (auto && v) out.auto[l][k] = v; else delete out.auto[l][k]; }
    }
    if (Object.keys(out.en || {}).length > 8000 || Object.keys(out.ja || {}).length > 8000) throw bad('翻译太多了');
    write('tr', out);
    return getTr();
  }
  const autoTr = () => read('tr', {}).auto || { en: {}, ja: {} };

  /** 发给所有访客的内容：群号、答案不在里面 */
  function getPublic() {
    const site = getSite(), f = getFollow(), { boothOn, expireHours, maxPending, maxQty, mailDays, keepDays } = getRules();
    return {
      ...(posts.flashing().length && { flash: posts.flashing() }),
      site: { ...site, pages: site.pages.map(({ id, title }) => ({ id, title })), blocks: site.blocks.filter((b) => b.on).map((b) => (b.type === 'news' ? { ...b, items: posts.index() } : b)) },
      rules: { booth: boothOn, expireHours, maxPending, maxQty, mailDays, keepDays },
      follow: { taobao: f.taobao, pdd: f.pdd, qq: { on: !!(f.qq.no || f.qq.url || f.qq.qr), question: f.qq.question, kind: f.qq.kind || '' } },
      mail: getMail().on && getMail().orders,
      ...(!site.acceptingOrders && { pause: getPause() }),
    };
  }
  function saveSite(b) {
    const { acceptingOrders } = getSite(); // 接单开关有自己的接口；发布主页不会把刚暂停的接单又打开
    const ids = new Set();
    const uniq = (id, label) => { if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || ids.has(id)) throw bad(`${label} ID 不正确`); ids.add(id); return id; };
    const s = {
      name: text(b.name, '中文名', 16, { required: true }), circleName: text(b.circleName, '英文名', 24), watermark: b.watermark === true, tagline: text(b.tagline, '副标题', 40), intro: text(b.intro, '社团介绍', 300),
      slides: list(b.slides ?? [], '设定图', 8).map((x) => ({ image: image(x.image, '首屏大图'), x: Number.isInteger(x.x) && x.x >= 0 && x.x <= 100 ? x.x : 55, ...aimed(x.y, x.z, 'y', 'z') })).filter((x) => x.image),
      notice: text(b.notice, '公告', 60), acceptingOrders, icp: text(b.icp, 'ICP 备案号', 50), police: text(b.police, '公安备案号', 50), copyright: text(b.copyright, '版权声明', 600),
      links: list(b.links ?? [], '友情链接', 12).map((x) => ({ name: text(x.name, '链接名称', 12, { required: true }), url: link(x.url, '链接') })).filter((x) => x.url),
      statusUrl: link(b.statusUrl, '运行状态页链接', '', true),
      pages: list(b.pages ?? [], '说明页', 12).map((x) => ({ id: uniq(x.id, '说明页'), title: text(x.title, '说明页标题', 20, { required: true }), body: text(x.body, '说明页内容', 12000) })),
      blocks: list(b.blocks, '板块', 30).map((x) => {
        if (!Object.hasOwn(BLOCKS, x.type)) throw bad('板块类型不正确');
        return { id: uniq(x.id, '板块'), type: x.type, on: x.on === true, title: text(x.title, '板块标题', 30), bg: image(x.bg, '背景图'), bgx: Number.isInteger(x.bgx) && x.bgx >= 0 && x.bgx <= 100 ? x.bgx : 50, ...aimed(x.bgy, x.bgz, 'bgy', 'bgz'), ...BLOCKS[x.type](x) };
      }),
    };
    s.extras = parseExtras(b.extras ?? getSite().extras, ids); // 更新前就开着的旧页面不带这一项：留着原来的
    s.place = parsePlace(b.place, ids, s.extras);
    s.fmt = parseFmt(b.fmt ?? getSite().fmt, ids, s.extras);
    write('site', s);
    return s;
  }
  function saveRules(b) {
    if (typeof b.boothOn !== 'boolean') throw bad('开关不正确');
    const r = {
      boothOn: b.boothOn, boothKey: b.renewKey === true ? newKey() : getRules().boothKey,
      expireHours: int(b.expireHours, '保留小时数', 0, 8760), maxPending: int(b.maxPending, '每人待取上限', 1, 50), maxPerIp: int(b.maxPerIp, '同一网络待取上限', 10, 8000),
      maxQty: int(b.maxQty, '每种最多件数', 1, 99), keepDays: int(b.keepDays, '订单保存天数', 30, 3650), lowStock: int(b.lowStock, '低库存提醒', 0, 999), mailDays: int(b.mailDays ?? 30, '邮箱保留天数', 0, 3650), archiveDays: int(b.archiveDays ?? getRules().archiveDays, '自动归档天数', 0, 3650),
    };
    r.askPay = (b.askPay ?? getRules().askPay) !== false;
    write('rules', r);
    return r;
  }
  function saveFollow(b) {
    const q = b.qq || {}, no = text(q.no, 'QQ 群号', 12), answers = list((q.answers || []).map((a) => ({ a })), '答案', 10).map(({ a }) => text(a, '答案', 40)).filter(Boolean);
    if (no && !/^\d{5,12}$/.test(no)) throw bad('QQ 群号应为 5 到 12 位数字');
    const question = text(q.question, '问题', 60), kind = q.kind === 'date' ? 'date' : '';
    if (question && !answers.length) throw bad('填了问题就要填至少一个答案');
    if (question && kind && !answers.every((a) => /^(1[0-2]|[1-9])-(3[01]|[12]\d|[1-9])$/.test(a))) throw bad('答案填几月几号');
    const f = {
      taobao: { url: link(b.taobao?.url, '淘宝店铺链接', 'taobao'), qr: image(b.taobao?.qr, '淘宝二维码') },
      pdd: { url: link(b.pdd?.url, '拼多多店铺链接', 'pdd'), qr: image(b.pdd?.qr, '拼多多二维码') },
      qq: { no, url: link(q.url, '加群链接', 'qq'), qr: image(q.qr, 'QQ 群二维码'), kind, question, answers },
    };
    write('follow', f);
    return f;
  }
  /** 答对才给群号；没设问题就直接给 */
  function openQq(answer) {
    const { qq } = getFollow();
    if (qq.question && !qq.answers.some((a) => plain(a) === plain(answer))) return null;
    return { no: qq.no, url: qq.url, qr: qq.qr };
  }
  function saveMail(b) {
    const old = getMail();
    if (typeof b.on !== 'boolean') throw bad('开关不正确');
    const m = {
      on: b.on, host: text(b.host, '服务器地址', 100), port: int(b.port, '端口', 1, 65535), user: text(b.user, '账号', 100), pass: b.pass ? text(b.pass, '密码', 200) : old.pass,
      from: text(b.from, '发件地址', 100), siteUrl: link(b.siteUrl, '网站地址').replace(/\/+$/, ''),
      orders: b.orders ?? old.orders, orderMax: int(b.orderMax ?? old.orderMax, '确认信上限', 0, 100000), notify: email(b.notify ?? old.notify, { required: false }), replyFrom: email(b.replyFrom ?? old.replyFrom, { required: false }), onFeedback: b.onFeedback ?? old.onFeedback,
    };
    if ([m.orders, m.onFeedback].some((x) => typeof x !== 'boolean')) throw bad('开关不正确');
    if (m.host && !/^[\w.-]+$/.test(m.host)) throw bad('服务器地址不正确');
    if (m.from && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m.from)) throw bad('发件地址不正确');
    if (m.on && !(m.host && m.from)) throw bad('开启前要填好服务器地址和发件地址');
    if (m.on && !m.siteUrl) throw bad('开启前要填网站地址，邮件里的链接要用');
    write('mail', hide('mail', 'pass', m));
    return m;
  }
  /* ---------- 维护：整站换成维护页，后台照常 ---------- */
  const getMaint = () => read('maint', DEFAULT_MAINT);
  function setMaint(b) {
    if (typeof b.on !== 'boolean') throw bad('开关不正确');
    const old = getMaint(), m = { on: b.on, text: text(b.text ?? old.text, '维护说明', 200), since: b.on ? (old.on ? old.since : Date.now()) : 0 };
    write('maint', m);
    return m;
  }
  /* ---------- 摊位海报 ---------- */
  const getPoster = () => read('poster', {});
  function savePoster(b) { const p = parsePoster(b); write('poster', p); return p; }
  /* ---------- 图片：要不要留原图 ---------- */
  const getImg = () => read('img', { keep: false });
  function saveImg(b) { if (typeof b.keep !== 'boolean') throw bad('开关不正确'); write('img', { keep: b.keep }); return getImg(); }
  /* ---------- 商品模板 ---------- */
  const getTpl = () => read('tpl', { list: [] }).list;
  function saveTpl(l) {
    const out = list(l, '模板', 60).map((t) => {
      if (!Array.isArray(t.skus) || !t.skus.length || t.skus.length > 30) throw bad('模板的规格需要 1 到 30 个');
      return { id: /^[a-z0-9]{8}$/.test(t.id) ? t.id : randomBytes(4).toString('hex'), title: text(t.title, '模板名', 20, { required: true }), category: text(t.category, '分类', 12), description: text(t.description, '介绍', 3000), limit: int(t.limit ?? 0, '每单限购', 0, 99), online: t.online === true,
        skus: t.skus.map((s) => ({ specName: text(s?.specName, '规格名', 60, { required: true }), price: int(s?.price, '价格', 0, 1e8) })) };
    });
    write('tpl', { list: out });
    return out;
  }
  /* ---------- 公告模板 ---------- */
  const getPostTpl = () => read('ptpl', { list: [] }).list;
  function savePostTpl(id, b) {
    const l = getPostTpl(), i = l.findIndex((x) => x.id === id);
    if (id && i < 0) throw bad('这个模板已经被删掉了');
    if (!id && l.length >= 40) throw bad('最多 40 个模板，先删掉不用的');
    const t = { id: id || randomBytes(4).toString('hex'), name: text(b.name, '模板名', 20, { required: true }), title: text(b.title, '标题', 80), tag: text(b.tag, '分类', 6), body: parseDoc(b.body), at: Date.now() };
    if (i < 0) l.push(t); else l[i] = t;
    write('ptpl', { list: l });
    return t;
  }
  function dropPostTpl(id) { const l = getPostTpl(), t = l.find((x) => x.id === id); if (!t) throw bad('这个模板已经被删掉了'); write('ptpl', { list: l.filter((x) => x !== t) }); return t; }
  /* ---------- 自动备份：隔几天一次，留最新几份 ---------- */
  const getBackup = () => read('backup', DEFAULT_BACKUP);
  function saveBackup(b) {
    const old = getBackup(), at = b.at ?? old.at; if (typeof at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw bad('几点备份填得不对');
    const s = { every: int(b.every, '间隔天数', 0, 90), keep: int(b.keep, '保留份数', 1, 30), at, dow: int(b.dow ?? old.dow, '星期几', 0, 6), dom: int(b.dom ?? old.dom, '几号', 1, 28) };
    write('backup', { ...s, from: ['every', 'at', 'dow', 'dom'].some((k) => s[k] !== old[k]) || !old.from ? Date.now() : old.from }); return getBackup(); // 只改留几份的，不打乱原来的时间
  }
  /* ---------- 自动翻译的接口。密钥只写不读 ---------- */
  const getAuto = () => secret('auto', 'key', DEFAULT_AUTO);
  function saveAuto(b) {
    const old = getAuto(), kind = ['', 'deepl', 'openai'].includes(b.kind) ? b.kind : '', url = kind === 'openai' ? link(b.url, '接口地址').replace(/\/+$/, '') : '';
    const a = { kind, url, model: kind === 'openai' ? text(b.model, '模型名', 80, { required: true }) : '', key: b.key ? text(b.key, '密钥', 300) : old.kind === kind && old.url === url ? old.key : '', auto: b.auto !== false };
    if (kind === 'openai' && !url) throw bad('填接口地址');
    if (kind && !a.key) throw bad('填密钥');
    write('auto', hide('auto', 'key', a));
    return a;
  }
  /* ---------- 异地备份：Cloudflare R2。密钥只写不读 ---------- */
  const getR2 = () => { const v = read('r2', DEFAULT_R2); return { ...v, secret: vault.open(v.secret, 'r2.secret'), code: vault.open(v.code, 'r2.code') }; };
  const setR2 = (v) => { write('r2', hide('r2', 'code', hide('r2', 'secret', v))); return getR2(); };
  function parseR2(b) {
    const old = getR2(), r = { ...old, endpoint: link(b.endpoint, 'R2 地址', '', true).replace(/\/+$/, ''), bucket: text(b.bucket, '存储桶', 63, { required: true }), id: text(b.id, '访问密钥 ID', 128, { required: true }), secret: b.secret ? text(b.secret, '密钥', 200) : old.secret, keep: int(b.keep ?? old.keep, '保留天数', 3, 3650) };
    if (!r.endpoint) throw bad('填 R2 的地址'); const u = new URL(r.endpoint); if (u.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) throw bad('R2 地址要用 https'); if (u.pathname !== '/') throw bad('R2 地址后面不要带存储桶的名字');
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(r.bucket)) throw bad('存储桶的名字不正确'); if (!r.secret) throw bad('填密钥'); return r;
  }
  return {
    sealOld, lostKeys, getR2, setR2, parseR2,
    getPoster, savePoster, getPostTpl, savePostTpl, dropPostTpl, getBackup, saveBackup,
    getMaint, setMaint, getImg, saveImg, getTpl, saveTpl, getAuto, saveAuto,
    rev, getSite, getRules, getFollow, getMail, getTr, saveTr, mergeTr, autoTr, getPublic, saveSite, saveRules, saveFollow, saveMail, openQq,
getPause,
    setAccepting({ on, text: said, until = 0 }) {
      if (typeof on !== 'boolean') throw bad('接单开关不正确'); const t = int(until, '恢复时间', 0, Number.MAX_SAFE_INTEGER); if (!on && t && (t < Date.now() + 30000 || t > Date.now() + 90 * 864e5)) throw bad('恢复时间要在以后，最多 90 天');
      const said1 = text(said ?? getPause().text, '告诉顾客的话', 60); db.tx(() => { write('pause', { text: said1, until: on ? 0 : t }); write('site', { ...getSite(), acceptingOrders: on }); });
    },
    /** 到点了就自己恢复。返回 true 表示刚恢复 */
    resumeDue() { const p = getPause(); if (!p.until || p.until > Date.now() || getSite().acceptingOrders) return false; this.setAccepting({ on: true }); return true; },
  };
}
