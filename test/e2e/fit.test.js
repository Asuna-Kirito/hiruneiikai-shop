/* 排版检测：主页每一页、四十多种窗口大小，直接量每一块的位置。不许互相压住、不许伸到够不着的地方、页码点不许压在内容上。
   各页都叠在同一个位置，藏着的页也有尺寸，所以不用真的翻页，几秒量完 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, nap } from './helpers.js';

/** 宽屏矮窗（浏览器带书签栏、缩放 125% / 150%、分屏）最容易出事，所以高度量得密 */
const SIZES = [
  ...[900, 1024, 1280, 1366, 1536, 1600, 1920, 2000, 2560].flatMap((w) => [480, 560, 620, 680, 740, 809, 900, 1080, 1300].map((h) => [w, h])).filter(([w, h]) => w / h < 4.2),
  [320, 568], [360, 640], [375, 667], [390, 664], [390, 844], [412, 915], [430, 932], [600, 960], [768, 1024], [820, 1180], [1024, 1366], [667, 375], [844, 390], [932, 430],
];
function measure(flow) {
  const PARTS = '.who, .soonest, .next, .goods .hd em, .hd h2, .hd .to, .belt-view, .board, .board header, .board ul, .board .more, .soon h3, .soon a, .crest > i, .crest .lockup, .ways-h h2, .door, .more-links, #foot, .wall button, .say > *, .banner button', bad = [];
  const name = (e) => (e.closest('.soon') ? '近期场次 ' : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : e.tagName.toLowerCase());
  const hit = (a, b, d = 2) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > d && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > d;
  const top = document.querySelector('.top').getBoundingClientRect().bottom, dots = [...document.querySelectorAll('#dots button')].map((b) => b.getBoundingClientRect()).filter((r) => r.width).map((r) => { const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; return { left: x - 7, right: x + 7, top: y - 13, bottom: y + 13 }; });
  for (const page of document.querySelectorAll('#deck > .page')) {
    const box = page.querySelector('.page-in'), b = box.getBoundingClientRect(), scrolls = flow || box.scrollHeight > box.clientHeight + 1, parts = [...page.querySelectorAll(PARTS)].map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.height), say = (x) => bad.push(`${page.id} ${x}`);
    for (const [e, r] of parts) {
      const inList = e.closest('.soon ul'); // 横着滚的列表里，右边露一半正常
      if (r.top + box.scrollTop < Math.max(top, b.top) - 2) say(`${name(e)} 伸到顶上去了，滚不到`);
      if (r.bottom > innerHeight + 2 && !scrolls) say(`${name(e)} 伸到屏幕下面，滚不到`);
      if (!inList && !e.matches('.goods .hd em, .belt-view') && (r.left < -2 || r.right > innerWidth + 2)) say(`${name(e)} 左右超出屏幕`);
      if (!scrolls && !e.matches('.goods .hd em, .who, .belt-view, #foot')) for (const d of dots) if (hit(r, d, 0)) { say(`页码点压在 ${name(e)} 上`); break; }
    }
    for (const e of page.querySelectorAll('.belt-btn button')) { const r = e.getBoundingClientRect(); if (r.width && dots.some((d) => r.left < d.right && r.right > d.left)) say('页码点压在商品带的箭头上'); }
    if (!scrolls || page.id === 'goods') for (const t of page.querySelectorAll('.belt-view')) { const s = getComputedStyle(t), end = t.getBoundingClientRect().right - parseFloat(s.getPropertyValue('--gutter') || 0); if (dots.some((d) => d.left < end)) say('页码点压在商品卡上'); }
    const em = page.querySelector('.goods .hd em'); if (em && !flow) { const r = em.getBoundingClientRect(), end = r.right - (parseFloat(getComputedStyle(em).getPropertyValue('--gutter')) || 0); if (dots.some((d) => d.left < end && d.top < r.bottom - 8 && d.bottom > r.top + 8)) say('页码点压在 SHOP 上'); }
    if (page.id === 'goods' && (flow ? b.height > innerHeight : scrolls) && innerHeight >= 560) say('商店页一屏放不下');
    if (page.id === 'news' && !flow && scrolls && innerHeight >= 560 && innerWidth >= 900) say('公告页一屏放不下');
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) { const [p, r] = parts[i], [q, s] = parts[j]; if (!p.contains(q) && !q.contains(p) && hit(r, s)) say(`${name(p)} 和 ${name(q)} 压在一起`); }
  }
  return [...new Set(bad)];
}

for (const flow of [false, true]) test(`各种窗口大小，每一页都不压、不出界${flow ? '（特效关）' : ''}`, { timeout: 180000 }, async (t) => {
  const s = await boot(t);
  for (let i = 0; i < 9; i++) await s.product({ name: '镭射票特别长的名字' + i, tag: 'HOT' });
  for (let i = 1; i < 4; i++) await s.event({ name: '上海同人展第' + i + '回', city: '上海', place: '国家会展中心 3 号馆', booth: 'A12', hours: '10:00–16:30', startsOn: day(i * 4), endsOn: day(i * 4 + 1) });
  await s.admin('PUT', '/follow', { taobao: { url: 'https://shop1.taobao.com/' }, pdd: { url: 'https://mobile.yangkeduo.com/' }, qq: { no: '123456789', question: 'x', answers: ['x'] } });
  const { site } = await s.admin('GET', '/settings'), blocks = site.blocks.map((b) => b.type === 'news' ? { ...b, items: Array.from({ length: 12 }, (_, i) => ({ id: '', date: day(-i), tag: '通知', text: '第' + i + '条公告', body: '内容' })) } : b.type === 'text' ? { ...b, body: '我们是画星野的同人社团。\n'.repeat(6) } : b);
  await s.admin('PUT', '/site', { ...site, blocks });
  const bad = [];
  for (const lang of flow ? ['zh-CN'] : ['zh-CN', 'en', 'ja']) {
    const c = await s.context({ viewport: { width: 1280, height: 800 }, reducedMotion: flow ? 'reduce' : 'no-preference' }); await c.addCookies([{ name: 'lang', value: lang, url: s.base }]); const p = await c.newPage();
    await p.goto(s.base + '/'); await p.waitForSelector('.belt .tile', { state: 'attached' }); await p.waitForSelector(flow ? '#deck.flow' : '#deck:not(.flow)'); await p.evaluate(() => document.fonts.ready); await nap(1500);
    for (const [width, height] of lang === 'zh-CN' ? SIZES : SIZES.filter((_, i) => i % 3 === 0)) { await p.setViewportSize({ width, height }); await nap(60); let found = await p.evaluate(measure, flow); if (found.length) { await nap(500); found = await p.evaluate(measure, flow); } /* 刚缩放完可能还没排好，稳定后仍有才算 */ for (const x of found) bad.push(`${width}×${height} ${lang} ${x}`); }
    await c.close();
  }
  assert.deepEqual(bad, []);
});
