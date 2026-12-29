/* 版本信息，显示在后台「数据 → 服务器」。只经过要登录的接口给出去 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function createAbout(root, db) {
  const read = (f) => { try { return readFileSync(path.join(root, f), 'utf8').trim(); } catch { return ''; } };
  const v = read('VERSION'), version = /^\d[\w.+-]{1,60}$/.test(v) ? v : ''; // 启动时读一次：显示的是正在跑的这一版。从源码直接跑的没有
  return () => {
    const m = existsSync('/.dockerenv') ? 'docker' : read('.mode'); // .mode 是 deploy.sh 装完写的，容器里看不到它
    return { version, mode: ['host', 'docker'].includes(m) ? m : '', node: process.version, schema: Number(db.kind === 'mariadb' ? db.get("SELECT v FROM meta WHERE k='schema'")?.v : db.get('PRAGMA user_version').user_version) || 0 };
  };
}
