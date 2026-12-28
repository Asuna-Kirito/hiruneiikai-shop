import { bad, HttpError } from './http.js';

const IMG = /^\/(uploads\/[a-f0-9]{32}\.(jpg|png|webp|gif)|img\/[\w-]+\.svg)$/;
export const isImage = (s) => typeof s === 'string' && IMG.test(s);
export const isId = (n) => Number.isSafeInteger(n) && n > 0;

export function text(v, label, max, { required = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(`${label}格式不正确`);
  v = v.trim();
  if (required && !v) throw bad(`请填写${label}`);
  if ([...v].length > max) throw bad(`${label}最多 ${max} 个字`);
  return v;
}

export function createCatalog(db) {
  let hot = new Set(), hotAt = 0; // 十分钟算一次，不必每单都算
  const skusOf = (pid) =>
    db.all('SELECT id, spec_name AS specName, price, stock FROM skus WHERE product_id=? AND deleted=0 ORDER BY position, id', pid);
  const view = (p) => ({
    id: p.id, name: p.name, description: p.description, category: p.category, images: JSON.parse(p.images),
    status: p.status, sort: p.sort, limit: p.buy_limit, createdAt: p.created_at, skus: skusOf(p.id),
  });

  function list({ admin = false } = {}) {
    const where = admin ? "status<>'deleted'" : "status='on'";
    const list = db.all(`SELECT * FROM products WHERE ${where} ORDER BY sort DESC, id DESC`).map(view);
    if (!admin) {
      // 近 30 天卖得最好的前三名标 HOT
      if (Date.now() - hotAt > 6e5) { hotAt = Date.now(); hot = new Set(db.all(`SELECT i.product_id AS id, SUM(i.qty) n FROM orders o JOIN order_items i ON i.order_id=o.id
        WHERE o.created_at>=? AND o.status<>'cancelled' GROUP BY i.product_id HAVING n>=5 ORDER BY n DESC LIMIT 3`, Date.now() - 30 * 864e5).map((r) => r.id)); }
      for (const p of list) if (hot.has(p.id)) p.hot = true;
    }
    return list;
  }
  function get(id) {
    const p = isId(id) && db.get("SELECT * FROM products WHERE id=? AND status<>'deleted'", id);
    if (!p) throw new HttpError(404, 'PRODUCT_NOT_FOUND', '商品不存在或已被删除');
    return view(p);
  }

  /** 访客看单个商品：从没上架过的草稿当作不存在 */
  function getPublic(id) {
    const p = get(id);
    if (p.status !== 'on' && !db.get('SELECT listed FROM products WHERE id=?', id).listed) throw new HttpError(404, 'PRODUCT_NOT_FOUND', '商品不存在或已被删除');
    return p;
  }

  function parse(b) {
    if (!Array.isArray(b.images) || b.images.length > 9 || !b.images.every(isImage)) throw bad('图片最多 9 张，且需通过后台上传');
    if (!['on', 'off'].includes(b.status)) throw bad('上下架状态不正确');
    const sort = b.sort ?? 0;
    if (!Number.isSafeInteger(sort) || Math.abs(sort) > 1e6) throw bad('排序值应为整数');
    const limit = b.limit ?? 0;
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 99) throw bad('限购数量应为 0 到 99');
    if (!Array.isArray(b.skus) || !b.skus.length || b.skus.length > 30) throw bad('规格需要 1 到 30 个');
    const names = new Set();
    const skus = b.skus.map((s) => {
      if (!s || typeof s !== 'object') throw bad('规格格式不正确');
      const specName = text(s.specName, '规格名', 60, { required: true });
      if (names.has(specName)) throw bad(`规格名重复：${specName}`);
      names.add(specName);
      if (!Number.isSafeInteger(s.price) || s.price < 0 || s.price > 1e8) throw bad(`“${specName}”的价格不正确`);
      // stock 未传 = 保持现状，防止后台表单开着的时候把刚卖掉的库存又写回去
      if (s.stock !== undefined && s.stock !== null && !(Number.isSafeInteger(s.stock) && s.stock >= 0 && s.stock <= 1e6)) {
        throw bad(`“${specName}”的库存不正确`);
      }
      if (s.id !== undefined && !isId(s.id)) throw bad('规格 ID 不正确');
      return { id: s.id, specName, price: s.price, stock: s.stock };
    });
    return {
      name: text(b.name, '商品名称', 80, { required: true }),
      description: text(b.description, '商品描述', 3000),
      category: text(b.category, '分类', 12),
      images: JSON.stringify(b.images), status: b.status, sort, limit, skus,
    };
  }

  function save(id, body) {
    const p = parse(body);
    const now = Date.now();
    return db.tx(() => {
      if (id) {
        get(id);
        db.run('UPDATE products SET name=?,description=?,category=?,images=?,status=?,sort=?,buy_limit=?,updated_at=? WHERE id=?',
          p.name, p.description, p.category, p.images, p.status, p.sort, p.limit, now, id);
      } else {
        id = Number(db.run('INSERT INTO products(name,description,category,images,status,sort,buy_limit,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
          p.name, p.description, p.category, p.images, p.status, p.sort, p.limit, now, now).lastInsertRowid);
      }
      if (p.status === 'on') db.run('UPDATE products SET listed=1 WHERE id=?', id);
      const existing = new Set(skusOf(id).map((s) => s.id));
      const keep = new Set();
      p.skus.forEach((s, i) => {
        if (s.id) {
          if (!existing.has(s.id) || keep.has(s.id)) throw bad('规格已被修改，请刷新后重试');
          keep.add(s.id);
          db.run('UPDATE skus SET spec_name=?,price=?,position=? WHERE id=?', s.specName, s.price, i, s.id);
          if (s.stock !== undefined) db.run('UPDATE skus SET stock=? WHERE id=?', s.stock, s.id);
        } else {
          db.run('INSERT INTO skus(product_id,spec_name,price,stock,position) VALUES(?,?,?,?,?)', id, s.specName, s.price, s.stock ?? null, i);
        }
      });
      for (const sid of existing) if (!keep.has(sid)) db.run('UPDATE skus SET deleted=1 WHERE id=?', sid);
      return get(id);
    });
  }

  function setStatus(id, status) {
    if (!['on', 'off', 'deleted'].includes(status)) throw bad('状态不正确');
    get(id);
    db.run("UPDATE products SET status=?, listed=MAX(listed, ?='on'), updated_at=? WHERE id=?", status, status, Date.now(), id);
  }
  /** 拖动排序：ids 从前到后 */
  function reorder(ids) {
    if (!Array.isArray(ids) || ids.length > 5000 || !ids.every(isId)) throw bad('排序数据不正确');
    db.tx(() => ids.forEach((id, i) => db.run('UPDATE products SET sort=? WHERE id=?', ids.length - i, id)));
  }
  /** 一张图建一个商品草稿：下架状态、价格待填 */
  function drafts(list) {
    if (!Array.isArray(list) || !list.length || list.length > 100) throw bad('一次最多 100 张');
    return list.map((x) => save(null, {
      name: [...String(x?.name || '').trim()].slice(0, 80).join('') || '未命名', description: '', images: [x?.image], status: 'off', sort: 0,
      skus: [{ specName: '默认', price: 0 }],
    }));
  }
  return { list, get, getPublic, save, setStatus, reorder, drafts };
}
