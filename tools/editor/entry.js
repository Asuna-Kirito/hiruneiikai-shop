/* 公告编辑器：Tiptap（MIT）加几样自己的东西：地点卡片、按钮、几种固定的字色、从右边拖模块进来。
   改完运行 npm run editor，生成 private/js/vendor/editor.js */
import { Editor, Extension, Mark, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';

const Align = Extension.create({
  name: 'align',
  addGlobalAttributes: () => [{ types: ['paragraph', 'heading'], attributes: { align: { default: null, parseHTML: (el) => (['center', 'right'].includes(el.style.textAlign) ? el.style.textAlign : null), renderHTML: (a) => (a.align ? { style: 'text-align:' + a.align } : {}) } } }],
  addCommands: () => ({ setAlign: (align) => ({ commands }) => ['paragraph', 'heading'].map((t) => commands.updateAttributes(t, { align })).some(Boolean) }),
});
const Tint = Mark.create({
  name: 'tint',
  addAttributes: () => ({ color: { default: 'rose', parseHTML: (el) => el.dataset.tint, renderHTML: (a) => ({ 'data-tint': a.color }) } }),
  parseHTML: () => [{ tag: 'span[data-tint]' }], renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
  addCommands: () => ({ setTint: (color) => ({ commands }) => (color ? commands.setMark('tint', { color }) : commands.unsetMark('tint')) }),
});
const Place = Node.create({
  name: 'place', group: 'block', atom: true, draggable: true,
  addAttributes: () => Object.fromEntries(['name', 'address', 'city'].map((k) => [k, { default: '', parseHTML: (el) => el.dataset[k] || '', renderHTML: (a) => ({ ['data-' + k]: a[k] }) }])),
  parseHTML: () => [{ tag: 'div[data-place]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-place': '', class: 'place-card' }, ['b', {}, node.attrs.name], ['span', {}, [node.attrs.city, node.attrs.address].filter(Boolean).join(' ')]],
});
/* 按钮：点了打开一个网址 */
const Button = Node.create({
  name: 'button', group: 'block', atom: true, draggable: true,
  addAttributes: () => Object.fromEntries(['text', 'href'].map((k) => [k, { default: '', parseHTML: (el) => el.dataset[k] || '', renderHTML: (a) => ({ ['data-' + k]: a[k] }) }])),
  parseHTML: () => [{ tag: 'div[data-go]' }], renderHTML: ({ node, HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-go': '', class: 'go-btn' }, ['span', {}, node.attrs.text]],
});
/** 光标所在的最外层那一块：{ from, to, node }；没有就是 null */
const outer = (state, pos = state.selection.from) => { const $p = state.doc.resolve(pos), i = $p.index(0), node = state.doc.maybeChild(i); if (!node) return null; let from = 0; for (let k = 0; k < i; k++) from += state.doc.child(k).nodeSize; return { i, from, to: from + node.nodeSize, node }; };
/** 模板里还没填的【】，从 pos 往后找，找不到就从头找 */
function holes(state) { const l = []; state.doc.descendants((n, at) => { if (n.isText) for (const m of n.text.matchAll(/【[^】]*】/g)) l.push([at + m.index, at + m.index + m[0].length]); }); return l; }
/** 选中一段。Safari 有时不把光标真的挪过去，打的字会落在老地方，所以再亲手挪一次 */
function pick(ed, [from, to]) {
  ed.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
  const put = () => { const { view } = ed, s = view.state.selection; if (ed.isDestroyed || s.from !== from || s.to !== to) return; const a = view.domAtPos(from), b = view.domAtPos(to); view.focus(); document.getSelection()?.setBaseAndExtent(a.node, a.offset, b.node, b.offset); };
  put(); requestAnimationFrame(put);
}
const api = (ed) => ({
  holes: () => holes(ed.state).length,
  /** 选中下一处【】，直接打字就换掉 */
  next(from = ed.state.selection.to) { const l = holes(ed.state), h = l.find(([a]) => a >= from) || l[0]; if (h) pick(ed, h); return !!h; },
  /** 插一个模块。at 是拖到的位置，不写就放在光标那一块后面；空行直接被换掉 */
  insert(nodes, at) {
    const o = outer(ed.state), blank = (n) => n?.type.name === 'paragraph' && !n.content.size; let to = at ?? (o ? o.to : ed.state.doc.content.size), range = to;
    const near = at === undefined ? o : outer(ed.state, Math.min(at, ed.state.doc.content.size));
    if (near && blank(near.node)) { range = { from: near.from, to: near.to }; to = near.from; } else if (ed.isEmpty) { range = { from: 0, to: ed.state.doc.content.size }; to = 0; }
    ed.chain().insertContentAt(range, nodes, { updateSelection: true }).focus().run();
    const h = holes(ed.state).find(([a]) => a >= to); if (h) pick(ed, h);
  },
  /** 整块上移、下移、删除 */
  shift(d) {
    const { state, view } = ed, o = outer(state), j = o && o.i + d; if (!o || j < 0 || j >= state.doc.childCount) return false;
    const off = state.selection.from - o.from, mate = state.doc.child(j), tr = state.tr.delete(o.from, o.to), at = d < 0 ? o.from - mate.nodeSize : o.from + mate.nodeSize; tr.insert(at, o.node);
    view.dispatch(tr.scrollIntoView()); if (o.node.isAtom) ed.commands.setNodeSelection(at); else ed.commands.setTextSelection(at + Math.max(1, off)); ed.commands.focus(); return true;
  },
  drop() { const o = outer(ed.state); if (o) ed.chain().focus().deleteRange({ from: o.from, to: o.to }).run(); },
  set(pos, attrs) { ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, attrs)); ed.commands.focus(); },
});
export function createEditor({ element, content, placeholder, onChange, onState, onBlock, onEdit, held }) {
  const editor = new Editor({
    element, content: content || '',
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false, link: { openOnClick: false, protocols: ['https'], defaultProtocol: 'https' } }), Image.configure({ allowBase64: false }), TableKit.configure({ table: { resizable: false } }), Placeholder.configure({ placeholder }), Align, Tint, Place, Button],
    editorProps: { attributes: { class: 'article', 'aria-label': '正文', role: 'textbox', 'aria-multiline': 'true' },
      handleClickOn: (view, _, node, pos, e, direct) => { if (!direct || !['place', 'button'].includes(node.type.name)) return false; onEdit(node.type.name, { ...node.attrs }, pos); return true; },
      handleKeyDown: (view, e) => { if (e.key !== 'Tab' || e.shiftKey || !holes(view.state).length) return false; e.preventDefault(); return editor.kit.next(); },
      handleDrop: (view, e) => {
        const key = held(); if (!key) return false;
        e.preventDefault(); const hit = view.posAtCoords({ left: e.clientX, top: e.clientY }), o = hit && outer(view.state, Math.min(hit.pos, view.state.doc.content.size)); let at = view.state.doc.content.size;
        if (o) { const r = view.nodeDOM(o.from)?.getBoundingClientRect?.(); at = r && e.clientY < (r.top + r.bottom) / 2 ? o.from : o.to; }
        onBlock(key, at); return true;
      } },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? null : editor.getJSON()), onTransaction: ({ editor }) => onState(editor),
  });
  editor.kit = api(editor);
  return editor;
}
