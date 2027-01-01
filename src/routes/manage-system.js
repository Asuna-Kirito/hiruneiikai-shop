/* 经营后台接口：总开关、开账、对账、模板、AI 钥匙、异地备份、数据库状态 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { bad, HttpError, readJson } from '../lib/http.js';
import { today } from '../lib/validate.js';
import { fromCode } from '../backup/seal.js';

const BIG = 1024 * 1024, P = '/api/admin/erp', S = 'super';
/** Debian 自己装安全补丁（连 MariaDB 一起）：上次是什么时候装的，要不要重启才生效。Docker 里、别的系统看不到就不写 */
const patched = (dir = process.env.APT_STAMPS || '/var/lib/apt/periodic') => { for (const f of ['upgrade-stamp', 'update-success-stamp', 'update-stamp']) try { return { at: Math.round(statSync(path.join(dir, f)).mtimeMs), reboot: existsSync('/run/reboot-required') }; } catch { /* 没有这个文件 */ } return null; };
export function manageSystemRoutes({ r, erp, live, audit, limiter, settings, far, db, root, users, health, vitals, backups, costs, faults }) {
  const { conf, docs, stock, money, keys, ask } = erp, who = (req) => req.user.name || req.user.username;
  const view = () => { const { keys: _k, cols, tpl, notes, check, ...c } = conf.get(); return { ...c, tips: c.tips.on, active: conf.active(), started: conf.started(), paused: conf.paused(), check: check && { at: check.at, ok: check.ok, n: check.n } }; };
  r.add('GET', P + '/conf', () => ({ conf: view() }), S);
  r.add('PUT', P + '/conf', async ({ req }) => { const b = await readJson(req); if (typeof b.on === 'boolean' && b.on !== conf.get().on) { conf.set({ on: b.on }); audit(req, b.on ? '恢复自动记账' : '暂停自动记账'); if (b.on) { money.ensure(); stock.adopt(); erp.tick(true).catch((e) => faults.add('补记没做完', e.message)); } } else if (b.on === undefined) conf.save(b); live.erpChanged(); return { conf: view() }; }, S);
  /** 开账要填的：每款货、账户。以前填过的成本带进来，没填的就是老货 */
  r.add('GET', P + '/open', () => { const c = conf.get(); if (c.opened) return { opened: c.opened }; stock.adopt(); money.ensure(); const cost = costs(); return db.tx(() => ({ opened: 0, items: db.all("SELECT i.id, i.code, i.name, i.spec, i.image, i.sku_id AS sku, i.owner_id AS owner FROM wh_items i LEFT JOIN skus s ON s.id=i.sku_id LEFT JOIN products p ON p.id=s.product_id WHERE i.off=0 AND i.kind='goods' AND (i.sku_id IS NULL OR (s.deleted=0 AND p.status<>'deleted')) ORDER BY i.name, i.id").map((i) => ({ ...i, cost: cost.get(i.sku)?.unit ?? null })), accounts: money.accounts().filter((a) => a.kind !== 'box') })); }, S);
  r.add('POST', P + '/open', async ({ req }) => { const b = await readJson(req, BIG); db.tx(() => { docs.open(b, who(req)); erp.catchSpends(); }); audit(req, '开账'); live.erpChanged(); erp.check().catch(() => {}); return { conf: view() }; }, S);
  /** 期初数：分几次填都行。第一次填的那一刻开始自动记账 */
  r.add('GET', P + '/begin', () => { money.ensure(); stock.adopt(); return { ...docs.filling(), places: stock.places() }; }, S);
  r.add('POST', P + '/begin', async ({ req }) => { const b = await readJson(req, BIG), first = !conf.started(); docs.fill(b, who(req)); audit(req, '填期初数', `${b.lines?.length || 0} 款，${b.accounts?.length || 0} 个账户${first ? '，开始自动记账' : ''}`); live.erpChanged(); return docs.filling(); }, S);
  /** 什么都还没数也能先开始，数据以后再补 */
  r.add('POST', P + '/begin/now', ({ req }) => { conf.need(); const first = !conf.started(); erp.start(who(req)); if (first) audit(req, '开始自动记账', '数以后再填'); live.erpChanged(); return docs.filling(); }, S);
  r.add('DELETE', P + '/begin/:id', ({ req, params }) => { docs.unfill(Number(params.id), who(req)); audit(req, '撤销期初数', '变回还没填'); live.erpChanged(); return docs.filling(); }, S);
  r.add('GET', P + '/remind', ({ req }) => ask('remind', { boss: req.user.role === 'super' }), 'admin');
  r.add('GET', P + '/paper', () => erp.paper(), S);
  r.add('PUT', P + '/paper', async ({ req }) => { const b = await readJson(req), out = erp.setPaper(b.kind, b.id, b.no === true, who(req)); live.erpChanged(); return out; }, S);
  r.add('DELETE', P + '/open', ({ req }) => { docs.reopen(who(req)); audit(req, '重新开账'); live.erpChanged(); return { conf: view() }; }, S);
  r.add('POST', P + '/check', async ({ req }) => { limiter.take('erp-check:' + req.user.id, 10, 60000); const c = await erp.check(); live.erpChanged(); return { check: c }; }, S);
  r.add('GET', P + '/check', () => ({ check: conf.get().check }), S);
  /** 左下角的状态卡片 */
  r.add('GET', P + '/status', ({ req }) => { const h = health.report(), f = far.state(), v = vitals.now(), c = conf.get(), r2 = settings.getR2(), lost = settings.lostKeys(); return { ok: h.ok, db: { kind: db.kind, ok: h.checks.db === 'ok' }, disk: h.checks.disk === 'ok', check: c.opened ? c.check && { at: c.check.at, ok: c.check.ok, n: c.check.n } : null, active: conf.active(), started: conf.started(), ...(req.user.role === 'super' && { rss: v.rss, backup: { on: r2.on, last: f.last || 0, error: f.error || f.tryError || '', busy: far.busy }, lost }) }; }, 'admin');
  r.add('GET', P + '/database', () => { const v = db.kind === 'mariadb' ? db.get('SELECT VERSION() AS v').v : db.get('SELECT sqlite_version() AS v').v, tables = ['orders', 'ops', 'wh_moves', 'fin_moves', 'ch_orders'].map((t) => [t, db.get(`SELECT COUNT(*) AS n FROM ${t}`).n]); const patch = patched(); return { ...(patch && { patch }), kind: db.kind, version: String(v).slice(0, 40), size: db.size ? db.size() : 0, tables: Object.fromEntries(tables), checked: Number(db.get("SELECT v FROM meta WHERE k='checked'")?.v) || 0, result: health.check }; }, S);
  /* ---------- 模板 ---------- */
  const money0 = (k) => !['pack'].includes(k); r.add('GET', P + '/templates', ({ req }) => ({ templates: conf.tpls().filter((t) => req.user.role === 'super' || !money0(t.kind)) }), 'lead');
  r.add('POST', P + '/templates', async ({ req }) => { const b = await readJson(req, 128 * 1024); if (req.user.role !== 'super' && money0(b.kind)) throw new HttpError(403, 'FORBIDDEN', '你的账号只能存装箱模板'); const t = conf.saveTpl(b); audit(req, '存模板', t.name); return { template: t }; });
  r.add('DELETE', P + '/templates/:id', ({ req, params }) => { const t = conf.dropTpl(params.id); audit(req, '删模板', t.name); return { templates: conf.tpls() }; }, S);
  /* ---------- AI 只读钥匙 ---------- */
  r.add('GET', P + '/keys', () => ({ keys: keys.list() }), S);
  r.add('POST', P + '/keys', async ({ req }) => { const k = keys.add(await readJson(req)); audit(req, '新建 AI 钥匙', k.list.at(-1).name); return k; }, S);
  r.add('DELETE', P + '/keys/:id', ({ req, params }) => { const k = keys.drop(params.id); audit(req, '删除 AI 钥匙', k.name); return { keys: keys.list() }; }, S);
  /** 给 AI 用的：只能读库存、销量、成本。没有写的接口，也没有顾客信息 */
  r.add('GET', '/api/ai/:what', async ({ req, params, query, ip }) => {
    limiter.take('ai-ip:' + ip, 120, 60000); const k = keys.find(/^Bearer\s+(\S{10,100})$/.exec(req.headers.authorization || '')?.[1]); if (!k) { limiter.take('ai-bad:' + ip, 20, 600000); throw new HttpError(401, 'UNAUTHORIZED', '钥匙不对，或者过期了'); } limiter.take('ai:' + k.id, 60, 60000); if (!conf.get().opened) throw new HttpError(409, 'ERP_OFF', '还没开账');
    const what = params.what; if (!['stock', 'items', 'days', 'months'].includes(what)) throw new HttpError(404, 'NOT_FOUND', '只有 stock、items、days、months'); const ok = (v, d) => (/^20\d\d-\d\d-\d\d$/.test(v || '') ? v : d), to = ok(query.get('to'), today()), from = ok(query.get('from'), today(Date.parse(to) - 30 * 864e5)); if (from > to || Date.parse(to) - Date.parse(from) > 1100 * 864e5) throw bad('时间范围不正确');
    const out = await ask('ai', { what, from, to }); if (k.cost) return out; const HIDE = new Set(['cost', 'cogs', 'gross', 'net', 'grossRate', 'netRate', 'stock', 'spent', 'gone', 'goneAll', 'cash']); return JSON.parse(JSON.stringify(out, (key, v) => (HIDE.has(key) ? undefined : v)));
  }, 'staff');
  /* ---------- 异地备份 ---------- */
  const tail = (s) => (s ? '••••' + s.slice(-4) : ''), farView = () => { const { secret, code, ...x } = settings.getR2(); return { r2: { ...x, secret: tail(secret), hasCode: !!code }, state: far.state(), busy: far.busy, lost: settings.lostKeys() }; };
  r.add('GET', P + '/far', farView, S);
  r.add('PUT', P + '/far', async ({ req }) => {
    limiter.take('far:' + req.user.id, 20, 600000); const b = await readJson(req); if (b.off === true) { settings.setR2({ ...settings.getR2(), on: false }); audit(req, '关闭异地备份'); return farView(); }
    const next = settings.parseR2(b), code = b.code ? String(b.code) : ''; if (code && !fromCode(code)) throw bad('恢复码不对，检查有没有抄错'); const fresh = !code && !settings.getR2().code; try { const s = await far.setup(next, code); audit(req, '设置异地备份', s.bucket); far.run().catch(() => {}); return { ...farView(), ...(fresh && { code: s.code }) }; } catch (e) { throw new HttpError(400, 'R2_FAILED', '试传没成功：' + e.message); }
  }, S);
  r.add('POST', P + '/far/run', async ({ req }) => { if (!settings.getR2().on) throw bad('先填好密钥'); if (far.busy) throw new HttpError(409, 'BUSY', '正在传，等一下'); try { await far.run(); } catch (e) { throw new HttpError(502, 'R2_FAILED', e.message); } audit(req, '传一份异地备份'); return farView(); }, S);
  r.add('POST', P + '/far/try', async ({ req }) => { if (far.busy) throw new HttpError(409, 'BUSY', '正在忙，等一下'); try { const t = await far.trial(); audit(req, '试恢复异地备份'); return { ...farView(), tried: t }; } catch (e) { throw new HttpError(502, 'R2_FAILED', e.message); } }, S);
  r.add('GET', P + '/far/list', async () => { try { return await far.list(); } catch (e) { throw new HttpError(502, 'R2_FAILED', e.message); } }, S);
  /** 再看一次恢复码：要输密码 */
  r.add('POST', P + '/far/code', async ({ req }) => { await users.confirm(req.user, (await readJson(req)).password); audit(req, '查看恢复码'); return { code: settings.getR2().code }; }, S);
  /** 从异地恢复：先下载核对，确认在原来的「备份」页做 */
  r.add('POST', P + '/far/restore', async ({ req }) => { const key = String((await readJson(req)).key || ''), r2 = settings.getR2(); if (!r2.secret || !r2.code) throw bad('先填好密钥和恢复码'); backups.fromFar(req, r2, key); audit(req, '下载异地备份'); return { ok: true }; }, S);
  r.add('GET', P + '/far/pull.ps1', ({ res }) => { const s = readFileSync(path.join(root, 'tools', 'pull-backup.ps1')); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': s.length, 'Content-Disposition': 'attachment; filename="pull-backup.ps1"', 'Cache-Control': 'no-store' }); res.end(s); }, S);
}
