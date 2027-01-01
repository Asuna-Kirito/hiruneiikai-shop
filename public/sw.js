/* 离线缓存 {{build}}
   页面：先给本机存的，同时在后台取新的，下次打开就是新的；商品、价格由页面自己再核对一遍
   图片：小图最多留 80 张、大图 12 张，旧的自动删，合计不超过 5MB 左右
   接口、下单、后台数据一律不碰 */
const IMG = '{{img}}'; // 图片域名，没设就是空
const PAGE = 'page', ASSET = 'asset', SMALL = 'small', LARGE = 'large', ADMIN = 'admin';
const CAP = { [ASSET]: 60, [SMALL]: 80, [LARGE]: 12, [ADMIN]: 90 }, PAGES = ['/', '/shop', '/shop/online', '/news'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![PAGE, ASSET, SMALL, LARGE, ADMIN].includes(k)) await caches.delete(k);
  await clients.claim();
})()));

const find = async (name, key) => (await caches.open(name)).match(key, { ignoreVary: true });
async function store(name, key, res) {
  const c = await caches.open(name);
  await c.put(key, res);
  if (CAP[name]) { const all = await c.keys(); for (const k of all.slice(0, Math.max(0, all.length - CAP[name]))) await c.delete(k); }
}
const bin = (p) => (p.startsWith('/admin/a/') ? ADMIN : /^\/uploads\/(xs|s|m)\//.test(p) ? SMALL : p.startsWith('/uploads/') ? LARGE : /^\/(a|fonts|img|vendor)\//.test(p) ? ASSET : '');

async function asset(req, name, url) {
  const hit = await find(name, req.url);
  if (hit) return hit;
  try {
    const res = await (url.origin === IMG ? fetch(url.href, { mode: 'cors', credentials: 'omit' }) : fetch(req));
    if (res.status === 200 && ['basic', 'cors'].includes(res.type)) store(name, req.url, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const m = /^\/uploads\/(?:(?:xs|s|m)\/)?([^/]+)$/.exec(url.pathname); // 没网：同一张图别的尺寸也行
    if (m) for (const [n, p] of [[SMALL, '/uploads/s/'], [LARGE, '/uploads/'], [SMALL, '/uploads/xs/']]) { const r = await find(n, url.origin + p + m[1]); if (r) return r; }
    throw e;
  }
}
/** 只存确实是本站给的页面：会场 Wi-Fi 的登录页之类不能混进来 */
async function fetchPage(path, name = PAGE) {
  const res = await fetch(path, { cache: 'no-cache', credentials: 'same-origin' });
  if (res.status === 503 && name === PAGE) await caches.delete(PAGE); // 网站在维护：存着的旧页面作废，下次打开直接是维护页
  if (res.status === 200 && !res.redirected && res.headers.get('X-Page') && res.headers.get('X-Page') !== 'login') await store(name, path, res.clone());
  return res;
}
/** 页面用到的脚本、样式是不是都存着 */
async function whole(res) {
  for (const m of new Set((await res.text()).match(/(?<=(?:src|href)=")\/a\/[^"]+/g) || [])) if (!(await find(ASSET, location.origin + m))) return false;
  return true;
}
self.addEventListener('fetch', (e) => {
  const { request: req } = e, url = new URL(req.url);
  if (req.method !== 'GET' || (url.origin !== location.origin && url.origin !== IMG)) return;
  if (req.mode === 'navigate') {
    if (['/admin', '/manage/field'].includes(url.pathname)) e.respondWith(fetchPage(url.pathname, ADMIN).catch(async () => (await find(ADMIN, url.pathname)) || Response.error()));
    if (!PAGES.includes(url.pathname) || url.searchParams.has('preview')) return;
    if (url.searchParams.has('lang')) { // 换语言：旧语言的页面全部作废
      e.respondWith((async () => { const res = await fetch(req); if (res.ok) await caches.delete(PAGE); return res; })());
      return;
    }
    e.respondWith((async () => {
      const hit = await find(PAGE, url.pathname), next = fetchPage(url.pathname);
      if (!hit) return next;
      if (!(await whole(hit.clone()))) return next.catch(() => hit); // 网站发过新版：存着的页面缺了配套文件，打开会是空白
      // 先等一小会儿网络：网站在维护就直接给维护页，不闪一下旧页面；网慢就先用存着的
      const now = await Promise.race([next.catch(() => null), new Promise((r) => setTimeout(r, 250))]);
      if (now?.status === 503 || now?.status === 200) return now; // 这么快就回来了，当然用新的
      e.waitUntil(next.catch(() => {}));
      return hit;
    })());
    return;
  }
  const name = bin(url.pathname);
  if (name) e.respondWith(asset(req, name, url));
});
self.addEventListener('message', (e) => {
  if (e.data?.clear) return e.waitUntil(caches.delete(e.data.clear));
  if (!Array.isArray(e.data?.keep)) return;
  e.waitUntil((async () => {
    for (const u of e.data.keep.slice(0, 120)) {
      const url = new URL(u, location.origin), name = bin(url.pathname); if (url.origin !== location.origin && url.origin !== IMG) continue;
      try {
        if (PAGES.includes(url.pathname)) { if (!(await find(PAGE, url.pathname))) await fetchPage(url.pathname); } else if (['/admin', '/manage/field'].includes(url.pathname)) await fetchPage(url.pathname, ADMIN);
        else if (name && !(await find(name, url.href))) { const r = await fetch(url.href, { cache: 'force-cache' }); if (r.status === 200) await store(name, url.href, r); } // 浏览器刚下过，这里不会再走网络
      } catch { /* 少存一个不要紧 */ }
    }
  })());
});
/* 新订单提醒：手机息屏、网页关着，系统也会叫醒这里弹一条 */
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* 空的也得弹一条，不然苹果会把提醒收回去 */ }
  e.waitUntil(self.registration.showNotification(d.title || '新订单', { body: d.body || '', tag: d.tag || 'order', renotify: true, icon: '/img/icon-180.png', badge: '/img/icon-64.png', vibrate: [200, 100, 200] }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const l = await clients.matchAll({ type: 'window', includeUncontrolled: true }), w = l.find((c) => new URL(c.url).pathname === '/admin');
    if (w) { w.postMessage({ go: '#/orders' }); return w.focus(); }
    return clients.openWindow('/admin#/orders');
  })());
});
