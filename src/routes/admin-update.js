/* 在后台更新网站。网站没有权限动系统，只在 data 里放一个空标记，系统里的 shop-web-update 服务看到了去跑固定的更新命令，见 deploy/web-update.sh。
   只有超级管理员能用，开始前要再输一次密码 */
import { existsSync } from 'node:fs';
import { open, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HttpError, readJson } from '../lib/http.js';

const LATEST = 'https://api.github.com/repos/Asuna-Kirito/hiruneiikai-shop/releases/latest', TAIL = 60000, STUCK = 30 * 60000;
const plain = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''), okVer = (v) => (/^\d[\w.+-]{1,60}$/.test(v) ? v : '');

export function adminUpdateRoutes({ r, users, audit, limiter, dataDir, about, updateDir, fetcher = fetch }) {
  const file = (n) => path.join(updateDir, n), able = () => existsSync(file('ready'));
  let latest = null, asked = 0; // asked：刚点过，系统还没接手
  async function state() {
    let s = { state: '', at: 0, from: '', to: '' };
    try { const j = JSON.parse(await readFile(file('state'), 'utf8')); if (['running', 'ok', 'fail'].includes(j.state)) s = { state: j.state, at: Number(j.at) || 0, from: okVer(String(j.from)), to: okVer(String(j.to)) }; } catch { /* 还没在网页上更新过 */ }
    if (s.state === 'running' && Date.now() - s.at > STUCK) s.state = 'fail'; // 半路断电、重启过
    if (s.at >= asked - 2000) asked = 0; if (asked) s = { state: Date.now() - asked > 20000 ? 'silent' : 'waiting', at: asked, from: '', to: '' };
    return s;
  }
  async function log() {
    let h; try { h = await open(file('log'), 'r'); const { size } = await h.stat(), n = Math.min(size, TAIL), b = Buffer.alloc(n); await h.read(b, 0, n, size - n); return plain(b.toString('utf8')).trim(); } catch { return ''; } finally { await h?.close(); }
  }
  const view = async () => { const s = await state(), a = about(); return { able: able(), docker: a.mode === 'docker', version: a.version, latest, ...s, log: ['running', 'ok', 'fail'].includes(s.state) ? await log() : '' }; };

  r.add('GET', '/api/admin/update', view, 'super');
  /** 去 GitHub 看最新是哪一版。十分钟内不重复问 */
  r.add('POST', '/api/admin/update/check', async () => {
    if (!latest || Date.now() - latest.checked > 6e5) {
      let j; try { const x = await fetcher(LATEST, { headers: { 'User-Agent': 'shop-update', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000), redirect: 'error' }); if (!x.ok) throw new Error(String(x.status)); j = await x.json(); } catch { throw new HttpError(502, 'NO_GITHUB', '连不上 GitHub，过几分钟再试'); }
      const v = okVer(String(j.tag_name || '').replace(/^v/, '')); if (!v) throw new HttpError(502, 'NO_GITHUB', 'GitHub 上没找到发布的版本'); latest = { version: v, notes: plain(String(j.body || '')).slice(0, 8000), checked: Date.now() };
    }
    return view();
  }, 'super');
  r.add('POST', '/api/admin/update', async ({ req }) => {
    const b = await readJson(req); if (!able()) throw new HttpError(501, 'NOT_SUPPORTED', '这台服务器还不能在网页上更新，先在服务器上运行一次 sudo shop-update');
    limiter.take('web-update', 6, 3600e3); await users.confirm(req.user, b.password);
    if (['running', 'waiting'].includes((await state()).state)) throw new HttpError(409, 'BUSY', '已经在更新了');
    audit(req, '更新网站', `从 ${about().version || '未知版本'}`); asked = Date.now(); await writeFile(path.join(dataDir, 'update.req'), '');
    return view();
  }, 'super');
  return { state, log };
}
