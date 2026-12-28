import { bad, HttpError } from '../lib/http.js';
import { isId, text } from '../lib/validate.js';

export function createFeedback(db) {
  return {
    add(b, agent) {
      if (!['bug', 'idea', 'other'].includes(b.kind)) throw bad('类型不正确');
      const page = String(b.page ?? '').slice(0, 200), errors = (Array.isArray(b.errors) ? b.errors.slice(0, 5) : []).map((e) => String(e).slice(0, 300)).join('\n');
      db.run('INSERT INTO feedback(at,kind,body,contact,page,agent,errors) VALUES(?,?,?,?,?,?,?)', Date.now(), b.kind, text(b.body, '内容', 1000, { required: true }), text(b.contact, '联系方式', 100), page, String(agent || '').slice(0, 300), errors);
    },
    list(done) { return db.all('SELECT * FROM feedback WHERE done=? ORDER BY id DESC LIMIT 200', done ? 1 : 0); },
    open: () => db.get('SELECT COUNT(*) n FROM feedback WHERE done=0').n,
    setDone(id, done) { if (!isId(id) || !db.run('UPDATE feedback SET done=? WHERE id=?', done ? 1 : 0, id).changes) throw new HttpError(404, 'NOT_FOUND', '反馈不存在'); },
    remove(id) { if (!isId(id) || !db.run('DELETE FROM feedback WHERE id=?', id).changes) throw new HttpError(404, 'NOT_FOUND', '反馈不存在'); },
    purge: (before) => db.run('DELETE FROM feedback WHERE at<?', before),
  };
}
