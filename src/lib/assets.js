/* 前端文件：有打包好的 build/ 就用，没有就用源码。两种方式页面行为一样，只是快慢不同 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ENTRIES = { public: ['/js/home/main.js', '/js/shop/main.js', '/js/news/main.js', '/js/lost/main.js'], admin: ['/admin/js/main.js', '/admin/js/field/main.js', '/admin/js/login.js', '/admin/js/reset.js'] };
/** 动画库：页面先显示出来，再在后台加载 */
const V = (n) => `/vendor/${n}.min.js`;
export const LIBS = { home: ['gsap', 'Draggable', 'InertiaPlugin'].map(V), shop: ['gsap', 'ScrambleTextPlugin'].map(V), news: ['gsap'].map(V) };
export const sheets = (html) => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);

/** 源码指纹：任何一个前端文件改了，它就变 */
export function sourceHash(root) {
  const h = createHash('sha256');
  for (const d of ['public/js', 'public/css', 'public/vendor', 'public/fonts', 'public/img', 'private/js', 'private/css', 'private/vue']) {
    for (const f of readdirSync(path.join(root, d), { recursive: true }).map((x) => String(x).replaceAll('\\', '/')).filter((x) => /\.(js|css|vue|svg|png|webp|woff2)$/.test(x)).sort()) { h.update(d + f); h.update(readFileSync(path.join(root, d, f))); }
  }
  for (const f of ['public/sw.js', 'public/home.html', 'public/shop.html', 'public/news.html', 'public/lost.html', 'private/admin.html', 'private/manage.html', 'private/field.html', 'private/login.html', 'private/reset.html']) h.update(readFileSync(path.join(root, f)));
  return h.digest('hex');
}

/** 读进内存：{ manifest, files: 网址 → { type, raw, br, gz } }。没有打包、或源码改过之后没重新打包，返回 null */
export function loadBuild(root) {
  const dir = path.join(root, 'build'), at = path.join(dir, 'manifest.json');
  if (!existsSync(at)) return null;
  const manifest = JSON.parse(readFileSync(at, 'utf8'));
  const stale = manifest.source !== sourceHash(root); if (stale) console.log('前端代码改过，还没重新打包，先直接用源码（会慢一些；经营后台用的还是上次打包的）。运行 npm run build 再重启');
  const files = new Map();
  for (const [d, base] of [['pub', '/a/'], ['adm', '/admin/a/']]) for (const f of readdirSync(path.join(dir, d))) {
    if (!/\.(js|css)$/.test(f)) continue;
    const p = path.join(dir, d, f);
    files.set(base + f, { type: f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8', raw: readFileSync(p), br: readFileSync(p + '.br'), gzip: readFileSync(p + '.gz') });
  }
  return { manifest, files, stale };
}
