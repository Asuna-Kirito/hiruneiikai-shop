import { randomInt } from 'node:crypto';
import { bad } from '../lib/http.js';
import { image, int, link, list, text } from '../lib/validate.js';

export const DEFAULT_SITE = {
  circleName: 'HIRUNEIIKAI',
  tagline: '小鸟游星野 同人社团',
  intro: '画喜欢的星野，做能带回家的东西。\n色纸、插画本、立牌、徽章、镭射票。',
  slides: [],
  notice: '',
  acceptingOrders: true,
  icp: '',
  police: '',
  copyright: '本站为同人社团主页，与官方无关。\nBlue Archive © NEXON Games Co., Ltd. & Yostar, Inc.\n站内制品图版权归本社团所有，请勿转载或用于商业用途。',
  links: [],
  pages: [
    { id: 'guide', title: '购物说明', body: '现场取货\n选好展会，把想要的加进购物车，填邮箱提交，会得到四位取件码。到摊位报取件码，付款取货。\n\n网购\n点开商品，选淘宝、拼多多等店铺，在店铺里付款发货。\n\n找不到订单\n在「订单」里输入订单号或下单时填的邮箱。' },
    { id: 'join', title: '加入社团', body: '想一起画、一起摆摊，先进 QQ 群找我们。' },
    { id: 'privacy', title: '隐私说明', body: '下单只收集你填的称呼和邮箱，用来找回订单、核对取货，不会给别人。\n\n为防止刷单，订单里会存一个网络来源标记，从它还原不出 IP 地址。\n\n订单默认保存三年后自动删除。想提前删除，用「反馈」告诉我们。' },
  ],
  blocks: [
    { id: 'goods', type: 'goods', on: true, title: '商店' },
    { id: 'follow', type: 'follow', on: true, title: '关注' },
    { id: 'events', type: 'events', on: true, title: '日程' },
    { id: 'news', type: 'news', on: true, title: '动态', items: [] },
    { id: 'gallery', type: 'gallery', on: true, title: '图集', images: [] },
    { id: 'about', type: 'text', on: true, title: '关于', body: '', image: '' },
  ],
};

/** 主页板块。加新类型：这里加校验，public/js/home/blocks.js 加渲染，private/js/home.js 加表单 */
const BLOCKS = {
  goods: () => ({}),
  follow: () => ({}),
  events: () => ({}), // 内容直接来自「展会」，不用再填一遍
  gallery: (b) => ({
    images: list(b.images, '图集', 300).map((g) => ({ image: image(g.image, '图集'), title: text(g.title, '图片标题', 40) })).filter((g) => g.image),
  }),
  text: (b) => ({ body: text(b.body, '正文', 3000), image: image(b.image, '配图') }),
  banner: (b) => ({ image: image(b.image, '横幅') }),
  news: (b) => ({
    items: list(b.items, '动态', 50).map((n) => ({ date: text(n.date, '日期', 20), tag: text(n.tag, '标签', 6), text: text(n.text, '动态内容', 80, { required: true }), url: link(n.url, '链接') })),
  }),
};

/** 下单规则。只有管理端能看到，不下发给访客 */
export const DEFAULT_RULES = { boothOn: false, boothKey: '', expireHours: 168, maxPending: 5, maxPerIp: 500, maxQty: 20, keepDays: 1095, lowStock: 5 };
const DEFAULT_FOLLOW = { taobao: { url: '', qr: '' }, pdd: { url: '', qr: '' }, qq: { no: '', url: '', qr: '', question: '', answers: [] } };
export const DEFAULT_MAIL = { on: false, host: '', port: 465, user: '', pass: '', from: '', siteUrl: '' };
const newKey = () => Array.from({ length: 8 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');
/** 答案不计较大小写、全半角、空格 */
const plain = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');

export function createSettings(db) {
  const cache = new Map();
  const read = (k, d) => { if (!cache.has(k)) { const r = db.get('SELECT data FROM config WHERE k=?', k); cache.set(k, r ? { ...d, ...JSON.parse(r.data) } : null); } return structuredClone(cache.get(k) ?? d); };
  const write = (k, v) => { db.run('INSERT INTO config(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data', k, JSON.stringify(v)); cache.delete(k); };
  if (!db.get("SELECT 1 FROM config WHERE k='rules'")) write('rules', { ...DEFAULT_RULES, boothKey: newKey() });

  const getSite = () => read('site', DEFAULT_SITE);
  const getRules = () => read('rules', DEFAULT_RULES);
  const getFollow = () => read('follow', DEFAULT_FOLLOW);
  const getMail = () => read('mail', DEFAULT_MAIL);

  /** 发给所有访客的内容：群号、答案不在里面 */
  function getPublic() {
    const site = getSite(), f = getFollow(), { boothOn, expireHours, maxPending, maxQty } = getRules();
    return {
      site: { ...site, blocks: site.blocks.filter((b) => b.on) },
      rules: { booth: boothOn, expireHours, maxPending, maxQty },
      follow: { taobao: f.taobao, pdd: f.pdd, qq: { on: !!(f.qq.no || f.qq.url || f.qq.qr), question: f.qq.question } },
      mail: getMail().on,
    };
  }
  function saveSite(b) {
    const { acceptingOrders } = getSite(); // 接单开关有自己的接口；发布主页不会把刚暂停的接单又打开
    const ids = new Set();
    const uniq = (id, label) => { if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || ids.has(id)) throw bad(`${label} ID 不正确`); ids.add(id); return id; };
    const s = {
      circleName: text(b.circleName, '社团名', 24, { required: true }), tagline: text(b.tagline, '副标题', 40), intro: text(b.intro, '社团介绍', 300),
      slides: list(b.slides ?? [], '设定图', 8).map((x) => ({ image: image(x.image, '设定图') })).filter((x) => x.image),
      notice: text(b.notice, '公告', 60), acceptingOrders, icp: text(b.icp, 'ICP 备案号', 50), police: text(b.police, '公安备案号', 50), copyright: text(b.copyright, '版权声明', 600),
      links: list(b.links ?? [], '友情链接', 12).map((x) => ({ name: text(x.name, '链接名称', 12, { required: true }), url: link(x.url, '链接') })).filter((x) => x.url),
      pages: list(b.pages ?? [], '说明页', 12).map((x) => ({ id: uniq(x.id, '说明页'), title: text(x.title, '说明页标题', 20, { required: true }), body: text(x.body, '说明页内容', 5000) })),
      blocks: list(b.blocks, '板块', 30).map((x) => {
        if (!Object.hasOwn(BLOCKS, x.type)) throw bad('板块类型不正确');
        return { id: uniq(x.id, '板块'), type: x.type, on: x.on === true, title: text(x.title, '板块标题', 30), ...BLOCKS[x.type](x) };
      }),
    };
    write('site', s);
    return s;
  }
  function saveRules(b) {
    if (typeof b.boothOn !== 'boolean') throw bad('开关不正确');
    const r = {
      boothOn: b.boothOn, boothKey: b.renewKey === true ? newKey() : getRules().boothKey,
      expireHours: int(b.expireHours, '保留小时数', 0, 8760), maxPending: int(b.maxPending, '每人待取上限', 1, 50), maxPerIp: int(b.maxPerIp, '同一网络待取上限', 10, 8000),
      maxQty: int(b.maxQty, '每种最多件数', 1, 99), keepDays: int(b.keepDays, '订单保存天数', 30, 3650), lowStock: int(b.lowStock, '低库存提醒', 0, 999),
    };
    write('rules', r);
    return r;
  }
  function saveFollow(b) {
    const q = b.qq || {}, no = text(q.no, 'QQ 群号', 12), answers = list((q.answers || []).map((a) => ({ a })), '答案', 10).map(({ a }) => text(a, '答案', 40)).filter(Boolean);
    if (no && !/^\d{5,12}$/.test(no)) throw bad('QQ 群号应为 5 到 12 位数字');
    const question = text(q.question, '问题', 60);
    if (question && !answers.length) throw bad('填了问题就要填至少一个答案');
    const f = {
      taobao: { url: link(b.taobao?.url, '淘宝店铺链接', 'taobao'), qr: image(b.taobao?.qr, '淘宝二维码') },
      pdd: { url: link(b.pdd?.url, '拼多多店铺链接', 'pdd'), qr: image(b.pdd?.qr, '拼多多二维码') },
      qq: { no, url: link(q.url, '加群链接', 'qq'), qr: image(q.qr, 'QQ 群二维码'), question, answers },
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
    };
    if (m.host && !/^[\w.-]+$/.test(m.host)) throw bad('服务器地址不正确');
    if (m.from && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m.from)) throw bad('发件地址不正确');
    if (m.on && !(m.host && m.from)) throw bad('开启前要填好服务器地址和发件地址');
    if (m.on && !m.siteUrl) throw bad('开启前要填网站地址，邮件里的链接要用');
    write('mail', m);
    return m;
  }
  return {
    getSite, getRules, getFollow, getMail, getPublic, saveSite, saveRules, saveFollow, saveMail, openQq,
    setAccepting(on) { if (typeof on !== 'boolean') throw bad('接单开关不正确'); write('site', { ...getSite(), acceptingOrders: on }); },
  };
}
