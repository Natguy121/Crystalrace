// Procedural pets with fur, scales or stone, walk cycles, breathing, blinking
// eyes, swaying tails and flapping wings. Forward is +Z. Built at "mine size";
// the race scales them up to mount size.
import * as THREE from 'three';
import { furMaps, scaleMaps, rockMaps, softSprite } from '../gfx/textures.js';
import { makeCrystalMaterial } from '../world/crystals.js';
import { PETS } from '../data/pets.js';

function fur(color, sheen = 0xffffff, normalScale = 0.6) {
  const f = furMaps(256, 9);
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.92, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(sheen), normalMap: f.normalMap, normalScale: new THREE.Vector2(normalScale, normalScale) });
}
function scales(color, emissive = 0x000000, ei = 0) {
  const s = scaleMaps(256, 21);
  const n = s.normalMap.clone();
  n.repeat.set(3, 3);
  n.needsUpdate = true;
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.3, normalMap: n, normalScale: new THREE.Vector2(1, 1), emissive, emissiveIntensity: ei });
}
function stone(color = 0x8a8580) {
  const r = rockMaps(512, 11, 'cave');
  return new THREE.MeshStandardMaterial({ map: r.map, normalMap: r.normalMap, color, roughness: 0.9, flatShading: true });
}
const plain = (color, rough = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });

function ellipsoid(rx, ry, rz, mat, seg = 24) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)), mat);
  m.scale.set(rx, ry, rz);
  m.castShadow = true;
  return m;
}
function capsule(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.castShadow = true;
  return m;
}

class Rig {
  constructor(id) {
    this.id = id;
    this.group = new THREE.Group();
    this.root = new THREE.Group();
    this.group.add(this.root);
    this.legs = [];
    this.tail = [];
    this.wings = [];
    this.eyes = [];
    this.phase = 0;
    this.blinkT = 2 + Math.random() * 3;
    this.blinking = 0;
    this.jumpT = -1;
    this.t = 0;
    this.height = 0.2;
    this.flying = false;
    this.hover = 0;
    this.feet = [];
    this.mats = [];
  }

  addEyes(parent, positions, r, iris = 0x111111, glow = null) {
    for (const p of positions) {
      const g = new THREE.Group();
      g.position.copy(p);
      const white = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), glow ? new THREE.MeshBasicMaterial({ color: glow }) : plain(0xf6f2ea, 0.2));
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.62, 12, 8), glow ? new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).multiplyScalar(2) }) : new THREE.MeshPhysicalMaterial({ color: iris, roughness: 0.05, clearcoat: 1 }));
      pupil.position.z = r * 0.5;
      const hl = new THREE.Mesh(new THREE.SphereGeometry(r * 0.18, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      hl.position.set(r * 0.25, r * 0.3, r * 0.95);
      g.add(white, pupil, hl);
      parent.add(g);
      this.eyes.push(g);
    }
  }

  addLeg(parent, pos, upper, lower, r, mat, pawMat, phase) {
    const hip = new THREE.Group();
    hip.position.copy(pos);
    const u = capsule(r, upper, mat);
    u.position.y = -upper / 2;
    const knee = new THREE.Group();
    knee.position.y = -upper;
    const l = capsule(r * 0.8, lower, mat);
    l.position.y = -lower / 2;
    const paw = ellipsoid(r * 1.2, r * 0.6, r * 1.5, pawMat || mat, 10);
    paw.position.set(0, -lower - r * 0.3, r * 0.5);
    knee.add(l, paw);
    hip.add(u, knee);
    parent.add(hip);
    this.legs.push({ hip, knee, phase, foot: paw });
    this.feet.push(paw);
    return hip;
  }

  addTail(parent, pos, n, len, r0, mat, dir = new THREE.Vector3(0, 0.2, -1)) {
    let p = parent;
    const d = dir.clone().normalize();
    const segLen = len / n;
    for (let i = 0; i < n; i++) {
      const j = new THREE.Group();
      j.position.copy(i === 0 ? pos : d.clone().multiplyScalar(segLen));
      const r = r0 * (1 - i / (n + 1));
      const s = capsule(r, segLen * 0.7, mat);
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      s.position.copy(d).multiplyScalar(segLen / 2);
      j.add(s);
      p.add(j);
      this.tail.push(j);
      p = j;
    }
    return p;
  }

  update(dt, { moving = false, speed = 1, flying = this.flying } = {}) {
    this.t += dt;
    const t = this.t;
    const gait = moving ? 1 : 0;
    this.gait = (this.gait ?? 0) + (gait - (this.gait ?? 0)) * Math.min(1, dt * 6);
    this.phase += dt * (6 + speed * 9) * this.gait;
    for (const l of this.legs) {
      const s = Math.sin(this.phase + l.phase);
      l.hip.rotation.x = s * 0.7 * this.gait;
      l.knee.rotation.x = Math.max(0, -Math.cos(this.phase + l.phase)) * 0.9 * this.gait;
    }
    const breathe = 1 + Math.sin(t * 2.2) * 0.025;
    this.root.scale.set(1, breathe, 1);
    this.root.position.y = Math.abs(Math.sin(this.phase)) * 0.04 * this.gait * this.height * 4 + (flying ? Math.sin(t * 3) * 0.03 + this.hover : 0);
    this.tail.forEach((j, i) => { j.rotation.y = Math.sin(t * 2.6 - i * 0.7) * (0.25 + 0.2 * this.gait); j.rotation.x = Math.sin(t * 1.3 - i * 0.5) * 0.08; });
    const flap = flying ? 14 : 3;
    this.wings.forEach((w, i) => { w.rotation.z = (i ? -1 : 1) * (Math.sin(t * flap) * (flying ? 0.8 : 0.15) + (flying ? 0.1 : 0.9)); });
    if (this.head) {
      this.head.rotation.y = Math.sin(t * 0.6) * 0.35 * (1 - this.gait);
      this.head.rotation.x = Math.sin(t * 0.9) * 0.08;
    }
    // Blink.
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinking = 0.13; this.blinkT = 2 + Math.random() * 4; }
    if (this.blinking > 0) this.blinking -= dt;
    const eyeY = this.blinking > 0 ? 0.12 : 1;
    for (const e of this.eyes) e.scale.y = eyeY;
    // Reaction jump.
    if (this.jumpT >= 0) {
      this.jumpT += dt;
      const k = this.jumpT / 0.7;
      this.root.position.y += Math.sin(Math.min(1, k) * Math.PI) * this.height * 1.6;
      this.root.rotation.y = Math.min(1, k) * Math.PI * 2;
      if (k >= 1) { this.jumpT = -1; this.root.rotation.y = 0; }
    }
    if (this.extra) this.extra(t, dt);
  }

  react() { if (this.jumpT < 0) this.jumpT = 0; }
}

export function buildPet(id) {
  const r = new Rig(id);
  const R = r.root;
  switch (id) {
    case 'mouse': {
      const m = fur(0x8a8580, 0xd8d0c8);
      const pink = plain(0xe8a0a8, 0.5);
      const body = ellipsoid(0.07, 0.06, 0.1, m); body.position.y = 0.075; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.1, 0.1); R.add(head); r.head = head;
      head.add(ellipsoid(0.05, 0.045, 0.055, m));
      const snout = ellipsoid(0.025, 0.022, 0.04, m); snout.position.set(0, -0.008, 0.045); head.add(snout);
      const nose = ellipsoid(0.009, 0.008, 0.008, pink); nose.position.set(0, -0.004, 0.084); head.add(nose);
      for (const s of [-1, 1]) {
        const ear = ellipsoid(0.034, 0.034, 0.006, pink); ear.position.set(s * 0.04, 0.045, -0.005); ear.rotation.y = s * 0.3; head.add(ear);
        for (let k = 0; k < 3; k++) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 0.07, 3), plain(0xeeeeee));
          w.rotation.z = Math.PI / 2 + (k - 1) * 0.2; w.position.set(s * 0.04, -0.005, 0.07); head.add(w);
        }
      }
      r.addEyes(head, [new THREE.Vector3(-0.024, 0.012, 0.042), new THREE.Vector3(0.024, 0.012, 0.042)], 0.012);
      for (const [x, z, p] of [[-0.04, 0.05, 0], [0.04, 0.05, Math.PI], [-0.04, -0.05, Math.PI], [0.04, -0.05, 0]]) r.addLeg(R, new THREE.Vector3(x, 0.06, z), 0.03, 0.025, 0.011, m, pink, p);
      r.addTail(R, new THREE.Vector3(0, 0.06, -0.095), 6, 0.16, 0.006, pink);
      r.height = 0.12;
      break;
    }
    case 'bat': {
      const m = fur(0x3a2e2a, 0x8a6a5a);
      const mem = new THREE.MeshPhysicalMaterial({ color: 0x4a2e2a, roughness: 0.6, sheen: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
      const body = ellipsoid(0.05, 0.06, 0.05, m); body.position.y = 0.0; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.07, 0.02); R.add(head); r.head = head;
      head.add(ellipsoid(0.04, 0.036, 0.04, m));
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 8), m); ear.position.set(s * 0.024, 0.045, 0); ear.rotation.z = -s * 0.25; head.add(ear);
        const wing = new THREE.Group(); wing.position.set(s * 0.04, 0.02, 0);
        const shape = new THREE.Shape();
        shape.moveTo(0, 0); shape.lineTo(0.09, 0.05); shape.lineTo(0.18, 0.02); shape.quadraticCurveTo(0.15, -0.02, 0.13, -0.06); shape.quadraticCurveTo(0.1, -0.03, 0.08, -0.07); shape.quadraticCurveTo(0.05, -0.04, 0.02, -0.06); shape.lineTo(0, 0);
        const wm = new THREE.Mesh(new THREE.ShapeGeometry(shape), mem);
        wm.rotation.x = -Math.PI / 2;
        wm.scale.x = s;
        wing.add(wm);
        R.add(wing);
        r.wings.push(wing);
      }
      r.addEyes(head, [new THREE.Vector3(-0.016, 0.008, 0.032), new THREE.Vector3(0.016, 0.008, 0.032)], 0.009, 0x111111, 0xffd27a);
      // The lantern it carries.
      const lantern = new THREE.Group();
      lantern.position.set(0, -0.09, 0.0);
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.03, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.4, 0.9) }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(1.6, 0.9, 0.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(0.25);
      lantern.add(glass, halo);
      R.add(lantern);
      r.flying = true;
      r.hover = 0.0;
      r.height = 0.12;
      r.extra = (t) => { lantern.rotation.z = Math.sin(t * 3) * 0.3; };
      break;
    }
    case 'mole': {
      const m = fur(0x2e2622, 0x6a5a50, 0.3);
      const pink = plain(0xf0a0b0, 0.5);
      const claw = plain(0xf2eadc, 0.4);
      const body = ellipsoid(0.1, 0.075, 0.13, m); body.position.y = 0.08; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.085, 0.12); R.add(head); r.head = head;
      head.add(ellipsoid(0.06, 0.05, 0.06, m));
      const nose = new THREE.Group(); nose.position.set(0, 0, 0.065); head.add(nose);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.005, 0.016, 2, 6), pink);
        t.position.set(Math.cos(a) * 0.014, Math.sin(a) * 0.014, 0.004);
        t.rotation.set(Math.sin(a) * 1.2, 0, -a + Math.PI / 2);
        t.rotation.z = a - Math.PI / 2;
        nose.add(t);
      }
      r.addEyes(head, [new THREE.Vector3(-0.03, 0.018, 0.045), new THREE.Vector3(0.03, 0.018, 0.045)], 0.005);
      for (const [x, z, p] of [[-0.07, 0.08, 0], [0.07, 0.08, Math.PI], [-0.06, -0.08, Math.PI], [0.06, -0.08, 0]]) {
        const hip = r.addLeg(R, new THREE.Vector3(x, 0.06, z), 0.02, 0.02, 0.02, m, z > 0 ? pink : m, p);
        if (z > 0) for (let k = 0; k < 4; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.035, 5), claw); c.position.set((k - 1.5) * 0.012, -0.055, 0.04); c.rotation.x = Math.PI / 2; hip.add(c); }
      }
      r.addTail(R, new THREE.Vector3(0, 0.07, -0.13), 2, 0.04, 0.01, pink);
      r.height = 0.16;
      break;
    }
    case 'fox': {
      const m = fur(0xd2652a, 0xffb070);
      const white = fur(0xf4ece0, 0xffffff);
      const dark = fur(0x2a1a14);
      const cr = makeCrystalMaterial({ color: '#4fd8ff', color2: '#d8fbff', glow: 1.2 });
      const body = ellipsoid(0.08, 0.08, 0.17, m); body.position.y = 0.2; R.add(body);
      const chest = ellipsoid(0.06, 0.065, 0.06, white); chest.position.set(0, 0.18, 0.12); R.add(chest);
      const head = new THREE.Group(); head.position.set(0, 0.27, 0.2); R.add(head); r.head = head;
      head.add(ellipsoid(0.07, 0.065, 0.07, m));
      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 10), white); snout.rotation.x = Math.PI / 2; snout.position.set(0, -0.02, 0.09); head.add(snout);
      const nose = ellipsoid(0.012, 0.01, 0.01, plain(0x111111, 0.2)); nose.position.set(0, -0.02, 0.14); head.add(nose);
      for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 4), m); ear.position.set(s * 0.04, 0.08, -0.01); ear.rotation.z = -s * 0.2; head.add(ear); }
      r.addEyes(head, [new THREE.Vector3(-0.032, 0.015, 0.055), new THREE.Vector3(0.032, 0.015, 0.055)], 0.012, 0x3a2200);
      for (const [x, z, p] of [[-0.045, 0.12, 0], [0.045, 0.12, Math.PI], [-0.045, -0.12, Math.PI], [0.045, -0.12, 0]]) r.addLeg(R, new THREE.Vector3(x, 0.17, z), 0.08, 0.075, 0.018, m, dark, p);
      const tip = r.addTail(R, new THREE.Vector3(0, 0.22, -0.16), 5, 0.3, 0.05, m, new THREE.Vector3(0, 0.4, -1));
      const tipW = ellipsoid(0.04, 0.04, 0.06, white); tipW.position.z = -0.02; tip.add(tipW);
      for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(new THREE.OctahedronGeometry(0.025, 0), cr); sp.scale.y = 2; sp.position.set(0, 0.27 + Math.sin(i) * 0.005, 0.08 - i * 0.05); sp.rotation.x = -0.4; R.add(sp); }
      r.height = 0.3;
      break;
    }
    case 'salamander': {
      const m = scales(0xe0521a, 0xff3a00, 0.15);
      const spots = plain(0x1a0a06, 0.5);
      const body = ellipsoid(0.07, 0.05, 0.2, m); body.position.y = 0.07; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.08, 0.22); R.add(head); r.head = head;
      head.add(ellipsoid(0.06, 0.035, 0.07, m));
      r.addEyes(head, [new THREE.Vector3(-0.04, 0.025, 0.03), new THREE.Vector3(0.04, 0.025, 0.03)], 0.014, 0x111111, null);
      for (let i = 0; i < 8; i++) { const s = ellipsoid(0.012, 0.006, 0.014, spots, 8); s.position.set((i % 2 ? 1 : -1) * 0.03, 0.11, 0.15 - i * 0.04); R.add(s); }
      const ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.4, 0.2) });
      for (let i = 0; i < 9; i++) { const e = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.03, 5), ember); e.position.set(0, 0.12, 0.17 - i * 0.045); R.add(e); }
      for (const [x, z, p] of [[-0.07, 0.12, 0], [0.07, 0.12, Math.PI], [-0.07, -0.1, Math.PI], [0.07, -0.1, 0]]) {
        const hip = r.addLeg(R, new THREE.Vector3(x, 0.06, z), 0.04, 0.035, 0.016, m, m, p);
        hip.rotation.z = x > 0 ? -0.6 : 0.6;
      }
      r.addTail(R, new THREE.Vector3(0, 0.07, -0.19), 7, 0.35, 0.04, m, new THREE.Vector3(0, -0.05, -1));
      r.height = 0.12;
      r.extra = (t) => { ember.color.setRGB(3 + Math.sin(t * 6), 1.2 + Math.sin(t * 6) * 0.4, 0.2); };
      break;
    }
    case 'golem': {
      const m = stone(0x9a948c);
      const vein = makeCrystalMaterial({ color: '#ffb347', color2: '#fff0c9', glow: 1.4 });
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 0), m); body.scale.set(1.1, 0.9, 1.2); body.position.y = 0.22; body.castShadow = true; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.33, 0.14); R.add(head); r.head = head;
      const hm = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.14), m); hm.castShadow = true; head.add(hm);
      r.addEyes(head, [new THREE.Vector3(-0.04, 0.01, 0.075), new THREE.Vector3(0.04, 0.01, 0.075)], 0.016, 0x000000, 0xffb347);
      for (let i = 0; i < 6; i++) { const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), vein); c.scale.y = 1.8; c.position.set((Math.random() - 0.5) * 0.18, 0.34 + Math.random() * 0.05, (Math.random() - 0.5) * 0.18); c.rotation.set(Math.random(), Math.random(), Math.random()); R.add(c); }
      for (const [x, z, p] of [[-0.1, 0.1, 0], [0.1, 0.1, Math.PI], [-0.1, -0.1, Math.PI], [0.1, -0.1, 0]]) r.addLeg(R, new THREE.Vector3(x, 0.17, z), 0.07, 0.06, 0.04, m, m, p);
      r.height = 0.38;
      break;
    }
    case 'panther': {
      const m = fur(0x0c0a10, 0x7a4cff, 0.5);
      const spot = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.5, 2.6) });
      const body = ellipsoid(0.09, 0.09, 0.24, m); body.position.y = 0.26; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.33, 0.27); R.add(head); r.head = head;
      head.add(ellipsoid(0.075, 0.07, 0.08, m));
      const muzzle = ellipsoid(0.045, 0.035, 0.04, m); muzzle.position.set(0, -0.025, 0.06); head.add(muzzle);
      for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.045, 6), m); ear.position.set(s * 0.045, 0.07, -0.01); head.add(ear); }
      r.addEyes(head, [new THREE.Vector3(-0.032, 0.02, 0.06), new THREE.Vector3(0.032, 0.02, 0.06)], 0.013, 0x000000, 0xc87aff);
      for (let i = 0; i < 12; i++) { const s = ellipsoid(0.012, 0.012, 0.012, spot, 6); const a = Math.random() * Math.PI - Math.PI / 2; s.position.set(Math.sin(a) * 0.088, 0.26 + Math.cos(a) * 0.06, (Math.random() - 0.5) * 0.36); R.add(s); }
      for (const [x, z, p] of [[-0.055, 0.17, 0], [0.055, 0.17, Math.PI], [-0.055, -0.17, Math.PI], [0.055, -0.17, 0]]) r.addLeg(R, new THREE.Vector3(x, 0.22, z), 0.11, 0.1, 0.022, m, m, p);
      r.addTail(R, new THREE.Vector3(0, 0.29, -0.23), 7, 0.42, 0.025, m, new THREE.Vector3(0, 0.1, -1));
      r.height = 0.36;
      r.extra = (t) => { spot.color.setRGB(1.0 + Math.sin(t * 2) * 0.4, 0.4, 2.2 + Math.sin(t * 2) * 0.6); };
      break;
    }
    case 'dragon': {
      const m = scales(0xf2e6c8, 0xffd27a, 0.12);
      const gold = new THREE.MeshStandardMaterial({ color: 0xffcf5a, metalness: 1, roughness: 0.2 });
      const mem = new THREE.MeshPhysicalMaterial({ color: 0xfff0d0, roughness: 0.5, sheen: 1, sheenColor: new THREE.Color(0x9fdcff), side: THREE.DoubleSide, transparent: true, opacity: 0.85, emissive: 0x3a2a10, emissiveIntensity: 0.4 });
      const body = ellipsoid(0.12, 0.12, 0.26, m); body.position.y = 0.3; R.add(body);
      const neck = capsule(0.05, 0.16, m); neck.position.set(0, 0.42, 0.24); neck.rotation.x = 0.7; R.add(neck);
      const head = new THREE.Group(); head.position.set(0, 0.52, 0.33); R.add(head); r.head = head;
      head.add(ellipsoid(0.07, 0.06, 0.1, m));
      const snout = ellipsoid(0.045, 0.035, 0.07, m); snout.position.set(0, -0.015, 0.1); head.add(snout);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.12, 6), gold); horn.position.set(s * 0.04, 0.06, -0.05); horn.rotation.x = -0.8; head.add(horn);
        const wing = new THREE.Group(); wing.position.set(s * 0.08, 0.4, 0.05);
        const shape = new THREE.Shape();
        shape.moveTo(0, 0); shape.lineTo(0.2, 0.12); shape.lineTo(0.45, 0.08); shape.quadraticCurveTo(0.38, -0.02, 0.36, -0.1); shape.quadraticCurveTo(0.28, -0.04, 0.24, -0.14); shape.quadraticCurveTo(0.16, -0.06, 0.08, -0.14); shape.lineTo(0, 0);
        const wm = new THREE.Mesh(new THREE.ShapeGeometry(shape), mem);
        wm.rotation.x = -Math.PI / 2; wm.scale.x = s;
        const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.46, 6), gold);
        bone.rotation.z = Math.PI / 2 - s * 0.18; bone.position.set(s * 0.22, 0.0, -0.05); bone.scale.y = 1;
        wing.add(wm, bone);
        R.add(wing);
        r.wings.push(wing);
      }
      r.addEyes(head, [new THREE.Vector3(-0.04, 0.02, 0.05), new THREE.Vector3(0.04, 0.02, 0.05)], 0.013, 0x000000, 0x7fe0ff);
      for (const [x, z, p] of [[-0.08, 0.17, 0], [0.08, 0.17, Math.PI], [-0.08, -0.15, Math.PI], [0.08, -0.15, 0]]) r.addLeg(R, new THREE.Vector3(x, 0.26, z), 0.1, 0.1, 0.03, m, gold, p);
      const tip = r.addTail(R, new THREE.Vector3(0, 0.3, -0.25), 8, 0.6, 0.06, m, new THREE.Vector3(0, 0.05, -1));
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 3), gold); fin.rotation.x = -Math.PI / 2; fin.position.z = -0.08; tip.add(fin);
      for (let i = 0; i < 7; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.05, 5), gold); sp.position.set(0, 0.42 - i * 0.004, 0.16 - i * 0.07); R.add(sp); }
      r.height = 0.5;
      break;
    }
    case 'phoenix': {
      const m = scales(0xff5a10, 0xff3000, 0.6);
      const gold = new THREE.MeshStandardMaterial({ color: 0xffc040, emissive: 0xff8000, emissiveIntensity: 0.8 });
      const flameMem = new THREE.MeshStandardMaterial({ color: 0xff8020, emissive: 0xff4000, emissiveIntensity: 1.2, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
      const body = ellipsoid(0.07, 0.07, 0.11, m); body.position.y = 0.2; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.29, 0.08); R.add(head); r.head = head;
      head.add(ellipsoid(0.045, 0.045, 0.05, m));
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.05, 6), gold); beak.rotation.x = Math.PI / 2; beak.position.z = 0.06; head.add(beak);
      for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.07, 5), gold); c.position.set(0, 0.05, -0.01 - i * 0.02); c.rotation.x = -0.6 - i * 0.2; head.add(c); }
      r.addEyes(head, [new THREE.Vector3(-0.022, 0.01, 0.035), new THREE.Vector3(0.022, 0.01, 0.035)], 0.009, 0x000000, 0xffe060);
      for (const s of [-1, 1]) {
        const wing = new THREE.Group(); wing.position.set(s * 0.06, 0.23, 0);
        const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(0.12, 0.06); shape.lineTo(0.28, 0.02); shape.lineTo(0.22, -0.04); shape.lineTo(0.16, -0.02); shape.lineTo(0.1, -0.07); shape.lineTo(0, 0);
        const wm = new THREE.Mesh(new THREE.ShapeGeometry(shape), flameMem); wm.rotation.x = -Math.PI / 2; wm.scale.x = s; wing.add(wm); R.add(wing); r.wings.push(wing);
      }
      const tail = new THREE.Group(); tail.position.set(0, 0.2, -0.1); R.add(tail);
      for (let i = 0; i < 5; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.22), flameMem); f.geometry.translate(0, -0.11, 0); f.rotation.set(-1.2, 0, (i - 2) * 0.25); tail.add(f); }
      const glow = new THREE.PointLight(0xff6020, 1.5, 2.5, 2); glow.position.y = 0.22; R.add(glow);
      r.flying = true; r.hover = 0.15; r.height = 0.3;
      r.extra = (t) => { tail.rotation.x = Math.sin(t * 5) * 0.15; glow.intensity = 1.2 + Math.sin(t * 13) * 0.4; };
      break;
    }
    case 'kraken': {
      const m = fur(0x5a2a8a, 0xc080ff, 0.3);
      const body = ellipsoid(0.11, 0.13, 0.11, m); body.position.y = 0.24; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.24, 0.06); R.add(head); r.head = head;
      r.addEyes(head, [new THREE.Vector3(-0.045, 0.02, 0.07), new THREE.Vector3(0.045, 0.02, 0.07)], 0.02, 0x000000, 0x40ffd0);
      const tents = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const tip = r.addTail(R, new THREE.Vector3(Math.cos(a) * 0.07, 0.14, Math.sin(a) * 0.07), 6, 0.22, 0.025, m, new THREE.Vector3(Math.cos(a), -0.6, Math.sin(a)));
        tents.push(tip);
      }
      r.height = 0.3;
      break;
    }
    case 'unicorn': {
      const m = fur(0xfaf6ff, 0xffe0ff, 0.4);
      const horn = new THREE.MeshStandardMaterial({ color: 0xffe080, metalness: 0.8, roughness: 0.2, emissive: 0xffa040, emissiveIntensity: 0.5 });
      const body = ellipsoid(0.1, 0.09, 0.18, m); body.position.y = 0.26; R.add(body);
      const neck = capsule(0.045, 0.12, m); neck.position.set(0, 0.36, 0.15); neck.rotation.x = 0.5; R.add(neck);
      const head = new THREE.Group(); head.position.set(0, 0.44, 0.22); R.add(head); r.head = head;
      head.add(ellipsoid(0.05, 0.05, 0.08, m));
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.12, 8), horn); h.position.set(0, 0.07, 0.02); h.rotation.x = 0.4; head.add(h);
      r.addEyes(head, [new THREE.Vector3(-0.035, 0.015, 0.04), new THREE.Vector3(0.035, 0.015, 0.04)], 0.011, 0x221144);
      const mane = [];
      for (let i = 0; i < 7; i++) { const c = new THREE.Color().setHSL(i / 7, 0.9, 0.6); const s = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.5 })); s.position.set(0, 0.42 - i * 0.025, 0.2 - i * 0.04); R.add(s); mane.push(s); }
      for (const [x, z, p] of [[-0.06, 0.12, 0], [0.06, 0.12, Math.PI], [-0.06, -0.12, Math.PI], [0.06, -0.12, 0]]) r.addLeg(R, new THREE.Vector3(x, 0.2, z), 0.1, 0.1, 0.02, m, plain(0xffe080, 0.3), p);
      r.addTail(R, new THREE.Vector3(0, 0.3, -0.18), 6, 0.2, 0.03, new THREE.MeshStandardMaterial({ color: 0xff80ff, emissive: 0x8040ff, emissiveIntensity: 0.5 }));
      r.height = 0.45;
      r.extra = (t) => { mane.forEach((s, i) => s.material.emissive.setHSL((i / 7 + t * 0.2) % 1, 1, 0.4)); };
      break;
    }
    case 'gemsprite': {
      const gm = new THREE.MeshStandardMaterial({ color: 0x40e0ff, emissive: 0x2080ff, emissiveIntensity: 0.8, roughness: 0.1, metalness: 0.2, flatShading: true });
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), gm); body.scale.y = 1.4; body.position.y = 0.15; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.16, 0.05); R.add(head); r.head = head;
      r.addEyes(head, [new THREE.Vector3(-0.02, 0.01, 0.015), new THREE.Vector3(0.02, 0.01, 0.015)], 0.01);
      const orbs = [0, 1, 2].map((i) => { const o = new THREE.Mesh(new THREE.OctahedronGeometry(0.018, 0), gm); R.add(o); return o; });
      r.flying = true; r.hover = 0.1; r.height = 0.2;
      r.extra = (t) => { body.rotation.y = t * 1.5; orbs.forEach((o, i) => { const a = t * 2 + i * 2.1; o.position.set(Math.cos(a) * 0.13, 0.15 + Math.sin(a * 1.5) * 0.03, Math.sin(a) * 0.13); }); };
      break;
    }
    case 'cosmocat': {
      const m = new THREE.MeshStandardMaterial({ color: 0x1a1040, emissive: 0x4020a0, emissiveIntensity: 0.5, roughness: 0.4 });
      const stars = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 3) });
      const body = ellipsoid(0.07, 0.065, 0.12, m); body.position.y = 0.1; R.add(body);
      const head = new THREE.Group(); head.position.set(0, 0.17, 0.1); R.add(head); r.head = head;
      head.add(ellipsoid(0.055, 0.05, 0.05, m));
      for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.05, 4), m); ear.position.set(s * 0.035, 0.05, 0); head.add(ear); }
      for (let i = 0; i < 14; i++) { const st = new THREE.Mesh(new THREE.SphereGeometry(0.004, 4, 3), stars); const a = Math.random() * 6.28, b = Math.random() * 3.14; st.position.set(Math.cos(a) * Math.sin(b) * 0.071, 0.1 + Math.cos(b) * 0.066, Math.sin(a) * Math.sin(b) * 0.121); R.add(st); }
      r.addEyes(head, [new THREE.Vector3(-0.02, 0.01, 0.04), new THREE.Vector3(0.02, 0.01, 0.04)], 0.012, 0x000000, 0xff60ff);
      for (const [x, z, p] of [[-0.04, 0.06, 0], [0.04, 0.06, Math.PI], [-0.04, -0.06, Math.PI], [0.04, -0.06, 0]]) r.addLeg(R, new THREE.Vector3(x, 0.07, z), 0.04, 0.035, 0.012, m, m, p);
      r.addTail(R, new THREE.Vector3(0, 0.12, -0.11), 7, 0.18, 0.012, m, new THREE.Vector3(0, 0.6, -1));
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.004, 6, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1, 3) })); halo.position.y = 0.26; halo.rotation.x = Math.PI / 2; R.add(halo);
      r.height = 0.18;
      r.extra = (t) => { halo.rotation.z = t; };
      break;
    }
    default: {
      const def = PETS.find((x) => x.id === id);
      if (!def || !def.base) return buildPet('mouse');
      return derivedPet(def);
    }
  }
  r.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  return r;
}

/** A later pet: an older model recoloured in `tint`, a little bigger, with a glowing aura. */
function derivedPet(def) {
  const r = buildPet(def.base);
  const col = new THREE.Color(def.tint);
  r.group.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.color) return;
    o.material = o.material.clone();
    o.material.color.lerp(col, 0.55);
    if (o.material.emissive) { o.material.emissive.lerp(col, 0.5); o.material.emissiveIntensity = Math.max(o.material.emissiveIntensity || 0, 0.25); }
  });
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: col.clone().multiplyScalar(0.45), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  aura.scale.setScalar(r.height * 3.2); aura.position.y = r.height * 0.7; r.root.add(aura);
  const motes = [];
  const mm = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.5) });
  for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), mm); r.root.add(m); motes.push(m); }
  const prev = r.extra;
  r.extra = (t) => { prev?.(t); motes.forEach((m, i) => { const a = t * 2 + i * 1.256; m.position.set(Math.cos(a) * r.height * 1.1, r.height * (0.5 + 0.3 * Math.sin(t * 3 + i)), Math.sin(a) * r.height * 1.1); }); aura.material.opacity = 0.6 + 0.25 * Math.sin(t * 2.5); };
  r.group.scale.multiplyScalar(1.1);
  return r;
}
