/* 填数字的框：点进去全选，直接打就是新的数；打到一半、超出范围时不乱动，离开输入框再按范围改好并说一声 */
import { toast } from '/js/lib/ui.js';

const read = (s) => { const v = String(s).normalize('NFKC').replace(/[%°\s]/g, '').replace('。', '.').replace(/^[−—–]/, '-'); return /^-?(\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : NaN; };
/** 现在就能用的数，不能用给 null */
export const typed = (s, lo, hi) => { const n = read(s); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
/** 离开输入框时：看不懂的还原，超范围的改成最近的。f 是 [字段, 名字, 最小, 最大]，now 是现在的值 */
export function finish(el, [, name, lo, hi], now, use) {
  const n = read(el.value); if (!Number.isFinite(n)) { if (el.value.trim()) toast(`${name}填数字`, true); el.value = now; return; }
  if (n < lo || n > hi) { const v = n < lo ? lo : hi; use(v); el.value = v; toast(`${name}要在 ${lo} 到 ${hi} 之间，改成了 ${v}`, true); }
}
export function grabAll(root) {
  root.addEventListener('click', (e) => { if (e.target.matches('input[inputmode=decimal]:is([data-n], [data-fn])')) e.target.select(); }); // 已经点进去了再点一下，也是全选
  root.addEventListener('focusin', (e) => { if (e.target.matches('input[inputmode=decimal]:is([data-n], [data-fn])')) requestAnimationFrame(() => e.target.select()); });
  root.addEventListener('keydown', (e) => { // 回车确认；上下键加减一，按住 Shift 加减十
    const t = e.target; if (!t.matches?.('input[inputmode=decimal]:is([data-n], [data-fn])')) return; if (e.key === 'Enter') { e.preventDefault(); t.dispatchEvent(new Event('change', { bubbles: true })); t.select(); }
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!step) return; e.preventDefault(); const n = read(t.value); if (Number.isFinite(n)) { t.value = Math.round((n + step * (e.shiftKey ? 10 : 1)) * 10) / 10; t.dispatchEvent(new Event('input', { bubbles: true })); }
  });
}
