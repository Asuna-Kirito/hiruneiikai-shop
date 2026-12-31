/* 鼠标停在商品卡上，图片自己一张张换，移开就回到封面。只有真鼠标才有：手机上不自动下载一堆图。
   先等图下载好再淡入，旧的那张等新的盖满了才撤，中间不会露底、不闪 */
import { calm } from '/js/lib/motion.js';
import { lean } from '/js/lib/net.js';
import { thumb } from '/js/lib/ui.js';

const EVERY = 2000; let now = null;
function stop() { if (!now) return; clearTimeout(now.timer); const { shot } = now; now = null; for (const i of shot.querySelectorAll('.roll')) { i.classList.remove('on'); setTimeout(() => { if (!i.classList.contains('on')) i.remove(); }, 350); } }
/** at 是第几张，0 是封面 */
async function turn(me, at) {
  const l = me.shot.dataset.more.split(' '), n = at % (l.length + 1), old = [...me.shot.querySelectorAll('.roll')];
  if (n) {
    const i = Object.assign(new Image(), { className: 'roll', alt: '', draggable: false, src: thumb(l[n - 1]) });
    try { await i.decode(); } catch { if (now === me) me.timer = setTimeout(() => turn(me, at + 1), 200); return; } // 这张坏了就跳过
    if (now !== me || !me.shot.isConnected) return;
    me.shot.append(i); i.getBoundingClientRect(); i.classList.add('on'); setTimeout(() => old.forEach((x) => x.remove()), 350);
  } else old.forEach((x) => { x.classList.remove('on'); setTimeout(() => x.remove(), 350); });
  const next = l[(at + 1) % (l.length + 1) - 1]; if (next) new Image().src = thumb(next); // 下一张先取好
  me.timer = setTimeout(() => turn(me, at + 1), EVERY);
}
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const tile = e.target.closest?.('.tile'); if (tile === (now?.tile || null)) return;
  stop(); const shot = tile?.querySelector('.shot[data-more]'); if (!shot || calm || lean()) return;
  now = { tile, shot, timer: 0 }; turn(now, 1);
});
document.documentElement.addEventListener('pointerleave', stop); addEventListener('blur', stop);
