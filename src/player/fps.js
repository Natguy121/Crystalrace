// First-person controller. Collides with the cave field and with simple
// circular colliders around props (shops, lectern, cart, gate).
import * as THREE from 'three';
import { caveField, caveNormal, groundBelow } from '../world/cave.js';
import { input } from '../core/input.js';

const RADIUS = 0.36;
const EYE = 1.62;
const tmp = new THREE.Vector3();
const nrm = new THREE.Vector3();

export class FPSController {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.colliders = []; // { x, z, r, y0?, y1? } (y range optional)
    this.colliderSets = new Map(); // name -> extra collider lists (world scenery, landmarks...)
    this.platforms = []; // { x, y, z, r } discs you can stand on
    this.waterAt = null; // (x, z) -> water surface height or NaN
    this.inWater = false;
    this.headUnder = false;
    this.active = true;
    this.bob = 0;
    this.speedFactor = 0;
    this.shake = 0;
    this.shakeOffset = new THREE.Vector3();
    this.landed = 0;
    this.sensitivity = 1;
    this.stepTimer = 0;
    this.onStep = null;
  }

  place(p, yaw = 0) {
    this.pos.copy(p);
    this.pos.y = groundBelow(p.x, p.y + 2, p.z);
    this.yaw = yaw;
    this.pitch = 0;
    this.vel.set(0, 0, 0);
  }

  addShake(a) { this.shake = Math.min(1.2, this.shake + a); }

  update(dt, reduceShake = false) {
    if (this.active) {
      const [mx, my] = input.consumeMouse();
      const s = 0.0022 * this.sensitivity;
      this.yaw -= mx * s;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - my * s));
      // Arrow keys look around too (useful where pointer lock is unavailable).
      const turn = (input.down('ArrowLeft') ? 1 : 0) - (input.down('ArrowRight') ? 1 : 0);
      const tilt = (input.down('ArrowUp') ? 1 : 0) - (input.down('ArrowDown') ? 1 : 0);
      this.yaw += turn * dt * 2.2 * this.sensitivity;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + tilt * dt * 1.6 * this.sensitivity));
      let fwd = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
      let side = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
      const st = input.stick, stickLen = Math.hypot(st.x, st.y);
      if (stickLen > 0.15) { fwd = -st.y; side = st.x; }
      const sprint = input.down('ShiftLeft') || input.down('ShiftRight') || stickLen > 0.95;
      const speed = (sprint ? 7.2 : 4.3) * (this.inWater ? 0.6 : 1) * (this.speedMult ? this.speedMult() : 1);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      let wx = -sin * fwd + cos * side, wz = -cos * fwd - sin * side;
      const l = Math.hypot(wx, wz);
      if (l > 1) { wx /= l; wz /= l; }
      const accel = this.onGround || this.inWater ? 14 : 3;
      this.vel.x += (wx * speed - this.vel.x) * Math.min(1, accel * dt);
      this.vel.z += (wz * speed - this.vel.z) * Math.min(1, accel * dt);
      if (this.inWater) { if (input.down('Space')) this.vel.y += 14 * dt; }
      else if (this.onGround && input.down('Space')) { this.vel.y = 5.4; this.onGround = false; }
      this.speedFactor = Math.hypot(this.vel.x, this.vel.z) / 7.2;
    } else {
      input.consumeMouse();
      this.vel.x *= 0.8; this.vel.z *= 0.8;
    }
    // Water: float, sink slowly, heavy drag.
    const ws = this.waterAt ? this.waterAt(this.pos.x, this.pos.z) : NaN;
    this.inWater = Number.isFinite(ws) && this.pos.y < ws - 0.6;
    this.headUnder = Number.isFinite(ws) && this.pos.y + EYE < ws;
    if (this.inWater) { this.vel.y -= 3 * dt; this.vel.y *= Math.max(0, 1 - dt * 2.5); this.vel.y = Math.min(this.vel.y, 3.2); }
    else this.vel.y -= 16 * dt;
    // Integrate in sub-steps for stable collisions.
    const steps = Math.ceil(Math.max(1, this.vel.length() * dt / 0.15));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h);

    // Head bob and footsteps.
    if (this.onGround && this.speedFactor > 0.1) {
      this.bob += dt * (6 + this.speedFactor * 6);
      this.stepTimer -= dt * (1 + this.speedFactor);
      if (this.stepTimer <= 0) { this.stepTimer = 0.42; if (this.onStep) this.onStep(this.pos, this.speedFactor); }
    } else this.bob += (Math.round(this.bob / Math.PI) * Math.PI - this.bob) * Math.min(1, dt * 6);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sh = reduceShake ? this.shake * 0.2 : this.shake;
    this.shakeOffset.set((Math.random() - 0.5) * sh * 0.08, (Math.random() - 0.5) * sh * 0.08, 0);
    this.landed = Math.max(0, this.landed - dt * 4);
  }

  step(h) {
    this.pos.x += this.vel.x * h;
    this.pos.z += this.vel.z * h;
    this.pos.y += this.vel.y * h;
    // Push out of rock at several heights along the body.
    for (const yo of [0.45, 1.0, 1.55]) {
      const px = this.pos.x, py = this.pos.y + yo, pz = this.pos.z;
      const d = caveField(px, py, pz);
      if (d < RADIUS) {
        caveNormal(px, py, pz, nrm);
        if (yo > 1.2 && nrm.y < -0.5 && this.vel.y > 0) this.vel.y = 0;
        // Mostly horizontal push so walls never launch you upward.
        nrm.y *= yo < 0.6 ? 0 : 0.3;
        nrm.normalize();
        const push = RADIUS - d;
        this.pos.x += nrm.x * push;
        this.pos.z += nrm.z * push;
        const vn = this.vel.x * nrm.x + this.vel.z * nrm.z;
        if (vn < 0) { this.vel.x -= nrm.x * vn; this.vel.z -= nrm.z * vn; }
      }
    }
    const push = (list) => {
      for (const c of list) {
        if (c.y0 !== undefined && (this.pos.y + 1.7 < c.y0 || this.pos.y > c.y1)) continue;
        const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
        const d = Math.hypot(dx, dz), m = c.r + RADIUS;
        if (d < m && d > 1e-4) { this.pos.x = c.x + (dx / d) * m; this.pos.z = c.z + (dz / d) * m; }
      }
    };
    push(this.colliders);
    for (const list of this.colliderSets.values()) push(list);
    let g = groundBelow(this.pos.x, this.pos.y + 0.55, this.pos.z, 4);
    if (!Number.isFinite(g)) g = groundBelow(this.pos.x, this.pos.y + 0.55, this.pos.z, 90);
    // Platforms you can land on.
    for (const p of this.platforms) {
      if (Math.hypot(this.pos.x - p.x, this.pos.z - p.z) > p.r + 0.15) continue;
      if (this.pos.y >= p.y - 0.35 && (!Number.isFinite(g) || p.y > g)) g = p.y;
    }
    if (this.pos.y <= g + 0.01 && this.vel.y <= 0) {
      if (!this.onGround && this.vel.y < -6) this.landed = 1;
      this.pos.y = g;
      this.vel.y = 0;
      this.onGround = true;
    } else if (this.pos.y > g + 0.12) {
      this.onGround = false;
    }
    if (!Number.isFinite(g) || this.pos.y < -70) this.place(new THREE.Vector3(0, 0, 9));
  }

  applyToCamera() {
    const bobY = Math.sin(this.bob * 2) * 0.035 * Math.min(1, this.speedFactor * 1.5);
    const bobX = Math.cos(this.bob) * 0.025 * Math.min(1, this.speedFactor * 1.5);
    this.camera.position.set(this.pos.x, this.pos.y + EYE + bobY - this.landed * 0.08, this.pos.z);
    tmp.set(bobX, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    this.camera.position.add(tmp).add(this.shakeOffset);
    this.camera.rotation.set(this.pitch + this.shakeOffset.y * 0.3, this.yaw, this.shakeOffset.x * 0.3, 'YXZ');
  }

  eye(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + EYE, this.pos.z); }
  forward(out = new THREE.Vector3()) { return out.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')); }
}
