/* 邮件正文都是纯文本：最不容易进垃圾箱，各家客户端显示一致。给顾客的按下单时的语言发 */
const L = {
  'zh-CN': { code: '取件码', no: '订单号', total: '合计', how: '到摊位报取件码，付款取货。', view: '查看订单', changed: '（已修改）', cancelled: '订单已取消', note: '摊主留言', verify: '验证码', find: '找回订单的验证码', ttl: '30 分钟内有效。', ignore: '不是你操作的话，不用理会。', to: '至' },
  'zh-TW': { code: '取件碼', no: '訂單編號', total: '合計', how: '到攤位報取件碼，付款取貨。', view: '查看訂單', changed: '（已修改）', cancelled: '訂單已取消', note: '攤主留言', verify: '驗證碼', find: '找回訂單的驗證碼', ttl: '30 分鐘內有效。', ignore: '如果不是你本人操作，請忽略這封信。', to: '至' },
  en: { code: 'Pickup code', no: 'Order number', total: 'Total', how: 'Say your pickup code at the booth, then pay and collect.', view: 'View order', changed: ' (updated)', cancelled: 'Order cancelled', note: 'Note from the booth', verify: 'Verification code', find: 'Your code to find your orders', ttl: 'Valid for 30 minutes.', ignore: 'If this was not you, please ignore this email.', to: 'to' },
  ja: { code: '受取番号', no: '注文番号', total: '合計', how: '会場のスペースで受取番号をお伝えのうえ、お支払いください。', view: '注文を見る', changed: '（変更あり）', cancelled: 'ご注文がキャンセルされました', note: 'サークルからの連絡', verify: '認証コード', find: '注文を探すための認証コード', ttl: '30分間有効です。', ignore: 'お心当たりがない場合は、このメールを破棄してください。', to: '〜' },
};
const of = (lang) => L[lang] || L['zh-CN'];
const yuan = (c, lang) => (lang === 'en' || lang === 'ja' ? 'CN¥' : '¥') + (c / 100).toFixed(2).replace(/\.00$/, '');

export function orderMail(o, url, changed = false, lang = 'zh-CN', tx = (s) => s) {
  const t = of(lang), e = o.event, off = o.status === 'cancelled';
  const place = e ? [[e.city, e.place, e.booth].filter(Boolean).map(tx).join(' '), [e.startsOn && (e.endsOn > e.startsOn ? `${e.startsOn} ${t.to} ${e.endsOn}` : e.startsOn), e.hours && tx(e.hours)].filter(Boolean).join(' ')].filter(Boolean) : [];
  return {
    subject: `${off ? t.cancelled : `${t.code} ${o.pickupCode}`}　${e ? tx(e.name) : ''}${changed && !off ? t.changed : ''}`.trim(),
    text: [off ? t.cancelled : `${t.code}：${o.pickupCode}`, `${t.no}：${o.orderNo}`, ...(o.note ? ['', `${t.note}：${o.note}`] : []), '', ...(e ? [tx(e.name), ...place, ''] : []), ...o.items.map((i) => `${tx(i.name)} ${tx(i.spec)} ×${i.qty}　${yuan(i.price * i.qty, lang)}`), `${t.total} ${yuan(o.totalAmount, lang)}`, '',
      ...(off ? [] : [t.how]), `${t.view}：${url}/shop#/find/${o.orderNo}`].join('\n'),
  };
}
export const findMail = (code, lang) => { const t = of(lang); return { subject: `${t.verify} ${code}`, text: `${t.find}：${code}\n${t.ttl}\n\n${t.ignore}` }; };
export const emailMail = (code) => ({ subject: `验证码 ${code}`, text: `绑定后台账号邮箱的验证码：${code}\n30 分钟内有效。` });
export const resetMail = (u, link) => ({ subject: '重设后台密码', text: `账号：${u.username}\n点下面的链接设新密码，30 分钟内有效，只能用一次：\n${link}\n\n不是你操作的话，不用理会，密码不会变。` });
