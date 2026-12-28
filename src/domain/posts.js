/* 公告：参展、发售、维护……标题加一篇图文。草稿只有后台看得到 */
import { randomBytes } from 'node:crypto';
import { bad, HttpError } from '../lib/http.js';
import { date, image, link, text } from '../lib/validate.js';
import { parseDoc, summary, walk } from './doc.js';

export function createPosts(db) {
  const ORDER = "ORDER BY pin DESC, date DESC, created_at DESC";
  const body = (p) => (p.body ? JSON.parse(p.body) : null);
  const view = (p, full) => ({ id: p.id, title: p.title, tag: p.tag, date: p.date, cover: p.cover, url: p.url, pin: !!p.pin, status: p.status, updatedAt: p.updated_at, ...(full ? { body: body(p) } : { summary: summary(body(p)) }) });
  const row = (id) => typeof id === 'string' && db.get('SELECT * FROM posts WHERE id=?', id);
  function get(id) { const p = row(id); if (!p) throw new HttpError(404, 'POST_NOT_FOUND', '公告不存在或已被删除'); return view(p, true); }
  /** 访客看的一篇：草稿当作不存在 */
  function open(id) { const p = get(id); if (p.status !== 'on') throw new HttpError(404, 'POST_NOT_FOUND', '公告不存在或已被删除'); const { status, updatedAt, ...o } = p; return o; }
  const list = () => db.all(`SELECT * FROM posts ${ORDER} LIMIT 1000`).map((p) => view(p));
  /** 随页面一起发的目录：只有标题这些，正文点开再取 */
  const index = () => db.all(`SELECT id, title, tag, date, cover, url, pin, body<>'' AS more FROM posts WHERE status='on' ${ORDER} LIMIT 200`).map((p) => ({ id: p.id, date: p.date, tag: p.tag, text: p.title, ...(p.cover && { image: p.cover }), ...(p.url && { url: p.url }), ...(p.pin && { pin: true }), ...(p.more && { more: true }) }));

  function save(id, b) {
    const doc = parseDoc(b.body), p = { title: text(b.title, '标题', 80, { required: true }), tag: text(b.tag, '分类', 6), date: date(b.date, '日期'), cover: image(b.cover, '封面'), url: link(b.url, '链接') };
    if (!['draft', 'on'].includes(b.status)) throw bad('发布状态不正确');
    const v = [p.title, p.tag, p.date, p.cover, p.url, doc ? JSON.stringify(doc) : '', b.pin === true ? 1 : 0, b.status, Date.now()];
    if (id) { get(id); db.run('UPDATE posts SET title=?,tag=?,date=?,cover=?,url=?,body=?,pin=?,status=?,updated_at=? WHERE id=?', ...v, id); } else {
      if (db.get('SELECT COUNT(*) n FROM posts').n >= 1000) throw bad('公告太多了，先删掉一些旧的');
      id = randomBytes(4).toString('hex');
      db.run('INSERT INTO posts(title,tag,date,cover,url,body,pin,status,updated_at,id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', ...v, id, Date.now());
    }
    return get(id);
  }
  function patch(id, b) {
    const p = get(id), status = b.status ?? p.status, pin = b.pin ?? p.pin;
    if (!['draft', 'on'].includes(status) || typeof pin !== 'boolean') throw bad('状态不正确');
    db.run('UPDATE posts SET status=?, pin=?, updated_at=? WHERE id=?', status, pin ? 1 : 0, Date.now(), id);
    return get(id);
  }
  function remove(id) { const p = get(id); db.run('DELETE FROM posts WHERE id=?', id); return p; }
  /** 要翻译的文字：标题、分类和正文每一段 */
  function strings(only) {
    const out = [];
    for (const p of only ? [row(only)].filter(Boolean) : db.all("SELECT * FROM posts WHERE status='on' ORDER BY date DESC LIMIT 200")) walk(body(p), { onText: (s) => out.push(s) });
    return out;
  }
  const uses = (url) => !!db.get('SELECT 1 FROM posts WHERE cover=? OR instr(body, ?)', url, url);
  return { get, open, list, index, save, patch, remove, strings, uses };
}
