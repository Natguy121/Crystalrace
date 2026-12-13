// What makes each world its own place. On top of the shared cave style, every
// world has:
//  - its own props scattered through the mine (ruined pillars, giant
//    mushrooms, bones, gears, floating eyes, portal rings, angel statues,
//    toxic barrels, blossom trees...),
//  - a giant centrepiece standing in the Sky Rift (a skull, a pyramid, a
//    castle, a black hole, a giant eye, a sun, a diamond heart...),
//  - a world effect (auroras, lightning storms, rain, ground fog, sunbeams,
//    glitches, pulsing light or rainbow light).
// The mix comes from the world's entry in data/worlds.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { caveField, traceRay, findFloor, GREAT, LAKE, SPIRE, RIFT } from './cave.js';
import { makeSampler } from './themes.js';
import { makeCrystalMaterial } from './crystals.js';
import { softSprite } from '../gfx/textures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const BIG_ROOMS = [V(0, 0, -3), V(GREAT.x, 0, GREAT.z), V(LAKE.x, 0, LAKE.z), V(SPIRE.x, 0, SPIRE.z), V(RIFT.x, 0, RIFT.z)];

// --------------------------------------------------------------- materials
function mats(A, B) {
  const glow = (c, k = 2.5) => new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(k) });
  return {
    stone: new THREE.MeshStandardMaterial({ color: 0x8a8478, roughness: 0.9, flatShading: true }),
    marble: new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.35 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x18161c, roughness: 0.25, metalness: 0.3, flatShading: true }),
    obsidian: new THREE.MeshStandardMaterial({ color: 0x0c0a10, roughness: 0.1, metalness: 0.5, flatShading: true }),
    ice: new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.8, emissive: 0x103050, flatShading: true }),
    bone: new THREE.MeshStandardMaterial({ color: 0xe6dcc8, roughness: 0.7 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5c3d22, roughness: 0.85 }),
    bark: new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95, flatShading: true }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x3f8a32, roughness: 0.8, flatShading: true, emissive: 0x0a2008 }),
    blossom: new THREE.MeshStandardMaterial({ color: 0xffa8d8, roughness: 0.7, flatShading: true, emissive: 0x401028 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x6a6660, roughness: 0.4, metalness: 0.9 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffc848, roughness: 0.25, metalness: 1, emissive: 0x402a00 }),
    white: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }),
    cloud: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0x404048 }),
    toxic: new THREE.MeshStandardMaterial({ color: 0xd8c020, roughness: 0.6, metalness: 0.4 }),
    tint: new THREE.MeshStandardMaterial({ color: A, roughness: 0.4, emissive: A.clone().multiplyScalar(0.35) }),
    glowA: glow(A), glowB: glow(B), glowA1: glow(A, 1.2),
    black: new THREE.MeshBasicMaterial({ color: 0x000000 }),
    crystal: makeCrystalMaterial({ color: '#' + A.getHexString(), color2: '#ffffff', glow: 1.1 }),
    prism: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0.2, iridescence: 1, iridescenceIOR: 1.8, transparent: true, opacity: 0.85, emissive: 0x202030 }),
  };
}

// --------------------------------------------------------------- the kit
// Static pieces are instanced by (geometry, material); moving ones are meshes.
function makeKit(g, solidList) {
  const groups = new Map();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = V();
  return {
    part(geo, mat, pos, scale = 1, rot = [0, 0, 0]) {
      const key = geo.uuid + mat.uuid;
      if (!groups.has(key)) groups.set(key, { geo, mat, list: [] });
      e.set(...rot); q.setFromEuler(e);
      s.set(...(Array.isArray(scale) ? scale : [scale, scale, scale]));
      groups.get(key).list.push(m4.clone().compose(pos, q, s));
    },
    mesh(geo, mat, pos, scale = 1) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      m.scale.setScalar(scale);
      g.add(m);
      return m;
    },
    solid(p, r, h) { solidList.push({ x: p.x, z: p.z, r, y0: p.y - 0.2, y1: p.y + h }); },
    finish() {
      for (const { geo, mat, list } of groups.values()) {
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((mm, i) => im.setMatrixAt(i, mm));
        im.frustumCulled = false;
        im.receiveShadow = true;
        g.add(im);
      }
    },
  };
}

// Shared geometry.
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cone: new THREE.ConeGeometry(0.5, 1, 6),
  cone4: new THREE.ConeGeometry(0.5, 1, 4),
  sphere: new THREE.SphereGeometry(0.5, 16, 12),
  ico: new THREE.IcosahedronGeometry(0.5, 0),
  dome: new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  rib: new THREE.TorusGeometry(1, 0.06, 6, 14, Math.PI),
  torus: new THREE.TorusGeometry(1, 0.07, 8, 40),
  prism: new THREE.CylinderGeometry(0.45, 0.45, 1.6, 3),
  oct: new THREE.OctahedronGeometry(0.5, 0),
  hex: new THREE.CylinderGeometry(0.2, 0.25, 1, 6).translate(0, 0.5, 0),
  disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
};
G.gear = (() => {
  const parts = [new THREE.CylinderGeometry(1, 1, 0.3, 24).rotateX(Math.PI / 2)];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; parts.push(new THREE.BoxGeometry(0.32, 0.4, 0.3).translate(0, 1.12, 0).rotateZ(a)); }
  const hole = new THREE.CylinderGeometry(0.25, 0.25, 0.36, 12).rotateX(Math.PI / 2);
  parts.push(hole);
  return mergeGeometries(parts.map((p) => p.toNonIndexed()));
})();

// --------------------------------------------------------------- props
// Each takes (ctx, p = floor point, s = scale, variant) and adds itself.
const PROPS = {
  obelisk({ K, M }, p, s, v) {
    const mat = v === 'ice' ? M.ice : M.dark;
    K.part(G.cone4, mat, V(p.x, p.y + 2.6 * s, p.z), [1.1 * s, 5.2 * s, 1.1 * s], [0, Math.PI / 4, 0]);
    K.part(G.box, M.glowA, V(p.x, p.y + 2.2 * s, p.z), [0.08 * s, 3.4 * s, 0.82 * s]);
    K.part(G.box, mat, V(p.x, p.y + 0.15 * s, p.z), [1.6 * s, 0.3 * s, 1.6 * s]);
    K.solid(p, 0.75 * s, 5.2 * s);
  },
  pillar({ K, M, rnd }, p, s) {
    const h = (1.4 + rnd() * 2.8) * s;
    if (rnd() < 0.25) { K.part(G.cyl, M.stone, V(p.x, p.y + 0.4 * s, p.z), [0.85 * s, 3 * s, 0.85 * s], [Math.PI / 2, 0, rnd() * 3]); return; }
    K.part(G.box, M.stone, V(p.x, p.y + 0.2 * s, p.z), [1.2 * s, 0.4 * s, 1.2 * s]);
    K.part(G.cyl, M.stone, V(p.x, p.y + 0.4 * s + h / 2, p.z), [0.85 * s, h, 0.85 * s], [0, 0, (rnd() - 0.5) * 0.08]);
    K.solid(p, 0.55 * s, h + 0.4);
  },
  mushroom({ K, M, rnd }, p, s) {
    const h = (1.6 + rnd() * 2.4) * s, r = (1.2 + rnd() * 1.4) * s;
    K.part(G.cyl, M.white, V(p.x, p.y + h / 2, p.z), [0.4 * s, h, 0.4 * s]);
    K.part(G.dome, M.tint, V(p.x, p.y + h - 0.1 * s, p.z), [r * 2, r * 1.1, r * 2]);
    K.part(G.disc, M.glowA1, V(p.x, p.y + h - 0.12 * s, p.z), [r * 0.95, 1, r * 0.95], [Math.PI, 0, 0]);
    K.solid(p, 0.3 * s, h);
  },
  tree({ K, M, rnd }, p, s, v) {
    const h = (3.5 + rnd() * 3) * s;
    K.part(G.cyl6, M.bark, V(p.x, p.y + h / 2, p.z), [0.7 * s, h, 0.7 * s], [(rnd() - 0.5) * 0.1, 0, (rnd() - 0.5) * 0.1]);
    if (v === 'dead') {
      for (let i = 0; i < 4; i++) { const a = rnd() * 6.28; K.part(G.cyl6, M.bark, V(p.x + Math.cos(a) * 0.7 * s, p.y + h * (0.6 + rnd() * 0.3), p.z + Math.sin(a) * 0.7 * s), [0.18 * s, 1.8 * s, 0.18 * s], [Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9]); }
    } else {
      const leaf = v === 'blossom' ? M.blossom : M.leaf;
      for (let i = 0; i < 4; i++) K.part(G.ico, leaf, V(p.x + (rnd() - 0.5) * 2 * s, p.y + h + (rnd() - 0.3) * 1.2 * s, p.z + (rnd() - 0.5) * 2 * s), (1.8 + rnd() * 1.4) * s);
    }
    K.solid(p, 0.4 * s, h);
  },
  bones({ K, M, rnd }, p, s) {
    const a = rnd() * 6.28, dx = Math.cos(a), dz = Math.sin(a);
    for (let i = 0; i < 6; i++) {
      const k = (i - 2.5) * 0.55 * s;
      K.part(G.rib, M.bone, V(p.x + dx * k, p.y + 0.1, p.z + dz * k), (1 - Math.abs(i - 2.5) * 0.1) * 1.3 * s, [0, -a + Math.PI / 2, 0]);
    }
    K.part(G.cyl, M.bone, V(p.x, p.y + 0.15 * s, p.z), [0.16 * s, 3.6 * s, 0.16 * s], [Math.PI / 2, 0, -a + Math.PI / 2]);
    K.part(G.sphere, M.bone, V(p.x + dx * 2.2 * s, p.y + 0.45 * s, p.z + dz * 2.2 * s), [0.9 * s, 0.8 * s, 1.1 * s]);
    K.part(G.sphere, M.glowA, V(p.x + dx * 2.5 * s, p.y + 0.55 * s, p.z + dz * 2.5 * s), 0.2 * s);
  },
  spikes({ K, M, rnd }, p, s, v) {
    const mat = v === 'ice' ? M.ice : v === 'obsidian' ? M.obsidian : M.crystal;
    const n = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const h = (1.2 + rnd() * 3) * s;
      K.part(G.cone, mat, V(p.x + (rnd() - 0.5) * 1.4 * s, p.y + h / 2 - 0.1, p.z + (rnd() - 0.5) * 1.4 * s), [(0.5 + rnd() * 0.5) * s, h, (0.5 + rnd() * 0.5) * s], [(rnd() - 0.5) * 0.5, rnd() * 3, (rnd() - 0.5) * 0.5]);
    }
    K.solid(p, 0.8 * s, 2 * s);
  },
  geode({ K, M, rnd }, p, s) {
    const n = 5 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const h = (0.8 + rnd() * 2.2) * s;
      K.part(G.hex, M.crystal, V(p.x + (rnd() - 0.5) * 0.9 * s, p.y - 0.1, p.z + (rnd() - 0.5) * 0.9 * s), [(1 + rnd()) * s, h, (1 + rnd()) * s], [(rnd() - 0.5) * 1.1, rnd() * 3, (rnd() - 0.5) * 1.1]);
    }
    K.solid(p, 0.7 * s, 1.6 * s);
  },
  statue({ K, M, rnd }, p, s) {
    const a = rnd() * 6.28;
    K.part(G.box, M.marble, V(p.x, p.y + 0.4 * s, p.z), [1.4 * s, 0.8 * s, 1.4 * s], [0, a, 0]);
    K.part(G.cone, M.marble, V(p.x, p.y + 1.9 * s, p.z), [1.1 * s, 2.2 * s, 1.1 * s], [0, a, 0]);
    K.part(G.sphere, M.marble, V(p.x, p.y + 3.25 * s, p.z), 0.55 * s);
    K.part(G.torus, M.gold, V(p.x, p.y + 3.75 * s, p.z), 0.28 * s, [Math.PI / 2, 0, 0]);
    for (const side of [-1, 1]) {
      const wx = Math.cos(a) * side * 0.75 * s, wz = -Math.sin(a) * side * 0.75 * s;
      K.part(G.sphere, M.marble, V(p.x + wx, p.y + 2.6 * s, p.z + wz), [0.25 * s, 2.2 * s, 1.3 * s], [0, a + Math.PI / 2, side * 0.5]);
    }
    K.solid(p, 0.75 * s, 3.8 * s);
  },
  barrel({ K, M, rnd }, p, s) {
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const q = V(p.x + (rnd() - 0.5) * 1.6 * s, p.y, p.z + (rnd() - 0.5) * 1.6 * s);
      const tip = rnd() < 0.3;
      K.part(G.cyl, M.toxic, V(q.x, q.y + (tip ? 0.4 : 0.6) * s, q.z), [0.8 * s, 1.2 * s, 0.8 * s], tip ? [Math.PI / 2, 0, rnd() * 3] : [0, 0, 0]);
      if (!tip) K.part(G.disc, M.glowA, V(q.x, q.y + 1.21 * s, q.z), 0.36 * s);
    }
    K.part(G.disc, M.glowA1, V(p.x, p.y + 0.04, p.z), 1.6 * s);
    K.solid(p, 0.8 * s, 1.2 * s);
  },
  pool({ K, M, rnd }, p, s) { K.part(G.disc, M.glowA1, V(p.x, p.y + 0.04, p.z), (1 + rnd() * 1.6) * s); },
  flower({ K, M, rnd }, p, s) {
    const h = (1.2 + rnd() * 2) * s;
    K.part(G.cyl, M.leaf, V(p.x, p.y + h / 2, p.z), [0.12 * s, h, 0.12 * s]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      K.part(G.sphere, M.tint, V(p.x + Math.cos(a) * 0.45 * s, p.y + h, p.z + Math.sin(a) * 0.45 * s), [0.75 * s, 0.14 * s, 0.4 * s], [0, -a, 0.3]);
    }
    K.part(G.sphere, M.glowB, V(p.x, p.y + h + 0.05, p.z), 0.32 * s);
  },
  support({ K, M }, p, s, v, S) {
    const q = S.wallBase(3) || p;
    const a = Math.atan2(q.x - p.x, q.z - p.z);
    const ox = Math.cos(a) * 1.1 * s, oz = -Math.sin(a) * 1.1 * s;
    for (const k of [-1, 1]) K.part(G.box, M.wood, V(q.x + ox * k, q.y + 1.4 * s, q.z + oz * k), [0.25 * s, 2.8 * s, 0.25 * s]);
    K.part(G.box, M.wood, V(q.x, q.y + 2.85 * s, q.z), [2.6 * s, 0.25 * s, 0.25 * s], [0, a + Math.PI / 2, 0]);
  },
  // Moving props --------------------------------------------------------
  ring({ K, M, anim, rnd }, p, s, v) {
    const m = K.mesh(G.torus, v === 'gold' ? M.gold : M.glowA, V(p.x, p.y + 2.6 * s, p.z), 1.4 * s);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 32), new THREE.MeshBasicMaterial({ color: M.glowA.color.clone().multiplyScalar(0.25), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.add(disc);
    const ph = rnd() * 6;
    anim.push((t) => { m.rotation.y = t * 0.4 + ph; m.position.y = p.y + 2.6 * s + Math.sin(t + ph) * 0.2 * s; });
  },
  eye({ M, anim, rnd, player, add }, p, s) {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(G.sphere, M.white); ball.scale.setScalar(1.2);
    const iris = new THREE.Mesh(G.sphere, M.glowA); iris.scale.set(0.55, 0.55, 0.2); iris.position.z = 0.52;
    const pupil = new THREE.Mesh(G.sphere, M.black); pupil.scale.set(0.24, 0.24, 0.1); pupil.position.z = 0.6;
    g.add(ball, iris, pupil);
    const y = p.y + 2.5 * s + rnd() * 2;
    g.position.set(p.x, y, p.z);
    add(g);
    const ph = rnd() * 6, look = V();
    anim.push((t) => {
      g.position.y = y + Math.sin(t * 0.8 + ph) * 0.3 * s;
      g.lookAt(look.set(player.pos.x, player.pos.y + 1.6, player.pos.z));
      const blink = (t + ph) % 6 < 0.12 ? 0.1 : 1;
      g.scale.set(s, s * blink, s);
    });
  },
  gear({ K, M, anim, S }, p, s) {
    const q = S.wallBase(2.5) || p;
    const m = K.mesh(G.gear, M.metal, V(q.x, q.y + 1.5 * s, q.z), 1.3 * s);
    m.lookAt(p.x, q.y + 1.5 * s, p.z);
    const dir = Math.random() < 0.5 ? 1 : -1;
    anim.push((t) => { m.rotation.z = t * 0.5 * dir; });
  },
  cube({ K, M, anim, rnd }, p, s, v) {
    for (let i = 0; i < 3; i++) {
      const m = K.mesh(G.box, v === 'ice' ? M.ice : M.dark, V(p.x + (rnd() - 0.5) * 2 * s, p.y + (0.8 + rnd() * 2.5) * s, p.z + (rnd() - 0.5) * 2 * s), (0.6 + rnd() * 0.8) * s);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(G.box), new THREE.LineBasicMaterial({ color: M.glowA.color }));
      m.add(edges);
      const ph = rnd() * 6, y = m.position.y, glitchy = v !== 'ice';
      anim.push((t) => {
        m.rotation.set(t * 0.3 + ph, t * 0.5 + ph, 0);
        m.position.y = y + Math.sin(t * 0.7 + ph) * 0.2;
        if (glitchy) m.visible = Math.sin(t * 13 + ph * 7) > -0.97;
      });
    }
  },
  orb({ K, M, anim, rnd }, p, s) {
    const m = K.mesh(G.sphere, rnd() < 0.5 ? M.glowA : M.glowB, V(p.x, p.y + 1.5, p.z), (0.3 + rnd() * 0.3) * s);
    const y = p.y + (1.2 + rnd() * 2.5) * s, ph = rnd() * 6;
    anim.push((t) => { m.position.y = y + Math.sin(t * 0.9 + ph) * 0.5; });
  },
  prism({ K, M, anim, rnd }, p, s) {
    const m = K.mesh(G.prism, M.prism, V(p.x, p.y + 1.8 * s, p.z), s);
    const y = p.y + (1.6 + rnd()) * s, ph = rnd() * 6;
    anim.push((t) => { m.rotation.set(Math.sin(t * 0.4 + ph) * 0.4, t * 0.6 + ph, 0); m.position.y = y + Math.sin(t * 0.8 + ph) * 0.25 * s; });
  },
  cloud({ K, M, rnd }, p, s) {
    const y = p.y + (3 + rnd() * 3) * s;
    if (caveField(p.x, y, p.z) < 1.5 * s) return;
    for (let k = 0; k < 5; k++) K.part(G.sphere, M.cloud, V(p.x + (rnd() - 0.5) * 2.2 * s, y + (rnd() - 0.5) * 0.4 * s, p.z + (rnd() - 0.5) * 1.2 * s), [(1 + rnd()) * s, (0.6 + rnd() * 0.4) * s, (0.9 + rnd() * 0.6) * s]);
  },
  lanternF({ K, M, anim, rnd }, p, s) {
    const lantern = new THREE.MeshBasicMaterial({ color: M.glowA.color.clone().lerp(new THREE.Color(3, 1.6, 0.6), 0.5) });
    const m = K.mesh(G.cyl, lantern, V(p.x, p.y + 3, p.z), 1);
    m.scale.set(0.45 * s, 0.6 * s, 0.45 * s);
    const y = p.y + (2.5 + rnd() * 3) * s, ph = rnd() * 6;
    anim.push((t) => { m.position.y = y + Math.sin(t * 0.6 + ph) * 0.4; m.rotation.y = t * 0.2 + ph; });
  },
  brazier({ K, M, anim, rnd, lights }, p, s) {
    for (const a of [0, 2.1, 4.2]) K.part(G.cyl, M.metal, V(p.x + Math.cos(a) * 0.35 * s, p.y + 0.5 * s, p.z + Math.sin(a) * 0.35 * s), [0.08 * s, 1 * s, 0.08 * s]);
    K.part(G.cyl, M.metal, V(p.x, p.y + 1.05 * s, p.z), [1.1 * s, 0.3 * s, 1.1 * s]);
    const fire = K.mesh(G.cone, M.glowA, V(p.x, p.y + 1.6 * s, p.z), 1);
    fire.scale.set(0.7 * s, 1.1 * s, 0.7 * s);
    let light = null;
    if (lights.n-- > 0) { light = new THREE.PointLight(M.glowA.color.clone().multiplyScalar(0.4), 6, 10, 1.6); light.position.set(p.x, p.y + 2 * s, p.z); fire.parent.add(light); }
    const ph = rnd() * 6;
    anim.push((t) => { fire.scale.y = (1 + Math.sin(t * 9 + ph) * 0.15 + Math.sin(t * 23 + ph) * 0.08) * 1.1 * s; if (light) light.intensity = 5 + Math.sin(t * 11 + ph) * 1.5; });
    K.solid(p, 0.55 * s, 1.3 * s);
  },
  sun({ K, M, anim, rnd }, p, s) {
    const m = K.mesh(G.sphere, M.glowA, V(p.x, p.y + 3 * s, p.z), 0.8 * s);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: M.glowA.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    halo.scale.setScalar(4);
    m.add(halo);
    const y = p.y + (2.5 + rnd() * 2) * s, ph = rnd() * 6;
    anim.push((t) => { m.position.y = y + Math.sin(t * 0.5 + ph) * 0.3; halo.material.rotation = t * 0.2; m.scale.setScalar(0.8 * s * (1 + Math.sin(t * 2 + ph) * 0.05)); });
  },
};

// --------------------------------------------------------------- centrepieces
// Giant pieces for the Sky Rift. Most reuse a prop at a much bigger scale.
const CENTRES = {
  skull({ K, M, anim, add }, p) {
    const head = K.mesh(G.sphere, M.bone, V(p.x, p.y + 5.5, p.z), 1); head.scale.set(9, 8, 9.5);
    const jaw = K.mesh(G.box, M.bone, V(p.x, p.y + 1.6, p.z + 1.2), 1); jaw.scale.set(5.5, 2.4, 5);
    const eyes = [];
    for (const k of [-1, 1]) {
      K.mesh(G.sphere, M.black, V(p.x + k * 2, p.y + 6, p.z + 3.9), 2.4);
      eyes.push(K.mesh(G.sphere, M.glowA, V(p.x + k * 2, p.y + 6, p.z + 4.6), 0.7));
    }
    K.mesh(G.cone, M.black, V(p.x, p.y + 4.2, p.z + 4.5), 1).scale.set(1.2, 1.6, 0.8);
    K.solid(p, 4.4, 9);
    add(new THREE.PointLight(M.glowA.color, 20, 26, 1.4), V(p.x, p.y + 6, p.z + 7));
    anim.push((t) => { const k = 0.6 + 0.4 * Math.sin(t * 2); for (const e of eyes) e.scale.setScalar(0.7 * k + 0.3); });
  },
  pyramid({ K, M, add }, p) {
    for (let i = 0; i < 5; i++) { const w = 10 - i * 2; K.part(G.box, M.stone, V(p.x, p.y + 0.8 + i * 1.6, p.z), [w, 1.6, w]); }
    K.part(G.cone4, M.gold, V(p.x, p.y + 9.2, p.z), [1.6, 1.6, 1.6], [0, Math.PI / 4, 0]);
    K.part(G.sphere, M.glowA, V(p.x, p.y + 10.3, p.z), 0.6);
    K.solid(p, 5, 9);
    add(new THREE.PointLight(M.glowA.color, 18, 24, 1.4), V(p.x, p.y + 11, p.z));
  },
  castle({ K, M, add }, p) {
    for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
      K.part(G.cyl, M.marble, V(p.x + dx, p.y + 4, p.z + dz), [2.4, 8, 2.4]);
      K.part(G.cone, M.tint, V(p.x + dx, p.y + 9.4, p.z + dz), [3, 2.8, 3]);
    }
    for (const [dx, dz, rx] of [[0, -4, 0], [0, 4, 0], [-4, 0, 1], [4, 0, 1]]) K.part(G.box, M.marble, V(p.x + dx, p.y + 2.5, p.z + dz), rx ? [0.8, 5, 8] : [8, 5, 0.8]);
    K.part(G.cyl, M.marble, V(p.x, p.y + 6, p.z), [3.6, 12, 3.6]);
    K.part(G.cone, M.tint, V(p.x, p.y + 13.6, p.z), [4.4, 3.4, 4.4]);
    K.solid(p, 5.5, 12);
    add(new THREE.PointLight(M.glowA.color, 16, 26, 1.4), V(p.x, p.y + 8, p.z + 7));
  },
  eclipse({ K, M, anim, add }, p) {
    const c = V(p.x, p.y + 11, p.z);
    K.mesh(G.sphere, M.black, c, 7);
    const corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: M.glowA.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    corona.scale.setScalar(16); corona.position.copy(c);
    add(corona);
    const ring = K.mesh(G.torus, M.glowA, c, 3.7);
    anim.push((t) => { corona.material.rotation = t * 0.05; ring.lookAt(c.x, c.y, c.z + 10); corona.scale.setScalar(16 + Math.sin(t) * 0.8); });
    add(new THREE.PointLight(M.glowA.color, 25, 30, 1.3), c.clone().setY(c.y - 4));
  },
  blackhole({ K, M, anim, add }, p) {
    const c = V(p.x, p.y + 10, p.z);
    K.mesh(G.sphere, M.black, c, 4.5);
    const disc = new THREE.Mesh(new THREE.RingGeometry(2.6, 8, 64, 1), new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uC: { value: M.glowA.color.clone() } },
      vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform float uT; uniform vec3 uC; varying vec2 vU; void main(){ float r = length(vU); float a = atan(vU.y, vU.x); float s = 0.5 + 0.5*sin(a*6.0 - uT*2.0 + r*1.5); float k = smoothstep(8.0, 3.0, r) * smoothstep(2.4, 3.2, r); gl_FragColor = vec4(mix(uC * 0.25, vec3(0.6,0.5,0.4), smoothstep(5.0, 2.6, r)) * k * (0.3 + s * 0.5), 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    disc.position.copy(c); disc.rotation.x = -Math.PI / 2 + 0.35;
    add(disc);
    anim.push((t) => { disc.material.uniforms.uT.value = t; disc.rotation.z = t * 0.1; });
  },
  heart({ K, M, anim, add }, p) {
    const m = K.mesh(G.oct, M.crystal, V(p.x, p.y + 9, p.z), 1); m.scale.set(7, 11, 7);
    anim.push((t) => { m.rotation.y = t * 0.25; const b = 1 + Math.max(0, Math.sin(t * 2.4)) ** 8 * 0.06; m.scale.set(7 * b, 11 * b, 7 * b); });
    add(new THREE.PointLight(M.glowA.color, 25, 30, 1.3), V(p.x, p.y + 4, p.z + 6));
  },
  gear({ K, M, anim }, p) {
    const a = K.mesh(G.gear, M.metal, V(p.x - 3, p.y + 7, p.z), 5.5);
    const b = K.mesh(G.gear, M.gold, V(p.x + 6.2, p.y + 4.2, p.z + 0.4), 3.2);
    anim.push((t) => { a.rotation.z = t * 0.2; b.rotation.z = -t * 0.2 * 5.5 / 3.2 + 0.13; });
    K.solid(V(p.x - 3, p.y, p.z), 1.2, 12);
  },
};
for (const k of ['obelisk', 'mushroom', 'tree', 'statue', 'geode', 'barrel', 'ring', 'eye', 'prism', 'sun', 'cube']) {
  if (CENTRES[k]) continue;
  CENTRES[k] = (ctx, p, v) => PROPS[k](ctx, p, k === 'eye' || k === 'sun' ? 4 : k === 'prism' || k === 'cube' ? 3.5 : 3, v);
}

// --------------------------------------------------------------- effects
function aurora(g, anim, A, B) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: A.clone() }, uB: { value: B.clone() } },
    vertexShader: 'uniform float uT; varying vec2 vU; void main(){ vU = uv; vec3 p = position; p.z += sin(p.x*0.18 + uT*0.4)*3.0 + sin(p.x*0.07 - uT*0.25)*4.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0); }',
    fragmentShader: 'uniform float uT; uniform vec3 uA, uB; varying vec2 vU; void main(){ float band = sin(vU.x*40.0 + uT*0.8)*0.5+0.5; float k = smoothstep(0.0, 0.3, vU.y) * (1.0 - vU.y) * (0.4 + 0.6*band); vec3 c = mix(uA, uB, vU.y); gl_FragColor = vec4(c * k * 0.55, 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(46, 7, 80, 1);
  for (const c of BIG_ROOMS) {
    const gy = findFloor(c.x, c.z); if (!Number.isFinite(gy)) continue;
    const up = traceRay(V(c.x, gy + 2, c.z), UP, 40);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(c.x, gy + 2 + Math.max(4, (up > 0 ? up : 12) - 4.5), c.z);
    m.rotation.y = c.x * 0.1;
    g.add(m);
  }
  anim.push((t) => { mat.uniforms.uT.value = t; });
}
function sunbeams(g, anim, A) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: A.clone().lerp(new THREE.Color(1, 1, 1), 0.5) } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 w = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-w.xyz); gl_Position = projectionMatrix*w; }',
    fragmentShader: 'uniform float uT; uniform vec3 uC; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 2.0); float a = smoothstep(0.0, 0.5, vY) * f * 0.09 * (0.8 + 0.2*sin(uT*0.7 + vY*5.0)); gl_FragColor = vec4(uC * a, 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  for (const c of BIG_ROOMS) {
    for (let i = 0; i < 3; i++) {
      const x = c.x + (Math.random() - 0.5) * 18, z = c.z + (Math.random() - 0.5) * 14;
      const gy = findFloor(x, z); if (!Number.isFinite(gy)) continue;
      const up = traceRay(V(x, gy + 1, z), UP, 40); if (up < 4) continue;
      const h = up + 1;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 3, h, 20, 1, true), mat);
      m.position.set(x + 1.5, gy + h / 2, z);
      m.rotation.z = 0.12;
      g.add(m);
    }
  }
  anim.push((t) => { mat.uniforms.uT.value = t; });
}
function groundfog(g, anim, A, fogCol) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: fogCol.clone().lerp(A, 0.35).multiplyScalar(2.2).addScalar(0.08) } },
    vertexShader: 'varying vec2 vP; void main(){ vP = (modelMatrix*vec4(position,1.0)).xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform float uT; uniform vec3 uC; varying vec2 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec2 p = vP*0.12; float k = n(p + uT*0.05) * 0.6 + n(p*2.3 - uT*0.08) * 0.4; gl_FragColor = vec4(uC, smoothstep(0.35, 0.85, k) * 0.38); }`,
    transparent: true, depthWrite: false,
  });
  for (const c of BIG_ROOMS) {
    const gy = findFloor(c.x, c.z); if (!Number.isFinite(gy)) continue;
    for (const dy of [0.35, 0.9]) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(24, 32).rotateX(-Math.PI / 2), mat);
      m.position.set(c.x, gy + dy, c.z);
      g.add(m);
    }
  }
  anim.push((t) => { mat.uniforms.uT.value = t; });
}
function rain(g, anim, A, camera) {
  const N = 500, pos = new Float32Array(N * 6), seeds = [];
  for (let i = 0; i < N; i++) seeds.push([Math.random() * 30 - 15, Math.random() * 14, Math.random() * 30 - 15, 9 + Math.random() * 4]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: A.clone().lerp(new THREE.Color(0.7, 0.8, 1), 0.6), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  lines.frustumCulled = false;
  g.add(lines);
  anim.push((t, dt) => {
    const c = camera.position;
    for (let i = 0; i < N; i++) {
      const s = seeds[i];
      const y = c.y + 8 - ((t * s[3] + s[1] * 3) % 14);
      const x = c.x + s[0], z = c.z + s[2];
      const ok = caveField(x, y, z) > 0.2;
      pos.set(ok ? [x, y, z, x, y - 0.45, z] : [0, -999, 0, 0, -999, 0], i * 6);
    }
    geo.attributes.position.needsUpdate = true;
  });
}

// --------------------------------------------------------------- build
export function buildSignature(scene, world, { avoid = [], density = 1, player, camera, seed = 0 } = {}) {
  const g = new THREE.Group();
  g.name = 'signature';
  const anim = [];
  const colliders = [];
  const A = new THREE.Color(world.lantern), B = new THREE.Color(world.hemi), fogCol = new THREE.Color(world.fog);
  const M = mats(A, B);
  const S = makeSampler(9000 + seed * 53, avoid);
  const K = makeKit(g, colliders);
  const lights = { n: 6 };
  const ctx = { K, M, S, rnd: S.rnd, anim, player, lights, add: (o, p) => { if (p) o.position.copy(p); g.add(o); } };

  // Scattered props.
  const kinds = world.props || [];
  const per = Math.round((kinds.length ? 34 / kinds.length : 0) * density);
  for (const spec of kinds) {
    const [kind, variant] = spec.split(':');
    const fn = PROPS[kind]; if (!fn) continue;
    for (let i = 0; i < per; i++) {
      const p = S.floorSpot(); if (!p) continue;
      if (caveField(p.x, p.y + 2.5, p.z) < 1.4) continue; // keep big props out of tight tunnels
      fn(ctx, p, 0.8 + S.rnd() * 0.5, variant, S);
    }
  }
  // The centrepiece stands in the Sky Rift.
  if (world.centre) {
    const [kind, variant] = world.centre.split(':');
    const cx = RIFT.x + 7, cz = RIFT.z - 6, gy = findFloor(cx, cz);
    if (Number.isFinite(gy) && CENTRES[kind]) {
      CENTRES[kind](ctx, V(cx, gy, cz), variant);
      const spot = new THREE.PointLight(A, 14, 30, 1.3);
      spot.position.set(cx, gy + 4, cz + 8);
      g.add(spot);
    }
  }
  K.finish();

  // The world effect.
  const fx = { kind: world.effect, flash: 0, next: 6, glitch: 0 };
  const pulseLights = [];
  if (fx.kind === 'aurora') aurora(g, anim, A, B);
  else if (fx.kind === 'sunbeams') sunbeams(g, anim, A);
  else if (fx.kind === 'groundfog') groundfog(g, anim, A, fogCol);
  else if (fx.kind === 'rain') rain(g, anim, A, camera);
  if (fx.kind === 'pulse' || fx.kind === 'rainbow' || fx.kind === 'lightning') {
    for (const c of BIG_ROOMS) {
      const gy = findFloor(c.x, c.z); if (!Number.isFinite(gy)) continue;
      const l = new THREE.PointLight(A, 0, 34, 1.2);
      l.position.set(c.x, gy + 7, c.z);
      g.add(l);
      pulseLights.push(l);
    }
  }
  const hsl = { h: 0, s: 1, l: 0.55 };
  scene.add(g);
  return {
    group: g,
    colliders,
    effect: fx.kind,
    /** ctx: { dt, t, active, post, audio, hemi } */
    update(t, dt, o = {}) {
      for (const a of anim) a(t, dt);
      if (fx.kind === 'pulse') for (const [i, l] of pulseLights.entries()) l.intensity = 6 * Math.max(0, Math.sin(t * 1.6 + i)) ** 4;
      if (fx.kind === 'rainbow') for (const [i, l] of pulseLights.entries()) { l.color.setHSL((t * 0.08 + i * 0.2) % 1, 1, 0.55); l.intensity = 9; }
      if (fx.kind === 'lightning') {
        fx.next -= dt;
        if (fx.next <= 0) { fx.next = 5 + Math.random() * 12; fx.flash = 1; fx.strikes = Math.random() < 0.5 ? 2 : 1; setTimeout(() => o.audio?.boom(0.5, 38), 400 + Math.random() * 900); }
        const f = fx.flash > 0 ? (fx.flash > 0.6 || (fx.strikes > 1 && fx.flash > 0.3 && fx.flash < 0.45) ? 1 : 0.15) : 0;
        fx.flash = Math.max(0, fx.flash - dt * 2.5);
        for (const l of pulseLights) { l.color.setRGB(0.8, 0.85, 1); l.intensity = 90 * f; }
      }
      if (fx.kind === 'glitch' && o.post && o.active) {
        fx.next -= dt;
        if (fx.next <= 0) { fx.next = 4 + Math.random() * 8; fx.glitch = 0.35; }
        fx.glitch = Math.max(0, fx.glitch - dt);
        o.post.u.uWarp.value = fx.glitch > 0 ? 0.25 * Math.sin(t * 60) : 0;
      }
      void hsl;
    },
    dispose() {
      scene.remove(g);
      g.traverse((o) => { if (o.geometry && !Object.values(G).includes(o.geometry)) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); if (o.isLight) o.dispose?.(); });
    },
  };
}
