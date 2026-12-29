/* 极简 SMTP 客户端：465 直接加密，其他端口用 STARTTLS 升级。够发验证码和订单通知，不引第三方库 */
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const fold = (s) => s.replace(/.{1,76}/g, '$&\r\n').trimEnd();
const word = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const clean = (s) => String(s).replace(/[\r\n]+/g, ' '); // 防止往邮件头里插行

export function message({ from, name, to, subject, text, replyTo }) {
  return [`From: ${word(clean(name))} <${clean(from)}>`, `To: <${clean(to)}>`, ...(replyTo ? [`Reply-To: <${clean(replyTo)}>`] : []), `Subject: ${word(clean(subject))}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${clean(from).split('@')[1]}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', fold(b64(text)), ''].join('\r\n');
}

/** allowPlain 只给测试用：正式环境没加密就不发密码 */
export async function sendMail(conf, mail, { timeout = 15000, allowPlain = false } = {}) {
  let sock, buf = '', wake = null, dead = null;
  const fail = (e) => { dead ||= e; wake?.(); };
  const attach = (s) => {
    sock = s; buf = '';
    s.setTimeout(timeout, () => s.destroy(new Error('邮件服务器没有响应')));
    s.on('data', (d) => { buf += d.toString('utf8'); if (buf.length > 65536) s.destroy(new Error('邮件服务器响应异常')); wake?.(); });
    s.on('error', fail); s.on('close', () => fail(new Error('邮件服务器断开了连接')));
  };
  const connect = (make, ev) => new Promise((ok, no) => { const s = make(); s.setTimeout(timeout, () => s.destroy(new Error('连不上邮件服务器'))); s.once('error', no); s.once(ev, () => { s.off('error', no); ok(s); }); });
  const read = async () => {
    for (;;) {
      const m = /^(?:\d{3}-.*\r?\n)*(\d{3})(?: .*)?\r?\n/.exec(buf);
      if (m) { buf = buf.slice(m[0].length); return { code: Number(m[1]), text: m[0].trim() }; }
      if (dead) throw dead;
      await new Promise((r) => { wake = r; });
      wake = null;
    }
  };
  const cmd = async (line, want, label = line) => {
    if (line !== null) sock.write(line + '\r\n');
    const r = await read();
    if (Math.floor(r.code / 100) !== want) throw Object.assign(new Error(`邮件服务器拒绝了${label ? `（${label}）` : ''}：${r.text.slice(0, 200)}`), { permanent: r.code >= 500 });
    return r;
  };
  const secure = conf.port === 465, me = hostname().replace(/[^\w.-]/g, '') || 'localhost';
  try {
    attach(await connect(() => (secure ? tls.connect({ host: conf.host, port: conf.port, servername: conf.host }) : net.connect({ host: conf.host, port: conf.port })), secure ? 'secureConnect' : 'connect'));
    await cmd(null, 2, '连接');
    let hi = await cmd('EHLO ' + me, 2);
    let safe = secure;
    if (!secure && /STARTTLS/i.test(hi.text)) {
      await cmd('STARTTLS', 2);
      const plain = sock;
      plain.removeAllListeners(); dead = null;
      attach(await connect(() => tls.connect({ socket: plain, servername: conf.host }), 'secureConnect'));
      hi = await cmd('EHLO ' + me, 2);
      safe = true;
    }
    if (!safe && !allowPlain) throw new Error('邮件服务器不支持加密连接，换 465 端口');
    if (conf.user) {
      if (/AUTH[^\r\n]*PLAIN/i.test(hi.text)) await cmd('AUTH PLAIN ' + b64(`\0${conf.user}\0${conf.pass}`), 2, '登录');
      else { await cmd('AUTH LOGIN', 3, '登录'); await cmd(b64(conf.user), 3, '登录'); await cmd(b64(conf.pass), 2, '登录'); }
    }
    await cmd(`MAIL FROM:<${clean(mail.from || conf.from)}>`, 2, '发件人');
    await cmd(`RCPT TO:<${clean(mail.to)}>`, 2, '收件人');
    await cmd('DATA', 3);
    await cmd(message({ from: conf.from, ...mail }).replace(/^\./gm, '..') + '\r\n.', 2, '正文');
    sock.write('QUIT\r\n');
  } finally { sock?.removeAllListeners('close'); sock?.on('error', () => {}); sock?.end(); setTimeout(() => sock?.destroy(), 500).unref(); }
}
