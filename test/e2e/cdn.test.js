/* 图片单独一个域名：正常时从那边取；那边挂了自动回本站，页面照常 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, DESK, nap } from './helpers.js';
test('图片域名正常时走那边，挂了自动回本站取：背景、商品图、动画都还在', async (t) => {
  const s = await boot(t, { app: { imgHost: 'http://img.localhost:59998' }, context: { ...DESK, serviceWorkers: 'block' } }), p = s.page, a = await s.adminPage(), img = await a.evaluate(async () => { const { uploadAll } = await import('/admin/js/upload.js'); const c = document.createElement('canvas'); c.width = c.height = 600; c.getContext('2d').fillRect(0, 0, 300, 600); return (await uploadAll([new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'a.png', { type: 'image/png' })], true))[0].url; }); await s.product({ images: [img] }); const st = await s.admin('GET', '/settings'); await s.admin('PUT', '/site', { ...st.site, slides: [{ image: img, x: 50 }], seen: st.seen.site });
  const asked = []; p.on('request', (r) => asked.push(r.url())); await s.shop(); await p.waitForFunction(() => { const i = document.querySelector('#list img'); return i.complete && i.naturalWidth > 100 && !i.dataset.failed; }); assert.ok(asked.some((u) => u.startsWith('http://img.localhost:59998/uploads/'))); assert.equal(await p.getAttribute('#list img', 'fetchpriority'), 'high'); await p.waitForFunction(() => window.gsap);
  await p.goto(s.base + '/'); await p.waitForSelector('#deck:not(.flow)'); await nap(1500); assert.ok(asked.some((u) => u === s.base + img));
});
