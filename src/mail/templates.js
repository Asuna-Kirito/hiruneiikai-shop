/* 邮件正文都是纯文本：最不容易进垃圾箱，各家客户端显示一致，发信服务也不会改动里面的链接。给顾客的按下单时的语言发。
   who 是 { name 社团名, en 英文名, url 网站地址 }，写在标题和落款里 */
import { eachDay } from '../domain/events.js';
const L = {
  'zh-CN': {
    to: '至', hello: '您好：', order: '订单确认', changed: '订单已更新', cancelled: '订单已取消', code: '取件码', no: '订单编号', event: '取货展会', place: '取货地点', time: '取货时间', goods: '商品明细', off: '优惠', total: '合计', note: '工作人员留言',
    got: '您的订单已登记，取货信息如下。', edited: '您的订单内容已更新，请以本邮件为准。取货信息如下。', gone: '您的以下订单已取消，取件码同时失效。',
    how: '请在展会期间前往摊位，向工作人员出示取件码，核对商品后现场付款取货。\n取件码是取货凭证，请妥善保管，不要转发给他人。', view: '查看订单',
    verify: '验证码', find: '您正在通过邮箱查询在本站的订单，验证码为：', ttl: '验证码在 30 分钟内有效。', ignore: '如非您本人操作，请忽略本邮件。', auto: '本邮件由系统自动发送，请勿直接回复。',
    reply: '关于您所反馈问题的答复', thanks: '感谢您的反馈。现答复如下：', yours: '您于 {at} 提交的内容：', more: '如需补充，请直接回复本邮件。', sep: '：', q: ['【', '】'],
  },
  'zh-TW': {
    to: '至', hello: '您好：', order: '訂單確認', changed: '訂單已更新', cancelled: '訂單已取消', code: '取件碼', no: '訂單編號', event: '取貨展會', place: '取貨地點', time: '取貨時間', goods: '商品明細', off: '優惠', total: '合計', note: '工作人員留言',
    got: '您的訂單已登記，取貨資訊如下。', edited: '您的訂單內容已更新，請以本郵件為準。取貨資訊如下。', gone: '您的以下訂單已取消，取件碼同時失效。',
    how: '請於展會期間前往攤位，向工作人員出示取件碼，核對商品後現場付款取貨。\n取件碼為取貨憑證，請妥善保管，不要轉寄給他人。', view: '查看訂單',
    verify: '驗證碼', find: '您正在透過電子郵件查詢在本站的訂單，驗證碼為：', ttl: '驗證碼於 30 分鐘內有效。', ignore: '如非您本人操作，請忽略本郵件。', auto: '本郵件由系統自動寄送，請勿直接回覆。',
    reply: '關於您所回報問題的答覆', thanks: '感謝您的回報。現答覆如下：', yours: '您於 {at} 提交的內容：', more: '如需補充，請直接回覆本郵件。', sep: '：', q: ['【', '】'],
  },
  en: {
    to: 'to', hello: 'Hello,', order: 'Order confirmation', changed: 'Order updated', cancelled: 'Order cancelled', code: 'Pickup code', no: 'Order number', event: 'Event', place: 'Location', time: 'Pickup time', goods: 'Items', off: 'Discount', total: 'Total', note: 'Note from our staff',
    got: 'Your order has been registered. The pickup details are as follows.', edited: 'Your order has been updated. Please refer to the details in this email.', gone: 'The following order has been cancelled and its pickup code is no longer valid.',
    how: 'Please visit our booth during the event and show your pickup code to our staff. Payment is made on site when you collect your items.\nYour pickup code is proof of your order. Please keep it safe and do not share it.', view: 'View your order',
    verify: 'Verification code', find: 'You asked to look up your orders by email. Your verification code is:', ttl: 'This code is valid for 30 minutes.', ignore: 'If you did not request this, please ignore this email.', auto: 'This is an automated message. Please do not reply.',
    reply: 'Response to your feedback', thanks: 'Thank you for your feedback. Our response is as follows:', yours: 'Your message of {at}:', more: 'If you have anything to add, please reply to this email.', sep: ': ', q: ['[', '] '],
  },
  ja: {
    to: '〜', hello: 'お客様', order: 'ご注文の確認', changed: 'ご注文内容の変更', cancelled: 'ご注文のキャンセル', code: '受取番号', no: '注文番号', event: '受取イベント', place: '受取場所', time: '受取日時', goods: 'ご注文内容', off: '割引', total: '合計', note: 'スタッフからの連絡',
    got: 'ご注文を承りました。お受け取りについては下記をご確認ください。', edited: 'ご注文内容が変更されました。本メールの内容をご確認ください。', gone: '下記のご注文はキャンセルされました。受取番号は無効となります。',
    how: 'イベント開催中に当サークルのスペースへお越しのうえ、スタッフに受取番号をご提示ください。商品をご確認後、その場でお支払いをお願いいたします。\n受取番号は商品の引換証です。大切に保管し、第三者に転送しないようお願いいたします。', view: 'ご注文の確認',
    verify: '認証コード', find: 'メールアドレスによるご注文の照会を受け付けました。認証コードは下記のとおりです。', ttl: '認証コードの有効期限は30分です。', ignore: 'お心当たりがない場合は、本メールを破棄してください。', auto: '本メールは送信専用です。ご返信いただいてもお答えできません。',
    reply: 'お問い合わせへの回答', thanks: 'お問い合わせいただきありがとうございます。下記のとおり回答いたします。', yours: '{at} にいただいた内容：', more: '補足がございましたら、本メールにご返信ください。', sep: '：', q: ['【', '】'],
  },
};
const of = (lang) => L[lang] || L['zh-CN'];
const yuan = (c, lang) => (lang === 'en' || lang === 'ja' ? 'CN¥' : '¥') + (c / 100).toFixed(2).replace(/\.00$/, '');
/** 北京时间 2026-12-29 14:05 */
const when = (t) => new Date(t + 288e5).toISOString().slice(0, 16).replace('T', ' ');
const head = (who, s, t = L['zh-CN']) => t.q[0] + who.name + t.q[1] + s;
/** 开头称呼，结尾落款，中间一段一段隔开。空的段落不留空行 */
const letter = (who, parts, t = L['zh-CN']) => [t.hello, ...parts, ['-'.repeat(24), [who.name, who.en].filter(Boolean).join(' '), who.url].filter(Boolean).join('\n')].filter(Boolean).join('\n\n');

export function orderMail(o, who, changed = false, lang = 'zh-CN', tx = (s) => s) {
  const t = of(lang), e = o.event, off = o.status === 'cancelled', row = (k, v) => v && k + t.sep + v, me = { ...who, name: tx(who.name) };
  const day = e?.startsOn && (e.endsOn > e.startsOn ? `${e.startsOn} ${t.to} ${e.endsOn}` : e.startsOn);
  const each = e?.days?.length ? eachDay(e) : []; // 每天摊位不一样：一天一行
  return {
    subject: head(me, off ? t.cancelled + t.sep + o.orderNo : `${changed ? t.changed : t.order}${lang === 'en' ? ', ' : '，'}${t.code} ${o.pickupCode}`, t),
    text: letter(me, [off ? t.gone : changed ? t.edited : t.got, o.note && row(t.note, o.note),
      [!off && row(t.code, o.pickupCode), row(t.no, o.orderNo), e && row(t.event, tx(e.name)), e && row(t.place, (each.length ? [e.city] : [e.city, e.place, e.booth]).filter(Boolean).map(tx).join(' ')), e && row(t.time, [day, !each.length && e.hours && tx(e.hours)].filter(Boolean).join(' ')), ...each.map((x) => '  ' + [x.date, x.hours, x.place, x.booth].filter(Boolean).map(tx).join('  '))].filter(Boolean).join('\n'),
      [t.goods, ...o.items.map((i, n) => `${n + 1}. ${tx(i.name)} ${tx(i.spec)} × ${i.qty}    ${yuan(i.price * i.qty, lang)}`), ...(o.cut ? [row(t.off, '-' + yuan(o.cut, lang))] : []), row(t.total, yuan(o.totalAmount, lang))].join('\n'),
      !off && t.how, row(t.view, `${who.url}/shop#/find/${o.orderNo}`), t.auto], t),
  };
}
export const findMail = (code, who, lang) => { const t = of(lang); return { subject: head(who, `${t.verify} ${code}`, t), text: letter(who, [t.find + '\n' + code, t.ttl + '\n' + t.ignore, t.auto], t) }; };
export const emailMail = (code, u, who) => ({ subject: head(who, `验证码 ${code}`), text: letter(who, [`您正在将本邮箱设为后台账号 ${u.username} 的找回邮箱，验证码为：\n${code}`, '验证码在 30 分钟内有效。绑定后，可用本邮箱登录后台、重设密码。', '如非您本人操作，请忽略本邮件，账号不会有任何变化。', L['zh-CN'].auto]) });
export const passMail = (code, u, who) => ({ subject: head(who, `验证码 ${code}`), text: letter(who, [`您正在修改后台账号 ${u.username} 的登录密码，验证码为：\n${code}`, '验证码在 30 分钟内有效。修改后，其他设备上的登录将全部失效。', '如非您本人操作，说明有人正在使用您已登录的后台。请忽略本邮件，密码不会改变，并尽快在「我的」里退出其他设备。', L['zh-CN'].auto]) });
export const resetMail = (u, link, who) => ({ subject: head(who, '重设后台密码'), text: letter(who, [`我们收到了重设后台账号 ${u.username} 密码的申请。请打开下方链接设置新密码：\n${link}`, '链接在 30 分钟内有效，且只能使用一次。重设后，该账号在其他设备上的登录将全部失效。', '如非您本人操作，请忽略本邮件，密码不会改变。', L['zh-CN'].auto]) });
export const testMail = (who) => ({ subject: head(who, '邮件服务测试'), text: letter(who, ['本邮件用于确认网站的邮件服务已正确配置。收到本邮件即表示发信正常。', L['zh-CN'].auto]) });

/** 有新反馈，发给社团自己 */
const KIND = { bug: '出错', idea: '建议', other: '其他' };
export const feedbackMail = (f, who, last) => ({ subject: head(who, `新反馈（${KIND[f.kind]}）：${[...f.body.replace(/\s+/g, ' ')].slice(0, 24).join('')}`), text: letter(who, [`网站收到一条新的反馈。`, [`类型：${KIND[f.kind]}`, `时间：${when(f.at)}`, `联系方式：${f.contact || '未填写'}`, `页面：${f.page || '未知'}`].join('\n'), '内容：\n' + f.body, f.errors && '页面报错：\n' + f.errors,
  `查看和答复：${who.url}/admin#/feedback\n请在后台答复。直接回复本邮件，顾客收不到。`, last && '本小时的反馈通知已达上限，之后一小时内的反馈请直接在后台查看。']) });
/** 后台写的回信，发给提反馈的人。conf 里填了接收邮箱，对方就能接着回 */
export const replyMail = (f, body, who, lang, canReply) => { const t = of(lang); return { subject: head(who, t.reply, t), text: letter(who, [t.thanks, body, t.yours.replace('{at}', when(f.at)) + '\n' + f.body.split('\n').map((l) => '> ' + l).join('\n'), canReply ? t.more : t.auto], t) }; };
