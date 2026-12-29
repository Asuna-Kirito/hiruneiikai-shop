/* 图片的文件夹。删文件夹不删图：里面的图和子文件夹都挪到上一层 */
import { bad, HttpError } from '../lib/http.js';
import { isId, text } from '../lib/validate.js';

const DEEP = 6, MAX = 500;
export function createFolders(db) {
  const all = () => db.all('SELECT id, parent, name FROM folders ORDER BY name, id');
  const must = (id) => { const f = isId(id) && db.get('SELECT * FROM folders WHERE id=?', id); if (!f) throw new HttpError(404, 'NOT_FOUND', '文件夹不存在，可能刚被删掉'); return f; };
  /** 从最外层数第几层 */
  const level = (id, l) => { let n = 0; for (let x = id; x && n <= DEEP + 1; x = l.get(x)?.parent) n++; return n; };
  function check(id, parent, name) {
    if (parent) must(parent);
    const l = new Map(all().map((f) => [f.id, f])), height = (x) => 1 + Math.max(0, ...[...l.values()].filter((f) => f.parent === x).map((f) => height(f.id)));
    if (id) for (let x = parent, n = 0; x && n++ < DEEP + 1; x = l.get(x)?.parent) if (x === id) throw bad('不能放进自己里面');
    if (level(parent, l) + (id ? height(id) : 1) > DEEP) throw bad(`最多套 ${DEEP} 层`);
    if ([...l.values()].some((f) => f.parent === parent && f.id !== id && f.name === name)) throw bad(`这里已经有「${name}」了`);
  }
  return {
    must,
    /** 每个文件夹带上自己有几张，不含子文件夹 */
    list() {
      const n = new Map(db.all('SELECT folder, COUNT(*) n FROM media GROUP BY folder').map((r) => [r.folder, r.n]));
      return { folders: all().map((f) => ({ ...f, n: n.get(f.id) || 0 })), loose: n.get(0) || 0, total: [...n.values()].reduce((a, b) => a + b, 0) };
    },
    save(id, b) {
      return db.tx(() => {
        const old = id ? must(id) : null, name = text(b.name ?? old?.name, '文件夹名', 30, { required: true }), parent = b.parent ?? old?.parent ?? 0;
        if (parent !== 0 && !isId(parent)) throw bad('文件夹不正确');
        check(id, parent, name);
        if (id) { db.run('UPDATE folders SET name=?, parent=? WHERE id=?', name, parent, id); return { id, parent, name }; }
        if (db.get('SELECT COUNT(*) n FROM folders').n >= MAX) throw bad(`最多 ${MAX} 个文件夹`);
        return { id: Number(db.run('INSERT INTO folders(parent,name,created_at) VALUES(?,?,?)', parent, name, Date.now()).lastInsertRowid), parent, name };
      });
    },
    remove(id) {
      return db.tx(() => {
        const f = must(id), used = new Set(all().filter((x) => x.parent === f.parent && x.id !== id).map((x) => x.name));
        for (const k of all().filter((x) => x.parent === id)) { let name = k.name; for (let i = 2; used.has(name); i++) name = `${[...k.name].slice(0, 26).join('')} ${i}`; used.add(name); db.run('UPDATE folders SET parent=?, name=? WHERE id=?', f.parent, name, k.id); }
        db.run('UPDATE media SET folder=? WHERE folder=?', f.parent, id); db.run('DELETE FROM folders WHERE id=?', id);
        return f;
      });
    },
  };
}
