import { PRIVACY } from '../db/migrate.js';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DEFAULT_TR } from './translate.js';
import { bad } from '../lib/http.js';
import { date, image, int, link, list, text } from '../lib/validate.js';

export const DEFAULT_SITE = {
  name: '午睡委员会',
  circleName: 'HIRUNEIIKAI',
  tagline: '小鸟游星野 同人社团',
  intro: '画喜欢的星野，做能带回家的东西。\n色纸、插画本、立牌、徽章、镭射票。',
  slides: [],
  watermark: false,
  notice: '',
  acceptingOrders: true,
  icp: '',
  police: '',
  copyright: '站内制品图版权完全归本社团所有，请勿转载或用于商业用途。',
  links: [],
  pages: [
    { id: 'privacy', title: '隐私说明', body: PRIVACY },
  ],
  blocks: [
    { id: 'news', type: 'news', on: true, title: '公告', items: [] },
    { id: 'goods', type: 'goods', on: true, title: '商店' },
    { id: 'gallery', type: 'gallery', on: true, title: '图集', images: [] },
    { id: 'about', type: 'text', on: true, title: '关于', body: '', image: '' },
    { id: 'follow', type: 'follow', on: true, title: '关注' },
  ],
};

/** 主页板块。加新类型：这里加校验，public/js/home/blocks.js 加渲染，private/js/home.js 加表单 */
const BLOCKS = {
  goods: () => ({}),
  follow: () => ({}),
  gallery: (b) => ({
    images: list(b.images, '图集', 300).map((g) => ({ image: image(g.image, '图集'), title: text(g.title, '图片标题', 40) })).filter((g) => g.image),
  }),
  text: (b) => ({ body: text(b.body, '正文', 3000), image: image(b.image, '配图') }),
  banner: (b) => ({ image: image(b.image, '横幅') }),
  news: (b) => ({
    items: list(b.items, '公告', 300).map((n) => ({
      id: /^[a-z0-9]{8}$/.test(n.id) ? n.id : randomBytes(4).toString('hex'),
      date: date(n.date, '公告日期'), tag: text(n.tag, '标签', 6), text: text(n.text, '公告标题', 80, { required: true }), body: text(n.body, '公告内容', 3000), image: image(n.image, '公告图'), url: link(n.url, '链接'), pin: n.pin === true,
    })),
  }),
};

/** 下单规则。只有管理端能看到，不下发给访客 */
export const DEFAULT_RULES = { boothOn: false, boothKey: '', expireHours: 168, maxPending: 5, maxPerIp: 500, maxQty: 20, keepDays: 1095, mailDays: 30, lowStock: 5 };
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

  /** 单份配置的版本：两个人同时改时，后保存的能发现 */
  const rev = (k) => createHash('sha1').update(JSON.stringify({ ...read(k, null), acceptingOrders: 0 })).digest('hex').slice(0, 12);
  const getSite = () => read('site', DEFAULT_SITE);
  const getRules = () => read('rules', DEFAULT_RULES);
  const getFollow = () => read('follow', DEFAULT_FOLLOW);
  const getMail = () => read('mail', DEFAULT_MAIL);
  /** 内容翻译：{ en: { 原文: 译文 }, ja: …, 'zh-TW': … }。繁体平时自动转换，这里只放手动改过的 */
  const getTr = () => { const t = read('tr', {}); return Object.fromEntries(['zh-TW', 'en', 'ja'].map((l) => [l, { ...DEFAULT_TR[l], ...t[l] }])); };
  function saveTr(b) {
    const out = {};
    for (const l of ['zh-TW', 'en', 'ja']) {
      const e = Object.entries(b[l] ?? {});
      if (e.length > 5000) throw bad('翻译太多了');
      out[l] = Object.fromEntries(e.map(([k, v]) => [text(k, '原文', 5000), text(v, '译文', 5000)]).filter(([k, v]) => k && (v || DEFAULT_TR[l][k])));
    }
    write('tr', out);
    return getTr();
  }

  /** 发给所有访客的内容：群号、答案不在里面 */
  function getPublic() {
    const site = getSite(), f = getFollow(), { boothOn, expireHours, maxPending, maxQty, mailDays } = getRules();
    return {
      site: { ...site, blocks: site.blocks.filter((b) => b.on) },
      rules: { booth: boothOn, expireHours, maxPending, maxQty, mailDays },
      follow: { taobao: f.taobao, pdd: f.pdd, qq: { on: !!(f.qq.no || f.qq.url || f.qq.qr), question: f.qq.question } },
      mail: getMail().on,
    };
  }
  function saveSite(b) {
    const { acceptingOrders } = getSite(); // 接单开关有自己的接口；发布主页不会把刚暂停的接单又打开
    const ids = new Set();
    const uniq = (id, label) => { if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id) || ids.has(id)) throw bad(`${label} ID 不正确`); ids.add(id); return id; };
    const s = {
      name: text(b.name, '中文名', 16, { required: true }), circleName: text(b.circleName, '英文名', 24), watermark: b.watermark === true, tagline: text(b.tagline, '副标题', 40), intro: text(b.intro, '社团介绍', 300),
      slides: list(b.slides ?? [], '设定图', 8).map((x) => ({ image: image(x.image, '首屏大图'), x: Number.isInteger(x.x) && x.x >= 0 && x.x <= 100 ? x.x : 55 })).filter((x) => x.image),
      notice: text(b.notice, '公告', 60), acceptingOrders, icp: text(b.icp, 'ICP 备案号', 50), police: text(b.police, '公安备案号', 50), copyright: text(b.copyright, '版权声明', 600),
      links: list(b.links ?? [], '友情链接', 12).map((x) => ({ name: text(x.name, '链接名称', 12, { required: true }), url: link(x.url, '链接') })).filter((x) => x.url),
      pages: list(b.pages ?? [], '说明页', 12).map((x) => ({ id: uniq(x.id, '说明页'), title: text(x.title, '说明页标题', 20, { required: true }), body: text(x.body, '说明页内容', 5000) })),
      blocks: list(b.blocks, '板块', 30).map((x) => {
        if (!Object.hasOwn(BLOCKS, x.type)) throw bad('板块类型不正确');
        return { id: uniq(x.id, '板块'), type: x.type, on: x.on === true, title: text(x.title, '板块标题', 30), bg: image(x.bg, '背景图'), bgx: Number.isInteger(x.bgx) && x.bgx >= 0 && x.bgx <= 100 ? x.bgx : 50, ...BLOCKS[x.type](x) };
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
      maxQty: int(b.maxQty, '每种最多件数', 1, 99), keepDays: int(b.keepDays, '订单保存天数', 30, 3650), lowStock: int(b.lowStock, '低库存提醒', 0, 999), mailDays: int(b.mailDays ?? 30, '邮箱保留天数', 0, 3650),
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
    rev, getSite, getRules, getFollow, getMail, getTr, saveTr, getPublic, saveSite, saveRules, saveFollow, saveMail, openQq,
    setAccepting(on) { if (typeof on !== 'boolean') throw bad('接单开关不正确'); write('site', { ...getSite(), acceptingOrders: on }); },
  };
}
