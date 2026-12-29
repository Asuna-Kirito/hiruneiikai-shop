/* 安装包里可以带一张首屏图（art/home.webp）。第一次启动时放进图片库、设成首屏；只放一次，之后在后台删了、换了都不会再冒出来 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sniffImage } from './media.js';

export function placeArt(db, settings, dataDir, file) {
  if (!file || !existsSync(file) || db.get("SELECT 1 FROM meta WHERE k='art'")) return false;
  const buf = readFileSync(file), ext = sniffImage(buf), site = settings.getSite(), use = ext && !site.slides.length;
  if (use) {
    const name = createHash('sha256').update(buf).digest('hex').slice(0, 32) + '.' + ext; writeFileSync(path.join(dataDir, 'uploads', name), buf);
    db.run('INSERT INTO media(name,original,size,created_at) VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET created_at=excluded.created_at', name, '首屏图', buf.length, Date.now());
    settings.saveSite({ ...site, slides: [{ image: '/uploads/' + name, x: 55 }] });
  }
  db.run("INSERT INTO meta(k,v) VALUES('art','1') ON CONFLICT(k) DO UPDATE SET v=excluded.v");
  return !!use;
}
