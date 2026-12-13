// Big set pieces and atmosphere for each world, on top of the scenery in themes.js.
// Every world gets:
//  - a hero piece in the Great Cavern that matches its style,
//  - glowing falls (lava, ice, water, void, light...) pouring down cave walls,
//  - living air: thousands of particles that move the way the world feels
//    (embers rise, snow falls, fireflies wander, motes swirl, bubbles drift, sparkles twinkle),
//  - pulsing coloured lights.
// Colours come from the world itself, so all 36 worlds look different.
import * as THREE from 'three';
import { caveField, traceRay, findFloor, BOUNDS, GREAT, LAKE, SPIRE } from './cave.js';
import { softSprite } from '../gfx/textures.js';
import { seeded } from '../core/rng.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const hex = (n) => new THREE.Color(n);

// ------------------------------------------------------------ atmosphere
// Motion kinds for the particle shader.
const RISE = 0, FALL = 1, WANDER = 2, SWIRL = 3, BUBBLE = 4, TWINKLE = 5;

function atmosphere(rnd, count, kind, colA, colB, size) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4);
  const [x0, , z0] = BOUNDS.min, [x1, , z1] = BOUNDS.max;
  let n = 0;
  for (let t = 0; n < count && t < count * 12; t++) {
    const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
    const gy = findFloor(x, z);
    if (!Number.isFinite(gy)) continue;
    const y = gy + 0.3 + rnd() * 6;
    if (caveField(x, y, z) < 0.3) continue;
    pos.set([x, y, z], n * 3);
    seed.set([rnd(), rnd(), rnd(), rnd()], n * 4);
    n++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed.subarray(0, n * 4), 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: colA }, uB: { value: colB }, uSize: { value: size }, uMap: { value: softSprite() }, uKind: { value: kind } },
    vertexShader: `uniform float uT; uniform float uSize; uniform float uKind; attribute vec4 seed; varying vec3 vC; varying float vA; uniform vec3 uA; uniform vec3 uB;
      void main(){
        vec3 p = position; float s = seed.x * 100.0; float t = uT;
        float a = 1.0;
        if (uKind < 0.5) { float k = fract(seed.y + t * (0.05 + seed.z * 0.07)); p.y += k * 6.0; p.x += sin(s + t) * 0.4; p.z += cos(s * 1.3 + t) * 0.4; a = sin(k * 3.14159); }
        else if (uKind < 1.5) { float k = fract(seed.y + t * (0.04 + seed.z * 0.04)); p.y += 5.0 - k * 6.0; p.x += sin(s + t * 0.7) * 0.6; p.z += sin(s * 1.7 + t * 0.5) * 0.6; a = sin(k * 3.14159); }
        else if (uKind < 2.5) { p += vec3(sin(t * (0.3 + seed.z) + s), sin(t * 0.7 + s * 2.0) * 0.5, cos(t * (0.25 + seed.w) + s * 1.3)) * 1.5; a = 0.4 + 0.6 * pow(0.5 + 0.5 * sin(t * (2.0 + seed.w * 3.0) + s), 3.0); }
        else if (uKind < 3.5) { float r = 0.8 + seed.z * 1.5; float an = t * (0.4 + seed.w) + s; p += vec3(cos(an) * r, sin(t * 0.5 + s) * 0.8, sin(an) * r); a = 0.7; }
        else if (uKind < 4.5) { float k = fract(seed.y + t * (0.08 + seed.z * 0.06)); p.y += k * 5.0; p.x += sin(k * 12.0 + s) * 0.15; a = sin(k * 3.14159) * 0.8; }
        else { a = pow(0.5 + 0.5 * sin(t * (1.5 + seed.z * 3.0) + s), 6.0); p.y += sin(t * 0.3 + s) * 0.3; }
        vC = mix(uA, uB, seed.w); vA = a;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dz = max(0.1, -mv.z);
        gl_PointSize = min(48.0, uSize * (0.5 + seed.z) * 300.0 / dz);
        vA *= smoothstep(0.6, 2.0, dz); // fade out right in front of the eye
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: 'uniform sampler2D uMap; varying vec3 vC; varying float vA; void main(){ vec4 m = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vC * m.a * vA, 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return { obj: pts, tick: (t) => { mat.uniforms.uT.value = t; } };
}

// ---------------------------------------------------------------- falls
// A glowing curtain pouring down a wall: lava, water, ice, void or light.
function fallMaterial(colA, colB, speed = 1, frozen = false) {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: colA }, uB: { value: colB } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform float uT; uniform vec3 uA; uniform vec3 uB; varying vec2 vU;
      void main(){
        float flow = vU.y * 3.0 + uT * ${(frozen ? 0.04 : 0.9 * speed).toFixed(2)};
        float streak = 0.5 + 0.5 * sin(vU.x * 40.0 + sin(vU.x * 9.0) * 3.0) * sin(flow * 6.2832 + vU.x * 17.0);
        float edge = smoothstep(0.0, 0.18, vU.x) * smoothstep(1.0, 0.82, vU.x);
        float fade = smoothstep(0.0, 0.08, vU.y) * smoothstep(1.0, 0.9, vU.y);
        vec3 c = mix(uA, uB, streak) * (0.55 + streak * 0.9);
        gl_FragColor = vec4(c * edge * fade, edge * fade * 0.85);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
}

/** Find wall spots around a centre: returns { base, top, normal } facing inwards. */
function wallsAround(c, rnd, n) {
  const out = [];
  const gy = findFloor(c.x, c.z);
  if (!Number.isFinite(gy)) return out;
  for (let i = 0; i < n * 3 && out.length < n; i++) {
    const a = rnd() * Math.PI * 2;
    const dir = V(Math.cos(a), 0, Math.sin(a));
    const o = V(c.x, gy + 1.5, c.z);
    const d = traceRay(o, dir, 40);
    if (d < 4) continue;
    const base = o.clone().addScaledVector(dir, d - 0.6);
    const up = traceRay(base, UP, 20);
    if (up < 3) continue;
    out.push({ base: base.setY(gy - 0.1), h: up + 1.5 + 0.1, dir: dir.clone().negate() });
  }
  return out;
}

function addFalls(g, ticks, rnd, centre, n, colA, colB, opts = {}) {
  const mat = fallMaterial(colA, colB, opts.speed ?? 1, opts.frozen);
  ticks.push((t) => { mat.uniforms.uT.value = t; });
  for (const w of wallsAround(centre, rnd, n)) {
    const width = 1.6 + rnd() * 2.2;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, w.h, 1, 1), mat);
    m.position.copy(w.base).add(V(0, w.h / 2, 0));
    m.lookAt(m.position.clone().add(w.dir));
    g.add(m);
    // A glowing pool where it lands.
    const pool = new THREE.Mesh(new THREE.CircleGeometry(width * 0.9, 24), new THREE.MeshBasicMaterial({ color: colA.clone().multiplyScalar(0.8), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.copy(w.base).add(V(0, 0.15, 0)).addScaledVector(w.dir, width * 0.5);
    g.add(pool);
  }
}

// ------------------------------------------------------------ hero pieces
function heroEmber(g, ticks, rnd, c, gy, A, B, solid) {
  solid(c.x, gy, c.z, 4.6, 3.4);
  // A volcano vent: a molten pool, a rock cone and a towering column of fire.
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 5.5, 3.2, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a1610, roughness: 0.9, emissive: A, emissiveIntensity: 0.25, side: THREE.DoubleSide }));
  cone.position.set(c.x, gy + 1.5, c.z); g.add(cone);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uA: { value: A }, uB: { value: B } }, vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'uniform float uT; uniform vec3 uA; uniform vec3 uB; varying vec2 vP; void main(){ float n = sin(vP.x*5.0+uT*1.7)*sin(vP.y*4.0-uT*1.3)+sin(length(vP)*7.0-uT*3.0); gl_FragColor = vec4(mix(uA,uB,0.5+0.5*n)*2.2, 1.0); }' }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(c.x, gy + 3.05, c.z); g.add(pool);
  const fire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.4, 14, 24, 1, true), fallMaterial(A, B, 2.2));
  fire.position.set(c.x, gy + 10, c.z); fire.rotation.x = Math.PI; g.add(fire);
  const l = new THREE.PointLight(A, 30, 40, 1.3); l.position.set(c.x, gy + 5, c.z); g.add(l);
  ticks.push((t) => { pool.material.uniforms.uT.value = t; fire.material.uniforms.uT.value = t; l.intensity = 26 + Math.sin(t * 7) * 4 + Math.sin(t * 2.3) * 5; });
  // Floating lava rocks orbiting the vent.
  const rocks = [];
  for (let i = 0; i < 10; i++) { const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3 + rnd() * 0.4), new THREE.MeshStandardMaterial({ color: 0x1a0e08, emissive: A, emissiveIntensity: 0.8 })); g.add(r); rocks.push({ r, a: rnd() * 6.28, rad: 4 + rnd() * 3, y: 3 + rnd() * 5, s: 0.2 + rnd() * 0.3 }); }
  ticks.push((t) => { for (const o of rocks) { const a = o.a + t * o.s; o.r.position.set(c.x + Math.cos(a) * o.rad, gy + o.y + Math.sin(t + o.a) * 0.5, c.z + Math.sin(a) * o.rad); o.r.rotation.set(t * 0.5, t * 0.3, 0); } });
}

function heroFrost(g, ticks, rnd, c, gy, A, B, solid) {
  // Aurora curtains under the ceiling and a giant ice crystal on a frozen pond.
  const top = traceRay(V(c.x, gy + 1, c.z), UP, 30);
  const h = top > 0 ? top : 12;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: A }, uB: { value: B } },
    vertexShader: 'uniform float uT; varying vec2 vU; void main(){ vU = uv; vec3 p = position; p.z += sin(p.x*0.35 + uT*0.6)*1.6 + sin(p.x*0.9 - uT*0.4)*0.5; gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0); }',
    fragmentShader: 'uniform float uT; uniform vec3 uA; uniform vec3 uB; varying vec2 vU; void main(){ float f = smoothstep(0.0,0.4,vU.y)*smoothstep(1.0,0.7,vU.y); float s = 0.5+0.5*sin(vU.x*30.0+uT*1.5+sin(vU.x*7.0)*2.0); vec3 c = mix(uA,uB,vU.y)*(0.5+s); gl_FragColor = vec4(c*f*0.7, 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(36, 4, 80, 1), mat);
    m.position.set(c.x, gy + h - 2.5 - i * 0.8, c.z - 6 + i * 6); m.rotation.y = (rnd() - 0.5) * 0.6; g.add(m);
  }
  ticks.push((t) => { mat.uniforms.uT.value = t; });
  const pond = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.02, metalness: 0.3, emissive: A, emissiveIntensity: 0.25 }));
  pond.rotation.x = -Math.PI / 2; pond.position.set(c.x, gy + 0.06, c.z); g.add(pond);
  const ice = new THREE.MeshStandardMaterial({ color: 0xd8f0ff, roughness: 0.05, transparent: true, opacity: 0.8, emissive: A, emissiveIntensity: 0.6 });
  const big = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0), ice); big.scale.set(1, 2.4, 1); big.position.set(c.x, gy + 5.5, c.z); g.add(big);
  const l = new THREE.PointLight(A, 22, 35, 1.3); l.position.set(c.x, gy + 5, c.z); g.add(l);
  ticks.push((t) => { big.rotation.y = t * 0.25; big.position.y = gy + 5.5 + Math.sin(t * 0.8) * 0.4; });
}

function heroVerdant(g, ticks, rnd, c, gy, A, B, solid) {
  solid(c.x, gy, c.z, 1.5, 11);
  // The World Tree: a twisting trunk with glowing branches and fruit.
  const bark = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.85 });
  const trunkPts = []; for (let i = 0; i <= 8; i++) trunkPts.push(V(c.x + Math.sin(i * 0.8) * 0.8, gy + i * 1.3, c.z + Math.cos(i * 0.6) * 0.6));
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trunkPts), 40, 1.1, 12), bark); g.add(trunk);
  const glow = new THREE.MeshStandardMaterial({ color: A, emissive: A, emissiveIntensity: 1.2, roughness: 0.4 });
  const tipY = gy + 10.4;
  const fruits = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, r = 4 + rnd() * 2.5;
    const end = V(c.x + Math.cos(a) * r, tipY + rnd() * 2 - 0.5, c.z + Math.sin(a) * r);
    const curve = new THREE.QuadraticBezierCurve3(V(c.x, tipY - 1, c.z), V(c.x + Math.cos(a) * r * 0.4, tipY + 1.5, c.z + Math.sin(a) * r * 0.4), end);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.32, 8), bark));
    for (let k = 0; k < 5; k++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.18 + rnd() * 0.2, 12, 8), glow); f.position.copy(end).add(V((rnd() - 0.5) * 2.4, -rnd() * 1.4, (rnd() - 0.5) * 2.4)); g.add(f); fruits.push({ f, ph: rnd() * 6, y: f.position.y }); }
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 + rnd(), 1), new THREE.MeshStandardMaterial({ color: B, emissive: B, emissiveIntensity: 0.35, transparent: true, opacity: 0.75, flatShading: true }));
    leaves.position.copy(end).add(V(0, 0.6, 0)); g.add(leaves);
  }
  const l = new THREE.PointLight(A, 24, 35, 1.3); l.position.set(c.x, tipY, c.z); g.add(l);
  ticks.push((t) => { for (const o of fruits) { o.f.position.y = o.y + Math.sin(t * 1.4 + o.ph) * 0.08; } glow.emissiveIntensity = 1 + Math.sin(t * 1.5) * 0.3; });
  // Glowing roots across the floor.
  for (let i = 0; i < 7; i++) {
    const a = rnd() * 6.28, r = 6 + rnd() * 6;
    const curve = new THREE.CatmullRomCurve3([V(c.x, gy + 0.3, c.z), V(c.x + Math.cos(a + 0.3) * r * 0.5, gy + 0.2, c.z + Math.sin(a + 0.3) * r * 0.5), V(c.x + Math.cos(a) * r, gy, c.z + Math.sin(a) * r)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.22, 6), new THREE.MeshStandardMaterial({ color: 0x3a2a18, emissive: A, emissiveIntensity: 0.4 })));
  }
}

function heroVoid(g, ticks, rnd, c, gy, A, B, solid) {
  // A swirling portal stood on end, rings of floating islands and arcing lightning.
  const portal = new THREE.Mesh(new THREE.CircleGeometry(4.5, 64), new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: A }, uB: { value: B } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform float uT; uniform vec3 uA; uniform vec3 uB; varying vec2 vP; void main(){ float r = length(vP)/4.5; float a = atan(vP.y,vP.x); float sw = sin(a*5.0 + r*14.0 - uT*3.0); vec3 c = mix(uA,uB,0.5+0.5*sw)*(1.6 - r) ; c *= smoothstep(1.0,0.85,r); c += vec3(1.0)*smoothstep(0.12,0.0,r)*0.0; float hole = smoothstep(0.08,0.22,r); gl_FragColor = vec4(c*hole*1.6, 1.0); }',
    side: THREE.DoubleSide,
  }));
  portal.position.set(c.x, gy + 5.5, c.z); g.add(portal);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.22, 12, 80), new THREE.MeshStandardMaterial({ color: 0x10081a, emissive: A, emissiveIntensity: 1.4, metalness: 0.8, roughness: 0.3 }));
  rim.position.copy(portal.position); g.add(rim);
  const l = new THREE.PointLight(A, 30, 40, 1.3); l.position.copy(portal.position); g.add(l);
  const islands = [];
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x1a1024, roughness: 0.9, emissive: B, emissiveIntensity: 0.25, flatShading: true });
  for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(new THREE.ConeGeometry(0.6 + rnd() * 1.1, 1.4 + rnd() * 1.6, 6), rockMat); m.rotation.x = Math.PI; g.add(m); islands.push({ m, a: rnd() * 6.28, r: 7 + rnd() * 5, y: 2.5 + rnd() * 6, s: 0.05 + rnd() * 0.1 }); }
  // Lightning: a jagged line that flashes now and then.
  const boltGeo = new THREE.BufferGeometry(); boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
  const bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: B.clone().multiplyScalar(3), transparent: true, opacity: 0 })); g.add(bolt);
  let next = 2;
  ticks.push((t) => {
    portal.material.uniforms.uT.value = t; portal.rotation.y = Math.sin(t * 0.2) * 0.6; rim.rotation.copy(portal.rotation);
    for (const o of islands) { const a = o.a + t * o.s; o.m.position.set(c.x + Math.cos(a) * o.r, gy + o.y + Math.sin(t * 0.6 + o.a) * 0.6, c.z + Math.sin(a) * o.r); o.m.rotation.y = t * 0.2 + o.a; }
    if (t > next) {
      next = t + 2 + rnd() * 4;
      const o = islands[Math.floor(rnd() * islands.length)].m.position;
      const arr = boltGeo.attributes.position.array;
      for (let i = 0; i < 24; i++) { const k = i / 23; const p = portal.position.clone().lerp(o, k); if (i > 0 && i < 23) p.add(V((rnd() - 0.5) * 0.9, (rnd() - 0.5) * 0.9, (rnd() - 0.5) * 0.9)); arr.set([p.x, p.y, p.z], i * 3); }
      boltGeo.attributes.position.needsUpdate = true; bolt.material.opacity = 1; l.intensity = 70;
    }
    bolt.material.opacity *= 0.86; l.intensity += (30 - l.intensity) * 0.1;
  });
}

function heroAbyss(g, ticks, rnd, c, gy, A, B, solid) {
  solid(c.x, gy, c.z, 4.2, 2);
  // A giant open geode, and glowing jellyfish drifting through the air.
  const shell = new THREE.Mesh(new THREE.SphereGeometry(4, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0x3a3440, roughness: 0.95, side: THREE.DoubleSide, flatShading: true }));
  shell.rotation.x = Math.PI; shell.position.set(c.x, gy + 0.6, c.z); g.add(shell);
  const cmat = new THREE.MeshStandardMaterial({ color: A, emissive: A, emissiveIntensity: 1.0, roughness: 0.1, transparent: true, opacity: 0.9 });
  for (let i = 0; i < 40; i++) { const a = rnd() * 6.28, b = rnd() * 1.4; const p = V(Math.sin(b) * Math.cos(a), -Math.cos(b), Math.sin(b) * Math.sin(a)).multiplyScalar(3.6); const m = new THREE.Mesh(new THREE.ConeGeometry(0.2 + rnd() * 0.2, 0.8 + rnd() * 1.2, 6), cmat); m.position.set(c.x + p.x, gy + 0.6 + p.y, c.z + p.z); m.quaternion.setFromUnitVectors(UP, p.clone().negate().normalize()); g.add(m); }
  const l = new THREE.PointLight(A, 26, 30, 1.3); l.position.set(c.x, gy + 1.5, c.z); g.add(l);
  const jellies = [];
  const bellMat = new THREE.MeshStandardMaterial({ color: B, emissive: B, emissiveIntensity: 0.9, transparent: true, opacity: 0.6, side: THREE.DoubleSide });
  const tentMat = new THREE.LineBasicMaterial({ color: B.clone().multiplyScalar(2), transparent: true, opacity: 0.6 });
  for (let i = 0; i < 10; i++) {
    const j = new THREE.Group();
    j.add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), bellMat));
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.28; const geo = new THREE.BufferGeometry().setFromPoints([V(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4), V(Math.cos(a) * 0.3, -0.8, Math.sin(a) * 0.3), V(Math.cos(a) * 0.45, -1.6, Math.sin(a) * 0.45)]); j.add(new THREE.Line(geo, tentMat)); }
    const s = 0.6 + rnd() * 0.9; j.scale.setScalar(s);
    g.add(j); jellies.push({ j, a: rnd() * 6.28, r: 5 + rnd() * 10, y: 3 + rnd() * 6, ph: rnd() * 6, s: 0.03 + rnd() * 0.05 });
  }
  ticks.push((t) => { for (const o of jellies) { const a = o.a + t * o.s; const pulse = Math.sin(t * 2 + o.ph); o.j.position.set(c.x + Math.cos(a) * o.r, gy + o.y + Math.sin(t * 0.4 + o.ph) * 1.2, c.z + Math.sin(a) * o.r); o.j.scale.y = o.j.scale.x * (1 + pulse * 0.12); } l.intensity = 24 + Math.sin(t * 1.3) * 5; });
}

function heroSky(g, ticks, rnd, c, gy, A, B, solid) {
  // A floating golden temple ring over a sea of glowing cloud.
  const gold = new THREE.MeshStandardMaterial({ color: 0xffd27a, metalness: 1, roughness: 0.25, emissive: A, emissiveIntensity: 0.35 });
  const temple = new THREE.Group(); temple.position.set(c.x, gy + 4.5, c.z); g.add(temple);
  temple.add(new THREE.Mesh(new THREE.TorusGeometry(5, 0.3, 12, 96), gold));
  temple.children[0].rotation.x = Math.PI / 2;
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.28; const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 3, 10), new THREE.MeshStandardMaterial({ color: 0xfff6e8, roughness: 0.4 })); p.position.set(Math.cos(a) * 5, 1.5, Math.sin(a) * 5); temple.add(p); }
  const crown = new THREE.Mesh(new THREE.TorusGeometry(5, 0.18, 8, 96), gold); crown.rotation.x = Math.PI / 2; crown.position.y = 3; temple.add(crown);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: A.clone().multiplyScalar(2.5) })); orb.position.y = 1.5; temple.add(orb);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: A.clone().multiplyScalar(0.9), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(7); halo.position.y = 1.5; temple.add(halo);
  const l = new THREE.PointLight(A, 30, 40, 1.3); l.position.y = 1.5; temple.add(l);
  const cloud = new THREE.Mesh(new THREE.CircleGeometry(22, 64), new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: A }, uB: { value: B } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform float uT; uniform vec3 uA; uniform vec3 uB; varying vec2 vP; void main(){ float n = sin(vP.x*0.4+uT*0.2)*sin(vP.y*0.5-uT*0.15) + 0.5*sin(vP.x*1.1-uT*0.3+vP.y*0.7); float r = length(vP)/22.0; float a = smoothstep(1.0,0.6,r)*(0.35+0.25*n); gl_FragColor = vec4(mix(uB,vec3(1.0),0.5)*a*0.5, 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  cloud.rotation.x = -Math.PI / 2; cloud.position.set(c.x, gy + 0.4, c.z); g.add(cloud);
  ticks.push((t) => { temple.rotation.y = t * 0.08; temple.position.y = gy + 4.5 + Math.sin(t * 0.5) * 0.3; cloud.material.uniforms.uT.value = t; orb.scale.setScalar(1 + Math.sin(t * 2) * 0.06); });
}

const HEROES = [heroEmber, heroFrost, heroVerdant, heroVoid, heroAbyss, heroSky];
const AIR = [
  { kind: RISE, size: 0.12 }, // embers
  { kind: FALL, size: 0.1 }, // snow
  { kind: WANDER, size: 0.14 }, // fireflies
  { kind: SWIRL, size: 0.11 }, // void motes
  { kind: BUBBLE, size: 0.1 }, // bubbles
  { kind: TWINKLE, size: 0.13 }, // sparkles
];
const FALLS = [
  { a: 0xff5a10, b: 0xffc040, speed: 0.6 }, // lava
  { a: 0x9fdcff, b: 0xffffff, frozen: true }, // frozen falls
  { a: 0x40e0a0, b: 0xc0fff0, speed: 1.2 }, // glowing water
  { a: 0x9040ff, b: 0xff60e0, speed: 0.8 }, // void
  { a: 0x40e8ff, b: 0xa0a0ff, speed: 1 }, // crystal light
  { a: 0xffd070, b: 0xffffff, speed: 0.7 }, // liquid light
];

/**
 * Build the set pieces for a world. `style` 0-5 picks the kind, `world` gives
 * the colours. Returns { group, update(t), dispose() }.
 */
export function buildSpectacle(scene, style, world, { seed = style, quality = 1 } = {}) {
  const g = new THREE.Group();
  g.name = 'spectacle';
  const ticks = [];
  const colliders = [];
  const solid = (x, y, z, r, h) => colliders.push({ x, z, r, y0: y - 0.2, y1: y + h });
  const rnd = seeded(5000 + seed * 131);
  const A = hex(world.lantern), B = hex(world.hemi);
  const fall = FALLS[world.fall ?? style] || FALLS[0];
  // Later worlds mix their own colour into the falls.
  const fa = hex(fall.a).lerp(A, seed > 5 ? 0.6 : 0), fb = hex(fall.b).lerp(B, seed > 5 ? 0.4 : 0);

  const gy = findFloor(GREAT.x, GREAT.z);
  if (Number.isFinite(gy)) (HEROES[style] || HEROES[0])(g, ticks, rnd, V(GREAT.x, 0, GREAT.z), gy, A.clone(), B.clone(), solid);
  addFalls(g, ticks, rnd, V(GREAT.x, 0, GREAT.z), 5, fa, fb, fall);
  addFalls(g, ticks, rnd, V(LAKE.x, 0, LAKE.z), 3, fa, fb, fall);
  addFalls(g, ticks, rnd, V(SPIRE.x, 0, SPIRE.z), 2, fa, fb, fall);
  addFalls(g, ticks, rnd, V(0, 0, -3), 2, fa, fb, fall);

  const air = world.air !== undefined ? { kind: world.air, size: AIR[world.air].size } : AIR[style] || AIR[0];
  const atm = atmosphere(rnd, Math.round(2200 * quality), air.kind, A.clone().multiplyScalar(1.6), B.clone().multiplyScalar(1.4), air.size);
  g.add(atm.obj); ticks.push(atm.tick);

  scene.add(g);
  return {
    group: g,
    colliders,
    update(t) { for (const f of ticks) f(t); },
    dispose() {
      scene.remove(g);
      g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); });
    },
  };
}
