/* 经营后台自己的设置，放在 config 表的一行里。on 是总开关；opened 是开账的时间，0 = 还没开账。
   两样都有，卖货时才会跟着记货和钱；缺一样，网站和没有经营后台时完全一样 */
import { bad } from '../lib/http.js';
import { int, text, today } from '../lib/validate.js';

export const DEFAULT_ERP = { on: false, opened: 0, locked: '', wage: 0, float: 20000, slack: 1000, cols: {}, tpl: [], keys: [], check: null, notes: {}, fixed: null };
export function createConf(db) {
  let cache = null;
  const get = () => { if (!cache) { const r = db.get("SELECT data FROM config WHERE k='erp'"); cache = { ...structuredClone(DEFAULT_ERP), ...(r && JSON.parse(r.data)) }; } return cache; };
  const set = (o) => { const v = { ...get(), ...o }; db.run('INSERT INTO config(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data', 'erp', JSON.stringify(v)); cache = null; return get(); };
  return {
    get, set, fresh() { cache = null; },
    /** 卖货时要不要跟着记账 */
    active: () => { const c = get(); return c.on && c.opened > 0; },
    /** 记在哪一天。那个月已经锁了，就记在今天 */
    dayOf(at = Date.now()) { const d = today(at), { locked } = get(); return locked && d.slice(0, 7) <= locked ? today() : d; },
    dayFor(d) { const { locked } = get(); return locked && d.slice(0, 7) <= locked ? today() : d; },
    /** 货和单据不能记在以后；费用可以（先付了以后的摊位费），用 dayFor */
    mustDay(d) { if (d > today(Date.now() + 864e5)) throw bad('日期不能在以后'); return this.dayFor(d); },
    lock(month) { if (month && !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw bad('月份不正确'); if (month && month >= today().slice(0, 7)) throw bad('这个月还没过完，不能锁'); const old = get().locked; if (month && old && month < old) throw bad(`已经锁到 ${old} 了`); set({ locked: month || '' }); return get(); },
    save(b) { const c = get(); return set({ wage: int(b.wage ?? c.wage, '日薪', 0, 1e7), float: int(b.float ?? c.float, '备用零钱', 0, 1e7), slack: int(b.slack ?? c.slack, '差多少算正常', 0, 1e7) }); },
    tpls: () => get().tpl,
    saveTpl(b) {
      const KINDS = ['project', 'mass', 'draft', 'pack', 'spend', 'helper'], l = get().tpl.slice(), i = l.findIndex((x) => x.id === b.id); if (!KINDS.includes(b.kind)) throw bad('模板类型不正确'); if (i < 0 && l.length >= 100) throw bad('模板太多了，先删掉不用的');
      if (!b.data || typeof b.data !== 'object' || JSON.stringify(b.data).length > 60000) throw bad('模板内容不正确'); const t = { id: i < 0 ? 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36) : b.id, kind: b.kind, name: text(b.name, '模板名', 30, { required: true }), data: b.data }; if (i < 0) l.push(t); else l[i] = t; set({ tpl: l }); return t;
    },
    dropTpl(id) { const l = get().tpl, t = l.find((x) => x.id === id); if (!t) throw bad('这个模板已经被删掉了'); set({ tpl: l.filter((x) => x !== t) }); return t; },
  };
}
