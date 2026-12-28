/* 背景画：选哪一档、只下载一次。首屏先当普通背景显示，动画库到了再交给画布，两边用的是同一份 */
import { far } from '/js/lib/far.js';
import { lean } from '/js/lib/net.js';
import { mid } from '/js/lib/ui.js';

/** 内置的那幅。换图时文件名也要换，否则看过的人拿到的是旧缓存。crop 是手机版截的那一段 */
export const OWN = { a: '/img/scene/hoshino-2.webp', small: '/img/scene/hoshino-2-m.webp', depth: '/img/scene/depth.webp', slim: '/img/scene/hoshino-2-s.webp', wide: '/img/scene/hoshino-2-w.webp', crop: [.14375, 0, .625, 1] };
export const tall = () => innerWidth / innerHeight < .86;
export const cropped = () => innerWidth < 700 && tall(); // 只有手机竖着拿才用裁过的那张，宽屏用整幅
export const choose = (url, thin = lean()) => (url ? (thin || innerWidth < 700 ? mid(url) : url) : cropped() ? (thin ? OWN.slim : OWN.small) : thin ? OWN.wide : OWN.a);

const got = new Map(), take = async (u) => { const r = await fetch(u, { priority: 'high' }); if (!r.ok) throw r; return URL.createObjectURL(await r.blob()); };
/** 下载一次，之后都用本机这份。图片域名连不上就回本站取 */
export const grab = (src) => { if (!got.has(src)) got.set(src, take(far(src)).catch((e) => (far(src) === src ? Promise.reject(e) : take(src)))); return got.get(src); };
export const held = (src) => got.get(src);
