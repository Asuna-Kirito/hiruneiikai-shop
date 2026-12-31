/* 主推商品的样子，这场有主推时才加载。静止的深蓝到紫、角上带点金的细边；图上几团很淡的珠光慢慢漂，隔几秒一道带彩边的柔光滑过，没有条纹。
   卡片不转、不闪、不掉东西，图照样看得清。系统关了动画、顶栏关了特效的，珠光停住不动 */
import { calm, fxOn } from '/js/lib/motion.js';

const css = `
#list .tile.star { background: linear-gradient(140deg, #1d2756 30%, #5a4fae 55%, #1d2756 78%, #d9b45f); filter: drop-shadow(0 5px 12px rgb(29 39 86 / .28)); }
.tile.star > :not(i) { position: relative; z-index: 1; } .tile.star > .fav, .tile.star > .quick { position: absolute; }
.aura { position: absolute; inset: 3px; background: #fff; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 19px), calc(100% - 19px) 100%, 0 100%); }
#list .flag.pick { background: #1d2756; color: #f0dfb2; }
.tile.star .shot::before, .tile.star .shot::after { content: ''; position: absolute; z-index: 1; pointer-events: none; }
.tile.star .shot::before { inset: -35%; opacity: .3; background: radial-gradient(closest-side at 28% 30%, #ff7db8, transparent), radial-gradient(closest-side at 72% 26%, #ffd27a, transparent), radial-gradient(closest-side at 70% 72%, #63c6ff, transparent), radial-gradient(closest-side at 30% 74%, #a98bff, transparent); }
.tile.star .shot::after { inset: -10% auto -10% 0; width: 70%; background: linear-gradient(90deg, transparent, rgb(255 170 214 / .2) 28%, rgb(255 255 255 / .5) 50%, rgb(150 210 255 / .22) 72%, transparent); transform: translateX(-160%) skewX(-18deg); }
.foil .star .shot::before { animation: star-film 11s ease-in-out infinite alternate; } .foil .star .shot::after { animation: star-gleam 8s ease-in-out infinite; }
@keyframes star-film { from { transform: translate(-9%, -6%) rotate(-8deg); } to { transform: translate(9%, 6%) rotate(8deg); } } @keyframes star-gleam { 0%, 55% { transform: translateX(-160%) skewX(-18deg); } 100% { transform: translateX(260%) skewX(-18deg); } }
`;
document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
/** 列表重画过、开关过特效：该动的动，该停的停 */
export function attach() { document.querySelector('#view')?.classList.toggle('foil', !calm && fxOn()); }
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-fx]')) setTimeout(attach); });
