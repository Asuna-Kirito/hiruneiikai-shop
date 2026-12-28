/* 背景画：每一页一张，铺满屏幕，平时是清晰的原画，前后景随鼠标轻微错开。
   翻页时旧的一张碎成彩色粒子飞走，粒子再聚拢拼出下一张。画里飘着灯火，会躲开鼠标。
   每页的图在后台「主页」里换；没换的用内置那幅画的不同位置。
   竖屏（手机、平板竖着拿）另有一套构图：画只占屏幕的一段，内容放在别处，互不遮挡。
   全部在显卡里算；没有 WebGL、要求减弱动态时，用样式里的静态图 */
import { lean } from '/js/lib/net.js';
import { mid } from '/js/lib/ui.js';
import { far, near } from '/js/lib/far.js';

/* 着色器共用：屏幕上的一点 → 画里的颜色 */
const ART = `uniform sampler2D A,D;uniform vec4 cam,crop;uniform vec2 r,par,span;uniform float w;uniform vec3 tint,base;
vec3 art(vec2 px){
  float y=(px.y/r.y-span.x)/(span.y-span.x);vec2 v=cam.xy+(vec2(px.x/r.x,y)-.5)*cam.zw;
  float d=texture2D(D,clamp(v,0.,1.)).r;v+=par*(d-.35);v=clamp(v,.001,.999);
  vec3 c=mix(texture2D(A,vec2((v.x-crop.x)/crop.z,v.y)).rgb,tint,w);
  if(span.x>0.)c=mix(base,c,smoothstep(-.01,.20,y));if(span.y<1.)c=mix(c,base,smoothstep(.74,1.,y));
  return c;
}`;
/* 散开的先后：dir>0 往下翻，从上往下散 */
const WHEN = 'float when(vec2 u,float n){return (dir>0.?u.y:1.-u.y)*.52+u.x*.26+n*.22;}float rnd(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}';
const QUAD = 'attribute vec2 p;varying vec2 s;void main(){s=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
const PAINT = `precision highp float;varying vec2 s;uniform float fade,k,dir,g;${ART}${WHEN}
void main(){vec2 px=s*r;float a=1.;
  if(k>=0.){vec2 id=floor(px/g),c=(id+.5)*g;float t=(when(c/r,rnd(id))-k*1.35+.30)/.10;a=t>=1.?1.:t<=0.?0.:smoothstep(t*.8+.02,t*.8-.06,length(px-c)/g);if(a<=0.)discard;}
  gl_FragColor=vec4(art(px),1.)*a*fade;}`;
/* 飞走的粒子：每个取它所在位置的颜色 */
const BURST = `precision highp float;attribute vec4 q;uniform float k,dir,g,d;${ART}${WHEN}varying vec4 c;
void main(){vec2 id=floor(q.xy*r/g),px=(id+.5)*g;float l=(k*1.35-.30-when(px/r,rnd(id))+.10)/.36;
  if(l<=0.||l>=1.){gl_Position=vec4(2.,2.,0.,1.);gl_PointSize=1.;c=vec4(0.);return;}
  float e=l*l;vec2 o=px+vec2(sin(q.z*6.3+l*3.),cos(q.z*6.3+l*2.2))*(26.+80.*q.w)*l+vec2(40.*(q.w-.5),-dir*(150.+190.*q.z))*e;
  gl_Position=vec4(o.x/r.x*2.-1.,1.-o.y/r.y*2.,0.,1.);gl_PointSize=max(1.,g*(.92+.5*q.w)*(1.-e)*d);
  vec3 a=art(px);c=vec4(mix(a,vec3(1.,.93,.86),e*.35),1.)*(1.-e*e);}`;
const DOT = 'precision mediump float;varying vec4 c;void main(){float e=length(gl_PointCoord-.5)*2.;gl_FragColor=c*smoothstep(1.,.78,e);}';
/* 灯火：位置由时间和各自的随机数算出来，不占脚本 */
const SPARK = `attribute vec4 q;uniform vec2 r,m;uniform float t,d,f,rush,w;varying vec4 c;
void main(){float z=.35+q.z*q.z*1.3,y=fract(q.y-t*(.006+.012*q.w)*z);
  vec2 o=vec2(fract(q.x+sin(t*.12+q.w*40.)*.03+t*.002*z),y)*r*1.12-r*.06;o.y+=rush*(60.+z*150.);
  vec2 e=o-m;float n=exp(-dot(e,e)/15000.)*f;o+=e/(length(e)+.01)*n*60.;
  gl_Position=vec4(o.x/r.x*2.-1.,1.-o.y/r.y*2.,0.,1.);gl_PointSize=(4.+z*z*15.)*d*(1.+n*.7);
  float a=(.42+.4*sin(t*(.6+q.w)+q.x*30.))*smoothstep(0.,.12,y)*smoothstep(1.,.86,y)*mix(1.,.55,w);
  c=vec4(mix(mix(vec3(1.,.78,.42),vec3(1.,.90,.72),q.w),mix(vec3(1.,.55,.74),vec3(.45,.72,1.),step(.5,q.w)),w),a);}`;
const GLOW = 'precision mediump float;varying vec4 c;void main(){float e=length(gl_PointCoord-.5)*2.,x=smoothstep(1.,0.,e);x=x*x*.75+smoothstep(.42,.3,e)*.6;gl_FragColor=vec4(c.rgb*x*c.a,x*c.a*.55);}';

/** 内置的那幅。换图时文件名也要换，否则看过的人拿到的是旧缓存。crop 是手机版截的那一段 */
const OWN = { a: '/img/scene/hoshino-2.webp', small: '/img/scene/hoshino-2-m.webp', depth: '/img/scene/depth.webp', slim: '/img/scene/hoshino-2-s.webp', wide: '/img/scene/hoshino-2-w.webp', crop: [.14375, 0, .625, 1] };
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
export const tall = () => innerWidth / innerHeight < .86;

export function scene(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const thin = lean(), touch = matchMedia('(hover: none)').matches;
  /** 位置 0 固定给唯一的那个顶点属性 */
  function program(vs, fs, attr) {
    const pr = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); }
    gl.bindAttribLocation(pr, 0, attr); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    const u = {}; for (let i = 0; i < gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(pr, i); u[name] = gl.getUniformLocation(pr, name); }
    return { pr, u };
  }
  const P = program(QUAD, PAINT, 'p'), G = program(SPARK, GLOW, 'q'), F = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 1 ? program(BURST, DOT, 'q') : null, N = innerWidth < 700 ? 26 : 54;
  if (!P || !G) return null;
  for (const X of [P, F]) if (X) { gl.useProgram(X.pr); gl.uniform1i(X.u.A, 0); gl.uniform1i(X.u.D, 1); }
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const quad = buffer(new Float32Array([-1, -1, 3, -1, -1, 3])), sparks = buffer(Float32Array.from({ length: N * 4 }, Math.random));
  let bits = null, count = 0, grain = 10, dead = false, fx = true;

  /* ---------- 图：每张只取一次，放进显卡 ---------- */
  const LIMIT = gl.getParameter(gl.MAX_TEXTURE_SIZE), art = new Map();
  const upload = (give) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); give(); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const blank = (v) => upload(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([v, v, v, 255])));
  const flat = blank(90), dark = blank(40); let depth = flat;
  function load(src, second = false) {
    const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async'; i.src = second ? near(src) : far(src);
    return i.decode().then(() => {
      if (dead) return null;
      let from = i; if (Math.max(i.naturalWidth, i.naturalHeight) > LIMIT) { const k = LIMIT / Math.max(i.naturalWidth, i.naturalHeight); from = Object.assign(document.createElement('canvas'), { width: i.naturalWidth * k, height: i.naturalHeight * k }); from.getContext('2d').drawImage(i, 0, 0, from.width, from.height); }
      return { tex: upload(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from)), ratio: i.naturalWidth / i.naturalHeight };
    }, () => (second ? null : load(src, true))); // 图片域名连不上，就回本站取
  }
  const cropped = () => innerWidth < 700 && tall(); // 只有手机竖着拿才用裁过的那张，宽屏用整幅
  const get = (url) => { const src = (url && (thin || innerWidth < 700) ? mid(url) : url) || (cropped() ? (thin ? OWN.slim : OWN.small) : thin ? OWN.wide : OWN.a); if (!art.has(src)) { const x = { tex: dark, ratio: 2, ok: false }; x.done = load(src).then((r) => { if (r) { Object.assign(x, r, { ok: true, at: performance.now() }); wake(1200); } return x; }); art.set(src, x); } return art.get(src); };

  let raf = 0, last = 0, busy = 0, dpr = 1, half = 1, slow = 0, weak = false, dir = 1, start = -9e9, long = 1, prev = null, cur = null;
  const mouse = { x: -999, y: -999, tx: -999, ty: -999, f: 0, tf: 0, px: 0, py: 0 };

  /** 某一页的一幕：用哪张图、镜头停在哪。后台给这页配了图就铺满显示，竖屏时按 bgx 决定看哪一段 */
  function aim(name, bg) {
    const up = tall(), v = { t: 0, b: 1, base: NIGHT, c: NIGHT, name, bg, ...((up ? TALL : WIDE)[name] || (up ? TALL : WIDE).page) };
    if (bg?.url) Object.assign(v, { x: bg.x, y: .5, z: 1, at: name === 'hero' && !up ? .6 : .5, w: Math.min(v.w, .4) }, name === 'hero' && { t: 0 });
    v.art = get(bg?.url); v.own = !bg?.url; v.crop = v.own && cropped() ? OWN.crop : [0, 0, 1, 1];
    return v;
  }
  /** 画比框宽时横向只看得到一段，x 决定看哪一段 */
  function camera(c, more) {
    const ratio = c.own ? 1600 / 750 : c.art.ratio, fr = innerWidth / (innerHeight * (c.b - c.t)), z = c.z * more;
    let vw = fr / ratio, vh = 1; if (vw > 1) { vh = 1 / vw; vw = 1; }
    vw /= z; vh /= z;
    const cx = c.x - ((c.at ?? .5) - .5) * vw, [lo, , wide] = c.crop; // 手机版只截了一段，别取到外面去
    return [Math.max(lo + vw / 2, Math.min(lo + wide - vw / 2, cx)), Math.max(vh / 2, Math.min(1 - vh / 2, c.y)), vw, vh];
  }
  function put(X, c, more) {
    const { u } = X;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, c.own ? depth : flat); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, c.art.tex);
    gl.uniform4fv(u.cam, camera(c, more)); gl.uniform4fv(u.crop, c.crop); gl.uniform2f(u.r, innerWidth, innerHeight); gl.uniform2f(u.par, mouse.px * -.022, mouse.py * -.022); gl.uniform2f(u.span, c.t, c.b); gl.uniform1f(u.w, c.w); gl.uniform3fv(u.tint, c.c); gl.uniform3fv(u.base, c.base);
  }
  const attr = (b, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); };
  /** 画一幕。k 从 0 到 1 是从完整碎到飞光；-1 是完整的。拼起来就是倒着放 */
  function act(c, k, way, more, fade = 1) {
    gl.useProgram(P.pr); attr(quad, 2); gl.uniform1f(P.u.fade, fade); gl.uniform1f(P.u.g, grain); gl.uniform1f(P.u.dir, way); gl.uniform1f(P.u.k, k); put(P, c, more); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (k < 0 || !F) return;
    gl.useProgram(F.pr); attr(bits, 4); gl.uniform1f(F.u.k, k); gl.uniform1f(F.u.g, grain); gl.uniform1f(F.u.dir, way); gl.uniform1f(F.u.d, dpr * half); put(F, c, more); gl.drawArrays(gl.POINTS, 0, count);
  }
  function draw(now) {
    const v = Math.min(1, (now - start) / long), going = v < 1 && prev, t = now / 1000, x = fx ? 1 : 0;
    mouse.x += (mouse.tx - mouse.x) * .14; mouse.y += (mouse.ty - mouse.y) * .14; mouse.f += (mouse.tf - mouse.f) * .1;
    const mx = mouse.tf ? mouse.tx / innerWidth - .5 : 0, my = mouse.tf ? mouse.ty / innerHeight - .5 : 0; mouse.px += (mx * x - mouse.px) * .06; mouse.py += (my * x - mouse.py) * .06;
    const base = cur.base; gl.clearColor(going ? base[0] : 0, going ? base[1] : 0, going ? base[2] : 0, going ? 1 : 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const room = 1.02; // 留一点余量，视差移动时不露边
    if (!going) act(cur, -1, dir, room, cur.art.ok ? Math.min(1, (now - cur.art.at) / 500) : 0);
    else if (!fx || !F) { act(prev, -1, dir, room); act(cur, -1, dir, room, v); } // 特效关着：普通淡入淡出
    else { act(cur, Math.max(0, 1 - Math.max(0, v - .30) / .70), -dir, room * (1 + .05 * (1 - v))); if (v < .62) act(prev, v / .62, dir, room * (1 + .05 * v)); }
    if (!fx) return;
    const g = G.u; gl.useProgram(G.pr); attr(sparks, 4); gl.uniform2f(g.r, innerWidth, innerHeight); gl.uniform2f(g.m, mouse.x, mouse.y); gl.uniform1f(g.f, mouse.f); gl.uniform1f(g.t, t % 5e3); gl.uniform1f(g.d, dpr * half); gl.uniform1f(g.rush, going ? -Math.sin(v * 3.1416) * dir : 0); gl.uniform1f(g.w, 0);
    gl.drawArrays(gl.POINTS, 0, N);
  }
  const frame = (now) => {
    raf = 0; if (dead || document.hidden || !cur) return;
    const going = now - start < long, active = now < busy, idle = now - busy, gap = active ? 0 : idle > 15000 || weak ? 100 : 40; // 没人动：25 帧，十几秒后降到 10 帧，一分钟后停
    if (now - last >= gap - 3) {
      if (going && last && now - last < 1000) { slow += now - last > 48 ? 1 : -.5; if (slow > 5 && !weak) weak = true; }
      const want = going && weak ? .5 : 1; if (want !== half) { half = want; size(); } // 画不动的机器只在翻页那一下降清晰度，停下来立刻恢复
      last = now; draw(now);
    }
    if (!active && !going && (touch || !fx || idle > 60000)) return; // 手机上没人动、或者关了特效，就停笔省电；一碰就接着动
    raf = requestAnimationFrame(frame);
  };
  function wake(ms) { busy = Math.max(busy, performance.now() + ms); if (!raf && !dead && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }
  function size() {
    dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(innerWidth * dpr * half); canvas.height = Math.round(innerHeight * dpr * half); gl.viewport(0, 0, canvas.width, canvas.height);
    grain = innerWidth < 700 ? 7 : innerWidth > 1700 ? 12 : 10; const nx = Math.ceil(innerWidth / grain), ny = Math.ceil(innerHeight / grain); // 粒子和格子一一对应，碎开前后颜色接得上
    if (F && count !== nx * ny) { count = nx * ny; const a = new Float32Array(count * 4); for (let i = 0; i < count; i++) { a[i * 4] = (i % nx + .5) * grain / innerWidth; a[i * 4 + 1] = (Math.floor(i / nx) + .5) * grain / innerHeight; a[i * 4 + 2] = Math.random(); a[i * 4 + 3] = Math.random(); } if (bits) gl.deleteBuffer(bits); bits = buffer(a); }
  }
  async function show(name, d = 1, bg = null, ms = 1250) {
    dir = d || 1; const next = aim(name, bg); canvas.dataset.shot = name;
    if (!cur) ms = 0;
    if (cur && cur.name === name && cur.bg?.url === bg?.url) { cur = next; return wake(300); }
    prev = ms > 1 && cur?.art.ok ? cur : null; cur = next; long = Math.max(1, fx ? ms : Math.min(ms, 420)); start = performance.now(); wake(ms + 700);
  }
  addEventListener('pointermove', (e) => { if (!fx || (e.pointerType !== 'mouse' && !e.buttons)) return; if (!mouse.tf) { mouse.x = e.clientX; mouse.y = e.clientY; } mouse.tx = e.clientX; mouse.ty = e.clientY; mouse.tf = 1; wake(1400); }, { passive: true });
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => { if (e.pointerType !== 'mouse') { mouse.tf = 0; wake(1200); } }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mouse.tf = 0; wake(1200); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(500); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dead = true; canvas.classList.remove('on'); });
  addEventListener('resize', () => { size(); if (cur) cur = aim(cur.name, cur.bg); prev = null; wake(400); });
  size(); load(OWN.depth).then((r) => { if (r) depth = r.tex; });
  return {
    show,
    /** 提前把别的页的图取好，翻过去时不用等 */
    ahead: (l) => thin ? 0 : l.reduce((p, u) => p.then(() => get(u).done), Promise.resolve()),
    fx(on) { fx = on; if (!on) mouse.f = mouse.tf = 0; wake(800); },
    /** 不翻页的场合用不着它，彻底停掉 */
    off() { dead = true; cancelAnimationFrame(raf); canvas.remove(); },
    get shot() { return cur?.name; },
  };
}
