/* 主页上每样东西的位置。后台「主页 → 编辑主页」里拖出来的，六种设备各存各的，互不影响。
   x、y 是从原位往右、往下挪了屏幕宽高的百分之几；s 是放大到百分之几（只放大自己，不挤别的）；r 是转了多少度；w 是一行最多几个字（0 不管）；
   d 是显不显示：0 照默认，1 显示，-1 不显示。后来加的组件（x- 开头）默认不显示，在哪个设备上放了就在哪个设备上显示。
   at 是 [横向在画面的百分之几, 纵向在这一页的百分之几, 调的时候窗口多宽, 多高, 那时的字号, 那时多宽（像素，图片、多行文字这些跟着窗口变宽窄的才记，0 不管）]：有它就不看 x y，
   换个窗口打开，中心还在同样的地方，大小跟着窗口等比变，构图和调的时候一样。早先存的没有 at，照旧按挪了多少算。z 是没动过、只是跟着一起定住的。o 是允许和别的叠放，l 是锁住了、编辑时拖不动。文字的 s 一直是 100，大小看 at 里的字号。
   都写成样式变量，前缀是设备的字母，用哪一套由 home.css 按屏幕选 */
import { apart } from '/js/lib/apart.js';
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
/** 现在这个窗口算哪种设备。和 home.css 里的分界线一致 */
export function deviceOf(w) {
  const W = w.innerWidth, H = w.innerHeight; if (H <= 430 && W >= H) return 'land'; if (W <= 379) return 'small'; if (W <= 599) return 'phone'; if (W <= 899 || W / H <= .86) return 'tablet'; return W <= 1599 ? 'laptop' : 'pc';
}
/** 没单独调过的设备，那一页照着同类里调过的来，字按画面大小跟着变。横着的手机太矮，照电脑的缩下来字会看不清，不跟 */
const KIN = { pc: ['laptop'], laptop: ['pc'], tablet: ['phone', 'small'], phone: ['small', 'tablet'], small: ['phone', 'tablet'], land: [] };
const pageOf = (key) => key.slice(0, key.indexOf('.')), has = (o, page) => !!o && Object.keys(o).some((key) => pageOf(key) === page);
/** 这一页在这个设备上是跟着谁的；自己调过、或者谁都没调过，返回空 */
export const leader = (place, dev, page) => (has(place?.[dev], page) ? '' : KIN[dev].find((d) => has(place?.[d], page)) || '');
const done = new WeakMap(), ready = new WeakSet();
/** 把跟着别人的都填上。同一份只算一次；后台编辑时每次改完给一份新的 */
export function resolve(place, fresh = false) {
  if (!place || ready.has(place)) return place; if (!fresh && done.has(place)) return done.get(place);
  const out = { v: 2 }, pages = new Set(Object.keys(KIN).flatMap((d) => Object.keys(place[d] || {}).map(pageOf)));
  for (const d of Object.keys(KIN)) { const o = { ...place[d] }; for (const page of pages) { const from = leader(place, d, page); if (from) for (const [key, p] of Object.entries(place[from])) if (pageOf(key) === page) o[key] = p; } if (Object.keys(o).length) out[d] = o; }
  ready.add(out); if (!fresh) done.set(place, out); return out;
}
let table = null; // 最近一次画上去的那份，窗口变了要照着它重新摆
function vars(raw1, key) {
  const place = table = resolve(raw1);
  const out = {};
  for (const [dev, k] of Object.entries(DEVICES)) { const p = place?.[dev]?.[key]; if (!p) continue; if (p.x) out[`--${k}x`] = p.x; if (p.y) out[`--${k}y`] = p.y; if (p.s && p.s !== 100) out[`--${k}s`] = p.s / 100; if (p.r) out[`--${k}r`] = p.r + 'deg'; if (p.w) out[`--${k}w`] = p.w + 'em'; if (p.d > 0) out[`--${k}d`] = 'block'; if (p.d < 0) out[`--${k}h`] = 'hidden'; }
  return out;
}
/** 写在标签里：能挪的东西都带 data-p */
export const spot = (place, key) => { const s = Object.entries(vars(place, key)).map(([k, v]) => `${k}:${v}`).join(';'); return raw(`data-p="${key}"${s ? ` style="${s}"` : ''}`); };
/** 直接改已经在页面上的：后台拖动时用，不用整页重画 */
export function apply(el, place) { const v = vars(place, el.dataset.p); for (const k of Object.values(DEVICES)) for (const n of VARS) { const name = `--${k}${n}`; if (name in v) { if (el.style.getPropertyValue(name) !== String(v[name])) el.style.setProperty(name, v[name]); } else if (el.style.getPropertyValue(name)) el.style.removeProperty(name); } }
/** 有体积、不许叠的：图片、图标、线、形状、小标签本来就是拿来叠的，不算 */
/** 是文字的：大小改的是字号，放不下会换行，不是把整块放大 */
export const LETTERS = '.l1, .l2, .rib, .intro, .x-text, .hd h2, .say p', LEAST = 11; // 再小就看不清了
const SOLID = ':not(.x-img, .x-icon, .x-line, .x-shape, .badge)', deg = (s) => (s && s !== 'none' ? parseFloat(s) || 0 : 0);
/** 斜着量：没转之前多大、转了多少。大字的描边在框外面，也算上 */
function body(el, w, r, p, free) {
  const c = w.getComputedStyle(el), k = c.scale === 'none' ? 1 : parseFloat(c.scale) || 1, b = el.getBoundingClientRect(), title = el.matches('.l1, .l2'), up = title ? deg(w.getComputedStyle(el.closest('h1') || el).rotate) : 0, edge = title ? parseFloat(c.fontSize) * (el.matches('.l1') ? .1 : .24) : 0;
  return { el, x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top, w: (el.offsetWidth + edge) * k, h: (el.offsetHeight + edge) * k, a: deg(c.rotate) + up, free, over: !!p?.o, calm: !p };
}
/** 调的时候和现在差多少倍：按宽、按高取小的 */
export const ratio = (a, w, r) => Math.min(w.innerWidth / a[2], r.height / Math.max(100, a[3] - (w.innerHeight - r.height)));
/** 按 at 摆好，跑出画面的拉回来，撞在一起的推开：窗口怎么变、字多字少，都看得全、不重叠。
    movers 是后台正在拖的那几个：只有它们让开，别的一动不动；不给就是大家一起让 */
const kept = new WeakMap(); // 已经摆好的，和停在哪。后台拖一个的时候，别的不用重摆
export function keepIn(page, movers = null, gap = 8) {
  const r = page.getBoundingClientRect(); if (!r.width) return;
  const w = page.ownerDocument.defaultView, set = table?.[deviceOf(w)] || {}, list = [], still = [];
  for (const el of $$('[data-p]', page)) {
    if (movers && kept.has(el) && !movers.includes(el.dataset.p)) { still.push(el); continue; }
    for (const n of ['--ax', '--ay', '--am', '--aw', '--most', '--rw', '--s', 'font-size']) if (el.style.getPropertyValue(n)) el.style.removeProperty(n);
    const p = set[el.dataset.p], a = p?.at; if (!a && !el.matches('.rib') && !MINE.test((el.getAttribute('style') || '').replace(/\s/g, ''))) continue; if (!el.getClientRects().length) continue;
    if (a) { const k = ratio(a, w, r); el.style.setProperty('--most', r.width * .94 / k + 'px'); el.style.setProperty('--am', String(Math.round(k * 1e4) / 1e4)); if (a[4]) el.style.fontSize = a[4] + 'px'; if (a[5] && !p.w) el.style.setProperty('--aw', a[5] + 'px'); }
    if (p && el.matches(LETTERS)) { // 字号 = 调的时候的 × 大小。换到小画面上太小的，保住最小字号，多出来的换行
      const k = p.s / 100 || 1, am = parseFloat(el.style.getPropertyValue('--am')) || 1, fs = parseFloat(w.getComputedStyle(el).fontSize) || 16, up = Math.max(1, Math.min(LEAST, a?.[4] ? a[4] * k : LEAST) / (fs * k * am)), v = Math.round(fs * k * up * 100) / 100; if (Math.abs(v - fs) > .02) el.style.fontSize = v + 'px'; if (k !== 1) el.style.setProperty('--s', '1');
      if (a?.[5] && !p.w && k * up !== 1) el.style.setProperty('--aw', Math.min(a[5] * k * up, r.width * .94 / am) + 'px');
    } // 字号、宽度用调的时候的，再整块缩放：留边、描边、换行都和那时一样
    list.push([el, a]);
  }
  for (const [el, a] of list) {
    let b = el.getBoundingClientRect(); if (!b.width) continue; const room = () => Math.min(1, (r.width - gap * 2) / b.width, (r.height - gap * 2) / b.height); let fit = el.matches(SOLID) ? room() : 1;
    if (fit < .7 && el.matches('.rib') && !set[el.dataset.p]?.w) { const cs = w.getComputedStyle(el), pad = parseFloat(cs.paddingLeft) * 2, one = el.offsetWidth - pad; el.style.setProperty('--rw', Math.min(one, one * fit / .85 + 4) + 'px'); b = el.getBoundingClientRect(); fit = room(); } // 外语译文特别长：缩太小看不清，还是分成几行
    if (fit < 1) { el.style.setProperty('--am', String((parseFloat(el.style.getPropertyValue('--am')) || 1) * fit)); b = el.getBoundingClientRect(); } // 字比画面还大：先缩到放得下
    let dx = 0, dy = 0; if (a) { dx = r.left + a[0] / 100 * r.width - (b.left + b.width / 2); dy = r.top + a[1] / 100 * r.height - (b.top + b.height / 2); }
    const pull = (lo, hi, min, max) => (hi - lo > max - min || lo < min ? min - lo : hi > max ? max - hi : 0); dx += pull(b.left + dx, b.right + dx, r.left + gap, r.right - gap); dy += pull(b.top + dy, b.bottom + dy, r.top + gap, r.bottom - gap);
    if (Math.abs(dx) > .3) el.style.setProperty('--ax', dx + 'px'); if (Math.abs(dy) > .3) el.style.setProperty('--ay', dy + 'px');
  }
  /* 手上那个变大变小，会把排在它下面的顶走：没动过的回到原来的地方 */
  const off = still.map((el) => { const b = el.getBoundingClientRect(), [x, y] = kept.get(el); return [el, x - (b.left + b.width / 2 - r.left), y - (b.top + b.height / 2 - r.top)]; }).filter((x) => Math.abs(x[1]) > .4 || Math.abs(x[2]) > .4), px = (el, n) => parseFloat(el.style.getPropertyValue(n)) || 0;
  for (const [el, dx, dy] of off) { el.style.setProperty('--ax', px(el, '--ax') + dx + 'px'); el.style.setProperty('--ay', px(el, '--ay') + dy + 'px'); }
  const rest = () => { for (const el of $$('[data-p]', page)) { const b = el.getBoundingClientRect(); if (b.width) kept.set(el, [b.left + b.width / 2 - r.left, b.top + b.height / 2 - r.top]); else kept.delete(el); } };
  const solid = $$('[data-p]' + SOLID, page).filter((el) => el.getClientRects().length && w.getComputedStyle(el).visibility !== 'hidden'); if (solid.length < 2 || !solid.some((el) => set[el.dataset.p])) return rest();
  /* 底下「往下」的按钮、右边的圆点钉死不动，字要绕开。按停稳时的位置算：翻页途中量会偏 */
  const walls = [page.querySelector('.next:not([data-p])'), r.height > w.innerHeight * .8 && page.ownerDocument.getElementById('dots')].filter((e) => e?.getClientRects().length).map((e) => { const b = e.getBoundingClientRect(), W = e.offsetWidth, H = e.offsetHeight, own = page.contains(e); return { x: b.left + b.width / 2 - (own ? r.left : 0), y: own ? r.height - 12 - H / 2 : w.innerHeight / 2 - (w.innerHeight - r.height), w: W, h: H, a: 0, wall: true, calm: true }; });
  const l = solid.map((el) => body(el, w, r, set[el.dataset.p], movers ? movers.includes(el.dataset.p) : true)), was = l.map((o) => [o.x, o.y]), f = apart([...l, ...walls], r.width, r.height, gap);
  l.forEach((o, i) => { const dx = o.x - was[i][0], dy = o.y - was[i][1]; if (f < 1) o.el.style.setProperty('--am', String(Math.round((parseFloat(o.el.style.getPropertyValue('--am')) || 1) * f * 1e4) / 1e4)); if (Math.abs(dx) > .3) o.el.style.setProperty('--ax', px(o.el, '--ax') + dx + 'px'); if (Math.abs(dy) > .3) o.el.style.setProperty('--ay', px(o.el, '--ay') + dy + 'px'); });
  rest();
}
