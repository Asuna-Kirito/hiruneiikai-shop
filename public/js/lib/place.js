/* 主页文字的位置。后台「主页 → 调整文字位置」里拖出来的，电脑和手机各一套。
   x、y 是从原位往右、往下挪了屏幕宽高的百分之几，s 是放大到百分之几，w 是一行最多几个字（0 = 不管）。
   都写成样式变量，用哪一套由 home.css 按屏幕选 */
import { $$, raw } from '/js/lib/dom.js';

const SET = { pc: 'c', phone: 'm' }, VARS = ['x', 'y', 's', 'w'];
export const BLANK = { x: 0, y: 0, s: 100, w: 0 };
export const get = (place, mode, key) => ({ ...BLANK, ...place?.[mode]?.[key] });
function vars(place, key) {
  const out = {};
  for (const [mode, k] of Object.entries(SET)) { const p = get(place, mode, key); if (p.x) out[`--${k}x`] = p.x; if (p.y) out[`--${k}y`] = p.y; if (p.s !== 100) out[`--${k}s`] = p.s / 100; if (p.w) out[`--${k}w`] = p.w + 'em'; }
  return out;
}
/** 写在标签里：能挪的东西都带 data-p */
export const spot = (place, key) => { const s = Object.entries(vars(place, key)).map(([k, v]) => `${k}:${v}`).join(';'); return raw(`data-p="${key}"${s ? ` style="${s}"` : ''}`); };
/** 直接改已经在页面上的：后台拖动时用，不用整页重画 */
export function apply(el, place) { const v = vars(place, el.dataset.p); for (const k of Object.values(SET)) for (const n of VARS) { const name = `--${k}${n}`; if (name in v) el.style.setProperty(name, v[name]); else el.style.removeProperty(name); } }
/** 屏幕比调的时候窄、字比那时候多，都可能挪出屏幕：出去多少就拉回多少，永远看得全 */
export function keepIn(page, gap = 8) {
  const r = page.getBoundingClientRect(); if (!r.width) return;
  for (const el of $$('[data-p]', page)) {
    el.style.removeProperty('--ax'); el.style.removeProperty('--ay'); if (!/--[cm][xysw]/.test(el.getAttribute('style') || '')) continue;
    const b = el.getBoundingClientRect(); if (!b.width) continue;
    const pull = (lo, hi, min, max) => (hi - lo > max - min || lo < min ? min - lo : hi > max ? max - hi : 0), dx = pull(b.left, b.right, r.left + gap, r.right - gap), dy = pull(b.top, b.bottom, r.top + gap, r.bottom - gap);
    if (Math.abs(dx) > .5) el.style.setProperty('--ax', dx + 'px'); if (Math.abs(dy) > .5) el.style.setProperty('--ay', dy + 'px');
  }
}
