import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addDetailNoise } from './terrain.js';

// Escola existente (lote indicado na implantação — prancha 3 e 5, junto ao setor sul do parque).
// Lote (cantos medidos na implantação, m): o projeto não detalha o edifício; aqui ele é representado como uma
// escola pública típica: blocos de salas em 2 pavimentos com circulação, quadra coberta, pátio, muro e gradil.
const LOT = [[-230.1, 393.2], [-191.3, 393.2], [-176.9, 523.8], [-229.8, 526.2]];

function facadeTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#efe6d2'; g.fillRect(0, 0, 512, 256);
  // faixa institucional
  g.fillStyle = '#2f6d9a'; g.fillRect(0, 118, 512, 14); g.fillRect(0, 246, 512, 10);
  // janelas (2 pavimentos, módulos de 64 px = 3 m)
  for (let f = 0; f < 2; f++) for (let x = 0; x < 512; x += 64) {
    const y = f === 0 ? 150 : 22;
    g.fillStyle = '#2b3a44'; g.fillRect(x + 8, y, 48, 62);
    g.fillStyle = 'rgba(150,190,215,0.55)'; g.fillRect(x + 10, y + 2, 44, 28);
    g.strokeStyle = '#d8dde0'; g.lineWidth = 3; g.strokeRect(x + 8, y, 48, 62);
    g.beginPath(); g.moveTo(x + 32, y); g.lineTo(x + 32, y + 62); g.moveTo(x + 8, y + 31); g.lineTo(x + 56, y + 31); g.stroke();
    // cobogós / brises
    g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x + 8, y + 62, 48, 5);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function signTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#2f6d9a'; g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#fff'; g.font = 'bold 54px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ESCOLA', 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function courtTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#3f7a5a'; g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#b75d3c'; g.fillRect(24, 16, 464, 224);
  g.strokeStyle = '#f5f5f0'; g.lineWidth = 4;
  g.strokeRect(24, 16, 464, 224); g.beginPath(); g.moveTo(256, 16); g.lineTo(256, 240); g.stroke();
  g.beginPath(); g.arc(256, 128, 36, 0, 7); g.stroke();
  for (const x of [24, 488]) { g.beginPath(); g.arc(x, 128, 70, x < 256 ? -1.57 : 1.57, x < 256 ? 1.57 : 4.71); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; return t;
}

export function buildSchool(hf) {
  const root = new THREE.Group(); root.name = 'escola';
  const P = LOT.map(([x, z]) => new THREE.Vector2(x, z));
  const cx = P.reduce((a, p) => a + p.x, 0) / 4, cz = P.reduce((a, p) => a + p.y, 0) / 4;
  const y0 = Math.max(0, hf.sample(cx, cz));
  // eixo do lote: lado leste inclinado (alinha os blocos com ele)
  const axis = P[2].clone().sub(P[1]).normalize();        // ~sul
  const ang = Math.atan2(axis.x, axis.y);
  const g = new THREE.Group(); g.position.set(cx, y0, cz); g.rotation.y = ang; root.add(g);
  const toLocal = (p) => { const d = p.clone().sub(new THREE.Vector2(cx, cz)); const c = Math.cos(-ang), s = Math.sin(-ang); return new THREE.Vector2(d.x * c + d.y * s, -d.x * s + d.y * c); };
  const Lp = P.map(toLocal);

  const fac = facadeTex();
  const wallM = new THREE.MeshStandardMaterial({ map: fac, roughness: 0.85 });
  const plainM = new THREE.MeshStandardMaterial({ color: 0xefe6d2, roughness: 0.9 });
  const roofM = new THREE.MeshStandardMaterial({ color: 0x7d8488, roughness: 0.6, metalness: 0.4 });
  const slabM = new THREE.MeshStandardMaterial({ color: 0xcfc9bb, roughness: 0.9 });
  const pavM = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.95 }); addDetailNoise(pavM, 0.25, 0.6);
  const muroM = new THREE.MeshStandardMaterial({ color: 0xe8e1d0, roughness: 0.95 });
  const gradeM = new THREE.MeshStandardMaterial({ color: 0x2c5d80, roughness: 0.5, metalness: 0.6 });
  const steelM = new THREE.MeshStandardMaterial({ color: 0x6f777c, roughness: 0.4, metalness: 0.8 });

  const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
  const box = (w, h, d, x, y, z, mat, cast = true) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), mat, cast);

  // piso do pátio (polígono do lote)
  {
    const sh = new THREE.Shape(Lp.map((p) => new THREE.Vector2(p.x, -p.y)));
    const pg = new THREE.ShapeGeometry(sh); pg.rotateX(-Math.PI / 2); pg.translate(0, 0.05, 0);
    add(pg, pavM, false);
  }
  // muro (2,2 m) com gradil na face voltada ao parque (leste) e portão
  for (let i = 0; i < 4; i++) {
    const a = Lp[i], b = Lp[(i + 1) % 4];
    const len = a.distanceTo(b), mid = a.clone().add(b).multiplyScalar(0.5);
    const rot = Math.atan2(b.y - a.y, b.x - a.x);
    const east = i === 1;
    if (!east) {
      const m = box(len, 2.2, 0.2, 0, 1.1, 0, muroM); m.geometry.rotateY(-rot); m.geometry.translate(mid.x, 0, mid.y);
    } else {
      // mureta + gradil com portão de entrada voltado para o parque
      const n = Math.floor(len / 0.15);
      const bars = [];
      for (let k = 0; k < n; k++) {
        const t = k / n; if (Math.abs(t - 0.5) < 0.04) continue;
        bars.push(new THREE.BoxGeometry(0.04, 1.6, 0.04).translate(a.x + (b.x - a.x) * t, 1.4, a.y + (b.y - a.y) * t));
      }
      add(mergeGeometries(bars), gradeM);
      const m = box(len, 0.6, 0.25, 0, 0.3, 0, muroM); m.geometry.rotateY(-rot); m.geometry.translate(mid.x, 0, mid.y);
      for (const hh of [0.62, 2.2]) { const r = box(len, 0.06, 0.06, 0, hh, 0, gradeM); r.geometry.rotateY(-rot); r.geometry.translate(mid.x, 0, mid.y); }
      // placa
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.95), new THREE.MeshStandardMaterial({ map: signTex() }));
      sign.position.set(mid.x + 0.3, 3.0, mid.y); sign.rotation.y = -rot + Math.PI; g.add(sign);
      for (const o of [-2.6, 2.6]) box(0.15, 3.5, 0.15, mid.x + 0.3, 1.75, mid.y + o, steelM);
    }
  }
  // limites úteis no referencial local
  const xMin = Math.max(Lp[0].x, Lp[3].x) + 3, xMaxN = Lp[1].x - 3, zMin = Lp[0].y + 4, zMax = Lp[3].y - 4;
  // bloco A: salas de aula (2 pav.), ao longo do muro oeste
  const facadeBlock = (w, d, floors, x, z) => {
    const h = floors * 3.6;
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const span = i < 8 ? d : w;
      if (i >= 8 && i < 16) continue;
      uv.setX(i, uv.getX(i) * Math.max(1, Math.round(span / 24)));
      if (floors === 1) uv.setY(i, uv.getY(i) * 0.5);
    }
    geo.translate(x, h / 2, z);
    add(geo, [wallM, wallM, slabM, slabM, wallM, wallM]);
    box(w + 0.3, 0.9, d + 0.3, x, h + 0.45, z, plainM);
    box(w - 0.4, 0.12, d - 0.4, x, h + 0.55, z, roofM);
  };
  const wA = 9, lenA = (zMax - zMin) * 0.6;
  facadeBlock(wA, lenA, 2, xMin + wA / 2, zMin + lenA / 2);
  // circulação coberta (varanda) com pilares e guarda-corpo
  const vx = xMin + wA + 1.5;
  box(3, 0.2, lenA, vx, 3.6, zMin + lenA / 2, slabM);
  box(3, 0.2, lenA, vx, 7.2, zMin + lenA / 2, slabM);
  for (let z = zMin + 2; z < zMin + lenA; z += 4) box(0.25, 7.2, 0.25, vx + 1.4, 3.6, z, plainM);
  box(0.08, 1.1, lenA, vx + 1.45, 4.25, zMin + lenA / 2, gradeM);
  // escada externa (sobe para o 1º pavimento)
  const zs = zMin + lenA - 3;
  for (let k = 1; k <= 20; k++) box(0.3, 0.18 * k, 1.4, vx + 1.5 + (20 - k) * 0.28 + 0.15, 0.09 * k, zs, plainM);
  // bloco B: administração / refeitório (térreo)
  const wB = 22, dB = 10;
  facadeBlock(wB, dB, 1, xMin + wB / 2, zMin + lenA + 4 + dB / 2);
  // quadra poliesportiva coberta (estrutura metálica em arco)
  {
    const cw = 20, cl = 34, R = cw * 0.75, A = 0.73;
    const qx = (xMin + xMaxN) / 2 + 6, qz = zMax - cl / 2;
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(cw, cl).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: courtTex(), roughness: 0.8 }));
    fl.position.set(qx, 0.08, qz); fl.receiveShadow = true; g.add(fl);
    const roof = new THREE.CylinderGeometry(R, R, cl + 2, 32, 1, true, Math.PI - A, 2 * A).rotateX(Math.PI / 2);
    roof.translate(qx, 7.2 - R * Math.cos(A), qz);
    add(roof, new THREE.MeshStandardMaterial({ color: 0x9aa2a6, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }));
    for (let z = -cl / 2; z <= cl / 2 + 0.01; z += cl / 4) for (const sx of [-1, 1]) box(0.3, 7.2, 0.3, qx + sx * cw / 2, 3.6, qz + z, steelM);
    for (const sz of [-1, 1]) { box(0.12, 3.05, 0.12, qx, 1.52, qz + sz * (cl / 2 - 0.5), steelM); box(1.8, 1.05, 0.06, qx, 3.4, qz + sz * (cl / 2 - 0.7), steelM); }
  }
  // árvores do pátio são as da prancha; bancos de concreto no pátio
  for (let k = 0; k < 6; k++) box(2, 0.45, 0.5, xMin + wA + 8, 0.22, zMin + 6 + k * 7, plainM);
  root.userData.lot = LOT;
  return root;
}
