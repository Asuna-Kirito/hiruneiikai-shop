/* 经营后台的业务全部在这里组装。每个模块只写自己的表；接进卖货流程的只有 book */
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { bad } from '../lib/http.js';
import { date, text, today } from '../lib/validate.js';
import { share } from '../domain/books.js';
import { createFix } from './fix.js';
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
  /** 从这一刻开始记。用户第一次填会动货动钱的数时自动跑，和那次操作一起成、一起败；以前的订单不补 */
  function start(who = '') { if (conf.started()) return; db.tx(() => { money.ensure(); conf.set({ opened: Date.now(), on: true, step: 2 }); stock.adopt(); ops.run({ k: 'opening', kind: 'open', ref: ['open', 1], who, note: '开始记账', calm: true }, () => {}); catchSpends(); }); }
  /** 旧版「开账」一次填完，没填的都当 0。升上来以后改成分几次填：动过数的照旧算填过，一点没动过的写「还没填」。
      开账时什么都没填的，只有后来入过库、盘过点、核对过余额的才算填过。只加标记，流水和数一个不改；只做一次 */
  function renew() {
    const c = conf.get(); if (!c.opened || c.step) return; db.tx(() => {
      const op = ops.byKey('opening')?.id || 0, empty = !db.get('SELECT 1 FROM wh_moves WHERE op_id=?', op) && !db.get('SELECT 1 FROM fin_moves WHERE op_id=?', op);
      if (!empty) for (const x of db.all('SELECT DISTINCT item_id AS id FROM wh_moves')) stock.mark('item', x.id, '');
      for (const x of db.all(`SELECT DISTINCT m.account_id AS id FROM fin_moves m JOIN ops o ON o.id=m.op_id WHERE m.account_id IS NOT NULL${empty ? " AND o.kind='adjust'" : ''}`)) stock.mark('account', x.id, ''); conf.set({ step: 2 });
    });
  }
  renew(); orders.link(book); ops.link((event, item, n) => stock.online(event, stock.itemBy(item), n), start, stock.keep);
  const ask = (job, arg) => reader.call('erp', { job, arg });
  /* ---------- 对账 ---------- */
  let checking = null;
  const check = () => (checking ??= ask('check').then((r) => { conf.set({ check: { at: r.at, ok: r.ok, n: r.wrong.length, wrong: r.wrong.slice(0, 50), hints: (r.hints || []).slice(0, 50), count: r.count } }); if (r.ok) push.calm('check'); else faults.add('对账没对上', r.wrong[0].text + (r.wrong.length > 1 ? ` 等 ${r.wrong.length} 处` : '')); return r; }).finally(() => { checking = null; }));
  /** 手机上每天最多一条：过期的、三天内到期的、快没货的合成一句。说过的事不再天天说，过期了会再说一次。锁屏谁都看得见，不带金额 */
  async function digest(now = Date.now()) {
    const c = conf.get(), t = today(now), h = new Date(now + 288e5).getUTCHours(); if (!c.tips.on || c.tips.day === t || h < 9 || h > 21) return 0; const r = await ask('remind', { boss: true }), keys = [...r.due.map((x) => x.key + (x.late ? ':late' : '')), ...r.low.map((x) => x.key)], fresh = keys.filter((k) => !c.tips.told.includes(k));
    if (!fresh.length) { if (keys.length !== c.tips.told.length) conf.set({ tips: { ...conf.get().tips, told: c.tips.told.filter((k) => keys.includes(k)) } }); return 0; }
    const late = r.due.filter((x) => x.late), soon = r.due.filter((x) => !x.late), say = [late.length && `过期 ${late.length} 件：${late[0].text}`, soon.length && `三天内 ${soon.length} 件：${soon[0].text}`, r.lowAll && `${r.lowAll} 款快没货`].filter(Boolean).join('。'); conf.set({ tips: { ...conf.get().tips, day: t, told: keys } }); push.tell('经营提醒', say, 'erp-tips'); return fresh.length;
  }
  /** 定时整理时顺手做的：补记漏掉的单，每天凌晨全部对一遍账 */
  async function tick(all = false) {
    await digest().catch((e) => faults.add('经营提醒没发出去', e.message)); if (!conf.active()) return 0; if (conf.get().fixed?.v !== fix.V) try { fix.run(); } catch (e) { faults.add('旧账没更正成', e.message); } /* 更正不成也不能拖住补记 */ let n = catchSpends(); for (let i = 0; i < 50; i++) { const k = book.catchUp(all) + channel.catchUp(); n += k; if (!k) break; await new Promise(setImmediate); }
    const last = conf.get().check?.at || 0, h = new Date(Date.now() + 288e5).getUTCHours(); if (Date.now() - last > 30 * 36e5 || (Date.now() - last > 12 * 36e5 && h >= 2 && h < 7)) await check(); return n;
  }
  /* ---------- 费用：存在原来的 spends 表，这里补上从哪个账户付的 ----------
     钱哪天付的账户哪天动；费用摊到它算在的每一天，和日报一个算法，所以日报、月报、年报加起来一分不差。
     先付了以后的（下个月的摊位费）：账户今天就少，费用到那几天才算 */
  const openDay = () => today(conf.get().opened);
  function spent(s, { account = 0, project: p = 0, cat = '', who = '', late = false } = {}) {
    if (!conf.active()) return null; const old = ops.live('spend', s.id), since = openDay(); if (!old && s.to < since) return null; // 开账以前的费用：那时的钱已经算在开账余额里了
    const was = old ? JSON.parse(old.data) : {}, paid = !late && !was.late; if (old) ops.undo(old.id, { who }); const acc = paid ? money.must(account || was.account || money.of('unsorted')).id : 0, pid = p || was.project || 0; cat ||= was.cat; cat = s.income ? 'other' : ['spend', 'wage', 'post', 'pack', 'fee'].includes(cat) ? cat : 'spend'; // 在网站后台改的没说是哪种，照原来的
    const pay = s.from > today() ? today() : conf.dayFor(s.from), way = s.income ? 1 : -1;
    return ops.run({ kind: 'spend', ref: ['spend', s.id], event: s.event, project: pid, day: paid ? pay : today(), who, note: s.name, data: { account: acc, project: pid, cat, v: 2, ...(!paid && { late: true }) } }, (o) => {
      if (paid && s.from === s.to && s.from === o.day) return o.fin({ account: acc, amount: way * s.amount, cat });
      if (paid) o.fin({ account: acc, amount: way * s.amount, cat: 'prepaid' }); const by = new Map(); let d = s.from; for (let i = 0; d <= s.to && i < 400; i++, d = today(Date.parse(d + 'T12:00:00+08:00') + 864e5)) { const n = share(s, d); if (!n || (!paid && d < since)) continue; const day = conf.dayFor(d); by.set(day, (by.get(day) || 0) + n); }
      const months = new Map(); for (const [day, n] of by) { o.fin({ amount: way * n, cat, day }); const m = day.slice(0, 7), x = months.get(m) || [day, 0]; x[1] += n; months.set(m, x); } for (const [day, n] of months.values()) o.fin({ amount: -way * n, cat: 'prepaid', day });
    });
  }
  const unspent = (id, who) => { const o = ops.live('spend', id); if (o) ops.undo(o.id, { who }); };
  /** 开关关着、或者退回旧版那阵子记的、改的、删的费用，补进来。开账前付的、摊到开账以后的，只补费用不动账户 */
  function catchSpends(only = false) {
    if (!conf.active()) return 0; const { opened } = conf.get(), live = new Map(db.all("SELECT o.id, o.ref_id, o.made_at, o.data FROM ops o WHERE o.ref_kind='spend' AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)").map((o) => [o.ref_id, o])), ids = new Set(); let n = 0;
    for (const r of db.all('SELECT * FROM spends')) { ids.add(r.id); const o = live.get(r.id), late = r.updated_at < opened; if (r.to_day < openDay() && !o) continue; if (o ? only || o.made_at >= r.updated_at - 1000 : only && !late) continue; db.tx(() => spent({ id: r.id, name: r.name, amount: r.amount, income: !!r.income, event: r.event_id, from: r.from_day, to: r.to_day }, { who: '系统补记', late })); n++; }
    if (!only) for (const [id, o] of live) if (!ids.has(id)) { ops.undo(o.id, { who: '系统补记' }); n++; } return n;
  }
  /* ---------- 发票：哪笔有票、哪笔没票、哪笔不用票 ---------- */
  const PAPER = { spend: 'spends', due: 'fin_dues', doc: 'wh_docs' };
  const paper = () => { const out = { have: {}, no: {} }; for (const k of Object.keys(PAPER)) { out.have[k] = db.all("SELECT DISTINCT ref_id AS id FROM att_files WHERE ref_kind=? AND tag='invoice'", k).map((x) => x.id); out.no[k] = db.all('SELECT ref_id AS id FROM erp_marks WHERE kind=?', 'paper.' + k).map((x) => x.id); } return out; };
  function setPaper(kind, id, no, who) { if (!Object.hasOwn(PAPER, kind) || !db.get(`SELECT 1 FROM ${PAPER[kind]} WHERE id=?`, Number(id) || 0)) throw bad('没有这一笔'); if (no) stock.mark('paper.' + kind, Number(id), who, 'no'); else stock.unmark('paper.' + kind, Number(id)); return paper(); }
  const spendWays = () => Object.fromEntries(db.all("SELECT o.ref_id AS id, o.data FROM ops o WHERE o.ref_kind='spend' AND COALESCE(o.undo_of,0)=0 AND NOT EXISTS (SELECT 1 FROM ops u WHERE u.undo_of=o.id)").map((x) => [x.id, JSON.parse(x.data)]));
  const fix = createFix(db, { conf, ops, stock, money, sale, after, spent, late: () => catchSpends(true) });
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
  return { db, conf, ops, stock, money, sale, book, docs, field, project, channel, after, settle, files, keys, ask, check, tick, fix, start, digest, paper, setPaper, catchSpends, spent, unspent, spendWays, uses, budget };
}
