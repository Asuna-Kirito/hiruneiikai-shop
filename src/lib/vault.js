/* 后台里填的密码、密钥：加密以后才进数据库。
   钥匙是数据目录里的 secret.key，不进数据库，也不进备份包和导出包：别人只拿到数据库或备份，读不出密码。
   换了服务器钥匙就不一样了，以前的解不开，当作没填，提示重新填一次，网站照常能开 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MARK = 'enc1:';
export const isSealed = (v) => typeof v === 'string' && v.startsWith(MARK);

function loadKey(file) {
  if (existsSync(file)) {
    const k = Buffer.from(readFileSync(file, 'utf8').trim(), 'base64url');
    if (k.length === 32) return k;
    renameSync(file, `${file}.bad-${Date.now()}`); // 写坏了的留着，另外生成一把
  }
  const k = randomBytes(32), tmp = `${file}.tmp`;
  writeFileSync(tmp, k.toString('base64url') + '\n', { mode: 0o600 }); renameSync(tmp, file); // 写完整了才改名，断电不会留下半把
  try { chmodSync(file, 0o600); } catch { /* Windows 没有这种权限 */ }
  return k;
}

export function createVault(dir) {
  const key = loadKey(path.join(dir, 'secret.key'));
  return {
    /** what 写明是哪一项：把邮箱密码那串挪到别的格子里是解不开的 */
    seal(text, what) {
      if (!text) return '';
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(what));
      const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
      return MARK + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
    },
    /** 解不开返回 ''。以前没加密的原样返回 */
    open(v, what) {
      if (!v || !isSealed(v)) return v || '';
      try {
        const b = Buffer.from(v.slice(MARK.length), 'base64url'), d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAAD(Buffer.from(what)); d.setAuthTag(b.subarray(12, 28));
        return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
      } catch { return ''; }
    },
    /** 存着、但是用现在这把钥匙解不开：要提示重新填 */
    lost(v, what) { return isSealed(v) && !this.open(v, what); },
  };
}
