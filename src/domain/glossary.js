/* 同人展常用词的现成译法，和“A 款、一套 5 张”这类有规律的说法。先用它，剩下的才去问翻译接口 */
const W = {
  色纸: ['Shikishi', '色紙'], 插画本: ['Art book', 'イラスト本'], 画集: ['Art book', '画集'], 立牌: ['Acrylic stand', 'アクリルスタンド'], 亚克力立牌: ['Acrylic stand', 'アクリルスタンド'], 亚克力挂件: ['Acrylic charm', 'アクリルキーホルダー'], 挂件: ['Charm', 'キーホルダー'], 钥匙扣: ['Keychain', 'キーホルダー'],
  徽章: ['Badge', '缶バッジ'], 马口铁徽章: ['Tin badge', '缶バッジ'], 吧唧: ['Tin badge', '缶バッジ'], 镭射票: ['Laser ticket', 'レーザーチケット'], 明信片: ['Postcard', 'ポストカード'], 无料明信片: ['Free postcard', '無料ポストカード'], 贴纸: ['Sticker', 'ステッカー'], 海报: ['Poster', 'ポスター'], 挂画: ['Tapestry', 'タペストリー'],
  鼠标垫: ['Mouse pad', 'マウスパッド'], 抱枕: ['Pillow', '抱き枕'], 抱枕套: ['Pillow case', '抱き枕カバー'], 帆布袋: ['Tote bag', 'トートバッグ'], 毛毯: ['Blanket', 'ブランケット'], 杯垫: ['Coaster', 'コースター'], 透卡: ['Clear card', 'クリアカード'], 小卡: ['Photo card', 'カード'], 书签: ['Bookmark', 'しおり'], 台历: ['Desk calendar', '卓上カレンダー'], 日历: ['Calendar', 'カレンダー'], 玩偶: ['Plush', 'ぬいぐるみ'], 手机壳: ['Phone case', 'スマホケース'], 福袋: ['Lucky bag', '福袋'], 本子: ['Doujinshi', '同人誌'], 同人志: ['Doujinshi', '同人誌'], 小说本: ['Novel', '小説本'], 漫画本: ['Comic', '漫画本'],
  纸制品: ['Paper goods', '紙もの'], 周边: ['Goods', 'グッズ'], 布艺: ['Fabric goods', '布もの'], 电子: ['Digital', 'デジタル'], 亚克力: ['Acrylic', 'アクリル'], 套装: ['Sets', 'セット'], 无料: ['Free', '無料'], 场贩限定: ['Event limited', '会場限定'], 特典: ['Bonus', '特典'], 场贩限定特典: ['Event bonus', '会場限定特典'], 再版: ['Reprint', '再版'], 新刊: ['New release', '新刊'], 既刊: ['Back issue', '既刊'], 预售: ['Pre-order', '予約販売'], 限定: ['Limited', '限定'],
  默认: ['Standard', '通常'], 单张: ['Single', '1枚'], 单本: ['One copy', '1冊'], 单个: ['Single', '1個'], 一套: ['Set', 'セット'], 全套: ['Full set', 'フルセット'], 整套: ['Full set', 'フルセット'], 随机: ['Random', 'ランダム'], 盲抽: ['Random pick', 'ランダム'], 普通版: ['Standard edition', '通常版'], 特典版: ['Special edition', '特典付き'], 签绘: ['Signed drawing', '直筆イラスト'], 签名版: ['Signed edition', 'サイン入り'], 单面: ['Single-sided', '片面'], 双面: ['Double-sided', '両面'], 标准: ['Standard', '標準'], 加大: ['Large', '大'], 大号: ['Large', '大'], 中号: ['Medium', '中'], 小号: ['Small', '小'], 白色: ['White', '白'], 黑色: ['Black', '黒'], 粉色: ['Pink', 'ピンク'], 蓝色: ['Blue', '青'],
  公告: ['News', 'お知らせ'], 通知: ['Notice', 'お知らせ'], 展会: ['Event', 'イベント'], 参展: ['Event', 'イベント参加'], 发售: ['Release', '発売'], 更新: ['Update', '更新'], 维护: ['Maintenance', 'メンテナンス'], 活动: ['Campaign', 'キャンペーン'], 补货: ['Restock', '再入荷'], 上海: ['Shanghai', '上海'], 北京: ['Beijing', '北京'], 广州: ['Guangzhou', '広州'], 深圳: ['Shenzhen', '深圳'], 杭州: ['Hangzhou', '杭州'], 成都: ['Chengdu', '成都'], 武汉: ['Wuhan', '武漢'], 南京: ['Nanjing', '南京'], 重庆: ['Chongqing', '重慶'], 西安: ["Xi'an", '西安'], 苏州: ['Suzhou', '蘇州'], 天津: ['Tianjin', '天津'], 长沙: ['Changsha', '長沙'],
  现场取货: ['Pick up at the booth', '会場受取'], 国家会展中心: ['National Exhibition and Convention Center', '国家会展中心'], '星野的生日是几月几号？': ["When is Hoshino's birthday?", 'ホシノの誕生日は何月何日？'],
};
const UNIT = { 张: ['', '枚'], 个: ['', '個'], 本: ['', '冊'], 枚: ['', '枚'], 件: ['', '点'], 款: ['', '種'] };
const RULES = [
  [/^([A-Z])\s*款$/i, (m) => [`Type ${m[1].toUpperCase()}`, `${m[1].toUpperCase()}タイプ`]], [/^款式\s*([A-Z\d]+)$/i, (m) => [`Type ${m[1]}`, `タイプ${m[1]}`]],
  [/^(?:一套|套装|全套)\s*(\d+)\s*([张个本枚件款])$/, (m) => [`Set of ${m[1]}`, `${m[1]}${UNIT[m[2]][1]}セット`]], [/^(\d+)\s*([张个本枚件])(?:装|套装)?$/, (m) => [`${m[1]} pcs`, `${m[1]}${UNIT[m[2]][1]}`]],
  [/^(\d+)\s*号馆$/, (m) => [`Hall ${m[1]}`, `${m[1]}号館`]],
];
/** 同一个词只是多了空格、全角半角、末尾标点不同，算同一条，不用再翻一遍 */
export const norm = (s) => s.normalize('NFKC').replace(/\s+/g, ' ').replace(/(?<=\p{Script=Han}) (?=[A-Za-z\d])|(?<=[A-Za-z\d]) (?=\p{Script=Han})/gu, '').replace(/[。．.!！~～、，,;；]+$/u, '').trim().toLowerCase();
const BY = new Map(Object.entries(W).map(([k, v]) => [norm(k), v]));
/** 查得到就返回 { en, ja } */
export function known(s) {
  const hit = BY.get(norm(s)) || RULES.map(([re, f]) => { const m = re.exec(s.normalize('NFKC').trim()); return m && f(m); }).find(Boolean);
  return hit ? { en: hit[0], ja: hit[1] } : null;
}
