/* 二维码好看，更要扫得出：用独立写的解码器真的读一遍；缩小、模糊、歪着、暗光都要能读 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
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
  const ready = (w, h) => p.waitForFunction(([a, b]) => document.querySelector('#ps').textContent.startsWith(`${a} × ${b} 毫米，`) && /像素/.test(document.querySelector('#ps').textContent), [w, h]), read = async (size) => { await p.evaluate(() => { window.poster = document.querySelector('.qrbox canvas'); }); assert.equal((await shoot(p, { from: 'poster', size })).text, url); };
  await p.selectOption('#pk', 'a4'); await ready(210, 297); assert.deepEqual(await p.evaluate(() => { const c = document.querySelector('.qrbox canvas'); return [c.width, c.height]; }), [2480, 3508]); await read(1000); await p.selectOption('#pw', '1'); await ready(297, 210); await read(1100); if (process.env.SHOTS) writeFileSync(process.env.SHOTS + '/poster-wide.jpg', Buffer.from((await p.evaluate(() => window.poster.toDataURL('image/jpeg', .8))).split(',')[1], 'base64'));
  const [f] = await Promise.all([p.waitForEvent('download'), p.click('[data-q=pdf]')]), pdf = readFileSync(await f.path()).toString('latin1'); assert.match(f.suggestedFilename(), /297×210mm\.pdf$/); assert.match(pdf, /^%PDF-1\.4[\s\S]*MediaBox\[0 0 841\.89 595\.28\][\s\S]*%%EOF\s*$/); const xref = Number(/startxref\n(\d+)/.exec(pdf)[1]); assert.equal(pdf.slice(xref, xref + 4), 'xref'); for (const [i, l] of pdf.slice(xref).split('\n').slice(3, 8).entries()) assert.ok(pdf.slice(Number(l.slice(0, 10))).startsWith(`${i + 1} 0 obj`));
  await p.selectOption('#pk', 'own'); for (const [w, h] of [[100, 100], [80, 200], [180, 70], [600, 900], [54, 90]]) { await p.fill('[name=pmw]', String(w)); await p.fill('[name=pmh]', String(h)); await ready(w, h); await read(w > h ? 1100 : 700); if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/poster-${w}.jpg`, Buffer.from((await p.evaluate(() => { const c = window.poster, k = 700 / Math.max(c.width, c.height), d = document.createElement('canvas'); d.width = c.width * k; d.height = c.height * k; d.getContext('2d').drawImage(c, 0, 0, d.width, d.height); return d.toDataURL('image/jpeg', .85); })).split(',')[1], 'base64')); }
  await p.fill('[name=pmw]', '5'); assert.match(await p.textContent('#ps'), /40 到 1200/); await p.reload(); await p.waitForSelector('#pk'); assert.equal(await p.inputValue('#pk'), 'own', '记住上次选的'); await p.selectOption('#pk', 'a5'); await p.selectOption('#pw', ''); await ready(148, 210);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-q=poster]')]); assert.match(d.suggestedFilename(), /摊位海报 广州萤火虫漫展 148×210mm\.png/); if (process.env.SHOTS) await d.saveAs(process.env.SHOTS + '/poster.png');
});
