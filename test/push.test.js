/* 息屏提醒：加密和标准里的例子一模一样；谁该收到、谁收不到；合并、清理；不往别处发 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { pushUrl, seal } from '../src/lib/webpush.js';
import { boot, code } from './helpers.js';

const raw = (s) => Buffer.from(s, 'base64url'), nap = (ms) => new Promise((r) => setTimeout(r, ms)), wait = async (fn, ms = 4000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await fn()) return true; await nap(20); } return false; };
const phone = (host = 'web.push.apple.com') => { const e = createECDH('prime256v1'); e.generateKeys(); const auth = randomBytes(16); return { e, auth, sub: { endpoint: `https://${host}/${randomBytes(12).toString('hex')}`, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } } }; };
function open(p, b) { // 手机那边怎么解
  const salt = b.subarray(0, 16), n = b[20], as = b.subarray(21, 21 + n), body = b.subarray(21 + n), h = (k, s, i, l) => Buffer.from(hkdfSync('sha256', k, s, i, l)), ikm = h(p.e.computeSecret(as), p.auth, Buffer.concat([Buffer.from('WebPush: info\0'), p.e.getPublicKey(), as]), 32);
  const d = createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(body.subarray(-16)); const t = Buffer.concat([d.update(body.subarray(0, -16)), d.final()]); assert.equal(t.at(-1), 2); return JSON.parse(t.subarray(0, -1));
}
test('加密结果和 RFC 8291 附录里的例子一字不差', () => {
  const out = seal('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, raw('DGv6ra1nlYgDCS1FRnbzlw'), raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('只往几家推送服务发', () => {
  for (const u of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://sg2p.notify.windows.com/w/?token=x']) assert.ok(pushUrl(u), u);
  for (const u of ['http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://evil.com/', 'https://push.apple.com.evil.com/', 'https://evilpush.apple.com.cn/', 'https://web.push.apple.com:8443/', 'https://a:b@web.push.apple.com/', 'file:///etc/passwd', '', null, 'x'.repeat(2000)]) assert.equal(pushUrl(u), null, String(u));
});
test('新订单推给该收的人；连着来的合成一条；下线、停用、关掉就收不到；手机那边没了就删', async (t) => {
  const box = []; let status = 201; const s = await boot(t, { pushOptions: { gap: 300, retry: 50, fetcher: async (url, o) => { box.push({ url, ...o }); return { status }; } } }), { admin, app: { db } } = s, e2 = await s.event({ name: '第二场' });
  const mk = async (username, role, events) => { const r = (await admin('POST', '/api/admin/users', { username, name: username, email: '', role, events })).json; return { id: r.user.id, c: await s.login(username, r.password) }; }, a = await mk('here', 'staff', [s.E]), b = await mk('there', 'staff', [e2.id]);
  const P = { boss: phone(), a: phone('fcm.googleapis.com'), b: phone() }, got = (p) => box.filter((x) => x.url === p.sub.endpoint), p = await s.product({ skus: [{ specName: 'A', price: 1000 }] }), buy = (qty = 1) => s.order([{ skuId: p.skus[0].id, qty, price: 1000 }]);
  assert.equal((await s.guest('GET', '/api/admin/push')).status, 401); const { key, on } = (await admin('GET', '/api/admin/push')).json; assert.equal(on, false); assert.equal(raw(key).length, 65);
  for (const x of [{}, { endpoint: 'https://127.0.0.1/', keys: P.a.sub.keys }, { ...P.a.sub, keys: { p256dh: 'AAAA', auth: 'AAAA' } }, { ...P.a.sub, keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: P.a.sub.keys.auth } }]) assert.equal((await admin('POST', '/api/admin/push', x)).status, 400, JSON.stringify(x));
  for (const [c, q] of [[admin, P.boss], [a.c, P.a], [b.c, P.b]]) assert.equal((await c('POST', '/api/admin/push', q.sub)).status, 200); assert.equal((await admin('GET', '/api/admin/push')).json.on, true);
  await buy(2); assert.ok(await wait(() => got(P.boss).length === 1 && got(P.a).length === 1)); await nap(50); assert.equal(got(P.b).length, 0, '别的场不打扰'); const m = open(P.a, got(P.a)[0].body); assert.equal(m.title, '新订单'); assert.match(m.body, /现场　2 件　¥20$/); assert.doesNotMatch(JSON.stringify(m), /@|pickup|\d{4}/, '锁屏上不出现取件码、邮箱');
  const jwt = /^vapid t=([^,]+), k=(.+)$/.exec(got(P.a)[0].headers.Authorization), [h, c, sig] = jwt[1].split('.'), pub = raw(jwt[2]), claim = JSON.parse(raw(c)); assert.equal(jwt[2], key); assert.equal(claim.aud, 'https://fcm.googleapis.com'); assert.match(claim.sub, /^https:\/\//); assert.ok(claim.exp * 1000 - Date.now() < 864e5);
  assert.ok(verify('sha256', Buffer.from(h + '.' + c), { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } }), dsaEncoding: 'ieee-p1363' }, raw(sig)));
  await buy(); await buy(); await buy(); assert.ok(await wait(() => got(P.boss).length === 2)); assert.equal(open(P.boss, got(P.boss)[1].body).title, '3 笔新订单'); await nap(700); assert.equal(got(P.boss).length, 2, '没有新的就不再推');
  await admin('POST', `/api/admin/users/${a.id}/kick`, {}); assert.equal(db.get('SELECT COUNT(*) n FROM pushes').n, 2, '下线的一起删掉'); box.length = 0; status = 410; await buy(); assert.ok(await wait(() => db.get('SELECT COUNT(*) n FROM pushes').n === 1), '410 就删'); assert.equal(got(P.a).length, 0);
  status = 500; box.length = 0; await admin('POST', '/api/admin/push', P.boss.sub); await admin('POST', '/api/admin/push', P.boss.sub); assert.equal(db.get('SELECT COUNT(*) n FROM pushes').n, 2, '同一台只有一条'); await nap(700); await buy(); assert.ok(await wait(() => got(P.boss).length === 2), '没推出去再试一次'); await nap(200); assert.equal(got(P.boss).length, 2);
  const old = Date.now() - 10 * 864e5; db.run('UPDATE sessions SET expires_at=?, created_at=?', old + 7 * 864e5, old); assert.equal((await admin('GET', '/api/admin/push')).status, 401, '登录过期了'); await s.app.maintain(); status = 201; box.length = 0; await nap(700); await buy(); assert.ok(await wait(() => got(P.boss).length === 1), '提醒还在'); db.run('UPDATE sessions SET created_at=?', Date.now() - 61 * 864e5); await s.app.maintain(); assert.equal(db.get('SELECT COUNT(*) n FROM pushes').n, 0, '两个月没重新登录就停');
  const again = await s.login('there', 'x').catch(() => null); assert.equal(again, null); assert.equal(code(await admin('POST', '/api/admin/push/test', {})), 'UNAUTHORIZED');
});
test('推送服务卡住不影响下单；导出的数据不带设备地址', async (t) => {
  const s = await boot(t, { pushOptions: { fetcher: () => new Promise(() => {}) } }), q = phone(), p = await s.product({ skus: [{ specName: 'A', price: 1000 }] }); await s.admin('POST', '/api/admin/push', q.sub); assert.equal((await s.admin('POST', '/api/admin/push/test', {})).status, 200);
  const at = Date.now(); for (let i = 0; i < 5; i++) assert.equal((await s.order([{ skuId: p.skus[0].id, qty: 1, price: 1000 }])).status, 201); assert.ok(Date.now() - at < 2000); assert.equal((await s.admin('DELETE', '/api/admin/push')).status, 200); assert.equal((await s.admin('POST', '/api/admin/push/test', {})).status, 400);
  const m = await s.guest('GET', '/admin.webmanifest'); assert.equal(m.json.start_url, '/admin'); assert.equal(m.json.display, 'standalone');
});
