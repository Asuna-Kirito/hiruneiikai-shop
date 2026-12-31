import { askBuild } from '/js/lib/api.js';
import { t } from '/js/lib/i18n.js';

/* ---------- 实时更新 ---------- */
/**
 * handlers: { catalog, site, order, resume }
 * 断线自动重连；有些网络或 CDN 会拦长连接，连不上时改为 20 秒轮询；锁屏回来补一次刷新
 * 切到后台几秒就断开：浏览器对同一网站的连接数有限（没有 HTTPS 时只有 6 条），标签页开多了会把别的请求堵死；也替服务器省连接
 */
export function live(handlers) {
  let es, first = true, hiddenAt = 0, up = false, nap = 0;
  const jitter = (fn) => fn && setTimeout(fn, Math.random() * 500); // 错开所有手机同时请求
  const all = () => { handlers.catalog?.(); handlers.site?.(); handlers.resume?.(); setTimeout(askBuild, 1000 + Math.random() * 4000); };
  const open = () => {
    es?.close();
    es = new EventSource('/api/stream');
    es.onopen = () => { up = true; if (!first) all(); first = false; };
    es.onerror = () => { up = false; };
    es.addEventListener('catalog', () => jitter(handlers.catalog));
    es.addEventListener('stock', (e) => handlers.stock?.(JSON.parse(e.data)));
    es.addEventListener('site', () => jitter(handlers.site));
    es.addEventListener('order', (e) => handlers.order?.(JSON.parse(e.data).keys));
  };
  if ('EventSource' in window && !document.hidden) open();
  setInterval(() => {
    if (document.hidden || up) return;
    all();
    if (!es || es.readyState === 2) open();
  }, 20000);
  document.addEventListener('visibilitychange', () => {
    clearTimeout(nap);
    if (document.hidden) { hiddenAt = Date.now(); nap = setTimeout(() => { es?.close(); es = null; up = false; }, 5000); return; }
    if (Date.now() - hiddenAt > 5000) all();
    if (!es || es.readyState === 2) open();
  });
  addEventListener('pageshow', (e) => { if (e.persisted) { all(); open(); } }); // 从往返缓存恢复
  const net = document.createElement('div');
  net.className = 'net'; net.textContent = t('已离线'); net.hidden = navigator.onLine; net.setAttribute('role', 'status');
  document.body.append(net);
  addEventListener('offline', () => { net.hidden = false; });
  addEventListener('online', () => { net.hidden = true; all(); });
}
