/* 公告：参展、发售、维护……标题加一篇图文。草稿只有后台看得到。
   每一场写了日期的展会都有一条自己的公告（event_id），时间地点摊位直接读展会的资料，展会改了它就跟着变 */
import { randomBytes } from 'node:crypto';
import { bad, HttpError } from '../lib/http.js';
import { date, image, isId, link, text, today } from '../lib/validate.js';
import { eventChanges, eventView } from './events.js';
import { parseDoc, summary, walk } from './doc.js';

/** 进度标签。空的 = 展会按日期自己算，普通公告不显示 */
export const STATES = ['', 'soon', 'on', 'done', 'changed', 'delayed', 'off'];
const LOUD = ['changed', 'delayed', 'off'], KEEP = 50, FLASH = 7 * 864e5, SOON = 14 * 864e5; // 这几种要让顾客再看一眼，排到前面去
export function createPosts(db) {
  const parse = (v, no) => (v ? JSON.parse(v) : no), gone = () => new HttpError(404, 'POST_NOT_FOUND', '公告不存在或已被删除');
  const eventOf = (id) => { const e = id && db.get("SELECT * FROM events WHERE id=? AND status<>'deleted'", id); return e ? eventView(e) : null; };
  const events = () => new Map(db.all("SELECT * FROM events WHERE status<>'deleted'").map((e) => [e.id, eventView(e)]));
  /** 自动生成后还没人动过的 */
  const plain = (p) => !p.title && !p.body && !p.cover && !p.url && !p.pin && !p.state && !p.flash && !parse(p.log, []).some((x) => x.text);
  const view = (p, full, e = eventOf(p.event_id)) => ({ id: p.id, title: p.title, tag: p.tag, date: p.date, cover: p.cover, url: p.url, pin: !!p.pin, status: p.status, state: p.state, flash: p.flash > Date.now() - FLASH, eventId: e?.id || 0, event: e, touched: !plain(p), bumped: p.bumped, updatedAt: p.updated_at, ...(full ? { body: parse(p.body, null), log: parse(p.log, []) } : { summary: summary(parse(p.body, null)) }) });
  const row = (id) => typeof id === 'string' && db.get('SELECT * FROM posts WHERE id=?', id);
  const must = (id) => row(id) || (() => { throw gone(); })(), get = (id) => view(must(id), true);
  /** 访客看的一篇：草稿、没显示的展会，都当作不存在 */
  function open(id) {
    const p = get(id); if (p.status !== 'on' || (p.event && p.event.status !== 'on')) throw gone();
    const { status, updatedAt, touched, bumped, eventId, event, flash, ...o } = p; return { ...o, title: o.title || event?.name || '' };
  }
  /** 置顶 → 正在办和两周内要开的展会（近的在前）→ 其余新的在前。
      随页面发的目录只按时间排：主页就放几条，旁边已经有「接下来的展会」，刚发的不能被挤掉；「全部公告」页自己把快开的提到前面。
      普通公告按公告日期和最近更新里晚的那天排；结束了的展会不再因为更新过就往前跑。日期相同的，刚更新过的在前 */
  const near = (p, e) => !!e?.startsOn && !e.ended && e.startsOn <= today(Date.now() + SOON);
  const newest = (l, at, front = true) => { const k = new Map(l.map((p) => { const e = at.get(p.event_id), bump = e?.ended ? 0 : p.bumped, b = bump ? today(bump) : ''; return [p, [b > p.date ? b : p.date, Math.max(bump, p.created_at), front && near(p, e) ? e.startsOn : '~']]; })); return l.sort((a, b) => b.pin - a.pin || (k.get(a)[2] < k.get(b)[2] ? -1 : k.get(a)[2] > k.get(b)[2] ? 1 : 0) || k.get(b)[0].localeCompare(k.get(a)[0]) || k.get(b)[1] - k.get(a)[1]); };
  const list = () => { const at = events(); return newest(db.all('SELECT * FROM posts'), at).map((p) => view(p, false, at.get(p.event_id) || null)); };
  /** 随页面一起发的目录：只有标题这些，正文点开再取 */
  function index() {
    const at = events();
    return newest(db.all("SELECT id, title, tag, date, cover, url, pin, state, flash, event_id, bumped, created_at, body<>'' OR log<>'' AS more FROM posts WHERE status='on'"), at, false).filter((p) => !p.event_id || at.get(p.event_id)?.status === 'on').slice(0, 200).map((p) => {
      const e = at.get(p.event_id), { status, accepting, updatedAt, ended, ...ev } = e || {};
      return { id: p.id, date: p.date, tag: p.tag, text: p.title || e?.name || '', ...(p.cover && { image: p.cover }), ...(p.url && { url: p.url }), ...(p.pin && { pin: true }), ...(p.state && { state: p.state }), ...(p.bumped && { at: p.bumped }), ...(p.flash && { flash: p.flash }), ...(e && { event: { ...ev, ...(!accepting && { shut: true }) } }), ...(near(p, e) && !p.pin && { near: true }), ...(p.more && { more: true }) };
    });
  }
  /* ---------- 展会的公告 ---------- */
  const add = (e, day, now = Date.now()) => db.run("INSERT INTO posts(id,title,tag,date,cover,url,body,pin,status,event_id,created_at,updated_at) VALUES(?,'','参展',?,'','','',0,'on',?,?,?)", randomBytes(4).toString('hex'), day, e.id, now, now);
  /** 写了日期、还没有公告的展会，各补一条。第一次运行时，以前手写的参展公告认得出是哪一场的就直接连上，不会变成两条 */
  function ensure() {
    const first = !db.get("SELECT 1 FROM meta WHERE k='event_posts'");
    db.tx(() => {
      for (const e of db.all("SELECT * FROM events e WHERE e.status<>'deleted' AND e.starts_on<>'' AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.event_id=e.id)")) {
        const mine = first && e.name.length > 1 ? db.all("SELECT id, title FROM posts WHERE event_id=0 AND tag IN ('参展','展会')").filter((p) => p.title.includes(e.name)) : [];
        if (mine.length === 1) db.run('UPDATE posts SET event_id=? WHERE id=?', e.id, mine[0].id); else add(e, today(first ? e.created_at : Date.now()));
      }
      if (first) db.run("INSERT OR IGNORE INTO meta(k,v) VALUES('event_posts','1')");
    });
  }
  const byEvent = (id) => db.get('SELECT * FROM posts WHERE event_id=? ORDER BY created_at LIMIT 1', id);
  const write = (p, items, loud) => { const log = parse(p.log, []); let at = Date.now(); for (const x of items) { at = Math.max(at, (log.at(-1)?.at || 0) + 1); log.push({ at, ...x }); } db.run('UPDATE posts SET log=?, bumped=?, updated_at=? WHERE id=?', log.length ? JSON.stringify(log.slice(-KEEP)) : '', loud ? Date.now() : p.bumped, Date.now(), p.id); };
  /** 展会存过以后：没公告的补上；tell 时把改了的摊位、时间记进更新记录 */
  function follow(was, e, tell) {
    ensure();
    const p = byEvent(e.id); if (!p) return;
    if (was?.status === 'off' && e.status === 'on' && plain(p)) db.run('UPDATE posts SET date=? WHERE id=?', today(), p.id); // 准备了很久才显示的，按今天发的算
    if (!tell || !was || was.status !== 'on' || e.status !== 'on' || p.status !== 'on' || !was.startsOn || e.ended) return;
    const l = eventChanges(was, e); if (l.length) write(p, l, true);
  }
  /** 展会删了：没动过的一起删，写过内容的留成草稿 */
  function unfollow(e) { const p = byEvent(e.id); if (!p) return; if (plain(p)) db.run('DELETE FROM posts WHERE id=?', p.id); else db.run("UPDATE posts SET event_id=0, status='draft', title=?, updated_at=? WHERE id=?", p.title || e.name, Date.now(), p.id); }

  /** 换标签。对外已经看得到的，记一笔什么时候换的；十分钟内点错改回来，不留痕迹 */
  function mark(id, state) {
    if (!STATES.includes(state)) throw bad('进度标签不正确');
    const p = must(id); if (p.state === state) return;
    db.run('UPDATE posts SET state=?, updated_at=? WHERE id=?', state, Date.now(), id);
    if (p.status === 'on') {
      const log = parse(p.log, []), last = log.at(-1);
      if (last && 'state' in last && Date.now() - last.at < 600e3) log.pop();
      write({ ...p, log: JSON.stringify(log) }, state && log.findLast((x) => 'state' in x)?.state !== state ? [{ state }] : [], LOUD.includes(state));
    }
    if (state === 'off' && p.event_id) db.run('UPDATE events SET accepting=0, updated_at=? WHERE id=? AND accepting=1', Date.now(), p.event_id); // 取消了还收单，顾客会白跑
  }
  /** 标成快讯、取消。标上的同时排到前面 */
  function blaze(id, on) { if (typeof on !== 'boolean') throw bad('快讯开关不正确'); const p = must(id), was = p.flash > Date.now() - FLASH; if (was === on) return; db.run('UPDATE posts SET flash=?, bumped=?, updated_at=? WHERE id=?', on ? Date.now() : 0, on ? Date.now() : p.bumped, Date.now(), id); }
  function save(id, b) {
    const old = id ? must(id) : null, eventId = b.eventId === undefined ? old?.event_id || 0 : b.eventId || 0, state = b.state ?? old?.state ?? '';
    if (eventId && (!isId(eventId) || !eventOf(eventId))) throw bad('这场展会已经被删掉了');
    const doc = parseDoc(b.body), p = { title: text(b.title, '标题', 80, { required: !eventId }), tag: text(b.tag, '分类', 6), date: date(b.date, '日期'), cover: image(b.cover, '封面'), url: link(b.url, '链接') };
    if (!['draft', 'on'].includes(b.status)) throw bad('发布状态不正确');
    if (!STATES.includes(state)) throw bad('进度标签不正确');
    return db.tx(() => {
      const other = eventId && db.get('SELECT * FROM posts WHERE event_id=? AND id<>?', eventId, id || '');
      if (other && !plain(other)) throw new HttpError(409, 'EVENT_HAS_POST', '这场展会已经有公告了，去改那一条', { id: other.id });
      if (other) { if (id) db.run('DELETE FROM posts WHERE id=?', other.id); else id = other.id; } // 自动生成的那条还没人动过：直接用它，网址不变
      const v = [p.title, p.tag, p.date, p.cover, p.url, doc ? JSON.stringify(doc) : '', b.pin === true ? 1 : 0, b.status, eventId, Date.now()];
      if (id) db.run('UPDATE posts SET title=?,tag=?,date=?,cover=?,url=?,body=?,pin=?,status=?,event_id=?,updated_at=? WHERE id=?', ...v, id); else {
        if (db.get('SELECT COUNT(*) n FROM posts').n >= 1000) throw bad('公告太多了，先删掉一些旧的');
        id = randomBytes(4).toString('hex');
        db.run('INSERT INTO posts(title,tag,date,cover,url,body,pin,status,event_id,updated_at,id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ...v, id, Date.now());
      }
      if (old?.status === 'on' && b.status === 'on') mark(id, state); else { db.run('UPDATE posts SET status=? WHERE id=?', 'draft', id); mark(id, state); db.run('UPDATE posts SET status=? WHERE id=?', b.status, id); } // 刚发布的不用记“改成了什么”
      if (b.flash !== undefined) blaze(id, b.flash);
      ensure(); // 和展会断开的，展会要有一条新的
      return get(id);
    });
  }
  /* ---------- 活动通知：一句话的快讯，能只发给某一场。发给哪场记在 config 里，不加列 ---------- */
  const aimed = () => { const r = db.get("SELECT data FROM config WHERE k='shout'"); return r ? JSON.parse(r.data) : {}; };
  function shout(b) {
    const said = text(b.text, '通知内容', 80, { required: true }), e = b.eventId ? eventOf(b.eventId) : null; if (b.eventId && (!isId(b.eventId) || !e)) throw bad('这场展会已经被删掉了'); if (e?.ended) throw bad('这场已经结束了');
    return db.tx(() => { const p = save(null, { title: said, tag: '活动', date: today(), status: 'on', flash: true }), m = Object.fromEntries(Object.entries(aimed()).filter(([id]) => row(id))); if (e) m[p.id] = e.id; db.run('INSERT INTO config(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data', 'shout', JSON.stringify(m)); return p; });
  }
  /** 正在顶上滚的，和主页开没开「公告」那一页无关。发给某一场的带上场次名、哪天结束 */
  function flashing() {
    const m = aimed(), at = events(); return index().filter((p) => p.flash > Date.now() - FLASH && p.state !== 'done').map((p) => { const e = at.get(m[p.id]); return { ...p, ...(e && { to: { id: e.id, name: e.name, endsOn: e.endsOn } }) }; }).filter((p) => !m[p.id] || (p.to && !at.get(m[p.id]).ended));
  }
  function patch(id, b) {
    const p = get(id), status = b.status ?? p.status, pin = b.pin ?? p.pin;
    if (!['draft', 'on'].includes(status) || typeof pin !== 'boolean') throw bad('状态不正确');
    db.tx(() => { db.run('UPDATE posts SET status=?, pin=?, updated_at=? WHERE id=?', status, pin ? 1 : 0, Date.now(), id); if (b.state !== undefined) mark(id, b.state); if (b.flash !== undefined) blaze(id, b.flash); });
    return get(id);
  }
  /** 加一条更新，不用打开整篇。能顺手换标签 */
  function note(id, b) {
    const said = text(b.text, '更新内容', 200, { required: true });
    db.tx(() => { must(id); if (b.state !== undefined) mark(id, b.state); write(must(id), [{ text: said }], true); });
    return get(id);
  }
  function unnote(id, at) { const p = must(id), log = parse(p.log, []), left = log.filter((x) => x.at !== at); if (left.length === log.length) throw bad('这条更新已经被删掉了'); db.run('UPDATE posts SET log=?, updated_at=? WHERE id=?', left.length ? JSON.stringify(left) : '', Date.now(), id); return get(id); }
  function remove(id) { const p = get(id); if (p.event) throw new HttpError(409, 'EVENT_POST', '这条跟着展会走，不能单独删。不想显示就撤下；删掉展会，它也会一起走'); db.run('DELETE FROM posts WHERE id=?', id); return p; }
  /** 要翻译的文字：正文每一段和更新记录。标题、分类在目录里 */
  function strings(only) {
    const out = [];
    for (const p of only ? [row(only)].filter(Boolean) : db.all("SELECT * FROM posts WHERE status='on' ORDER BY date DESC LIMIT 200")) { walk(parse(p.body, null), { onText: (s) => out.push(s) }); for (const x of parse(p.log, [])) for (const s of [x.text, ...(x.k && x.k !== 'date' ? [x.from, x.to] : [])]) if (s) out.push(s); }
    return out;
  }
  const uses = (url) => !!db.get('SELECT 1 FROM posts WHERE cover=? OR instr(body, ?)', url, url);
  return { shout, flashing, get, open, list, index, save, patch, note, unnote, remove, strings, uses, ensure, follow, unfollow };
}
