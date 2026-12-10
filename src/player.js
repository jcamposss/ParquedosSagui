import * as THREE from 'three';
import { createHuman, poseHuman, makeBikeMesh, Ragdoll, blendFrom } from './human.js';

// Personagem (cápsula com colisão BVH), animação procedural, bicicleta e câmeras.
const UP = new THREE.Vector3(0, 1, 0);

export class Player {
  constructor(scene, camera, collider, ground, dom) {
    this.scene = scene; this.camera = camera; this.collider = collider; this.ground = ground; this.dom = dom;
    this.radius = 0.35;
    this.segment = new THREE.Line3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1.0, 0));
    this.pos = new THREE.Vector3();          // topo da cápsula (centro da esfera superior)
    this.vel = new THREE.Vector3();
    this.onGround = false;
    this.yaw = 0; this.pitch = -0.15; this.bodyYaw = 0;
    this.camMode = 0;                         // 0: 3ª pessoa, 1: 1ª pessoa, 2: aérea
    this.camDist = 4.6;
    this.phase = 0; this.amp = 0; this.speed = 0;
    this.biking = false; this.bikeSpeed = 0; this.bikeLean = 0;
    this.keys = {};
    this.rig = createHuman('m', { skin: 0xc68642, hair: 0x1a120d, top: 0xd9772f, bottom: 0x34465a, shoe: 0xf1f1f1, sole: 0xffffff, sleeve: 1, legs: 2, stripe: 0x34465a });
    this.model = this.rig.mesh; this.model.frustumCulled = false;
    this.ragdoll = new Ragdoll(this.rig, collider, ground);
    this.rec = 0; this.snap = null; this.lastYaw = 0; this.turn = 0; this.airVy = 0;
    this.bike = makeBikeMesh();
    this.bike.visible = false;
    this.avatar = new THREE.Group(); this.avatar.add(this.model, this.bike);
    scene.add(this.avatar);
    this.camPos = new THREE.Vector3();
    this.tmp = { box: new THREE.Box3(), seg: new THREE.Line3(), v: new THREE.Vector3(), v2: new THREE.Vector3(), tri: new THREE.Vector3(), cap: new THREE.Vector3(), ray: new THREE.Raycaster() };
    this.tmp.ray.firstHitOnly = true;
    this.bindInput();
  }

  bindInput() {
    addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    this.dom.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.dom) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = Math.max(-1.35, Math.min(1.2, this.pitch - e.movementY * 0.0022));
    });
    this.dom.addEventListener('wheel', (e) => { this.camDist = Math.max(2.2, Math.min(14, this.camDist * (1 + Math.sign(e.deltaY) * 0.1))); }, { passive: true });
    // toque: um dedo arrastando olha, dois dedos em pinça aproximam/afastam a câmera
    this.touchMove = { x: 0, y: 0 }; this.touchRun = false;
    const tp = new Map(); let pinch = 0;
    this.dom.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; tp.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
    this.dom.addEventListener('pointermove', (e) => {
      const last = tp.get(e.pointerId); if (!last) return;
      if (tp.size === 1) {
        this.yaw -= (e.clientX - last[0]) * 0.0055; this.pitch = Math.max(-1.35, Math.min(1.2, this.pitch - (e.clientY - last[1]) * 0.0045));
      }
      tp.set(e.pointerId, [e.clientX, e.clientY]);
      if (tp.size === 2) {
        const [a, b] = [...tp.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this.camDist = Math.max(2.2, Math.min(14, this.camDist * pinch / d));
        pinch = d;
      }
    });
    const tEnd = (e) => { tp.delete(e.pointerId); pinch = 0; };
    this.dom.addEventListener('pointerup', tEnd); this.dom.addEventListener('pointercancel', tEnd);
  }

  teleport(x, z, yaw, from = 60) {
    const y = this.groundAt(x, z, from);
    this.pos.set(x, y + 1.0 + this.radius + 0.2, z);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) { this.yaw = yaw; this.bodyYaw = yaw; }
  }

  groundAt(x, z, from = 40) {
    const rc = this.tmp.ray;
    rc.set(new THREE.Vector3(x, from, z), new THREE.Vector3(0, -1, 0)); rc.far = from + 30;
    const hit = rc.intersectObject(this.collider, false)[0];
    const t = this.ground(x, z);
    return hit ? Math.max(hit.point.y, t) : t;
  }

  toggleBike() { this.biking = !this.biking; this.bike.visible = this.biking; this.bikeSpeed = this.speed; }
  cycleCam() { this.camMode = (this.camMode + 1) % 3; }

  // ragdoll: atropelamento, queda de altura, trombada ou tecla Q
  fall(vel) {
    if (this.ragdoll.active) return;
    if (this.biking) this.toggleBike();
    this.avatar.updateMatrixWorld(true);
    this.ragdoll.start(vel ?? this.vel.clone());
    this.vel.set(0, 0, 0);
  }

  update(dt, inputLocked) {
    if (this.ragdoll.active) {
      if (this.ragdoll.step(dt)) {
        // levanta onde caiu
        this.ragdoll.active = false;
        const pel = this.ragdoll.pelvis().clone();
        const f = this.ragdoll.facing(); f.y = 0;
        const snap = this.ragdoll.snapshot();
        const gy = this.groundAt(pel.x, pel.z, pel.y + 1.0);
        this.pos.set(pel.x, gy + 1.0 + this.radius + 0.02, pel.z);
        this.avatar.position.set(pel.x, gy, pel.z);
        this.avatar.updateMatrixWorld(true);
        snap.hp.copy(this.model.worldToLocal(pel.clone()));
        this.snap = snap; this.rec = 1;
      }
      const pel = this.ragdoll.pelvis();
      this.camTarget = pel;
      this.updateCamera(dt);
      return;
    }
    this.camTarget = null;
    if (this.rec > 0) inputLocked = true;
    const k = inputLocked ? {} : this.keys;
    let fwd = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    let str = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const tm = this.touchMove, tmag = Math.hypot(tm.x, tm.y);
    if (!inputLocked && tmag > 0) { fwd = -tm.y; str = tm.x; }
    // joystick: empurrar até a borda corre; botão "correr" trava a corrida
    const run = k.ShiftLeft || k.ShiftRight || (!inputLocked && (this.touchRun || tmag > 0.93));
    // direção relativa à câmera
    const camF = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const camR = new THREE.Vector3(-camF.z, 0, camF.x);
    const want = new THREE.Vector3().addScaledVector(camF, fwd).addScaledVector(camR, str);
    let moveSpeed = 0;
    if (this.biking) {
      // bicicleta: acelera com W, freia com S, vira suavemente na direção desejada
      const target = fwd > 0.2 ? (run ? 9.5 : 6.5) : 0;
      this.bikeSpeed += ((fwd < -0.2 ? -2 : target) - this.bikeSpeed) * Math.min(1, dt * (fwd < -0.2 ? 2.5 : 0.9));
      this.bikeSpeed = Math.max(0, this.bikeSpeed);
      let turn = 0;
      if (want.lengthSq() > 0.01 && this.bikeSpeed > 0.3) {
        const desired = Math.atan2(-want.x, -want.z);
        let d = desired - this.bodyYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        turn = THREE.MathUtils.clamp(d, -1, 1) * Math.min(2.2, 1.2 + 4 / (this.bikeSpeed + 1));
        this.bodyYaw += turn * dt;
      } else if (str !== 0 && this.bikeSpeed > 0.3) { turn = -str * 1.6; this.bodyYaw += turn * dt; }
      this.bikeLean += (-turn * 0.18 * Math.min(1, this.bikeSpeed / 5) - this.bikeLean) * Math.min(1, dt * 5);
      moveSpeed = this.bikeSpeed;
      const dir = new THREE.Vector3(-Math.sin(this.bodyYaw), 0, -Math.cos(this.bodyYaw));
      this.vel.x = dir.x * moveSpeed; this.vel.z = dir.z * moveSpeed;
    } else {
      if (want.lengthSq() > 1) want.normalize(); // analógico: andar devagar com o joystick pela metade
      const target = run ? 6.2 : 2.6;
      const desiredV = want.clone().multiplyScalar(target);
      const acc = this.onGround ? 12 : 3;
      this.vel.x += (desiredV.x - this.vel.x) * Math.min(1, dt * acc);
      this.vel.z += (desiredV.z - this.vel.z) * Math.min(1, dt * acc);
      if (want.lengthSq() > 0.01) {
        const desired = Math.atan2(-want.x, -want.z);
        let d = desired - this.bodyYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.bodyYaw += d * Math.min(1, dt * 10);
      }
      moveSpeed = Math.hypot(this.vel.x, this.vel.z);
    }
    if (k.KeyQ && !this._qHeld && !this.biking) { this._qHeld = true; const f = new THREE.Vector3(-Math.sin(this.bodyYaw), 0, -Math.cos(this.bodyYaw)); this.fall(this.vel.clone().addScaledVector(f, 2.5).setY(1.5)); return; }
    this._qHeld = !!k.KeyQ;
    if (this.onGround && (k.Space) && !this._jumpHeld) { this.vel.y = this.biking ? 4.2 : 5.2; this.onGround = false; }
    this._jumpHeld = !!k.Space;

    // física em subpassos
    const steps = 4; const h = Math.min(dt, 0.05) / steps;
    const wasAir = !this.onGround, vy0 = this.vel.y;
    if (!this.onGround) this.airVy = Math.min(this.airVy, this.vel.y);
    for (let i = 0; i < steps; i++) this.physics(h);
    // queda de grande altura: cai e rola no chão
    if (wasAir && this.onGround) { const v = this.airVy; this.airVy = 0; if (v < -12.5) { this.fall(new THREE.Vector3(this.vel.x, -2, this.vel.z)); return; } this.landK = Math.min(1, -v / 10); }
    if (this.onGround) this.airVy = 0;
    this.speed = moveSpeed;

    // animação
    let dyaw = this.bodyYaw - this.lastYaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw)); this.lastYaw = this.bodyYaw;
    this.turn += (THREE.MathUtils.clamp((dyaw / Math.max(dt, 1e-3)) * 0.25 * Math.min(1, moveSpeed / 3), -1, 1) - this.turn) * Math.min(1, dt * 6);
    const now = performance.now() / 1000;
    if (this.biking) {
      this.pedal = (this.pedal ?? 0) + (moveSpeed / 2.1) * 2.6 * dt;
      poseHuman(this.rig, { mode: 'bike', pedal: this.pedal, t: now, turn: this.turn });
    } else if (!this.onGround && this.vel.y > 0.5) poseHuman(this.rig, { mode: 'air', t: now });
    else {
      const cyc = 0.8 + 0.55 * moveSpeed;
      this.phase += ((Math.PI * 2 * moveSpeed) / cyc) * dt;
      poseHuman(this.rig, { mode: moveSpeed < 0.1 ? 'idle' : 'move', phase: this.phase, speed: moveSpeed, t: now, turn: -this.turn, look: 0 });
    }
    if (this.rec > 0) { this.rec -= dt / 0.9; blendFrom(this.rig, this.snap, THREE.MathUtils.smoothstep(1 - Math.max(0, this.rec), 0, 1)); }
    const foot = this.pos.y - 1.0 - this.radius;
    this.avatar.position.set(this.pos.x, foot, this.pos.z);
    this.avatar.rotation.set(0, this.bodyYaw + Math.PI, 0);
    this.avatar.rotation.z = 0;
    if (this.biking) {
      this.avatar.rotateZ(this.bikeLean);
      for (const w of this.bike.userData.wheels) w.rotation.x -= (moveSpeed / 0.34) * dt;
    }
    this.model.position.set(0, 0, 0);
    this.model.visible = this.camMode !== 1;
    this.updateCamera(dt);
  }

  physics(dt) {
    if (!this.onGround) this.vel.y -= 22 * dt; else this.vel.y = Math.max(this.vel.y, -1);
    this.pos.addScaledVector(this.vel, dt);
    const { box, seg, v, v2, tri, cap } = this.tmp;
    seg.copy(this.segment); seg.start.add(this.pos); seg.end.add(this.pos);
    box.makeEmpty(); box.expandByPoint(seg.start); box.expandByPoint(seg.end);
    box.min.addScalar(-this.radius); box.max.addScalar(this.radius);
    const r = this.radius;
    this.collider.geometry.boundsTree.shapecast({
      intersectsBounds: (b) => b.intersectsBox(box),
      intersectsTriangle: (t) => {
        const d = t.closestPointToSegment(seg, tri, cap);
        if (d < r) {
          const depth = r - d; const dir = cap.sub(tri).normalize();
          seg.start.addScaledVector(dir, depth); seg.end.addScaledVector(dir, depth);
        }
      },
    });
    v.copy(seg.start);
    const delta = v2.subVectors(v, this.pos);
    let grounded = delta.y > Math.abs(dt * this.vel.y * 0.25);
    const off = Math.max(0, delta.length() - 1e-5);
    delta.normalize().multiplyScalar(off);
    this.pos.add(delta);
    // relevo do entorno (fora do colisor)
    const gy = this.ground(this.pos.x, this.pos.z) + 1.0 + r;
    if (this.pos.y <= gy + 0.02) { this.pos.y = Math.max(this.pos.y, gy); grounded = true; }
    if (this.onCollide) this.onCollide(this.pos, r);
    if (!grounded) { delta.normalize(); this.vel.addScaledVector(delta, -delta.dot(this.vel)); }
    else if (this.vel.y < 0) this.vel.y = 0;
    this.onGround = grounded;
    if (this.pos.y < -30) this.teleport(this.pos.x, this.pos.z);
  }

  updateCamera(dt) {
    const cam = this.camera;
    const head = this.camTarget ? this.camTarget.clone().setY(this.camTarget.y + 0.35)
      : new THREE.Vector3(this.pos.x, this.pos.y - 1.0 - this.radius + (this.biking ? 1.75 : 1.62), this.pos.z);
    if (this.camMode === 1 && !this.camTarget) {
      cam.position.copy(head);
      cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      if (!this.biking && this.speed > 0.1) cam.position.y += Math.sin(this.phase * 2) * 0.025;
      return;
    }
    const dist = this.camMode === 2 ? (this.aerialDist ?? 38) : this.camDist * (this.biking ? 1.2 : 1);
    const pitch = this.camMode === 2 ? Math.min(this.pitch, -0.75) : this.pitch;
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(this.yaw) * Math.cos(pitch));
    const pivot = head.clone(); pivot.y += 0.15;
    // a câmera desvia de obstáculos
    let d = dist;
    if (this.camMode === 0) {
      const rc = this.tmp.ray; rc.set(pivot, dir); rc.far = dist;
      const hit = rc.intersectObject(this.collider, false)[0];
      if (hit) d = Math.max(0.6, hit.distance - 0.3);
    }
    const target = pivot.clone().addScaledVector(dir, d);
    const gy = this.ground(target.x, target.z) + 0.4;
    if (target.y < gy) target.y = gy;
    if (this.camPos.lengthSq() === 0 || this.camPos.distanceTo(target) > 30) this.camPos.copy(target);
    this.camPos.lerp(target, Math.min(1, dt * 14));
    cam.position.copy(this.camPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(pivot.x - Math.sin(this.yaw) * 0.0, pivot.y, pivot.z);
  }
}
