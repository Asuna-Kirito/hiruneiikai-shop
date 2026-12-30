/* 编辑主页时右边的「文字格式」，和改字时浮在上面的小工具栏。每一项的含义见 public/js/lib/fmt.js */
import { html, raw } from '/js/lib/dom.js';
import { opts } from '/admin/js/core.js';

const FACE = [['', '字体：默认'], ['art', '斜体美术字'], ['num', '英文数字'], ['hei', '黑体'], ['song', '宋体'], ['kai', '楷体'], ['yuan', '圆体'], ['mono', '等宽']];
const WEIGHT = [['', '粗细：默认'], [300, '细'], [400, '常规'], [500, '稍粗'], [600, '半粗'], [700, '粗'], [900, '特粗']];
const FX = [['', '默认'], ['none', '不要'], ['soft', '深色阴影'], ['white', '白色描边'], ['dark', '深色描边'], ['glow', '发光']];
/** 能填数的：[名字, 最小, 最大, 没设过时显示的, 单位, 拖一格多少] */
export const FMT_NUMS = { sp: ['字间距', -0.2, 2, 0, '字', 0.01], lh: ['行间距', 0.8, 5, 1.8, '倍', 0.05], pg: ['段间距', 0, 5, 0, '字', 0.1], ti: ['首行缩进', 0, 8, 0, '字', 0.5], op: ['不透明', 5, 100, 100, '%', 1], bo: ['底色浓淡', 0, 100, 100, '%', 1], pd: ['留边', 0, 4, 0, '字', 0.1], rd: ['圆角', 0, 300, 0, 'px', 1],
  sw: ['描边粗细', 0, 0.3, 0, '字', 0.01], hx: ['往右', -1, 1, 0.06, '字', 0.01], hy: ['往下', -1, 1, 0.06, '字', 0.01], hb: ['模糊', 0, 2, 0.12, '字', 0.02], ga: ['角度', 0, 360, 90, '°', 1],
  ar: ['宽高比', 0.1, 10, 1.5, '倍', 0.05], ox: ['左右露出', 0, 100, 50, '%', 1], oy: ['上下露出', 0, 100, 50, '%', 1], br: ['亮度', 0, 300, 100, '%', 1], ct: ['对比度', 0, 300, 100, '%', 1], sa: ['饱和度', 0, 300, 100, '%', 1], hu: ['色相', -180, 180, 0, '°', 1], bl: ['模糊', 0, 40, 0, 'px', 0.5], bw: ['边框粗细', 0, 40, 0, 'px', 0.5] };
const BLEND = [['', '混合：正常'], ['multiply', '正片叠底'], ['screen', '滤色'], ['overlay', '叠加'], ['soft-light', '柔光'], ['darken', '变暗'], ['lighten', '变亮']], CROP = [['', '原图'], [1, '1:1'], [0.75, '3:4'], [1.33, '4:3'], [1.78, '16:9'], [0.56, '9:16']];
const num = (f, k) => { const [n, lo, hi, z, u, step] = FMT_NUMS[k]; return html`<label class="lay-f"><span>${n}</span><input type="range" min="${lo}" max="${hi}" step="${step}" data-fn="${k}" value="${f[k] ?? z}" aria-label="${n}"><input inputmode="decimal" maxlength="6" data-fn="${k}" value="${f[k] ?? z}" aria-label="${n}数值"><i>${u}</i></label>`; };
const lines = { left: ['100%', '60%', '90%', '50%'], center: ['100%', '60%', '90%', '50%'], right: ['100%', '60%', '90%', '50%'], justify: ['100%', '100%', '100%', '60%'] };
const bars = (a) => html`<span class="al" aria-hidden="true">${lines[a].map((w) => raw(`<i style="width:${w};margin-${a === 'right' ? 'left:auto' : a === 'center' ? 'inline:auto' : 'right:auto'}"></i>`))}</span>`;

const btn = (k, on, name, body, v = '') => html`<button type="button" data-fb="${k}" data-v="${v}" aria-pressed="${String(!!on)}" aria-label="${name}" title="${name}">${body}</button>`;
const color = (f, k, name, z) => html`<label class="pick1">${name}<input type="color" data-fc="${k}" value="${f[k] || z}"></label>`;
/** 说清楚现在改的是哪些设备，开关在最上面 */
const which = (only, dev, own) => html`<p class="to">改的是${only ? html`「${dev}」${own && '（这里单独设过）'}` : '所有设备'}</p>`;
const fold = (name, on, body) => html`<details data-fold="${name}" ${raw(on ? 'open' : '')}><summary>${name}</summary>${body}</details>`;
const shadow = (f) => html`<div class="fr">${color(f, 'hc', '阴影颜色', '#141838')}${f.hc && btn('noh', false, '不要阴影', '不要')}</div>${f.hc && html`${num(f, 'hx')}${num(f, 'hy')}${num(f, 'hb')}`}`;
const grad = (f) => html`<div class="fr">${color(f, 'g1', '从', '#ff9cc3')}${color(f, 'g2', '到', '#7cc7ff')}${(f.g1 || f.g2) && btn('nog', false, '不要渐变', '不要')}</div>${(f.g1 || f.g2) && num(f, 'ga')}`;
const tail = (f, brush) => html`<div class="fr">${btn('copy', false, '记下现在的格式（Ctrl Shift C）', '复制格式')}${brush && btn('paste', false, '把记下的格式用在这里（Ctrl Shift V）', '套用')}${btn('clear', false, '清除格式', '清除格式')}</div>`;

/** f 是现在生效的格式；size 是字号那一行；plain 是没有自己底色的字，才能用渐变 */
export function fmtBox(f, { only, dev, brush, many, own, size, plain }) {
  const b = btn;
  return html`<section class="fmt"><h3>文字格式</h3>${which(only, dev, own)}${size}
    <div class="fr"><select data-fs="f" aria-label="字体">${opts(FACE, f.f || '')}</select><select data-fs="b" aria-label="粗细">${opts(WEIGHT, f.b || '')}</select></div>
    <div class="fr">${b('b', f.b >= 700, '加粗（Ctrl B）', html`<b>B</b>`)}${b('i', f.i, '斜体（Ctrl I）', raw('<em>I</em>'))}${b('u', f.u, '下划线（Ctrl U）', raw('<u>U</u>'))}${b('k', f.k, '删除线', raw('<s>S</s>'))}${['left', 'center', 'right', 'justify'].map((a, i) => b('a', f.a === a, ['靠左', '居中', '靠右', '两端对齐'][i], bars(a), a))}${b('v', f.v, '竖排', '竖')}</div>
    <div class="fr">${color(f, 'c', '颜色', '#ffffff')}${f.c && b('noc', false, '用回原来的颜色', '默认')}<select data-fs="fx" aria-label="现成的描边和阴影">${opts(FX.map(([k, n]) => [k, k ? n : '现成效果：默认']), f.fx || '')}</select></div>
    ${num(f, 'sp')}${many && html`${num(f, 'lh')}${num(f, 'pg')}${num(f, 'ti')}`}
    ${plain && fold('渐变字', f.g1 || f.g2, grad(f))}
    ${fold('描边', f.sw, html`<div class="fr">${color(f, 'sc', '描边颜色', '#27336f')}</div>${num(f, 'sw')}`)}${fold('阴影', f.hc, shadow(f))}
    ${fold('底色和透明度', f.bg || f.op !== undefined, html`<div class="fr">${color(f, 'bg', '底色', '#27336f')}${f.bg && b('nobg', false, '不要底色', '不要')}</div>${f.bg && html`${num(f, 'bo')}${num(f, 'pd')}${num(f, 'rd')}`}${num(f, 'op')}`)}${tail(f, brush)}
    <small>双击文字，选中几个字能单独改颜色、大小、底色。</small></section>`;
}
/** 图片：裁剪、翻转、调色、边框、阴影 */
export function picBox(f, { only, dev, brush, own }) {
  return html`<section class="fmt"><h3>图片</h3>${which(only, dev, own)}<div class="fr">${btn('fh', f.fh, '左右翻转', '左右翻转')}${btn('fv', f.fv, '上下翻转', '上下翻转')}</div>
    ${fold('裁剪', f.ar, html`<div class="fr">${CROP.map(([v, n]) => btn('ar', (f.ar || '') === v, '裁成 ' + n, n, v))}</div>${f.ar && html`${num(f, 'ar')}${num(f, 'ox')}${num(f, 'oy')}`}`)}
    ${fold('调色', ['br', 'ct', 'sa', 'hu', 'bl'].some((k) => f[k] !== undefined), html`${['br', 'ct', 'sa', 'hu', 'bl'].map((k) => num(f, k))}<div class="fr">${btn('gray', f.sa === 0, '变成黑白', '黑白')}${btn('nocol', false, '调色全部还原', '还原')}</div>`)}
    ${fold('边框和圆角', f.bw || f.rd !== undefined, html`<div class="fr">${color(f, 'bc', '边框颜色', '#ffffff')}</div>${num(f, 'bw')}${num(f, 'rd')}`)}${fold('阴影', f.hc, shadow(f))}
    ${fold('透明和混合', f.op !== undefined || f.mx, html`${num(f, 'op')}<div class="fr"><select data-fs="mx" aria-label="混合方式">${opts(BLEND, f.mx || '')}</select></div>`)}${tail(f, brush)}</section>`;
}
/** 形状、图标、线 */
export function shapeBox(f, { only, dev, brush, own, kind }) {
  const box = kind === 'shape';
  return html`<section class="fmt"><h3>${box ? '形状' : '样子'}</h3>${which(only, dev, own)}${kind === 'icon' ? html`<div class="fr">${color(f, 'c', '颜色', '#ff9cc3')}${f.c && btn('noc', false, '用回原来的颜色', '默认')}</div>` : html`<div class="fr">${color(f, 'bg', '颜色', '#ff9cc3')}${f.bg && btn('nobg', false, '用回原来的颜色', '默认')}</div>${fold('渐变', f.g1 || f.g2, grad(f))}`}
    ${box && html`${num(f, 'ar')}${num(f, 'rd')}${fold('边框', f.bw, html`<div class="fr">${color(f, 'bc', '边框颜色', '#ffffff')}</div>${num(f, 'bw')}`)}${fold('阴影', f.hc, shadow(f))}`}${num(f, 'op')}${box && num(f, 'bl')}<div class="fr">${btn('fh', f.fh, '左右翻转', '左右翻转')}${btn('fv', f.fv, '上下翻转', '上下翻转')}<select data-fs="mx" aria-label="混合方式">${opts(BLEND, f.mx || '')}</select></div>${tail(f, brush)}</section>`;
}

const PEN = [['**', html`<b>B</b>`, '加粗（Ctrl B）'], ['^^', raw('<em>I</em>'), '斜体（Ctrl I）'], ['__', raw('<u>U</u>'), '下划线（Ctrl U）'], ['~~', raw('<s>S</s>'), '删除线'], ['++', '大', '放大'], ['粉', raw('<span style="color:#ff9cc3">字</span>'), '粉色'], ['蓝', raw('<span style="color:#7cc7ff">字</span>'), '蓝色'], ['金', raw('<span style="color:#ffcf5c">字</span>'), '金色'], ['白', '字', '白色']];
export const penBar = () => html`${pens()}<button type="button" data-w="list" title="每行前面加一个点" aria-label="列表">•</button><select data-pen="size" aria-label="选中的字多大"><option value="">大小</option>${[60, 80, 120, 150, 200, 300].map((n) => html`<option value="${n}">${n}%</option>`)}</select><label title="选中的字换成任意颜色">色<input type="color" data-pen="color" value="#ff5c9d" aria-label="选中的字的颜色"></label><label title="给选中的字加底色">底<input type="color" data-pen="mark" value="#ffe08a" aria-label="选中的字的底色"></label>`;
const pens = () => PEN.map(([k, body, name]) => html`<button type="button" data-w="${k}" title="选中几个字，点这里：${name}" aria-label="${name}">${body}</button>`);
/** 给选中的字套上记号；已经套着的就去掉。跨了几行的，每行各套各的 */
export function wrapText(el, k) {
  let a = el.selectionStart, z = el.selectionEnd, v = el.value; const done = (next, from, to) => { if (el.maxLength > 0 && next.length > el.maxLength) return false; el.value = next; el.setSelectionRange(from, to); el.dispatchEvent(new Event('input', { bubbles: true })); return true; };
  if (k === 'list') { const from = v.lastIndexOf('\n', a - 1) + 1, end = v.indexOf('\n', z), to = end < 0 ? v.length : end, l = v.slice(from, to).split('\n'), on = l.every((x) => !x.trim() || x.startsWith('• ')), t = l.map((x) => (!x.trim() ? x : on ? x.slice(2) : '• ' + x)).join('\n'); return done(v.slice(0, from) + t + v.slice(to), from, from + t.length); }
  if (a === z) return false; const tint = /^([粉蓝金白]|底?#[0-9a-f]{6}|\d{2,3})$/.test(k), sort = (x) => (x[0] === '底' ? 'mark' : /^\d/.test(x) ? 'size' : 'color'), [l, r] = tint ? [`{${k}|`, '}'] : [k, k];
  if (tint) { const old = /\{([粉蓝金白深]|底?#[0-9a-f]{6}|\d{2,3})\|$/.exec(v.slice(0, a)); if (old && v[z] === '}' && old[1] !== k && sort(old[1]) === sort(k)) { v = v.slice(0, a - old[0].length) + v.slice(a, z) + v.slice(z + 1); a -= old[0].length; z -= old[0].length; } } // 已经上过色的，换成新的，不一层套一层
  const s = v.slice(a, z), outer = v.slice(a - l.length, a) === l && v.slice(z, z + r.length) === r;
  if (outer) return done(v.slice(0, a - l.length) + s + v.slice(z + r.length), a - l.length, z - l.length);
  const on = s.split('\n').every((x) => !x.trim() || (x.startsWith(l) && x.endsWith(r) && x.length > l.length + r.length)), t = s.split('\n').map((x) => (!x.trim() ? x : on ? x.slice(l.length, x.length - r.length) : l + x + r)).join('\n');
  return tint && !on && !t.includes('\n') ? done(v.slice(0, a) + t + v.slice(z), a + l.length, a + t.length - r.length) : done(v.slice(0, a) + t + v.slice(z), a, a + t.length);
}
