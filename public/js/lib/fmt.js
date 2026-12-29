/* 主页文字的格式。存成 { 'hero.intro': { all: {…}, phone: {…} } }：all 是所有设备都用的，单独给某种设备设的盖在上面。
   f 字体  a 对齐  b 粗细  i 斜体  u 下划线  k 删除线  v 竖排  c 颜色  sp 字间距  lh 行间距  pg 段间距  ti 首行缩进  fx 描边阴影  bg 底色  bo 底色浓淡  pd 底色留边  rd 圆角  op 透明度
   取值在 src/domain/settings.js 的 FMT 里校验过。这里拼成一张样式表，不往每个元素上写 */
import { html } from '/js/lib/dom.js';
import { DEVICES, deviceOf } from '/js/lib/place.js';

/** 系统字体每台设备不一样，没有的会换成相近的；art 和 num 是网站自带的，到哪都一样 */
export const FACES = {
  art: 'var(--art)', num: "Chakra, var(--art)", hei: "'PingFang SC', 'PingFang TC', 'Hiragino Sans', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif", song: "'Songti SC', 'Noto Serif SC', 'Noto Serif CJK SC', 'Source Han Serif SC', SimSun, serif",
  kai: "'Kaiti SC', STKaiti, KaiTi, 'BiauKai', 'Noto Serif SC', serif", yuan: "'Yuanti SC', 'YouYuan', 'Hiragino Maru Gothic ProN', 'PingFang SC', 'Microsoft YaHei', sans-serif", mono: "Consolas, Menlo, 'Courier New', 'PingFang SC', 'Microsoft YaHei', monospace",
};
const ring = (c, n) => Array.from({ length: 12 }, (_, i) => `${(Math.cos(i * Math.PI / 6) * n).toFixed(3)}em ${(Math.sin(i * Math.PI / 6) * n).toFixed(3)}em 0 ${c}`).join(', ');
const FX = { none: 'none', soft: '0 0 .18em rgb(16 14 44 / .9), 0 .06em .7em rgb(16 14 44 / .9), 0 0 1.4em rgb(16 14 44 / .7)', white: ring('#fff', .07), dark: ring('#27336f', .07), glow: '0 0 .3em #fff, 0 0 .8em #ffb3d2, 0 0 1.6em #ff9cc3' };
const alpha = (hex, k) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ')} / ${k / 100})`;

function rules(o) {
  const l = [], add = (k, v) => l.push(`${k}:${v}`);
  if (o.f) add('font-family', FACES[o.f]); if (o.a) { add('text-align', o.a); if (o.a === 'justify') { add('text-align-last', 'left'); add('text-justify', 'inter-ideograph'); } }
  if (o.b) add('font-weight', o.b); if (o.i !== undefined) add('font-style', o.i ? 'italic' : 'normal');
  if (o.u !== undefined || o.k !== undefined) { add('text-decoration', [o.u && 'underline', o.k && 'line-through'].filter(Boolean).join(' ') || 'none'); add('text-underline-offset', '.18em'); }
  if (o.v) add('writing-mode', 'vertical-rl'); else if (o.v === 0) add('writing-mode', 'horizontal-tb');
  if (o.c) { add('color', o.c); } if (o.sp !== undefined) add('letter-spacing', o.sp + 'em'); if (o.lh !== undefined) add('line-height', o.lh); if (o.pg !== undefined) add('--pg', o.pg + 'em'); if (o.ti !== undefined) add('text-indent', o.ti + 'em');
  if (o.fx) add('text-shadow', FX[o.fx]); if (o.bg) add('background', alpha(o.bg, o.bo ?? 100)); if (o.pd !== undefined) add('padding', `${o.pd * .6}em ${o.pd}em`); if (o.rd !== undefined) { add('border-radius', o.rd + 'px'); add('clip-path', 'none'); } if (o.op !== undefined) add('opacity', o.op / 100);
  return l.join(';');
}
/** 社名、英文名一个字一个字画的，颜色是渐变，描边是伪元素：换颜色、去描边要另外写 */
function letters(at, o) {
  const out = []; if (o.c) out.push(`${at} i{--a:${o.c}!important;--b:${o.c}!important}`);
  if (o.fx === 'none') out.push(`${at} i::before,${at} i::after{content:none}`); if (o.fx === 'white') out.push(`${at} i::before{content:none}`); if (o.sp !== undefined) out.push(`${at} i{letter-spacing:0;margin-right:${o.sp}em}`);
  return out.join('');
}
/** 换上这一套格式。d 是哪个页面：后台编辑时画的是预览框里的 */
export function dress(fmt, d = document) {
  let el = d.getElementById('fmt'); if (!el) { el = d.createElement('style'); el.id = 'fmt'; d.head.append(el); }
  const css = []; for (const dev of ['all', ...Object.keys(DEVICES)]) for (const [key, one] of Object.entries(fmt || {})) { const o = one[dev]; if (!o || !/^[\w.-]+$/.test(key)) continue; const at = `html${dev === 'all' ? ':root' : `[data-dev=${dev}]`} #deck [data-p="${key}"]`; css.push(`${at}{${rules(o)}}`); if (/\.(name|en)$/.test(key)) css.push(letters(at, o)); }
  const s = css.join('\n'); if (el.textContent !== s) el.textContent = s;
}
/** 记下现在算哪种设备，样式表按它选 */
export function watchDevice() { const mark = () => { document.documentElement.dataset.dev = deviceOf(window); }; mark(); addEventListener('resize', mark); }

/* 选中几个字单独设的：**粗** ^^斜^^ __下划线__ ~~删~~ ++大++ {粉|字}。成对出现、中间有字、不跨行才算，别的照原样显示 */
const TINT = { 粉: '#d0326f', 蓝: '#2f6fd0', 金: '#e0a21b', 白: '#ffffff', 深: '#27336f' };
const MARK = /\*\*(?=\S)([^\n]+?)\*\*|\^\^(?=\S)([^\n]+?)\^\^|__(?=\S)([^\n]+?)__|~~(?=\S)([^\n]+?)~~|\+\+(?=\S)([^\n]+?)\+\+|\{([粉蓝金白深])\|([^\n{}]+)\}/, KIND = ['fm-b', 'fm-i', 'fm-u', 'fm-s', 'fm-big'];
function inline(s) {
  const m = MARK.exec(s); if (!m) return s; const i = m.slice(1, 6).findIndex((x) => x !== undefined), body = i >= 0 ? m[i + 1] : m[7];
  return html`${s.slice(0, m.index)}${i >= 0 ? html`<span class="${KIND[i]}">${inline(body)}</span>` : html`<span style="color:${TINT[m[6]]}">${inline(body)}</span>`}${inline(s.slice(m.index + m[0].length))}`;
}
/** 多行文字：一行一块 */
export const rich = (s) => html`${String(s ?? '').split('\n').map((l) => html`<span class="ln">${inline(l)}</span>`)}`;
