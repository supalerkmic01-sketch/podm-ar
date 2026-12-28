// PODM after-run AR photo — camera → MediaPipe Pose → place 3D character → composite
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createFace } from './face.js?v=48';
import { analyze as readLight, classify as nameLight, targetRig, createRig, sunElevation, device } from './light.js?v=48';

const $ = (id) => document.getElementById(id);
const out = $('out'), octx = out.getContext('2d');
const stageEl = $('stage'), hud = $('hud'), hud2 = $('hud2'), video = $('vid');
const CHAR_H = 1.34; // model height in metres
// Locked layout (like PODM Snap): you stand on the left, she always stands on the right at one fixed place and size — nothing follows the body. ?layout=auto = the old following placement.
const FIXED = !/[?&]layout=auto/.test(location.search);
function fixedLock() { if (!FIXED || !S.W) return; const W = S.W, H = S.H, f = .6 * Math.hypot(W, H), D = CHAR_H * f / (.46 * H), px = .72 * W, py = .945 * H;
  S.lock = { X: (px - W / 2) * D / f, Y: -(py - H / 2) * D / f, D, side: 'right', selfie: false, fixed: true }; }
function drawGuide() { // live view only: where your face goes
  const W = S.W, H = S.H, u = Math.min(W, H) / 100, w = .46 * W, h = .34 * H, x = .04 * W, y = .2 * H, r = 6 * u;
  octx.save(); octx.globalAlpha = S.lm ? .45 : .92; octx.strokeStyle = '#fff'; octx.lineWidth = Math.max(2, .55 * u); octx.shadowColor = 'rgba(0,0,0,.35)'; octx.shadowBlur = 1.2 * u;
  octx.beginPath(); octx.moveTo(x + r, y); octx.arcTo(x + w, y, x + w, y + h, r); octx.arcTo(x + w, y + h, x, y + h, r); octx.arcTo(x, y + h, x, y, r); octx.arcTo(x, y, x + w, y, r); octx.closePath(); octx.stroke();
  if (!S.lm) { octx.fillStyle = '#fff'; octx.font = `600 ${3.6 * u}px system-ui, sans-serif`; octx.textAlign = 'center'; octx.fillText('วางหน้าในกรอบขาว', x + w / 2, y + h + 5.2 * u); }
  octx.restore(); }
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const IS_TOP = (() => { try { return window.top === window.self; } catch { return false; } })();
const CAN_LIVE = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext &&
  (IS_TOP || !!(document.featurePolicy && document.featurePolicy.allowsFeature && document.featurePolicy.allowsFeature('camera')));

// ---------------- state ----------------
const S = {
  mode: 'idle', W: 900, H: 1200, mirror: false, lm: null, hasMask: false, m: null,
  pose: 'relaxed', place: 'auto', side: 'auto', size: 1, skel: false, card: true,
  drag: { x: 0, y: 0 }, facing: 'user', km: '5.02', time: '28:41', enh: true, mood: 'smile', look: 'auto', light: 'auto', sound: true, follow: true, pb: false, floor: true, ai: false, where: 'สวนเบญจกิติ · Lake Loop · Solo Run', hr: '142', badge: 'ถ่าน +1 · Grit +105', autoAI: true,
};
try { Object.assign(S, JSON.parse(localStorage.getItem('podm-ar-v2') || '{}')); } catch {}
S.mode = 'idle'; S.drag = { x: 0, y: 0 }; S.look = 'auto'; S.mood = 'smile'; S.pose = 'relaxed'; S.light = 'auto'; S.place = 'auto'; S.side = 'auto'; // choices for one photo (filter, face, pose…) start fresh every visit; real settings (sound, card, size…) stay
const saveSettings = () => { try { const { pose, place, side, size, skel, card, km, time, enh, mood, look, light, sound, follow, pb, floor, ai, where, hr, badge, autoAI, engine } = S; localStorage.setItem('podm-ar-v2', JSON.stringify({ pose, place, side, size, skel, card, km, time, enh, mood, look, light, sound, follow, pb, floor, ai, where, hr, badge, autoAI, engine })); } catch {} };

const frame = document.createElement('canvas'), fctx = frame.getContext('2d');
const maskC = document.createElement('canvas'), mctx = maskC.getContext('2d');
const cutC = document.createElement('canvas'), cctx = cutC.getContext('2d');
let dirty = true;
const setHud = (t) => { hud.textContent = t; };
const setHud2 = (t) => { hud2.hidden = !t; hud2.textContent = t || ''; };
const srcC = document.createElement('canvas'), sctx = srcC.getContext('2d'); // un-enhanced photo

// ---------------- stability: One Euro filter (Casiez et al. 2012) ----------------
class OneEuro {
  constructor(minCutoff = 1, beta = 0, dCutoff = 1) { this.mc = minCutoff; this.b = beta; this.dc = dCutoff; this.x = null; this.dx = 0; this.t = null; }
  static a(c, dt) { const tau = 1 / (2 * Math.PI * c); return 1 / (1 + tau / dt); }
  reset(v, t) { this.x = v; this.dx = 0; this.t = t; return v; }
  filter(v, t) {
    if (this.x == null || this.t == null) return this.reset(v, t);
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const d = (v - this.x) / dt; this.dx += OneEuro.a(this.dc, dt) * (d - this.dx);
    this.x += OneEuro.a(this.mc + this.b * Math.abs(this.dx), dt) * (v - this.x); return this.x;
  }
}
// landmark smoothing + visibility hysteresis (a point must be clearly seen/lost before it counts)
const TRK = {
  f: [], vs: [], vis: [],
  reset() { this.f = []; this.vs = []; this.vis = []; S.vis = null; },
  filter(lm, t) {
    const W = S.W, H = S.H;
    if (!this.f.length) for (let i = 0; i < lm.length; i++) { this.f.push([new OneEuro(1.2, .015), new OneEuro(1.2, .015)]); const v = lm[i].visibility ?? 1; this.vs.push(v); this.vis.push(v > .55); }
    S.vis = this.vis;
    return lm.map((p, i) => {
      const v = p.visibility ?? 1; this.vs[i] += (v - this.vs[i]) * .35;
      if (this.vis[i] && this.vs[i] < .4) this.vis[i] = false; else if (!this.vis[i] && this.vs[i] > .62) this.vis[i] = true;
      return { x: this.f[i][0].filter(p.x * W, t) / W, y: this.f[i][1].filter(p.y * H, t) / H, z: p.z, visibility: this.vs[i] };
    });
  },
};
const STATS = { entrances: 0, fps: 0, lost: 0, poseMs: 0, draw: 0, drawT: 0, frames: 0, poses: 0 };

// ---------------- camera enhance: auto levels + gamma + sharpen on the GPU ----------------
const ENH = (() => {
  const c = document.createElement('canvas'); let gl = null;
  try { gl = c.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false, alpha: false, antialias: false }); } catch {}
  if (!gl) return { ok: false };
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;uv.y=1.-uv.y;gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision mediump float;varying vec2 uv;uniform sampler2D t;uniform vec2 px;uniform float bp,wp,gam,sat,shp,mir,rad,thr;
vec3 tp(vec2 u){return texture2D(t,u).rgb;}
void main(){vec2 u=vec2(mir>.5?1.-uv.x:uv.x,uv.y);vec3 c=tp(u);
vec2 o=px*rad;
vec3 b=(tp(u+vec2(o.x,0.))+tp(u-vec2(o.x,0.))+tp(u+vec2(0.,o.y))+tp(u-vec2(0.,o.y))+tp(u+o)+tp(u-o)+tp(u+vec2(o.x,-o.y))+tp(u+vec2(-o.x,o.y)))*.125;
vec3 d=c-b;d*=smoothstep(thr,thr*3.+.001,length(d));c=c+shp*d;c=clamp((c-vec3(bp))/(wp-bp),0.,1.);c=pow(c,vec3(gam));
float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,sat);gl_FragColor=vec4(clamp(c,0.,1.),1.);}`));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return { ok: false };
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const U = {}; for (const n of ['px', 'bp', 'wp', 'gam', 'sat', 'shp', 'mir', 'rad', 'thr']) U[n] = gl.getUniformLocation(pr, n);
  return {
    ok: true, canvas: c,
    draw(src, sw, sh2, mir, P) {
      if (c.width !== S.W || c.height !== S.H) { c.width = S.W; c.height = S.H; }
      gl.viewport(0, 0, c.width, c.height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
      gl.uniform2f(U.px, 1 / sw, 1 / sh2); gl.uniform1f(U.bp, P.bp); gl.uniform1f(U.wp, P.wp); gl.uniform1f(U.gam, P.gam);
      gl.uniform1f(U.sat, P.sat); gl.uniform1f(U.shp, P.shp); gl.uniform1f(U.mir, mir ? 1 : 0); gl.uniform1f(U.rad, P.rad ?? 1); gl.uniform1f(U.thr, P.thr ?? 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6); return c;
    },
  };
})();
const IDENT = { bp: 0, wp: 1, gam: 1, sat: 1, shp: 0, rad: 1, thr: 0 };
const EP = { ...IDENT }; // live params, eased over time so the picture never flickers
const statC = document.createElement('canvas'); statC.width = 48; statC.height = 48; const stx = statC.getContext('2d', { willReadFrequently: true });
function measure(src) { // brightness histogram of a tiny copy
  stx.drawImage(src, 0, 0, 48, 48); const d = stx.getImageData(0, 0, 48, 48).data, L = [];
  let sum = 0; for (let i = 0; i < d.length; i += 4) { const l = (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) / 255; L.push(l); sum += l; }
  L.sort((a, b) => a - b); return { p1: L[Math.floor(L.length * .01)], p99: L[Math.floor(L.length * .99)], mean: sum / L.length };
}
// kind: 'live' (video preview), 'stream' (still from the camera stream), 'native' (already processed by the phone's camera app)
function autoParams(st, kind) {
  const bp = Math.min(.1, Math.max(0, st.p1 - .01)), wp = Math.min(1, Math.max(.5, st.p99 + .01));
  const m = Math.min(.95, Math.max(.02, (st.mean - bp) / (wp - bp)));
  const gam = Math.min(1.15, Math.max(.55, Math.log(.46) / Math.log(m))), dark = st.mean < .22;
  const shp = { live: .3, stream: .6, native: .22 }[kind || 'live'] * (dark ? .5 : 1);
  const rad = kind === 'live' ? 1 : Math.max(1, Math.min(2.5, Math.max(S.W, S.H) / 1500));
  return { bp, wp, gam, sat: dark ? 1 : 1.08, shp, rad, thr: dark ? .035 : .012, mean: st.mean };
}
let stillKind = 'native';
const personC = document.createElement('canvas'), pctx = personC.getContext('2d'); // extra-sharp copy used only for your layer (stills)
let personSrc = frame;
let liveC = null, frameStale = false; // live: the enhanced camera picture stays on the GPU; the 2D copy in `frame` is refreshed only when something reads pixels
function syncFrame() { if (liveC && frameStale) { fctx.drawImage(liveC, 0, 0); frameStale = false; } }

// ---------------- GPU compositor: background → character (behind) → you (always in front, crisp edge) ----------------
const COMP = (() => {
  const c = document.createElement('canvas'); let gl = null;
  try { gl = c.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false, alpha: false, antialias: false }); } catch {}
  if (!gl) return { ok: false };
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;uv.y=1.-uv.y;gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;uniform sampler2D tF,tP,tC,tM,tB;uniform vec2 px,mpx;uniform float aC,bC,gr,seed,mir,lo,hi,sig,occ;
uniform vec3 hM,hS,cM,cS,gS,hzC;uniform float hK,wK,lk,eG,mW,cSat,hz,shK;uniform vec2 shD;uniform vec4 lA,lB;
uniform mat3 mT;uniform vec3 mS;uniform float mK,dbg;
float rnd(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+seed)*43758.5453);}
vec3 toY(vec3 c){return vec3(dot(c,vec3(.299,.587,.114)),dot(c,vec3(-.1687,-.3313,.5)),dot(c,vec3(.5,-.4187,-.0813)));}
vec3 toR(vec3 y){return vec3(y.x+1.402*y.z,y.x-.344136*y.y-.714136*y.z,y.x+1.772*y.y);}
void main(){
 vec3 bg=texture2D(tF,uv).rgb;
 vec2 o=px*bC;
 vec4 c=texture2D(tC,uv)*.4+(texture2D(tC,uv+vec2(o.x,0.))+texture2D(tC,uv-vec2(o.x,0.))+texture2D(tC,uv+vec2(0.,o.y))+texture2D(tC,uv-vec2(0.,o.y)))*.15;
 if(c.a>.002&&hK>0.){
  // 1) colour match: pull her brightness, contrast and colour cast toward the photo around her (Reinhard-style, partial)
  vec3 u=c.rgb/c.a;
  u*=mix(1.,eG,hK);                      // exposure: her skin as bright as your skin (when your face is seen)
  vec3 y=toY(u);float y0=y.x,dk=smoothstep(.0,.07,max(u.r,max(u.g,u.b))); // dk: 0 on true black (her cast shadow, the darkest cloth) → none of the lifts below
  float r=clamp(hS.x/max(cS.x,.02),.95,1.32);
  y.x=cM.x*mix(1.,eG,hK)+(y.x-cM.x*mix(1.,eG,hK))*mix(1.,r,hK)+clamp(hM.x-cM.x,-.1,.035)*hK*mW*smoothstep(.03,.3,y0); // may be pulled down into a dark scene, but is never lifted toward a bright one (that washed her out)
  y.yz*=mix(1.,clamp((hS.y+hS.z+.02)/(cS.y+cS.z+.02),.96,1.4),hK*.8);
  u=toR(y);
  vec3 ih=max(toR(hM),.03),ic=max(toR(cM),.03);
  vec3 gn=clamp((ih/dot(ih,vec3(.299,.587,.114)))/(ic/dot(ic,vec3(.299,.587,.114))),.8,1.22);
  u*=mix(vec3(1.),gn,hK*.55*mW/.55);   // white balance toward the scene's light (multiplicative: blacks stay black)
  u*=mix(vec3(1.),gS,hK*.7);             // …or, when your face is seen, toward your skin under the same light
  // 2) light wrap: the photo's light spills over her outline
  float aN=0.;vec2 w=px*max(3.,.006/max(px.x,px.y)*px.x/px.x);
  for(int k=0;k<8;k++){float an=float(k)*.7854;aN+=texture2D(tC,uv+vec2(cos(an),sin(an))*w*3.).a;}
  aN/=8.;float e=clamp(c.a*(1.-aN)*2.4,0.,1.);
  vec3 bl=texture2D(tB,uv).rgb;
  u=mix(u,1.-(1.-u)*(1.-bl*.7),e*wK*dk);
  float L2=dot(u,vec3(.299,.587,.114));
  u=mix(vec3(L2),u,cSat);                         // scene saturation (night → muted, neon/sunset → richer)
  u=mix(u,hzC,hz*(.3+.7*(1.-L2))*dk);                 // back-light glow veils the shadows
  c.rgb=clamp(u,0.,1.)*c.a;}
 if(c.a>.002&&mK>0.){ // learned colour match (MKL-Harmonizer): one 3×3 colour matrix + shift the network chose for this photo; true blacks (her cast shadow) are left alone
  vec3 u=c.rgb/c.a;float dk=smoothstep(.0,.07,max(u.r,max(u.g,u.b)));
  c.rgb=mix(u,clamp(mT*u+mS,0.,1.),mK*dk)*c.a;}
 // 3) the camera's own noise on her too
 c.rgb+=vec3(rnd(uv*1024.)-.5,rnd(uv*1024.+7.)-.5,rnd(uv*1024.+13.)-.5)*vec3(1.,.85,1.)*gr*c.a;
 if(occ>.5&&shK>0.&&c.a>.01){
  // your shadow on her (you stand in front, between her and the light) + soft contact darkening where you touch
  vec2 m0=vec2(mir>.5?1.-uv.x:uv.x,uv.y),sd=vec2(mir>.5?-shD.x:shD.x,shD.y);
  float cst=0.,ao=0.;
  for(int k=0;k<6;k++){float an=float(k)*1.0472;vec2 r=vec2(cos(an),sin(an))*mpx;
   cst+=texture2D(tM,m0+sd+r*2.5).a;ao+=texture2D(tM,m0+r*4.).a*.6+texture2D(tM,m0+r*9.).a*.4;}
  cst=smoothstep(.15,.75,cst/6.);ao=smoothstep(.02,.6,ao/6.);
  c.rgb*=1.-shK*max(cst,ao*.8);}
 c*=aC;
 vec3 col=c.rgb+bg*(1.-c.a);float pa=0.;
 if(occ>.5){
  vec2 mu=vec2(mir>.5?1.-uv.x:uv.x,uv.y);
  vec3 g=texture2D(tP,uv).rgb;float s=0.,w=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
   vec2 oo=vec2(float(i),float(j))*mpx;
   float m=texture2D(tM,mu+oo).a;
   vec3 gc=texture2D(tP,uv+vec2(mir>.5?-oo.x:oo.x,oo.y)).rgb;
   float wc=exp(-dot(g-gc,g-gc)*sig);s+=m*wc;w+=wc;}
  float a=smoothstep(lo,hi,s/max(w,1e-4));pa=a;
  col=mix(col,g,a);}
 if(dbg>1.5){gl_FragColor=vec4(vec3(pa),1.);return;}
 if(dbg>.5){gl_FragColor=vec4(vec3(c.a*(1.-pa)),1.);return;} // for the network: where she is actually visible
 if(lk>0.){ // 4) one look over the whole photo, so you and her are graded together
  vec3 x=clamp(col,0.,1.);
  x=mix(x,x*x*(3.-2.*x),lA.z);
  x=lA.x+x*(1.-lA.x-lA.y);
  float L=dot(x,vec3(.299,.587,.114));
  x+=((1.-L)*vec3(-.025,.0,.035)+L*vec3(.035,.012,-.03))*lB.x;
  x+=vec3(.045,.012,-.045)*lB.y;
  x=mix(vec3(L),x,lB.z);
  vec2 d=uv-.5;x*=1.-lB.w*dot(d,d)*1.7;
  x+=(rnd(uv*1371.+3.)-.5)*lA.w;
  col=mix(col,x,lk);}
 gl_FragColor=vec4(clamp(col,0.,1.),1.);}`));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return { ok: false };
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const T = { F: mk(), P: mk(), C: mk(), M: mk(), B: mk() };
  const U = {}; for (const n of ['tF', 'tP', 'tC', 'tM', 'tB', 'px', 'mpx', 'aC', 'bC', 'gr', 'seed', 'mir', 'lo', 'hi', 'sig', 'occ', 'hM', 'hS', 'cM', 'cS', 'gS', 'hK', 'wK', 'lk', 'eG', 'mW', 'lA', 'lB', 'cSat', 'hz', 'hzC', 'shK', 'shD', 'mT', 'mS', 'mK', 'dbg']) U[n] = gl.getUniformLocation(pr, n);
  gl.uniform1i(U.tF, 0); gl.uniform1i(U.tP, 1); gl.uniform1i(U.tC, 2); gl.uniform1i(U.tM, 3); gl.uniform1i(U.tB, 4);
  const up = (unit, tex, src, premul) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
  return {
    ok: true, canvas: c,
    draw(o) {
      if (c.width !== S.W || c.height !== S.H) { c.width = S.W; c.height = S.H; }
      gl.viewport(0, 0, c.width, c.height);
      up(0, T.F, o.frame, false);
      if (o.person && o.person !== o.frame) up(1, T.P, o.person, false); else { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.F); }
      up(2, T.C, o.char, true);
      if (o.occ) up(3, T.M, o.mask, false);
      const L = Math.max(S.W, S.H) / 256; // one step of the body mask's coarse grid
      gl.uniform2f(U.px, 1 / S.W, 1 / S.H); gl.uniform2f(U.mpx, L / S.W, L / S.H);
      gl.uniform1f(U.aC, o.alpha); gl.uniform1f(U.bC, o.blur); gl.uniform1f(U.gr, o.grain); gl.uniform1f(U.seed, o.seed);
      gl.uniform1f(U.mir, o.mir ? 1 : 0); gl.uniform1f(U.lo, .32); gl.uniform1f(U.hi, .68); gl.uniform1f(U.sig, 28); gl.uniform1f(U.occ, o.occ ? 1 : 0);
      const h = o.harm;
      if (h && h.ok) { if (h.blurDirty) { up(4, T.B, h.blurC, false); h.blurDirty = false; } else { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, T.B); }
        gl.uniform3fv(U.hM, h.hM); gl.uniform3fv(U.hS, h.hS); gl.uniform3fv(U.cM, h.cM); gl.uniform3fv(U.cS, h.cS); gl.uniform1f(U.hK, o.hK); gl.uniform1f(U.wK, o.wK);
        gl.uniform1f(U.eG, h.eG); gl.uniform3fv(U.gS, h.gS); gl.uniform1f(U.mW, h.skin ? 0 : .55); }
      else { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, T.F); gl.uniform1f(U.hK, 0); gl.uniform1f(U.wK, 0); }
      gl.uniform1f(U.shK, o.shK || 0); gl.uniform2f(U.shD, o.shD ? o.shD[0] : 0, o.shD ? o.shD[1] : 0);
      gl.uniform1f(U.cSat, o.sat ?? 1); gl.uniform1f(U.hz, o.haze || 0); const hc = o.hazeC; gl.uniform3f(U.hzC, hc ? hc.r : 1, hc ? hc.g : 1, hc ? hc.b : 1);
      const mk = o.mkl; gl.uniform1f(U.mK, mk ? mk.k : 0); if (mk) { gl.uniformMatrix3fv(U.mT, false, mk.T); gl.uniform3fv(U.mS, mk.S); } gl.uniform1f(U.dbg, o.dbg || 0);
      const lk = o.look; gl.uniform1f(U.lk, lk ? 1 : 0); if (lk) { gl.uniform4fv(U.lA, lk.a); gl.uniform4fv(U.lB, lk.b); }
      gl.drawArrays(gl.TRIANGLES, 0, 6); return c;
    },
  };
})();
function enhanceStill() { // photo: srcC → frame (+ a crisper copy for your layer)
  if (personC.width !== S.W || personC.height !== S.H) { personC.width = S.W; personC.height = S.H; }
  if (S.enh && ENH.ok) {
    try {
      const P = autoParams(measure(srcC), stillKind);
      fctx.drawImage(ENH.draw(srcC, srcC.width, srcC.height, false, P), 0, 0);
      pctx.drawImage(ENH.draw(srcC, srcC.width, srcC.height, false, { ...P, shp: P.shp + .35, thr: P.thr * .8 }), 0, 0);
      personSrc = personC; return;
    } catch {}
  }
  fctx.drawImage(srcC, 0, 0); personSrc = frame;
}

// ---------------- harmonize: make her sit in the same photo as you ----------------
// colour/contrast transfer measured around her, light wrap from a blurred copy of the photo, the camera's noise level,
// then (photo only) one shared look over the whole picture.
const LOOKS = { // a: [lift blacks, roll highlights, S-curve, shared grain]  b: [split-tone, warmth, saturation, vignette]
  auto: { a: [.008, .008, .06, .018], b: [.15, 0, 1, .08] },          // the default: true-to-life colour, only enough shared finish to sit you and her in one picture
  cine: { a: [.016, .03, .36, .03], b: [1.15, .1, 1.07, .36] },    // film grade: deeper contrast, teal shadows / warm skin, soft vignette
  film: { a: [.05, .04, .3, .055], b: [1, .25, .86, .32] },
  warm: { a: [.03, .02, .18, .035], b: [.5, .75, 1.05, .25] },
  cool: { a: [.03, .02, .2, .035], b: [.35, -.6, .92, .25] },
  mono: { a: [.04, .03, .38, .06], b: [0, 0, 0, .34] },
  none: null,
};
// After the shot the picture is baked: character + photo become one layer (she cannot shift, blink or re-light afterwards).
// Changing the pose, face or filter in the review un-bakes it for a moment and bakes the new picture.
const FLAT = { c: null, hold: null, holdT: 0, sig: '', t0: 0, first: true, shot: -1 };
function holdShot() { try { if (S.mode === 'live') grabVideo(); AI.cap = true; try { draw(performance.now() / 1000); } finally { AI.cap = false; } const c = document.createElement('canvas'); c.width = S.W; c.height = S.H; c.getContext('2d').drawImage(out, 0, 0); FLAT.hold = c; FLAT.holdT = performance.now(); dirty = true; } catch { FLAT.hold = null; } }
function flatten(now) {
  AI.cap = true; try { draw(now / 1000); } finally { AI.cap = false; }
  const c = document.createElement('canvas'); c.width = S.W; c.height = S.H; c.getContext('2d').drawImage(out, 0, 0); FLAT.c = c; FLAT.hold = null; dirty = true;
}
// "แต่งด้วย AI": the finished photo (without the stats card) goes to our Cloudflare Worker, an image model re-lights the character into the scene, the answer replaces the picture.
// Free daily allowance shared by everyone; the person presses the button for each photo (it leaves the phone only then).
const AI = { url: 'https://podm-ai.supalerkmic01.workers.dev/edit', minSim: .35, lightOnly: /[?&]ai=light/.test(location.search), full: /[?&]ai=full/.test(location.search), img: null, on: false, busy: false, cap: false, sig: '' };
const aiSig = () => JSON.stringify([S.engine, S.pose, S.mood, S.look, S.side, S.place, S.size, S.light, S.drag.x, S.drag.y, S.W, S.H, stillKind, AI.shot]);
const aiSig2 = () => JSON.stringify([S.W, S.H, stillKind, AI.shot]); // what the AI version belongs to: this photo. It stays through filter changes, and the character is held where she was generated.
// Once a photo has its AI version, she is part of that picture: placement, size, pose, face and light are held as they were (a new filter is laid over the AI picture instead).
const AIK = ['pose', 'mood', 'side', 'place', 'size', 'light'];
function aiHold() { const k = AI.keep; if (!k || !AI.img || S.mode !== 'photo') return; let ch = false;
  for (const n of AIK) if (S[n] !== k[n]) { S[n] = k[n]; ch = true; for (const el of document.querySelectorAll(`input[type=radio][name=${n}]`)) el.checked = el.value === k[n]; }
  if (S.drag.x !== k.dx || S.drag.y !== k.dy) { S.drag = { x: k.dx, y: k.dy }; ch = true; }
  if (ch) { const el = $('size'); if (el) { el.value = Math.round(S.size * 100); if ($('sizeV')) $('sizeV').textContent = el.value + '%'; }
    if (performance.now() - (AI.holdMsg || 0) > 1500) { AI.holdMsg = performance.now(); setHud('รูปนี้แต่งด้วย AI แล้ว น้องอยู่ในภาพแล้วจึงขยับไม่ได้ · เปลี่ยนฟิลเตอร์ได้ · ถ่ายใหม่ถ้าจะจัดตำแหน่งใหม่'); } } }
// A different filter after the AI version: the same grade laid over the AI picture (kept once per filter).
function aiPic() { const lk = LOOKS[S.look]; if (!AI.img) return null; if (!lk || S.look === 'auto' || S.look === AI.look0) return AI.img;
  if (AI.gc && AI.gcLook === S.look && AI.gcOf === AI.img) return AI.gc;
  const W = AI.img.width || AI.img.naturalWidth, H = AI.img.height || AI.img.naturalHeight, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.drawImage(AI.img, 0, 0, W, H);
  const [lift, , con, grain] = lk.a, [split, warm, sat, vig] = lk.b;
  if (con > .02) { x.globalCompositeOperation = 'soft-light'; x.globalAlpha = Math.min(.6, con * .9); x.drawImage(AI.img, 0, 0, W, H); }
  if (sat < 1) { x.globalCompositeOperation = 'saturation'; x.globalAlpha = Math.min(1, 1 - sat); x.fillStyle = '#808080'; x.fillRect(0, 0, W, H); }
  if (warm) { x.globalCompositeOperation = 'soft-light'; x.globalAlpha = Math.min(.4, Math.abs(warm) * .36); x.fillStyle = warm > 0 ? '#ffa24a' : '#4a9cff'; x.fillRect(0, 0, W, H); }
  if (split > .3 && sat > 0) { x.globalCompositeOperation = 'soft-light'; x.globalAlpha = Math.min(.16, split * .1); x.fillStyle = '#6aa5a8'; x.fillRect(0, 0, W, H); }
  if (lift > 0) { const v = Math.round(lift * 255 * 1.4); x.globalCompositeOperation = 'screen'; x.globalAlpha = 1; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(0, 0, W, H); }
  if (vig > 0) { const vg = x.createRadialGradient(W / 2, H * .48, Math.min(W, H) * .34, W / 2, H * .48, Math.hypot(W, H) * .62); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${Math.min(.6, vig * 1.1)})`); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.fillStyle = vg; x.fillRect(0, 0, W, H); }
  if (grain > .02) { if (!AI.gr) { const g = document.createElement('canvas'); g.width = g.height = 256; const gx = g.getContext('2d'), d = gx.createImageData(256, 256); let sd = 11; for (let i = 0; i < d.data.length; i += 4) { sd = (sd * 1664525 + 1013904223) >>> 0; const v = 128 + ((sd >>> 16) % 97) - 48; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } gx.putImageData(d, 0, 0); AI.gr = g; }
    const k = Math.max(1, Math.round(Math.max(W, H) / 1100)); x.globalCompositeOperation = 'overlay'; x.globalAlpha = Math.min(.3, grain * 3.2); x.imageSmoothingEnabled = false; for (let yy = 0; yy < H; yy += 256 * k) for (let xx = 0; xx < W; xx += 256 * k) x.drawImage(AI.gr, xx, yy, 256 * k, 256 * k); }
  AI.gc = c; AI.gcLook = S.look; AI.gcOf = AI.img; return c; }
// After the AI version: one soft film finish over the WHOLE picture (her and the room together) — muted colour, lifted blacks, a warm-olive cast,
// darker corners and fine grain. Sharing one grade is what makes her and the photo read as a single frame. Only with the default look; the other looks keep their own grade.
const FIN = { on: /[?&]fin=1/.test(location.search), g: null }; // off by default: the real photo keeps its own colours
function aiFinish(x, W, H) {
  if (!FIN.on || AI.full || S.look !== 'auto') return; // the AI's whole picture already carries its own grade
  x.save(); x.globalAlpha = 1;
  x.globalCompositeOperation = 'saturation'; x.globalAlpha = .26; x.fillStyle = '#808080'; x.fillRect(0, 0, W, H);          // calmer colour
  x.globalCompositeOperation = 'soft-light'; x.globalAlpha = .34; x.fillStyle = '#b9a56a'; x.fillRect(0, 0, W, H);        // warm-olive cast, a little less contrast in the lights
  x.globalCompositeOperation = 'screen'; x.globalAlpha = 1; x.fillStyle = 'rgb(20,22,16)'; x.fillRect(0, 0, W, H);         // matte blacks
  x.globalCompositeOperation = 'multiply'; x.globalAlpha = 1; x.fillStyle = 'rgb(236,234,226)'; x.fillRect(0, 0, W, H);   // a touch under-exposed
  const vg = x.createRadialGradient(W / 2, H * .48, Math.min(W, H) * .32, W / 2, H * .48, Math.hypot(W, H) * .62); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
  x.globalCompositeOperation = 'source-over'; x.fillStyle = vg; x.fillRect(0, 0, W, H);                                      // darker corners
  if (!FIN.g) { const g = document.createElement('canvas'); g.width = g.height = 256; const gx = g.getContext('2d'), d = gx.createImageData(256, 256); let sd = 7; for (let i = 0; i < d.data.length; i += 4) { sd = (sd * 1664525 + 1013904223) >>> 0; const v = 128 + ((sd >>> 16) % 97) - 48; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } gx.putImageData(d, 0, 0); FIN.g = g; }
  const k = Math.max(1, Math.round(Math.max(W, H) / 1100)); x.globalCompositeOperation = 'overlay'; x.globalAlpha = .2; x.imageSmoothingEnabled = false;
  for (let yy = 0; yy < H; yy += 256 * k) for (let xx = 0; xx < W; xx += 256 * k) x.drawImage(FIN.g, xx, yy, 256 * k, 256 * k);        // film grain
  x.restore();
}
function aiUI() { const b = $('bAI'); if (!b) return; b.hidden = S.mode !== 'photo' || !!window.PODM_APP; b.disabled = AI.busy; b.classList.toggle('on', !!AI.img && AI.on); b.textContent = AI.busy ? 'กำลังแต่ง…' : AI.img ? (AI.on ? 'ดูต้นฉบับ' : '✨ ดูแบบ AI') : '✨ แต่งด้วย AI'; }
function aiReset() { AI.img = null; AI.on = false; AI.keep = null; AI.gc = null; aiUI(); }
// Only her, and only her light: the AI picture is used where the character is visible (plus a soft rim for her contact shadow); the person and the background stay the camera's own pixels.
// Also a sanity check: inside her area the AI picture must still look like the same drawing (same shapes), otherwise the model redrew her — throw it away.
function aiCompose(im, base, maskC, plate, paC) {
  const mw = maskC.width, mh = maskC.height, N = mw * mh, mx = maskC.getContext('2d', { willReadFrequently: true }), md = mx.getImageData(0, 0, mw, mh);
  let m = new Float32Array(N), t = new Float32Array(N); for (let i = 0; i < N; i++) m[i] = md.data[4 * i] / 255;
  const core = m.slice(), R = Math.max(3, Math.round(mw / 75));
  for (let pass = 0; pass < 2; pass++) { // soft, slightly grown edge (box blur twice)
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { let a = 0, n = 0; for (let k = -R; k <= R; k++) { const xx = x + k; if (xx >= 0 && xx < mw) { a += m[y * mw + xx]; n++; } } t[y * mw + x] = a / n; }
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { let a = 0, n = 0; for (let k = -R; k <= R; k++) { const yy = y + k; if (yy >= 0 && yy < mh) { a += t[yy * mw + x]; n++; } } m[y * mw + x] = a / n; }
  }
  const sc = document.createElement('canvas'); sc.width = mw; sc.height = mh; const sx = sc.getContext('2d', { willReadFrequently: true });
  const gray = (src) => { sx.drawImage(src, 0, 0, mw, mh); const d = sx.getImageData(0, 0, mw, mh).data, g = new Float32Array(N); for (let i = 0; i < N; i++) g[i] = .3 * d[4 * i] + .59 * d[4 * i + 1] + .11 * d[4 * i + 2]; return g; };
  const ga = gray(base), gb = gray(im); let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = 0; i < N; i++) if (core[i] > .6) { n++; sa += ga[i]; sb += gb[i]; saa += ga[i] * ga[i]; sbb += gb[i] * gb[i]; sab += ga[i] * gb[i]; }
  const va = saa - sa * sa / Math.max(1, n), vb = sbb - sb * sb / Math.max(1, n), sim = n > 30 && va > 0 && vb > 0 ? (sab - sa * sb / n) / Math.sqrt(va * vb) : 0;
  // Where the AI drew her is not exactly where our model stood (a wider face, a moved arm). Cutting along OUR outline tears her,
  // so the cut follows the AI's drawing: around our outline, everything the AI painted that is not the empty camera picture belongs to her.
  let grow = null;
  if (plate && !AI.lightOnly) {
    let y0 = mh, y1 = 0; for (let i = 0; i < N; i++) if (core[i] > .5) { const y = (i / mw) | 0; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const Rd = Math.max(4, Math.round(Math.max(0, y1 - y0) * .04)), near = core.slice(), t3 = new Float32Array(N);
    for (let pass = 0; pass < 2; pass++) { // running box blur: how close a point is to her
      for (let y = 0; y < mh; y++) { let a = 0; for (let x = -Rd; x < mw; x++) { const xi = x + Rd, xo = x - Rd - 1; if (xi < mw) a += near[y * mw + xi]; if (xo >= 0) a -= near[y * mw + xo]; if (x >= 0) t3[y * mw + x] = a / (2 * Rd + 1); } }
      for (let x = 0; x < mw; x++) { let a = 0; for (let y = -Rd; y < mh; y++) { const yi = y + Rd, yo = y - Rd - 1; if (yi < mh) a += t3[yi * mw + x]; if (yo >= 0) a -= t3[yo * mw + x]; if (y >= 0) near[y * mw + x] = a / (2 * Rd + 1); } }
    }
    const px = (src) => { sx.drawImage(src, 0, 0, mw, mh); return sx.getImageData(0, 0, mw, mh).data; };
    const dA = px(im).slice(), dP = px(plate).slice(), pa = paC ? px(paC).slice() : null, D = new Float32Array(N);
    let fs = 0, fn = 0;
    for (let i = 0; i < N; i++) { const d = Math.max(Math.abs(dA[4 * i] - dP[4 * i]), Math.abs(dA[4 * i + 1] - dP[4 * i + 1]), Math.abs(dA[4 * i + 2] - dP[4 * i + 2])); D[i] = d; if (near[i] < .001) { fs += d; fn++; } }
    const noise = fn ? fs / fn : 6, lo = Math.min(42, Math.max(16, noise * 3 + 8)), hi = lo * 1.8; AI.noise = +noise.toFixed(1);
    grow = new Float32Array(N);
    for (let y = 1; y < mh - 1; y++) for (let x = 1; x < mw - 1; x++) { const i = y * mw + x; if (near[i] < .02) continue;
      const d = (D[i] * 2 + D[i - 1] + D[i + 1] + D[i - mw] + D[i + mw]) / 6, k = Math.min(1, Math.max(0, (d - lo) / (hi - lo))), r = Math.min(1, Math.max(0, (near[i] - .03) / .15));
      grow[i] = k * r * (pa ? 1 - Math.min(1, pa[4 * i] / 255 * 1.5) : 1); }
  }
  for (let i = 0; i < N; i++) { const a = AI.lightOnly ? Math.min(1, Math.max(0, (m[i] - .5) * 5)) : Math.max(grow ? grow[i] : 0, Math.min(1, Math.max(0, (m[i] - .3) * 4))); md.data[4 * i] = md.data[4 * i + 1] = md.data[4 * i + 2] = 255; md.data[4 * i + 3] = Math.round(a * 255); }
  mx.putImageData(md, 0, 0);
  const o = document.createElement('canvas'); o.width = S.W; o.height = S.H; const ox = o.getContext('2d'); ox.imageSmoothingEnabled = true; ox.imageSmoothingQuality = 'high';
  if (AI.lightOnly) {
  // Her drawing stays ours, pixel for pixel: from the AI picture we take only the LIGHT — how much brighter/darker and which colour each area became,
  // measured on blurred copies (so no AI line, eye or edge can come through) — and multiply our own picture by it.
  const Q = 4, lw = Math.floor(mw / Q), lh = Math.floor(mh / Q), LN = lw * lh, lc = document.createElement('canvas'); lc.width = lw; lc.height = lh; const lx = lc.getContext('2d', { willReadFrequently: true });
  lx.imageSmoothingEnabled = true; lx.imageSmoothingQuality = 'high';
  const low = (src) => { lx.drawImage(src, 0, 0, lw, lh); return lx.getImageData(0, 0, lw, lh); };
  const la = low(base).data, lbI = low(im), lb = lbI.data;
  // weights: only well inside her (the AI may have drawn her a little thinner or shifted — edges would mix in the background)
  const wgt = new Float32Array(LN); for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { let a = 1; for (let v = 0; v < Q; v++) for (let u = 0; u < Q; u++) a = Math.min(a, core[(y * Q + v) * mw + x * Q + u]); wgt[y * lw + x] = Math.max(0, (a - .6) / .4); }
  const acc = [0, 1, 2].map(() => [new Float32Array(LN), new Float32Array(LN)]), wsum = new Float32Array(LN);
  const blurF = (f) => { const t2 = new Float32Array(LN), Rr = Math.max(3, Math.round(lh * .09)); for (let pass = 0; pass < 2; pass++) { for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { let a = 0; for (let k = -Rr; k <= Rr; k++) { const xx = x + k; if (xx >= 0 && xx < lw) a += f[y * lw + xx]; } t2[y * lw + x] = a; } for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { let a = 0; for (let k = -Rr; k <= Rr; k++) { const yy = y + k; if (yy >= 0 && yy < lh) a += t2[yy * lw + x]; } f[y * lw + x] = a; } } };
  for (let i = 0; i < LN; i++) { wsum[i] = wgt[i]; for (let k = 0; k < 3; k++) { acc[k][0][i] = la[4 * i + k] * wgt[i]; acc[k][1][i] = lb[4 * i + k] * wgt[i]; } }
  blurF(wsum); for (let k = 0; k < 3; k++) { blurF(acc[k][0]); blurF(acc[k][1]); }
  for (let i = 0; i < LN; i++) for (let k = 0; k < 3; k++) { const w = wsum[i], r = w > 1e-3 ? Math.min(1.6, Math.max(.6, (acc[k][1][i] + 12 * w) / (acc[k][0][i] + 12 * w))) : 1; lb[4 * i + k] = Math.round((1 + (r - 1) * .8) * 127.5); lb[4 * i + 3] = 255; }
  lx.putImageData(lbI, 0, 0);
  const rc = document.createElement('canvas'); rc.width = S.W; rc.height = S.H; const rx = rc.getContext('2d', { willReadFrequently: true }); rx.imageSmoothingEnabled = true; rx.imageSmoothingQuality = 'high';
  rx.filter = 'none'; rx.drawImage(lc, 0, 0, S.W, S.H); const rd = rx.getImageData(0, 0, S.W, S.H).data;
  ox.drawImage(base, 0, 0, S.W, S.H); const od = ox.getImageData(0, 0, S.W, S.H), o8 = od.data;
  for (let i = 0; i < o8.length; i += 4) { o8[i] = Math.min(255, o8[i] * rd[i] / 127.5); o8[i + 1] = Math.min(255, o8[i + 1] * rd[i + 1] / 127.5); o8[i + 2] = Math.min(255, o8[i + 2] * rd[i + 2] / 127.5); }
  ox.putImageData(od, 0, 0);
  } else ox.drawImage(im, 0, 0, S.W, S.H); // the AI's own painting of her (richer shading and hair, but it redraws her a little)
  ox.globalCompositeOperation = 'destination-in'; ox.drawImage(maskC, 0, 0, S.W, S.H);
  return { canvas: o, sim, area: n / N };
}
// The AI likes to warm the whole picture up (orange light). Its colour cast is measured against the photo that was sent and taken out again:
// per-channel gain so the AI picture has the photo's overall colour balance; its brightness and shading stay as the AI made them.
function aiNeutral(im, base) {
  const n = 48, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true });
  const mean = (src) => { x.drawImage(src, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; } return m.map((v) => v / (n * n) + 4); };
  const a = mean(base), b = mean(im); let g = [a[0] / b[0], a[1] / b[1], a[2] / b[2]];
  const lum = (.3 * b[0] * g[0] + .59 * b[1] * g[1] + .11 * b[2] * g[2]) / (.3 * b[0] + .59 * b[1] + .11 * b[2]); g = g.map((v) => Math.min(1.5, Math.max(.6, v / lum)));
  AI.gain = g.map((v) => +v.toFixed(3));
  const o = document.createElement('canvas'); o.width = im.naturalWidth || im.width; o.height = im.naturalHeight || im.height; const ox = o.getContext('2d', { willReadFrequently: true }); ox.drawImage(im, 0, 0, o.width, o.height);
  const id = ox.getImageData(0, 0, o.width, o.height), d = id.data; for (let i = 0; i < d.length; i += 4) { d[i] = Math.min(255, d[i] * g[0]); d[i + 1] = Math.min(255, d[i + 1] * g[1]); d[i + 2] = Math.min(255, d[i + 2] * g[2]); }
  ox.putImageData(id, 0, 0); return o;
}
// "Login": the person enters an email on the first page; it names their own share of the AI allowance. It is kept on this phone only (never sent anywhere).
// It is a name tag, not a checked identity — nobody verifies the address.
const GID = window.PODM_APP ? '' : String(window.PODM_GID || ''); // Google sign-in client id; empty = plain e-mail name tag
const USER = { mail: '', g: false, sid: '' }; try { USER.mail = (localStorage.getItem('podm-user') || '').trim().toLowerCase(); USER.sid = localStorage.getItem('podm-sid') || ''; USER.g = !!USER.sid; } catch {}
const userOK = () => !!window.PODM_APP || (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(USER.mail) && (!GID || USER.g));
function userUI() { document.body.classList.toggle('needlogin', !userOK()); const w = $('whoMail'); if (w) w.textContent = USER.mail; if ($('who')) $('who').hidden = !USER.mail || !!window.PODM_APP; }
// Everyone shares one free daily allowance, so each phone gets its own small share of it: a few AI pictures a day (counted on the phone).
// The owner opens the page once with ?ailimit=0 (no limit on that phone) or ?ailimit=8 (another number); it is remembered there.
const CAP = (() => { const m = /[?&]ailimit=(\d+)/.exec(location.search); try { if (m) localStorage.setItem('podm-ai-max', m[1]); } catch {} let max = 5; try { const v = localStorage.getItem('podm-ai-max'); if (v != null && v !== '') max = +v; } catch {}
  const day = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const key = () => 'podm-ai-day:' + (USER.mail || '-'); const read = () => { try { const o = JSON.parse(localStorage.getItem(key()) || '{}'); return o.d === day() ? o.n | 0 : 0; } catch { return 0; } };
  const o = { max, used: read, left: () => (o.srv ? (o.max > 0 ? Math.max(0, o.srvLeft) : Infinity) : o.max > 0 ? Math.max(0, o.max - read()) : Infinity), add: () => { if (o.srv) return; try { localStorage.setItem(key(), JSON.stringify({ d: day(), n: read() + 1 })); } catch {} },
    srv: false, srvLeft: 0, set: (m, l) => { if (m == null) return; o.srv = true; o.max = +m; o.srvLeft = +l; try { localStorage.setItem('podm-cap', JSON.stringify({ d: new Date().toISOString().slice(0, 10), m: +m, l: +l })); } catch {} } }; // with Google sign-in the Worker counts per account; these are its last numbers
  if (GID) { o.srv = true; o.max = 5; o.srvLeft = 5; try { const c = JSON.parse(localStorage.getItem('podm-cap') || 'null'); if (c) { o.max = c.m; o.srvLeft = c.d === new Date().toISOString().slice(0, 10) ? c.l : c.m; } } catch {} }
  return o; })();
async function aiRun() {
  if (AI.busy || S.mode !== 'photo') return;
  if (AI.img) { AI.on = !AI.on; aiUI(); dirty = true; return; }
  if (CAP.left() <= 0) { AI.err = 'cap'; setHud(`${USER.mail || 'บัญชีนี้'} ใช้ AI ครบ ${CAP.max} รูปของวันนี้แล้ว · ${GID ? 'ใช้ได้ใหม่หลัง 07:00 น.' : 'พรุ่งนี้ใช้ได้ใหม่'} · รูปปกติใช้ได้ตามเดิม`); return; }
  AI.busy = true; AI.err = null; aiUI(); setHud('กำลังส่งรูปไปแต่งด้วย AI… ราว 5–10 วินาที'); const sig = aiSig2(), look0 = S.look, keep0 = { dx: S.drag.x, dy: S.drag.y }; for (const n of AIK) keep0[n] = S[n];
  try {
    AI.cap = true; try { draw(performance.now() / 1000); } finally { AI.cap = false; }
    const k = Math.min(1, 1184 / Math.max(S.W, S.H)), c = document.createElement('canvas'); c.width = Math.max(256, Math.round(S.W * k / 16) * 16); c.height = Math.max(256, Math.round(S.H * k / 16) * 16);
    c.getContext('2d').drawImage(out, 0, 0, c.width, c.height);
    let maskC = null; if (COMP.ok && lastCO) { try { maskC = document.createElement('canvas'); maskC.width = 448; maskC.height = Math.round(448 * S.H / S.W); maskC.getContext('2d', { willReadFrequently: true }).drawImage(COMP.draw({ ...lastCO, dbg: 1 }), 0, 0, maskC.width, maskC.height); } catch { maskC = null; } }
    let plate = null, paC = null; if (maskC) { try { const mk2 = (o) => { const q = document.createElement('canvas'); q.width = maskC.width; q.height = maskC.height; q.getContext('2d').drawImage(COMP.draw(o), 0, 0, q.width, q.height); return q; }; plate = mk2({ ...lastCO, alpha: 0, shK: 0 }); paC = mk2({ ...lastCO, dbg: 2 }); COMP.draw(lastCO); } catch { plate = paC = null; } } // the same photo without her, and where the person is
    dirty = true;
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', .92)), fd = new FormData(); fd.append('image', blob, 'a.jpg'); fd.append('width', c.width); fd.append('height', c.height); fd.append('e', S.pose); fd.append('m', PL.mode === 'selfie' ? 'selfie' : 'full'); const eng = S.engine === 'qwen' ? 'qwen' : 'flux'; fd.append('g', eng); if (USER.sid) fd.append('s', USER.sid); if (eng === 'qwen') fd.append('d', c.toDataURL('image/jpeg', .92)); // the second engine (Qwen, when its key is set in the Worker) takes the picture as text // each emote has its own instruction for the AI (expression + style)
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 60000);
    let j; try { const r = await fetch(AI.url, { method: 'POST', body: fd, signal: ctl.signal }); j = await r.json(); } finally { clearTimeout(to); }
    if (j && j.max != null) CAP.set(j.max, j.left);
    if (j && j.error === 'login') { gOut(); throw new Error('login'); }
    if (!j || !(j.image || j.url)) throw new Error((j && j.error) || 'no image');
    const im = new Image(); if (j.url) { im.crossOrigin = 'anonymous'; im.src = j.url; } else im.src = 'data:image/jpeg;base64,' + j.image; await im.decode();
    AI.engine = j.engine || 'flux'; CAP.add();
    if (S.mode !== 'photo' || aiSig2() !== sig) return;
    let pic = im; if (maskC) { const src = aiNeutral(im, c), r = aiCompose(src, c, maskC, plate, paC); AI.sim = +r.sim.toFixed(3); AI.area = +r.area.toFixed(3); if (r.area > .003 && r.sim < AI.minSim) throw new Error('redrawn'); pic = AI.full ? src : r.canvas; } // default: only the character is taken from the AI picture (same colour balance as the photo); people and background stay the real photo, pixel for pixel. ?ai=full = the AI's whole picture // default: the AI's whole picture (her, the light, the grade — one frame); ?ai=char keeps only her from it
    AI.img = pic; AI.on = true; AI.sig = sig; AI.look0 = look0; AI.keep = keep0; AI.gc = null; setHud(eng === 'qwen' && AI.engine !== 'qwen' ? 'ยังไม่ได้ใส่คีย์ Qwen ใน Worker · รูปนี้แต่งด้วย FLUX แทน' : `แต่งด้วย AI แล้ว (${AI.engine === 'qwen' ? 'Qwen' : 'FLUX'}) · แตะปุ่มเดิมเพื่อเทียบกับต้นฉบับ` + (CAP.max > 0 ? ` · วันนี้เหลือ ${CAP.left()} รูป` : ''));
  } catch (e) { AI.err = String(e && e.message || e).slice(0, 160); setHud(AI.err === 'login' ? 'ต้องลงชื่อเข้าใช้ด้วย Google ใหม่อีกครั้ง' : AI.err === 'cap' ? `${USER.mail || 'บัญชีนี้'} ใช้ AI ครบ ${CAP.max} รูปของวันนี้แล้ว · ใช้ได้ใหม่หลัง 07:00 น. · รูปปกติใช้ได้ตามเดิม` : AI.err === 'redrawn' ? 'AI วาดน้องเพี้ยนไป เลยไม่ใช้ผลนี้ · กดอีกครั้งได้' : /quota|limit|allocation|neuron|429|4006/i.test(AI.err) ? 'โควต้า AI ฟรีของวันนี้หมดแล้ว · ใช้รูปปกติได้เลย' : 'แต่งด้วย AI ไม่สำเร็จ ลองอีกครั้งได้'); }
  finally { AI.busy = false; aiUI(); dirty = true; }
}
// learned colour match: what the network needs to see — the plain composite (nothing of ours applied) and where she is visible, 256×256
let lastCO = null; const mkC = document.createElement('canvas'); mkC.width = mkC.height = 256; const mkx = mkC.getContext('2d', { willReadFrequently: true });
function mklInput() {
  if (!COMP.ok || !lastCO) return null;
  const raw = { ...lastCO, hK: 0, wK: 0, look: null, grain: 0, haze: 0, sat: 1, shK: 0, mkl: null, alpha: 1, dbg: 0 };
  mkx.drawImage(COMP.draw(raw), 0, 0, 256, 256); const a = mkx.getImageData(0, 0, 256, 256).data;
  mkx.drawImage(COMP.draw({ ...raw, dbg: 1 }), 0, 0, 256, 256); const m = mkx.getImageData(0, 0, 256, 256).data;
  const N = 65536, x = new Float32Array(4 * N); let vis = 0;
  for (let i = 0; i < N; i++) { x[i] = a[4 * i] / 255; x[N + i] = a[4 * i + 1] / 255; x[2 * N + i] = a[4 * i + 2] / 255; const v = m[4 * i] > 127 ? 1 : 0; x[3 * N + i] = v; vis += v; }
  return { x, vis: vis / N };
}
// the network: loaded once (first time ≈ 20 MB, then from the browser's cache), asked once per finished photo, answer eased in
const MKL = { mod: null, dead: false, busy: false, sig: null, n: 0, ms: 0, told: false };
const mklOff = () => MKL.dead || !S.ai || window.PODM_APP || !window.DecompressionStream || (navigator.connection && navigator.connection.saveData);
function mklLoad() { if (mklOff()) return null; return MKL.mod ||= import('./lrt/mkl.js').then(async (m) => { await m.load(); return m; }).catch((e) => { MKL.dead = true; MKL.err = String(e).slice(0, 120); return null; }); }
async function mklKick() {
  if (MKL.busy || mklOff() || S.mode !== 'photo' || !rig.visible || PL.alpha < .99) return;
  const inp = mklInput(); if (!inp || inp.vis < .004) return;
  const N0 = 65536, sig = [inp.vis * 3, 0, 0, 0, 0, 0, 0]; let nc = 0, nb = 0; // what she and the scene look like, coarsely: same photo, same placement → nothing new to ask
  for (let i = 0; i < N0; i += 7) { const on = inp.x[3 * N0 + i] > .5, o = on ? 1 : 4; on ? nc++ : nb++; sig[o] += inp.x[i]; sig[o + 1] += inp.x[N0 + i]; sig[o + 2] += inp.x[2 * N0 + i]; }
  for (let k = 1; k < 7; k++) sig[k] /= Math.max(1, k < 4 ? nc : nb);
  if (MKL.sig && sig.every((v, k) => Math.abs(v - MKL.sig[k]) < .015)) return;
  MKL.busy = true;
  try {
    if (!MKL.mod && !MKL.told) { MKL.told = true; setHud('กำลังโหลดตัวเกลี่ยสี AI (ครั้งแรกครั้งเดียว)…'); }
    const m = await mklLoad(); if (!m) return;
    // ask four times — as is, mirrored, upside down, both (the network was trained on all of these) — and average: one answer alone wobbles with tiny changes in the picture
    const N = 65536, t0 = performance.now(), r = { T: new Array(9).fill(0), S: [0, 0, 0] };
    for (let v = 0; v < 4; v++) {
      const x = new Float32Array(4 * N), fx = v & 1, fy = v & 2;
      for (let y = 0; y < 256; y++) for (let c = 0, row = (fy ? 255 - y : y) * 256; c < 256; c++) { const i = y * 256 + c, j = row + (fx ? 255 - c : c); x[i] = inp.x[j] * 255; x[N + i] = inp.x[N + j] * 255; x[2 * N + i] = inp.x[2 * N + j] * 255; x[3 * N + i] = inp.x[3 * N + j] * 255; }
      const o = await m.predict(x); for (let k = 0; k < 9; k++) r.T[k] += o.T[k] / 4; for (let k = 0; k < 3; k++) r.S[k] += o.S[k] / 4;
    }
    MKL.ms = Math.round(performance.now() - t0); MKL.n++; MKL.raw = r;
    // keep the answer sane: a colour matrix near identity, no wild casts (she must stay herself)
    const T = r.T.map((v, i) => { const d = i % 4 === 0; return Math.min(d ? 1.6 : .3, Math.max(d ? .55 : -.3, v)); }), Sh = r.S.map((v) => Math.min(.14, Math.max(-.14, v)));
    if (S.mode === 'photo') { HARM.mkl = { T, S: Sh, k: HARM.mkl ? HARM.mkl.k : 0 }; MKL.sig = sig; dirty = true; }
  } catch (e) { MKL.dead = true; MKL.err = String(e).slice(0, 120); } finally { MKL.busy = false; }
}
const HARM = { mkl: null, statK: .4, ok: false, hM: [0, 0, 0], hS: [0, 0, 0], cM: [0, 0, 0], cS: [0, 0, 0], eG: 1, gS: [1, 1, 1], skin: false, noise: 0, blurC: document.createElement('canvas'), blurDirty: true, t: 0 };
const hmC = document.createElement('canvas'), hmx = hmC.getContext('2d', { willReadFrequently: true });
const hfC = document.createElement('canvas'), hfx = hfC.getContext('2d', { willReadFrequently: true });
function ycc(r, g, b) { return [.299 * r + .587 * g + .114 * b, -.1687 * r - .3313 * g + .5 * b, .5 * r - .4187 * g - .0813 * b]; }
function statsOf(list) { const n = list.length / 3, m = [0, 0, 0], v = [0, 0, 0]; if (!n) return null;
  for (let i = 0; i < list.length; i += 3) for (let k = 0; k < 3; k++) m[k] += list[i + k];
  for (let k = 0; k < 3; k++) m[k] /= n;
  for (let i = 0; i < list.length; i += 3) for (let k = 0; k < 3; k++) v[k] += (list[i + k] - m[k]) ** 2;
  return { m, s: v.map((x) => Math.sqrt(x / n)) }; }
function measureHarmony(charCanvas) { // call right after renderer.render (same task, so the WebGL canvas still holds the frame)
  const w = 96, h = Math.max(24, Math.round(96 * S.H / S.W));
  hmC.width = w; hmC.height = h; hmx.clearRect(0, 0, w, h); hmx.drawImage(charCanvas, 0, 0, w, h);
  syncFrame(); hfC.width = w; hfC.height = h; hfx.drawImage(frame, 0, 0, w, h);
  const cd = hmx.getImageData(0, 0, w, h).data, fd = hfx.getImageData(0, 0, w, h).data;
  let x0 = w, x1 = -1, y0 = h, y1 = -1; const ch = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (cd[i + 3] > 200) { ch.push(...ycc(cd[i] / 255, cd[i + 1] / 255, cd[i + 2] / 255)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  if (ch.length < 30) { HARM.ok = false; return; }
  const bw = x1 - x0, bh = y1 - y0, ex0 = Math.max(0, x0 - bw * .8), ex1 = Math.min(w - 1, x1 + bw * .8), ey0 = Math.max(0, y0 - bh * .3), ey1 = Math.min(h - 1, y1 + bh * .3);
  const loc = [], glo = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (cd[i + 3] > 20) continue;
    const v = ycc(fd[i] / 255, fd[i + 1] / 255, fd[i + 2] / 255); glo.push(...v); if (x >= ex0 && x <= ex1 && y >= ey0 && y <= ey1) loc.push(...v); }
  const C = statsOf(ch), G = statsOf(glo), Lc = statsOf(loc.length > 60 ? loc : glo);
  if (!C || !G) { HARM.ok = false; return; }
  HARM.cM = C.m; HARM.cS = C.s;
  // skin ↔ skin: her face/arms vs your cheeks, both lit by the same light
  HARM.skin = false; HARM.eG = 1; HARM.gS = [1, 1, 1];
  const cs = [0, 0, 0]; let ncs = 0;
  for (let i = 0; i < cd.length; i += 4) { if (cd[i + 3] < 220) continue; const r = cd[i] / 255, g = cd[i + 1] / 255, b = cd[i + 2] / 255, Y = .299 * r + .587 * g + .114 * b, Cr = .5 * r - .4187 * g - .0813 * b;
    if (Y > .42 && Cr > .012 && Cr < .12) { cs[0] += r; cs[1] += g; cs[2] += b; ncs++; } }
  const lmv = (i) => S.lm && S.lm[i] && (S.lm[i].visibility ?? 1) > .5;
  if (ncs > 6 && [2, 5, 9, 10].every(lmv)) {
    const ps = [0, 0, 0]; let nps = 0;
    for (const [e, mo] of [[2, 9], [5, 10]]) {
      const cx = (S.lm[e].x + (S.lm[mo].x - S.lm[e].x) * .55) * w, cy = (S.lm[e].y + (S.lm[mo].y - S.lm[e].y) * .55) * h;
      const rad = Math.max(1, Math.round(Math.abs(S.lm[2].x - S.lm[5].x) * w * .18));
      for (let yy = Math.round(cy) - rad; yy <= Math.round(cy) + rad; yy++) for (let xx = Math.round(cx) - rad; xx <= Math.round(cx) + rad; xx++) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const i = (yy * w + xx) * 4; if (cd[i + 3] > 20) continue;
        ps[0] += fd[i] / 255; ps[1] += fd[i + 1] / 255; ps[2] += fd[i + 2] / 255; nps++; }
    }
    if (nps > 3) {
      const P = ps.map((v) => v / nps), Cc = cs.map((v) => v / ncs), Yp = .299 * P[0] + .587 * P[1] + .114 * P[2], Yc = .299 * Cc[0] + .587 * Cc[1] + .114 * Cc[2];
      if (Yp > .08) {
        HARM.eG = Math.min(1.1, Math.max(.48, Yp * 1.04 / Yc));
        HARM.gS = P.map((v, k) => Math.min(1.3, Math.max(.8, (v / Yp) / (Cc[k] / Yc))));
        HARM.skin = true;
      }
    }
  }
  HARM.hM = Lc.m.map((v, k) => .65 * v + .35 * G.m[k]); HARM.hS = Lc.s.map((v, k) => .65 * v + .35 * G.s[k]);
  const bc = HARM.blurC, bw2 = 40, bh2 = Math.max(12, Math.round(40 * S.H / S.W)); bc.width = bw2; bc.height = bh2;
  const bx = bc.getContext('2d'); bx.filter = 'blur(2px)'; bx.drawImage(frame, -2, -2, bw2 + 4, bh2 + 4); bx.filter = 'none'; HARM.blurDirty = true;
  HARM.ok = true; HARM.t = performance.now();
}
function measureNoise() { // the photo's grain: robust spread of (pixel − local mean) in a centre crop
  const n = 160, sx = Math.max(0, S.W / 2 - n / 2), sy = Math.max(0, S.H / 2 - n / 2);
  hfC.width = n; hfC.height = n; hfx.drawImage(srcC.width ? srcC : frame, sx * (srcC.width ? srcC.width / S.W : 1), sy * (srcC.width ? srcC.height / S.H : 1), n, n, 0, 0, n, n);
  const d = hfx.getImageData(0, 0, n, n).data, Y = new Float32Array(n * n), r = [];
  for (let i = 0; i < n * n; i++) Y[i] = (.299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]) / 255;
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const i = y * n + x; r.push(Math.abs(Y[i] - (Y[i - 1] + Y[i + 1] + Y[i - n] + Y[i + n]) / 4)); }
  r.sort((a, b) => a - b); const mad = r[Math.floor(r.length * .5)];
  HARM.noise = Math.min(.03, mad * 1.25); // ≈ per-pixel σ
}

// ---------------- download progress (MediaPipe + model) ----------------
const SIZES = { 'podm_f.glb': 657800, 'podm_b.glb': 1100000, 'podm_b2.glb': 1206608, 'podm_b3.glb': 1206000, 'pose_solution_packed_assets.data': 2962288, 'pose_solution_simd_wasm_bin.wasm': 6104372,
  'pose_solution_wasm_bin.wasm': 5994571, 'pose_landmark_full.tflite': 6440512 };
const got = {}; let expect = [String(window.PODM_MODEL || 'podm_f.glb').split('/').pop()]; let loading = true;
const keyOf = (u) => Object.keys(SIZES).find((k) => String(u).includes(k));
function bump(u, n) {
  const k = keyOf(u); if (!k) return; got[k] = n; if (!expect.includes(k)) expect.push(k);
  if (!loading) return;
  const tot = expect.reduce((a, k) => a + SIZES[k], 0), g = expect.reduce((a, k) => a + Math.min(got[k] || 0, SIZES[k]), 0);
  setHud(`กำลังโหลด ${(g / 1e6).toFixed(1)} / ${(tot / 1e6).toFixed(1)} MB`);
}
const _fetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : (input && input.url) || '';
  const res = await _fetch(input, init);
  if (!keyOf(url) || !res.body) return res;
  try {
    const reader = res.body.getReader(); let n = 0;
    const body = new ReadableStream({ async pull(c) { const { done, value } = await reader.read(); if (done) { c.close(); return; } n += value.byteLength; bump(url, n); c.enqueue(value); } });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  } catch { return res; }
};
const _open = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (m, u, ...r) { if (keyOf(u)) this.addEventListener('progress', (e) => bump(u, e.loaded)); return _open.call(this, m, u, ...r); };

// ---------------- three.js ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping; // keeps skin its own colour in bright light (the filmic curve bleached it toward white — the 'ghost' look)
 renderer.toneMappingExposure = 1.05; renderer.setClearColor(0, 0);
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const hemi = new THREE.HemisphereLight(0xffffff, 0x7d7369, 1.1); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 1.7); scene.add(key, key.target);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0006; key.shadow.normalBias = .028; key.shadow.radius = 5;
{ const c = key.shadow.camera; c.left = -2.2; c.right = 2.2; c.top = 2.4; c.bottom = -1.8; c.near = .3; c.far = 9; c.updateProjectionMatrix(); }
const rimL = new THREE.DirectionalLight(0xffffff, 0); scene.add(rimL, rimL.target); // back light (sunset / back-lit / neon)
const LRIG = createRig(), DEV = device();
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
const rig = new THREE.Group(); scene.add(rig);
const blob = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(.55, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, toneMapped: false, opacity: .55 }));
shadow.rotation.x = -Math.PI / 2; shadow.scale.set(.72, .42, 1); shadow.position.y = .003; rig.add(shadow);
// the ground under her catches her real shadow (direction and length follow the light); the soft blob above stays as the dark contact right under the shoes
const catcher = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: .4, depthWrite: false }));
catcher.rotation.x = -Math.PI / 2; catcher.position.y = .0015; catcher.receiveShadow = true; rig.add(catcher);

let model = null; const bones = {}, rest = {};
const modelReady = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(window.PODM_MODEL || 'model/podm_f.glb').then((g) => {
  model = g.scene;
  model.traverse((o) => {
    if (o.isMesh) { o.frustumCulled = false; if (/Eye_/.test(o.material.name)) o.material.roughness = .06; }
    if (o.isBone) { bones[o.name] = o; rest[o.name] = o.quaternion.clone(); }
  });
  rig.add(model); initRig(); initFace();
  if (TEX_MODEL) model.traverse((o) => { if (o.isMesh && /PODM_Body/.test(o.material.name || '') && o.material.map) { const m = o.material; m.emissive.set(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = .16; m.roughness = .62; } }); // skin that glows a little from inside (soft, never muddy in the shade)
  model.traverse((o) => { if (!o.isMesh) return; const n = o.material.name || ''; o.receiveShadow = true; o.castShadow = !/Eye_|Liner|Eyelashes|Mouth/.test(n); });
});

// --- bone helpers (directions in model space: +x = character's left = image right, +y up, +z toward camera)
const V3 = THREE.Vector3;
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3();
const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const FING = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'];
const curlAx = {}, spreadAx = {}, palmAx = {};
function initRig() {
  model.updateMatrixWorld(true);
  const mq = model.getWorldQuaternion(new THREE.Quaternion()).invert();
  const local = (name, w) => { const q = bones[name].getWorldQuaternion(new THREE.Quaternion()).premultiply(mq).invert(); return w.clone().applyQuaternion(q); };
  for (const side of ['Left', 'Right']) {
    palmAx[side] = local(side + 'Hand', new V3(0, 0, 1));
    for (const f of FING) for (const i of [1, 2]) {
      const n = `${side}Hand${f}${i}`; if (!bones[n]) continue;
      curlAx[n] = local(n, f === 'Thumb' ? new V3(1, 0, -.35).normalize() : new V3(0, side === 'Left' ? -1 : 1, 0));
      spreadAx[n] = local(n, new V3(0, 0, side === 'Left' ? 1 : -1));
    }
  }
}
function applyWorldDelta(b, dq) { b.parent.getWorldQuaternion(_q2); _q3.copy(_q2).invert().multiply(dq).multiply(_q2); b.quaternion.premultiply(_q3); b.updateWorldMatrix(false, true); }
const toWorldDir = (d) => { model.getWorldQuaternion(_q0); return _c.set(d[0], d[1], d[2]).normalize().applyQuaternion(_q0); };
function aimW(name, child, dirW) { const b = bones[name]; b.getWorldPosition(_a); bones[child].getWorldPosition(_b); applyWorldDelta(b, _q1.setFromUnitVectors(_b.sub(_a).normalize(), _d.copy(dirW).normalize())); }
const aim = (name, child, dir) => aimW(name, child, toWorldDir(dir).clone());
function twist(name, child, ang) { const b = bones[name]; b.getWorldPosition(_a); bones[child].getWorldPosition(_b); applyWorldDelta(b, _q1.setFromAxisAngle(_b.sub(_a).normalize(), ang)); }
function rotM(name, axis, ang) { applyWorldDelta(bones[name], _q1.setFromAxisAngle(toWorldDir(axis).clone(), ang)); }
function curl(n, ang) { if (curlAx[n]) bones[n].quaternion.multiply(_q1.setFromAxisAngle(curlAx[n], ang)); }
function spread(n, ang) { if (spreadAx[n]) bones[n].quaternion.multiply(_q1.setFromAxisAngle(spreadAx[n], ang)); }
const HANDS = {
  open: {}, soft: { Index: [.25, .2], Middle: [.3, .25], Ring: [.35, .3], Pinky: [.4, .3], Thumb: [.15, .1] },
  peace: { Index: [0, 0, .14], Middle: [0, 0, -.12], Ring: [1.5, 1.4], Pinky: [1.5, 1.4], Thumb: [.75, .8] },
  rest: { Index: [.45, .4], Middle: [.5, .45], Ring: [.55, .5], Pinky: [.6, .5], Thumb: [.25, .2] },
  thumb: { Index: [1.5, 1.5], Middle: [1.55, 1.5], Ring: [1.55, 1.5], Pinky: [1.55, 1.5], Thumb: [0, 0] },
};
function handShape(side, shape) {
  const h = HANDS[shape] || {}; for (const f in h) { const [c1, c2, sp] = h[f]; if (sp) spread(`${side}Hand${f}1`, sp); curl(`${side}Hand${f}1`, c1); curl(`${side}Hand${f}2`, c2); }
  bones[side + 'Hand'].updateWorldMatrix(false, true);
}
// two-bone IK: put the wrist at targetW, elbow bending toward poleW
function ik(side, targetW, poleW) {
  const S0 = bones[side + 'Arm'].getWorldPosition(new V3()), E0 = bones[side + 'ForeArm'].getWorldPosition(new V3()), W0 = bones[side + 'Hand'].getWorldPosition(new V3());
  const la = S0.distanceTo(E0), lb = E0.distanceTo(W0), T = targetW.clone(), u = T.clone().sub(S0); let dist = u.length(); u.normalize();
  dist = Math.min(dist, (la + lb) * .995); dist = Math.max(dist, Math.abs(la - lb) + 1e-3);
  const A = Math.acos(THREE.MathUtils.clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1));
  const v = poleW.clone().sub(u.clone().multiplyScalar(poleW.dot(u))); if (v.lengthSq() < 1e-6) v.set(0, -1, 0); v.normalize();
  const E = S0.clone().add(u.clone().multiplyScalar(la * Math.cos(A))).add(v.multiplyScalar(la * Math.sin(A)));
  aimW(side + 'Arm', side + 'ForeArm', E.clone().sub(S0));
  const Wp = S0.clone().add(u.multiplyScalar(dist));
  aimW(side + 'ForeArm', side + 'Hand', Wp.sub(bones[side + 'ForeArm'].getWorldPosition(new V3())));
}
// turn the palm toward a world direction by twisting the forearm
function palmTo(side, dirW) {
  const fa = bones[side + 'ForeArm'], h = bones[side + 'Hand'];
  const ax = h.getWorldPosition(new V3()).sub(fa.getWorldPosition(new V3())).normalize();
  const n = palmAx[side].clone().applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion()));
  const p1 = n.sub(ax.clone().multiplyScalar(n.dot(ax))), p2 = dirW.clone().sub(ax.clone().multiplyScalar(dirW.dot(ax)));
  if (p1.lengthSq() < 1e-6 || p2.lengthSq() < 1e-6) return;
  p1.normalize(); p2.normalize(); const ang = Math.atan2(ax.dot(p1.clone().cross(p2)), p1.dot(p2));
  applyWorldDelta(fa, _q1.setFromAxisAngle(ax, ang));
}
const headW = (off) => { const p = bones.Head.getWorldPosition(new V3()); model.getWorldQuaternion(_q0); return p.add(new V3(...off).multiplyScalar(rig.scale.x).applyQuaternion(_q0)); };

const REL = { L: [[.22, -1, .08], [.12, -1, .18]], R: [[-.22, -1, .08], [-.12, -1, .18]] };
const lmVis = (i) => { const p = S.lm && S.lm[i]; if (!p) return false; const v = S.vis ? S.vis[i] : (p.visibility ?? 1) > .55; return v && p.x > -.02 && p.x < 1.02 && p.y > -.02 && p.y < 1.0; };
function armFromLm(sh, el, wr) {
  if (!lmVis(sh) || !lmVis(el)) return null;
  const P = (i) => S.lm[i];
  const ux = (P(el).x - P(sh).x) * S.W, uy = -(P(el).y - P(sh).y) * S.H, ul = Math.hypot(ux, uy) || 1;
  let fx = ux, fy = uy;
  if (lmVis(wr)) { fx = (P(wr).x - P(el).x) * S.W; fy = -(P(wr).y - P(el).y) * S.H; }
  const fl = Math.hypot(fx, fy) || 1;
  return [[ux / ul, uy / ul, .15], [fx / fl, fy / fl, .15]];
}
const sideName = (sgn) => (sgn > 0 ? 'Left' : 'Right'); // +x = character's left
function relaxedArm(side) { const sg = side === 'Left' ? 1 : -1; aim(side + 'Arm', side + 'ForeArm', [.22 * sg, -1, .08]); aim(side + 'ForeArm', side + 'Hand', [.12 * sg, -1, .18]); twist(side + 'ForeArm', side + 'Hand', 1.2 * sg); handShape(side, 'rest'); }
// The stand: weight on the leg next to you, the other leg pointed out in front (toe to the ground, heel up), both hands down by her sides, head tipped a little your way.
const _qf = new THREE.Quaternion();
function standPose(o) {
  const O = sideName(o), I = sideName(-o), P = window.__stand || {};
  const fq = {}; for (const s of ['Left', 'Right']) fq[s] = bones[s + 'Foot'].getWorldQuaternion(new THREE.Quaternion());
  aim(I + 'UpLeg', I + 'Leg', P.a || [-o * .03, -1, 0]); aim(I + 'Leg', I + 'Foot', P.b || [-o * .03, -1, 0]);
  aim(O + 'UpLeg', O + 'Leg', P.c || [o * .15, -1, .13]); aim(O + 'Leg', O + 'Foot', P.d || [o * .11, -1, .03]);
  for (const s of ['Left', 'Right']) { const f = bones[s + 'Foot']; f.getWorldQuaternion(_qf); applyWorldDelta(f, fq[s].clone().multiply(_qf.invert())); } // soles level again
  rotM(O + 'Foot', [0, 1, 0], o * (P.y ?? .35)); rotM(O + 'Foot', [1, 0, 0], P.t ?? .42);                                                          // the pointed foot: turned out a little, toe down
  rotM('Spine', [0, 0, 1], -o * .02); rotM('Spine1', [0, 0, 1], o * .035); rotM('Head', [0, 0, 1], o * .06); rotM('Head', [0, 1, 0], -o * .07);
  for (const s of ['Left', 'Right']) { const sg = s === 'Left' ? 1 : -1; aim(s + 'Arm', s + 'ForeArm', [sg * .17, -1, .04]); twist(s + 'Arm', s + 'ForeArm', (P.u ?? 1.0) * sg); aim(s + 'ForeArm', s + 'Hand', [sg * .10, -1, .2]); twist(s + 'ForeArm', s + 'Hand', (P.w ?? 1.1) * sg); handShape(s, 'rest'); } // the turn of the hand is shared by upper arm and forearm, so the elbow does not pinch
}
function peaceArm(side) {
  const o = side === 'Left' ? 1 : -1;
  ik(side, headW([o * .17, -.04, .1]), toWorldDir([o, -1.1, -.2]).clone());
  palmTo(side, toWorldDir([0, 0, 1]).clone());
  aim(side + 'Hand', side + 'HandMiddle1', [o * .05, 1, .12]);
  handShape(side, 'peace');
}
function thumbArm(side) { // a thumbs-up held in front of her shoulder: knuckles toward her middle, palm toward herself, thumb to the sky
  const o = side === 'Left' ? 1 : -1;
  const close = PL.mode === 'selfie'; // close up only her head is in the picture: bring the thumb up beside her chin so it is in the frame
  ik(side, headW(close ? [o * .19, -.02, .1] : [o * .3, -.2, .3]), toWorldDir([o, -1, -.25]).clone());
  aim(side + 'Hand', side + 'HandMiddle1', [-o, .12, .1]);
  palmTo(side, toWorldDir([0, 0, -1]).clone());
  handShape(side, 'thumb');
}
function highArm(side) { // arm thrown up and out, open hand: "we did it!"
  const o = side === 'Left' ? 1 : -1;
  if (PL.mode === 'selfie') { ik(side, headW([o * .19, .0, .1]), toWorldDir([o, -1.1, -.2]).clone()); palmTo(side, toWorldDir([0, 0, 1]).clone()); aim(side + 'Hand', side + 'HandMiddle1', [o * .08, 1, .1]); handShape(side, 'open'); return; } // close up: an open hand waving beside her face
  aim(side + 'Arm', side + 'ForeArm', [o * .8, .7, .1]); aim(side + 'ForeArm', side + 'Hand', [o * .45, 1, .12]); handShape(side, 'open');
}
function hugArm(side) {
  const o = side === 'Left' ? 1 : -1; let T = PL.hugT;
  if (!T) T = rig.localToWorld(new V3(o * .55, 1.0, -.12));
  const sh = bones[side + 'Arm'].getWorldPosition(new V3()), reach = sh.distanceTo(bones[side + 'ForeArm'].getWorldPosition(new V3())) + bones[side + 'ForeArm'].getWorldPosition(new V3()).distanceTo(bones[side + 'Hand'].getWorldPosition(new V3()));
  if (sh.distanceTo(T) > reach * 1.15) { PL.reveal = false; relaxedArm(side); return; } // too far to reach you: keep the arm natural
  const cap = sh.y - .03 * rig.scale.x; if (T.y > cap) T = T.clone().setY(cap); // never lift the hand over her own face
  ik(side, T, toWorldDir([o * .2, -1, -.7]).clone());
  if (PL.reveal) PL.reveal = bones[side + 'Hand'].getWorldPosition(new V3()).distanceTo(T) < (PL.revealA > .5 ? .08 : .05) * rig.scale.x; // only if her arm really reaches (with hysteresis)
  if (PL.reveal) { // hand resting on top of your shoulder, fingers draping toward the camera
    aim(side + 'Hand', side + 'HandMiddle1', [o * .3, -.55, .75]);
    palmTo(side, toWorldDir([0, -1, 0]).clone()); handShape(side, 'soft');
  } else handShape(side, 'soft');
  PL.revealBone = side + 'HandMiddle1';
}
function applyPoseRaw(name, t, outerSg, tilt) {
  for (const k in bones) bones[k].quaternion.copy(rest[k]);
  model.updateMatrixWorld(true);
  const outer = sideName(outerSg), inner = sideName(-outerSg);
  // lean toward the runner
  if (name !== 'relaxed') { rotM('Spine1', [0, 0, 1], tilt * .5); rotM('Head', [0, 0, 1], tilt); moodBody(t); } // standing still: upright, no lean, no mood posture
  if (name === 'relaxed') { /* exactly the pose of the character file (arms out): no bone is turned, so nothing can deform */ }
  else if (name === 'wave') { relaxedArm(inner); aim(outer + 'Arm', outer + 'ForeArm', [outerSg, .35, .15]); aim(outer + 'ForeArm', outer + 'Hand', [outerSg * .25, 1, .15]); handShape(outer, 'open'); }
  else if (name === 'peace') { relaxedArm(inner); peaceArm(outer); }
  else if (name === 'hug') { hugArm(inner); aim(outer + 'Arm', outer + 'ForeArm', [outerSg, .35, .15]); aim(outer + 'ForeArm', outer + 'Hand', [outerSg * .25, 1, .15]); }
  else if (name === 'hugpeace') { hugArm(inner); peaceArm(outer); }
  else if (name === 'hugthumb') { hugArm(inner); thumbArm(outer); }
  else if (name === 'hugwave') { hugArm(inner); highArm(outer); }
  else if (name === 'thumb') { relaxedArm(inner); thumbArm(outer); }
  else if (name === 'cheer') { aim('LeftArm', 'LeftForeArm', [.55, 1, .05]); aim('LeftForeArm', 'LeftHand', [.25, 1, .05]); aim('RightArm', 'RightForeArm', [-.55, 1, .05]); aim('RightForeArm', 'RightHand', [-.25, 1, .05]); handShape('Left', 'peace'); handShape('Right', 'peace'); }
  else if (name === 'hips') { aim('LeftArm', 'LeftForeArm', [.7, -.75, -.05]); aim('LeftForeArm', 'LeftHand', [-.55, -.55, .35]); aim('RightArm', 'RightForeArm', [-.7, -.75, -.05]); aim('RightForeArm', 'RightHand', [.55, -.55, .35]); handShape('Left', 'rest'); handShape('Right', 'rest'); }
  else if (name === 'mirror') {
    let L = null, R = null;
    if (S.lm) { const a = armFromLm(11, 13, 15), b = armFromLm(12, 14, 16), aRight = S.lm[11].x > S.lm[12].x; L = aRight ? a : b; R = aRight ? b : a; }
    if (L) { aim('LeftArm', 'LeftForeArm', L[0]); aim('LeftForeArm', 'LeftHand', L[1]); handShape('Left', 'soft'); } else relaxedArm('Left');
    if (R) { aim('RightArm', 'RightForeArm', R[0]); aim('RightForeArm', 'RightHand', R[1]); handShape('Right', 'soft'); } else relaxedArm('Right');
  }
}
const BLEND = []; let QA = null, QB = null;
function snap() { const o = {}; for (const k in bones) o[k] = bones[k].quaternion.clone(); return o; }
function applyPose(t, side, tilt, blend) {
  const outerSg = side === 'right' ? 1 : -1; // outer arm = away from the runner
  let name = gestureName() || S.pose;
  if (S.mode === 'idle' && name === 'hug') name = 'wave';
  if (S.mode === 'idle' && name === 'hugpeace') name = 'peace';
  if (S.mode === 'idle' && name === 'hugthumb') name = 'thumb';
  if (S.mode === 'idle' && name === 'hugwave') name = 'wave';
  if (blend < 1) { applyPoseRaw('relaxed', t, outerSg, 0); QA = snap(); }
  applyPoseRaw(name, t, outerSg, tilt);
  if (blend < 1) { const e = blend * blend * (3 - 2 * blend); for (const k in bones) bones[k].quaternion.slerpQuaternions(QA[k], bones[k].quaternion.clone(), e); model.updateMatrixWorld(true); }
  if (!REDUCED && name !== 'relaxed') {
    if (name === 'wave' || name === 'hug') { const sg = name === 'wave' ? outerSg : outerSg; rotM(sideName(sg) + 'ForeArm', [0, 0, 1], sg * Math.sin(t * 2 * Math.PI * 1.5) * .38 * blend); }
    rotM('Head', [0, 0, 1], Math.sin(t * 1.3) * .02); rotM('Spine1', [1, 0, 0], Math.sin(t * 2.2) * .012);
    // alive: breathing, a slow weight shift, and glances at you between looks at the camera
    rotM('Spine', [1, 0, 0], Math.sin(t * 1.7) * .01); rotM('Hips', [0, 0, 1], Math.sin(t * .55) * .012);
    const g = glance(t), toYou = side === 'right' ? 1 : -1;
    rotM('Head', [0, 1, 0], -toYou * .3 * g * LOOK_SIGN); rotM('Head', [1, 0, 0], -.05 * g);
    if (FACE.rig && FACE.rig.look) FACE.rig.look(-toYou * g * EYE_SIGN + Math.sin(t * .9) * .03 * (1 - g), .1 * g);
  } else if (FACE.rig && FACE.rig.look) FACE.rig.look(0, 0);
}
const LOOK_SIGN = 1, EYE_SIGN = 1;
const GL = { next: 3, t0: -10, dur: 1.3, force: null };
function glance(t) { // 0 = at the camera, 1 = at you. Live only; a photo always looks at the camera.
  if (GL.force != null) return GL.force;
  if (S.mode !== 'live' || !S.lm) return 0;
  if (t > GL.next) { GL.t0 = t; GL.dur = 1 + Math.random() * .9; GL.next = t + GL.dur + 3 + Math.random() * 4; }
  const k = (t - GL.t0) / GL.dur; if (k < 0 || k > 1) return 0;
  const e = Math.min(1, k / .22, (1 - k) / .22); return e * e * (3 - 2 * e);
}

// ---------------- mood from the run + gestures from you ----------------
function runStats() {
  const km = parseFloat(String(S.km).replace(',', '.')) || 0, p = String(S.time).split(':').map(Number);
  const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : (p[0] || 0) * 60 + (p[1] || 0);
  return { km, sec, pace: km > 0 && sec > 0 ? sec / km : 0 };
}
function runMood() { // how she feels about your run
  const r = runStats();
  if (S.pb) return ['joy', 'สถิติใหม่!'];
  if (r.km >= 10 || r.sec >= 3600) return ['tired', 'วิ่งไกล/นานมาก น้องเหนื่อยด้วย'];
  if (r.pace > 0 && r.pace <= 330) return ['joy', 'เพซเร็วมาก'];
  if (r.km > 0 && r.km < 1) return ['normal', 'วิ่งสั้นๆ'];
  return ['smile', 'วิ่งจบแล้ว'];
}
// each emote brings its own face: the two-finger one smiles, the thumbs-up and the big wave laugh with a wink (unless another face was chosen by hand)
const POSE_FACE = { hugthumb: 'joy', hugwave: 'joy' };
const curMood = () => (S.mood === 'auto' ? runMood()[0] : S.mood === 'smile' && POSE_FACE[S.pose] ? POSE_FACE[S.pose] : S.mood);
const winkNow = () => false; // (the wink is parked: a held-shut lid breaks the liner on this rig — needs a closed-eye shape in the model first)
// what your arms are doing → the pose she copies (hands up = cheer, one hand up = wave, hands on hips = hips)
const GEST = { cur: null, cand: null, t: 0 };
function readGesture(lm) {
  const v = (i) => lm && lm[i] && (lm[i].visibility ?? 1) > .6;
  if (!lm || !v(0) || !(v(11) || v(12))) return null;
  const shY = v(11) && v(12) ? (lm[11].y + lm[12].y) / 2 : v(11) ? lm[11].y : lm[12].y, noseY = lm[0].y, head = Math.max(.03, shY - noseY);
  const up = (w) => v(w) && lm[w].y < noseY - head * .25, mid = (w) => v(w) && lm[w].y < shY - head * .15;
  if (up(15) && up(16)) return 'cheer';
  if (mid(15) || mid(16)) return 'wave';
  if (v(15) && v(16) && v(13) && v(14) && v(23) && v(24) && v(11) && v(12)) {
    const hipY = (lm[23].y + lm[24].y) / 2, T = Math.max(.05, hipY - shY), mx = (lm[11].x + lm[12].x) / 2, shW = Math.abs(lm[11].x - lm[12].x) / 2;
    const near = (w) => Math.abs(lm[w].y - hipY) < T * .28 && Math.abs(lm[w].x - mx) < shW * 1.9, out = (e) => Math.abs(lm[e].x - mx) > shW * 1.3;
    if (near(15) && near(16) && out(13) && out(14)) return 'hips';
  }
  return null;
}
function gestureName() { // held 0.35 s before she follows, 0.6 s before she lets go
  return null; // (off: the three emotes are the only poses now)
  if (S.follow === false || S.mode === 'idle') { GEST.cur = null; return null; }
  let g = readGesture(S.lm);
  if (g === 'wave' && PL.mode === 'selfie') g = /peace/.test(S.pose) ? null : 'peace'; // close up, a raised hand is a peace sign: she answers with hers
  const now = performance.now();
  if (S.mode === 'photo') { if (GEST.photoLm !== S.lm) { GEST.photoLm = S.lm; GEST.cur = g; } return GEST.cur; }
  if (g !== GEST.cand) { GEST.cand = g; GEST.t = now; }
  else if (g !== GEST.cur && now - GEST.t > (g ? 350 : 600)) { GEST.cur = g; poseT0 = now; }
  return GEST.cur;
}

// ---------------- facial expressions ----------------
// real face rig (face.js): jaw bone opens the mouth (teeth + tongue inside), eyelid bones close the lids over painted eyes,
// brow / mouth-corner blend shapes; plus cartoon effect sprites
const FACE = { rig: null, fx: {}, lastT: 0 };
// PODM B carries her own painted colours (skin, hair, clothes): the scene's light colour is applied much more gently, or a warm room turns her orange
const TEX_MODEL = /podm_b/.test(String(window.PODM_MODEL || '')) ? .62 : 0, _wht = new THREE.Color(1, 1, 1), _bnc = new THREE.Color(1, .93, .88); // light from below is kept a warm neutral: a coloured floor must not paint the underside of her nose and chin
const FXOF = { angry: 'anger', tired: 'sweat', sad: 'tear' };
function fxSprite(draw, size, pos) {
  const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.setScalar(size); sp.renderOrder = 10; sp.visible = false;
  const inv = bones.Head.matrixWorld.clone().invert(); sp.position.copy(new V3(...pos).applyMatrix4(inv)); bones.Head.add(sp); return sp;
}
function initFace() {
  model.updateMatrixWorld(true);
  try { FACE.rig = createFace(model); } catch (e) { console.warn('face rig', e); FACE.rig = null; }
  const drop = (col) => (x) => { x.fillStyle = col; x.beginPath(); x.moveTo(64, 10); x.bezierCurveTo(64, 10, 108, 70, 100, 92); x.arc(64, 88, 36, .12, Math.PI - .12); x.bezierCurveTo(20, 70, 64, 10, 64, 10); x.fill();
    x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.ellipse(50, 80, 8, 14, -.4, 0, 7); x.fill(); };
  FACE.fx.tear = fxSprite(drop('#7cc4f5'), .02, [-.052, 1.03, .135]);
  FACE.fx.sweat = fxSprite(drop('#9fd8ff'), .03, [.1, 1.13, .1]);
  FACE.fx.anger = fxSprite((x) => { x.strokeStyle = '#e0302b'; x.lineWidth = 13; x.lineCap = 'round';
    for (let i = 0; i < 4; i++) { x.save(); x.translate(64, 64); x.rotate(i * Math.PI / 2); x.beginPath(); x.moveTo(14, -40); x.quadraticCurveTo(14, -14, 40, -14); x.stroke(); x.restore(); } }, .045, [.09, 1.2, .1]);
}
function updateFace(t, dt) {
  if (!FACE.rig) return;
  FACE.rig.set(curMood()); if (FACE.rig.wink) FACE.rig.wink(winkNow() ? (PL.side === 'right' ? 'R' : 'L') : null, window.__wk ?? .7);
  const canBlink = !REDUCED && (S.mode === 'live' || S.mode === 'idle');
  FACE.rig.update(dt, t, { blink: canBlink, instant: FACE.instant === true });
  FACE.instant = false;
  for (const key in FACE.fx) FACE.fx[key].visible = FXOF[curMood()] === key;
}
function moodBody(t) { // posture that goes with the feeling
  const a = REDUCED ? 0 : 1;
  if (curMood() === 'tired') { rotM('Spine1', [1, 0, 0], .15 + Math.sin(t * 5) * .03 * a); rotM('Head', [1, 0, 0], .1); }
  else if (curMood() === 'sad') { rotM('Spine1', [1, 0, 0], .08); rotM('Head', [1, 0, 0], .2); }
  else if (curMood() === 'angry') { rotM('Spine1', [1, 0, 0], -.05); rotM('Head', [1, 0, 0], .07); }
}

// ---------------- placement: body points → metres → 3D position ----------------
// ---------------- AR floor: tilt sensor gives the ground plane, your feet give its scale, a tap picks her spot ----------------
// The browser has no ARKit/ARCore plane scan (Safari has no WebXR), so: the phone's orientation tells us which way is down,
// the camera is assumed ~1.4 m above the ground until someone's feet are in view — then the height is measured from them.
const FLR = { ok: false, perm: null, sim: false, lastEv: 0, q: new THREE.Quaternion(), h: 1.4, hCal: 0, pin: null, pinT: 0, frozen: null, up: new THREE.Vector3(0, 1, 0), seenT: 0, told: false, hit: false };
const _zee = new THREE.Vector3(0, 0, 1), _eul = new THREE.Euler(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _qx = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), _qflip = new THREE.Quaternion(0, 1, 0, 0);
const _fd = new THREE.Vector3(), _fc = new THREE.Vector3(), _fu = new THREE.Vector3(), _fy = new THREE.Vector3(0, 1, 0);
function setOrient(alpha, beta, gamma, instant) { // degrees, as the deviceorientation event gives them
  const R = Math.PI / 180, so = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * R;
  _eul.set(beta * R, alpha * R, -gamma * R, 'YXZ'); _qa.setFromEuler(_eul).multiply(_qx).multiply(_qb.setFromAxisAngle(_zee, -so)); // rear camera → world (Y up)
  if (S.facing === 'user') _qa.multiply(_qflip);                                                                              // the front camera looks the other way
  if (instant || !FLR.ok) FLR.q.copy(_qa); else FLR.q.slerp(_qa, .35);
  FLR.ok = true; FLR.lastEv = performance.now();
}
function onOrient(e) { if (e.beta == null || e.gamma == null || FLR.sim) return; setOrient(e.alpha || 0, e.beta, e.gamma); }
let orientOn = false;
function listenOrient() { if (orientOn) return; orientOn = true; addEventListener('deviceorientation', onOrient); }
function askMotion() { // must run inside the tap that opens the camera (iOS asks for permission)
  if (FLR.perm) return;
  try { const D = window.DeviceOrientationEvent; if (!D) { FLR.perm = 'none'; return; }
    if (typeof D.requestPermission === 'function') { FLR.perm = 'asking'; D.requestPermission().then((r) => { FLR.perm = r; if (r === 'granted') listenOrient(); }).catch(() => { FLR.perm = null; }); }
    else { FLR.perm = 'granted'; listenOrient(); } } catch { FLR.perm = 'none'; }
}
const flrQ = () => (S.mode === 'photo' && FLR.frozen ? FLR.frozen.q : FLR.q), flrMir = () => (S.mode === 'photo' && FLR.frozen ? FLR.frozen.mir : S.mirror);
const floorOn = () => !FIXED && S.floor !== false && FLR.ok && (S.mode === 'live' ? FLR.sim || performance.now() - FLR.lastEv < 1500 : S.mode === 'photo' && !!FLR.frozen);
const focal = () => .6 * Math.hypot(S.W, S.H);
function pxToFloor(px, py, maxD = 9) { // picture pixel → point on the ground (world, camera at the origin, ground at y = −h)
  const f = focal(), x = flrMir() ? S.W - px : px;
  _fd.set((x - S.W / 2) / f, -(py - S.H / 2) / f, -1).applyQuaternion(flrQ());
  if (_fd.y > -.03) return null; const t = -FLR.h / _fd.y, P = _fd.clone().multiplyScalar(t);
  return Math.hypot(P.x, P.z) > maxD ? null : P;
}
function worldToCam(P, o) { o.copy(P).applyQuaternion(_qi.copy(flrQ()).invert()); if (flrMir()) o.x = -o.x; return o; } // into the (mirrored) picture's camera space
function camToWorld(c, o) { o.copy(c); if (flrMir()) o.x = -o.x; return o.applyQuaternion(flrQ()); }
const camToPx = (c) => (c.z > -.12 ? null : { x: S.W / 2 - c.x * focal() / c.z, y: S.H / 2 + c.y * focal() / c.z });
// How high is the camera? Measured, not assumed: every frame with a person gives one reading —
//   feet in view  → the point where they touch the ground (best)
//   no feet       → hang the known body lengths (hip 0.90 m, shoulder 1.40 m, eyes 1.56 m) straight down, in the real world's "down", from the highest joint seen
// The answer is the median of the recent readings (one bad frame cannot move it); feet readings replace body readings as soon as there are enough.
const HCAL = { feet: [], body: [], msg: 0, t0: 0 };
function hReset() { HCAL.feet.length = 0; HCAL.body.length = 0; HCAL.msg = 0; HCAL.t0 = performance.now(); FLR.h = 1.4; FLR.hCal = 0; }
const median = (a) => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
function hPush(hy, feet) {
  if (FLR.pin) return; // once she is put down the measured height stands still: re-measuring it would make her grow and shrink on the spot
  if (!(hy > .35 && hy < 2.4)) return;
  const L = feet ? HCAL.feet : HCAL.body; L.push(hy); if (L.length > 45) L.shift();
  const useFeet = HCAL.feet.length >= 6, src = useFeet ? HCAL.feet : HCAL.body; if (src.length < (useFeet ? 6 : 10)) return;
  const md = median(src), lvl = useFeet ? 2 : 1;
  FLR.h += (md - FLR.h) * (FLR.hCal < lvl ? .5 : .12); FLR.hCal = Math.max(FLR.hCal, lvl);
}
const pinWorld = (o) => o.set(FLR.pin.x * FLR.h, -FLR.h, FLR.pin.z * FLR.h); // stored per metre of camera height, so it stays put on screen while the height is refined
function setPin(P) { FLR.pin = P ? { x: P.x / FLR.h, z: P.z / FLR.h } : null; FLR.pinT = performance.now(); PL.switchT0 = FLR.pinT; poseT0 = FLR.pinT; if (P) snd('hello'); updateUI(); dirty = true; }
const gridC = document.createElement('canvas'), gctx = gridC.getContext('2d');
// Scan first, place after. While the camera sweeps the ground, every half-metre square it has actually looked at is recorded;
// she may only be put down on ground that was scanned, and the time spent scanning is also when the camera height gets measured.
const SCAN = { cells: new Map(), done: false, active: false, t0: 0, seen: 0, yaw0: null, yawMin: 0, yawMax: 0, prog: 0, doneT: 0 };
const CELL = .5, SCAN_NEED = 104, SCAN_SWEEP = .56; // squares to see (≈ 20 m²) and how far to turn (≈ 25°) for a full scan
function scanReset() { SCAN.cells.clear(); SCAN.done = false; SCAN.active = false; SCAN.t0 = 0; SCAN.seen = 0; SCAN.yaw0 = null; SCAN.yawMin = SCAN.yawMax = 0; SCAN.prog = 0; }
const cellKey = (x, z) => Math.round(x / CELL) + ',' + Math.round(z / CELL);
const scanned = (P) => SCAN.cells.has(cellKey(P.x, P.z));
function scanStep(now) { // look at the ground through a lattice of rays; whatever they hit within 5 m has been seen
  const W = S.W, H = S.H; let hit = 0;
  for (let j = 0; j < 7; j++) for (let i = 0; i < 9; i++) { const P = pxToFloor(W * (.04 + .115 * i), H * (.3 + .11 * j), 5); if (!P) continue; hit++; const k = cellKey(P.x, P.z); if (!SCAN.cells.has(k)) SCAN.cells.set(k, now); }
  if (hit < 6) { if (now - SCAN.seen > 1500) SCAN.active = false; return; }             // the ground is not in the picture: nothing to scan (and no reason to hold her back)
  SCAN.seen = now; if (!SCAN.active) { SCAN.active = true; if (!SCAN.t0) SCAN.t0 = now; }
  _fd.set(0, 0, -1).applyQuaternion(FLR.q); let yaw = Math.atan2(_fd.x, -_fd.z);
  if (SCAN.yaw0 == null) SCAN.yaw0 = yaw; yaw -= SCAN.yaw0; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  SCAN.yawMin = Math.min(SCAN.yawMin, yaw); SCAN.yawMax = Math.max(SCAN.yawMax, yaw);
  const el = now - SCAN.t0, area = Math.min(1, SCAN.cells.size / SCAN_NEED), sweep = Math.min(1, (SCAN.yawMax - SCAN.yawMin) / SCAN_SWEEP);
  // a propped-up phone cannot sweep: after a few seconds the ground it can see counts as the scan
  SCAN.prog = Math.max(SCAN.prog, Math.min(1, Math.max(.55 * area + .45 * sweep, el > 4500 ? (el - 4500) / 2500 : 0), el / 1800));
  if (SCAN.prog >= 1 && SCAN.cells.size >= 12) { SCAN.done = true; SCAN.active = false; SCAN.doneT = now; snd('hello'); try { navigator.vibrate && navigator.vibrate(18); } catch {}
    setHud(`สแกนพื้นเสร็จ ${(SCAN.cells.size * CELL * CELL).toFixed(0)} ตร.ม. · ${FLR.hCal === 2 ? 'วัดความสูงกล้องจากเท้าแล้ว' : FLR.hCal === 1 ? 'วัดความสูงกล้องจากลำตัวแล้ว' : 'ยังไม่เห็นคน ใช้ความสูงกล้องโดยประมาณ'} · แตะพื้นที่สแกนแล้วเพื่อวางน้อง`); }
}
// when taps and the grid must leave the floor alone: a close-up selfie, or the front camera before it has found anyone
const floorBusy = () => PL.mode === 'selfie' && !!S.lm || (S.m && PL.D0 > 0 && PL.D0 < 1.3) || (S.facing === 'user' && !S.lm && performance.now() - liveT0 < 3000);
function drawFloor() { // live preview only — never part of the photo
  const now = performance.now(), W = S.W, H = S.H, u = Math.min(W, H) / 100, h = FLR.h;
  if (gridC.width !== W || gridC.height !== H) { gridC.width = W; gridC.height = H; } else gctx.clearRect(0, 0, W, H);
  const x = gctx;
  const selfieCam = floorBusy(); // arm's-length selfie (or the first moments of the front camera): no floor business
  const fade = FLR.pin ? Math.min(1, Math.max(0, 1 - (now - FLR.pinT - 1600) / 800)) : selfieCam ? 0 : 1; // once she is placed the grid gets out of the way
  const P = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const seg = (ax, az, bx, bz) => { // one ground segment → screen, clipped at the lens
    worldToCam(P.set(ax, -h, az), a); worldToCam(P.set(bx, -h, bz), b); const zn = -.15;
    if (a.z > zn && b.z > zn) return; if (a.z > zn) a.lerp(b, (a.z - zn) / (a.z - b.z)); else if (b.z > zn) b.lerp(a, (b.z - zn) / (b.z - a.z));
    const p = camToPx(a), q = camToPx(b); if (!p || !q) return; x.moveTo(p.x, p.y); x.lineTo(q.x, q.y);
  };
  const ringAt = (cx, cz, r) => { x.beginPath(); for (let i = 0; i <= 28; i++) { const t = i / 28 * 6.2832, c = worldToCam(P.set(cx + Math.cos(t) * r, -h, cz + Math.sin(t) * r), a); if (c.z > -.15) continue; const p = camToPx(c); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); } };
  if (!FIXED && !SCAN.done && !selfieCam && !FLR.pin) scanStep(now);
  x.save(); x.lineCap = 'round'; x.lineJoin = 'round';
  if (fade > 0 && SCAN.cells.size) { // only ground that has been scanned is drawn: squares appear as the camera passes over them
    if (!FLR.hCal) x.setLineDash([1.6 * u, 1.6 * u]);                       // dashed = camera height still an estimate; solid = measured
    const q4 = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], hc = CELL / 2;
    for (const pass of [0, 1]) { x.beginPath();
      for (const [k, t] of SCAN.cells) { const c = k.split(','), cx = c[0] * CELL, cz = c[1] * CELL, d = Math.hypot(cx, cz); if (d > 5.6) continue;
        const fresh = now - t < 420; if ((pass === 0) !== fresh && pass === 0) continue; if (pass === 1 && fresh) continue;   // pass 0: squares just found (they flash); pass 1: the rest
        let ok = true; for (let n = 0; n < 4; n++) { worldToCam(P.set(cx + (n === 0 || n === 3 ? -hc : hc), -h, cz + (n < 2 ? -hc : hc)), q4[n]); if (q4[n].z > -.15) { ok = false; break; } } if (!ok) continue;
        for (let n = 0; n < 4; n++) { const p = camToPx(q4[n]); n ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); } x.closePath(); }
      if (pass === 0) { x.fillStyle = `rgba(201,162,74,${.42 * fade})`; x.fill(); }
      else { x.fillStyle = `rgba(255,255,255,${(SCAN.done ? .05 : .1) * fade})`; x.fill(); x.strokeStyle = `rgba(255,255,255,${(SCAN.done ? .5 : .62) * fade})`; x.lineWidth = Math.max(1.4, .26 * u); x.stroke(); } }
  }
  x.setLineDash([]);
  if (!FLR.pin && !selfieCam && (SCAN.active || (SCAN.done && now - SCAN.doneT < 900))) { // the look of a room being scanned: points on the ground it has found, and a light band sweeping over them
    const k = SCAN.done ? Math.max(0, 1 - (now - SCAN.doneT) / 900) : 1, ph = (now % 1900) / 1900, sy = H * (.26 + .72 * ph);
    for (const [key, t] of SCAN.cells) { const c = key.split(','), cx = c[0] * CELL, cz = c[1] * CELL; if (Math.hypot(cx, cz) > 5.6) continue;
      worldToCam(P.set(cx, -h, cz), a); const p = camToPx(a); if (!p) continue; const near = Math.max(0, 1 - Math.abs(p.y - sy) / (9 * u)), age = Math.min(1, (now - t) / 500);
      x.beginPath(); x.arc(p.x, p.y, (.34 + .5 * near + .5 * (1 - age)) * u, 0, 7); x.fillStyle = near > .05 || age < 1 ? `rgba(236,203,120,${(.55 + .45 * near) * k})` : `rgba(255,255,255,${.55 * k})`; x.fill(); }
    const g = x.createLinearGradient(0, sy - 9 * u, 0, sy + 1.2 * u); g.addColorStop(0, 'rgba(236,203,120,0)'); g.addColorStop(.85, `rgba(236,203,120,${.2 * k})`); g.addColorStop(1, `rgba(255,244,214,${.75 * k})`);
    x.fillStyle = g; x.fillRect(0, sy - 9 * u, W, 10.2 * u);
  }
  const aim = pxToFloor(W / 2, H * .64, 6); FLR.hit = !!aim;
  if (!FLR.pin && aim && fade > 0 && SCAN.done) { // aiming ring: this is where a tap in the middle would put her
    ringAt(aim.x, aim.z, .28); x.strokeStyle = 'rgba(201,162,74,.95)'; x.lineWidth = Math.max(2, .5 * u); x.stroke();
    ringAt(aim.x, aim.z, .05); x.fillStyle = 'rgba(201,162,74,.95)'; x.fill();
  }
  if (FLR.pin && fade > 0) { const w = pinWorld(_fc); ringAt(w.x, w.z, .3 + .1 * Math.min(1, (now - FLR.pinT) / 300)); x.strokeStyle = `rgba(201,162,74,${fade})`; x.lineWidth = Math.max(2.5, .6 * u); x.stroke(); }
  x.restore();
  if (S.hasMask && S.lm) { // the floor is behind you: rub the lines out wherever your body is
    x.save(); x.globalCompositeOperation = 'destination-out'; if (S.maskMir) { x.translate(W, 0); x.scale(-1, 1); } x.drawImage(maskC, 0, 0, W, H); x.restore();
  }
  octx.drawImage(gridC, 0, 0);
  if (!SCAN.done && !selfieCam && !FLR.pin) { // scan in progress: a ring that fills, and what to do
    const cx = W / 2, cy = H * .46, r = 7.5 * u, pr = SCAN.prog;
    octx.save(); octx.lineCap = 'round';
    octx.beginPath(); octx.arc(cx, cy, r, 0, 6.2832); octx.fillStyle = 'rgba(12,12,13,.5)'; octx.fill(); octx.strokeStyle = 'rgba(255,255,255,.28)'; octx.lineWidth = .9 * u; octx.stroke();
    octx.beginPath(); octx.arc(cx, cy, r, -1.5708, -1.5708 + 6.2832 * pr); octx.strokeStyle = '#c9a24a'; octx.lineWidth = 1.2 * u; octx.stroke();
    octx.fillStyle = '#fff'; octx.textAlign = 'center'; octx.textBaseline = 'middle'; octx.font = `600 ${4.2 * u}px Kanit, "IBM Plex Sans Thai", sans-serif`; octx.fillText(Math.round(pr * 100) + '%', cx, cy + .2 * u);
    const msg = SCAN.active ? (SCAN.yawMax - SCAN.yawMin < SCAN_SWEEP * .5 && now - SCAN.t0 > 900 ? 'กวาดกล้องช้าๆ ไปซ้าย–ขวา ให้เห็นพื้นรอบๆ' : 'กำลังสแกนพื้น…') : 'ก้มกล้องลงให้เห็นพื้น เพื่อสแกนก่อนวางน้อง';
    octx.font = `600 ${3.5 * u}px "IBM Plex Sans Thai", sans-serif`; const tw = octx.measureText(msg).width + 6 * u, ty = cy + r + 5.5 * u;
    octx.fillStyle = 'rgba(12,12,13,.55)'; octx.beginPath(); if (octx.roundRect) octx.roundRect(cx - tw / 2, ty - 3.2 * u, tw, 6.4 * u, 3.2 * u); else octx.rect(cx - tw / 2, ty - 3.2 * u, tw, 6.4 * u); octx.fill();
    octx.fillStyle = '#fff'; octx.fillText(msg, cx, ty + .2 * u); octx.restore();
  }
}
function metrics() {
  if (!S.lm) return null;
  const W = S.W, H = S.H, lm = S.lm;
  const P = (i) => ({ x: lm[i].x * W, y: lm[i].y * H });
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const sh = lmVis(11) && lmVis(12), hp = lmVis(23) && lmVis(24), ears = lmVis(7) && lmVis(8), eyes = lmVis(2) && lmVis(5);
  const est = [];
  if (sh) est.push(d(P(11), P(12)) / .36);                                   // shoulder width ≈ 0.36 m
  if (sh && hp) est.push(d(mid(P(11), P(12)), mid(P(23), P(24))) / .50);   // shoulder→hip ≈ 0.50 m
  const ank = [27, 28].filter(lmVis);
  if (hp && ank.length) est.push((Math.max(...ank.map((i) => P(i).y)) - mid(P(23), P(24)).y) / .80); // hip→ankle ≈ 0.80 m
  if (ears) est.push(d(P(7), P(8)) / .15);                                   // ear to ear ≈ 0.15 m
  if (eyes) est.push(d(P(2), P(5)) / .063);                                  // eye to eye ≈ 6.3 cm
  if (!est.length && lmVis(0) && (lmVis(11) || lmVis(12))) est.push(Math.abs(P(lmVis(11) ? 11 : 12).y - P(0).y) / .22);
  if (!est.length) return null;
  est.sort((a, b) => a - b);
  const ppm = est.length % 2 ? est[(est.length - 1) / 2] : (est[est.length / 2 - 1] + est[est.length / 2]) / 2;
  const feet = [29, 30, 31, 32, 27, 28].filter(lmVis);
  let floorY, feetIn = false;
  if (feet.length) { floorY = Math.max(...feet.map((i) => P(i).y)) + .015 * ppm; feetIn = true; }
  else if (hp) floorY = mid(P(23), P(24)).y + .88 * ppm;
  else if (sh) floorY = mid(P(11), P(12)).y + 1.38 * ppm;
  else floorY = P(0).y + 1.55 * ppm;
  const pts = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].filter(lmVis).map(P);
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
  let shR = null, shL = null;
  if (sh) { const a = P(11), b = P(12); shR = a.x > b.x ? a : b; shL = a.x > b.x ? b : a; }
  const shY = sh ? mid(P(11), P(12)).y : lmVis(11) ? P(11).y : lmVis(12) ? P(12).y : lmVis(0) ? P(0).y + .25 * ppm : null;
  const head = ears ? mid(P(7), P(8)) : lmVis(0) ? P(0) : null;          // centre of the head
  const neck = sh ? { x: mid(P(11), P(12)).x, y: mid(P(11), P(12)).y - .07 * ppm } : head ? { x: head.x, y: head.y + .16 * ppm } : null;
  return { ppm, floorY, feetIn, minX, maxX, shR, shL, shY, head, neck, est: est.length };
}
const PL = { X: 0, Y: 0, D: 3, yaw: 0, tilt: 0, side: 'right', init: false, mode: 'side', D0: 0, hugT: null, reveal: false, revealBone: null, behind: false, alpha: 1, revealA: 0, modeLock: null, modeCand: null, modeT: 0, sideLock: null, sideCand: null, sideT: 0, keepLocks: false, lightX: -.6, lightY: .5, lastT: 0, dist: 0, distT: 0, switchT0: -1e9, prevMode: null };
const PF = { x: new OneEuro(.9, 1.2), y: new OneEuro(.9, 1.2), d: new OneEuro(.6, .8), yaw: new OneEuro(.8, .5) };
const resetLocks = () => { PL.modeLock = PL.modeCand = PL.sideLock = PL.sideCand = null; PL.keepLocks = false; PL.dist = 0; PL.dKeep = 0; PL.dKey = null; };
// distance lock: closer than SELFIE_IN → selfie, farther than FULL_OUT → full body, in between keep what we have
const SELFIE_IN = 1.25, FULL_OUT = 1.6, MODE_HOLD = 700;
let enterT0 = -1e9, poseT0 = -1e9, present = false, lastSeen = 0;
const startEnter = () => { enterT0 = performance.now(); if (S.mode === 'live') snd('hello'); };
const hugging = () => /^hug/.test(S.pose);
function place(smooth) {
  const W = S.W, H = S.H, f = .6 * Math.hypot(W, H), s = S.size, now = performance.now();
  camera.fov = 2 * Math.atan(H / 2 / f) * 180 / Math.PI; camera.aspect = W / H; camera.updateProjectionMatrix();
  const m = S.mode === 'idle' ? null : metrics(); S.m = m;
  let X, Y, D, side, mode = 'side', D0 = 0;
  const toW = (px, py, depth) => new V3((px - W / 2) * depth / f, -(py - H / 2) * depth / f, -depth);
  PL.hugT = null; PL.reveal = false;
  if (S.mode === 'idle') { const ppm = H * .70 / (CHAR_H * s); D = f / ppm; X = 0; Y = -(H * .9 - H / 2) / ppm; side = 'left'; mode = 'idle'; }
  else if (m) {
    D0 = f / m.ppm;
    // a sudden jump in the distance estimate (half-seen body, a hand over the face) is ignored unless it holds for 0.35 s
    if (S.mode === 'live' && PL.dist) {
      if (Math.abs(Math.log(D0 / PL.dist)) > Math.log(1.6)) { if (!PL.jumpT) PL.jumpT = now; if (now - PL.jumpT < 350) D0 = PL.dist; }
      else PL.jumpT = 0;
    }
    const ppmE = f / D0, Yf = -(m.floorY - H / 2) / ppmE;
    const entering = now - enterT0 < 900, live = S.mode === 'live';
    // side: pick the roomier side once, switch only if the other side is much roomier for >1.2 s
    const roomL = m.minX, roomR = W - m.maxX, wantSide = S.side !== 'auto' ? S.side : (roomL > roomR ? 'left' : 'right');
    if (S.side === 'auto' && (live || PL.keepLocks)) {
      if (!PL.sideLock) PL.sideLock = wantSide;
      else if (live && wantSide !== PL.sideLock && (wantSide === 'left' ? roomL / Math.max(roomR, 1) : roomR / Math.max(roomL, 1)) > (PL.modeLock === 'selfie' ? 3.2 : 1.6)) { // in a selfie she keeps her side unless there is really no room left there
        if (PL.sideCand !== wantSide) { PL.sideCand = wantSide; PL.sideT = now; } else if (now - PL.sideT > (PL.modeLock === 'selfie' ? 2200 : 1200)) PL.sideLock = wantSide;
      } else PL.sideCand = PL.sideLock;
      side = PL.sideLock;
    } else side = wantSide;
    const dir = side === 'right' ? 1 : -1;
    // mode follows how far you are from the camera (smoothed), with a dead band + hold so it never flip-flops
    if (live || !PL.dist) { const dts = Math.min(.25, Math.max(0, now - (PL.distT || now)) / 1000); PL.dist = PL.dist ? Math.exp(Math.log(PL.dist) + (Math.log(D0) - Math.log(PL.dist)) * Math.min(1, dts * 2.5)) : D0; PL.distT = now; }
    const byDist = PL.modeLock === 'selfie' ? (PL.dist > FULL_OUT ? 'side' : 'selfie') : PL.modeLock === 'side' ? (PL.dist < SELFIE_IN ? 'selfie' : 'side') : (PL.dist < (SELFIE_IN + FULL_OUT) / 2 ? 'selfie' : 'side');
    let want = S.place !== 'auto' ? S.place : byDist;
    if (S.place === 'auto' && (live || PL.keepLocks)) {
      if (!PL.modeLock) { PL.modeLock = want; PL.modeCand = want; PL.modeT = now; }
      else if (live && want !== PL.modeLock) { if (PL.modeCand !== want) { PL.modeCand = want; PL.modeT = now; } else if (now - PL.modeT > MODE_HOLD) PL.modeLock = want; }
      else PL.modeCand = PL.modeLock;
      mode = PL.modeLock;
    } else mode = want;
    if (m.head) { PL.headKeep = { x: m.head.x, y: m.head.y }; PL.headT = now; }
    else if (mode === 'selfie' && live && PL.headKeep && now - PL.headT < 1500) m.head = PL.headKeep; // face hidden for a moment (a hand, a turn of the head): she stays where she was instead of jumping to the full-body spot
    if (mode === 'selfie' && !m.head) mode = 'side';
    if (mode === 'selfie') {
      // head next to your head, a little behind you — like squeezing into a selfie
      // if your face is centred there is little room: she steps further back (smaller) so her head stays in frame
      const wo = .13 + .16 * s, avail = side === 'right' ? .93 * W - m.head.x : m.head.x - .07 * W;
      const Dp = PL.dist || D0; // your own (smoothed) distance: she is tied to it at one fixed ratio, so she neither jumps nor resizes when your face moves in the frame
      D = Math.min(Math.max(Dp + .1 * s + .04, Dp * 1.42, (wo + .14 * s) * f / Math.max(avail, .12 * W)), Dp + .9); // little room beside your face → she stands a bit further back so her head stays in the picture (the size is then held, see below) // a step behind you, so her (big, chibi) head is no larger than yours
      const hw = toW(m.head.x, m.head.y, D);
      X = hw.x + dir * wo; Y = hw.y - .03 - 1.08 * s;
    } else if (mode === 'peek') {
      D = Math.max(D0 * 1.15, D0 + .25);
      const edge = side === 'right' ? (m.shR ? m.shR.x : m.maxX) : (m.shL ? m.shL.x : m.minX);
      X = (edge - W / 2) * D / f + dir * .14 * s; Y = Yf;
    } else {
      const hug = hugging();
      D = hug ? D0 + .12 : Math.max(D0, 1);
      const edge = side === 'right' ? m.maxX : m.minX;
      X = (edge - W / 2) * D / f + dir * (hug ? .02 + .16 * s : .12 + .2 * s); Y = Yf;
    }
    if (mode !== 'selfie' && !m.feetIn && m.shY != null) {
      const headTop = H / 2 - (Y + CHAR_H * s) * f / D, target = m.shY - (mode === 'peek' ? .3 : .06) * m.ppm;
      if (headTop > target) Y += (headTop - target) * D / f;
    }
    // where her inner hand goes: on top of your shoulder (selfie, drawn over you) or behind your back/neck (hidden)
    const nearSh = side === 'right' ? m.shR : m.shL;
    if (mode === 'selfie' && nearSh && m.neck) {
      PL.hugT = toW(nearSh.x + (m.neck.x - nearSh.x) * .6, nearSh.y + .07 * m.ppm, D0 + .08); PL.reveal = false; // behind your upper back: the arm disappears behind you
    } else if (m.feetIn && nearSh && lmVis(23) && lmVis(24)) {
      const hip = side === 'right' ? (S.lm[23].x > S.lm[24].x ? 23 : 24) : (S.lm[23].x > S.lm[24].x ? 24 : 23);
      const hp = { x: S.lm[hip].x * W, y: S.lm[hip].y * H };
      PL.hugT = toW(nearSh.x * .4 + hp.x * .6 - dir * .05 * m.ppm, nearSh.y * .4 + hp.y * .6, D0 + .08); PL.reveal = false;
    } else if (m.neck) { PL.hugT = toW(m.neck.x - dir * .04 * m.ppm, m.neck.y, D0 + .07); PL.reveal = false; }
  } else { const ppm = H * .62 / (CHAR_H * s); D = f / ppm; side = S.side === 'left' ? 'left' : 'right'; X = ((side === 'right' ? .74 : .26) * W - W / 2) / ppm; Y = -(H * .97 - H / 2) / ppm; }
  const flr = S.mode !== 'idle' && floorOn();
  if (flr && m && S.mode === 'live' && D0) { // measure how high the camera really is (see hPush)
    if (m.feetIn) hPush(-camToWorld(toW((m.minX + m.maxX) / 2, m.floorY, D0), _fc).y, true);
    else {
      const L = S.lm, mid = (a, b) => [(L[a].x + L[b].x) / 2 * W, (L[a].y + L[b].y) / 2 * H];
      const A = lmVis(23) && lmVis(24) ? [...mid(23, 24), .90] : lmVis(11) && lmVis(12) ? [...mid(11, 12), 1.40] : lmVis(2) && lmVis(5) ? [...mid(2, 5), 1.56] : null;
      if (A) hPush(A[2] - camToWorld(toW(A[0], A[1], D0), _fc).y, false);
    }
  }
  // her size on screen is held: it follows your distance only when that really changed (>14 % for half a second), never frame by frame
  if (m && mode !== 'idle' && (S.mode === 'live' || PL.keepLocks)) {
    const key = mode + side;
    if (S.mode === 'live') {
      if (PL.dKey !== key || !PL.dKeep) { PL.dKeep = D; PL.dKey = key; PL.dKeepT = 0; }
      else if (Math.abs(Math.log(D / PL.dKeep)) > Math.log(mode === 'selfie' ? 1.22 : 1.14)) { if (!PL.dKeepT) PL.dKeepT = now; if (now - PL.dKeepT > (mode === 'selfie' ? 900 : 500)) { PL.dKeep = D; PL.dKeepT = 0; } }
      else PL.dKeepT = 0;
    }
    if (PL.dKeep && PL.dKey === key) { const r = PL.dKeep / D; X *= r; Y *= r; D = PL.dKeep; }
  }
  if (flr && FLR.pin) { // she stands on the spot you tapped, whoever is or isn't in the picture
    const c = worldToCam(pinWorld(_fc), _fc);
    if (c.z < -.3) { X = c.x; Y = c.y; D = -c.z; mode = 'pin'; PL.hugT = null; PL.reveal = false; side = m ? (X > ((m.minX + m.maxX) / 2 - W / 2) * D0 / f ? 'right' : 'left') : (X >= 0 ? 'right' : 'left'); }
  }
  if (S.lock && mode !== 'idle' && mode !== 'pin') { // locked where you tapped: she stays at that place and size in the picture, whatever you do
    X = S.lock.X; Y = S.lock.Y; D = S.lock.D; side = S.lock.side; if (!(S.lock.selfie && mode === 'selfie')) mode = 'pin'; PL.hugT = null; PL.reveal = false;
  }
  X += S.drag.x * D / f; Y -= S.drag.y * D / f;
  // slide in from the edge of the frame (smooth — no hops)
  const k = Math.min(1, (now - enterT0) / (REDUCED ? 1 : 900));
  if (k < 1 && S.mode !== 'idle' && !S.lock && mode !== 'pin') {
    const e = 1 - Math.pow(1 - k, 3), edgeX = (side === 'right' ? 1 : -1) * ((W / 2) * D / f + .5 * s);
    X = edgeX + (X - edgeX) * e;
  }
  const turn = mode === 'idle' ? 0 : (side === 'right' ? -.28 : .28) * (mode === 'selfie' ? .7 : 1);
  const yaw = Math.atan2(-X, D) + turn, tilt = mode === 'idle' ? .06 : (side === 'right' ? 1 : -1) * (mode === 'selfie' ? .16 : .1);
  const ts = now / 1000;
  if (PL.init && PL.prevMode && (mode !== PL.prevMode || side !== PL.side) && S.mode === 'live') { PL.switchT0 = now; poseT0 = now; }
  PL.prevMode = mode;
  const gliding = now - PL.switchT0 < 900;
  if (smooth && PL.init && k >= 1 && gliding) { // walk over to the new spot (~0.5 s) instead of teleporting
    const g = 1 - Math.exp(-Math.min(.1, Math.max(0, ts - (PL.lastT || ts))) / .16);
    PL.X += (X - PL.X) * g; PL.Y += (Y - PL.Y) * g; PL.D = Math.exp(Math.log(PL.D) + (Math.log(D) - Math.log(PL.D)) * g); PL.yaw += (yaw - PL.yaw) * g;
    PF.x.reset(PL.X, ts); PF.y.reset(PL.Y, ts); PF.d.reset(Math.log(PL.D), ts); PF.yaw.reset(PL.yaw, ts);
  } else if (smooth && PL.init && k >= 1) { PL.X = PF.x.filter(X, ts); PL.Y = PF.y.filter(Y, ts); PL.D = Math.exp(PF.d.filter(Math.log(D), ts)); PL.yaw = PF.yaw.filter(yaw, ts); }
  else { PL.X = PF.x.reset(X, ts); PL.Y = PF.y.reset(Y, ts); PL.D = Math.exp(PF.d.reset(Math.log(D), ts)); PL.yaw = PF.yaw.reset(yaw, ts); }
  PL.tilt = tilt; PL.side = side; PL.mode = mode; PL.D0 = D0; PL.init = true; PL.behind = !!m && D > D0 + .03;
  rig.position.set(PL.X, PL.Y, -PL.D);
  { // stand square on the ground: lean with the measured "up" (full body only; a selfie stays upright in the frame)
    const tgt = _fu.set(0, 1, 0);
    if (flr && mode !== 'selfie') { tgt.applyQuaternion(_qi.copy(flrQ()).invert()); if (flrMir()) tgt.x = -tgt.x; if (tgt.y < .82) tgt.set(tgt.x, 0, tgt.z).normalize().multiplyScalar(.5724).setY(.82); } // at most 35°
    const g = smooth && PL.init ? Math.min(1, Math.max(.02, (ts - (PL.upT || ts)) * 7)) : 1; PL.upT = ts; FLR.up.lerp(tgt, g).normalize();
    rig.quaternion.setFromUnitVectors(_fy, FLR.up).multiply(_qa.setFromAxisAngle(_fy, PL.yaw));
  }
  const footV = H / 2 - PL.Y * f / PL.D; shadow.visible = footV < H * 1.01 && mode !== 'selfie'; catcher.visible = shadow.visible;
  const enterBlend = Math.min(1, Math.max(0, (now - enterT0 - 550) / 450)), poseBlend = Math.min(1, (now - poseT0) / 380);
  PL.blend = S.mode === 'idle' ? Math.min(1, poseBlend) : Math.min(enterBlend, poseBlend);
  // tracking lost: hold still for 1.2 s, then fade out gently (never blink)
  const dt = Math.min(.1, Math.max(0, ts - (PL.lastT || ts))); PL.lastT = ts;
  const scanning = S.mode === 'live' && SCAN.active && !SCAN.done && !FLR.pin && floorOn() && !floorBusy(); // the ground is being scanned: she comes in when it is done
  const target = S.mode !== 'live' ? 1 : scanning ? 0 : ((present && now - lastSeen < 2000) || mode === 'pin' ? 1 : 0);
  PL.alpha = S.mode !== 'live' ? 1 : PL.alpha + (target - PL.alpha) * Math.min(1, dt * (target > PL.alpha ? 6 : 2.5));
  PL.visible = PL.alpha > .01;
  return f;
}

// match light to the photo
function estimateLight(instant = false) {
  // read the light in the picture → name it (morning / noon / sunset / indoor / night / back-lit …) → aim the rig at it
  const raw = S.mode === 'live' ? (video.videoWidth ? video : frame) : (srcC.width ? srcC : frame);
  const R = readLight(raw, S.W, S.H, S.lm, S.mode === 'live' && S.mirror && raw === video); S.lum = R.Y; S.lightR = R;
  const ctx = { sun: sunElevation(), dev: DEV, front: S.mode === 'live' ? S.facing === 'user' : !!S.shotFront, auto: S.light === 'auto', side: PL.side };
  let sc, flags;
  if (S.light === 'auto') ({ scene: sc, flags } = nameLight(R, ctx));
  else if (S.light === 'backlit') { sc = ctx.sun > 0 && ctx.sun < 11 ? 'golden' : 'afternoon'; flags = ['backlit']; }
  else { sc = S.light; flags = []; }
  LRIG.setTarget(targetRig(R, sc, flags, ctx), performance.now(), instant);
  if (R.face) { PL.lightX += (R.face.side - PL.lightX) * .35; PL.lightY += (R.face.up - PL.lightY) * .35; }
}
function applyLight(dt) { // eased rig → three.js lights
  LRIG.step(dt); const c = LRIG.cur;
  key.color.copy(c.keyC).lerp(_wht, TEX_MODEL); key.intensity = c.key * 1.08;
  hemi.color.copy(c.skyC).lerp(_wht, TEX_MODEL); hemi.groundColor.copy(c.groundC).lerp(_bnc, TEX_MODEL ? .9 : 0); hemi.intensity = c.amb * .5;            // less flat fill → her face has shape
  rimL.color.copy(c.rimC).lerp(_wht, TEX_MODEL); rimL.intensity = Math.max(c.rim, .4) * 1.25; // always a little edge light, like a film kicker
  renderer.toneMappingExposure = c.expo * (S.mode === 'idle' ? 1.22 : .88); scene.environmentIntensity = c.env * .75;
  shadow.material.opacity = Math.min(.62, .34 + .28 * c.hard);                                     // contact shadow: always there, even in soft light
  catcher.material.opacity = Math.min(.6, (.2 + .4 * c.hard) * Math.min(1, c.key / (c.key + c.amb * .9 + .01) * 1.9)); // cast shadow: crisp in sun, faint under flat light
  // direction: side from your face shading, height from the scene (sun high at noon, low at sunset, straight on for a flash)
  const el = c.elev * Math.PI / 180, az = Math.max(-1, Math.min(1, c.side)) * 1.15;
  const p = rig.position;
  key.position.set(p.x + Math.sin(az) * Math.cos(el) * 3, p.y + 1 + Math.sin(el) * 3, p.z + Math.cos(az) * Math.cos(el) * 3); key.target.position.copy(p);
  rimL.position.set(p.x - Math.sin(az) * 1.6, p.y + 1.6, p.z - 2.6); rimL.target.position.set(p.x, p.y + 1, p.z);
  const lowK = Math.min(1, Math.max(0, (60 - c.elev) / 55)) * c.hard, lean = -Math.sin(az) * lowK;
  shadow.position.x = lean * .22; shadow.position.z = -.1 * lowK * Math.cos(az); shadow.scale.set(.6 + .2 * Math.abs(lean) + .1 * lowK, .36 + .1 * lowK, 1);
}
function shadowDir() { // where to look for the thing that blocks the light, in screen uv (toward the light)
  const c = LRIG.cur, el = c.elev * Math.PI / 180, az = Math.max(-1, Math.min(1, c.side)) * 1.15, d = .06 * Math.min(S.W, S.H);
  return [Math.sin(az) * Math.cos(el) * d / S.W, -Math.sin(el) * d / S.H];
}
const lightText = () => (LRIG.cur.label ? `แสง: ${LRIG.cur.label} · ~${LRIG.cur.cct.toLocaleString('en-US')}K` : '');

// ---------------- sizes / frames ----------------
function setSize(w, h) {
  w = Math.round(w); h = Math.round(h); S.W = w; S.H = h;
  for (const c of [out, frame, cutC, srcC]) { c.width = w; c.height = h; } personSrc = frame; liveC = null; frameStale = false;
  renderer.setSize(w, h, false); TRK.reset(); dirty = true; if (S.lock && S.lock.fixed) fixedLock();
}
function drawIdleBackdrop() {
  setSize(900, 1200); const x = fctx, W = 900, H = 1200;
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#f4efe4'); g.addColorStop(.62, '#e7dcc6'); g.addColorStop(.62, '#d9cbb0'); g.addColorStop(1, '#c7b692');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 4;
  for (let i = -4; i <= 4; i++) { x.beginPath(); x.moveTo(W / 2 + i * 60, H * .62); x.lineTo(W / 2 + i * 300, H); x.stroke(); }
  const y0 = H * .9 - 26, sq = 26; // finish line under her feet
  for (let r = 0; r < 2; r++) for (let i = 0; i < W / sq; i++) { x.fillStyle = (i + r) % 2 ? '#151413' : '#fbfaf7'; x.fillRect(i * sq, y0 + r * sq, sq, sq); }
  x.fillStyle = '#c9a24a'; x.font = '700 120px Kanit, sans-serif'; x.textAlign = 'center'; x.globalAlpha = .22; x.fillText('FINISH', W / 2, H * .2); x.globalAlpha = 1;
}

// ---------------- MediaPipe Pose ----------------
let pose = null, poseInit = null, poseLive = null, resolver = null;
// phones get the 'lite' tracker (about half the work per frame, 3 MB less to download); desktop and the app bundle keep 'full'. ?pose=full|lite overrides.
const POSE_Q = /[?&]pose=(full|lite)/.exec(location.search), POSE_MC = POSE_Q ? (POSE_Q[1] === 'lite' ? 0 : 1) : (!window.PODM_APP && (navigator.maxTouchPoints > 1 || /iPhone|iPad|Android/i.test(navigator.userAgent)) ? 0 : 1);
function ensurePose(live) {
  live = !!live;
  if (!poseInit) {
    expect.push('pose_solution_packed_assets.data', 'pose_solution_simd_wasm_bin.wasm', POSE_MC ? 'pose_landmark_full.tflite' : 'pose_landmark_lite.tflite');
    pose = new window.Pose({ locateFile: (f) => (window.PODM_MP_BASE || 'mp/') + f });
    pose.setOptions({ modelComplexity: POSE_MC, smoothLandmarks: false, enableSegmentation: true, smoothSegmentation: false, minDetectionConfidence: .5, minTrackingConfidence: .5 });
    poseLive = false;
    pose.onResults((r) => { if (resolver) { const fn = resolver; resolver = null; fn(r); } else onLive(r); });
    poseInit = pose.initialize();
  }
  return poseInit.then(() => {
    if (live !== poseLive) { pose.setOptions({ modelComplexity: POSE_MC, smoothLandmarks: live, enableSegmentation: true, smoothSegmentation: live }); poseLive = live; }
  });
}
function takeResults(r, mirror, live) {
  const L = r && r.poseLandmarks;
  if (L && L.length) {
    let lm = L.map((p) => ({ x: mirror ? 1 - p.x : p.x, y: p.y, z: p.z, visibility: p.visibility }));
    if (live) lm = TRK.filter(lm, performance.now() / 1000); else TRK.reset();
    S.lm = lm;
    if (r.segmentationMask) {
      const mk = r.segmentationMask, k = 512 / Math.max(mk.width, mk.height), mw = Math.max(1, Math.round(mk.width * k)), mh = Math.max(1, Math.round(mk.height * k));
      if (maskC.width !== mw || maskC.height !== mh) { maskC.width = mw; maskC.height = mh; }
      mctx.clearRect(0, 0, mw, mh); mctx.drawImage(mk, 0, 0, mw, mh); S.hasMask = true; S.maskMir = !!mirror;
    }
  } else if (!live) { S.lm = null; S.hasMask = false; TRK.reset(); }
  // live + missed frame: keep the last good pose and mask (hold), presence logic decides fading
}
// the body tracker gets a small copy of the frame: it works at 256 px inside anyway, and a full-HD frame in means a full-HD mask back out every time
const poseIn = document.createElement('canvas'), pictx = poseIn.getContext('2d');
function poseSrc(src, maxSide) {
  const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height; if (!w || !h) return src;
  const k = Math.min(1, maxSide / Math.max(w, h)), pw = Math.max(2, Math.round(w * k)), ph = Math.max(2, Math.round(h * k));
  if (poseIn.width !== pw || poseIn.height !== ph) { poseIn.width = pw; poseIn.height = ph; }
  pictx.drawImage(src, 0, 0, pw, ph); return poseIn;
}
async function detectStill(src) {
  await ensurePose(false); pose.reset();
  return new Promise((res) => { resolver = res; pose.send({ image: poseSrc(src, 768) }).catch(() => { resolver = null; res(null); }); });
}

// ---------------- photo mode ----------------
let pop = 1, popT0 = 0;
const startPop = () => { if (REDUCED) { pop = 1; return; } popT0 = performance.now(); pop = 0; };
async function usePhoto(file) {
  if (!file) return;
  stopLive();
  const url = URL.createObjectURL(file); const img = new Image(); img.src = url;
  try { await img.decode(); } catch { setHud('เปิดไฟล์รูปนี้ไม่ได้ ลองรูป JPG หรือ PNG'); return; }
  const sc = Math.min(1, STILL_MAX / Math.max(img.naturalWidth, img.naturalHeight)); stillKind = 'native'; AI.shot = (AI.shot || 0) + 1;
  setSize(img.naturalWidth * sc, img.naturalHeight * sc); sctx.drawImage(img, 0, 0, S.W, S.H); URL.revokeObjectURL(url); enhanceStill();
  S.mode = 'photo'; S.mirror = false; S.lm = null; S.hasMask = false; S.drag = { x: 0, y: 0 }; S.lock = null; fixedLock(); PL.init = false; resetLocks(); FLR.pin = null; FLR.frozen = null;
  S.shotFront = false; measureNoise(); harmDirty = true; estimateLight(true); updateUI(); await modelReady;
  if (!loading) setHud('กำลังหาตัวคนในรูป…');
  const r = await detectStill(frame); loading = false;
  takeResults(r, false); afterDetect(); estimateLight(true); startEnter(); harmDirty = true; dirty = true;
}
function afterDetect() {
  if (FIXED) setHud('น้องยืนทางขวาของรูป · ลากเพื่อขยับ ถ่าง/หุบสองนิ้วเพื่อย่อขยาย');
  else if (S.lm) { const n = S.lm.filter((p) => (p.visibility ?? 1) > .55).length; setHud(`เจอคนในรูป · เห็นชัด ${n}/33 จุด`); }
  else setHud('ไม่เจอคนในรูป — ลากน้องไปวางเองได้');
  estimateLight(true); setHud2([S.m ? `1 ม. ≈ ${Math.round(S.m.ppm)} px` : '', lightText()].filter(Boolean).join(' · '));
}

// ---------------- live mode (needs https / app WebView) ----------------
let stream = null, busy = false;
async function startLive() {
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: S.facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false }); }
  catch (e) { setHud('เปิดกล้องไม่ได้ (' + (e && e.name || 'error') + ') — อนุญาตกล้อง หรือเปิดลิงก์ใน Safari/Chrome · ใช้ปุ่มถ่ายรูปแทนได้'); return; }
  video.muted = true; video.setAttribute('playsinline', ''); video.srcObject = stream;
  try { await video.play(); } catch { setHud('แตะหน้าจออีกครั้งเพื่อเริ่มกล้อง'); }
  await tuneCamera();
  const vw = video.videoWidth || 1280, vh = video.videoHeight || 720, sc = Math.min(1, PERF.max[PERF.tier] / Math.max(vw, vh));
  HARM.noise = 0; setSize(vw * sc, vh * sc); S.mode = 'live'; S.mirror = S.facing === 'user'; S.lm = null; S.hasMask = false; S.drag = { x: 0, y: 0 }; S.lock = null; fixedLock(); PL.init = false; resetLocks(); PL.alpha = 0; FLR.pin = null; FLR.frozen = null; hReset(); scanReset(); HCAL.said = 0; if (!FLR.sim) FLR.ok = false;
  present = false; updateUI(); await modelReady; setHud('กำลังเตรียมตัวจับร่างกาย…');
  await ensurePose(true); loading = false; setHud(FIXED ? 'ยืนฝั่งซ้าย ให้หน้าอยู่ในกรอบขาว · น้องยืนรอทางขวา' : S.facing === 'user' ? 'หันกล้องมาที่ตัวเอง แล้วน้องจะเข้ามาหา' : 'เล็งไปที่คนที่จะถ่าย แล้วน้องจะเข้ามาหา'); liveT0 = performance.now(); watchVideoFrames();
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { if (S.mode === 'live') wake = l; else l.release(); }).catch(() => {}); } catch {}
  liveLoop();
}
const PERF = { saver: false, tier: 0, t: 0, max: [1152, 864, 720, 640], gap: [20, 30, 70, 110], harm: [900, 1400, 2000, 3000] };
let caps = {}; // preview size; the photo itself is taken from the camera's full frame
async function tuneCamera() { // ask for continuous autofocus / exposure / white balance where the browser allows it (Chrome Android)
  const tr = stream && stream.getVideoTracks()[0]; caps = {};
  try { caps = tr.getCapabilities ? tr.getCapabilities() : {}; } catch {}
  const adv = {};
  for (const k of ['focusMode', 'exposureMode', 'whiteBalanceMode']) if (caps[k] && caps[k].includes('continuous')) adv[k] = 'continuous';
  if (Object.keys(adv).length) { try { await tr.applyConstraints({ advanced: [adv] }); } catch {} }
}
async function focusAt(nx, ny) { // tap to focus (where supported)
  const tr = stream && stream.getVideoTracks()[0]; if (!tr || !caps.pointsOfInterest) return false;
  const adv = { pointsOfInterest: [{ x: S.mirror ? 1 - nx : nx, y: ny }] };
  if (caps.focusMode && caps.focusMode.includes('single-shot')) adv.focusMode = 'single-shot';
  if (caps.exposureMode && caps.exposureMode.includes('single-shot')) adv.exposureMode = 'single-shot';
  try { await tr.applyConstraints({ advanced: [adv] }); return true; } catch { return false; }
}
let wake = null;
function stopLive() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } if (wake) { try { wake.release(); } catch {} wake = null; } }
function goIdle(msg) { stopLive(); resetLocks(); S.mode = 'idle'; S.lm = null; S.hasMask = false; setHud2(''); drawIdleBackdrop(); updateUI(); setHud(msg || (CAN_LIVE ? 'เปิดกล้อง หรือถ่ายรูปได้เลย' : 'ถ่ายรูปหรือเลือกรูปได้เลย')); startPop(); }
document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode === 'live') goIdle('พักกล้องไว้ให้แล้ว · แตะเปิดกล้องเพื่อถ่ายต่อ'); }); // switched apps or locked the phone: the camera must not keep running
try { if (navigator.getBattery) navigator.getBattery().then((b) => { const f = () => { PERF.saver = !b.charging && b.level < .25; }; f(); b.addEventListener('levelchange', f); b.addEventListener('chargingchange', f); }).catch(() => {}); } catch {} // Android: under 25 % and unplugged → gentler pace
let poseEnd = 0, poseStart = 0;
async function liveLoop() {
  if (S.mode !== 'live') return;
  if (!busy && video.readyState >= 2 && performance.now() - poseEnd > PERF.gap[PERF.tier] && performance.now() - poseStart > (PERF.saver ? 100 : 64)) { busy = true; const t0 = poseStart = performance.now(); STATS.poses++; try { await pose.send({ image: poseSrc(video, 512) }); } catch {} poseEnd = performance.now(); STATS.poseMs += (poseEnd - t0 - STATS.poseMs) * .15; STATS.fps += (1000 / Math.max(1, poseEnd - t0) - STATS.fps) * .1; busy = false; } // the 20 ms gap lets a picture frame through between two body reads
  requestAnimationFrame(liveLoop);
}
let liveN = 0, liveT0 = 0;
function onLive(r) {
  if (S.mode !== 'live') return;
  takeResults(r, S.mirror, true);
  const now = performance.now(), found = !!(r && r.poseLandmarks && r.poseLandmarks.length);
  if (found) { if (!present) { present = true; if (now - lastSeen > 8000 || !lastSeen) { STATS.entrances++; startEnter(); } } lastSeen = now; }
  else { STATS.lost++; if (present && now - lastSeen > 4000) { present = false; S.lm = null; S.hasMask = false; TRK.reset(); PL.init = false; } if (now - lastSeen > 8000) resetLocks(); }
  if (!found && !FLR.pin && now - Math.max(lastSeen, liveT0) > 120000) { goIdle('ไม่เห็นใครในกล้อง 2 นาที เลยพักกล้องไว้ให้ · แตะเปิดกล้องเพื่อถ่ายต่อ'); return; }
  if (++liveN % 10 === 0) estimateLight();
  if (liveN % 5 === 0) setHud2(`${found ? (PL.modeLock === 'selfie' ? 'เซลฟี่' : PL.modeLock === 'side' ? 'เต็มตัว' : 'เห็นตัวคุณ') + (PL.dist ? ` · ห่าง ${PL.dist.toFixed(1)} ม.` : '') : 'ยังไม่เห็นตัวคน'} · ${lightText()}${` · ภาพ ${STATS.draw.toFixed(0)}/วิ · จับร่าง ${STATS.poseMs.toFixed(0)}ms(${POSE_MC ? 'full' : 'lite'}) · ระดับ ${PERF.tier}${PERF.saver ? ' · ประหยัดแบต' : ''} · GPU ${COMP.ok ? 'ok' : 'ปิด'}/${ENH.ok ? 'ok' : 'ปิด'} · ${S.W}×${S.H}`}${floorOn() ? ` · พื้น: กล้องสูง ${FLR.h.toFixed(2)} ม.${FLR.hCal === 2 ? ` (เท้า ${HCAL.feet.length})` : FLR.hCal === 1 ? ` (ลำตัว ${HCAL.body.length})` : ' (ประมาณ)'}${FLR.pin ? ' · ปักจุดแล้ว' : ''}` : ''}`);
}
function grabVideo() {
  const vw = video.videoWidth, vh = video.videoHeight; // phone rotated → follow the new aspect
  if (vw && vh && Math.abs(vw / vh - S.W / S.H) > .05) { const sc = Math.min(1, PERF.max[PERF.tier] / Math.max(vw, vh)); setSize(vw * sc, vh * sc); }
  if (S.enh && ENH.ok && vw && PERF.tier < 3) {
    try {
      if (liveN % 10 === 0 || !EP.ready) { // re-measure the light, then ease toward it (no flicker)
        const P = autoParams(measure(video), 'live'); if (!EP.ready) Object.assign(EP, P, { ready: true }); EP.tgt = P; EP.rad = 1; EP.thr = P.thr;
      }
      if (EP.tgt) for (const k of ['bp', 'wp', 'gam', 'sat', 'shp']) EP[k] += (EP.tgt[k] - EP[k]) * .08;
      liveC = ENH.draw(video, vw, vh, S.mirror, EP); frameStale = true; if (!COMP.ok) syncFrame(); personSrc = frame; return;
    } catch {}
  }
  liveC = null; frameStale = false;
  fctx.save(); if (S.mirror) { fctx.translate(S.W, 0); fctx.scale(-1, 1); } fctx.drawImage(video, 0, 0, S.W, S.H); fctx.restore(); }
const STILL_MAX = 2560; // final photo size cap (safe for iPhone canvas memory)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(() => r()) : setTimeout(r, 40)));
function faceRoi() { // head+shoulders box, in video coordinates (un-mirrored)
  const ids = [0, 2, 5, 7, 8, 11, 12].filter(lmVis); if (ids.length < 2) return null;
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0; for (const i of ids) { const p = S.lm[i]; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const pad = .12, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  x0 = Math.max(0, x0 - pad); x1 = Math.min(1, x1 + pad); y0 = Math.max(0, y0 - pad); y1 = Math.min(1, y1 + pad);
  const vx0 = S.mirror ? 1 - x1 : x0;
  return { x: vx0, y: y0, w: x1 - x0, h: y1 - y0, dx: cx, dy: S.lm[0] ? S.lm[0].y : cy };
}
const shC = document.createElement('canvas'), shx = shC.getContext('2d', { willReadFrequently: true });
function sharpness(src, roi) { // variance of the Laplacian: higher = sharper (less shake/blur)
  const sw = src.width, sh = src.height, r = roi || { x: .2, y: .15, w: .6, h: .6 };
  const w = 160, h = Math.max(40, Math.round(160 * (r.h * sh) / (r.w * sw)));
  shC.width = w; shC.height = h; shx.drawImage(src, r.x * sw, r.y * sh, r.w * sw, r.h * sh, 0, 0, w, h);
  const d = shx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  let n = 0, s1 = 0, s2 = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; s1 += l; s2 += l * l; n++; }
  return n ? s2 / n - (s1 / n) ** 2 : 0;
}
async function bestFrame(n, roi, now = false, budget = 1e9) { // burst: keep the sharpest of n frames (now = start from the frame on screen this instant)
  let best = null, bestS = -1, tmp = document.createElement('canvas'); const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    if (!(now && i === 0)) { const left = budget - (performance.now() - t0); if (left <= 0) break; if (await Promise.race([nextFrame().then(() => 1), sleep(left).then(() => 0)]) === 0) break; }
    const vw = video.videoWidth, vh = video.videoHeight; tmp.width = vw; tmp.height = vh; tmp.getContext('2d').drawImage(video, 0, 0, vw, vh);
    const sc = sharpness(tmp, roi); if (sc > bestS) { bestS = sc; const t = best || document.createElement('canvas'); best = tmp; tmp = t; }
  }
  return best;
}
const SND = { ctx: null };
function snd(kind) { // tiny synthesized sounds: no audio files
  if (S.sound === false) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = SND.ctx || (SND.ctx = new AC()); if (c.state === 'suspended') c.resume();
    const t = c.currentTime, out = c.createGain(); out.connect(c.destination);
    if (kind === 'shutter') {
      const n = c.createBufferSource(), b = c.createBuffer(1, c.sampleRate * .09, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3) * (i < 300 || (i > 1800 && i < 2200) ? 1 : .25);
      n.buffer = b; const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800; n.connect(hp); hp.connect(out); out.gain.value = .5; n.start(t);
    } else { // 'hello': two soft rising notes when she comes in · 'yay': three notes after the photo
      const notes = kind === 'yay' ? [659, 784, 1047] : [523, 784];
      notes.forEach((fq, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = fq; const s0 = t + i * .11;
        g.gain.setValueAtTime(0, s0); g.gain.linearRampToValueAtTime(.16, s0 + .02); g.gain.exponentialRampToValueAtTime(.001, s0 + .32); o.connect(g); g.connect(out); o.start(s0); o.stop(s0 + .35); });
    }
  } catch {}
}
function flash() { // white shutter flash
  let f = $('shotFlash');
  if (!f) { f = document.createElement('div'); f.id = 'shotFlash'; f.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:50;transition:opacity .28s ease-out'; document.body.appendChild(f); }
  f.style.transition = 'none'; f.style.opacity = '.85'; void f.offsetWidth; f.style.transition = 'opacity .28s ease-out'; f.style.opacity = '0';
  try { navigator.vibrate && navigator.vibrate(18); } catch {}
}
async function boostResolution(tr) { // ask the sensor for its largest video size just for the shot
  try {
    const c = tr.getCapabilities ? tr.getCapabilities() : {}, mw = c.width && c.width.max, mh = c.height && c.height.max;
    const cur = Math.max(video.videoWidth, video.videoHeight); if (!mw || !mh || Math.max(mw, mh) <= cur * 1.15) return false;
    await Promise.race([tr.applyConstraints({ width: { ideal: mw }, height: { ideal: mh } }), sleep(1500)]);
    const t0 = performance.now(); while (performance.now() - t0 < 1500 && Math.max(video.videoWidth, video.videoHeight) <= cur) await sleep(60);
    await nextFrame(); await nextFrame(); return Math.max(video.videoWidth, video.videoHeight) > cur;
  } catch { return false; }
}
let shooting = false, harmDirty = true;
async function shoot() { // instant: the moment you press is the photo
  if (shooting || S.mode !== 'live') return; shooting = true; flash(); snd('shutter'); setTimeout(() => snd('yay'), 450); const tPress = performance.now();
  holdShot();
  const aspect = S.W / S.H, mir = S.mirror, roi = faceRoi(); FLR.frozen = floorOn() ? { q: FLR.q.clone(), mir } : null; // the photo keeps the ground exactly as it was measured
  const still = await bestFrame(3, roi, true, 90);   // this frame + up to two more within 90 ms, keep the sharpest
  let how = 'ถ่ายทันที';
  const sw = still.width, sh = still.height;
  let cw = sw, ch = sw / aspect; if (ch > sh) { ch = sh; cw = sh * aspect; }
  const cx = (sw - cw) / 2, cy = (sh - ch) / 2, sc = Math.min(1, STILL_MAX / Math.max(cw, ch));
  const keepLm = S.lm; setSize(cw * sc, ch * sc);
  sctx.save(); if (mir) { sctx.translate(S.W, 0); sctx.scale(-1, 1); } sctx.imageSmoothingQuality = 'high'; sctx.drawImage(still, cx, cy, cw, ch, 0, 0, S.W, S.H); sctx.restore();
  how = `${how} · กล้อง ${sw}×${sh}`;
  liveC = null; frameStale = false; stopLive(); stillKind = 'stream'; AI.shot = (AI.shot || 0) + 1; enhanceStill(); STATS.shotMs = Math.round(performance.now() - tPress); S.lm = keepLm; S.mode = 'photo'; S.mirror = false; present = true; PL.alpha = 1; PL.keepLocks = true; updateUI(); setHud('กำลังเก็บรายละเอียด…');
  S.shotFront = S.facing === 'user'; measureNoise(); estimateLight(true); try { const r = await detectStill(frame); takeResults(r, false); afterDetect(); } finally { shooting = false; harmDirty = true; }
  estimateLight(true); setHud2(`รูป ${S.W}×${S.H} · ${how} · ${lightText()}`); dirty = true;
}

// ---------------- composite ----------------
const CONN = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32], [9, 10]];
function rrect(x, y, w, h, r) { octx.beginPath(); octx.roundRect ? octx.roundRect(x, y, w, h, r) : octx.rect(x, y, w, h); }
function drawSkeleton(f) {
  const W = S.W, H = S.H, u = Math.min(W, H) / 100, x = octx;
  if (S.lm) {
    x.lineWidth = Math.max(2, .55 * u); x.strokeStyle = '#c9a24a';
    for (const [a, b] of CONN) { if (!lmVis(a) || !lmVis(b)) continue; x.beginPath(); x.moveTo(S.lm[a].x * W, S.lm[a].y * H); x.lineTo(S.lm[b].x * W, S.lm[b].y * H); x.stroke(); }
    for (let i = 0; i < 33; i++) { if (!lmVis(i)) continue; x.beginPath(); x.arc(S.lm[i].x * W, S.lm[i].y * H, Math.max(3, .75 * u), 0, 7); x.fillStyle = i < 11 ? '#fff' : '#151413'; x.fill(); x.lineWidth = Math.max(1.5, .3 * u); x.strokeStyle = '#fff'; x.stroke(); }
  }
  if (S.m) {
    x.setLineDash([2 * u, 1.4 * u]); x.lineWidth = Math.max(2, .4 * u); x.strokeStyle = 'rgba(255,255,255,.9)';
    x.beginPath(); x.moveTo(0, S.m.floorY); x.lineTo(W, S.m.floorY); x.stroke(); x.setLineDash([]);
    const txt = `1 ม. ≈ ${Math.round(S.m.ppm)} px · ห่างกล้อง ≈ ${(f / S.m.ppm).toFixed(1)} ม.${S.m.feetIn ? '' : ' · พื้นประมาณจากสะโพก'}`;
    x.font = `500 ${Math.max(12, 2.6 * u)}px "IBM Plex Sans Thai", sans-serif`; const tw = x.measureText(txt).width;
    const ty = Math.min(H - 6 * u, Math.max(5 * u, S.m.floorY - 2 * u));
    x.fillStyle = 'rgba(18,18,18,.78)'; rrect(2 * u, ty - 3.6 * u, tw + 3 * u, 5 * u, 1.2 * u); x.fill();
    x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(txt, 3.5 * u, ty - 1.1 * u); x.textBaseline = 'alphabetic';
  }
}
function pace() {
  const km = parseFloat(String(S.km).replace(',', '.')); const p = String(S.time).split(':').map(Number);
  const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : (p[0] || 0) * 60 + (p[1] || 0);
  if (!(km > 0) || !(sec > 0)) return '–';
  const s = Math.round(sec / km); return `${Math.floor(s / 60)}'${String(s % 60).padStart(2, '0')}"`;
}
function drawCard() { // the run, laid over the bottom of the photo like a story: place · big distance · time / pace / heart · reward pill · route · PODM
  const W = S.W, H = S.H, u = Math.min(W / 100, H / 150), x = octx, L = 6 * u; // the story layout of the reference (big distance · time / pace / heart); on a 3:4 photo only a little smaller, so it keeps the same proportions
  x.save();
  const g = x.createLinearGradient(0, H - 64 * u, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.4, 'rgba(0,0,0,.26)'); g.addColorStop(1, 'rgba(0,0,0,.66)');
  x.fillStyle = g; x.fillRect(0, H - 64 * u, W, 64 * u);
  x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 1.4 * u; x.shadowOffsetY = .2 * u;
  const TH = '"IBM Plex Sans Thai", Kanit, sans-serif';
  if (S.where) { x.fillStyle = 'rgba(255,255,255,.96)'; x.font = `500 ${3 * u}px ${TH}`; x.fillText(String(S.where).slice(0, 48), L, H - 44.5 * u, W - 2 * L); }
  const kmN = parseFloat(String(S.km).replace(',', '.')) || 0, km = String(Math.round(kmN * 100) / 100);
  x.fillStyle = '#fff'; x.font = `700 ${16.5 * u}px Kanit, sans-serif`; x.fillText(km, L - .6 * u, H - 28.2 * u);
  const kw = x.measureText(km).width; x.font = `500 ${3.8 * u}px ${TH}`; x.fillStyle = 'rgba(255,255,255,.92)'; x.fillText('กม.', L + kw + 1.2 * u, H - 28.2 * u);
  const cols = [[S.time || '–', 'เวลา'], [pace(), 'เพซ /กม.']]; if (S.hr && String(S.hr).trim()) cols.push([String(S.hr).trim().slice(0, 4), 'หัวใจ']);
  let cx = L; for (const [v, lab] of cols) {
    x.fillStyle = '#fff'; x.font = `700 ${5.2 * u}px Kanit, sans-serif`; x.fillText(v, cx, H - 19.3 * u); const vw = x.measureText(v).width;
    x.fillStyle = 'rgba(255,255,255,.82)'; x.font = `500 ${2.5 * u}px ${TH}`; x.fillText(lab, cx, H - 15 * u); cx += Math.max(vw, x.measureText(lab).width) + 5.4 * u;
  }
  if (S.badge && String(S.badge).trim()) { // reward pill
    const t = '🔥 ' + String(S.badge).trim().slice(0, 36); x.font = `500 ${2.7 * u}px ${TH}`; const tw = x.measureText(t).width, ph = 5.2 * u, py = H - 12.4 * u;
    x.shadowColor = 'transparent'; x.fillStyle = 'rgba(22,22,22,.74)'; rrect(L, py, tw + 5 * u, ph, ph / 2); x.fill();
    x.fillStyle = '#eccb78'; x.fillText(t, L + 2.5 * u, py + ph * .68);
  }
  // route: a small loop in gold with the finish dot (a stand-in shape until the app hands over the real track)
  { const ox = W - 26 * u, oy = H - 35.5 * u, sx = 19 * u, sy = 13.5 * u, P = [[.08, .5], [.1, .22], [.3, .2], [.42, .06], [.62, .12], [.78, .04], [.95, .2], [.93, .5], [.98, .78], [.82, .95], [.6, .84], [.4, .92], [.2, .86], [.12, .7]];
    x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 1.2 * u; x.strokeStyle = '#eccb78'; x.lineWidth = .75 * u; x.lineJoin = x.lineCap = 'round'; x.beginPath();
    const pt = (k) => { const q = P[(k + P.length) % P.length]; return [ox + q[0] * sx, oy + q[1] * sy]; };
    for (let k = 0; k < P.length; k++) { const a = pt(k), b = pt(k + 1), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (!k) { const z = pt(-1); x.moveTo((z[0] + a[0]) / 2, (z[1] + a[1]) / 2); } x.quadraticCurveTo(a[0], a[1], m[0], m[1]); }
    x.closePath(); x.stroke();
    const e = pt(9); x.fillStyle = '#fff'; x.beginPath(); x.arc(e[0], e[1], 1.05 * u, 0, 7); x.fill(); x.strokeStyle = '#eccb78'; x.lineWidth = .45 * u; x.stroke(); }
  // PODM mark
  { const hx = W - 20.3 * u, hy = H - 10.2 * u, r = 1.35 * u; x.shadowColor = 'rgba(0,0,0,.45)'; x.fillStyle = '#eccb78'; x.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; x[k ? 'lineTo' : 'moveTo'](hx + r * Math.cos(a), hy + r * Math.sin(a)); } x.closePath(); x.fill();
    x.fillStyle = '#fff'; x.font = `700 ${3 * u}px Kanit, sans-serif`; let lx = hx + 2.6 * u; for (const ch of 'PODM') { x.fillText(ch, lx, hy + 1.05 * u); lx += x.measureText(ch).width + .55 * u; } }
  x.restore();
}
// camera grain on the character so she sits in the photo instead of on top of it (as ARKit/RealityKit do)
const grain = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const im = x.createImageData(128, 128);
  for (let i = 0; i < im.data.length; i += 4) { const v = 128 + (Math.random() - .5) * 110; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  x.putImageData(im, 0, 0); return c; })();
let grainPat = null;
function drawCharacter(t) {
  const g = S.enh && S.mode !== 'idle' ? .05 + .1 * (1 - Math.min(1, (S.lum ?? .5) / .6)) : 0;
  if (!g) { octx.globalAlpha = PL.alpha; octx.drawImage(renderer.domElement, 0, 0); octx.globalAlpha = 1; return; }
  if (!grainPat) grainPat = cctx.createPattern(grain, 'repeat');
  cctx.globalCompositeOperation = 'copy'; cctx.drawImage(renderer.domElement, 0, 0);
  cctx.save(); cctx.globalCompositeOperation = 'overlay'; cctx.globalAlpha = g; const o = S.mode === 'live' ? (t * 997) % 128 : 0;
  cctx.translate(-o, -o * .7); cctx.fillStyle = grainPat; cctx.fillRect(o, o * .7, S.W, S.H); cctx.restore();
  cctx.globalCompositeOperation = 'destination-in'; cctx.drawImage(renderer.domElement, 0, 0); cctx.globalCompositeOperation = 'source-over';
  octx.globalAlpha = PL.alpha; octx.drawImage(cutC, 0, 0); octx.globalAlpha = 1;
}
function draw(t) {
  if (S.mode === 'photo' && FLAT.c) { // the finished photo is one flat picture: nothing in it is re-rendered or moves any more
    octx.drawImage(FLAT.c, 0, 0, S.W, S.H); if (AI.cap) return;
    if (AI.img && AI.on) { octx.drawImage(aiPic(), 0, 0, S.W, S.H); aiFinish(octx, S.W, S.H); }
    if (S.card) drawCard(); return;
  }
  if (!model) return;
  const f = place(S.mode === 'live');
  if (pop < 1) { pop = Math.min(1, (performance.now() - popT0) / 520); }
  const e = pop < 1 ? 1 - Math.pow(1 - pop, 3) * .12 : 1; // settles in gently (no overshoot)
  rig.scale.setScalar(S.size * Math.max(.001, S.mode === 'idle' ? e : 1));
  rig.visible = PL.visible;
  rig.updateMatrixWorld(true);
  applyPose(t, PL.side, PL.tilt, PL.blend);
  updateFace(t, Math.min(.1, Math.max(.001, t - (FACE.lastT || t)))); FACE.lastT = t;
  applyLight(Math.min(.25, Math.max(.001, t - (LRIG.lastT || t)))); LRIG.lastT = t;
  renderer.render(scene, camera);
  if (rig.visible && S.mode !== 'idle' && (harmDirty || performance.now() - HARM.t > (S.mode === 'photo' ? 400 : PERF.harm[PERF.tier]))) { try { measureHarmony(renderer.domElement); } catch { HARM.ok = false; } harmDirty = false; }
  const occ = S.hasMask && S.mode !== 'idle' && !!S.lm;          // you are always the front layer
  const blur = S.mode === 'idle' || !PL.D0 ? 0 : (Math.max(S.mode === 'photo' ? .3 : .2, Math.min(2.5, Math.max(0, (PL.D - PL.D0) / Math.max(PL.D0, .1) * 4))) + LRIG.cur.soft) * Math.max(1, Math.max(S.W, S.H) / 1400);
  const grain = S.mode === 'idle' ? 0 : S.mode === 'photo' && HARM.noise ? Math.max(.012, HARM.noise * 3.4) * (.85 + .15 * LRIG.cur.grain) : S.enh ? (.05 + .1 * (1 - Math.min(1, (S.lum ?? .5) / .6))) * .4 * LRIG.cur.grain : 0;
  const lk0 = S.mode === 'idle' ? null : LOOKS[S.look] || null, look = lk0 && S.mode === 'live' ? { a: [lk0.a[0], lk0.a[1], lk0.a[2], 0], b: lk0.b } : lk0, // live preview shows the same grade (without the still grain)
  hK = (S.noHarm ? 0 : S.mode === 'photo' ? 1 : S.mode === 'live' ? .9 : 0) * (TEX_MODEL ? .3 : 1); // PODM B's own colours are already natural: only a light pull toward the person's tones
  let done = false;
  if (COMP.ok) {
    try {
      const gsrc = S.mode === 'live' && liveC ? liveC : frame;
      lastCO = { frame: gsrc, person: personSrc === frame ? gsrc : personSrc, char: renderer.domElement, mask: maskC, occ, mir: S.maskMir, alpha: rig.visible ? PL.alpha : 0, blur, grain, seed: S.mode === 'live' ? (t * 37) % 100 : 0, harm: HARM, hK, wK: hK * .12, look, sat: S.mode === 'idle' ? 1 : LRIG.cur.sat, haze: S.mode === 'idle' ? 0 : LRIG.cur.haze * .4, hazeC: LRIG.cur.skyC, shK: S.noShadow || S.mode === 'idle' ? 0 : .3 + .3 * LRIG.cur.hard, shD: shadowDir() };
      lastCO.mkl = S.mode === 'photo' && S.ai && HARM.mkl ? HARM.mkl : null;
      if (lastCO.mkl) { const mk = lastCO.mkl; if (mk.k < 1) { mk.k = Math.min(1, mk.k + .07); animUntil = Math.max(animUntil, performance.now() + 400); } lastCO.hK *= 1 - (1 - HARM.statK) * mk.k; } // the learned match takes over most of the colour work from the measured one
      octx.drawImage(COMP.draw(lastCO), 0, 0);
      done = true;
    } catch { done = false; }
  }
  if (!done) { // 2D fallback
    syncFrame(); octx.drawImage(frame, 0, 0);
    if (rig.visible) drawCharacter(t);
    if (occ) {
      cctx.save(); cctx.globalCompositeOperation = 'copy'; if (S.maskMir) { cctx.translate(S.W, 0); cctx.scale(-1, 1); } cctx.drawImage(maskC, 0, 0, S.W, S.H); cctx.restore();
      cctx.globalCompositeOperation = 'source-in'; cctx.drawImage(personSrc, 0, 0); cctx.globalCompositeOperation = 'source-over';
      octx.drawImage(cutC, 0, 0);
    }
  }
  if (AI.cap) return;                                       // a clean picture (for baking / the AI): no ring, no floor grid, no card
  if (S.mode === 'photo' && !FLAT.c) { // is the picture still changing? (she eases into place, the light settles, the body mask fades in…) — it is baked only once it has stood still
    if (!FLAT.hc) { FLAT.hc = document.createElement('canvas'); FLAT.hc.width = 24; FLAT.hc.height = 32; FLAT.hx = FLAT.hc.getContext('2d', { willReadFrequently: true }); }
    FLAT.hx.drawImage(out, 0, 0, 24, 32); const d = FLAT.hx.getImageData(0, 0, 24, 32).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + (d[i] >> 3) + (d[i + 1] >> 3) * 3 + (d[i + 2] >> 3) * 7) | 0;
    if (h !== FLAT.hash) { FLAT.hash = h; FLAT.hashT = performance.now(); }
  }
  if (FLAT.hold) { octx.drawImage(FLAT.hold, 0, 0, S.W, S.H); if (S.mode === 'photo' && S.card) drawCard(); return; } // shutter pressed: the last picture stands still (grid gone) while the photo is finished behind it
  if (ring && S.mode === 'live' && !shooting && performance.now() - ring.t < 700) { const u = Math.min(S.W, S.H) / 100; octx.strokeStyle = 'rgba(255,255,255,.9)'; octx.lineWidth = Math.max(2, .4 * u); octx.beginPath(); octx.arc(ring.x, ring.y, 7 * u, 0, 7); octx.stroke(); }
  if (S.mode === 'live' && !shooting && !FLAT.hold && floorOn()) drawFloor(); else FLR.hit = false;
  if (FIXED && S.mode === 'live' && !shooting && !FLAT.hold && !AI.cap && S.lock && S.lock.fixed) drawGuide(); // from the moment the shutter is pressed nothing of the floor guide is drawn any more, whatever happens to the capture
  if (AI.img && AI.on && S.mode === 'photo') { octx.drawImage(aiPic(), 0, 0, S.W, S.H); aiFinish(octx, S.W, S.H); }
  if (S.skel && S.mode !== 'idle') drawSkeleton(f);
  if (S.card && S.mode === 'photo') drawCard();
}
// battery: the picture is drawn only when it can have changed — the camera delivers 30 frames a second (not 60/120),
// a finished photo stands still, and the waiting character idles at 24.
let lastDraw = 0, animUntil = 0, vfNew = true, vfOn = false;
function watchVideoFrames() { if (vfOn || !video.requestVideoFrameCallback) return; vfOn = true; const f = () => { vfNew = true; video.requestVideoFrameCallback(f); }; video.requestVideoFrameCallback(f); }
function loop(now) {
  requestAnimationFrame(loop);
  if (document.hidden || !model) return;
  if (dirty) animUntil = now + 2500;                       // after any change: let light, face and colour match settle, then stop
  const busyAnim = performance.now() - enterT0 < 1100 || performance.now() - poseT0 < 450;
  const live = S.mode === 'live', idle = S.mode === 'idle';
  const animate = live || idle || pop < 1 || busyAnim || now < animUntil;
  if (S.mode !== 'photo') { FLAT.c = null; FLAT.sig = ''; }
  else { aiHold(); const sg = aiSig();
    if (dirty || shooting) FLAT.hashT = performance.now(); // something just changed and is not on screen yet: the stand-still clock starts over
    if (shooting) FLAT.t0 = now; // still being finished (sharpest frame, body re-read): the clock for "settled" starts after that
    if (sg !== FLAT.sig) { FLAT.first = FLAT.shot !== AI.shot; FLAT.shot = AI.shot; FLAT.sig = sg; FLAT.c = null; FLAT.t0 = now; FLAT.hashT = performance.now(); }
    else if (!FLAT.c && !S.ai && !S.skel && !AI.busy && !shooting && now - FLAT.t0 > 500 && performance.now() - (FLAT.hashT || 0) > 900 && (stillKind === 'stream' || (S.lm && rig.visible && PL.alpha > .98) || now - FLAT.t0 > 8000)) flatten(now); }
  if (FLAT.hold && (performance.now() - FLAT.holdT > 7000 || (S.mode !== 'photo' && !shooting))) { FLAT.hold = null; dirty = true; }
  if (S.autoAI && S.mode === 'photo' && FLAT.c && !AI.img && !AI.busy && AI.autoShot !== AI.shot && !window.PODM_APP) { AI.autoShot = AI.shot; aiRun(); } // straight after the shot (once per photo): the AI version is made without pressing anything
  if (AI.img && (S.mode !== 'photo' || aiSig2() !== AI.sig)) { aiReset(); if (S.mode === 'photo') setHud('รูปเปลี่ยนแล้ว · กด “แต่งด้วย AI” ใหม่ได้'); }
  if (S.mode === 'live' && liveN > 40 && !MKL.mod) mklLoad(); // fetch the colour network while they frame the shot, so the first photo doesn't wait for it
  if (S.mode !== 'photo') { if (HARM.mkl) { HARM.mkl = null; MKL.sig = null; } } else if (!animate && !dirty) mklKick();
  if (!animate && !dirty) return;
  const cap = live ? (PERF.saver ? 24 : 30) : idle && pop >= 1 ? 24 : 30;
  if (!dirty && now - lastDraw < 1000 / cap - 3) return;
  if (live && vfOn && !vfNew && now - lastDraw < 150) return; // no new camera frame yet: nothing to show
  lastDraw = now; vfNew = false; STATS.frames++;
  if (S.mode === 'live') grabVideo();
  draw(now / 1000); dirty = false;
  { // keep drawing while the light or the colour match is still moving (they ease in over a few seconds), stop once they rest
    const c = LRIG.cur, sig = c.key + c.amb * 3 + c.expo * 7 + c.rim * 5 + c.keyC.r * 17 + c.keyC.b * 19 + Math.round(HARM.eG * 25) + Math.round(HARM.gS[0] * 25) * 3 + Math.round(HARM.gS[2] * 25) * 7; // (the colour match is re-measured with a little noise: count only real steps)
    if (Math.abs(sig - (loop.sig || 0)) > 4e-3) animUntil = Math.max(animUntil, now + 1500); loop.sig = sig;
  }
  if (S.mode === 'live' && !shooting && liveN > 15) { // (once the tracker is warmed up) every 3 s: under 17 pictures a second → step down one level (never back up: no see-sawing)
    if (!PERF.t) PERF.t = now + 2500;
    else if (now - PERF.t > 3000) { PERF.t = now; if (STATS.draw < 17 && PERF.tier < 3) { PERF.tier++; const vw = video.videoWidth, vh = video.videoHeight; if (vw && vh) { const sc = Math.min(1, PERF.max[PERF.tier] / Math.max(vw, vh)), keep = S.lm; setSize(vw * sc, vh * sc); S.lm = keep; } } }
  } else PERF.t = 0;
  if (STATS.drawT) STATS.draw += (1000 / Math.max(1, now - STATS.drawT) - STATS.draw) * .1; STATS.drawT = now; // pictures per second actually drawn
}

// ---------------- save / share ----------------
let dl = null;
if (window.claude && typeof window.claude.use === 'function') window.claude.use('downloads').then((n) => { dl = n; updateUI(); }).catch(() => {});
const toBlob = () => new Promise((r) => out.toBlob(r, 'image/jpeg', .95));
function showPress(blob) {
  let d = $('pressDlg');
  if (!d) { d = document.createElement('dialog'); d.id = 'pressDlg'; d.style.cssText = 'border:0;border-radius:18px;padding:14px;max-width:min(92vw,560px);background:var(--bg);color:var(--ink)';
    d.innerHTML = '<p style="margin:0 0 10px;font-weight:600">กดค้างที่รูปเพื่อบันทึก</p><img style="width:100%;border-radius:12px;display:block" alt="รูปพร้อมน้อง"><button class="btn" style="margin-top:10px">ปิด</button>';
    d.querySelector('button').onclick = () => d.close(); document.body.appendChild(d); }
  const im = d.querySelector('img'); if (im.src) URL.revokeObjectURL(im.src); im.src = URL.createObjectURL(blob); d.showModal ? d.showModal() : d.setAttribute('open', '');
}
async function save() {
  const blob = await toBlob(); const name = 'PODM-after-run.jpg';
  if (dl) { try { await dl.save({ filename: name, data: blob }); setHud('บันทึกรูปแล้ว'); } catch (e) { if (e && e.code === 'declined') return; showPress(blob); } return; }
  if (IS_TOP) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setHud(/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'กด “ดาวน์โหลด” รูปจะลงแอปไฟล์ · จะเก็บลงแอปรูปภาพ ให้กดปุ่มแชร์ทางขวา แล้วเลือก “บันทึกรูปภาพ”' : 'บันทึกรูปลงเครื่องแล้ว'); return; }
  showPress(blob);
}
const CAN_SHARE = (() => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })); } catch { return false; } })();
async function share() { // the right button: the phone's own share sheet (pick the app or person); where a browser has none, the picture is copied so it can be pasted anywhere
  const blob = await toBlob(); const file = new File([blob], 'PODM-after-run.jpg', { type: 'image/jpeg' });
  if (CAN_SHARE) { try { await navigator.share({ files: [file], title: 'วิ่งจบแล้ว กับ PODM' }); } catch {} return; }
  try { const c = document.createElement('canvas'), im = await createImageBitmap(blob); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); const png = await new Promise((r) => c.toBlob(r, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); setHud('คัดลอกรูปแล้ว · วางในแชตหรือโพสต์ที่ต้องการได้เลย'); } catch { showPress(blob); }
}


// ---------------- UI ----------------
function updateUI() {
  const idle = S.mode === 'idle', live = S.mode === 'live', photo = S.mode === 'photo';
  document.body.dataset.mode = S.mode; aiUI();
  $('cta').hidden = !idle; $('bLive').hidden = !CAN_LIVE; $('bCam').classList.toggle('gold', !CAN_LIVE);
  $('bShot').hidden = !live; $('bFlip').hidden = !live; if ($('bNative')) $('bNative').hidden = !live;
  $('bSave').hidden = !photo; $('bNew').hidden = idle; $('bReset').hidden = !(photo || (live && (FLR.pin || S.lock || S.drag.x || S.drag.y)));
  $('bShare').hidden = !(photo && IS_TOP);
  stageEl.classList.toggle('edit', photo);
  dirty = true;
}
function bindRadio(name, keyName) {
  for (const el of document.querySelectorAll(`input[name=${name}]`)) {
    el.checked = el.value === S[keyName];
    el.addEventListener('change', () => { if (el.checked) { S[keyName] = el.value; if (keyName === 'place' || keyName === 'side') S.drag = { x: 0, y: 0 }; else if (keyName === 'light') { if (S.mode !== 'idle') { estimateLight(); if (S.mode === 'photo') setTimeout(() => setHud2(lightText()), 1300); } } else poseT0 = performance.now(); saveSettings(); dirty = true; } });
  }
}
bindRadio('pose', 'pose'); bindRadio('place', 'place'); bindRadio('side', 'side'); bindRadio('mood', 'mood'); bindRadio('look', 'look'); bindRadio('light', 'light');
const size = $('size'); size.value = Math.round(S.size * 100); $('sizeV').textContent = size.value + '%';
size.addEventListener('input', () => { S.size = size.value / 100; $('sizeV').textContent = size.value + '%'; saveSettings(); dirty = true; });
$('tSkel').checked = S.skel; $('tCard').checked = S.card;
const moodNote = () => { const e = $('moodNote'); if (e) e.textContent = S.mood === 'auto' ? `อัตโนมัติ: ${({ joy: 'ร่าเริง', tired: 'เหนื่อย', smile: 'ยิ้ม', normal: 'หน้านิ่ง' })[runMood()[0]]} (${runMood()[1]})` : ''; };
for (const [id, k] of [['tFollow', 'follow'], ['tPb', 'pb']]) if ($(id)) { $(id).checked = k === 'follow' ? S.follow !== false : !!S.pb; $(id).addEventListener('change', (e) => { S[k] = e.target.checked; saveSettings(); poseT0 = performance.now(); moodNote(); dirty = true; }); }
for (const id of ['km', 'time']) $(id).addEventListener('input', () => setTimeout(moodNote, 0));
for (const el of document.querySelectorAll('input[name=mood]')) el.addEventListener('change', () => setTimeout(moodNote, 0));
setTimeout(moodNote, 0);
if ($('tFloor')) { $('tFloor').checked = S.floor !== false; $('tFloor').addEventListener('change', (e) => { S.floor = e.target.checked; saveSettings(); if (!S.floor && FLR.pin) setPin(null); dirty = true; }); }
if ($('tSound')) { $('tSound').checked = S.sound !== false; $('tSound').addEventListener('change', (e) => { S.sound = e.target.checked; saveSettings(); if (S.sound) snd('hello'); }); }
$('tSkel').addEventListener('change', (e) => { S.skel = e.target.checked; saveSettings(); dirty = true; });
for (const r of document.querySelectorAll('input[name=engine]')) { r.checked = r.value === (S.engine === 'qwen' ? 'qwen' : 'flux'); r.addEventListener('change', () => { if (r.checked) { S.engine = r.value; saveSettings(); dirty = true; setHud(r.value === 'qwen' ? 'เลือก Qwen แล้ว · กด ✨ เพื่อแต่งรูปนี้ใหม่' : 'เลือก FLUX แล้ว · กด ✨ เพื่อแต่งรูปนี้ใหม่'); } }); }
if ($('login')) { $('login').addEventListener('submit', (e) => { e.preventDefault(); const v = String($('lgMail').value || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { $('lgMsg').textContent = 'อีเมลยังไม่ถูกต้อง · ลองตรวจอีกครั้ง'; $('lgMail').focus(); return; }
    USER.mail = v; try { localStorage.setItem('podm-user', v); } catch {} userUI(); setHud(`ยินดีต้อนรับ ${v} · วันนี้แต่งรูปด้วย AI ได้อีก ${CAP.max > 0 ? CAP.left() + ' รูป' : 'ไม่จำกัด'}`); });
  $('bOut').addEventListener('click', () => gOut()); }
function gOut() { USER.mail = ''; USER.g = false; USER.sid = ''; try { localStorage.removeItem('podm-user'); localStorage.removeItem('podm-sid'); localStorage.removeItem('podm-cap'); } catch {} try { window.google.accounts.id.disableAutoSelect(); } catch {} if ($('lgMail')) $('lgMail').value = ''; userUI(); }
// Google sign-in: Google checks the account and hands back a signed ID token; only the e-mail in it is kept, on this device.
async function gCred(r) { const msg = (t) => { if ($('lgMsg')) $('lgMsg').textContent = t; };
  msg('กำลังตรวจบัญชีกับ Google…');
  try { const fd = new FormData(); fd.append('credential', String(r && r.credential || ''));
    const q = await fetch(AI.url.replace(/\/edit$/, '/login'), { method: 'POST', body: fd }), j = await q.json();
    if (!j || !j.sid || !j.email) throw new Error((j && j.error) || 'login');
    USER.mail = String(j.email).toLowerCase(); USER.g = true; USER.sid = j.sid; try { localStorage.setItem('podm-user', USER.mail); localStorage.setItem('podm-sid', USER.sid); } catch {}
    CAP.set(j.max, j.left); userUI(); setHud(`ยินดีต้อนรับ ${USER.mail} · วันนี้แต่งรูปด้วย AI ได้อีก ${CAP.max > 0 ? CAP.left() + ' รูป' : 'ไม่จำกัด'}`);
  } catch (e) { msg('เข้าด้วย Google ไม่สำเร็จ · ลองอีกครั้ง'); } }
function gInit(n = 0) { if (!GID || window.PODM_APP || !$('gBtn')) return;
  const g = window.google && window.google.accounts && window.google.accounts.id;
  if (!g) { if (n < 60) setTimeout(() => gInit(n + 1), 250); else if ($('lgMsg')) $('lgMsg').textContent = 'โหลดปุ่ม Google ไม่ได้ · ถ้าเปิดจากในแอป LINE/Facebook/IG ให้เปิดลิงก์นี้ใน Safari หรือ Chrome แทน'; return; }
  g.initialize({ client_id: GID, callback: gCred, auto_select: true, itp_support: true });
  g.renderButton($('gBtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'th', width: Math.min(320, Math.max(220, innerWidth - 76)) }); }
if (GID) { document.body.classList.add('glogin'); gInit(); }
window.__gCred = gCred;
userUI();
if ($('tAuto')) { $('tAuto').checked = S.autoAI !== false; $('tAuto').addEventListener('change', (e) => { S.autoAI = e.target.checked; saveSettings(); }); }
$('tAI').checked = S.ai; $('tAI').addEventListener('change', (e) => { S.ai = e.target.checked; saveSettings(); dirty = true; });
$('tCard').addEventListener('change', (e) => { S.card = e.target.checked; saveSettings(); dirty = true; });
if ($('tEnh')) { $('tEnh').checked = S.enh; $('tEnh').addEventListener('change', (e) => { S.enh = e.target.checked; saveSettings(); EP.ready = false; if (S.mode === 'photo') { enhanceStill(); estimateLight(); } dirty = true; }); }
$('km').value = S.km; $('time').value = S.time;
for (const k of ['where', 'hr', 'badge']) { const el = $(k); if (el) { el.value = S[k] ?? ''; el.addEventListener('input', (e) => { S[k] = e.target.value; saveSettings(); dirty = true; }); } }
$('km').addEventListener('input', (e) => { S.km = e.target.value; saveSettings(); dirty = true; });
$('time').addEventListener('input', (e) => { S.time = e.target.value; saveSettings(); dirty = true; });
$('bCam').onclick = () => $('fCam').click();
$('bPick').onclick = () => $('fPick').click();
$('fCam').onchange = (e) => { usePhoto(e.target.files[0]); e.target.value = ''; };
$('fPick').onchange = (e) => { usePhoto(e.target.files[0]); e.target.value = ''; };
$('bLive').onclick = () => { askMotion(); startLive(); };
$('bShot').onclick = shoot;
if ($('bNative')) $('bNative').onclick = () => $('fCam').click(); // the phone's own camera app: sharpest result
$('bFlip').onclick = () => { S.facing = S.facing === 'user' ? 'environment' : 'user'; askMotion();
  stopLive(); startLive(); };
$('bAI').onclick = aiRun;
$('bSave').onclick = save; $('bShare').onclick = share;
$('bNew').onclick = () => { if (S.mode === 'photo' && stillKind === 'stream' && CAN_LIVE) { askMotion(); startLive(); return; } goIdle(); };
$('bReset').onclick = () => { S.drag = { x: 0, y: 0 }; if (S.lock) { S.lock = null; fixedLock(); PL.switchT0 = performance.now(); if (S.mode === 'live') setHud(FIXED ? 'น้องกลับไปยืนที่เดิมทางขวาแล้ว' : 'ให้น้องเลือกที่ยืนเองแล้ว'); } if (FLR.pin) { setPin(null); if (S.mode === 'live') setHud('ให้น้องเลือกที่ยืนเองแล้ว'); } dirty = true; };
let drag = null;
let ring = null;
// Touch on the picture, before the shot and after it:
//   tap            → she is locked at that spot (on the scanned floor: pinned to the ground there; otherwise: held at that place in the frame)
//   one finger drag → slide her
//   two fingers     → pinch her bigger / smaller (the size then stays exactly what you set)
const PTS = new Map(); let pinch = null, lastTapT = 0;
const userSize = (v) => { S.size = Math.min(2.2, Math.max(.4, v)); const el = $('size'); if (el) { el.value = Math.round(S.size * 100); $('sizeV').textContent = Math.round(S.size * 100) + '%'; } dirty = true; };
function lockAt(px, py) { // hold her at this point of the frame (feet there; in a close selfie: her head)
  if (!PL.init || !rig.visible) return false;
  const W = S.W, H = S.H, f = .6 * Math.hypot(W, H), D = PL.D, selfie = PL.mode === 'selfie', up = selfie ? CHAR_H * S.size * .82 : 0;
  const ax = W / 2 + PL.X * f / D, ay = H / 2 - (PL.Y + up) * f / D;
  S.lock = { X: PL.X + (px - ax) * D / f, Y: PL.Y - (py - ay) * D / f, D, side: PL.side, selfie }; S.drag = { x: 0, y: 0 };
  PL.switchT0 = performance.now(); snd('hello'); updateUI(); dirty = true; return true;
}
function tapAt(e) {
  const b = out.getBoundingClientRect(), nx = (e.clientX - b.left) / b.width, ny = (e.clientY - b.top) / b.height, px = nx * S.W, py = ny * S.H;
  ring = { x: px, y: py, t: performance.now() };
  let P = null; if (floorOn() && (FLR.pin || !floorBusy()) && SCAN.done) { P = pxToFloor(px, py); if (P && !scanned(P)) P = null; }
  if (P) { S.lock = null; S.drag = { x: 0, y: 0 }; setPin(P); setHud('ล็อกน้องไว้ตรงนี้แล้ว · ลากเพื่อขยับ · ถ่าง/หุบสองนิ้วเพื่อย่อขยาย'); }
  else if (lockAt(px, py)) { if (FLR.pin) setPin(null); setHud('ล็อกน้องไว้ตรงนี้แล้ว · ลากเพื่อขยับ · ถ่าง/หุบสองนิ้วเพื่อย่อขยาย'); }
  focusAt(nx, ny);
}
out.addEventListener('pointerdown', (e) => {
  if (S.mode !== 'live' && S.mode !== 'photo') return;
  PTS.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { out.setPointerCapture(e.pointerId); } catch {}
  if (PTS.size === 2) { const [a, c] = [...PTS.values()]; pinch = { d: Math.hypot(a.x - c.x, a.y - c.y) || 1, s: S.size }; drag = null; return; }
  if (PTS.size > 2) return;
  drag = { x: e.clientX, y: e.clientY, ox: S.drag.x, oy: S.drag.y, moved: false, t: performance.now() };
});
out.addEventListener('pointermove', (e) => {
  if (PTS.has(e.pointerId)) PTS.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && PTS.size >= 2) { const [a, c] = [...PTS.values()]; userSize(pinch.s * Math.hypot(a.x - c.x, a.y - c.y) / pinch.d); return; }
  if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved) { if (Math.hypot(dx, dy) < 9) return; drag.moved = true; }
  const k = S.W / out.getBoundingClientRect().width; S.drag = { x: drag.ox + dx * k, y: drag.oy + dy * k }; dirty = true;
});
const endDrag = (e) => {
  PTS.delete(e.pointerId);
  if (pinch) { if (PTS.size < 2) { pinch = null; saveSettings(); setHud(`ขนาดน้อง ${Math.round(S.size * 100)}%`); } drag = null; return; }
  if (drag && e.type === 'pointerup') { if (!drag.moved && performance.now() - drag.t < 500 && S.mode === 'live') { const t = performance.now(); if (t - lastTapT < 320) { lastTapT = 0; $('bFlip').click(); } else { lastTapT = t; tapAt(e); } } else if (drag.moved) updateUI(); } // a quick second tap flips the camera (never the two fingers of a pinch lifting)
  drag = null;
};
out.addEventListener('pointerup', endDrag); out.addEventListener('pointercancel', endDrag);
document.addEventListener('visibilitychange', () => { dirty = true; });

// ---------------- boot ----------------
drawIdleBackdrop(); updateUI();
Promise.all([document.fonts.load('700 40px Kanit'), document.fonts.load('500 20px "IBM Plex Sans Thai"')]).catch(() => {}).then(() => { drawIdleBackdrop(); dirty = true; });
modelReady.then(() => {
  setHud(CAN_LIVE ? 'น้องพร้อมแล้ว · เปิดกล้องหรือถ่ายรูปได้เลย' : 'น้องพร้อมแล้ว · ถ่ายรูปหรือเลือกรูปได้เลย');
  startPop(); requestAnimationFrame(loop);
  ensurePose(false).then(() => { if (loading && S.mode === 'idle') { loading = false; setHud('พร้อมถ่าย · ตัวจับร่างกายโหลดเสร็จแล้ว'); } loading = false; }).catch(() => setHud('โหลดตัวจับร่างกายไม่สำเร็จ ลองรีเฟรช'));
}).catch(() => setHud('โหลดโมเดลน้องไม่สำเร็จ ลองรีเฟรช'));
window.__podm = { FLAT, AI, aiRun, mklInput, MKL, PERF, SCAN, HCAL, hPush, FLR, setOrient, pxToFloor, setPin, floorOn, readGesture, runMood, GEST, GL, LRIG, HARM, S, PL, usePhoto, place, STATS, EP, ENH, COMP, FACE, getModel: () => model, renderer, scene, camera }; // for testing
