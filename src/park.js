import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from 'three-mesh-bvh';
import { url } from './data.js';
import { addDetailNoise } from './terrain.js';

// Modelos SketchUp da autora (convertidos por tools/skp): Detroit ao norte da avenida, Pararangaba ao sul.
export const WIND = { value: 0 };

export async function loadPark(onProgress) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const files = ['models/detroit.glb', 'models/pararangaba.glb'];
  const prog = files.map(() => 0);
  const report = () => onProgress(prog.reduce((a, b) => a + b, 0) / files.length);
  const gltfs = await Promise.all(files.map((f, i) => loader.loadAsync(url(f), (e) => {
    if (e.total) { prog[i] = e.loaded / e.total; report(); }
  })));
  const group = new THREE.Group(); group.name = 'parque';
  for (const g of gltfs) group.add(g.scene);
  group.updateMatrixWorld(true);
  const info = processMaterials(group);
  splitInstances(group);
  return { group, ...info };
}

const matCache = new Map();
function processMaterials(root) {
  const water = [];
  const foliage = [];
  const fieldMeshes = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material;
    const name = (m.name || '').toLowerCase();
    if (matCache.has(m)) { o.material = matCache.get(m); tagMesh(o); return; }
    let nm = m;
    if (name === 'tintabranca') {
      nm = m.clone(); fieldGrass(nm); fieldMeshes.push(o);
    } else if (/water|água|agua/.test(name)) {
      nm = waterMaterial(m);
      water.push(o);
    } else if (m.alphaTest > 0 || (m.userData && m.userData.foliage)) {
      nm = m; nm.alphaTest = 0.5; nm.side = THREE.DoubleSide; nm.transparent = false;
      windSway(nm);
      foliage.push(o);
    } else if (/grass|grama|gramado|vegetation/.test(name) && !m.map) {
      nm = m.clone(); nm.roughness = 1; nm.metalness = 0;
      addDetailNoise(nm, 0.2, 1.0, [0.82, 0.95, 0.62]);
    } else if (!m.map && !m.transparent) {
      // cores sólidas do SketchUp: leve variação para não parecer plástico
      if (m.metalness < 0.3) { m.roughness = Math.max(m.roughness, 0.8); addDetailNoise(m, 0.05, 2.0); }
    }
    if (m.transparent && m.opacity < 0.99) { nm.depthWrite = false; o.castShadow = false; }
    matCache.set(m, nm);
    o.material = nm;
    tagMesh(o);
  });
  for (const w of water) { w.castShadow = false; w.receiveShadow = true; }
  fitField(fieldMeshes);
  return { water, foliage };
}
function tagMesh(o) {
  const m = o.material;
  o.userData.foliage = m.alphaTest > 0 && m.side === THREE.DoubleSide && m.map;
  o.userData.water = !!m.userData.isWater;
}

// campo de futebol existente: o modelo usa 'TINTABRANCA' na superfície; as pranchas mostram gramado natural.
// O retângulo do campo é ajustado (PCA) sobre a própria geometria e recebe grama com faixas de corte.
const FIELD = { c: new THREE.Vector2(-44.26, -461.54), ax: new THREE.Vector2(1, 0), half: new THREE.Vector2(53.1, 35.05) };
const FIELD_U = { uFc: { value: FIELD.c }, uFa: { value: FIELD.ax }, uFh: { value: FIELD.half } };
function fitField(meshes) {
  const pts = []; const v = new THREE.Vector3();
  for (const o of meshes) {
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      if (Math.abs(v.y - 0.1) < 0.12 && Math.hypot(v.x - FIELD.c.x, v.z - FIELD.c.y) < 70) pts.push(v.x, v.z);
    }
  }
  const n = pts.length / 2; if (n < 10) return;
  let mx = 0, mz = 0; for (let i = 0; i < n; i++) { mx += pts[i * 2]; mz += pts[i * 2 + 1]; } mx /= n; mz /= n;
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) { const dx = pts[i * 2] - mx, dz = pts[i * 2 + 1] - mz; a += dx * dx; b += dx * dz; c += dz * dz; }
  const ang = 0.5 * Math.atan2(2 * b, a - c);
  const ax = new THREE.Vector2(Math.cos(ang), Math.sin(ang));
  let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9;
  for (let i = 0; i < n; i++) {
    const dx = pts[i * 2] - mx, dz = pts[i * 2 + 1] - mz; const u = dx * ax.x + dz * ax.y, w = -dx * ax.y + dz * ax.x;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
  }
  FIELD.c.set(mx + ax.x * (u0 + u1) / 2 - ax.y * (w0 + w1) / 2, mz + ax.y * (u0 + u1) / 2 + ax.x * (w0 + w1) / 2);
  FIELD.ax.copy(ax); FIELD.half.set((u1 - u0) / 2, (w1 - w0) / 2);
  console.info('campo', FIELD.c.toArray(), FIELD.half.toArray(), ang);
}
function fieldGrass(m) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FIELD_U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFW;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 fw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fw = instanceMatrix * fw;
        #endif
        vFW = (modelMatrix * fw).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vFW; uniform vec2 uFc; uniform vec2 uFa; uniform vec2 uFh;
        float fh(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1))) * 15731.743); }
        float fn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(fh(i),fh(i+vec2(1,0)),f.x), mix(fh(i+vec2(0,1)),fh(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 vFN = normalize(cross(dFdx(vFW), dFdy(vFW)));
          vec2 d = vFW.xz - uFc;
          vec2 l = vec2(dot(d, uFa), dot(d, vec2(-uFa.y, uFa.x)));
          if (abs(vFN.y) > 0.7 && vFW.y < 0.4 && abs(l.x) < uFh.x + 1.0 && abs(l.y) < uFh.y + 1.0) {
            float stripe = step(0.5, fract(l.x / 10.0));
            float n = fn(vFW.xz * 0.6) * 0.5 + fn(vFW.xz * 4.0) * 0.3 + fn(vFW.xz * 0.08) * 0.4;
            vec3 g = mix(vec3(0.16, 0.36, 0.09), vec3(0.22, 0.45, 0.12), stripe);
            g *= 0.85 + n * 0.3;
            // desgaste nas áreas do gol e do círculo central
            float wear = smoothstep(9.0, 2.0, length(vec2(abs(l.x) - uFh.x + 5.5, l.y))) + smoothstep(6.0, 1.0, length(l)) * 0.5;
            g = mix(g, vec3(0.36, 0.33, 0.2), clamp(wear * (0.25 + n * 0.3), 0.0, 0.45));
            diffuseColor.rgb = g;
          }
        }`);
  };
  m.customProgramCacheKey = () => 'fieldgrass';
}

function waterMaterial(src) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x2f4a3f, roughness: 0.03, metalness: 0.0, transparent: true, opacity: 0.9,
    clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4,
  });
  m.userData.isWater = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = WIND;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPw;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPw = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWPw; uniform float uTime;
      vec2 wv(vec2 p, float t){
        vec2 g = vec2(0.0);
        for (int i = 0; i < 7; i++) {
          float fi = float(i);
          float a = fi * 2.399 + 0.6;
          vec2 d = vec2(cos(a), sin(a));
          float w = 0.9 * pow(1.55, fi);
          float A = 0.09 * pow(0.78, fi);
          float s = sqrt(9.8 * w) * 0.5;
          g += d * cos(dot(d, p) * w + t * s) * A * w * 0.32;
        }
        return g;
      }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 g = wv(vWPw.xz, uTime);
          vec3 nW = normalize(vec3(-g.x, 1.0, -g.y));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz); }`);
  };
  m.customProgramCacheKey = () => 'water';
  return m;
}

function windSway(m) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uWind = WIND;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec4 wp0 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp0 = instanceMatrix * wp0;
          #endif
          wp0 = modelMatrix * wp0;
          float h = max(wp0.y - 1.0, 0.0);
          float s = sin(uWind * 1.6 + wp0.x * 0.35 + wp0.z * 0.27) * 0.6 + sin(uWind * 3.7 + wp0.x * 1.3) * 0.25;
          transformed.x += s * 0.012 * h;
          transformed.z += s * 0.008 * h;
        }`);
  };
  m.customProgramCacheKey = () => 'wind';
}

// divide malhas instanciadas por blocos de 64 m (permite descarte por frustum e por sombra)
function splitInstances(root) {
  const list = [];
  root.traverse((o) => { if (o.isInstancedMesh && o.count > 24) list.push(o); });
  const T = 64, M = new THREE.Matrix4(), P = new THREE.Vector3();
  for (const im of list) {
    const buckets = new Map();
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, M); P.setFromMatrixPosition(M).applyMatrix4(im.matrixWorld);
      const k = Math.floor(P.x / T) + ',' + Math.floor(P.z / T);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(i);
    }
    if (buckets.size < 2) { im.computeBoundingSphere(); continue; }
    const parent = im.parent;
    for (const idxs of buckets.values()) {
      const n = new THREE.InstancedMesh(im.geometry, im.material, idxs.length);
      idxs.forEach((src, j) => { im.getMatrixAt(src, M); n.setMatrixAt(j, M); });
      n.position.copy(im.position); n.quaternion.copy(im.quaternion); n.scale.copy(im.scale);
      n.castShadow = im.castShadow; n.receiveShadow = im.receiveShadow;
      n.userData = { ...im.userData };
      n.computeBoundingSphere();
      parent.add(n);
    }
    parent.remove(im);
  }
  root.updateMatrixWorld(true);
}

// geometria de colisão: tudo que não é folhagem/água; objetos minúsculos repetidos ficam de fora
export function buildCollider(roots) {
  const P = [], I = []; let nv = 0, ni = 0;
  const M = new THREE.Matrix4(), W = new THREE.Matrix4(), v = new THREE.Vector3();
  const push = (geo, mat) => {
    const pos = geo.attributes.position; const idx = geo.index;
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mat);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    let ix;
    if (idx) { ix = new Uint32Array(idx.count); for (let i = 0; i < idx.count; i++) ix[i] = idx.getX(i) + nv; }
    else { ix = new Uint32Array(pos.count); for (let i = 0; i < pos.count; i++) ix[i] = i + nv; }
    P.push(out); I.push(ix); nv += pos.count; ni += ix.length;
  };
  for (const root of roots) root.traverse((o) => {
    if (!o.isMesh || o.userData.noCollide) return;
    if (o.userData.foliage || o.userData.water) return;
    if (o.material && o.material.transparent && o.material.opacity < 0.6) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (o.isInstancedMesh) {
      const r = g.boundingSphere.radius;
      const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
      if (r < 0.45 || tris * o.count > 250000) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, M); W.multiplyMatrices(o.matrixWorld, M);
        push(g, W);
      }
    } else push(g, o.matrixWorld);
  });
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let a = 0, b = 0;
  for (let k = 0; k < P.length; k++) { pos.set(P[k], a); a += P[k].length; idx.set(I[k], b); b += I[k].length; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundsTree = new MeshBVH(geo, { maxLeafTris: 10, maxDepth: 64 });
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ wireframe: true }));
  mesh.visible = false; mesh.name = 'colisor';
  mesh.userData.tris = ni / 3;
  return mesh;
}
