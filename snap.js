// PODM Snap — a photo with the PODM character in a locked layout: you on the left, she on the right.
// Everything is put together on this device. A picture leaves it only when "แต่งน้องด้วย AI" is pressed.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const $ = (id) => document.getElementById(id);
const W = 1080, H = 1920;
const view = $('view'), ctx = view.getContext('2d'), cam = $('cam');
const mk = (w = W, h = H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const S = { src: 'sample', facing: 'user', solo: false, timer: false, review: false, still: null, busy: false, ai: null, aiOn: false, stream: null };
const msg = (t) => { $('msg').textContent = t; };
const hint = (t) => { $('hint').textContent = t; };
let dirty = true;

// ---- layout: the one place she stands ----
const LAY = { duo: { h: .46, x: .735, y: .945, rot: -.5 }, solo: { h: .62, x: .5, y: .93, rot: 0 } };
const lay = () => (S.solo ? LAY.solo : LAY.duo);

// ---- 3D character ----
const glC = mk();
const renderer = new THREE.WebGLRenderer({ canvas: glC, alpha: true, antialias: true, premultipliedAlpha: true });
renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(0, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const FOV = 24, DIST = 6, HV = 2 * DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2)), ASP = W / H;
const camera = new THREE.PerspectiveCamera(FOV, ASP, .1, 100); camera.position.set(0, 0, DIST); camera.lookAt(0, 0, 0);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8078, 1.2); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-2.2, 3, 4); scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, .45); fill.position.set(3, 1.5, 2); scene.add(fill);
const rig = new THREE.Group(); scene.add(rig);
let model = null, modelH = 1;
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(window.PODM_MODEL).then((g) => {
  model = g.scene; const box = new THREE.Box3().setFromObject(model), c = box.getCenter(new THREE.Vector3());
  modelH = box.max.y - box.min.y; model.position.set(-c.x, -box.min.y, -c.z);
  model.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; const m = o.material; if (m && m.map && /Body/.test(m.name || '')) { m.emissive.set(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = .14; m.roughness = .62; } } });
  rig.add(model); dirty = true;
}).catch(() => msg('โหลดตัวละครไม่สำเร็จ ลองรีเฟรชหน้า'));
function poseRig() { const L = lay(), s = (L.h * HV) / modelH; rig.scale.setScalar(s); rig.position.set((L.x - .5) * HV * ASP, (.5 - L.y) * HV, 0); rig.rotation.y = L.rot; }

// ---- backgrounds ----
const sampleC = (() => { // a generic evening running path, drawn here (no photo is shipped)
  const c = mk(), x = c.getContext('2d'); let g = x.createLinearGradient(0, 0, 0, H * .62);
  g.addColorStop(0, '#141a3a'); g.addColorStop(.55, '#4a3b63'); g.addColorStop(1, '#e49a6c'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  let sd = 5; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 16; i++) { const bw = 50 + rnd() * 90, bh = 120 + rnd() * 420, bx = i * 70 - 20 + rnd() * 20, by = H * .56 - bh; x.fillStyle = '#1a1d33'; x.fillRect(bx, by, bw, bh + 40);
    x.fillStyle = 'rgba(255,214,150,.75)'; for (let k = 0; k < bh / 22; k++) for (let j = 0; j < bw / 16; j++) if (rnd() > .62) x.fillRect(bx + 6 + j * 16, by + 10 + k * 22, 7, 10); }
  x.fillStyle = '#18251f'; x.beginPath(); x.moveTo(0, H * .6); for (let i = 0; i <= 24; i++) x.lineTo(i * W / 24, H * (.555 + .02 * Math.sin(i * 1.7) + .012 * rnd())); x.lineTo(W, H * .64); x.lineTo(0, H * .64); x.fill();
  g = x.createLinearGradient(0, H * .6, 0, H); g.addColorStop(0, '#5b5560'); g.addColorStop(1, '#2b2a31'); x.fillStyle = g; x.fillRect(0, H * .6, W, H * .4);
  x.strokeStyle = 'rgba(255,220,170,.5)'; x.lineWidth = 5; for (const sx of [-.25, 1.25]) { x.beginPath(); x.moveTo(W * .5 + (sx - .5) * W * .16, H * .6); x.lineTo(W * sx, H); x.stroke(); }
  for (let i = 0; i < 9; i++) { const t = i / 9, y = H * (.6 + .4 * t * t), r = 3 + 9 * t; for (const sx of [-.25, 1.25]) { const px = W * .5 + (sx - .5) * W * (.16 + (1 - .16) * t * t); g = x.createRadialGradient(px, y, 0, px, y, r * 5); g.addColorStop(0, 'rgba(255,214,150,.9)'); g.addColorStop(1, 'rgba(255,214,150,0)'); x.fillStyle = g; x.fillRect(px - r * 5, y - r * 5, r * 10, r * 10); } }
  return c; })();
function cover(x, im, iw, ih, mirror) { const k = Math.max(W / iw, H / ih), dw = iw * k, dh = ih * k; x.save(); if (mirror) { x.translate(W, 0); x.scale(-1, 1); } x.drawImage(im, (W - dw) / 2, (H - dh) / 2, dw, dh); x.restore(); }
function drawBg(x) {
  if (S.src === 'live' && cam.videoWidth) cover(x, cam, cam.videoWidth, cam.videoHeight, S.facing === 'user');
  else if (S.src === 'still' && S.still) cover(x, S.still, S.still.width, S.still.height, false);
  else x.drawImage(sampleC, 0, 0);
}
function drawShadow(x) { const L = lay(), cx = L.x * W, cy = L.y * H - 6, rx = .19 * W * (L.h / .46), ry = rx * .2; x.save(); x.translate(cx, cy); x.scale(1, ry / rx);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, 'rgba(0,0,0,.42)'); g.addColorStop(.6, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.beginPath(); x.arc(0, 0, rx, 0, 7); x.fill(); x.restore(); }

// ---- light: she takes the brightness and a little of the colour of the scene ----
const lc = mk(8, 8), lx = lc.getContext('2d', { willReadFrequently: true }); let lightT = 0;
function matchLight(src) { try { lx.drawImage(src, 0, 0, 8, 8); const d = lx.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4 * 255; r /= n; g /= n; b /= n; const l = .3 * r + .59 * g + .11 * b, m = Math.max(r, g, b, .001), t = .22;
    const col = new THREE.Color(1 - t + t * r / m, 1 - t + t * g / m, 1 - t + t * b / m);
    hemi.intensity = .62 + 1.0 * l; key.intensity = .75 + 1.5 * l; fill.intensity = .25 + .4 * l; hemi.color.copy(col); key.color.copy(col); renderer.toneMappingExposure = .8 + .42 * l; } catch {} }

// ---- stats card ----
const two = (n) => String(n).padStart(2, '0');
function stats() { const km = parseFloat($('sKm').value) || 0, sec = (+$('sH').value || 0) * 3600 + (+$('sM').value || 0) * 60 + (+$('sS').value || 0), hr = parseInt($('sHr').value) || 0;
  return { on: $('sOn').checked && km > 0, place: $('sPlace').value.trim(), km, sec, hr }; }
function drawStats(x) { const s = stats(); if (!s.on) return;
  const g = x.createLinearGradient(0, 0, 0, 620); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, 620);
  const F = '"Anuphan","Noto Sans Thai",system-ui,sans-serif'; x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 12;
  let y = 130; if (s.place) { x.font = `600 40px ${F}`; x.fillStyle = 'rgba(255,255,255,.86)'; x.fillText(s.place, 72, y); } y += 170;
  x.fillStyle = '#fff'; x.font = `700 176px ${F}`; const d = s.km.toFixed(2); x.fillText(d, 66, y); const dw = x.measureText(d).width; x.font = `600 48px ${F}`; x.fillText('กม.', 66 + dw + 18, y);
  const cells = []; if (s.sec > 0) { const h = Math.floor(s.sec / 3600), m = Math.floor(s.sec % 3600 / 60), ss = s.sec % 60; cells.push([h ? `${h}:${two(m)}:${two(ss)}` : `${m}:${two(ss)}`, 'เวลา']); const p = s.sec / s.km; cells.push([`${Math.floor(p / 60)}'${two(Math.round(p % 60) % 60)}"`, 'เพซ/กม.']); }
  if (s.hr) cells.push([String(s.hr), 'ชีพจร']);
  y += 96; let cx = 72; for (const [v, l] of cells) { x.font = `700 62px ${F}`; x.fillStyle = '#fff'; x.fillText(v, cx, y); const w = x.measureText(v).width; x.font = `400 32px ${F}`; x.fillStyle = 'rgba(255,255,255,.8)'; x.fillText(l, cx, y + 46); cx += Math.max(w, x.measureText(l).width) + 64; }
  x.shadowBlur = 0; x.font = `700 34px ${F}`; x.fillStyle = '#e3a15f'; x.textAlign = 'right'; x.fillText('PODM', W - 66, 126); x.textAlign = 'left'; }

// ---- drawing ----
const shotC = mk(), chC = mk(), bgC = mk();
function paint() {
  if (S.review) { ctx.drawImage(S.ai && S.aiOn ? S.ai : shotC, 0, 0); drawStats(ctx); return; }
  drawBg(ctx); if (!model) return; poseRig(); drawShadow(ctx); renderer.render(scene, camera); ctx.drawImage(glC, 0, 0);
  if (S.src === 'live' && !S.solo) guide(ctx);
}
function guide(x) { const gx = .05 * W, gy = .2 * H, gw = .5 * W, gh = .3 * H, r = 60; x.save(); x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 6; x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 10;
  x.beginPath(); x.moveTo(gx + r, gy); x.arcTo(gx + gw, gy, gx + gw, gy + gh, r); x.arcTo(gx + gw, gy + gh, gx, gy + gh, r); x.arcTo(gx, gy + gh, gx, gy, r); x.arcTo(gx, gy, gx + gw, gy, r); x.closePath(); x.stroke(); x.restore(); }
let last = 0;
function loop(t) { requestAnimationFrame(loop); if (document.hidden) return;
  if (S.src === 'live' && !S.review) { if (t - last < 30) return; last = t; if (t - lightT > 450 && cam.videoWidth) { lightT = t; matchLight(cam); } paint(); return; }
  if (dirty) { dirty = false; if (!S.review) matchLight(S.src === 'still' && S.still ? S.still : sampleC); paint(); } }
requestAnimationFrame(loop);

// ---- camera ----
async function openCam() {
  try { stopCam(); const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.facing, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    S.stream = st; cam.srcObject = st; await cam.play(); S.src = 'live'; S.still = null; ui(); hint(S.solo ? 'กดปุ่มขาวเพื่อถ่าย' : 'ยืนฝั่งซ้าย วางหน้าในกรอบขาว แล้วกดปุ่มขาว');
  } catch { S.src = S.still ? 'still' : 'sample'; ui(); hint('เปิดกล้องไม่ได้ ลองเปิดใน Chrome หรือ Safari แล้วอนุญาตกล้อง หรือเลือกรูปจากเครื่อง'); }
  dirty = true; }
function stopCam() { if (S.stream) { for (const t of S.stream.getTracks()) t.stop(); S.stream = null; cam.srcObject = null; } }
$('bCam').onclick = () => { if (S.src === 'live') { stopCam(); S.src = 'sample'; ui(); hint('กดปุ่มขาวเพื่อลองถ่าย หรือ เปิดกล้อง ถ่ายเอง'); dirty = true; } else openCam(); };
$('bFlip').onclick = () => { S.facing = S.facing === 'user' ? 'environment' : 'user'; openCam(); };
$('bPick').onclick = () => $('fPick').click();
$('fPick').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { let im; try { im = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(f); }); }
    stopCam(); S.still = im; S.src = 'still'; ui(); hint('กดปุ่มขาวเพื่อถ่ายกับรูปนี้'); dirty = true; } catch { hint('เปิดรูปนี้ไม่ได้ ลองรูปอื่น'); } };
$('bTimer').onclick = () => { S.timer = !S.timer; $('bTimer').classList.toggle('on', S.timer); $('bTimer').setAttribute('aria-pressed', S.timer); };
for (const [id, solo] of [['mDuo', false], ['mSolo', true]]) $(id).onclick = () => { S.solo = solo; $('mDuo').setAttribute('aria-pressed', !solo); $('mSolo').setAttribute('aria-pressed', solo); dirty = true; };

// ---- the shot ----
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
$('bShot').onclick = async () => { if (S.busy || !model) return; S.busy = true;
  if (S.timer) { const c = $('count'); c.hidden = false; for (let i = 3; i > 0; i--) { c.textContent = i; await wait(1000); } c.hidden = true; }
  const bx = bgC.getContext('2d'); drawBg(bx); matchLight(bgC); poseRig(); renderer.render(scene, camera);
  const cx = chC.getContext('2d'); cx.clearRect(0, 0, W, H); cx.drawImage(glC, 0, 0);
  const sx = shotC.getContext('2d'); sx.drawImage(bgC, 0, 0); drawShadow(sx); sx.drawImage(chC, 0, 0);
  const fl = $('flash'); fl.style.transition = 'none'; fl.style.opacity = .9; requestAnimationFrame(() => { fl.style.transition = ''; fl.style.opacity = 0; });
  S.wasLive = S.src === 'live'; S.review = true; S.ai = null; S.aiOn = false; S.busy = false; stopCam(); if (S.src === 'live') S.src = 'sample'; ui(); msg('บันทึกเป็นภาพแนวตั้ง 1080 × 1920 พิกเซล'); dirty = true; };
$('bNew').onclick = () => { S.review = false; S.ai = null; S.aiOn = false; ui(); hint('กดปุ่มขาวเพื่อลองถ่าย หรือ เปิดกล้อง ถ่ายเอง'); dirty = true; if (S.wasLive) openCam(); };

// ---- review: tabs, save, share ----
function tab(st) { $('tPhoto').setAttribute('aria-selected', !st); $('tStats').setAttribute('aria-selected', st); $('pStats').hidden = !st; }
$('tPhoto').onclick = () => tab(false); $('tStats').onclick = () => tab(true);
for (const id of ['sOn', 'sPlace', 'sKm', 'sHr', 'sH', 'sM', 'sS']) $(id).addEventListener('input', () => { if (id !== 'sOn' && $('sKm').value) $('sOn').checked = true; try { localStorage.setItem('podm-snap-stats', JSON.stringify(Object.fromEntries(['sPlace', 'sKm', 'sHr', 'sH', 'sM', 'sS'].map((k) => [k, $(k).value])))); } catch {} dirty = true; });
try { const o = JSON.parse(localStorage.getItem('podm-snap-stats') || '{}'); for (const k in o) if ($(k)) $(k).value = o[k]; } catch {}
const outBlob = () => { const c = mk(), x = c.getContext('2d'); x.drawImage(S.ai && S.aiOn ? S.ai : shotC, 0, 0); drawStats(x); return new Promise((r) => c.toBlob(r, 'image/jpeg', .93)); };
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('bSave').onclick = async () => { const b = await outBlob(), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'PODM-Snap.jpg'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  msg(IOS ? 'กด “ดาวน์โหลด” รูปจะลงแอปไฟล์ · จะเก็บลงแอปรูปภาพ ให้กดปุ่มแชร์ แล้วเลือก “บันทึกรูปภาพ”' : 'บันทึกรูปลงเครื่องแล้ว'); };
$('bShare').onclick = async () => { const b = await outBlob(), f = new File([b], 'PODM-Snap.jpg', { type: 'image/jpeg' });
  try { if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'วิ่งจบแล้ว กับ PODM' }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { const c = mk(), x = c.getContext('2d'); x.drawImage(await createImageBitmap(b), 0, 0); const png = await new Promise((r) => c.toBlob(r, 'image/png')); await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); msg('คัดลอกรูปแล้ว วางในแชตหรือโพสต์ที่ต้องการได้เลย'); } catch { msg('เบราว์เซอร์นี้แชร์ไม่ได้ ใช้ปุ่มบันทึกรูปแทน'); } };

// ---- AI: only the character is taken from the AI picture; you and the background stay the real photo ----
const AI = { url: String(window.PODM_AI || ''), gid: String(window.PODM_GID || ''), sid: '', mail: '' };
try { AI.sid = localStorage.getItem('podm-sid') || ''; AI.mail = localStorage.getItem('podm-user') || ''; } catch {}
function aiBtn() { const b = $('bAI'); b.disabled = S.busy; b.textContent = S.busy ? 'กำลังแต่ง… ราว 10 วินาที' : S.ai ? (S.aiOn ? 'ดูต้นฉบับ' : '✨ ดูแบบ AI') : '✨ แต่งน้องด้วย AI'; }
function charMask() { const m = mk(), x = m.getContext('2d'); for (const r of [7, 14]) for (let i = 0; i < 8; i++) x.drawImage(chC, Math.cos(i * Math.PI / 4) * r, Math.sin(i * Math.PI / 4) * r); x.drawImage(chC, 0, 0); return m; }
function neutral(im) { const n = 32, c = mk(n, n), x = c.getContext('2d', { willReadFrequently: true }); const mean = (s) => { x.drawImage(s, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data, m = [4, 4, 4]; for (let i = 0; i < d.length; i += 4) { m[0] += d[i] / (n * n); m[1] += d[i + 1] / (n * n); m[2] += d[i + 2] / (n * n); } return m; };
  const a = mean(shotC), b = mean(im); let g = [a[0] / b[0], a[1] / b[1], a[2] / b[2]]; const l = (.3 * b[0] * g[0] + .59 * b[1] * g[1] + .11 * b[2] * g[2]) / (.3 * b[0] + .59 * b[1] + .11 * b[2]); g = g.map((v) => Math.min(1.4, Math.max(.7, v / l)));
  const o = mk(), ox = o.getContext('2d', { willReadFrequently: true }); ox.drawImage(im, 0, 0, W, H); const id = ox.getImageData(0, 0, W, H), d = id.data; for (let i = 0; i < d.length; i += 4) { d[i] = Math.min(255, d[i] * g[0]); d[i + 1] = Math.min(255, d[i + 1] * g[1]); d[i + 2] = Math.min(255, d[i + 2] * g[2]); } ox.putImageData(id, 0, 0); return o; }
async function aiRun() {
  if (S.busy) return; if (S.ai) { S.aiOn = !S.aiOn; aiBtn(); dirty = true; return; }
  if (!AI.sid) { showLogin(); return; }
  S.busy = true; aiBtn(); msg('กำลังส่งรูปไปแต่งด้วย AI…');
  try { const s = mk(720, 1280); s.getContext('2d').drawImage(shotC, 0, 0, 720, 1280); const blob = await new Promise((r) => s.toBlob(r, 'image/jpeg', .9));
    const fd = new FormData(); fd.append('image', blob, 'a.jpg'); fd.append('width', 720); fd.append('height', 1280); fd.append('g', 'flux'); fd.append('s', AI.sid);
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 70000); let j; try { j = await (await fetch(AI.url + '/edit', { method: 'POST', body: fd, signal: ctl.signal })).json(); } finally { clearTimeout(to); }
    if (j && j.error === 'login') { AI.sid = ''; try { localStorage.removeItem('podm-sid'); } catch {} showLogin(); throw new Error('login'); }
    if (j && j.error === 'cap') throw new Error('cap');
    if (!j || !j.image) throw new Error((j && j.error) || 'no image');
    const im = new Image(); im.src = 'data:image/jpeg;base64,' + j.image; await im.decode();
    const t = neutral(im), tx = t.getContext('2d'); tx.globalCompositeOperation = 'destination-in'; tx.drawImage(charMask(), 0, 0);
    const o = mk(), ox = o.getContext('2d'); ox.drawImage(shotC, 0, 0); ox.drawImage(t, 0, 0); S.ai = o; S.aiOn = true;
    msg('แต่งน้องด้วย AI แล้ว คนกับฉากหลังเป็นรูปจริง' + (j.max > 0 ? ` · วันนี้เหลือ ${j.left} รูป` : ''));
  } catch (e) { const m = String(e && e.message || e); msg(m === 'login' ? 'ลงชื่อเข้าใช้ด้วย Google ก่อน แล้วกดแต่งอีกครั้ง' : m === 'cap' ? `${AI.mail || 'บัญชีนี้'} ใช้ AI ครบโควต้าของวันนี้แล้ว ใช้ได้ใหม่หลัง 07:00 น.` : /quota|limit|allocation|neuron|429|4006/i.test(m) ? 'โควต้า AI ฟรีของวันนี้หมดแล้ว ใช้รูปปกติได้เลย' : 'แต่งด้วย AI ไม่สำเร็จ ลองอีกครั้งได้'); }
  S.busy = false; aiBtn(); dirty = true; }
$('bAI').onclick = aiRun;
function showLogin() { $('login').hidden = false; msg('ลงชื่อเข้าใช้ด้วย Google ก่อน แล้วกดแต่งอีกครั้ง');
  const go = (n = 0) => { const g = window.google && window.google.accounts && window.google.accounts.id; if (!g) { if (n < 60) setTimeout(() => go(n + 1), 250); else msg('โหลดปุ่ม Google ไม่ได้ ถ้าเปิดจากในแอป LINE/Facebook/IG ให้เปิดลิงก์นี้ใน Safari หรือ Chrome'); return; }
    g.initialize({ client_id: AI.gid, callback: onCred, itp_support: true }); g.renderButton($('gBtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'th', width: 280 }); };
  if (!document.getElementById('gsi')) { const s = document.createElement('script'); s.id = 'gsi'; s.src = 'https://accounts.google.com/gsi/client'; s.async = true; document.head.appendChild(s); } go(); }
async function onCred(r) { try { const fd = new FormData(); fd.append('credential', String(r && r.credential || '')); const j = await (await fetch(AI.url + '/login', { method: 'POST', body: fd })).json(); if (!j || !j.sid) throw 0;
    AI.sid = j.sid; AI.mail = j.email; try { localStorage.setItem('podm-sid', j.sid); localStorage.setItem('podm-user', j.email); } catch {} $('login').hidden = true; msg(`เข้าใช้ด้วย ${j.email} แล้ว`); aiRun(); } catch { msg('เข้าด้วย Google ไม่สำเร็จ ลองอีกครั้ง'); } }

// ---- UI state ----
function ui() { document.body.classList.toggle('review', S.review); $('uiTop').hidden = $('uiBot').hidden = $('bTimer').hidden = S.review; $('panel').hidden = !S.review; if (S.review) { tab(false); $('login').hidden = true; }
  $('bFlip').hidden = S.src !== 'live'; $('bCamT').textContent = S.src === 'live' ? 'ปิดกล้อง' : 'เปิดกล้อง'; $('src').textContent = S.src === 'live' ? 'กล้องของคุณ' : S.src === 'still' ? 'รูปจากเครื่อง' : 'ภาพตัวอย่าง'; aiBtn(); }
ui();
window.__snap = { S, AI, lay, get model() { return model; }, onCred, shotC, chC };
