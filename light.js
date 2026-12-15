// PODM light reader: read the real light from the camera image → name the situation → drive the character's lights.
// Same idea as ARCore "Ambient Intensity" (colour correction + pixel intensity) and "Environmental HDR" (main light
// direction + ambient), done with plain image statistics so it runs in any phone browser.
// Values in each scene profile come from common photography references (colour temperature in kelvin, sun height,
// hard vs soft light) and from how phone cameras render them (AWB keeps some warmth at sunset / tungsten, night modes
// add noise reduction, front cameras have smaller sensors → smoother and noisier).
import * as THREE from 'three';

// k: light colour (K) · sky: fill colour (K) · key: main light · amb: ambient/fill · elev: light height (°)
// rim: back light · hard: shadow hardness 0–1 · sat: colour saturation on the character · grain: × camera noise
// haze: veil of glow over the character (back light) · expo: exposure trim
export const SCENES = {
  noon:       { th: 'กลางวัน แดดจัด',            k: 5600, sky: 7800, key: 2.3, amb: .85, elev: 68, rim: .15, hard: 1,   sat: 1.02, grain: .7, haze: 0,   expo: 1 },
  morning:    { th: 'แดดเช้า',                   k: 4700, sky: 8200, key: 1.75, amb: .8, elev: 26, rim: .35, hard: .65, sat: 1,    grain: .8, haze: .05, expo: 1 },
  afternoon:  { th: 'แดดบ่าย',                   k: 5200, sky: 7600, key: 1.95, amb: .8, elev: 38, rim: .3, hard: .8,  sat: 1.02, grain: .8, haze: 0,   expo: 1 },
  golden:     { th: 'เย็น · โกลเด้นอาวร์',        k: 3000, sky: 9000, key: 1.8, amb: .55, elev: 9,  rim: 1.2, hard: .55, sat: 1.06, grain: .9, haze: .14, expo: 1 },
  blue:       { th: 'โพล้เพล้ · บลูอาวร์',         k: 9800, sky: 11000, key: .3, amb: .8, elev: 30, rim: .25, hard: 0,  sat: .9,  grain: 1.2, haze: .04, expo: .95 },
  overcast:   { th: 'ฟ้าครึ้ม / ใต้ร่มเงา',        k: 6900, sky: 7600, key: .55, amb: 1.05, elev: 72, rim: .1, hard: .1, sat: .95, grain: .8, haze: 0,  expo: 1 },
  indoorWarm: { th: 'ในร่ม · ไฟวอร์ม',            k: 3000, sky: 3400, key: 1.05, amb: .75, elev: 62, rim: .15, hard: .3, sat: 1,   grain: 1,  haze: 0,   expo: 1 },
  indoorCool: { th: 'ในร่ม · ไฟขาว/ฟลูออเรสเซนต์', k: 4600, sky: 5200, key: .9, amb: .9, elev: 72, rim: .1, hard: .2,  sat: .96, grain: 1,  haze: 0,   expo: 1, tint: .02 },
  window:     { th: 'ในร่ม · แสงธรรมชาติจากหน้าต่าง', k: 5600, sky: 6500, key: 1.25, amb: .8, elev: 22, rim: .3, hard: .35, sat: .98, grain: 1, haze: .04, expo: 1 },
  indoor:     { th: 'ในร่ม · ไฟเพดาน',            k: 4100, sky: 4600, key: 1, amb: .85, elev: 66, rim: .12, hard: .25, sat: .98, grain: 1,  haze: 0,   expo: 1 },
  night:      { th: 'กลางคืน · ไฟถนน/ไฟเมือง',     k: 2600, sky: 6200, key: 1.05, amb: .28, elev: 55, rim: .45, hard: .55, sat: .86, grain: 1.7, haze: .06, expo: .9 },
  neon:       { th: 'ไฟสี / นีออน',               k: 6000, sky: 6000, key: .9, amb: .4, elev: 25, rim: 1.1, hard: .45, sat: 1.12, grain: 1.5, haze: .1, expo: .92 },
  flash:      { th: 'แฟลช / แสงจากจอ',             k: 6200, sky: 6000, key: 1.7, amb: .28, elev: 6,  rim: .05, hard: .85, sat: .97, grain: 1.2, haze: 0,  expo: 1.02, frontal: 1 },
  dark:       { th: 'มืดมาก',                     k: 3600, sky: 7000, key: .6, amb: .25, elev: 45, rim: .3, hard: .3,  sat: .75, grain: 2.2, haze: .05, expo: .85 },
  backlit:    { th: 'ย้อนแสง',                    k: 5200, sky: 7500, key: .75, amb: .95, elev: 30, rim: 1.7, hard: .3, sat: .95, grain: .9, haze: .28, expo: 1.02 },
};

// ---- colour helpers ----
export function kelvinRGB(K) { // Tanner Helland's blackbody fit → sRGB 0..1
  const t = Math.min(40000, Math.max(1000, K)) / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  const c = (v) => Math.min(255, Math.max(0, v)) / 255; return [c(r), c(g), c(b)];
}
const lin = (v) => (v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
export function estimateCCT(r, g, b) { // McCamy's formula from sRGB (0..1)
  const R = lin(r), G = lin(g), B = lin(b);
  const X = .4124 * R + .3576 * G + .1805 * B, Y = .2126 * R + .7152 * G + .0722 * B, Z = .0193 * R + .1192 * G + .9505 * B, s = X + Y + Z;
  if (s < 1e-5) return 6500; const x = X / s, y = Y / s, n = (x - .332) / (.1858 - y);
  return Math.min(15000, Math.max(1700, 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33));
}
// sun height from the clock (no location permission: longitude from the time zone, latitude guessed from it)
export function sunElevation(date = new Date()) {
  const tz = -date.getTimezoneOffset() / 60, lon = tz * 15 - (tz === 7 ? 4.5 : 0), lat = tz >= 5 && tz <= 9 ? 14 : tz >= -10 && tz <= -3 ? 37 : 40;
  const start = new Date(date.getFullYear(), 0, 0), doy = Math.floor((date - start) / 864e5);
  const decl = 23.44 * Math.sin((2 * Math.PI / 365) * (doy - 81)) * Math.PI / 180;
  const B = (2 * Math.PI / 364) * (doy - 81), eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const solarMin = date.getHours() * 60 + date.getMinutes() + eot + 4 * (lon - tz * 15);
  const ha = (solarMin / 4 - 180) * Math.PI / 180, la = lat * Math.PI / 180;
  return Math.asin(Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha)) * 180 / Math.PI;
}
export function device() {
  const ua = navigator.userAgent || '', ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return { ios, android: /Android/.test(ua), samsung: /SM-|Samsung/i.test(ua), pixel: /Pixel/.test(ua) };
}

// ---- 1) read the light from the picture ----
const C = document.createElement('canvas'), X = C.getContext('2d', { willReadFrequently: true });
export function analyze(src, W, H, lm, mirror = false) { // src: the RAW camera picture (before auto-enhance), drawn mirrored like the screen
  const w = 48, h = Math.max(16, Math.round(48 * H / W)); C.width = w; C.height = h;
  X.save(); if (mirror) { X.translate(w, 0); X.scale(-1, 1); } X.drawImage(src, 0, 0, w, h); X.restore();
  const d = X.getImageData(0, 0, w, h).data, n = w * h, Ys = new Float32Array(n);
  let sr = 0, sg = 0, sb = 0, sn = 0, sat = 0, hs = 0, hn = 0, clip = 0, top = [0, 0, 0, 0], bot = [0, 0, 0, 0];
  const hueBins = new Float32Array(12);
  for (let i = 0; i < n; i++) {
    const r = d[i * 4] / 255, g = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255, Y = .2126 * r + .7152 * g + .0722 * b; Ys[i] = Y;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), ch = mx - mn; sat += ch; if (mx > .05) { hs += ch / mx; hn++; }
    if (Y > .96) clip++;
    if (Y > .06 && Y < .96) { sr += r; sg += g; sb += b; sn++; }
    if (mx > .06 && ch / mx > .4) { let hh = 0; if (mx === r) hh = ((g - b) / ch + 6) % 6; else if (mx === g) hh = (b - r) / ch + 2; else hh = (r - g) / ch + 4; hueBins[Math.floor(hh * 2) % 12] += ch; }
    const row = Math.floor(i / w), tgt = row < h * .3 ? top : row > h * .72 ? bot : null;
    if (tgt) { tgt[0] += r; tgt[1] += g; tgt[2] += b; tgt[3]++; }
  }
  const sorted = Float32Array.from(Ys).sort(), pct = (p) => sorted[Math.min(n - 1, Math.floor(p * n))];
  const avg = sn ? [sr / sn, sg / sn, sb / sn] : [.5, .5, .5];
  // the brightest un-clipped pixels say the most about the light's own colour
  const p85 = pct(.85); let br = 0, bg = 0, bb = 0, bn = 0;
  for (let i = 0; i < n; i++) if (Ys[i] >= p85 && Ys[i] < .96) { br += d[i * 4]; bg += d[i * 4 + 1]; bb += d[i * 4 + 2]; bn++; }
  const bright = bn ? [br / bn / 255, bg / bn / 255, bb / bn / 255] : avg;
  const mix = avg.map((v, k) => .45 * v + .55 * bright[k]), Ym = .2126 * mix[0] + .7152 * mix[1] + .0722 * mix[2] || 1e-3;
  const cct = estimateCCT(mix[0] / Ym * .5, mix[1] / Ym * .5, mix[2] / Ym * .5);
  const tint = (mix[1] - (mix[0] + mix[2]) / 2) / Ym; // + green (fluorescent / mercury), − magenta
  let hueMax = 0, hueSum = 0, hueIdx = 0; for (let k = 0; k < 12; k++) { hueSum += hueBins[k]; if (hueBins[k] > hueMax) { hueMax = hueBins[k]; hueIdx = k; } }
  let cs = 0, cn = 0, es = 0, en = 0; // centre (where people usually are) vs the edges
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const Y = Ys[y * w + x], inC = x > w * .28 && x < w * .72 && y > h * .2 && y < h * .7, edge = x < w * .12 || x > w * .88 || y < h * .12; if (inC) { cs += Y; cn++; } else if (edge) { es += Y; en++; } }
  const R = { hsv: hn ? hs / hn : 0, centerY: cn ? cs / cn : .5, edgeY: en ? es / en : .5, Y: Ys.reduce((a, b) => a + b, 0) / n, p05: pct(.05), p50: pct(.5), p95: pct(.95), clip: clip / n, sat: sat / n, cct, tint, cast: mix.map((v) => v / Ym),
    topY: top[3] ? (.2126 * top[0] + .7152 * top[1] + .0722 * top[2]) / top[3] : .5, topC: top[3] ? top.slice(0, 3).map((v) => v / top[3]) : [.5, .5, .5],
    botC: bot[3] ? bot.slice(0, 3).map((v) => v / bot[3]) : [.4, .4, .4], hueDom: hueSum ? hueMax / hueSum : 0, hue: hueIdx * 30 + 15, face: null };
  // your face: how bright it is against the background, and which side is lit
  const vis = (i) => lm && lm[i] && (lm[i].visibility ?? 1) > .5;
  if (vis(0) && vis(7) && vis(8)) {
    const ax = lm[7].x * w, bx = lm[8].x * w, x0 = Math.max(0, Math.floor(Math.min(ax, bx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx))), fw = x1 - x0;
    const cy = lm[0].y * h, y0 = Math.max(0, Math.floor(cy - fw * .55)), y1 = Math.min(h - 1, Math.ceil(cy + fw * .5));
    if (fw >= 3) {
      let fs = 0, fn = 0, L = 0, Rr = 0, T = 0, Bt = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const Y = Ys[y * w + x]; fs += Y; fn++; if (x < (x0 + x1) / 2) L += Y; else Rr += Y; if (y < (y0 + y1) / 2) T += Y; else Bt += Y; }
      let gs = 0, gn = 0; const ex0 = x0 - fw * 1.2, ex1 = x1 + fw * 1.2;
      for (let y = 0; y < h * .75; y++) for (let x = 0; x < w; x++) { if (x > ex0 && x < ex1 && y > y0 - fw * .6) continue; gs += Ys[y * w + x]; gn++; }
      const fY = fs / fn, bgY = gn ? gs / gn : R.Y;
      R.face = { Y: fY, bgY, ratio: bgY / Math.max(fY, .02), side: Math.max(-1, Math.min(1, (Rr - L) / (Rr + L + 1e-3) * 4)), up: Math.max(-.3, Math.min(1, (T - Bt) / (T + Bt + 1e-3) * 4 + .3)), contrast: Math.abs(Rr - L) / (Rr + L + 1e-3) };
    }
  }
  return R;
}

// ---- 2) name the situation ----
export function classify(R, ctx) {
  const sun = ctx.sun, f = R.face, flags = [];
  const ratio = f ? f.ratio : R.edgeY / Math.max(R.centerY, .02), subjY = f ? f.Y : R.centerY, bgY = f ? f.bgY : R.edgeY;
  const backlit = f ? ratio > 1.55 && bgY > .45 : ratio > 1.8 && bgY > .6;          // the background is much brighter than you
  const flashy = f ? ratio < .45 && bgY < .16 && subjY > .25 : ratio < .55 && bgY < .16 && subjY > .2; // you lit, the room behind dark
  const warm = R.cct < 4200;
  const orange = R.hue > 12 && R.hue < 62;                                           // sodium street lamps / tungsten: one orange hue
  const colorful = R.hsv > .42 && (!orange || R.cct > 5500 || Math.abs(R.tint) > .08) && (R.hueDom > .3 || R.cct > 8000 || Math.abs(R.tint) > .08); // neon / RGB / LED signs
  const outdoor = (R.topY > .58 && R.topY >= R.Y * 1.05 && R.p95 > .72) || (R.Y > .55 && R.p95 > .95 && R.clip > .05 && R.topY > .5);
  let s;
  if (R.Y < .07) s = 'dark';
  else if (flashy) s = 'flash';
  else if (R.Y < .3 && colorful) s = 'neon';
  else if (R.Y < .2 || (sun < -6 && R.Y < .32 && !outdoor)) s = 'night';
  else if (R.cct > 9000 && R.Y < .55 && R.hsv < .42) s = 'blue';                       // deep blue cast, no direct sun
  else if (outdoor) {
    if (sun < 0 && sun > -8) s = warm ? 'golden' : 'blue';
    else if (warm || (sun >= 0 && sun < 11)) s = 'golden';
    else if (R.cct > 6000 && (f ? f.contrast < .08 : R.p95 - R.p05 < .7)) s = 'overcast'; // cooler, soft light
    else if (sun > 50) s = 'noon';
    else s = new Date().getHours() < 12 ? 'morning' : 'afternoon';
  } else s = R.cct < 3800 ? 'indoorWarm' : R.tint > .03 ? 'indoorCool' : R.cct >= 5000 ? 'window' : 'indoor';
  if (backlit && s !== 'flash' && s !== 'dark') flags.push('backlit');
  return { scene: s, flags };
}

// ---- 3) the character's light rig, eased toward the target ----
const T3 = (a) => new THREE.Color().setRGB(a[0], a[1], a[2], THREE.SRGBColorSpace);
const normC = (c) => { const m = Math.max(c[0], c[1], c[2], 1e-3); return c.map((v) => v / m); };
export function targetRig(R, sceneKey, flags, ctx) {
  const P = SCENES[sceneKey] || SCENES.indoor, B = flags.includes('backlit') ? SCENES.backlit : null;
  const auto = ctx.auto;
  // light colour: the scene's typical kelvin, pulled toward the colour actually measured in the picture
  const kc = kelvinRGB(P.k), cast = normC(R.cast), meas = auto ? .55 : .25;
  let keyC = kc.map((v, k) => v * (1 - meas) + cast[k] * meas);
  if (sceneKey === 'neon') { const hc = new THREE.Color().setHSL(R.hue / 360, .85, .6); keyC = [hc.r, hc.g, hc.b].map((v, k) => .6 * v + .4 * cast[k]); }
  if (P.tint) keyC[1] *= 1 + P.tint * 2;
  if (ctx.dev.ios) keyC = [keyC[0] * 1.03, keyC[1], keyC[2] * .97]; // iPhone renders a little warmer (esp. skin, night mode)
  const skyC = normC(kelvinRGB(P.sky).map((v, k) => v * .5 + normC(R.topC)[k] * .5)), groundC = normC(R.botC).map((v) => .35 + .45 * v);
  const Y = R.Y, lvl = Math.min(1.25, .45 + 1.1 * Y);   // phone auto-exposure makes even dark scenes look mid-grey, so follow the picture
  const mod = (a, b, w) => (B ? a * (1 - w) + b * w : a);
  const w = .7;
  const side = R.face ? R.face.side : (ctx.side === 'right' ? -.5 : .5);
  return {
    label: P.th + (B ? ' · ย้อนแสง' : ''), scene: sceneKey, cct: Math.round(R.cct / 50) * 50,
    keyC, skyC, groundC,
    key: mod(P.key, B ? B.key : 0, w) * lvl, amb: mod(P.amb, B ? B.amb : 0, w) * lvl,
    rim: mod(P.rim, B ? B.rim : 0, w) * Math.max(.5, lvl), rimC: B || sceneKey === 'golden' ? keyC : skyC,
    elev: P.frontal ? 6 : (R.face ? Math.max(5, P.elev * .75 + (R.face.up - .3) * 25) : P.elev), side: P.frontal ? 0 : side, frontal: !!P.frontal,
    hard: mod(P.hard, B ? B.hard : 0, w), sat: mod(P.sat, B ? B.sat : 1, w) * (ctx.dev.samsung ? 1.04 : 1),
    grain: mod(P.grain, B ? B.grain : 1, w) * (ctx.front ? 1.15 : 1), haze: mod(P.haze, B ? B.haze : 0, w),
    soft: (ctx.front ? .25 : 0) + (sceneKey === 'night' || sceneKey === 'dark' ? .35 : 0), // front camera + night modes smooth more
    expo: (.78 + .42 * Math.min(1, Y / .5)) * mod(P.expo, B ? B.expo : 1, w), env: .3 + .45 * Math.min(1, Y / .5),
  };
}
export function createRig() {
  const cur = { keyC: new THREE.Color(1, 1, 1), skyC: new THREE.Color(1, 1, 1), groundC: new THREE.Color(.5, .45, .4), rimC: new THREE.Color(1, 1, 1),
    key: 1.6, amb: 1, rim: .2, elev: 40, side: .4, hard: .5, sat: 1, grain: 1, haze: 0, soft: 0, expo: 1, env: .5, label: '', scene: '', cct: 6500 };
  let tgt = null, sceneHold = { key: null, cand: null, t: 0 };
  const tmp = new THREE.Color();
  return {
    cur,
    // scene name changes only after it has held for 1.2 s (no flicker); numbers ease continuously
    setTarget(t, now, instant) {
      if (!sceneHold.key || instant) { sceneHold.key = t.label; sceneHold.cand = t.label; sceneHold.t = now; }
      else if (t.label !== sceneHold.key) { if (sceneHold.cand !== t.label) { sceneHold.cand = t.label; sceneHold.t = now; } else if (now - sceneHold.t > 1200) sceneHold.key = t.label; }
      tgt = t; cur.label = sceneHold.key; cur.cct = t.cct; cur.scene = t.scene;
      if (instant) this.step(10);
    },
    step(dt) { // ~0.7 s time constant: the light drifts like a real one
      if (!tgt) return; const k = 1 - Math.exp(-dt / .7);
      for (const n of ['keyC', 'skyC', 'groundC', 'rimC']) { tmp.setRGB(...tgt[n], THREE.SRGBColorSpace); cur[n].lerp(tmp, k); }
      for (const n of ['key', 'amb', 'rim', 'elev', 'side', 'hard', 'sat', 'grain', 'haze', 'soft', 'expo', 'env']) cur[n] += (tgt[n] - cur[n]) * k;
    },
  };
}
