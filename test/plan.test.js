/* 自动备份到点就来：每天、每周、每月、每几天；关机错过补上；更新前存的不会把它往后推 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_BACKUP, due, nextAt, say } from '../src/backup/plan.js';
import { boot } from './helpers.js';

const T = (s) => Date.parse(s + ':00+08:00'), S = (o) => ({ ...DEFAULT_BACKUP, ...o }), next = (o, now) => new Date(nextAt(S(o), T(now)) + 288e5).toISOString().slice(0, 16).replace('T', ' ');
test('下一次是什么时候', () => {
  assert.equal(next({ every: 1, at: '03:30' }, '2026-12-30 03:29'), '2026-12-30 03:30'); assert.equal(next({ every: 1, at: '03:30' }, '2026-12-30 03:30'), '2026-12-31 03:30'); assert.equal(next({ every: 7, dow: 1, at: '04:00' }, '2026-12-30 16:52'), '2027-01-04 04:00'); assert.equal(next({ every: 7, dow: 3, at: '23:00' }, '2026-12-30 16:52'), '2026-12-30 23:00'); assert.equal(next({ every: 7, dow: 0, at: '00:00' }, '2026-12-30 16:52'), '2027-01-03 00:00');
  assert.equal(next({ every: 30, dom: 28, at: '05:00' }, '2027-01-28 06:00'), '2027-02-28 05:00'); assert.equal(next({ every: 3, at: '04:00', from: T('2026-12-30 16:52') }, '2026-12-30 16:53'), '2027-01-02 04:00'); assert.equal(nextAt(S({ every: 0 })), 0); assert.deepEqual([{}, { every: 1 }, { every: 30, dom: 5 }, { every: 10 }, { every: 0 }].map((x) => say(S(x))), ['每周一 04:00', '每天 04:00', '每月 5 号 04:00', '每 10 天 04:00', '不自动备份']);
});
test('该不该备：更新前存的、手动存的不算数；错过了补上；刚改的时间不马上来', () => {
  const s = S({ every: 7, dow: 1, from: T('2026-12-01 00:00') }), at = (x, why = 'auto') => ({ at: T(x), why }), is = (l, now, o = s) => due(o, l, T(now));
  assert.equal(is([at('2026-12-21 04:00')], '2026-12-28 03:59'), false); assert.equal(is([at('2026-12-21 04:00')], '2026-12-28 04:00'), true); assert.equal(is([at('2026-12-21 04:00'), at('2026-12-28 04:01', 'update'), at('2026-12-28 04:02', 'hand')], '2026-12-28 04:10'), true, '别的来由不顶替'); assert.equal(is([at('2026-12-28 04:01')], '2027-01-04 03:00'), false); assert.equal(is([at('2026-12-21 04:00')], '2026-12-30 09:00'), true, '那时关着机，后来补'); assert.equal(is([], '2026-12-30 09:00', { ...s, every: 0 }), false);
  assert.equal(is([], '2026-12-30 09:00', { ...s, from: T('2026-12-30 08:00') }), false, '刚改的，从下一个点开始'); assert.equal(is([at('2026-12-30 08:37', '')], '2026-12-30 09:00', S({})), false, '旧版升上来，刚存过'); assert.equal(is([], '2026-12-30 09:00', S({})), true, '一份都没有就先存一份');
});
test('在网站上：存得下、校验、真的到点就备；只改留几份不打乱时间；老设置接着用', { timeout: 30000 }, async (t) => {
  const s = await boot(t, { autoBackup: true }), { admin } = s, put = (b) => admin('PUT', '/api/admin/backup', b), get = async () => (await admin('GET', '/api/admin/backup')).json;
  let b = await get(); assert.deepEqual([b.every, b.keep, b.at, b.dow], [7, 2, '04:00', 1]); assert.equal(b.next, nextAt(DEFAULT_BACKUP)); for (const x of [{ at: '24:00' }, { at: '4:00' }, { at: 5 }, { dow: 7 }, { dom: 31 }, { every: -1 }]) assert.equal((await put({ every: 1, keep: 2, ...x })).status, 400, JSON.stringify(x)); assert.equal((await put({ every: 10, keep: 3 })).json.at, '04:00', '旧页面不带几点也行');
  const soon = new Date(Date.now() + 288e5 + 6e4), at = soon.toISOString().slice(11, 16); const one = (await put({ every: 1, keep: 2, at })).json; await new Promise((r) => setTimeout(r, 20)); const two = (await put({ every: 1, keep: 5, at })).json; assert.equal(two.from, one.from); b = await get(); assert.ok(b.next > Date.now() && b.next - Date.now() <= 6e4 + 1000); assert.equal(b.from, undefined);
  // 到点了：把时间改成两分钟前，重开网站
  const dir2 = mkdtempSync(path.join(os.tmpdir(), 'plan-')); const a = await boot(t, { dataDir: dir2 }); a.app.db.run("INSERT INTO config(k,data) VALUES('backup',?)", JSON.stringify({ every: 1, keep: 2, at: new Date(Date.now() + 288e5 - 12e4).toISOString().slice(11, 16), dow: 1, dom: 1, from: 1 })); await a.app.close();
  const c = await boot(t, { dataDir: dir2, autoBackup: true }); t.after(() => rmSync(dir2, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })); const have = () => readdirSync(dir2 + '-bk').filter((x) => /^\d{4}-/.test(x)); await c.app.maintain(); assert.equal(have().length, 1, '过了点就备'); assert.equal(readFileSync(path.join(dir2 + '-bk', have()[0], 'why'), 'utf8').trim(), 'auto'); await c.app.maintain(); assert.equal(have().length, 1, '同一个点只备一次');
});
