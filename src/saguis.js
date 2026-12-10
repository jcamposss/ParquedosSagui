import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './data.js';

// Saguis-de-tufo-branco (Callithrix jacchus) — modelo articulado (tronco, cabeça com tufos brancos, 4 patas,
// cauda anelada em 4 segmentos), instanciado por parte. Comportamento: pousam nas copas, saltam entre árvores,
// descem pelo tronco de cabeça para baixo, forrageiam no chão aos pulinhos e fogem do visitante subindo a árvore.

const SC = 1.2; // ~20 cm de corpo + 33 cm de cauda (levemente ampliado para leitura à distância)

function paint(g, fn) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, a = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { c.set(fn(p.getX(i), p.getY(i), p.getZ(i))); a.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const ell = (rx, ry, rz, x, y, z, seg = 14) => new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)).scale(rx, ry, rz).translate(x, y, z);
const hash = (x, y, z) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };

function torsoGeo() {
  const fur = (x, y, z) => {
    const n = hash(x * 40, y * 40, z * 40) * 0.12;
    if (y < 0.095) return new THREE.Color(0x9a8468).offsetHSL(0, 0, n - 0.06);             // ventre claro
    const bar = Math.sin(z * 75) > 0.25 && y > 0.13;                                         // listras transversais do dorso
    return new THREE.Color(bar ? 0x3b352d : 0x8f8676).offsetHSL(0, 0, n - 0.06);
  };
  return mergeGeometries([
    paint(ell(0.068, 0.064, 0.12, 0, 0.12, -0.02), fur),
    paint(ell(0.058, 0.062, 0.065, 0, 0.13, 0.07), fur),
    paint(ell(0.035, 0.035, 0.03, 0, 0.16, 0.115), () => 0x4a3f33), // nuca
  ]);
}
function headGeo() {
  const dark = (x, y, z) => new THREE.Color(0x30261d).offsetHSL(0, 0, hash(x * 50, y * 50, z * 50) * 0.06);
  const P = [
    paint(ell(0.046, 0.044, 0.046, 0, 0.02, 0.045), dark),
    paint(ell(0.024, 0.02, 0.022, 0, 0.004, 0.083), () => 0x5c4c3d),       // focinho
    paint(ell(0.006, 0.005, 0.004, 0, 0.011, 0.104), () => 0x15100c),      // nariz
    paint(ell(0.016, 0.012, 0.006, 0, 0.044, 0.084), () => 0xf1eee7),      // mancha branca na testa
  ];
  for (const s of [-1, 1]) {
    P.push(paint(ell(0.0085, 0.0085, 0.006, s * 0.019, 0.025, 0.084, 10), () => 0x1a120b)); // olhos
    // tufos auriculares brancos, grandes e abertos em leque
    const tuft = ell(0.012, 0.045, 0.034, 0, 0, 0, 12);
    tuft.rotateZ(-s * 1.05); tuft.rotateY(s * 0.35); tuft.translate(s * 0.062, 0.03, 0.035);
    P.push(paint(tuft, (x, y, z) => new THREE.Color(0xf4f2ec).offsetHSL(0, 0, -hash(x * 90, y * 90, z) * 0.12)));
  }
  return mergeGeometries(P);
}
function legGeo(len, r0) {
  const c = new THREE.CylinderGeometry(r0, r0 * 0.6, len, 7).translate(0, -len / 2, 0);
  return mergeGeometries([
    paint(c, (x, y) => (y > -len * 0.5 ? 0x6d6355 : 0x4d453b)),
    paint(ell(0.012, 0.008, 0.017, 0, -len, 0.008, 8), () => 0x231d17),
  ]);
}
const TAIL_L = 0.085;
function tailGeo(k) {
  const r0 = 0.019 - k * 0.0028, r1 = r0 - 0.0028;
  const g = new THREE.CylinderGeometry(r1, r0, TAIL_L + 0.006, 8, 6).rotateX(Math.PI / 2).translate(0, 0, -TAIL_L / 2);
  return paint(g, (x, y, z) => {
    const u = k * TAIL_L - z; // distância ao longo da cauda
    return new THREE.Color(Math.sin(u * 2 * Math.PI / 0.034) > 0 ? 0x2a251f : 0x9e9584).offsetHSL(0, 0, hash(x * 99, y * 99, z * 99) * 0.05);
  });
}

const HIPS = [[-0.04, 0.115, 0.075, 'f'], [0.04, 0.115, 0.075, 'f'], [-0.045, 0.125, -0.085, 'h'], [0.045, 0.125, -0.085, 'h']];
const NECK = new THREE.Vector3(0, 0.16, 0.11), TAIL0 = new THREE.Vector3(0, 0.115, -0.13);
const TAILS = {
  sit: [-1.25, -0.35, -0.15, -0.1], walk: [0.25, -0.25, -0.3, -0.15], leap: [0.3, 0.1, 0.05, 0],
  up: [0.05, 0.08, 0.05, 0.05], down: [0.35, 0.3, 0.25, 0.1], forage: [0.15, -0.35, -0.35, -0.2],
};

export class Saguis {
  constructor(scene, spots, trunks = [], count = 48) {
    this.r = rng(321);
    // pontos de pouso nas copas: [x, z, y, raio]
    this.spots = spots.filter((s) => s[2] > 2.5).map((s) => ({ x: s[0], z: s[1], y: s[2], r: Math.max(1.2, s[3] || 2), base: NaN }));
    this.grid = new Map();
    this.spots.forEach((s, i) => { const k = Math.floor(s.x / 12) + ',' + Math.floor(s.z / 12); (this.grid.get(k) || this.grid.set(k, []).get(k)).push(i); });

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const mk = (g, cast) => { const m = new THREE.InstancedMesh(g, mat, count); m.castShadow = cast; m.frustumCulled = false; m.userData.noCollide = true; scene.add(m); return m; };
    this.torso = mk(torsoGeo(), true);
    this.head = mk(headGeo(), true);
    const fl = legGeo(0.11, 0.012), hl = legGeo(0.135, 0.019);
    this.legs = HIPS.map((h) => mk(h[3] === 'f' ? fl : hl, false));
    this.tail = [0, 1, 2, 3].map((k) => mk(tailGeo(k), k < 2));

    this.list = [];
    const fam = []; while (fam.reduce((a, b) => a + b, 0) < count) fam.push(3 + Math.floor(this.r() * 6));
    let k = 0;
    for (const f of fam) {
      const home = Math.floor(this.r() * this.spots.length);
      for (let j = 0; j < f && k < count; j++, k++) {
        const si = this.near(this.spots[home].x, this.spots[home].z, 14, home) ?? home;
        const p = this.perchPoint(si);
        this.list.push({
          p, si, home, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.45, this.r() * 6.28, 0, 'YXZ')),
          state: 'perch', queue: [], seg: null, yaw: this.r() * 6.28, ph: this.r() * 6, look: new THREE.Vector2(), lookT: new THREE.Vector2(), lookTimer: 0,
          tail: [...TAILS.sit], sway: this.r() * 6, speed: 0,
        });
      }
    }
    this.B = new THREE.Matrix4(); this.M = new THREE.Matrix4(); this.T = new THREE.Matrix4(); this.R = new THREE.Matrix4();
    this.E = new THREE.Euler(0, 0, 0, 'YXZ'); this.qt = new THREE.Quaternion(); this.S = new THREE.Vector3(SC, SC, SC);
    this.calls = [];
  }

  near(x, z, rad, not) {
    const res = [];
    const gx = Math.floor(x / 12), gz = Math.floor(z / 12), n = Math.ceil(rad / 12);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) {
      const l = this.grid.get((gx + a) + ',' + (gz + b)); if (!l) continue;
      for (const i of l) { if (i === not) continue; const s = this.spots[i]; const d = Math.hypot(s.x - x, s.z - z); if (d < rad && d > 1.5) res.push(i); }
    }
    return res.length ? res[Math.floor(this.r() * res.length)] : null;
  }
  perchPoint(si) {
    const s = this.spots[si], a = this.r() * 6.283, d = s.r * (0.35 + this.r() * 0.3);
    return new THREE.Vector3(s.x + Math.cos(a) * d, s.y - s.r * (0.1 + this.r() * 0.25), s.z + Math.sin(a) * d);
  }
  trunkOf(si, groundAt) {
    const s = this.spots[si];
    if (Number.isNaN(s.base)) s.base = groundAt(s.x + 0.7, s.z + 0.7, Math.min(s.y - 1, 3));
    return s;
  }

  // ------------------------------------------------------------ planejamento
  plan(s, dP, groundAt) {
    const r = this.r();
    if (s.state === 'perch') {
      if (dP < 3) { this.leapTo(s, this.near(s.p.x, s.p.z, 10, s.si)); return; }
      if (r < 0.5) { s.queue.push({ type: 'wait', dur: 1 + this.r() * 5, pose: 'sit' }); return; }
      if (r < 0.82 || dP < 12) {
        let ni = this.near(s.p.x, s.p.z, 9, s.si);
        if (ni !== null) { const h = this.spots[s.home]; const n = this.spots[ni]; if (Math.hypot(n.x - h.x, n.z - h.z) > 30) ni = s.home; }
        this.leapTo(s, ni); return;
      }
      // desce ao chão pelo tronco, de cabeça para baixo
      const t = this.trunkOf(s.si, groundAt);
      const a = this.r() * 6.283, tr = 0.2;
      const top = new THREE.Vector3(t.x + Math.cos(a) * tr, Math.max(t.base + 1.5, t.y - t.r * 0.6), t.z + Math.sin(a) * tr);
      const bot = new THREE.Vector3(top.x, t.base + 0.35, top.z);
      s.queue.push({ type: 'leap', to: top, dur: 0.45 + s.p.distanceTo(top) / 6, h: 0.3, state: 'climb' });
      s.queue.push({ type: 'climb', to: bot, dur: (top.y - bot.y) / 1.4, ax: t.x, az: t.z, dir: -1 });
      s.queue.push({ type: 'hop', to: new THREE.Vector3(t.x + Math.cos(a) * 0.9, t.base, t.z + Math.sin(a) * 0.9), dur: 0.35, h: 0.12, state: 'ground' });
      return;
    }
    if (s.state === 'ground') {
      const t = this.trunkOf(s.si, groundAt);
      if (dP < 6 || r < 0.12) { this.climbUp(s, t, dP < 6 ? 2.2 : 1); return; }
      if (r < 0.55) { s.queue.push({ type: 'wait', dur: 0.8 + this.r() * 2.5, pose: 'forage' }); return; }
      // pulinhos de forrageio em volta da árvore
      const a = this.r() * 6.283, d = 1 + this.r() * 3.5;
      const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      const y = groundAt(x, z, s.p.y + 1.2);
      if (Math.abs(y - s.p.y) > 0.7) { s.queue.push({ type: 'wait', dur: 0.5, pose: 'forage' }); return; }
      const to = new THREE.Vector3(x, y, z), dist = s.p.distanceTo(to);
      const n = Math.max(1, Math.round(dist / 0.55)), from = s.p.clone();
      for (let i = 1; i <= n; i++) s.queue.push({ type: 'hop', to: from.clone().lerp(to, i / n), dur: 0.22, h: 0.07 });
      return;
    }
    s.queue.push({ type: 'wait', dur: 0.5, pose: 'sit' });
  }
  climbUp(s, t, fast) {
    const a = Math.atan2(s.p.z - t.z, s.p.x - t.x), tr = 0.2;
    const bot = new THREE.Vector3(t.x + Math.cos(a) * tr, t.base + 0.3, t.z + Math.sin(a) * tr);
    const top = new THREE.Vector3(bot.x, Math.max(t.base + 1.8, t.y - t.r * 0.6), bot.z);
    const d = Math.hypot(s.p.x - bot.x, s.p.z - bot.z);
    const n = Math.max(1, Math.round(d / 0.7)), from = s.p.clone();
    for (let i = 1; i <= n; i++) s.queue.push({ type: 'hop', to: from.clone().lerp(new THREE.Vector3(bot.x, t.base, bot.z), i / n), dur: 0.2 / fast, h: 0.08 });
    s.queue.push({ type: 'climb', to: top, dur: (top.y - bot.y) / (1.6 * fast), ax: t.x, az: t.z, dir: 1, state: 'climb' });
    s.queue.push({ type: 'leap', to: this.perchPoint(s.si), dur: 0.5, h: 0.4, state: 'perch' });
  }
  leapTo(s, ni) {
    if (ni === null || ni === undefined) { s.queue.push({ type: 'wait', dur: 1, pose: 'sit' }); return; }
    const to = this.perchPoint(ni), dist = s.p.distanceTo(to);
    s.queue.push({ type: 'leap', to, dur: 0.35 + dist / 6.5, h: 0.3 + dist * 0.16, si: ni, state: 'perch' });
    s.queue.push({ type: 'wait', dur: 0.4 + this.r() * 1.2, pose: 'sit' });
  }

  // ------------------------------------------------------------ simulação
  update(dt, player, groundAt, t) {
    this.calls.length = 0;
    const camFar = 140 * 140;
    this.list.forEach((s, i) => {
      const dP = player ? Math.hypot(s.p.x - player.x, s.p.z - player.z) + Math.max(0, Math.abs(s.p.y - player.y) - 2) : 1e9;
      const far = player && s.p.distanceToSquared(player) > camFar;
      // fuga imediata ao ser abordado no chão
      if (s.state === 'ground' && dP < 4 && !s.fleeing) {
        s.queue.length = 0; s.seg = null; s.fleeing = true; this.climbUp(s, this.trunkOf(s.si, groundAt), 2.2);
        this.calls.push(s.p);
      }
      if (!s.seg) {
        if (!s.queue.length) { s.fleeing = false; this.plan(s, dP, groundAt); if (this.r() < 0.08) this.calls.push(s.p); }
        s.seg = s.queue.shift(); s.seg.from = s.p.clone(); s.seg.t = 0;
        if (s.seg.to) { const dx = s.seg.to.x - s.p.x, dz = s.seg.to.z - s.p.z; if (Math.hypot(dx, dz) > 0.05) s.yaw = Math.atan2(dx, dz); }
      }
      const g = s.seg;
      g.t = Math.min(1, g.t + dt / g.dur);
      let pitch = 0, yaw = s.yaw, pose = 'sit', speed = 0;
      if (g.type === 'wait') {
        pose = g.pose; pitch = pose === 'sit' ? -0.5 : 0.25;
      } else if (g.type === 'leap' || g.type === 'hop') {
        const e = g.t;
        s.p.lerpVectors(g.from, g.to, e); s.p.y += Math.sin(Math.PI * e) * g.h;
        const vy = (g.to.y - g.from.y) / g.dur + Math.cos(Math.PI * e) * Math.PI * g.h / g.dur;
        const vh = Math.hypot(g.to.x - g.from.x, g.to.z - g.from.z) / g.dur;
        pitch = THREE.MathUtils.clamp(-Math.atan2(vy, Math.max(vh, 0.5)), -1, 1);
        pose = g.type === 'leap' ? 'leap' : 'walk'; speed = vh;
      } else if (g.type === 'climb') {
        s.p.lerpVectors(g.from, g.to, g.t);
        const up = g.dir > 0;
        yaw = up ? Math.atan2(g.ax - s.p.x, g.az - s.p.z) : Math.atan2(s.p.x - g.ax, s.p.z - g.az);
        pitch = up ? -Math.PI / 2 : Math.PI / 2; pose = up ? 'up' : 'down'; speed = Math.abs(g.to.y - g.from.y) / g.dur;
      }
      if (g.t >= 1) {
        if (g.si !== undefined) s.si = g.si;
        if (g.state) s.state = g.state;
        s.seg = null;
      }
      if (far) { this.hide(i); return; }

      // orientação suave do corpo
      this.qt.setFromEuler(this.E.set(pitch, yaw, 0, 'YXZ'));
      s.q.slerp(this.qt, Math.min(1, dt * (pose === 'leap' ? 10 : 14)));
      s.speed += (speed - s.speed) * Math.min(1, dt * 8);
      // cabeça: movimentos rápidos e bruscos típicos do sagui
      s.lookTimer -= dt;
      if (s.lookTimer <= 0) {
        s.lookTimer = 0.4 + this.r() * 1.6;
        s.lookT.set((this.r() - 0.5) * 1.8, (this.r() - 0.5) * 0.7);
        if (dP < 10 && this.r() < 0.6 && player) { // encara o visitante
          const a = Math.atan2(player.x - s.p.x, player.z - s.p.z) - yaw; s.lookT.x = THREE.MathUtils.clamp(Math.atan2(Math.sin(a), Math.cos(a)), -1.3, 1.3);
        }
      }
      if (pose === 'forage') s.lookT.y = 0.7;
      if (pose === 'leap' || pose === 'walk') s.lookT.set(0, -pitch * 0.6);
      s.look.lerp(s.lookT, Math.min(1, dt * 18));
      // cauda
      const tt = TAILS[pose] || TAILS.sit;
      for (let k = 0; k < 4; k++) s.tail[k] += (tt[k] - s.tail[k]) * Math.min(1, dt * 6);
      s.ph += dt * (pose === 'walk' ? 14 : pose === 'up' || pose === 'down' ? 9 : 0);
      this.pose(i, s, pose, t);
    });
    for (const m of [this.torso, this.head, ...this.legs, ...this.tail]) m.instanceMatrix.needsUpdate = true;
  }
  hide(i) {
    this.M.makeScale(0, 0, 0);
    for (const m of [this.torso, this.head, ...this.legs, ...this.tail]) m.setMatrixAt(i, this.M);
  }
  pose(i, s, pose, t) {
    const B = this.B.compose(s.p, s.q, this.S), M = this.M, T = this.T, R = this.R, E = this.E;
    const breathe = 1 + Math.sin(t * 5 + i) * 0.015;
    M.copy(B).multiply(R.makeScale(1, breathe, 1)); this.torso.setMatrixAt(i, M);
    M.copy(B).multiply(T.makeTranslation(NECK)).multiply(R.makeRotationFromEuler(E.set(s.look.y, s.look.x, Math.sin(t * 1.3 + i) * 0.15, 'YXZ')));
    this.head.setMatrixAt(i, M);
    const ph = s.ph;
    for (let k = 0; k < 4; k++) {
      const [hx, hy, hz, kind] = HIPS[k];
      const front = kind === 'f';
      let a;
      if (pose === 'sit') a = front ? 0.45 : -1.35;
      else if (pose === 'forage') a = front ? 0.2 + (k === 0 ? Math.sin(t * 9 + i) * 0.15 : 0) : -0.5;
      else if (pose === 'leap') a = front ? -1.25 : 1.15;
      else if (pose === 'walk') a = front ? Math.sin(ph) * 0.8 : Math.sin(ph + Math.PI * 0.85) * 0.95; // galope em pares
      else a = Math.sin(ph + (k === 0 || k === 3 ? 0 : Math.PI)) * 0.7 + (front ? -0.5 : 0.3);      // escalada em diagonal
      M.copy(B).multiply(T.makeTranslation(hx, hy, hz)).multiply(R.makeRotationFromEuler(E.set(a, 0, (hx > 0 ? -1 : 1) * (pose === 'up' || pose === 'down' ? 0.5 : 0.08), 'XYZ')));
      this.legs[k].setMatrixAt(i, M);
    }
    M.copy(B).multiply(T.makeTranslation(TAIL0));
    for (let k = 0; k < 4; k++) {
      const sway = Math.sin(t * 1.7 + s.sway + k * 0.7) * (0.08 + k * 0.06);
      M.multiply(R.makeRotationFromEuler(E.set(s.tail[k], sway, 0, 'YXZ')));
      this.tail[k].setMatrixAt(i, M);
      M.multiply(T.makeTranslation(0, 0, -TAIL_L));
    }
  }
}
