/* 展会 → 摊位码：每场一张二维码和海报，打印贴在摊位上，顾客扫了直接进这一场 */
import { $, $$, html, icon, put, raw } from '/js/lib/dom.js';
import { copy, toast } from '/js/lib/ui.js';
import { store } from '/js/lib/store.js';
import { artQr, isWide, poster, toPdf } from '/js/lib/qr.js';
import { atDay, dealText, eachDay, eventDays, oneDay } from '/js/lib/goods.js';
import { api, can, ctx, fail, field, input, opts, save, sw } from '/admin/js/core.js';
import { openPoster } from '/admin/js/poster.js';
import { goods, loadProducts } from '/admin/js/products.js';

let set = null;
export async function pageStand(el, id) { ev = String(id); evDay = ''; coupon = ''; plain = false; try { [set] = await Promise.all([api('GET', `/api/admin/events/${id}/code`), can('admin') && !goods.list.length && loadProducts().catch(() => {})]); } catch (e) { return fail(e); } if (el.isConnected) stand(el); }
let ev = '', evDay = '', coupon = '', plain = false, pic = null, drawing = 0;
const PAPER = { a5: ['A5', 148, 210], a4: ['A4', 210, 297], a3: ['A3', 297, 420], card: ['卡片 90×54', 54, 90] };
/** 选好的纸：{ kind, wide 横版, w, h 自定义毫米 } → [宽, 高] */
const paper = () => ({ kind: 'a5', wide: false, w: 100, h: 150, ...store.get('poster', {}) });
const sizeOf = (p) => { if (p.kind === 'own') return [p.w, p.h]; const [, a, b] = PAPER[p.kind] || PAPER.a5; return p.wide ? [b, a] : [a, b]; };
/** 海报上写的：扫码送的优惠在最前，再是这场的优惠；只有一件商品的写上名字 */
function extras() {
  const c = set.codes.find((x) => x.code === coupon), say = (d) => { const p = d.pids.length === 1 && goods.list.find((x) => x.id === d.pids[0])?.name, s = dealText(d); return p && [...p].length <= 8 ? s.replace('指定商品', p) : s; };
  const rank = { all: 0, amount: 1, count: 2, set: 3 }; return { deals: [c && `扫码 ${say(c.deal)}`, ...[...set.deals].sort((a, b) => rank[a.kind] - rank[b.kind]).map(say)].filter(Boolean), stars: set.stars };
}
function stand(el) {
  pic = null;
  const r = set, evs = ctx.events.filter((e) => !e.ended || String(e.id) === ev);
  const q = new URLSearchParams({ ...(ev ? { e: ev } : {}), ...(r.boothOn ? { k: r.key } : {}), ...(coupon && { code: coupon }), ...(plain && { s: 1 }) }), url = `${location.origin}/shop${q.size ? '?' + q : ''}`;
  put(el, html`<section class="box"><h2>打印出来贴在摊位上</h2><p class="hint">顾客扫了直接进这一场。${can('admin') ? '背景默认用主页第一张图，挡到脸了就点「换背景、调位置」。' : ''}拿去打印店印，存 PDF 最省事，尺寸已经写在里面。</p>${evs.length > 1 && field('哪一场', html`<select id="bev">${opts(evs.map((e) => [e.id, e.name]), ev)}</select>`)}${evs.find((e) => String(e.id) === ev)?.days.length > 0 && field('哪一天', html`<select id="bday">${opts([['', '不分天'], ...eachDay(evs.find((e) => String(e.id) === ev)).map((x) => [x.date, [oneDay(x.date, true), x.booth].filter(Boolean).join('　')])], evDay)}</select>`, '每天摊位不一样，一天打一张')}${field('扫了进哪个界面', html`<select id="bmode">${opts([['', '普通版'], ['1', '简易版：大图大字，只有选商品、下单、取货码']], plain ? '1' : '')}</select>`, plain ? '海报上会写「大字版」。单独打一张，和普通的贴在一起' : '给眼睛不好、不爱折腾的人，可以另打一张简易版的')}${r.codes.length > 0 && field('扫码顺便送优惠', html`<select id="bcp">${opts([['', '不送'], ...r.codes.map((c) => [c.code, `${c.code}　${dealText(c.deal)}`])], coupon)}</select>`, coupon ? '优惠码删掉、过期、用完后，这张码照样能进店，只是没有优惠' : '选一个优惠码，顾客扫摊位码就自动带上')}<div class="qrbox"><div><p class="mute sel link-url">${url}</p><div class="sizes">${field('纸张', html`<select id="pk">${opts([...Object.entries(PAPER).map(([k, [n]]) => [k, n]), ['own', '自定义']], paper().kind)}</select>`)}<div id="pd" ${raw(paper().kind === 'own' ? 'hidden' : '')}>${field('方向', html`<select id="pw">${opts([['', '竖版'], ['1', '横版']], paper().wide ? '1' : '')}</select>`)}</div><div id="po" class="two" ${raw(paper().kind === 'own' ? '' : 'hidden')}>${field('宽（毫米）', input('pmw', paper().w, 'inputmode="numeric" maxlength="4"'))}${field('高（毫米）', input('pmh', paper().h, 'inputmode="numeric" maxlength="4"'))}</div></div>${(r.deals.length > 0 || r.stars.length > 0 || r.codes.length > 0) && sw('more', paper().more !== false, '写上这场的优惠和主推')}<p class="hint" id="ps"></p>${can('admin') && html`<div class="add"><button class="btn sm" data-q="lay">${icon('move')}换背景、调位置</button></div>`}<div class="add"><button class="btn soft sm" data-q="print">${icon('print')}打印</button><button class="btn soft sm" data-q="pdf">${icon('save')}存 PDF</button><button class="btn soft sm" data-q="poster">${icon('save')}存图片</button><button class="btn soft sm" data-q="save">${icon('save')}只存二维码</button><button class="btn soft sm" data-q="copy">${icon('copy')}链接</button></div></div></div></section>${r.boothOn && html`<p class="hint">「只有扫码的人能下单」开着：这张码里带着钥匙，换过新码的话要重新打印。</p>`}`);
  const e0 = evs.find((e) => String(e.id) === ev), each = e0?.days.length ? eachDay(e0) : [], d0 = each.find((x) => x.date === evDay), size = d0 ? oneDay(d0.date) : e0 ? eventDays(e0) : '';
  const face = () => { const [w, h] = sizeOf(paper()), k = isWide(w, h) ? 'wide' : 'tall'; return { ...(plain && { tip: '大字版 扫码下单' }), name: ctx.site.name, sub: ctx.site.circleName, event: e0?.name, when: size, booth: d0 ? d0.booth : e0 && atDay(e0, 'booth'), art: ctx.site.slides?.[0]?.image, w, h, k, lay: set.poster[k], ...(paper().more !== false && extras()) }; };
  const draw = async () => {
    const me = ++drawing, [w, h] = sizeOf(paper()); pic = null; $('#ps', el).textContent = `${w} × ${h} 毫米，正在画…`;
    try {
      const [c, p] = await Promise.all([artQr(url, 1200), poster(url, face())]);
      if (me !== drawing || !el.isConnected || !$('.qrbox', el)) return;
      pic = { qr: c, poster: p, w, h }; for (const [x, n] of [[p, '摊位海报'], [c, '二维码']]) { x.setAttribute('role', 'img'); x.setAttribute('aria-label', n); } $$('.qrbox > canvas', el).forEach((x) => x.remove()); $('.qrbox', el).prepend(p, c); $('#ps', el).textContent = `${w} × ${h} 毫米，${p.width} × ${p.height} 像素`;
    } catch { if (me === drawing) toast('二维码没画出来，刷新再试', true); }
  };
  draw();
  let wait = 0;
  $('.sizes', el).oninput = () => {
    const mm = (n) => Number($(`[name=${n}]`, el).value), p = { kind: $('#pk', el).value, wide: $('#pw', el).value === '1', w: mm('pmw'), h: mm('pmh'), more: paper().more }; $('#pd', el).hidden = p.kind === 'own'; $('#po', el).hidden = p.kind !== 'own';
    clearTimeout(wait); if (![p.w, p.h].every((x) => Number.isInteger(x) && x >= 40 && x <= 1200) || Math.max(p.w / p.h, p.h / p.w) > 3) { drawing++; pic = null; $('#ps', el).textContent = '宽和高填 40 到 1200 的整数，长边别超过短边的 3 倍'; return; }
    store.set('poster', p); wait = setTimeout(draw, p.kind === 'own' ? 500 : 0);
  };
  if ($('#bev')) $('#bev').onchange = (e) => { location.hash = '#/events/code' + e.target.value; };
  if ($('#bday')) $('#bday').onchange = (e) => { evDay = e.target.value; stand(el); };
  if ($('[name=more]', el)) $('[name=more]', el).onchange = (e) => { store.set('poster', { ...paper(), more: e.target.checked }); draw(); };
  $('#bmode', el).onchange = (e) => { plain = !!e.target.value; stand(el); };
  if ($('#bcp')) $('#bcp').onchange = (e) => { coupon = e.target.value; stand(el); };
  el.onclick = async (e) => {
    const b = e.target.closest('[data-q]')?.dataset.q;
    if (b === 'copy') copy(url);
    if (b === 'lay') { const f = face(); return openPoster({ url, face: f, save: async (lay) => { const r = await save('/api/admin/poster', { ...set.poster, [f.k]: lay, seen: set.seen }); set.poster = r.poster; set.seen = r.seen; draw(); } }); }
    if (['save', 'poster', 'print', 'pdf'].includes(b) && !pic) return toast('还在画，等一下');
    const give = (x, name) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(x), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }, tail = `${plain ? '简易版 ' : ''}${e0?.name || ''}${b === 'save' ? '' : ` ${pic?.w}×${pic?.h}mm`}`;
    if (b === 'save') pic.qr.toBlob((x) => give(x, `摊位二维码 ${tail}.png`));
    if (b === 'poster') pic.poster.toBlob((x) => give(x, `摊位海报 ${tail}.png`));
    if (b === 'pdf') give(await toPdf(pic.poster, pic.w, pic.h), `摊位海报 ${tail}.pdf`);
    if (b === 'print') {
      const i = Object.assign(new Image(), { className: 'print-me', src: pic.poster.toDataURL('image/jpeg', .95) }), st = document.createElement('style'); st.textContent = `@page { size: ${pic.w}mm ${pic.h}mm; margin: 0 }`; await i.decode();
      document.head.append(st); document.body.append(i); document.body.classList.add('printing-one'); addEventListener('afterprint', () => { document.body.classList.remove('printing-one'); i.remove(); st.remove(); }, { once: true }); print();
    }
  };
}
