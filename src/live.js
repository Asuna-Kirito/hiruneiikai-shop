/* 商品缓存与实时推送：改了什么，就让前台和后台各自更新什么 */
export function createLive({ catalog, events, pub, adm }) {
  let cache = null, known = catalog.stocks(), stockTimer = 0, keyTimer = 0;
  const keys = new Set();
  const day = () => Math.floor((Date.now() + 288e5) / 864e5);
  let cachedDay = 0;
  function stockChanged() {
    cache = null;
    // 下单只影响库存：把变化的数字直接推下去，不让几百台手机同时来重新拉商品
    stockTimer ||= setTimeout(() => {
      stockTimer = 0;
      const now = catalog.stocks(), diff = [...now].filter(([k, n]) => known.get(k) !== n);
      known = now;
      if (diff.length) { pub.emit('stock', Object.fromEntries(diff)); adm.emitSoon('catalog'); }
    }, 500);
  }
  return {
    catalogJson() {
      if (cachedDay !== day()) { cache = null; cachedDay = day(); } // 过了零点，结束的展会要消失
      return (cache ??= JSON.stringify({ events: events.listPublic(), products: catalog.list() }));
    },
    publicProduct(id) { const { status, sort, ...p } = catalog.get(id, true); return { ...p, off: status !== 'on' }; },
    catalogChanged() { cache = null; known = catalog.stocks(); pub.emitSoon('catalog'); adm.emitSoon('catalog'); },
    siteChanged: () => pub.emit('site'),
    orderChanged(o, isNew = false) {
      keys.add(o.watchKey);
      keyTimer ||= setTimeout(() => { keyTimer = 0; pub.emit('order', { keys: [...keys] }); keys.clear(); }, 300); // 合并推送，刷改单也放大不了
      adm.emit('order', { id: o.id, event: o.event?.id, isNew });
      stockChanged();
    },
    close() { clearTimeout(stockTimer); clearTimeout(keyTimer); },
  };
}
