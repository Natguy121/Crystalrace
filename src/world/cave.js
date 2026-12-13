// The mine. The cave is one signed "openness" field (positive = air, roughly
// metres to the nearest rock), built from a main cavern, chambers and winding
// tunnels, then carved with layered noise. The visible mesh is extracted with
// naive surface nets, and the player, dice, fragments and crystals all collide
// with the same field, so what you see is what you hit.
import * as THREE from 'three';
import { noise } from '../gfx/noise.js';
import { rockMaps } from '../gfx/textures.js';

// ---------------------------------------------------------------- layout
const ELLIPSOIDS = [
  { c: [0, 2.5, 0], r: [25, 14, 21], k: 4 }, // main cavern (the hub)
  { c: [-4, 0.5, -73], r: [13, 8, 12], k: 3 }, // north crystal grotto (lower)
  { c: [74, 2.2, -22], r: [9, 5.8, 9], k: 3 }, // east chamber, end of the rails
  { c: [-49, 2, 30], r: [7.5, 5.5, 7.5], k: 3 }, // west pocket on the loop
  { c: [30, 2.5, 32], r: [8, 6, 7], k: 3 }, // south-east hollow
  { c: [0, 5, 96], r: [30, 15, 22], k: 5 }, // the Great Cavern (south)
  { c: [-94, 0, -14], r: [20, 11, 17], k: 4 }, // Crystal Lake (west), deep enough to dive
  { c: [-66, 15, -64], r: [22, 24, 20], k: 5 }, // Sky Rift: open to the sky at the top
  { c: [62, -8, 52], r: [9, 6, 9], k: 3 }, // The Deep, level 1
  { c: [78, -18, 76], r: [9, 6, 9], k: 3 }, // The Deep, level 2
  { c: [64, -28, 100], r: [13, 8, 12], k: 4 }, // The Deep, level 3 (the bottom)
  { c: [45, 3, 104], r: [5.5, 4, 5.5], k: 2 }, // secret room 1 (Great Cavern)
  { c: [71, 4, -95], r: [5.5, 4, 5.5], k: 2 }, // secret room 2 (Spire Hall)
  { c: [-63, 2.5, 45], r: [5, 4, 5], k: 2 }, // secret room 3 (west loop)
  { c: [52, 7, -76], r: [14, 17, 13], k: 4 }, // Spire Hall (north-east), very tall
];

const TUNNELS = [
  { name: 'north', r: 3.1, pts: [[0, -17], [-3, -28], [-9, -40], [-6, -52], [-4, -63]] },
  { name: 'east', r: 3.2, pts: [[21, 2], [33, 7], [46, 4], [57, -4], [66, -14], [72, -20]], rails: true },
  { name: 'west', r: 3.0, pts: [[-23, 3], [-34, 9], [-44, 18], [-49, 30], [-41, 42], [-27, 45], [-15, 31], [-9, 19]] },
  { name: 'southeast', r: 2.9, pts: [[14, 15], [22, 24], [28, 31]] },
  { name: 'south', r: 3.4, pts: [[0, 19], [3, 33], [-4, 47], [2, 61], [0, 76]] },
  { name: 'lake', r: 3.2, pts: [[-23, -7], [-38, -12], [-54, -9], [-66, -16], [-76, -14]] },
  { name: 'spire', r: 3.0, pts: [[6, -75], [20, -80], [32, -76], [42, -76]] },
  { name: 'rift', r: 3.2, pts: [[-92, -30], [-86, -42], [-78, -50]] },
  { name: 'deep', r: 3.1, pts: [[33, 36], [42, 42], [54, 48], [62, 52], [70, 60], [77, 70], [78, 76], [76, 88], [70, 96], [64, 100]] },
  { name: 'secret1', r: 2.0, secret: true, pts: [[27, 101], [34, 102], [41, 103.5]] },
  { name: 'secret2', r: 2.0, secret: true, pts: [[60, -83], [65, -88], [69, -92]] },
  { name: 'secret3', r: 2.0, secret: true, pts: [[-53, 34], [-57, 38.5], [-60, 42]] },
];
/** Where each secret room's sealed wall sits (the middle of its tunnel). */
export const SECRET_WALLS = [{ x: 34, z: 102, room: [45, 104] }, { x: 65, z: -88, room: [71, -95] }, { x: -57, z: 38.5, room: [-63, 45] }];
const DEEP_PATH = [[33, 36], [42, 42], [54, 48], [62, 52], [70, 60], [77, 70], [78, 76], [76, 88], [70, 96], [64, 100]];
function deepDrop(x, z) {
  if (x < 12 || z < 15) return 0; // far from the shaft
  // Distance to the path and how far along it we are.
  let best = 1e9, bs = 0, acc = 0;
  const lens = [];
  for (let i = 0; i < DEEP_PATH.length - 1; i++) lens.push(Math.hypot(DEEP_PATH[i + 1][0] - DEEP_PATH[i][0], DEEP_PATH[i + 1][1] - DEEP_PATH[i][1]));
  const total = lens.reduce((a, b) => a + b, 0);
  for (let i = 0; i < DEEP_PATH.length - 1; i++) {
    const [ax, az] = DEEP_PATH[i], [bx, bz] = DEEP_PATH[i + 1];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    let h = ((x - ax) * vx + (z - az) * vz) / l2; h = h < 0 ? 0 : h > 1 ? 1 : h;
    const d = Math.hypot(x - ax - vx * h, z - az - vz * h);
    if (d < best) { best = d; bs = (acc + h * lens[i]) / total; }
    acc += lens[i];
  }
  if (best > 22) return 0;
  // Three floors joined by ramps.
  const f = bs * 3, k = Math.min(1, Math.max(0, (f - Math.floor(f) - 0.55) / 0.45));
  const steps = Math.min(3, Math.floor(f) + k * k * (3 - 2 * k));
  const mask = Math.min(1, Math.max(0, (22 - best) / 7));
  return steps * 10.5 * mask;
}

export const BOUNDS = { min: [-118, -42, -94], max: [92, 26, 122] };
/** Points of interest in the new areas. */
export const LAKE = { x: -94, z: -14, r: 15, y: -0.5 };
export const RIFT = { x: -66, z: -64 };
export const DEEP = [{ x: 62, z: 52, level: 1 }, { x: 78, z: 76, level: 2 }, { x: 64, z: 100, level: 3 }];
export const GREAT = { x: 0, z: 96 };
export const SPIRE = { x: 52, z: -76 };
export const SPAWN = new THREE.Vector3(0, 0, 9);
export const HUB_CENTER = new THREE.Vector3(0, 0, -3);

export function floorY(x, z) {
  let y = 0.22 * noise.noise2(x * 0.07, z * 0.07) + 0.08 * noise.noise2(x * 0.3, z * 0.3);
  // The north tunnel slopes down into the grotto.
  const t = Math.min(1, Math.max(0, (-z - 40) / 26));
  y -= 3.2 * t * t * (3 - 2 * t);
  // A basin in Crystal Lake for the water.
  const ld = Math.hypot(x + 94, (z + 14) * 1.15);
  if (ld < 17) { const k = 1 - ld / 17; y -= 8 * k * k * (3 - 2 * k); }
  // The mine shaft steps down three floors.
  y -= deepDrop(x, z);
  // The south tunnel climbs a little into the Great Cavern.
  const sz = Math.min(1, Math.max(0, (z - 55) / 30));
  y += 1.4 * sz * sz * (3 - 2 * sz);
  // The hub floor is kept nearly flat.
  const hub = Math.max(0, 1 - Math.sqrt(x * x + (z + 3) * (z + 3)) / 16);
  return y * (1 - hub * 0.85);
}

// ------------------------------------------------------- tunnel segments
const SEGMENTS = []; // { ax, ay, az, bx, by, bz, r }
export const TUNNEL_CURVES = [];
for (const t of TUNNELS) {
  const pts = t.pts.map(([x, z]) => new THREE.Vector3(x, floorY(x, z) + 1.25, z));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  const n = Math.ceil(curve.getLength() / 2.5);
  const sp = curve.getSpacedPoints(n);
  for (let i = 0; i < sp.length; i++) sp[i].y = floorY(sp[i].x, sp[i].z) + 1.25;
  for (let i = 0; i < sp.length - 1; i++) {
    const a = sp[i], b = sp[i + 1];
    const wob = 1 + 0.12 * Math.sin(i * 1.7 + t.r * 3);
    SEGMENTS.push({ ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, r: t.r * wob });
  }
  TUNNEL_CURVES.push({ ...t, secret: !!t.secret, curve: new THREE.CatmullRomCurve3(sp), points: sp });
}

// Spatial buckets so each field sample only checks nearby segments.
const BUCKET = 8;
const bucketMap = new Map();
for (const s of SEGMENTS) {
  const m = s.r + 6;
  const x0 = Math.floor((Math.min(s.ax, s.bx) - m) / BUCKET), x1 = Math.floor((Math.max(s.ax, s.bx) + m) / BUCKET);
  const z0 = Math.floor((Math.min(s.az, s.bz) - m) / BUCKET), z1 = Math.floor((Math.max(s.az, s.bz) + m) / BUCKET);
  for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) {
    const k = bx * 1000 + bz;
    if (!bucketMap.has(k)) bucketMap.set(k, []);
    bucketMap.get(k).push(s);
  }
}

function smax(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function ellipsoidOpen(x, y, z, e) {
  const px = x - e.c[0], py = y - e.c[1], pz = z - e.c[2];
  const ax = px / e.r[0], ay = py / e.r[1], az = pz / e.r[2];
  const bx = ax / e.r[0], by = ay / e.r[1], bz = az / e.r[2];
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  if (k1 < 1e-6) return Math.min(e.r[0], e.r[1], e.r[2]);
  return -(k0 * (k0 - 1) / k1);
}

function segOpen(x, y, z, s) {
  const bax = s.bx - s.ax, bay = s.by - s.ay, baz = s.bz - s.az;
  const pax = x - s.ax, pay = y - s.ay, paz = z - s.az;
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return s.r - Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Smooth openness without surface noise (cheap). */
function shapeOpen(x, y, z) {
  let f = -1e9;
  for (const e of ELLIPSOIDS) f = smax(f, ellipsoidOpen(x, y, z, e), e.k);
  const list = bucketMap.get(Math.floor(x / BUCKET) * 1000 + Math.floor(z / BUCKET));
  if (list) for (const s of list) f = smax(f, segOpen(x, y, z, s), 2.2);
  return f;
}

/** Full openness field: > 0 is air, < 0 is rock. */
export function caveField(x, y, z) {
  let f = shapeOpen(x, y, z);
  if (f > -4 && f < 4) {
    const big = noise.fbm3(x * 0.1, y * 0.13, z * 0.1, 3);
    const det = noise.noise3(x * 0.42, y * 0.5, z * 0.42);
    const strata = Math.abs(Math.sin(y * 2.3 + 1.8 * noise.noise3(x * 0.05, y * 0.04, z * 0.05)));
    f -= 1.15 * big + 0.28 * det + 0.22 * strata;
  }
  const fl = y - floorY(x, z) - 0.05 * noise.noise3(x * 0.8, y * 0.8, z * 0.8);
  return smin(f, fl, 1.1);
}

const EPS = 0.06;
export function caveNormal(x, y, z, out = new THREE.Vector3()) {
  out.set(
    caveField(x + EPS, y, z) - caveField(x - EPS, y, z),
    caveField(x, y + EPS, z) - caveField(x, y - EPS, z),
    caveField(x, y, z + EPS) - caveField(x, y, z - EPS),
  );
  const l = out.length();
  return l > 0 ? out.multiplyScalar(1 / l) : out.set(0, 1, 0);
}

/** Sphere-trace from `origin` along `dir` until rock. Returns distance or -1. */
export function traceRay(origin, dir, maxDist = 40) {
  let t = 0.02;
  for (let i = 0; i < 160; i++) {
    const d = caveField(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t);
    if (d < 0.01) return t;
    t += Math.max(d * 0.75, 0.02);
    if (t > maxDist) return -1;
  }
  return -1;
}

/** Height of the walkable surface below a point (searching downward). */
/** Floor height at (x, z): the first open air found scanning down from the top. */
export function findFloor(x, z, top = BOUNDS.max[1] - 1) {
  for (let y = top; y > BOUNDS.min[1]; y -= 0.6) {
    if (caveField(x, y, z) > 0.6) { const g = groundBelow(x, y, z, 30); if (Number.isFinite(g)) return g; }
  }
  return NaN;
}

export function groundBelow(x, y, z, maxDown = 30) {
  let t = 0;
  for (let i = 0; i < 80; i++) {
    const d = caveField(x, y - t, z);
    if (d < 0.004) return y - t;
    t += Math.max(d * 0.85, 0.005);
    if (t > maxDown) return -Infinity;
  }
  return y - t;
}

// ------------------------------------------------------------ meshing
/**
 * Naive surface nets over the field. Runs in slabs and yields so the loading
 * bar can update. `step` is the grid size in metres.
 */
export async function buildCaveGeometry(step = 0.6, onProgress = () => {}) {
  const [x0, y0, z0] = BOUNDS.min, [x1, y1, z1] = BOUNDS.max;
  const nx = Math.ceil((x1 - x0) / step) + 1, ny = Math.ceil((y1 - y0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1;
  const field = new Float32Array(nx * ny * nz);
  const idx = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) {
    const z = z0 + k * step;
    for (let j = 0; j < ny; j++) {
      const y = y0 + j * step;
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * step;
        const s = shapeOpen(x, y, z);
        // Far from any opening only the sign matters: skip the noise.
        field[idx(i, j, k)] = s < -5 ? s : caveField(x, y, z);
      }
    }
    if (k % 12 === 0) { onProgress(0.7 * k / nz); await new Promise((r) => setTimeout(r, 0)); }
  }

  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const corner = new Float32Array(8);
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const CO = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = field[idx(i + CO[c][0], j + CO[c][1], k + CO[c][2])];
          corner[c] = v;
          if (v > 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, cnt = 0;
        for (const [a, b] of EDGES) {
          const va = corner[a], vb = corner[b];
          if ((va > 0) === (vb > 0)) continue;
          const t = va / (va - vb);
          sx += CO[a][0] + (CO[b][0] - CO[a][0]) * t;
          sy += CO[a][1] + (CO[b][1] - CO[a][1]) * t;
          sz += CO[a][2] + (CO[b][2] - CO[a][2]) * t;
          cnt++;
        }
        cellVert[idx(i, j, k)] = pos.length / 3;
        pos.push(x0 + (i + sx / cnt) * step, y0 + (j + sy / cnt) * step, z0 + (k + sz / cnt) * step);
      }
    }
    if (k % 24 === 0) { onProgress(0.7 + 0.12 * k / nz); await new Promise((r) => setTimeout(r, 0)); }
  }

  const indices = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c); else indices.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const v0 = field[idx(i, j, k)] > 0;
        if (i < nx - 1 && v0 !== (field[idx(i + 1, j, k)] > 0)) {
          quad(cellVert[idx(i, j - 1, k - 1)], cellVert[idx(i, j, k - 1)], cellVert[idx(i, j, k)], cellVert[idx(i, j - 1, k)], !v0);
        }
        if (j < ny - 1 && v0 !== (field[idx(i, j + 1, k)] > 0)) {
          quad(cellVert[idx(i - 1, j, k - 1)], cellVert[idx(i - 1, j, k)], cellVert[idx(i, j, k)], cellVert[idx(i, j, k - 1)], v0);
        }
        if (k < nz - 1 && v0 !== (field[idx(i, j, k + 1)] > 0)) {
          quad(cellVert[idx(i - 1, j - 1, k)], cellVert[idx(i, j - 1, k)], cellVert[idx(i, j, k)], cellVert[idx(i - 1, j, k)], !v0);
        }
      }
    }
  }
  onProgress(0.86);
  await new Promise((r) => setTimeout(r, 0));

  // Snap vertices onto the true surface, then compute smooth normals and
  // field-based ambient occlusion.
  const vcount = pos.length / 3;
  const positions = new Float32Array(pos);
  const normals = new Float32Array(vcount * 3);
  const aoArr = new Float32Array(vcount);
  const n = new THREE.Vector3();
  for (let v = 0; v < vcount; v++) {
    let x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    caveNormal(x, y, z, n);
    const f = caveField(x, y, z);
    x -= n.x * f; y -= n.y * f; z -= n.z * f;
    positions[v * 3] = x; positions[v * 3 + 1] = y; positions[v * 3 + 2] = z;
    normals[v * 3] = n.x; normals[v * 3 + 1] = n.y; normals[v * 3 + 2] = n.z;
    let occ = 0, w = 1;
    for (let s = 1; s <= 5; s++) {
      const h = s * 0.45;
      occ += (h - Math.max(0, caveField(x + n.x * h, y + n.y * h, z + n.z * h))) * w;
      w *= 0.62;
    }
    aoArr[v] = Math.max(0.15, Math.min(1, 1 - occ * 0.42));
    if (v % 20000 === 0) { onProgress(0.86 + 0.12 * v / vcount); await new Promise((r) => setTimeout(r, 0)); }
  }
  // Fix winding against the field normal.
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
    const e1x = positions[b * 3] - ax, e1y = positions[b * 3 + 1] - ay, e1z = positions[b * 3 + 2] - az;
    const e2x = positions[c * 3] - ax, e2y = positions[c * 3 + 1] - ay, e2z = positions[c * 3 + 2] - az;
    const fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
    const nx2 = normals[a * 3] + normals[b * 3] + normals[c * 3];
    const ny2 = normals[a * 3 + 1] + normals[b * 3 + 1] + normals[c * 3 + 1];
    const nz2 = normals[a * 3 + 2] + normals[b * 3 + 2] + normals[c * 3 + 2];
    if (fx * nx2 + fy * ny2 + fz * nz2 < 0) { indices[t + 1] = c; indices[t + 2] = b; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('ao', new THREE.BufferAttribute(aoArr, 1));
  geo.setIndex(vcount > 65535 ? new THREE.Uint32BufferAttribute(indices, 1) : new THREE.Uint16BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  onProgress(1);
  return geo;
}

// --------------------------------------------------------- rock material
/**
 * Triplanar PBR rock built on MeshStandardMaterial: albedo, normal,
 * roughness and AO maps sampled in world space, horizontal strata tint,
 * wet patches that darken and gloss, and the baked field AO.
 */
export function makeRockMaterial({ scale = 0.22, palette = 'cave', tint = new THREE.Color(1, 1, 1), wetBias = 0 } = {}) {
  const maps = rockMaps(512, palette === 'track' ? 17 : 11, palette);
  const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness: 0, envMapIntensity: 0.55 });
  mat.userData.uniforms = {
    tAlb: { value: maps.map }, tNrm: { value: maps.normalMap }, tOrm: { value: maps.ormMap },
    uScale: { value: scale }, uWetBias: { value: wetBias }, uTime: { value: 0 }, uWire: { value: 0 }, uUnmake: { value: 0 },
    // World themes: ice/obsidian surface, snow/moss on top faces, glowing veins.
    uIce: { value: 0 }, uIceCol: { value: new THREE.Color(1, 1, 1) }, uCover: { value: 0 }, uCoverCol: { value: new THREE.Color(1, 1, 1) }, uVein: { value: 0 }, uVeinCol: { value: new THREE.Color(1, 0.4, 0.1) },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mat.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float ao;\nuniform float uUnmake;\nvarying float vAo;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (uUnmake > 0.0) { float hh = fract(sin(dot(floor(position * 0.7), vec3(12.9898, 78.233, 45.164))) * 43758.5453); transformed += normal * uUnmake * (2.0 + hh * 9.0) + vec3(0.0, uUnmake * (hh - 0.3) * 6.0, 0.0); }')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvAo = ao;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tAlb; uniform sampler2D tNrm; uniform sampler2D tOrm;
uniform float uScale; uniform float uWetBias; uniform float uTime; uniform float uWire;
uniform float uIce; uniform vec3 uIceCol; uniform float uCover; uniform vec3 uCoverCol; uniform float uVein; uniform vec3 uVeinCol;
float topCover;
varying float vAo; varying vec3 vWPos; varying vec3 vWNrm;
vec3 triW; vec2 tuvX; vec2 tuvY; vec2 tuvZ;
vec4 tri(sampler2D t){ return texture2D(t,tuvX)*triW.x + texture2D(t,tuvY)*triW.y + texture2D(t,tuvZ)*triW.z; }
`)
      .replace('#include <map_fragment>', `
vec3 wn = normalize(vWNrm);
triW = pow(abs(wn), vec3(5.0)); triW /= (triW.x + triW.y + triW.z);
tuvX = vWPos.zy * uScale; tuvY = vWPos.xz * uScale; tuvZ = vWPos.xy * uScale;
vec4 alb = tri(tAlb);
vec4 orm = tri(tOrm);
float strata = sin(vWPos.y * 1.7 + sin(vWPos.x * 0.11) * 1.3) * 0.5 + 0.5;
vec3 strataTint = mix(vec3(0.92, 0.88, 0.84), vec3(1.08, 1.0, 0.9), strata);
float wet = clamp(orm.b + uWetBias + (wn.y > 0.6 ? 0.15 : 0.0) - smoothstep(0.0, 6.0, vWPos.y) * 0.25, 0.0, 1.0);
diffuseColor.rgb *= alb.rgb * strataTint * mix(1.0, 0.62, wet);
diffuseColor.rgb = mix(diffuseColor.rgb, uIceCol * (0.7 + 0.6 * alb.r), uIce);
topCover = smoothstep(0.3, 0.75, wn.y + (alb.g - 0.5) * 0.8) * uCover;
diffuseColor.rgb = mix(diffuseColor.rgb, uCoverCol * (0.8 + 0.4 * alb.g), topCover);
`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * clamp(orm.g * mix(1.0, 0.45, wet), 0.06, 1.0);
roughnessFactor = mix(roughnessFactor, 0.14, uIce * (1.0 - topCover));`)
      .replace('#include <normal_fragment_maps>', `
{
  vec3 nX = texture2D(tNrm, tuvX).xyz * 2.0 - 1.0;
  vec3 nY = texture2D(tNrm, tuvY).xyz * 2.0 - 1.0;
  vec3 nZ = texture2D(tNrm, tuvZ).xyz * 2.0 - 1.0;
  // Whiteout blend into world space.
  nX = vec3(nX.xy + wn.zy, abs(nX.z) * wn.x);
  nY = vec3(nY.xy + wn.xz, abs(nY.z) * wn.y);
  nZ = vec3(nZ.xy + wn.xy, abs(nZ.z) * wn.z);
  vec3 wN = normalize(nX.zyx * triW.x + nY.xzy * triW.y + nZ.xyz * triW.z);
  wN = normalize(mix(wn, wN, 0.9));
  normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
}
`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (uVein > 0.0) {
  float va = sin(vWPos.x * 0.9 + sin(vWPos.y * 1.3 + vWPos.z * 0.2) * 2.2) * sin(vWPos.z * 0.8 + vWPos.y * 0.6 + sin(vWPos.x * 0.4) * 1.5);
  float line = (1.0 - smoothstep(0.0, 0.025, abs(va))) * smoothstep(0.35, 0.75, sin(vWPos.x * 0.13 + 1.0) * sin(vWPos.z * 0.11 + 0.4) * sin(vWPos.y * 0.3 + 2.0) + 0.35);
  totalEmissiveRadiance += uVeinCol * line * uVein * (0.65 + 0.35 * sin(uTime * 1.4 + vWPos.x * 0.3 + vWPos.z * 0.2)) * (1.0 - topCover);
}
`)
      .replace('#include <aomap_fragment>', `
float ambientOcclusion = vAo * mix(0.55, 1.0, orm.r);
reflectedLight.indirectDiffuse *= ambientOcclusion;
reflectedLight.indirectSpecular *= ambientOcclusion;
reflectedLight.directDiffuse *= mix(0.6, 1.0, ambientOcclusion);
`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
if (uWire > 0.0) {
  vec3 g = abs(fract(vWPos * 1.5) - 0.5);
  float line = 1.0 - smoothstep(0.0, 0.04, min(min(g.x, g.y), g.z));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.0, 1.0, 0.4) * line * 2.0, uWire);
}`);
  };
  return mat;
}

// --------------------------------------------------------- baked mesh
/** Unpack the cave mesh baked at build time (scripts/bake-cave.mjs). */
export function bakedCaveGeometry(baked) {
  const bytes = (str) => { const bin = atob(str); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const P = new Uint16Array(bytes(baked.pos).buffer), A = bytes(baked.ao);
  const n = baked.count;
  const positions = new Float32Array(n * 3), ao = new Float32Array(n);
  const { min, max } = baked;
  const acc = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      acc[a] = (acc[a] + P[i * 3 + a]) & 0xffff;
      positions[i * 3 + a] = min[a] + (acc[a] / 65535) * (max[a] - min[a]);
    }
    ao[i] = A[i] / 255;
  }
  const ib = bytes(baked.idx);
  const idx = n > 65535 ? new Uint32Array(baked.tris * 3) : new Uint16Array(baked.tris * 3);
  let p = 0, last = 0;
  for (let k = 0; k < idx.length; k++) {
    let z = 0, shift = 0, b;
    do { b = ib[p++]; z |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80);
    last += (z & 1) ? -((z + 1) >>> 1) : (z >>> 1);
    idx[k] = last;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}
