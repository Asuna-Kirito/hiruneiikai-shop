/* 不公开的文件：合同、报价、付款截图、打样照。放在 data/files，按内容起名，登录了、有权限才给看 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, mkdirSync } from 'node:fs';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bad, HttpError } from '../lib/http.js';
import { isId } from '../lib/validate.js';
import { sniffImage } from '../domain/media.js';

const KINDS = { project: 'pj_projects', buy: 'pj_buys', due: 'fin_dues', doc: 'wh_docs', sheet: 'st_sheets', after: 'af_refunds', term: 'st_terms', person: 'pj_people', spend: 'spends' };
export const TAGS = { design: '设计稿', sample: '打样照', contract: '合同', quote: '报价', pay: '付款截图', invoice: '发票', other: '其他' };
/** 管理员只能看设计稿、打样照；带钱的只有超级管理员 */
const SHOWN = ['design', 'sample'];
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip' };
function sniff(b, name) { const i = sniffImage(b); if (i) return i; if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf'; if (b.subarray(0, 4).toString('hex') === '504b0304') { const e = path.extname(name).slice(1).toLowerCase(); return ['docx', 'xlsx', 'zip'].includes(e) ? e : 'zip'; } return ''; }

export function createFiles(db, dir) {
  mkdirSync(dir, { recursive: true }); const row = (id) => (isId(id) && db.get('SELECT * FROM att_files WHERE id=?', id)) || (() => { throw new HttpError(404, 'NOT_FOUND', '没有这个文件'); })();
  const view = (f) => ({ id: f.id, ref: [f.ref_kind, f.ref_id], name: f.original, size: f.size, tag: f.tag, type: f.file.split('.').pop(), image: /\.(jpg|png|webp|gif)$/.test(f.file), who: f.who, at: f.created_at }), may = (f, boss) => boss || SHOWN.includes(f.tag);
  return {
    dir,
    async add(buf, { kind, ref, name = '', tag = 'other', who = '', boss = false }) {
      if (!Object.hasOwn(KINDS, kind) || !isId(ref) || !db.get(`SELECT 1 FROM ${KINDS[kind]} WHERE id=?`, ref)) throw bad('先把单子存好，再传文件'); if (!Object.hasOwn(TAGS, tag)) throw bad('文件类型不正确'); if (!boss && !SHOWN.includes(tag)) throw new HttpError(403, 'FORBIDDEN', '你的账号只能传设计稿和打样照');
      const ext = sniff(buf, name); if (!ext) throw bad('能传图片、PDF、Word、Excel 和 zip'); if (db.get('SELECT COUNT(*) AS n FROM att_files WHERE ref_kind=? AND ref_id=?', kind, ref).n >= 200) throw bad('这张单挂的文件太多了');
      const file = `${createHash('sha256').update(buf).digest('hex').slice(0, 32)}.${ext}`, tmp = path.join(dir, `.${randomBytes(6).toString('hex')}.tmp`); try { await writeFile(tmp, buf); await rename(tmp, path.join(dir, file)); } catch (e) { await rm(tmp, { force: true }); throw e; }
      return view(row(Number(db.run('INSERT INTO att_files(ref_kind,ref_id,file,original,size,tag,who,created_at) VALUES(?,?,?,?,?,?,?,?)', kind, ref, file, String(name).replace(/[\u0000-\u001f]/g, '').slice(0, 190), buf.length, tag, who, Date.now()).lastInsertRowid)));
    },
    list: (kind, ref, boss) => db.all('SELECT * FROM att_files WHERE ref_kind=? AND ref_id=? ORDER BY id DESC', kind, ref).filter((f) => may(f, boss)).map(view),
    async send(req, res, id, boss) {
      const f = row(id); if (!may(f, boss)) throw new HttpError(403, 'FORBIDDEN', '你的账号看不了这个文件'); const at = path.join(dir, f.file), st = await stat(at).catch(() => null); if (!st) throw new HttpError(404, 'NOT_FOUND', '文件不见了'); const ext = f.file.split('.').pop(), show = /^(jpg|png|webp|gif|pdf)$/.test(ext), nm = f.original || f.file;
      res.writeHead(200, { 'Content-Type': TYPES[ext], 'Content-Length': st.size, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename="file.${ext}"; filename*=UTF-8''${encodeURIComponent(nm)}` }); const s = createReadStream(at); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
    },
    read: async (id) => { const f = row(id); return { buf: await readFile(path.join(dir, f.file)), name: f.original, tag: f.tag, image: view(f).image }; },
    /** 单子上拿掉；没有别的单子用着，文件才真的删 */
    async drop(id, boss) { const f = row(id); if (!may(f, boss)) throw new HttpError(403, 'FORBIDDEN', '你的账号不能删这个文件'); db.run('DELETE FROM att_files WHERE id=?', id); if (!db.get('SELECT 1 FROM att_files WHERE file=? LIMIT 1', f.file)) await rm(path.join(dir, f.file), { force: true }); return view(f); },
  };
}
