// PODM face rig: real jaw, eyelids that close over the eyeball (with the liner + lashes riding on lid bones),
// painted eyes (sclera / iris / pupil / catchlights), mouth interior, teeth, tongue, lips, blush.
import * as THREE from 'three';
const V3 = THREE.Vector3;
const RIM = {"L": {"c": [0.04526, 1.0668, 0.07914], "R": 0.03434, "up": [[-0.01484, -0.01346, -0.01207, -0.01068, -0.0093, -0.00791, -0.00653, -0.00514, -0.00375, -0.00237, -0.00098, 0.00041, 0.00179, 0.00318, 0.00457, 0.00595, 0.00734, 0.00873, 0.01011, 0.0115, 0.01289, 0.01427, 0.01566, 0.01705, 0.01843, 0.01982, 0.0212, 0.02259, 0.02398, 0.02536, 0.02675, 0.02814], [-0.00789, -0.00335, 8e-05, 0.00251, 0.00451, 0.00622, 0.00762, 0.00878, 0.00975, 0.01055, 0.0112, 0.01168, 0.01201, 0.01226, 0.0125, 0.01273, 0.01291, 0.01301, 0.013, 0.01288, 0.01262, 0.01223, 0.01176, 0.01123, 0.0106, 0.00986, 0.00902, 0.00807, 0.00694, 0.00558, 0.00391, 0.00197], [0.03363, 0.03527, 0.03616, 0.03658, 0.03699, 0.03738, 0.03766, 0.03776, 0.03745, 0.03658, 0.0354, 0.03441, 0.03384, 0.03356, 0.03336, 0.03313, 0.03284, 0.03246, 0.03201, 0.03147, 0.03087, 0.03021, 0.0295, 0.02871, 0.0278, 0.02681, 0.02584, 0.02491, 0.02396, 0.0228, 0.02128, 0.01946]], "lo": [[-0.01445, -0.01308, -0.01171, -0.01033, -0.00896, -0.00759, -0.00621, -0.00484, -0.00347, -0.00209, -0.00072, 0.00065, 0.00203, 0.0034, 0.00477, 0.00615, 0.00752, 0.00889, 0.01026, 0.01164, 0.01301, 0.01438, 0.01576, 0.01713, 0.0185, 0.01988, 0.02125, 0.02262, 0.024, 0.02537, 0.02674, 0.02812], [-0.01131, -0.01224, -0.01307, -0.01373, -0.01425, -0.0147, -0.01513, -0.0155, -0.0158, -0.01605, -0.01627, -0.01645, -0.0165, -0.0164, -0.01621, -0.01598, -0.0157, -0.01533, -0.01484, -0.01424, -0.01358, -0.01291, -0.01223, -0.01151, -0.01069, -0.00978, -0.00884, -0.00785, -0.00665, -0.00486, -0.00197, 0.00196], [0.0336, 0.03409, 0.03449, 0.0347, 0.03474, 0.03473, 0.03472, 0.03473, 0.03474, 0.03473, 0.03457, 0.03399, 0.03301, 0.03217, 0.03175, 0.03144, 0.03098, 0.03038, 0.02976, 0.02921, 0.02873, 0.02826, 0.02774, 0.02718, 0.02659, 0.02597, 0.02531, 0.0247, 0.0243, 0.02369, 0.02208, 0.01946]]}, "R": {"c": [-0.04536, 1.0668, 0.07914], "R": 0.03434, "up": [[-0.01484, -0.01346, -0.01207, -0.01069, -0.0093, -0.00792, -0.00653, -0.00514, -0.00376, -0.00237, -0.00099, 0.0004, 0.00178, 0.00317, 0.00456, 0.00594, 0.00733, 0.00871, 0.0101, 0.01148, 0.01287, 0.01426, 0.01564, 0.01703, 0.01841, 0.0198, 0.02118, 0.02257, 0.02396, 0.02534, 0.02673, 0.02811], [-0.00789, -0.00335, 8e-05, 0.00251, 0.00451, 0.00622, 0.00762, 0.00878, 0.00975, 0.01055, 0.01119, 0.01168, 0.01201, 0.01226, 0.0125, 0.01273, 0.01291, 0.013, 0.01301, 0.01289, 0.01262, 0.01224, 0.01177, 0.01124, 0.01061, 0.00987, 0.00904, 0.0081, 0.00699, 0.00564, 0.00396, 0.00197], [0.03363, 0.03527, 0.03616, 0.03658, 0.03698, 0.03734, 0.03759, 0.03768, 0.03741, 0.03657, 0.0354, 0.03441, 0.03384, 0.03357, 0.03338, 0.03316, 0.03286, 0.03247, 0.03201, 0.03148, 0.03088, 0.03022, 0.02951, 0.02872, 0.02782, 0.02683, 0.02586, 0.02495, 0.02401, 0.02285, 0.02133, 0.01951]], "lo": [[-0.01392, -0.01256, -0.01121, -0.00985, -0.0085, -0.00714, -0.00579, -0.00443, -0.00308, -0.00172, -0.00036, 0.00099, 0.00235, 0.0037, 0.00506, 0.00641, 0.00777, 0.00912, 0.01048, 0.01183, 0.01319, 0.01454, 0.0159, 0.01725, 0.01861, 0.01996, 0.02132, 0.02267, 0.02403, 0.02538, 0.02674, 0.02809], [-0.0117, -0.01258, -0.01334, -0.01393, -0.01441, -0.01484, -0.01525, -0.01559, -0.01587, -0.01612, -0.01634, -0.0165, -0.01651, -0.01637, -0.01617, -0.01593, -0.01564, -0.01526, -0.01475, -0.01415, -0.01352, -0.01288, -0.01221, -0.0115, -0.01074, -0.00991, -0.00899, -0.00797, -0.00671, -0.00488, -0.00197, 0.00195], [0.03387, 0.03423, 0.0343, 0.03414, 0.03411, 0.0343, 0.03454, 0.03469, 0.03474, 0.03473, 0.03454, 0.03382, 0.03272, 0.03195, 0.03164, 0.03135, 0.03086, 0.03025, 0.02962, 0.02908, 0.02863, 0.02822, 0.02773, 0.02716, 0.02657, 0.02596, 0.02531, 0.02469, 0.02422, 0.02359, 0.02204, 0.0195]]}};
export const EXPR = {
  normal: { m: {}, jaw: 0, up: 0, lo: 0 },
  smile: { m: { mSmile: .8, bUp: .2 }, jaw: 0, up: .07, lo: .17 },
  joy: { m: { mSmile: 1, bUp: .8 }, jaw: .2, up: .46, lo: .36 },
  angry: { m: { mFrown: 1, bAngry: 1.5 }, jaw: .045, up: .22, lo: .1 },
  tired: { m: { mFrown: .4, bSad: .8 }, jaw: .07, up: .42, lo: .04, pant: 1 },
  sad: { m: { mFrown: 2.8, bSad: 1.5 }, jaw: 0, up: .24, lo: 0 },
};
const glArr = (a) => a.map((v) => v.toFixed(5)).join(',');
function bindVarying(sh, bindM) {
  sh.uniforms.bindM = { value: bindM };
  sh.vertexShader = 'varying vec3 vBP;\nuniform mat4 bindM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBP = (bindM * vec4(position, 1.)).xyz;');
  sh.fragmentShader = 'varying vec3 vBP;\n' + sh.fragmentShader;
}
export function createFace(root) {
  { let rigged = false; root.traverse((o) => { if (o.isMesh && /Mouth_Part/.test(o.name)) rigged = true; }); if (!rigged) return null; } // a character without the face rig's parts (PODM B: its face is painted in the textures) keeps the face it has
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const BIND = new Map();   // model-space matrix of every mesh, captured NOW (the app moves/scales the character before shaders compile)
  root.traverse((o) => { if (o.isMesh) BIND.set(o, rootInv.clone().multiply(o.matrixWorld)); });
  const bindOf = (m) => BIND.get(m) || new THREE.Matrix4();
  const bones = {}, morphMeshes = [], U = {};
  let skinCol = new THREE.Color(0.95, 0.80, 0.71);
  root.traverse((o) => { if (o.isBone) bones[o.name] = o; if (o.isMesh && o.morphTargetDictionary) morphMeshes.push(o); });
  // the sculpt's own skin is porcelain-pale and reads as ghostly next to a real face: give it a warm, healthy tone
  skinCol = new THREE.Color('#ecbc99');
  root.traverse((o) => { if (o.isMesh && /\| Body$/.test(o.material.name || '')) o.material.color.copy(skinCol); });
  const eyeUniforms = {}, eyeBase = {}, gaze = { x: 0, y: 0 };
  function eyeMat(mesh, side) {
    const r = RIM[side], sg = side === 'L' ? 1 : -1, m = mesh.material = mesh.material.clone();
    m.color.set(0xffffff); m.roughness = .1; m.metalness = 0;
    const gz = new V3(sg * Math.sin(.14), -Math.sin(.035), 1).normalize();   // iris centred in the (outward-skewed) opening
    const base = gz.clone(); eyeBase[side] = base;
    const u = eyeUniforms[side] = { eC: { value: new V3(...r.c) }, eSg: { value: sg }, eUa: { value: 0 }, eLa: { value: 0 }, eF: { value: gz }, skinC: { value: skinCol.clone() } };
    m.onBeforeCompile = (sh) => {
      bindVarying(sh, bindOf(mesh)); Object.assign(sh.uniforms, u);
      const A = (n, a) => `const float ${n}[32] = float[32](${glArr(a)});\n`;
      sh.fragmentShader = 'uniform vec3 eC, eF, skinC; uniform float eSg, eUa, eLa;\n' + A('rUX', r.up[0]) + A('rUY', r.up[1]) + A('rUZ', r.up[2]) + A('rLX', r.lo[0]) + A('rLY', r.lo[1]) + A('rLZ', r.lo[2]) + `
float rimY(float X, bool upper) {
  float a = upper ? eUa : -eLa, ca = cos(a), sa = sin(a);
  float px = upper ? rUX[0] : rLX[0], py = upper ? rUY[0]*ca - rUZ[0]*sa : rLY[0]*ca - rLZ[0]*sa;
  if (X <= px) return py;
  for (int i = 1; i < 32; i++) {
    float x = upper ? rUX[i] : rLX[i], y = upper ? rUY[i]*ca - rUZ[i]*sa : rLY[i]*ca - rLZ[i]*sa;
    if (X <= x) return mix(py, y, (X - px) / max(x - px, 1e-6));
    px = x; py = y;
  }
  return py;
}
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 q = vBP - eC; vec3 d = normalize(q);
  vec3 eU = vec3(0., 1., 0.), eS = normalize(cross(eU, eF)); eU = cross(eF, eS);
  float eA = acos(clamp(dot(d, eF), -1., 1.)), eT = eA / .55, eAng = atan(dot(d, eU), dot(d, eS));
  vec3 iris = mix(vec3(.50, .32, .17), vec3(.20, .11, .06), smoothstep(.15, 1., eT));
  iris = mix(iris, vec3(.62, .44, .24), .35 * smoothstep(.75, .2, eT) * (1. - smoothstep(.0, -.6, dot(d, eU))));  // lit lower half
  iris *= .9 + .1 * sin(eAng * 40.) * smoothstep(.3, .62, eT);
  iris = mix(iris, vec3(.06, .035, .02), smoothstep(.84, .99, eT));
  vec3 scl = vec3(.975, .965, .955);
  vec3 col = mix(iris, scl, smoothstep(.985, 1.035, eT));
  col = mix(vec3(.01), col, smoothstep(.215, .26, eA));
  vec3 h1 = normalize(eF + vec3(-.24, .27, 0.)), h2 = normalize(eF + vec3(.16, -.2, 0.));
  col = mix(col, vec3(1.), smoothstep(.9875, .9925, dot(d, h1)));
  col = mix(col, vec3(1.), .8 * smoothstep(.9968, .9985, dot(d, h2)));
  float X = eSg * q.x, Y = q.y, aa = fwidth(Y) * 1.2 + 1e-5;
  float yu = rimY(X, true) - .0008 * smoothstep(0., .08, eUa), yl = rimY(X, false) + .0005 * smoothstep(0., .08, eLa);
  float lid = max(smoothstep(yu - aa, yu + aa, Y) * step(.001, eUa), (1. - smoothstep(yl - aa, yl + aa, Y)) * step(.001, eLa));
  float corner = max(1. - smoothstep(rUX[0] + .0004, rUX[0] + .0022, X), smoothstep(rUX[31] - .0022, rUX[31] - .0004, X));
  lid = max(lid, corner * smoothstep(.25, .6, eUa + eLa));
  float sh = (1. - smoothstep(0., .0042, rimY(X, true) - Y)) * .42 + (1. - smoothstep(0., .002, Y - rimY(X, false))) * .12;
  col *= 1. - sh * (1. - lid);
  col = mix(col, skinC, lid);
  // a closed eye is a drawn lash line along the lid edge (the liner mesh sinks into the head when the lid is held shut, e.g. a wink)
  float shut = smoothstep(.5, .68, eUa), lw = .0011 + .0007 * smoothstep(rUX[0], rUX[31], X);
  float lash = (1. - smoothstep(lw, lw + aa * 1.5, abs(Y - (yu - .0006)))) * smoothstep(rUX[0] - .001, rUX[0] + .003, X) * (1. - smoothstep(rUX[31] - .001, rUX[31] + .0035, X));
  col = mix(col, vec3(.035, .022, .02), lash * shut);
  diffuseColor.rgb = col;`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, .6, lid);');
    };
    m.needsUpdate = true;
  }
  const lidU = { value: 0 };
  function skinMat(mesh) {
    const m = mesh.material; m.side = THREE.FrontSide;
    m.onBeforeCompile = (sh) => {
      bindVarying(sh, bindOf(mesh)); sh.uniforms.lidClose = lidU;
      sh.fragmentShader = 'uniform float lidClose;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec2 e = vec2(abs(vBP.x) - .0453, vBP.y - 1.0668);
    float lidZone = (1. - smoothstep(.55, 1., length(e / vec2(.036, .03)))) * smoothstep(-.02, .004, e.y) * smoothstep(.04, .07, vBP.z);
    normal = normalize(mix(normal, vec3(0., .25, 1.), lidZone * smoothstep(.05, .8, lidClose) * .75));
  }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float sx = vBP.x / .036, seam = .9995 + .007 * min(sx * sx, 1.3);
    float up = smoothstep(.0068, .0012, vBP.y - seam) * step(0., vBP.y - seam + .0004);
    float dn = smoothstep(.0085, .0015, seam - vBP.y) * step(0., seam - vBP.y + .0004);
    float lip = max(up * .85, dn) * smoothstep(.034, .022, abs(vBP.x)) * smoothstep(.112, .124, vBP.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .5, .52), lip * .55);
    float bl = 0.;
    for (int s = 0; s < 2; s++) { vec2 cc = vec2(s == 0 ? .066 : -.066, 1.021); bl = max(bl, 1. - smoothstep(0., .022, length(vBP.xy - cc))); }
    bl *= smoothstep(.06, .09, vBP.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.97, .5, .48), bl * .4);
  }`);
    };
    m.needsUpdate = true;
  }
  function insideMat(mesh) {
    const m = mesh.material; m.side = THREE.FrontSide; m.color.set(0xffffff); m.roughness = .65;
    m.onBeforeCompile = (sh) => {
      bindVarying(sh, bindOf(mesh));
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = mix(vec3(.13, .025, .04), vec3(.62, .2, .25), smoothstep(.1, .128, vBP.z));`);
    };
    m.needsUpdate = true;
  }
  function teethMat(mesh, upper) {
    const m = mesh.material; m.color.set(0xffffff); m.roughness = .22; m.metalness = 0;
    m.onBeforeCompile = (sh) => {
      bindVarying(sh, bindOf(mesh));
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float f = abs(fract(vBP.x / .0056 + .5) - .5);
  vec3 tc = mix(vec3(.985, .975, .95), vec3(.8, .76, .74), smoothstep(.4, .5, f));
  tc *= mix(.72, 1., smoothstep(.108, .122, vBP.z));
  diffuseColor.rgb = tc;`);
    };
    m.needsUpdate = true;
  }
  function tongueMat(mesh) {
    const m = mesh.material; m.color.set(0xffffff); m.roughness = .42;
    m.onBeforeCompile = (sh) => {
      bindVarying(sh, bindOf(mesh));
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 tg = mix(vec3(.5, .12, .17), vec3(.92, .42, .47), smoothstep(.085, .12, vBP.z));
  tg *= 1. - .2 * (1. - smoothstep(0., .0035, abs(vBP.x)));
  diffuseColor.rgb = tg;`);
    };
    m.needsUpdate = true;
  }
  const lineMat = (mesh, col, rough) => { const m = mesh.material; m.color.setRGB(...col); m.roughness = rough; m.metalness = 0; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; m.needsUpdate = true; };
  root.traverse((o) => {
    if (!o.isMesh) return; const n = o.material.name || '';
    if (/Eye_L/.test(n)) eyeMat(o, 'L'); else if (/Eye_R/.test(n)) eyeMat(o, 'R');
    else if (/Mouth_Part_3/.test(n)) teethMat(o, true); else if (/Mouth_Part_2/.test(n)) teethMat(o, false);
    else if (/Mouth_Part_1/.test(n)) tongueMat(o);
    else if (/MouthInside/.test(n)) insideMat(o);
    else if (/LinerLow/.test(n)) lineMat(o, [.17, .095, .075], .6);
    else if (/Liner/.test(n) || /Eyelashes/.test(n)) lineMat(o, [.035, .022, .02], .5);
    else if (/\| Body$/.test(n)) skinMat(o);
  });
  // ---- bones: rotations about the head's lateral axis, measured in the parent (head) frame so any head pose works ----
  const rest = {}, axis = {};
  const RB = ['Jaw', 'LidUp_L', 'LidUp_R', 'LidLo_L', 'LidLo_R'];
  const rq = root.getWorldQuaternion(new THREE.Quaternion());
  for (const n of RB) { const b = bones[n]; if (!b) continue; rest[n] = b.quaternion.clone(); const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()); axis[n] = new V3(1, 0, 0).applyQuaternion(rq).applyQuaternion(pq.invert()).normalize(); }
  const tq = new THREE.Quaternion();
  const rot = (n, a) => { const b = bones[n]; if (!b) return; b.quaternion.copy(tq.setFromAxisAngle(axis[n], a).multiply(rest[n])); };
  const cur = { m: {}, jaw: 0, up: 0, lo: 0 };
  let target = EXPR.smile, blinkT = 2, blinkPh = -1, winkSide = null, winkA = 0;
  const MK = ['mSmile', 'mFrown', 'bAngry', 'bSad', 'bUp']; let lastWink = 'L', winkAmt = .86;
  return {
    ok: !!bones.Jaw && !!bones.LidUp_L,
    set(name) { target = EXPR[name] || EXPR.normal; },
    wink(side, amt = .86) { winkSide = side === 'L' || side === 'R' ? side : null; winkAmt = amt; }, // one eye held shut (a happy wink); null = both open
    // eye direction in model space: x + = toward the character's left (screen right when she faces the camera), y + = up
    look(x, y) { gaze.x = x; gaze.y = y; for (const s of ['L', 'R']) { const u = eyeUniforms[s]; if (u) u.eF.value.set(eyeBase[s].x + x * .34, eyeBase[s].y + y * .22, eyeBase[s].z).normalize(); } },
    // dt: seconds; blink: allow automatic blinking; instant: jump straight to the target
    update(dt, t, { blink = true, instant = false } = {}) {
      const k = instant ? 1 : 1 - Math.exp(-dt * 10);
      for (const n of MK) cur.m[n] = (cur.m[n] || 0) + ((target.m[n] || 0) - (cur.m[n] || 0)) * k;
      cur.jaw += (target.jaw - cur.jaw) * k; cur.up += (target.up - cur.up) * k; cur.lo += (target.lo - cur.lo) * k;
      let bl = 0;
      if (blink && !instant) {
        blinkT -= dt;
        if (blinkT <= 0 && blinkPh < 0) { blinkPh = 0; blinkT = 2.2 + Math.random() * 3.2; }
        if (blinkPh >= 0) { blinkPh += dt / .16; bl = Math.sin(Math.min(blinkPh, 1) * Math.PI); if (blinkPh >= 1) blinkPh = -1; }
      }
      const up = Math.max(cur.up, bl * .84), lo = cur.lo + bl * .04;
      const jaw = cur.jaw + (target.pant ? .035 * (.5 + .5 * Math.sin(t * 5.5)) : 0);
      for (const m of morphMeshes) {
        const d = m.morphTargetDictionary, inf = m.morphTargetInfluences;
        for (const n in d) inf[d[n]] = cur.m[n] || 0;
      }
      winkA += ((winkSide ? 1 : 0) - winkA) * k; const wU = (s) => (s === winkSide || (!winkSide && winkA > .02 && s === lastWink) ? Math.max(up, winkAmt * winkA) : up * (1 - .85 * winkA)), wL = (s) => (s === winkSide ? lo + .1 * winkA : lo);
      if (winkSide) lastWink = winkSide;
      rot('Jaw', jaw); rot('LidUp_L', wU('L')); rot('LidUp_R', wU('R')); rot('LidLo_L', -wL('L')); rot('LidLo_R', -wL('R'));
      for (const s of ['L', 'R']) { const u = eyeUniforms[s]; if (u) { u.eUa.value = wU(s); u.eLa.value = wL(s); } }
      lidU.value = up;
    },
  };
}
