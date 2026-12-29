/* 主页上每样东西的位置。后台「主页 → 编辑主页」里拖出来的，六种设备各存各的，互不影响。
   x、y 是从原位往右、往下挪了屏幕宽高的百分之几；s 是放大到百分之几（只放大自己，不挤别的）；r 是转了多少度；w 是一行最多几个字（0 不管）；
   d 是显不显示：0 照默认，1 显示，-1 不显示。后来加的组件（x- 开头）默认不显示，在哪个设备上放了就在哪个设备上显示。
   都写成样式变量，前缀是设备的字母，用哪一套由 home.css 按屏幕选 */
import { $$, raw } from '/js/lib/dom.js';

/** 设备 → 样式变量的字母。分界线和 home.css 里的一致 */
export const DEVICES = { pc: 'c', laptop: 'l', tablet: 't', phone: 'm', small: 's', land: 'h' };
const VARS = ['x', 'y', 's', 'r', 'w', 'd', 'h'], MINE = /--[cltmsh][xysrwdh]:/;
export const BLANK = { x: 0, y: 0, s: 100, r: 0, w: 0, d: 0 };
/** 早先只分电脑、手机两套：各抄给同类的几种设备，从此各走各的 */
export function upgrade(p) {
  if (!p || p.v || !(p.pc || p.phone)) return { ...p, v: 2 };
  const c = (x) => JSON.parse(JSON.stringify(x)), out = { v: 2 }; for (const d of Object.keys(DEVICES)) { const from = ['pc', 'laptop'].includes(d) ? p.pc : p.phone; if (from) out[d] = c(from); } return out;
}
export const get = (place, dev, key) => ({ ...BLANK, ...place?.[dev]?.[key] });
function vars(place, key) {
  const out = {};
  for (const [dev, k] of Object.entries(DEVICES)) { const p = place?.[dev]?.[key]; if (!p) continue; if (p.x) out[`--${k}x`] = p.x; if (p.y) out[`--${k}y`] = p.y; if (p.s && p.s !== 100) out[`--${k}s`] = p.s / 100; if (p.r) out[`--${k}r`] = p.r + 'deg'; if (p.w) out[`--${k}w`] = p.w + 'em'; if (p.d > 0) out[`--${k}d`] = 'block'; if (p.d < 0) out[`--${k}h`] = 'hidden'; }
  return out;
}
/** 写在标签里：能挪的东西都带 data-p */
export const spot = (place, key) => { const s = Object.entries(vars(place, key)).map(([k, v]) => `${k}:${v}`).join(';'); return raw(`data-p="${key}"${s ? ` style="${s}"` : ''}`); };
/** 直接改已经在页面上的：后台拖动时用，不用整页重画 */
export function apply(el, place) { const v = vars(place, el.dataset.p); for (const k of Object.values(DEVICES)) for (const n of VARS) { const name = `--${k}${n}`; if (name in v) el.style.setProperty(name, v[name]); else if (el.style.getPropertyValue(name)) el.style.removeProperty(name); } }
/** 屏幕比调的时候窄、字比那时候多，都可能挪出屏幕：出去多少就拉回多少，永远看得全 */
export function keepIn(page, gap = 8) {
  const r = page.getBoundingClientRect(); if (!r.width) return;
  for (const el of $$('[data-p]', page)) {
    el.style.removeProperty('--ax'); el.style.removeProperty('--ay'); if (!MINE.test((el.getAttribute('style') || '').replace(/\s/g, ''))) continue;
    const b = el.getBoundingClientRect(); if (!b.width) continue;
    const pull = (lo, hi, min, max) => (hi - lo > max - min || lo < min ? min - lo : hi > max ? max - hi : 0), dx = pull(b.left, b.right, r.left + gap, r.right - gap), dy = pull(b.top, b.bottom, r.top + gap, r.bottom - gap);
    if (Math.abs(dx) > .5) el.style.setProperty('--ax', dx + 'px'); if (Math.abs(dy) > .5) el.style.setProperty('--ay', dy + 'px');
  }
}
