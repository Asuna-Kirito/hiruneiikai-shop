/* 异地备份什么时候传、传得怎么样。平时每天凌晨一份；展会那几天有新单就十分钟一份；每月试着恢复一次 */
import path from 'node:path';
import { work } from './job.js';
import { randomBytes } from 'node:crypto';
import { toCode } from './seal.js';
import { today } from '../lib/validate.js';

const DAY = 864e5, MONTH = 30 * DAY;
export function createFar({ db, settings, dataDir, dbUrl, push, faults, rate }) {
  const file = path.join(dataDir, 'shop.db'); let busy = '', ended = false; const running = new Set();
  const state = () => { try { return JSON.parse(db.get("SELECT v FROM meta WHERE k='r2_state'")?.v || '{}'); } catch { return {}; } };
  const note = (o) => db.run("INSERT INTO meta(k,v) VALUES('r2_state',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", JSON.stringify({ ...state(), ...o }));
  const ready = () => { const r = settings.getR2(); return r.on && r.secret && r.code ? r : null; };
  const job = (name, arg) => { let me; return work(name, arg, (w) => { me = w; running.add(w); }).finally(() => running.delete(me)); };
  /** 有没有新东西：看最后一笔订单、最后一次操作 */
  const mark = () => [db.get('SELECT MAX(id) n FROM orders').n, db.get('SELECT MAX(updated_at) n FROM orders').n, db.get('SELECT MAX(id) n FROM ops').n].join('|');
  const inShow = () => { const d = today(); return !!db.get("SELECT 1 FROM events WHERE status='on' AND starts_on<>'' AND starts_on<=? AND ends_on>=?", d, d); };
  async function run() {
    const r2 = ready(); if (!r2 || busy || ended) return null; busy = 'push'; const sign = mark();
    try { const out = await job('remotePush', { file, url: dbUrl, dir: dataDir, r2, rate }); note({ last: out.at, size: out.size, mark: sign, error: '', failed: 0 }); push.calm('r2'); return out; } catch (e) {
      if (ended) return null; note({ error: e.message, failed: Date.now() }); faults.add('异地备份失败', e.message); throw e;
    } finally { busy = ''; }
  }
  const due = (s, now = Date.now()) => { if (s.failed && now - s.failed < 30 * 6e4) return false; const age = now - (s.last || 0), h = new Date(now + 288e5).getUTCHours(); return age > 26 * 36e5 || (age > 12 * 36e5 && h >= 4 && h < 7) || (age > 9 * 6e4 && inShow() && s.mark !== mark()); };
  return {
    state, run, get busy() { return busy; },
    async tick() {
      if (!ready() || busy || ended) return; const s = state();
      if (due(s)) await run().catch(() => {});
      if (!ended && s.last && Date.now() - (s.tried || s.last) > (s.tryError ? DAY : MONTH)) await this.trial().catch(() => {});
    },
    /** 试着恢复：真的下载、解开、核对一遍，不碰正在用的数据 */
    async trial() {
      const r2 = ready(); if (!r2 || busy) return null; busy = 'try';
      try { const out = await job('remoteTry', { dir: dataDir, r2 }); note({ tried: Date.now(), tryError: out.wrong ? `恢复出来有 ${out.wrong} 处账对不上` : '' }); if (out.wrong) faults.add('异地备份试恢复没通过', `有 ${out.wrong} 处账对不上`); return out; } catch (e) { if (ended) return null; note({ tried: Date.now(), tryError: e.message }); faults.add('异地备份试恢复没通过', e.message); throw e; } finally { busy = ''; }
    },
    /** 先试传，通了才存。第一次用时生成恢复码；给了恢复码就用给的（接着用原来那些备份） */
    async setup(r, code) { const next = { ...r, code: code || r.code || toCode(randomBytes(32)) }; await job('probe', { r2: next }); return settings.setR2({ ...next, on: true }); },
    list: () => job('remoteList', { r2: settings.getR2() }),
    close() { ended = true; for (const w of running) w.terminate(); },
  };
}
