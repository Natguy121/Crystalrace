// Mine dressing: lanterns with flickering light and light shafts, timber
// supports, rail tracks, mine carts, puddles with drips and ripples, floating
// dust and falling pebbles.
import * as THREE from 'three';
import { TUNNEL_CURVES, caveField, caveNormal, traceRay, groundBelow, floorY } from './cave.js';
import { woodMaps, metalMaps, softSprite } from '../gfx/textures.js';
import { noise } from '../gfx/noise.js';
import { seeded } from '../core/rng.js';
import { makeCrystalMaterial } from './crystals.js';

const UP = new THREE.Vector3(0, 1, 0);

let _wood = null, _metal = null, _rust = null;
export function woodMaterial() {
  if (_wood) return _wood;
  const m = woodMaps(256, 3);
  _wood = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.85, color: 0xc8b8a8 });
  return _wood;
}
export function metalMaterial() {
  if (_metal) return _metal;
  const m = metalMaps(256, 5, 0.15);
  _metal = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.4, metalness: 0.85, color: 0x8a8d92 });
  return _metal;
}
export function rustMaterial() {
  if (_rust) return _rust;
  const m = metalMaps(256, 8, 0.75);
  _rust = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.75, metalness: 0.5, color: 0xa08a7a });
  return _rust;
}

// ------------------------------------------------------------- lanterns
const shaftMat = () => new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color(1, 0.62, 0.3) }, uIntensity: { value: 0.11 }, uTime: { value: 0 } },
  vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vW;
    void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform vec3 uColor; uniform float uIntensity; uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vW;
    void main(){
      float along = clamp(-vP.y / 3.2, 0.0, 1.0);
      float edge = pow(abs(dot(normalize(vN), vec3(0.0,0.0,1.0))), 1.5);
      float dust = 0.75 + 0.25 * sin(vW.x * 3.0 + uTime * 0.7) * sin(vW.z * 2.6 - uTime * 0.5);
      float a = smoothstep(0.0, 0.25, along) * (1.0 - along) * (1.0 - along) * edge * uIntensity * dust;
      gl_FragColor = vec4(uColor * a, a);
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});

export class Lantern {
  constructor(pos, { light = false, shadow = false, shadowSize = 512, hanging = true } = {}) {
    this.group = new THREE.Group();
    this.group.position.copy(pos);
    const frame = metalMaterial();
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, 0.08, 10), frame);
    cap.position.y = 0.17;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.04, 10), frame);
    base.position.y = -0.15;
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0xffd2a0, emissive: 0xffa050, emissiveIntensity: 3.2, roughness: 0.2, transparent: true, opacity: 0.9 });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.27, 12), this.glassMat);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3.2, 1.2) }));
    flame.scale.y = 1.8;
    this.flame = flame;
    this.group.add(cap, base, glass, flame);
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.32, 0.015), frame);
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      bar.position.set(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1);
      this.group.add(bar);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 14), frame);
    ring.position.y = 0.25;
    this.group.add(ring);
    if (hanging) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.4, 4), frame);
      chain.position.y = 0.48;
      this.group.add(chain);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(1.6, 0.8, 0.35), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(1.2);
    this.halo = halo;
    this.group.add(halo);
    this.shaft = new THREE.Mesh(new THREE.ConeGeometry(1.8, 3.2, 24, 1, true), shaftMat());
    this.shaft.position.y = -1.6 - 0.12;
    this.group.add(this.shaft);
    this.light = null;
    this.base = 50;
    if (light) {
      this.light = new THREE.PointLight(0xffa860, this.base, 42, 1.4);
      this.light.position.y = -0.02;
      if (shadow) {
        this.light.castShadow = true;
        this.light.shadow.mapSize.set(shadowSize, shadowSize);
        this.light.shadow.bias = -0.002;
        this.light.shadow.normalBias = 0.04;
        this.light.shadow.radius = 4;
        this.light.shadow.camera.near = 0.2;
        this.light.shadow.camera.far = 22;
      }
      this.group.add(this.light);
    }
    this.seed = Math.random() * 100;
    this.dim = 1; // reveals can kill the lanterns
  }

  update(t) {
    const f = 0.82 + 0.12 * noise.noise2(t * 7 + this.seed, this.seed) + 0.06 * Math.sin(t * 23 + this.seed);
    const k = f * this.dim;
    if (this.light) this.light.intensity = this.base * k;
    this.glassMat.emissiveIntensity = 3.2 * k;
    this.flame.scale.set(1, 1.8 * (0.8 + 0.3 * f), 1);
    this.flame.material.color.setRGB(6 * k, 3.2 * k, 1.2 * k);
    this.shaft.material.uniforms.uTime.value = t;
    this.shaft.material.uniforms.uIntensity.value = 0.11 * k;
    this.group.children.forEach((c) => { if (c.isSprite) c.material.opacity = 0.55 * k; });
  }
}

// ---------------------------------------------------------------- props
export function buildProps(scene, quality) {
  const rnd = seeded(77);
  const lanterns = [];
  const colliders = [];
  const wood = woodMaterial();
  const puddles = [];
  let lightBudget = quality.lanternLights;
  let shadowBudget = quality.shadows ? quality.lanternShadows : 0;
  const addLantern = (p, priority = false, hanging = true) => {
    const light = lightBudget > 0 && (priority || rnd() < 0.6);
    if (light) lightBudget--;
    const shadow = light && shadowBudget > 0 && priority;
    if (shadow) shadowBudget--;
    const l = new Lantern(p, { light, shadow, shadowSize: Math.min(1024, quality.shadowSize), hanging });
    scene.add(l.group);
    lanterns.push(l);
    return l;
  };

  // Timber support frames along every tunnel.
  const postGeo = new THREE.BoxGeometry(0.24, 1, 0.24);
  const beamGeo = new THREE.BoxGeometry(1, 0.26, 0.26);
  const frames = [];
  for (const tc of TUNNEL_CURVES) {
    if (tc.secret) continue;
    const len = tc.curve.getLength();
    for (let s = 5; s < len - 4; s += 7.5) {
      const u = s / len;
      const c = tc.curve.getPointAt(u);
      const t = tc.curve.getTangentAt(u);
      t.y = 0; t.normalize();
      const lat = new THREE.Vector3().crossVectors(t, UP).normalize();
      const fy = floorY(c.x, c.z);
      const o = new THREE.Vector3(c.x, fy + 1.1, c.z);
      if (caveField(o.x, o.y, o.z) < 0.8) continue;
      const dl = traceRay(o, lat, 5), dr = traceRay(o, lat.clone().negate(), 5);
      if (dl < 0 || dr < 0 || dl + dr > 7.5) continue;
      const pl = o.clone().addScaledVector(lat, dl - 0.22), pr = o.clone().addScaledVector(lat, -(dr - 0.22));
      const top = traceRay(o, UP, 6);
      const beamY = Math.min(o.y + (top > 0 ? top - 0.35 : 2.6), fy + 3.4);
      const posts = [];
      for (const pp of [pl, pr]) {
        const g = groundBelow(pp.x, pp.y + 0.5, pp.z, 3);
        const h = beamY - g + 0.1;
        if (h < 1.5) continue;
        const post = new THREE.Mesh(postGeo, wood);
        post.scale.y = h;
        post.position.set(pp.x, g + h / 2 - 0.05, pp.z);
        post.rotation.y = Math.atan2(t.x, t.z) + (rnd() - 0.5) * 0.08;
        post.rotation.z = (rnd() - 0.5) * 0.05;
        post.castShadow = post.receiveShadow = true;
        scene.add(post);
        posts.push(post);
        colliders.push({ x: pp.x, z: pp.z, r: 0.2 });
      }
      if (posts.length === 2) {
        const beam = new THREE.Mesh(beamGeo, wood);
        beam.scale.x = pl.distanceTo(pr) + 0.4;
        beam.position.set((pl.x + pr.x) / 2, beamY, (pl.z + pr.z) / 2);
        beam.rotation.y = Math.atan2(-lat.z, lat.x);
        beam.castShadow = beam.receiveShadow = true;
        scene.add(beam);
        frames.push({ pos: beam.position.clone(), lat });
        if (frames.length % 2 === 0) addLantern(new THREE.Vector3(beam.position.x, beamY - 0.65, beam.position.z), frames.length % 4 === 0);
      }
    }
  }

  // Rails: from the hub through the east tunnel to the east chamber.
  const east = TUNNEL_CURVES.find((t) => t.rails);
  const railPts = [new THREE.Vector3(9, 0, 5), new THREE.Vector3(15, 0, 3.5), ...east.points.slice(1), new THREE.Vector3(76, 0, -24)];
  railPts.forEach((p) => { p.y = groundBelow(p.x, p.y + 3, p.z, 8) + 0.02; });
  const railCurve = new THREE.CatmullRomCurve3(railPts);
  const railLen = railCurve.getLength();
  const sleeperCount = Math.floor(railLen / 0.65);
  const railSegs = Math.floor(railLen / 0.8);
  const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(1.55, 0.09, 0.22), wood, sleeperCount);
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.09, 0.82), metalMaterial(), railSegs * 2);
  const dm = new THREE.Object3D();
  for (let i = 0; i < sleeperCount; i++) {
    const u = i / sleeperCount;
    const p = railCurve.getPointAt(u), t = railCurve.getTangentAt(u);
    const g = groundBelow(p.x, p.y + 1, p.z, 3);
    dm.position.set(p.x, g + 0.03, p.z);
    dm.rotation.set(0, Math.atan2(t.x, t.z) + (rnd() - 0.5) * 0.1, 0);
    dm.updateMatrix();
    sleepers.setMatrixAt(i, dm.matrix);
  }
  for (let i = 0; i < railSegs; i++) {
    const u = (i + 0.5) / railSegs;
    const p = railCurve.getPointAt(u), t = railCurve.getTangentAt(u);
    const lat = new THREE.Vector3().crossVectors(t, UP).normalize();
    for (let s = 0; s < 2; s++) {
      const q = p.clone().addScaledVector(lat, s ? 0.55 : -0.55);
      const g = groundBelow(q.x, q.y + 1, q.z, 3);
      dm.position.set(q.x, g + 0.11, q.z);
      dm.rotation.set(-Math.asin(Math.max(-1, Math.min(1, t.y))), Math.atan2(t.x, t.z), 0, 'YXZ');
      dm.updateMatrix();
      rails.setMatrixAt(i * 2 + s, dm.matrix);
    }
  }
  sleepers.receiveShadow = rails.receiveShadow = true;
  sleepers.castShadow = rails.castShadow = true;
  scene.add(sleepers, rails);

  const cart1 = buildMineCart(rnd);
  const cp = railCurve.getPointAt(0.03), ct = railCurve.getTangentAt(0.03);
  cart1.position.set(cp.x, groundBelow(cp.x, cp.y + 1, cp.z) , cp.z);
  cart1.rotation.y = Math.atan2(ct.x, ct.z);
  scene.add(cart1);
  colliders.push({ x: cp.x, z: cp.z, r: 1.0 });
  const cp2 = railCurve.getPointAt(0.97), ct2 = railCurve.getTangentAt(0.97);
  const cart2 = buildMineCart(rnd);
  cart2.position.set(cp2.x, groundBelow(cp2.x, cp2.y + 1, cp2.z), cp2.z);
  cart2.rotation.y = Math.atan2(ct2.x, ct2.z);
  cart2.rotation.z = 0.05;
  scene.add(cart2);
  colliders.push({ x: cp2.x, z: cp2.z, r: 1.0 });
  // Buffer stop at the hub end.
  const stop = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 0.3), wood);
  const sp = railCurve.getPointAt(0), st = railCurve.getTangentAt(0);
  stop.position.set(sp.x - st.x * 0.4, groundBelow(sp.x, sp.y + 1, sp.z) + 0.35, sp.z - st.z * 0.4);
  stop.rotation.y = Math.atan2(st.x, st.z);
  stop.castShadow = true;
  scene.add(stop);

  // Puddles in low spots along tunnels and the cavern.
  const pudMat = new THREE.MeshPhysicalMaterial({ color: 0x07090b, roughness: 0.03, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.88, envMapIntensity: 1.6 });
  const pudSpots = [];
  for (const tc of TUNNEL_CURVES) {
    if (tc.secret) continue;
    for (let u = 0.15; u < 0.95; u += 0.22 + rnd() * 0.1) {
      const p = tc.curve.getPointAt(u);
      p.x += (rnd() - 0.5) * 1.6; p.z += (rnd() - 0.5) * 1.6;
      pudSpots.push(p);
    }
  }
  pudSpots.push(new THREE.Vector3(-17, 0, 6), new THREE.Vector3(16, 0, -14), new THREE.Vector3(-6, 0, -68), new THREE.Vector3(2, 0, -76), new THREE.Vector3(70, 0, -18));
  for (const p of pudSpots) {
    const g = groundBelow(p.x, p.y + 3, p.z, 8);
    if (!Number.isFinite(g) || caveField(p.x, g + 0.5, p.z) < 0.6) continue;
    const r = 0.5 + rnd() * 0.9;
    const geo = new THREE.CircleGeometry(r, 28);
    const pos = geo.attributes.position;
    for (let i = 1; i < pos.count; i++) {
      const a = Math.atan2(pos.getY(i), pos.getX(i));
      const k = 1 + 0.25 * Math.sin(a * 3 + r * 7) + 0.12 * Math.sin(a * 7 + r);
      pos.setXY(i, pos.getX(i) * k, pos.getY(i) * (k * 0.75));
    }
    const m = new THREE.Mesh(geo, pudMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rnd() * 6;
    m.position.set(p.x, g + 0.035, p.z);
    m.receiveShadow = true;
    scene.add(m);
    const up = traceRay(new THREE.Vector3(p.x, g + 0.3, p.z), UP, 14);
    puddles.push({ pos: m.position.clone(), r, drip: up > 0 ? new THREE.Vector3(p.x, g + 0.3 + up - 0.05, p.z) : null, timer: rnd() * 3 });
  }

  // Scattered rubble along the floor.
  const rubbleGeo = new THREE.DodecahedronGeometry(0.2, 0);
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x5a524c, roughness: 0.95, flatShading: true });
  const rubble = new THREE.InstancedMesh(rubbleGeo, rubbleMat, 260);
  let ri = 0;
  for (const tc of TUNNEL_CURVES) {
    if (tc.secret) continue;
    for (let u = 0; u < 1 && ri < 260; u += 0.012) {
      const p = tc.curve.getPointAt(u);
      const t = tc.curve.getTangentAt(u);
      const lat = new THREE.Vector3().crossVectors(t, UP).normalize();
      const side = rnd() < 0.5 ? 1 : -1;
      const o = new THREE.Vector3(p.x, floorY(p.x, p.z) + 0.6, p.z);
      const d = traceRay(o, lat.clone().multiplyScalar(side), 5);
      if (d < 0) continue;
      const q = o.addScaledVector(lat, side * Math.max(0, d - 0.4 - rnd() * 0.5));
      const g = groundBelow(q.x, q.y + 1, q.z, 3);
      dm.position.set(q.x, g + 0.05, q.z);
      dm.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6);
      dm.scale.setScalar(0.4 + rnd() * 1.6);
      dm.updateMatrix();
      rubble.setMatrixAt(ri++, dm.matrix);
    }
  }
  rubble.count = ri;
  rubble.castShadow = rubble.receiveShadow = true;
  scene.add(rubble);

  // Lanterns in the chambers.
  for (const p of [[-4, -72], [70, -22], [-49, 30], [30, 32], [-12, 92], [14, 100], [0, 110], [-80, -6], [-100, -26], [48, -70], [58, -84]]) {
    const top = traceRay(new THREE.Vector3(p[0], floorY(p[0], p[1]) + 1.5, p[1]), UP, 10);
    addLantern(new THREE.Vector3(p[0], floorY(p[0], p[1]) + 1.5 + Math.min(top - 0.6, 3.2), p[1]), true);
  }

  return { lanterns, colliders, puddles, railCurve, addLantern };
}

export function buildMineCart(rnd = Math.random) {
  const g = new THREE.Group();
  const rust = rustMaterial();
  const plate = (w, h, d, x, y, z, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rust);
    m.position.set(x, y, z); m.rotation.set(rx, 0, rz);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  plate(0.95, 0.05, 1.3, 0, 0.42, 0);
  plate(0.05, 0.62, 1.4, -0.53, 0.72, 0, 0, -0.18);
  plate(0.05, 0.62, 1.4, 0.53, 0.72, 0, 0, 0.18);
  plate(1.2, 0.62, 0.05, 0, 0.72, 0.7, 0.12, 0);
  plate(1.2, 0.62, 0.05, 0, 0.72, -0.7, -0.12, 0);
  for (const z of [-0.45, 0.45]) for (const x of [-0.42, 0.42]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 16), metalMaterial());
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.2, z);
    w.castShadow = true;
    g.add(w);
  }
  const oreMat = makeCrystalMaterial({ color: '#7a6cff', color2: '#d9d2ff', glow: 0.6 });
  const lumpMat = new THREE.MeshStandardMaterial({ color: 0x4a4440, roughness: 0.9, flatShading: true });
  for (let i = 0; i < 9; i++) {
    const crystal = i % 3 === 0;
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 + rnd() * 0.1, 0), crystal ? oreMat : lumpMat);
    m.position.set((rnd() - 0.5) * 0.7, 0.95 + rnd() * 0.15, (rnd() - 0.5) * 1.0);
    m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

/** Dust motes that drift around the camera, wrapping inside a box. */
export class DustField {
  constructor(count) {
    this.count = count;
    this.range = 16;
    const pos = new Float32Array(count * 3);
    this.seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.range;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.range;
      this.seed[i] = Math.random() * 100;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uRange: { value: this.range }, tSprite: { value: softSprite() }, uScale: { value: 300 }, uBright: { value: 1 }, uColor: { value: new THREE.Color(1, 0.82, 0.6) } },
      vertexShader: `attribute float aSeed; uniform float uTime; uniform vec3 uCenter; uniform float uRange; uniform float uScale; varying float vA;
        void main(){
          vec3 p = position + vec3(sin(uTime*0.13 + aSeed)*1.5, -uTime*0.04 + sin(uTime*0.2+aSeed*2.0)*0.6, cos(uTime*0.11 + aSeed)*1.5);
          vec3 rel = mod(p - uCenter + uRange*0.5, uRange) - uRange*0.5;
          rel.y = mod(p.y - uCenter.y + 4.0, 8.0) - 4.0;
          vec4 mv = viewMatrix * vec4(uCenter + rel, 1.0);
          float d = length(rel);
          vA = (1.0 - smoothstep(uRange*0.3, uRange*0.5, d)) * (0.5 + 0.5*sin(uTime*2.0 + aSeed*5.0));
          gl_PointSize = (0.025 + fract(aSeed)*0.02) * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform sampler2D tSprite; uniform float uBright; uniform vec3 uColor; varying float vA;
        void main(){ vec4 t = texture2D(tSprite, gl_PointCoord); gl_FragColor = vec4(uColor*0.9*uBright, t.a*vA*0.55); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  update(t, center) {
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uCenter.value.copy(center);
  }
}

/** Drips from the ceiling into puddles, with ripples and a callback for sound. */
export class Drips {
  constructor(scene, puddles, particles, onDrip) {
    this.puddles = puddles.filter((p) => p.drip);
    this.particles = particles;
    this.onDrip = onDrip;
    this.drops = [];
    this.ripples = [];
    this.ringGeo = new THREE.RingGeometry(0.9, 1, 32);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x9fc6d8, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    this.scene = scene;
    const dropGeo = new THREE.SphereGeometry(0.018, 6, 6);
    dropGeo.scale(1, 1.8, 1);
    this.dropGeo = dropGeo;
    this.dropMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.9, 1.0) });
  }
  update(dt, playerPos) {
    for (const p of this.puddles) {
      p.timer -= dt;
      if (p.timer <= 0) {
        p.timer = 1.2 + Math.random() * 3.5;
        if (p.pos.distanceTo(playerPos) > 30) continue;
        const m = new THREE.Mesh(this.dropGeo, this.dropMat);
        m.position.copy(p.drip);
        this.scene.add(m);
        this.drops.push({ m, vy: 0, target: p });
      }
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.vy -= 9.8 * dt;
      d.m.position.y += d.vy * dt;
      if (d.m.position.y <= d.target.pos.y) {
        this.scene.remove(d.m);
        this.drops.splice(i, 1);
        const ring = new THREE.Mesh(this.ringGeo, this.ringMat.clone());
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(d.target.pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.2, 0.01, (Math.random() - 0.5) * 0.2));
        ring.scale.setScalar(0.02);
        this.scene.add(ring);
        this.ripples.push({ m: ring, t: 0 });
        this.particles.burst(d.target.pos, 5, { speed: 0.9, up: 0.9, gravity: 9.8, size: 0.03, life: 0.35, color: [0.6, 0.7, 0.8] });
        if (this.onDrip) this.onDrip(d.target.pos);
      }
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.t += dt;
      r.m.scale.setScalar(0.05 + r.t * 0.7);
      r.m.material.opacity = Math.max(0, 0.5 - r.t * 0.45);
      if (r.t > 1.1) { this.scene.remove(r.m); r.m.material.dispose(); this.ripples.splice(i, 1); }
    }
  }
}

/** Occasional pebbles falling from the ceiling near the player. */
export class Pebbles {
  constructor(debris, particles, onLand) {
    this.debris = debris;
    this.particles = particles;
    this.timer = 4;
    this.onLand = onLand;
  }
  update(dt, playerPos) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 5 + Math.random() * 9;
    const o = new THREE.Vector3(playerPos.x + (Math.random() - 0.5) * 14, playerPos.y + 1.5, playerPos.z + (Math.random() - 0.5) * 14);
    if (caveField(o.x, o.y, o.z) < 0.5) return;
    const up = traceRay(o, UP, 12);
    if (up < 0) return;
    const p = o.clone().addScaledVector(UP, up - 0.15);
    for (let i = 0; i < 1 + Math.floor(Math.random() * 3); i++) {
      this.debris.spawn(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3)), new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4), { scale: 0.04 + Math.random() * 0.05, life: 5 });
    }
    this.particles.burst(p, 8, { speed: 0.3, gravity: 1.2, size: 0.12, life: 2, color: [0.35, 0.32, 0.3], alpha: 0.35, grow: 2 });
  }
}

export { caveNormal };
