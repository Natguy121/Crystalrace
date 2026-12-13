// World scenery. Each world dresses the cave with its own structures:
// Ember Depths gets glowing magma rocks, Frost Hollow turns into an iceberg
// (icicles, ice spikes, ice blocks, snow drifts), Verdant Grotto grows vines,
// giant glowing mushrooms and grass, and Void Rift has floating rocks,
// obsidian spikes and rune rings. Built when you enter a world, freed when you leave.
import * as THREE from 'three';
import { caveField, traceRay, groundBelow, findFloor, BOUNDS, SPAWN } from './cave.js';
import { seeded } from '../core/rng.js';

/** Rock-surface settings per world (see the theme uniforms in makeRockMaterial). */
export const SURFACES = [
  { ice: 0, iceCol: [1, 1, 1], cover: 0, coverCol: [1, 1, 1], vein: 0.35, veinCol: [3.0, 0.9, 0.15] },
  { ice: 0.85, iceCol: [0.55, 0.78, 1.0], cover: 1, coverCol: [0.93, 0.97, 1.0], vein: 0, veinCol: [0.4, 0.9, 1.6] },
  { ice: 0, iceCol: [1, 1, 1], cover: 1, coverCol: [0.22, 0.5, 0.14], vein: 0.2, veinCol: [0.3, 1.6, 0.6] },
  { ice: 0.6, iceCol: [0.13, 0.07, 0.2], cover: 0, coverCol: [1, 1, 1], vein: 0.7, veinCol: [1.6, 0.4, 2.6] },
  { ice: 0.7, iceCol: [0.2, 0.32, 0.4], cover: 0.6, coverCol: [0.75, 0.95, 1.0], vein: 0.6, veinCol: [0.3, 2.0, 2.2] },
  { ice: 0.8, iceCol: [0.95, 0.92, 0.84], cover: 0.5, coverCol: [1.0, 0.98, 0.92], vein: 0.5, veinCol: [2.6, 1.9, 0.5] },
];

export function applySurface(rockMat, i, override = null) {
  const s = override || SURFACES[i] || SURFACES[0];
  const u = rockMat.userData.uniforms;
  u.uIce.value = s.ice; u.uIceCol.value.setRGB(...s.iceCol);
  u.uCover.value = s.cover; u.uCoverCol.value.setRGB(...s.coverCol);
  u.uVein.value = s.vein; u.uVeinCol.value.setRGB(...s.veinCol);
}

// ------------------------------------------------------------ sampling
export function makeSampler(seed, avoid) {
  const rnd = seeded(seed);
  const [x0, , z0] = BOUNDS.min, [x1, , z1] = BOUNDS.max;
  const tmpDir = new THREE.Vector3();
  const ok = (x, z) => Math.hypot(x - SPAWN.x, z - SPAWN.z) > 4 && !avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r);
  const floorSpot = () => {
    for (let t = 0; t < 40; t++) {
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
      const gy = findFloor(x, z);
      if (!Number.isFinite(gy) || caveField(x, gy + 1.2, z) < 0.6 || !ok(x, z)) continue;
      return new THREE.Vector3(x, gy, z);
    }
    return null;
  };
  return {
    rnd,
    floorSpot,
    /** A floor point close to a wall (so paths stay clear). */
    wallBase(maxDist = 3.5) {
      for (let t = 0; t < 30; t++) {
        const p = floorSpot();
        if (!p) continue;
        const a = rnd() * Math.PI * 2;
        tmpDir.set(Math.cos(a), 0, Math.sin(a));
        const o = new THREE.Vector3(p.x, p.y + 0.6, p.z);
        const d = traceRay(o, tmpDir, maxDist);
        if (d < 0.5) continue;
        const q = o.addScaledVector(tmpDir, Math.max(0.2, d - 0.35));
        const gy = groundBelow(q.x, q.y + 0.5, q.z, 4);
        if (!Number.isFinite(gy)) continue;
        q.y = gy;
        return q;
      }
      return null;
    },
    /** A point on the ceiling with the clear drop below it. */
    ceiling(minDrop = 3) {
      for (let t = 0; t < 30; t++) {
        const p = floorSpot();
        if (!p) continue;
        const o = new THREE.Vector3(p.x, p.y + 1.2, p.z);
        const d = traceRay(o, tmpDir.set(0, 1, 0), 16);
        if (d < 0 || d + 1.2 < minDrop) continue;
        return { top: new THREE.Vector3(p.x, p.y + 1.2 + d + 0.15, p.z), drop: d + 1.2 };
      }
      return null;
    },
  };
}

// Instanced helper: collect matrices, then make one InstancedMesh.
// Solid scenery the player bumps into (filled while a world is built).
let COLLIDE = null;
function batch(geo, mat) {
  const list = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3();
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const box = new THREE.Box3();
  return {
    add(pos, scale, rx = 0, ry = 0, rz = 0) {
      e.set(rx, ry, rz); q.setFromEuler(e);
      s.set(...(Array.isArray(scale) ? scale : [scale, scale, scale]));
      const mm = m.clone().compose(pos, q, s);
      list.push(mm);
      if (COLLIDE && !(mat.transparent && mat.opacity <= 0.5) && mat.blending !== THREE.AdditiveBlending) {
        box.copy(bb).applyMatrix4(mm);
        const r = Math.min(box.max.x - box.min.x, box.max.z - box.min.z) * 0.42;
        // Only things big enough to walk into and that reach down to the floor.
        if (r > 0.22 && box.max.y - box.min.y > 0.5) COLLIDE.push({ x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2, r: Math.min(r, 3), y0: box.min.y, y1: box.max.y });
      }
    },
    mesh() {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.count = list.length;
      im.castShadow = false; im.receiveShadow = true;
      im.frustumCulled = false;
      return im;
    },
  };
}

// --------------------------------------------------------------- worlds
function ember(g, S, n) {
  const magma = new THREE.MeshStandardMaterial({ color: 0x2a1a14, roughness: 0.8, emissive: 0xff4a10, emissiveIntensity: 1.3, emissiveMap: crackTex() });
  const rocks = batch(new THREE.DodecahedronGeometry(0.5, 0), magma);
  for (let i = 0; i < 90 * n; i++) { const p = S.wallBase(); if (p) rocks.add(p, 0.5 + S.rnd() * 1.2, S.rnd() * 3, S.rnd() * 3, 0); }
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x3a2418, roughness: 0.9, emissive: 0xff5a10, emissiveIntensity: 0.9, emissiveMap: crackTex() });
  const spikes = batch(new THREE.ConeGeometry(0.5, 2, 6), pillarMat);
  for (let i = 0; i < 60 * n; i++) { const p = S.wallBase(); if (p) { const h = 1 + S.rnd() * 2.5; spikes.add(p.clone().setY(p.y + h * 0.5 - 0.1), [0.6 + S.rnd() * 0.5, h * 0.5, 0.6 + S.rnd() * 0.5], (S.rnd() - 0.5) * 0.3, 0, (S.rnd() - 0.5) * 0.3); } }
  g.add(rocks.mesh(), spikes.mesh());
}

function frost(g, S, n) {
  const ice = new THREE.MeshStandardMaterial({ color: 0x9fd4ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.82, emissive: 0x2a6aa0, emissiveIntensity: 0.55 });
  const deepIce = new THREE.MeshStandardMaterial({ color: 0x6fb0ff, roughness: 0.05, metalness: 0.15, transparent: true, opacity: 0.88, emissive: 0x1a4c90, emissiveIntensity: 0.6, flatShading: true });
  const snow = new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.95 });
  // Icicles hanging from the ceiling.
  const icicles = batch(new THREE.ConeGeometry(0.16, 1, 6), ice);
  for (let i = 0; i < 320 * n; i++) {
    const c = S.ceiling(3.2); if (!c) continue;
    const len = Math.min(c.drop - 2.4, 0.6 + S.rnd() * 2.6);
    if (len < 0.4) continue;
    icicles.add(c.top.clone().setY(c.top.y - len * 0.5), [0.6 + S.rnd(), len, 0.6 + S.rnd()], Math.PI, S.rnd() * 3, 0);
  }
  // Big ice spikes growing out of the floor by the walls.
  const spikes = batch(new THREE.ConeGeometry(0.5, 1, 5), deepIce);
  for (let i = 0; i < 140 * n; i++) {
    const p = S.wallBase(); if (!p) continue;
    const k = 1 + Math.floor(S.rnd() * 3);
    for (let j = 0; j < k; j++) {
      const h = 1.2 + S.rnd() * 3.6;
      const tilt = (S.rnd() - 0.5) * 0.7;
      spikes.add(new THREE.Vector3(p.x + (S.rnd() - 0.5) * 1.2, p.y + h * 0.45, p.z + (S.rnd() - 0.5) * 1.2), [0.5 + S.rnd() * 0.7, h, 0.5 + S.rnd() * 0.7], tilt, S.rnd() * 3, -tilt);
    }
  }
  // Chunky ice blocks.
  const blocks = batch(new THREE.IcosahedronGeometry(0.8, 0), deepIce);
  for (let i = 0; i < 70 * n; i++) { const p = S.wallBase(); if (p) { const s = 0.6 + S.rnd() * 1.4; blocks.add(p.clone().setY(p.y + s * 0.3), [s, s * (0.7 + S.rnd() * 0.6), s], S.rnd() * 3, S.rnd() * 3, S.rnd() * 3); } }
  // Snow drifts.
  const drifts = batch(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), snow);
  for (let i = 0; i < 110 * n; i++) { const p = S.wallBase(4.5); if (p) { const s = 0.8 + S.rnd() * 1.8; drifts.add(p.clone().setY(p.y - 0.05), [s, 0.25 + S.rnd() * 0.35, s * (0.7 + S.rnd() * 0.6)], 0, S.rnd() * 3, 0); } }
  g.add(icicles.mesh(), spikes.mesh(), blocks.mesh(), drifts.mesh());
}

function verdant(g, S, n, animated) {
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x2f6a20, roughness: 0.8 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x4caa30, roughness: 0.7, side: THREE.DoubleSide });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3e8c28, roughness: 0.9 });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.8 });
  // Hanging vines with leaves.
  const vines = batch(new THREE.CylinderGeometry(0.035, 0.02, 1, 5), vineMat);
  const leaves = batch(new THREE.PlaneGeometry(0.28, 0.16), leafMat);
  for (let i = 0; i < 260 * n; i++) {
    const c = S.ceiling(3); if (!c) continue;
    const len = Math.min(c.drop - 2.2, 1 + S.rnd() * 4);
    if (len < 0.5) continue;
    const sway = (S.rnd() - 0.5) * 0.15;
    vines.add(c.top.clone().setY(c.top.y - len * 0.5), [1, len, 1], sway, 0, sway);
    for (let k = 0; k < len * 2.5; k++) leaves.add(new THREE.Vector3(c.top.x + (S.rnd() - 0.5) * 0.15, c.top.y - S.rnd() * len, c.top.z + (S.rnd() - 0.5) * 0.15), 0.8 + S.rnd() * 0.6, S.rnd() * 3, S.rnd() * 3, S.rnd() * 3);
  }
  // Grass tufts.
  const grass = batch(new THREE.ConeGeometry(0.05, 0.5, 3), grassMat);
  for (let i = 0; i < 260 * n; i++) {
    const p = S.wallBase(5); if (!p) continue;
    for (let k = 0; k < 7; k++) grass.add(new THREE.Vector3(p.x + (S.rnd() - 0.5) * 0.6, p.y + 0.2, p.z + (S.rnd() - 0.5) * 0.6), [1, 0.6 + S.rnd() * 0.9, 1], (S.rnd() - 0.5) * 0.6, 0, (S.rnd() - 0.5) * 0.6);
  }
  // Giant glowing mushrooms.
  const capColors = [0x40e0ff, 0xff5ad0, 0x9cff40, 0xffb030];
  const stems = batch(new THREE.CylinderGeometry(0.12, 0.2, 1, 8), stemMat);
  const caps = capColors.map((c) => batch(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9, roughness: 0.5 })));
  const spots = [];
  for (let i = 0; i < 70 * n; i++) {
    const p = S.wallBase(); if (!p) continue;
    const h = 0.6 + S.rnd() * 2.6, r = 0.4 + h * 0.35 + S.rnd() * 0.3;
    stems.add(p.clone().setY(p.y + h * 0.5), [1 + h * 0.3, h, 1 + h * 0.3]);
    caps[i % caps.length].add(p.clone().setY(p.y + h - 0.05), [r, r * 0.55, r]);
    if (spots.length < 6 && h > 2) spots.push({ p: p.clone().setY(p.y + h + 0.3), c: capColors[i % capColors.length] });
  }
  for (const s of spots) { const l = new THREE.PointLight(s.c, 6, 9, 2); l.position.copy(s.p); g.add(l); }
  g.add(vines.mesh(), leaves.mesh(), grass.mesh(), stems.mesh(), ...caps.map((c) => c.mesh()));
  void animated;
}

function voidRift(g, S, n, animated) {
  const obsidian = new THREE.MeshStandardMaterial({ color: 0x150a20, roughness: 0.12, metalness: 0.4, flatShading: true });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x2a0a40, emissive: 0xb050ff, emissiveIntensity: 1.6, roughness: 0.3 });
  const runeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 0.7, 3.0), transparent: true, opacity: 0.85 });
  // Obsidian spikes.
  const spikes = batch(new THREE.ConeGeometry(0.4, 1, 4), obsidian);
  for (let i = 0; i < 150 * n; i++) {
    const p = S.wallBase(); if (!p) continue;
    const h = 1 + S.rnd() * 4;
    const tilt = (S.rnd() - 0.5) * 0.8;
    spikes.add(p.clone().setY(p.y + h * 0.45), [0.6 + S.rnd() * 0.8, h, 0.6 + S.rnd() * 0.8], tilt, S.rnd() * 3, -tilt * 0.5);
  }
  // Glowing void crystals.
  const crystals = batch(new THREE.OctahedronGeometry(0.4, 0), glowMat);
  for (let i = 0; i < 70 * n; i++) { const p = S.wallBase(); if (p) crystals.add(p.clone().setY(p.y + 0.4), [0.5 + S.rnd() * 0.6, 1 + S.rnd() * 2, 0.5 + S.rnd() * 0.6], (S.rnd() - 0.5) * 0.4, S.rnd() * 3, 0); }
  g.add(spikes.mesh(), crystals.mesh());
  // Floating rock islands and rune rings, gently bobbing.
  const floaters = [];
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 45 * n; i++) {
    const p = S.floorSpot(); if (!p) continue;
    const y = p.y + 3.2 + S.rnd() * 4;
    if (caveField(p.x, y, p.z) < 1.4) continue;
    const s = 0.3 + S.rnd() * 0.9;
    const m = new THREE.Mesh(rockGeo, obsidian);
    m.scale.set(s, s * 0.7, s);
    m.position.set(p.x, y, p.z);
    m.rotation.set(S.rnd() * 3, S.rnd() * 3, 0);
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.25 * s + 0.1, 0), glowMat);
    cap.position.y = 0.8;
    m.add(cap);
    g.add(m);
    floaters.push({ m, y, ph: S.rnd() * 6, sp: 0.3 + S.rnd() * 0.5 });
  }
  const ringGeo = new THREE.TorusGeometry(0.9, 0.04, 6, 40);
  for (let i = 0; i < 16 * n; i++) {
    const p = S.floorSpot(); if (!p) continue;
    const y = p.y + 2.6 + S.rnd() * 2;
    if (caveField(p.x, y, p.z) < 1.2) continue;
    const r = new THREE.Mesh(ringGeo, runeMat);
    r.position.set(p.x, y, p.z);
    r.rotation.x = Math.PI / 2;
    g.add(r);
    floaters.push({ m: r, y, ph: S.rnd() * 6, sp: 0.6, spin: true });
  }
  animated.push((t) => {
    for (const f of floaters) {
      f.m.position.y = f.y + Math.sin(t * f.sp + f.ph) * 0.35;
      if (f.spin) f.m.rotation.z = t * 0.6 + f.ph; else f.m.rotation.y = t * 0.15 * f.sp + f.ph;
    }
  });
}

// Crystal Abyss: giant glowing crystal spires and clusters everywhere.
function crystalAbyss(g, S, n, animated) {
  const cols = [0x40f0ff, 0x60a0ff, 0xa080ff, 0x60ffc0];
  const mats = cols.map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.7, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.85, flatShading: true }));
  const geo = new THREE.CylinderGeometry(0, 0.5, 1, 6);
  const spires = mats.map((m) => batch(geo, m));
  for (let i = 0; i < 160 * n; i++) {
    const p = S.wallBase(); if (!p) continue;
    const k = 2 + Math.floor(S.rnd() * 4);
    const b = spires[i % spires.length];
    for (let j = 0; j < k; j++) {
      const h = j === 0 ? 2.5 + S.rnd() * 4 : 0.8 + S.rnd() * 2;
      const tilt = j === 0 ? (S.rnd() - 0.5) * 0.3 : (S.rnd() - 0.5) * 1.2;
      b.add(new THREE.Vector3(p.x + (S.rnd() - 0.5) * 1.0, p.y + h * 0.4, p.z + (S.rnd() - 0.5) * 1.0), [0.4 + h * 0.15, h, 0.4 + h * 0.15], tilt, S.rnd() * 3, -tilt);
    }
  }
  const hang = batch(geo, mats[1]);
  for (let i = 0; i < 160 * n; i++) {
    const c = S.ceiling(3.2); if (!c) continue;
    const len = Math.min(c.drop - 2.4, 0.6 + S.rnd() * 2.2); if (len < 0.4) continue;
    hang.add(c.top.clone().setY(c.top.y - len * 0.45), [0.5, len, 0.5], Math.PI, S.rnd() * 3, 0);
  }
  g.add(...spires.map((b) => b.mesh()), hang.mesh());
  const lights = [];
  for (let i = 0; i < 5; i++) { const p = S.wallBase(); if (!p) continue; const l = new THREE.PointLight(cols[i % 4], 6, 10, 2); l.position.set(p.x, p.y + 2, p.z); g.add(l); lights.push(l); }
  animated.push((t) => { mats.forEach((m, i) => { m.emissiveIntensity = 0.55 + 0.3 * Math.sin(t * 1.2 + i * 1.6); }); });
}

// Sky Sanctum: white marble with gold veins, golden pillars, drifting clouds and sun rays.
function skySanctum(g, S, n, animated) {
  const marble = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.3, metalness: 0.05 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffcf5a, metalness: 1, roughness: 0.25, emissive: 0x402800, emissiveIntensity: 0.4 });
  const cloud = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xfff4e0, emissiveIntensity: 0.25, transparent: true, opacity: 0.9 });
  const cols = batch(new THREE.CylinderGeometry(0.35, 0.4, 1, 12), marble);
  const caps = batch(new THREE.BoxGeometry(1, 0.2, 1), gold);
  for (let i = 0; i < 70 * n; i++) {
    const p = S.wallBase(); if (!p) continue;
    const c = S.ceiling(3);
    const h = Math.min(c && Math.hypot(c.top.x - p.x, c.top.z - p.z) < 1 ? c.drop : 3 + S.rnd() * 3, 7);
    const broken = S.rnd() < 0.4 ? 0.3 + S.rnd() * 0.4 : 1;
    const hh = h * broken;
    cols.add(p.clone().setY(p.y + hh / 2), [1, hh, 1]);
    caps.add(p.clone().setY(p.y + 0.1), [1, 1, 1]);
    if (broken === 1) caps.add(p.clone().setY(p.y + hh - 0.1), [1, 1, 1]);
  }
  const rubble = batch(new THREE.BoxGeometry(0.5, 0.35, 0.5), marble);
  for (let i = 0; i < 80 * n; i++) { const p = S.wallBase(); if (p) rubble.add(p.clone().setY(p.y + 0.12), 0.5 + S.rnd(), S.rnd() * 0.4, S.rnd() * 3, S.rnd() * 0.4); }
  const rays = batch(new THREE.CylinderGeometry(0.4, 1.4, 1, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.0, 0.6), transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  for (let i = 0; i < 30 * n; i++) { const c = S.ceiling(4); if (c) rays.add(c.top.clone().setY(c.top.y - c.drop / 2), [1, c.drop, 1], (S.rnd() - 0.5) * 0.2, 0, (S.rnd() - 0.5) * 0.2); }
  g.add(cols.mesh(), caps.mesh(), rubble.mesh(), rays.mesh());
  const clouds = [];
  const puff = new THREE.SphereGeometry(1, 12, 8);
  for (let i = 0; i < 30 * n; i++) {
    const p = S.floorSpot(); if (!p) continue;
    const y = p.y + 3 + S.rnd() * 3;
    if (caveField(p.x, y, p.z) < 1.5) continue;
    const c = new THREE.Group();
    for (let k = 0; k < 5; k++) { const m = new THREE.Mesh(puff, cloud); m.position.set((S.rnd() - 0.5) * 1.6, (S.rnd() - 0.5) * 0.3, (S.rnd() - 0.5) * 0.8); m.scale.set(0.5 + S.rnd() * 0.5, 0.3 + S.rnd() * 0.2, 0.4 + S.rnd() * 0.4); c.add(m); }
    c.position.set(p.x, y, p.z);
    g.add(c);
    clouds.push({ c, x: p.x, ph: S.rnd() * 6 });
  }
  animated.push((t) => { for (const k of clouds) k.c.position.x = k.x + Math.sin(t * 0.15 + k.ph) * 1.2; });
}

const BUILDERS = [ember, frost, verdant, voidRift, crystalAbyss, skySanctum];

/** Build the scenery for world `i`. Returns { group, update(t), dispose() }. */
export function buildWorldDecor(scene, i, { avoid = [], density = 1, seed = i } = {}) {
  const g = new THREE.Group();
  g.name = `world-decor-${i}`;
  const animated = [];
  const S = makeSampler(1000 + seed * 77, avoid);
  const colliders = [];
  COLLIDE = colliders;
  (BUILDERS[i] || BUILDERS[0])(g, S, density * 1.8, animated); // the cave doubled in size
  COLLIDE = null;
  scene.add(g);
  return {
    group: g,
    colliders,
    update(t) { for (const a of animated) a(t); },
    dispose() {
      scene.remove(g);
      g.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
        if (o.isLight) o.dispose?.();
      });
    },
  };
}

let crack = null;
function crackTex() {
  if (crack) return crack;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = '#fff'; x.lineWidth = 3;
  const r = seeded(5);
  for (let i = 0; i < 14; i++) {
    x.beginPath();
    let px = r() * 128, py = r() * 128;
    x.moveTo(px, py);
    for (let k = 0; k < 5; k++) { px += (r() - 0.5) * 50; py += (r() - 0.5) * 50; x.lineTo(px, py); }
    x.stroke();
  }
  crack = new THREE.CanvasTexture(c);
  crack.colorSpace = THREE.SRGBColorSpace;
  return crack;
}
