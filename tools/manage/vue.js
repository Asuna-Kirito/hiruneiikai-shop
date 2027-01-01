// 把 .vue 文件、图标接进 esbuild。只在打包时用，服务器上不需要 Vue 的编译器
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** .vue → 普通脚本。模板在这里就编译好了，浏览器里不用 eval，符合网站的安全规则 */
export const vue = { name: 'vue', setup(b) {
  b.onLoad({ filter: /\.vue$/ }, (a) => {
    const source = readFileSync(a.path, 'utf8'), { descriptor: d, errors } = parse(source, { filename: a.path }), fail = (l) => ({ errors: l.map((e) => ({ text: e.message || String(e), location: { file: a.path, line: e.loc?.start?.line || 1 } })) }); if (errors.length) return fail(errors); if (d.styles.length) return fail([{ message: '样式统一写在 private/vue/style.css 里' }]);
    const id = createHash('sha256').update(path.basename(a.path)).digest('hex').slice(0, 8), dir = path.dirname(a.path);
    try { if (d.scriptSetup) return { contents: compileScript(d, { id, inlineTemplate: true, isProd: true, templateOptions: { compilerOptions: { comments: false } } }).content, loader: 'js', resolveDir: dir }; const t = compileTemplate({ id, source: d.template.content, filename: a.path, isProd: true }); if (t.errors.length) return fail(t.errors); return { contents: `${t.code}\nexport default { render };`, loader: 'js', resolveDir: dir }; } catch (e) { return fail([e]); }
  });
} };
/** 图标：只打包用到的那几十个（Tabler Icons，MIT）。名单写在 private/vue/icons.txt */
export const icons = (root) => ({ name: 'icons', setup(b) {
  b.onResolve({ filter: /^virtual:icons$/ }, () => ({ path: 'icons', namespace: 'icons' }));
  b.onLoad({ filter: /.*/, namespace: 'icons' }, () => {
    const l = readFileSync(path.join(root, 'private/vue/icons.txt'), 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#')), out = {};
    for (const line of l) { const [name, file = name] = line.split(/\s+/); const svg = readFileSync(path.join(root, 'node_modules/@tabler/icons/icons/outline', file + '.svg'), 'utf8'); out[name] = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '').replace(/\s+/g, ' ').trim(); }
    return { contents: `export default ${JSON.stringify(out)}`, loader: 'js' };
  });
} });
