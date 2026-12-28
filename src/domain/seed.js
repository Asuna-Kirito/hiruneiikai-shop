/** 只在第一次建库时写入占位内容，图片留空显示光环占位图 */
export function seed(db, catalog, events) {
  if (db.get('SELECT 1 FROM products LIMIT 1') || db.get('SELECT 1 FROM events LIMIT 1')) return;
  const ev = events.save(null, { name: '现场取货', status: 'on', accepting: true });
  const sku = (specName, price, stock = null) => ({ specName, price, stock: { [ev.id]: stock } });
  const items = [
    ['色纸', '纸制品', [sku('单张', 1500), sku('签绘', 6800, 3)]],
    ['插画本', '纸制品', [sku('单本', 5800, 30), sku('特典版', 6800, 15)]],
    ['镭射票', '纸制品', [sku('单张', 800), sku('一套 5 张', 3500)]],
    ['亚克力立牌', '周边', [sku('A 款', 3800, 12), sku('B 款', 3800, 12), sku('一套', 7000, 6)]],
    ['马口铁徽章', '周边', [sku('58mm', 1200), sku('75mm', 1500)]],
    ['无料明信片', '无料', [sku('随机', 0, 100)]],
  ];
  for (const [name, category, skus] of items) catalog.save(null, { name, description: '占位商品', category, images: [], status: 'on', sort: 0, skus, events: [ev.id] });
}
