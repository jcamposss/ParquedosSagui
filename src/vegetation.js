import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, url } from './data.js';
import { WIND } from './park.js';

// Árvores da prancha (espécies do memorial) onde o modelo SketchUp não tem vegetação, árvores de rua do entorno
// e postes de iluminação do parque.
// Árvores procedurais: tronco e galhos com casca, cachos de folhas texturizados (texturas dos próprios modelos SketchUp),
// floração nas espécies floríferas (ipê, quaresmeira, manacá, suinã).

// h: altura média (m); crown: proporção da copa; spread: abertura dos galhos; tint: cor das folhas; flower: textura de flor
const SP = {
  pitanga: { h: 5.5, crown: 0.62, spread: 0.9, tint: 0x9fc07a, leaf: 'twig' },
  'aracá': { h: 5, crown: 0.6, spread: 0.85, tint: 0xa8c584, leaf: 'twig' },
  jabuticaba: { h: 6.5, crown: 0.7, spread: 0.8, tint: 0x7fa566, leaf: 'twig' },
  uvaia: { h: 7, crown: 0.6, spread: 0.8, tint: 0x9cbf74, leaf: 'twig' },
  cambuci: { h: 7, crown: 0.6, spread: 0.85, tint: 0x8fb46c, leaf: 'atlas' },
  inga: { h: 9, crown: 0.55, spread: 1.15, tint: 0x93b86e, leaf: 'atlas' },
  tapia: { h: 10, crown: 0.55, spread: 1.1, tint: 0x86ad64, leaf: 'atlas' },
  sangra: { h: 12, crown: 0.5, spread: 0.7, tint: 0xa5c47a, leaf: 'atlas' },
  manaca: { h: 6, crown: 0.6, spread: 0.85, tint: 0x8aa868, leaf: 'twig', flower: 'pink', fl: 0.55 },
  acoita: { h: 12, crown: 0.55, spread: 1.2, tint: 0x89ad66, leaf: 'atlas' },
  suina: { h: 9, crown: 0.55, spread: 1.15, tint: 0x9ab872, leaf: 'atlas', flower: 'red', fl: 0.45 },
  copaiba: { h: 14, crown: 0.55, spread: 1.2, tint: 0x7b9e5b, leaf: 'atlas' },
  quaresmeira: { h: 8, crown: 0.6, spread: 0.95, tint: 0x8fae6a, leaf: 'twig', flower: 'purple', fl: 0.6 },
  ipe: { h: 10, crown: 0.5, spread: 1.15, tint: 0x9db873, leaf: 'atlas', flower: 'ipe', fl: 0.85 },
  existente: { h: 12, crown: 0.6, spread: 1.15, tint: 0x80a35f, leaf: 'atlas' },
  arbusto: { h: 2.4, crown: 0.9, spread: 1.0, tint: 0x8fb46c, leaf: 'twig' },
  rua: { h: 7, crown: 0.6, spread: 1.0, tint: 0x8fb06a, leaf: 'atlas' },
};

// ---------------------------------------------------------------- geometria de uma árvore (tamanho real)
function treeGeometry(def, seed) {
  const r = rng(seed);
  const H = def.h, crownH = H * def.crown, crownR = H * 0.38 * def.spread;
  const wood = [], leaves = [], flowers = [];
  const Y = new THREE.Vector3(0, 1, 0);
  const tube = (a, b, r0, r1) => {
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r1, r0, len, 7, 1, true);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * len * 0.6);
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(Y, b.clone().sub(a).normalize());
    g.applyQuaternion(q); g.translate(a.x, a.y, a.z);
    wood.push(g);
  };
  const card = (p, size, list, outward) => {
    const g = new THREE.PlaneGeometry(size, size);
    // sub-região aleatória do atlas (2x2) quando aplicável
    const q = Math.floor(r() * 4), u0 = (q % 2) * 0.5, v0 = Math.floor(q / 2) * 0.5;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.5, v0 + uv.getY(i) * 0.5);
    g.rotateZ(r() * Math.PI * 2);
    g.rotateX(-Math.PI / 2 + (r() - 0.5) * 1.6);
    g.rotateY(r() * Math.PI * 2);
    // normais "esféricas" a partir do centro da copa: iluminação suave e volumosa
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, outward.x, outward.y, outward.z);
    g.translate(p.x, p.y, p.z);
    list.push(g);
  };
  const trunkTop = H - crownH * 0.75;
  const baseR = 0.06 + H * 0.018;
  // tronco com leve inclinação
  const lean = new THREE.Vector3((r() - 0.5) * 0.25, 1, (r() - 0.5) * 0.25).normalize();
  const t0 = new THREE.Vector3(0, -0.3, 0), t1 = lean.clone().multiplyScalar(trunkTop + 0.3).add(t0);
  tube(t0, t1, baseR, baseR * 0.7);
  const center = new THREE.Vector3(t1.x, H - crownH * 0.5, t1.z);
  const nB = 4 + Math.floor(r() * 3);
  for (let b = 0; b < nB; b++) {
    const a = (b / nB) * Math.PI * 2 + r() * 0.8;
    const up = 0.55 + r() * 0.5;
    const dir = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize();
    const start = t0.clone().lerp(t1, 0.75 + r() * 0.25);
    const len = crownR * (0.75 + r() * 0.45) / Math.max(0.4, Math.hypot(dir.x, dir.z));
    const end = start.clone().addScaledVector(dir, Math.min(len, crownH * 1.2));
    tube(start, end, baseR * 0.55, baseR * 0.18);
    // galhos secundários
    for (let s = 0; s < 3; s++) {
      const p = start.clone().lerp(end, 0.45 + r() * 0.5);
      const d2 = dir.clone().add(new THREE.Vector3(r() - 0.5, r() * 0.6, r() - 0.5)).normalize();
      const e2 = p.clone().addScaledVector(d2, crownR * (0.3 + r() * 0.3));
      tube(p, e2, baseR * 0.2, baseR * 0.06);
    }
  }
  // folhagem: cachos distribuídos num elipsoide de copa (mais densos na casca externa)
  const nCards = Math.round(150 + H * 14);
  const card0 = Math.max(1.1, H * 0.2);
  for (let i = 0; i < nCards; i++) {
    const u = r() * Math.PI * 2, v = Math.acos(2 * r() - 1);
    const rad = Math.pow(r(), 0.35);
    const off = new THREE.Vector3(Math.sin(v) * Math.cos(u), Math.cos(v) * 0.7, Math.sin(v) * Math.sin(u));
    const p = center.clone().add(new THREE.Vector3(off.x * crownR, off.y * crownH * 0.62, off.z * crownR).multiplyScalar(rad));
    if (p.y < trunkTop - crownH * 0.1) p.y = trunkTop - crownH * 0.1 + r() * 0.5;
    const outward = p.clone().sub(center).normalize().add(new THREE.Vector3(0, 0.35, 0)).normalize();
    const flowerCard = def.flower && r() < def.fl;
    card(p, card0 * (0.75 + r() * 0.6), flowerCard ? flowers : leaves, outward);
  }
  const merge = (l) => (l.length ? mergeGeometries(l.map((g) => (g.index ? g.toNonIndexed() : g))) : null);
  const leafG = merge(leaves);
  // altura relativa para o vento
  return { wood: merge(wood), leaves: leafG, flowers: merge(flowers) };
}

const TEX = {};
function tex(loader, name, srgb = true) {
  if (!TEX[name]) {
    const t = loader.load(url('tex/' + name));
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    TEX[name] = t;
  }
  return TEX[name];
}

function foliageMaterial(map, translucent = true) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.75, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = WIND;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec4 w0 = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
          float ph = uWind + w0.x * 0.21 + w0.z * 0.17;
          float hh = max(position.y, 0.0);
          transformed.x += (sin(ph * 1.3) * 0.5 + sin(ph * 3.1 + position.x) * 0.25) * 0.025 * hh;
          transformed.z += (cos(ph * 1.1) * 0.5 + sin(ph * 2.7 + position.z) * 0.25) * 0.02 * hh;
          transformed.y += sin(ph * 4.0 + position.x * 2.0 + position.z * 2.0) * 0.03; }`);
    if (translucent) {
      // translucidez: folhas contra o sol ficam mais claras
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= 1.25;`);
    }
  };
  m.customProgramCacheKey = () => 'foliage2';
  return m;
}

export function buildVegetation(scene, world, canopies, lampsSkp, hf, inPark) {
  const group = new THREE.Group(); group.name = 'vegetacao';
  const loader = new THREE.TextureLoader();
  // grade de ocupação das copas do SketchUp (2 m)
  const occ = new Set();
  for (const [x, z, r] of canopies) {
    const rr = Math.min(4, Math.max(1, r));
    for (let a = -rr; a <= rr; a += 2) for (let b = -rr; b <= rr; b += 2) occ.add(Math.floor((x + a) / 2) + ',' + Math.floor((z + b) / 2));
  }
  const covered = (x, z) => occ.has(Math.floor(x / 2) + ',' + Math.floor(z / 2));

  const bySp = new Map();
  const r = rng(11);
  const add = (sp, x, z, rad) => { if (!bySp.has(sp)) bySp.set(sp, []); bySp.get(sp).push([x, z, rad]); };
  let skipped = 0;
  for (const [x, z, rad, sp] of world.trees) {
    if (covered(x, z)) { skipped++; continue; }
    add(SP[sp] ? sp : 'existente', x, z, rad);
  }
  for (const [x, z] of world.street_trees) add('rua', x, z, 2.6 + r() * 1.2);

  const barkMat = new THREE.MeshStandardMaterial({ map: tex(loader, 'bark.jpg'), roughness: 0.95, color: 0xe6dccd });
  const leafMats = { atlas: foliageMaterial(tex(loader, 'leaf_atlas.png')), twig: foliageMaterial(tex(loader, 'leaf_twig.png')) };
  const flowerMats = {};
  for (const f of ['ipe', 'purple', 'pink', 'red']) flowerMats[f] = foliageMaterial(tex(loader, 'flower_' + (f === 'ipe' ? 'ipe' : f) + '.png'), false);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Yax = new THREE.Vector3(0, 1, 0);
  const treeSpots = [], trunks = [];
  let seed = 3;
  for (const [sp, list] of bySp) {
    const def = SP[sp];
    // 3 variantes por espécie
    const variants = [0, 1, 2].map(() => treeGeometry(def, seed++ * 7919));
    const buckets = [[], [], []];
    list.forEach((t, i) => buckets[i % 3].push(t));
    variants.forEach((G, vi) => {
      const L = buckets[vi]; if (!L.length) return;
      const parts = [[G.wood, barkMat, true], [G.leaves, leafMats[def.leaf], false], [G.flowers, def.flower ? flowerMats[def.flower] : null, false]];
      const ims = parts.filter((p) => p[0] && p[1]).map(([g, m]) => new THREE.InstancedMesh(g, m, L.length));
      const base = new THREE.Color(def.tint).lerp(new THREE.Color(1, 1, 1), 0.45);
      L.forEach(([x, z, rad], i) => {
        // escala: altura da espécie modulada pelo raio desenhado na prancha
        const sc = THREE.MathUtils.clamp((rad / (def.h * 0.38 * def.spread)) * 0.9, 0.6, 1.5) * (0.9 + r() * 0.2);
        const y = inPark(x, z) ? 0 : hf.sample(x, z);
        Q.setFromAxisAngle(Yax, r() * Math.PI * 2);
        P.set(x, y, z); S.setScalar(sc);
        M.compose(P, Q, S);
        const c = base.clone().offsetHSL((r() - 0.5) * 0.04, (r() - 0.5) * 0.1, (r() - 0.5) * 0.1);
        ims.forEach((im) => { im.setMatrixAt(i, M); if (im.material !== barkMat) im.setColorAt(i, im.material === leafMats[def.leaf] ? c : new THREE.Color(1, 1, 1)); });
        if (sp !== 'rua') { treeSpots.push([x, z, y + def.h * sc * 0.82, def.h * 0.38 * def.spread * sc]); trunks.push([x, z, y, def.h * sc]); }
      });
      for (const m of ims) { m.castShadow = true; m.receiveShadow = true; m.userData.noCollide = m.material !== barkMat; m.userData.tree = true; m.computeBoundingSphere(); group.add(m); }
    });
  }

  // postes: dos modelos (deduplicados) + símbolos da prancha onde o modelo não tem poste
  const lamps = [];
  const seen = new Set();
  for (const [x, z, top] of lampsSkp) {
    const k = Math.round(x) + ',' + Math.round(z); if (seen.has(k)) continue; seen.add(k);
    lamps.push({ x, z, y: top - 0.35, skp: true });
  }
  const plan = world.lamps.filter((l) => l[2] === 1 && !lamps.some((o) => Math.hypot(o.x - l[0], o.z - l[1]) < 8));
  const dedup = [];
  for (const [x, z] of plan) if (!dedup.some((o) => Math.hypot(o[0] - x, o[1] - z) < 4)) dedup.push([x, z]);
  if (dedup.length) {
    const pole = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.08, 4.2, 8).translate(0, 2.1, 0)]);
    const head = new THREE.SphereGeometry(0.22, 12, 8).translate(0, 4.35, 0);
    const pm = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x2c3236, metalness: 0.6, roughness: 0.4 }), dedup.length);
    const hm = new THREE.InstancedMesh(head, new THREE.MeshStandardMaterial({ color: 0xf2efe6, emissive: 0xffe2b0, emissiveIntensity: 0 }), dedup.length);
    dedup.forEach(([x, z], i) => {
      const y = inPark(x, z) ? 0 : hf.sample(x, z);
      M.makeTranslation(x, y, z); pm.setMatrixAt(i, M); hm.setMatrixAt(i, M);
      lamps.push({ x, z, y: y + 4.2, skp: false });
    });
    pm.castShadow = true; pm.userData.noCollide = true; hm.userData.noCollide = true;
    group.add(pm, hm);
    group.userData.lampHeads = hm;
  }
  // brilho das luminárias (sprites aditivos, visíveis à noite)
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,236,200,1)'); gr.addColorStop(0.25, 'rgba(255,210,150,0.5)'); gr.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  })();
  const gp = new Float32Array(lamps.length * 3);
  lamps.forEach((l, i) => gp.set([l.x, l.y, l.z], i * 3));
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  const glow = new THREE.Points(gg, new THREE.PointsMaterial({ map: glowTex, size: 3.2, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  glow.userData.noCollide = true;
  group.add(glow);
  group.userData.glow = glow;

  scene.add(group);
  console.info('árvores da prancha adicionadas', world.trees.length - skipped, 'cobertas pelo modelo', skipped, 'postes', lamps.length);
  return { group, lamps, treeSpots, trunks };
}
