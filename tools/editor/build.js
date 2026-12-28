// 打包公告编辑器：npm run editor → private/js/vendor/editor.js（带上许可证说明）。平时不用跑，升级 Tiptap 或改 entry.js 之后才需要
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url)), v = JSON.parse(readFileSync(new URL('../../node_modules/@tiptap/core/package.json', import.meta.url))).version;
await build({ entryPoints: [dir + 'entry.js'], outfile: dir + '../../private/js/vendor/editor.js', bundle: true, minify: true, format: 'esm', target: ['es2022', 'safari16'], charset: 'utf8', legalComments: 'none', banner: { js: `/* Tiptap ${v} · MIT · https://tiptap.dev — ProseMirror · MIT · https://prosemirror.net */` } });
console.log('编辑器已打包，Tiptap', v);
