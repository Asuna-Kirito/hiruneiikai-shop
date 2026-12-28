/* 网络好坏：0 正常，1 慢（用小图），2 很差或开了省流量（动画库、装饰字体也不下载） */
import { store } from '/js/lib/store.js';

/* 两个信号：浏览器自己的判断，和我们量的往返时间。机器忙、服务器刚启动时各自都会误报，所以两个都说慢才算慢。
   iPhone 没有前一个，就要连着两次都慢 */
const c = navigator.connection, seen = store.get('rtt3', null);
let rtt = 0, times = 0;
if (seen && Date.now() - seen.at < 18e5) ({ ms: rtt, times } = seen); // 半小时前的不算数
export const measured = (ms) => { rtt = Math.round(rtt ? Math.min(rtt, ms) * .7 + ms * .3 : ms); times++; store.set('rtt3', { ms: rtt, times, at: Date.now() }); };
const nav = performance.getEntriesByType('navigation')[0];
if (nav && !nav.workerStart && nav.responseStart > nav.requestStart) measured(Math.round(nav.responseStart - nav.requestStart)); // 页面从本机缓存出来的不能算
export const level = () => (location.hostname === 'localhost' ? 0 : c ? (c.saveData || /2g/.test(c.effectiveType || '') ? 2 : c.effectiveType === '3g' && rtt > 400 ? 1 : 0) : rtt > 1500 ? 2 : rtt > 500 ? 1 : 0);
/** 省着来：网确实慢，而且人没有自己打开过特效。关特效，用小一号的画；很差时连动画库和装饰字体也不下载 */
export const lean = () => level() > 0 && (!!c || times > 1) && store.get('fx', null) !== true;
