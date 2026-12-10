import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './data.js';
import { buildPassarela } from './passarela.js';

// Entorno: Av. Pedro Friggi (com trânsito), casas dos bairros e a passarela de pedestres sobre a avenida.
export const NIGHT = { value: 0 };

export class City {
  constructor(scene, meta, world, hf) {
    this.scene = scene; this.meta = meta; this.hf = hf;
    const R = meta.road;
    this.c = new THREE.Vector2(R.c[0], R.c[1]);
    this.d = new THREE.Vector2(R.d[0], R.d[1]);
    this.n = new THREE.Vector2(R.n[0], R.n[1]);
    this.group = new THREE.Group(); this.group.name = 'cidade';
    scene.add(this.group);
    this.uRange = this.roadRange();
    this.buildRoad();
    this.buildCars();
    this.buildHouses(world.houses);
    this.passarela = buildPassarela(this);
    this.group.add(this.passarela);
  }

  roadPoint(u, v, out = new THREE.Vector3()) {
    const x = this.c.x + this.d.x * u + this.n.x * v, z = this.c.y + this.d.y * u + this.n.y * v;
    return out.set(x, this.hf.sample(x, z), z);
  }
  roadY(u) { return this.hf.sample(this.c.x + this.d.x * u, this.c.y + this.d.y * u) + 0.02; }

  roadRange() {
    const W = this.meta.world; let lo = -1e9, hi = 1e9;
    const clip = (c, d, a, b) => {
      if (Math.abs(d) < 1e-9) return;
      let t0 = (a - c) / d, t1 = (b - c) / d; if (t0 > t1) [t0, t1] = [t1, t0];
      lo = Math.max(lo, t0); hi = Math.min(hi, t1);
    };
    clip(this.c.x, this.d.x, W.x0 + 2, W.x1 - 2); clip(this.c.y, this.d.y, W.z0 + 2, W.z1 - 2);
    return [lo, hi];
  }

  // seção transversal: canteiro central 2,05 m, 3 faixas por sentido (9,375 m), calçadas até 12,4 m
  buildRoad() {
    const [u0, u1] = this.uRange, STEP = 4;
    const strips = [
      // [v0, v1, dy, material]
      [-12.4, -10.4, 0.16, 'calcada'], [-10.4, -10.25, 0.16, 'guia'], [-10.25, -8.175, 0.01, 'ciclovia'], [-8.175, -1.175, 0, 'asfalto'], [-1.175, -1.025, 0.16, 'guia'],
      [-1.025, 1.025, 0.18, 'canteiro'],
      [1.025, 1.175, 0.16, 'guia'], [1.175, 8.175, 0, 'asfalto2'], [8.175, 10.25, 0.01, 'ciclovia'], [10.25, 10.4, 0.16, 'guia'], [10.4, 12.4, 0.16, 'calcada'],
    ];
    const mats = {
      asfalto: new THREE.MeshStandardMaterial({ map: asphaltTex(false), roughness: 0.92 }),
      asfalto2: null,
      calcada: new THREE.MeshStandardMaterial({ map: sidewalkTex(), roughness: 0.95 }),
      guia: new THREE.MeshStandardMaterial({ color: 0xbdb8ac, roughness: 0.9 }),
      canteiro: new THREE.MeshStandardMaterial({ color: 0x55703a, roughness: 1 }),
      ciclovia: new THREE.MeshStandardMaterial({ map: bikeTex(), roughness: 0.9 }),
    };
    mats.asfalto2 = mats.asfalto;
    const geos = { guia: [] };
    const p = new THREE.Vector3();
    for (const [v0, v1, dy, mk] of strips) {
      const pos = [], uv = [], idx = [];
      let k = 0;
      for (let u = u0; u <= u1 + 1e-6; u += STEP) {
        const y = this.roadY(u) + dy + 0.04;
        this.roadPoint(u, v0, p); pos.push(p.x, y, p.z);
        this.roadPoint(u, v1, p); pos.push(p.x, y, p.z);
        const flip = mk === 'asfalto' || (mk === 'ciclovia' && v0 < 0);
        uv.push(u / 12, flip ? 1 : 0, u / 12, flip ? 0 : 1);
        if (k > 0) { const a = (k - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        k++;
      }
      // laterais elevadas (guias / canteiro / calçada)
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      (geos[mk] = geos[mk] || []).push(g);
      if (dy > 0.05) {
        for (const vv of [v0, v1]) {
          const sp = [], si = []; let j = 0;
          for (let u = u0; u <= u1 + 1e-6; u += STEP) {
            const y = this.roadY(u);
            this.roadPoint(u, vv, p); sp.push(p.x, y - 0.3, p.z, p.x, y + dy + 0.04, p.z);
            if (j > 0) { const a = (j - 1) * 2; si.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
            j++;
          }
          const sg = new THREE.BufferGeometry();
          sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
          sg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(sp.length / 3 * 2), 2));
          sg.setIndex(si);
          sg.computeVertexNormals();
          geos.guia.push(sg);
        }
      }
    }
    for (const k of Object.keys(geos)) {
      const mesh = new THREE.Mesh(mergeGeometries(geos[k]), mats[k]);
      mesh.material.side = THREE.DoubleSide;
      mesh.receiveShadow = true; mesh.name = 'av-' + k;
      this.group.add(mesh);
    }
    // postes da avenida (canteiro central), a cada 35 m
    const poleG = new THREE.CylinderGeometry(0.09, 0.13, 9, 8).translate(0, 4.5, 0);
    const armG = new THREE.BoxGeometry(5.2, 0.12, 0.12).translate(0, 8.9, 0);
    const headG = new THREE.BoxGeometry(0.7, 0.14, 0.35);
    const poles = [];
    for (let u = u0 + 10; u < u1 - 10; u += 35) poles.push(u);
    const pm = new THREE.InstancedMesh(mergeGeometries([poleG, armG]), new THREE.MeshStandardMaterial({ color: 0x777b7d, metalness: 0.6, roughness: 0.45 }), poles.length);
    const hm = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 0 }), poles.length * 2);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion();
    const ang = Math.atan2(-this.n.y, this.n.x);
    this.roadLights = [];
    poles.forEach((u, i) => {
      this.roadPoint(u, 0, p); p.y = this.roadY(u) + 0.2;
      Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
      M.compose(p, Q, new THREE.Vector3(1, 1, 1)); pm.setMatrixAt(i, M);
      for (const s of [-1, 1]) {
        const h = this.roadPoint(u, s * 2.5, new THREE.Vector3()); h.y = p.y + 8.82;
        M.compose(h, Q, new THREE.Vector3(1, 1, 1)); hm.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), M);
        this.roadLights.push(h.clone().setY(h.y - 0.2));
      }
    });
    pm.castShadow = true; pm.userData.noCollide = true;
    hm.userData.noCollide = true;
    this.roadHeads = hm;
    this.group.add(pm, hm);
  }

  buildCars() {
    const r = rng(77);
    const body = carBodyGeometry(), dark = carDarkGeometry(), lights = carLightGeometry();
    const N = 64;
    const palette = [0xf2f2f2, 0xd9d9d9, 0x1b1b1b, 0x8a8f94, 0x9b1b1b, 0x1d3f7a, 0xc9c3b1, 0x2f4f3a, 0xe8e2d0, 0x555a60];
    this.carBody = new THREE.InstancedMesh(body, new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.12 }), N);
    this.carDark = new THREE.InstancedMesh(dark, new THREE.MeshStandardMaterial({ color: 0x111417, roughness: 0.25, metalness: 0.3 }), N);
    this.carLights = new THREE.InstancedMesh(lights, new THREE.MeshStandardMaterial({ color: 0x333333, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0 }), N);
    this.cars = [];
    const [u0, u1] = this.uRange;
    for (let i = 0; i < N; i++) {
      const dir = i % 2 ? 1 : -1;
      const lane = Math.floor(r() * 2);
      const v = dir * (1.175 + 1.75 + lane * 3.5);
      const c = new THREE.Color(palette[Math.floor(r() * palette.length)]);
      this.carBody.setColorAt(i, c);
      this.cars.push({ u: u0 + r() * (u1 - u0), v, dir, speed: 11 + r() * 5, base: 11 + r() * 5, lane });
    }
    for (const m of [this.carBody, this.carDark, this.carLights]) {
      m.castShadow = true; m.frustumCulled = false; m.userData.noCollide = true;
      this.group.add(m);
    }
    this.carLights.castShadow = false;
    this._M = new THREE.Matrix4(); this._Q = new THREE.Quaternion(); this._P = new THREE.Vector3(); this._S = new THREE.Vector3(1, 1, 1);
  }

  update(dt, night, player) {
    const [u0, u1] = this.uRange, L = u1 - u0;
    const yAx = new THREE.Vector3(0, 1, 0);
    const heading = Math.atan2(this.d.x, this.d.y);
    // posição do jogador em coordenadas da via (para frear diante de pedestres na pista)
    let pu = 1e9, pv = 1e9;
    if (player) {
      const dx = player.x - this.c.x, dz = player.z - this.c.y;
      pu = dx * this.d.x + dz * this.d.y; pv = dx * this.n.x + dz * this.n.y;
    }
    // ordena por faixa para manter distância do carro da frente
    for (const car of this.cars) {
      let target = car.base;
      for (const o of this.cars) {
        if (o === car || o.dir !== car.dir || Math.abs(o.v - car.v) > 0.5) continue;
        const gap = (o.u - car.u) * car.dir;
        if (gap > 0 && gap < 14) target = Math.min(target, o.speed * (gap / 14) - 1);
      }
      if (Math.abs(pv - car.v) < 2.2) {
        const gap = (pu - car.u) * car.dir;
        if (gap > 0 && gap < 22) target = Math.min(target, (gap - 5) * 0.8);
      }
      car.speed += (Math.max(0, target) - car.speed) * Math.min(1, dt * 2.5);
      car.u += car.speed * car.dir * dt;
      if (car.u > u1) car.u -= L; if (car.u < u0) car.u += L;
    }
    this.cars.forEach((car, i) => {
      this.roadPoint(car.u, car.v, this._P); this._P.y = this.roadY(car.u) + 0.04;
      this._Q.setFromAxisAngle(yAx, heading + (car.dir < 0 ? Math.PI : 0));
      this._M.compose(this._P, this._Q, this._S);
      this.carBody.setMatrixAt(i, this._M); this.carDark.setMatrixAt(i, this._M); this.carLights.setMatrixAt(i, this._M);
    });
    this.carBody.instanceMatrix.needsUpdate = true; this.carDark.instanceMatrix.needsUpdate = true; this.carLights.instanceMatrix.needsUpdate = true;
    this.carLights.material.emissiveIntensity = 0.3 + night * 3;
    this.roadHeads.material.emissiveIntensity = night * 4;
    NIGHT.value = night;
    this.passarela.userData.update?.(night);
  }

  // atropelamento: devolve o impulso se um carro em movimento encostar no jogador
  hitTest(player) {
    if (!player || player.ragdoll?.active) return null;
    const p = player.pos, dx = p.x - this.c.x, dz = p.z - this.c.y;
    const pu = dx * this.d.x + dz * this.d.y, pv = dx * this.n.x + dz * this.n.y;
    for (const car of this.cars) {
      if (car.speed < 1.5) continue;
      const du = (pu - car.u) * car.dir;
      if (du > -2.3 && du < 2.6 && Math.abs(pv - car.v) < 1.25 && Math.abs(p.y - 1.35 - this.roadY(car.u)) < 1.5) {
        const fx = this.d.x * car.dir, fz = this.d.y * car.dir;
        const side = Math.sign(pv - car.v) || 1;
        return new THREE.Vector3(fx * car.speed * 0.9 + this.n.x * side * 1.5, 2.5 + car.speed * 0.25, fz * car.speed * 0.9 + this.n.y * side * 1.5);
      }
    }
    return null;
  }

  // casas térreas e sobrados: paredes com janelas procedurais (acendem à noite) e telhados cerâmicos ou lajes
  buildHouses(houses) {
    const N = houses.length;
    const walls = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const wallMat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
    const aSize = new Float32Array(N * 3);
    const aSeed = new Float32Array(N);
    wallMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = NIGHT;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aSize; attribute float aSeed; varying vec3 vLoc; varying vec3 vSz; varying vec3 vNl; varying float vSeed;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vSz = aSize; vNl = normal; vSeed = aSeed;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uNight; varying vec3 vLoc; varying vec3 vSz; varying vec3 vNl; varying float vSeed;
          float h1(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float winMask = 0.0; float lit = 0.0;
          if (abs(vNl.y) < 0.5) {
            float along = abs(vNl.x) > 0.5 ? (vLoc.z + 0.5) * vSz.z : (vLoc.x + 0.5) * vSz.x;
            float up = vLoc.y * vSz.y;
            float fl = floor(up / 2.9);
            float fy = up - fl * 2.9;
            float cell = floor(along / 2.6); float fx = along - cell * 2.6;
            float wy = step(1.0, fy) * step(fy, 2.2);
            float wx = step(0.7, fx) * step(fx, 1.9);
            float rr = h1(vec2(cell + vSeed * 13.0, fl + vNl.x * 3.0 + vNl.z * 7.0));
            winMask = wy * wx * step(0.25, rr) * step(1.2, along) * step(along, (abs(vNl.x) > 0.5 ? vSz.z : vSz.x) - 1.2);
            lit = winMask * step(0.45, h1(vec2(rr * 91.0, vSeed)));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.1, 0.12), winMask * 0.85);
            diffuseColor.rgb *= 0.92 + 0.08 * step(0.15, up);
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += vec3(1.0, 0.78, 0.45) * lit * uNight * 1.6;`);
    };
    wallMat.customProgramCacheKey = () => 'houses';
    const wallsIM = new THREE.InstancedMesh(walls, wallMat, N);
    // telhado de duas águas (cerâmica) e laje com platibanda
    const gable = new THREE.BufferGeometry();
    {
      const p = [
        -0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5,
        -0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, 0.5,
        -0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, -0.5, 0, 1, 0.5, -0.5, 0, 0.5,
        0.5, 0, -0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
      ];
      gable.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      gable.computeVertexNormals();
    }
    const roofs = [], slabs = [];
    houses.forEach((h, i) => { (h[7] ? roofs : slabs).push(i); });
    const roofIM = new THREE.InstancedMesh(gable, new THREE.MeshStandardMaterial({ color: 0xa4502f, roughness: 0.85, side: THREE.DoubleSide }), roofs.length);
    const slabG = mergeGeometries([
      new THREE.BoxGeometry(1, 0.08, 1).translate(0, 0.04, 0),
      new THREE.BoxGeometry(1, 0.5, 0.04).translate(0, 0.25, 0.48), new THREE.BoxGeometry(1, 0.5, 0.04).translate(0, 0.25, -0.48),
      new THREE.BoxGeometry(0.04, 0.5, 1).translate(0.48, 0.25, 0), new THREE.BoxGeometry(0.04, 0.5, 1).translate(-0.48, 0.25, 0),
    ]);
    const slabIM = new THREE.InstancedMesh(slabG, new THREE.MeshStandardMaterial({ color: 0xc9c5bb, roughness: 0.95 }), slabs.length);
    const wallCols = [0xf1e6cf, 0xe9d7a8, 0xd9e3d1, 0xf3d9c4, 0xc9d8e4, 0xf5f1e6, 0xe7c79a, 0xd6a87f, 0xb9cfa8, 0xe8d5d9, 0xf0ead8, 0xd2c4a9];
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    let ri = 0, si = 0;
    houses.forEach((h, i) => {
      const [x, z, w, dp, ang, fl, ci, roof] = h;
      const ht = fl * 2.9 + 0.3;
      const y = this.hf.sample(x, z) - 0.4;
      Q.setFromAxisAngle(Y, -ang);
      P.set(x, y, z); S.set(w, ht + 0.4, dp);
      M.compose(P, Q, S); wallsIM.setMatrixAt(i, M);
      wallsIM.setColorAt(i, new THREE.Color(wallCols[ci % wallCols.length]));
      aSize[i * 3] = w; aSize[i * 3 + 1] = ht + 0.4; aSize[i * 3 + 2] = dp; aSeed[i] = (i * 0.618) % 1;
      if (roof) {
        P.set(x, y + ht + 0.4, z); S.set(w + 0.8, 1.6 + w * 0.06, dp + 0.8);
        M.compose(P, Q, S); roofIM.setMatrixAt(ri++, M);
      } else {
        P.set(x, y + ht + 0.4, z); S.set(w, 1, dp);
        M.compose(P, Q, S); slabIM.setMatrixAt(si++, M);
      }
    });
    walls.setAttribute('aSize', new THREE.InstancedBufferAttribute(aSize, 3));
    walls.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
    for (const m of [wallsIM, roofIM, slabIM]) {
      m.castShadow = true; m.receiveShadow = true; m.userData.noCollide = true;
      m.computeBoundingSphere();
      this.group.add(m);
    }
    this.houseData = houses;
  }

  // colisão simples com as casas (caixas orientadas)
  pushOutOfHouses(pos, radius) {
    const H = this.houseData; if (!H) return;
    if (!this._grid) {
      this._grid = new Map();
      H.forEach((h, i) => { const k = Math.floor(h[0] / 20) + ',' + Math.floor(h[1] / 20); (this._grid.get(k) || this._grid.set(k, []).get(k)).push(i); });
    }
    const gx = Math.floor(pos.x / 20), gz = Math.floor(pos.z / 20);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = this._grid.get((gx + a) + ',' + (gz + b)); if (!l) continue;
      for (const i of l) {
        const [x, z, w, dp, ang] = H[i];
        const c = Math.cos(ang), s = Math.sin(ang);
        const dx = pos.x - x, dz = pos.z - z;
        const lx = dx * c + dz * s, lz = -dx * s + dz * c;
        const hx = w / 2 + radius, hz = dp / 2 + radius;
        if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
          const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
          let nlx = lx, nlz = lz;
          if (px < pz) nlx = Math.sign(lx) * hx; else nlz = Math.sign(lz) * hz;
          pos.x = x + nlx * c - nlz * s; pos.z = z + nlx * s + nlz * c;
        }
      }
    }
  }
}

// ---------------------------------------------------------------- carros
function carBodyGeometry() {
  const parts = [];
  const lower = new THREE.BoxGeometry(1.78, 0.62, 4.3); lower.translate(0, 0.62, 0);
  const cabin = new THREE.BoxGeometry(1.6, 0.52, 2.2); cabin.translate(0, 1.18, -0.2);
  // inclina para-brisas: desloca vértices superiores
  const p = cabin.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 1.2) { const z = p.getZ(i); p.setZ(i, z * 0.78 - 0.1); p.setX(i, p.getX(i) * 0.95); }
  }
  cabin.computeVertexNormals();
  parts.push(lower, cabin);
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}
function carDarkGeometry() {
  const parts = [];
  const glass = new THREE.BoxGeometry(1.62, 0.44, 2.05); glass.translate(0, 1.17, -0.2);
  const p = glass.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 1.2) { p.setZ(i, p.getZ(i) * 0.8 - 0.1); p.setX(i, p.getX(i) * 0.95); }
  glass.computeVertexNormals();
  parts.push(glass);
  for (const [x, z] of [[-0.8, 1.35], [0.8, 1.35], [-0.8, -1.35], [0.8, -1.35]]) {
    const w = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14).rotateZ(Math.PI / 2); w.translate(x, 0.33, z); parts.push(w);
  }
  const bump = new THREE.BoxGeometry(1.8, 0.2, 0.12); parts.push(bump.clone().translate(0, 0.42, 2.17), bump.translate(0, 0.42, -2.17));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}
function carLightGeometry() {
  const parts = [];
  const col = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  for (const x of [-0.62, 0.62]) {
    parts.push(col(new THREE.BoxGeometry(0.36, 0.14, 0.05).translate(x, 0.78, 2.16), [1, 0.95, 0.8]));
    parts.push(col(new THREE.BoxGeometry(0.36, 0.14, 0.05).translate(x, 0.8, -2.16), [1, 0.08, 0.05]));
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

// ---------------------------------------------------------------- texturas da via
function asphaltTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#3f4144'; g.fillRect(0, 0, 512, 512);
  const r = rng(5);
  for (let i = 0; i < 9000; i++) { const v = 50 + r() * 40; g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(r() * 512, r() * 512, 2, 2); }
  // faixas: bordas brancas contínuas e divisórias tracejadas (3 faixas) — eixo vertical = largura da pista
  g.fillStyle = '#e8e6df';
  g.fillRect(0, 512 * 0.02, 512, 6); g.fillRect(0, 512 * 0.98 - 6, 512, 6);
  for (let x = 0; x < 512; x += 128) g.fillRect(x, 256 - 3, 64, 6);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function bikeTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#9c3b32'; g.fillRect(0, 0, 256, 128);
  const r = rng(9);
  for (let i = 0; i < 2500; i++) { const v = r(); g.fillStyle = `rgba(${120 + v * 60},${40 + v * 30},${35 + v * 25},0.6)`; g.fillRect(r() * 256, r() * 128, 2, 2); }
  g.fillStyle = '#eeeae0'; g.fillRect(0, 2, 256, 5); g.fillRect(0, 121, 256, 5);
  // pictograma de bicicleta a cada repetição
  g.strokeStyle = '#f3efe6'; g.lineWidth = 4;
  g.beginPath(); g.arc(100, 64, 16, 0, 7); g.stroke(); g.beginPath(); g.arc(156, 64, 16, 0, 7); g.stroke();
  g.beginPath(); g.moveTo(100, 64); g.lineTo(120, 42); g.lineTo(150, 42); g.lineTo(156, 64); g.moveTo(120, 42); g.lineTo(128, 64); g.lineTo(100, 64); g.stroke();
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function sidewalkTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b5ada0'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#8d877c'; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(4, 1);
  return t;
}

