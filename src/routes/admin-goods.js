/* 商品、展会 */
import { bad, HttpError, readJson } from '../lib/http.js';

const BIG = 512 * 1024;
/** 记在操作记录里的定时上架时间（北京时间） */
const bj = (t) => new Date(t + 288e5).toISOString().slice(5, 16).replace('T', ' '), timed = (p) => (p.onAt ? `，定时 ${bj(p.onAt)} 上架` : '') + (p.offAt ? `，${bj(p.offAt)} 下架` : '');
/** 两个人同时改一样东西：打开编辑时的版本和现在的对不上，就不让后面的人悄悄盖掉前面的，告诉他是谁改的 */
export function sameVersion(db, seen, now, actions, about = '') {
  if (seen === undefined || seen === now) return;
  const last = db.get(`SELECT at, who FROM audit WHERE action IN (${actions.map(() => '?').join(',')}) AND (?='' OR detail=? OR detail LIKE ?) ORDER BY id DESC LIMIT 1`, ...actions, about, about, about + ' %');
  const who = last ? db.get('SELECT name FROM users WHERE username=?', last.who)?.name || last.who : '';
  throw new HttpError(409, 'EDIT_CONFLICT', `${who || '有人'}刚刚也改了这里`, { who, at: last?.at || 0 });
}
export function adminGoodsRoutes({ r, db, catalog, shelf, deals, events, posts, settings, live, audit }) {
  r.add('GET', '/api/admin/products', ({ req }) => ({ products: catalog.list({ admin: true }).map((p) => (req.user.events ? { ...p, at: Object.fromEntries(Object.entries(p.at).filter(([e]) => req.user.events.includes(Number(e)))) } : p)) }), 'lead'); // 负责人看不到别场的库存
  r.add('GET', '/api/admin/templates', () => ({ templates: settings.getTpl() }));
  r.add('PUT', '/api/admin/templates', async ({ req }) => ({ templates: settings.saveTpl((await readJson(req, BIG)).templates) }));
  r.add('POST', '/api/admin/products', async ({ req }) => { const product = catalog.save(null, await readJson(req, BIG)); live.catalogChanged(); audit(req, '新增商品', product.name + timed(product)); return { product }; });
  r.add('POST', '/api/admin/products/drafts', async ({ req }) => { const products = catalog.drafts((await readJson(req, BIG)).items); live.catalogChanged(); audit(req, '批量新增', `${products.length} 个`); return { products }; });
  r.add('PUT', '/api/admin/products/order', async ({ req }) => { catalog.reorder((await readJson(req, BIG)).ids); live.catalogChanged(); return { ok: true }; });
  /** 展示顺序和标签：每场各排各的。顾客看到的是什么样，后台这页就是什么样 */
  const shelfView = () => { const { since, ...s } = shelf.get(); return { shelf: s, tags: Object.fromEntries(shelf.tags(catalog.list({ admin: true }))) }; };
  r.add('GET', '/api/admin/shelf', shelfView);
  r.add('PUT', '/api/admin/shelf', async ({ req }) => { shelf.save(await readJson(req)); live.catalogChanged(); audit(req, '修改展示设置'); return shelfView(); });
  r.add('PUT', '/api/admin/shelf/order', async ({ req }) => { const b = await readJson(req, BIG), web = b.place === 'web', name = web ? '网购' : events.get(Number(b.place)).name; shelf.line(web ? 'web' : String(Number(b.place)), b.ids); live.catalogChanged(); audit(req, '改展示顺序', name + (b.ids === null ? '，回到自动' : '')); return shelfView(); });
  r.add('PUT', '/api/admin/shelf/star', async ({ req }) => { const b = await readJson(req), web = b.place === 'web', name = web ? '网购' : events.get(Number(b.place)).name, p = catalog.get(Number(b.id)); shelf.star(web ? 'web' : String(Number(b.place)), p.id, b.on); live.catalogChanged(); audit(req, b.on ? '设为主推' : '取消主推', `${p.name}，${name}`); return shelfView(); });
  r.add('PUT', '/api/admin/shelf/mark', async ({ req }) => { const b = await readJson(req), p = catalog.get(Number(b.id)); shelf.mark(p.id, b.mark); live.catalogChanged(); audit(req, '改商品标签', `${p.name} ${{ new: 'NEW', hot: 'HOT', none: '不标' }[b.mark] || shelf.get().labels.find((l) => l.id === b.mark)?.text || '自动'}`); return shelfView(); });
  r.add('POST', '/api/admin/shelf/labels', async ({ req }) => { const l = shelf.label(await readJson(req)); live.catalogChanged(); audit(req, '改标签库', l.text); return shelfView(); });
  r.add('DELETE', '/api/admin/shelf/labels/:id', ({ req, params }) => { const l = shelf.dropLabel(params.id); live.catalogChanged(); audit(req, '删标签', l.text); return shelfView(); });
  /** 打折、一起买优惠 */
  r.add('GET', '/api/admin/deals', () => ({ deals: deals.get() }));
  r.add('PUT', '/api/admin/deals/sale', async ({ req }) => { const b = await readJson(req, BIG), out = deals.setSale(b); live.catalogChanged(); audit(req, b.off ? '打折' : '取消打折', `${b.ids.length} 件${b.off ? `，便宜 ${b.off}%` : ''}`); return { deals: out }; });
  r.add('POST', '/api/admin/deals', async ({ req }) => { const b = await readJson(req, BIG), out = deals.save(b); live.catalogChanged(); audit(req, b.id ? '改优惠' : '新增优惠', String(b.name || '').slice(0, 20)); return { deals: out }; });
  r.add('DELETE', '/api/admin/deals/:id', ({ req, params }) => { const d = deals.drop(params.id); live.catalogChanged(); audit(req, '删除优惠', d.name); return { deals: deals.get() }; });
  /** 优惠码 */
  r.add('POST', '/api/admin/coupons', async ({ req }) => { const b = await readJson(req, BIG), out = deals.saveCode(b); audit(req, b.id ? '改优惠码' : '新增优惠码', out.code.code); return out; });
  r.add('DELETE', '/api/admin/coupons/:id', ({ req, params }) => { const c = deals.dropCode(params.id); audit(req, '删除优惠码', c.code); return { deals: deals.get() }; });
  const DID = { status: (b) => (b.value === 'on' ? '上架' : '下架'), delete: () => '删除', category: (b) => `分类改成「${b.value || '未分类'}」`, online: (b) => (b.value ? '打开网购' : '关掉网购'), limit: (b) => `每单限购 ${b.value || '不限'}`, offAt: (b) => (b.value ? `${bj(b.value)} 下架` : '不定时下架了'), join: (b) => `加到「${events.get(b.event).name}」`, leave: (b) => `从「${events.get(b.event).name}」拿掉`, price: (b) => `改价 ${b.mode === 'rate' ? b.value + '%' : (b.mode === 'add' && b.value > 0 ? '+' : '') + b.value / 100}` };
  r.add('POST', '/api/admin/products/bulk', async ({ req }) => { const b = await readJson(req, BIG), count = catalog.bulk(b); live.catalogChanged(); audit(req, '批量改商品', `${count} 件，${DID[b.do](b)}`); return { count }; });
  r.add('PUT', '/api/admin/products/:id', async ({ req, params }) => {
    const b = await readJson(req, BIG), id = Number(params.id), old = catalog.get(id);
    sameVersion(db, b.seen, old.updatedAt, ['编辑商品', '改价', '上架', '下架', '批量改商品'], old.name);
    const product = catalog.save(id, b); live.catalogChanged();
    const moved = product.skus.flatMap((k) => { const o = old.skus.find((x) => x.id === k.id); return o && o.price !== k.price ? [`${k.specName} ${o.price / 100}→${k.price / 100}`] : []; });
    audit(req, moved.length ? '改价' : '编辑商品', [product.name, ...moved].join(' ') + (product.onAt !== old.onAt || product.offAt !== old.offAt ? timed(product) || '，不定时下架了' : ''));
    return { product };
  });
  r.add('PATCH', '/api/admin/products/:id/status', async ({ req, params }) => {
    const { status } = await readJson(req);
    if (!['on', 'off'].includes(status)) throw bad('状态只能是 on 或 off');
    const p = catalog.get(Number(params.id));
    catalog.setStatus(p.id, status); live.catalogChanged(); audit(req, status === 'on' ? '上架' : '下架', p.name); return { ok: true };
  });
  r.add('DELETE', '/api/admin/products/:id', ({ req, params }) => { const p = catalog.get(Number(params.id)); catalog.setStatus(p.id, 'deleted'); live.catalogChanged(); audit(req, '删除商品', p.name); return { ok: true }; });

  /** 取货员也要知道自己那几场叫什么 */
  r.add('GET', '/api/admin/events', ({ req }) => ({ events: events.list().filter((e) => !req.user.events || req.user.events.includes(e.id)) }), 'staff');
  r.add('POST', '/api/admin/events', async ({ req }) => { const event = events.save(null, await readJson(req)); posts.follow(null, event); live.catalogChanged(); live.siteChanged(); audit(req, '新增展会', event.name); return { event }; });
  r.add('PUT', '/api/admin/events/:id', async ({ req, params }) => { const b = await readJson(req), was = events.get(Number(params.id)); sameVersion(db, b.seen, was.updatedAt, ['编辑展会', '开始接单', '暂停接单', '标记公告'], was.name); const event = db.tx(() => { const e = events.save(was.id, b); posts.follow(was, e, b.tell === true); return e; }); live.catalogChanged(); live.siteChanged(); audit(req, '编辑展会', event.name); return { event }; });
  /** 负责人只能动分给自己的场次 */
  const own = (req, id) => { if (req.user.events && !req.user.events.includes(id)) throw new HttpError(404, 'EVENT_NOT_FOUND', '展会不存在或已被删除'); return id; };
  r.add('GET', '/api/admin/events/:id/goods', ({ req, params }) => ({ goods: events.goods(own(req, Number(params.id))) }), 'lead');
  r.add('PUT', '/api/admin/events/:id/goods', async ({ req, params }) => { const id = own(req, Number(params.id)); events.setGoods(id, (await readJson(req, BIG)).goods); live.catalogChanged(); audit(req, '改展会商品', events.get(id).name); return { goods: events.goods(id) }; }, 'lead');
  /** 标售罄、恢复销售 */
  r.add('GET', '/api/admin/sold-out', ({ req }) => ({ list: events.outs(req.user.events) }), 'lead');
  r.add('PUT', '/api/admin/events/:id/sold-out', async ({ req, params }) => { const id = own(req, Number(params.id)), { skuId, on } = await readJson(req); events.markOut(id, skuId, on); live.catalogChanged(); const k = db.get('SELECT p.name, s.spec_name AS spec FROM skus s JOIN products p ON p.id=s.product_id WHERE s.id=?', skuId); audit(req, on ? '标售罄' : '恢复销售', `${events.get(id).name} ${k.name} ${k.spec}`); return { ok: true }; }, 'lead');
  /** 摊位码要用的：扫码下单的密钥、海报排版。负责人在现场也要能补打一张 */
  r.add('GET', '/api/admin/events/:id/code', ({ req, params }) => { own(req, Number(params.id)); const { boothOn, boothKey } = settings.getRules(); return { boothOn, key: boothOn ? boothKey : '', poster: settings.getPoster(), seen: settings.rev('poster'), codes: deals.forEvent(Number(params.id)), deals: deals.till(Number(params.id)), stars: (() => { const all = catalog.list(), at = shelf.starsOf(String(Number(params.id))); return at.map((id) => all.find((p) => p.id === id && p.at[Number(params.id)])).filter(Boolean).map((p) => ({ name: p.name, image: p.images[0] || '' })); })() }; }, 'lead');
  r.add('POST', '/api/admin/events/:id/copy', ({ req, params }) => { const event = events.copy(Number(params.id)); shelf.copy(String(Number(params.id)), String(event.id)); audit(req, '复制展会', event.name); return { event }; });
  r.add('PUT', '/api/admin/events/:id/accepting', async ({ req, params }) => { const id = own(req, Number(params.id)), { on } = await readJson(req); events.setAccepting(id, on); live.catalogChanged(); audit(req, on ? '开始接单' : '暂停接单', events.get(id).name); return { ok: true }; }, 'lead');
  r.add('DELETE', '/api/admin/events/:id', ({ req, params }) => { const e = events.remove(Number(params.id)); shelf.forget(String(e.id)); posts.unfollow(e); live.catalogChanged(); live.siteChanged(); audit(req, '删除展会', e.name); return { ok: true }; });
}
