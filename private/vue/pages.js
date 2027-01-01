/* 菜单：八组。每页一个文件，打开才下载。role 是最低权限；on 表示要开了账才有 */
const P = (role, load, o = {}) => ({ role, load, ...o });
export const PAGES = {
  home: P('lead', () => import('./pages/Home.vue'), { name: '总览' }),
  stock: P('admin', () => import('./pages/Stock.vue'), { name: '库存', on: true }), docs: P('admin', () => import('./pages/Docs.vue'), { name: '出入库', on: true }), count: P('admin', () => import('./pages/Count.vue'), { name: '盘点', on: true }), places: P('admin', () => import('./pages/Places.vue'), { name: '地点', on: true }), gear: P('admin', () => import('./pages/Stock.vue'), { name: '设备用品', on: true }),
  projects: P('admin', () => import('./pages/Projects.vue'), { name: '企划', on: true }), buys: P('admin', () => import('./pages/Buys.vue'), { name: '约稿和大货', on: true }), people: P('admin', () => import('./pages/People.vue'), { name: '往来名册', on: true }), calendar: P('admin', () => import('./pages/Calendar.vue'), { name: '日历', on: true }),
  shop: P('admin', () => import('./pages/Shop.vue'), { name: '网店', on: true }), after: P('lead', () => import('./pages/After.vue'), { name: '售后', on: true }), settle: P('super', () => import('./pages/Settle.vue'), { name: '代卖和结算', on: true }),
  accounts: P('super', () => import('./pages/Accounts.vue'), { name: '账户', on: true }), dues: P('super', () => import('./pages/Dues.vue'), { name: '应收应付', on: true }), bills: P('super', () => import('./pages/Bills.vue'), { name: '账单核对', on: true }), spends: P('super', () => import('./pages/Spends.vue'), { name: '费用' }), budgets: P('super', () => import('./pages/Budgets.vue'), { name: '预算', on: true }),
  stats: P('lead', () => import('./pages/Stats.vue'), { name: '数据' }), books: P('super', () => import('./pages/Day.vue'), { name: '日报' }), span: P('super', () => import('./pages/Span.vue'), { name: '月报年报', on: true }), shows: P('super', () => import('./pages/Shows.vue'), { name: '每场总账' }), items: P('super', () => import('./pages/Items.vue'), { name: '款式分析', on: true }), costs: P('super', () => import('./pages/Costs.vue'), { name: '商品成本', off: true }),
  setup: P('super', () => import('./pages/Setup.vue'), { name: '经营功能' }), templates: P('super', () => import('./pages/Templates.vue'), { name: '模板', on: true }), backup: P('super', () => import('./pages/Backup.vue'), { name: '异地备份' }), keys: P('super', () => import('./pages/Keys.vue'), { name: 'AI 钥匙', on: true }),
};
export const GROUPS = [
  { name: '总览', icon: 'home', one: 'home' },
  { name: '现场', icon: 'store', links: [['开单', '/manage/field#till', false, 'staff'], ['忙时开单', '/manage/field#busy', true, 'staff'], ['装箱', '/manage/field#pack', true, 'staff'], ['收摊对账', '/manage/field#close', true, 'staff']] },
  { name: '仓库', icon: 'box', pages: ['stock', 'docs', 'count', 'places', 'gear'] }, { name: '企划', icon: 'bulb', pages: ['projects', 'buys', 'people', 'calendar'] }, { name: '销售', icon: 'cart', pages: ['shop', 'after', 'settle'] },
  { name: '资金', icon: 'wallet', pages: ['accounts', 'dues', 'bills', 'spends', 'budgets'] }, { name: '报表', icon: 'chart', pages: ['stats', 'books', 'span', 'shows', 'items', 'costs'] }, { name: '设置', icon: 'gear', pages: ['setup', 'templates', 'backup', 'keys'] },
];
