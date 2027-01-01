/* 商品缓存与实时推送：改了什么，就让前台和后台各自更新什么 */
import { createHash } from 'node:crypto';
import { HttpError } from './lib/http.js';
import { createAuto, gaps } from './domain/autotr.js';
import { collect, createTranslator, unique } from './domain/translate.js';

export function createLive({ catalog, shelf, deals, events, settings, posts, pub, adm, push, fetcher }) {
  const tagOf = (s) => createHash('sha1').update(s).digest('base64url').slice(0, 12);
  let cache = null, cacheTag = '', last = '', site = null, known = catalog.stocks(), stockTimer = 0, keyTimer = 0;
  const keys = new Set();
  const day = () => Math.floor((Date.now() + 288e5) / 864e5);
  let cachedDay = 0, siteDay = 0;
  function stockChanged() {
    cache = null;
    // 下单只影响库存：把变化的数字直接推下去，不让几百台手机同时来重新拉商品
    stockTimer ||= setTimeout(function push() {
      stockTimer = 0;
      let now; try { now = catalog.stocks(); } catch { stockTimer = setTimeout(push, 5000); return; } // 数据库正好在重启：过会儿再推，不能让网站跟着倒
      const diff = [...now].filter(([k, n]) => known.get(k) !== n);
      known = now;
      if (diff.length) { pub.emit('stock', Object.fromEntries(diff)); adm.emitSoon('catalog'); }
    }, 500);
  }
  /* 翻译：把站点、商品、展会里的文字收集起来，繁体自动转，英日用后台填的 */
  const strings = () => collect(settings, catalog.list({ admin: true }), events.list(), posts.index()).concat([...shelf.strings(), ...deals.strings()].filter((s) => /\p{Script=Han}/u.test(s)));
  const tr = createTranslator(settings, strings);
  const pageText = () => settings.getSite().pages.map((p) => p.body);
  const all = () => unique([...strings(), ...pageText(), ...posts.strings()]);
  const auto = createAuto({ settings, fetcher, missing: () => gaps(all(), settings.getTr()), done(lang, o) { settings.mergeTr({ [lang]: o }, true); tr.reset(); pub.emitSoon('site'); } });
  return {
    build: 'src', strings: all, auto, trJson: tr.json, translator: tr.lookup,
    mailOrder() {}, // 由访客接口那边装上真正的发信函数
    catalogJson() {
      if (cachedDay !== day()) { cache = null; cachedDay = day(); } // 过了零点，结束的展会要消失
      if (!cache) try { const open = events.listPublic(), products = catalog.list(); cache = last = JSON.stringify({ events: open, products, shelf: shelf.open(products, open), deals: deals.open() }); cacheTag = tagOf(cache); } catch (e) { if (last) return last; throw e; } // 数据库正好在重启：先给上一份，页面照样打得开
      return cache;
    },
    /** 页面首屏要的全部数据，和它们各自的版本号 */
    async snapshot(lang) {
      if (siteDay !== day()) { site = null; siteDay = day(); } // 过了零点，公告里哪场快开、哪场结束要重新排
      site ??= JSON.stringify(settings.getPublic()); // 每个访客都要，没改过就不重新查
      const tr1 = await tr.json(lang), text = this.catalogJson();
      return { site, tr: tr1, catalog: text, tag: { c: cacheTag, s: tagOf(site + tr1) } }; // 都是 JSON 文本，直接拼进页面，不反复解析
    },
    /** 页面拿着版本号来问“变了没”：没变的不重发，几十个字节就够 */
    async sync(lang, c, s) {
      const now = await this.snapshot(lang);
      return `{"tag":${JSON.stringify(now.tag)},"build":"${this.build}"${now.tag.c !== c ? `,"catalog":${now.catalog}` : ''}${now.tag.s !== s ? `,"site":${now.site},"tr":${now.tr}` : ''}}`;
    },
    /** 一张说明页（隐私政策这些）的正文，按语言给 */
    async page(id, lang) { const p = settings.getSite().pages.find((x) => x.id === id); if (!p) throw new HttpError(404, 'NOT_FOUND', '没有这一页'); return { body: (await tr.table(lang, [p.body]))[p.body.trim()] || p.body }; },
    /** 一篇公告，连同这一篇要用的译文 */
    async post(id, lang) { const post = posts.open(id); return { post, tr: await tr.table(lang, posts.strings(id)) }; },
    publicProduct(id) { const { status, sort, updatedAt, onAt, offAt, ...p } = catalog.get(id, true); return { ...p, ...(offAt > Date.now() && status === 'on' && { till: new Date(offAt + 288e5).toISOString().slice(0, 10) }), off: status !== 'on' }; },
    /** 商品变了以后，由 app.js 接上：重新算下一次定时上架 */
    onCatalog() {},
    catalogChanged() { cache = null; site = null; tr.reset(); known = catalog.stocks(); pub.emitSoon('catalog'); adm.emitSoon('catalog'); auto.soon(); this.onCatalog(); },
    siteChanged() { site = null; tr.reset(); pub.emit('site'); auto.soon(); },
    orderChanged(o, isNew = false) {
      keys.add(o.watchKey);
      keyTimer ||= setTimeout(() => { keyTimer = 0; pub.emit('order', { keys: [...keys] }); keys.clear(); }, 300); // 合并推送，刷改单也放大不了
      adm.emit('order', { id: o.id, event: o.event?.id, isNew }); if (isNew) push.order(o); adm.emitSoon('erp', 1500);
      stockChanged();
    },
    /** 经营后台动了货、动了钱：开着的页面跟着刷新。goods 表示网上能下的件数也变了 */
    erpChanged(goods = false) { adm.emitSoon('erp', 400); if (goods) stockChanged(); },
    close() { auto.close(); clearTimeout(stockTimer); clearTimeout(keyTimer); },
  };
}
