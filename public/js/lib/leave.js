/* 跳去店铺：色带扫过屏幕，再打开新页面 */
import { $$, html, put } from '/js/lib/dom.js';
import { copy } from '/js/lib/ui.js';
import { calm } from '/js/lib/motion.js';
import { t } from '/js/lib/i18n.js';

let going = false;
export function leave(url, name, kind = 'other') {
  if (/MicroMessenger/i.test(navigator.userAgent) && !['booth', 'amazon'].includes(kind)) return copy(url, t('微信里打不开，链接已复制，去浏览器粘贴')); // 微信会拦淘宝、拼多多
  if (going) return;
  const open = () => { const w = window.open(url, '_blank'); if (w) w.opener = null; else location.href = url; }; // 弹窗被拦就在本页打开
  if (calm) return open();
  going = true;
  const el = document.createElement('div');
  el.className = 'leave ' + kind;
  put(el, html`<i></i><i></i><i></i><b data-t="${name}">${name}</b>`);
  ($$('dialog[open]').at(-1) || document.body).append(el);
  if (el.showPopover) { el.popover = 'manual'; el.showPopover(); }
  setTimeout(open, 620); // 仍在点击的有效期内，不会被当成弹窗广告拦掉
  setTimeout(() => { going = false; el.remove(); }, 1300);
}
