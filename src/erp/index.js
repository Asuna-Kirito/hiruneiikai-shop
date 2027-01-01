/* 经营后台的业务全部在这里组装。每个模块只写自己的表；接进卖货流程的只有 book */
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { bad } from '../lib/http.js';
import { date, text } from '../lib/validate.js';
import { createConf } from './conf.js';
import { createOps } from './ops.js';
import { createStock } from './stock.js';
import { createMoney } from './money.js';
import { createSale } from './sale.js';
import { createBook } from './book.js';
import { createDocs } from './docs.js';
import { createField } from './field.js';
import { createProject } from './project.js';
import { createChannel } from './channel.js';
import { createAfter } from './after.js';
import { createSettle } from './settle.js';
import { createFiles } from './files.js';

export function createErp({ db, dataDir, orders, deals, catalog, posts, reader, faults, push }) {
  const conf = createConf(db), ops = createOps(db, conf), stock = createStock(db, conf), money = createMoney(db, conf), sale = createSale(db, { stock, money }), book = createBook(db, { conf, ops, stock, sale }), docs = createDocs(db, { conf, ops, stock, money, sale });
  const field = createField(db, { conf, ops, stock, money, docs, orders, deals }), project = createProject(db, { conf, ops, stock, money, catalog, posts }), channel = createChannel(db, { conf, ops, stock, money, sale }), after = createAfter(db, { conf, ops, stock, money, sale }), settle = createSettle(db, { conf, ops, stock, money, sale }), files = createFiles(db, path.join(dataDir, 'files'));
  orders.link(book);
  const ask = (job, arg) => reader.call('erp', { job, arg });
  /* ---------- 对账 ---------- */
  let checking = null;
  const check = () => (checking ??= ask('check').then((r) => { conf.set({ check: { at: r.at, ok: r.ok, n: r.wrong.length, wrong: r.wrong.slice(0, 50), count: r.count } }); if (r.ok) push.calm('check'); else faults.add('对账没对上', r.wrong[0].text + (r.wrong.length > 1 ? ` 等 ${r.wrong.length} 处` : '')); return r; }).finally(() => { checking = null; }));
  /** 定时整理时顺手做的：补记漏掉的单，每天凌晨全部对一遍账 */
  async function tick(all = false) {
    if (!conf.active()) return 0; let n = 0; for (let i = 0; i < 50; i++) { const k = book.catchUp(all) + channel.catchUp(); n += k; if (!k) break; await new Promise(setImmediate); }
    const last = conf.get().check?.at || 0, h = new Date(Date.now() + 288e5).getUTCHours(); if (Date.now() - last > 30 * 36e5 || (Date.now() - last > 12 * 36e5 && h >= 2 && h < 7)) await check(); return n;
  }
  /* ---------- 费用：存在原来的 spends 表，这里补上从哪个账户付的 ---------- */
  function spent(s, { account = 0, project: p = 0, cat = 'spend', who = '' } = {}) {
    if (!conf.active()) return; const old = ops.live('spend', s.id); if (!old && s.to < new Date(conf.get().opened + 288e5).toISOString().slice(0, 10)) return; // 开账以前的费用：那时的钱已经算在开账余额里了
    const was = old ? JSON.parse(old.data) : {}; if (old) ops.undo(old.id, { who }); const acc = money.must(account || was.account || money.of('unsorted')).id, pid = p || was.project || 0; cat = s.income ? 'other' : ['spend', 'wage', 'post', 'pack', 'fee'].includes(cat) ? cat : 'spend';
    ops.run({ kind: 'spend', ref: ['spend', s.id], event: s.event, project: pid, day: conf.mustDay(s.from), who, note: s.name, data: { account: acc, project: pid, cat } }, (o) => {
      const months = []; for (let m = s.from.slice(0, 7); m <= s.to.slice(0, 7) && months.length < 13;) { months.push(m); const d = new Date(m + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); m = d.toISOString().slice(0, 7); } const way = s.income ? 1 : -1;
      if (months.length === 1) return o.fin({ account: acc, amount: way * s.amount, cat }); // 跨月的按天数分到各个月，账户只动一次
      const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5 + 1, all = days(s.from, s.to); let used = 0, seen = 0; o.fin({ account: acc, amount: way * s.amount, cat: 'prepaid' });
      months.forEach((m) => { const a = m === s.from.slice(0, 7) ? s.from : m + '-01', last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10), b = last < s.to ? last : s.to; seen += days(a, b); const upto = Math.round(s.amount * seen / all), n = upto - used; used = upto; const day = conf.get().locked && m <= conf.get().locked ? o.day : a; o.fin({ amount: -way * n, cat: 'prepaid', day }); o.fin({ amount: way * n, cat, day }); });
    });
  }
  const unspent = (id, who) => { const o = ops.live('spend', id); if (o) ops.undo(o.id, { who }); };
  const spendWays = () => Object.fromEntries(db.all("SELECT o.ref_id AS id, o.data FROM ops o WHERE o.ref_kind='spend' AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)").map((x) => [x.id, JSON.parse(x.data)]));
  /* ---------- AI 只读钥匙：只显示一次，只存哈希 ---------- */
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const keys = {
    list: () => conf.get().keys.map(({ hash, ...k }) => k),
    add(b) { const l = conf.get().keys; if (l.length >= 20) throw bad('钥匙太多了，先删掉不用的'); const key = 'hk_' + randomBytes(24).toString('base64url'), k = { id: randomBytes(4).toString('hex'), name: text(b.name, '名字', 20, { required: true }), until: date(b.until, '到期日期'), cost: b.cost !== false, at: Date.now(), last: 0, hash: sha(key) }; conf.set({ keys: [...l, k] }); return { key, list: keys.list() }; },
    drop(id) { const l = conf.get().keys, k = l.find((x) => x.id === id); if (!k) throw bad('这把钥匙已经删掉了'); conf.set({ keys: l.filter((x) => x !== k) }); return k; },
    find(key) { const h = Buffer.from(sha(String(key || ''))), now = new Date(Date.now() + 288e5).toISOString().slice(0, 10), k = conf.get().keys.find((x) => timingSafeEqual(Buffer.from(x.hash), h)); if (!k || (k.until && k.until < now)) return null; if (Date.now() - k.last > 6e5) conf.set({ keys: conf.get().keys.map((x) => (x.id === k.id ? { ...x, last: Date.now() } : x)) }); return k; },
  };
  /** 图片是不是还有人用着：删图以前问一声 */
  const uses = (url) => { const i = db.get('SELECT name FROM wh_items WHERE image=? LIMIT 1', url); if (i) return `货品「${i.name}」正在用`; const p = db.get('SELECT p.name FROM pj_projects p WHERE p.cover=? OR EXISTS (SELECT 1 FROM pj_works w WHERE w.project_id=p.id AND w.image=?) LIMIT 1', url, url); return p ? `企划「${p.name}」正在用` : ''; };
  /** 预算 */
  function budget(b) { const kind = ['event', 'project'].includes(b.kind) ? b.kind : ''; if (!kind || !db.get(`SELECT 1 FROM ${kind === 'event' ? 'events' : 'pj_projects'} WHERE id=?`, b.ref)) throw bad('选一下是哪场、哪个企划'); if (!['spend', 'draft', 'sample', 'wage', 'post', 'pack', 'fee', 'buy'].includes(b.cat)) throw bad('选一下是哪种开销'); db.run('DELETE FROM fin_budgets WHERE ref_kind=? AND ref_id=? AND cat=?', kind, b.ref, b.cat); if (b.amount) db.run('INSERT INTO fin_budgets(ref_kind,ref_id,cat,amount,updated_at) VALUES(?,?,?,?,?)', kind, b.ref, b.cat, money.amount(b.amount), Date.now()); }
  return { conf, ops, stock, money, sale, book, docs, field, project, channel, after, settle, files, keys, ask, check, tick, spent, unspent, spendWays, uses, budget };
}
