/* 主页文字的格式。存成 { 'hero.intro': { all: {…}, phone: {…} } }：all 是所有设备都用的，单独给某种设备设的盖在上面。
   f 字体  a 对齐  b 粗细  i 斜体  u 下划线  k 删除线  v 竖排  c 颜色  sp 字间距  lh 行间距  pg 段间距  ti 首行缩进  fx 描边阴影  bg 底色  bo 底色浓淡  pd 底色留边  rd 圆角  op 透明度
   sc sw 描边颜色、粗细  hc hx hy hb 阴影颜色、往右、往下、模糊  g1 g2 ga 渐变的两个颜色和角度
   图片和形状：ar 宽高比  ox oy 露出哪一块  fh fv 左右、上下翻转  br ct sa hu bl 亮度、对比度、饱和度、色相、模糊  bw bc 边框粗细、颜色  mx 混合方式
   取值在 src/domain/settings.js 的 FMT 里校验过。这里拼成一张样式表，不往每个元素上写 */
import { html } from '/js/lib/dom.js';
import { DEVICES, deviceOf, leader } from '/js/lib/place.js';

/** 系统字体每台设备不一样，没有的会换成相近的；art 和 num 是网站自带的，到哪都一样 */
export const FACES = {
  art: 'var(--art)', num: "Chakra, var(--art)", hei: "'PingFang SC', 'PingFang TC', 'Hiragino Sans', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif", song: "'Songti SC', 'Noto Serif SC', 'Noto Serif CJK SC', 'Source Han Serif SC', SimSun, serif",
  kai: "'Kaiti SC', STKaiti, KaiTi, 'BiauKai', 'Noto Serif SC', serif", yuan: "'Yuanti SC', 'YouYuan', 'Hiragino Maru Gothic ProN', 'PingFang SC', 'Microsoft YaHei', sans-serif", mono: "Consolas, Menlo, 'Courier New', 'PingFang SC', 'Microsoft YaHei', monospace",
};
const ring = (c, n) => Array.from({ length: 12 }, (_, i) => `${(Math.cos(i * Math.PI / 6) * n).toFixed(3)}em ${(Math.sin(i * Math.PI / 6) * n).toFixed(3)}em 0 ${c}`).join(', ');
const FX = { none: 'none', soft: '0 0 .18em rgb(16 14 44 / .9), 0 .06em .7em rgb(16 14 44 / .9), 0 0 1.4em rgb(16 14 44 / .7)', white: ring('#fff', .07), dark: ring('#27336f', .07), glow: '0 0 .3em #fff, 0 0 .8em #ffb3d2, 0 0 1.6em #ff9cc3' };
const drop = (o) => `${o.hx ?? .06}em ${o.hy ?? .06}em ${o.hb ?? .12}em ${o.hc}`, px = (o) => `${(o.hx ?? .06) * 60}px ${(o.hy ?? .06) * 60}px ${(o.hb ?? .12) * 60}px ${o.hc}`;
const flip = (o) => (o.fh !== undefined || o.fv !== undefined ? `transform:scale(${o.fh ? -1 : 1}, ${o.fv ? -1 : 1})` : '');
const alpha = (hex, k) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ')} / ${k / 100})`;

function rules(o) {
  const l = [], add = (k, v) => l.push(`${k}:${v}`);
  if (o.f) add('font-family', FACES[o.f]); if (o.a) { add('text-align', o.a); if (o.a === 'justify') { add('text-align-last', 'left'); add('text-justify', 'inter-ideograph'); } }
  if (o.b) add('font-weight', o.b); if (o.i !== undefined) add('font-style', o.i ? 'italic' : 'normal');
  if (o.u !== undefined || o.k !== undefined) { add('text-decoration', [o.u && 'underline', o.k && 'line-through'].filter(Boolean).join(' ') || 'none'); add('text-underline-offset', '.18em'); }
  if (o.v) add('writing-mode', 'vertical-rl'); else if (o.v === 0) add('writing-mode', 'horizontal-tb');
  if (o.c) { add('color', o.c); } if (o.sp !== undefined) add('letter-spacing', o.sp + 'em'); if (o.lh !== undefined) add('line-height', o.lh); if (o.pg !== undefined) add('--pg', o.pg + 'em'); if (o.ti !== undefined) add('text-indent', o.ti + 'em');
  if (o.fx || o.sw || o.hc) add('text-shadow', [o.sw && ring(o.sc || '#ffffff', o.sw), o.hc && drop(o), !o.sw && !o.hc && FX[o.fx]].filter(Boolean).join(', ') || 'none');
  if (o.g1 || o.g2) { add('background-image', `linear-gradient(${o.ga ?? 90}deg, ${o.g1 || '#ff9cc3'}, ${o.g2 || '#7cc7ff'})`); add('background-clip', 'text'); add('-webkit-background-clip', 'text'); add('color', 'transparent'); add('text-shadow', 'none'); if (o.sw) { add('-webkit-text-stroke', `${o.sw}em ${o.sc || '#ffffff'}`); add('paint-order', 'stroke fill'); } if (o.hc) add('filter', `drop-shadow(${drop(o)})`); } // 渐变字下面压着阴影会透出来，改用整块的投影
   if (o.bg) add('background', alpha(o.bg, o.bo ?? 100)); if (o.pd !== undefined) add('padding', `${o.pd * .6}em ${o.pd}em`); if (o.rd !== undefined) { add('border-radius', o.rd + 'px'); add('clip-path', 'none'); } if (o.op !== undefined) add('opacity', o.op / 100);
  return l.join(';');
}
/** 图片：滤镜、裁剪、边框都落在图上，外面的框只管透明和混合 */
function picture(at, o) {
  const l = [], add = (k, v) => l.push(`${k}:${v}`), fl = [o.br !== undefined && `brightness(${o.br}%)`, o.ct !== undefined && `contrast(${o.ct}%)`, o.sa !== undefined && `saturate(${o.sa}%)`, o.hu !== undefined && `hue-rotate(${o.hu}deg)`, o.bl !== undefined && `blur(${o.bl}px)`].filter(Boolean);
  if (fl.length) add('filter', fl.join(' ')); if (o.ar) { add('aspect-ratio', o.ar); add('object-fit', 'cover'); } if (o.ox !== undefined || o.oy !== undefined) add('object-position', `${o.ox ?? 50}% ${o.oy ?? 50}%`);
  if (o.bw !== undefined) { add('border', `${o.bw}px solid ${o.bc || '#ffffff'}`); add('box-sizing', 'border-box'); } if (o.rd !== undefined) add('border-radius', o.rd + 'px'); if (o.hc) add('box-shadow', px(o)); if (flip(o)) l.push(flip(o));
  return `${at}{${[o.op !== undefined && `opacity:${o.op / 100}`, o.mx && `mix-blend-mode:${o.mx}`].filter(Boolean).join(';')}}${at} img{${l.join(';')}}`;
}
/** 形状、图标、线 */
function shape(at, o) {
  const l = [], add = (k, v) => l.push(`${k}:${v}`);
  if (o.g1 || o.g2) add('background', `linear-gradient(${o.ga ?? 90}deg, ${o.g1 || '#ff9cc3'}, ${o.g2 || '#7cc7ff'})`); else if (o.bg) add('background', alpha(o.bg, o.bo ?? 100)); if (o.c) add('color', o.c); if (o.ar) add('aspect-ratio', o.ar); if (o.rd !== undefined) add('border-radius', o.rd + 'px'); if (o.bw !== undefined) { add('border', `${o.bw}px solid ${o.bc || '#ffffff'}`); add('box-sizing', 'border-box'); }
  if (o.hc) add('box-shadow', px(o)); if (o.bl !== undefined) add('filter', `blur(${o.bl}px)`); if (o.op !== undefined) add('opacity', o.op / 100); if (o.mx) add('mix-blend-mode', o.mx); if (flip(o)) l.push(flip(o));
  return `${at}{${l.join(';')}}`;
}
/** 社名、英文名一个字一个字画的，颜色是渐变，描边是伪元素：换颜色、去描边要另外写 */
function letters(at, o) {
  const out = []; if (o.g1 || o.g2) { out.push(`${at}{background:none!important;color:inherit!important;filter:none!important;-webkit-text-stroke:0!important}${at} i{--a:${o.g1 || '#ff9cc3'}!important;--b:${o.g2 || '#7cc7ff'}!important}`); } else if (o.c) out.push(`${at} i{--a:${o.c}!important;--b:${o.c}!important}`);
  if (o.sc) out.push(`${at} i::before{-webkit-text-stroke-color:${o.sc}}`); if (o.sw !== undefined) out.push(o.sw ? `${at} i::before{-webkit-text-stroke-width:${o.sw * 2}em}` : `${at} i::before,${at} i::after{content:none}`); if (o.sw || o.sc) out.push(`${at}{text-shadow:${o.hc ? drop(o) : 'none'}}`);
  if (o.fx === 'none') out.push(`${at} i::before,${at} i::after{content:none}`); if (o.fx === 'white') out.push(`${at} i::before{content:none}`); if (o.sp !== undefined) out.push(`${at} i{letter-spacing:0;margin-right:${o.sp}em}`);
  return out.join('');
}
/** 换上这一套格式。d 是哪个页面：后台编辑时画的是预览框里的 */
export function dress(fmt, place, d = document) {
  let el = d.getElementById('fmt'); if (!el) { el = d.createElement('style'); el.id = 'fmt'; d.head.append(el); }
  const css = []; for (const dev of ['all', ...Object.keys(DEVICES)]) for (const [key, one] of Object.entries(fmt || {})) { const from = dev !== 'all' && leader(place, dev, key.slice(0, key.indexOf('.'))), o = from && one[from] ? { ...one[from], ...one[dev] } : one[dev]; if (!o || !/^[\w.-]+$/.test(key)) continue; const at = `html${dev === 'all' ? ':root' : `[data-dev=${dev}]`} #deck [data-p="${key}"]`; css.push(shape(`${at}:is(.x-shape, .x-icon, .x-line)`, o), picture(`${at}.x-img`, o), `${at}:not(.x-shape, .x-icon, .x-line, .x-img){${rules(o)}}`); if (/\.(name|en)$/.test(key)) css.push(letters(at, o)); }
  const s = css.join('\n'); if (el.textContent !== s) el.textContent = s;
}
/** 记下现在算哪种设备，样式表按它选 */
export function watchDevice() { const mark = () => { document.documentElement.dataset.dev = deviceOf(window); }; mark(); addEventListener('resize', mark); }

/* 选中几个字单独设的：**粗** ^^斜^^ __下划线__ ~~删~~ ++大++ {粉|字} {#ff0000|字} {底#ffee00|字} {150|字}（放大到百分之几）。成对出现、中间有字、不跨行才算，别的照原样显示 */
const TINT = { 粉: '#d0326f', 蓝: '#2f6fd0', 金: '#e0a21b', 白: '#ffffff', 深: '#27336f' };
const MARK = /\*\*(?=\S)([^\n]+?)\*\*|\^\^(?=\S)([^\n]+?)\^\^|__(?=\S)([^\n]+?)__|~~(?=\S)([^\n]+?)~~|\+\+(?=\S)([^\n]+?)\+\+|\{([粉蓝金白深]|底?#[0-9a-f]{6}|\d{2,3})\|((?:[^\n{}]|\{[^\n{}]*\})+)\}/, KIND = ['fm-b', 'fm-i', 'fm-u', 'fm-s', 'fm-big'];
const paint = (k) => (TINT[k] ? 'color:' + TINT[k] : k[0] === '底' ? `background:${k.slice(1)};text-shadow:none` : k[0] === '#' ? 'color:' + k : `font-size:${Math.max(30, Math.min(400, Number(k)))}%`);
function inline(s) {
  const m = MARK.exec(s); if (!m) return s; const i = m.slice(1, 6).findIndex((x) => x !== undefined), body = i >= 0 ? m[i + 1] : m[7];
  return html`${s.slice(0, m.index)}${i >= 0 ? html`<span class="${KIND[i]}">${inline(body)}</span>` : html`<span style="${paint(m[6])}">${inline(body)}</span>`}${inline(s.slice(m.index + m[0].length))}`;
}
/** 多行文字：一行一块 */
export const rich = (s) => html`${String(s ?? '').split('\n').map((l) => html`<span class="ln">${inline(l)}</span>`)}`;
