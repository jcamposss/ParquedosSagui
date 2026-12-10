import * as THREE from 'three';

// Bolas com física (esfera × BVH do projeto): gravidade, quique, atrito, rolamento, arrasto do ar.
// O jogador chuta ao encostar (mais forte correndo) ou com a tecla F; elas também batem nos visitantes.

function ballTex(kind) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  if (kind === 'futebol') {
    g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#1b1b1b';
    const pent = (x, y, r) => { g.beginPath(); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 - Math.PI / 2; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fill(); };
    for (let i = 0; i < 5; i++) { pent(i * 102.4 + 51, 128, 26); pent(i * 102.4, 52, 20); pent(i * 102.4 + 51, 10, 24); pent(i * 102.4, 204, 20); pent(i * 102.4 + 51, 250, 24); }
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
    for (let x = 0; x < 512; x += 51.2) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 25, 256); g.stroke(); }
  } else if (kind === 'basquete') {
    g.fillStyle = '#d4611f'; g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(Math.random() * 512, Math.random() * 256, 2, 2); }
    g.strokeStyle = '#1a1009'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 128); g.lineTo(512, 128); g.stroke();
    for (const x of [128, 384]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
    for (const x of [0, 256, 512]) { g.beginPath(); g.ellipse(x, 128, 70, 128, 0, 0, Math.PI * 2); g.stroke(); }
  } else {
    const cols = ['#f3f1e8', '#f2c21b', '#1f56a8'];
    for (let i = 0; i < 6; i++) { g.fillStyle = cols[i % 3]; g.fillRect(i * 512 / 6, 0, 512 / 6 + 1, 256); }
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(i * 512 / 6, 0); g.lineTo(i * 512 / 6, 256); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const KINDS = {
  futebol: { r: 0.11, e: 0.62, drag: 0.012, roll: 0.6 },
  basquete: { r: 0.12, e: 0.78, drag: 0.015, roll: 0.5 },
  volei: { r: 0.105, e: 0.65, drag: 0.03, roll: 0.7 },
};

export class Balls {
  constructor(scene, collider, ground, spots) {
    this.collider = collider; this.ground = ground;
    this.list = [];
    const mats = {};
    for (const [kind, x, z, y] of spots) {
      const K = KINDS[kind];
      mats[kind] ??= new THREE.MeshStandardMaterial({ map: ballTex(kind), roughness: kind === 'basquete' ? 0.75 : 0.45 });
      const m = new THREE.Mesh(new THREE.SphereGeometry(K.r, 28, 18), mats[kind]);
      m.castShadow = true; m.userData.noCollide = true;
      m.position.set(x, y + K.r + 0.3, z); scene.add(m);
      this.list.push({ m, K, kind, home: m.position.clone(), v: new THREE.Vector3(), idle: 0, onGround: false });
    }
    this.tmp = { box: new THREE.Box3(), cp: new THREE.Vector3(), n: new THREE.Vector3(), ax: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.kickCool = 0;
  }

  kick(playerPos, playerVel, power = 1) {
    // chute manual (tecla F): na bola mais próxima ao alcance
    let best = null, bd = 2.0;
    for (const b of this.list) { const d = Math.hypot(b.m.position.x - playerPos.x, b.m.position.z - playerPos.z); if (d < bd && Math.abs(b.m.position.y - (playerPos.y - 1.2)) < 1.2) { bd = d; best = b; } }
    if (!best) return false;
    const dir = new THREE.Vector3(best.m.position.x - playerPos.x, 0, best.m.position.z - playerPos.z).normalize();
    best.v.copy(dir).multiplyScalar(13 * power).addScaledVector(playerVel, 0.5); best.v.y = 4.5 * power;
    if (best.kind === 'basquete') best.v.y = 7; // arremesso
    return true;
  }

  update(dt, player, people) {
    const steps = 3, h = Math.min(dt, 0.05) / steps;
    const pp = player.pos, pr = player.radius, footY = pp.y - 1.0 - pr;
    for (const b of this.list) {
      const p = b.m.position, r = b.K.r;
      // contato com o jogador (cápsula vertical) → empurrão/chute
      const dx = p.x - pp.x, dz = p.z - pp.z, dh = Math.hypot(dx, dz);
      if (dh < pr + r + 0.05 && p.y > footY - 0.1 && p.y < footY + 1.9) {
        const nx = dx / (dh || 1), nz = dz / (dh || 1);
        const vp = player.vel.x * nx + player.vel.z * nz;
        const rel = b.v.x * nx + b.v.z * nz - vp;
        if (rel < 0) {
          const boost = Math.max(0, vp) * (player.speed > 4 ? 1.9 : 1.35) + 0.8;
          b.v.x += nx * (boost - rel * 0.5); b.v.z += nz * (boost - rel * 0.5);
          if (player.speed > 4 && b.onGround) b.v.y += 2.2;
        }
        p.x = pp.x + nx * (pr + r + 0.05); p.z = pp.z + nz * (pr + r + 0.05);
      }
      // visitantes (aproximação por círculos de 0,3 m)
      if (people) for (const ag of people.near(p.x, p.z, 1.2)) {
        const ex = p.x - ag.x, ez = p.z - ag.z, ed = Math.hypot(ex, ez);
        if (ed < 0.3 + r && Math.abs(p.y - ag.y - 0.5) < 1) { const nx = ex / (ed || 1), nz = ez / (ed || 1); const vn = b.v.x * nx + b.v.z * nz; if (vn < 0) { b.v.x -= 1.6 * vn * nx; b.v.z -= 1.6 * vn * nz; } p.x = ag.x + nx * (0.3 + r); p.z = ag.z + nz * (0.3 + r); }
      }
      for (let s = 0; s < steps; s++) this.step(b, h);
      // rolamento visual
      const sp = Math.hypot(b.v.x, b.v.z);
      if (sp > 0.01) { this.tmp.ax.set(b.v.z, 0, -b.v.x).normalize(); this.tmp.q.setFromAxisAngle(this.tmp.ax, (sp / r) * dt); b.m.quaternion.premultiply(this.tmp.q); }
      // volta ao lugar se cair fora do mundo ou ficar longe e parada
      b.idle = sp < 0.05 && p.distanceTo(b.home) > 40 ? b.idle + dt : 0;
      if (p.y < -30 || b.idle > 45) { p.copy(b.home); b.v.set(0, 0, 0); }
    }
  }

  step(b, h) {
    const p = b.m.position, r = b.K.r, v = b.v, { box, cp, n } = this.tmp;
    v.y -= 9.81 * h;
    v.multiplyScalar(1 - b.K.drag * v.length() * h);
    p.addScaledVector(v, h);
    b.onGround = false;
    box.min.set(p.x - r, p.y - r, p.z - r); box.max.set(p.x + r, p.y + r, p.z + r);
    let hit = false;
    this.collider.geometry.boundsTree.shapecast({
      intersectsBounds: (bb) => bb.intersectsBox(box),
      intersectsTriangle: (tri) => {
        tri.closestPointToPoint(p, cp);
        const d = cp.distanceTo(p);
        if (d < r && d > 1e-6) {
          n.subVectors(p, cp).divideScalar(d);
          p.addScaledVector(n, r - d);
          this.bounce(b, n);
          hit = true;
        }
      },
    });
    // relevo do entorno
    const gy = this.ground(p.x, p.z);
    if (p.y - r < gy) { p.y = gy + r; n.set(0, 1, 0); this.bounce(b, n); }
    return hit;
  }

  bounce(b, n) {
    const v = b.v, vn = v.dot(n);
    if (vn < 0) {
      const e = Math.abs(vn) < 0.6 ? 0 : b.K.e;
      v.addScaledVector(n, -(1 + e) * vn);
      // atrito de rolamento na componente tangencial
      const k = n.y > 0.6 ? 1 - Math.min(1, b.K.roll * 0.02) : 0.98;
      const vy = v.dot(n);
      v.addScaledVector(n, -vy).multiplyScalar(k).addScaledVector(n, vy);
    }
    if (n.y > 0.6) b.onGround = true;
  }
}
