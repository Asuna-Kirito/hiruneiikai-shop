/* 商品名和规格重复时只写一次；同一商品几种规格归在一起；该分得清的绝不省 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync('public/js/lib/goods.js', 'utf8'), { specOf, byProduct, billLines } = await import('data:text/javascript,' + encodeURIComponent(src.slice(src.indexOf('/* ---------- 商品名和规格怎么一起写'))));
test('该省的省，不该省的留', () => {
  for (const [n, s] of [['星野（中秋）&星野（一番赏连衣裙）决策币', '星野（中秋）&星野（一番赏连衣裙）'], ['星野(临战)&星野(校服)决策币 副本', '星野（临战）&星野（校服）'], ['色纸', '色纸'], ['徽章', '默认'], ['Acrylic Stand', 'acrylic  stand']]) assert.equal(specOf(n, s), '', n);
  for (const [n, s] of [['立牌 A款', 'A款'], ['梦星幻野企划', '镭射票'], ['梦星幻野企划', 'SET'], ['遥星绯誓-进行时', '吧唧'], ['星野白子色纸套装大礼包', '星野白子'], ['色纸', '色纸 签绘版']]) assert.equal(specOf(n, s), s, n + s); assert.equal(specOf('x', ''), '');
});
test('同一商品归在一起，数量、价格、编号都不变；有两种规格时一定写清楚是哪种', () => {
  const l = [[1, 7, '梦星', '镭射票', 1], [2, 8, '决策币甲乙丙', '决策币甲乙', 15], [3, 7, '梦星', '文件夹', 2], [4, 9, '长名字商品', '长名字商品', 1], [5, 9, '长名字商品', '长名字商品 特典', 1]].map(([skuId, productId, name, spec, qty]) => ({ skuId, productId, name, spec, qty, price: 100 })), g = byProduct(l);
  assert.deepEqual(g.map((x) => [x.name, x.items.map((i) => [i.say, i.qty])]), [['梦星', [['镭射票', 1], ['文件夹', 2]]], ['决策币甲乙丙', [['', 15]]], ['长名字商品', [['长名字商品', 1], ['长名字商品 特典', 1]]]]); assert.deepEqual(billLines(l).map((i) => i.skuId).sort(), [1, 2, 3, 4, 5]); assert.equal(billLines(l).filter((i) => i.head).length, 3);
});
