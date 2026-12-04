// Race mode. Six riders on grown-up pets, three laps of the cavern track.
// The player steers with A/D, accelerates with W, brakes with S, jumps with
// Space, boosts with Shift (boost crystals refill it) and uses the pet's
// ability with Q. Rivals are driven by a simple lane-picking AI tuned per
// league. Finishes go through a photo-finish check, then a podium with
// confetti and a coin shower.
import * as THREE from 'three';
import { Track, ROAD_W } from './track.js';
import { buildPet } from '../models/pets.js';
import { buildRider } from '../models/rider.js';
import { PETS, petById } from '../data/pets.js';
import { input } from '../core/input.js';
import { audio } from '../audio/audio.js';
import { softSprite, textTexture } from '../gfx/textures.js';
import { Debris } from '../gfx/particles.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clamp01 = (x) => clamp(x, 0, 1);
const ease = { out: (t) => 1 - Math.pow(1 - t, 3), inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), back: (t) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2) };
const LAPS = 3;
const RIVAL_NAMES = ['Quartz Quinn', 'Ember Jo', 'Rusty Vale', 'Nova Flint', 'Basalt Bo', 'Mica Marlowe', 'Garnet Gale', 'Cobalt Kit', 'Opal Ash', 'Slate Sasha'];
const JACKETS = [0x2f6fd0, 0x3aa050, 0x8a3ac8, 0xd0a020, 0x20a0a8, 0xc83a6a, 0x6a6a6a];
const ABILITY_NAMES = { shortcut: 'Shortcut', glide: 'Glide', dig: 'Dig', dash: 'Dash', firetrail: 'Fire trail', smash: 'Smash', teleport: 'Teleport', fly: 'Fly' };
const fmtTime = (t) => { const m = Math.floor(t / 60); const s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };

const leather = () => new THREE.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.55 });
const plate = () => new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.3 });

/** Saddle, blanket and racing armour sized to a pet's bounding box (pet-local units). */
function buildGear(box, me) {
  const g = new THREE.Group();
  const size = box.getSize(V()), c = box.getCenter(V());
  const w = size.x, l = size.z, top = box.max.y;
  const blanket = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, top * 0.04, l * 0.4), new THREE.MeshStandardMaterial({ color: me ? 0xa8281e : 0x24508a, roughness: 0.9 }));
  blanket.position.set(c.x, top * 0.97, c.z);
  const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(w * 0.16, l * 0.16, 4, 10), leather());
  saddle.rotation.x = Math.PI / 2;
  saddle.scale.set(1, 1, 0.45);
  saddle.position.set(c.x, top * 1.0, c.z - l * 0.02);
  const horn = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.03, w * 0.04, top * 0.12, 8), leather());
  horn.position.set(c.x, top * 1.06, c.z + l * 0.13);
  g.add(blanket, saddle, horn);
  // Chest plate and flank plates.
  const chest = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2.4), plate());
  chest.scale.set(w * 0.34, top * 0.22, l * 0.08);
  chest.rotation.x = Math.PI / 2;
  chest.position.set(c.x, top * 0.62, box.max.z - l * 0.22);
  g.add(chest);
  for (const sd of [-1, 1]) {
    const flank = new THREE.Mesh(new THREE.BoxGeometry(w * 0.04, top * 0.26, l * 0.3), plate());
    flank.position.set(c.x + sd * w * 0.36, top * 0.68, c.z);
    flank.rotation.z = sd * 0.25;
    g.add(flank);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(w * 0.33, w * 0.02, 6, 20, Math.PI), leather());
    strap.position.set(c.x, top * 0.72, c.z + l * 0.05);
    strap.rotation.y = Math.PI / 2;
    strap.scale.set(1, top / w * 0.9, 1);
    g.add(strap);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function crackTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.strokeStyle = '#ffb060'; x.shadowColor = '#ff7a20'; x.shadowBlur = 10; x.lineCap = 'round';
  for (let k = 0; k < 11; k++) {
    let px = 256, py = 256, a = (k / 11) * Math.PI * 2 + Math.random() * 0.4;
    x.lineWidth = 7;
    x.beginPath(); x.moveTo(px, py);
    for (let i = 0; i < 9; i++) { a += (Math.random() - 0.5) * 0.7; px += Math.cos(a) * 26; py += Math.sin(a) * 26; x.lineTo(px, py); x.lineWidth = Math.max(1.5, 7 - i * 0.7); }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function runeDiscTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.translate(256, 256);
  x.strokeStyle = '#7ae8ff'; x.shadowColor = '#3ad0ff'; x.shadowBlur = 16; x.lineCap = 'round';
  for (const [r, w] of [[236, 6], [200, 3], [120, 4], [70, 2]]) { x.lineWidth = w; x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.stroke(); }
  x.lineWidth = 4;
  for (let k = 0; k < 16; k++) {
    x.save(); x.rotate((k / 16) * Math.PI * 2); x.translate(0, -218);
    x.beginPath();
    for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28; x.moveTo(Math.cos(a) * 10, Math.sin(a) * 10); x.lineTo(Math.cos(a + 2.4) * 12, Math.sin(a + 2.4) * 12); }
    x.stroke(); x.restore();
  }
  for (let k = 0; k < 6; k++) { x.save(); x.rotate((k / 6) * Math.PI * 2); x.beginPath(); x.moveTo(0, -70); x.lineTo(0, -200); x.stroke(); x.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

class Racer {
  constructor(race, { name, me, petId, topKmh, jacket, skill }) {
    this.race = race;
    this.name = name;
    this.me = me;
    this.petData = petById(petId);
    this.petId = petId;
    this.top = topKmh / 3.6;
    this.skill = skill;
    this.group = new THREE.Group();
    this.pet = buildPet(petId);
    this.pet.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.rideScale = 1.05 / this.pet.height;
    const box = new THREE.Box3().setFromObject(this.pet.group);
    this.box = box;
    this.gear = buildGear(box, me);
    this.pet.group.add(this.gear);
    this.pet.group.scale.setScalar(this.rideScale);
    this.group.add(this.pet.group);
    this.rider = buildRider({ jacket, helmet: me ? 0xe8b020 : 0xb0b4bc, scarf: me ? 0xd83a2a : 0x2a7bd8 });
    this.rider.group.scale.setScalar(0.92);
    this.rider.setPose('ride', true);
    this.seatY = Math.min(box.max.y, this.pet.height * 1.15) * this.rideScale * 0.96 + 0.06;
    this.group.add(this.rider.group);
    this.s = 0; this.x = 0; this.y = 0; this.vy = 0;
    this.speed = 0;
    this.boost = me ? 0.3 : 0.2;
    this.ability = 0;
    this.abilityT = 0;
    this.stun = 0;
    this.finished = false;
    this.finishTime = 0;
    this.steer = 0;
    this.visSteer = 0;
    this.targetX = 0;
    this.airborne = false;
    this.immune = 0;
    this.slow = 0;
    this.dustT = 0;
    this.lastLap = 1;
    this.rubber = 1;
  }

  get lap() { return clamp(Math.floor(this.s / this.race.track.length) + 1, 1, LAPS); }
}

export class RaceMode {
  /** ctx: { renderer, post, ui, quality, settings(), scene, camera, setWorldVisible } */
  constructor(ctx) {
    this.ctx = ctx;
    this.active = false;
    this.built = false;
    this.timeScale = 1;
  }

  build() {
    if (this.built) return;
    this.built = true;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07060a);
    scene.fog = new THREE.FogExp2(0x0b090c, 0.0075);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 900);
    this.track = new Track(scene, this.ctx.quality);
    scene.add(new THREE.HemisphereLight(0x8090b0, 0x2a1a10, 0.9));
    this.sun = new THREE.DirectionalLight(0xfff0dd, 2.2);
    this.sun.castShadow = this.ctx.quality.shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 120;
    this.sun.shadow.bias = -0.0008;
    scene.add(this.sun, this.sun.target);
    scene.environment = this.ctx.scene.environment;
    scene.environmentIntensity = 0.5;
    // Effects owned by the race scene.
    const P = this.ctx.sparks.constructor;
    this.fx = new P({ max: 5000, additive: true });
    this.dust = new P({ max: 2500, additive: false });
    this.confetti = new P({ max: 1500, additive: false, texture: softSprite(32, 0.9) });
    for (const p of [this.fx, this.dust, this.confetti]) { p.budget = this.ctx.quality.particles; scene.add(p.points); }
    const coinGeo = new THREE.CylinderGeometry(1, 1, 0.18, 20);
    const coinMat = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 1, roughness: 0.25, emissive: 0x3a2400 });
    this.coins = new Debris(coinGeo, coinMat, 400);
    this.coins.floorY = 0;
    scene.add(this.coins.mesh);
    this.rocks = new Debris(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x6a5a4a, roughness: 0.9, flatShading: true }), 200);
    this.rocks.floorY = -3;
    scene.add(this.rocks.mesh);
    this.fireTrail = [];
    this.runeMat = new THREE.MeshBasicMaterial({ map: runeDiscTexture(), color: new THREE.Color(1.6, 2.2, 2.6), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.rune = new THREE.Mesh(new THREE.CircleGeometry(2.6, 48), this.runeMat);
    this.rune.renderOrder = 2;
    scene.add(this.rune);
    this.crackTex = crackTexture();
    this.cracks = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.crackTex, color: new THREE.Color(2.2, 1.2, 0.5), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.renderOrder = 3;
      scene.add(m);
      return m;
    });
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(w, h) {
    if (!this.camera) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const p of [this.fx, this.dust, this.confetti]) p.setViewportHeight(h * this.ctx.renderer.getPixelRatio());
  }

  // ------------------------------------------------------------- start
  start(league) {
    this.build();
    const { ctx } = this;
    this.league = league;
    this.active = true;
    this.t = 0;
    this.raceT = 0;
    this.phase = 'grow';
    this.phaseT = 0;
    this.timeScale = 1;
    this.result = null;
    this.photo = false;
    this.fx.clear(); this.dust.clear(); this.confetti.clear(); this.coins.clear(); this.rocks.clear();
    // Reset obstacles and boosts.
    for (const o of this.track.obstacles) { o.broken = 0; o.mesh.visible = true; }
    for (const b of this.track.boosts) { b.gone = 0; b.mesh.visible = true; }
    if (this.racers) for (const r of this.racers) this.scene.remove(r.group);
    if (this.podium) { this.scene.remove(this.podium); this.podium = null; }
    // Racers: you plus five rivals on pets suited to the league.
    const myPet = petById(ctx.petId()) || PETS[0];
    const names = [...RIVAL_NAMES].sort(() => Math.random() - 0.5).slice(0, 5);
    const rivalPets = PETS.filter((p) => Math.abs(p.speed - league.rivalSpeed) <= 30);
    this.racers = [new Racer(this, { name: 'You', me: true, petId: myPet.id, topKmh: myPet.speed, jacket: 0xc8502a, skill: 1 })];
    names.forEach((n, i) => {
      const pp = rivalPets[Math.floor(Math.random() * rivalPets.length)] || PETS[0];
      const spread = [1.07, 1.03, 1.0, 0.96, 0.92][i];
      this.racers.push(new Racer(this, { name: n, me: false, petId: pp.id, topKmh: league.rivalSpeed * spread * (0.97 + Math.random() * 0.06), jacket: JACKETS[i % JACKETS.length], skill: 0.55 + Math.random() * 0.4 }));
    });
    this.me = this.racers[0];
    // Grid: two columns, three rows behind the line. You start at the back-middle for a fair fight.
    const order = [1, 2, 3, 4, 0, 5];
    order.forEach((idx, k) => {
      const r = this.racers[idx];
      r.s = -6 - Math.floor(k / 2) * 6;
      r.x = (k % 2 ? 1 : -1) * 2.8;
      r.targetX = r.x;
      this.scene.add(r.group);
      this.place(r, 0);
    });
    this.me.pet.group.scale.setScalar(1);
    this.me.gear.visible = false;
    this.me.rider.setPose('wave', true);
    // The rune platform the pet walks onto, and its starting spot to the side.
    this.me.homeX = this.me.x;
    const f0 = this.track.frameAt(this.me.s, {});
    this.rune.position.copy(f0.p).addScaledVector(f0.side, this.me.x).addScaledVector(f0.up, 0.04);
    this.rune.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f0.side, f0.t.clone().negate(), f0.up));
    this.runeMat.opacity = 0;
    this.cracks.forEach((c, i) => { c.material.opacity = 0; c.position.copy(this.rune.position).addScaledVector(f0.up, 0.01 * (i + 1)); c.quaternion.copy(this.rune.quaternion); c.rotateZ(i * 2.1); c.scale.setScalar(0.01); });
    this.me.x = this.me.homeX + 4.5;
    this.pulsed = 0;
    this.track.setLamps(0);
    this.track.crowd.excite = 0.35;
    // Hand rendering to the race scene.
    ctx.post.setScene(this.scene, this.camera);
    ctx.post.setDOF(0);
    this.savedFog = null;
    ctx.ui.raceHUD(false);
    ctx.ui.letterbox(true);
    ctx.ui.skipNote('Click to skip');
    audio.setMusic('silent');
    audio.setCrowd(0.35);
    this.gallop = audio.startGallop();
    this.camPos = V();
    this.camLook = V();
    this.camera.up.set(0, 1, 0);
    this.grewSfx = this.roared = this.landedSfx = false;
    this.camFov = 60;
    this.shake = 0;
    this.growCamInit = false;
    return new Promise((res) => { this.resolve = res; });
  }

  click() {
    if (this.phase === 'grow' && this.phaseT > 0.3) this.endGrow();
    else if (this.phase === 'podium' && this.phaseT > 1.2) this.finish();
  }

  key(code) {
    if (this.phase !== 'race') return;
    if (code === 'Space') this.jump(this.me);
    if (code === 'KeyQ') this.useAbility(this.me);
  }

  // ------------------------------------------------------- placement
  place(r, dt) {
    const tr = this.track;
    const f = tr.frameAt(r.s, r._f || (r._f = {}));
    const g = tr.groundAt(r.s);
    const base = Math.max(0, Number.isFinite(g) ? g : 0);
    const flyY = r.pet.flying ? 1.1 : 0;
    const digY = r.digging ? -0.7 : 0;
    const pos = f.p.clone().addScaledVector(f.side, r.x).addScaledVector(f.up, r.y + flyY + digY + (r.airborne ? 0 : base));
    r.group.position.copy(pos);
    const xAxis = V().crossVectors(f.up, f.t);
    const m = new THREE.Matrix4().makeBasis(xAxis, f.up, f.t);
    r.group.quaternion.setFromRotationMatrix(m);
    r.visSteer += (r.steer - r.visSteer) * Math.min(1, dt * 8);
    r.group.rotateY(-r.visSteer * 0.25);
    r.group.rotateZ(r.visSteer * 0.12);
    if (r.airborne) r.group.rotateX(-clamp(r.vy * 0.05, -0.3, 0.3));
    if (!(r.me && this.phase === 'grow')) r.rider.group.position.set(0, r.seatY - 0.92 * 0.92 + 0.05, -0.05);
    r.pos = pos;
    r.frame = f;
  }

  // ---------------------------------------------------------- physics
  jump(r) {
    if (r.airborne || r.stun > 0.3) return;
    r.airborne = true;
    r.vy = 6.2;
    r.y = Math.max(0, this.track.groundAt(r.s)) || 0;
    if (r.me) audio.whoosh(0.18);
  }

  useAbility(r) {
    if (r.ability < 1) { if (r.me) audio.ui('deny'); return; }
    r.ability = 0;
    const kind = r.petData.ability;
    r.abilityKind = kind;
    const tr = this.track;
    const at = r.pos ? r.pos.clone() : V();
    if (r.me || r.group.position.distanceTo(this.camera.position) < 40) audio.roar(r.petId, r.me ? null : at, r.me ? 0.6 : 0.35);
    switch (kind) {
      case 'shortcut': {
        const w = tr.wrap(r.s);
        if (w > tr.shortcut.from - 25 && w < tr.shortcut.from + 6) {
          r.s += tr.shortcut.to - w;
          r.x = ROAD_W / 2 - 2;
          this.fx.burst(at, 40, { speed: 2, size: 0.15, life: 0.8, color: [1.4, 1.2, 1] });
          if (r.me) { this.ctx.post.u.uFade.value = 0.8; this.fadeOut = 0.5; audio.whoosh(0.3); }
        } else { r.abilityT = 2.0; r.abilityKind = 'dash'; }
        break;
      }
      case 'glide': this.jump(r); r.abilityT = 2.6; break;
      case 'dig': r.abilityT = 3.2; r.immune = 3.2; r.digging = true; break;
      case 'dash': r.abilityT = 1.4; break;
      case 'firetrail': r.abilityT = 4; break;
      case 'smash': r.abilityT = 4; r.immune = 4; break;
      case 'teleport': {
        this.fx.burst(at, 60, { speed: 3, size: 0.12, life: 0.7, color: () => [1.2, 0.4, 2.6] });
        r.s += 26;
        this.place(r, 0);
        this.fx.burst(r.pos, 60, { speed: 3, size: 0.12, life: 0.7, color: () => [1.2, 0.4, 2.6] });
        if (r.me) { this.ctx.post.u.uFlash.value.set(0.6, 0.3, 1, this.ctx.settings().reduceFlashing ? 0.05 : 0.35); }
        break;
      }
      case 'fly': r.abilityT = 4; r.immune = 4; r.airborne = true; r.vy = 7; break;
      default: break;
    }
  }

  steerAI(r, dt) {
    const tr = this.track;
    const half = tr.widthAt(r.s) / 2 - 1.2;
    // Avoid obstacles in the next stretch.
    let avoid = null;
    for (const o of tr.obstacles) {
      if (o.broken) continue;
      let ds = tr.wrap(o.s - r.s);
      if (ds > 26) continue;
      if (Math.abs(o.x - r.targetX) < o.r + 1.5) { avoid = o; break; }
    }
    if (avoid) {
      const left = avoid.x - avoid.r - 2.0, right = avoid.x + avoid.r + 2.0;
      const goLeft = Math.abs(left - r.x) < Math.abs(right - r.x) ? left > -half : right > half;
      r.targetX = clamp(goLeft ? left : right, -half, half);
      // Less skilled riders sometimes leave it late.
      if (Math.random() > r.skill * 0.98 + 0.02 && !r.lazy) { r.lazy = 1.2; }
    } else if (Math.random() < dt * 0.25) {
      // Drift to a new line, sometimes toward a boost crystal.
      const b = tr.boosts.find((bb) => bb.gone <= 0 && tr.wrap(bb.s - r.s) < 40 && tr.wrap(bb.s - r.s) > 8);
      r.targetX = b && Math.random() < r.skill ? b.x : (Math.random() - 0.5) * half * 1.6;
    }
    if (r.lazy > 0) r.lazy -= dt;
    const want = r.lazy > 0 ? 0 : clamp((r.targetX - r.x) * 0.9, -1, 1);
    r.steer += (want - r.steer) * Math.min(1, dt * 5);
    // Throttle, boost and abilities.
    const curve = Math.abs(r.frame ? r.frame.kappa : 0);
    r.throttle = curve > 0.03 && r.speed > r.top * 0.95 ? 0.7 : 1;
    r.boosting = r.boost > 0.4 && curve < 0.015 && Math.random() < r.skill;
    if (r.ability >= 1 && Math.random() < dt * 0.3) this.useAbility(r);
    // Jump obstacles that can't be avoided.
    for (const o of tr.obstacles) {
      if (o.broken) continue;
      const ds = tr.wrap(o.s - r.s);
      if (ds < 4 && ds > 1 && Math.abs(o.x - r.x) < o.r + 0.8 && Math.random() < r.skill) this.jump(r);
    }
  }

  updateRacer(r, dt) {
    const tr = this.track;
    const racing = this.phase === 'race' || (this.phase === 'finish' && !r.me) || (r.finished && this.phase !== 'podium');
    if (r.me && this.phase === 'race' && !r.finished) {
      r.braking = input.down('KeyS') || input.down('ArrowDown');
      // On touch screens the pet runs by itself; the stick steers.
      r.throttle = input.down('KeyW') || input.down('ArrowUp') || (input.touch && !r.braking) ? 1 : 0;
      let st = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
      if (Math.abs(input.stick.x) > 0.1) st = input.stick.x;
      r.steer += (st - r.steer) * Math.min(1, dt * 8);
      r.boosting = (input.down('ShiftLeft') || input.down('ShiftRight')) && r.boost > 0;
    } else if (!r.me && racing) this.steerAI(r, dt);
    else if (r.me && r.finished) { r.throttle = 0.6; r.steer *= 0.9; r.boosting = false; }
    if (!racing && !(r.me && this.phase === 'race')) { r.throttle = 0; }
    // Speed.
    let top = r.top * r.rubber;
    if (r.boosting) { top *= 1.32; r.boost = Math.max(0, r.boost - dt * 0.33); }
    if (r.abilityT > 0) {
      r.abilityT -= dt;
      const k = r.abilityKind;
      if (k === 'dash') top *= 1.55;
      else if (k === 'fly') top *= 1.45;
      else if (k === 'glide' || k === 'dig' || k === 'smash') top *= 1.12;
      if (k === 'firetrail' && Math.random() < 0.8) this.fireTrail.push({ s: r.s, x: r.x, life: 3.5, owner: r });
      if (r.abilityT <= 0) { r.digging = false; }
    }
    if (r.slow > 0) { r.slow -= dt; top *= 0.7; }
    if (r.stun > 0) { r.stun -= dt; top *= 0.45; }
    if (r.immune > 0) r.immune -= dt;
    if (r.throttle > 0) r.speed += (top * r.throttle - r.speed) * Math.min(1, dt * (r.speed < top * 0.5 ? 0.9 : 0.55));
    else r.speed = Math.max(0, r.speed - dt * (r.braking ? 22 : 4));
    if (r.braking) r.speed = Math.max(0, r.speed - dt * 18);
    if (r.speed > top * 1.02) r.speed += (top - r.speed) * Math.min(1, dt * 1.5);
    // Steering and edges.
    const half = tr.widthAt(r.s) / 2 - 0.9;
    r.x += r.steer * dt * (4 + Math.min(1, r.speed / 10) * 6);
    if (Math.abs(r.x) > half) {
      r.x = Math.sign(r.x) * half;
      if (r.speed > 6) {
        r.speed *= 1 - dt * 1.2;
        if (Math.random() < 0.5) { const p = this.track.point(r.s, r.x + Math.sign(r.x) * 0.6, 0.3); this.fx.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, { size: 0.06, life: 0.4, color: [3, 1.8, 0.5], gravity: 9 }); }
      }
    }
    // Vertical: ramps, jumps, gravity, landing.
    const prevS = r.s;
    r.s += r.speed * dt;
    const g = tr.groundAt(r.s);
    const ground = Number.isFinite(g) ? g : -5;
    if (!r.airborne) {
      const prevG = tr.groundAt(prevS);
      if (Number.isFinite(prevG) && (!Number.isFinite(g) || g < prevG - 0.05)) {
        // Off the lip.
        r.airborne = true;
        r.y = prevG;
        r.vy = Math.min(7, r.speed * tr.rampSlope(prevS) * 1.1) + 1.5;
      } else r.y = 0;
    }
    if (r.airborne) {
      const gliding = r.abilityT > 0 && (r.abilityKind === 'glide' || r.abilityKind === 'fly');
      const grav = gliding ? (r.abilityKind === 'fly' ? (r.y < 4 ? -8 : 2) : 5) : 20;
      r.vy -= grav * dt;
      r.y += r.vy * dt;
      if (r.y <= ground && r.vy < 0) {
        if (ground < -1) {
          // Fell short into the chasm: put back on the landing with a penalty.
          r.s = tr.jump.land + 2 + Math.floor(r.s / tr.length) * tr.length;
          r.y = 0; r.speed *= 0.4; r.stun = 1;
          if (r.me) { this.shake = 1; audio.boom(0.6, 50); }
        }
        if (r.vy < -6) {
          if (r.me) { this.shake = Math.max(this.shake, Math.min(1, -r.vy / 14)); audio.boom(Math.min(0.6, -r.vy / 20), 60); }
          this.dust.burst(r.pos || V(), 14, { speed: 2.5, up: 0.6, size: 0.6, life: 1, grow: 2, drag: 2.5, color: [0.5, 0.42, 0.34], alpha: 0.35 });
        }
        r.airborne = false;
        r.y = 0;
        r.vy = 0;
      }
    }
    // Obstacles.
    for (const o of tr.obstacles) {
      if (o.broken) continue;
      const ds = tr.wrap(o.s - r.s + tr.length / 2) - tr.length / 2;
      if (Math.abs(ds) > o.r + 0.6) continue;
      if (Math.abs(o.x - r.x) > o.r + 0.55) continue;
      if (r.y > o.h * 0.9 || (r.abilityT > 0 && r.abilityKind === 'fly')) continue;
      if (r.immune > 0 || (r.abilityKind === 'smash' && r.abilityT > 0)) {
        if (r.abilityKind === 'smash' || o.kind === 'barrier') this.breakObstacle(o, r);
        continue;
      }
      if (r.hitCool > 0) continue;
      r.hitCool = 1;
      r.speed *= 0.38;
      r.stun = 0.9;
      r.x += Math.sign(r.x - o.x || 1) * 0.6;
      if (r.me) { this.shake = 0.9; audio.boom(0.5, 70); audio.clack(null, 1); }
      this.dust.burst(o.mesh.position, 10, { speed: 1.6, size: 0.5, life: 0.9, grow: 2, color: [0.5, 0.45, 0.38], alpha: 0.4 });
      if (o.kind === 'barrier') this.breakObstacle(o, r);
    }
    if (r.hitCool > 0) r.hitCool -= dt;
    // Boost crystals.
    for (const b of tr.boosts) {
      if (b.gone > 0) continue;
      const ds = tr.wrap(b.s - r.s + tr.length / 2) - tr.length / 2;
      if (Math.abs(ds) < 1.6 && Math.abs(b.x - r.x) < 1.4 && r.y < 2.5) {
        b.gone = 7;
        b.mesh.visible = false;
        r.boost = Math.min(1, r.boost + 0.42);
        this.fx.burst(b.mesh.position, 40, { speed: 3, size: 0.08, life: 0.7, drag: 1.5, color: () => [0.6, 2.2, 3.4] });
        if (r.me) { audio.sparkle(8, 0.3); audio.chime(9, 0.18); }
      }
    }
    // Fire trails from salamanders slow whoever runs through them.
    for (const ft of this.fireTrail) {
      if (ft.owner === r) continue;
      if (Math.abs(tr.wrap(ft.s - r.s + tr.length / 2) - tr.length / 2) < 1.2 && Math.abs(ft.x - r.x) < 1.4 && r.y < 1) r.slow = 1.2;
    }
    if (racing || this.phase === 'race') r.ability = Math.min(1, r.ability + dt / 11);
    // Lap tracking and finish.
    if (!r.finished && r.s >= LAPS * tr.length) {
      r.finished = true;
      r.finishTime = this.raceT - (r.s - LAPS * tr.length) / Math.max(1, r.speed);
      if (r.me) this.onPlayerFinish();
    }
    if (r.me && !r.finished && r.lap !== r.lastLap) {
      r.lastLap = r.lap;
      this.ctx.ui.raceCount(r.lap === LAPS ? 'Final lap!' : `Lap ${r.lap}`, false);
      this.lapMsgT = 1.6;
      audio.chime(r.lap === LAPS ? 12 : 7, 0.3);
      this.track.crowd.excite = 0.8;
    }
    // Animation.
    this.place(r, dt);
    const moving = r.speed > 0.6;
    r.pet.update(dt, { moving, speed: clamp(r.speed / 9, 0, 2.4), flying: r.pet.flying || (r.abilityT > 0 && r.abilityKind === 'fly') });
    const pose = r.airborne ? 'leap' : r.boosting || (r.abilityT > 0 && r.abilityKind === 'dash') ? 'tuck' : 'ride';
    if (this.phase === 'race' || this.phase === 'finish') r.rider.setPose(r.finished && r.me ? 'cheer' : pose);
    r.rider.update(dt, this.t, { wind: clamp01(r.speed / 25), bounce: r.airborne ? 0 : Math.abs(Math.sin(r.pet.phase || 0)) * 0.05 * clamp01(r.speed / 8) });
    // Dust from the paws.
    if (moving && !r.airborne && !r.pet.flying && r.group.position.distanceToSquared(this.camera.position) < 2500) {
      r.dustT -= dt * r.speed;
      if (r.dustT <= 0) {
        r.dustT = 1.2;
        this.dust.burst(r.group.position, 2, { speed: 0.6, up: 0.4, size: 0.6, life: 0.9, grow: 1.8, drag: 2.5, color: [0.55, 0.46, 0.38], alpha: 0.28, radius: 0.8 });
      }
    }
    if (r.digging && Math.random() < 0.7) this.dust.burst(r.group.position, 2, { speed: 1.5, up: 1.5, size: 0.4, life: 0.8, grow: 1.5, color: [0.45, 0.36, 0.28], alpha: 0.4 });
    if (r.abilityT > 0 && r.abilityKind === 'firetrail' && Math.random() < 0.9) { const p = r.group.position; this.fx.emit(p.x, p.y + 0.2, p.z, (Math.random() - 0.5), 1 + Math.random(), (Math.random() - 0.5), { size: 0.35, life: 0.9, color: [3.5, 1.2, 0.2], grow: 1, drag: 1 }); }
  }

  breakObstacle(o, r) {
    o.broken = 1;
    o.mesh.visible = false;
    for (let i = 0; i < 14; i++) this.rocks.spawn(o.mesh.position.clone().add(V(0, 0.5, 0)), V((Math.random() - 0.5) * 8, 3 + Math.random() * 5, (Math.random() - 0.5) * 8), { scale: 0.15 + Math.random() * 0.2, life: 2.5 });
    this.dust.burst(o.mesh.position, 16, { speed: 2.5, size: 0.7, life: 1.2, grow: 2, color: [0.5, 0.42, 0.34], alpha: 0.4 });
    if (r.me) { audio.boom(0.6, 60); this.shake = Math.max(this.shake, 0.5); }
    setTimeout(() => { if (this.active) { o.broken = 0; o.mesh.visible = true; } }, 9000);
  }

  // ---------------------------------------------------------- phases
  endGrow() {
    this.phase = 'count';
    this.phaseT = 0;
    this.me.pet.group.scale.setScalar(this.me.rideScale);
    this.me.gear.visible = true;
    this.me.x = this.me.homeX;
    this.me.rider.setPose('ride', true);
    this.me.rider.group.position.set(0, this.me.seatY - 0.92 * 0.92 + 0.05, -0.05);
    this.runeMat.opacity = 0;
    this.cracks.forEach((c) => { c.material.opacity = 0; });
    this.ctx.ui.letterbox(false);
    this.ctx.ui.skipNote(null);
    this.ctx.ui.raceHUD(true);
    this.counted = 0;
  }

  onPlayerFinish() {
    const me = this.me;
    const others = this.racers.filter((r) => r !== me);
    const close = others.some((r) => (r.finished && Math.abs(r.finishTime - me.finishTime) < 0.6) || (!r.finished && (LAPS * this.track.length - r.s) / Math.max(1, r.speed) < 0.6));
    this.phase = 'finish';
    this.phaseT = 0;
    this.track.crowd.excite = 1;
    audio.cheer();
    audio.setCrowd(0.8);
    if (close) {
      this.photo = true;
      this.timeScale = 0.2;
      this.ctx.ui.raceCount('Photo finish!', true);
      this.ctx.post.u.uFlash.value.set(1, 1, 1, this.ctx.settings().reduceFlashing ? 0.08 : 0.7);
      audio.boom(0.5, 80);
    } else {
      const place = 1 + others.filter((r) => r.finished).length;
      this.ctx.ui.raceCount(place === 1 ? 'You win!' : `Finished ${['1st', '2nd', '3rd', '4th', '5th', '6th'][place - 1]}`, place === 1);
    }
  }

  standings() {
    const L = this.track.length;
    return [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.s - a.s;
    }).map((r) => ({ r, est: r.finished ? r.finishTime : this.raceT + (LAPS * L - r.s) / Math.max(4, r.speed || r.top) }));
  }

  buildPodium() {
    const f = this.track.frameAt(14, {});
    const side = V(f.side.x, 0, f.side.z).normalize();
    const center = f.p.clone().addScaledVector(side, -(ROAD_W / 2 + 0)).add(V(0, 0, 0));
    center.copy(f.p);
    const g = new THREE.Group();
    g.position.copy(center);
    g.rotation.y = Math.atan2(f.t.x, f.t.z) + Math.PI / 2;
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2626, roughness: 0.5, metalness: 0.3 });
    const blocks = [[0, 1.4, '1', '#ffd34d'], [-2.3, 0.95, '2', '#d8dde6'], [2.3, 0.6, '3', '#d8884a']].map(([x, h, n, c]) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(2.2, h, 2.2), mat);
      b.position.set(x, h / 2, 0);
      b.castShadow = b.receiveShadow = true;
      g.add(b);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2 * 0.5), new THREE.MeshBasicMaterial({ map: textTexture(n, { w: 256, h: 128, font: '900 110px Cinzel, Georgia, serif', color: c }), transparent: true }));
      label.position.set(x, h / 2, 1.11);
      g.add(label);
      return { x, h };
    });
    this.scene.add(g);
    g.updateMatrixWorld(true);
    this.podium = g;
    this.podiumBlocks = blocks;
  }

  startPodium() {
    this.phase = 'podium';
    this.phaseT = 0;
    this.timeScale = 1;
    const st = this.standings();
    this.final = st;
    this.buildPodium();
    this.ctx.ui.raceHUD(false);
    this.ctx.ui.letterbox(true);
    this.ctx.ui.skipNote('Click to continue');
    this.ctx.post.u.uBlur.value = 0;
    // Everyone else leaves the track; the top three take the podium.
    for (const r of this.racers) r.group.visible = false;
    st.slice(0, 3).forEach(({ r }, i) => {
      const b = this.podiumBlocks[i];
      r.group.visible = true;
      r.group.position.copy(this.podium.localToWorld(V(b.x, b.h, 0)));
      r.group.quaternion.copy(this.podium.quaternion);
      r.group.rotateY(Math.PI / 2 * 0);
      r.pet.group.scale.setScalar(r.rideScale * 0.35);
      r.pet.group.position.set(0.7, 0, 0.2);
      r.rider.group.position.set(0, 0, 0);
      r.rider.setPose(i === 0 ? 'cheer' : 'wave', true);
      r.podiumIdx = i;
    });
    const myPlace = st.findIndex((e) => e.r.me) + 1;
    const prize = myPlace <= 3 ? this.league.prizes[myPlace - 1] : 0;
    this.result = {
      place: myPlace,
      prize,
      order: st.map(({ r, est }, i) => ({ name: r.name, me: r.me, time: fmtTime(est), prize: i < 3 ? this.league.prizes[i] : 0 })),
    };
    audio.cheer();
    audio.setMusic('race');
    if (prize > 0) audio.coins(14);
  }

  finish() {
    if (!this.active) return;
    this.active = false;
    const { ctx } = this;
    if (this.gallop && this.gallop.stop) this.gallop.stop();
    audio.setCrowd(0);
    ctx.ui.raceHUD(false);
    ctx.ui.letterbox(false);
    ctx.ui.skipNote(null);
    ctx.post.setScene(ctx.scene, ctx.camera);
    ctx.post.u.uFade.value = 0;
    ctx.post.u.uBlur.value = 0;
    if (this.podium) { this.scene.remove(this.podium); this.podium = null; }
    this.resolve(this.result);
  }

  // ------------------------------------------------------------ update
  update(rawDt, time) {
    if (!this.active) return;
    const { ctx } = this;
    const dt = rawDt * this.timeScale;
    this.t += rawDt;
    this.phaseT += rawDt;
    this.track.update(this.t, dt);
    const u = ctx.post.u;
    if (this.fadeOut > 0) { this.fadeOut -= rawDt; u.uFade.value = Math.max(0, this.fadeOut * 1.6); }
    if (this.lapMsgT > 0) { this.lapMsgT -= rawDt; if (this.lapMsgT <= 0 && this.phase === 'race') ctx.ui.raceCount('', false); }

    if (this.phase === 'grow') this.updateGrow(rawDt);
    else if (this.phase === 'count') this.updateCount(rawDt);
    if (this.phase === 'race' || this.phase === 'finish') {
      this.raceT += dt;
      // Light rubber-banding keeps the pack together without deciding the race.
      for (const r of this.racers) {
        if (r.me) continue;
        const gap = r.s - this.me.s;
        r.rubber = 1 + clamp(-gap / 60, -1, 1) * 0.05;
      }
      for (const r of this.racers) this.updateRacer(r, dt);
      if (this.phase === 'finish') {
        if (this.photo && this.phaseT > 1.6) { this.timeScale = 1; this.photo = false; const st = this.standings(); const place = st.findIndex((e) => e.r.me) + 1; ctx.ui.raceCount(place === 1 ? 'You win!' : `Finished ${['1st', '2nd', '3rd', '4th', '5th', '6th'][place - 1]}`, place === 1); }
        // Fast-forward the field a little, then go to the podium.
        if (!this.photo && this.phaseT > 3.5) this.startPodium();
      }
    } else if (this.phase !== 'podium') {
      for (const r of this.racers) { if (!(r.me && this.phase === 'grow')) { this.place(r, dt); r.pet.update(dt, { moving: false }); } r.rider.update(dt, this.t, { wind: 0.1, wave: r.me && this.phase === 'grow' && this.phaseT < 4.4 }); }
    }
    if (this.phase === 'podium') this.updatePodium(rawDt);
    for (let i = this.fireTrail.length - 1; i >= 0; i--) { this.fireTrail[i].life -= dt; if (this.fireTrail[i].life <= 0) this.fireTrail.splice(i, 1); }
    this.fx.update(dt); this.dust.update(dt); this.confetti.update(dt); this.coins.update(dt); this.rocks.update(dt);
    // Camera.
    if (this.phase === 'race' || this.phase === 'count' || this.phase === 'finish') this.chaseCam(rawDt);
    const cam = this.camera;
    if (this.shake > 0) {
      const sh = this.shake * (ctx.settings().reduceFlashing ? 0.2 : 1) * 0.25;
      cam.position.add(V((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0).applyQuaternion(cam.quaternion));
      this.shake = Math.max(0, this.shake - rawDt * 2);
    }
    cam.fov += (this.camFov - cam.fov) * Math.min(1, rawDt * 3);
    cam.updateProjectionMatrix();
    // Shadow light follows the camera.
    const focus = this.me.group.position;
    this.sun.position.copy(focus).add(V(18, 40, 12));
    this.sun.target.position.copy(focus);
    // HUD.
    if (this.phase === 'race' || this.phase === 'finish' || this.phase === 'count') {
      const st = this.standings();
      ctx.ui.raceUpdate({
        pos: st.findIndex((e) => e.r.me) + 1,
        lap: this.me.lap,
        finished: this.me.finished,
        speed: this.me.speed * 3.6,
        boost: this.me.boost,
        ability: this.me.ability,
        abilityName: ABILITY_NAMES[this.me.petData.ability] + (this.me.ability >= 1 ? ' ready' : ''),
        board: st.map((e) => ({ name: e.r.name, me: e.r.me })),
      });
      if (this.gallop) this.gallop(clamp01(this.me.speed / 20) * (this.me.airborne || this.me.pet.flying ? 0.2 : 1));
    }
    u.uFlash.value.w = Math.max(0, u.uFlash.value.w - rawDt * 2);
    ctx.post.render(rawDt, time);
  }

  updateGrow(dt) {
    const me = this.me;
    const t = this.phaseT;
    // 0–1.3 s: the pet trots onto the glowing rune platform and looks back at you.
    const walk = clamp01((t - 0.1) / 1.2);
    me.x = me.homeX + 4.5 * (1 - ease.inOut(walk));
    this.place(me, dt);
    const lookBack = clamp01((t - 1.2) / 0.4);
    me.pet.group.rotation.y = walk < 1 ? Math.PI / 2 * Math.sin(walk * Math.PI) * 0.9 : Math.PI * 0.85 * ease.inOut(lookBack) * (t < 3.9 ? 1 : 1 - clamp01((t - 3.9) / 0.4));
    me.pet.update(dt, { moving: walk > 0 && walk < 1, speed: 0.8 });
    this.runeMat.opacity = clamp01((t - 0.3) / 0.6) * (0.75 + 0.25 * Math.sin(t * 6));
    this.rune.rotateZ(dt * 0.4);
    const p = me.group.position;
    // Camera circles the platform.
    const ang = 0.5 + t * 0.42;
    const rad = 3.4 + ease.inOut(clamp01((t - 1.6) / 2.6)) * 4.2;
    const f = me.frame || this.track.frameAt(me.s, {});
    const dir = f.t.clone().negate().applyAxisAngle(f.up, ang);
    this.camPos.copy(p).addScaledVector(dir, rad).add(V(0, 1.1 + rad * 0.28, 0));
    const curH = me.pet.group.scale.x * me.pet.height;
    this.camLook.copy(p).add(V(0, 0.3 + curH * 0.6, 0));
    this.camera.position.lerp(this.camPos, t < 0.05 ? 1 : Math.min(1, dt * 3));
    this.camera.lookAt(this.camLook);
    this.camFov = 55;
    if (t < 0.05) this.camera.fov = 55;
    // Crystal energy spirals around the pet.
    if (t > 1.0 && t < 4.4) {
      for (let i = 0; i < 5; i++) {
        const a = t * 6 + i * 1.26;
        const r = 2.2 - clamp01((t - 1) / 3.4) * 0.9;
        const h = ((t * 0.7 + i * 0.2) % 1) * (1 + curH * 1.4);
        const q = p.clone().add(V(Math.cos(a) * r, 0.1 + h, Math.sin(a) * r));
        this.fx.emit(q.x, q.y, q.z, 0, 0.4, 0, { size: 0.12, life: 0.9, color: [0.6, 2.2, 3.2], attract: [p.x, p.y + curH * 0.5, p.z, 0.9] });
      }
    }
    if (t > 1.0 && !this.grewSfx) { this.grewSfx = true; audio.riser(3.2, 0.3, 200, 1600); audio.chime(0, 0.25); }
    // Three growth pulses, each with a thud and a crack in the ground.
    const pulses = [1.9, 2.75, 3.6];
    const steps = [1, 1 + (me.rideScale - 1) * 0.3, 1 + (me.rideScale - 1) * 0.62, me.rideScale];
    let scale = 1;
    pulses.forEach((pt, i) => { if (t >= pt) scale = steps[i] + (steps[i + 1] - steps[i]) * ease.back(clamp01((t - pt) / 0.38)); });
    me.pet.group.scale.setScalar(scale);
    while (this.pulsed < 3 && t >= pulses[this.pulsed]) {
      const i = this.pulsed++;
      audio.boom(0.55 + i * 0.15, 42 - i * 4);
      this.shake = Math.max(this.shake, 0.4 + i * 0.2);
      const c = this.cracks[i];
      c.material.opacity = 1;
      c.scale.setScalar(2.4 + i * 1.6);
      this.dust.burst(p, 16 + i * 8, { speed: 2.5 + i, size: 0.8, life: 1.2, grow: 2, drag: 2, color: [0.5, 0.42, 0.34], alpha: 0.35, radius: 1.5 + i });
      this.fx.burst(p.clone().add(V(0, curH * 0.5, 0)), 50, { speed: 3, size: 0.1, life: 0.7, drag: 1.5, color: () => [0.6, 2.2, 3.2] });
      me.pet.react();
    }
    this.cracks.forEach((c) => { c.material.opacity = Math.max(0, c.material.opacity - dt * 0.25); });
    // Saddle and armour appear in a flash, then the roar.
    if (t > 4.0 && !me.gear.visible) {
      me.gear.visible = true;
      this.fx.burst(p.clone().add(V(0, me.seatY, 0)), 120, { speed: 4, size: 0.1, life: 0.8, drag: 1.6, color: () => [3, 2.6, 1.6] });
      audio.forge(2);
      audio.sparkle(10, 0.3);
    }
    if (t > 4.2 && !this.roared) {
      this.roared = true;
      audio.roar(me.petId, null, 0.85);
      this.shake = Math.max(this.shake, 0.5);
    }
    // The rider leaps onto its back.
    const seat = V(0, me.seatY - 0.92 * 0.92 + 0.05, -0.05);
    const startP = V(1.8, 0, -0.8);
    if (t > 4.5) {
      const k = clamp01((t - 4.5) / 0.75);
      me.rider.setPose(k < 0.85 ? 'leap' : 'ride');
      me.rider.group.position.lerpVectors(startP, seat, ease.out(k));
      me.rider.group.position.y += Math.sin(k * Math.PI) * 1.3;
      if (k >= 1 && !this.landedSfx) { this.landedSfx = true; audio.whoosh(0.2); }
    } else me.rider.group.position.copy(startP);
    // The camera swings behind for the countdown.
    if (t > 5.2) {
      const k = ease.inOut(clamp01((t - 5.2) / 0.8));
      const behind = p.clone().addScaledVector(f.t, -6.2).addScaledVector(f.up, 2.5);
      this.camera.position.lerp(behind, k);
      this.camera.lookAt(p.clone().addScaledVector(f.t, 7).addScaledVector(f.up, 1.2));
    }
    if (t > 6.0) this.endGrow();
  }

  updateCount(dt) {
    const t = this.phaseT;
    const steps = [0.6, 1.4, 2.2, 3.0];
    while (this.counted < 4 && t >= steps[this.counted]) {
      const n = this.counted;
      this.counted++;
      if (n < 3) { this.track.setLamps(n + 1); this.ctx.ui.raceCount(String(3 - n)); audio.countBeep(false); }
      else {
        this.track.setLamps(4, true);
        this.ctx.ui.raceCount('GO!', true);
        audio.countBeep(true);
        audio.setMusic('race');
        audio.setCrowd(0.7);
        this.track.crowd.excite = 1;
        this.phase = 'race';
        this.phaseT = 0;
        this.lapMsgT = 1.0;
        // A good launch: holding W at the green gives a little kick.
        if (input.down('KeyW') || input.down('ArrowUp') || input.touch) { this.me.speed = this.me.top * 0.35; audio.whoosh(0.25); }
      }
    }
  }

  chaseCam(dt) {
    const me = this.me;
    const f = me.frame || this.track.frameAt(me.s, {});
    const spd = clamp01(me.speed / 30);
    const back = 6.2 + spd * 1.6;
    const want = me.group.position.clone().addScaledVector(f.t, -back).addScaledVector(f.up, 2.5 + spd * 0.4).addScaledVector(f.side, me.visSteer * -0.8);
    want.y = Math.max(want.y, me.group.position.y + 1.6);
    const look = me.group.position.clone().addScaledVector(f.t, 7).addScaledVector(f.up, 1.2);
    const a = Math.min(1, dt * 6);
    this.camera.position.lerp(want, a);
    this.camLook.lerp(look, a);
    this.camera.up.lerp(V(0, 1, 0).lerp(f.up, 0.4).normalize(), Math.min(1, dt * 2)).normalize();
    this.camera.lookAt(this.camLook);
    this.camFov = 68 + spd * 16 + (me.boosting ? 8 : 0);
    const blur = clamp01((me.speed - 14) / 20) * 0.8 + (me.boosting ? 0.5 : 0) + (me.abilityT > 0 && (me.abilityKind === 'dash' || me.abilityKind === 'fly') ? 0.6 : 0);
    const u = this.ctx.post.u;
    u.uBlur.value += (blur * (this.ctx.settings().reduceFlashing ? 0.5 : 1) - u.uBlur.value) * Math.min(1, dt * 4);
    // Glowing trail behind your pet while boosting.
    if (me.boosting || (me.abilityT > 0 && me.abilityKind !== 'firetrail')) {
      const tail = me.group.position.clone().addScaledVector(f.t, -me.box.max.z * me.rideScale * 0.9).addScaledVector(f.up, me.seatY * 0.6);
      for (let i = 0; i < 3; i++) this.fx.emit(tail.x + (Math.random() - 0.5) * 0.6, tail.y + (Math.random() - 0.5) * 0.6, tail.z + (Math.random() - 0.5) * 0.6, 0, 0, 0, { size: 0.35, life: 0.5, color: me.boosting ? [0.5, 1.6, 3.0] : [2.4, 1.4, 0.6], grow: -0.6, alpha: 0.8 });
    }
    // Speed streaks when going fast or boosting.
    const streak = me.boosting || (me.abilityT > 0 && (me.abilityKind === 'dash' || me.abilityKind === 'fly')) ? 6 : spd > 0.6 ? 2 : 0;
    for (let i = 0; i < streak; i++) {
      const p = this.camera.position.clone().addScaledVector(f.t, 8 + Math.random() * 8).addScaledVector(f.side, (Math.random() - 0.5) * 10).addScaledVector(f.up, (Math.random() - 0.3) * 5);
      const v = f.t.clone().multiplyScalar(-45);
      this.fx.emit(p.x, p.y, p.z, v.x, v.y, v.z, { size: 0.05, life: 0.35, color: [1.6, 1.8, 2.2], alpha: 0.6 });
    }
  }

  updatePodium(dt) {
    const t = this.phaseT;
    const c = this.podium.position;
    const front = V(0, 0, 1).applyQuaternion(this.podium.quaternion);
    const ang = Math.sin(t * 0.3) * 0.35;
    const camP = c.clone().addScaledVector(front.clone().applyAxisAngle(V(0, 1, 0), ang), 9).add(V(0, 3.2, 0));
    this.camera.up.set(0, 1, 0);
    this.camera.position.lerp(camP, t < 0.1 ? 1 : Math.min(1, dt * 2));
    this.camera.lookAt(c.clone().add(V(0, 2.0, 0)));
    this.camFov = 50;
    for (const { r } of this.final.slice(0, 3)) {
      r.pet.update(dt, { moving: false });
      r.rider.update(dt, this.t, { wind: 0.2, wave: r.podiumIdx > 0, bounce: r.podiumIdx === 0 ? Math.abs(Math.sin(this.t * 6)) * 0.12 : 0 });
    }
    // Confetti and fireworks.
    if (Math.random() < 0.9) {
      for (let i = 0; i < 6; i++) {
        const p = c.clone().add(V((Math.random() - 0.5) * 14, 8 + Math.random() * 3, (Math.random() - 0.5) * 8));
        const col = new THREE.Color().setHSL(Math.random(), 0.85, 0.6);
        this.confetti.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 1.5, -1, (Math.random() - 0.5) * 1.5, { size: 0.14, life: 5, color: [col.r * 1.4, col.g * 1.4, col.b * 1.4], gravity: 0.8, drag: 0.9, spin: (Math.random() - 0.5) * 12 });
      }
    }
    if (Math.random() < 0.025) {
      const p = c.clone().add(V((Math.random() - 0.5) * 30, 14 + Math.random() * 8, -8 - Math.random() * 10));
      const col = new THREE.Color().setHSL(Math.random(), 1, 0.6);
      this.fx.burst(p, 160, { speed: 8, size: 0.14, life: 1.6, gravity: 3, drag: 1.2, color: [col.r * 3, col.g * 3, col.b * 3] });
      audio.boom(0.25, 90);
    }
    // Coin shower onto your block if you placed.
    const mine = this.final.findIndex((e) => e.r.me);
    if (mine >= 0 && mine < 3 && t < 3.5 && Math.random() < 0.8) {
      const b = this.podiumBlocks[mine];
      const top = this.podium.localToWorld(V(b.x, b.h, 0));
      this.coins.floorY = top.y;
      for (let i = 0; i < 2; i++) this.coins.spawn(top.clone().add(V((Math.random() - 0.5) * 1.6, 5 + Math.random() * 2, (Math.random() - 0.5) * 1.6)), V((Math.random() - 0.5), -2, (Math.random() - 0.5)), { scale: 0.12, life: 4, restitution: 0.3 });
      if (Math.random() < 0.15) audio.coins(2);
    }
    if (t > 9) this.finish();
  }
}
