// Landmarks and things to find in the bigger cave:
// - Crystal Lake: a glowing pool with floating lily crystals.
// - The Great Cavern: giant glowing crystal spires and shafts of light.
// - Spire Hall: one enormous crystal column with motes spiralling around it.
// - Treasure chests (E to open, refill after a while) and hidden relics
//   (walk into them; each one adds +10% luck for good).
import * as THREE from 'three';
import { caveField, groundBelow, findFloor, traceRay, LAKE, GREAT, SPIRE } from './cave.js';
import { softSprite } from '../gfx/textures.js';
import { seeded } from '../core/rng.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

export const CHEST_REFILL_MS = 15 * 60 * 1000;
export const RELIC_COUNT = 12;

/** Ground height near (x, z), searching from a little above. */
function ground(x, z) {
  const g = findFloor(x, z);
  return Number.isFinite(g) ? g : 0;
}
/** A walkable floor spot near (x, z), or null. */
function spotNear(x, z, rnd, spread = 4) {
  for (let i = 0; i < 30; i++) {
    const px = x + (rnd() - 0.5) * spread * 2, pz = z + (rnd() - 0.5) * spread * 2;
    const gy = findFloor(px, pz);
    if (!Number.isFinite(gy)) continue;
    if (caveField(px, gy + 1.2, pz) < 0.8) continue;
    return V(px, gy, pz);
  }
  return null;
}

function glowMat(color, k = 2.4, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
}
function crystalMat(color) {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.88 });
}
function spireGeo(h, r) {
  const g = new THREE.CylinderGeometry(0, r, h, 6, 1);
  g.translate(0, h / 2, 0);
  return g;
}

export function buildLandmarks(scene, { quality = 1 } = {}) {
  const root = new THREE.Group();
  root.name = 'landmarks';
  scene.add(root);
  const animated = [];
  const colliders = [];
  const solid = (x, y, z, r, h) => colliders.push({ x, z, r, y0: y - 0.2, y1: y + h });
  const rnd = seeded(9001);

  // ------------------------------------------------------------ Crystal Lake
  let lakeWater = null;
  {
    const water = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r, 64), new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uAlpha: { value: 0.82 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float uT, uAlpha; varying vec2 vP;
        void main(){
          float r = length(vP);
          float w = sin(vP.x*1.3 + uT*0.9 + sin(vP.y*1.1 - uT*0.7)*1.5) * sin(vP.y*1.5 - uT*0.8);
          float c = smoothstep(0.55, 1.0, w) * 0.9 + smoothstep(0.92, 1.0, sin(r*2.2 - uT*1.6)) * 0.25;
          vec3 deep = vec3(0.02, 0.12, 0.2), glow = vec3(0.2, 0.9, 1.1);
          vec3 col = mix(deep, glow, 0.25 + c * 0.6) * (0.75 + 0.25 * (1.0 - r / ${LAKE.r.toFixed(1)}));
          float edge = smoothstep(${LAKE.r.toFixed(1)}, ${(LAKE.r - 1.5).toFixed(1)}, r);
          gl_FragColor = vec4(col, uAlpha * edge);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    water.rotation.x = -Math.PI / 2;
    water.scale.y = 1 / 1.15;
    water.position.set(LAKE.x, LAKE.y, LAKE.z);
    root.add(water);
    lakeWater = water;
    animated.push((t) => { water.material.uniforms.uT.value = t; });
    const lakeLight = new THREE.PointLight(0x40e0ff, 14, 30, 1.4);
    lakeLight.position.set(LAKE.x, LAKE.y + 2, LAKE.z);
    root.add(lakeLight);
    // Floating lily crystals that bob on the water.
    const lilies = [];
    const cols = [0x60f0ff, 0x80a0ff, 0xc080ff, 0x60ffc0];
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2, r = 2 + rnd() * (LAKE.r - 4);
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.35 + rnd() * 0.3), crystalMat(cols[i % cols.length]));
      m.position.set(LAKE.x + Math.cos(a) * r, LAKE.y + 0.25, LAKE.z + Math.sin(a) * r / 1.15);
      root.add(m);
      lilies.push({ m, ph: rnd() * 6 });
    }
    animated.push((t) => { for (const l of lilies) { l.m.position.y = LAKE.y + 0.25 + Math.sin(t * 1.2 + l.ph) * 0.08; l.m.rotation.y = t * 0.4 + l.ph; } });
    // Crystal clusters round the shore.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.3, r = LAKE.r + 1.5 + rnd() * 3;
      const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r / 1.15;
      const gy = ground(x, z);
      const h = 1.2 + rnd() * 2.4;
      const s = new THREE.Mesh(spireGeo(h, 0.25 + rnd() * 0.25), crystalMat(cols[i % cols.length]));
      s.position.set(x, gy - 0.1, z);
      s.rotation.set((rnd() - 0.5) * 0.5, rnd() * 3, (rnd() - 0.5) * 0.5);
      root.add(s);
      solid(x, gy, z, 0.35, h);
    }
  }

  // ----------------------------------------------------------- Great Cavern
  {
    const cols = [0xff5ad8, 0x5ad8ff, 0xffd25a, 0x8a5aff, 0x5aff9c, 0xff7a4a];
    const spires = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3, r = 11 + rnd() * 6;
      const x = GREAT.x + Math.cos(a) * r * 1.3, z = GREAT.z + Math.sin(a) * r;
      const gy = ground(x, z);
      const top = traceRay(V(x, gy + 1, z), UP, 30);
      const h = Math.max(4, Math.min(top > 0 ? top - 0.5 : 12, 9 + rnd() * 6));
      const g = new THREE.Group();
      g.position.set(x, gy - 0.2, z);
      const main = new THREE.Mesh(spireGeo(h, 0.9 + rnd() * 0.5), crystalMat(cols[i % cols.length]));
      g.add(main);
      for (let k = 0; k < 4; k++) {
        const sh = new THREE.Mesh(spireGeo(h * (0.3 + rnd() * 0.3), 0.35 + rnd() * 0.25), crystalMat(cols[i % cols.length]));
        const ka = rnd() * 6.28;
        sh.position.set(Math.cos(ka) * 0.9, 0, Math.sin(ka) * 0.9);
        sh.rotation.set(Math.cos(ka) * 0.4, 0, -Math.sin(ka) * 0.4);
        g.add(sh);
      }
      const l = new THREE.PointLight(cols[i % cols.length], 9, 18, 1.6);
      l.position.y = h * 0.4;
      g.add(l);
      root.add(g);
      solid(x, gy, z, 1.3, h);
      spires.push({ main, l, ph: rnd() * 6, base: 0.9 });
    }
    animated.push((t) => { for (const s of spires) { const k = 0.75 + 0.25 * Math.sin(t * 0.8 + s.ph); s.main.material.emissiveIntensity = s.base * k; s.l.intensity = 9 * k; } });
    // Shafts of light from cracks in the ceiling.
    const shaftMat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform float uT; varying vec2 vU; void main(){ float a = smoothstep(0.0,0.6,vU.y) * smoothstep(1.0,0.75,vU.y); float s = 0.75 + 0.25*sin(uT*0.6 + vU.x*12.0); gl_FragColor = vec4(vec3(1.0,0.92,0.7)*0.045*a*s, 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    for (let i = 0; i < 5; i++) {
      const x = GREAT.x + (rnd() - 0.5) * 34, z = GREAT.z + (rnd() - 0.5) * 24;
      const gy = ground(x, z);
      const top = traceRay(V(x, gy + 1, z), UP, 30);
      if (top < 4) continue;
      const h = top + 1;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5 + rnd() * 0.5, 1.4 + rnd(), h, 24, 1, true), shaftMat);
      m.position.set(x, gy + h / 2, z);
      root.add(m);
    }
    animated.push((t) => { shaftMat.uniforms.uT.value = t; });
  }

  // ------------------------------------------------------------- Spire Hall
  {
    const gy = ground(SPIRE.x, SPIRE.z);
    const top = traceRay(V(SPIRE.x, gy + 1, SPIRE.z), UP, 40);
    const h = top > 0 ? top + 1 : 26;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.8, h, 6, 1), crystalMat(0x7fe0ff));
    col.position.set(SPIRE.x, gy + h / 2 - 0.3, SPIRE.z);
    root.add(col);
    solid(SPIRE.x, gy, SPIRE.z, 1.9, h);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, h, 12, 1, true), glowMat(0xbff4ff, 2.2, 0.6));
    core.position.copy(col.position);
    root.add(core);
    const light = new THREE.PointLight(0x7fe0ff, 20, 40, 1.3);
    light.position.set(SPIRE.x, gy + 4, SPIRE.z);
    root.add(light);
    const n = Math.round(60 * quality);
    const motes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 4), glowMat(0xd8f8ff, 2.5), n);
    root.add(motes);
    const m4 = new THREE.Matrix4();
    const seeds = Array.from({ length: n }, () => [rnd(), rnd(), rnd()]);
    animated.push((t) => {
      for (let i = 0; i < n; i++) {
        const [a, b, c] = seeds[i];
        const y = ((b + t * (0.03 + c * 0.04)) % 1) * h;
        const ang = a * 6.28 + t * (0.4 + c * 0.6) + y * 0.15;
        const r = 2.2 + c * 3;
        m4.makeTranslation(SPIRE.x + Math.cos(ang) * r, gy + y, SPIRE.z + Math.sin(ang) * r);
        motes.setMatrixAt(i, m4);
      }
      motes.instanceMatrix.needsUpdate = true;
      light.intensity = 18 + Math.sin(t * 1.3) * 4;
    });
    // A ring of smaller crystals round its base.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, r = 4 + rnd() * 2;
      const x = SPIRE.x + Math.cos(a) * r, z = SPIRE.z + Math.sin(a) * r;
      const s = new THREE.Mesh(spireGeo(1.5 + rnd() * 2.5, 0.3 + rnd() * 0.2), crystalMat(0x7fe0ff));
      s.position.set(x, ground(x, z) - 0.1, z);
      s.rotation.set((rnd() - 0.5) * 0.5, 0, (rnd() - 0.5) * 0.5);
      root.add(s);
      solid(x, s.position.y, z, 0.4, 3);
    }
  }

  // ---------------------------------------------------------- Treasure chests
  const chestSpots = [
    [GREAT.x - 18, GREAT.z + 6], [GREAT.x + 20, GREAT.z - 4], [GREAT.x + 4, GREAT.z + 16],
    [LAKE.x + 6, LAKE.z + 15], [LAKE.x - 14, LAKE.z - 10],
    [SPIRE.x - 6, SPIRE.z + 6], [SPIRE.x + 7, SPIRE.z - 5],
    [-49, 32], [74, -20], [-4, -76], [-2, 47], [-54, -9],
  ];
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a4020, roughness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc040, metalness: 1, roughness: 0.3, emissive: 0x402800 });
  const chests = [];
  const crnd = seeded(77);
  chestSpots.forEach(([x, z], i) => {
    const p = spotNear(x, z, crnd, 3);
    if (!p) return;
    const g = new THREE.Group();
    g.position.copy(p);
    g.rotation.y = crnd() * Math.PI * 2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.6), wood); base.position.y = 0.25; g.add(base);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.08, 0.64), gold); band.position.y = 0.42; g.add(band);
    const lidPivot = new THREE.Group(); lidPivot.position.set(0, 0.5, -0.3); g.add(lidPivot);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12, 1, false, 0, Math.PI), wood);
    lid.rotation.z = Math.PI / 2; lid.position.z = 0.3; lidPivot.add(lid);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.05), gold); lock.position.set(0, 0.42, 0.32); g.add(lock);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(1.2, 0.85, 0.3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(1.6); glow.position.y = 0.6; g.add(glow);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    root.add(g);
    chests.push({ i, g, lidPivot, glow, pos: p, open: 0, target: 0 });
    solid(p.x, p.y, p.z, 0.5, 1);
  });

  // ------------------------------------------------------------------ Relics
  const relicSpots = [
    [GREAT.x, GREAT.z + 18], [GREAT.x - 26, GREAT.z - 2], [GREAT.x + 26, GREAT.z + 8],
    [LAKE.x - 16, LAKE.z + 4], [LAKE.x + 2, LAKE.z - 14],
    [SPIRE.x, SPIRE.z - 9], [SPIRE.x - 9, SPIRE.z - 4],
    [-41, 42], [30, 34], [57, -4], [-9, -40], [2, 33],
  ].slice(0, RELIC_COUNT);
  const relics = [];
  const rrnd = seeded(31337);
  const relicGeo = new THREE.TetrahedronGeometry(0.28);
  relicSpots.forEach(([x, z], i) => {
    const p = spotNear(x, z, rrnd, 3);
    if (!p) return;
    const c = new THREE.Color().setHSL(i / RELIC_COUNT, 0.9, 0.6);
    const g = new THREE.Group();
    g.position.copy(p).add(V(0, 1.1, 0));
    const m = new THREE.Mesh(relicGeo, new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2.4) }));
    g.add(m);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.02, 6, 32), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2), transparent: true, opacity: 0.7 }));
    g.add(ring);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: c.clone().multiplyScalar(0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(1.8); g.add(halo);
    root.add(g);
    relics.push({ i, g, m, ring, pos: g.position.clone(), color: c, taken: false });
  });

  return {
    root, chests, relics, colliders, lakeWater,
    /** Show what the player has already got. */
    sync(state) {
      const now = Date.now();
      for (const c of chests) { const t = state.chests?.[c.i] || 0; c.target = now - t < CHEST_REFILL_MS ? 1 : 0; }
      for (const r of relics) { r.taken = !!state.relics?.[r.i]; r.g.visible = !r.taken; }
    },
    nearChest(pos) {
      let best = null, bd = 2.2;
      for (const c of chests) { if (c.target) continue; const d = Math.hypot(pos.x - c.pos.x, pos.z - c.pos.z); if (d < bd && Math.abs(pos.y - c.pos.y) < 3) { bd = d; best = c; } }
      return best;
    },
    /** Relics within reach of the player (to collect). */
    touchedRelic(pos) {
      for (const r of relics) if (!r.taken && r.pos.distanceTo(pos) < 1.6) return r;
      return null;
    },
    update(t, dt) {
      for (const a of animated) a(t);
      for (const c of chests) {
        c.open += (c.target - c.open) * Math.min(1, dt * 4);
        c.lidPivot.rotation.x = -c.open * 1.9;
        c.glow.material.opacity = 1 - c.open * 0.85;
        c.glow.scale.setScalar(1.5 + Math.sin(t * 2.5 + c.i) * 0.15);
      }
      for (const r of relics) {
        if (r.taken) continue;
        r.g.position.y = r.pos.y + Math.sin(t * 1.6 + r.i) * 0.12;
        r.m.rotation.set(t * 1.3, t * 1.7, 0);
        r.ring.rotation.set(Math.PI / 2 + Math.sin(t + r.i) * 0.4, t * 0.8, 0);
      }
    },
  };
}
