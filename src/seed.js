/** 只在商品表为空时写入占位商品，图片留空显示光环占位图 */
export function seed(db, catalog) {
  if (db.get('SELECT 1 FROM products LIMIT 1')) return;
  const sku = (specName, price, stock = null) => ({ specName, price, stock });
  const cat = { 色纸: '纸制品', 插画本: '纸制品', 镭射票: '纸制品', 亚克力立牌: '周边', 马口铁徽章: '周边', 无料明信片: '无料' };
  const items = [
    ['色纸', [sku('单张', 1500), sku('签绘', 6800, 3)]],
    ['插画本', [sku('单本', 5800, 30), sku('特典版', 6800, 15)]],
    ['镭射票', [sku('单张', 800), sku('一套 5 张', 3500)]],
    ['亚克力立牌', [sku('A 款', 3800, 12), sku('B 款', 3800, 12), sku('一套', 7000, 6)]],
    ['马口铁徽章', [sku('58mm', 1200), sku('75mm', 1500)]],
    ['无料明信片', [sku('随机', 0, 100)]],
  ];
  for (const [name, skus] of items) catalog.save(null, { name, description: '占位商品', category: cat[name], images: [], status: 'on', sort: 0, skus });
}
