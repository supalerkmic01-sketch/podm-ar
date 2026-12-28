// PODM Snap — a photo with your PODM avatar in a locked layout: you on one side, the avatar on the other.
// Avatar pictures, sample photos and fonts are the ones on podm.club (loaded from there). Everything is put together on this device;
// a picture leaves it only when "แต่งอวาตาร์ด้วย AI" is pressed.
const $ = (id) => document.getElementById(id);
const W = 1080, H = 1920;
const view = $('view'), ctx = view.getContext('2d'), cam = $('cam');
const mk = (w = W, h = H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const S = { src: 'sample', facing: 'user', solo: false, timer: false, review: false, still: null, busy: false, ai: null, aiOn: false, stream: null, side: 'right', face: 1, item: 5, expr: 0, sample: 2 };
try { const o = JSON.parse(localStorage.getItem('podm-snap-look2') || '{}'); for (const k of ['face', 'item', 'expr', 'side']) if (o[k] != null) S[k] = o[k]; } catch {}
const keep = () => { try { localStorage.setItem('podm-snap-look2', JSON.stringify({ face: S.face, item: S.item, expr: S.expr, side: S.side })); } catch {} };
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
const ready = () => !!lastAv || avatar().ok;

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

// ---- stats card ----
const two = (n) => String(n).padStart(2, '0');
function stats() { const km = parseFloat($('sKm').value) || 0, sec = (+$('sH').value || 0) * 3600 + (+$('sM').value || 0) * 60 + (+$('sS').value || 0), hr = parseInt($('sHr').value) || 0;
  return { on: $('sOn').checked && km > 0, place: $('sPlace').value.trim(), km, sec, hr }; }
function drawStats(x) { const s = stats(); if (!s.on) return;
  const g = x.createLinearGradient(0, 0, 0, 620); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, 620);
  const F = '"Outfit","Noto Sans Thai",system-ui,sans-serif'; x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 12;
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
  drawBg(ctx); if (ready()) { drawShadow(ctx); drawAvatar(ctx); }
  if (S.src === 'live' && !S.solo) guide(ctx);
}
function guide(x) { const gx = (S.side === 'left' ? .45 : .05) * W, gy = .2 * H, gw = .5 * W, gh = .3 * H, r = 60; x.save(); x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 6; x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 10;
  x.beginPath(); x.moveTo(gx + r, gy); x.arcTo(gx + gw, gy, gx + gw, gy + gh, r); x.arcTo(gx + gw, gy + gh, gx, gy + gh, r); x.arcTo(gx, gy + gh, gx, gy, r); x.arcTo(gx, gy, gx + gw, gy, r); x.closePath(); x.stroke(); x.restore(); }
let last = 0;
function loop(t) { requestAnimationFrame(loop); if (document.hidden) return;
  if (S.src === 'live' && !S.review) { if (t - last < 30) return; last = t; if (t - lightT > 450 && cam.videoWidth) { lightT = t; matchLight(cam); } paint(); return; }
  if (dirty) { dirty = false; if (!S.review) matchLight(S.src === 'still' && S.still ? S.still : sampleIm() || sampleC); paint(); } }
requestAnimationFrame(loop);

// ---- camera ----
async function openCam() {
  try { stopCam(); const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.facing, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    S.stream = st; cam.srcObject = st; await cam.play(); S.src = 'live'; S.still = null; ui(); hint(S.solo ? 'กดปุ่มขาวเพื่อถ่าย' : 'วางหน้าในกรอบขาว แล้วกดปุ่มขาว');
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
for (const [id, solo] of [['mDuo', false], ['mSolo', true]]) $(id).onclick = () => { S.solo = solo; $('mDuo').setAttribute('aria-pressed', !solo); $('mSolo').setAttribute('aria-pressed', solo); ui(); dirty = true; };

// ---- the shot ----
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
$('bShot').onclick = async () => { if (S.busy || !ready()) return; S.busy = true; closeMenus();
  if (S.timer) { const c = $('count'); c.hidden = false; for (let i = 3; i > 0; i--) { c.textContent = i; await wait(1000); } c.hidden = true; }
  const bx = bgC.getContext('2d'); drawBg(bx); matchLight(bgC);
  const cx = chC.getContext('2d'); cx.clearRect(0, 0, W, H); drawAvatar(cx);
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
function aiBtn() { const b = $('bAI'); b.disabled = S.busy; b.textContent = S.busy ? 'กำลังแต่ง… ราว 10 วินาที' : S.ai ? (S.aiOn ? 'ดูต้นฉบับ' : '✨ ดูแบบ AI') : '✨ แต่งอวาตาร์ด้วย AI'; }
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
    msg('แต่งอวาตาร์ด้วย AI แล้ว คนกับฉากหลังเป็นรูปจริง' + (j.max > 0 ? ` · วันนี้เหลือ ${j.left} รูป` : ''));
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
function ui() { document.body.classList.toggle('review', S.review); $('uiTop').hidden = $('uiBot').hidden = $('bTimer').hidden = S.review; $('panel').hidden = !S.review; $('looks').hidden = S.review; $('bFace').hidden = S.review; if (S.review) { tab(false); $('login').hidden = true; closeMenus(); }
  $('bFlip').hidden = S.src !== 'live'; $('bCamT').textContent = S.src === 'live' ? 'ปิดกล้อง' : 'เปิดกล้อง'; $('src').textContent = S.src === 'live' ? 'กล้องของคุณ' : S.src === 'still' ? 'รูปจากเครื่อง' : 'ภาพตัวอย่าง'; $('bSide').hidden = S.solo; aiBtn(); }
ui();

// ---- menus: sample photo, expression, look ----
function closeMenus() { $('mnSample').hidden = $('mnFace').hidden = true; document.body.classList.remove('looks'); }
function menu(el, rows, cur, pick) { el.textContent = ''; rows.forEach((r, i) => { const b = document.createElement('button'); b.setAttribute('aria-pressed', i === cur); if (r[1]) { const t = new Image(); t.src = r[1]; t.alt = ''; b.appendChild(t); } b.appendChild(document.createTextNode(r[0])); b.onclick = () => { pick(i); closeMenus(); }; el.appendChild(b); }); }
$('bSample').onclick = () => { const open = $('mnSample').hidden; closeMenus(); if (!open) return; menu($('mnSample'), SAMPLES.map(([n, f]) => [n, `${BASE}thumb-${f}.webp`]), S.src === 'sample' ? S.sample : -1, (i) => { stopCam(); S.sample = i; S.src = 'sample'; S.still = null; ui(); hint('กดปุ่มขาวเพื่อลองถ่าย หรือ เปิดกล้อง ถ่ายเอง'); dirty = true; }); $('mnSample').hidden = false; };
$('bFace').onclick = () => { const open = $('mnFace').hidden; closeMenus(); if (!open) return; menu($('mnFace'), EXPRS.map((n) => [n]), S.expr, (i) => { S.expr = i; keep(); dirty = true; }); $('mnFace').hidden = false; };
function looksUI() { const fc = $('faces'), it = $('items'); fc.textContent = ''; it.textContent = '';
  FACES.forEach((n, i) => { const b = document.createElement('button'); b.setAttribute('aria-label', n); b.setAttribute('aria-pressed', i === S.face); b.innerHTML = `<span class="hex"><img alt="" src="${BASE}c/face-${i}.webp"></span>`; b.onclick = () => { S.face = i; keep(); looksUI(); dirty = true; }; fc.appendChild(b); });
  ITEMS.forEach(([n, t], i) => { const b = document.createElement('button'); b.setAttribute('aria-label', 'ลอง' + n); b.setAttribute('aria-pressed', i === S.item); b.innerHTML = `<img alt="" src="${BASE}c/item-${t}.webp">`; b.onclick = () => { S.item = i; keep(); looksUI(); dirty = true; }; it.appendChild(b); });
  $('lookName').textContent = ITEMS[S.item][0]; $('lookThumb').src = `${BASE}c/face-${S.face}.webp`; }
$('bRand').onclick = () => { S.face = Math.floor(Math.random() * FACES.length); S.item = Math.floor(Math.random() * ITEMS.length); keep(); looksUI(); dirty = true; };
$('bLook').onclick = () => { const on = !document.body.classList.contains('looks'); closeMenus(); document.body.classList.toggle('looks', on); };
$('bLookDone').onclick = closeMenus;
$('bSide').onclick = () => { S.side = S.side === 'right' ? 'left' : 'right'; keep(); dirty = true; };
looksUI();
window.__snap = { S, AI, lay, get model() { return ready(); }, onCred, shotC, chC };
