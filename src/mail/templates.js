/* 邮件正文都是纯文本：最不容易进垃圾箱，各家客户端显示一致 */
const yuan = (c) => '¥' + (c / 100).toFixed(2).replace(/\.00$/, '');
const place = (e) => [[e.city, e.place, e.booth].filter(Boolean).join(' '), [e.startsOn && (e.endsOn > e.startsOn ? `${e.startsOn} 至 ${e.endsOn}` : e.startsOn), e.hours].filter(Boolean).join(' ')].filter(Boolean);

export const orderMail = (o, url, changed = false) => ({
  subject: `取件码 ${o.pickupCode}　${o.event?.name || ''}${changed ? '（已修改）' : ''}`.trim(),
  text: [`取件码：${o.pickupCode}`, `订单号：${o.orderNo}`, '', o.event?.name, ...(o.event ? place(o.event) : []), '', ...o.items.map((i) => `${i.name} ${i.spec} ×${i.qty}　${yuan(i.price * i.qty)}`), `合计 ${yuan(o.totalAmount)}`, '',
    '到摊位报取件码，付款取货。', `查看订单：${url}/shop#/find/${o.orderNo}`].filter((x) => x !== undefined && x !== null).join('\n'),
});
export const findMail = (code) => ({ subject: `验证码 ${code}`, text: `找回订单的验证码：${code}\n30 分钟内有效。\n\n不是你操作的话，不用理会。` });
export const emailMail = (code) => ({ subject: `验证码 ${code}`, text: `绑定后台账号邮箱的验证码：${code}\n30 分钟内有效。` });
export const resetMail = (u, link) => ({ subject: '重设后台密码', text: `账号：${u.username}\n点下面的链接设新密码，30 分钟内有效，只能用一次：\n${link}\n\n不是你操作的话，不用理会，密码不会变。` });
