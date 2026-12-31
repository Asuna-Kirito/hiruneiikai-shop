/* 每一页的镜头停在画的哪里。首页的画布和后台「调位置」的预览用的是同一份算法，看到什么就是什么 */
const NIGHT = [.13, .17, .36], PLUM = [.20, .08, .20], SKY = [.176, .235, .42];
/* 每一页镜头停在哪：x y 是画面中心在画里的位置，z 放大几倍，w c 是蒙多少、什么颜色（内容多的页压暗一点，字才看得清）。
   at 是把 x 那一点放在屏幕横向的什么位置（不写就在正中），窗口宽窄变了脸也不会被裁掉。
   竖屏的 t b 是画占屏幕从上到下的哪一段，其余部分是 base 的颜色 */
const WIDE = {
  hero: { x: .553, y: .5, z: 1, w: 0, at: .64 }, news: { x: .17, y: .2, z: 1.75, w: .05 }, goods: { x: .92, y: .42, z: 1.7, w: .42, c: PLUM },
  follow: { x: .30, y: .74, z: 1.7, w: .38 }, page: { x: .7, y: .6, z: 1.6, w: .55 },
};
const TALL = {
  hero: { x: .535, y: 0, z: 1, w: 0, t: .24, b: 1, base: SKY }, news: { x: .27, y: .04, z: 1.12, w: 0, t: 0, b: .40, base: NIGHT }, goods: { x: .555, y: .36, z: 1.45, w: 0, t: 0, b: .42, base: PLUM },
  follow: { x: .36, y: .7, z: 1.3, w: .42 }, page: { x: .6, y: .6, z: 1.6, w: .55 },
};
/** 某一页怎么取景。bg 是后台给这页配的图：{ url, x, y, z }，x y 是最想露出来的那一点（0–1），z 放大几倍 */
export function frameOf(name, bg, up) {
  const v = { t: 0, b: 1, base: NIGHT, c: NIGHT, ...((up ? TALL : WIDE)[name] || (up ? TALL : WIDE).page) };
  if (bg?.url) Object.assign(v, { x: bg.x, y: bg.y ?? .5, z: bg.z || 1, at: name === 'hero' && !up ? .6 : .5, w: Math.min(v.w, .4), under: name !== 'hero' }, name === 'hero' && { t: 0 });
  return v;
}
/** 画里露出来的那一块：[中心 x, 中心 y, 宽, 高]，都是占整张画的几分之几。画比框宽时只看得到左右一段，比框高时只看得到上下一段。
    bar 是顶栏多高：自己配的图从顶栏下面开始放，上边不会被它盖住 */
export function camera(c, ratio, W, H, bar = 0, more = 1) {
  const tallBox = H * (c.b - c.t), hid = c.under && c.t === 0 ? Math.min(bar, tallBox / 2) : 0, z = c.z * more;
  let vw = W / (tallBox - hid) / ratio, vh = 1; if (vw > 1) { vh = 1 / vw; vw = 1; }
  vw /= z; vh /= z; const cx = c.x - ((c.at ?? .5) - .5) * vw, keep = (v, size) => Math.max(size / 2, Math.min(1 - size / 2, v)), cy = keep(c.y, vh), full = vh * tallBox / (tallBox - hid);
  return [keep(cx, vw), cy - (full - vh) / 2, vw, full];
}
