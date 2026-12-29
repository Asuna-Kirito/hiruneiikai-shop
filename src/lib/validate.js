import { bad } from './http.js';

const IMG = /^\/(uploads\/[a-f0-9]{32}\.(jpg|png|webp|gif)|img\/[\w-]+\.svg)$/;
export const isImage = (s) => typeof s === 'string' && IMG.test(s);
export const isId = (n) => Number.isSafeInteger(n) && n > 0;

export function text(v, label, max, { required = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(`${label}格式不正确`);
  v = v.trim();
  if (required && !v) throw bad(`请填写${label}`);
  if ([...v].length > max) throw bad(`${label}最多 ${max} 个字`);
  return v;
}
export function image(v, label) {
  if (v === '' || v === undefined || v === null) return '';
  if (!isImage(v)) throw bad(`${label}需通过后台上传`);
  return v;
}
export function list(v, label, max) {
  if (!Array.isArray(v) || v.length > max || v.some((x) => !x || typeof x !== 'object')) throw bad(`${label}最多 ${max} 条`);
  return v;
}
export function int(v, label, lo, hi) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw bad(`${label}应为 ${lo} 到 ${hi} 的整数`);
  return v;
}
/** 统一成小写，查单时大小写不敏感 */
export function email(v, { required = true } = {}) {
  v = text(v, '邮箱', 100, { required }).toLowerCase();
  if (v && !/^[^\s@<>"',;:\\()[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(v)) throw bad('邮箱格式不对');
  return v;
}
export const maskEmail = (e) => e.replace(/^(.)(.*?)(.?)@/, (_, a, m, z) => `${a}${m ? '***' : ''}${z}@`);

/** 各平台允许的域名，避免把别的网址误填进来，或被改成钓鱼链接 */
export const HOSTS = {
  taobao: [/(^|\.)taobao\.com$/, /(^|\.)tmall\.com$/, /(^|\.)tb\.cn$/], pdd: [/(^|\.)yangkeduo\.com$/, /(^|\.)pinduoduo\.com$/, /(^|\.)pinduoduo\.net$/], booth: [/(^|\.)booth\.pm$/], amazon: [/(^|\.)amazon\.(com|cn|co\.jp|co\.uk|de|fr|com\.[a-z]{2})$/, /(^|\.)amzn\.(to|asia|eu)$/, /^a\.co$/],
  qq: [/(^|\.)qq\.com$/],
};
const PLATFORM = { taobao: '淘宝', pdd: '拼多多', booth: 'BOOTH', amazon: '亚马逊', qq: 'QQ' };
/** 可以直接粘贴 App 里“分享”出来的整段文字，自动取出里面的网址。http 默认改成 https，keep 为真时照原样留着 */
export function link(v, label, platform = '', keep = false) {
  v = text(v, label, 2000);
  if (!v) return '';
  const m = /https?:\/\/[^\s"'<>，。、「」【】（）]+/i.exec(v);
  let u;
  try { u = new URL(m ? (keep ? m[0] : m[0].replace(/^http:/i, 'https:')) : 'x'); } catch { throw bad(`${label}里没有找到网址`); }
  if (u.username || u.href.length > 600) throw bad(`${label}不正确`);
  if (platform && !HOSTS[platform].some((re) => re.test(u.hostname))) throw bad(`${label}不是${PLATFORM[platform]}的网址`);
  return u.href;
}

const DAY = 864e5;
/** 北京时间的今天，YYYY-MM-DD */
export const today = (now = Date.now()) => new Date(now + 288e5).toISOString().slice(0, 10);
/** 这一天北京时间的零点；加一天就是当天结束 */
export const dayStart = (d) => Date.parse(d + 'T00:00:00+08:00');
export const dayEnd = (d) => dayStart(d) + DAY;
export function date(v, label) {
  v = text(v, label, 10);
  if (v && (!/^20\d\d-\d\d-\d\d$/.test(v) || Number.isNaN(dayStart(v)) || new Date(v).toISOString().slice(0, 10) !== v)) throw bad(`${label}不正确`);
  return v;
}
