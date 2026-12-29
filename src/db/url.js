/* 数据库地址。DB_URL 留空就用 SQLite；密码可以单独放在文件里（DB_PASSWORD_FILE），Docker 里就是这么用的 */
import { readFileSync } from 'node:fs';
export function dbUrl(env = process.env) {
  if (!env.DB_URL) return '';
  const u = new URL(env.DB_URL); if (env.DB_PASSWORD_FILE && !u.password) u.password = encodeURIComponent(readFileSync(env.DB_PASSWORD_FILE, 'utf8').trim());
  return u.href;
}
