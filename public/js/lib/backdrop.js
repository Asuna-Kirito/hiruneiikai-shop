/* 背景：会流动的彩色网点。一个铺满屏幕的小着色器，每个网点的大小和颜色由缓慢流动的色场决定，鼠标附近的点会变大。
   只跑 30 帧，看不见时停；不支持 WebGL、减弱动态、省流量时退回 CSS 静态网点 */
const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;
uniform vec2 r,m;uniform float t,s,k,o;uniform vec3 a,b,c;
float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float field(vec2 p){float q=n(p*1.1+vec2(t*.05,-t*.03));return n(p*1.7+q*1.6+vec2(-t*.04,t*.05))*.65+n(p*3.1-q+t*.03)*.35;}
void main(){
  vec2 px=gl_FragCoord.xy; mat2 R=mat2(.7071,-.7071,.7071,.7071);
  vec2 g=R*px/s, id=floor(g)+.5, ctr=(id*s)*R, uv=ctr/r.y;
  uv.y-=o; float f=field(uv);
  float w1=smoothstep(.38,.72,field(uv+4.7)), w2=smoothstep(.55,.8,field(uv*.8+9.3));
  vec3 col=mix(mix(a,b,w1),c,w2*.85);
  float size=smoothstep(.30,.80,f)*k+.04; size+=.32*exp(-dot(ctr-m,ctr-m)/(r.y*r.y*.018));
  float d=length(fract(g)-.5), aa=.9/s;
  float dot_=smoothstep(size*.62+aa,size*.62-aa,d);
  vec3 wash=mix(vec3(1.),col,.10+.16*smoothstep(.3,.8,f));
  gl_FragColor=vec4(mix(wash,mix(wash,col,.78),dot_),1.);
}`;
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

export function backdrop(canvas, { colors = ['#7cc7ff', '#ff9cc3', '#ffd672'], amount = .78 } = {}) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return canvas.classList.add('flat');
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return canvas.classList.add('flat');
  gl.useProgram(pr);
  const at = gl.getAttribLocation(pr, 'p');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(pr, n), U = { r: u('r'), m: u('m'), t: u('t'), s: u('s'), k: u('k'), o: u('o') };
  ['a', 'b', 'c'].forEach((n, i) => gl.uniform3fv(u(n), rgb(colors[i]))); gl.uniform1f(U.k, amount);
  let mx = -9999, my = -9999, x = mx, y = my, last = 0, raf = 0, dead = false, push = 0, off = 0;
  let dpr = Math.min(devicePixelRatio || 1, innerWidth < 800 ? 1.5 : 1.25);
  const size = () => { canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr); gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(U.r, canvas.width, canvas.height); gl.uniform1f(U.s, (innerWidth < 800 ? 9 : 11) * dpr); draw(last); };
  function draw(now) {
    if (dead) return;
    x += (mx - x) * .12; y += (my - y) * .12;
    push *= .93; off += push; gl.uniform1f(U.o, off);
    gl.uniform2f(U.m, x * dpr, canvas.height - y * dpr); gl.uniform1f(U.t, now / 1000 + 20); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /* 画不动就让步：没有显卡的电脑、旧手机上，先降到一半清晰度、每秒 12 帧；还是吃力就定格，不和点按、滚动抢 */
  let gap = 32, slow = 0;
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - last < gap) return;
    slow = now - last > gap * 2.2 ? slow + 1 : Math.max(0, slow - .5); last = now;
    if (slow > 24) { slow = 0; if (gap > 32) { still = true; return cancelAnimationFrame(raf); } gap = 80; dpr /= 2; return size(); }
    draw(now);
  };
  let still = false;
  const run = () => { cancelAnimationFrame(raf); raf = 0; if (!document.hidden && !calm && !dead && !still) raf = requestAnimationFrame(tick); };
  canvas.addEventListener('webglcontextlost', () => { dead = true; canvas.classList.add('flat'); cancelAnimationFrame(raf); });
  if (matchMedia('(hover: hover)').matches) addEventListener('pointermove', (e) => { if (mx < -999) { x = e.clientX; y = e.clientY; } mx = e.clientX; my = e.clientY; }, { passive: true });
  addEventListener('resize', size); document.addEventListener('visibilitychange', run);
  size(); run();
  return { /** 翻页时让网点跟着涌一下 */ kick(v) { push += v * .02; } };
}
