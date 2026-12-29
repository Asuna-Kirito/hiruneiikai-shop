/* 公告正文。编辑器给出的是一棵结构树（JSON），这里逐个节点核对：只认得下面列出的种类和属性，别的一律丢掉。
   不存、也不收 HTML，前台按节点自己拼页面，所以没有脚本混进来的余地 */
import { bad } from '../lib/http.js';
import { isImage, link, text } from '../lib/validate.js';

const COLORS = ['rose', 'blue', 'gold', 'mute'], ALIGN = ['center', 'right'], MAX = 4000;
const MARKS = {
  bold: () => ({}), italic: () => ({}), underline: () => ({}), strike: () => ({}),
  link: (a) => { const href = link(a.href, '正文里的链接'); return href && { href }; },
  tint: (a) => COLORS.includes(a.color) && { color: a.color },
};
const align = (a) => (ALIGN.includes(a?.align) ? { align: a.align } : {});
/** 种类 → 能装什么、留哪些属性 */
const NODES = {
  paragraph: { inside: 'inline', attrs: align }, heading: { inside: 'inline', attrs: (a) => ({ level: a?.level === 3 ? 3 : 2, ...align(a) }) },
  bulletList: { inside: ['listItem'] }, orderedList: { inside: ['listItem'] }, listItem: { inside: 'block' }, blockquote: { inside: 'block' }, horizontalRule: {},
  image: { attrs: (a) => { if (!isImage(a?.src)) throw bad('正文里的图片要通过后台上传'); return { src: a.src, alt: text(a.alt, '图片说明', 60) }; } },
  place: { attrs: (a) => ({ name: text(a?.name, '地点名', 60, { required: true }), address: text(a?.address, '地址', 120), city: text(a?.city, '城市', 20) }) },
  button: { attrs: (a) => ({ text: text(a?.text, '按钮上的字', 20, { required: true }), href: link(a?.href, '按钮的网址') }) },
  table: { inside: ['tableRow'] }, tableRow: { inside: ['tableCell', 'tableHeader'] }, tableCell: { inside: 'block' }, tableHeader: { inside: 'block' },
};
const BLOCKS = ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'image', 'place', 'button', 'table'];

export function parseDoc(v) {
  if (!v) return null;
  if (typeof v !== 'object' || v.type !== 'doc') throw bad('正文格式不正确');
  let n = 0, chars = 0;
  const inline = (x) => {
    if (x?.type === 'hardBreak') return { type: 'hardBreak' };
    if (x?.type !== 'text' || typeof x.text !== 'string' || !x.text) return null;
    if ((chars += x.text.length) > 60000) throw bad('正文太长，最多 6 万字');
    const marks = (Array.isArray(x.marks) ? x.marks : []).slice(0, 6).flatMap((m) => { const a = Object.hasOwn(MARKS, m?.type) && MARKS[m.type](m.attrs || {}); return a ? [{ type: m.type, ...(Object.keys(a).length && { attrs: a }) }] : []; });
    return { type: 'text', text: x.text, ...(marks.length && { marks }) };
  };
  const node = (x, allow, deep) => {
    if (++n > MAX || deep > 12) throw bad('正文太复杂，拆成两篇吧');
    if (!x || !allow.includes(x.type) || !Object.hasOwn(NODES, x.type)) return null;
    const { inside, attrs } = NODES[x.type], a = attrs?.(x.attrs) || {}, kids = Array.isArray(x.content) ? x.content : [];
    const content = !inside ? [] : inside === 'inline' ? kids.map(inline).filter(Boolean) : kids.map((k) => node(k, inside === 'block' ? BLOCKS : inside, deep + 1)).filter(Boolean);
    if (Array.isArray(inside) && !content.length) return null;
    return { type: x.type, ...(Object.keys(a).length && { attrs: a }), ...(content.length && { content }) };
  };
  const content = (Array.isArray(v.content) ? v.content : []).map((x) => node(x, BLOCKS, 0)).filter(Boolean);
  while (content.length && content.at(-1).type === 'paragraph' && !content.at(-1).content) content.pop(); // 末尾的空行
  return content.length ? { type: 'doc', content } : null;
}
/** 以前的公告是一段纯文字：空行分段，单个换行保留 */
export const fromText = (s) => ({ type: 'doc', content: String(s).split(/\n{2,}/).filter((p) => p.trim()).map((p) => ({ type: 'paragraph', content: p.trim().split('\n').flatMap((l, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(l ? [{ type: 'text', text: l }] : [])]) })) });
const plain = (x) => (x.type === 'text' ? x.text : x.type === 'hardBreak' ? '\n' : (x.content || []).map(plain).join(''));
/** 走一遍，把要翻译的每一段文字、用到的每一张图找出来 */
export function walk(doc, { onText, onImage } = {}) {
  (function go(x) {
    if (!x) return;
    if (x.type === 'image') { onImage?.(x.attrs.src); onText?.(x.attrs.alt); } else if (x.type === 'place') { onText?.(x.attrs.name); onText?.(x.attrs.address); } else if (x.type === 'button') onText?.(x.attrs.text); else if (x.type === 'paragraph' || x.type === 'heading') onText?.(plain(x)); else for (const k of x.content || []) go(k);
  })(doc);
}
export const summary = (doc, max = 80) => { const out = []; walk(doc, { onText: (s) => s?.trim() && out.push(s.trim().replace(/\s+/g, ' ')) }); const s = [...out.join(' ')]; return s.slice(0, max).join('') + (s.length > max ? '…' : ''); };
