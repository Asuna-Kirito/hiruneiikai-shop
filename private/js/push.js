/* 新订单怎么提醒：息屏也弹（系统推送）、开着网页时响铃、屏幕常亮。都只管这一台设备 */
import { $, html, icon, put, raw } from '/js/lib/dom.js';
import { boot } from '/js/lib/i18n.js';
import { store } from '/js/lib/store.js';
import { toast } from '/js/lib/ui.js';
import { api, ctx, fail, popup, rawApi, sw } from '/admin/js/core.js';
import { audio } from '/admin/js/sound.js';

const UA = navigator.userAgent, apple = /iPhone|iPad/.test(UA) || (/Mac/.test(UA) && navigator.maxTouchPoints > 1), phone = apple || /Android/.test(UA);
const mine = () => store.get('push') === ctx.me?.id, able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), text = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** 用不了的时候，说清楚这台要怎么办 */
function why() {
  if (/MicroMessenger|QQ\//.test(UA)) return '微信、QQ 里打开的网页收不到。点右上角，用系统浏览器打开后台。';
  if (apple && !able()) return '苹果手机要先放到主屏幕：用 Safari 打开后台，点「分享」，选「添加到主屏幕」，再从桌面图标打开、登录，回到这里打开。系统要 iOS 16.4 以上。';
  if (!able()) return '这个浏览器不支持，换 Chrome 或 Edge。';
  if (!boot.sw) return '网站还没打包，这里用不了。';
  if (Notification.permission === 'denied') return '通知被关掉了。到手机的「设置 → 通知」里，给这个浏览器（或桌面上的后台）打开，再回来。';
  return '';
}
async function subscribe(key) {
  await navigator.serviceWorker.register('/sw.js'); const reg = await navigator.serviceWorker.ready; let s = await reg.pushManager.getSubscription();
  if (s?.options?.applicationServerKey && text(s.options.applicationServerKey) !== key) { await s.unsubscribe(); s = null; } // 网站换过钥匙（导入了别处的数据）
  s ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); await rawApi('POST', '/api/admin/push', s.toJSON());
}
const LOST = '这台手机连不上系统的推送服务。国产安卓没有谷歌服务的，大多是这样，用下面的「屏幕常亮」加响铃代替。';
async function turn(on, key) {
  if (!on) { store.del('push'); await api('DELETE', '/api/admin/push'); await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe(); return; }
  if ((await Notification.requestPermission()) !== 'granted') throw new Error(why() || '没有允许通知，再点一次，选「允许」');
  const slow = new Promise((_, no) => setTimeout(() => no(new Error(LOST)), 20000));
  try { await Promise.race([subscribe(key), slow]); } catch (e) { throw e.status || e.message === LOST ? e : new Error(LOST); }
  store.set('push', ctx.me.id);
}
/** 打开后台时悄悄续上：重新登录过、手机换过推送地址，都不用再开一次 */
export async function keepPush() { try { if (!able() || !boot.sw || !mine() || Notification.permission !== 'granted') return; await subscribe((await rawApi('GET', '/api/admin/push')).key); } catch { /* 下次打开再续 */ } }
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.go) location.hash = e.data.go; });

let lock = null, bright = false;
const hold = async () => { if (bright && !document.hidden && !lock) try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; } };
document.addEventListener('visibilitychange', hold); // 切出去再回来，系统会放开，要重新要一次
const bell = () => { const b = $('[data-act=alerts].ico'); if (b) put(b, icon(audio.on || mine() ? 'bell' : 'mute')); };
export const alertOn = () => audio.on || mine();
export const alertActs = {
  async alerts() {
    const no = why(); let info = { key: '', on: false }; if (!no) try { info = await api('GET', '/api/admin/push'); } catch (e) { return fail(e); }
    const on = !no && info.on && mine() && Notification.permission === 'granted', d = popup('doc alerts', html`<h2>新订单提醒</h2>
      <div>${sw('push', on, phone ? '息屏也提醒' : '关掉网页也提醒', no ? 'disabled' : '')}<p class="mute" data-why>${no || '手机锁着、网页关着，也会像收到消息一样弹出来'}</p><button class="btn soft sm" data-try ${raw(on ? '' : 'hidden')}>试一下</button></div>
      <div>${sw('ring', audio.on, '响铃')}<p class="mute">只在后台开着、屏幕亮着的时候响</p></div>
      ${'wakeLock' in navigator && html`<div>${sw('bright', bright, '屏幕常亮')}<p class="mute">开着后台时不自动锁屏，费电，最好插着充电宝</p></div>`}<p class="mute">只管这一台设备</p>`), f = (n) => $(`[name=${n}]`, d);
    f('push').onchange = async (e) => { const b = e.target, want = b.checked; b.disabled = true; try { await turn(want, info.key); toast(want ? '打开了，点「试一下」看看' : '这台不再提醒'); } catch (x) { b.checked = !want; put($('[data-why]', d), x.message); fail(x); } b.disabled = false; $('[data-try]', d).hidden = !b.checked; bell(); };
    $('[data-try]', d).onclick = async (e) => { const b = e.currentTarget; b.disabled = true; try { await api('POST', '/api/admin/push/test', {}); toast('现在锁屏，5 秒后会弹一条'); } catch (x) { fail(x); } setTimeout(() => { b.disabled = false; }, 6000); };
    f('ring').onchange = (e) => { if (e.target.checked !== audio.on) audio.toggle(); bell(); };
    if (f('bright')) f('bright').onchange = async (e) => { bright = e.target.checked; if (bright) { await hold(); if (!lock) { bright = e.target.checked = false; toast('这台设备不让常亮，省电模式要先关掉', true); } } else lock?.release(); };
  },
};
