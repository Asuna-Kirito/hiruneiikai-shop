/* 公告和展会连在一起：自动那条能改、每天的摊位、改了留记录、进度标签 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, code, day } from './helpers.js';
import { eventChanges } from '../src/domain/events.js';
import { orderMail } from '../src/mail/templates.js';

const D = (s) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: s }] }] });
const kit = (s) => ({ list: async () => (await s.admin('GET', '/api/admin/posts')).json.posts, seen: async () => (await s.guest('GET', '/api/site')).json.site.blocks.find((b) => b.type === 'news').items, one: async (id) => (await s.guest('GET', '/api/posts/' + id)) });

test('展会存好就有一条公告，后台看得到、改得了；展会改了它跟着变；不会变成两条', async (t) => {
  const s = await boot(t), { admin, event } = s, { list, seen, one } = kit(s);
  assert.equal((await list()).length, 0, '没写日期的不出公告');
  const e = await event({ name: 'CP99', city: '上海', booth: 'A12', hours: '10:00', startsOn: day(5), endsOn: day(6) }); let [p] = await list();
  assert.deepEqual([p.eventId, p.title, p.tag, p.status, p.touched, p.date], [e.id, '', '参展', 'on', false, day()]); assert.deepEqual([(await seen())[0].text, (await seen())[0].event.booth], ['CP99', 'A12']);
  const w = await admin('POST', '/api/admin/posts', { title: 'CP99 参展公告', tag: '参展', date: day(), status: 'on', body: D('带新刊'), eventId: e.id }); assert.equal(w.json.post.id, p.id, '接着用自动那条，网址不变'); assert.equal((await list()).length, 1);
  const again = await admin('POST', '/api/admin/posts', { title: '又一条', date: day(), status: 'on', body: null, eventId: e.id }); assert.equal(code(again), 'EVENT_HAS_POST'); assert.equal(again.json.error.id ?? p.id, p.id);
  await admin('PUT', '/api/admin/events/' + e.id, { ...e, name: 'CP100', booth: 'B07' }); assert.equal((await seen())[0].event.booth, 'B07'); assert.equal((await one(p.id)).json.post.log.length, 0, '没说要记就不记');
  assert.equal(code(await admin('DELETE', '/api/admin/posts/' + p.id)), 'EVENT_POST'); await admin('PATCH', '/api/admin/posts/' + p.id, { status: 'draft' }); assert.equal((await seen()).length, 0); const e2 = (await admin('GET', '/api/admin/events')).json.events.find((x) => x.id === e.id); await admin('PUT', '/api/admin/events/' + e.id, { ...e2, tell: true }); assert.equal((await seen()).length, 0, '撤下以后改展会不会又冒出来');
  await admin('PATCH', '/api/admin/posts/' + p.id, { status: 'on' }); await admin('PUT', '/api/admin/events/' + e.id, { ...e2, status: 'off' }); assert.equal((await seen()).length, 0); assert.equal((await one(p.id)).status, 404);
  // 和展会断开：展会自己又有一条
  await admin('PUT', '/api/admin/events/' + e.id, { ...e2, status: 'on' }); const cur = (await admin('GET', '/api/admin/posts/' + p.id)).json.post; await admin('PUT', '/api/admin/posts/' + p.id, { ...cur, eventId: 0 }); assert.equal((await list()).length, 2);
  await admin('DELETE', '/api/admin/events/' + e.id); const left = await list(); assert.deepEqual(left.map((x) => x.id), [p.id], '没动过的跟着展会一起删');
  const x = await event({ name: '杭州展', startsOn: day(1), endsOn: day(1) }), xp = (await list()).find((y) => y.eventId === x.id); await admin('PUT', '/api/admin/posts/' + xp.id, { ...xp, body: D('写过的') }); await admin('DELETE', '/api/admin/events/' + x.id); const kept = (await list()).find((y) => y.id === xp.id); assert.deepEqual([kept.status, kept.title, kept.eventId], ['draft', '杭州展', 0]);
});
test('结束了的展会，公告还在；老数据第一次升级时补上，认得出的手写公告直接连上', async (t) => {
  const s = await boot(t), { admin, event, app } = s, { list, seen } = kit(s);
  const a = await event({ name: '春季展', startsOn: day(-9), endsOn: day(-8) }), b = await event({ name: 'CP31', startsOn: day(3), endsOn: day(4) });
  assert.equal((await seen()).length, 2); app.db.run('DELETE FROM posts'); app.db.run("DELETE FROM meta WHERE k='event_posts'");
  app.db.run("INSERT INTO posts(id,title,tag,date,body,status,created_at,updated_at) VALUES('aaaaaaaa','CP31 参展公告','参展',?,'','on',1,1)", day());
  const { createPosts } = await import('../src/domain/posts.js'), posts = createPosts(app.db); posts.ensure(); posts.ensure();
  const l = await list(); assert.equal(l.length, 2); assert.equal(l.find((p) => p.id === 'aaaaaaaa').eventId, b.id); assert.equal(l.find((p) => p.eventId === a.id).status, 'on');
});
test('每天摊位不一样：存、改短日期、订单和邮件里都按天写；改了哪天记哪天', async (t) => {
  const s = await boot(t), { admin, event, guest, product } = s, { list, one } = kit(s), base = { name: 'CP99', city: '上海', booth: 'A12', place: '3 号馆', hours: '10:00', startsOn: day(5), endsOn: day(7) };
  let e = await event({ ...base, days: [{ date: day(6), booth: 'B07' }, { date: day(5), booth: 'A12' }, { date: day(20), booth: 'Z' }] });
  assert.deepEqual(e.days, [{ date: day(6), booth: 'B07', place: '', hours: '' }], '和整场一样的、日期外面的都不存');
  const put = async (x, tell = true) => { e = (await admin('PUT', '/api/admin/events/' + e.id, { ...e, ...x, tell })).json.event; const [p] = await list(); return (await one(p.id)).json.post.log.map(({ at, ...y }) => y); };
  assert.deepEqual(await put({ days: [{ date: day(6), booth: 'C1' }] }), [{ k: 'booth', d: day(6), from: 'B07', to: 'C1' }]);
  assert.deepEqual((await put({ hours: '11:00' })).at(-1), { k: 'hours', from: '10:00', to: '11:00' }, '每天都改成一样的合成一条');
  assert.deepEqual((await put({ endsOn: day(6) })).at(-1), { k: 'date', from: [day(5), day(7)], to: [day(5), day(6)] }); const n = (await put({ note: '带现金' })).length; assert.equal((await put({ booth: 'Q9' }, false)).length, n);
  const p = await product({ events: [e.id], skus: [{ specName: 'A', price: 100 }] }), o = (await guest('POST', '/api/orders', { eventId: e.id, email: 'a@example.com', items: [{ skuId: p.skus[0].id, qty: 1, price: 100 }], idempotencyKey: crypto.randomUUID() })).json.order;
  assert.equal(o.event.days.length, 1); const m = orderMail(o, { name: '社', en: 'S', url: 'https://x.test' }).text; assert.match(m, new RegExp(`${day(5)}  11:00  3 号馆  Q9`)); assert.match(m, new RegExp(`${day(6)}  11:00  3 号馆  C1`));
  const { days, ...old } = e; assert.equal((await admin('PUT', '/api/admin/events/' + e.id, old)).json.event.days.length, 1, '没带这一项的保持原样'); assert.equal((await admin('PUT', '/api/admin/events/' + e.id, { ...e, days: 'x' })).status, 400);
  assert.deepEqual(eventChanges({ ...base, startsOn: '', endsOn: '', days: [] }, { ...base, days: [], booth: 'K' }).map((x) => x.k), ['date', 'booth']);
});
test('进度标签：维护完了标已完成；换标签留时间；点错改回不留痕迹；加更新排到前面；取消的展会停止接单', async (t) => {
  const s = await boot(t), { admin, event } = s, { list, seen, one } = kit(s), mk = async (o) => (await admin('POST', '/api/admin/posts', { tag: '', date: day(), status: 'on', body: null, ...o })).json.post;
  const m = await mk({ title: '维护', tag: '维护', state: 'soon', date: day(-3) }), n = await mk({ title: '新的' }), st = (id, state) => admin('PATCH', '/api/admin/posts/' + id, { state });
  assert.deepEqual((await one(m.id)).json.post.log, []); await st(m.id, 'on'); await st(m.id, 'done'); let p = (await one(m.id)).json.post; assert.deepEqual([p.state, p.log.map((x) => x.state)], ['done', ['done']]); assert.equal((await seen())[0].id, n.id, '标完成不会顶上去');
  await admin('POST', `/api/admin/posts/${m.id}/log`, { text: '提前完成了' }); assert.equal((await seen())[0].id, m.id); p = (await one(m.id)).json.post; assert.equal(p.log.at(-1).text, '提前完成了');
  assert.equal((await admin('DELETE', `/api/admin/posts/${m.id}/log/${p.log.at(-1).at}`)).json.post.log.length, 1); assert.equal((await st(m.id, 'zzz')).status, 400); assert.equal((await admin('POST', `/api/admin/posts/${m.id}/log`, { text: ' ' })).status, 400);
  const e = await event({ name: '成都展', startsOn: day(2), endsOn: day(2) }), q = (await list()).find((x) => x.eventId === e.id); await st(q.id, 'off'); assert.equal((await s.guest('GET', '/api/catalog')).json.events.find((x) => x.id === e.id).accepting, false);
  for (const [k, u] of [['PATCH', ''], ['POST', '/log'], ['DELETE', '/log/1']]) assert.equal((await s.guest(k, `/api/admin/posts/${m.id}${u}`, k === 'DELETE' ? undefined : { text: 'x' })).status, 401);
});
test('公告排序：置顶的在最前，其余最新的在最上面，快讯不会被快开的展会压下去；结束的不会因为更新过跑到前面', async (t) => {
  const s = await boot(t, { noEvent: true }), { admin, event, app } = s, D = (x) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: x }] }] }), post = async (title, d, o = {}) => (await admin('POST', '/api/admin/posts', { title, tag: '通知', date: day(d), status: 'on', body: D('x'), ...o })).json.post, names = async () => app.db.get('SELECT 1') && (await s.guest('GET', '/api/site')).json.site.blocks.find((b) => b.type === 'news').items;
  await event({ name: '十天后', startsOn: day(10), endsOn: day(11) }); await event({ name: '正在办', startsOn: day(-1), endsOn: day(1) }); await event({ name: '两个月后', startsOn: day(60), endsOn: day(60) }); const over = await event({ name: '办完了', startsOn: day(-9), endsOn: day(-8) }); app.db.run('UPDATE posts SET date=? WHERE event_id=?', day(-20), over.id); app.db.run("UPDATE posts SET date=? WHERE event_id=(SELECT id FROM events WHERE name='两个月后')", day(-3)); await post('今天的', 0); await post('五天前', -5); await post('置顶的', -30, { pin: true });
  const old = app.db.get('SELECT id FROM posts WHERE event_id=?', over.id).id; await admin('POST', `/api/admin/posts/${old}/log`, { text: '照片发了' }); const l = await names(); assert.deepEqual(l.map((x) => x.text).filter((x) => ['置顶的', '今天的', '两个月后', '五天前', '办完了'].includes(x)), ['置顶的', '今天的', '两个月后', '五天前', '办完了'], '主页按时间'); assert.deepEqual(l.filter((x) => x.near).map((x) => x.text).sort(), ['十天后', '正在办'].sort());
  await post('写到以后的', 5); const blitz = (await admin('POST', '/api/admin/shout', { text: '刚发的快讯' })).json; assert.ok(blitz); const web = (await names()).map((x) => x.text), back = (await admin('GET', '/api/admin/posts')).json.posts.map((x) => x.title || x.event.name);
  assert.deepEqual(web.slice(0, 4), ['置顶的', '刚发的快讯', '写到以后的', '今天的'], '最新的在最上面'); assert.deepEqual(back, web, '后台和网站同一个顺序');
  const real = Date.now; t.after(() => { Date.now = real; }); Date.now = () => real() + 2 * 864e5; assert.equal((await s.guest('GET', '/shop')).status, 200); const page = JSON.parse(/id="boot">([^<]+)</.exec((await s.guest('GET', '/news')).text)[1]).site.blocks.find((b) => b.type === 'news').items; assert.deepEqual(page.filter((x) => x.near).map((x) => x.text), ['十天后'], '过了零点自动重算');
});
