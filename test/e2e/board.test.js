/* 参展公告：自动生成的、点开改的、套模板的，是同一份；快开的展会排在前面 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { boot, day, DESK, nap, PHONE } from './helpers.js';
const shot = async (p, n) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); await nap(700); await p.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }); } };
test('参展公告只有一套内容；刚发的排在快开的展会前面', async (t) => {
  const s = await boot(t, { context: PHONE, noEvent: true }), e = await s.event({ name: '广州萤火虫', city: '广州', place: '保利世贸馆', booth: 'B12', hours: '10:00-17:00', startsOn: day(5), endsOn: day(6) }); await s.event({ name: '夏日祭', startsOn: day(40), endsOn: day(40), place: '国展' }); await s.post({ title: '新刊预告', tag: '发售', body: '内容' });
  const q = s.page; await q.goto(s.base + '/news'); await q.waitForSelector('#news article'); assert.match(await q.locator('#news article').first().textContent(), /新刊预告/); assert.equal(await q.locator('.yr').count(), 1, '同一年只写一次'); await shot(q, 'news-list'); await q.click('[data-n]:has-text("广州萤火虫")'); await q.waitForSelector('.in .article h2:has-text("怎么取货")'); await q.waitForSelector('.in .place-card:has-text("保利世贸馆")'); await shot(q, 'news-auto'); const auto = (await q.locator('.in .article').innerText()).replace(/\s+/g, '');
  const id = (await s.admin('GET', '/posts')).posts.find((x) => x.event?.id === e.id).id, p = await s.adminPage('#/posts/' + id, DESK); await p.waitForSelector('.ProseMirror h2:has-text("怎么取货")'); await p.waitForSelector('.from-ev:has-text("B12")'); await shot(p, 'edit-auto'); await p.locator('.ProseMirror p').last().click(); await p.keyboard.press('End'); await p.keyboard.type('现场可以刷卡。'); await p.click('[data-act=n-save][data-s=on]'); await p.waitForSelector('.toast:has-text("保存"), .toast:has-text("发布")');
  await q.reload(); await q.waitForSelector('.in .article:has-text("现场可以刷卡")'); assert.equal((await q.locator('.in .article').innerText()).replace(/\s+/g, '').replace('现场可以刷卡。', ''), auto, '改之前之后同一套'); assert.equal((await s.admin('GET', '/posts')).posts.filter((x) => x.event?.id === e.id).length, 1);
  await p.goto(s.base + '/admin#/posts/new'); await p.waitForSelector('[data-k=event]'); await p.click('[data-k=event]'); await p.click('.pop [data-ev]:has-text("夏日祭")'); await p.waitForSelector('.ProseMirror h2:has-text("怎么取货")'); assert.equal(await p.inputValue('[name=title]'), ''); assert.match(await p.getAttribute('[name=title]', 'placeholder'), /夏日祭/); await shot(p, 'edit-tpl');
  await q.goto(s.base + '/news?lang=en'); await q.click('[data-n]:has-text("夏日祭")'); await q.waitForSelector('.in .article h2:has-text("How to pick up")');
});
