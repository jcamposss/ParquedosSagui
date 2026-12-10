import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Espaço canino (setor 4): cerca de alambrado (1,3 m) acompanhando o contorno do piso emborrachado,
// com portão de entrada duplo. O contorno é lido do próprio piso do modelo (arestas de borda da malha).
export function buildDogFence(scene, park, center = [-9.0, -531.2]) {
  const rc = new THREE.Raycaster(new THREE.Vector3(center[0], 30, center[1]), new THREE.Vector3(0, -1, 0));
  const hits = rc.intersectObject(park.group, true).filter((h) => !h.object.userData.foliage && h.face && h.face.normal.y > 0.9);
  const hit = hits[0]; // o piso emborrachado fica acima da grama
  const dbg = { mat: hit && [].concat(hit.object.material).map((m) => m.name).join('|'), y: hit && hit.point.y };
  if (!hit) return { group: null, dbg };
  const o = hit.object, y = hit.point.y;
  const pos = o.geometry.attributes.position, idx = o.geometry.index;
  const nT = idx ? idx.count / 3 : pos.count / 3;
  const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const key = (v) => Math.round(v.x * 50) + ',' + Math.round(v.z * 50);
  const edges = new Map(), pts = new Map();
  for (let t = 0; t < nT; t++) {
    for (let k = 0; k < 3; k++) P[k].fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k).applyMatrix4(o.matrixWorld);
    if (P.some((p) => Math.abs(p.y - y) > 0.06 || Math.hypot(p.x - center[0], p.z - center[1]) > 40)) continue;
    const ks = P.map(key);
    if (ks[0] === ks[1] || ks[1] === ks[2] || ks[0] === ks[2]) continue;
    P.forEach((p, k) => pts.set(ks[k], [p.x, p.z]));
    for (let k = 0; k < 3; k++) {
      const a = ks[k], b = ks[(k + 1) % 3], e = a < b ? a + '|' + b : b + '|' + a;
      edges.set(e, (edges.get(e) || 0) + 1);
    }
  }
  // arestas de borda (usadas por um só triângulo) encadeadas em laços; fica o laço que contém o centro
  const adj = new Map();
  for (const [e, n] of edges) if (n === 1) { const [a, b] = e.split('|'); (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
  const used = new Set(), loops = [];
  for (const s of adj.keys()) {
    if (used.has(s)) continue;
    const loop = [s]; used.add(s); let cur = s, prev = null;
    for (;;) {
      const nx = (adj.get(cur) || []).find((n) => n !== prev && !used.has(n));
      if (!nx) break;
      loop.push(nx); used.add(nx); prev = cur; cur = nx;
    }
    if (loop.length > 8) loops.push(loop.map((k) => pts.get(k)));
  }
  const area = (L) => L.reduce((s, p, i) => { const q = L[(i + 1) % L.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const contains = (L, x, z) => { let c = false; for (let i = 0, j = L.length - 1; i < L.length; j = i++) { const a = L[i], b = L[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const cand = loops.filter((L) => contains(L, hit.point.x, hit.point.z)).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  dbg.loops = loops.length; dbg.areas = loops.map((L) => Math.round(Math.abs(area(L))));
  const loop = cand[0];
  if (!loop) return { group: null, dbg };
  dbg.area = Math.round(Math.abs(area(loop)));

  // reamostra o contorno a cada ~2,4 m, recuado 0,15 m para dentro do piso
  const per = []; let L = 0;
  for (let i = 0; i < loop.length; i++) { const a = loop[i], b = loop[(i + 1) % loop.length]; per.push(L); L += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  const at = (s) => {
    s = ((s % L) + L) % L;
    let i = per.findIndex((v, k) => k === per.length - 1 || per[k + 1] > s);
    const a = loop[i], b = loop[(i + 1) % loop.length], seg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, f = (s - per[i]) / seg;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const N = Math.max(8, Math.round(L / 2.4));
  let ring = Array.from({ length: N }, (_, i) => at((i / N) * L));
  const cx = ring.reduce((s, p) => s + p[0], 0) / N, cz = ring.reduce((s, p) => s + p[1], 0) / N;
  ring = ring.map(([x, z]) => { const dx = cx - x, dz = cz - z, d = Math.hypot(dx, dz) || 1; return [x + (dx / d) * 0.15, z + (dz / d) * 0.15]; });
  // portão: no ponto do contorno mais perto do caminho de entrada (o ponto mais a oeste, onde chega o caminho)
  let gi = 0; ring.forEach((p, i) => { if (p[0] < ring[gi][0]) gi = i; });
  dbg.L = Math.round(L); dbg.N = N; dbg.gate = ring[gi];

  const H = 1.3;
  const postG = new THREE.CylinderGeometry(0.035, 0.035, H + 0.05, 8).translate(0, (H + 0.05) / 2, 0);
  const postM = new THREE.MeshStandardMaterial({ color: 0x3d5a3a, metalness: 0.6, roughness: 0.45 });
  const railM = postM;
  // tela de alambrado: textura losangular com transparência
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g2 = c.getContext('2d'); g2.strokeStyle = '#d8e0dc'; g2.lineWidth = 3;
  g2.beginPath(); g2.moveTo(0, 32); g2.lineTo(32, 0); g2.lineTo(64, 32); g2.lineTo(32, 64); g2.closePath(); g2.stroke();
  g2.beginPath(); g2.moveTo(-32, 32); g2.lineTo(0, 0); g2.moveTo(64, 0); g2.lineTo(96, 32); g2.moveTo(0, 64); g2.lineTo(-32, 32); g2.moveTo(64, 64); g2.lineTo(96, 32); g2.stroke();
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const meshM = new THREE.MeshStandardMaterial({ color: 0x4f6f55, map: tex, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.6 });
  const posts = [], rails = [], panels = [];
  const gateW = 2.4; // vão do portão (duas folhas)
  const yAt = y + 0.005;
  for (let i = 0; i < N; i++) {
    const a = ring[i], b = ring[(i + 1) % N];
    posts.push(postG.clone().translate(a[0], yAt, a[1]));
    let s0 = 0, s1 = 1;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (i === gi) continue; // vão do portão: preenchido pelas folhas abaixo
    const pa = [a[0] + (b[0] - a[0]) * s0, a[1] + (b[1] - a[1]) * s0], pb = [a[0] + (b[0] - a[0]) * s1, a[1] + (b[1] - a[1]) * s1];
    const ang = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]), mx = (pa[0] + pb[0]) / 2, mz = (pa[1] + pb[1]) / 2;
    const pl = new THREE.PlaneGeometry(len, H - 0.08, 1, 1);
    const uv = pl.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * len * 9, uv.getY(k) * (H - 0.08) * 9);
    panels.push(pl.rotateY(-ang).translate(mx, yAt + 0.04 + (H - 0.08) / 2, mz));
    for (const hy of [H, 0.06]) rails.push(new THREE.CylinderGeometry(0.022, 0.022, len, 6).rotateZ(Math.PI / 2).rotateY(-ang).translate(mx, yAt + hy, mz));
  }
  const group = new THREE.Group(); group.name = 'cerca-canina';
  const add = (arr, m) => { if (!arr.length) return; const me = new THREE.Mesh(mergeGeometries(arr), m); me.castShadow = true; me.receiveShadow = true; group.add(me); };
  add(posts, postM); add(rails, railM); add(panels, meshM);
  // portão de duas folhas, fechado (moldura + tela) — o vão fica como entrada visível
  {
    const a = ring[gi], b = ring[(gi + 1) % N], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const gate = new THREE.Group();
    const leafW = len / 2 - 0.05;
    for (const side of [0, 1]) {
      const leaf = new THREE.Group();
      const fr = [];
      fr.push(new THREE.BoxGeometry(leafW, 0.04, 0.04).translate(leafW / 2, H - 0.02, 0), new THREE.BoxGeometry(leafW, 0.04, 0.04).translate(leafW / 2, 0.1, 0));
      fr.push(new THREE.BoxGeometry(0.04, H - 0.08, 0.04).translate(0.02, H / 2 + 0.02, 0), new THREE.BoxGeometry(0.04, H - 0.08, 0.04).translate(leafW - 0.02, H / 2 + 0.02, 0));
      leaf.add(new THREE.Mesh(mergeGeometries(fr), new THREE.MeshStandardMaterial({ color: 0xd9772f, metalness: 0.5, roughness: 0.45 })));
      const pl = new THREE.PlaneGeometry(leafW - 0.08, H - 0.2); const uv = pl.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * leafW * 9, uv.getY(k) * H * 9);
      leaf.add(new THREE.Mesh(pl.translate(leafW / 2, H / 2 + 0.02, 0), meshM));
      if (side) { leaf.rotation.y = Math.PI; leaf.position.x = len; }
      gate.add(leaf);
    }
    gate.position.set(a[0], yAt, a[1]); gate.rotation.y = -ang;
    gate.traverse((m) => { if (m.isMesh) { m.castShadow = true; } });
    group.add(gate);
    // placa
    const sc = document.createElement('canvas'); sc.width = 256; sc.height = 96; const sg = sc.getContext('2d');
    sg.fillStyle = '#2f4a32'; sg.fillRect(0, 0, 256, 96); sg.fillStyle = '#f6e7b8'; sg.font = 'bold 34px system-ui'; sg.textAlign = 'center';
    sg.fillText('ESPAÇO CANINO', 128, 46); sg.font = '20px system-ui'; sg.fillText('feche o portão', 128, 78);
    const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), new THREE.MeshStandardMaterial({ map: st, side: THREE.DoubleSide }));
    const nx = Math.sin(ang), nz = -Math.cos(ang); // normal do vão
    const out = ((cx - a[0]) * nx + (cz - a[1]) * nz) > 0 ? -1 : 1;
    sign.position.set(a[0] + (b[0] - a[0]) * 0.5 + nx * 0.03 * out, yAt + H + 0.28, a[1] + (b[1] - a[1]) * 0.5 + nz * 0.03 * out);
    sign.rotation.y = -ang;
    group.add(sign);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len, 6).rotateZ(Math.PI / 2).rotateY(-ang), postM);
    bar.position.set((a[0] + b[0]) / 2, yAt + H + 0.5, (a[1] + b[1]) / 2); group.add(bar);
    for (const p of [a, b]) group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, H + 0.55, 8).translate(0, (H + 0.55) / 2, 0), postM).translateX(p[0]).translateY(yAt).translateZ(p[1]));
  }
  scene.add(group);
  return { group, dbg, ring };
}
