/* 同一套测试在两种数据库上跑。平时用 SQLite；设了 TEST_DB_URL（例如 mariadb://root:密码@127.0.0.1:3306/）就用 MariaDB，每个测试一个库，跑完删掉 */
import { createHash } from 'node:crypto';
export const MARIA = process.env.TEST_DB_URL || '';
export const dbUrl = (dir) => { if (!MARIA) return ''; const u = new URL(MARIA); u.pathname = '/t' + createHash('sha1').update(dir).digest('hex').slice(0, 10); return u.href; };
export async function dropDb(dir) { if (!MARIA) return; const { connect } = await import('../src/db/transfer.js'), c = await connect(MARIA), b = new URL(dbUrl(dir)).pathname.slice(1); for (const { s } of await c.query('SELECT SCHEMA_NAME AS s FROM information_schema.SCHEMATA')) if (s.startsWith(b + '_')) await c.query('DROP DATABASE ' + s); await c.end(); }
