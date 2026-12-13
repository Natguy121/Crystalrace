// Mining: aim at a crystal, hold the mouse, and the pickaxe swings. Every hit
// cracks the crystal a little more (it glows, chips fly, sparks spray, the
// camera kicks). The fourth hit shatters it into glowing shards.
import * as THREE from 'three';
import { CRYSTAL_HITS } from '../world/crystals.js';
import { traceRay, caveNormal } from '../world/cave.js';
import { input } from '../core/input.js';
import { audio } from '../audio/audio.js';

const V = () => new THREE.Vector3();

/** Instanced glowing shards for crystal chips and the shatter. */
export function makeShardMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0.05, envMapIntensity: 2.2, transparent: true, opacity: 0.92 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #if defined( USE_INSTANCING_COLOR ) || defined( USE_COLOR )
        totalEmissiveRadiance += vColor.rgb * 0.9;
      #endif`);
  };
  return m;
}

export function makeShardGeometry() {
  const g = new THREE.OctahedronGeometry(1, 0);
  g.scale(0.55, 1.6, 0.55);
  return g;
}

export class Mining {
  /**
   * ctx: { camera, crystals, viewmodel, player, sparks, smoke, rockDebris,
   *        shardDebris, ui, scene, onShatter(crystal), settings() }
   */
  constructor(ctx) {
    this.ctx = ctx;
    this.target = null;
    this.enabled = true;
    this.mining = false;
    this.flashLight = new THREE.PointLight(0xffffff, 0, 8, 1.8);
    ctx.scene.add(this.flashLight);
    this.ray = new THREE.Raycaster();
    ctx.viewmodel.onImpact = () => this.impact();
  }

  update(dt) {
    const { ctx } = this;
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 90);
    if (!this.enabled) {
      this.target = null;
      this.mining = false;
      ctx.ui.setCrosshair(null);
      return;
    }
    const hit = ctx.crystals.pickFromCamera(ctx.camera);
    this.target = hit && hit.crystal.alive && hit.crystal.grow > 0.95 ? hit : null;
    ctx.ui.setCrosshair(this.target, this.target ? this.target.crystal.hits : 0, CRYSTAL_HITS);
    this.mining = input.mouseDown && (input.locked || input.fallback);
    if (this.mining && !ctx.viewmodel.swinging) ctx.viewmodel.swing();
  }

  /** Called by the viewmodel at the moment the pickaxe head lands. */
  impact() {
    const { ctx } = this;
    if (!this.enabled) return;
    const hit = ctx.crystals.pickFromCamera(ctx.camera);
    if (hit && hit.crystal.alive && hit.crystal.grow > 0.95) { this.hitCrystal(hit); return; }
    // Rock wall close by: sparks and a dull clink.
    const eye = ctx.camera.position;
    const dir = V().set(0, 0, -1).applyQuaternion(ctx.camera.quaternion);
    if (ctx.onSwing && ctx.onSwing(eye, dir)) return;
    const d = traceRay(eye, dir, 2.4);
    if (d > 0) {
      const p = eye.clone().addScaledVector(dir, d);
      const n = caveNormal(p.x, p.y, p.z);
      ctx.sparks.burst(p, 26, { speed: 4, dir: n.clone().multiplyScalar(1.2), spread: 0.9, gravity: 9, size: 0.035, life: 0.45, drag: 0.6, color: () => [3.5, 1.8 + Math.random(), 0.5] });
      ctx.smoke.burst(p, 4, { speed: 0.5, size: 0.25, life: 0.9, grow: 1.6, drag: 2, color: [0.42, 0.39, 0.36], alpha: 0.35 });
      for (let i = 0; i < 2; i++) ctx.rockDebris.spawn(p.clone().addScaledVector(n, 0.08), n.clone().multiplyScalar(1.5).add(V().set((Math.random() - 0.5) * 2, 1.5, (Math.random() - 0.5) * 2)), { scale: 0.018 + Math.random() * 0.02, life: 2.5 });
      audio.pickMissWall(p);
      ctx.player.addShake(0.08);
      this.flash(p, 0xffb060, 4);
    }
  }

  flash(p, color, intensity) {
    this.flashLight.position.copy(p);
    this.flashLight.color.set(color);
    this.flashLight.intensity = Math.max(this.flashLight.intensity, intensity);
  }

  hitCrystal({ crystal: c, point, normal }) {
    const { ctx } = this;
    c.hits++;
    c.flash = 1;
    c.wobble = 1;
    const n = normal ? normal.clone() : c.normal.clone();
    const col = c.color;
    const lin = [col.r * 3, col.g * 3, col.b * 3];
    ctx.sparks.burst(point, 34, { speed: 4.5, dir: n.clone().multiplyScalar(1.1), spread: 1, gravity: 8, size: 0.04, life: 0.6, drag: 0.8, color: (k) => (k % 3 ? lin : [3.4, 2.2, 1.0]) });
    ctx.sparks.burst(point, 12, { speed: 1.2, size: 0.09, life: 0.4, color: lin, grow: 1.5 });
    ctx.smoke.burst(point, 5, { speed: 0.6, size: 0.22, life: 1.0, grow: 1.6, drag: 2.2, color: [0.5, 0.48, 0.47], alpha: 0.3 });
    const chips = 4 + c.hits * 2;
    for (let i = 0; i < chips; i++) {
      const v = n.clone().multiplyScalar(1.8 + Math.random() * 2).add(V().set((Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3));
      ctx.shardDebris.spawn(point.clone().addScaledVector(n, 0.04), v, { scale: 0.012 + Math.random() * 0.02, life: 2 + Math.random(), color: i % 2 ? c.color : c.color2, restitution: 0.4 });
    }
    audio.pickHit(point, c.hits - 1);
    ctx.player.addShake(0.1 + c.hits * 0.04);
    this.flash(point, col, 3 + c.hits * 1.5);
    if (c.hits >= CRYSTAL_HITS) this.shatter(c, n);
  }

  shatter(c, n) {
    const { ctx } = this;
    const center = c.center.clone();
    const col = c.color, col2 = c.color2;
    for (let i = 0; i < 36; i++) {
      const dir = V().set(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize().add(c.normal.clone().multiplyScalar(0.8));
      const p = center.clone().add(V().set((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3));
      ctx.shardDebris.spawn(p, dir.multiplyScalar(2.5 + Math.random() * 4.5), { scale: 0.025 + Math.random() * 0.05, life: 3 + Math.random() * 2, color: Math.random() < 0.5 ? col : col2, restitution: 0.45 });
    }
    ctx.sparks.burst(center, 180, { speed: 6, size: 0.06, life: 1.1, drag: 1.4, gravity: 2, color: () => (Math.random() < 0.7 ? [col.r * 3.2, col.g * 3.2, col.b * 3.2] : [col2.r * 3, col2.g * 3, col2.b * 3]) });
    ctx.sparks.burst(center, 30, { speed: 1, size: 0.3, life: 0.5, grow: 2, color: [col.r * 2, col.g * 2, col.b * 2], alpha: 0.6 });
    ctx.smoke.burst(center, 18, { speed: 1.4, size: 0.45, life: 1.6, grow: 2.2, drag: 2.2, color: [0.45, 0.43, 0.42], alpha: 0.4 });
    for (let i = 0; i < 6; i++) ctx.rockDebris.spawn(c.pos.clone().addScaledVector(c.normal, 0.1), c.normal.clone().multiplyScalar(2).add(V().set((Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3)), { scale: 0.03 + Math.random() * 0.04, life: 3 });
    audio.shatter(center);
    ctx.player.addShake(0.45);
    this.flash(center, col, 30);
    ctx.crystals.remove(c);
    this.target = null;
    ctx.onShatter(c, center);
  }
}
