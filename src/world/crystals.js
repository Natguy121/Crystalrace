// Glowing crystal clusters growing from walls, floor and low ceilings.
// 20–30 live in the world; a mined one regrows somewhere else after 8 s.
// The outside look is random and never hints at the ore inside.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { caveField, caveNormal, traceRay, groundBelow, findFloor, BOUNDS, HUB_CENTER, SPAWN } from './cave.js';
import { rockMaps } from '../gfx/textures.js';
import { seeded } from '../core/rng.js';

export const CRYSTAL_HITS = 4;
const REGROW_SECONDS = 8;
const PALETTE = [
  ['#3fd8ff', '#c6f6ff'], ['#9b5cff', '#e3ccff'], ['#ff4fb8', '#ffd1ec'], ['#45ff9a', '#d4ffe6'],
  ['#ffb347', '#fff0c9'], ['#4f7bff', '#d0dcff'], ['#ff5b5b', '#ffd6d6'], ['#d8f3ff', '#ffffff'],
];

const CRYSTAL_VERT = /* glsl */ `
varying vec3 vN; varying vec3 vWP; varying vec3 vLP;
void main(){
  vLP = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const CRYSTAL_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec3 uColor2;
uniform float uTime, uCrack, uFlash, uSeed, uGlow, uIor, uRainbow, uDark;
uniform samplerCube uEnv; uniform float uHasEnv;
varying vec3 vN; varying vec3 vWP; varying vec3 vLP;
vec3 hash3(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453123); }
// Distance to the nearest Voronoi edge whose two cells are both "cracked".
float crackEdge(vec3 x, float amount){
  vec3 p = floor(x); vec3 f = fract(x);
  float d1 = 8.0, d2 = 8.0; vec3 c1, c2;
  for (int k=-1;k<=1;k++) for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){
    vec3 b = vec3(float(i),float(j),float(k));
    vec3 r = b - f + hash3(p + b);
    float d = dot(r,r);
    if (d < d1){ d2 = d1; c2 = c1; d1 = d; c1 = p + b; } else if (d < d2){ d2 = d; c2 = p + b; }
  }
  float act = step(max(hash3(c1).x, hash3(c2).x), amount);
  return mix(1.0, sqrt(d2) - sqrt(d1), act);
}
void main(){
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vWP);
  if (!gl_FrontFacing) n = -n;
  float ndv = max(dot(n, v), 0.0);
  float fres = pow(1.0 - ndv, 3.0);
  vec3 refr = refract(-v, n, 1.0 / uIor);
  vec3 refl = reflect(-v, n);
  vec3 envR = uHasEnv > 0.5 ? textureCube(uEnv, refl).rgb : vec3(0.04);
  vec3 envT = uHasEnv > 0.5 ? textureCube(uEnv, refr).rgb : vec3(0.02);
  vec3 base = uColor;
  if (uRainbow > 0.0) base = mix(base, 0.5 + 0.5 * cos(6.2831 * (vec3(0.0,0.33,0.67) + vLP.y * 1.5 + uTime * 0.25)), uRainbow);
  // Moving internal reflections: bright bands that drift through the body.
  float bands = sin(dot(vLP, vec3(5.0, 9.0, 3.0)) * 2.0 + uTime * 1.3 + uSeed) * sin(dot(refr, vec3(7.0, 3.0, 5.0)) * 2.5 - uTime * 0.8);
  bands = pow(max(bands, 0.0), 8.0);
  float core = clamp(1.0 - length(vLP.xz) * 3.0, 0.0, 1.0);
  float pulse = 0.85 + 0.15 * sin(uTime * 1.7 + uSeed * 3.0);
  vec3 inner = mix(base, uColor2, core * 0.6) * (0.35 + core * 0.9) * pulse * uGlow;
  vec3 col = envT * base * 1.3 + inner + bands * uColor2 * 2.0 * uGlow + envR * (0.15 + fres * 0.9) + fres * base * 0.7;
  if (uCrack > 0.0) {
    float e = crackEdge(vLP * 9.0 + uSeed, uCrack * 1.05);
    float w = 0.03 + uCrack * 0.05;
    float c = 1.0 - smoothstep(0.0, w, e);
    col = mix(col, uColor2 * (4.0 + uCrack * 6.0), c);
    col += uColor2 * uCrack * 0.6;
  }
  col += uColor2 * uFlash * 3.0;
  col *= 1.0 - uDark;
  gl_FragColor = vec4(col, 1.0);
}`;

let sharedEnv = null;
export function setCrystalEnv(tex) { sharedEnv = tex; for (const m of allCrystalMats) { m.uniforms.uEnv.value = tex; m.uniforms.uHasEnv.value = tex ? 1 : 0; } }
const allCrystalMats = new Set();

export function makeCrystalMaterial({ color = '#3fd8ff', color2 = '#c6f6ff', glow = 1, ior = 1.55, seed = Math.random() * 10, rainbow = 0 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) }, uColor2: { value: new THREE.Color(color2) },
      uTime: { value: 0 }, uCrack: { value: 0 }, uFlash: { value: 0 }, uSeed: { value: seed }, uGlow: { value: glow },
      uIor: { value: ior }, uRainbow: { value: rainbow }, uDark: { value: 0 },
      uEnv: { value: sharedEnv }, uHasEnv: { value: sharedEnv ? 1 : 0 },
    },
    vertexShader: CRYSTAL_VERT,
    fragmentShader: CRYSTAL_FRAG,
  });
  allCrystalMats.add(m);
  m.addEventListener('dispose', () => allCrystalMats.delete(m));
  return m;
}
export function tickCrystalMaterials(time) { for (const m of allCrystalMats) m.uniforms.uTime.value = time; }

/** A single hexagonal shard with a pointed tip, base at the origin, pointing +Y. */
export function shardGeometry(len, rad, sides = 6, tip = 1.5) {
  const pts = [new THREE.Vector2(0, -0.05), new THREE.Vector2(rad * 0.92, -0.05), new THREE.Vector2(rad, len * 0.1), new THREE.Vector2(rad * 0.88, len), new THREE.Vector2(0, len + rad * tip)];
  const g = new THREE.LatheGeometry(pts, sides);
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  g.dispose();
  return ng;
}

/** A cluster of shards; `rnd` makes it deterministic. */
export function clusterGeometry(rnd, size = 1, count = 5 + Math.floor(rnd() * 4)) {
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const len = size * (main ? 0.9 + rnd() * 0.4 : 0.35 + rnd() * 0.5);
    const rad = size * (main ? 0.16 : 0.07 + rnd() * 0.07);
    const g = shardGeometry(len, rad, 6, 1.2 + rnd());
    const tilt = main ? rnd() * 0.15 : 0.35 + rnd() * 0.7;
    const az = rnd() * Math.PI * 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(az), 0, Math.sin(az)), tilt);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(up, rnd() * 6));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(main ? 0 : Math.cos(az) * size * 0.12, 0, main ? 0 : Math.sin(az) * size * 0.12), q, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  merged.computeBoundingSphere();
  return merged;
}

let baseRockMat = null;
function baseRockMaterial() {
  if (baseRockMat) return baseRockMat;
  const m = rockMaps(512, 11, 'cave');
  baseRockMat = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.85, color: 0x9a9088 });
  return baseRockMat;
}

export class Crystal {
  constructor(pos, normal, rnd, paletteIndex) {
    const [c1, c2] = PALETTE[paletteIndex];
    this.color = new THREE.Color(c1);
    this.color2 = new THREE.Color(c2);
    this.mat = makeCrystalMaterial({ color: c1, color2: c2, seed: rnd() * 10, glow: 1 });
    this.size = 0.55 + rnd() * 0.45;
    this.mesh = new THREE.Mesh(clusterGeometry(rnd, this.size), this.mat);
    this.mesh.userData.crystal = this;
    const baseGeo = new THREE.IcosahedronGeometry(this.size * 0.42, 1);
    const p = baseGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.8 + rnd() * 0.4), p.getY(i) * 0.45, p.getZ(i) * (0.8 + rnd() * 0.4));
    baseGeo.computeVertexNormals();
    this.base = new THREE.Mesh(baseGeo, baseRockMaterial());
    this.base.castShadow = this.base.receiveShadow = true;
    this.group = new THREE.Group();
    this.group.add(this.mesh, this.base);
    this.group.position.copy(pos);
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.pos = pos.clone();
    this.normal = normal.clone();
    // Centre of the shards, used for effects and the reveal anchor.
    this.center = pos.clone().addScaledVector(normal, this.size * 0.5);
    this.hits = 0;
    this.alive = true;
    this.grow = 0;
    this.crackShown = 0;
    this.flash = 0;
    this.wobble = 0;
  }

  update(dt) {
    if (this.grow < 1) {
      this.grow = Math.min(1, this.grow + dt * 1.4);
      const s = 1 - Math.pow(1 - this.grow, 3);
      this.group.scale.setScalar(Math.max(0.001, s));
    }
    const target = this.hits / CRYSTAL_HITS;
    this.crackShown += (target - this.crackShown) * Math.min(1, dt * 18);
    this.mat.uniforms.uCrack.value = this.crackShown;
    this.flash = Math.max(0, this.flash - dt * 5);
    this.mat.uniforms.uFlash.value = this.flash;
    this.wobble = Math.max(0, this.wobble - dt * 6);
    this.mesh.rotation.z = Math.sin(this.wobble * 40) * 0.02 * this.wobble;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.base.geometry.dispose();
    this.mat.dispose();
  }
}

export class CrystalField {
  constructor(scene, { min = 20, max = 30, avoid = [] } = {}) {
    this.scene = scene;
    this.crystals = [];
    this.pending = []; // regrow timers
    this.min = min;
    this.max = max;
    this.avoid = avoid; // { x, z, r }
    this.rnd = seeded(4242);
    this.lights = [];
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 3.6;
  }

  initLights(count) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0x66ccff, 0, 7, 1.6);
      this.scene.add(l);
      this.lights.push(l);
    }
  }

  populate() {
    const target = this.min + Math.floor(this.rnd() * (this.max - this.min + 1));
    let guard = 0;
    while (this.crystals.length < target && guard++ < 4000) this.trySpawn(false);
  }

  /** Find a reachable spot on a wall, floor or low ceiling. */
  findSpot() {
    const [x0, , z0] = BOUNDS.min, [x1, , z1] = BOUNDS.max;
    for (let tries = 0; tries < 60; tries++) {
      const x = x0 + this.rnd() * (x1 - x0), z = z0 + this.rnd() * (z1 - z0);
      const gy = findFloor(x, z);
      if (!Number.isFinite(gy)) continue;
      const o = new THREE.Vector3(x, gy + 1.3, z);
      if (caveField(o.x, o.y, o.z) < 0.9) continue;
      if (caveField(x, gy + 0.2, z) < 0) continue;
      if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 6) continue;
      if (this.avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r)) continue;
      const kind = this.rnd();
      const dir = new THREE.Vector3();
      if (kind < 0.55) { const a = this.rnd() * Math.PI * 2; dir.set(Math.cos(a), (this.rnd() - 0.4) * 0.5, Math.sin(a)); }
      else if (kind < 0.8) dir.set((this.rnd() - 0.5) * 0.8, -1, (this.rnd() - 0.5) * 0.8);
      else dir.set((this.rnd() - 0.5) * 0.5, 1, (this.rnd() - 0.5) * 0.5);
      dir.normalize();
      const d = traceRay(o, dir, 3.2);
      if (d < 0) continue;
      const p = o.clone().addScaledVector(dir, d);
      if (kind < 0.8 && kind >= 0.55 && d < 0.8) continue;
      const n = caveNormal(p.x, p.y, p.z);
      // Keep them reachable from where a player can stand.
      if (this.crystals.some((c) => c.alive && c.pos.distanceTo(p) < 3.2)) continue;
      return { p: p.addScaledVector(n, -0.05), n };
    }
    return null;
  }

  trySpawn(animated = true) {
    const s = this.findSpot();
    if (!s) return null;
    const c = new Crystal(s.p, s.n, this.rnd, Math.floor(this.rnd() * PALETTE.length));
    if (!animated) { c.grow = 1; c.group.scale.setScalar(1); }
    else c.group.scale.setScalar(0.001);
    this.scene.add(c.group);
    this.crystals.push(c);
    return c;
  }

  /** Remove a shattered crystal and schedule a regrowth elsewhere. */
  remove(c) {
    c.alive = false;
    this.scene.remove(c.group);
    c.dispose();
    this.crystals = this.crystals.filter((x) => x !== c);
    this.pending.push(REGROW_SECONDS);
  }

  pickFromCamera(camera) {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const hits = this.raycaster.intersectObjects(this.crystals.map((c) => c.mesh), false);
    return hits.length ? { crystal: hits[0].object.userData.crystal, point: hits[0].point, normal: hits[0].face ? hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld) : null } : null;
  }

  update(dt, playerPos, onRegrow) {
    for (const c of this.crystals) c.update(dt);
    for (let i = this.pending.length - 1; i >= 0; i--) {
      this.pending[i] -= dt;
      if (this.pending[i] <= 0) {
        this.pending.splice(i, 1);
        if (this.crystals.length < this.max) {
          const c = this.trySpawn(true);
          if (c && onRegrow) onRegrow(c);
        }
      }
    }
    // Give the nearest crystals real light.
    if (this.lights.length) {
      const sorted = this.crystals.map((c) => [c, c.center.distanceToSquared(playerPos)]).sort((a, b) => a[1] - b[1]);
      this.lights.forEach((l, i) => {
        const e = sorted[i];
        if (!e) { l.intensity = 0; return; }
        const [c, d2] = e;
        l.position.copy(c.center).addScaledVector(c.normal, 0.35);
        l.color.copy(c.color);
        const fall = Math.max(0, 1 - Math.sqrt(d2) / 26);
        l.intensity = (2.2 + c.crackShown * 6 + c.flash * 5) * fall * c.group.scale.x;
      });
    }
  }
}
