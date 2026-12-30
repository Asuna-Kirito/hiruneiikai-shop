/* 遮挡检测：每一页、每种屏幕、每种语言，逐个文字检查有没有被别的东西盖住、有没有两段文字叠在一起、有没有被裁掉半截 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, day, nap } from './helpers.js';

/** 在页面里跑。返回有问题的文字和盖住它的元素 */
function check() {
  const SKIP = '.hd em, .side, .lockup, .mark, .toast, .tap, script, style, .leave, .slip .ring, .seg, option', out = [], boxes = [], modal = [...document.querySelectorAll('dialog[open]')].at(-1) || document.querySelector('#cart.up');
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const n = w.currentNode, e = n.parentElement; if (!n.data.trim() || e.closest(SKIP) || (modal && !modal.contains(e)) || e.closest('[inert]')) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.opacity === '0' || cs.clipPath.startsWith('inset(50%')) continue;
    const g = document.createRange(); g.selectNodeContents(n);
    for (const r of g.getClientRects()) {
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      let clip = false; for (let a = e; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const b = a.getBoundingClientRect(); if (r.left < b.left - 2 || r.right > b.right + 2 || r.top < b.top - 2 || r.bottom > b.bottom + 2) clip = true; } } if (clip) continue; // 滚动区里露一半的正常
      for (const [fx, fy] of [[.5, .5], [.1, .5], [.9, .5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue; const h = document.elementFromPoint(x, y); if (h && h !== e && !e.contains(h) && !h.contains(e)) { const s = h.closest('.top, .shead, .tools, #cart, #dots, .tabs, .next'); if (s && !s.contains(e)) { if (s.matches('.top, .shead, .tools, #cart')) continue; } out.push(`「${n.data.trim().slice(0, 14)}」被 ${h.tagName.toLowerCase()}.${String(h.className?.baseVal ?? h.className).slice(0, 24)} 盖住`); break; } }
      boxes.push([r, n.data.trim().slice(0, 14), e]);
    }
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const [a, x, p] = boxes[i], [b, y, q] = boxes[j]; if (p === q || p.contains(q) || q.contains(p)) continue; if (p.closest('#cart, .shead, .tools, .top') !== q.closest('#cart, .shead, .tools, .top')) continue; const ow = Math.min(a.right, b.right) - Math.max(a.left, b.left), oh = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (ow > 3 && oh > Math.min(a.height, b.height) * .34) out.push(`「${x}」和「${y}」叠在一起`); }
  return [...new Set(out)];
}

test('文字不被遮挡、不重叠', { timeout: 420000 }, async (t) => {
  const s = await boot(t), p0 = await s.product({ name: '亚克力立牌特别长的名字要换行', category: '周边', skus: [{ specName: 'A 款', price: 3800 }, { specName: 'B 款', price: 3800 }, { specName: '一整套加特典', price: 7000 }] });
  for (let i = 0; i < 6; i++) await s.product({ name: '徽章' + i, links: { taobao: 'https://item.taobao.com/1', pdd: 'https://mobile.yangkeduo.com/1', booth: 'https://a.booth.pm/1', amazon: 'https://www.amazon.co.jp/1' } });
  await s.admin('PUT', '/events/' + s.E, { name: '上海同人展', city: '上海', place: '国家会展中心 3 号馆', booth: 'A12', hours: '10:00–16:30', startsOn: day(4), endsOn: day(5), status: 'on', accepting: true });
  await s.admin('PUT', '/follow', { taobao: { url: 'https://shop1.taobao.com/' }, pdd: { url: 'https://mobile.yangkeduo.com/' }, qq: { no: '123456789', question: 'x', answers: ['x'] } });
  const bad = [];
  for (const [width, height] of [[360, 740], [390, 844], [820, 1180], [1180, 760], [1440, 900], [1920, 1000]]) for (const lang of width === 390 || width === 1440 ? ['zh-CN', 'zh-TW', 'en', 'ja'] : ['zh-CN']) {
    const c = await s.context({ viewport: { width, height }, isMobile: width < 900, hasTouch: width < 900 }); await c.addCookies([{ name: 'lang', value: lang, url: s.base }]); const p = await c.newPage(), see = async (name) => { for (const x of await p.evaluate(check)) bad.push(`${width} ${lang} ${name}：${x}`); };
    await p.goto(s.base + '/'); await p.waitForSelector('.belt .tile', { state: 'attached' }); await nap(1700); await see('首屏'); for (const n of ['news', 'goods', 'follow']) { await p.keyboard.press('PageDown'); await nap(1750); await see(n); }
    await p.goto(s.base + '/shop'); await p.waitForSelector('#list .tile'); await nap(400); await see('商店'); await p.locator(`.tile[data-pid="${p0.id}"] .spec`).click(); await p.locator('#sheet .rows [data-act=inc]').first().click(); await nap(900); await see('选规格'); if (await p.isVisible('#sheet')) { await p.goBack(); await nap(500); }
    await p.evaluate(() => scrollTo(0, 300)); await nap(200); await see('往下滚'); await p.evaluate(() => { location.hash = '#/p/' + document.querySelector('.tile').dataset.pid; }); await nap(700); await see('详情'); await p.evaluate(() => { location.hash = '#/checkout'; }); await nap(700); await see('结算');
    await p.fill('#email', 'a@b.com'); await p.click('[data-act=submit]'); await p.click('.ask [value=ok]'); await p.waitForSelector('.slip'); await nap(3600); await see('票'); await p.evaluate(() => { location.hash = '#/orders'; }); await nap(600); await see('我的订单'); await p.evaluate(() => { location.hash = '#/find'; }); await nap(500); await see('找回');
    await p.goto(s.base + '/shop/online'); await p.waitForSelector('.buy'); await nap(400); await see('网购'); await p.goto(s.base + '/news'); await p.waitForSelector('.newsroom article'); await nap(400); await p.locator('[data-n]').first().click(); await see('全部公告'); await c.close();
  }
  assert.deepEqual(bad, []);
});
