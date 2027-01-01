/* 菜单：七组，一直都在。每页一个文件，打开才下载。role 是最低权限。卖货、现场、售后在网站后台 /admin，这边只管经营 */
const P = (role, load, name, o = {}) => ({ role, load, name, ...o });
export const PAGES = {
  home: P('lead', () => import('./pages/Home.vue'), '总览'),
  stock: P('admin', () => import('./pages/Stock.vue'), '库存'), docs: P('admin', () => import('./pages/Docs.vue'), '出入库'), count: P('admin', () => import('./pages/Count.vue'), '盘点'), places: P('admin', () => import('./pages/Places.vue'), '地点'), gear: P('admin', () => import('./pages/Stock.vue'), '设备用品'),
  projects: P('admin', () => import('./pages/Projects.vue'), '企划'), buys: P('admin', () => import('./pages/Buys.vue'), '约稿和大货'), people: P('admin', () => import('./pages/People.vue'), '往来名册'), calendar: P('admin', () => import('./pages/Calendar.vue'), '日历'),
  shop: P('admin', () => import('./pages/Shop.vue'), '网店'), settle: P('super', () => import('./pages/Settle.vue'), '代卖和结算'),
  accounts: P('super', () => import('./pages/Accounts.vue'), '账户'), dues: P('super', () => import('./pages/Dues.vue'), '应收应付'), bills: P('super', () => import('./pages/Bills.vue'), '账单核对'), spends: P('super', () => import('./pages/Spends.vue'), '费用'), budgets: P('super', () => import('./pages/Budgets.vue'), '预算'),
  stats: P('lead', () => import('./pages/Stats.vue'), '数据'), books: P('super', () => import('./pages/Day.vue'), '日报'), span: P('super', () => import('./pages/Span.vue'), '月报年报'), shows: P('super', () => import('./pages/Shows.vue'), '每场总账'), items: P('super', () => import('./pages/Items.vue'), '款式分析'),
  costs: P('super', () => import('./pages/Costs.vue'), '商品成本', { off: true }), // 开始按批次记成本以后，由每批真实的成本代替
  setup: P('super', () => import('./pages/Setup.vue'), '期初数和记账'), templates: P('super', () => import('./pages/Templates.vue'), '模板'), backup: P('super', () => import('./pages/Backup.vue'), '异地备份'), keys: P('super', () => import('./pages/Keys.vue'), 'AI 钥匙'),
};
export const GROUPS = [
  { name: '总览', icon: 'home', one: 'home' },
  { name: '仓库', icon: 'box', pages: ['stock', 'docs', 'count', 'places', 'gear'] }, { name: '企划', icon: 'bulb', pages: ['projects', 'buys', 'people', 'calendar'] }, { name: '销售', icon: 'cart', pages: ['shop', 'settle'] },
  { name: '资金', icon: 'wallet', pages: ['accounts', 'dues', 'bills', 'spends', 'budgets'] }, { name: '报表', icon: 'chart', pages: ['stats', 'books', 'span', 'shows', 'items', 'costs'] }, { name: '设置', icon: 'gear', pages: ['setup', 'templates', 'backup', 'keys'] },
];
