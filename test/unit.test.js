import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { date, dayEnd, email, link, maskEmail, today } from '../src/lib/validate.js';
import { Limiter } from '../src/lib/limiter.js';
import { message, sendMail } from '../src/mail/smtp.js';
import { openDb } from '../src/db/index.js';

test('校验：邮箱、日期、网址', () => {
  assert.equal(email(' Ab.C+1@QQ.com '), 'ab.c+1@qq.com');
  for (const x of ['a@b', 'a@@b.com', 'a b@c.com', 'a@b..com', `${'x'.repeat(100)}@a.com`]) assert.throws(() => email(x), undefined, x);
  assert.deepEqual(['a@b.com', 'ab@b.com', 'hoshino@qq.com'].map(maskEmail), ['a@b.com', 'ab@b.com', 'h***o@qq.com']);
  assert.throws(() => date('2026-02-29', 'x')); assert.equal(date('2028-02-29', 'x'), '2028-02-29');
  assert.equal(today(Date.parse('2026-05-01T16:00:00Z')), '2026-05-02', '按北京时间换日');
  assert.equal(new Date(dayEnd('2026-05-02')).toISOString(), '2026-05-02T16:00:00.000Z');
  assert.equal(link('复制打开 https://m.tb.cn/h.x，手慢无', 'x', 'taobao'), 'https://m.tb.cn/h.x');
});

test('限流：到点放行，窗口过了重新计', async () => {
  const l = new Limiter();
  l.take('a', 2, 40); l.take('a', 2, 40);
  assert.throws(() => l.take('a', 2, 40)); l.undo('a'); l.take('a', 2, 40);
  await new Promise((r) => setTimeout(r, 60)); l.take('a', 2, 40); l.close();
});

test('SMTP：和假服务器走一遍完整对话；标题不能注入邮件头；没加密就不发密码', async () => {
  const seen = [];
  const srv = net.createServer((s) => {
    let data = false; s.write('220 hi\r\n');
    s.on('data', (d) => { for (const line of d.toString().split('\r\n').filter(Boolean)) {
      seen.push(line);
      if (data) { if (line === '.') { data = false; s.write('250 ok\r\n'); } continue; }
      if (/^EHLO/.test(line)) s.write('250-x\r\n250-SIZE 100\r\n250 AUTH LOGIN PLAIN\r\n'); else if (/^AUTH/.test(line)) s.write('235 ok\r\n'); else if (line === 'DATA') { data = true; s.write('354 go\r\n'); } else if (/^RCPT TO:<bad/.test(line)) s.write('550 no such user\r\n'); else s.write('250 ok\r\n');
    } });
    s.on('error', () => {});
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const conf = { host: '127.0.0.1', port: srv.address().port, user: 'u', pass: 'p', from: 'shop@example.com' }, m = { name: '星野', to: 'a@example.com', subject: '取件码 1234\r\nBcc: x@y.z', text: '你好\n.\n再见' };
  await assert.rejects(sendMail(conf, m), /加密/);
  assert.ok(!seen.some((x) => /AUTH/.test(x)));
  await sendMail(conf, m, { allowPlain: true });
  assert.ok(seen.includes('RCPT TO:<a@example.com>') && !seen.some((x) => /^Bcc/i.test(x)));
  await assert.rejects(sendMail(conf, { ...m, to: 'bad@example.com' }, { allowPlain: true }), (e) => e.permanent === true);
  assert.equal(Buffer.from(message({ ...m, from: 'a@b.c' }).split('\r\n\r\n')[1], 'base64').toString(), m.text);
  srv.close();
});

test('老数据库升级：订单、库存、主页、店铺二维码都还在，升级前自动留底', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mig-')), file = path.join(dir, 'shop.db'), old = new DatabaseSync(file);
  old.exec(readFileSync(fileURLToPath(new URL('./fixtures/v1.sql', import.meta.url)), 'utf8')); old.close();
  let db = openDb(file);
  const [e] = db.all('SELECT * FROM events');
  assert.equal(e.name, '现场取货');
  assert.deepEqual(db.all('SELECT sku_id, stock FROM event_skus ORDER BY sku_id').map((x) => [x.sku_id, x.stock]), [[1, null], [2, 3]], '删掉的规格不带过来');
  assert.deepEqual(db.all('SELECT order_no, event_id, status, email FROM orders ORDER BY id').map((o) => Object.values(o)), [['260101-AAAAAA', e.id, 'pending', ''], ['260101-BBBBBB', e.id, 'picked_up', '']]);
  const site = JSON.parse(db.get("SELECT data FROM config WHERE k='site'").data), follow = JSON.parse(db.get("SELECT data FROM config WHERE k='follow'").data);
  assert.deepEqual(site.slides, [{ image: '/uploads/a.png' }, { image: '/uploads/hero.png' }], '立绘并进设定图');
  assert.deepEqual(site.blocks.map((b) => b.type), ['news', 'goods', 'text', 'follow'], '日程并进公告，关注放最后');
  assert.equal(db.get('SELECT note, lang FROM orders').lang, 'zh-CN');
  assert.deepEqual([follow.taobao.qr, follow.qq.no], ['/uploads/t.png', '123456']);
  assert.equal(JSON.parse(db.get("SELECT data FROM config WHERE k='rules'").data).boothKey, 'keepme');
  db.close(); db = openDb(file); assert.equal(db.all('SELECT * FROM events').length, 1, '再开一次不会重复升级'); db.close();
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.bak')).length, 1);
  rmSync(dir, { recursive: true, force: true });
});
test('动画不重名：同一页会一起加载的样式里，后写的会悄悄盖掉先写的', async () => {
  const { readdirSync, readFileSync } = await import('node:fs'); for (const [dir, sets] of [['public/css/', [['base', 'chrome', 'home'], ['base', 'chrome', 'shop', 'cart', 'ticket'], ['base', 'chrome', 'news']]], ['private/css/', [readdirSync(new URL('../private/css/', import.meta.url)).map((f) => f.replace('.css', ''))]]]) for (const set of sets) {
    const names = set.flatMap((f) => [...readFileSync(new URL(`../${dir}${f}.css`, import.meta.url), 'utf8').matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1])).concat(set.includes('shop') ? [...readFileSync(new URL('../public/js/shop/star.js', import.meta.url), 'utf8').matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]) : []); assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], set.join('、'));
  }
});
