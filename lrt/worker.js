// Runs the colour network away from the page (its runtime needs globals the body tracker also uses, and this keeps the screen smooth).
importScripts('litert.js');
const base = new URL('./', self.location.href).href;
const gunzip = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('get ' + u); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
let st = null;
async function init() {
  const of = self.fetch;                                   // the runtime asks for its .wasm by name: hand it our compressed copy instead (3 MB, not 11)
  self.fetch = (u, o) => { const s = typeof u === 'string' ? u : (u && u.url) || String(u), m = /litert_wasm_(compat_)?internal\.wasm/.exec(s); return m ? gunzip(base + (m[1] ? 'w1.gz' : 'w0.gz')).then((b) => new Response(b, { headers: { 'Content-Type': 'application/wasm' } })) : of(u, o); };
  try { await LRT.loadLiteRt(base); } finally { self.fetch = of; }
  const parts = await Promise.all([0, 1, 2, 3, 4].map((i) => fetch(base + 'm' + i + '.bin').then((r) => { if (!r.ok) throw new Error('model part ' + i); return r.arrayBuffer(); })));
  const u8 = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0)); let o = 0; for (const p of parts) { u8.set(new Uint8Array(p), o); o += p.byteLength; }
  if (u8.length !== 16153332) throw new Error('model size ' + u8.length);
  return LRT.loadAndCompile(u8, { accelerator: 'wasm' });
}
self.onmessage = async (e) => {
  const { id, x } = e.data;
  try {
    const model = await (st ||= init());
    if (!x) return self.postMessage({ id, ok: true });
    const t = new LRT.Tensor(x, [1, 4, 256, 256]); let res; try { res = await model.run(t); } finally { t.delete(); }
    const all = Array.isArray(res) ? res : Object.values(res), a = Array.from(all[0].toTypedArray()); for (const k of all) k.delete();
    self.postMessage({ id, ok: true, a });
  } catch (err) { st = null; self.postMessage({ id, ok: false, err: String(err && err.message || err).slice(0, 160) }); }
};
