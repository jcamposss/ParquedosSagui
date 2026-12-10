// Otimiza o GLB bruto do SketchUp para a web:
//  - solda vértices e simplifica cada malha com orçamento proporcional (instâncias x triângulos)
//  - objetos pequenos e muito repetidos são reduzidos mais; arquitetura única quase intacta
//  - compressão meshopt (EXT_meshopt_compression) + quantização
// Uso: node optimize.mjs entrada.glb saida.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive, prune, dedup, meshopt, getBounds } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const [, , inp, out, budgetArg] = process.argv;
const BUDGET = Number(budgetArg || 12000);
let seed = 12345; const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const doc = await io.read(inp);
const root = doc.getRoot();

const count = new Map();
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const inst = node.getExtension('EXT_mesh_gpu_instancing');
  const n = inst ? inst.getAttribute('TRANSLATION').getCount() : 1;
  count.set(mesh, (count.get(mesh) || 0) + n);
}
function sloppy(p, targetTris, error) {
  const pos = p.getAttribute('POSITION').getArray();
  const idxA = p.getIndices(); if (!idxA) return;
  const idx = new Uint32Array(idxA.getArray());
  const out = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, targetTris * 3, error * 2)[0];
  if (out.length >= 3) idxA.setArray(new Uint32Array(out));
}
const tris = (p) => (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
let before = 0, after = 0; const report = [];
// materiais sem textura: sem normais (sombreamento plano, como no SketchUp) -> solda por posição
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  const m = p.getMaterial();
  const isWater = m && /water|água|agua/i.test(m.getName());
  if (isWater && m.getBaseColorTexture()) m.setBaseColorTexture(null);
  if (!p.getAttribute('TEXCOORD_0') || !(m && m.getBaseColorTexture())) {
    const nrm = p.getAttribute('NORMAL'); if (nrm) p.setAttribute('NORMAL', null);
    const uv = p.getAttribute('TEXCOORD_0'); if (uv) p.setAttribute('TEXCOORD_0', null);
  }
}
await doc.transform(weld({ tolerance: 0.0001 }));
for (const mesh of root.listMeshes()) {
  const n = count.get(mesh) || 1;
  let t = 0; for (const p of mesh.listPrimitives()) t += tris(p);
  before += t * n;
  // diagonal do objeto (espaço local)
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of mesh.listPrimitives()) {
    const a = p.getAttribute('POSITION'); const mn = a.getMin([]), mx = a.getMax([]);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], mn[k]); hi[k] = Math.max(hi[k], mx[k]); }
  }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const total = t * n;
  let ratio = 1, error = 0.0015;
  if (n > 1) {
    // orçamento por objeto repetido; peças pequenas toleram mais erro
    ratio = Math.min(1, Math.max(0.02, BUDGET / total));
    error = diag < 0.6 ? 0.09 : diag < 2.5 ? 0.04 : diag < 8 ? 0.02 : 0.012;
    if (t * ratio < 24) ratio = Math.min(1, 24 / t);
  } else if (t > 5000) {
    ratio = Math.max(0.12, 3000 / t); error = 0.002;
  }
  if (ratio < 1 || n === 1) {
    for (const p of mesh.listPrimitives()) {
      if (tris(p) < 16) continue;
      const mat = p.getMaterial();
      const foliage = mat && mat.getAlphaMode() === 'MASK';
      if (foliage) continue; // folhagem já tratada no conversor (cards)
      const t0 = tris(p);
      try { simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error, lockBorder: false }); } catch (e) { }
      // ainda acima do alvo (malhas sem topologia compartilhada): agrupamento de vértices
      if (n > 1 && tris(p) > Math.max(24, t0 * ratio * 2.5)) sloppy(p, Math.max(24, Math.floor(t0 * ratio)), error);
    }
  }
  let t2 = 0; for (const p of mesh.listPrimitives()) t2 += tris(p);
  // vegetação miúda muito repetida: rarefaz instâncias (cobertura mantida ampliando as restantes)
  if (n > 1 && diag < 1.5 && t2 * n > BUDGET * 1.5) {
    const keep = (BUDGET * 1.5) / (t2 * n);
    const grow = Math.min(1.9, 1 / Math.sqrt(keep));
    let kept = 0;
    for (const node of root.listNodes()) {
      if (node.getMesh() !== mesh) continue;
      const ext = node.getExtension('EXT_mesh_gpu_instancing'); if (!ext) continue;
      const T = ext.getAttribute('TRANSLATION'), R = ext.getAttribute('ROTATION'), S = ext.getAttribute('SCALE');
      const nn = T.getCount(); const sel = [];
      for (let k = 0; k < nn; k++) if (rand() < keep) sel.push(k);
      if (!sel.length) sel.push(0);
      const pick = (acc, w, f) => { const a = acc.getArray(); const o = new Float32Array(sel.length * w); sel.forEach((k, j) => { for (let c = 0; c < w; c++) o[j * w + c] = f ? f(a[k * w + c]) : a[k * w + c]; }); acc.setArray(o); };
      pick(T, 3); pick(R, 4); pick(S, 3, (v) => v * grow);
      kept += sel.length;
    }
    count.set(mesh, kept);
  }
  const nAfter = count.get(mesh) || 1;
  after += t2 * nAfter;
  report.push([t2 * nAfter, nAfter, t2, t, Math.round(diag * 100) / 100, mesh.listPrimitives().map((p) => p.getMaterial()?.getName()).join('|').slice(0, 60), mesh.listPrimitives().map((p) => p.getMaterial()?.getAlphaMode()).join('|')]);
}
console.log('triângulos', before, '->', after);
report.sort((a, b) => b[0] - a[0]); for (const r of report.slice(0, 30)) console.log('  ', r.join('  '));
const single = report.filter((r) => r[1] === 1); console.log('lotes', single.reduce((s, r) => s + r[0], 0), 'instanciados', report.filter((r) => r[1] > 1).reduce((s, r) => s + r[0], 0));
const bym = {}; for (const r of single) bym[r[4]] = (bym[r[4]] || 0) + r[0]; console.log(Object.entries(bym).sort((a, b) => b[1] - a[1]).slice(0, 15));
await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(out, doc);
console.log('ok', out);
{
  let mask = 0, nonmask = 0, nm = 0; const buckets = {};
  for (const r of report) { if (/MASK/.test(r[6])) mask += r[0]; else nonmask += r[0]; const b = r[0] > 50000 ? '>50k' : r[0] > 10000 ? '10-50k' : r[0] > 2000 ? '2-10k' : '<2k'; buckets[b] = (buckets[b] || [0, 0]); buckets[b][0]++; buckets[b][1] += r[0]; }
  console.log('MASK', mask, 'outros', nonmask, buckets);
}
