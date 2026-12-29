/* 把公告正文（结构树）画出来。每个字都经过转义；只认得列出来的几种，别的不显示 */
import { html, icon, raw } from '/js/lib/dom.js';
import { mid } from '/js/lib/ui.js';
import { t } from '/js/lib/i18n.js';

const text = (x) => (x.type === 'text' ? x.text : x.type === 'hardBreak' ? '\n' : (x.content || []).map(text).join(''));
const TAG = { bold: 'strong', italic: 'em', underline: 'u', strike: 's' }, ok = (u) => /^https:\/\//.test(u || '');
const wrap = (tag, inner, attrs = '') => html`${raw(`<${tag}${attrs}>`)}${inner}${raw(`</${tag}>`)}`;
function inline(x) {
  if (x.type === 'hardBreak') return raw('<br>');
  if (x.type !== 'text') return '';
  let out = html`${x.text}`;
  for (const m of x.marks || []) {
    if (TAG[m.type]) out = wrap(TAG[m.type], out);
    else if (m.type === 'tint' && /^[a-z]+$/.test(m.attrs?.color)) out = wrap('span', out, ` data-tint="${m.attrs.color}"`);
    else if (m.type === 'link' && ok(m.attrs?.href)) out = html`<a href="${m.attrs.href}" target="_blank" rel="noopener noreferrer">${out}</a>`;
  }
  return out;
}
const MAPS = [['高德地图', (n, a, c) => `https://uri.amap.com/search?${new URLSearchParams({ keyword: [n, a].filter(Boolean).join(' '), ...(c && { city: c }), view: 'map', callnative: '1' })}`], ['百度地图', (n, a, c) => `https://api.map.baidu.com/place/search?${new URLSearchParams({ query: n, region: c || '全国', output: 'html', src: 'webapp.circle.shop' })}`], ['Google Maps', (n, a, c) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: [n, a, c].filter(Boolean).join(' ') })}`]];
/** tr：{ 原文: 译文 }。整段有译文就用译文（译文是纯文字，不带加粗这些） */
export function article(doc, tr = {}) {
  const say = (s) => (s && tr[s.trim()]) || s;
  const para = (x) => { const s = text(x), v = say(s); return v !== s ? html`${v.split('\n').map((l, i) => html`${i > 0 && raw('<br>')}${l}`)}` : (x.content || []).map(inline); };
  const al = (x) => (['center', 'right'].includes(x.attrs?.align) ? ` style="text-align:${x.attrs.align}"` : '');
  const kids = (x) => (x.content || []).map(block), cell = (x) => (x.content?.length === 1 && x.content[0].type === 'paragraph' ? para(x.content[0]) : kids(x));
  function block(x) {
    switch (x.type) {
      case 'paragraph': return wrap('p', para(x), al(x));
      case 'heading': return wrap(x.attrs?.level === 3 ? 'h3' : 'h2', para(x), al(x));
      case 'bulletList': return wrap('ul', kids(x)); case 'orderedList': return wrap('ol', kids(x)); case 'listItem': return wrap('li', cell(x)); case 'blockquote': return wrap('blockquote', kids(x));
      case 'horizontalRule': return raw('<hr>');
      case 'image': return html`<figure><img src="${mid(x.attrs.src)}" alt="${say(x.attrs.alt || '')}" loading="lazy" decoding="async" draggable="false" data-zoom="${x.attrs.src}">${x.attrs.alt && html`<figcaption>${say(x.attrs.alt)}</figcaption>`}</figure>`;
      case 'place': { const { name, address, city } = x.attrs; return html`<div class="place-card">${icon('pin')}<b>${say(name)}</b><span>${[city, say(address)].filter(Boolean).join(' ')}</span><nav>${MAPS.map(([n, f]) => html`<a href="${f(name, address, city)}" target="_blank" rel="noopener noreferrer">${t(n)}</a>`)}</nav></div>`; }
      case 'button': return ok(x.attrs?.href) ? html`<p class="go"><a class="go-btn" href="${x.attrs.href}" target="_blank" rel="noopener noreferrer"><span>${say(x.attrs.text)}</span></a></p>` : '';
      case 'table': return html`<div class="table">${wrap('table', kids(x))}</div>`; case 'tableRow': return wrap('tr', kids(x)); case 'tableHeader': return wrap('th', cell(x)); case 'tableCell': return wrap('td', cell(x));
      default: return '';
    }
  }
  return html`<div class="article">${(doc?.content || []).map(block)}</div>`;
}
