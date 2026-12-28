/* 背景画：整张插画铺满屏幕，每一页是镜头停在画里的不同位置。
   平时是清晰的原画，前后景随鼠标轻微错开；翻页时旧画面从一头开始散成彩色粒子飞走，露出下一幕；画里飘着灯火，会躲开鼠标。
   竖屏（手机、平板竖着拿）另有一套构图：画只占屏幕的一段，内容放在别处，互不遮挡。
   全部在显卡里算；没有 WebGL、要求减弱动态时，用样式里的静态图 */

/* 三个着色器共用：屏幕上的一点 → 画里的颜色 */
const ART = `uniform sampler2D A,B,D;uniform vec4 cam,face,crop;uniform vec2 r,par,tap,span;uniform float w,ring,old,now;uniform vec3 tint,base;
float seen(vec2 q){vec2 e=smoothstep(vec2(0.),vec2(.12),q)*smoothstep(vec2(0.),vec2(.12),1.-q);return e.x*e.y;}
vec3 art(vec2 px){
  float y=(px.y/r.y-span.x)/(span.y-span.x);vec2 v=cam.xy+(vec2(px.x/r.x,y)-.5)*cam.zw;
  float d=texture2D(D,clamp(v,0.,1.)).r;v+=par*(d-.35);v=clamp(v,.001,.999);
  vec3 c=texture2D(A,vec2((v.x-crop.x)/crop.z,v.y)).rgb;vec2 q=(v-face.xy)/face.zw;
  if(q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.){float on=mix(old,now,smoothstep(ring,ring-90.,length(px-tap)));c=mix(c,texture2D(B,q).rgb,seen(q)*on);}
  c=mix(c,tint,w);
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

/** 内置的那幅：face 是换表情的那一小块在画里的位置，crop 是手机版截的那一段 */
const OWN = { a: '/img/scene/a.webp', small: '/img/scene/a-m.webp', b: '/img/scene/b.webp', depth: '/img/scene/depth.webp', face: [.45, .26, .205, .30], crop: [.14375, 0, .625, 1], ratio: 1600 / 750 };
const NIGHT = [.13, .17, .36], PLUM = [.20, .08, .20], DAWN = [1, .985, .992], SKY = [.176, .235, .42];
/* 每一页镜头停在哪：x y 是画面中心在画里的位置，z 放大几倍，w c 是蒙多少、什么颜色，smile 是换成张嘴笑。
   at 是把 x 那一点放在屏幕横向的什么位置（不写就在正中），窗口宽窄变了脸也不会被裁掉。
   竖屏的 t b 是画占屏幕从上到下的哪一段，其余部分是 base 的颜色 */
const WIDE = {
  hero: { x: .553, y: .5, z: 1, w: 0, at: .64 }, news: { x: .17, y: .2, z: 1.75, w: .06, c: NIGHT }, goods: { x: .9, y: .42, z: 1.9, w: .5, c: PLUM },
  follow: { x: .16, y: .75, z: 1.5, w: .9, c: DAWN }, page: { x: .7, y: .6, z: 1.6, w: .92, c: DAWN },
};
const TALL = {
  hero: { x: .535, y: 0, z: 1, w: 0, t: .24, b: 1, base: SKY }, news: { x: .27, y: .04, z: 1.12, w: 0, t: 0, b: .40, base: NIGHT }, goods: { x: .555, y: .36, z: 1.45, w: 0, t: 0, b: .42, base: PLUM, smile: 1 },
  follow: { x: .30, y: .7, z: 1.4, w: .9, c: DAWN }, page: { x: .6, y: .6, z: 1.6, w: .92, c: DAWN },
};
export const tall = () => innerWidth / innerHeight < .86;

export function scene(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const small = innerWidth < 700, touch = matchMedia('(hover: none)').matches;
  /** 位置 0 固定给唯一的那个顶点属性 */
  function program(vs, fs, attr) {
    const pr = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); }
    gl.bindAttribLocation(pr, 0, attr); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    const u = {}; for (let i = 0; i < gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(pr, i); u[name] = gl.getUniformLocation(pr, name); }
    return { pr, u };
  }
  const P = program(QUAD, PAINT, 'p'), G = program(SPARK, GLOW, 'q'), F = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 2 ? program(BURST, DOT, 'q') : null, N = small ? 26 : 54;
  if (!P || !G) return null;
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const quad = buffer(new Float32Array([-1, -1, 3, -1, -1, 3])), sparks = buffer(Float32Array.from({ length: N * 4 }, Math.random));
  let bits = null, count = 0, grain = 12, dead = false;
  const tex = (unit, src) => new Promise((ok) => {
    const t = gl.createTexture(), bind = () => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
    const give = (...a) => { bind(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ...a); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
    if (!src) { give(1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 90, 90, 255])); return ok(null); }
    const i = new Image(); i.decoding = 'async'; i.onerror = () => ok(null); i.onload = () => { if (dead) return ok(null); give(gl.RGBA, gl.UNSIGNED_BYTE, i); ok(i); }; i.src = src;
  });
  let raf = 0, last = 0, busy = 0, dpr = 1, half = 1, slow = 0, ready = false, fade = 0, shot = 'hero', dir = 1, ratio = OWN.ratio, faced = 0, before = 0, tapAt = -9e9, own = true, start = -9e9, long = 1, leaving = null, focus = null, prev = null, cur = null;
  const mouse = { x: -999, y: -999, tx: -999, ty: -999, f: 0, tf: 0, px: 0, py: 0 }, tap = { x: 0, y: 0 };

  /** 某一页的完整镜头参数 */
  function aim(name) {
    const set = tall() ? TALL : WIDE, v = { t: 0, b: 1, base: NIGHT, c: NIGHT, ...(set[name] || set.page) };
    if (focus !== null && name === 'hero') Object.assign(v, { x: focus, at: tall() ? .5 : .64, t: 0 }); // 后台自己传的图：铺满，横向位置由后台定
    return v;
  }
  /** 画比框宽时横向只看得到一段，x 决定看哪一段 */
  function camera(c, breathe) {
    const fr = innerWidth / (innerHeight * (c.b - c.t)), z = c.z * breathe;
    let vw = fr / ratio, vh = 1; if (vw > 1) { vh = 1 / vw; vw = 1; }
    vw /= z; vh /= z;
    const cx = c.x - ((c.at ?? .5) - .5) * vw;
    const [lo, , wide] = own && small ? OWN.crop : [0, 0, 1]; // 手机版只截了一段，别取到外面去
    return [Math.max(lo + vw / 2, Math.min(lo + wide - vw / 2, cx)), Math.max(vh / 2, Math.min(1 - vh / 2, c.y)), vw, vh];
  }
  const ease = (v) => (v < .5 ? 2 * v * v : 1 - (-2 * v + 2) ** 2 / 2);
  /** 把一幕的参数交给着色器。z 是额外放大：新的一幕从略近处退回来，旧的往前推 */
  function set(u, c, z, now) {
    const age = now - tapAt, smile = own ? (c.smile || 0) : 0;
    gl.uniform4fv(u.cam, camera(c, z)); gl.uniform2f(u.r, innerWidth, innerHeight); gl.uniform2f(u.par, mouse.px * -.022, mouse.py * -.022); gl.uniform2f(u.span, c.t, c.b); gl.uniform1f(u.w, c.w); gl.uniform3fv(u.tint, c.c); gl.uniform3fv(u.base, c.base);
    gl.uniform2f(u.tap, tap.x, tap.y); gl.uniform1f(u.ring, age < 2000 ? age * 1.1 : 9e3); gl.uniform1f(u.old, smile ? 1 - before : before); gl.uniform1f(u.now, smile ? 1 - faced : faced);
  }
  const attr = (b, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); };
  function draw(now) {
    const v = Math.min(1, (now - start) / long), going = v < 1 && prev, e = ease(v), t = now / 1000;
    mouse.x += (mouse.tx - mouse.x) * .14; mouse.y += (mouse.ty - mouse.y) * .14; mouse.f += (mouse.tf - mouse.f) * .1;
    const mx = mouse.tf ? mouse.tx / innerWidth - .5 : 0, my = mouse.tf ? mouse.ty / innerHeight - .5 : 0; mouse.px += (mx - mouse.px) * .06; mouse.py += (my - mouse.py) * .06;
    fade = leaving ? Math.max(0, fade - .07) : ready ? Math.min(1, fade + .05) : fade;
    if (leaving && !fade) { const go = leaving; leaving = null; go(); }
    const calmZoom = 1.012 + .012 * Math.sin(t * .16);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(P.pr); attr(quad, 2); gl.uniform1f(P.u.fade, fade); gl.uniform1f(P.u.g, grain); gl.uniform1f(P.u.dir, dir);
    gl.uniform1f(P.u.k, -1); set(P.u, cur, calmZoom * (going ? 1 + .10 * (1 - e) : 1), now); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (going) {
      const near = calmZoom * (1 + .05 * e);
      gl.uniform1f(P.u.k, v); set(P.u, prev, near, now); gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (F && count) { gl.useProgram(F.pr); attr(bits, 4); gl.uniform1f(F.u.k, v); gl.uniform1f(F.u.g, grain); gl.uniform1f(F.u.dir, dir); gl.uniform1f(F.u.d, dpr * half); set(F.u, prev, near, now); gl.drawArrays(gl.POINTS, 0, count); }
    }
    const pale = (c) => (c?.c === DAWN ? 1 : 0), w = going ? pale(prev) + (pale(cur) - pale(prev)) * e : pale(cur), g = G.u;
    gl.useProgram(G.pr); attr(sparks, 4); gl.uniform2f(g.r, innerWidth, innerHeight); gl.uniform2f(g.m, mouse.x, mouse.y); gl.uniform1f(g.f, mouse.f); gl.uniform1f(g.t, t % 5e3); gl.uniform1f(g.d, dpr * half); gl.uniform1f(g.rush, going ? -Math.sin(v * 3.1416) * dir : 0); gl.uniform1f(g.w, w);
    gl.drawArrays(gl.POINTS, 0, Math.round(N * (1 - w * .55) * fade));
  }
  const frame = (now) => {
    raf = 0; if (dead || document.hidden) return;
    const active = now < busy, idle = now - busy, gap = active ? 0 : idle > 15000 || half < 1 ? 100 : 40; // 没人动：25 帧，十几秒后降到 10 帧，一分钟后停
    if (now - last >= gap - 3) {
      if (active && last && now - last < 1000) { slow = now - last > 48 ? slow + 1 : Math.max(0, slow - 1); if (slow > 12 && half > .4) { half -= .25; slow = 0; size(); } } // 画不动就降清晰度
      last = now; draw(now);
    }
    if (!active && (touch || cur.c === DAWN || idle > 60000)) return; // 手机上没人动、或者是浅色页面，就停笔省电；一碰就接着动
    raf = requestAnimationFrame(frame);
  };
  function wake(ms) { busy = Math.max(busy, performance.now() + ms); if (!raf && !dead && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } }
  function size() {
    dpr = Math.min(devicePixelRatio || 1, small ? 2 : 1.5); canvas.width = Math.round(innerWidth * dpr * half); canvas.height = Math.round(innerHeight * dpr * half); gl.viewport(0, 0, canvas.width, canvas.height);
    grain = small ? 9 : 13; const nx = Math.ceil(innerWidth / grain), ny = Math.ceil(innerHeight / grain); // 粒子和格子一一对应，散开前后颜色接得上
    if (F && count !== nx * ny) { count = nx * ny; const a = new Float32Array(count * 4); for (let i = 0; i < count; i++) { a[i * 4] = (i % nx + .5) * grain / innerWidth; a[i * 4 + 1] = (Math.floor(i / nx) + .5) * grain / innerHeight; a[i * 4 + 2] = Math.random(); a[i * 4 + 3] = Math.random(); } if (bits) gl.deleteBuffer(bits); bits = buffer(a); }
    wake(400);
  }
  function show(name, d = 1, ms = 1500) {
    dir = d || 1; shot = name; prev = ms > 1 ? cur : null; cur = aim(name); start = performance.now(); long = Math.max(1, ms); canvas.dataset.shot = name; wake(ms + 700);
  }
  /** 换一幅画。没给就用内置的；x 是竖屏时人物在画里的横向位置，0 到 100 */
  async function open(url, x = 55) {
    if (ready) { busy = performance.now() + 4000; await new Promise((ok) => { leaving = ok; wake(2000); }); } // 已经有画在：先暗下去再换
    own = !url; focus = own ? null : x / 100; ready = false;
    const cropped = own && small, [a] = await Promise.all([tex(0, own ? (small ? OWN.small : OWN.a) : url), tex(2, own ? OWN.depth : '')]);
    if (!a || dead) return false;
    for (const X of [P, F]) if (X) { gl.useProgram(X.pr); gl.uniform1i(X.u.A, 0); gl.uniform1i(X.u.B, 1); gl.uniform1i(X.u.D, 2); gl.uniform4fv(X.u.crop, cropped ? OWN.crop : [0, 0, 1, 1]); gl.uniform4fv(X.u.face, own ? OWN.face : [2, 2, .1, .1]); }
    ratio = own ? OWN.ratio : a.naturalWidth / a.naturalHeight; cur = aim(shot);
    if (own) tex(1, OWN.b).then(() => wake(300)); else tex(1, '');
    ready = true; canvas.classList.add('on'); wake(2500);
    return true;
  }
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' && !e.buttons) return; if (!mouse.tf) { mouse.x = e.clientX; mouse.y = e.clientY; } mouse.tx = e.clientX; mouse.ty = e.clientY; mouse.tf = 1; wake(1400); }, { passive: true });
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => { if (e.pointerType !== 'mouse') { mouse.tf = 0; wake(1200); } }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mouse.tf = 0; wake(1200); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(500); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dead = true; canvas.classList.remove('on'); });
  addEventListener('resize', () => { cur = aim(shot); prev = null; size(); });
  cur = aim(shot); size(); tex(1, '');
  return {
    show, open,
    /** 点她一下：从点的地方荡开，换另一个表情 */
    wink(x, y) { tap.x = x; tap.y = y; tapAt = performance.now(); before = faced; faced = 1 - faced; canvas.dataset.face = faced; wake(1800); },
    /** 不翻页的场合用不着它，彻底停掉 */
    off() { dead = true; cancelAnimationFrame(raf); canvas.remove(); },
    get shot() { return shot; },
  };
}
