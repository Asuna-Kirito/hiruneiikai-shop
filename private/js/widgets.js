/* 编辑主页时能拖进去的组件和现成模板。字段的校验在 src/domain/settings.js 的 EXTRA，样子在 public/js/home/extras.js */
export const COLORS = [['white', '白'], ['ink', '深蓝'], ['pink', '粉'], ['blue', '蓝'], ['gold', '金']];
export const ICONS = [['heart', '爱心'], ['spark', '星光'], ['gift', '礼物'], ['bell', '铃铛'], ['bag', '购物袋'], ['pin', '地点'], ['clock', '时钟'], ['image', '图片'], ['news', '报纸'], ['right', '箭头']];
/** 一周后的上午十点，倒计时的默认值 */
const soon = () => new Date(Date.now() + 8 * 36e5 + 7 * 864e5).toISOString().slice(0, 10) + 'T10:00';
const T = (look, text, color = 'white') => () => ({ type: 'text', look, color, text });
/** [名字, 图标, 默认内容] */
export const WIDGETS = {
  big: ['大标题', 'edit', T('big', '写点什么')], text: ['正文', 'news', T('text', '写点什么')], rib: ['斜白条', 'slip', T('rib', '写点什么')], badge: ['小标签', 'bell', T('badge', 'NEW', 'pink')], card: ['文字卡片', 'copy', T('card', '标题写在第一行\n下面写详细内容', 'ink')],
  image: ['图片', 'image', () => ({ type: 'image', look: 'plain', text: '' })], photo: ['相片', 'image', () => ({ type: 'image', look: 'photo', text: '' })], round: ['圆形图', 'user', () => ({ type: 'image', look: 'round', text: '' })],
  button: ['按钮', 'link', () => ({ type: 'button', look: 'main', text: '去看看', url: '/shop' })], count: ['倒计时', 'clock', () => ({ type: 'count', text: '距离开场', to: soon(), done: '已经开始了' })], goods: ['商品卡', 'bag', () => ({ type: 'goods' })], event: ['下一场', 'pin', () => ({ type: 'event' })],
  qr: ['二维码', 'qr', () => ({ type: 'qr', text: '扫码进店', url: '/shop' })], icon: ['图标', 'heart', () => ({ type: 'icon', icon: 'heart', color: 'pink' })], line: ['分隔线', 'minus', () => ({ type: 'line', color: 'white' })],
  rect: ['色块', 'box', () => ({ type: 'shape', look: 'rect', color: 'pink' })], circle: ['圆', 'spark0', () => ({ type: 'shape', look: 'round', color: 'blue' })],
};
/** 现成模板：几个组件一起放好。[组件, 横向、纵向离中心多远（占屏幕的百分之几）, 改哪些内容, 位置上的调整] */
export const KITS = {
  book: ['新刊首发', [['badge', 0, -17, { text: '新刊首发' }], ['big', 0, -6, { text: '书名写在这里' }], ['text', 0, 5, { text: 'B5 / 32P / 全彩\n参考价 45 元' }], ['button', 0, 17, { text: '去看看' }]]],
  show: ['展会预告', [['rib', 0, -20, { text: '某某同人展 A01' }], ['count', 0, -4], ['text', 0, 10, { text: '12 月 31 日 10:00\n某某会展中心 3 号馆' }], ['button', 0, 21, { text: '提前预订' }]]],
  online: ['通贩开启', [['big', 0, -12, { text: '通贩开启' }], ['text', 0, 0, { text: '现货发售，付款后 7 天内发货' }], ['button', 0, 12, { text: '去下单', url: '/shop' }]]],
  notice: ['重要通知', [['card', 0, 0, { text: '重要通知\n把要说的事写在这里。\n有问题请用页脚的「反馈问题」联系我们。' }], ['badge', 0, -16, { text: '必读' }, { r: -4 }]]],
  hello: ['社团招募', [['big', 0, -14, { text: '招募画师' }], ['card', 0, 4, { text: '我们在找\n画星野的画师、排版、周边设计' }], ['button', 0, 20, { text: '联系我们', url: '/#follow' }]]],
  scan: ['扫码进店', [['qr', 0, -2], ['rib', 0, 22, { text: '手机扫一扫' }]]],
};
export const SHAPES = [['rect', '方形'], ['round', '圆形'], ['slant', '斜条'], ['tri', '三角'], ['star', '星形']];
