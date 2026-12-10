import * as THREE from 'three';
import { rng } from './data.js';
import { createHuman, poseHuman, makeBikeMesh, attachBackpack, attachHelmet, Ragdoll, blendFrom } from './human.js';

// Visitantes do parque com perfis temáticos:
//  • corredores com roupa de treino (regata/camiseta esportiva, shorts ou legging, meião e tênis colorido)
//  • ciclistas com capacete pedalando pelos caminhos
//  • alunos com uniforme e mochila indo para a escola (seguem a rede de caminhos até o portão)
//  • visitantes caminhando e idosos passeando devagar
// Todos têm esqueleto próprio, pés travados no chão e podem ser derrubados (ragdoll) se o jogador trombar correndo.

const SKINS = [0x5a3620, 0x6b4226, 0x8d5524, 0xa86b3c, 0xc68642, 0xd8a06c, 0xe8bc8f, 0xe6c3a0];
const HAIR = [0x120c08, 0x1a120d, 0x2a1d15, 0x3b2a1e, 0x5a3c25, 0x8a6a45, 0xb89a6a];
const CASUAL_TOP = [0xf2f2f2, 0x1f4e79, 0xb03a2e, 0xe8c547, 0x2e7d4f, 0x6c3483, 0x2c3e50, 0xd35400, 0x17a589, 0xe6a0c4, 0x95a5a6, 0x7b8d5c, 0xc9b28f];
const CASUAL_BOTTOM = [0x2f4a6d, 0x3d5a80, 0x22314a, 0x1b1b1b, 0x6b5b45, 0xb5a58a, 0x55595e, 0x7a8a99];
const SPORT_TOP = [0xff3d6b, 0x00b4d8, 0xb5e61d, 0xffd166, 0x7b2cbf, 0x1b1b1b, 0xffffff, 0xff7f11, 0x06d6a0];
const SPORT_BOTTOM = [0x111111, 0x1b1b1b, 0x22314a, 0x2b2d42, 0x3a3a3a];
const SPORT_SHOE = [0xff6b35, 0x4cc9f0, 0xf1f1f1, 0x80ed99, 0xff4d6d, 0x222222];
const BAGS = [0xc0392b, 0x2471a3, 0x7d3c98, 0x229954, 0xf39c12, 0x1b1b1b, 0xe91e63];

export class People {
  constructor(scene, paths, groundAt, count = 100, opts = {}) {
    const r = rng(99);
    this.r = r; this.scene = scene; this.groundAt = groundAt;
    this.collider = opts.collider; this.ground = opts.ground;
    const N = paths.nodes.length;
    this.nodes = paths.nodes.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.adj = Array.from({ length: N }, () => []);
    for (const [a, b] of paths.edges) { this.adj[a].push(b); this.adj[b].push(a); }
    this.yCache = new Float32Array(N).fill(NaN);
    const valid = []; for (let i = 0; i < N; i++) if (this.adj[i].length) valid.push(i);
    this.valid = valid;
    // rota até a escola: busca em largura a partir do nó mais próximo do portão
    this.gate = opts.school ? new THREE.Vector3(opts.school[0], 0, opts.school[1]) : null;
    this.next = null;
    if (this.gate) {
      let g0 = -1, gd = 1e9;
      for (const i of valid) { const d = Math.hypot(this.nodes[i].x - this.gate.x, this.nodes[i].z - this.gate.z); if (d < gd) { gd = d; g0 = i; } }
      this.goal = g0; this.goalDist = gd; this.next = new Int32Array(N).fill(-1); this.next[g0] = g0;
      const q = [g0];
      while (q.length) { const a = q.shift(); for (const b of this.adj[a]) if (this.next[b] < 0) { this.next[b] = a; q.push(b); } }
    }

    const kinds = [];
    for (let i = 0; i < count; i++) {
      const u = r();
      kinds.push(u < 0.2 ? 'runner' : u < 0.33 ? 'cyclist' : u < 0.53 && this.gate ? 'student' : u < 0.6 ? 'elder' : 'walker');
    }
    const pick = (a) => a[Math.floor(r() * a.length)];
    this.agents = [];
    for (let i = 0; i < count; i++) {
      const kind = kinds[i];
      const fem = r() < 0.5;
      let variant, pal, speed;
      const skin = pick(SKINS), hair = pick(HAIR);
      if (kind === 'runner') {
        variant = fem ? (r() < 0.7 ? 'fp' : 'fb') : (r() < 0.5 ? 'mb' : 'm');
        pal = { skin, hair, top: pick(SPORT_TOP), bottom: pick(SPORT_BOTTOM), shoe: pick(SPORT_SHOE), sole: 0xf4f4f4, sock: 0xf4f4f4, sockOn: 1,
          sleeve: r() < 0.5 ? 0 : 1, legs: fem && r() < 0.6 ? 2 : 0, stripe: pick(SPORT_TOP) };
        speed = 2.7 + r() * 1.1;
      } else if (kind === 'cyclist') {
        variant = fem ? 'fp' : (r() < 0.5 ? 'm' : 'mb');
        pal = { skin, hair, top: pick(SPORT_TOP), bottom: pick(SPORT_BOTTOM), shoe: pick(SPORT_SHOE), sockOn: 1, sleeve: 1, legs: r() < 0.5 ? 1 : 0, stripe: pick(SPORT_TOP) };
        speed = 3.8 + r() * 1.8;
      } else if (kind === 'student') {
        variant = fem ? (r() < 0.5 ? 'fp_kid' : 'f_kid') : (r() < 0.5 ? 'm_kid' : 'mb_kid');
        pal = { skin, hair, top: 0xf3f3ef, bottom: r() < 0.7 ? 0x1e2a4a : 0x2f4a6d, shoe: r() < 0.5 ? 0x1b1b1b : 0xf1f1f1, sole: 0xeeeeee, sleeve: 1, legs: r() < 0.65 ? 2 : 1, stripe: 0x1e4fa0, sockOn: 1 };
        speed = 1.15 + r() * 0.35;
      } else if (kind === 'elder') {
        variant = fem ? 'fb' : 'mb';
        pal = { skin, hair: r() < 0.7 ? 0xb8b4ad : 0x8c8780, top: pick(CASUAL_TOP), bottom: pick(CASUAL_BOTTOM), shoe: r() < 0.5 ? 0x4a3628 : 0xdddddd, sleeve: r() < 0.4 ? 2 : 1, legs: 2 };
        speed = 0.75 + r() * 0.25;
      } else {
        variant = fem ? pick(['f', 'fp', 'fb']) : pick(['m', 'mb']);
        pal = { skin, hair, top: pick(CASUAL_TOP), bottom: pick(CASUAL_BOTTOM), shoe: pick([0xf1f1f1, 0x1b1b1b, 0x6b4a32, 0x3a5a8a]), sleeve: r() < 0.15 ? 2 : r() < 0.15 ? 0 : 1, legs: r() < 0.35 ? 1 : 2 };
        speed = 1.05 + r() * 0.45;
      }
      const rig = createHuman(variant, pal);
      const root = new THREE.Group(); root.add(rig.mesh); scene.add(root);
      let bike = null;
      if (kind === 'cyclist') { bike = makeBikeMesh(pick([0xd9772f, 0x2a6f97, 0xc1121f, 0x2b9348, 0x222222, 0xe9c46a])); root.add(bike); attachHelmet(rig, pick([0xffffff, 0xff3d6b, 0x00b4d8, 0x111111, 0xffd166])); }
      if (kind === 'student') attachBackpack(rig, pick(BAGS));
      const a = valid[Math.floor(r() * valid.length)];
      const nb = this.adj[a];
      this.agents.push({
        kind, rig, root, bike, speed, a, b: nb[Math.floor(r() * nb.length)], t: r(), phase: r() * 6.28, pedal: r() * 6.28,
        yaw: 0, side: (r() - 0.5) * (kind === 'cyclist' ? 0.6 : 1.2), pause: 0, y: NaN, push: new THREE.Vector2(), x: undefined, z: undefined,
        rd: null, rec: 0, snap: null, toGate: 0, vis: true, turn: 0,
      });
    }
    this.frame = 0;
  }

  nodeY(i) {
    if (Number.isNaN(this.yCache[i])) { const n = this.nodes[i]; this.yCache[i] = this.groundAt(n.x, n.z, Math.max(0, this.groundAt(n.x, n.z, -50)) + 1.6); }
    return this.yCache[i];
  }
  // altura do piso logo abaixo do visitante: raio curto a partir da altura atual (nunca "pula" para coberturas)
  floorAt(x, z, yRef) {
    const y = this.groundAt(x, z, yRef + 1.2);
    return y > yRef + 0.6 || y < yRef - 2.5 ? yRef : y;
  }
  near(x, z, r) {
    const out = [];
    for (const ag of this.agents) if (ag.x !== undefined && Math.abs(ag.x - x) < r && Math.abs(ag.z - z) < r) out.push(ag);
    return out;
  }
  nextNode(ag) {
    if (ag.kind === 'student' && this.next && this.next[ag.b] >= 0) return this.next[ag.b] === ag.b ? -2 : this.next[ag.b];
    const nb = this.adj[ag.b].filter((n) => n !== ag.a);
    return nb.length ? nb[Math.floor(this.r() * nb.length)] : ag.a;
  }
  respawn(ag, camPos) {
    // o aluno que entrou na escola volta a "chegar" por outro ponto do parque, longe da câmera
    for (let k = 0; k < 30; k++) {
      const a = this.valid[Math.floor(this.r() * this.valid.length)];
      if (this.nodes[a].distanceTo(camPos) > 90 || k === 29) { ag.a = a; const nb = this.adj[a]; ag.b = nb[Math.floor(this.r() * nb.length)]; break; }
    }
    ag.t = 0; ag.toGate = 0; ag.y = NaN; ag.push.set(0, 0);
  }

  knock(ag, vel) {
    if (ag.rd?.active || !this.collider) return;
    ag.rd ??= new Ragdoll(ag.rig, this.collider, this.ground);
    ag.root.updateMatrixWorld(true);
    ag.rd.start(vel);
    ag.rec = 0;
  }

  update(dt, camPos, t, player) {
    this.frame++;
    const P = new THREE.Vector3();
    const playerPos = player?.pos, pSpeed = player ? Math.hypot(player.vel.x, player.vel.z) : 0;
    this.agents.forEach((ag, i) => {
      // ---------------- ragdoll e levantar
      if (ag.rd?.active) {
        if (ag.rd.step(dt)) {
          ag.rd.active = false; ag.snap = ag.rd.snapshot(); ag.rec = 1;
          const pel = ag.rd.pelvis().clone();
          if (ag.toGate > 0) P.lerpVectors(ag.gateFrom, this.gate, ag.toGate); else P.lerpVectors(this.nodes[ag.a], this.nodes[ag.b], ag.t);
          ag.push.set(pel.x - P.x, pel.z - P.z);
          ag.root.position.set(pel.x, ag.root.position.y, pel.z);
          ag.root.updateMatrixWorld(true);
          ag.snap.hp.copy(ag.rig.mesh.worldToLocal(pel.clone()));
        }
        ag.x = ag.rd.pelvis().x; ag.z = ag.rd.pelvis().z;
        return;
      }
      const moving = ag.pause <= 0 && ag.rec <= 0;
      if (ag.pause > 0) ag.pause -= dt;
      const sp = moving ? ag.speed : 0;
      if (ag.toGate > 0) {
        // último trecho: do caminho até o portão da escola
        ag.toGate = Math.min(1, ag.toGate + (sp * dt) / Math.max(1, ag.gateLen));
        if (ag.toGate >= 1) { this.respawn(ag, camPos); return; }
        P.lerpVectors(ag.gateFrom, this.gate, ag.toGate);
      } else {
        const len = Math.max(0.05, this.nodes[ag.a].distanceTo(this.nodes[ag.b]));
        ag.t += (sp * dt) / len;
        while (ag.t >= 1) {
          ag.t -= 1;
          const nx = this.nextNode(ag);
          if (nx === -2) { ag.toGate = 1e-4; ag.gateFrom = this.nodes[ag.b].clone(); ag.gateLen = ag.gateFrom.distanceTo(this.gate); ag.t = 0; break; }
          ag.a = ag.b; ag.b = nx;
          if (ag.kind === 'walker' && this.r() < 0.006) ag.pause = 2 + this.r() * 6;
          if (ag.kind === 'elder' && this.r() < 0.01) ag.pause = 3 + this.r() * 8;
        }
        if (ag.toGate > 0) P.copy(ag.gateFrom);
        else P.lerpVectors(this.nodes[ag.a], this.nodes[ag.b], ag.t);
      }
      const A2 = ag.toGate > 0 ? ag.gateFrom : this.nodes[ag.a], B2 = ag.toGate > 0 ? this.gate : this.nodes[ag.b];
      const dx = B2.x - A2.x, dz = B2.z - A2.z; const l = Math.hypot(dx, dz) || 1;
      P.x += (-dz / l) * ag.side; P.z += (dx / l) * ag.side;
      // jogador: desvia, é empurrado — ou derruba o visitante se vier correndo/de bicicleta
      if (playerPos) {
        const ex = P.x + ag.push.x - playerPos.x, ez = P.z + ag.push.y - playerPos.z, ed = Math.hypot(ex, ez);
        const dy = Math.abs(playerPos.y - 1.35 - (ag.y || 0));
        if (ed < 0.65 && dy < 1.2 && pSpeed > 4.6 && !player.ragdoll?.active) {
          const v = new THREE.Vector3(player.vel.x * 0.75 + (ex / (ed || 1)) * 1.5, 2.2 + pSpeed * 0.12, player.vel.z * 0.75 + (ez / (ed || 1)) * 1.5);
          ag.root.position.set(P.x + ag.push.x, ag.y || 0, P.z + ag.push.y);
          this.knock(ag, v); player.vel.multiplyScalar(0.55);
          this.onKnock?.(ag);
          return;
        }
        if (ed < 1.1 && dy < 1.5) { const k = (1.1 - ed) / Math.max(ed, 0.05); ag.push.x += ex * k * 0.5; ag.push.y += ez * k * 0.5; }
      }
      ag.push.multiplyScalar(Math.max(0, 1 - dt * 0.5));
      P.x += ag.push.x; P.z += ag.push.y;
      const yLin = ag.toGate > 0 ? this.nodeY(ag.b) : this.nodeY(ag.a) * (1 - ag.t) + this.nodeY(ag.b) * ag.t;
      if (Number.isNaN(ag.y)) ag.y = yLin;
      const d2 = camPos.distanceToSquared(P);
      const near = d2 < 90 * 90;
      if (near && (this.frame + i) % 2 === 0) {
        const yf = this.floorAt(P.x, P.z, ag.y);
        ag.y += (yf - ag.y) * Math.min(1, dt * 12);
      } else if (!near) ag.y += (yLin - ag.y) * Math.min(1, dt * 2);
      P.y = ag.y;
      ag.x = P.x; ag.z = P.z;
      const yaw = Math.atan2(dx, dz);
      let dyaw = yaw - ag.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      ag.yaw += dyaw * Math.min(1, dt * (ag.kind === 'cyclist' ? 3 : 6));
      ag.turn += (THREE.MathUtils.clamp(dyaw * 2, -1, 1) - ag.turn) * Math.min(1, dt * 4);
      ag.root.position.copy(P); ag.root.rotation.set(0, ag.yaw, ag.kind === 'cyclist' ? -ag.turn * 0.25 : 0);

      // ---------------- visibilidade e animação por distância
      const vis = d2 < 120 * 120;
      if (vis !== ag.vis) { ag.root.visible = vis; ag.vis = vis; }
      if (!vis) return;
      ag.rig.mesh.castShadow = d2 < 45 * 45;
      if (d2 > 50 * 50 && (this.frame + i) % 2) return;
      const v = moving ? ag.speed : 0;
      if (ag.kind === 'cyclist') {
        ag.pedal += (v / 2.1) * 2.6 * dt;
        for (const w of ag.bike.userData.wheels) w.rotation.x += (v / 0.34) * dt;
        poseHuman(ag.rig, { mode: 'bike', pedal: ag.pedal, t, turn: ag.turn });
      } else {
        const cyc = 0.8 + 0.55 * v; // comprimento do ciclo de passada (m)
        ag.phase += ((Math.PI * 2 * v) / cyc) * dt;
        poseHuman(ag.rig, { mode: v > 0.05 ? 'move' : 'idle', phase: ag.phase, speed: v, t, turn: ag.turn, look: 0 });
      }
      if (ag.rec > 0) { ag.rec -= dt / 0.9; blendFrom(ag.rig, ag.snap, THREE.MathUtils.smoothstep(1 - Math.max(0, ag.rec), 0, 1)); }
    });
  }
}
