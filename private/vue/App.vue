<script setup>
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { ago, api, app, ask, asking, brief, can, fail, filling, md, full, get, go, keep, listen, need, places, shut, toasts, unstay, useLive } from './lib.js';
import { GROUPS, PAGES } from './pages.js';
import Ic from './ui/Ic.vue';

/* ---------- 这个账号能看到的 ---------- */
const may = (k) => { const p = PAGES[k]; return p && can(p.role) && !(p.off && app.started); };
const menu = computed(() => (app.me ? GROUPS.map((g) => ({ ...g, pages: g.pages?.filter(may) })).filter((g) => (g.one ? may(g.one) : g.pages.length)) : []));
const groupOf = (k) => menu.value.find((g) => g.one === k || g.pages?.includes(k))?.name;
/* ---------- 地址 → 页面 ---------- */
const view = shallowRef(null), name = ref(''), pid = ref(''), wait = ref(false); let turn = 0;
/** 正在填的东西没存，先问一声再走。浏览器的返回键、手机返回手势也走这里 */
let here = location.hash;
async function route() {
  if (filling.size && location.hash !== here) { const to = location.hash; history.replaceState(null, '', here || '#/home'); if (!(await ask('还没保存', '离开这一页，刚才填的就没了。', { ok: '不保存，离开', danger: true }))) return; filling.clear(); history.replaceState(null, '', to); } here = location.hash;
  let [a = '', b = ''] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/'); if (['shows', 'spends', 'costs'].includes(b) && a === 'books') { a = b; b = ''; } if (a === 'after') return location.replace('/admin#/after' + (b ? '/' + b : '')); if (!may(a)) { a = may('home') ? 'home' : 'stats'; b = ''; history.replaceState(null, '', '#/' + a); }
  const my = ++turn, p = PAGES[a]; document.title = p.name + ' · 经营后台'; if (name.value !== a) { wait.value = true; let m; try { m = await p.load(); } catch { return location.reload(); } /* 网站刚更新过，旧文件没了 */ if (my !== turn) return; if (name.value) places.set(name.value, scrollY); pid.value = b; app.route = { page: a, id: b }; view.value = m.default; name.value = a; wait.value = false; back(places.get(a) || 0); } else { pid.value = b; app.route = { page: a, id: b }; } /* 新页面到了才换编号：不然旧页面会拿着别人的编号去取东西 */ drawer.value = false; const g = groupOf(a); if (g && !open.value.has(g)) keepOpen([...open.value, g]); // 切页只管把当前组打开，不收别的
}
/* 每页停在哪记着，回来还在那儿。内容是后到的，等它撑开再滚 */
function back(y) { scrollTo(0, 0); if (!y) return; let n = 0; const go1 = () => { if (document.documentElement.scrollHeight - innerHeight >= y - 4 || ++n > 40) return scrollTo(0, y); setTimeout(go1, 50); }; go1(); }
/* ---------- 菜单 ---------- */
const slim = ref(keep.get('slim', false)), drawer = ref(false), open = ref(new Set(keep.get('open', GROUPS.map((g) => g.name)))), keepOpen = (l) => { open.value = new Set(l); keep.set('open', [...open.value]); }, flip = (n) => { if (slim.value && innerWidth > 860) { slim.value = false; keep.set('slim', false); return keepOpen([...open.value, n]); } keepOpen(open.value.has(n) ? [...open.value].filter((x) => x !== n) : [...open.value, n]); }, side = () => { if (innerWidth <= 860) drawer.value = !drawer.value; else { slim.value = !slim.value; keep.set('slim', slim.value); } };
/* ---------- 深浅色：跟着系统，也能自己选 ---------- */
const theme = ref(keep.get('theme', 'auto')), sys = matchMedia('(prefers-color-scheme: dark)'), paint = () => { const d = theme.value === 'dark' || (theme.value === 'auto' && sys.matches); document.documentElement.classList.toggle('dark', d); }; paint(); sys.addEventListener('change', paint); const swapTheme = () => { theme.value = document.documentElement.classList.contains('dark') ? 'light' : 'dark'; if ((theme.value === 'dark') === sys.matches) theme.value = 'auto'; keep.set('theme', theme.value); paint(); };
/* ---------- 左下角的状态、提醒 ---------- */
const { data: st, load: loadSt } = useLive(async () => { if (!app.me || !can('admin')) return null; const s = await get('/status'); if (app.active !== s.active || app.started !== s.started) await boot(); tips.value = await get('/remind').catch(() => null); return s; }, { on: ['erp', 'back'] });
const state = computed(() => { const s = st.value; if (!s) return []; const b = s.backup; return [['系统', s.ok && s.disk ? 'ok' : 'bad', !s.disk ? '磁盘快满' : s.ok ? '正常' : '有问题'], ['数据库', s.db.ok ? 'ok' : 'bad', s.db.ok ? (s.db.kind === 'mariadb' ? 'MariaDB' : 'SQLite') : '写不进'], ...(s.started ? [['记账', s.active ? 'ok' : 'warn', s.active ? '自动记着' : '暂停着'], ['对账', !s.check ? '' : s.check.ok ? 'ok' : 'bad', !s.check ? '还没查' : s.check.ok ? '对得上' : `${s.check.n} 处不对`]] : [['记账', '', '还没填过数']]), ...(b ? [['备份', b.error ? 'bad' : b.on && b.last ? 'ok' : 'warn', b.busy ? '正在传' : b.error ? '没成功' : b.last ? ago(b.last) : '没开异地']] : [])]; });
const tips = ref(null), alerts = computed(() => { const s = st.value; if (!s) return []; return [...state.value.filter((x) => x[1] === 'bad').map((x) => [`${x[0]}：${x[2]}`, x[0] === '备份' ? 'backup' : 'setup']), ...(s.lost || []).map((x) => [`换过服务器，${x}要重新填`, x.includes('R2') || x.includes('恢复码') ? 'backup' : ''])]; }), DUE = (x) => ({ due: 'dues', buy: 'buys/' + x.ref[1], project: 'projects/' + x.ref[1], todo: 'calendar', term: 'settle' })[x.ref[0]] || 'calendar', due = computed(() => tips.value?.due || []), low = computed(() => tips.value?.low || []), count = computed(() => alerts.value.length + due.value.length + (low.value.length ? 1 : 0)), bell = ref(false);
/* ---------- 全站搜索 ---------- */
const q = ref(''), hits = ref(null), at = ref(0); let qt = 0; watch(q, (v) => { clearTimeout(qt); if (!v.trim()) { hits.value = null; return; } qt = setTimeout(async () => { try { const r = await get('/search?q=' + encodeURIComponent(v)); if (q.value === v) { hits.value = r.hits; at.value = 0; } } catch (e) { fail(e); } }, 250); });
const where = (h) => ({ item: `stock/${h.id}`, project: `projects/${h.id}`, person: `people/${h.id}`, doc: `docs/${h.id}`, ch: `shop?q=${h.title}`, buy: `buys/${h.id}` })[h.kind], hit = (h) => { q.value = ''; hits.value = null; if (h.kind === 'event') location.href = '/admin#/events/' + h.id; else if (h.kind === 'order') location.href = '/admin#/after/order-' + h.id; else go(where(h)); }, keys = (e) => { const l = hits.value; if (!l?.length) return; if (e.key === 'ArrowDown') at.value = (at.value + 1) % l.length; else if (e.key === 'ArrowUp') at.value = (at.value + l.length - 1) % l.length; else if (e.key === 'Enter') hit(l[at.value]); else return; e.preventDefault(); };
const mine = ref(false), leave = async () => { await api('POST', '/api/admin/logout', {}).catch(() => {}); unstay(); location.reload(); };
const askEl = ref(null); watch(asking, (v) => { if (v) requestAnimationFrame(() => askEl.value?.showModal()); });
const tipEl = ref(null); watch(() => toasts.length, (n) => { const t = tipEl.value; if (!t?.showPopover) return; if (t.matches(':popover-open')) t.hidePopover(); if (n) t.showPopover(); }, { flush: 'post' }); // 有弹窗开着时也要浮在最上面
async function boot() { const r = await get('/me'); if (r.user.role === 'staff') { location.replace('/admin'); await new Promise(() => {}); } Object.assign(app, { me: r.user, on: r.on, opened: r.opened, active: r.active, started: r.started, paused: r.paused, locked: r.locked }); }
const site = ref(''); onMounted(async () => { try { await boot(); } catch (e) { return fail(e); } loadSt(); addEventListener('hashchange', route); addEventListener('beforeunload', (e) => { if (filling.size) e.preventDefault(); }); await route(); listen(); site.value = keep.get('site', ''); api('GET', '/api/site').then((r) => { site.value = r.site?.name || r.name || ''; keep.set('site', site.value); }).catch(() => {}); document.addEventListener('click', (e) => { if (!e.target.closest('.find')) hits.value = null; if (!e.target.closest('.top')) { bell.value = mine.value = false; } }); void need; void full; });
const TABS = computed(() => [may('home') && ['#/home', 'home', '总览', 'home'], may('stock') && ['#/stock', 'box', '仓库', '仓库'], may('projects') && ['#/projects', 'bulb', '企划', '企划'], may('accounts') ? ['#/accounts', 'wallet', '资金', '资金'] : ['#/stats', 'chart', '数据', '报表']].filter(Boolean));
</script>
<template>
  <div v-if="app.me" class="shell" :class="{ slim }">
    <aside class="side" :class="{ show: drawer }">
      <a class="brand" href="#/home"><i>{{ (site || '营')[0] }}</i><b class="cut">{{ site || '经营后台' }}</b></a>
      <nav class="nav" aria-label="经营后台菜单" id="menu">
        <div v-for="g in menu" :key="g.name" :class="{ open: open.has(g.name), has: groupOf(name) === g.name && !open.has(g.name) }">
          <a v-if="g.one" :href="'#/' + g.one" :class="{ on: name === g.one }" :title="g.name"><Ic :n="g.icon" /><span>{{ g.name }}</span></a>
          <template v-else><button :aria-expanded="String(open.has(g.name))" :title="g.name" @click="flip(g.name)"><Ic :n="g.icon" /><span>{{ g.name }}</span><Ic n="down" class="ar" /></button>
            <div v-show="open.has(g.name)" class="sub"><a v-for="k in g.pages" :key="k" :href="'#/' + k" :class="{ on: name === k }" :aria-current="name === k ? 'page' : undefined">{{ PAGES[k].name }}</a></div></template>
        </div>
      </nav>
      <button v-if="state.length" class="stat-box" title="点开看原因" @click="go(can('super') ? 'setup' : 'home')"><ul><li v-for="x in state" :key="x[0]" :title="x[0] + '：' + x[2]"><i class="dot" :class="x[1]" /><em>{{ x[0] }}</em><span>{{ x[2] }}</span></li></ul></button>
      <a class="swap" href="/admin" title="网站后台：商品、订单、开单、收摊、售后"><Ic n="store" /><span><b>网站后台</b><small>商品、订单</small></span><Ic n="right" class="ar" /></a>
    </aside>
    <div v-if="drawer" class="veil" @click="drawer = false" />
    <div>
      <header class="top">
        <button class="icb" aria-label="菜单" @click="side"><Ic n="menu" /></button><h1>{{ PAGES[name]?.name }}</h1><span class="sp hide-m" />
        <div v-if="can('admin')" class="find"><Ic n="search" /><input v-model="q" type="search" placeholder="搜商品、订单、企划、人" aria-label="全站搜索" autocomplete="off" @keydown="keys"><div v-if="hits" class="find-l"><a v-for="(h, i) in hits" :key="h.kind + h.id" href="#" :class="{ on: i === at }" @click.prevent="hit(h)"><span class="cut">{{ h.title }}</span><small>{{ h.sub }}</small></a><p v-if="!hits.length" class="none">没有找到</p></div></div><span v-else class="sp" />
        <div style="position:relative"><button class="icb" aria-label="提醒" @click="bell = !bell"><Ic n="bell" /><span v-if="count" class="pop">{{ count }}</span></button><div v-if="bell" class="find-l bell"><a v-for="a in alerts" :key="a[0]" :href="a[1] ? '#/' + a[1] : '/admin#/settings'" class="bad">{{ a[0] }}</a><a v-for="x in due" :key="x.key" :href="'#/' + DUE(x)" @click="bell = false"><span class="cut">{{ x.text }}</span><small :class="{ bad: x.late }">{{ x.late ? '过期了 ' : '' }}{{ md(x.on) }}{{ x.amount ? ' ' + brief(x.amount) : '' }}</small></a><a v-if="low.length" href="#/stock?low=1" @click="bell = false"><span class="cut">仓库快没货 {{ tips.lowAll }} 款</span><small>{{ low.slice(0, 2).map((x) => x.text).join('、') }}</small></a><p v-if="!count" class="none">没有过期的，三天内也没有要到期的</p></div></div>
        <button class="icb hide-m" aria-label="深浅色" @click="swapTheme"><Ic n="moon" /></button>
        <div style="position:relative"><button class="icb me" style="width:auto" aria-label="我的" @click="mine = !mine"><i>{{ (app.me.name || app.me.username)[0] }}</i><span class="hide-m">{{ app.me.name || app.me.username }}</span></button><div v-if="mine" class="find-l" style="width:180px"><a href="/admin#/me"><Ic n="user" />我的账号</a><a href="#" @click.prevent="swapTheme"><Ic n="moon" />切换深浅色</a><a href="#" @click.prevent="leave"><Ic n="logout" />退出登录</a></div></div>
      </header>
      <p v-if="!app.online" class="note warn" style="margin:12px 20px 0"><Ic n="alert" />网络断了，看到的是刚才的数。连上会自己刷新</p>
      <main class="page" id="view"><div v-if="wait && !view" class="skel" /><Transition name="page" mode="out-in"><div v-if="view" :key="name"><component :is="view" :id="pid" /></div></Transition></main>
    </div>
    <nav class="tabs-m" aria-label="常用"><a v-for="t in TABS" :key="t[2]" :href="t[0]" :class="{ on: name === t[3] || groupOf(name) === t[3] }"><Ic :n="t[1]" />{{ t[2] }}</a><button @click="drawer = true"><Ic n="menu" />更多</button></nav>
  </div>
  <div v-else class="page"><div class="skel" /></div>
  <dialog v-if="asking" ref="askEl" class="askbox" @cancel.prevent="asking.done(false)"><h2>{{ asking.title }}</h2><p v-if="asking.body">{{ asking.body }}</p><div><button v-if="asking.cancel" class="btn line" @click="asking.done(false)">{{ asking.cancel }}</button><button class="btn" :class="{ del: asking.danger }" value="ok" @click="asking.done(true)">{{ asking.ok }}</button></div></dialog>
  <div ref="tipEl" popover="manual" class="toasts"><div v-for="t in toasts" :key="t.id" :class="{ err: t.err }" :role="t.err ? 'alert' : 'status'"><span>{{ t.text }}</span><button v-if="t.act" @click="shut(t); t.act.run()">{{ t.act.label }}</button></div></div>
</template>
