/* 内容翻译。原文当键：同一个词只翻一次，商品、订单、票据里都能用。
   繁体由 OpenCC 自动转换（台湾用词），英文、日文用后台填的；没填的显示原文 */

/** 站点、商品、展会里所有顾客看得到的文字，去重，按出现顺序 */
export function collect(settings, products, events) {
  const out = new Set(), add = (...l) => { for (const s of l) if (typeof s === 'string' && s.trim() && /\p{Script=Han}/u.test(s)) out.add(s.trim()); };
  const s = settings.getSite();
  add(s.name, s.tagline, s.intro, s.notice, s.copyright, settings.getFollow().qq.question);
  for (const b of s.blocks) { add(b.title, b.body); for (const n of b.items || []) add(n.tag, n.text, n.body); for (const g of b.images || []) add(g.title); }
  for (const p of s.pages) add(p.title, p.body);
  for (const l of s.links) add(l.name);
  for (const e of events) add(e.name, e.city, e.place, e.booth, e.hours, e.note);
  for (const p of products) { add(p.name, p.category, p.description, p.links.otherName); for (const k of p.skus) add(k.specName); }
  return [...out];
}

let convert = null;
/** 字典有一兆多，第一次有人用繁体时才载入 */
const toTw = async () => { if (!convert) { const m = await import('../vendor/opencc-cn2t.js'); convert = (m.Converter || m.default.Converter)({ from: 'cn', to: 'twp' }); } return convert; };

export function createTranslator(settings, strings) {
  const cache = new Map();
  async function table(lang) {
    const all = settings.getTr(), own = Object.hasOwn(all, lang) && all[lang];
    if (!own) return {};
    if (lang !== 'zh-TW') return own;
    const tw = await toTw();
    return { ...Object.fromEntries(strings().map((x) => [x, tw(x)])), ...own };
  }
  return {
    reset: () => cache.clear(),
    async json(lang) { if (!cache.has(lang)) cache.set(lang, JSON.stringify(await table(lang))); return cache.get(lang); },
    /** 发邮件用，同步查；繁体没载入过字典时先用原文 */
    lookup: (lang) => { const own = settings.getTr()[lang] || {}; return (x) => own[x] || (lang === 'zh-TW' && typeof convert === 'function' ? convert(x) : x); },
  };
}

/** 自带的译文：默认文案和示例商品。后台「翻译」里可以改 */
export const DEFAULT_TR = {
  'zh-TW': { 午睡委员会: '午睡委員會' },
  en: {
    午睡委员会: 'Nap Committee', '小鸟游星野 同人社团': 'Takanashi Hoshino fan circle', '小鸟游星野 同人制品': 'Takanashi Hoshino fan goods',
    '画喜欢的星野，做能带回家的东西。\n色纸、插画本、立牌、徽章、镭射票。': 'We draw the Hoshino we love and make things you can take home.\nShikishi, art books, acrylic stands, badges and laser tickets.',
    '站内制品图版权完全归本社团所有，请勿转载或用于商业用途。': 'All artwork on this site belongs to our circle. Please do not repost it or use it commercially.',
    隐私说明: 'Privacy', 公告: 'News', 商店: 'Shop', 图集: 'Gallery', 关于: 'About', 关注: 'Follow', 发售: 'Release', 展会: 'Event', 更新: 'Update', 现场取货: 'Pick up at the booth',
    '下单只收集你填的称呼和邮箱，用来找回订单、核对取货，不会给别人。\n\n为防止刷单，订单里会存一个网络来源标记，从它还原不出 IP 地址。\n\n订单默认保存三年后自动删除。想提前删除，用「反馈问题」告诉我们。': 'When you order we only keep the name and email you enter. We use them to find your order and hand it over, and never share them.\n\nTo stop fake orders we store a network marker with each order. It cannot be turned back into an IP address.\n\nOrders are deleted automatically after three years. To have yours removed sooner, tell us through “Report a problem”.',
    色纸: 'Shikishi', 插画本: 'Art book', 镭射票: 'Laser ticket', 亚克力立牌: 'Acrylic stand', 马口铁徽章: 'Tin badge', 无料明信片: 'Free postcard', 纸制品: 'Paper goods', 周边: 'Goods', 无料: 'Free', 占位商品: 'Sample item',
    单张: 'Single', 签绘: 'Signed drawing', 单本: 'One copy', 特典版: 'Special edition', '一套 5 张': 'Set of 5', 'A 款': 'Type A', 'B 款': 'Type B', 一套: 'Set', 随机: 'Random', 默认: 'Standard',
  },
  ja: {
    午睡委员会: '午睡委員会', '小鸟游星野 同人社团': '小鳥遊ホシノ 同人サークル', '小鸟游星野 同人制品': '小鳥遊ホシノ 同人グッズ',
    '画喜欢的星野，做能带回家的东西。\n色纸、插画本、立牌、徽章、镭射票。': '好きなホシノを描いて、持ち帰れる形にしています。\n色紙、イラスト本、アクリルスタンド、缶バッジ、レーザーチケット。',
    '站内制品图版权完全归本社团所有，请勿转载或用于商业用途。': '掲載イラストの著作権はすべて当サークルに帰属します。無断転載・商用利用はご遠慮ください。',
    隐私说明: 'プライバシー', 公告: 'お知らせ', 商店: 'ショップ', 图集: 'ギャラリー', 关于: 'サークルについて', 关注: 'フォロー', 发售: '発売', 展会: 'イベント', 更新: '更新', 现场取货: '会場受取',
    '下单只收集你填的称呼和邮箱，用来找回订单、核对取货，不会给别人。\n\n为防止刷单，订单里会存一个网络来源标记，从它还原不出 IP 地址。\n\n订单默认保存三年后自动删除。想提前删除，用「反馈问题」告诉我们。': 'ご注文時に入力されたお名前とメールアドレスは、注文の確認と受け渡しにのみ使用し、第三者には提供しません。\n\nいたずら注文を防ぐため、接続元の目印を注文と一緒に保存します。そこから IP アドレスを復元することはできません。\n\n注文データは 3 年後に自動で削除されます。早めの削除をご希望の場合は「不具合を報告」からお知らせください。',
    色纸: '色紙', 插画本: 'イラスト本', 镭射票: 'レーザーチケット', 亚克力立牌: 'アクリルスタンド', 马口铁徽章: '缶バッジ', 无料明信片: '無料ポストカード', 纸制品: '紙もの', 周边: 'グッズ', 无料: '無料', 占位商品: 'サンプル商品',
    单张: '1枚', 签绘: '直筆イラスト', 单本: '1冊', 特典版: '特典付き', '一套 5 张': '5枚セット', 'A 款': 'Aタイプ', 'B 款': 'Bタイプ', 一套: 'セット', 随机: 'ランダム', 默认: '通常',
  },
};
