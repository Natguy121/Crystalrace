// Procedural pickaxe models. Each one returns { group, tip, head, update }.
// The group's origin is the grip; the handle runs up +Y and the head's picks
// point along ±Z.
import * as THREE from 'three';
import { woodMaps, metalMaps, scaleMaps, starfieldTexture, runeTexture, codeTexture, softSprite, sparkleSprite } from '../gfx/textures.js';
import { makeNoise } from '../gfx/noise.js';
import { makeCrystalMaterial } from '../world/crystals.js';
import { PICKAXES } from '../data/pickaxes.js';

const HANDLE = 0.78;

function headShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.36, -0.11);
  s.quadraticCurveTo(-0.16, 0.06, 0, 0.078);
  s.quadraticCurveTo(0.16, 0.06, 0.36, -0.11);
  s.quadraticCurveTo(0.15, 0.0, 0, -0.032);
  s.quadraticCurveTo(-0.15, 0.0, -0.36, -0.11);
  return s;
}

function headGeometry(curveSegments = 14, bevel = true) {
  const g = new THREE.ExtrudeGeometry(headShape(), {
    depth: 0.055, curveSegments, bevelEnabled: bevel, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2,
  });
  g.translate(0, 0, -0.0275);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/** Split the head into floating fragments for the Omega pickaxe. */
function fragmentGeometries(n = 7) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a0 = i / n, a1 = (i + 1) / n - 0.02;
    const s = new THREE.Shape();
    const top = (u) => [-0.36 + u * 0.72, 0.078 - Math.pow((u - 0.5) * 2, 2) * 0.19];
    const bot = (u) => [-0.36 + u * 0.72, -0.032 - Math.pow((u - 0.5) * 2, 2) * 0.078];
    const p0 = top(a0), p1 = top(a1), p2 = bot(a1), p3 = bot(a0);
    s.moveTo(p0[0], p0[1]); s.lineTo(p1[0], p1[1]); s.lineTo(p2[0], p2[1]); s.lineTo(p3[0], p3[1]); s.lineTo(p0[0], p0[1]);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false });
    g.translate(0, 0, -0.025);
    g.rotateY(Math.PI / 2);
    g.computeVertexNormals();
    parts.push({ g, center: new THREE.Vector3(0, (p0[1] + p3[1]) / 2, -((p0[0] + p1[0]) / 2)) });
  }
  return parts;
}

let woodTex = null, darkWoodTex = null;
function woodMat(dark = false, tint = 0xffffff) {
  if (!woodTex) woodTex = woodMaps(256, 3);
  if (!darkWoodTex) darkWoodTex = woodMaps(256, 6, [0.2, 0.12, 0.07]);
  const m = dark ? darkWoodTex : woodTex;
  return new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.82, color: tint });
}

function crackEmissiveTexture(seed = 5, color = [255, 120, 20]) {
  const n = makeNoise(seed);
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = 1 - Math.abs(n.tile2(x / size, y / size, 5, 3));
    const c = Math.pow(v, 14);
    const i = (y * size + x) * 4;
    data[i] = color[0] * c; data[i + 1] = color[1] * c; data[i + 2] = color[2] * c; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function engravingNormal() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = Math.sin(x * 0.4 + Math.sin(y * 0.15) * 4) * Math.sin(y * 0.4 + Math.sin(x * 0.12) * 4);
    const i = (y * size + x) * 4;
    data[i] = 128 + v * 50; data[i + 1] = 128 + Math.cos(x * 0.3) * 30; data[i + 2] = 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  t.needsUpdate = true;
  return t;
}

function galaxyMaterial(tint = new THREE.Color(0.8, 0.5, 1.4)) {
  return new THREE.ShaderMaterial({
    uniforms: { tStars: { value: starfieldTexture(512, 31, true) }, uTime: { value: 0 }, uTint: { value: tint } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec4 vClip;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vV = -mv.xyz; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; vClip = gl_Position; }`,
    fragmentShader: `uniform sampler2D tStars; uniform float uTime; uniform vec3 uTint; varying vec3 vN; varying vec3 vV; varying vec4 vClip;
      void main(){
        vec2 s = vClip.xy / vClip.w;
        vec3 a = texture2D(tStars, s * 0.6 + vec2(uTime * 0.02, uTime * 0.007)).rgb;
        vec3 b = texture2D(tStars, s * 1.3 - vec2(uTime * 0.035, 0.0)).rgb;
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5);
        vec3 col = a * 2.2 + b * 1.4 + uTint * f * 1.6;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function addSparkles(group, count, radius, color, y) {
  const sprites = [];
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkleSprite(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.setScalar(0.08);
    s.userData.phase = (i / count) * Math.PI * 2;
    s.userData.radius = radius;
    s.userData.y = y;
    group.add(s);
    sprites.push(s);
  }
  return sprites;
}

export function buildPickaxe(id, { transmission = true } = {}) {
  const group = new THREE.Group();
  const head = new THREE.Group();
  head.position.y = HANDLE;
  group.add(head);
  const tip = new THREE.Object3D();
  tip.position.set(0, -0.1, -0.36);
  head.add(tip);
  const updaters = [];
  const handleGeo = new THREE.CylinderGeometry(0.022, 0.027, HANDLE + 0.08, 12);
  handleGeo.translate(0, HANDLE / 2 - 0.02, 0);
  const addHandle = (mat) => { const h = new THREE.Mesh(handleGeo, mat); group.add(h); return h; };
  const addHead = (mat, geo = headGeometry()) => { const h = new THREE.Mesh(geo, mat); head.add(h); return h; };
  const collar = (mat, r = 0.04, h = 0.11) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), mat); c.position.y = HANDLE - 0.005; group.add(c); return c; };
  const wraps = (mat, from = 0.0, to = 0.22, n = 7) => {
    for (let i = 0; i < n; i++) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.007, 6, 14), mat);
      w.rotation.x = Math.PI / 2 + 0.25;
      w.position.y = from + ((to - from) * i) / (n - 1);
      group.add(w);
    }
  };

  switch (id) {
    case 'rusty': {
      const m = metalMaps(256, 8, 0.6);
      addHandle(woodMat(true, 0x9a8878));
      const metal = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.8, metalness: 0.6, color: 0x9a9089 });
      const h = addHead(metal);
      h.scale.set(1, 0.95, 0.94);
      collar(metal, 0.036);
      wraps(new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 1 }), 0.02, 0.16, 5);
      // A crack in the handle.
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.12, 0.05), new THREE.MeshBasicMaterial({ color: 0x0b0705 }));
      crack.position.set(0.024, 0.45, 0);
      group.add(crack);
      break;
    }
    case 'iron': {
      const m = metalMaps(256, 5, 0.0);
      addHandle(woodMat(false, 0xd8c8b8));
      const steel = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.28, metalness: 1, color: 0xd6dade });
      addHead(steel);
      collar(steel);
      wraps(new THREE.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.7 }), 0.0, 0.26, 9);
      break;
    }
    case 'golden': {
      const gold = new THREE.MeshStandardMaterial({ color: 0xffd27a, metalness: 1, roughness: 0.24, normalMap: engravingNormal(), normalScale: new THREE.Vector2(0.18, 0.18) });
      addHandle(woodMat(true, 0xaa8866));
      addHead(gold);
      collar(gold, 0.042, 0.13);
      for (const y of [0.05, 0.3, 0.55]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.025, 12), gold); b.position.y = y; group.add(b); }
      break;
    }
    case 'diamond': {
      const steel = new THREE.MeshStandardMaterial({ color: 0x30343a, metalness: 1, roughness: 0.3 });
      addHandle(steel);
      const geo = headGeometry(4, false);
      geo.computeVertexNormals();
      const mat = transmission
        ? new THREE.MeshPhysicalMaterial({ color: 0xe8fbff, metalness: 0, roughness: 0.02, transmission: 1, thickness: 0.25, ior: 2.42, dispersion: 6, iridescence: 0.4, flatShading: true, envMapIntensity: 2.4, specularIntensity: 1 })
        : makeCrystalMaterial({ color: '#bff4ff', color2: '#ffffff', glow: 0.7, ior: 2.4 });
      addHead(mat, geo);
      collar(steel, 0.04);
      const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.035), mat);
      pommel.position.y = -0.06;
      group.add(pommel);
      break;
    }
    case 'mythril': {
      const metal = new THREE.MeshStandardMaterial({ color: 0xa9c8ff, metalness: 1, roughness: 0.22, emissive: 0x0a1a40, emissiveIntensity: 0.6 });
      addHandle(woodMat(false, 0xf0f0ff));
      addHead(metal);
      collar(metal);
      wraps(new THREE.MeshStandardMaterial({ color: 0x2244aa, roughness: 0.6 }), 0.0, 0.24, 8);
      const rt = runeTexture(7, 6, '#7fd4ff');
      rt.repeat.set(1, 1);
      const runeMat = new THREE.MeshBasicMaterial({ map: rt, transparent: true, color: new THREE.Color(2.2, 3, 4), blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      for (const sx of [-1, 1]) {
        const r = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.06), runeMat);
        r.rotation.y = Math.PI / 2;
        r.position.set(sx * 0.042, 0.01, 0);
        head.add(r);
      }
      updaters.push((t) => { runeMat.color.setRGB(1.6 + Math.sin(t * 3) * 0.6, 2.4 + Math.sin(t * 3) * 0.6, 3.5); });
      break;
    }
    case 'dragonfire': {
      const sc = scaleMaps(256, 21);
      const emiss = crackEmissiveTexture(5);
      const mat = new THREE.MeshStandardMaterial({ color: 0x151012, map: sc.map, normalMap: sc.normalMap, metalness: 0.5, roughness: 0.38, emissive: 0xffffff, emissiveMap: emiss, emissiveIntensity: 2.4 });
      addHandle(new THREE.MeshStandardMaterial({ color: 0x1b1414, normalMap: sc.normalMap, roughness: 0.5, emissive: 0xffffff, emissiveMap: emiss, emissiveIntensity: 1.2 }));
      addHead(mat);
      collar(new THREE.MeshStandardMaterial({ color: 0x2a1a14, metalness: 0.8, roughness: 0.3 }), 0.042);
      for (const z of [-0.12, 0.12]) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.1, 6), mat);
        spike.position.set(0, 0.09, z);
        head.add(spike);
      }
      updaters.push((t) => { mat.emissiveIntensity = 2 + Math.sin(t * 4) * 0.6; emiss.offset.y = t * 0.05; });
      group.userData.embers = true;
      break;
    }
    case 'galaxy': {
      const gm = galaxyMaterial();
      addHandle(new THREE.MeshStandardMaterial({ color: 0x15122a, metalness: 0.9, roughness: 0.25 }));
      addHead(gm);
      collar(new THREE.MeshStandardMaterial({ color: 0xc0b0ff, metalness: 1, roughness: 0.2 }));
      wraps(new THREE.MeshStandardMaterial({ color: 0x2a1650, roughness: 0.5 }), 0.0, 0.24, 8);
      updaters.push((t) => { gm.uniforms.uTime.value = t; });
      break;
    }
    case 'omega': {
      const dark = new THREE.MeshStandardMaterial({ color: 0x0d0d12, metalness: 1, roughness: 0.12, emissive: 0x5a1aff, emissiveIntensity: 0.35 });
      addHandle(dark);
      const parts = fragmentGeometries(7);
      const frags = parts.map(({ g, center }, i) => {
        const m = new THREE.Mesh(g, dark);
        m.userData.c = center; m.userData.i = i;
        head.add(m);
        return m;
      });
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.5, 6) }));
      head.add(core);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.004, 6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1, 5) }));
      head.add(ring);
      updaters.push((t) => {
        frags.forEach((f) => {
          const k = 0.012 + 0.008 * Math.sin(t * 2 + f.userData.i);
          f.position.copy(f.userData.c).multiplyScalar(k * 4);
          f.position.y += Math.sin(t * 3 + f.userData.i * 1.3) * 0.006;
          f.rotation.x = Math.sin(t * 1.5 + f.userData.i) * 0.08;
        });
        ring.rotation.set(t * 1.3, t * 0.7, 0);
        dark.emissiveIntensity = 0.3 + 0.2 * Math.sin(t * 5);
      });
      break;
    }
    case 'celestial': {
      const wg = new THREE.MeshStandardMaterial({ color: 0xfff2d6, metalness: 1, roughness: 0.12, emissive: 0x403010, emissiveIntensity: 0.5 });
      addHandle(new THREE.MeshStandardMaterial({ color: 0xf8f4ec, metalness: 0.3, roughness: 0.35 }));
      addHead(wg);
      collar(new THREE.MeshStandardMaterial({ color: 0xffd27a, metalness: 1, roughness: 0.15 }), 0.044, 0.14);
      const stars = addSparkles(head, 5, 0.22, new THREE.Color(2.5, 2.2, 1.6), 0);
      updaters.push((t) => {
        stars.forEach((s) => {
          const a = s.userData.phase + t * 1.6;
          s.position.set(Math.sin(a * 1.3) * 0.06, Math.sin(a) * s.userData.radius * 0.5, Math.cos(a) * s.userData.radius);
          s.material.opacity = 0.6 + 0.4 * Math.sin(t * 6 + s.userData.phase * 3);
        });
      });
      group.userData.trail = new THREE.Color(0.4, 1.6, 1.1);
      break;
    }
    case 'reality': {
      const mirror = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.02, normalMap: crackNormal(), normalScale: new THREE.Vector2(1.2, 1.2), envMapIntensity: 2.5 });
      addHandle(new THREE.MeshStandardMaterial({ color: 0x1a1a1e, metalness: 0.8, roughness: 0.3 }));
      addHead(mirror);
      collar(mirror, 0.042);
      if (transmission) {
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 16), new THREE.MeshPhysicalMaterial({ transmission: 1, roughness: 0, thickness: 0.6, ior: 1.9, color: 0xffffff, transparent: true, opacity: 1, dispersion: 4 }));
        head.add(lens);
        updaters.push((t) => { lens.scale.set(1 + Math.sin(t * 2) * 0.08, 1 + Math.cos(t * 2.3) * 0.08, 1); });
      }
      break;
    }
    case 'developer': {
      const wire = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 3.5, 1.0), wireframe: true });
      const inner = new THREE.MeshBasicMaterial({ color: 0x001a08, transparent: true, opacity: 0.6 });
      const hgeo = headGeometry(6, false);
      addHead(inner, hgeo);
      addHead(wire, hgeo);
      const handle = new THREE.Mesh(handleGeo, wire);
      group.add(handle);
      const codeMat = new THREE.MeshBasicMaterial({ map: codeTexture(4), transparent: true, color: new THREE.Color(1.5, 2.5, 1.5), blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), codeMat);
      strip.position.y = 0.22;
      head.add(strip);
      const strip2 = strip.clone();
      strip2.rotation.y = Math.PI / 2;
      head.add(strip2);
      updaters.push((t) => { codeMat.map.offset.y = -t * 0.4; codeMat.opacity = 0.7 + 0.3 * Math.sin(t * 8); });
      break;
    }
    case 'infinity': {
      const gm = galaxyMaterial(new THREE.Color(1.6, 0.9, 0.4));
      addHandle(new THREE.MeshStandardMaterial({ color: 0x08080c, metalness: 1, roughness: 0.15, emissive: 0x201040, emissiveIntensity: 0.6 }));
      addHead(gm);
      collar(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.05 }), 0.045, 0.14);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.04, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5, 4) }));
      head.add(core);
      const rings = [0, 1, 2].map((i) => {
        const r = new THREE.Mesh(new THREE.TorusGeometry(0.16 + i * 0.05, 0.005, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(...[[3, 1.5, 0.5], [0.8, 1.5, 4], [3, 0.8, 3]][i]) }));
        head.add(r);
        return r;
      });
      const stars = addSparkles(head, 8, 0.3, new THREE.Color(2, 2, 3), 0);
      updaters.push((t) => {
        gm.uniforms.uTime.value = t * 2;
        rings.forEach((r, i) => r.rotation.set(t * (0.8 + i * 0.4), t * (0.5 - i * 0.3), t * 0.2 * i));
        stars.forEach((s) => {
          const a = s.userData.phase + t * 2.2;
          const rr = s.userData.radius * (0.6 + 0.4 * Math.sin(t + s.userData.phase));
          s.position.set(Math.sin(a * 0.7) * rr * 0.6, Math.sin(a) * rr, Math.cos(a) * rr);
        });
      });
      group.userData.trail = new THREE.Color(1.6, 0.9, 2.2);
      break;
    }
    case 'prism': {
      addHandle(new THREE.MeshStandardMaterial({ color: 0xf0f0ff, metalness: 1, roughness: 0.1 }));
      const pm = makeCrystalMaterial({ color: '#ff80ff', color2: '#80ffff', glow: 1.2, ior: 2.2, rainbow: 1 });
      const geo = headGeometry(4, false); geo.computeVertexNormals();
      addHead(pm, geo);
      collar(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.05 }), 0.045);
      const shards = [0, 1, 2, 3, 4].map((i) => { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.025), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(i / 5, 1, 0.6).multiplyScalar(3) })); head.add(m); return m; });
      updaters.push((t) => shards.forEach((m, i) => { const a = t * 1.5 + i * 1.256; m.position.set(Math.cos(a) * 0.2, Math.sin(a * 1.3) * 0.08, Math.sin(a) * 0.2); m.rotation.y = t * 3; }));
      group.userData.trail = new THREE.Color(2, 1, 2.4);
      break;
    }
    case 'solar': {
      addHandle(new THREE.MeshStandardMaterial({ color: 0x3a1a00, metalness: 1, roughness: 0.3, emissive: 0x802000, emissiveIntensity: 0.6 }));
      const sun = new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xff7000, emissiveIntensity: 2.2, roughness: 0.4 });
      addHead(sun);
      collar(new THREE.MeshStandardMaterial({ color: 0xffd060, metalness: 1, roughness: 0.15 }), 0.045, 0.14);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 5, 1.5) }));
      head.add(core);
      const flares = [0, 1, 2, 3, 4, 5].map((i) => { const f = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.12, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.5, 0.4) })); head.add(f); return f; });
      updaters.push((t) => { sun.emissiveIntensity = 2 + 0.6 * Math.sin(t * 5); flares.forEach((f, i) => { const a = i * 1.047 + t; f.position.set(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0); f.rotation.z = a - Math.PI / 2; f.scale.y = 0.7 + 0.5 * Math.abs(Math.sin(t * 4 + i)); }); });
      group.userData.trail = new THREE.Color(3, 1.4, 0.3);
      break;
    }
    case 'eternal': {
      addHandle(new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 1, roughness: 0.1 }));
      const white = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6, metalness: 0.3, roughness: 0.2 });
      const black = new THREE.MeshStandardMaterial({ color: 0x050505, metalness: 1, roughness: 0.05 });
      const h1 = addHead(white); h1.scale.set(1, 1, 0.5); h1.position.z = 0.012;
      const h2 = addHead(black); h2.scale.set(1, 1, 0.5); h2.position.z = -0.012;
      collar(new THREE.MeshStandardMaterial({ color: 0xc0a0ff, metalness: 1, roughness: 0.1 }), 0.045, 0.14);
      const rings = [0, 1].map((i) => { const r = new THREE.Mesh(new THREE.TorusGeometry(0.2 + i * 0.06, 0.006, 6, 64), new THREE.MeshBasicMaterial({ color: i ? new THREE.Color(3, 3, 3) : new THREE.Color(1.5, 0.8, 3) })); head.add(r); return r; });
      updaters.push((t) => rings.forEach((r, i) => r.rotation.set(t * (i ? -0.7 : 0.9), t * 0.4, 0)));
      group.userData.trail = new THREE.Color(2, 2, 2.6);
      break;
    }
    case 'skyforged': {
      const marble = new THREE.MeshStandardMaterial({ color: 0xf6f0e4, roughness: 0.25 });
      const gold = new THREE.MeshStandardMaterial({ color: 0xffcf5a, metalness: 1, roughness: 0.15, emissive: 0x403000, emissiveIntensity: 0.5 });
      addHandle(marble);
      addHead(marble);
      collar(gold, 0.045, 0.14);
      wraps(gold, 0.02, 0.3, 6);
      const feather = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0c0, emissiveIntensity: 0.4, side: THREE.DoubleSide });
      const wingsG = [-1, 1].map((s) => { const w = new THREE.Group(); for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.16 - i * 0.025), feather); f.position.set(s * (0.03 + i * 0.03), 0.04 + i * 0.01, 0); f.rotation.z = s * (0.5 + i * 0.25); w.add(f); } w.position.y = 0.05; head.add(w); return w; });
      updaters.push((t) => wingsG.forEach((w, i) => { w.rotation.y = (i ? -1 : 1) * Math.sin(t * 4) * 0.4; }));
      group.userData.trail = new THREE.Color(2.4, 2.1, 1.2);
      break;
    }
    case 'chrono': {
      const brass = new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 1, roughness: 0.25 });
      addHandle(new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.5 }));
      addHead(brass);
      collar(brass, 0.045, 0.14);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.1, 32), new THREE.MeshStandardMaterial({ color: 0xfff8e8, emissive: 0x80c0ff, emissiveIntensity: 0.4, side: THREE.DoubleSide }));
      face.position.set(0, 0.05, 0.04); head.add(face);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 8, 32), brass); rim.position.copy(face.position); head.add(rim);
      const hand = (len, w) => { const h = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.004), new THREE.MeshBasicMaterial({ color: 0x111111 })); h.geometry.translate(0, len / 2, 0); h.position.set(0, 0.05, 0.045); head.add(h); return h; };
      const hh = hand(0.06, 0.01), mh = hand(0.085, 0.006);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.004, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.6, 3) })); head.add(ring);
      updaters.push((t) => { mh.rotation.z = -t * 3; hh.rotation.z = -t * 0.25; ring.rotation.set(t, t * 0.6, 0); });
      group.userData.trail = new THREE.Color(0.8, 1.6, 3);
      break;
    }
    case 'omniverse': {
      const gm = galaxyMaterial(new THREE.Color(1.2, 0.6, 1.6));
      addHandle(new THREE.MeshStandardMaterial({ color: 0x0a0a12, metalness: 1, roughness: 0.1, emissive: 0x301050, emissiveIntensity: 0.8 }));
      const hm = addHead(gm);
      collar(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.05 }), 0.05, 0.15);
      const worlds = [0x40c0ff, 0xff6040, 0x60ff80, 0xffd040, 0xc060ff].map((c, i) => { const w = new THREE.Mesh(new THREE.SphereGeometry(0.025 + (i % 2) * 0.01, 12, 8), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.8 })); head.add(w); return w; });
      updaters.push((t) => { gm.uniforms.uTime.value = t * 2; worlds.forEach((w, i) => { const a = t * (0.8 + i * 0.3) + i * 1.3; const r = 0.18 + i * 0.03; w.position.set(Math.cos(a) * r, Math.sin(a * 0.7) * 0.06, Math.sin(a) * r); }); hm.rotation.y = Math.sin(t) * 0.05; });
      group.userData.trail = new THREE.Color(2, 1, 2.6);
      break;
    }
    default: {
      const def = PICKAXES.find((x) => x.id === id);
      if (!def || !def.base) return buildPickaxe('rusty');
      return derivedPickaxe(def, { transmission });
    }
  }
  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  const glowLevel = { rusty: 0, iron: 0, golden: 0.2, diamond: 0.5, mythril: 0.6, dragonfire: 0.9, galaxy: 0.9, omega: 1, celestial: 1, reality: 1, developer: 1, infinity: 1.4, prism: 1.4, solar: 1.6, eternal: 1.6, skyforged: 1.6, chrono: 1.6, omniverse: 1.8 }[id] || 0;
  if (glowLevel > 0.4) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(1, 0.9, 1).multiplyScalar(glowLevel * 0.25), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(0.7);
    head.add(halo);
  }
  return {
    group, head, tip, id,
    update(t, dt) { for (const u of updaters) u(t, dt); },
  };
}

function crackNormal() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(128,128,255)';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 14; i++) {
    g.strokeStyle = `rgb(${Math.random() < 0.5 ? 60 : 200},${Math.random() < 0.5 ? 60 : 200},230)`;
    g.lineWidth = 2;
    g.beginPath();
    let x = size / 2, y = size / 2;
    g.moveTo(x, y);
    const a = Math.random() * Math.PI * 2;
    for (let k = 0; k < 6; k++) { x += Math.cos(a + (Math.random() - 0.5)) * 25; y += Math.sin(a + (Math.random() - 0.5)) * 25; g.lineTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

/** A later pickaxe: an older model recoloured in `tint`, with orbiting gems and an aura. */
function derivedPickaxe(def, opts) {
  const p = buildPickaxe(def.base, opts);
  const col = new THREE.Color(def.tint);
  p.head.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.color) return;
    o.material = o.material.clone();
    o.material.color.lerp(col, 0.65);
    if (o.material.emissive) { o.material.emissive.copy(col); o.material.emissiveIntensity = 0.5; }
  });
  const gemMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.4) });
  const n = 3 + (def.index % 4);
  const gems = [];
  for (let i = 0; i < n; i++) { const g = new THREE.Mesh(new THREE.OctahedronGeometry(0.018), gemMat); p.head.add(g); gems.push(g); }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: col.clone().multiplyScalar(0.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(0.8); p.head.add(halo);
  p.group.userData.trail = col.clone().multiplyScalar(2.5);
  const base = p.update;
  p.update = (t, dt) => { base(t, dt); gems.forEach((g, i) => { const a = t * 1.6 + (i / n) * Math.PI * 2; g.position.set(Math.cos(a) * 0.22, Math.sin(a * 2) * 0.04, Math.sin(a) * 0.22); g.rotation.y = t * 3; }); halo.material.opacity = 0.7 + Math.sin(t * 3) * 0.2; };
  p.id = def.id;
  return p;
}
