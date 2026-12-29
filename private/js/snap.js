/* 拖动时的磁吸，和 Photoshop 的智能参考线一样：四条边、中心互相对齐，对画面的边和中线，还认等距。只算数，不碰页面 */
const box = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, x: r.left + r.width / 2, y: r.top + r.height / 2 });
/** 几个框合起来的大框 */
export function union(list) { const l = Math.min(...list.map((r) => r.left)), t = Math.min(...list.map((r) => r.top)), r = Math.max(...list.map((q) => q.right)), b = Math.max(...list.map((q) => q.bottom)); return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t }; }
const shift = (r, dx, dy) => ({ left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy, width: r.width, height: r.height });

/** 横竖两个方向算法一样，用键名区分：lo hi 是这个方向的两头，mid 是中心，p q 是另一个方向的两头 */
const AXIS = { x: { lo: 'l', hi: 'r', mid: 'x', p: 't', q: 'b' }, y: { lo: 't', hi: 'b', mid: 'y', p: 'l', q: 'r' } };
/** 这个方向上能停的地方 */
function stops(axis, m, others, frame) {
  const A = AXIS[axis], out = [], add = (off, line) => out.push({ off, line });
  add(frame[A.mid] - m[A.mid], { at: frame[A.mid], from: frame, page: true }); add(frame[A.lo] - m[A.lo], { at: frame[A.lo], from: frame, page: true }); add(frame[A.hi] - m[A.hi], { at: frame[A.hi], from: frame, page: true });
  for (const o of others) { add(o[A.mid] - m[A.mid], { at: o[A.mid], from: o }); for (const a of [A.lo, A.hi]) for (const b of [A.lo, A.hi]) add(o[b] - m[a], { at: o[b], from: o }); }
  // 等距：同一排里相邻两个之间的空，和它跟旁边那个的空一样大
  const row = others.filter((o) => o[A.p] < m[A.q] && o[A.q] > m[A.p]).sort((a, b) => a[A.lo] - b[A.lo]), size = m[A.hi] - m[A.lo];
  for (let i = 0; i < row.length; i++) for (let j = i + 1; j < row.length; j++) {
    const a = row[i], b = row[j], gap = b[A.lo] - a[A.hi]; if (gap <= 0) continue;
    const room = (gap - size) / 2; if (room > 0) out.push({ off: a[A.hi] + room - m[A.lo], gap: room, same: [[a[A.hi], a[A.hi] + room], [b[A.lo] - room, b[A.lo]]] });
    if (j === i + 1) { out.push({ off: b[A.hi] + gap - m[A.lo], gap, same: [[a[A.hi], b[A.lo]], [b[A.hi], b[A.hi] + gap]] }); out.push({ off: a[A.lo] - gap - m[A.hi], gap, same: [[a[A.lo] - gap, a[A.lo]], [a[A.hi], b[A.lo]]] }); }
  }
  return out;
}
/** r 是拖到这儿的框，others 是别的框，W H 画面大小，tol 多近就吸。返回要再挪多少、画哪些线、标哪些间距 */
export function magnet(r, others, W, H, tol, only = '') {
  const frame = { l: 0, t: 0, r: W, b: H, w: W, h: H, x: W / 2, y: H / 2 }, l = others.map(box), out = { dx: 0, dy: 0, lines: [], gaps: [] };
  for (const axis of ['x', 'y']) {
    if (only && only !== axis) continue; const near = stops(axis, box(r), l, frame).filter((s) => Math.abs(s.off) <= tol).sort((a, b) => Math.abs(a.off) - Math.abs(b.off) || !!a.gap - !!b.gap); if (near.length) out['d' + axis] = near[0].off;
  }
  const m = box(shift(r, out.dx, out.dy)); // 吸好以后，正好对上的全都画出来
  for (const axis of ['x', 'y']) {
    if (only && only !== axis) continue; const A = AXIS[axis], hit = stops(axis, m, l, frame).filter((s) => Math.abs(s.off) < 0.6), at = new Map();
    for (const { line } of hit) if (line) { const k = Math.round(line.at), old = at.get(k), p = Math.min(m[A.p], line.from[A.p], old?.a ?? Infinity), q = Math.max(m[A.q], line.from[A.q], old?.b ?? -Infinity); at.set(k, { axis, at: line.at, a: p, b: q, page: line.page || old?.page }); }
    out.lines.push(...at.values()); const g = hit.find((s) => s.gap); if (g) for (const [a, b] of g.same) out.gaps.push({ axis, a, b, at: (Math.max(m[A.p], 0) + m[A.q]) / 2, n: Math.round(g.gap) });
  }
  return out;
}
/** 拉大小时：中心不动，边碰到别的边就吸住。返回放大到几倍 */
export function magnetSize(r, k, others, W, H, tol) {
  const c = box(r); let best = null; const tryOn = (edge, half) => { const want = Math.abs(edge) / half; if (half > 1 && Math.abs(want - k) * half <= tol && (!best || Math.abs(want - k) * half < best[1])) best = [want, Math.abs(want - k) * half]; };
  for (const o of [{ l: 0, r: W, t: 0, b: H }, ...others.map(box)]) { for (const e of [o.l, o.r]) tryOn(e - c.x, c.w / 2); for (const e of [o.t, o.b]) tryOn(e - c.y, c.h / 2); }
  return best ? best[0] : k;
}
/** 对齐、平均分布。list 是 [[编号, 框]]，只有一个时对着画面排。返回 [[编号, 横挪, 竖挪]] */
export function arrange(kind, list, W, H) {
  const all = list.length > 1 ? union(list.map((x) => x[1])) : { left: 0, top: 0, right: W, bottom: H, width: W, height: H };
  if (kind === 'dx' || kind === 'dy') {
    const [lo, size] = kind === 'dx' ? ['left', 'width'] : ['top', 'height'], l = [...list].sort((a, b) => a[1][lo] - b[1][lo]), gap = (all[size] - l.reduce((n, x) => n + x[1][size], 0)) / (l.length - 1); let at = all[lo];
    return l.map(([id, r]) => { const d = at - r[lo]; at += r[size] + gap; return kind === 'dx' ? [id, d, 0] : [id, 0, d]; });
  }
  return list.map(([id, r]) => [id, ({ l: all.left - r.left, c: all.left + all.width / 2 - r.left - r.width / 2, r: all.right - r.right })[kind] ?? 0, ({ t: all.top - r.top, m: all.top + all.height / 2 - r.top - r.height / 2, b: all.bottom - r.bottom })[kind] ?? 0]);
}
