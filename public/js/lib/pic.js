/* 背景画：选哪一档、只下载一次。首屏先当普通背景显示，动画库到了再交给画布，两边用的是同一份 */
import { far } from '/js/lib/far.js';
import { lean } from '/js/lib/net.js';
import { mid } from '/js/lib/ui.js';

/** 没传图时的默认背景：现画一张夜空，月亮、灯火、几圈光环。1600×750 */
let drawn = '';
export function own() {
  if (drawn) return drawn;
  const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 750 }), g = c.getContext('2d'); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sky = g.createLinearGradient(0, 0, 500, 750); for (const [k, v] of [[0, '#1b2450'], [.45, '#3a3f7d'], [.75, '#7a5a8f'], [1, '#d58a9c']]) sky.addColorStop(k, v); g.fillStyle = sky; g.fillRect(0, 0, 1600, 750);
  const glow = (x, y, r, color, a = 1) => { const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, color); f.addColorStop(1, 'rgb(255 255 255 / 0)'); g.globalAlpha = a; g.fillStyle = f; g.fillRect(x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; };
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgb(255 255 255 / ${.2 + rnd() * .5})`; g.beginPath(); g.arc(rnd() * 1600, rnd() * 420, .6 + rnd() * 1.4, 0, 7); g.fill(); }
  glow(300, 170, 330, 'rgb(255 214 170 / .55)'); g.fillStyle = '#ffe3bd'; g.beginPath(); g.arc(300, 170, 92, 0, 7); g.fill();
  glow(1050, 420, 520, 'rgb(255 156 195 / .5)'); g.lineCap = 'round';
  for (const [r, w, v] of [[96, 26, .85], [158, 6, .7], [214, 18, .6]]) { g.strokeStyle = `rgb(255 170 206 / ${v})`; g.lineWidth = w; g.beginPath(); g.ellipse(1010, 360, r * 1.25, r, -.12, 0, 7); g.stroke(); }
  for (const s0 of [-1, 1]) { g.fillStyle = 'rgb(255 170 206 / .75)'; g.beginPath(); g.ellipse(1010 + s0 * 350, 360 - s0 * 42, 74, 14, -.12, 0, 7); g.fill(); }
  for (let i = 0; i < 26; i++) { const x = rnd() * 1600, y = 120 + rnd() * 600, r = 8 + rnd() * 20; glow(x, y, r * 4, 'rgb(255 205 130 / .5)', .8); g.fillStyle = 'rgb(255 224 165 / .85)'; g.beginPath(); g.roundRect(x - r * .5, y - r * .65, r, r * 1.3, r * .3); g.fill(); }
  g.fillStyle = 'rgb(32 26 70 / .6)'; for (const [y, h] of [[640, 60], [690, 40]]) { g.beginPath(); g.moveTo(0, 750); for (let x = 0; x <= 1600; x += 80) g.lineTo(x, y - Math.sin(x / 170 + y) * h * .5 - rnd() * 14); g.lineTo(1600, 750); g.fill(); }
  return (drawn = c.toDataURL('image/jpeg', .9));
}
export const tall = () => innerWidth / innerHeight < .86;
export const choose = (url, thin = lean()) => (url ? (thin || innerWidth < 700 ? mid(url) : url) : own());

const got = new Map(), STUCK = 5500;
/** 取一张图。ms 不为 0 时，这么久没有动静就掐断：连不上、开了头却不再来数据，都算。慢但一直在下的不掐，不然弱网要从头再下一遍 */
async function take(u, ms = 0) {
  const c = ms && self.AbortController ? new AbortController() : null; let t, late;
  const dead = new Promise((_, no) => { late = () => { no(new Error('timeout')); c?.abort(); }; }), wait = () => { clearTimeout(t); if (ms) t = setTimeout(late, ms); };
  const load = async () => {
    const r = await fetch(u, { priority: 'high', ...(c && { signal: c.signal }) }); if (!r.ok) throw r;
    if (!ms || !r.body?.getReader) { clearTimeout(t); return r.blob(); }
    const rd = r.body.getReader(), l = []; for (;;) { wait(); const { done, value } = await rd.read(); if (done) break; l.push(value); }
    return new Blob(l, { type: r.headers.get('content-type') || '' });
  };
  wait();
  try { return URL.createObjectURL(await Promise.race([load(), dead])); } finally { clearTimeout(t); }
}
/** 下载一次，之后都用本机这份。图片域名连不上、卡住了就回本站取 */
export const grab = (src) => { if (src.startsWith('data:')) return Promise.resolve(src); if (!got.has(src)) got.set(src, take(far(src), far(src) === src ? 0 : STUCK).catch((e) => (far(src) === src ? Promise.reject(e) : take(src)))); return got.get(src); };
export const held = (src) => got.get(src);
