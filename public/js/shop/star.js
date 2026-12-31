/* 主推商品的样子，这场有主推时才加载。像一张棱彩镀膜的闪卡：静止的深蓝细边，图面上一层很淡的彩膜慢慢流动，隔几秒有一道柔光滑过。
   卡片不转、不闪、不掉东西，图照样看得清。系统关了动画、顶栏关了特效的，膜停住不动 */
import { calm, fxOn } from '/js/lib/motion.js';

const css = `
#list .tile.star { background: #1d2756; filter: drop-shadow(0 5px 12px rgb(29 39 86 / .28)); }
.tile.star > :not(i) { position: relative; z-index: 1; } .tile.star > .fav, .tile.star > .quick { position: absolute; }
.aura { position: absolute; inset: 3px; background: #fff; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 19px), calc(100% - 19px) 100%, 0 100%); }
#list .flag.pick { background: #1d2756; color: #f0dfb2; }
.tile.star .shot::before, .tile.star .shot::after { content: ''; position: absolute; z-index: 1; pointer-events: none; }
.tile.star .shot::before { inset: -60%; opacity: .2; background: repeating-linear-gradient(118deg, rgb(255 255 255 / .5) 0 2px, transparent 2px 13px), repeating-linear-gradient(118deg, #ff5fa2, #ffc857 9%, #6ee7b7 18%, #4db8ff 27%, #9b7bff 36%, #ff5fa2 45%); }
.tile.star .shot::after { inset: -10% auto -10% 0; width: 50%; background: linear-gradient(90deg, transparent, rgb(255 255 255 / .38), transparent); transform: translateX(-160%) skewX(-18deg); }
.foil .shot::before { animation: star-film 11s ease-in-out infinite alternate; } .foil .shot::after { animation: star-gleam 8s ease-in-out infinite; }
@keyframes star-film { from { transform: translate(-18%, -9%); } to { transform: translate(18%, 9%); } } @keyframes star-gleam { 0%, 55% { transform: translateX(-160%) skewX(-18deg); } 100% { transform: translateX(260%) skewX(-18deg); } }
`;
document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
/** 列表重画过、开关过特效：该动的动，该停的停 */
export function attach() { document.querySelector('#view')?.classList.toggle('foil', !calm && fxOn()); }
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-fx]')) setTimeout(attach); });
