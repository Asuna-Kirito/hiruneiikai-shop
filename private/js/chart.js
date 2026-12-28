/* 单色柱图，不依赖图表库 */
import { $, html, put, raw, when, yuan } from '/js/lib/dom.js';
import { DAY } from '/admin/js/core.js';

/** 单色柱图。时间段太长时自动按周或按月合并，柱子不会挤成一团 */
export function chart(el, d, key, fmt) {
  const first = d.series[0]?.at;
  if (first === undefined) return put(el, html`<p class="mute">这段时间没有订单</p>`);
  const lead = Math.floor((d.from + 288e5) / d.step) * d.step - 288e5, start = d.to - d.from < 62 * DAY ? lead : Math.max(first, lead), days = Math.ceil((d.to - start) / d.step), group = Math.max(1, Math.ceil(days / 40));
  const bins = Array.from({ length: Math.ceil(days / group) }, (_, i) => ({ at: start + i * group * d.step, v: 0 }));
  for (const x of d.series) { const b = bins[Math.floor((x.at - start) / d.step / group)]; if (b) b.v += x[key]; }
  const top = Math.max(1, ...bins.map((b) => b.v)), pow = 10 ** Math.floor(Math.log10(top)), nice = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((k) => k >= top);
  const W = el.clientWidth, H = 190, L = 44, B = 22, T = 8, w = (W - L) / bins.length, bw = Math.min(26, Math.max(2, w - 3)), y = (v) => T + (H - T - B) * (1 - v / nice);
  const name = (b) => { const s = when(b.at); return d.hourly ? s.slice(5) : group > 1 ? `${s.slice(5, 10)} 起 ${group} 天` : s.slice(5, 10); };
  const every = Math.ceil(bins.length / Math.max(2, Math.floor((W - L) / 64)));
  const axis = (v) => key === 'amount' ? (v >= 1e6 ? +(v / 1e6).toFixed(1) + '万' : String(+(v / 100).toFixed(1))) : String(+v.toFixed(1));
  put(el, raw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="柱图，明细见下方表格">${[0, .5, 1].map((k) => `<line x1="${L}" x2="${W}" y1="${y(nice * k)}" y2="${y(nice * k)}"/><text x="${L - 8}" y="${y(nice * k) + 4}" text-anchor="end">${axis(nice * k)}</text>`).join('')}
    ${bins.map((b, i) => { const x = L + i * w + (w - bw) / 2, h = y(0) - y(b.v), q = Math.min(4, h, bw / 2); return `<g data-i="${i}">${b.v ? `<path class="bar" d="M${x} ${y(0)}V${y(b.v) + q}q0-${q} ${q}-${q}h${bw - 2 * q}q${q} 0 ${q} ${q}V${y(0)}Z"/>` : ''}<rect class="hit" x="${L + i * w}" y="0" width="${w}" height="${H - B}"/>${i % every === 0 ? `<text x="${L + i * w + w / 2}" y="${H - 5}" text-anchor="middle">${d.hourly ? when(b.at).slice(11, 13) + '时' : when(b.at).slice(5, 10)}</text>` : ''}</g>`; }).join('')}</svg><div class="tip" hidden></div>`));
  const tip = $('.tip', el);
  el.onpointermove = (e) => {
    const g = e.target.closest('g[data-i]');
    tip.hidden = !g;
    if (!g) return;
    const i = Number(g.dataset.i), b = bins[i];
    tip.textContent = `${name(b)}　${fmt(b.v)}`;
    tip.style.left = Math.min(W - 60, Math.max(60, L + (i + .5) * w)) + 'px'; tip.style.top = Math.max(26, y(b.v)) + 'px';
  };
  el.onpointerleave = () => { tip.hidden = true; };
}
