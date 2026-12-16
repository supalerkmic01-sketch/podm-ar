// Learned colour match for the finished photo — MKL-Harmonizer (Larchenko et al., AAAI 2026, MIT licence), run on this device with LiteRT.js in a worker.
// The network looks at the photo (256×256) plus where the character is, and answers with one colour matrix + shift for her. Nothing leaves the phone.
let w = null, seq = 0; const wait = new Map();
function ask(x) {
  if (!w) { w = new Worker(new URL('./worker.js', import.meta.url)); w.onmessage = (e) => { const p = wait.get(e.data.id); if (!p) return; wait.delete(e.data.id); e.data.ok ? p.res(e.data.a) : p.rej(new Error(e.data.err)); };
    w.onerror = (e) => { for (const p of wait.values()) p.rej(new Error('worker: ' + (e.message || 'failed'))); wait.clear(); w = null; }; }
  return new Promise((res, rej) => { const id = ++seq; wait.set(id, { res, rej }); x ? w.postMessage({ id, x }, [x.buffer]) : w.postMessage({ id }); });
}
export const load = () => ask(null);
// x: Float32Array 4×256×256 (R, G, B planes 0…255, then the mask 0/255; it is handed over, not copied) → { T: 9 numbers (row-major 3×3), S: 3 numbers }, colours 0…1: out = in·T + S
export async function predict(x) {
  const a = await ask(x);
  if (!a || a.length !== 12 || a.some((v) => !isFinite(v))) throw new Error('bad output');
  return { T: a.slice(0, 9), S: a.slice(9) };
}
