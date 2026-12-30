/* 自动备份排在什么时候。都按北京时间。网站和 tools/backup.js 用同一套，算出来才一致。
   every：0 不备，1 每天，7 每周（dow 星期几，0 是周日），30 每月（dom 几号），别的是每几天。at 是几点 */
const DAY = 864e5, ZONE = 288e5;
export const DEFAULT_BACKUP = { every: 7, keep: 2, at: '04:00', dow: 1, dom: 1, from: 0 };
const dayOf = (t) => Math.floor((t + ZONE) / DAY), slot = (s, d) => { const [h, m] = s.at.split(':').map(Number); return d * DAY - ZONE + h * 36e5 + m * 6e4; };
function on(s, d) {
  if (s.every === 7) return (d + 4) % 7 === s.dow; // 1970-01-01 是周四
  if (s.every === 30) return new Date(d * DAY).getUTCDate() === s.dom;
  return ((d - dayOf(s.from)) % s.every + s.every) % s.every === 0;
}
const find = (s, now, step) => { for (let d = dayOf(now), i = 0; i < 100; i++, d += step) { const t = slot(s, d); if (on(s, d) && (step > 0 ? t > now : t <= now)) return t; } return 0; };
export const nextAt = (s, now = Date.now()) => (s.every ? find(s, now, 1) : 0);
/** 该不该备：最近的那个点过了，而且过了以后还没存过定期的。服务器那时关着的，开机后补上。list：[{ at, why }] */
export function due(s, list, now = Date.now()) {
  if (!s.every) return false;
  const t = find(s, now, -1); if (!t || t < s.from) return false; // 刚改的时间，从下一个点开始，不马上来一次
  return !list.some((b) => b.at >= t && (b.why === 'auto' || (!s.from && b.why !== 'update'))); // 从旧版升上来还没设过几点的：这期间存过就不急着再存
}
export const say = (s) => (!s.every ? '不自动备份' : `${s.every === 1 ? '每天' : s.every === 7 ? '每周' + '日一二三四五六'[s.dow] : s.every === 30 ? `每月 ${s.dom} 号` : `每 ${s.every} 天`} ${s.at}`);
/** 备份文件夹的名字就是时间 */
export const timeOf = (name) => Date.parse(name.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z/, 'T$1:$2:$3.$4Z'));
