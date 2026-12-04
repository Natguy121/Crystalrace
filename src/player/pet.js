// The equipped pet follows the player around the mine, kicks up dust as it
// walks, chirps now and then and jumps for joy at rare finds.
import * as THREE from 'three';
import { buildPet } from '../models/pets.js';
import { groundBelow, caveField } from '../world/cave.js';
import { audio } from '../audio/audio.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class PetFollower {
  constructor(scene, smoke, sparks) {
    this.scene = scene;
    this.smoke = smoke;
    this.sparks = sparks;
    this.rig = null;
    this.id = null;
    this.pos = V();
    this.vel = V();
    this.yaw = 0;
    this.voiceT = 6;
    this.stepT = 0;
    this.visible = true;
    this.t = 0;
  }

  set(id, nearPos = null, yaw = 0) {
    if (this.rig) {
      this.scene.remove(this.rig.group);
      this.rig.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      this.rig = null;
    }
    this.id = id;
    if (!id) return;
    this.rig = buildPet(id);
    this.rig.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    this.scene.add(this.rig.group);
    if (nearPos) this.place(nearPos, yaw);
  }

  place(p, yaw = 0) {
    const off = V(0.9, 0, 0.8).applyAxisAngle(V(0, 1, 0), yaw);
    this.pos.copy(p).add(off);
    const g = groundBelow(this.pos.x, this.pos.y + 1.5, this.pos.z, 6);
    if (Number.isFinite(g)) this.pos.y = g;
    this.yaw = yaw;
    if (this.rig) this.rig.group.position.copy(this.pos);
  }

  /** A little celebration: jump, spin and a happy sound. */
  react(strength = 1) {
    if (!this.rig) return;
    this.rig.react();
    audio.petVoice(this.id, this.pos);
    if (strength > 1) this.sparks.burst(this.pos.clone().add(V(0, this.rig.height * 1.5, 0)), 30, { speed: 1.5, up: 1.5, gravity: 3, size: 0.05, life: 0.9, color: () => [3, 2.4, 1] });
  }

  setVisible(v) { this.visible = v; if (this.rig) this.rig.group.visible = v; }

  update(dt, player) {
    if (!this.rig) return;
    this.t += dt;
    const flying = this.rig.flying;
    // Walk alongside, ahead and to the left, so it stays in view (the pickaxe is on the right).
    const target = player.pos.clone().add(V(-1.2, 0, -2.4).applyAxisAngle(V(0, 1, 0), player.yaw));
    if (caveField(target.x, target.y + 0.9, target.z) < 0.35) target.copy(player.pos).add(V(0.9, 0, 0.9).applyAxisAngle(V(0, 1, 0), player.yaw));
    const to = target.clone().sub(this.pos);
    to.y = 0;
    const dist = to.length();
    if (dist > 14) { this.teleport(target); return; }
    const want = dist > 0.35 ? Math.min(8.5, (dist - 0.3) * 3.2) : 0;
    const dir = dist > 1e-3 ? to.divideScalar(dist) : V();
    this.vel.x += (dir.x * want - this.vel.x) * Math.min(1, dt * 6);
    this.vel.z += (dir.z * want - this.vel.z) * Math.min(1, dt * 6);
    const next = this.pos.clone().addScaledVector(this.vel, dt);
    // Stay out of the rock.
    if (caveField(next.x, next.y + 0.3, next.z) > 0.15 || flying) this.pos.copy(next);
    else this.vel.multiplyScalar(0.3);
    const g = groundBelow(this.pos.x, this.pos.y + 1.2, this.pos.z, 8);
    const groundY = Number.isFinite(g) ? g : this.pos.y;
    const desiredY = flying ? groundY + 1.25 + Math.sin(this.t * 1.7) * 0.1 : groundY;
    this.pos.y += (desiredY - this.pos.y) * Math.min(1, dt * (flying ? 3 : 12));
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const moving = speed > 0.25;
    // Face the way it walks, or the player when idle.
    let face;
    if (moving) face = Math.atan2(this.vel.x, this.vel.z);
    else { const p = player.pos.clone().sub(this.pos); face = Math.atan2(p.x, p.z); }
    let d = face - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * (moving ? 8 : 2.5));
    this.rig.group.position.copy(this.pos);
    this.rig.group.rotation.y = this.yaw;
    this.rig.update(dt, { moving, speed: Math.min(2.2, speed / 2.2), flying });
    // Dust from its feet.
    if (moving && !flying) {
      this.stepT -= dt * speed;
      if (this.stepT <= 0) {
        this.stepT = 0.5;
        this.smoke.burst(this.pos.clone().add(V(0, 0.03, 0)), 2, { speed: 0.25, up: 0.15, size: 0.12 + this.rig.height * 0.4, life: 0.9, grow: 1.6, drag: 2.5, color: [0.42, 0.38, 0.34], alpha: 0.28 });
      }
    }
    this.voiceT -= dt;
    if (this.voiceT <= 0) {
      this.voiceT = 9 + Math.random() * 14;
      if (player.pos.distanceTo(this.pos) < 10) audio.petVoice(this.id, this.pos);
    }
  }

  teleport(p) {
    this.smoke.burst(this.pos.clone().add(V(0, 0.2, 0)), 10, { speed: 0.8, size: 0.3, life: 0.8, grow: 2, drag: 2, color: [0.45, 0.4, 0.38], alpha: 0.4 });
    this.pos.copy(p);
    const g = groundBelow(p.x, p.y + 1.5, p.z, 6);
    if (Number.isFinite(g)) this.pos.y = g;
    this.vel.set(0, 0, 0);
    this.smoke.burst(this.pos.clone().add(V(0, 0.2, 0)), 10, { speed: 0.8, size: 0.3, life: 0.8, grow: 2, drag: 2, color: [0.45, 0.4, 0.38], alpha: 0.4 });
  }
}
