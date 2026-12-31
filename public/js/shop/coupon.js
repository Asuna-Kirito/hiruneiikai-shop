/* 优惠码：扫二维码带上，结算时自动减，不用填。码记在这台设备上，下单成功就清掉 */
import { store, visitorId } from '/js/lib/store.js';
import { api } from '/js/lib/api.js';
import { toast } from '/js/lib/ui.js';
import { tidyCode } from '/js/lib/deals.js';
import { t } from '/js/lib/i18n.js';
import { getEditing, S } from '/js/shop/state.js';

let known = null; // known：服务器最近一次说的 { code, state, deal, near, why }
const saved = () => { const c = store.get('coupon', ''); return typeof c === 'string' ? c : ''; };
/** 现在带着的码。改单时，原来用着的码换不掉 */
export const codeNow = () => getEditing()?.code || saved();
export const visitor = () => ({ 'X-Visitor-Id': visitorId() });
export const whyNot = (w) => ({ late: t('优惠码过期了'), early: t('优惠码还没到开始时间'), event: t('这个优惠码不能在这场用'), full: t('优惠码已经用完了'), used: t('这个优惠码你已经用过了'), busy: t('试得太多了，过会儿再试') })[w] || t('没有这个优惠码');
/** 服务器说的情况；还没问过就是 null */
export const coupon = () => (known && known.code === codeNow() ? known : null);
export function heard(c) {
  if (c && c.why === 'none' && !c.held) { if (saved() === c.code) { store.del('coupon'); toast(whyNot('none'), true); } known = null; return; } // 码被删了、关了
  if (c || !codeNow()) known = c || null;
}
export function dropCode() { store.del('coupon'); known = null; }
/** 核对一个码并带上。返回能不能用 */
export async function takeCode(v, scanned = false) {
  const code = tidyCode(v); if (!code) return false;
  try {
    const r = await api('POST', '/api/coupon', { code, eventId: S.event || 0 }, visitor());
    if (!r.deal) { if (scanned) { if (saved() === code) dropCode(); toast(whyNot(r.why), true); } return false; }
    store.set('coupon', r.code); known = { code: r.code, state: 'new', deal: r.deal };
    if (scanned) toast(t('优惠码带上了，结算时自动减'));
    return true;
  } catch { return false; } // 没网：码已经记下了，有网时算价会再核对
}
/** 差多少、为什么没用上。用上了返回空 */
export function lack(c, nearText) {
  if (!c || c.state === 'ok' || c.state === 'new') return '';
  if (c.state === 'bad') return whyNot(c.why);
  if (c.state === 'other') return t('现在的优惠更划算，优惠码没用掉');
  return (c.near && nearText({ ...c.near, deal: c.deal })) || t('这个优惠码只能用在指定商品上');
}
