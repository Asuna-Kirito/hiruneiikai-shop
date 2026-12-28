/* 首屏之后才加载的东西：动画库、装饰字体、离线缓存。网络很差时，前两样只在本机已经有的情况下才用 */
import { boot } from '/js/lib/i18n.js';
import { far, near } from '/js/lib/far.js';
import { lean, level } from '/js/lib/net.js';

const have = async (urls) => { try { for (const u of urls) if (!(await caches.match(u))) return false; return true; } catch { return false; } };
export const worth = async (urls) => level() < 2 || !lean() || have(urls);
const add = (src) => new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src, onload: ok, onerror: no })));
export const script = (src) => add(far(src)).catch((e) => (far(src) === src ? Promise.reject(e) : add(src)));
/** 页面自己要的都到齐了，再轮到不急的 */
export const settled = new Promise((ok) => {
  const go = () => setTimeout(ok, 300);
  if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
});
export async function fonts() {
  await settled;
  if (await worth(boot.fonts || [])) for (const href of boot.fonts || []) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: far(href), onerror() { if (near(this.href) !== this.href) this.href = near(this.href); } }));
}
/** 离线缓存：不额外下载，只把这次已经用到的留一份。网站没打包（开发时）就不装，装过的也撤掉 */
export async function offline() {
  if (!('serviceWorker' in navigator) || window !== top) return;
  try {
    if (!boot.sw) { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); return; }
    await settled;
    await navigator.serviceWorker.register('/sw.js');
    const { active } = await navigator.serviceWorker.ready;
    const used = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => (u.startsWith(location.origin) || (boot.img && u.startsWith(boot.img))) && /^\/(a|admin\/a|fonts|img|vendor|uploads)\//.test(new URL(u).pathname));
    // 网好的时候，在主页就把商店备好：到了展会没信号也点得进去
    active.postMessage({ keep: [...used, location.pathname, ...(boot.shop && level() === 0 ? ['/shop', ...boot.shop] : [])] });
  } catch { /* 装不上就当没有，不影响使用 */ }
}
