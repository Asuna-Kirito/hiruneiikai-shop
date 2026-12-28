import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies, HttpError } from './http.js';

const TTL = 7 * 864e5;
const sha = (s) => createHash('sha256').update(s).digest();

export function createAuth(db, { user, password }) {
  // 密码参与令牌哈希：改密码后旧登录自动失效
  const tokenHash = (t) => sha(`${t}\n${user}\n${password}`).toString('hex');
  return {
    login(u, p) {
      const okU = timingSafeEqual(sha(String(u ?? '')), sha(user));
      const okP = timingSafeEqual(sha(String(p ?? '')), sha(password));
      if (!okU || !okP) return null;
      const token = randomBytes(32).toString('base64url');
      db.run('DELETE FROM sessions WHERE expires_at<?', Date.now());
      db.run('INSERT INTO sessions(token_hash,expires_at) VALUES(?,?)', tokenHash(token), Date.now() + TTL);
      return token;
    },
    check(req) {
      const t = cookies(req).sid;
      return !!t && !!db.get('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?', tokenHash(t), Date.now());
    },
    require(req) {
      if (!this.check(req)) throw new HttpError(401, 'UNAUTHORIZED', '请先登录');
    },
    logout(req) {
      const t = cookies(req).sid;
      if (t) db.run('DELETE FROM sessions WHERE token_hash=?', tokenHash(t));
    },
    cookie: (token, secure) =>
      `sid=${token || ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? TTL / 1000 : 0}${secure ? '; Secure' : ''}`,
  };
}
