/* 接口测试公用：每个测试一套全新的库和服务，互不影响 */
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { dbUrl, dropDb } from './db.js';

export const PASS = 'test-pass-9';
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const code = (r) => r.json.error?.code;
export const day = (n = 0) => new Date(Date.now() + 288e5 + n * 864e5).toISOString().slice(0, 10); // 北京时间，n 天后

export async function boot(t, opts = {}) {
  const dataDir = opts.dataDir || mkdtempSync(path.join(os.tmpdir(), 'stall-'));
  const app = createApp({ dataDir, dbUrl: dbUrl(dataDir), backupDir: dataDir + '-bk', adminPassword: PASS, withSeed: false, forceChange: false, ...opts });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { await app.close(); if (!opts.dataDir) await dropDb(dataDir); if (!opts.dataDir) rmSync(dataDir, { recursive: true, force: true }); rmSync(dataDir + '-bk', { recursive: true, force: true }); });

  /** 带着自己的 cookie 发请求；登录后会记住新的 cookie */
  const client = (jar = {}) => {
    const call = async (method, url, body, headers = {}) => {
      const r = await fetch(base + url, {
        method, redirect: 'manual',
        headers: { ...(body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
        body: Buffer.isBuffer(body) ? body : body ? JSON.stringify(body) : undefined,
      });
      for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split(/=(.*)/s); if (v) jar[k] = v; else delete jar[k]; }
      const text = await r.text();
      let json = null; try { json = JSON.parse(text); } catch {}
      return { status: r.status, json, text, headers: r.headers };
    };
    call.jar = jar;
    return call;
  };
  const login = async (user, password) => { const c = client(), r = await c('POST', '/api/admin/login', { user, password }); if (r.status !== 200) throw new Error(r.text); return c; };
  const guest = client(), admin = await login('admin', PASS);

  const event = async (over = {}) => (await admin('POST', '/api/admin/events', { name: '现场', status: 'on', accepting: true, ...over })).json.event;
  const E = opts.noEvent ? 0 : (await event()).id;
  /** 规格里的 stock 写数字就是默认那场的库存 */
  const product = async ({ skus = [{ specName: 'A', price: 1000 }, { specName: 'B', price: 1500, stock: 5 }], ...over } = {}) => (await admin('POST', '/api/admin/products', {
    name: '徽章', description: '', images: [], status: 'on', sort: 0, events: [E], ...over, skus: skus.map((s) => ({ ...s, stock: typeof s.stock === 'number' ? { [E]: s.stock } : s.stock })),
  })).json.product;
  const order = (items, over = {}, headers = {}) => guest('POST', '/api/orders', { eventId: E, email: 'a@example.com', items, idempotencyKey: randomUUID(), ...over }, headers);
  const stock = async (skuId, eventId = E) => app.db.get('SELECT stock FROM event_skus WHERE event_id=? AND sku_id=?', eventId, skuId)?.stock;
  const rules = async (over) => (await admin('PUT', '/api/admin/rules', { ...(await admin('GET', '/api/admin/settings')).json.rules, ...over })).json.rules;
  return { app, base, dataDir, client, login, guest, admin, event, E, product, order, stock, rules };
}
