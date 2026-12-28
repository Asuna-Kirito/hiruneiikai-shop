/* 公告编辑器：Tiptap（MIT）加两样自己的东西：地点卡片、几种固定的字色。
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
export function createEditor({ element, content, placeholder, onChange, onState }) {
  return new Editor({
    element, content: content || '',
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false, link: { openOnClick: false, protocols: ['https'], defaultProtocol: 'https' } }), Image.configure({ allowBase64: false }), TableKit.configure({ table: { resizable: false } }), Placeholder.configure({ placeholder }), Align, Tint, Place],
    editorProps: { attributes: { class: 'article', 'aria-label': '正文', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? null : editor.getJSON()), onTransaction: ({ editor }) => onState(editor),
  });
}
