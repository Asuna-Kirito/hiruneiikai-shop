/* 编辑主页时右边的「文字格式」，和改字时浮在上面的小工具栏。每一项的含义见 public/js/lib/fmt.js */
import { html, raw } from '/js/lib/dom.js';
import { opts } from '/admin/js/core.js';

const FACE = [['', '默认'], ['art', '斜体美术字'], ['num', '英文数字'], ['hei', '黑体'], ['song', '宋体'], ['kai', '楷体'], ['yuan', '圆体'], ['mono', '等宽']];
const WEIGHT = [['', '默认'], [300, '细'], [400, '常规'], [500, '稍粗'], [600, '半粗'], [700, '粗'], [900, '特粗']];
const FX = [['', '默认'], ['none', '不要'], ['soft', '深色阴影'], ['white', '白色描边'], ['dark', '深色描边'], ['glow', '发光']];
/** 能填数的：[名字, 最小, 最大, 没设过时显示的, 单位, 拖一格多少] */
export const FMT_NUMS = { sp: ['字间距', -0.2, 2, 0, '字', 0.01], lh: ['行间距', 0.8, 5, 1.8, '倍', 0.05], pg: ['段间距', 0, 5, 0, '字', 0.1], ti: ['首行缩进', 0, 8, 0, '字', 0.5], op: ['不透明', 5, 100, 100, '%', 1], bo: ['底色浓淡', 0, 100, 100, '%', 1], pd: ['留边', 0, 4, 0, '字', 0.1], rd: ['圆角', 0, 60, 0, 'px', 1] };
const num = (f, k) => { const [n, lo, hi, z, u, step] = FMT_NUMS[k]; return html`<label class="lay-f"><span>${n}</span><input type="range" min="${lo}" max="${hi}" step="${step}" data-fn="${k}" value="${f[k] ?? z}" aria-label="${n}"><input inputmode="decimal" maxlength="6" data-fn="${k}" value="${f[k] ?? z}" aria-label="${n}数值"><i>${u}</i></label>`; };
const lines = { left: ['100%', '60%', '90%', '50%'], center: ['100%', '60%', '90%', '50%'], right: ['100%', '60%', '90%', '50%'], justify: ['100%', '100%', '100%', '60%'] };
const bars = (a) => html`<span class="al" aria-hidden="true">${lines[a].map((w) => raw(`<i style="width:${w};margin-${a === 'right' ? 'left:auto' : a === 'center' ? 'inline:auto' : 'right:auto'}"></i>`))}</span>`;

/** f 是现在生效的格式 */
export function fmtBox(f, { only, dev, brush, many, own }) {
  const b = (k, on, name, body, v = '') => html`<button type="button" data-fb="${k}" data-v="${v}" aria-pressed="${String(!!on)}" aria-label="${name}" title="${name}">${body}</button>`;
  return html`<section class="fmt"><h3>文字格式</h3><div class="seg" role="group" aria-label="改哪些设备">${b('only', !only, '所有设备一起改', '所有设备', '0')}${b('only', only, `只改${dev}`, html`只改「${dev}」${own && '•'}`, '1')}</div>
    <div class="fr"><select data-fs="f" aria-label="字体">${opts(FACE, f.f || '')}</select><select data-fs="b" aria-label="粗细">${opts(WEIGHT, f.b || '')}</select></div>
    <div class="fr">${b('b', f.b >= 700, '加粗', html`<b>B</b>`)}${b('i', f.i, '斜体', raw('<em>I</em>'))}${b('u', f.u, '下划线', raw('<u>U</u>'))}${b('k', f.k, '删除线', raw('<s>S</s>'))}${['left', 'center', 'right', 'justify'].map((a, i) => b('a', f.a === a, ['靠左', '居中', '靠右', '两端对齐'][i], bars(a), a))}${b('v', f.v, '竖排', '竖')}</div>
    <div class="fr"><label class="pick1">颜色<input type="color" data-fc="c" value="${f.c || '#ffffff'}"></label>${f.c && b('noc', false, '用回原来的颜色', '默认')}<select data-fs="fx" aria-label="描边和阴影">${opts(FX.map(([k, n]) => [k, k ? n : '描边阴影：默认']), f.fx || '')}</select></div>
    ${num(f, 'sp')}${many && html`${num(f, 'lh')}${num(f, 'pg')}${num(f, 'ti')}`}
    <details ${raw(f.bg || f.op !== undefined ? 'open' : '')}><summary>底色和透明度</summary><div class="fr"><label class="pick1">底色<input type="color" data-fc="bg" value="${f.bg || '#27336f'}"></label>${f.bg && b('nobg', false, '不要底色', '不要')}</div>${f.bg && html`${num(f, 'bo')}${num(f, 'pd')}${num(f, 'rd')}`}${num(f, 'op')}</details>
    <div class="fr">${b('copy', false, '记下这段的格式', '复制格式')}${brush && b('paste', false, '把记下的格式用在这段上', '套用')}${b('clear', false, '清除格式', '清除格式')}</div>
    <small>想让对齐更明显，在下面填「一行几个字」定好宽度。宋体、楷体、圆体要看对方设备有没有，没有会换成相近的。</small></section>`;
}

const PEN = [['**', html`<b>B</b>`, '加粗（Ctrl B）'], ['^^', raw('<em>I</em>'), '斜体（Ctrl I）'], ['__', raw('<u>U</u>'), '下划线（Ctrl U）'], ['~~', raw('<s>S</s>'), '删除线'], ['++', '大', '放大'], ['粉', raw('<span style="color:#ff9cc3">字</span>'), '粉色'], ['蓝', raw('<span style="color:#7cc7ff">字</span>'), '蓝色'], ['金', raw('<span style="color:#ffcf5c">字</span>'), '金色'], ['白', '字', '白色']];
export const penBar = () => PEN.map(([k, body, name]) => html`<button type="button" data-w="${k}" title="选中几个字，点这里：${name}" aria-label="${name}">${body}</button>`);
/** 给选中的字套上记号；已经套着的就去掉。跨了几行的，每行各套各的 */
export function wrapText(el, k) {
  const a = el.selectionStart, z = el.selectionEnd; if (a === z) return; const [l, r] = /^[粉蓝金白]$/.test(k) ? [`{${k}|`, '}'] : [k, k], v = el.value, s = v.slice(a, z);
  const outer = v.slice(a - l.length, a) === l && v.slice(z, z + r.length) === r; let next, from, to;
  if (outer) { next = v.slice(0, a - l.length) + s + v.slice(z + r.length); from = a - l.length; to = from + s.length; }
  else { const on = s.split('\n').every((x) => !x.trim() || (x.startsWith(l) && x.endsWith(r) && x.length > l.length + r.length)), t = s.split('\n').map((x) => (!x.trim() ? x : on ? x.slice(l.length, x.length - r.length) : l + x + r)).join('\n'); next = v.slice(0, a) + t + v.slice(z); from = a; to = a + t.length; }
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  el.value = next; el.setSelectionRange(from, to); el.dispatchEvent(new Event('input', { bubbles: true }));
}
