/* 备份传出去之前先加密（AES-256-GCM），一边读一边写，几个 GB 也不占内存。
   文件开头 5 个字节 HBK1\n，接着 12 字节随机数、密文、最后 16 字节校验。没有恢复码谁也打不开 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('HBK1\n'), ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const check = (b) => createHash('sha256').update('hbk').update(b).digest()[0];
/** 恢复码：32 个字节写成好抄的字母数字，最后带一位校验，抄错一个字能发现 */
export function toCode(key) {
  const b = Buffer.concat([key, Buffer.from([check(key)])]); let bits = 0, n = 0, out = '';
  for (const x of b) { bits = (bits << 8) | x; n += 8; while (n >= 5) { n -= 5; out += ABC[(bits >> n) & 31]; } bits &= (1 << n) - 1; }
  if (n) out += ABC[(bits << (5 - n)) & 31];
  return out.replace(/(.{6})(?=.)/g, '$1-');
}
export function fromCode(code) {
  const s = String(code || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'), out = []; let bits = 0, n = 0;
  for (const c of s) { const v = ABC.indexOf(c); if (v < 0) return null; bits = (bits << 5) | v; n += 5; if (n >= 8) { n -= 8; out.push((bits >> n) & 255); } bits &= (1 << n) - 1; }
  const b = Buffer.from(out), key = b.subarray(0, 32); return b.length === 33 && check(key) === b[32] ? Buffer.from(key) : null;
}
export async function sealFile(from, to, key, zip = null) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); let first = true;
  const wrap = new Transform({ transform(x, _, ok) { if (first) { first = false; this.push(Buffer.concat([MAGIC, iv])); } ok(null, x); }, flush(ok) { if (first) this.push(Buffer.concat([MAGIC, iv])); this.push(c.getAuthTag()); ok(); } });
  try { await pipeline(createReadStream(from), ...(zip ? [zip] : []), c, wrap, createWriteStream(to)); } catch (e) { await rm(to, { force: true }); throw e; }
}
export async function openFile(from, to, key, unzip = null) {
  const f = await open(from), { size } = await f.stat(), head = Buffer.alloc(17), tag = Buffer.alloc(16);
  try { if (size < 33) throw new Error('备份文件不完整'); await f.read(head, 0, 17, 0); await f.read(tag, 0, 16, size - 16); } finally { await f.close(); }
  if (!head.subarray(0, 5).equals(MAGIC)) throw new Error('这不是加密的备份文件');
  const d = createDecipheriv('aes-256-gcm', key, head.subarray(5)); d.setAuthTag(tag);
  const body = size > 33 ? createReadStream(from, { start: 17, end: size - 17 }) : (async function* () {})();
  try { await pipeline(body, d, ...(unzip ? [unzip] : []), createWriteStream(to)); } catch (e) { await rm(to, { force: true }); throw new Error(/auth|unable/i.test(e.message) ? '恢复码不对，或者文件坏了' : e.message); }
}
