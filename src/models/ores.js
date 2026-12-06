// Ore models. Every ore has its own shape and material within its tier's
// style: metals are lumpy nuggets and ingots, gems are cut or clustered
// crystals, and the higher tiers get stranger shapes, glows and orbiters.
import * as THREE from 'three';
import { clusterGeometry, shardGeometry, makeCrystalMaterial } from '../world/crystals.js';
import { rockMaps, metalMaps, softSprite, sparkleSprite, starfieldTexture, codeTexture } from '../gfx/textures.js';
import { makeNoise } from '../gfx/noise.js';
import { seeded } from '../core/rng.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// [shape, colour, secondary colour, material, extra]
const LOOKS = {
  1: ['nugget', '#7d7873', '#9c958e', 'rock'],
  2: ['nugget', '#151517', '#3a3a44', 'coal'],
  3: ['nugget', '#c86a38', '#4fbf8a', 'metal'],
  4: ['nugget', '#b9bdc2', '#8a8f94', 'metal'],
  5: ['nugget', '#6d655f', '#a0522d', 'metal'],
  6: ['nugget', '#5d6470', '#8a93a3', 'metal'],
  7: ['ingot', '#c9ccc4', '#e0e4dc', 'metal'],
  8: ['nugget', '#eef1f6', '#ffffff', 'metal', 'halo'],
  9: ['nugget', '#ffc23a', '#fff0a0', 'metal', 'halo'],
  10: ['cluster', '#2a4dff', '#9cb3ff', 'crystal'],
  11: ['cluster', '#9b4dff', '#e5c9ff', 'crystal'],
  12: ['gem', '#ffae2e', '#fff0c0', 'crystal'],
  13: ['cluster', '#18c060', '#b8ffd6', 'crystal', 'halo'],
  14: ['gem', '#1f4fff', '#bcd0ff', 'crystal', 'halo'],
  15: ['gem', '#ff1f3d', '#ffc0c8', 'crystal', 'halo'],
  16: ['ingot', '#e9ecf2', '#ffffff', 'metal', 'halo'],
  17: ['ingot', '#9aa3b0', '#dfe6f0', 'metal', 'ring'],
  18: ['brilliant', '#e9fbff', '#ffffff', 'diamond', 'halo'],
  19: ['shards', '#0d0b12', '#8a6cd0', 'glass', 'halo'],
  20: ['orb', '#5aff3a', '#d8ffcc', 'glow', 'core'],
  21: ['ingot', '#bfe4ff', '#ffffff', 'metal', 'runes'],
  22: ['nugget', '#ff9a3a', '#ffd9a0', 'metal', 'ring'],
  23: ['spiky', '#7a1a1a', '#ff5a5a', 'metal', 'core'],
  24: ['cluster', '#ff1a2a', '#ffb0a0', 'crystal', 'flame'],
  25: ['orb', '#e8f0ff', '#ffffff', 'crystal', 'ring'],
  26: ['star', '#ffae1a', '#fff2b0', 'glow', 'halo'],
  27: ['brilliant', '#fff6dc', '#ffe08a', 'crystal', 'wings'],
  28: ['cluster', '#ff6a1a', '#ffe060', 'crystal', 'flame'],
  29: ['shards', '#1a0a24', '#b06bff', 'void', 'smoke'],
  30: ['ingot', '#141018', '#7a4cff', 'void', 'ring'],
  31: ['orb', '#d8d0ff', '#ffffff', 'ghost', 'smoke'],
  32: ['cluster', '#2a1a4a', '#9a7aff', 'void', 'orbit'],
  33: ['orb', '#ff3ad8', '#ffffff', 'glow', 'orbit'],
  34: ['orb', '#08080a', '#ff7aff', 'void', 'disk'],
  35: ['hourglass', '#ffd96a', '#ff4ad8', 'crystal', 'ring'],
  36: ['cube', '#ff2bd6', '#3affff', 'glitch', 'orbit'],
  37: ['pyramid', '#d9b44a', '#8fd14f', 'metal', 'eye'],
  38: ['eye', '#ffffff', '#3aff9a', 'eye', 'ring'],
  39: ['tri', '#8fd14f', '#ffe68a', 'crystal', 'orbit'],
  40: ['pyramid', '#fff2a8', '#8fd14f', 'glow', 'eye'],
  41: ['brilliant', '#ffffff', '#4fe3ff', 'prism', 'halo'],
  42: ['comet', '#c9f7ff', '#4fe3ff', 'crystal', 'tail'],
  43: ['cluster', '#4fffc8', '#c56bff', 'aurora', 'halo'],
  44: ['star', '#9fdcff', '#ffffff', 'crystal', 'orbit'],
  45: ['orb', '#4fe3ff', '#ffffff', 'glow', 'jets'],
  46: ['spiky', '#ff7a2a', '#ffffff', 'glow', 'ring'],
  47: ['orb', '#9c8cff', '#ffffff', 'glow', 'jets'],
  48: ['orb', '#3b2bb8', '#ff6ad8', 'galaxy', 'halo'],
  49: ['orb', '#050508', '#ffb84a', 'void', 'disk'],
  50: ['disk', '#3b2bb8', '#ffd0ff', 'galaxy', 'core'],
  51: ['heart', '#ffa23a', '#ffe0a8', 'rockglow', 'core'],
  52: ['ingot', '#c88a4a', '#7fffe0', 'metal', 'runes'],
  53: ['shell', '#3ad0c8', '#e0fff8', 'crystal', 'orbit'],
  54: ['cluster', '#ff7a1a', '#fff0a0', 'crystal', 'flame'],
  55: ['geode', '#ffa23a', '#fff4d0', 'rockglow', 'halo'],
  56: ['shards', '#0a0a10', '#ff2a3a', 'void', 'smoke'],
  57: ['gem', '#0e0a0c', '#ff3a6a', 'glass', 'chains'],
  58: ['spiky', '#2a0a06', '#ff4a10', 'lava', 'flame'],
  59: ['orb', '#1a0404', '#ff1a1a', 'lava', 'spikes'],
  60: ['crescent', '#140608', '#ff2a2a', 'metal', 'smoke'],
  61: ['knot', '#ffffff', '#ff8af0', 'prism', 'ring'],
  62: ['shards', '#ffffff', '#8af0ff', 'prism', 'orbit'],
  63: ['fractal', '#e0f0ff', '#ff8af0', 'mirror', 'orbit'],
  64: ['knot', '#ffffff', '#ffe08a', 'prism', 'core'],
  65: ['brilliant', '#00ff66', '#b8ffd1', 'wire', 'code'],
  66: ['cube', '#00ff66', '#d0ffe0', 'wire', 'code'],
  67: ['crown', '#00ff66', '#ffffff', 'wire', 'code'],
  68: ['brilliant', '#ffffff', '#ffffff', 'shifting', 'halo'],
  69: ['spiky', '#000000', '#ffffff', 'shifting', 'disk'],
  70: ['orb', '#ffffff', '#ffffff', 'shifting', 'genesis'],
  71: ['star', '#ffe680', '#ffffff', 'glow', 'halo'],
  72: ['heart', '#fff2a0', '#ffd060', 'crystal', 'wings'],
  73: ['brilliant', '#fffbe0', '#ffd700', 'prism', 'ring'],
  74: ['crown', '#ffd700', '#fff8d0', 'metal', 'halo'],
  75: ['orb', '#00e5ff', '#ff4df0', 'galaxy', 'orbit'],
  76: ['shards', '#ff4df0', '#00e5ff', 'prism', 'runes'],
  77: ['cube', '#ffffff', '#00e5ff', 'shifting', 'core'],
  78: ['fractal', '#ffffff', '#ff4df0', 'shifting', 'genesis'],
};

const UP = new THREE.Vector3(0, 1, 0);

function lumpy(rnd, r = 0.3, detail = 2, amt = 0.28) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const n = makeNoise(Math.floor(rnd() * 1e6));
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + amt * n.fbm3(v.x * 4, v.y * 4, v.z * 4, 3);
    v.multiplyScalar(k);
    v.y *= 0.82;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function brilliantGeometry(r = 0.28, sides = 8) {
  const pts = [new THREE.Vector2(0, -r * 1.05), new THREE.Vector2(r, 0), new THREE.Vector2(r * 0.62, r * 0.38), new THREE.Vector2(0, r * 0.38)];
  const g = new THREE.LatheGeometry(pts, sides).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

function starGeometry(r = 0.3, points = 5) {
  const s = new THREE.Shape();
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 });
  g.translate(0, 0, -0.05);
  return g;
}

function heartGeometry(r = 0.3) {
  const s = new THREE.Shape();
  s.moveTo(0, -r);
  s.bezierCurveTo(r * 1.3, -r * 0.2, r * 0.9, r * 0.9, 0, r * 0.4);
  s.bezierCurveTo(-r * 0.9, r * 0.9, -r * 1.3, -r * 0.2, 0, -r);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3 });
  g.translate(0, 0, -0.07);
  return g;
}

function shapeGeometry(shape, rnd) {
  switch (shape) {
    case 'nugget': return lumpy(rnd);
    case 'cluster': { const g = clusterGeometry(rnd, 0.6); g.translate(0, -0.3, 0); return g; }
    case 'gem': { const g = new THREE.OctahedronGeometry(0.3, 0); g.scale(0.8, 1.25, 0.8); return g.toNonIndexed(); }
    case 'brilliant': return brilliantGeometry(0.3, 10);
    case 'ingot': { const g = new THREE.CylinderGeometry(0.2, 0.26, 0.16, 4, 1); g.rotateY(Math.PI / 4); g.scale(1.5, 1, 0.8); return g.toNonIndexed(); }
    case 'shards': {
      const parts = [];
      for (let i = 0; i < 6; i++) {
        const s = shardGeometry(0.25 + rnd() * 0.3, 0.05 + rnd() * 0.04, 3 + Math.floor(rnd() * 2), 2);
        s.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rnd() - 0.5) * 2.4, rnd() * 6, (rnd() - 0.5) * 2.4)));
        parts.push(s);
      }
      return mergeGeometries(parts);
    }
    case 'orb': return new THREE.SphereGeometry(0.26, 40, 28);
    case 'spiky': {
      const parts = [new THREE.IcosahedronGeometry(0.2, 1).toNonIndexed()];
      const ico = new THREE.IcosahedronGeometry(1, 0);
      const p = ico.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        const d = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
        const s = shardGeometry(0.22, 0.04, 4, 1.5);
        s.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d));
        s.translate(d.x * 0.15, d.y * 0.15, d.z * 0.15);
        parts.push(s);
      }
      return mergeGeometries(parts);
    }
    case 'star': return starGeometry();
    case 'hourglass': { const g = new THREE.LatheGeometry([new THREE.Vector2(0, -0.32), new THREE.Vector2(0.22, -0.3), new THREE.Vector2(0.04, 0), new THREE.Vector2(0.22, 0.3), new THREE.Vector2(0, 0.32)], 24); return g; }
    case 'cube': {
      const parts = [];
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        if (rnd() < 0.2) continue;
        const b = new THREE.BoxGeometry(0.13, 0.13, 0.13);
        b.translate(x * 0.15, y * 0.15, z * 0.15);
        parts.push(b);
      }
      return mergeGeometries(parts);
    }
    case 'pyramid': { const g = new THREE.ConeGeometry(0.32, 0.46, 4, 1); g.rotateY(Math.PI / 4); return g.toNonIndexed(); }
    case 'eye': return new THREE.SphereGeometry(0.26, 40, 28);
    case 'tri': { const g = new THREE.TorusGeometry(0.22, 0.06, 6, 3); g.rotateZ(Math.PI / 2); return g; }
    case 'comet': { const g = lumpy(rnd, 0.22, 2, 0.2); return g; }
    case 'disk': { const g = new THREE.SphereGeometry(0.3, 40, 16); g.scale(1, 0.25, 1); return g; }
    case 'heart': return heartGeometry();
    case 'shell': { const g = new THREE.SphereGeometry(0.28, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.6); g.scale(1, 0.7, 1); return g; }
    case 'geode': return lumpy(rnd, 0.28, 2, 0.18);
    case 'crescent': { const g = new THREE.TorusGeometry(0.22, 0.07, 12, 32, Math.PI * 1.4); g.rotateZ(Math.PI * 0.3); return g; }
    case 'knot': return new THREE.TorusKnotGeometry(0.18, 0.055, 120, 14, 2, 3);
    case 'fractal': {
      const parts = [];
      const add = (pos, s, depth) => {
        const g = new THREE.OctahedronGeometry(s, 0).toNonIndexed();
        g.translate(pos.x, pos.y, pos.z);
        parts.push(g);
        if (depth <= 0) return;
        for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) add(pos.clone().add(new THREE.Vector3(...d).multiplyScalar(s * 1.2)), s * 0.45, depth - 1);
      };
      add(new THREE.Vector3(), 0.16, 2);
      return mergeGeometries(parts);
    }
    case 'crown': {
      const g = new THREE.CylinderGeometry(0.26, 0.22, 0.22, 10, 1, true);
      const parts = [g];
      for (let i = 0; i < 5; i++) {
        const c = new THREE.ConeGeometry(0.05, 0.16, 4);
        const a = (i / 5) * Math.PI * 2;
        c.translate(Math.cos(a) * 0.24, 0.19, Math.sin(a) * 0.24);
        parts.push(c);
      }
      return mergeGeometries(parts.map((p) => p.toNonIndexed()));
    }
    default: return lumpy(rnd);
  }
}

function materialFor(kind, c1, c2, rnd, { transmission = true } = {}) {
  const col = new THREE.Color(c1), col2 = new THREE.Color(c2);
  switch (kind) {
    case 'rock': { const m = rockMaps(512, 11, 'cave'); return new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, color: col, roughness: 0.9, flatShading: true }); }
    case 'coal': return new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.25, metalness: 0.2, clearcoat: 0.6, flatShading: true });
    case 'metal': { const m = metalMaps(256, 5 + Math.floor(rnd() * 5), 0.05); return new THREE.MeshStandardMaterial({ color: col, map: m.map, normalMap: m.normalMap, metalness: 1, roughness: 0.22 + rnd() * 0.15, emissive: col2, emissiveIntensity: 0.04 }); }
    case 'crystal': return makeCrystalMaterial({ color: c1, color2: c2, glow: 1.1, seed: rnd() * 10 });
    case 'diamond': return transmission
      ? new THREE.MeshPhysicalMaterial({ color: col, roughness: 0, transmission: 1, thickness: 0.4, ior: 2.42, dispersion: 8, flatShading: true, envMapIntensity: 3, iridescence: 0.3 })
      : makeCrystalMaterial({ color: c1, color2: c2, glow: 0.8, ior: 2.4 });
    case 'glass': return new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.02, metalness: 0.1, clearcoat: 1, emissive: col2, emissiveIntensity: 0.15, flatShading: true, envMapIntensity: 2 });
    case 'glow': return new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 2.6, roughness: 0.3 });
    case 'void': return makeCrystalMaterial({ color: c1, color2: c2, glow: 0.6, seed: rnd() * 10 });
    case 'ghost': return new THREE.MeshPhysicalMaterial({ color: col, transparent: true, opacity: 0.55, emissive: col2, emissiveIntensity: 0.9, roughness: 0.1, depthWrite: false });
    case 'eye': return new THREE.MeshStandardMaterial({ map: eyeTexture(c2), roughness: 0.15, emissive: col2, emissiveMap: eyeTexture(c2, true), emissiveIntensity: 1.6 });
    case 'glitch': return makeCrystalMaterial({ color: c1, color2: c2, glow: 1.5, rainbow: 0.5 });
    case 'prism': return makeCrystalMaterial({ color: c1, color2: c2, glow: 1.4, rainbow: 1, ior: 2 });
    case 'aurora': return makeCrystalMaterial({ color: c1, color2: c2, glow: 1.3, rainbow: 0.6 });
    case 'galaxy': return new THREE.MeshBasicMaterial({ map: starfieldTexture(512, 31, true), color: new THREE.Color(1.6, 1.4, 2.2) });
    case 'rockglow': { const m = rockMaps(512, 17, 'obsidian'); return new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, color: 0x6a5040, roughness: 0.7, emissive: col, emissiveIntensity: 0.6 }); }
    case 'lava': return new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, emissive: col2, emissiveIntensity: 2.4, flatShading: true });
    case 'mirror': return new THREE.MeshStandardMaterial({ color: col, metalness: 1, roughness: 0.02, envMapIntensity: 3, flatShading: true });
    case 'wire': return new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 3.2, 1.0), wireframe: true });
    case 'shifting': return makeCrystalMaterial({ color: c1, color2: c2, glow: 2.2, rainbow: 1, ior: 2.2 });
    default: return new THREE.MeshStandardMaterial({ color: col });
  }
}

const eyeCache = {};
function eyeTexture(iris, emissive = false) {
  const key = iris + emissive;
  if (eyeCache[key]) return eyeCache[key];
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = emissive ? '#000' : '#f4f0e8';
  g.fillRect(0, 0, 256, 128);
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 40);
  grd.addColorStop(0, '#000');
  grd.addColorStop(0.3, '#000');
  grd.addColorStop(0.35, iris);
  grd.addColorStop(0.95, emissive ? iris : '#1a3a2a');
  grd.addColorStop(1, emissive ? '#000' : '#f4f0e8');
  g.fillStyle = grd;
  g.beginPath(); g.arc(64, 64, 40, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.offset.x = 0.25;
  eyeCache[key] = t;
  return t;
}

function addExtra(extra, group, c1, c2, rnd, updaters) {
  const col2 = new THREE.Color(c2);
  const add = (o) => { group.add(o); return o; };
  const glowSprite = (color, scale, opacity = 0.6) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.setScalar(scale);
    return s;
  };
  switch (extra) {
    case 'halo': { const h = add(glowSprite(col2.clone().multiplyScalar(1.2), 1.4, 0.45)); updaters.push((t) => { h.material.opacity = 0.35 + 0.15 * Math.sin(t * 2); }); break; }
    case 'ring': case 'disk': {
      const r = add(new THREE.Mesh(new THREE.TorusGeometry(extra === 'disk' ? 0.42 : 0.38, extra === 'disk' ? 0.06 : 0.012, 8, 64), new THREE.MeshBasicMaterial({ color: col2.clone().multiplyScalar(2.2), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })));
      r.scale.set(1, 1, extra === 'disk' ? 0.15 : 1);
      r.rotation.x = Math.PI / 2 - 0.35;
      updaters.push((t) => { r.rotation.z = t * 0.8; });
      break;
    }
    case 'core': { const c = add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), new THREE.MeshBasicMaterial({ color: col2.clone().multiplyScalar(4) }))); updaters.push((t) => c.scale.setScalar(1 + 0.25 * Math.sin(t * 5))); add(glowSprite(col2.clone().multiplyScalar(1.5), 1.2, 0.5)); break; }
    case 'orbit': {
      const os = [0, 1, 2].map((i) => add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: col2.clone().multiplyScalar(3) }))));
      updaters.push((t) => os.forEach((o, i) => { const a = t * (1.4 + i * 0.3) + i * 2.1; o.position.set(Math.cos(a) * 0.42, Math.sin(a * 1.3 + i) * 0.15, Math.sin(a) * 0.42); }));
      break;
    }
    case 'runes': {
      const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.006, 6, 64), new THREE.MeshBasicMaterial({ color: col2.clone().multiplyScalar(3) })));
      ring.rotation.x = Math.PI / 2;
      updaters.push((t) => { ring.rotation.z = -t; ring.position.y = Math.sin(t * 1.5) * 0.05; });
      break;
    }
    case 'eye': {
      const e = add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 16), materialFor('eye', '#ffffff', c2, rnd)));
      e.position.set(0, 0.08, 0.15);
      updaters.push((t) => { e.rotation.y = Math.sin(t * 0.7) * 0.4; });
      break;
    }
    case 'wings': {
      for (const s of [-1, 1]) {
        const w = add(new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.3), new THREE.MeshBasicMaterial({ map: softSprite(64, 0.5), color: new THREE.Color(2, 1.8, 1.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
        w.position.set(s * 0.32, 0.1, -0.05);
        updaters.push((t) => { w.rotation.y = s * (0.4 + Math.sin(t * 3) * 0.3); });
      }
      break;
    }
    case 'tail': {
      const tail = add(new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 16, 1, true), new THREE.MeshBasicMaterial({ color: col2.clone().multiplyScalar(1.5), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
      tail.rotation.z = Math.PI / 2;
      tail.position.x = -0.5;
      break;
    }
    case 'jets': {
      for (const s of [-1, 1]) {
        const j = add(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.8, 12, 1, true), new THREE.MeshBasicMaterial({ color: col2.clone().multiplyScalar(2), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
        j.position.y = s * 0.55;
        j.rotation.z = s > 0 ? Math.PI : 0;
        updaters.push((t) => j.scale.set(1, 0.8 + 0.3 * Math.sin(t * 12 + s), 1));
      }
      break;
    }
    case 'code': {
      const m = new THREE.MeshBasicMaterial({ map: codeTexture(9), transparent: true, color: new THREE.Color(1, 2.5, 1.2), blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const cyl = add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.8, 24, 1, true), m));
      updaters.push((t) => { m.map.offset.y = -t * 0.3; cyl.rotation.y = t * 0.2; });
      break;
    }
    case 'chains': {
      for (let i = 0; i < 8; i++) {
        const link = add(new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), new THREE.MeshStandardMaterial({ color: 0x3a3a40, metalness: 1, roughness: 0.4 })));
        const a = (i / 8) * Math.PI * 2;
        link.position.set(Math.cos(a) * 0.33, 0, Math.sin(a) * 0.33);
        link.rotation.set(i % 2 ? Math.PI / 2 : 0, -a, 0);
      }
      break;
    }
    case 'spikes': case 'flame': case 'smoke': {
      add(glowSprite(col2.clone().multiplyScalar(extra === 'smoke' ? 0.6 : 1.4), 1.5, 0.5));
      break;
    }
    case 'genesis': {
      const rings = [0, 1, 2, 3].map((i) => add(new THREE.Mesh(new THREE.TorusGeometry(0.4 + i * 0.07, 0.008, 6, 80), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(i / 4, 1, 0.6).multiplyScalar(3) }))));
      updaters.push((t) => rings.forEach((r, i) => r.rotation.set(t * (0.5 + i * 0.3), t * (0.7 - i * 0.2), i)));
      add(glowSprite(new THREE.Color(2, 2, 2), 2.2, 0.6));
      break;
    }
    default: break;
  }
}

/**
 * Build the 3D model of an ore. Returns { group, update(t), dispose() }.
 * `variant` is 'normal' | 'shiny' | 'rainbow'.
 */
export function buildOreModel(ore, variant = 'normal', opts = {}) {
  const [shape, c1, c2, matKind, extra] = LOOKS[ore.id] || LOOKS[1];
  const rnd = seeded(ore.id * 977);
  const group = new THREE.Group();
  const geo = shapeGeometry(shape, rnd);
  geo.computeBoundingSphere();
  const mat = materialFor(matKind, c1, c2, rnd, opts);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  const s = 0.32 / (geo.boundingSphere.radius || 0.3);
  mesh.scale.setScalar(s);
  mesh.position.sub(geo.boundingSphere.center.clone().multiplyScalar(s));
  group.add(mesh);
  const updaters = [];
  if (extra) addExtra(extra, group, c1, c2, rnd, updaters);
  if (variant === 'shiny') {
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkleSprite(), color: new THREE.Color(3, 2.6, 1.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.setScalar(0.12);
      group.add(sp);
      const ph = i * 1.7;
      updaters.push((t) => { const a = t * 1.2 + ph; sp.position.set(Math.cos(a) * 0.32, Math.sin(a * 2.3) * 0.25, Math.sin(a) * 0.32); sp.material.opacity = 0.5 + 0.5 * Math.sin(t * 7 + ph); });
    }
    if (mat.emissive) { mat.emissive = new THREE.Color(1, 0.85, 0.4); mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 0, 0.25); }
  }
  if (variant === 'rainbow') {
    if (mat.uniforms && mat.uniforms.uRainbow) mat.uniforms.uRainbow.value = 1;
    else if (mat.color) updaters.push((t) => { mat.color.setHSL((t * 0.25) % 1, 0.8, 0.6); if (mat.emissive) { mat.emissive.setHSL((t * 0.25) % 1, 1, 0.4); mat.emissiveIntensity = Math.max(0.5, mat.emissiveIntensity); } });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.01, 6, 80), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uTime; varying vec2 vUv; void main(){ gl_FragColor = vec4((0.5 + 0.5*cos(6.2831*(vec3(0.0,0.33,0.67) + vUv.x*3.0 + uTime*0.4)))*2.5, 1.0); }',
    }));
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    updaters.push((t) => { ring.material.uniforms.uTime.value = t; ring.rotation.z = t; });
  }
  const spin = matKind === 'shifting' ? 1.2 : 0.6;
  return {
    group, mesh, color: new THREE.Color(c1), color2: new THREE.Color(c2), material: mat,
    update(t) {
      mesh.rotation.y = t * spin;
      for (const u of updaters) u(t);
    },
    dispose() {
      group.traverse((o) => { if (o.isMesh || o.isSprite) { o.geometry?.dispose?.(); if (o.material && o.material !== mat) o.material.dispose?.(); } });
      mat.dispose();
    },
  };
}

export function oreLook(id) { return LOOKS[id]; }
