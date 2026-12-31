/* 本地存储：隐私模式下 localStorage 会抛错，退回内存 */
const mem = {};
let ok = true;
try { localStorage.setItem('_', '1'); localStorage.removeItem('_'); } catch { ok = false; }
export const canStore = () => ok;
export const store = {
  get(k, d) { try { const v = k in mem && !ok ? mem[k] : localStorage.getItem(k) ?? mem[k]; return v == null ? d : JSON.parse(v); } catch { return d; } },
  /** 返回是否真的写进了浏览器；false 表示只在内存里，刷新会丢 */
  set(k, v) { const s = JSON.stringify(v); mem[k] = s; try { localStorage.setItem(k, s); return true; } catch { ok = false; return false; } },
  del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch {} },
};
/** 局域网 http 下没有 crypto.randomUUID，用 getRandomValues */
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export function visitorId() {
  let v = store.get('visitorId');
  if (!v) store.set('visitorId', (v = uid()));
  return v;
}
/* 扫简易版的摊位码（?s=1）进来的：要赶在别的脚本看“是不是简易版”之前记下 */
if (location.pathname.startsWith('/shop') && new URLSearchParams(location.search).get('s') === '1') store.set('easy', true);
