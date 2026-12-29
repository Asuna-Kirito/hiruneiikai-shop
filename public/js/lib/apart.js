/* 碰撞：文字块不许叠在一起。只算数，不碰页面。每一块是斜着的长方形 { x, y 中心, w, h, a 转了几度, free 能不能动, over 允许叠放, calm 没调过位置的, wall 本来就钉在那儿的按钮 }。
   大家都能动：撞上了沿最近的方向各退一半；挤不开就挨个找最近的空位；还放不下就整体缩小一点再来。
   只有几个能动（后台正在拖的）：别的不动，它们一起挪到最近的空位。同样的输入结果永远一样，编辑器和顾客那边才对得上 */
const RAD = Math.PI / 180;
const axes = (o) => [[Math.cos(o.a * RAD), Math.sin(o.a * RAD)], [-Math.sin(o.a * RAD), Math.cos(o.a * RAD)]];
/** 在某个方向上占多宽（一半） */
const reach = (o, [x, y]) => { const [u, v] = axes(o); return Math.abs(u[0] * x + u[1] * y) * o.w / 2 + Math.abs(v[0] * x + v[1] * y) * o.h / 2; };
/** 两块叠了多深、往哪推。没叠返回 null */
export function hit(p, q) {
  const far = (Math.hypot(p.w, p.h) + Math.hypot(q.w, q.h)) / 2; if (Math.abs(q.x - p.x) > far || Math.abs(q.y - p.y) > far) return null;
  let best = null; for (const n of [...axes(p), ...axes(q)]) { const d = (q.x - p.x) * n[0] + (q.y - p.y) * n[1], deep = reach(p, n) + reach(q, n) - Math.abs(d); if (deep <= 0.01) return null; if (!best || deep < best.deep - 0.01) best = { deep, x: n[0] * (d < 0 ? -1 : 1), y: n[1] * (d < 0 ? -1 : 1) }; }
  return best;
}
const span = (o) => [reach(o, [1, 0]), reach(o, [0, 1])];
const inside = (o, W, H, gap) => { const [hw, hh] = span(o); o.x = hw * 2 > W - gap * 2 ? W / 2 : Math.max(gap + hw, Math.min(W - gap - hw, o.x)); o.y = hh * 2 > H - gap * 2 ? H / 2 : Math.max(gap + hh, Math.min(H - gap - hh, o.y)); };
const edge = (at, half, size, gap) => Math.max(gap + half - at, at + half - (size - gap)) <= Math.max(0, half * 2 - (size - gap * 2)) + 0.5; // 比画面还宽的，最多探出多出来的那一截
const fits = (o, W, H, gap) => { const [hw, hh] = span(o); return edge(o.x, hw, W, gap) && edge(o.y, hh, H, gap); };
const care = (p, q) => !p.over && !q.over && !(p.calm && q.calm);

/** 几块当一个整体，从现在的地方一圈一圈往外找，离得最近、谁也不碰的地方。找到就挪过去 */
function nearest(group, others, W, H, gap) {
  const clear = (dx, dy) => group.every((o) => { const p = { ...o, x: o.x + dx, y: o.y + dy }; return fits(p, W, H, gap) && !others.some((q) => care(o, q) && hit(p, q)); }), go = (dx, dy) => { for (const o of group) { o.x += dx; o.y += dy; } return true; }; if (clear(0, 0)) return true;
  const step = Math.max(3, Math.min(W, H) / 160), most = Math.hypot(W, H); let ring = 0;
  for (let r = step; r < most; r += step * (1 + ring / 12)) { ring++; const n = Math.min(72, 8 + ring * 4); for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2 + Math.PI / 2, dx = Math.cos(t) * r, dy = Math.sin(t) * r; if (!clear(dx, dy)) continue; let lo = Math.max(0, r - step * (1 + ring / 12)), hi = r; for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; if (clear(Math.cos(t) * m, Math.sin(t) * m)) hi = m; else lo = m; } return go(Math.cos(t) * hi, Math.sin(t) * hi); } }
  return false;
}
/** 互相推，推到谁也不碰为止。推不开返回 false */
function relax(list, all, W, H, gap) {
  for (let n = 0; n < 80; n++) { let bad = false; for (const [p, q] of all) { const m = hit(p, q); if (!m) continue; bad = true; const push = m.deep + 0.5, a = p.wall ? 0 : q.wall ? 1 : 0.5, b = 1 - a; p.x -= m.x * push * a; p.y -= m.y * push * a; q.x += m.x * push * b; q.y += m.y * push * b; if (a) inside(p, W, H, gap); if (b) inside(q, W, H, gap); } if (!bad) return true; }
  return false;
}

/** 推开。返回缩到了几倍（1 是没缩），每块的 x y 直接改掉 */
export function apart(list, W, H, gap = 8) {
  const all = []; for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (care(list[i], list[j])) all.push([list[i], list[j]]); if (!all.some(([p, q]) => hit(p, q))) return 1;
  if (list.some((o) => !o.free && !o.wall)) { const mine = list.filter((o) => o.free && !o.over); if (mine.length) nearest(mine, list.filter((o) => !o.free), W, H, gap); return 1; }
  const start = list.map((o) => [o.x, o.y, o.w, o.h]), reset = (f) => list.forEach((o, i) => { [o.x, o.y] = start[i]; const k = o.wall ? 1 : f; o.w = start[i][2] * k; o.h = start[i][3] * k; });
  for (let f = 1; f > 0.34; f = Math.round((f - 0.05) * 100) / 100) {
    reset(f); if (relax(list, all, W, H, gap)) return f;
    reset(f); const big = list.filter((o) => !o.wall).sort((p, q) => q.w * q.h - p.w * p.h), put = list.filter((o) => o.wall); if (big.every((o) => { inside(o, W, H, gap); const ok = o.over || nearest([o], put, W, H, gap); put.push(o); return ok; })) return f; // 大的先占位，小的找空
  }
  return 0.35;
}
