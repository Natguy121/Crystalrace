// Forging cutscene for a new pickaxe: a white-hot bar slides from the forge
// onto the anvil, a spirit hammer strikes it into shape in showers of sparks,
// the head is quenched in a burst of steam, and the finished pickaxe rises
// and flies into the player's hands.
import * as THREE from 'three';
import { buildPickaxe } from '../models/pickaxes.js';
import { metalMaterial, woodMaterial } from '../world/props.js';
import { softSprite } from '../gfx/textures.js';
import { audio } from '../audio/audio.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ease = { inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), out: (t) => 1 - Math.pow(1 - t, 3), in: (t) => t * t * t };
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export class ForgeScene {
  /** ctx: { scene, camera, anchors, sparks, smoke, quality, settings(), post } */
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.group = new THREE.Group();
    ctx.scene.add(this.group);
  }

  play(pickId) {
    const { ctx } = this;
    const A = ctx.anchors;
    this.active = true;
    this.t = 0;
    this.done = false;
    this.pickId = pickId;
    this.startPos = ctx.camera.position.clone();
    this.startQuat = ctx.camera.quaternion.clone();
    this.anvil = A.anvil.clone();
    this.forgeMouth = A.forge.clone();
    this.camAt = A.forgeCam.clone();
    // Axis along the anvil face (local Z of the forge group).
    const q = new THREE.Quaternion();
    A.forgeGroup.getWorldQuaternion(q);
    this.axis = V(0, 0, 1).applyQuaternion(q);
    this.side = V(1, 0, 0).applyQuaternion(q);
    // Hot bar.
    this.barMat = new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: new THREE.Color(1, 0.45, 0.1), emissiveIntensity: 6, roughness: 0.5, metalness: 0.6 });
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.42), this.barMat);
    this.bar.quaternion.copy(q);
    this.bar.position.copy(this.forgeMouth);
    this.group.add(this.bar);
    this.barLight = new THREE.PointLight(0xff7a2a, 0, 5, 1.6);
    this.group.add(this.barLight);
    // Hammer.
    this.hammer = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.62, 10), woodMaterial());
    handle.position.y = 0.31;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.24), metalMaterial());
    head.position.y = 0.62;
    this.hammer.add(handle, head);
    this.hammer.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.hammerGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(0.6, 0.9, 1.6), transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.hammerGlow.scale.setScalar(0.9);
    this.hammerGlow.position.y = 0.6;
    this.hammer.add(this.hammerGlow);
    this.hammerPivot = new THREE.Group();
    this.hammerPivot.position.copy(this.anvil).addScaledVector(this.side, 0.62).add(V(0, 0.185, 0));
    this.hammerPivot.lookAt(this.anvil.clone().add(V(0, 0.185, 0)));
    this.hammerPivot.add(this.hammer);
    this.hammer.rotation.x = 0;
    this.hammer.visible = false;
    this.group.add(this.hammerPivot);
    // Finished pickaxe, hidden at first.
    this.pick = buildPickaxe(pickId, { transmission: ctx.quality.transmission });
    this.pick.group.visible = false;
    this.pick.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.group.add(this.pick.group);
    this.heat = 1;
    this.heatSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(3, 1.2, 0.3), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.heatSprite.scale.setScalar(0.8);
    this.group.add(this.heatSprite);
    this.strikes = [1.7, 2.25, 2.8, 3.35];
    this.struck = 0;
    this.camPos = this.startPos.clone();
    this.look = this.startPos.clone().add(V(0, 0, -2).applyQuaternion(this.startQuat));
    audio.forge(0);
    return new Promise((res) => { this.resolve = res; });
  }

  click() { if (this.active && this.t < 4.6) this.t = 4.6; }

  update(dt) {
    if (!this.active) return;
    const { ctx } = this;
    this.t += dt;
    const t = this.t;
    const cam = ctx.camera;
    // Camera: fly to the forge view, then back.
    const viewLook = this.anvil.clone().add(V(0, 0.2, 0));
    if (t < 5.2) {
      const k = ease.inOut(clamp01(t / 0.9));
      this.camPos.lerpVectors(this.startPos, this.camAt, k);
      const startLook = this.startPos.clone().add(V(0, 0, -2).applyQuaternion(this.startQuat));
      this.look.lerpVectors(startLook, t > 3.9 ? this.pick.group.position : viewLook, t > 3.9 ? Math.min(1, (t - 3.9) * 3) : k);
    } else {
      const k = ease.inOut(clamp01((t - 5.2) / 0.6));
      this.camPos.lerpVectors(this.camAt, this.startPos, k);
      this.look.lerp(this.startPos.clone().add(V(0, 0, -2).applyQuaternion(this.startQuat)), k);
    }
    cam.position.copy(this.camPos);
    cam.lookAt(this.look);
    if (t >= 5.8) cam.quaternion.copy(this.startQuat);
    // Bar slides from the forge to the anvil.
    if (t < 1.4) {
      const k = ease.inOut(clamp01((t - 0.4) / 0.9));
      this.bar.position.lerpVectors(this.forgeMouth, this.anvil.clone().add(V(0, 0.04, 0)), k);
      this.bar.position.y += Math.sin(k * Math.PI) * 0.35;
    }
    this.barLight.position.copy(this.bar.visible ? this.bar.position : this.pick.group.position).add(V(0, 0.3, 0));
    this.barLight.intensity = 6 * this.heat;
    if (t > 0.4 && t < 1.4 && Math.random() < 0.5) this.ctx.sparks.emit(this.bar.position.x, this.bar.position.y, this.bar.position.z, (Math.random() - 0.5) * 0.4, 0.6, (Math.random() - 0.5) * 0.4, { size: 0.03, life: 0.6, color: [4, 1.6, 0.4], gravity: 2 });
    // Hammer strikes.
    this.hammer.visible = t > 1.2 && t < 4.0;
    this.hammerGlow.material.opacity = 0.35 * (this.hammer.visible ? 1 : 0);
    if (this.hammer.visible) {
      // Rest slightly raised, lift back, then slam flat onto the anvil.
      let ang = 0.3;
      if (t < 1.6) ang = 0.3 - 0.7 * ease.out(clamp01((t - 1.2) / 0.4));
      for (const s of this.strikes) {
        const d = t - (s - 0.45);
        if (d < 0 || d > 0.55) continue;
        if (d < 0.3) ang = 0.3 - 0.7 * ease.out(d / 0.3);
        else if (d < 0.45) ang = -0.4 + (Math.PI / 2 + 0.4) * ease.in((d - 0.3) / 0.15);
        else ang = Math.PI / 2 - (Math.PI / 2 - 0.3) * ((d - 0.45) / 0.1);
      }
      this.hammer.rotation.x = ang;
    }
    while (this.struck < this.strikes.length && t >= this.strikes[this.struck]) this.strike(this.struck++);
    // Quench and rise.
    if (t >= 3.9 && !this.quenched) {
      this.quenched = true;
      audio.steam();
      for (let i = 0; i < 40; i++) {
        const p = this.anvil.clone().add(V((Math.random() - 0.5) * 0.4, 0.1, (Math.random() - 0.5) * 0.4));
        this.ctx.smoke.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 0.3, 1 + Math.random() * 1.2, (Math.random() - 0.5) * 0.3, { size: 0.35 + Math.random() * 0.3, life: 1.8, grow: 2.5, drag: 1.2, color: [0.85, 0.85, 0.88], alpha: 0.35 });
      }
    }
    if (this.pick.group.visible) {
      this.heat = Math.max(0, this.heat - dt * (t > 3.9 ? 1.4 : 0.05));
      this.heatSprite.position.copy(this.pick.group.position).add(V(0, 0.55, 0));
      this.heatSprite.material.opacity = 0.9 * this.heat;
      this.pick.update(t, dt);
      if (t < 3.9) {
        this.pick.group.position.copy(this.anvil).add(V(0, 0.03, 0)).addScaledVector(this.axis, -0.62);
        this.pick.group.quaternion.setFromUnitVectors(V(0, 1, 0), this.axis);
      } else if (t < 5.2) {
        const k = ease.out(clamp01((t - 3.9) / 1.0));
        this.pick.group.position.copy(this.anvil).add(V(0, 0.03 + k * 0.9, 0)).addScaledVector(this.axis, -0.62 * (1 - k));
        this.pick.group.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, t * 3, 0.4)), Math.min(1, dt * 6));
        if (Math.random() < 0.5) this.ctx.sparks.emit(this.pick.group.position.x, this.pick.group.position.y + 0.5, this.pick.group.position.z, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, { size: 0.04, life: 0.7, color: [2.6, 2.2, 1.4], drag: 2 });
        if (!this.chimed) { this.chimed = true; audio.chime(5, 0.3); audio.sparkle(10, 0.3); }
      } else {
        const k = ease.in(clamp01((t - 5.2) / 0.6));
        const hand = cam.position.clone().add(V(0.3, -0.4, -0.5).applyQuaternion(cam.quaternion));
        this.pick.group.position.lerp(hand, k);
        this.pick.group.scale.setScalar(1 - k * 0.6);
      }
    }
    if (t >= 5.8) this.finish();
  }

  strike(i) {
    const { ctx } = this;
    const p = this.anvil.clone().add(V(0, 0.07, 0));
    audio.forge(i);
    ctx.sparks.burst(p, 90, { speed: 4.5, up: 1.6, gravity: 9, size: 0.035, life: 0.8, drag: 0.6, color: () => [4, 1.8 + Math.random(), 0.4] });
    ctx.smoke.burst(p, 4, { speed: 0.4, size: 0.2, life: 0.8, grow: 1.5, color: [0.4, 0.38, 0.36], alpha: 0.3 });
    this.barLight.intensity = 25;
    if (ctx.post) ctx.post.u.uFlash.value.set(1, 0.7, 0.4, ctx.settings().reduceFlashing ? 0.03 : 0.12);
    // Each strike shapes the bar a little more; the third reveals the head.
    this.bar.scale.set(1 + i * 0.35, 1 - i * 0.18, 1 - i * 0.1);
    if (i === 2) {
      this.bar.visible = false;
      this.pick.group.visible = true;
      audio.boom(0.4, 70);
    }
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.active = false;
    this.ctx.camera.position.copy(this.startPos);
    this.ctx.camera.quaternion.copy(this.startQuat);
    while (this.group.children.length) {
      const o = this.group.children.pop();
      o.traverse((x) => { if (x.geometry) x.geometry.dispose(); });
    }
    this.quenched = false;
    this.chimed = false;
    this.resolve();
  }
}
