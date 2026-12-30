/* 诊断报告：超级管理员在后台看、复制；或者生成一把只读钥匙，让 AI、脚本从 /api/diag 读同一份。钥匙别的什么都碰不到 */
import { bad, HttpError, readJson } from '../lib/http.js';
import { send } from '../lib/send.js';
import { createDiag, createDiagKey } from '../domain/diag.js';

export function diagRoutes(ctx) {
  const { r, db, users, audit, limiter } = ctx, diag = createDiag({ ...ctx, online: () => ctx.pub.clients.size }), key = createDiagKey(db);
  r.add('GET', '/api/admin/diag', async () => ({ text: await diag.text(), key: key.view() }), 'super');
  /** 往外放一条读的路，要再输一次密码 */
  r.add('POST', '/api/admin/diag/key', async ({ req }) => {
    const b = await readJson(req); if (![1, 7, 30, 90].includes(b.days)) throw bad('有效期不正确'); await users.confirm(req.user, b.password);
    const k = key.make(b.days); audit(req, '生成诊断钥匙', `${b.days} 天`); return { secret: k, key: key.view() };
  }, 'super');
  r.add('DELETE', '/api/admin/diag/key', ({ req }) => { key.drop(); audit(req, '作废诊断钥匙'); return { ok: true }; }, 'super');
  /** 钥匙只认请求头，不认网址里带的：网址会留在各处的日志里 */
  r.add('GET', '/api/diag', async ({ req, res, ip }) => {
    limiter.take('diag:' + ip, 20, 60000);
    if (!key.open(/^Bearer (\S{1,100})$/.exec(req.headers.authorization || '')?.[1] || '')) throw new HttpError(401, 'UNAUTHORIZED', '钥匙不对，或者过期了');
    audit({}, '读诊断报告', '用只读钥匙'); send(req, res, 200, 'text/plain; charset=utf-8', await diag.text());
  });
}
