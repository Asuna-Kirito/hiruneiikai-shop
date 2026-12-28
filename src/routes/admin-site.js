/* 主页、关注、规则、邮箱、图片、反馈、服务器状态 */
import { readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { HttpError, readBody, readJson } from '../lib/http.js';
import { sameVersion } from './admin-goods.js';
import { email as checkEmail } from '../lib/validate.js';

const BIG = 512 * 1024;
export function adminSiteRoutes({ r, settings, media, feedback, mailer, live, audit, adm, pub, db, limiter, dataDir, root, health, lag }) {
  r.add('GET', '/api/admin/stream', ({ req, res }) => adm.connect(req, res), 'staff');
  const seen = () => Object.fromEntries(['site', 'follow', 'rules', 'tr'].map((k) => [k, settings.rev(k)])), same = (b, k, action) => sameVersion(db, b.seen, settings.rev(k), [action]);
  r.add('GET', '/api/admin/settings', () => ({ site: settings.getSite(), follow: settings.getFollow(), rules: settings.getRules(), mail: settings.getMail().on, feedback: feedback.open(), seen: seen() }));
  r.add('PUT', '/api/admin/site', async ({ req }) => { const b = await readJson(req, BIG); same(b, 'site', '发布主页'); const site = settings.saveSite(b); live.siteChanged(); audit(req, '发布主页'); return { site, seen: settings.rev('site') }; });
  r.add('PUT', '/api/admin/accepting', async ({ req }) => { const { on } = await readJson(req); settings.setAccepting(on); live.siteChanged(); audit(req, on ? '开始接单' : '暂停接单', '全部'); return { ok: true }; });
  r.add('PUT', '/api/admin/follow', async ({ req }) => { const b = await readJson(req); same(b, 'follow', '修改关注链接'); const follow = settings.saveFollow(b); live.siteChanged(); audit(req, '修改关注链接'); return { follow, seen: settings.rev('follow') }; });
  r.add('PUT', '/api/admin/rules', async ({ req }) => { const b = await readJson(req); same(b, 'rules', '修改下单规则'); const rules = settings.saveRules(b); live.siteChanged(); audit(req, '修改下单规则'); return { rules, seen: settings.rev('rules') }; });

  r.add('GET', '/api/admin/tr', () => ({ strings: live.strings(), tr: settings.getTr(), seen: settings.rev('tr') }));
  r.add('PUT', '/api/admin/tr', async ({ req }) => { const b = await readJson(req, 4 * 1024 * 1024); same(b, 'tr', '修改翻译'); const tr = settings.saveTr(b); live.siteChanged(); audit(req, '修改翻译'); return { tr, seen: settings.rev('tr') }; });

  const mailView = () => { const { pass, ...m } = settings.getMail(); return { mail: { ...m, hasPass: !!pass }, status: mailer.status() }; }; // 密码只写不读
  r.add('GET', '/api/admin/mail', mailView, 'super');
  r.add('PUT', '/api/admin/mail', async ({ req }) => { settings.saveMail(await readJson(req)); live.siteChanged(); mailer.kick(); audit(req, '修改邮箱设置'); return mailView(); }, 'super');
  r.add('POST', '/api/admin/mail/test', async ({ req }) => {
    limiter.take('mail-test:' + req.user.id, 10, 600000);
    const to = checkEmail((await readJson(req)).to);
    if (!settings.getMail().host) throw new HttpError(400, 'BAD_REQUEST', '先填好服务器地址并保存');
    try { await mailer.test(to); } catch (e) { throw new HttpError(502, 'MAIL_FAILED', e.message); }
    return { ok: true };
  }, 'super');

  r.add('POST', '/api/admin/upload', async ({ req, query }) => ({ url: await media.add(await readBody(req, 8 * 1024 * 1024), query.get('name') || '') }));
  r.add('POST', '/api/admin/upload/:name/thumb', async ({ req, params, query }) => { await media.addThumb(params.name, await readBody(req, 1024 * 1024), query.get('size') === 'xs'); return { ok: true }; });
  r.add('GET', '/api/admin/media', ({ query }) => media.list(Number(query.get('before'))));
  r.add('DELETE', '/api/admin/media/:name', async ({ params }) => { await media.remove(params.name); return { ok: true }; });

  r.add('GET', '/api/admin/feedback', ({ query }) => ({ feedback: feedback.list(query.get('done') === '1'), open: feedback.open() }));
  r.add('PATCH', '/api/admin/feedback/:id', async ({ req, params }) => { feedback.setDone(Number(params.id), (await readJson(req)).done === true); return { open: feedback.open() }; });
  r.add('DELETE', '/api/admin/feedback/:id', ({ params }) => { feedback.remove(Number(params.id)); return { open: feedback.open() }; });

  r.add('GET', '/api/admin/system', async () => {
    const size = (f) => stat(f).then((x) => x.size, () => 0);
    const disk = await statfs(dataDir).catch(() => null);
    const last = (await readdir(path.join(root, 'backups')).catch(() => [])).filter((d) => /^\d{4}-/.test(d)).sort().at(-1) || '';
    return {
      uptime: Math.round(process.uptime()), node: process.version, memory: process.memoryUsage().rss, lagMs: Math.round(lag.percentile(99) / 1e4) / 100,
      dbSize: (await size(path.join(dataDir, 'shop.db'))) + (await size(path.join(dataDir, 'shop.db-wal'))),
      diskFree: disk ? disk.bavail * disk.bsize : null, orders: db.get('SELECT COUNT(*) n FROM orders').n, online: pub.clients.size, healthy: health.ok, backup: last, mail: mailer.ready() ? mailer.status() : null,
    };
  });
}
