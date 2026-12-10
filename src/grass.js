import * as THREE from 'three';
import { WIND } from './park.js';

// Grama 3D: tufos de lâminas instanciados ao redor da câmera, apenas sobre os pisos de grama dos modelos SketchUp.
// O mapa de grama/altura vem de uma renderização ortográfica de cima dos próprios modelos (0,5 m/px).

export function bakeTopMap(renderer, root, bounds, res = 0.5) {
  const W = Math.ceil((bounds.x1 - bounds.x0) / res), H = Math.ceil((bounds.z1 - bounds.z0) / res);
  const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true });
  const cam = new THREE.OrthographicCamera(bounds.x0, bounds.x1, -bounds.z0, -bounds.z1, 0.1, 200);
  cam.position.set(0, 100, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
  // com up = -z, o eixo "cima" da imagem é -z: topo = z0
  cam.left = bounds.x0; cam.right = bounds.x1; cam.top = -bounds.z0; cam.bottom = -bounds.z1;
  cam.updateProjectionMatrix();
  const mk = (flag) => new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: `varying float vY; void main(){ vec4 p = vec4(position,1.0);
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      vec4 w = modelMatrix * p; vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying float vY; void main(){ float h = clamp((vY + 4.0) / 16.0, 0.0, 1.0) * 65535.0;
      gl_FragColor = vec4(${flag.toFixed(1)}, floor(h / 256.0) / 255.0, mod(h, 256.0) / 255.0, 1.0); }`,
  });
  const grassM = mk(1), otherM = mk(0);
  const saved = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    saved.push([o, o.material, o.visible]);
    if (o.userData.foliage || o.userData.tree) { o.visible = false; return; }
    const n = (o.material.name || '').toLowerCase();
    o.material = /grass|grama|gramado|vegetation|tintabranca/.test(n) && !o.userData.water ? grassM : otherM;
  });
  const parent = root.parent;
  const scene = new THREE.Scene(); scene.add(root);
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
  renderer.render(scene, cam);
  const px = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
  renderer.setRenderTarget(null);
  for (const [o, m, v] of saved) { o.material = m; o.visible = v; }
  if (parent) parent.add(root);
  rt.dispose(); grassM.dispose(); otherM.dispose();
  // leitura: linha 0 do buffer = base da imagem (z1)
  return {
    W, H, res, bounds, px,
    at(x, z) {
      const u = Math.floor((x - bounds.x0) / res), v = Math.floor((bounds.z1 - z) / res);
      if (u < 0 || v < 0 || u >= W || v >= H) return null;
      const i = (v * W + u) * 4;
      if (px[i + 3] === 0) return null;
      return { grass: px[i] > 127, y: ((px[i + 1] * 256 + px[i + 2]) / 65535) * 16 - 4 };
    },
  };
}

function bladeClump() {
  // 7 lâminas curvas, cada uma com 3 segmentos (base estreita → ponta)
  const pos = [], col = [], idx = [];
  let v = 0;
  for (let b = 0; b < 12; b++) {
    const a = (b / 12) * Math.PI * 2 + Math.random();
    const ox = Math.cos(a) * 0.12 * Math.random(), oz = Math.sin(a) * 0.12 * Math.random();
    const h = 0.09 + Math.random() * 0.11, w = 0.009 + Math.random() * 0.006;
    const lean = 0.03 + Math.random() * 0.06, dir = Math.random() * Math.PI * 2;
    const dx = Math.cos(dir), dz = Math.sin(dir);
    const px = -dz, pz = dx;
    for (let s = 0; s <= 3; s++) {
      const t = s / 3; const ww = w * (1 - t * 0.85);
      const y = h * t, off = lean * t * t;
      pos.push(ox + dx * off - px * ww, y, oz + dz * off - pz * ww, ox + dx * off + px * ww, y, oz + dz * off + pz * ww);
      col.push(t, t);
      if (s < 3) { idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
      v += 2;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(col, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // normais para cima: grama iluminada como superfície (evita lâminas pretas contra o sol)
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

export class Grass {
  constructor(scene, topMap, count = 16000, radius = 30) {
    this.map = topMap; this.R = radius; this.N = count;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
    this.uniforms = { uWind: WIND, uCenter: { value: new THREE.Vector3() }, uR: { value: radius }, uPlayer: { value: new THREE.Vector3(0, -99, 0) } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
          attribute float aT; varying float vT; varying float vVar;
          uniform float uWind; uniform vec3 uCenter; uniform float uR; uniform vec3 uPlayer;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vT = aT;
          vec4 base = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vVar = fract(sin(dot(base.xz, vec2(12.9898, 78.233))) * 43758.5453);
          float d = distance(base.xz, uCenter.xz);
          float fade = 1.0 - smoothstep(uR * 0.6, uR, d);
          transformed.y *= fade * (0.7 + vVar * 0.6);
          float ph = uWind * 1.8 + base.x * 0.35 + base.z * 0.25;
          float sway = (sin(ph) * 0.6 + sin(ph * 2.3 + base.x) * 0.3) * 0.025 * aT * aT;
          transformed.x += sway; transformed.z += sway * 0.6;
          // o jogador amassa a grama
          vec2 away = base.xz - uPlayer.xz; float pd = length(away);
          if (pd < 0.9 && abs(base.y - uPlayer.y) < 1.5) { vec2 dirA = away / max(pd, 0.01); float k = (0.9 - pd) / 0.9 * aT; transformed.xz += dirA * k * 0.25; transformed.y *= 1.0 - k * 0.6; }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vT; varying float vVar;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 root = vec3(0.05, 0.10, 0.02);
          vec3 tip = mix(vec3(0.20, 0.33, 0.07), vec3(0.30, 0.38, 0.10), vVar);
          diffuseColor.rgb = mix(root, tip, smoothstep(0.0, 1.0, vT));`);
    };
    mat.customProgramCacheKey = () => 'grass3d';
    this.mesh = new THREE.InstancedMesh(bladeClump(), mat, count);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.castShadow = false;
    this.mesh.userData.noCollide = true;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.last = new THREE.Vector3(1e9, 0, 1e9);
    // amostras fixas em coordenadas do mundo (grade com jitter determinístico) para não "nadar" ao mover
    this.cell = Math.sqrt((Math.PI * radius * radius) / count);
  }
  update(camPos, playerPos) {
    this.uniforms.uCenter.value.copy(camPos);
    if (playerPos) this.uniforms.uPlayer.value.copy(playerPos);
    if (camPos.distanceTo(this.last) < 4) return;
    this.last.copy(camPos);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    const c = this.cell, R = this.R;
    let n = 0;
    const i0 = Math.floor((camPos.x - R) / c), i1 = Math.ceil((camPos.x + R) / c);
    const j0 = Math.floor((camPos.z - R) / c), j1 = Math.ceil((camPos.z + R) / c);
    for (let i = i0; i <= i1 && n < this.N; i++) for (let j = j0; j <= j1 && n < this.N; j++) {
      const h1 = Math.sin(i * 127.1 + j * 311.7) * 43758.5453, h2 = Math.sin(i * 269.5 + j * 183.3) * 43758.5453;
      const fx = h1 - Math.floor(h1), fz = h2 - Math.floor(h2);
      const x = (i + fx) * c, z = (j + fz) * c;
      if ((x - camPos.x) ** 2 + (z - camPos.z) ** 2 > R * R) continue;
      const s = this.map.at(x, z);
      if (!s || !s.grass) continue;
      Q.setFromAxisAngle(Y, fx * 6.283);
      P.set(x, s.y, z); S.set(0.9 + fz * 0.5, 0.8 + fx * 0.6, 0.9 + fz * 0.5);
      M.compose(P, Q, S); this.mesh.setMatrixAt(n++, M);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
