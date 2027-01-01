/* 页面与静态文件 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { cookies, HttpError } from '../lib/http.js';
import { send, sendJson, serveFile } from '../lib/send.js';
import { LIBS, loadBuild, sheets } from '../lib/assets.js';
import { sniffImage } from '../domain/media.js';

const ENTRY = { home: '/js/home/main.js', shop: '/js/shop/main.js', news: '/js/news/main.js', lost: '/js/lost/main.js', admin: '/admin/js/main.js', field: '/admin/js/field/main.js', login: '/admin/js/login.js', reset: '/admin/js/reset.js' };
/** 维护中预览网站时，角上的提示 */
const PEEK = '<a href="/closed?end" style="position:fixed;left:12px;bottom:12px;z-index:90;padding:8px 14px;background:#c92a69;color:#fff;font:600 14px/1.5 sans-serif;box-shadow:0 6px 20px rgb(20 24 60/.35)">维护中，只有你看得到。点这里结束预览</a>';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** 缩略图的文件名看不出格式，按内容认。写坏了的认不出，就给大一档的 */
const typeOf = (buf) => { const k = sniffImage(buf); return k ? 'image/' + k.replace('jpg', 'jpeg') : ''; };
/** 没登录也能拿到的后台文件，其余一律要登录 */
const OPEN_FILES = new Set(['js/login.js', 'js/reset.js', 'css/login.css']), FOREVER = 'public, max-age=31536000, immutable';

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

/** 图片域名上只有这些：图片、字体、打包好的脚本样式 */
export const CDN_PATH = /^\/(uploads|img|fonts|a)\//;
export function createPages({ root, users, settings, media, health, live, imgHost, peeking }) {
  const LOCALES = { 'zh-CN': {}, ...Object.fromEntries(['zh-TW', 'en', 'ja'].map((l) => [l, JSON.parse(readFileSync(path.join(root, 'src/locales', l + '.json'), 'utf8'))])) };
  const PUBLIC = path.join(root, 'public'), PRIVATE = path.join(root, 'private');
  const all = loadBuild(root), built = all?.stale ? null : all, man = built?.manifest; // 源码改过没重新打包：别的页直接用源码，经营后台要编译才能跑，用上次打包的
  live.build = man?.id || 'src';
  if (man) for (const l of [ENTRY.login, ENTRY.reset]) for (const f of [man.js[l], ...man.preload[l]]) OPEN_FILES.add(f.slice(7)); // 登录页用到的打包文件，不登录也要能拿
  /** 模板：打包过的，把一串样式换成一个，入口脚本换成带指纹的 */
  function template(dir, file) {
    const entry = ENTRY[file.replace('.html', '')], raw = readFileSync(path.join(dir, file), 'utf8'), all = sheets(raw);
    if (!man) return () => readFileSync(path.join(dir, file), 'utf8').replace('{{preload}}', dir === PUBLIC ? modules(PUBLIC, entry) : ''); // 开发时改了就生效
    const css = man.css[`${path.basename(dir)}/${file}`];
    let n = 0;
    const html = raw.replace(/<link rel="stylesheet" href="([^"]+)">/g, () => (n++ ? '' : `<link rel="stylesheet" href="${css}">`)).replace(`src="${entry}"`, `src="${man.js[entry]}"`)
      .replace(/(<link rel="preload" href=")(\/fonts\/[^"]+)"/g, (_, h, u) => `${h}${u}?v=${stamp(u)}"`);
    let pre = [man.js[entry], ...man.preload[entry]].map((f) => `<link rel="modulepreload" href="${f}">`).join('');
    if (imgHost) pre = `<link rel="preconnect" href="${imgHost}" crossorigin><link rel="preconnect" href="${imgHost}">` + pre;
    const done = html.includes('{{preload}}') ? html.replace('{{preload}}', pre) : html.replace('</head>', pre + '</head>');
    if (!all.length) throw new Error(file + ' 没有样式');
    return () => done;
  }
  const stamp = (u) => createHash('sha256').update(readFileSync(path.join(PUBLIC, u))).digest('hex').slice(0, 10); // 和 tools/build.js 里算法一致，否则预加载的字体会下两遍
  const pages = { home: template(PUBLIC, 'home.html'), shop: template(PUBLIC, 'shop.html'), news: template(PUBLIC, 'news.html'), lost: template(PUBLIC, 'lost.html'), admin: template(PRIVATE, 'admin.html'), field: template(PRIVATE, 'field.html'), login: template(PRIVATE, 'login.html'), reset: template(PRIVATE, 'reset.html') };
  /** 经营后台：一个空壳，菜单和数字由脚本画。预先取好要用的脚本 */
  const shell = () => { const m = all?.manifest.manage, raw = readFileSync(path.join(PRIVATE, 'manage.html'), 'utf8'); if (!m) return '<!doctype html><meta charset="utf-8"><title>经营后台</title><p style="font:16px sans-serif;padding:40px">经营后台要先打包：运行 npm run build，再重启</p>'; return raw.replace('{{head}}', `<link rel="stylesheet" href="${m.css}"><link rel="modulepreload" href="${m.js}">${m.preload.map((f) => `<link rel="modulepreload" href="${f}">`).join('')}`).replace('{{el}}', m.el).replace('{{js}}', m.js); }, manage = shell();
  const inner = (req, res, name) => send(req, res, 200, 'text/html; charset=utf-8', pages[name]().replace('{{boot}}', JSON.stringify({ sw: !!man, fonts: ['/fonts/smiley.css'] })), { 'Cache-Control': 'no-cache', 'X-Page': name });
  /** 离线脚本：版本号写进去，发新版时浏览器才知道要更新 */
  const sw = () => readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8').replace('{{build}}', live.build).replace('{{img}}', imgHost);

  /** 图片只给本站页面用：别的网站引用、直接在地址栏打开，都不给 */
  const direct = (req) => ['document', 'iframe', 'embed', 'object'].includes(req.headers['sec-fetch-dest']) || req.headers['sec-fetch-site'] === 'cross-site';

  /** 语言：网址 ?lang= → 记住的选择 → 浏览器偏好 */
  function langOf(req, url) {
    const pick = (v) => (/^zh-(tw|hk|mo|hant)/i.test(v) ? 'zh-TW' : /^zh/i.test(v) ? 'zh-CN' : /^ja/i.test(v) ? 'ja' : /^en/i.test(v) ? 'en' : '');
    return pick(url.searchParams.get('lang') || '') || pick(cookies(req).lang || '') || (req.headers['accept-language'] || '').split(',').map((x) => pick(x.trim())).find(Boolean) || 'zh-CN';
  }
  async function page(req, res, file, url, peek = false) {
    const lang = langOf(req, url), kind = file.replace('.html', ''), first = await live.snapshot(lang);
    const key = [kind, lang, first.tag.c, first.tag.s].join('|');
    if (!man || !made.has(key)) {
      if (made.size > 12) made.clear();
      made.set(key, make(kind, lang, first));
    }
    if (peek) return send(req, res, 200, 'text/html; charset=utf-8', made.get(key).replace('</body>', PEEK + '</body>'), { 'Cache-Control': 'no-store' }); // 没有 X-Page，浏览器的离线缓存不会存它
    send(req, res, 200, 'text/html; charset=utf-8', made.get(key), { 'Cache-Control': 'no-cache', Vary: 'Cookie, Accept-Language', 'X-Page': kind });
  }
  const made = new Map(); // 拼好的页面。商品、站点内容、语言都没变就直接用，几百人一起刷也不用重算
  function make(kind, lang, first) {
    // 商品直接写进页面：弱网一个来回要一两秒，少一次请求就早一两秒看到东西
    const { site } = JSON.parse(first.site), tr = JSON.parse(first.tr), T = LOCALES[lang], x = (s) => tr[s] || s;
    const extra = { lang, t: T, tag: first.tag, build: live.build, sw: !!man, img: imgHost, libs: man ? man.libs[kind] : LIBS[kind], fonts: man ? [man.fonts] : ['/fonts/smiley.css', '/css/fonts-more.css', '/css/fonts.css'], ...(man && kind === 'home' && { shop: [man.js[ENTRY.shop], ...man.preload[ENTRY.shop], man.css['public/shop.html']] }) };
    const boot = `${first.site.slice(0, -1)},"tr":${first.tr},"catalog":${first.catalog},${JSON.stringify(extra).slice(1)}`.replace(/</g, '\\u003c');
    const vars = { lang, name: esc(x(site.name)), title: esc([x(site.name), site.circleName].filter(Boolean).join(' ')), desc: esc(x(site.tagline)), shop: esc(T['商店'] || '商店'), news: esc(T['全部公告'] || '全部公告'), cart: esc(T['购物车'] || '购物车'), nav: esc(T['主导航'] || '主导航'), boot };
    return pages[kind]().replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
  }
  /** 404 和维护页。维护用 503：搜索引擎知道是暂时的，不会把网站从结果里删掉 */
  function lost(req, res, kind, url) {
    const lang = langOf(req, url), T = LOCALES[lang], t = (s) => T[s] || s, tx = live.translator(lang), site = settings.getSite(), m = settings.getMaint(), on = kind === 'maint';
    const vars = { lang, kind, name: esc(tx(site.name)), title: esc([tx(site.name), site.circleName].filter(Boolean).join('  ')), head: esc(on ? t('网站升级中') : t('没有这个页面')), say: on ? `${esc(t('已经升级了'))} <time id="up" data-s="${Math.max(0, Math.floor((Date.now() - m.since) / 1000))}" data-u="${esc(['天', '小时', '分', '秒'].map(t).join('|'))}"></time>` : esc(t('网址可能写错了，或者内容已经撤下')),
      more: on ? [m.text && esc(tx(m.text)), esc(t('敬请期待'))].filter(Boolean).join('<br>') : '', nav: on ? '' : `<a href="/">${esc(t('回首页'))}</a>`, boot: JSON.stringify({ lang }).replace(/</g, '\\u003c') };
    send(req, res, on ? 503 : 404, 'text/html; charset=utf-8', pages.lost().replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? ''), { 'Cache-Control': 'no-store', Vary: 'Cookie, Accept-Language', ...(on && { 'Retry-After': '600' }) });
  }
  const OPEN_PAGES = new Set(['/', '/news', '/shop', '/shop/online']);
  return async function serve(req, res, p, url) {
    let peek = false;
    if (p === '/closed' || OPEN_PAGES.has(p)) {
      // 维护时所有人都看到维护页，包括登录着后台的人；要检查网站，从后台点「预览网站」进来
      peek = settings.getMaint().on && !url.searchParams.has('end') && peeking(req, url);
      if (url.searchParams.has('end')) res.setHeader('Set-Cookie', 'peek=; Path=/; Max-Age=0');
      if (settings.getMaint().on && !peek) return lost(req, res, 'maint', url);
      if (p === '/closed') return void res.writeHead(302, { Location: '/' }).end();
    }
    if (imgHost && CDN_PATH.test(p)) res.setHeader('Access-Control-Allow-Origin', '*');
    if (p === '/') return page(req, res, 'home.html', url, peek && !url.searchParams.has('preview'));
    if (p === '/news') return page(req, res, 'news.html', url, peek);
    if (p === '/shop' || p === '/shop/online') return page(req, res, 'shop.html', url, peek);
    const f = built?.files.get(p) || (p.startsWith('/admin/a/') && all?.files.get(p));
    if (f && (!p.startsWith('/admin/') || OPEN_FILES.has(p.slice(7)) || users.check(req))) {
      const accept = req.headers['accept-encoding'] || '', enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '', body = f[enc] || f.raw;
      res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': p.startsWith('/admin/') ? 'private, max-age=31536000, immutable' : FOREVER, Vary: 'Accept-Encoding', 'Content-Length': body.length, ...(enc && { 'Content-Encoding': enc }) });
      return void res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (p === '/sw.js') return send(req, res, 200, 'text/javascript; charset=utf-8', sw(), { 'Cache-Control': 'no-cache' });
    if (p === '/healthz') { const h = health.report(); return sendJson(req, res, h.ok ? 200 : 503, h, { 'Cache-Control': 'no-store' }); }
    if (p === '/admin.webmanifest') { const n = settings.getSite().name || '后台'; return send(req, res, 200, 'application/manifest+json; charset=utf-8', JSON.stringify({ id: '/admin', name: n + '后台', short_name: n, lang: 'zh-CN', start_url: '/admin', scope: '/', display: 'standalone', background_color: '#f4f9ff', theme_color: '#f4f9ff', icons: [{ src: '/img/icon-180.png', sizes: '180x180', type: 'image/png' }, { src: '/img/logo.svg', sizes: 'any', type: 'image/svg+xml' }] }), { 'Cache-Control': 'no-cache' }); } // 苹果手机要「添加到主屏幕」才给推送
    if (p === '/robots.txt') return send(req, res, 200, 'text/plain; charset=utf-8', 'User-agent: *\nDisallow: /admin\nDisallow: /manage\nDisallow: /api/\n', { 'Cache-Control': 'public, max-age=86400' });
    if (p === '/admin') return inner(req, res, users.check(req) ? 'admin' : 'login');
    if (p === '/manage') return users.check(req) ? send(req, res, 200, 'text/html; charset=utf-8', manage, { 'Cache-Control': 'no-cache', 'X-Page': 'manage' }) : inner(req, res, 'login'); // 经营后台，同一个账号
    if (p === '/manage/field') return inner(req, res, users.check(req) ? 'field' : 'login'); // 现场：开单、装箱、收摊。轻，断网也能用
    if (p === '/admin/reset') return inner(req, res, 'reset');
    if (p.startsWith('/admin/')) {
      const f = p.slice(7);
      if (!OPEN_FILES.has(f) && !users.check(req)) return void res.writeHead(302, { Location: '/admin' }).end();
      if (await serveFile(req, res, PRIVATE, f, 'no-store')) return;
    } else if (p.startsWith('/uploads/') && direct(req)) {
      throw new HttpError(403, 'FORBIDDEN', '图片不能单独打开');
    } else if (/^\/uploads\/(xs|s|m)\//.test(p)) {
      // xs 弱网用的小图，s 列表图。没有对应的一档就给大一档的，最后给原图
      const [, , size, name] = p.split('/');
      if (!/^[a-f0-9]{32}\.\w+$/.test(name)) throw new HttpError(404, 'NOT_FOUND', '图片不存在');
      for (const ext of { xs: ['.xs', '.thumb'], s: ['.thumb'], m: ['.mid'] }[size]) {
        if (await serveFile(req, res, media.dir, name + ext, ext === '.xs' || size !== 'xs' ? FOREVER : 'no-cache', typeOf)) return;
      }
      if (await serveFile(req, res, media.dir, name, 'no-cache')) return;
    } else if (p.startsWith('/uploads/')) {
      if (await serveFile(req, res, media.dir, p.slice(9), FOREVER)) return;
    } else if (!p.endsWith('.html')) {
      // 带指纹的永久缓存；图标、动画库几乎不变，存一周；其余每次核对
      const cc = url.searchParams.has('v') || p.startsWith('/fonts/s/') ? FOREVER : man && /^\/(img|vendor)\//.test(p) ? 'public, max-age=604800, stale-while-revalidate=2592000' : 'no-cache';
      if (await serveFile(req, res, PUBLIC, p.slice(1), cc)) return;
    }
    if ((req.headers.accept || '').includes('text/html')) return lost(req, res, '404', url);
    send(req, res, 404, 'text/plain; charset=utf-8', '页面不存在');
  };
}
