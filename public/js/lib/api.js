import { boot, errorText, lang, t } from '/js/lib/i18n.js';
import { measured } from '/js/lib/net.js';
import { renew } from '/js/lib/renew.js';

export class ApiError extends Error { constructor(e, status) { super(e.message); Object.assign(this, e, { status }); } }
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
/** GET 遇到断网或 5xx 自动重试两次；写操作由调用方决定，不在这里偷偷重发 */
export async function api(method, url, body, headers) {
  for (let i = 0; ; i++) {
    try { return await once(method, url, body, headers); } catch (e) {
      if (method !== 'GET' || i >= 2 || (e.status && e.status < 500)) throw e;
      await nap(500 * 2 ** i);
    }
  }
}
/** 页面打开时就带着商品和站点内容，这里只问“变了没”：没变就几十个字节。页面若是从本机缓存秒开的，新内容也靠它补上 */
export async function sync() {
  const t0 = performance.now(), tag = boot.tag || {}, r = await api('GET', `/api/sync?${new URLSearchParams({ c: tag.c || '', s: tag.s || '', lang })}`);
  measured(Math.round(performance.now() - t0)); renew(r.build);
  return r;
}
/** 页面开了很久：只问一下网站发没发新版 */
export const askBuild = () => once('GET', '/api/sync?v=1').then((r) => renew(r.build), () => {});
async function once(method, url, body, headers = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, {
      method, signal: ctl.signal,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body),
    });
    const j = await r.json().catch(() => null);
    if (j?.error?.code === 'MAINTENANCE' && !location.pathname.startsWith('/admin')) { location.replace('/closed?to=' + encodeURIComponent(location.pathname + location.hash)); await new Promise(() => {}); } // 开始维护了：整页换成维护页
    if (!r.ok || !j) throw new ApiError(j?.error ? { ...j.error, message: errorText(j.error) } : { code: 'HTTP', message: t('服务器没响应') }, r.status);
    return j;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError({ code: 'NETWORK', message: t('网络不通') }, 0);
  } finally { clearTimeout(timer); }
}
