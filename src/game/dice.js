// The dice roll. Results are decided first by the RNG; the physics is then
// simulated ahead of time with cannon-es, and each die's pips are rotated so
// that the face which ends up on top shows the decided number. Playback is
// the recorded simulation, so the dice really bounce and clack.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { dieFaceTexture, textTexture } from '../gfx/textures.js';
import { audio } from '../audio/audio.js';

const SIZE = 0.17;
const HZ = 120;
// Values on the faces in BoxGeometry order: +x, -x, +y, -y, +z, -z (opposites sum to 7).
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];

let dieGeo = null;
function dieMaterials(gold = false) {
  return FACE_VALUES.map((v) => new THREE.MeshPhysicalMaterial({
    map: dieFaceTexture(v, gold ? '#ffd56a' : '#f4efe6', gold ? '#5a3a00' : '#1d1a19'),
    roughness: gold ? 0.25 : 0.35, metalness: gold ? 0.8 : 0, clearcoat: 1, clearcoatRoughness: 0.08,
  }));
}

/** Simulate a throw; returns per-die frames, stop frames, top axes and contact events. */
export function simulateThrow(count, origin, target, floorY) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -34, 0) });
  world.allowSleep = false;
  world.defaultContactMaterial.restitution = 0.32;
  world.defaultContactMaterial.friction = 0.35;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.position.set(0, floorY, 0);
  world.addBody(ground);
  // Low invisible walls keep the dice in a neat landing area.
  const wallDist = 0.55 + count * 0.07;
  for (let i = 0; i < 4; i++) {
    const w = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    const a = (i / 4) * Math.PI * 2;
    w.quaternion.setFromEuler(0, -a + Math.PI / 2, 0);
    w.position.set(target.x - Math.cos(a) * wallDist, floorY, target.z - Math.sin(a) * wallDist);
    // Face inward.
    const n = new CANNON.Vec3(Math.cos(a), 0, Math.sin(a));
    const q = new CANNON.Quaternion();
    q.setFromVectors(new CANNON.Vec3(0, 0, 1), n);
    w.quaternion.copy(q);
    world.addBody(w);
  }
  const shape = new CANNON.Box(new CANNON.Vec3(SIZE / 2, SIZE / 2, SIZE / 2));
  const bodies = [];
  const events = [];
  let step = 0;
  for (let i = 0; i < count; i++) {
    const b = new CANNON.Body({ mass: 0.2, shape, linearDamping: 0.12, angularDamping: 0.18 });
    const spread = 0.15 + count * 0.02;
    b.position.set(origin.x + (Math.random() - 0.5) * spread, Math.max(origin.y, floorY + 0.4) + (Math.random() - 0.5) * spread, origin.z + (Math.random() - 0.5) * spread);
    const T = 0.42;
    const tx = target.x + (Math.random() - 0.5) * 0.5, tz = target.z + (Math.random() - 0.5) * 0.5;
    b.velocity.set((tx - b.position.x) / T, 2.2 + Math.random() * 1.6, (tz - b.position.z) / T);
    b.angularVelocity.set((Math.random() - 0.5) * 34, (Math.random() - 0.5) * 34, (Math.random() - 0.5) * 34);
    b.quaternion.setFromEuler(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    b.addEventListener('collide', (e) => {
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v > 0.6) events.push({ step, die: i, v });
    });
    world.addBody(b);
    bodies.push(b);
  }
  const frames = bodies.map(() => []);
  const stopFrame = new Array(count).fill(-1);
  const still = new Array(count).fill(0);
  const maxSteps = HZ * 2.4;
  for (step = 0; step < maxSteps; step++) {
    world.step(1 / HZ);
    let all = true;
    bodies.forEach((b, i) => {
      frames[i].push([b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]);
      if (stopFrame[i] >= 0) return;
      const slow = b.velocity.length() < 0.06 && b.angularVelocity.length() < 0.25 && b.position.y < floorY + SIZE * 0.75;
      still[i] = slow ? still[i] + 1 : 0;
      if (still[i] > 8) { stopFrame[i] = step; b.type = CANNON.Body.STATIC; b.velocity.setZero(); b.angularVelocity.setZero(); }
      else all = false;
    });
    if (all) break;
  }
  // Any die still moving at the end stops where it is.
  for (let i = 0; i < count; i++) if (stopFrame[i] < 0) stopFrame[i] = frames[i].length - 1;
  const top = frames.map((f) => {
    const last = f[f.length - 1];
    const q = new THREE.Quaternion(last[3], last[4], last[5], last[6]);
    let best = 0, bestY = -2;
    AXES.forEach((ax, k) => { const y = ax.clone().applyQuaternion(q).y; if (y > bestY) { bestY = y; best = k; } });
    return best;
  });
  return { frames, stopFrame, top, events };
}

export class DiceRoller {
  constructor(scene, sparks) {
    this.scene = scene;
    this.sparks = sparks;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.dice = [];
    this.active = false;
    this.sprites = [];
    this.light = new THREE.PointLight(0xffd070, 0, 6, 2);
    scene.add(this.light);
    if (!dieGeo) dieGeo = new RoundedBoxGeometry(SIZE, SIZE, SIZE, 3, 0.022);
  }

  /**
   * Run a roll. `values` are the decided results. `onEvent(type, data)` gets
   * 'die' (value, index, running product), 'pick', 'pet', 'total', 'perfect', 'done'.
   */
  roll({ values, origin, target, floorY, fast = false, pickPower, petMult, onEvent }) {
    this.clear();
    this.values = values;
    this.onEvent = onEvent;
    this.pickPower = pickPower;
    this.petMult = petMult;
    this.fast = fast;
    this.sim = simulateThrow(values.length, origin, target, floorY);
    this.dice = values.map((v, i) => {
      const body = new THREE.Group();
      const mesh = new THREE.Mesh(dieGeo, dieMaterials(false));
      mesh.castShadow = true;
      // Rotate the pips so the face that lands on top shows `v`.
      const want = FACE_VALUES.indexOf(v);
      mesh.quaternion.setFromUnitVectors(AXES[want], AXES[this.sim.top[i]]);
      body.add(mesh);
      this.group.add(body);
      return { body, mesh, value: v, slammed: false };
    });
    this.t = 0;
    this.phase = 'dice';
    this.order = this.dice.map((d, i) => i).sort((a, b) => this.sim.stopFrame[a] - this.sim.stopFrame[b]);
    this.slamIdx = 0;
    this.product = 1;
    this.nextEventAt = 0;
    this.evIdx = 0;
    this.active = true;
    this.speed = fast ? 4 : 0.8; // a little slow-motion so the throw reads
    this.perfect = values.every((v) => v === 6);
    return new Promise((res) => { this.resolve = res; });
  }

  skip() {
    if (!this.active) return;
    this.speed = 40;
  }

  frameAt(i, f) {
    const fr = this.sim.frames[i];
    const k = Math.min(fr.length - 1, Math.max(0, f));
    return fr[k];
  }

  update(dt, camera) {
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const s = this.sprites[i];
      s.t += dt * (this.speed > 1 ? 2 : 1);
      const k = Math.min(1, s.t / 0.55);
      s.sprite.position.copy(s.from).lerp(s.to, k * k);
      s.sprite.position.y += Math.sin(k * Math.PI) * 0.25;
      s.sprite.scale.setScalar(0.22 + k * 0.1);
      s.sprite.material.opacity = 1 - Math.max(0, (k - 0.75) / 0.25);
      if (s.t > 0.55) { this.scene.remove(s.sprite); s.sprite.material.map.dispose(); s.sprite.material.dispose(); this.sprites.splice(i, 1); }
    }
    if (!this.active) {
      this.light.intensity = Math.max(0, this.light.intensity - dt * 20);
      return;
    }
    const sdt = dt * this.speed;
    this.t += sdt;
    this.light.intensity = Math.max(this.perfect && this.phase === 'end' ? 7 : 0.3, this.light.intensity - dt * 3);
    const frame = Math.floor(this.t * HZ);
    this.dice.forEach((d, i) => {
      const f = this.frameAt(i, frame);
      d.body.position.set(f[0], f[1], f[2]);
      d.body.quaternion.set(f[3], f[4], f[5], f[6]);
    });
    while (this.evIdx < this.sim.events.length && this.sim.events[this.evIdx].step <= frame) {
      const e = this.sim.events[this.evIdx++];
      if (this.speed < 10) audio.clack(this.dice[e.die].body.position, e.v / 3);
    }
    if (this.phase === 'dice') {
      // Numbers lift off in the order the dice stop.
      while (this.slamIdx < this.order.length) {
        const i = this.order[this.slamIdx];
        const stopAt = this.sim.stopFrame[i] / HZ;
        const minGap = this.slamIdx * 0.35;
        if (this.t < Math.max(stopAt, minGap)) break;
        this.slamDie(i, camera);
        this.slamIdx++;
      }
      if (this.slamIdx >= this.order.length) { this.phase = 'pick'; this.wait = 0.6; }
    } else {
      this.wait -= sdt;
      if (this.wait > 0) return;
      if (this.phase === 'pick') {
        this.product *= this.pickPower;
        audio.slam(this.values.length + 2, false);
        this.onEvent('pick', { power: this.pickPower, product: this.product });
        this.phase = 'pet'; this.wait = this.petMult > 1 ? 0.7 : 0.2;
      } else if (this.phase === 'pet') {
        if (this.petMult > 1) {
          this.product *= this.petMult;
          audio.slam(this.values.length + 5, true);
          this.onEvent('pet', { mult: this.petMult, product: this.product });
        }
        this.phase = 'total'; this.wait = 0.5;
      } else if (this.phase === 'total') {
        this.onEvent('total', { luck: this.product });
        if (this.perfect) {
          this.onEvent('perfect', {});
          audio.perfect();
          const c = this.dice.reduce((a, d) => a.add(d.body.position), new THREE.Vector3()).divideScalar(this.dice.length);
          this.sparks.burst(c, 260, { speed: 5, up: 3, gravity: 6, size: 0.09, life: 1.4, color: () => [3 + Math.random(), 2 + Math.random(), 0.4], drag: 1.2 });
          this.light.position.copy(c).add(new THREE.Vector3(0, 0.6, 0));
          this.light.intensity = 7;
          this.dice.forEach((d) => { d.mesh.material.forEach((m) => m.dispose()); d.mesh.material = dieMaterials(true); });
        }
        this.phase = 'end'; this.wait = this.perfect ? 1.2 : 0.7;
      } else if (this.phase === 'end') {
        this.active = false;
        this.onEvent('done', { luck: this.product });
        this.resolve(this.product);
      }
    }
  }

  slamDie(i, camera) {
    const d = this.dice[i];
    d.slammed = true;
    this.product *= d.value;
    audio.slam(this.slamIdx, false);
    this.onEvent('die', { value: d.value, index: this.slamIdx, product: this.product });
    // The number lifts off the die and flies toward the view.
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture(String(d.value), { w: 128, h: 128, font: 'bold 104px Barlow Condensed, Arial, sans-serif', color: '#fff4d6', stroke: '#3a2200', glow: '#ffb84a' }), transparent: true, depthTest: false }));
    sprite.renderOrder = 20;
    const from = d.body.position.clone().add(new THREE.Vector3(0, 0.15, 0));
    const to = camera.position.clone().add(new THREE.Vector3(0, 0.35, -1.4).applyQuaternion(camera.quaternion));
    sprite.position.copy(from);
    this.scene.add(sprite);
    this.sprites.push({ sprite, from, to, t: 0 });
    this.sparks.burst(from, 14, { speed: 1.6, up: 1.4, gravity: 4, size: 0.05, life: 0.5, color: [2.5, 1.8, 0.8] });
    this.light.position.copy(from).add(new THREE.Vector3(0, 0.55, 0));
    this.light.intensity = Math.max(this.light.intensity, 1.4);
  }

  /** Fade the dice away after the reveal. */
  clear() {
    for (const d of this.dice) { this.group.remove(d.body); d.mesh.material.forEach((m) => m.dispose()); }
    this.dice = [];
    this.active = false;
  }
}
