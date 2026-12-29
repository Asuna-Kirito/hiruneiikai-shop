import { bad, HttpError } from '../lib/http.js';
import { isId, text } from '../lib/validate.js';

/** 从联系方式里找出邮箱。顾客可能连着 QQ 一起写 */
export const mailIn = (s) => /[^\s@<>"',;:，；：、（）()\\[\]]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/i.exec(s || '')?.[0].toLowerCase() || '';
/** 页面信息最后带着语言，回信用顾客看网站时的语言 */
export const langIn = (page) => /\s(zh-CN|zh-TW|en|ja)$/.exec(page || '')?.[1] || 'zh-CN';

export function createFeedback(db) {
  const must = (id) => { const f = isId(id) && db.get('SELECT * FROM feedback WHERE id=?', id); if (!f) throw new HttpError(404, 'NOT_FOUND', '反馈不存在'); return f; };
  return {
    add(b, agent) {
      if (!['bug', 'idea', 'other'].includes(b.kind)) throw bad('类型不正确');
      const f = { at: Date.now(), kind: b.kind, body: text(b.body, '内容', 1000, { required: true }), contact: text(b.contact, '联系方式', 100), page: String(b.page ?? '').slice(0, 200), errors: (Array.isArray(b.errors) ? b.errors.slice(0, 5) : []).map((e) => String(e).slice(0, 300)).join('\n') };
      db.run('INSERT INTO feedback(at,kind,body,contact,page,agent,errors) VALUES(?,?,?,?,?,?,?)', f.at, f.kind, f.body, f.contact, f.page, String(agent || '').slice(0, 300), f.errors);
      return f;
    },
    list(done) {
      const l = db.all('SELECT * FROM feedback WHERE done=? ORDER BY id DESC LIMIT 200', done ? 1 : 0);
      const r = l.length ? Map.groupBy(db.all('SELECT id, feedback_id, at, who, mail_to AS mailTo, body, state FROM replies WHERE feedback_id>=? ORDER BY id', l.at(-1).id), (x) => x.feedback_id) : new Map();
      return l.map((f) => ({ ...f, mail: mailIn(f.contact), replies: (r.get(f.id) || []).map(({ feedback_id, ...x }) => x) }));
    },
    open: () => db.get('SELECT COUNT(*) n FROM feedback WHERE done=0').n,
    setDone(id, done) { if (!isId(id) || !db.run('UPDATE feedback SET done=? WHERE id=?', done ? 1 : 0, id).changes) throw new HttpError(404, 'NOT_FOUND', '反馈不存在'); },
    /** 记下回信并交给发件箱。send 返回 false 表示没排进去，这一条就不留 */
    reply(id, body, who, send) {
      const f = must(id), to = mailIn(f.contact), said = text(body, '回复', 3000, { required: true });
      if (!to) throw bad('对方没留邮箱，发不了邮件');
      db.tx(() => {
        const ref = Number(db.run('INSERT INTO replies(feedback_id,at,who,mail_to,body) VALUES(?,?,?,?,?)', id, Date.now(), who, to, said).lastInsertRowid);
        if (!send(f, to, said, langIn(f.page), ref)) throw new HttpError(409, 'MAIL_OFF', '邮箱服务没开，先在「设置 → 邮箱服务」里打开');
        db.run('UPDATE feedback SET done=1 WHERE id=?', id);
      });
      return f;
    },
    remove(id) { must(id); db.tx(() => { db.run('DELETE FROM replies WHERE feedback_id=?', id); db.run('DELETE FROM feedback WHERE id=?', id); }); },
    purge(before) { db.run('DELETE FROM replies WHERE feedback_id IN (SELECT id FROM feedback WHERE at<?)', before); db.run('DELETE FROM feedback WHERE at<?', before); },
  };
}
