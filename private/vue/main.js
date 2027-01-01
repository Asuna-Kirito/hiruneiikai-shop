import { createApp } from 'vue';
import App from './App.vue';

/** 表格在手机上变成一张张卡片：每格前面要写上这一列叫什么，从表头抄过来 */
const label = (t) => { const h = [...(t.tHead?.rows[0]?.cells || [])].map((c) => c.textContent.replace(/[↑↓]/g, '').trim()); for (const r of t.rows) { if (r.parentElement === t.tHead) continue; let i = 0; for (const c of r.cells) { if (c.dataset.l !== (h[i] || '')) c.dataset.l = h[i] || ''; i += c.colSpan; } } };
/** 大数字按格子宽度缩字号，十几万、上百万也不会冲出卡片：这里只数有几个字宽，缩多少交给 CSS */
const fit = (b) => b.style.setProperty('--n', [...b.textContent].reduce((n, c) => n + (c > '\u00ff' && c !== '−' ? 1.75 : /[.,]/.test(c) ? .5 : 1), 0) || 1);
createApp(App).directive('cards', { mounted: label, updated: label }).directive('fit', { mounted: fit, updated: fit }).mount('#app');
