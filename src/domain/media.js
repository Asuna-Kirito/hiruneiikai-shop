import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bad, HttpError } from '../lib/http.js';
import { text } from '../lib/validate.js';

/** 用文件头判断真实类型，不信任扩展名和 Content-Type。不收 SVG（可内嵌脚本） */
export function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1'))) return 'gif';
  return null;
}

export function createMedia(db, dir, settings, posts, folders) {
  let erpUses = () => ''; // 经营后台的货品、企划有没有在用，由 app.js 接上
  mkdirSync(dir, { recursive: true });
  const exists = (name) => !!db.get('SELECT 1 FROM media WHERE name=?', name);
  /** 先写临时文件再改名：写到一半断电或磁盘满，不会留下半张图 */
  async function write(name, buf) {
    const tmp = path.join(dir, `.${randomBytes(6).toString('hex')}.tmp`);
    try { await writeFile(tmp, buf); await rename(tmp, path.join(dir, name)); } catch (e) { await rm(tmp, { force: true }); throw e; }
  }
  return {
    dir, link(fn) { erpUses = fn; },
    async add(buf, original, folder = 0) {
      if (folder) folders.must(folder);
      const ext = sniffImage(buf);
      if (!ext) throw bad('只支持 JPG、PNG、WebP、GIF 图片');
      const name = createHash('sha256').update(buf).digest('hex').slice(0, 32) + '.' + ext;
      await write(name, buf);
      // 同一张图再传一次：排到最前面；这次指定了文件夹就挪过去，没指定就留在原来的地方
      const at = Date.now();
      if (exists(name)) db.run('UPDATE media SET created_at=?, folder=CASE WHEN ?>0 THEN ? ELSE folder END WHERE name=?', at, folder, folder, name);
      else db.run('INSERT INTO media(name,original,size,folder,created_at) VALUES(?,?,?,?,?)', name, original.slice(0, 200), buf.length, folder, at);
      return '/uploads/' + name;
    },
    /** 缩略图由后台页面在浏览器里生成后一起上传，服务器不装图像库 */
    async addThumb(name, buf, size = 's') {
      if (!exists(name)) throw new HttpError(404, 'NOT_FOUND', '原图不存在');
      if (!sniffImage(buf)) throw bad('缩略图格式不正确');
      await write(name + ({ xs: '.xs', m: '.mid' }[size] || '.thumb'), buf);
    },
    /** folder：编号只看这一层，0 是没分类的，不给就是全部。q 按文件名、或者用到它的商品名找。before 是上一页最后一张的“时间_名字” */
    list({ before = '', folder = null, q = '' } = {}) {
      const [, at, last] = /^(\d+)_([\w.]+)$/.exec(before) || [, Number.MAX_SAFE_INTEGER, ''], where = ['(created_at<? OR (created_at=? AND name>?))'], args = [Number(at), Number(at), last || '~'];
      if (folder !== null) { where.push('folder=?'); args.push(folder); }
      const word = q.trim().slice(0, 60);
      if (word) {
        const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`, names = db.all("SELECT images FROM products WHERE status<>'deleted' AND name LIKE ? ESCAPE '\\' LIMIT 50", like).flatMap((p) => JSON.parse(p.images)).map((u) => u.split('/').pop()).slice(0, 400);
        where.push(`(original LIKE ? ESCAPE '\\'${names.length ? ` OR name IN (${names.map(() => '?').join(',')})` : ''})`); args.push(like, ...names);
      }
      const rows = db.all(`SELECT name, original, size, folder, created_at AS createdAt FROM media WHERE ${where.join(' AND ')} ORDER BY created_at DESC, name LIMIT 121`, ...args);
      return { media: rows.slice(0, 120).map((m) => ({ ...m, url: '/uploads/' + m.name })), hasMore: rows.length > 120 };
    },
    rename(name, original) { if (!exists(name)) throw new HttpError(404, 'NOT_FOUND', '图片不存在'); db.run('UPDATE media SET original=? WHERE name=?', text(original, '名字', 100, { required: true }), name); },
    move(names, folder) {
      if (!Array.isArray(names) || !names.length || names.length > 1000 || !names.every((n) => typeof n === 'string')) throw bad('没有选图');
      if (folder !== 0) folders.must(folder);
      db.tx(() => { for (const n of names) db.run('UPDATE media SET folder=? WHERE name=?', folder, n); });
    },
    async remove(name) {
      if (!exists(name)) throw new HttpError(404, 'NOT_FOUND', '图片不存在');
      const url = '/uploads/' + name;
      if (JSON.stringify([settings.getSite(), settings.getFollow(), settings.getPoster(), settings.getPostTpl()]).includes(url) || posts.uses(url) || db.get("SELECT 1 FROM products WHERE status<>'deleted' AND instr(images, ?)", url) || db.get("SELECT 1 FROM skus k JOIN products p ON p.id=k.product_id WHERE k.deleted=0 AND p.status<>'deleted' AND k.image=?", url)) {
        const p = db.get("SELECT p.name FROM products p WHERE p.status<>'deleted' AND (instr(p.images, ?) OR EXISTS (SELECT 1 FROM skus k WHERE k.product_id=p.id AND k.deleted=0 AND k.image=?)) LIMIT 1", url, url);
        throw new HttpError(409, 'IN_USE', p ? `商品「${p.name}」正在用` : posts.uses(url) ? '有公告正在用' : '主页或设置里正在用');
      }
      const mine = erpUses(url); if (mine) throw new HttpError(409, 'IN_USE', mine);
      db.run('DELETE FROM media WHERE name=?', name);
      await Promise.all([name, name + '.thumb', name + '.xs', name + '.mid'].map((f) => rm(path.join(dir, f), { force: true })));
    },
  };
}
