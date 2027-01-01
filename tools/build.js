// 打包前端：npm run build → build/。把几十个小文件合成几个、压缩、文件名带指纹，浏览器可以永久缓存。
// 网站启动时如果 build/ 和源码对得上就用它，对不上（改过代码没重新打包）就直接用源码，不会出现新旧混用
import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as Z, gzipSync } from 'node:zlib';
import { ENTRIES, LIBS, sheets, sourceHash } from '../src/lib/assets.js';
import { icons, vue } from './manage/vue.js';

const root = fileURLToPath(new URL('..', import.meta.url)), out = path.join(root, 'build');
const read = (f) => readFileSync(path.join(root, f), 'utf8'), hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10);
const file = (url) => path.join(root, ...(url.startsWith('/admin/') ? ['private', url.slice(7)] : ['public', url.slice(1)]));
/** 源码里 import 用的是网址路径，打包时换成磁盘路径 */
const resolve = { name: 'urls', setup(b) { b.onResolve({ filter: /^\/(js|vendor|admin)\// }, (a) => ({ path: file(a.path) })); } };

rmSync(out, { recursive: true, force: true });
const manifest = { id: '', source: sourceHash(root), js: {}, css: {}, preload: {}, libs: {}, fonts: '' };
const save = (dir, name, text) => {
  const f = path.join(out, dir, name), buf = Buffer.from(text);
  mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, buf);
  writeFileSync(f + '.br', brotliCompressSync(buf, { params: { [Z.BROTLI_PARAM_QUALITY]: 11, [Z.BROTLI_PARAM_SIZE_HINT]: buf.length } })); writeFileSync(f + '.gz', gzipSync(buf, { level: 9 }));
};

for (const [dir, base, entries] of [['pub', '/a/', ENTRIES.public], ['adm', '/admin/a/', ENTRIES.admin]]) {
  const r = await build({ entryPoints: entries.map((e) => ({ in: file(e), out: e.split('/').slice(-2, -1)[0] + '-' + path.basename(e, '.js') })), bundle: true, splitting: true, format: 'esm', minify: true, charset: 'utf8', target: ['es2022', 'safari16'], entryNames: '[name]-[hash]', chunkNames: 'c-[hash]', outdir: out, write: false, metafile: true, plugins: [resolve], legalComments: 'none' });
  const by = Object.fromEntries(Object.entries(r.metafile.outputs).map(([k, v]) => [path.basename(k), v]));
  for (const f of r.outputFiles) save(dir, path.basename(f.path), f.text);
  for (const [name, m] of Object.entries(by)) {
    const src = m.entryPoint && entries.find((e) => path.resolve(m.entryPoint) === file(e));
    if (!src) continue;
    manifest.js[src] = base + name;
    const need = new Set(); (function walk(n) { for (const i of by[n].imports) if (i.kind === 'import-statement') { const x = path.basename(i.path); if (!need.has(x)) { need.add(x); walk(x); } } })(name); // 一起要用的公共块，写进 modulepreload
    manifest.preload[src] = [...need].map((n) => base + n);
  }
}
/** 经营后台：Vue 写的，一页一个文件，打开才下载。Element Plus 的样式单独一份，用到组件的页面才取 */
{
  const r = await build({ entryPoints: [{ in: path.join(root, 'private/vue/main.js'), out: 'm-main' }], bundle: true, splitting: true, format: 'esm', minify: true, charset: 'utf8', target: ['es2022', 'safari16'], entryNames: '[name]-[hash]', chunkNames: 'm-[hash]', outdir: out, write: false, metafile: true, plugins: [resolve, vue, icons(root)], legalComments: 'none', define: { __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false', 'process.env.NODE_ENV': '"production"' } });
  const by = Object.fromEntries(Object.entries(r.metafile.outputs).map(([k, v]) => [path.basename(k), v])), names = Object.keys(by), main = names.find((n) => by[n].entryPoint?.endsWith('private/vue/main.js')); for (const f of r.outputFiles) save('adm', path.basename(f.path), f.text);
  const need = new Set(); (function walk(n) { for (const i of by[n].imports) if (i.kind === 'import-statement') { const x = path.basename(i.path); if (!need.has(x)) { need.add(x); walk(x); } } })(main);
  const css = (await transform(readFileSync(path.join(root, 'private/vue/style.css'), 'utf8').replace(/url\((\/(?:fonts|img)\/[^)?]+)\)/g, (_, u) => `url(${u}?v=${hash(readFileSync(file(u)))})`), { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' })).code, name = `manage-${hash(css)}.css`; save('adm', name, css);
  const ep = read('private/vue/el.css').replace(/@import '([^']+)';/g, (_, f) => readFileSync(path.join(root, 'node_modules', f), 'utf8').replace(/@charset "[^"]*";/, '')), el = (await transform(ep, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' })).code, elName = `el-${hash(el)}.css`; save('adm', elName, el);
  manifest.manage = { js: '/admin/a/' + main, preload: [...need].map((n) => '/admin/a/' + n), css: '/admin/a/' + name, el: '/admin/a/' + elName };
}
/** 样式里引用的字体、图片加上指纹，换了文件网址就变 */
const stamp = (css) => css.replace(/url\((\/(?:fonts|img)\/[^)?]+)\)/g, (_, u) => `url(${u}?v=${hash(readFileSync(file(u)))})`);
const min = async (css) => (await transform(stamp(css), { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' })).code;
for (const page of ['public/home.html', 'public/shop.html', 'public/news.html', 'public/lost.html', 'private/admin.html', 'private/field.html', 'private/login.html', 'private/reset.html']) {
  const adm = /^private\/(admin|field)/.test(page), css = await min(sheets(read(page)).map((u) => readFileSync(file(u), 'utf8')).join('\n')), name = path.basename(page, '.html') + '-' + hash(css) + '.css';
  save(adm ? 'adm' : 'pub', name, css); manifest.css[page] = (adm ? '/admin/a/' : '/a/') + name;
}
// 后面的优先：分片 → 界面字 → 首屏字，这样首屏已经有的字不会再下一遍
const fonts = await min(read('public/fonts/smiley.css') + read('public/css/fonts-more.css') + read('public/css/fonts.css'));
manifest.fonts = `/a/fonts-${hash(fonts)}.css`; save('pub', path.basename(manifest.fonts), fonts);
for (const [k, l] of Object.entries(LIBS)) { const s = l.map((u) => readFileSync(file(u), 'utf8')).join('\n;'), name = `anim-${k}-${hash(s)}.js`; save('pub', name, s); manifest.libs[k] = ['/a/' + name]; }
manifest.id = hash(JSON.stringify(manifest) + read('public/sw.js'));
writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
const kb = (n) => (n / 1024).toFixed(1).padStart(6) + ' KB';
for (const d of ['pub', 'adm']) for (const f of readdirSync(path.join(out, d)).filter((x) => /\.(js|css)$/.test(x))) console.log(kb(readFileSync(path.join(out, d, f + '.br')).length), `${d}/${f}`);
console.log('打包完成', manifest.id);
