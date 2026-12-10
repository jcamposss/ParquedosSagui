import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Ser humano articulado: malha contínua (anatomia esculpida por SDF → marching cubes), esqueleto com 18 ossos,
// pele com pesos suaves, roupas por região (camiseta/regata/manga longa, shorts/bermuda/calça, meia, tênis),
// animação procedural de marcha/corrida/bicicleta com pés travados no chão e IK, e ragdoll físico (Verlet).

// ------------------------------------------------------------------ esqueleto (pose de repouso, metros; +z frente, +x esquerda)
const BONES = [
  ['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'],
  ['upperArm_L', 'chest'], ['foreArm_L', 'upperArm_L'], ['hand_L', 'foreArm_L'],
  ['upperArm_R', 'chest'], ['foreArm_R', 'upperArm_R'], ['hand_R', 'foreArm_R'],
  ['thigh_L', 'hips'], ['shin_L', 'thigh_L'], ['foot_L', 'shin_L'],
  ['thigh_R', 'hips'], ['shin_R', 'thigh_R'], ['foot_R', 'shin_R'],
];
const END = { hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head', head: 'headTop', upperArm: 'foreArm', foreArm: 'hand', hand: 'handEnd', thigh: 'shin', shin: 'foot', foot: 'toe' };

function jointTable(fem) {
  const sw = fem ? 0.172 : 0.19, hw = fem ? 0.098 : 0.092;
  const J = {
    hips: [0, 0.97, 0], spine: [0, 1.08, 0], chest: [0, 1.27, -0.01], neck: [0, 1.47, -0.02], head: [0, 1.56, 0], headTop: [0, 1.76, 0.01],
  };
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    J['upperArm_' + k] = [s * sw, 1.415, -0.025];
    J['foreArm_' + k] = [s * (sw + 0.035), 1.135, -0.045];
    J['hand_' + k] = [s * (sw + 0.06), 0.885, -0.025];
    J['handEnd_' + k] = [s * (sw + 0.07), 0.72, -0.01];
    J['thigh_' + k] = [s * hw, 0.93, 0];
    J['shin_' + k] = [s * (hw + 0.01), 0.51, 0.012];
    J['foot_' + k] = [s * (hw + 0.015), 0.085, -0.02];
    J['toe_' + k] = [s * (hw + 0.02), 0.02, 0.15];
  }
  return J;
}

// ------------------------------------------------------------------ anatomia (primitivas SDF)
const P = (o) => o;
function primitives(v) {
  const fem = !!v.female;
  const sw = fem ? 0.172 : 0.19, hw = fem ? 0.098 : 0.092;
  const L = [];
  const T = (o) => L.push({ ...o, grp: o.grp ?? ['T'] });
  // tronco
  T(P({ k: 'e', c: [0, 0.95, -0.005], r: [fem ? 0.172 : 0.152, 0.105, fem ? 0.115 : 0.104], tag: 'pelvis', s: 0.04 }));
  for (const s of [1, -1]) T(P({ k: 'e', c: [s * 0.066, 0.9, fem ? -0.055 : -0.045], r: [fem ? 0.09 : 0.074, fem ? 0.1 : 0.09, fem ? 0.082 : 0.064], tag: 'pelvis', s: 0.04 }));
  T(P({ k: 'e', c: [0, 1.09, 0.012], r: [fem ? 0.128 : 0.142, 0.14, fem ? 0.095 : 0.104], tag: 'torso', s: 0.05 }));
  T(P({ k: 'e', c: [0, 1.29, 0], r: [fem ? 0.148 : 0.168, 0.15, fem ? 0.1 : 0.112], tag: 'torso', s: 0.05 }));
  if (fem) for (const s of [1, -1]) T(P({ k: 'e', c: [s * 0.064, 1.255, 0.07], r: [0.062, 0.06, 0.058], tag: 'torso', s: 0.03 }));
  else for (const s of [1, -1]) T(P({ k: 'e', c: [s * 0.075, 1.3, 0.055], r: [0.075, 0.058, 0.05], tag: 'torso', s: 0.03 }));
  T(P({ k: 'c', a: [-(sw - 0.05), 1.415, -0.03], b: [sw - 0.05, 1.415, -0.03], ra: 0.058, rb: 0.058, tag: 'torso', s: 0.04 }));
  // pescoço e cabeça
  T(P({ k: 'c', a: [0, 1.4, -0.02], b: [0, 1.575, 0], ra: fem ? 0.046 : 0.054, rb: fem ? 0.043 : 0.049, tag: 'neck', s: 0.03 }));
  T(P({ k: 'e', c: [0, 1.658, 0.006], r: [0.078, 0.1, 0.097], tag: 'head', s: 0.03 }));
  T(P({ k: 'e', c: [0, 1.6, 0.03], r: [fem ? 0.058 : 0.064, 0.056, 0.07], tag: 'head', s: 0.03 }));
  T(P({ k: 'e', c: [0, 1.566, 0.07], r: [0.028, 0.024, 0.028], tag: 'head', s: 0.02 }));
  T(P({ k: 'c', a: [0, 1.668, 0.098], b: [0, 1.628, 0.117], ra: 0.011, rb: 0.016, tag: 'head', s: 0.012 }));
  for (const s of [1, -1]) T(P({ k: 'e', c: [s * 0.079, 1.645, -0.006], r: [0.013, 0.03, 0.021], tag: 'head', s: 0.008 }));
  // ombros (compartilhados entre tronco e braço) e quadril (tronco e perna)
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    L.push({ k: 'e', c: [s * (sw - 0.005), 1.395, -0.025], r: [0.058, 0.07, 0.064], tag: 'sleeve', s: 0.04, grp: ['T', 'A' + k] });
    L.push({ k: 'e', c: [s * hw, 0.895, 0.005], r: [fem ? 0.088 : 0.082, 0.095, 0.086], tag: 'pelvis', s: 0.04, grp: ['T', 'L' + k] });
    // braço
    const A = (o) => L.push({ ...o, grp: ['A' + k], side: s });
    A({ k: 'c', a: [s * sw, 1.395, -0.025], b: [s * (sw + 0.033), 1.14, -0.045], ra: fem ? 0.045 : 0.05, rb: 0.039, tag: 'uarm', s: 0.02 });
    A({ k: 'e', c: [s * (sw + 0.014), 1.27, -0.012], r: [fem ? 0.042 : 0.048, 0.085, fem ? 0.043 : 0.05], tag: 'uarm', s: 0.02 });
    A({ k: 'c', a: [s * (sw + 0.035), 1.135, -0.045], b: [s * (sw + 0.058), 0.9, -0.028], ra: 0.038, rb: 0.026, tag: 'farm', s: 0.02 });
    A({ k: 'e', c: [s * (sw + 0.042), 1.065, -0.035], r: [0.041, 0.075, 0.043], tag: 'farm', s: 0.02 });
    A({ k: 'e', c: [s * (sw + 0.066), 0.828, -0.012], r: [0.021, 0.066, 0.043], tag: 'hand', s: 0.015 });
    A({ k: 'c', a: [s * (sw + 0.058), 0.87, 0.02], b: [s * (sw + 0.056), 0.812, 0.043], ra: 0.013, rb: 0.01, tag: 'hand', s: 0.01 });
    // perna
    const G = (o) => L.push({ ...o, grp: ['L' + k], side: s });
    G({ k: 'c', a: [s * hw, 0.92, 0], b: [s * (hw + 0.01), 0.51, 0.012], ra: fem ? 0.088 : 0.086, rb: 0.057, tag: 'thigh', s: 0.03 });
    G({ k: 'e', c: [s * (hw + 0.006), 0.72, 0.024], r: [0.072, 0.15, 0.07], tag: 'thigh', s: 0.03 });
    G({ k: 'e', c: [s * (hw + 0.01), 0.51, 0.02], r: [0.049, 0.054, 0.05], tag: 'shin', s: 0.025 });
    G({ k: 'c', a: [s * (hw + 0.01), 0.5, 0.012], b: [s * (hw + 0.015), 0.1, -0.02], ra: 0.049, rb: 0.033, tag: 'shin', s: 0.025 });
    G({ k: 'e', c: [s * (hw + 0.012), 0.37, -0.03], r: [0.055, 0.1, 0.058], tag: 'shin', s: 0.025 });
    G({ k: 'e', c: [s * (hw + 0.016), 0.045, 0.035], r: [0.046, 0.05, 0.125], tag: 'foot', s: 0.02, cut: 0 });
    G({ k: 'e', c: [s * (hw + 0.016), 0.075, -0.01], r: [0.043, 0.055, 0.07], tag: 'foot', s: 0.03 });
  }
  // cabelo
  const H = [];
  if (v.hair !== 'none') {
    const thick = v.hair === 'buzz' ? 0.004 : 0.012;
    H.push({ k: 'e', c: [0, 1.666, -0.004], r: [0.078 + thick, 0.1 + thick, 0.097 + thick], tag: 'hair', s: 0.01, line: true });
    if (v.hair === 'long') H.push({ k: 'e', c: [0, 1.53, -0.07], r: [0.098, 0.17, 0.05], tag: 'hair', s: 0.03 });
    if (v.hair === 'pony') H.push({ k: 'c', a: [0, 1.68, -0.098], b: [0, 1.5, -0.13], ra: 0.04, rb: 0.022, tag: 'hair', s: 0.03 });
    if (v.hair === 'bun') H.push({ k: 'e', c: [0, 1.74, -0.075], r: [0.045, 0.04, 0.045], tag: 'hair', s: 0.02 });
  }
  for (const h of H) L.push({ ...h, grp: ['H'] });
  for (const p of L) prep(p);
  return L;
}
function prep(p) {
  if (p.k === 'e') { p.bc = p.c; p.br = Math.max(...p.r); }
  else {
    p.ba = new THREE.Vector3(...p.b).sub(new THREE.Vector3(...p.a));
    p.bb = p.ba.lengthSq();
    p.bc = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2, (p.a[2] + p.b[2]) / 2];
    p.br = Math.sqrt(p.bb) / 2 + Math.max(p.ra, p.rb);
  }
}
function primSd(p, x, y, z) {
  let d;
  if (p.k === 'e') {
    const X = (x - p.c[0]) / p.r[0], Y = (y - p.c[1]) / p.r[1], Z = (z - p.c[2]) / p.r[2];
    const k0 = Math.sqrt(X * X + Y * Y + Z * Z), k1 = Math.sqrt((X / p.r[0]) ** 2 + (Y / p.r[1]) ** 2 + (Z / p.r[2]) ** 2);
    d = k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(...p.r);
  } else {
    const px = x - p.a[0], py = y - p.a[1], pz = z - p.a[2];
    let h = (px * p.ba.x + py * p.ba.y + pz * p.ba.z) / p.bb; h = h < 0 ? 0 : h > 1 ? 1 : h;
    const qx = px - p.ba.x * h, qy = py - p.ba.y * h, qz = pz - p.ba.z * h;
    d = Math.sqrt(qx * qx + qy * qy + qz * qz) - (p.ra + (p.rb - p.ra) * h);
  }
  if (p.cut !== undefined) d = Math.max(d, p.cut - y);                       // sola plana
  if (p.line) { // linha do cabelo: mais alta na testa, mais baixa na nuca
    const t = Math.min(1, Math.max(0, (z + 0.05) / 0.12));
    d = Math.max(d, (1.625 + 0.085 * t * t) - y);
  }
  return d;
}
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

function sdfBody(prims, x, y, z, info) {
  const g = { T: 1e9, AL: 1e9, AR: 1e9, LL: 1e9, LR: 1e9, H: 1e9 };
  let best = 1e9, bi = -1;
  for (let i = 0; i < prims.length; i++) {
    const p = prims[i];
    const dx = x - p.bc[0], dy = y - p.bc[1], dz = z - p.bc[2];
    const far = Math.sqrt(dx * dx + dy * dy + dz * dz) - p.br;
    const d = far > 0.1 ? far : primSd(p, x, y, z);
    if (info) { const dd = p.tag === 'hair' ? d - 0.003 : d; if (dd < best) { best = dd; bi = i; } }
    for (const gr of p.grp) g[gr] = g[gr] > 1e8 ? d : smin(g[gr], d, p.s);
  }
  let t = g.T;
  if (g.H < 1e8) t = smin(t, g.H, 0.008);
  const d = Math.min(t, g.AL, g.AR, g.LL, g.LR);
  if (info) info.i = bi;
  return d;
}

// ------------------------------------------------------------------ geração da malha
// classes de superfície (o corte das roupas é feito no shader com parâmetros contínuos → bordas limpas)
const PART = { trunk: 0, head: 1, arm: 2, hand: 3, leg: 4, eye: 5 };
const ALLOWED = {
  head: ['head', 'neck'], hair: ['head', 'neck'], neck: ['neck', 'head', 'chest'], torso: ['chest', 'spine', 'hips', 'neck'],
  sleeve: ['chest', 'upperArm_S'], uarm: ['upperArm_S', 'foreArm_S', 'chest'], farm: ['foreArm_S', 'upperArm_S', 'hand_S'], hand: ['hand_S', 'foreArm_S'],
  pelvis: ['hips', 'spine', 'thigh_L', 'thigh_R'], thigh: ['thigh_S', 'shin_S', 'hips'], shin: ['shin_S', 'thigh_S', 'foot_S'], foot: ['foot_S', 'shin_S'],
};

function buildVariant(v, res = 84) {
  const prims = primitives(v);
  const J = jointTable(v.female);
  const mc = new MarchingCubes(res, new THREE.MeshBasicMaterial(), false, false, 60000);
  mc.isolation = 0;
  const C = [0, 0.9, 0], S = 0.93;
  const N = res, half = N / 2;
  const toW = (i) => (i - half) / half;
  // grade grossa para pular o espaço vazio
  const step = 4, NC = Math.ceil(N / step) + 1, coarse = new Float32Array(NC * NC * NC);
  for (let k = 0; k < NC; k++) for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++)
    coarse[(k * NC + j) * NC + i] = sdfBody(prims, C[0] + toW(i * step) * S, C[1] + toW(j * step) * S, C[2] + toW(k * step) * S);
  const band = step * (2 / N) * S * 1.9;
  const f = mc.field;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const ci = Math.round(x / step), cj = Math.round(y / step), ck = Math.round(z / step);
    const c = coarse[(ck * NC + cj) * NC + ci];
    let d;
    if (c > band) d = c; else d = sdfBody(prims, C[0] + toW(x) * S, C[1] + toW(y) * S, C[2] + toW(z) * S);
    f[N * N * z + N * y + x] = -d;
  }
  mc.update();
  const cnt = mc.count;
  const pos = new Float32Array(cnt * 3);
  for (let i = 0; i < cnt; i++) { pos[i * 3] = C[0] + mc.positionArray[i * 3] * S; pos[i * 3 + 1] = C[1] + mc.positionArray[i * 3 + 1] * S; pos[i * 3 + 2] = C[2] + mc.positionArray[i * 3 + 2] * S; }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g = mergeVertices(g, 1e-5);
  mc.geometry.dispose();
  // olhos
  const eyes = [];
  for (const s of [1, -1]) eyes.push(new THREE.SphereGeometry(0.0115, 10, 8).translate(s * 0.032, 1.666, 0.087));
  const eyeG = mergeVertices(mergeGeometries(eyes).deleteAttribute('normal').deleteAttribute('uv'));
  const nBody = g.attributes.position.count;
  g = mergeGeometries([g, eyeG]);
  const P3 = g.attributes.position, n = P3.count;
  // orientação dos triângulos coerente com o gradiente
  const nor = new Float32Array(n * 3), part = new Float32Array(n), tpar = new Float32Array(n), si = new Uint16Array(n * 4), swt = new Float32Array(n * 4);
  const e = 0.003, info = { i: 0 };
  const boneIdx = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
  const segs = BONES.map(([name]) => {
    const base = name.split('_')[0], side = name.split('_')[1];
    const endName = END[base] + (side ? '_' + side : '');
    return [new THREE.Vector3(...J[name]), new THREE.Vector3(...J[endName])];
  });
  const tmp = new THREE.Vector3(), cp = new THREE.Vector3(), line = new THREE.Line3();
  const segT = (bname, p) => { const [a, b] = segs[boneIdx[bname]]; line.set(a, b); return line.closestPointToPointParameter(p, true); };
  for (let i = 0; i < n; i++) {
    const x = P3.getX(i), y = P3.getY(i), z = P3.getZ(i);
    tmp.set(x, y, z);
    if (i >= nBody) { // olho
      const s = x > 0 ? 1 : -1; tmp.set(x - s * 0.032, y - 1.666, z - 0.087).normalize();
      nor.set([tmp.x, tmp.y, tmp.z], i * 3); part[i] = PART.eye; tpar[i] = 0; si.set([boneIdx.head, 0, 0, 0], i * 4); swt.set([1, 0, 0, 0], i * 4); continue;
    }
    const gx = sdfBody(prims, x + e, y, z) - sdfBody(prims, x - e, y, z), gy = sdfBody(prims, x, y + e, z) - sdfBody(prims, x, y - e, z), gz = sdfBody(prims, x, y, z + e) - sdfBody(prims, x, y, z - e);
    const gl = Math.hypot(gx, gy, gz) || 1; nor.set([gx / gl, gy / gl, gz / gl], i * 3);
    sdfBody(prims, x, y, z, info);
    const tag = prims[info.i].tag;
    const S_ = x >= 0 ? 'L' : 'R';
    // classe + parâmetro contínuo (t ao longo do membro, ou "cabelo" na cabeça)
    let pt, tv = 0;
    if (tag === 'head' || tag === 'hair') {
      pt = PART.head;
      let dh = 1e9, df = 1e9;
      for (const pr of prims) { if (pr.tag === 'hair') dh = Math.min(dh, primSd(pr, x, y, z)); else if (pr.tag === 'head') df = Math.min(df, primSd(pr, x, y, z)); }
      tv = dh < 1e8 ? df - dh : -1;
    } else if (tag === 'neck' || tag === 'torso' || tag === 'pelvis') pt = PART.trunk;
    else if (tag === 'hand') pt = PART.hand;
    else if (tag === 'sleeve' || tag === 'uarm' || tag === 'farm') {
      pt = PART.arm;
      const t1 = segT('upperArm_' + S_, tmp), t2 = segT('foreArm_' + S_, tmp);
      const l1 = segs[boneIdx['upperArm_' + S_]][0].distanceTo(segs[boneIdx['upperArm_' + S_]][1]), l2 = segs[boneIdx['foreArm_' + S_]][0].distanceTo(segs[boneIdx['foreArm_' + S_]][1]);
      tv = tag === 'farm' ? (l1 + t2 * l2) / (l1 + l2) : (t1 * l1) / (l1 + l2);
    } else {
      pt = PART.leg;
      const t1 = segT('thigh_' + S_, tmp), t2 = segT('shin_' + S_, tmp);
      tv = tag === 'thigh' ? t1 * 0.5 : tag === 'foot' ? 1.05 : 0.5 + t2 * 0.5;
    }
    part[i] = pt; tpar[i] = tv;
    // pesos: distância às linhas dos ossos permitidos
    const al = (ALLOWED[tag] || ['hips']).map((b) => b.replace('_S', '_' + S_));
    const ws = [];
    for (const b of al) {
      const bi = boneIdx[b]; if (bi === undefined) continue;
      const [a, bb] = segs[bi]; line.set(a, bb); line.closestPointToPoint(tmp, true, cp);
      const d = cp.distanceTo(tmp);
      ws.push([bi, 1 / Math.pow(d + 0.02, 6)]);
    }
    ws.sort((a, b) => b[1] - a[1]);
    const top = ws.slice(0, 4); const sum = top.reduce((a, w) => a + w[1], 0);
    for (let k = 0; k < 4; k++) { si[i * 4 + k] = top[k] ? top[k][0] : 0; swt[i * 4 + k] = top[k] ? top[k][1] / sum : 0; }
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  g.setAttribute('aT', new THREE.BufferAttribute(tpar, 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(swt, 4));
  // corrige o sentido dos triângulos (normal geométrica × gradiente)
  const idx = g.index.array; let bad = 0, tot = 0;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), Nn = new THREE.Vector3();
  for (let t = 0; t < Math.min(idx.length, 3000); t += 3) {
    A.fromBufferAttribute(P3, idx[t]); B.fromBufferAttribute(P3, idx[t + 1]); Cc.fromBufferAttribute(P3, idx[t + 2]);
    B.sub(A); Cc.sub(A); Nn.crossVectors(B, Cc);
    if (Nn.x * nor[idx[t] * 3] + Nn.y * nor[idx[t] * 3 + 1] + Nn.z * nor[idx[t] * 3 + 2] < 0) bad++; tot++;
  }
  if (bad > tot / 2) for (let t = 0; t < idx.length; t += 3) { const k = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = k; }
  g.computeBoundingSphere(); g.boundingSphere.radius = 1.4;
  return { geometry: g, joints: J, tris: idx.length / 3 };
}

const CACHE = new Map();
export const VARIANTS = {
  m: { hair: 'short' }, mb: { hair: 'buzz' }, f: { female: true, hair: 'long' }, fp: { female: true, hair: 'pony' }, fb: { female: true, hair: 'bun' },
};
export function variantData(name) {
  const base = name.replace('_kid', '');
  if (!CACHE.has(base)) CACHE.set(base, buildVariant(VARIANTS[base]));
  if (name.endsWith('_kid')) {
    if (!CACHE.has(name)) {
      const b = CACHE.get(base), k = 0.86;
      const g = b.geometry.clone(); g.scale(k, k, k); g.computeBoundingSphere(); g.boundingSphere.radius = 1.3;
      const J = Object.fromEntries(Object.entries(b.joints).map(([n, p]) => [n, p.map((c) => c * k)]));
      CACHE.set(name, { geometry: g, joints: J, tris: b.tris, kid: k });
    }
  }
  return CACHE.get(name);
}

// ------------------------------------------------------------------ material (cores por instância)
export function humanMaterial(pal) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
  const u = {
    uSkin: { value: new THREE.Color(pal.skin) }, uHair: { value: new THREE.Color(pal.hair) }, uTop: { value: new THREE.Color(pal.top) },
    uBottom: { value: new THREE.Color(pal.bottom) }, uShoe: { value: new THREE.Color(pal.shoe) }, uSole: { value: new THREE.Color(pal.sole ?? 0xeeeeee) },
    uSock: { value: new THREE.Color(pal.sock ?? 0xf2f2f2) }, uSleeve: { value: pal.sleeve ?? 1 }, uLegs: { value: pal.legs ?? 2 }, uSockOn: { value: pal.sockOn ?? 0 },
    uStripe: { value: new THREE.Color(pal.stripe ?? pal.top) }, uScale: { value: pal.scale ?? 1 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPart; attribute float aT; flat varying float vPart; varying float vT; varying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart; vT = aT; vObj = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      flat varying float vPart; varying float vT; varying vec3 vObj;
      uniform vec3 uSkin, uHair, uTop, uBottom, uShoe, uSole, uSock, uStripe; uniform float uSleeve, uLegs, uSockOn, uScale;
      float hh(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(hh(i), hh(i+vec3(1,0,0)), f.x), mix(hh(i+vec3(0,1,0)), hh(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(hh(i+vec3(0,0,1)), hh(i+vec3(1,0,1)), f.x), mix(hh(i+vec3(0,1,1)), hh(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 o = vObj / uScale;
        int p = int(vPart + 0.5);
        vec3 c = uSkin; float rough = 0.55; float cloth = 0.0;
        float sleeveT = uSleeve < 0.5 ? -1.0 : uSleeve < 1.5 ? 0.36 : 0.975;
        float legT = uLegs < 0.5 ? 0.2 : uLegs < 1.5 ? 0.47 : 2.0;
        if (p == 0) { // tronco: camiseta acima da cintura (gola mais baixa na frente), calça abaixo
          float collar = mix(0.068, 0.088, smoothstep(-0.02, 0.08, o.z)) + (uSleeve < 0.5 ? 0.02 : 0.0);
          bool shirt = o.y < 1.39 - (uSleeve < 0.5 ? 0.04 : 0.0) * smoothstep(0.0, 0.08, o.z) || (o.y < 1.53 && length(o.xz - vec2(0.0, -0.015)) > collar);
          bool armhole = uSleeve < 0.5 && abs(o.x) > 0.13 && o.y > 1.28;
          if (o.y < 0.99) { c = uBottom; cloth = 1.0; }
          else if (shirt && !armhole) { c = uTop; cloth = 1.0; if (o.y < 1.03) c *= 0.88; }
        } else if (p == 1) { // cabeça: cabelo onde a casca do cabelo envolve o crânio
          if (vT > 0.0015) { c = uHair * (0.8 + 0.4 * vn(o * vec3(420.0, 70.0, 420.0))); rough = 0.6; p = 1; }
          else p = 0;
        } else if (p == 2) { if (vT < sleeveT) { c = uTop; cloth = 1.0; } }
        else if (p == 4) {
          if (o.y > 0.99) { c = uTop; cloth = 1.0; if (o.y < 1.03) c *= 0.88; }
          else if (o.y < 0.105) { c = uShoe; rough = 0.45; if (o.y < 0.024) { c = uSole; rough = 0.7; } else if (o.y < 0.04) c = mix(c, uSole, 0.7); }
          else if (vT < legT) { c = uBottom; cloth = 1.0; }
          else if (uSockOn > 0.5 && o.y < 0.2) { c = uSock; cloth = 1.0; }
        } else if (p == 5) { c = vec3(0.04, 0.03, 0.025); rough = 0.15; }
        if (p <= 1 && o.y > 1.5 && cloth < 0.5 && !(vPart > 0.5 && vT > 0.0015)) {
          // sobrancelhas e lábios
          float ax = abs(o.x);
          if (o.z > 0.075 && o.y > 1.686 && o.y < 1.698 && ax > 0.014 && ax < 0.052) c = mix(c, uHair, 0.85);
          if (o.z > 0.085 && o.y > 1.592 && o.y < 1.607 && ax < 0.022) c = mix(c, c * vec3(0.78, 0.5, 0.5), 0.75);
          c *= 0.97 + 0.06 * vn(o * 300.0);
        }
        if (cloth > 0.5) {
          // trama do tecido, dobras suaves e listra lateral (roupa esportiva)
          c *= 0.9 + 0.1 * vn(o * 900.0) ;
          c *= 0.93 + 0.07 * vn(o * vec3(12.0, 30.0, 12.0));
          rough = 0.88;
        }
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;');
  };
  m.customProgramCacheKey = () => 'human-v2';
  return m;
}

// ------------------------------------------------------------------ instância (malha com esqueleto próprio)
export function createHuman(variant, pal) {
  const V = variantData(variant);
  const J = V.joints;
  const bones = {}, list = [];
  for (const [name, parent] of BONES) {
    const b = new THREE.Bone(); b.name = name;
    const p = J[name], q = parent ? J[parent] : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (parent) bones[parent].add(b);
    bones[name] = b; list.push(b);
  }
  const mat = humanMaterial({ ...pal, scale: V.kid ?? 1 });
  const mesh = new THREE.SkinnedMesh(V.geometry, mat);
  mesh.add(bones.hips);
  mesh.bind(new THREE.Skeleton(list));
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5);
  mesh.userData.noCollide = true;
  const rig = {
    mesh, bones, list, J, k: V.kid ?? 1, hipsY: J.hips[1],
    offsets: BONES.map(([n]) => bones[n].position.clone()), parentIdx: BONES.map(([, p]) => (p ? BONES.findIndex((b) => b[0] === p) : -1)),
    mq: BONES.map(() => new THREE.Quaternion()), mp: BONES.map(() => new THREE.Vector3()),
    idx: Object.fromEntries(BONES.map(([n], i) => [n, i])),
    seed: Math.random() * 100,
  };
  return rig;
}

// cinemática direta no espaço do modelo
function fk(rig) {
  for (let i = 0; i < BONES.length; i++) {
    const b = rig.list[i], pi = rig.parentIdx[i];
    if (pi < 0) { rig.mq[i].copy(b.quaternion); rig.mp[i].copy(b.position); }
    else { rig.mq[i].multiplyQuaternions(rig.mq[pi], b.quaternion); rig.mp[i].copy(rig.offsets[i]).applyQuaternion(rig.mq[pi]).add(rig.mp[pi]); }
  }
}
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();
const HEEL = new THREE.Vector3(0, -0.085, -0.045), BALL = new THREE.Vector3(0, -0.085, 0.13);
function footMinY(rig) {
  let m = 1e9;
  for (const s of ['L', 'R']) {
    const i = rig.idx['foot_' + s];
    for (const o of [HEEL, BALL]) { _v.copy(o).multiplyScalar(rig.k).applyQuaternion(rig.mq[i]).add(rig.mp[i]); m = Math.min(m, _v.y); }
  }
  return m;
}
// IK de dois ossos: aponta osso1/osso2 para o alvo (espaço do modelo), com vetor de polo
function ik2(rig, n1, n2, n3, target, pole) {
  fk(rig);
  const i1 = rig.idx[n1], i2 = rig.idx[n2], i3 = rig.idx[n3];
  const R = rig.mp[i1], L1 = rig.offsets[i2].length(), L2 = rig.offsets[i3].length();
  const T = _v.copy(target).sub(R); let d = T.length(); d = Math.min(Math.max(d, Math.abs(L1 - L2) + 1e-3), L1 + L2 - 1e-3);
  const dir = T.normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const pp = _v2.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const E = new THREE.Vector3().copy(R).addScaledVector(dir, a).addScaledVector(pp, h);
  const Tp = new THREE.Vector3().copy(R).addScaledVector(dir, d);
  const setDir = (i, ci, from, to) => {
    const rest = rig.offsets[ci].clone().normalize();
    const want = to.clone().sub(from).normalize();
    const pi = rig.parentIdx[i];
    // direção de repouso no espaço do modelo = orientação do pai aplicada ao offset
    const parentQ = rig.mq[pi];
    const restW = rest.clone().applyQuaternion(parentQ);
    const q = new THREE.Quaternion().setFromUnitVectors(restW, want).multiply(parentQ);
    rig.list[i].quaternion.copy(parentQ.clone().invert().multiply(q));
    fk(rig);
  };
  setDir(i1, i2, R.clone(), E);
  setDir(i2, i3, rig.mp[i2].clone(), Tp);
}

const bump = (p, c, w) => { let d = p - c; d = Math.atan2(Math.sin(d), Math.cos(d)); return Math.exp(-(d * d) / (w * w)); };
const PI = Math.PI;

// st: { mode: 'move'|'idle'|'bike'|'air', phase, speed, t, turn, look, pedal }
export function poseHuman(rig, st) {
  const B = rig.bones;
  for (const b of rig.list) b.quaternion.identity();
  B.hips.position.set(0, rig.hipsY, 0);
  const t = st.t, sd = rig.seed;
  const R = (b, x, y, z) => b.quaternion.setFromEuler(_e.set(x, y, z, 'YXZ'));
  if (st.mode === 'bike') {
    const k = rig.k, ped = st.pedal;
    B.hips.position.set(0, 0.93 * (0.94 + 0.06 * k), -0.17);
    R(B.hips, 0.42, 0, st.turn * 0.1); R(B.spine, 0.18, 0, 0); R(B.chest, 0.12, 0, 0); R(B.neck, -0.55, 0, 0); R(B.head, -0.12, st.look ?? 0, 0);
    for (const [s, k2, o] of [[1, 'L', 0], [-1, 'R', PI]]) {
      const a = ped + o;
      ik2(rig, 'thigh_' + k2, 'shin_' + k2, 'foot_' + k2, new THREE.Vector3(s * 0.11, 0.42 + Math.sin(a) * 0.17 + 0.075, 0.02 + Math.cos(a) * 0.17), new THREE.Vector3(s * 0.15, 0.1, 1));
      R(B['foot_' + k2], 0, 0, 0);
      fk(rig);
      const fi = rig.idx['foot_' + k2]; const want = new THREE.Quaternion().setFromEuler(_e.set(0.15 + Math.sin(a) * 0.2, 0, 0));
      B['foot_' + k2].quaternion.copy(rig.mq[rig.parentIdx[fi]].clone().invert().multiply(want));
      ik2(rig, 'upperArm_' + k2, 'foreArm_' + k2, 'hand_' + k2, new THREE.Vector3(s * 0.25, 1.0, 0.36), new THREE.Vector3(s * 0.6, -0.6, -0.4));
      R(B['hand_' + k2], 0.3, 0, -s * 0.2);
    }
    return;
  }
  if (st.mode === 'move' || st.mode === 'idle') {
    const v = st.mode === 'idle' ? 0 : st.speed;
    const a = Math.min(1, v / 1.3), r = THREE.MathUtils.smoothstep(v, 2.3, 3.8), ph = st.phase;
    const id = 1 - a, tilt = 0.04 * a + 0.12 * r;
    for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
      const p = ph + (s > 0 ? 0 : PI);
      const A = 0.42 + 0.22 * r;
      let hip = (-A * Math.cos(p) - 0.12 * r * (1 + Math.cos(p))) * a;
      let knee = a * ((1 - r) * (0.14 * bump(p, 0.18 * PI, 0.16 * PI) + 1.05 * bump(p, 1.33 * PI, 0.3 * PI)) + r * (0.55 * bump(p, 0.2 * PI, 0.28 * PI) + 1.75 * bump(p, 1.25 * PI, 0.38 * PI))) + 0.04;
      const fw = a * ((1 - r) * (-0.22 * bump(p, 0, 0.13 * PI) + 0.42 * bump(p, 0.85 * PI, 0.14 * PI) - 0.1 * bump(p, 1.45 * PI, 0.3 * PI)) + r * (0.45 * bump(p, 0.8 * PI, 0.2 * PI) - 0.25 * bump(p, 1.5 * PI, 0.3 * PI)));
      // parado: apoio alternado do peso
      const shift = Math.sin(t * 0.37 + sd);
      if (id > 0) { knee += id * (s * shift > 0 ? 0.02 : 0.14); hip += id * (s * shift > 0 ? 0.0 : -0.05); }
      R(B['thigh_' + k], hip, 0, s * 0.025 * id);
      R(B['shin_' + k], knee, 0, 0);
      R(B['foot_' + k], -(hip + knee + tilt) + fw, 0, 0);
      // braços em oposição às pernas
      const sw = (0.3 + 0.28 * r) * a * Math.cos(p);
      const breath = Math.sin(t * 1.7 + sd) * 0.015;
      R(B['upperArm_' + k], sw - 0.12 * r + breath * id, 0, s * (0.07 + 0.08 * r + 0.03 * id));
      R(B['foreArm_' + k], -(0.18 + 0.22 * a + 1.15 * r + 0.25 * a * (1 - r) * Math.max(0, -Math.cos(p))), 0, 0);
      R(B['hand_' + k], -0.12, 0, s * 0.05);
    }
    const yaw = -0.12 * a * Math.cos(ph);
    R(B.hips, tilt, yaw, 0.045 * a * Math.sin(ph) * (1 - r) + (st.turn ?? 0) * 0.12 + id * 0.03 * Math.sin(t * 0.37 + sd));
    B.hips.position.x = 0.018 * a * Math.sin(ph) * (1 - r) + id * 0.022 * Math.sin(t * 0.37 + sd);
    R(B.spine, 0.02 + 0.06 * r + Math.sin(t * 1.7 + sd) * 0.012 * id, -yaw * 0.9, 0);
    R(B.chest, 0.02 * r, -yaw * 1.1, -(st.turn ?? 0) * 0.06);
    const look = (st.look ?? 0) + id * 0.35 * Math.sin(t * 0.21 + sd) * Math.sin(t * 0.13 + sd * 2);
    R(B.neck, -0.05 - 0.14 * r - 0.03 * a, look * 0.5 + yaw * 0.2, 0);
    R(B.head, -0.02, look * 0.5, 0);
    if (st.carry) { R(B.upperArm_R, -0.25, 0, -0.12); R(B.foreArm_R, -1.3, 0, 0); }
  } else if (st.mode === 'air') {
    R(B.thigh_L, -0.75, 0, 0.05); R(B.shin_L, 1.1, 0, 0); R(B.foot_L, -0.2, 0, 0);
    R(B.thigh_R, -0.2, 0, -0.05); R(B.shin_R, 0.7, 0, 0); R(B.foot_R, 0.1, 0, 0);
    R(B.upperArm_L, -0.5, 0, 0.55); R(B.upperArm_R, 0.3, 0, -0.55); R(B.foreArm_L, -0.6, 0, 0); R(B.foreArm_R, -0.5, 0, 0);
    R(B.spine, 0.1, 0, 0); R(B.neck, -0.1, 0, 0);
  }
  // pés no chão: ajusta a altura do quadril pelo pé mais baixo
  fk(rig);
  if (st.mode !== 'air') B.hips.position.y -= footMinY(rig) - 0.004;
  else B.hips.position.y -= footMinY(rig) - 0.25;
}

// ------------------------------------------------------------------ bicicleta (3 malhas: quadro + 2 rodas)
export function makeBikeMesh(color = 0xd9772f) {
  const frameM = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9bdc0, metalness: 0.9, roughness: 0.25 });
  const UP = new THREE.Vector3(0, 1, 0);
  const tube = (a, b, r = 0.022) => {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b);
    const g = new THREE.CylinderGeometry(r, r, A.distanceTo(Bv), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, Bv.clone().sub(A).normalize()));
    g.translate((A.x + Bv.x) / 2, (A.y + Bv.y) / 2, (A.z + Bv.z) / 2); return g;
  };
  const frame = mergeGeometries([
    tube([0, 0.34, -0.52], [0, 0.42, 0]), tube([0, 0.42, 0], [0, 0.86, -0.12]), tube([0, 0.86, -0.12], [0, 0.82, 0.42]),
    tube([0, 0.42, 0], [0, 0.82, 0.42]), tube([0.04, 0.82, 0.42], [0.04, 0.34, 0.52], 0.016), tube([-0.04, 0.82, 0.42], [-0.04, 0.34, 0.52], 0.016),
    tube([0.04, 0.34, -0.52], [0.04, 0.86, -0.12], 0.014), tube([-0.04, 0.34, -0.52], [-0.04, 0.86, -0.12], 0.014),
    tube([0.04, 0.34, -0.52], [0.03, 0.42, 0], 0.014), tube([-0.04, 0.34, -0.52], [-0.03, 0.42, 0], 0.014),
    tube([0, 0.82, 0.42], [0, 1.0, 0.38]),
  ]);
  const darkG = mergeGeometries([
    new THREE.CylinderGeometry(0.02, 0.02, 0.56, 8).rotateZ(PI / 2).translate(0, 1.0, 0.38),
    new RoundedBoxGeometry(0.14, 0.05, 0.26, 2, 0.02).translate(0, 0.9, -0.16),
    new THREE.CylinderGeometry(0.1, 0.1, 0.02, 20).rotateZ(PI / 2).translate(0.05, 0.42, 0),
  ].map((x) => (x.index ? x.toNonIndexed() : x)));
  const g = new THREE.Group();
  const fm = new THREE.Mesh(mergeGeometries([frame]), frameM); const dm = new THREE.Mesh(darkG, dark);
  g.add(fm, dm);
  const wheelG = mergeGeometries([
    new THREE.TorusGeometry(0.32, 0.028, 8, 32).rotateY(PI / 2).deleteAttribute('uv'),
    ...Array.from({ length: 8 }, (_, k) => new THREE.CylinderGeometry(0.004, 0.004, 0.62, 4).rotateX((k / 8) * PI).deleteAttribute('uv')),
    new THREE.CylinderGeometry(0.03, 0.03, 0.1, 10).rotateZ(PI / 2).deleteAttribute('uv'),
  ].map((x) => { x.deleteAttribute('uv'); return x; }));
  const wheels = [];
  for (const z of [-0.52, 0.52]) { const w = new THREE.Mesh(wheelG, steel.clone()); w.material.color.set(0x222222); w.material.metalness = 0.3; w.position.set(0, 0.34, z); g.add(w); wheels.push(w); }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.noCollide = true; } });
  g.userData.wheels = wheels;
  return g;
}

// mochila escolar e capacete de ciclista (presos aos ossos)
export function attachBackpack(rig, color) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.36, 0.14, 3, 0.04), new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
  m.position.set(0, 0.06, -0.16); m.castShadow = true; rig.bones.chest.add(m);
  const strapM = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 });
  for (const s of [1, -1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.3, 0.02), strapM); st.position.set(s * 0.09, 0.1, 0.095); st.rotation.x = 0.15; rig.bones.chest.add(st); }
  return m;
}
export function attachHelmet(rig, color) {
  const g = new THREE.SphereGeometry(0.118, 18, 10, 0, PI * 2, 0, PI * 0.5).scale(0.92, 0.85, 1.08);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.1 }));
  m.position.set(0, 0.105, -0.005); m.rotation.x = -0.12; m.castShadow = true; rig.bones.head.add(m);
  return m;
}

// ------------------------------------------------------------------ ragdoll (Verlet + restrições de distância)
const RP = [
  ['pelvis', 'hips'], ['chest', 'chest'], ['neck', 'neck'], ['head', 'head', 'headTop'],
  ['shL', 'upperArm_L'], ['elL', 'foreArm_L'], ['wrL', 'hand_L'], ['fiL', 'hand_L', 'handEnd_L'],
  ['shR', 'upperArm_R'], ['elR', 'foreArm_R'], ['wrR', 'hand_R'], ['fiR', 'hand_R', 'handEnd_R'],
  ['hpL', 'thigh_L'], ['knL', 'shin_L'], ['anL', 'foot_L'], ['toL', 'foot_L', 'toe_L'],
  ['hpR', 'thigh_R'], ['knR', 'shin_R'], ['anR', 'foot_R'], ['toR', 'foot_R', 'toe_R'],
];
const RC = [
  'pelvis-chest', 'chest-neck', 'neck-head', 'pelvis-hpL', 'pelvis-hpR', 'hpL-hpR', 'chest-shL', 'chest-shR', 'shL-shR', 'neck-shL', 'neck-shR',
  'shL-hpL', 'shR-hpR', 'shL-hpR', 'shR-hpL', 'pelvis-shL', 'pelvis-shR', 'chest-hpL', 'chest-hpR', 'head-chest', 'head-shL', 'head-shR',
  'shL-elL', 'elL-wrL', 'wrL-fiL', 'shR-elR', 'elR-wrR', 'wrR-fiR', 'elL-fiL', 'elR-fiR',
  'hpL-knL', 'knL-anL', 'anL-toL', 'knL-toL', 'hpR-knR', 'knR-anR', 'anR-toR', 'knR-toR',
];
const RADIUS = { head: 0.11, pelvis: 0.12, chest: 0.13, neck: 0.06 };
const DRIVE = [ // osso, partícula início, partícula fim (ou quadro)
  ['hips', 'F:pelvis'], ['spine', 'S'], ['chest', 'F:chest'], ['neck', 'F:head'], ['head', 'F:head'],
  ['upperArm_L', 'shL', 'elL'], ['foreArm_L', 'elL', 'wrL'], ['hand_L', 'wrL', 'fiL'],
  ['upperArm_R', 'shR', 'elR'], ['foreArm_R', 'elR', 'wrR'], ['hand_R', 'wrR', 'fiR'],
  ['thigh_L', 'hpL', 'knL'], ['shin_L', 'knL', 'anL'], ['foot_L', 'anL', 'toL'],
  ['thigh_R', 'hpR', 'knR'], ['shin_R', 'knR', 'anR'], ['foot_R', 'anR', 'toR'],
];

export class Ragdoll {
  constructor(rig, collider, ground) {
    this.rig = rig; this.collider = collider; this.ground = ground;
    this.p = RP.map(() => new THREE.Vector3()); this.o = RP.map(() => new THREE.Vector3());
    this.ix = Object.fromEntries(RP.map((r, i) => [r[0], i]));
    this.c = RC.map((s) => { const [a, b] = s.split('-'); return [this.ix[a], this.ix[b], 0]; });
    this.active = false; this.time = 0; this.still = 0;
    this.cp = { point: new THREE.Vector3() };
    this.ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0)); this.floor = new Float32Array(RP.length);
  }
  framePts(name) {
    const p = this.p, I = this.ix;
    if (name === 'pelvis') return [p[I.pelvis], p[I.chest], p[I.hpL], p[I.hpR]];
    if (name === 'chest') return [p[I.chest], p[I.neck], p[I.shL], p[I.shR]];
    return [p[I.neck], p[I.head], p[I.shL], p[I.shR]];
  }
  basis(name, out) {
    const [a, b, l, r] = this.framePts(name);
    const y = new THREE.Vector3().subVectors(b, a).normalize();
    const x = new THREE.Vector3().subVectors(l, r); x.addScaledVector(y, -x.dot(y)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    return out.makeBasis(x, y, z);
  }
  start(vel) {
    const rig = this.rig; rig.mesh.updateMatrixWorld(true);
    RP.forEach(([n, bone, end], i) => {
      const b = rig.bones[bone];
      if (end) { const off = new THREE.Vector3(...rig.J[end]).sub(new THREE.Vector3(...rig.J[bone])); this.p[i].copy(off).applyMatrix4(b.matrixWorld); }
      else b.getWorldPosition(this.p[i]);
      this.o[i].copy(this.p[i]).addScaledVector(vel, -1 / 60);
    });
    for (const c of this.c) c[2] = this.p[c[0]].distanceTo(this.p[c[1]]);
    // referência inicial de cada osso
    this.ref = DRIVE.map(([bone, a, b]) => {
      const q0 = rig.bones[bone].getWorldQuaternion(new THREE.Quaternion());
      if (a.startsWith('F:')) return { q0, B0: this.basis(a.slice(2), new THREE.Matrix4()) };
      if (a === 'S') return { q0 };
      return { q0, d0: new THREE.Vector3().subVectors(this.p[this.ix[b]], this.p[this.ix[a]]).normalize() };
    });
    this.active = true; this.time = 0; this.still = 0;
  }
  step(dt) {
    const h = Math.min(dt, 0.033) / 2;
    const bvh = this.collider.geometry.boundsTree;
    for (let s = 0; s < 2; s++) {
      // piso sob cada ponto: raio vertical a partir de cima (não atravessa pisos finos)
      for (let i = 0; i < this.p.length; i++) {
        const p = this.p[i], o = this.o[i];
        this.ray.origin.set(p.x, Math.max(p.y, o.y) + 0.6, p.z);
        const hit = bvh.raycastFirst(this.ray, THREE.DoubleSide);
        const t = this.ground(p.x, p.z);
        this.floor[i] = hit && hit.point.y <= Math.max(p.y, o.y) + 0.6 ? Math.max(hit.point.y, t) : t;
      }
      for (let i = 0; i < this.p.length; i++) {
        const p = this.p[i], o = this.o[i];
        const vx = (p.x - o.x) * 0.995, vy = (p.y - o.y) * 0.995, vz = (p.z - o.z) * 0.995;
        o.copy(p); p.x += vx; p.y += vy - 9.81 * h * h; p.z += vz;
      }
      for (let it = 0; it < 10; it++) {
        for (const [a, b, L] of this.c) {
          const A = this.p[a], B = this.p[b];
          _v.subVectors(B, A); const d = _v.length() || 1e-6; const k = ((d - L) / d) * 0.5;
          A.addScaledVector(_v, k); B.addScaledVector(_v, -k);
        }
        this.collide();
      }
    }
    // repouso?
    let mv = 0; for (let i = 0; i < this.p.length; i++) mv = Math.max(mv, this.p[i].distanceTo(this.o[i]) / h);
    this.time += dt; this.still = mv < 0.35 ? this.still + dt : 0;
    this.apply();
    return this.time > 1.2 && (this.still > 0.8 || this.time > 6);
  }
  collide() {
    const bvh = this.collider.geometry.boundsTree;
    for (let i = 0; i < this.p.length; i++) {
      const p = this.p[i], r = RADIUS[RP[i][0]] ?? 0.05;
      let hit = false;
      const g = this.floor[i] + r;
      if (p.y < g) { p.y = g; hit = true; }
      // paredes, muretas e degraus: empurra só na horizontal
      const res = bvh.closestPointToPoint(p, this.cp, 0, r);
      if (res && res.distance < r) {
        _v.subVectors(p, res.point); _v.y = 0; const d = _v.length();
        if (d > 1e-4 && res.point.y > this.floor[i] + 0.04) { p.addScaledVector(_v, (r - res.distance) / d); hit = true; }
      }
      if (hit) { const o = this.o[i]; o.x += (p.x - o.x) * 0.35; o.z += (p.z - o.z) * 0.35; } // atrito
    }
  }
  apply() {
    const rig = this.rig, meshQ = rig.mesh.getWorldQuaternion(new THREE.Quaternion());
    const W = {}; const M = new THREE.Matrix4(), Mq = new THREE.Quaternion();
    DRIVE.forEach(([bone, a, b], k) => {
      const ref = this.ref[k]; let qw;
      if (a.startsWith('F:')) { this.basis(a.slice(2), M); M.multiply(ref.B0.clone().transpose()); Mq.setFromRotationMatrix(M); qw = Mq.clone().multiply(ref.q0); }
      else if (a === 'S') qw = W.hips.clone().slerp(W.chest ?? W.hips, 0.5);
      else { _v.subVectors(this.p[this.ix[b]], this.p[this.ix[a]]).normalize(); qw = new THREE.Quaternion().setFromUnitVectors(ref.d0, _v).multiply(ref.q0); }
      W[bone] = qw;
    });
    // spine depende de chest: recalcula
    W.spine = W.hips.clone().slerp(W.chest, 0.5);
    for (let i = 0; i < BONES.length; i++) {
      const [name, parent] = BONES[i];
      const pw = parent ? W[parent] : meshQ;
      rig.bones[name].quaternion.copy(pw.clone().invert().multiply(W[name]));
    }
    const pel = this.p[this.ix.pelvis].clone();
    rig.mesh.updateMatrixWorld(); rig.mesh.worldToLocal(pel);
    rig.bones.hips.position.copy(pel);
  }
  pelvis() { return this.p[this.ix.pelvis]; }
  facing() { // direção para onde o peito aponta (para levantar virado para lá)
    const [a, b, l, r] = this.framePts('chest'); const x = new THREE.Vector3().subVectors(l, r); const y = new THREE.Vector3().subVectors(b, a);
    const z = new THREE.Vector3().crossVectors(x, y); return z;
  }
  snapshot() { return { q: this.rig.list.map((b) => b.quaternion.clone()), hp: this.rig.bones.hips.position.clone() }; }
}
// mistura a pose do ragdoll com a pose animada (levantar-se)
export function blendFrom(rig, snap, k) {
  rig.list.forEach((b, i) => { b.quaternion.copy(snap.q[i].clone().slerp(b.quaternion, k)); });
  rig.bones.hips.position.lerpVectors(snap.hp, rig.bones.hips.position, k);
}
