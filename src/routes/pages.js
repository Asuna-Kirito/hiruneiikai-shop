/* 页面与静态文件 */
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { cookies, HttpError } from '../lib/http.js';
import { send, sendJson, serveFile } from '../lib/send.js';
import { sniffImage } from '../domain/media.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** 没登录也能拿到的后台文件，其余一律要登录 */
const OPEN_FILES = new Set(['js/login.js', 'js/reset.js', 'css/login.css']);

/** 顺着 import 找出一个入口用到的全部模块，写成 modulepreload：不打包也能一次并行取完，不会一层层等 */
function modules(root, entry) {
  const seen = new Set();
  (function walk(f) {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of readFileSync(path.join(root, f), 'utf8').matchAll(/^(?:import|export)[^'"]*?from '(\/[^']+)'|^import '(\/[^']+)'/gm)) walk(m[1] || m[2]);
  })(entry);
  seen.delete(entry);
  return [...seen].map((f) => `<link rel="modulepreload" href="${f}">`).join('');
}

export function createPages({ root, users, settings, media, health, live }) {
  const LOCALES = { 'zh-CN': {}, ...Object.fromEntries(['zh-TW', 'en', 'ja'].map((l) => [l, JSON.parse(readFileSync(path.join(root, 'src/locales', l + '.json'), 'utf8'))])) };
  const PUBLIC = path.join(root, 'public'), PRIVATE = path.join(root, 'private');
  const preload = { 'home.html': modules(PUBLIC, '/js/home/main.js'), 'shop.html': modules(PUBLIC, '/js/shop/main.js') };

  /** HTML 里直接带上站点配置：分享卡片标题正确，首屏也少一次请求 */
  /** 图片只给本站页面用：别的网站引用、直接在地址栏打开，都不给 */
  const direct = (req) => ['document', 'iframe', 'embed', 'object'].includes(req.headers['sec-fetch-dest']) || req.headers['sec-fetch-site'] === 'cross-site';

  /** 语言：网址 ?lang= → 记住的选择 → 浏览器偏好 */
  function langOf(req, url) {
    const pick = (v) => (/^zh-(tw|hk|mo|hant)/i.test(v) ? 'zh-TW' : /^zh/i.test(v) ? 'zh-CN' : /^ja/i.test(v) ? 'ja' : /^en/i.test(v) ? 'en' : '');
    return pick(url.searchParams.get('lang') || '') || pick(cookies(req).lang || '') || (req.headers['accept-language'] || '').split(',').map((x) => pick(x.trim())).find(Boolean) || 'zh-CN';
  }
  async function page(req, res, file, url) {
    const lang = langOf(req, url), data = { ...settings.getPublic(), lang, t: LOCALES[lang], tr: JSON.parse(await live.trJson(lang)) }, x = (s) => data.tr[s] || s;
    const vars = { lang, title: esc([x(data.site.name), data.site.circleName].filter(Boolean).join(' ')), desc: esc(x(data.site.tagline)), shop: esc(data.t['商店'] || '商店'), cart: esc(data.t['购物车'] || '购物车'), nav: esc(data.t['主导航'] || '主导航'), boot: JSON.stringify(data).replace(/</g, '\\u003c'), preload: preload[file] };
    const html = (await readFile(path.join(PUBLIC, file), 'utf8')).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
    send(req, res, 200, 'text/html; charset=utf-8', html, { 'Cache-Control': 'no-cache', Vary: 'Cookie, Accept-Language' });
  }

  return async function serve(req, res, p, url) {
    if (p === '/') return page(req, res, 'home.html', url);
    if (p === '/shop' || p === '/shop/online') return page(req, res, 'shop.html', url);
    if (p === '/healthz') return sendJson(req, res, health.ok ? 200 : 503, { ok: health.ok });
    if (p === '/robots.txt') return send(req, res, 200, 'text/plain; charset=utf-8', 'User-agent: *\nDisallow: /admin\nDisallow: /api/\n', { 'Cache-Control': 'public, max-age=86400' });
    if (p === '/admin') return void (await serveFile(req, res, PRIVATE, users.check(req) ? 'admin.html' : 'login.html', 'no-store'));
    if (p === '/admin/reset') return void (await serveFile(req, res, PRIVATE, 'reset.html', 'no-store'));
    if (p.startsWith('/admin/')) {
      const f = p.slice(7);
      if (!OPEN_FILES.has(f) && !users.check(req)) return void res.writeHead(302, { Location: '/admin' }).end();
      if (await serveFile(req, res, PRIVATE, f, 'no-store')) return;
    } else if (p.startsWith('/uploads/') && direct(req)) {
      throw new HttpError(403, 'FORBIDDEN', '图片不能单独打开');
    } else if (p.startsWith('/uploads/s/')) {
      // 小图：有缩略图给缩略图，没有就给原图
      const name = p.slice(11);
      if (!/^[a-f0-9]{32}\.\w+$/.test(name)) throw new HttpError(404, 'NOT_FOUND', '图片不存在');
      const buf = await readFile(path.join(media.dir, name + '.thumb')).catch(() => null);
      if (buf) return send(req, res, 200, 'image/' + sniffImage(buf).replace('jpg', 'jpeg'), buf, { 'Cache-Control': 'public, max-age=31536000, immutable' });
      if (await serveFile(req, res, media.dir, name, 'no-cache')) return;
    } else if (p.startsWith('/uploads/')) {
      if (await serveFile(req, res, media.dir, p.slice(9), 'public, max-age=31536000, immutable')) return;
    } else if (!p.endsWith('.html')) {
      const cc = /^\/fonts\/(s\/|chakra)/.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache'; // 会重新生成的字体文件不能长缓存
      if (await serveFile(req, res, PUBLIC, p.slice(1), cc)) return;
    }
    if ((req.headers.accept || '').includes('text/html')) return void res.writeHead(302, { Location: '/' }).end();
    send(req, res, 404, 'text/plain; charset=utf-8', '页面不存在');
  };
}
