/* 网站发了新版，开着的旧页面自己换过去。挑没人动的时候换：开着弹窗、正在打字、刚点过的都先等着，购物车和筛选都存着，换完还在。
   每个新版只换一次：万一中间有缓存一直给旧的，也不会反复刷新 */
import { boot } from '/js/lib/i18n.js';

let want = '', touched = 0;
for (const n of ['pointerdown', 'keydown', 'wheel', 'touchmove']) addEventListener(n, () => { touched = Date.now(); }, { passive: true, capture: true });
const calm = () => document.hidden || (!document.querySelector('dialog[open], .cart.up') && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && Date.now() - touched > 4000);
async function go() {
  if (!calm()) return void setTimeout(go, 1500);
  try { sessionStorage.renewed = want; await caches.delete('page'); } catch { /* 没有离线缓存 */ }
  location.reload();
}
export function renew(build) {
  if (!build || !boot.build || build === boot.build || want || window !== top) return;
  try { if (sessionStorage.renewed === build) return; sessionStorage.probe = '1'; } catch { return; } // 记不住换没换过的，不自动换
  want = build; go();
}
