/* 主页、关注、规则、邮箱、图片、反馈、服务器状态 */
import { readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { bad, HttpError, readBody, readJson } from '../lib/http.js';
import { ipText } from '../domain/guard.js';
import { sameVersion } from './admin-goods.js';
import { email as checkEmail } from '../lib/validate.js';
import { known } from '../domain/glossary.js';
import { PRIVACY } from '../domain/privacy.js';
import { PRI } from '../mail/mailer.js';
import { replyMail } from '../mail/templates.js';

const BIG = 512 * 1024;
export function adminSiteRoutes({ r, settings, media, feedback, mailer, live, audit, adm, pub, db, limiter, dataDir, backupDir, health, vitals, faults, guard, folders, about }) {
  r.add('GET', '/api/admin/stream', ({ req, res }) => { res.uid = req.user.id; res.sid = req.user.session; adm.connect(req, res); adm.emitSoon('people', 1500); res.on('close', () => adm.emitSoon('people', 1500)); }, 'staff'); // 谁上线、离开，账号页跟着变
  const seen = () => Object.fromEntries(['site', 'follow', 'rules', 'tr', 'poster'].map((k) => [k, settings.rev(k)])), same = (b, k, action) => sameVersion(db, b.seen, settings.rev(k), [action]);
  r.add('GET', '/api/admin/settings', () => ({ site: settings.getSite(), follow: settings.getFollow(), rules: settings.getRules(), poster: settings.getPoster(), pause: settings.getPause(), mail: settings.getMail().on, maint: settings.getMaint(), img: settings.getImg(), privacy: PRIVACY, feedback: feedback.open(), seen: seen() }));
  r.add('PUT', '/api/admin/site', async ({ req }) => { const b = await readJson(req, BIG); same(b, 'site', '发布主页'); const site = settings.saveSite(b); live.siteChanged(); audit(req, '发布主页'); return { site, seen: settings.rev('site') }; });
  r.add('PUT', '/api/admin/accepting', async ({ req }) => { const b = await readJson(req), on = b.on; settings.setAccepting(b); live.siteChanged(); const p = settings.getPause(); audit(req, on ? '开始接单' : '暂停接单', on ? '全部' : ['全部', p.text].filter(Boolean).join('：')); return { ok: true, on, pause: p }; });
  r.add('PUT', '/api/admin/follow', async ({ req }) => { const b = await readJson(req); same(b, 'follow', '修改关注链接'); const follow = settings.saveFollow(b); live.siteChanged(); audit(req, '修改关注链接'); return { follow, seen: settings.rev('follow') }; });
  r.add('PUT', '/api/admin/poster', async ({ req }) => { const b = await readJson(req); same(b, 'poster', '修改摊位海报'); const poster = settings.savePoster(b); audit(req, '修改摊位海报'); return { poster, seen: settings.rev('poster') }; });
  r.add('PUT', '/api/admin/rules', async ({ req }) => { const b = await readJson(req); same(b, 'rules', '修改下单规则'); const rules = settings.saveRules(b); live.siteChanged(); audit(req, '修改下单规则'); return { rules, seen: settings.rev('rules') }; });

  /** 一键维护：开着时顾客只看得到维护页，后台和已登录的人照常 */
  r.add('PUT', '/api/admin/maintenance', async ({ req }) => { const was = settings.getMaint(), maint = settings.setMaint(await readJson(req)); live.siteChanged(); if (was.on !== maint.on) audit(req, maint.on ? '开始维护' : '结束维护', maint.on ? maint.text : ''); return { maint }; }, 'super'); // 全站打不开的事，只有超级管理员能做

  const autoView = () => { const { key, ...a } = settings.getAuto(); return { ...a, hasKey: !!key }; };
  r.add('GET', '/api/admin/tr', () => {
    const strings = live.strings(), dict = {};
    for (const s of strings) { const k = known(s); if (k) dict[s] = k; }
    return { strings, dict, tr: settings.getTr(), machine: settings.autoTr(), auto: { ready: !!settings.getAuto().kind, ...live.auto.state }, seen: settings.rev('tr') };
  });
  r.add('PATCH', '/api/admin/tr', async ({ req }) => { const b = await readJson(req, 4 * 1024 * 1024), tr = settings.mergeTr(b, b.machine === true); live.siteChanged(); if (b.machine !== true) audit(req, '修改翻译'); return { tr, machine: settings.autoTr() }; });
  r.add('POST', '/api/admin/tr/auto', async () => ({ auto: await live.auto.run() }));
  r.add('GET', '/api/admin/tr/auto', () => ({ auto: live.auto.state }));
  r.add('GET', '/api/admin/translator', () => ({ translator: autoView() }), 'super');
  r.add('PUT', '/api/admin/translator', async ({ req }) => { settings.saveAuto(await readJson(req)); audit(req, '修改翻译接口'); return { translator: autoView() }; }, 'super');
  r.add('PUT', '/api/admin/tr', async ({ req }) => { const b = await readJson(req, 4 * 1024 * 1024); same(b, 'tr', '修改翻译'); const tr = settings.saveTr(b); live.siteChanged(); audit(req, '修改翻译'); return { tr, seen: settings.rev('tr') }; });

  const mailView = () => { const { pass, ...m } = settings.getMail(); return { mail: { ...m, hasPass: !!pass }, status: mailer.status() }; }; // 密码只写不读
  r.add('GET', '/api/admin/mail', mailView, 'super');
  r.add('PUT', '/api/admin/mail', async ({ req }) => { settings.saveMail(await readJson(req)); live.siteChanged(); mailer.kick(); audit(req, '修改邮箱设置'); return mailView(); }, 'super');
  r.add('POST', '/api/admin/mail/test', async ({ req }) => {
    limiter.take('mail-test:' + req.user.id, 10, 600000);
    const b = await readJson(req), to = checkEmail(b.to), from = b.reply === true ? settings.getMail().replyFrom : '';
    if (!settings.getMail().host) throw new HttpError(400, 'BAD_REQUEST', '先填好服务器地址并保存');
    try { await mailer.test(to, from); } catch (e) { throw new HttpError(502, 'MAIL_FAILED', e.message); }
    return { ok: true };
  }, 'super');

  r.add('PUT', '/api/admin/image-options', async ({ req }) => { const img = settings.saveImg(await readJson(req)); audit(req, img.keep ? '改为保留原图' : '改为自动压缩'); return { img }; });
  r.add('POST', '/api/admin/upload', async ({ req, query }) => ({ url: await media.add(await readBody(req, 25 * 1024 * 1024), query.get('name') || '', Number(query.get('folder')) || 0) }));
  r.add('POST', '/api/admin/upload/:name/thumb', async ({ req, params, query }) => { await media.addThumb(params.name, await readBody(req, 1024 * 1024), query.get('size')); return { ok: true }; });
  r.add('GET', '/api/admin/media', ({ query }) => media.list({ before: query.get('before') || '', folder: query.get('folder') === null ? null : Number(query.get('folder')) || 0, q: query.get('q') || '' }));
  r.add('POST', '/api/admin/media/move', async ({ req }) => { const { names, folder } = await readJson(req, BIG); media.move(names, folder); return folders.list(); });
  r.add('PATCH', '/api/admin/media/:name', async ({ req, params }) => { media.rename(params.name, (await readJson(req)).original); return { ok: true }; });
  r.add('GET', '/api/admin/folders', () => folders.list());
  r.add('POST', '/api/admin/folders', async ({ req }) => { const folder = folders.save(null, await readJson(req)); return { folder, ...folders.list() }; });
  r.add('PATCH', '/api/admin/folders/:id', async ({ req, params }) => { const folder = folders.save(Number(params.id), await readJson(req)); return { folder, ...folders.list() }; });
  r.add('DELETE', '/api/admin/folders/:id', ({ params }) => { folders.remove(Number(params.id)); return folders.list(); });
  r.add('DELETE', '/api/admin/media/:name', async ({ params }) => { await media.remove(params.name); return { ok: true }; });

  r.add('GET', '/api/admin/feedback', ({ query }) => { const m = settings.getMail(); return { feedback: feedback.list(query.get('done') === '1'), open: feedback.open(), mail: { on: m.on, from: m.replyFrom || m.from, back: m.notify || m.replyFrom, error: m.on ? mailer.status().lastError : '' } }; });
  r.add('PATCH', '/api/admin/feedback/:id', async ({ req, params }) => { feedback.setDone(Number(params.id), (await readJson(req)).done === true); return { open: feedback.open() }; });
  r.add('DELETE', '/api/admin/feedback/:id', ({ params }) => { feedback.remove(Number(params.id)); return { open: feedback.open() }; });

  /** 在后台写回信，从网站发出去。对方再回，会回到设置里填的那个接收邮箱 */
  r.add('POST', '/api/admin/feedback/:id/reply', async ({ req, params }) => {
    const said = await readJson(req), { notify, replyFrom } = settings.getMail(), back = notify || replyFrom;
    limiter.take('reply:' + req.user.id, 60, 3600e3);
    const f = feedback.reply(Number(params.id), said, req.user.username, (x, to, said, lang, ref) => mailer.queue(to, replyMail(x, said, mailer.who(live.translator(lang)), lang, !!back), { pri: PRI.notice, sender: replyFrom, replyTo: back, ref }));
    audit(req, '回复反馈', [...f.body].slice(0, 40).join('')); adm.emit('feedback');
    return { open: feedback.open() };
  });

  /* ---------- 封禁 ---------- */
  r.add('GET', '/api/admin/bans', ({ query, ip }) => ({ ...guard.list({ ip: String(query.get('ip') || '').slice(0, 60), before: Number(query.get('before')) || undefined }), busy: guard.busy(), allow: guard.allow(), mine: ipText(ip), conf: guard.conf() }));
  r.add('PUT', '/api/admin/bans/conf', async ({ req }) => { const conf = guard.setConf(await readJson(req)); audit(req, '改封禁时长', `扫漏洞 ${conf.scan / 60} 小时，其他 ${conf.other} 分钟，公开名单${conf.lists ? '开' : '关'}`); return { conf }; });
  r.add('POST', '/api/admin/bans/allow', async ({ req }) => { const b = await readJson(req), x = guard.allowAdd(b.ip, String(b.note || '').replace(/\s+/g, ' ').trim().slice(0, 40), req.user.username); audit(req, '加 IP 白名单', x); return { ok: true }; });
  r.add('POST', '/api/admin/bans/allow/drop', async ({ req }) => { const { ip } = await readJson(req); if (guard.allowDrop(ip)) audit(req, '移出 IP 白名单', String(ip)); return { ok: true }; });
  r.add('POST', '/api/admin/bans', async ({ req, ip }) => {
    const b = await readJson(req), hours = Number(b.hours);
    if (![0, 1, 24, 168, 720].includes(hours)) throw bad('封多久不正确');
    const key = guard.ban(b.ip, hours, String(b.reason || '').replace(/\s+/g, ' ').trim().slice(0, 100), req.user.username, ip);
    audit(req, '封禁 IP', ipText(key)); return { ok: true };
  });
  r.add('DELETE', '/api/admin/bans/:id', ({ req, params }) => {
    const key = guard.find(Number(params.id)); if (!key) throw new HttpError(404, 'NOT_FOUND', '没有这条记录');
    if (guard.end(key, req.user.username)) audit(req, '解封 IP', ipText(key));
    return { ok: true };
  });

  r.add('GET', '/api/admin/system', async () => {
    const size = (f) => stat(f).then((x) => x.size, () => 0);
    const disk = await statfs(dataDir).catch(() => null);
    const last = (await readdir(backupDir).catch(() => [])).filter((d) => /^\d{4}-/.test(d)).sort().at(-1) || '';
    return {
      ...about(), uptime: Math.round(process.uptime()), checked: Number(db.get("SELECT v FROM meta WHERE k='checked'")?.v || 0), check: db.get("SELECT v FROM meta WHERE k='check'")?.v || '', ...(({ rss, cpu, lag }) => ({ memory: rss, cpu, lagMs: lag }))(vitals.now()), trend: vitals.trend(), faults: faults.recent(7 * 864e5),
      db: db.kind, dbSize: db.size ? db.size() : (await size(path.join(dataDir, 'shop.db'))) + (await size(path.join(dataDir, 'shop.db-wal'))),
      diskFree: disk ? disk.bavail * disk.bsize : null, orders: db.get('SELECT COUNT(*) n FROM orders').n, online: pub.clients.size, healthy: health.ok, backup: last, mail: mailer.ready() ? mailer.status() : null,
    };
  });
}
