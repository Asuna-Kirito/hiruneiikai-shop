/* 二维码好看，更要扫得出：用独立写的解码器真的读一遍；缩小、模糊、歪着、暗光都要能读 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { boot, DESK } from './helpers.js';
import { readQr } from './qr-read.js';

/** 把页面里的画布按条件重拍一张，取回灰度 */
const shoot = (p, how) => p.evaluate(({ size, blur, turn, dim, from }) => {
  const s = window[from], c = document.createElement('canvas'); c.width = size; c.height = Math.round(size * s.height / s.width); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high'; g.translate(c.width / 2, c.height / 2); g.rotate((turn || 0) * Math.PI / 180); const k = turn ? .8 : 1; g.scale(k, k); g.filter = `blur(${blur || 0}px) brightness(${dim || 1})`; g.drawImage(s, -c.width / 2, -c.height / 2, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data, out = new Array(c.width * c.height); for (let i = 0; i < out.length; i++) out[i] = Math.round(d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11); return { out, w: c.width, h: c.height };
}, how).then(({ out, w, h }) => readQr(Uint8Array.from(out), w, h));

test('二维码：短网址、长网址都读得出，纠错还有富余；缩到手机上那么小、糊一点、歪着、暗一点也行', async (t) => {
  const s = await boot(t, { context: DESK }), p = s.page; await p.goto(s.base + '/'); const long = 'https://item.taobao.com/item.htm?id=123456789012&spm=a21n57.1.0.0.523c&' + 'k=abcdef&'.repeat(6);
  for (const text of ['https://a.cn/shop', 'https://booth.example.site/shop?e=2&k=abcd2345', long.slice(0, 112)]) {
    await p.evaluate(async (x) => { const { artQr } = await import('/js/lib/qr.js'); window.qr = await artQr(x, 900); }, text);
    for (const how of [{ size: 900 }, { size: 260 }, { size: 420, blur: 1.6 }, { size: 700, turn: 12 }, { size: 700, turn: -33 }, { size: 500, dim: .55 }]) { const r = await shoot(p, { from: 'qr', ...how }).catch((e) => { throw new Error(`${text.length} 字 ${JSON.stringify(how)}：${e.message}`); }); assert.equal(r.text, text); assert.ok(r.worst < .75, `${JSON.stringify(how)} 纠错用掉 ${Math.round(r.worst * 100)}%`); }
  }
  if (process.env.SHOTS) writeFileSync(process.env.SHOTS + '/qr.png', Buffer.from((await p.evaluate(() => window.qr.toDataURL())).split(',')[1], 'base64'));
});
test('摊位海报：带社团名、场次、摊位号，码扫得出；能存图', async (t) => {
  const s = await boot(t); await s.admin('PUT', '/events/' + s.E, { name: '广州萤火虫漫展', city: '广州', place: '保利世贸', booth: 'TI15', hours: '10:00', startsOn: '2027-01-01', endsOn: '2027-01-02', status: 'on', accepting: true }); const p = await s.adminPage('#/settings/booth', { viewport: { width: 1500, height: 950 } }); await p.waitForSelector('.qrbox canvas >> nth=1'); const url = await p.textContent('.link-url');
  await p.evaluate(() => { [window.poster, window.one] = document.querySelectorAll('.qrbox canvas'); }); assert.equal((await shoot(p, { from: 'one', size: 600 })).text, url); assert.equal((await shoot(p, { from: 'poster', size: 1100 })).text, url); assert.equal((await shoot(p, { from: 'poster', size: 620, blur: .6 })).text, url);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-q=poster]')]); assert.match(d.suggestedFilename(), /摊位海报 广州萤火虫漫展\.png/); if (process.env.SHOTS) await d.saveAs(process.env.SHOTS + '/poster.png');
});
