import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { bad, HttpError } from '../lib/http.js';

/** 用文件头判断真实类型，不信任扩展名和 Content-Type。不收 SVG（可内嵌脚本） */
export function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1'))) return 'gif';
  return null;
}

export function createMedia(db, dir, settings, posts) {
  mkdirSync(dir, { recursive: true });
  const exists = (name) => !!db.get('SELECT 1 FROM media WHERE name=?', name);
  /** 先写临时文件再改名：写到一半断电或磁盘满，不会留下半张图 */
  async function write(name, buf) {
    const tmp = path.join(dir, `.${randomBytes(6).toString('hex')}.tmp`);
    try { await writeFile(tmp, buf); await rename(tmp, path.join(dir, name)); } catch (e) { await rm(tmp, { force: true }); throw e; }
  }
  return {
    dir,
    async add(buf, original) {
      const ext = sniffImage(buf);
      if (!ext) throw bad('只支持 JPG、PNG、WebP、GIF 图片');
      const name = createHash('sha256').update(buf).digest('hex').slice(0, 32) + '.' + ext;
      await write(name, buf);
      db.run('INSERT INTO media(name,original,size,created_at) VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET created_at=excluded.created_at', name, original.slice(0, 200), buf.length, Date.now());
      return '/uploads/' + name;
    },
    /** 缩略图由后台页面在浏览器里生成后一起上传，服务器不装图像库 */
    async addThumb(name, buf, size = 's') {
      if (!exists(name)) throw new HttpError(404, 'NOT_FOUND', '原图不存在');
      if (!sniffImage(buf)) throw bad('缩略图格式不正确');
      await write(name + ({ xs: '.xs', m: '.mid' }[size] || '.thumb'), buf);
    },
    list(before) {
      const rows = db.all('SELECT name, original, size, created_at AS createdAt FROM media WHERE created_at<? ORDER BY created_at DESC, name LIMIT 121', before || Number.MAX_SAFE_INTEGER);
      return { media: rows.slice(0, 120).map((m) => ({ ...m, url: '/uploads/' + m.name })), hasMore: rows.length > 120 };
    },
    async remove(name) {
      if (!exists(name)) throw new HttpError(404, 'NOT_FOUND', '图片不存在');
      const url = '/uploads/' + name;
      if (JSON.stringify([settings.getSite(), settings.getFollow(), settings.getPostTpl()]).includes(url) || posts.uses(url) || db.get("SELECT 1 FROM products WHERE status<>'deleted' AND instr(images, ?)", url)) throw new HttpError(409, 'IN_USE', '图片正在使用，先从商品、公告或主页里移除');
      db.run('DELETE FROM media WHERE name=?', name);
      await Promise.all([name, name + '.thumb', name + '.xs', name + '.mid'].map((f) => rm(path.join(dir, f), { force: true })));
    },
  };
}
