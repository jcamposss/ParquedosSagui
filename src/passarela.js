import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Passarela de pedestres sobre a Av. Pedro Friggi (prancha 5 – planta baixa, corte e perspectivas; memorial do TCC):
//  - vão de ~38 m em treliça metálica tipo Warren, seção fechada ~3,6 x 3,2 m, piso a +6,75 m
//  - cobertura metálica com telha sanduíche, contraventamento em X, luminárias lineares
//  - fechamento externo em policarbonato colorido translúcido (faixas orgânicas laranja/pêssego/amarelo/creme)
//  - guarda-corpo metálico com tela, piso em chapa metálica antiderrapante, apoio lateral em concreto armado
//  - torres de rampa em concreto (7,20 x 31 m): 2 lances ("SOBE") com patamar intermediário e patamar superior
//  - pilares em V (tubos inclinados) sobre base de concreto nas cabeceiras do vão

const A = new THREE.Vector2(-94.73, -139.0), B = new THREE.Vector2(-85.57, -102.34); // extremos do vão (prancha 3)
const H = 6.75;            // piso superior
const W = 3.6;             // largura interna do vão
const HT = 3.2;            // altura da treliça
const TW = 7.2, TL = 31;   // torre de rampas
const LAND = 4.7;          // patamar superior (comprimento ao longo da torre)
const MID = 2.6;           // patamar intermediário

function canvasTex(w, h, draw, repeat = true, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const concreteTex = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#b9b5ac'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 6000; i++) { const v = 150 + Math.random() * 60; g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.35)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.strokeStyle = 'rgba(90,88,80,0.35)'; g.lineWidth = 1.5; g.strokeRect(0, 0, w, h);
  for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(120,115,105,0.12)'; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 40, 18, Math.random() * 3, 0, 7); g.fill(); }
});
const plateTex = () => canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#8d9193'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#a6aaac';
  for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
    g.save(); g.translate(x + 8 + ((y / 16) % 2) * 0, y + 8); g.rotate(((x + y) / 16) % 2 ? 0.8 : -0.8); g.fillRect(-5, -1.5, 10, 3); g.restore();
  }
});
const meshTex = () => canvasTex(64, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(70,74,78,1)'; g.lineWidth = 2;
  for (let i = 0; i <= w; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
});
// faixas orgânicas onduladas (como na perspectiva da prancha 3)
const polyTex = () => canvasTex(1024, 256, (g, w, h) => {
  const cols = ['#f3c98d', '#f0a36b', '#e9824f', '#f6d37a', '#f8e7bf', '#f1b27a'];
  g.fillStyle = '#f7ead0'; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 6; k++) {
    g.fillStyle = cols[k % cols.length];
    g.globalAlpha = 0.85;
    g.beginPath();
    const y0 = (k / 6) * h, amp = 30 + k * 6, f = 2 + (k % 3);
    g.moveTo(0, y0);
    for (let x = 0; x <= w; x += 8) g.lineTo(x, y0 + Math.sin((x / w) * Math.PI * f + k) * amp);
    for (let x = w; x >= 0; x -= 8) g.lineTo(x, y0 + 46 + Math.sin((x / w) * Math.PI * f + k * 1.7) * amp * 0.8);
    g.closePath(); g.fill();
  }
  g.globalAlpha = 1;
  // textura alveolar do policarbonato
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
  for (let x = 0; x < w; x += 6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
});

export function buildPassarela(city) {
  const root = new THREE.Group(); root.name = 'passarela';
  const span = B.clone().sub(A); const L = span.length(); const s = span.clone().normalize();
  const O = A.clone().add(B).multiplyScalar(0.5);
  const y0 = Math.max(0, city.hf.sample(O.x, O.y));
  // referencial local: z ao longo do vão (A→B), x ao longo da avenida
  const g = new THREE.Group();
  g.position.set(O.x, y0, O.y);
  g.rotation.y = Math.atan2(s.x, s.y);
  root.add(g);
  // sentido das torres: do patamar para o oeste (oposto ao córrego), i.e. -x local se o eixo x aponta para leste
  const xAxisWorld = new THREE.Vector2(Math.cos(g.rotation.y), -Math.sin(g.rotation.y));
  const towerDir = xAxisWorld.x > 0 ? -1 : 1;

  const cT = concreteTex(); cT.repeat.set(0.25, 0.25);
  const concrete = new THREE.MeshStandardMaterial({ map: cT, roughness: 0.92, color: 0xffffff });
  const concreteWorld = (m) => { // mapeamento triplanar simples em coordenadas do mundo
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPc; varying vec3 vWNc;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPc = (modelMatrix * vec4(transformed,1.0)).xyz; vWNc = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPc; varying vec3 vWNc;')
        .replace('#include <map_fragment>', `
          vec3 bw = abs(vWNc); bw /= (bw.x + bw.y + bw.z);
          vec4 tx = texture2D(map, vWPc.zy * 0.25), ty = texture2D(map, vWPc.xz * 0.25), tz = texture2D(map, vWPc.xy * 0.25);
          diffuseColor *= tx * bw.x + ty * bw.y + tz * bw.z;`);
    };
    m.customProgramCacheKey = () => 'concreteW';
    return m;
  };
  concreteWorld(concrete);
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a5257, roughness: 0.38, metalness: 0.85 });
  const rail = new THREE.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.3, metalness: 0.9 });
  const pT = plateTex(); pT.repeat.set(W / 0.6, L / 0.6);
  const plate = new THREE.MeshStandardMaterial({ map: pT, roughness: 0.55, metalness: 0.6 });
  const mT = meshTex();
  const wire = new THREE.MeshStandardMaterial({ map: mT, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.4, color: 0x9aa0a4 });
  const poly = new THREE.MeshPhysicalMaterial({ map: polyTex(), transparent: true, opacity: 0.72, roughness: 0.35, side: THREE.DoubleSide, depthWrite: false, transmission: 0, emissive: 0xf0a060, emissiveIntensity: 0.05 });
  const roofM = new THREE.MeshStandardMaterial({ color: 0xc9cdd0, roughness: 0.5, metalness: 0.5 });
  const ledM = new THREE.MeshStandardMaterial({ color: 0xfff4dc, emissive: 0xffd9a0, emissiveIntensity: 0.4 });
  const invisible = new THREE.MeshBasicMaterial({ visible: false });

  const geos = new Map(); // material -> lista de geometrias (mesclagem por material)
  const put = (mat, geo) => { if (!geos.has(mat)) geos.set(mat, []); geos.get(mat).push(geo.index ? geo.toNonIndexed() : geo); };
  const box = (mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const b = new THREE.BoxGeometry(w, h, d);
    if (rx || ry || rz) b.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
    b.translate(x, y, z); put(mat, b); return b;
  };
  const tubeBetween = (mat, a, b, r, seg = 8) => {
    const len = a.distanceTo(b);
    const c = new THREE.CylinderGeometry(r, r, len, seg);
    c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); put(mat, c);
  };
  const sqBetween = (mat, a, b, sz) => {
    const len = a.distanceTo(b);
    const c = new THREE.BoxGeometry(sz, len, sz);
    c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); put(mat, c);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ------------------------------------------------ vão em treliça
  const z0 = -L / 2, z1 = L / 2;
  const nP = 12, pw = L / nP;
  const xs = W / 2 + 0.15;
  // piso (chapa) + vigas transversais
  const floor = new THREE.BoxGeometry(W + 0.3, 0.12, L); floor.translate(0, H - 0.06, 0);
  const fu = floor.attributes.uv; // UVs repetidas
  put(plate, floor);
  for (let i = 0; i <= nP; i++) box(steel, W + 0.6, 0.3, 0.2, 0, H - 0.27, z0 + i * pw);
  for (const sx of [-1, 1]) {
    const x = sx * xs;
    // banzos inferior e superior
    box(steel, 0.26, 0.34, L + 0.3, x, H - 0.17, 0);
    box(steel, 0.24, 0.3, L + 0.3, x, H + HT, 0);
    // diagonais Warren + montantes nas extremidades
    for (let i = 0; i < nP; i++) {
      const za = z0 + i * pw, zb = za + pw;
      const up = i % 2 === 0;
      sqBetween(steel, V(x, up ? H : H + HT, za), V(x, up ? H + HT : H, zb), 0.2);
    }
    box(steel, 0.24, HT, 0.24, x, H + HT / 2, z0); box(steel, 0.24, HT, 0.24, x, H + HT / 2, z1);
    // fechamento: policarbonato colorido (externo) — faixa contínua, com textura de ondas
    const pg = new THREE.PlaneGeometry(L, HT - 0.15);
    const uv = pg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (L / 12));
    pg.rotateY(sx > 0 ? Math.PI / 2 : -Math.PI / 2); pg.translate(x + sx * 0.16, H + HT / 2, 0);
    put(poly, pg);
    // guarda-corpo interno: montantes, corrimãos tubulares e tela
    for (let i = 0; i <= nP * 2; i++) box(rail, 0.05, 1.1, 0.05, sx * (W / 2 - 0.05), H + 0.55, z0 + (i * pw) / 2);
    for (const hh of [0.45, 0.9, 1.1]) tubeBetween(rail, V(sx * (W / 2 - 0.05), H + hh, z0), V(sx * (W / 2 - 0.05), H + hh, z1), hh === 1.1 ? 0.03 : 0.02);
    const tg = new THREE.PlaneGeometry(L, 1.0);
    const tuv = tg.attributes.uv; for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * L * 4, tuv.getY(i) * 4);
    tg.rotateY(Math.PI / 2); tg.translate(sx * (W / 2 - 0.05), H + 0.55, 0); put(wire, tg);
    // parede de colisão (impede quedas) — invisível
    box(invisible, 0.1, HT, L, sx * (W / 2 + 0.05), H + HT / 2, 0);
  }
  // vigas superiores e contraventamento em X da cobertura
  for (let i = 0; i <= nP; i++) box(steel, W + 0.5, 0.22, 0.18, 0, H + HT, z0 + i * pw);
  for (let i = 0; i < nP; i++) {
    const za = z0 + i * pw, zb = za + pw;
    tubeBetween(steel, V(-xs, H + HT - 0.05, za), V(xs, H + HT - 0.05, zb), 0.03, 6);
    tubeBetween(steel, V(xs, H + HT - 0.05, za), V(-xs, H + HT - 0.05, zb), 0.03, 6);
    // luminária linear
    box(ledM, 1.4, 0.05, 0.12, 0, H + HT - 0.14, za + pw / 2);
  }
  // telha sanduíche com beiral
  box(roofM, W + 1.0, 0.1, L + 0.8, 0, H + HT + 0.22, 0);
  box(roofM, 0.06, 0.25, L + 0.8, (W + 1.0) / 2, H + HT + 0.12, 0); box(roofM, 0.06, 0.25, L + 0.8, -(W + 1.0) / 2, H + HT + 0.12, 0);

  // pilares em V nas cabeceiras (sobre base de concreto)
  for (const zc of [z0 + 1.2, z1 - 1.2]) {
    box(concrete, 1.6, 0.8, 1.6, 0, 0.4, zc);
    for (const sx of [-1, 1]) tubeBetween(steel, V(0, 0.8, zc), V(sx * xs, H - 0.3, zc), 0.16, 12);
  }

  // ------------------------------------------------ torres de rampa (2 lances) e patamares
  const entries = [];
  for (const side of [-1, 1]) {
    // patamar superior: lado interno coincide com a cabeceira do vão
    const zIn = side < 0 ? z0 : z1;              // borda interna (encontro com o vão)
    const zOut = zIn + side * -1 * -TW;          // borda externa
    const zc = (zIn + zOut) / 2;
    const zInner = (zIn + zc) / 2, zOuter = (zc + zOut) / 2;   // centros das faixas (interna = lance 1, externa = lance 2)
    const td = towerDir;
    const xLand0 = -LAND / 2, xLand1 = LAND / 2;               // patamar superior centrado no eixo do vão
    const xEdge = td < 0 ? xLand0 : xLand1;                    // início das rampas (lado da torre)
    const xFar = xEdge + td * (TL - LAND);                     // extremo oposto da torre
    const xMidEdge = xFar - td * MID;                          // início do patamar intermediário
    const laneW = TW / 2 - 0.2;
    // apoio lateral em concreto armado (sob a cabeceira) e laje do patamar superior
    box(concrete, LAND, 0.35, TW, 0, H - 0.175, zc);
    box(concrete, LAND, H - 0.35, 0.5, 0, (H - 0.35) / 2, zIn + side * 0.25);
    // guarda-corpo do patamar superior (lado externo e lado oposto à torre)
    box(concrete, LAND, 1.1, 0.15, 0, H + 0.55, zOut);
    box(concrete, 0.15, 1.1, TW, -xEdge, H + 0.55, zc);
    // patamar intermediário (extremo da torre)
    const hm = H / 2;
    box(concrete, MID, 0.3, TW, (xFar + xMidEdge) / 2, hm - 0.15, zc);
    box(concrete, 0.15, 1.1, TW, xFar, hm + 0.55, zc);
    for (const ez of [zIn, zOut]) box(concrete, MID, 1.1, 0.14, (xFar + xMidEdge) / 2, hm + 0.55, ez);
    // patamar superior: guarda-corpo sobre a faixa do lance 1 e pequenos trechos ao lado do vão
    box(concrete, 0.15, 1.1, TW / 2, xEdge, H + 0.55, zInner);
    for (const sx of [-1, 1]) box(concrete, LAND / 2 - (W / 2 + 0.3), 1.1, 0.14, sx * (LAND / 2 + W / 2 + 0.3) / 2, H + 0.55, zIn + side * 0.08);
    // lances: 1 (faixa interna, sobe de xEdge→xMidEdge, 0→H/2); 2 (faixa externa, xMidEdge→xEdge, H/2→H)
    const flights = [[zInner, 0, hm, xEdge, xMidEdge], [zOuter, hm, H, xMidEdge, xEdge]];
    for (const [zl, ya, yb, xa, xb] of flights) {
      const len = Math.abs(xb - xa), rise = yb - ya;
      const slope = Math.atan2(rise, len);
      const dirX = Math.sign(xb - xa);
      const cx = (xa + xb) / 2, cy = (ya + yb) / 2;
      const rampLen = Math.hypot(len, rise);
      // laje inclinada
      box(concrete, rampLen, 0.28, laneW + 0.1, cx, cy - 0.14, zl, 0, 0, dirX * slope);
      // paredes-guarda em concreto (1,10 m) dos dois lados da faixa + corrimão
      for (const sz of [-1, 1]) {
        const zw = zl + sz * (laneW / 2 + 0.05);
        box(concrete, rampLen, 1.1, 0.14, cx, cy + 0.55, zw, 0, 0, dirX * slope);
        tubeBetween(rail, V(xa, ya + 0.92, zw - sz * 0.12), V(xb, yb + 0.92, zw - sz * 0.12), 0.025);
      }
      // pilares sob o lance
      for (let k = 1; k <= 4; k++) {
        const t = k / 5; const px = xa + (xb - xa) * t, py = ya + rise * t;
        if (py > 0.6) box(concrete, 0.35, py - 0.28, 0.35, px, (py - 0.28) / 2, zl);
      }
    }
    // pilares dos patamares
    for (const [px, ph] of [[xFar - td * 0.3, hm - 0.3], [xMidEdge + td * 0.3, hm - 0.3], [xLand0 + 0.3, H - 0.35], [xLand1 - 0.3, H - 0.35]])
      for (const pz of [zc - TW / 2 + 0.3, zc + TW / 2 - 0.3]) box(concrete, 0.4, ph, 0.4, px, ph / 2, pz);
    // piso de acesso (calçada) no início do lance 1
    box(concrete, 3, 0.08, laneW, xEdge - td * 1.5 + td * 0, 0.04, zInner);
    entries.push({ local: new THREE.Vector3(xEdge - td * 1.2, 0, zInner), dir: new THREE.Vector3(td, 0, 0) });
  }

  for (const [mat, list] of geos) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = mat !== poly && mat !== invisible && mat !== wire;
    mesh.receiveShadow = true;
    if (mat === ledM) { mesh.userData.noCollide = true; root.userData.led = mesh; }
    if (mat === roofM) mesh.userData.noCollide = false;
    if (mat === poly || mat === wire) mesh.userData.noCollide = true;
    g.add(mesh);
  }
  // luzes noturnas do vão
  root.userData.lights = [];
  for (const zl of [-L / 4, L / 4]) {
    const l = new THREE.PointLight(0xffd9a0, 0, 14, 1.5); l.position.set(0, H + HT - 0.4, zl); g.add(l); root.userData.lights.push(l);
  }
  root.userData.update = (night) => {
    ledM.emissiveIntensity = 0.4 + night * 4;
    for (const l of root.userData.lights) l.intensity = night * 12;
  };
  root.userData.deckY = y0 + H;
  g.updateMatrixWorld(true);
  root.userData.entries = entries.map((e) => ({ p: g.localToWorld(e.local.clone()), dir: e.dir.clone().applyQuaternion(g.quaternion) }));
  return root;
}
