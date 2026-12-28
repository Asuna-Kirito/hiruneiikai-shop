import { errorText, t } from '/js/lib/i18n.js';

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
async function once(method, url, body, headers = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, {
      method, signal: ctl.signal,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new ApiError(j?.error ? { ...j.error, message: errorText(j.error) } : { code: 'HTTP', message: t('服务器没响应') }, r.status);
    return j;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError({ code: 'NETWORK', message: t('网络不通') }, 0);
  } finally { clearTimeout(timer); }
}
