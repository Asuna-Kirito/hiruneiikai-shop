/* 二维码解码器，只给测试用：像手机一样从一张灰度图里找码、纠错、读出文字。和画码的代码没有任何共用，画错了这里就读不出来 */
const EC = { 1: { H: [17, [[1, 9]]], Q: [13, [[1, 13]]], M: [10, [[1, 16]]] }, 2: { H: [28, [[1, 16]]], Q: [22, [[1, 22]]], M: [16, [[1, 28]]] }, 3: { H: [22, [[2, 13]]], Q: [18, [[2, 17]]], M: [26, [[1, 44]]] }, 4: { H: [16, [[4, 9]]], Q: [26, [[2, 24]]], M: [18, [[2, 32]]] }, 5: { H: [22, [[2, 11], [2, 12]]], Q: [18, [[2, 15], [2, 16]]], M: [24, [[2, 43]]] }, 6: { H: [28, [[4, 15]]], Q: [24, [[4, 19]]], M: [16, [[4, 27]]] }, 7: { H: [26, [[4, 13], [1, 14]]], Q: [18, [[2, 14], [4, 15]]], M: [18, [[4, 31]]] }, 8: { H: [26, [[4, 14], [2, 15]]], Q: [22, [[4, 18], [2, 19]]], M: [22, [[2, 38], [2, 39]]] }, 9: { H: [24, [[4, 12], [4, 13]]], Q: [20, [[4, 16], [4, 17]]], M: [22, [[3, 36], [2, 37]]] }, 10: { H: [28, [[6, 15], [2, 16]]], Q: [24, [[6, 19], [2, 20]]], M: [26, [[4, 43], [1, 44]]] } };
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const X = new Uint8Array(512), L = new Uint8Array(256); for (let i = 0, x = 1; i < 255; i++) { X[i] = X[i + 255] = x; L[x] = i; x <<= 1; if (x & 256) x ^= 285; }
const mul = (a, b) => (a && b ? X[L[a] + L[b]] : 0), inv = (a) => X[255 - L[a]];

/** 里德-所罗门纠错。返回改了几个字节，改不过来返回 -1 */
function fix(w, ec) {
  const S = Array.from({ length: ec }, (_, i) => w.reduce((a, v) => mul(a, X[i]) ^ v, 0)); if (S.every((v) => !v)) return 0;
  let C = [1], B = [1], l = 0, m = 1, b = 1;
  for (let n = 0; n < ec; n++) { let d = S[n]; for (let i = 1; i <= l; i++) d ^= mul(C[i] || 0, S[n - i]); if (!d) { m++; continue; } const T = [...C], k = mul(d, inv(b)); B.forEach((v, i) => { C[i + m] = (C[i + m] || 0) ^ mul(k, v); }); if (2 * l <= n) { l = n + 1 - l; B = T; b = d; m = 1; } else m++; }
  const bad = []; for (let i = 0; i < w.length; i++) { const x = X[(255 - i) % 255]; let v = 0; for (let k = l; k >= 0; k--) v = mul(v, x) ^ (C[k] || 0); if (!v) bad.push(i); }
  if (bad.length !== l) return -1;
  const O = Array.from({ length: ec }, (_, i) => { let v = 0; for (let k = 0; k <= Math.min(i, l); k++) v ^= mul(C[k] || 0, S[i - k]); return v; });
  for (const i of bad) { const x = X[(255 - i) % 255]; let n = 0, d = 0, p = 1; for (const v of O) { n ^= mul(v, p); p = mul(p, x); } for (let k = 1; k <= l; k += 2) { let q = 1; for (let j = 1; j < k; j++) q = mul(q, x); d ^= mul(C[k] || 0, q); } if (!d) return -1; w[w.length - 1 - i] ^= mul(X[i % 255], mul(n, inv(d))); }
  return bad.length;
}
export function readQr(gray, w, h) {
  const hist = new Uint32Array(256); for (const v of gray) hist[v]++; let sum = 0, all = 0; hist.forEach((n, i) => { all += n * i; }); let nb = 0, best = -1, cut = 128; for (let i = 0; i < 256; i++) { nb += hist[i]; sum += i * hist[i]; const nf = gray.length - nb; if (!nb || !nf) continue; const v = nb * nf * (sum / nb - (all - sum) / nf) ** 2; if (v > best) { best = v; cut = i; } }
  const dark = (x, y) => gray[Math.round(y) * w + Math.round(x)] <= cut, spots = [];
  const near = (r) => { const u = r.reduce((a, b) => a + b, 0) / 7; return u >= 1.5 && [1, 1, 3, 1, 1].every((k, i) => Math.abs(r[i] - k * u) < k * u * .55) && u; };
  const cross = (x, y, dx, dy) => { const r = [0, 0, 0, 0, 0]; const go = (s) => { let px = x, py = y, k = 2; const seq = s > 0 ? [2, 3, 4] : [2, 1, 0]; for (const j of seq) { const want = j % 2 === 0; while (px >= 0 && py >= 0 && px < w && py < h && dark(px, py) === want) { r[j]++; px += dx * s; py += dy * s; } k = j; } return k; }; go(1); const f = r[2]; go(-1); r[2]--; const u = near(r); return u ? { u, c: (f - (r[2] - f + 1)) / 2 } : null; };
  for (let y = 0; y < h; y += Math.max(1, h >> 9)) { const runs = []; let s = 0; for (let x = 1; x <= w; x++) if (x === w || dark(x, y) !== dark(x - 1, y)) { runs.push([s, x - s, dark(x - 1, y)]); s = x; } for (let i = 0; i + 4 < runs.length; i++) { if (!runs[i][2]) continue; const u = near(runs.slice(i, i + 5).map((r) => r[1])); if (!u) continue; const cx = runs[i + 2][0] + runs[i + 2][1] / 2, v = cross(Math.floor(cx), y, 0, 1); if (!v || Math.abs(v.u - u) > u * .4) continue; const cy = y + v.c, z = cross(Math.floor(cx), Math.round(cy), 1, 0); if (!z) continue; const X0 = Math.floor(cx) + z.c, o = spots.find((p) => Math.hypot(p.x - X0, p.y - cy) < u * 3); if (o) { o.x = (o.x * o.n + X0) / (o.n + 1); o.y = (o.y * o.n + cy) / (o.n + 1); o.u = (o.u * o.n + (u + v.u) / 2) / (o.n + 1); o.n++; } else spots.push({ x: X0, y: cy, u: (u + v.u) / 2, n: 1 }); } }
  const top = spots.sort((a, b) => b.n - a.n).slice(0, 8); let pick = null, least = Infinity;
  for (const a of top) for (const b of top) for (const c of top) { if (a === b || b === c || a === c) continue; const ab = [b.x - a.x, b.y - a.y], ac = [c.x - a.x, c.y - a.y], x = Math.hypot(...ab), y = Math.hypot(...ac); if (ab[0] * ac[1] - ab[1] * ac[0] <= 0) continue; const e = Math.abs(ab[0] * ac[0] + ab[1] * ac[1]) / (x * y) + Math.abs(x - y) / x + (Math.abs(a.u - b.u) + Math.abs(a.u - c.u)) / a.u; if (e < least) { least = e; pick = [a, b, c]; } }
  if (!pick || least > .5) throw new Error('找不到三个角，候选 ' + spots.length);
  const [A, B, C] = pick, span = Math.hypot(B.x - A.x, B.y - A.y), lean = Math.abs(Math.atan2(B.y - A.y, B.x - A.x)) % (Math.PI / 2), u = (A.u + B.u + C.u) / 3 * Math.cos(Math.min(lean, Math.PI / 2 - lean));
  const guess = Math.round((span / u + 7 - 17) / 4); let why; // 歪着拍时格子大小估不准，前后几个版本都试试
  for (const ver of [0, 1, -1, 2, -2, 3, -3].map((d) => guess + d)) if (ver >= 1 && ver <= 10) try { return at(ver); } catch (e) { why ||= e; }
  throw why || new Error('版本 ' + guess);
  function at(ver) {
  const n = ver * 4 + 17;
  const bit = (c, r) => { const a = (c - 3) / (n - 7), b = (r - 3) / (n - 7); return dark(A.x + (B.x - A.x) * a + (C.x - A.x) * b, A.y + (B.y - A.y) * a + (C.y - A.y) * b); };
  let f = 0; for (const [c, r] of [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]]) f = f << 1 | bit(c, r);
  let fmt = 0, dist = 99; for (let v = 0; v < 32; v++) { let d = v << 10; for (let i = 14; i >= 10; i--) if (d >> i & 1) d ^= 0x537 << (i - 10); let e = ((v << 10 | d) ^ 0x5412) ^ f, k = 0; while (e) { k += e & 1; e >>= 1; } if (k < dist) { dist = k; fmt = v; } } if (dist > 3) throw new Error('格式信息读不出');
  const lv = { 0: 'M', 2: 'H', 3: 'Q' }[fmt >> 3], mask = fmt & 7, M = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2][mask];
  const al = ALIGN[ver], fixed = (c, r) => (r < 9 && c < 9) || (r < 9 && c >= n - 8) || (r >= n - 8 && c < 9) || r === 6 || c === 6 || (ver > 6 && ((r < 6 && c >= n - 11) || (c < 6 && r >= n - 11))) || al.some((y) => al.some((x) => !((x === 6 && y === 6) || (x === 6 && y === al.at(-1)) || (y === 6 && x === al.at(-1))) && Math.abs(x - c) < 3 && Math.abs(y - r) < 3));
  const bits = []; let upw = true; for (let c = n - 1; c > 0; c -= 2) { if (c === 6) c--; for (let i = 0; i < n; i++) { const r = upw ? n - 1 - i : i; for (const x of [c, c - 1]) if (!fixed(x, r)) bits.push(bit(x, r) !== !M(r, x) ? 1 : 0); } upw = !upw; }
  const cw = []; for (let i = 0; i + 8 <= bits.length; i += 8) cw.push(bits.slice(i, i + 8).reduce((a, b) => a << 1 | b, 0));
  const [ec, groups] = EC[ver][lv], bl = groups.flatMap(([k, d]) => Array.from({ length: k }, () => ({ d, w: [] }))), max = Math.max(...bl.map((b) => b.d)); let p = 0; for (let i = 0; i < max; i++) for (const b of bl) if (i < b.d) b.w.push(cw[p++]); for (let i = 0; i < ec; i++) for (const b of bl) b.w.push(cw[p++]);
  let fixedN = 0, worst = 0; for (const b of bl) { const k = fix(b.w, ec); if (k < 0) throw new Error('错太多，纠不回来'); fixedN += k; worst = Math.max(worst, k / (ec / 2)); }
  const data = bl.flatMap((b) => b.w.slice(0, b.d)); let q = 0; const take = (k) => { let v = 0; while (k--) { v = v << 1 | (data[q >> 3] >> (7 - q % 8) & 1); q++; } return v; }; if (take(4) !== 4) throw new Error('不是文字'); const len = take(ver > 9 ? 16 : 8), out = Buffer.alloc(len); for (let i = 0; i < len; i++) out[i] = take(8);
  return { text: out.toString('utf8'), ver, level: lv, fixed: fixedN, worst };
}
}
