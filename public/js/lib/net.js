/* 网络好坏：0 正常，1 慢（用小图），2 很差或开了省流量（动画库、装饰字体也不下载） */
import { store } from '/js/lib/store.js';

const c = navigator.connection, seen = store.get('rtt', null);
/** 最近一次实测的往返时间。iPhone 没有网络接口可问，只能自己量；半小时前的不算数 */
let rtt = seen && Date.now() - seen.at < 18e5 ? seen.ms : 0;
export const measured = (ms) => { rtt = rtt ? Math.round(rtt * .4 + ms * .6) : ms; store.set('rtt', { ms: rtt, at: Date.now() }); };
const nav = performance.getEntriesByType('navigation')[0];
if (nav && !nav.workerStart && nav.responseStart > nav.requestStart) measured(Math.round(nav.responseStart - nav.requestStart)); // 页面从本机缓存出来的不能算
export const level = () => (c?.saveData || /2g/.test(c?.effectiveType || '') || rtt > 1500 ? 2 : rtt > 500 || c?.effectiveType === '3g' ? 1 : 0);
/** 省着来：网慢，而且人没有自己打开过特效。不下载动画库和装饰字体，用小一号的画 */
export const lean = () => level() > 0 && store.get('fx', null) !== true;
