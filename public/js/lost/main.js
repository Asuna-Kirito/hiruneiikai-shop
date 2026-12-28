/* 维护页：数着升级了多久；隔一会儿看一眼，开放了就自己回去。404 页什么都不用做 */
const up = document.querySelector('#up'), back = () => { const to = new URLSearchParams(location.search).get('to') || '/'; location.replace(/^\/(?![\/\\])/.test(to) ? to : '/'); };
async function look() {
  try { if ((await fetch('/api/site', { cache: 'no-store' })).ok) back(); } catch { /* 没网，下次再看 */ }
}
if (up) {
  // 时长由服务器给，手机时钟不准也不影响
  const from = Number(up.dataset.s), units = up.dataset.u.split('|'), t0 = performance.now(), two = (n) => String(n).padStart(2, '0');
  const tick = () => { const s = from + Math.floor((performance.now() - t0) / 1000), p = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60]; up.textContent = p.map((n, i) => (i === 0 && !n ? '' : `${i ? two(n) : n} ${units[i]}`)).filter(Boolean).join(' '); };
  tick(); setInterval(tick, 1000);
  setInterval(() => { if (!document.hidden) look(); }, 20000 + Math.random() * 10000); // 错开，恢复时不会一起涌进来
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); look(); } });
}
