import { randomInt } from 'node:crypto';
import { bad } from './http.js';
import { isImage, text } from './catalog.js';

export const DEFAULT_PROMO_TEXT = '关注店铺，随机送无料。\n加群答对问题，通过后也送。';

export const DEFAULT_SITE = {
  circleName: 'HIRUNEIIKAI',
  tagline: '小鸟游星野 同人制品',
  slides: [],
  heroImage: '',
  notice: '',
  acceptingOrders: true,
  icp: '',
  police: '',
  blocks: [
    { id: 'news', type: 'news', on: true, title: '动态', items: [] },
    { id: 'goods', type: 'goods', on: true, title: '制品' },
    { id: 'gallery', type: 'gallery', on: true, title: '图集', images: [] },
    { id: 'events', type: 'events', on: true, title: '日程', items: [] },
    { id: 'about', type: 'text', on: true, title: '关于', body: '', image: '' },
  ],
};

const image = (v, label) => {
  if (v === '' || v === undefined || v === null) return '';
  if (!isImage(v)) throw bad(`${label}需通过后台上传`);
  return v;
};
const list = (v, label, max) => {
  if (!Array.isArray(v) || v.length > max || v.some((x) => !x || typeof x !== 'object')) throw bad(`${label}最多 ${max} 条`);
  return v;
};
/** 主页板块。加新类型：这里加校验，public/home.js 加渲染，private/admin.js 加表单 */
const BLOCKS = {
  goods: () => ({}),
  gallery: (b) => ({
    images: list(b.images, '图集', 300).map((g) => ({ image: image(g.image, '图集'), title: text(g.title, '图片标题', 40) })).filter((g) => g.image),
  }),
  text: (b) => ({ body: text(b.body, '正文', 3000), image: image(b.image, '配图') }),
  banner: (b) => ({ image: image(b.image, '横幅') }),
  news: (b) => ({
    items: list(b.items, '动态', 50).map((n) => {
      const url = text(n.url, '链接', 300);
      if (url && !/^https:\/\/[^\s"'<>]+$/.test(url)) throw bad('链接要以 https:// 开头');
      return { date: text(n.date, '日期', 20), tag: text(n.tag, '标签', 6), text: text(n.text, '动态内容', 80, { required: true }), url };
    }),
  }),
  events: (b) => ({
    items: list(b.items, '日程', 30).map((e) => ({
      date: text(e.date, '日期', 30), name: text(e.name, '活动名称', 60, { required: true }), booth: text(e.booth, '摊位号', 40),
    })),
  }),
};

/** 下单规则。只有管理端能看到，不下发给访客 */
export const DEFAULT_RULES = { boothOn: false, boothKey: '', expireHours: 168, maxPending: 5, maxPerIp: 500, maxQty: 20, keepDays: 1095, lowStock: 5 };
const newKey = () => Array.from({ length: 8 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');

export function createSettings(db) {
  db.run('INSERT OR IGNORE INTO rules_config(id,data) VALUES(1,?)', JSON.stringify({ ...DEFAULT_RULES, boothKey: newKey() }));
  const getRules = () => ({ ...DEFAULT_RULES, ...JSON.parse(db.get('SELECT data FROM rules_config WHERE id=1').data) });
  db.run('INSERT OR IGNORE INTO promo_config(id,promo_text) VALUES(1,?)', DEFAULT_PROMO_TEXT);
  db.run('INSERT OR IGNORE INTO site_config(id,data) VALUES(1,?)', JSON.stringify(DEFAULT_SITE));

  const getSite = () => ({ ...DEFAULT_SITE, ...JSON.parse(db.get('SELECT data FROM site_config WHERE id=1').data) });
  const getPromo = () => {
    const p = db.get('SELECT * FROM promo_config WHERE id=1');
    return { enabled: !!p.enabled, taobaoQr: p.taobao_qr, pddQr: p.pdd_qr, qqQr: p.qq_qr, qqGroupNo: p.qq_group_no, promoText: p.promo_text };
  };
  return {
    getSite, getPromo, getRules,
    saveRules(b) {
      const int = (v, name, lo, hi) => { if (!Number.isInteger(v) || v < lo || v > hi) throw bad(`${name}应为 ${lo} 到 ${hi} 的整数`); return v; };
      if (typeof b.boothOn !== 'boolean') throw bad('开关不正确');
      const r = {
        boothOn: b.boothOn, boothKey: b.renewKey === true ? newKey() : getRules().boothKey,
        expireHours: int(b.expireHours, '保留小时数', 0, 8760), maxPending: int(b.maxPending, '每人待取上限', 1, 50),
        maxPerIp: int(b.maxPerIp, '同一网络待取上限', 10, 8000), maxQty: int(b.maxQty, '每种最多件数', 1, 99),
        keepDays: int(b.keepDays, '订单保存天数', 30, 3650), lowStock: int(b.lowStock, '低库存提醒', 0, 999),
      };
      db.run('UPDATE rules_config SET data=? WHERE id=1', JSON.stringify(r));
      return r;
    },
    getPublic() {
      const promo = getPromo();
      const site = getSite();
      const { boothOn, expireHours, maxPending, maxQty } = getRules();
      return { site: { ...site, blocks: site.blocks.filter((b) => b.on) }, rules: { booth: boothOn, expireHours, maxPending, maxQty }, promo: promo.enabled ? promo : { enabled: false } };
    },
    saveSite(b) {
      const { acceptingOrders } = getSite(); // 接单开关有自己的接口；发布主页不会把刚暂停的接单又打开
      const ids = new Set();
      const s = {
        circleName: text(b.circleName, '社团名', 24, { required: true }),
        tagline: text(b.tagline, '副标题', 40),
        slides: list(b.slides ?? [], '轮播图', 8).map((x) => ({ image: image(x.image, '轮播图') })).filter((x) => x.image),
        heroImage: image(b.heroImage, '立绘'),
        notice: text(b.notice, '公告', 60),
        acceptingOrders,
        icp: text(b.icp, 'ICP 备案号', 50),
        police: text(b.police, '公安备案号', 50),
        blocks: list(b.blocks, '板块', 30).map((x) => {
          if (!Object.hasOwn(BLOCKS, x.type)) throw bad('板块类型不正确');
          if (typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || ids.has(x.id)) throw bad('板块 ID 不正确');
          ids.add(x.id);
          return { id: x.id, type: x.type, on: x.on === true, title: text(x.title, '板块标题', 30), ...BLOCKS[x.type](x) };
        }),
      };
      db.run('UPDATE site_config SET data=? WHERE id=1', JSON.stringify(s));
      return s;
    },
    setAccepting(on) {
      if (typeof on !== 'boolean') throw bad('接单开关不正确');
      db.run('UPDATE site_config SET data=? WHERE id=1', JSON.stringify({ ...getSite(), acceptingOrders: on }));
    },
    savePromo(b) {
      if (typeof b.enabled !== 'boolean') throw bad('模块开关不正确');
      const no = text(b.qqGroupNo, 'QQ 群号', 12);
      if (no && !/^\d{5,12}$/.test(no)) throw bad('QQ 群号应为 5 到 12 位数字');
      db.run('UPDATE promo_config SET enabled=?,taobao_qr=?,pdd_qr=?,qq_qr=?,qq_group_no=?,promo_text=? WHERE id=1',
        b.enabled ? 1 : 0, image(b.taobaoQr, '淘宝二维码'), image(b.pddQr, '拼多多二维码'), image(b.qqQr, 'QQ 群二维码'), no, text(b.promoText, '优惠文案', 300));
      return getPromo();
    },
  };
}
