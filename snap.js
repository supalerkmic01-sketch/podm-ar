// PODM Snap — a photo with your PODM avatar in a locked layout: you on one side, the avatar on the other.
// Avatar pictures, sample photos and fonts are the ones on podm.club (loaded from there). Everything is put together on this device;
// nothing is uploaded.
const $ = (id) => document.getElementById(id);
const W = 1080, H = 1920;
const view = $('view'), ctx = view.getContext('2d'), cam = $('cam');
const mk = (w = W, h = H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const S = { src: 'sample', facing: 'user', solo: false, timer: false, review: false, still: null, busy: false, ai: null, aiOn: false, stream: null, side: 'right', face: 1, item: 5, expr: 0, sample: 2 };
try { const o = JSON.parse(localStorage.getItem('podm-snap-look2') || '{}'); for (const k of ['expr', 'side']) if (o[k] != null) S[k] = o[k]; } catch {}
// The avatar is the one the runner made in the app — it is not dressed here. The app passes it in the address: ?face=0..3&item=0..5
try { const q = new URLSearchParams(location.search), f = parseInt(q.get('face')), it = parseInt(q.get('item')); if (f >= 0 && f <= 3) S.face = f; if (it >= 0 && it <= 5) S.item = it; } catch {}
const keep = () => { try { localStorage.setItem('podm-snap-look2', JSON.stringify({ expr: S.expr, side: S.side })); } catch {} };
const msg = (t) => { $('msg').textContent = t; };
const hint = (t) => { $('hint').textContent = t; };
let dirty = true;

// ---- avatar: one ready-made picture per head, outfit and expression (1020×1468, feet at the bottom edge) ----
const BASE = String(window.PODM_ASSETS || 'https://podm.club/snap/img/');
const FACES = ['อวาตาร์ชายผมปัดข้าง', 'อวาตาร์หญิงมวยคู่', 'อวาตาร์ชายผมตั้ง', 'อวาตาร์หญิงมวยสูง'];
const ITEMS = [['ฮู้ดดี้ PODM', 0], ['เสื้อยืดครีมกับหมวกโก้', 1], ['เสื้อบล็อกกับไวเซอร์', 2], ['เสื้อกั๊กส้มสะท้อนแสง', 3], ['เสื้อกล้ามลายหินทราย', 4], ['ชุด Saint รุ่นลิมิเต็ด', 6]]; // [name, thumbnail number]
const EXPRS = ['ยิ้ม', 'มุ่งมั่น', 'ขยิบตา', 'ส่งหัวใจ', 'หยีตา'];
const SAMPLES = [['หลังวิ่ง', 'night-run-v25'], ['ฟ้าค่ำ', 'dusk-v26'], ['ไฟเมือง', 'city-v26']];
const IMG = new Map();
function img(url) { let e = IMG.get(url); if (!e) { e = { im: new Image(), ok: false }; e.im.crossOrigin = 'anonymous'; e.im.onload = () => { e.ok = true; dirty = true; }; e.im.onerror = () => { e.bad = true; dirty = true; }; e.im.src = url; IMG.set(url, e); } return e; }
const avatar = () => img(`${BASE}c/${S.face}-${S.item}-${S.expr}.webp`);
let lastAv = null; // the last avatar picture that finished loading stays on screen while the next one arrives
// where it stands: h = picture height, x = centre of the figure, y = feet (all as parts of the frame)
const LAY = { duo: { h: .6, x: .755, y: .952 }, solo: { h: .74, x: .5, y: .94 } };
const lay = () => { const L = S.solo ? LAY.solo : LAY.duo; return { h: L.h, y: L.y, x: !S.solo && S.side === 'left' ? 1 - L.x : L.x }; };
const tintC = mk(1020, 1468), tintX = tintC.getContext('2d'); const LIGHT = { l: .5, r: 1, g: 1, b: 1 };
function drawAvatar(x) { const a = avatar(); if (a.ok) lastAv = a.im; const im = lastAv; if (!im) return false; const L = lay(), dh = L.h * H, dw = dh * im.width / im.height, dx = L.x * W - dw * .533, dy = L.y * H - dh * (1462 / 1468);
  tintX.globalCompositeOperation = 'copy'; tintX.drawImage(im, 0, 0, 1020, 1468); // a little of the scene's light on the figure: darker and tinted at night, untouched in daylight
  const k = Math.max(0, Math.min(.34, .46 - .62 * LIGHT.l)); if (k > .01) { tintX.globalCompositeOperation = 'source-atop'; tintX.fillStyle = `rgba(${Math.round(60 * LIGHT.r)},${Math.round(56 * LIGHT.g)},${Math.round(70 * LIGHT.b)},${k})`; tintX.fillRect(0, 0, 1020, 1468); }
  x.drawImage(tintC, dx, dy, dw, dh); return true; }
const ready = () => { const a = avatar(); if (a.ok) lastAv = a.im; return a.ok; };

// ---- backgrounds ----
const sampleC = (() => { // shown only if the sample photos cannot be loaded
  const c = mk(), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#141a3a'); g.addColorStop(.6, '#e49a6c'); g.addColorStop(.61, '#5b5560'); g.addColorStop(1, '#2b2a31'); x.fillStyle = g; x.fillRect(0, 0, W, H); return c; })();
const sampleIm = () => { const e = img(`${BASE}${SAMPLES[S.sample][1]}.webp`); return e.ok ? e.im : null; };
const flipSample = () => !S.solo && S.side === 'left'; // the sample runner stands on the left; she moves over when the avatar takes that side
function cover(x, im, iw, ih, mirror) { const k = Math.max(W / iw, H / ih), dw = iw * k, dh = ih * k; x.save(); if (mirror) { x.translate(W, 0); x.scale(-1, 1); } x.drawImage(im, (W - dw) / 2, (H - dh) / 2, dw, dh); x.restore(); }
function drawBg(x) {
  if (S.src === 'live' && cam.videoWidth) cover(x, cam, cam.videoWidth, cam.videoHeight, S.facing === 'user');
  else if (S.src === 'still' && S.still) cover(x, S.still, S.still.width, S.still.height, false);
  else { const im = sampleIm(); if (im) cover(x, im, im.width, im.height, flipSample()); else x.drawImage(sampleC, 0, 0); }
}
function drawShadow(x) { const L = lay(), cx = L.x * W, cy = L.y * H - 4, rx = .2 * W * (L.h / .6), ry = rx * .17; x.save(); x.translate(cx, cy); x.scale(1, ry / rx);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, 'rgba(0,0,0,.42)'); g.addColorStop(.6, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.beginPath(); x.arc(0, 0, rx, 0, 7); x.fill(); x.restore(); }

// ---- light: she takes the brightness and a little of the colour of the scene ----
const lc = mk(8, 8), lx = lc.getContext('2d', { willReadFrequently: true }); let lightT = 0;
function matchLight(src) { try { lx.drawImage(src, 0, 0, 8, 8); const d = lx.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4 * 255; r /= n; g /= n; b /= n; const m = Math.max(r, g, b, .001); LIGHT.l = .3 * r + .59 * g + .11 * b; LIGHT.r = r / m; LIGHT.g = g / m; LIGHT.b = b / m; } catch {} }

// ---- stats card (the "สถิติวิ่ง" tab): place, distance, time, pace, heart rate, route mark and logo over the lower part of the photo ----
const two = (n) => String(n).padStart(2, '0');
const ST = { place: 'สวนเบญจกิติ', km: 10.2, sec: 3600, hr: 142, mine: false };
// The numbers are not typed in by hand: they are the run's own figures. The app that opens this page passes them in the address (?km=5.02&t=28:41&hr=150&place=…); without them the sample run is shown.
try { const q = new URLSearchParams(location.search), km = parseFloat(q.get('km')); if (km > 0) { ST.km = Math.min(999, km); ST.sec = 0; ST.hr = 0; ST.place = (q.get('place') || '').slice(0, 40); ST.mine = true; ST.t = q.get('t') || ''; ST.hr = parseInt(q.get('hr')) || 0; } } catch {}
const fmtTime = (t) => { const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), ss = Math.round(t % 60); return h ? `${h}:${two(m)}:${two(ss)}` : `${m}:${two(ss)}`; };
const fmtPace = (sec, km) => { if (!(sec > 0 && km > 0)) return ''; const p = Math.round(sec / km); return `${Math.floor(p / 60)}'${two(p % 60)}"`; };
const parseTime = (v) => { const a = String(v).trim().split(/[:.\s]+/).filter(Boolean).map((n) => parseInt(n) || 0); if (!a.length) return 0; while (a.length < 3) a.unshift(0); return a[0] * 3600 + a[1] * 60 + a[2]; };
const logo = () => img(BASE + 'logo_cream.png');
function drawStats(x) { if (!S.stats) return; const F = '"Outfit","Noto Sans Thai",system-ui,sans-serif';
  const g = x.createLinearGradient(0, 980, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.42, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,.8)'); x.fillStyle = g; x.fillRect(0, 980, W, H - 980);
  x.save(); x.translate(0, -100); // the card sits clear of the bottom edge, where the save and share buttons (and a story's reply bar) go
  x.save(); x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 10;
  x.font = `400 44px ${F}`; x.fillStyle = 'rgba(255,255,255,.92)'; let cx = 68; if (ST.place) { x.fillText(ST.place, cx, 1332); cx += x.measureText(ST.place).width; x.fillText(' · ', cx, 1332); cx += x.measureText(' · ').width; }
  x.font = `600 44px ${F}`; x.fillStyle = '#f0b04e'; x.fillText('Solo Run', cx, 1332);
  x.fillStyle = '#fff'; x.font = `700 236px ${F}`; const d = String(+ST.km.toFixed(2)); x.fillText(d, 58, 1582); const dw = x.measureText(d).width; x.font = `600 46px ${F}`; x.fillText('กม.', 58 + dw + 16, 1582);
  const cells = []; if (ST.sec > 0) { cells.push([fmtTime(ST.sec), 'เวลา']); cells.push([fmtPace(ST.sec, ST.km), 'เพซ / กม.']); } if (ST.hr > 0) cells.push([String(ST.hr), 'หัวใจ']);
  cx = 68; cells.forEach(([v, l], i) => { x.font = `600 64px ${F}`; x.fillStyle = '#fff'; x.fillText(v, cx, 1714); const w = x.measureText(v).width; x.font = `400 36px ${F}`; x.fillStyle = 'rgba(255,255,255,.85)'; x.fillText(l, cx, 1782); const cw = Math.max(w, x.measureText(l).width);
    if (i < cells.length - 1) { x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(cx + cw + 28, 1668, 2, 118); } cx += cw + 58; });
  // route mark
  x.shadowBlur = 14; x.translate(891, 1507); x.strokeStyle = '#f2b23a'; x.lineWidth = 11; x.lineJoin = 'round'; x.lineCap = 'round'; x.beginPath(); x.moveTo(-18, -92); x.bezierCurveTo(30, -112, 60, -40, 104, -18); x.bezierCurveTo(142, 2, 112, 44, 62, 52); x.bezierCurveTo(18, 60, -6, 112, -62, 96); x.bezierCurveTo(-110, 82, -92, 20, -94, -30); x.bezierCurveTo(-96, -76, -60, -76, -18, -92); x.closePath(); x.stroke();
  x.fillStyle = '#fff3d6'; x.beginPath(); x.arc(-18, -92, 13, 0, 7); x.fill(); x.restore();
  const lg = logo(); if (lg.ok) { const w = 222, h = w * lg.im.height / lg.im.width; x.drawImage(lg.im, 1012 - w, 1752 - h / 2, w, h); } else { x.save(); x.font = `700 52px ${F}`; x.fillStyle = '#fff'; x.textAlign = 'right'; x.fillText('PODiuM', 1012, 1770); x.restore(); } x.restore(); }

// ---- drawing ----
const shotC = mk(), chC = mk(), bgC = mk();
// ---- the timeline of a shot ----
//  aim    "วางหน้าในกรอบขาว": white corners show where you go, orange corners where the avatar will stand (it is not there yet)
//  fit    "พอดีแล้ว · กดถ่ายได้เลย": your face is inside the corners; they turn orange; the shot waits for the white button
//  summon "กำลังเรียกตัวละคร": your corners go, sparkles gather in the avatar's place
//  then the picture is taken: the avatar stands there and the run's numbers are on it
const PH = { p: 'aim', fitT: 0, t0: 0, detT: 0, face: null };
const ACC = '#e3a15f', CREAM = '#fbf6ee', F0 = '"Outfit","Noto Sans Thai",system-ui,sans-serif';
const boxMe = () => { if (S.solo) return { x: .25 * W, y: .2 * H, w: .5 * W, h: .36 * H }; const l = S.side === 'left'; return { x: (l ? .504 : .08) * W, y: .242 * H, w: .416 * W, h: .318 * H }; };
const boxAv = () => { const L = lay(); return S.solo ? { x: .22 * W, y: .3 * H, w: .56 * W, h: .44 * H } : { x: (S.side === 'left' ? .043 : .463) * W, y: .4 * H, w: .494 * W, h: .36 * H }; };
function corners(x, b, col) { const l = 54, r = 22; x.save(); x.strokeStyle = col; x.lineWidth = 9; x.lineCap = 'round'; x.lineJoin = 'round'; x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 8;
  for (const [cx, cy, sx, sy] of [[b.x, b.y, 1, 1], [b.x + b.w, b.y, -1, 1], [b.x, b.y + b.h, 1, -1], [b.x + b.w, b.y + b.h, -1, -1]]) { x.beginPath(); x.moveTo(cx, cy + sy * l); x.lineTo(cx, cy + sy * r); x.quadraticCurveTo(cx, cy, cx + sx * r, cy); x.lineTo(cx + sx * l, cy); x.stroke(); } x.restore(); }
function tag(x, b, txt, bg, fg) { x.save(); x.font = `600 31px ${F0}`; const tw = x.measureText(txt).width + 52, cx = b.x + b.w * .5, lx = Math.max(16, Math.min(W - tw - 16, cx - tw / 2)), ly = b.y - 128; x.shadowColor = 'rgba(0,0,0,.3)'; x.shadowBlur = 10; x.fillStyle = bg;
  x.beginPath(); x.roundRect ? x.roundRect(lx, ly, tw, 62, 31) : x.rect(lx, ly, tw, 62); x.fill(); x.beginPath(); x.roundRect ? x.roundRect(cx - 26, b.y - 40, 52, 20, 10) : x.rect(cx - 26, b.y - 40, 52, 20); x.fill();
  x.shadowBlur = 0; x.fillStyle = fg; x.textBaseline = 'middle'; x.fillText(txt, lx + 26, ly + 32); x.restore(); }
function sparkles(x, b, t) { const cx = b.x + b.w / 2, cy = b.y + b.h * .52, R = Math.min(b.w, b.h) * .36, k = Math.min(1, t / 1200); x.save();
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + t / 520 * (i % 2 ? 1 : -1.3), rr = R * (1 - .55 * k) * (i % 3 ? 1 : .62), px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr * .8, al = .35 + .5 * Math.abs(Math.sin(t / 170 + i));
    const g = x.createRadialGradient(px, py, 0, px, py, 26); g.addColorStop(0, `rgba(255,214,170,${al})`); g.addColorStop(1, 'rgba(255,214,170,0)'); x.fillStyle = g; x.fillRect(px - 26, py - 26, 52, 52); } x.restore(); }
function chip() { const e = $('chip'); const t = S.review ? '' : PH.p === 'summon' ? 'กำลังเรียกตัวละคร' : PH.p === 'fit' ? 'พอดีแล้ว · กดถ่ายได้เลย' : 'วางหน้าในกรอบขาว'; if (e.textContent !== t) e.textContent = t; e.hidden = !t; }
function paint() {
  if (S.review) { ctx.drawImage(shotC, 0, 0); drawStats(ctx); return; }
  drawBg(ctx); avatar(); const now = performance.now(), av = boxAv();
  if (S.solo) { const me = boxMe(); corners(ctx, me, PH.p === 'fit' ? ACC : CREAM); tag(ctx, me, 'ตำแหน่งของคุณ', CREAM, '#1d1208'); return; } // just the runner: no avatar in the picture
  if (PH.p === 'summon') { corners(ctx, av, ACC); tag(ctx, av, 'ตำแหน่งอวาตาร์', ACC, '#1d1208'); sparkles(ctx, av, now - PH.t0); return; }
  if (!S.solo) { const me = boxMe(); corners(ctx, me, PH.p === 'fit' ? ACC : CREAM); tag(ctx, me, 'ตำแหน่งของคุณ', CREAM, '#1d1208'); }
  corners(ctx, av, ACC); tag(ctx, av, 'ตำแหน่งอวาตาร์', ACC, '#1d1208');
}
// the face finder (on this device). Where it cannot load, the white button does the same job.
let FD = null;
(async () => { try { const v = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs'), fs = await v.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'), model = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
    const make = (d) => v.FaceDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: model, delegate: d }, runningMode: 'IMAGE', minDetectionConfidence: .5 });
    try { FD = await make('GPU'); } catch { FD = await make('CPU'); } } catch { FD = null; } })();
const detC = mk(270, 480), detX = detC.getContext('2d', { willReadFrequently: true });
function faceFits() { if (!FD) return false; try { detX.setTransform(270 / W, 0, 0, 480 / H, 0, 0); drawBg(detX); detX.setTransform(1, 0, 0, 1, 0, 0);
    const r = FD.detect(detC), b = boxMe(), k = W / 270; PH.face = null;
    for (const d of (r && r.detections) || []) { const o = d.boundingBox; if (!o) continue; const fx = (o.originX + o.width / 2) * k, fy = (o.originY + o.height / 2) * k, fw = o.width * k; PH.face = { x: fx, y: fy, w: fw };
      if (fx > b.x + b.w * .12 && fx < b.x + b.w * .88 && fy > b.y + b.h * .1 && fy < b.y + b.h * .9 && fw > b.w * .34 && fw < b.w * 1.25) return true; } } catch {} return false; }
function aimStep(now) { if (S.review || S.busy || PH.p === 'summon' || S.src !== 'live' || !FD || now - PH.detT < 170) return; PH.detT = now;
  if (faceFits()) { if (PH.p !== 'fit') { PH.p = 'fit'; PH.fitT = now; } } else if (PH.p === 'fit') PH.p = 'aim'; chip(); }
let last = 0;
function loop(t) { requestAnimationFrame(loop); if (document.hidden) return; const now = performance.now();
  if (!S.review && (S.src === 'live' || PH.p === 'summon')) { if (t - last < 30) return; last = t; if (S.src === 'live' && t - lightT > 450 && cam.videoWidth) { lightT = t; matchLight(cam); } aimStep(now); paint(); return; }
  if (dirty) { dirty = false; if (!S.review) matchLight(S.src === 'still' && S.still ? S.still : sampleIm() || sampleC); chip(); paint(); } }
requestAnimationFrame(loop);

// ---- camera ----
async function openCam() {
  try { stopCam(); const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.facing, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    S.stream = st; cam.srcObject = st; await cam.play(); S.src = 'live'; S.still = null; PH.p = 'aim'; ui(); hint('วางหน้าในกรอบ แล้วกดปุ่มขาวเพื่อถ่าย');
  } catch { S.src = S.still ? 'still' : 'sample'; ui(); hint('เปิดกล้องไม่ได้ อนุญาตกล้องแล้วกด เปิดกล้อง อีกครั้ง หรือกดปุ่มขาวลองถ่ายกับภาพตัวอย่าง'); }
  dirty = true; }
function stopCam() { if (S.stream) { for (const t of S.stream.getTracks()) t.stop(); S.stream = null; cam.srcObject = null; } }
$('bCam').onclick = () => { if (S.src === 'live') { stopCam(); S.src = 'sample'; ui(); hint('กดปุ่มขาวเพื่อลองถ่ายกับภาพตัวอย่าง'); dirty = true; } else openCam(); };
$('bFlip').onclick = () => { S.facing = S.facing === 'user' ? 'environment' : 'user'; openCam(); };
$('bPick').onclick = () => $('fPick').click();
$('fPick').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { let im; try { im = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(f); }); }
    stopCam(); S.still = im; S.src = 'still'; ui(); hint('กดปุ่มขาวเพื่อเรียกตัวละครมาในรูปนี้'); dirty = true; } catch { hint('เปิดรูปนี้ไม่ได้ ลองรูปอื่น'); } };
$('bTimer').onclick = () => { S.timer = !S.timer; $('bTimer').classList.toggle('on', S.timer); $('bTimer').setAttribute('aria-pressed', S.timer); };
for (const [id, solo] of [['mDuo', false], ['mSolo', true]]) $(id).onclick = () => { S.solo = solo; PH.p = 'aim'; $('mDuo').setAttribute('aria-pressed', !solo); $('mSolo').setAttribute('aria-pressed', solo); ui(); dirty = true; };

// ---- the shot ----
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function summon() { if (S.busy || S.review || !ready()) return; S.busy = true; closeMenus(); if (!S.solo) { PH.p = 'summon'; PH.t0 = performance.now(); chip(); await wait(1350); if (PH.p !== 'summon') { S.busy = false; return; } }
  const bx = bgC.getContext('2d'); drawBg(bx); matchLight(bgC);
  const cx = chC.getContext('2d'); cx.clearRect(0, 0, W, H); if (!S.solo) drawAvatar(cx);
  const sx = shotC.getContext('2d'); sx.drawImage(bgC, 0, 0); if (!S.solo) { drawShadow(sx); sx.drawImage(chC, 0, 0); }
  const fl = $('flash'); fl.style.transition = 'none'; fl.style.opacity = .9; requestAnimationFrame(() => { fl.style.transition = ''; fl.style.opacity = 0; });
  S.wasLive = S.src === 'live'; S.review = true; S.busy = false; PH.p = 'aim'; stopCam(); if (S.src === 'live') S.src = 'sample'; ui(); chip(); msg(''); dirty = true; }
$('bShot').onclick = async () => { if (S.busy || S.review || !ready() || PH.cd) return; closeMenus();
  if (S.timer) { PH.cd = true; const c = $('count'); c.hidden = false; for (let i = 3; i > 0; i--) { c.textContent = i; await wait(1000); } c.hidden = true; PH.cd = false; }
  summon(); };
$('bNew').onclick = () => { S.review = false; PH.p = 'aim'; ui(); hint(''); dirty = true; if (S.wasLive || AUTO_CAM) openCam(); };

// ---- review: tabs, save, share ----
if (ST.t) ST.sec = parseTime(ST.t);
const outBlob = () => { const c = mk(), x = c.getContext('2d'); x.drawImage(S.ai && S.aiOn ? S.ai : shotC, 0, 0); drawStats(x); return new Promise((r) => c.toBlob(r, 'image/jpeg', .93)); };
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('bSave').onclick = async () => { const b = await outBlob(), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'PODM-Snap.jpg'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  msg(IOS ? 'กด “ดาวน์โหลด” รูปจะลงแอปไฟล์ · จะเก็บลงแอปรูปภาพ ให้กดปุ่มแชร์ แล้วเลือก “บันทึกรูปภาพ”' : 'บันทึกรูปลงเครื่องแล้ว'); };
$('bShare').onclick = async () => { const b = await outBlob(), f = new File([b], 'PODM-Snap.jpg', { type: 'image/jpeg' });
  try { if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'วิ่งจบแล้ว กับ PODM' }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { const c = mk(), x = c.getContext('2d'); x.drawImage(await createImageBitmap(b), 0, 0); const png = await new Promise((r) => c.toBlob(r, 'image/png')); await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); msg('คัดลอกรูปแล้ว วางในแชตหรือโพสต์ที่ต้องการได้เลย'); } catch { msg('เบราว์เซอร์นี้แชร์ไม่ได้ ใช้ปุ่มบันทึกรูปแทน'); } };

// ---- UI state ----
function ui() { document.body.classList.toggle('review', S.review); $('uiTop').hidden = $('uiBot').hidden = $('bTimer').hidden = S.review; $('panel').hidden = !S.review; $('bFace').hidden = S.review; if (S.review) { S.stats = true; logo(); closeMenus(); }
  $('bFlip').hidden = S.src !== 'live'; $('bCamT').textContent = S.src === 'live' ? 'ปิดกล้อง' : 'เปิดกล้อง'; $('src').textContent = S.src === 'live' ? 'กล้องของคุณ' : S.src === 'still' ? 'รูปจากเครื่อง' : 'ภาพตัวอย่าง'; $('bSide').hidden = S.solo; $('bFace').hidden = S.review || S.solo; }
ui();

// ---- menus: sample photo, expression, look ----
function closeMenus() { $('mnSample').hidden = $('mnFace').hidden = true; }
function menu(el, rows, cur, pick) { el.textContent = ''; rows.forEach((r, i) => { const b = document.createElement('button'); b.setAttribute('aria-pressed', i === cur); if (r[1]) { const t = new Image(); t.src = r[1]; t.alt = ''; b.appendChild(t); } b.appendChild(document.createTextNode(r[0])); b.onclick = () => { pick(i); closeMenus(); }; el.appendChild(b); }); }
$('bSample').onclick = () => { const open = $('mnSample').hidden; closeMenus(); if (!open) return; menu($('mnSample'), SAMPLES.map(([n, f]) => [n, `${BASE}thumb-${f}.webp`]), S.src === 'sample' ? S.sample : -1, (i) => { stopCam(); S.sample = i; S.src = 'sample'; S.still = null; ui(); hint('กดปุ่มขาวเพื่อลองถ่ายกับภาพตัวอย่าง'); dirty = true; }); { const b = document.createElement('button'); b.textContent = 'ดูตัวอย่าง AR'; b.onclick = () => { closeMenus(); demoOpen(); }; $('mnSample').appendChild(b); } $('mnSample').hidden = false; };
$('bFace').onclick = () => { const open = $('mnFace').hidden; closeMenus(); if (!open) return; menu($('mnFace'), EXPRS.map((n) => [n]), S.expr, (i) => { S.expr = i; keep(); dirty = true; }); $('mnFace').hidden = false; };
$('bSide').onclick = () => { S.side = S.side === 'right' ? 'left' : 'right'; keep(); dirty = true; };

// ---- AR preview: a short played example of the whole thing (where you go, where the avatar goes, the finished picture) ----
let demoT = 0;
function demoPlay() { const a = $('ar'); a.classList.remove('res'); clearTimeout(demoT); demoT = setTimeout(() => a.classList.add('res'), 2400); }
function demoOpen() { const d = $('demo'); if (d.open) return; d.showModal ? d.showModal() : d.setAttribute('open', ''); demoPlay(); }
function demoClose() { clearTimeout(demoT); $('demo').close(); try { localStorage.setItem('podm-snap-demo', '1'); } catch {} }
$('dRe').onclick = demoPlay; $('dX').onclick = demoClose; $('dGo').onclick = demoClose;
$('demo').addEventListener('cancel', () => { clearTimeout(demoT); try { localStorage.setItem('podm-snap-demo', '1'); } catch {} });
if (/[?&]demo=1/.test(location.search)) demoOpen();
// Ready to shoot on arrival: the camera opens by itself (the browser asks for permission the first time). ?cam=0 keeps the sample photo.
const AUTO_CAM = !/[?&]cam=0/.test(location.search) && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
if (AUTO_CAM && !$('demo').open) openCam();
window.__snap = { S, PH, lay, get fd() { return !!FD; }, set fd(v) { FD = v; }, faceFits, summon, get model() { return ready(); }, shotC, chC };
