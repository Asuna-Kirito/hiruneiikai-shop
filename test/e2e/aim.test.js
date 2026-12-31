/* 背景图调位置：拖、放大，预览和主页上真露出来的一样；没调过的保持原样 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, DESK, day, nap, PHONE } from './helpers.js';
import { camera, frameOf } from '../../public/js/lib/aim.js';

test('取景：自己配的图从顶栏下面开始；露出来的不超出画；没配图、首屏的和以前一样', () => {
  const own = (y, z = 1) => frameOf('news', { url: 'a', x: .5, y, z }, false); const [, cy, vw, vh] = camera(own(0), 1.5, 1600, 900, 66); assert.equal(vw, 1); assert.ok(Math.abs(cy - vh / 2 + vh * 66 / 900) < 1e-9, '画的最上边正好在顶栏下沿');
  for (const y of [0, .3, 1]) for (const z of [1, 2, 3]) for (const [w, h] of [[1600, 900], [390, 844], [2560, 1080]]) { const [cx, c, a, b] = camera(own(y, z), 1.5, w, h, 66), b0 = b * (h - 66) / h, top = c - b / 2 + (b - b0); assert.ok(cx - a / 2 > -1e-9 && cx + a / 2 < 1 + 1e-9 && top > -1e-9 && top + b0 < 1 + 1e-9, `${y} ${z} ${w}`); }
  const old = camera(frameOf('hero', { url: 'a', x: .55 }, false), 2, 1600, 900, 66); assert.deepEqual(old.map((n) => Math.round(n * 1e4)), [4611, 5000, 8889, 10000]);
});
test('后台拖一下、放大，发布后主页露出来的就是那块；手机上也对；换图回到正中', async (t) => {
  const s = await boot(t, { context: DESK }), a = await s.adminPage('#/home', DESK); await s.event({ name: '春季展', startsOn: day(3) });
  const url = await a.evaluate(async () => { const { uploadAll } = await import('/admin/js/upload.js'), c = Object.assign(document.createElement('canvas'), { width: 1200, height: 1600 }), g = c.getContext('2d'); ['#e02020', '#20c020', '#2040e0', '#e0c020'].forEach((x, i) => { g.fillStyle = x; g.fillRect(0, i * 400, 1200, 400); }); return (await uploadAll([new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'a.png', { type: 'image/png' })]))[0].url; });
  const { site } = await s.admin('GET', '/settings'); await s.admin('PUT', '/site', { ...site, blocks: site.blocks.map((b) => (b.type === 'news' ? { ...b, bg: url } : b)) }); await a.reload(); await a.waitForSelector('[data-act=bg-aim]'); await a.click('[data-act=bg-aim]'); await a.waitForSelector('.aimpop .aim.w img'); await nap(500);
  const b = await a.locator('.aim.w').boundingBox(); await a.mouse.move(b.x + 100, b.y + 60); await a.mouse.down(); await a.mouse.move(b.x + 100, b.y + b.height + 900, { steps: 8 }); await a.mouse.up(); if (process.env.SHOTS) await a.screenshot({ path: process.env.SHOTS + '/aim.png' }); await a.click('.aimpop [data-k=ok]'); await a.click('[data-act=s-save]'); await a.waitForSelector('.toast:has-text("已发布")');
  const got = (await s.admin('GET', '/settings')).site.blocks.find((x) => x.type === 'news'); assert.ok(got.bgy < 40, '拖到最上面 ' + got.bgy);
  const seen = async (p, x, y) => { const d = (await p.screenshot()).toString('base64'); return p.evaluate(async ([d, x, y]) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }), g = c.getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(x * i.width, y * i.height, 1, 1).data]; }, [d, x, y]); }, red = ([r, g, b1]) => r > 150 && g < 110 && b1 < 110;
  for (const view of [DESK, PHONE]) { const p = await (await s.context(view)).newPage(); await p.goto(s.base + '/#news'); await p.waitForFunction(() => document.querySelector('#paper')?.dataset.shot === 'news'); await nap(2500); assert.ok(red(await seen(p, .02, .12)), `顶栏下面看得到画的最上边 ${await seen(p, .02, .12)}`); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/aim-${view === PHONE ? 'm' : 'd'}.png` }); }
});
