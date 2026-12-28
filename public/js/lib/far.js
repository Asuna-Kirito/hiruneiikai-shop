/* 图片、动画库、装饰字体走单独的域名（.env 里的 IMG_HOST，可以套 Cloudflare）。没设就都在本站。连不上时回本站取。
   页面脚本和主样式留在本站：它们少了页面打不开，不能押在别处 */
import { boot } from '/js/lib/i18n.js';

const HOST = boot.img || '', MINE = /^\/(uploads\/|img\/scene\/|a\/(anim|fonts)-)/;
export const far = (u) => (HOST && u && MINE.test(u) ? HOST + u : u);
export const near = (u) => (HOST && u?.startsWith(HOST) ? u.slice(HOST.length) : u);
