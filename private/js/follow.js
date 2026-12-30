/* 主页 → 关注：店铺、QQ 群。显示在主页最后一页，也就是顾客看到的「关注我们」 */
import { $, $$, html, put, raw } from '/js/lib/dom.js';
import { busy, toast } from '/js/lib/ui.js';
import { api, fail, field, input, opts, save } from '/admin/js/core.js';
import { pics } from '/admin/js/pics.js';

let set = null;
export async function pageFollow(el) { try { set = await api('GET', '/api/admin/settings'); } catch (e) { return fail(e); } if (el.isConnected) follow(el); }
const keep = async (body, el) => { try { const r = await save('/api/admin/follow', { ...body, seen: set.seen.follow }); set.follow = r.follow; set.seen.follow = r.seen; } catch (e) { if (e.stale) pageFollow(el); throw e; } };
/** 表单通用：收集 name → 值，提交时存 */
const form = (el, h, save) => { put(el, html`<form>${h}<button class="btn save">保存</button></form>`); const f = $('form', el); f.onsubmit = (e) => { e.preventDefault(); busy($('.save', f), () => save(f).then((ok) => { if (ok !== false) toast('已保存'); }).catch(fail)); }; return f; };
function follow(el) {
  const f = set.follow, qr = {}, day = f.qq.kind === 'date' ? (f.qq.answers[0] || '').split('-') : ['', ''];
  const shop = (k, n) => html`<section class="box"><h2>${n}店</h2><div class="with-qr"><div class="fit" data-f="${k}"></div>${field('店铺链接', input(k + 'Url', f[k].url, 'inputmode="url" autocomplete="off" placeholder="整段粘贴分享文字也行"'), '左边的二维码不传也可以，会按链接自动生成')}</div></section>`;
  const form0 = form(el, html`${shop('taobao', '淘宝')}${shop('pdd', '拼多多')}<section class="box"><h2>QQ 群</h2><div class="with-qr"><div class="fit" data-f="qq"></div><div>${field('群号', input('no', f.qq.no, 'inputmode="numeric" maxlength="12"'))}${field('加群链接', input('qqUrl', f.qq.url, 'inputmode="url" autocomplete="off" placeholder="选填，群资料里点分享可以拿到"'))}</div></div>
    ${field('进群问题', input('question', f.qq.question, 'maxlength="60"'), '答对才看得到二维码和群号，答错直接拒绝。留空就不问')}${field('答案怎么填', html`<select name="kind">${opts([['date', '填几月几号（两个数字框）'], ['', '填文字']], f.qq.kind || '')}</select>`)}<div data-a="date" class="two">${field('月', input('am', day[0], 'inputmode="numeric" maxlength="2"'))}${field('日', input('ad', day[1], 'inputmode="numeric" maxlength="2"'))}</div><div data-a="text">${field('答案', input('answers', f.qq.kind === 'date' ? '' : f.qq.answers.join('，'), 'maxlength="300" placeholder="睡觉，午睡"'), '可以写好几个，用逗号隔开，对一个就行。不分大小写')}</div></section>`,
  async (x) => {
    const v = (n) => x[n].value.trim();
    await keep({ taobao: { url: v('taobaoUrl'), qr: qr.taobao[0] || '' }, pdd: { url: v('pddUrl'), qr: qr.pdd[0] || '' }, qq: { no: v('no'), url: v('qqUrl'), qr: qr.qq[0] || '', kind: v('kind'), question: v('question'), answers: v('kind') === 'date' ? (v('am') && v('ad') ? [`${Number(v('am'))}-${Number(v('ad'))}`] : []) : v('answers').split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean) } }, el);
  });
  const swap = () => { $('[data-a=date]', form0).hidden = form0.kind.value !== 'date'; $('[data-a=text]', form0).hidden = form0.kind.value === 'date'; };
  form0.kind.onchange = swap; swap();
  $$('[data-f]', form0).forEach((b) => pics(b, (qr[b.dataset.f] = f[b.dataset.f].qr ? [f[b.dataset.f].qr] : []), 1, () => {}, true));
}
