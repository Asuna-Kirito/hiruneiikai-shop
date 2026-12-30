/* 网页推送（手机息屏也弹）。按标准自己实现，不装依赖：内容加密 RFC 8291，身份签名 RFC 8292。
   推送走手机系统自己的通道（苹果、谷歌、Mozilla、微软），内容是加密的，中间的人看不到 */
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url'), raw = (s) => Buffer.from(s, 'base64url');
/** 只往这几家发。地址是浏览器报上来的，不能谁填什么就往哪发 */
const HOSTS = /^(?:[\w-]+\.)*(?:googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export function pushUrl(s) {
  try { const u = new URL(s); return u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.test(u.hostname) && s.length <= 1000 ? u : null; } catch { return null; }
}
/** 网站的一对钥匙，生成一次一直用：换了的话，所有手机都要重新开 */
export function newKeys() {
  const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
  return { pub: b64(Buffer.concat([Buffer.from([4]), raw(x), raw(y)])), d };
}
/** 一小时换一次签名就够，有效期十二小时 */
export function signer(keys) {
  const p = raw(keys.pub), key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)), d: keys.d } }), kept = new Map();
  return (aud, sub, now = Date.now()) => {
    const had = kept.get(aud + sub); if (had && now - had.at < 36e5) return had.v;
    const head = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 43200, sub }));
    const v = `vapid t=${head}.${b64(sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.pub}`;
    if (kept.size > 50) kept.clear(); kept.set(aud + sub, { at: now, v }); return v;
  };
}
/** 用这台设备的公钥加密，只有它解得开。后两个参数只给测试用 */
export function seal(text, { p256dh, auth }, salt = randomBytes(16), priv = null) {
  const e = createECDH('prime256v1'); if (priv) e.setPrivateKey(priv); else e.generateKeys();
  const own = e.getPublicKey(), ua = raw(p256dh), hk = (ikm, s, info, n) => Buffer.from(hkdfSync('sha256', ikm, s, info, n));
  const ikm = hk(e.computeSecret(ua), raw(auth), Buffer.concat([Buffer.from('WebPush: info\0'), ua, own]), 32);
  const c = createCipheriv('aes-128-gcm', hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  return Buffer.concat([salt, Buffer.from([0, 0, 16, 0, own.length]), own, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
/** 钥匙是不是正经的：坏的在登记时就拒绝，不留到发的时候才报错 */
export function goodKeys(k) {
  try { if (raw(k.p256dh).length !== 65 || raw(k.auth).length !== 16) return false; seal('x', k); return true; } catch { return false; }
}
