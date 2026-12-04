// The race cavern and its track: a closed loop with banked turns, a crystal
// tunnel, a jump over a lava chasm, a narrow lava bridge, a hairpin with a
// mouse-sized shortcut, obstacles, boost crystals, a packed grandstand,
// stadium lights and a start gate with countdown lamps.
import * as THREE from 'three';
import { rockMaps, woodMaps, metalMaps, softSprite, textTexture } from '../gfx/textures.js';
import { seeded } from '../core/rng.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ROAD_W = 12;
export const BRIDGE_W = 7.5;

const CONTROL = [
  [0, 0, 0], [40, 0, 0], [80, 0, 2], [112, 0.5, 14], [128, 1.5, 40], [118, 2.5, 66], [96, 3.5, 78],
  [62, 4.5, 84], [30, 4.8, 82], [4, 4.2, 74], [-24, 3.2, 64], [-52, 2.4, 54], [-80, 1.6, 44],
  [-102, 0.8, 28], [-108, 0.2, 4], [-92, 0, -12], [-64, 0, -18], [-40, 0, -8], [-18, 0, -10],
];

/** Packed, raked sand for the racing surface: lighter than the cavern floor, with paw-worn grooves and edge lines. */
function roadTexture() {
  const W = 512, H = 1024;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const rnd = seeded(91);
  x.fillStyle = '#9a7c5a'; x.fillRect(0, 0, W, H);
  const img = x.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 34;
    img.data[i] += n; img.data[i + 1] += n * 0.9; img.data[i + 2] += n * 0.75;
  }
  x.putImageData(img, 0, 0);
  // Darker worn racing lanes.
  for (const lx of [0.3, 0.5, 0.7]) {
    const g = x.createLinearGradient((lx - 0.08) * W, 0, (lx + 0.08) * W, 0);
    g.addColorStop(0, 'rgba(60,40,25,0)'); g.addColorStop(0.5, 'rgba(60,40,25,0.28)'); g.addColorStop(1, 'rgba(60,40,25,0)');
    x.fillStyle = g; x.fillRect((lx - 0.08) * W, 0, 0.16 * W, H);
  }
  // Paw prints and scuffs.
  x.fillStyle = 'rgba(50,32,20,0.35)';
  for (let i = 0; i < 260; i++) { const px = (0.15 + rnd() * 0.7) * W, py = rnd() * H; x.beginPath(); x.ellipse(px, py, 3 + rnd() * 4, 5 + rnd() * 6, rnd() * 0.6 - 0.3, 0, Math.PI * 2); x.fill(); }
  // Painted edge lines.
  x.fillStyle = 'rgba(240,230,210,0.85)';
  x.fillRect(0.035 * W, 0, 0.018 * W, H);
  x.fillRect((1 - 0.053) * W, 0, 0.018 * W, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function lavaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
      void main(){
        vec2 p = vW.xz * 0.08;
        float f = fbm(p + vec2(uTime*0.05, uTime*0.03) + fbm(p*1.7 - uTime*0.04));
        float crust = smoothstep(0.45, 0.62, f);
        vec3 hot = mix(vec3(4.0,1.1,0.1), vec3(6.0,3.0,0.6), smoothstep(0.2,0.45,f));
        vec3 col = mix(hot, vec3(0.06,0.02,0.015), crust);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function beamMat(color, op = 0.12) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOp: { value: op } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uOp; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float e = pow(abs(dot(vN, vV)), 3.0); float a = e * vY * vY * uOp; gl_FragColor = vec4(uColor * a, a); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

export class Track {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.animated = [];
    this.lights = [];
    const pts = CONTROL.map(([x, y, z]) => V(x, y, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    this.length = this.curve.getLength();
    // Frames every metre with banking from curvature.
    const N = Math.ceil(this.length);
    this.N = N;
    this.step = this.length / N;
    const P = [], T = [];
    for (let i = 0; i < N; i++) { const u = i / N; P.push(this.curve.getPointAt(u)); T.push(this.curve.getTangentAt(u).normalize()); }
    const kappa = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = T[(i - 3 + N) % N], b = T[(i + 3) % N];
      const cr = V().crossVectors(a, b).y;
      kappa[i] = cr / (6 * this.step);
    }
    const bank = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let s = 0, w = 0;
      for (let k = -8; k <= 8; k++) { const ww = 1 - Math.abs(k) / 9; s += kappa[(i + k + N) % N] * ww; w += ww; }
      bank[i] = Math.max(-0.32, Math.min(0.32, (s / w) * 9));
    }
    this.frames = [];
    for (let i = 0; i < N; i++) {
      const t = T[i];
      const flatSide = V().crossVectors(t, V(0, 1, 0)).normalize();
      const flatUp = V().crossVectors(flatSide, t).normalize();
      // Positive curvature turns left; bank the road into the turn.
      const up = flatUp.clone().applyAxisAngle(t, -bank[i]);
      const side = V().crossVectors(t, up).normalize();
      this.frames.push({ p: P[i], t, up, side, bank: bank[i], kappa: kappa[i] });
    }
    // Feature positions along the lap (metres).
    const sOf = (idx) => { const c = pts[idx]; let best = 0, bd = Infinity; P.forEach((p, i) => { const d = p.distanceToSquared(c); if (d < bd) { bd = d; best = i; } }); return best * this.step; };
    this.sOf = sOf;
    this.tunnel = [sOf(6) + 2, sOf(8) - 2];
    this.jump = { start: sOf(9) - 2, lip: sOf(9) + 5, land: sOf(9) + 11, height: 1.8 };
    this.bridge = [sOf(10) + 10, sOf(12) + 4];
    this.shortcut = { from: sOf(13) - 4, to: sOf(15) + 4 };
    this.stands = [sOf(18) + 4 - this.length, sOf(1) + 22];
    this.widthAt = (s) => { const w = this.wrap(s); return w > this.bridge[0] - 4 && w < this.bridge[1] + 4 ? (w > this.bridge[0] && w < this.bridge[1] ? BRIDGE_W : ROAD_W - (ROAD_W - BRIDGE_W) * Math.min(1, Math.min(w - (this.bridge[0] - 4), this.bridge[1] + 4 - w) / 4)) : ROAD_W; };
    this.build();
  }

  wrap(s) { return ((s % this.length) + this.length) % this.length; }
  inRange(s, [a, b]) { const w = this.wrap(s), L = this.length; return (w >= a && w <= b) || (w - L >= a && w - L <= b) || (w + L >= a && w + L <= b); }

  /** Interpolated frame at distance s (any value; wraps). */
  frameAt(s, out = {}) {
    const w = this.wrap(s) / this.step;
    const i = Math.floor(w), k = w - i;
    const a = this.frames[i % this.N], b = this.frames[(i + 1) % this.N];
    out.p = (out.p || V()).lerpVectors(a.p, b.p, k);
    out.t = (out.t || V()).lerpVectors(a.t, b.t, k).normalize();
    out.up = (out.up || V()).lerpVectors(a.up, b.up, k).normalize();
    out.side = (out.side || V()).crossVectors(out.t, out.up).normalize();
    out.kappa = a.kappa + (b.kappa - a.kappa) * k;
    return out;
  }

  /** Ramp height above the base road (0 off the ramp), or -Infinity over the gap. */
  groundAt(s) {
    const w = this.wrap(s), j = this.jump;
    if (w >= j.start && w < j.lip) return j.height * Math.pow((w - j.start) / (j.lip - j.start), 1.6);
    if (w >= j.lip && w < j.land) return -Infinity;
    return 0;
  }

  rampSlope(s) {
    const w = this.wrap(s), j = this.jump;
    if (w >= j.start && w < j.lip) { const k = (w - j.start) / (j.lip - j.start); return (j.height * 1.6 * Math.pow(k, 0.6)) / (j.lip - j.start); }
    return 0;
  }

  point(s, x, y, out = V()) {
    const f = this.frameAt(s, this._f || (this._f = {}));
    return out.copy(f.p).addScaledVector(f.side, x).addScaledVector(f.up, y);
  }

  // ------------------------------------------------------------- build
  build() {
    const g = this.group;
    const rnd = seeded(77);
    const rock = rockMaps(512, 23, 'track');
    const rockMat = new THREE.MeshStandardMaterial({ map: rock.map, normalMap: rock.normalMap, roughnessMap: rock.ormMap, color: 0x8a7a6a, roughness: 1 });
    [rock.map, rock.normalMap, rock.ormMap].forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
    const dirt = rockMaps(512, 5, 'track');
    [dirt.map, dirt.normalMap, dirt.ormMap].forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
    const roadTex = roadTexture();
    const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, normalMap: dirt.normalMap, roughness: 0.92, normalScale: new THREE.Vector2(0.35, 0.35) });
    const wood = woodMaps(256, 8);
    [wood.map, wood.normalMap].forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
    const plankMat = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, color: 0xa08060, roughness: 0.85 });
    const woodMat = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, color: 0x7a5a3a, roughness: 0.85 });
    const metal = metalMaps(256, 4, 0.3);
    const metalMat = new THREE.MeshStandardMaterial({ map: metal.map, normalMap: metal.normalMap, color: 0x8a8a8a, metalness: 0.8, roughness: 0.45 });

    // Road ribbon, kerbs and embankment skirts.
    const road = { pos: [], uv: [], idx: [] };
    const plank = { pos: [], uv: [], idx: [] };
    const skirt = { pos: [], uv: [], idx: [] };
    const kerb = { pos: [], col: [], idx: [] };
    const N = this.N;
    const f = {};
    const pushQuad = (buf, a, b, c, d) => { buf.idx.push(a, b, c, b, d, c); };
    let prevRoad = -1, prevPlank = -1;
    for (let i = 0; i <= N; i++) {
      const s = i * this.step;
      this.frameAt(s, f);
      const w = this.widthAt(s) / 2;
      const gH = this.groundAt(s);
      const inGap = gH === -Infinity;
      const h = inGap ? 0 : gH;
      const onBridge = this.inRange(s, this.bridge);
      const L = f.p.clone().addScaledVector(f.side, -w).addScaledVector(f.up, h);
      const R = f.p.clone().addScaledVector(f.side, w).addScaledVector(f.up, h);
      const buf = onBridge ? plank : road;
      const base = buf.pos.length / 3;
      buf.pos.push(L.x, L.y, L.z, R.x, R.y, R.z);
      buf.uv.push(0, s / (onBridge ? 2 : 12), onBridge ? w / 1.5 : 1, s / (onBridge ? 2 : 12));
      const prev = onBridge ? prevPlank : prevRoad;
      if (prev >= 0 && !inGap && !(this.groundAt(s - this.step) === -Infinity)) pushQuad(buf, prev, prev + 1, base, base + 1);
      if (onBridge) { prevPlank = base; prevRoad = -1; } else { prevRoad = base; prevPlank = -1; }
      // Kerbs: alternating amber and dark blocks along both edges.
      if (!inGap) {
        const stripe = Math.floor(s / 3) % 2;
        const c = onBridge ? [0.35, 0.25, 0.15] : stripe ? [0.85, 0.55, 0.12] : [0.12, 0.1, 0.09];
        for (const sd of [-1, 1]) {
          const e0 = f.p.clone().addScaledVector(f.side, sd * w).addScaledVector(f.up, h);
          const e1 = e0.clone().addScaledVector(f.side, sd * 0.7).addScaledVector(f.up, 0.18);
          const kb = kerb.pos.length / 3;
          kerb.pos.push(e0.x, e0.y + 0.01, e0.z, e1.x, e1.y, e1.z);
          kerb.col.push(...c, ...c);
          if (i > 0 && this.groundAt(s - this.step) !== -Infinity) pushQuad(kerb, kb - 4, kb - 3, kb, kb + 1);
        }
        // Embankment down to the cavern floor (not on the bridge).
        for (const sd of [-1, 1]) {
          const top = f.p.clone().addScaledVector(f.side, sd * (w + 0.7)).addScaledVector(f.up, h + 0.18);
          const bot = top.clone().addScaledVector(f.side, sd * 3.5);
          bot.y = -3.2;
          const sb = skirt.pos.length / 3;
          skirt.pos.push(top.x, top.y, top.z, bot.x, bot.y, bot.z);
          skirt.uv.push(s / 6, 0, s / 6, 1);
          if (i > 0 && !onBridge && !this.inRange(s - this.step, this.bridge) && this.groundAt(s - this.step) !== -Infinity) pushQuad(skirt, sb - 4, sb - 3, sb, sb + 1);
        }
      } else {
        // Keep the kerb arrays in step so indices stay paired.
        for (let k = 0; k < 2; k++) { kerb.pos.push(0, 0, 0, 0, 0, 0); kerb.col.push(0, 0, 0, 0, 0, 0); skirt.pos.push(0, 0, 0, 0, 0, 0); skirt.uv.push(0, 0, 0, 0); }
      }
    }
    const mesh = (buf, mat, color = false) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
      if (buf.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
      if (color) geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
      geo.setIndex(buf.idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    mesh(road, roadMat);
    mesh(plank, plankMat);
    mesh(kerb, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), true);
    const sk = mesh(skirt, rockMat);
    sk.material.side = THREE.DoubleSide;

    // Cavern floor, walls and ceiling.
    const floor = new THREE.Mesh(new THREE.CircleGeometry(320, 64), rockMat.clone());
    floor.material.map = rock.map.clone(); floor.material.map.repeat.set(40, 40); floor.material.map.needsUpdate = true;
    floor.material.normalMap = rock.normalMap.clone(); floor.material.normalMap.repeat.set(40, 40); floor.material.normalMap.needsUpdate = true;
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -3.2;
    floor.receiveShadow = true;
    g.add(floor);
    const domeGeo = new THREE.SphereGeometry(300, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2);
    const dp = domeGeo.attributes.position;
    for (let i = 0; i < dp.count; i++) {
      const x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i);
      const n = 1 + 0.08 * Math.sin(x * 0.05) * Math.cos(z * 0.04) + 0.04 * Math.sin(y * 0.1 + x * 0.02);
      dp.setXYZ(i, x * n, y * 0.35 * n, z * n);
    }
    domeGeo.computeVertexNormals();
    const domeMat = rockMat.clone();
    domeMat.side = THREE.BackSide;
    domeMat.map = rock.map.clone(); domeMat.map.repeat.set(30, 8); domeMat.map.needsUpdate = true;
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = -4;
    g.add(dome);

    // Stalactites and glowing crystal clusters around the cavern.
    const stal = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), rockMat, 140);
    const dm = new THREE.Object3D();
    for (let i = 0; i < 140; i++) {
      const a = rnd() * Math.PI * 2, r = 40 + rnd() * 220;
      const x = 10 + Math.cos(a) * r, z = 30 + Math.sin(a) * r;
      const ceil = -4 + 0.35 * Math.sqrt(Math.max(0, 300 * 300 - x * x - z * z)) * 0.95;
      const len = 6 + rnd() * 22;
      dm.position.set(x, ceil - len / 2, z);
      dm.rotation.set(Math.PI, rnd() * 6, 0);
      dm.scale.set(1 + rnd() * 3, len, 1 + rnd() * 3);
      dm.updateMatrix();
      stal.setMatrixAt(i, dm.matrix);
    }
    g.add(stal);
    const crysGeo = new THREE.OctahedronGeometry(1, 0);
    crysGeo.scale(0.5, 2.2, 0.5);
    const crysMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.1 });
    const crysCount = 260;
    const crys = new THREE.InstancedMesh(crysGeo, crysMat, crysCount);
    const palette = [[0.3, 0.9, 1.6], [0.9, 0.3, 1.6], [0.3, 1.4, 0.6], [1.6, 0.6, 0.2], [0.4, 0.6, 1.8]];
    let ci = 0;
    const addCrystal = (pos, scale, tilt, col) => {
      if (ci >= crysCount) return;
      dm.position.copy(pos);
      dm.rotation.set(tilt.x, tilt.y, tilt.z);
      dm.scale.setScalar(scale);
      dm.updateMatrix();
      crys.setMatrixAt(ci, dm.matrix);
      crys.setColorAt(ci, new THREE.Color(col[0], col[1], col[2]));
      ci++;
    };
    for (let k = 0; k < 40; k++) {
      const a = rnd() * Math.PI * 2, r = 50 + rnd() * 150;
      const base = V(10 + Math.cos(a) * r, -3.2, 30 + Math.sin(a) * r);
      if (this.nearTrack(base, 16)) continue;
      const col = palette[Math.floor(rnd() * palette.length)];
      for (let j = 0; j < 4; j++) addCrystal(base.clone().add(V((rnd() - 0.5) * 3, 0, (rnd() - 0.5) * 3)), 0.8 + rnd() * 2.2, { x: (rnd() - 0.5) * 0.8, y: rnd() * 6, z: (rnd() - 0.5) * 0.8 }, col);
    }
    // Crystal tunnel: arches of crystals over the road.
    for (let s = this.tunnel[0]; s < this.tunnel[1]; s += 3.2) {
      this.frameAt(s, f);
      const col = palette[Math.floor(s / 7) % 2 ? 0 : 1];
      for (let k = 0; k < 9; k++) {
        const ang = (k / 8) * Math.PI;
        const dir = f.side.clone().multiplyScalar(Math.cos(ang)).addScaledVector(f.up, Math.sin(ang));
        const pos = f.p.clone().addScaledVector(dir, ROAD_W / 2 + 1.6 + rnd() * 0.8).addScaledVector(f.up, -0.4);
        dm.position.copy(pos);
        dm.quaternion.setFromUnitVectors(V(0, 1, 0), dir.clone().negate().add(V((rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.4)).normalize());
        dm.scale.setScalar(0.9 + rnd() * 1.3);
        dm.updateMatrix();
        if (ci < crysCount) { crys.setMatrixAt(ci, dm.matrix); crys.setColorAt(ci, new THREE.Color(col[0], col[1], col[2])); ci++; }
      }
    }
    crys.count = ci;
    g.add(crys);
    for (const s of [this.tunnel[0] + 8, (this.tunnel[0] + this.tunnel[1]) / 2, this.tunnel[1] - 8]) {
      const l = new THREE.PointLight(0x6ad8ff, 40, 30, 1.6);
      l.position.copy(this.point(s, 0, 5));
      g.add(l);
      this.lights.push(l);
    }

    // Lava under the bridge and in the jump chasm.
    const lava = lavaMaterial();
    this.animated.push((t) => { lava.uniforms.uTime.value = t; });
    const bridgeMid = this.point((this.bridge[0] + this.bridge[1]) / 2, 0, 0);
    const lake = new THREE.Mesh(new THREE.CircleGeometry(44, 48), lava);
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(bridgeMid.x, -3.0, bridgeMid.z);
    g.add(lake);
    const gapMid = this.point((this.jump.lip + this.jump.land) / 2, 0, 0);
    const chasm = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W + 6, this.jump.land - this.jump.lip + 1), lava);
    chasm.rotation.x = -Math.PI / 2;
    chasm.rotation.z = Math.atan2(this.frameAt(this.jump.lip).t.x, this.frameAt(this.jump.lip).t.z);
    chasm.position.set(gapMid.x, -3.0, gapMid.z);
    g.add(chasm);
    // Chasm walls so the gap reads as a drop.
    for (const sEnd of [this.jump.lip, this.jump.land]) {
      this.frameAt(sEnd, f);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 1.4, 1, 0.6), rockMat);
      const top = sEnd === this.jump.lip ? this.jump.height : 0;
      const hgt = top + f.p.y + 3.2;
      wall.scale.y = hgt;
      wall.position.copy(f.p).addScaledVector(f.up, top - hgt / 2);
      wall.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.side, f.up, f.t));
      wall.castShadow = wall.receiveShadow = true;
      g.add(wall);
    }
    for (const p of [bridgeMid.clone().add(V(0, -1.5, 0)), gapMid.clone().add(V(0, -1.6, 0))]) {
      const l = new THREE.PointLight(0xff5a18, 90, 60, 1.6);
      l.position.copy(p);
      g.add(l);
      this.lights.push(l);
    }
    // Bridge piers and rope rails.
    for (let s = this.bridge[0]; s <= this.bridge[1]; s += 7) {
      this.frameAt(s, f);
      for (const sd of [-1, 1]) {
        const top = f.p.clone().addScaledVector(f.side, sd * (BRIDGE_W / 2 + 0.35));
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, top.y + 3.4, 8), woodMat);
        pier.position.set(top.x, (top.y - 3.4) / 2 + 0.9, top.z);
        pier.castShadow = true;
        g.add(pier);
      }
    }
    const ropePts = [[], []];
    for (let s = this.bridge[0]; s <= this.bridge[1]; s += 1) {
      this.frameAt(s, f);
      const sag = Math.sin(((s - this.bridge[0]) % 7) / 7 * Math.PI) * 0.18;
      [-1, 1].forEach((sd, i) => ropePts[i].push(f.p.clone().addScaledVector(f.side, sd * (BRIDGE_W / 2 + 0.35)).add(V(0, 0.95 - sag, 0))));
    }
    for (const rp of ropePts) {
      const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rp), rp.length * 2, 0.035, 5), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.9 }));
      g.add(rope);
    }

    // Fence posts with rails and lanterns along the rest of the track.
    const postGeo = new THREE.BoxGeometry(0.16, 1.1, 0.16);
    const posts = new THREE.InstancedMesh(postGeo, woodMat, 400);
    let pi = 0;
    const lanternGeo = new THREE.SphereGeometry(0.13, 10, 8);
    const lanterns = new THREE.InstancedMesh(lanternGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.6, 1) }), 120);
    let li = 0;
    for (let s = 0; s < this.length; s += 4) {
      if (this.inRange(s, this.bridge) || this.groundAt(s) === -Infinity || this.inRange(s, this.tunnel)) continue;
      if (this.inRange(s, this.stands)) continue;
      this.frameAt(s, f);
      for (const sd of [-1, 1]) {
        const p = f.p.clone().addScaledVector(f.side, sd * (ROAD_W / 2 + 1.0)).addScaledVector(f.up, Math.max(0, this.groundAt(s)) + 0.55);
        dm.position.copy(p); dm.rotation.set(0, 0, 0); dm.scale.setScalar(1); dm.updateMatrix();
        if (pi < 400) posts.setMatrixAt(pi++, dm.matrix);
        if (Math.round(s) % 24 === 0 && li < 120) {
          dm.position.copy(p).add(V(0, 0.68, 0)); dm.updateMatrix();
          lanterns.setMatrixAt(li++, dm.matrix);
        }
      }
    }
    posts.count = pi; posts.castShadow = true;
    lanterns.count = li;
    g.add(posts, lanterns);
    const glow = new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(1.6, 0.8, 0.3), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    for (let i = 0; i < li; i += 2) {
      const m = new THREE.Matrix4(); lanterns.getMatrixAt(i, m);
      const sp = new THREE.Sprite(glow); sp.position.setFromMatrixPosition(m); sp.scale.setScalar(1.6); g.add(sp);
    }

    this.buildStands(rnd, woodMat, metalMat);
    this.buildGate(metalMat);
    this.buildLights(metalMat);
    this.buildObstacles(rnd, rockMat, woodMat);
    this.buildBoosts();
    this.buildShortcut(rockMat);
  }

  nearTrack(p, r) {
    for (let i = 0; i < this.N; i += 4) { const q = this.frames[i].p; if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < r * r) return true; }
    return false;
  }

  buildStands(rnd, woodMat, metalMat) {
    const g = this.group;
    const f = {};
    const rows = 6;
    const people = [];
    const stepMat = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.9 });
    for (let s = this.stands[0]; s < this.stands[1]; s += 2) {
      this.frameAt(s, f);
      const flatSide = V(f.side.x, 0, f.side.z).normalize();
      for (let r = 0; r < rows; r++) {
        const p = f.p.clone().addScaledVector(flatSide, -(ROAD_W / 2 + 3 + r * 1.3));
        const step = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.6 + r * 0.55, 1.3), stepMat);
        step.position.set(p.x, -3.2 + 2.9 + (0.6 + r * 0.55) / 2, p.z);
        step.rotation.y = Math.atan2(f.t.x, f.t.z);
        step.receiveShadow = true;
        g.add(step);
        for (const off of [-0.5, 0.5]) {
          if (rnd() < 0.12) continue;
          const pp = p.clone().addScaledVector(V(f.t.x, 0, f.t.z).normalize(), off);
          pp.y = -3.2 + 2.9 + 0.6 + r * 0.55;
          people.push({ p: pp, face: Math.atan2(flatSide.x, flatSide.z), phase: rnd() * 10, h: 0.85 + rnd() * 0.3, col: new THREE.Color().setHSL(rnd(), 0.5 + rnd() * 0.3, 0.35 + rnd() * 0.25) });
        }
      }
    }
    // Spectators: bodies, heads and waving arms as instances.
    const bodyGeo = new THREE.CapsuleGeometry(0.2, 0.5, 4, 8);
    const headGeo = new THREE.SphereGeometry(0.15, 10, 8);
    const armGeo = new THREE.CapsuleGeometry(0.05, 0.45, 3, 6);
    const n = people.length;
    const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), n);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), n);
    const arms = new THREE.InstancedMesh(armGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), n * 2);
    const skins = [0xf1c7a3, 0xd9a07a, 0xa86f4a, 0x6e4a32, 0xe8b894].map((c) => new THREE.Color(c));
    people.forEach((pp, i) => { bodies.setColorAt(i, pp.col); heads.setColorAt(i, skins[i % skins.length]); arms.setColorAt(i * 2, pp.col); arms.setColorAt(i * 2 + 1, pp.col); });
    g.add(bodies, heads, arms);
    this.crowd = { people, bodies, heads, arms, excite: 0.3 };
    const dm = new THREE.Object3D();
    this.animated.push((t) => {
      const ex = this.crowd.excite;
      people.forEach((pp, i) => {
        const jump = Math.max(0, Math.sin(t * (4 + ex * 6) + pp.phase)) * 0.25 * ex;
        dm.position.copy(pp.p).add(V(0, 0.45 * pp.h + jump, 0));
        dm.rotation.set(0, pp.face, 0);
        dm.scale.setScalar(pp.h);
        dm.updateMatrix();
        bodies.setMatrixAt(i, dm.matrix);
        dm.position.y += 0.55 * pp.h;
        dm.updateMatrix();
        heads.setMatrixAt(i, dm.matrix);
        for (const sd of [-1, 1]) {
          const wave = ex > 0.5 ? Math.sin(t * 8 + pp.phase + sd) * 0.4 + 2.6 : 0.25 + Math.sin(t * 2 + pp.phase) * 0.1;
          const ax = V(sd * 0.26 * pp.h, 0, 0).applyAxisAngle(V(0, 1, 0), pp.face);
          dm.position.copy(pp.p).add(V(0, 0.75 * pp.h + jump, 0)).add(ax);
          dm.rotation.set(0, pp.face, sd * wave, 'YXZ');
          dm.updateMatrix();
          arms.setMatrixAt(i * 2 + (sd > 0 ? 1 : 0), dm.matrix);
        }
      });
      bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = arms.instanceMatrix.needsUpdate = true;
    });
    // Roof and banners.
    const mid = (this.stands[0] + this.stands[1]) / 2;
    this.frameAt(mid, f);
    const flatSide = V(f.side.x, 0, f.side.z).normalize();
    const len = this.stands[1] - this.stands[0];
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, 10), metalMat);
    roof.position.copy(f.p).addScaledVector(flatSide, -(ROAD_W / 2 + 6.5));
    roof.position.y = 8.5;
    roof.rotation.y = Math.atan2(f.t.x, f.t.z) - Math.PI / 2;
    roof.castShadow = true;
    g.add(roof);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(26, 2.6), new THREE.MeshStandardMaterial({ map: textTexture('CRYSTAL CUP', { w: 1024, h: 104, font: '900 78px Cinzel, Georgia, serif', color: '#ffd36a', stroke: '#2a1600', bg: '#1a1410' }), emissive: 0xffffff, emissiveIntensity: 0.25, emissiveMap: null, roughness: 0.6, side: THREE.DoubleSide }));
    banner.position.copy(roof.position).addScaledVector(flatSide, 5.1).add(V(0, -1.4, 0));
    banner.lookAt(banner.position.clone().add(flatSide));
    g.add(banner);
  }

  buildGate(metalMat) {
    const g = this.group;
    const f = this.frameAt(0, {});
    const gate = new THREE.Group();
    gate.position.copy(f.p);
    gate.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.side, f.up, f.t));
    for (const sd of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8, 0.9), metalMat);
      pillar.position.set(sd * (ROAD_W / 2 + 1.4), 4, 0);
      pillar.castShadow = true;
      gate.add(pillar);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 3.8, 1.4, 0.8), metalMat);
    beam.position.y = 8;
    beam.castShadow = true;
    gate.add(beam);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.1), new THREE.MeshBasicMaterial({ map: textTexture('START  ·  FINISH', { w: 1024, h: 128, font: '800 84px Barlow Condensed, Arial, sans-serif', color: '#fff4d6', stroke: '#000', bg: '#141414' }) }));
    sign.position.set(0, 8, -0.42);
    sign.rotation.y = Math.PI;
    gate.add(sign);
    this.lamps = [];
    for (let i = 0; i < 4; i++) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.08, 0.02, 0.02) }));
      lamp.position.set((i - 1.5) * 1.1, 6.8, -0.45);
      gate.add(lamp);
      this.lamps.push(lamp);
    }
    g.add(gate);
    // Chequered line.
    const c = document.createElement('canvas'); c.width = 256; c.height = 32;
    const x = c.getContext('2d');
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#eee'; x.fillRect(i * 16, j * 16, 16, 16); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, 1.5), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    line.position.copy(f.p).addScaledVector(f.up, 0.03);
    line.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.side, f.t.clone().negate(), f.up));
    line.receiveShadow = true;
    g.add(line);
  }

  /** Countdown lamps: n lit red (0..3), or green for go. */
  setLamps(n, go = false) {
    this.lamps.forEach((l, i) => {
      if (go) l.material.color.setRGB(0.3, 6, 0.8);
      else if (i < n) l.material.color.setRGB(6, 0.5, 0.3);
      else l.material.color.setRGB(0.08, 0.02, 0.02);
    });
  }

  buildLights(metalMat) {
    const g = this.group;
    const f = {};
    const spots = [];
    for (const s of [this.stands[0] + 6, this.stands[1] - 6, this.sOf(4), this.sOf(11), this.sOf(14), this.sOf(16)]) {
      this.frameAt(s, f);
      const flatSide = V(f.side.x, 0, f.side.z).normalize();
      const base = f.p.clone().addScaledVector(flatSide, ROAD_W / 2 + 9);
      base.y = -3.2;
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 20, 8), metalMat);
      tower.position.copy(base).add(V(0, 10, 0));
      tower.castShadow = true;
      g.add(tower);
      const head = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.8, 0.5), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: new THREE.Color(1, 0.95, 0.85), emissiveIntensity: 3 }));
      head.position.copy(base).add(V(0, 20.5, 0));
      head.lookAt(f.p);
      g.add(head);
      const spot = new THREE.SpotLight(0xfff2dd, 900, 90, 0.55, 0.6, 1.6);
      spot.position.copy(head.position);
      spot.target.position.copy(f.p);
      g.add(spot, spot.target);
      spots.push(spot);
      const beamLen = head.position.distanceTo(f.p);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(beamLen * 0.38, beamLen, 48, 1, true), beamMat('#fff0d6', 0.035));
      beam.position.copy(head.position).lerp(f.p, 0.5);
      beam.quaternion.setFromUnitVectors(V(0, -1, 0), f.p.clone().sub(head.position).normalize());
      g.add(beam);
    }
    this.spots = spots;
  }

  buildObstacles(rnd, rockMat, woodMat) {
    const g = this.group;
    this.obstacles = [];
    const place = (s, x, kind) => {
      const f = this.frameAt(s, {});
      let mesh, r, h;
      if (kind === 'rock') {
        r = 0.9 + rnd() * 0.4; h = 1.2;
        const geo = new THREE.DodecahedronGeometry(r, 1);
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.85 + rnd() * 0.3), p.getY(i) * (0.6 + rnd() * 0.2), p.getZ(i) * (0.85 + rnd() * 0.3));
        geo.computeVertexNormals();
        mesh = new THREE.Mesh(geo, rockMat);
        mesh.position.copy(f.p).addScaledVector(f.side, x).addScaledVector(f.up, r * 0.35);
      } else {
        r = 1.6; h = 1.1;
        mesh = new THREE.Group();
        for (let k = -1; k <= 1; k++) {
          const crate = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 1.0), woodMat);
          crate.position.set(k * 1.05, 0.5, 0);
          crate.rotation.y = (rnd() - 0.5) * 0.3;
          crate.castShadow = true;
          mesh.add(crate);
        }
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 1.02), new THREE.MeshStandardMaterial({ color: 0xd8a020, roughness: 0.6 }));
        stripe.position.y = 0.75;
        mesh.add(stripe);
        mesh.position.copy(f.p).addScaledVector(f.side, x);
        mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.side, f.up, f.t));
      }
      mesh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.add(mesh);
      this.obstacles.push({ s, x, r, h, kind, mesh, broken: 0 });
    };
    const S = this.sOf;
    place(S(1) + 6, -2.5, 'rock');
    place(S(2) + 8, 3, 'barrier');
    place(S(4), -1.5, 'rock');
    place(S(5) - 6, 3.5, 'rock');
    place(S(7), 0, 'barrier');
    place(this.bridge[0] + 18, 1.6, 'rock');
    place(S(13) + 2, 2.8, 'barrier');
    place(S(14) + 8, -3, 'rock');
    place(S(16), 1, 'rock');
    place(S(17) + 6, -3.2, 'barrier');
    place(S(17) + 16, 3, 'rock');
  }

  buildBoosts() {
    const g = this.group;
    this.boosts = [];
    const geo = new THREE.OctahedronGeometry(0.42, 0);
    geo.scale(1, 1.6, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0x9ff0ff, emissive: new THREE.Color(0.4, 1.6, 2.4), emissiveIntensity: 1.5, roughness: 0.1, transparent: true, opacity: 0.9 });
    const halo = new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(0.4, 1.4, 2.4), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });
    const S = this.sOf;
    for (const s of [S(1) - 10, S(3), S(6) - 4, (this.tunnel[0] + this.tunnel[1]) / 2, S(11) - 3, S(14) - 2, S(17) - 3]) {
      const w = this.widthAt(s) / 2 - 1.6;
      for (const x of [-w * 0.66, 0, w * 0.66]) {
        const m = new THREE.Mesh(geo, mat);
        const sp = new THREE.Sprite(halo);
        sp.scale.setScalar(2.2);
        const grp = new THREE.Group();
        grp.add(m, sp);
        grp.position.copy(this.point(s, x, 1.1 + Math.max(0, this.groundAt(s))));
        g.add(grp);
        this.boosts.push({ s, x, mesh: grp, gone: 0 });
      }
    }
    this.animated.push((t, dt) => {
      for (const b of this.boosts) {
        b.mesh.children[0].rotation.y = t * 2 + b.s;
        b.mesh.position.y += Math.sin(t * 2.5 + b.s) * 0.003;
        if (b.gone > 0) { b.gone -= dt; b.mesh.visible = b.gone <= 0; }
      }
    });
  }

  buildShortcut(rockMat) {
    // A small burrow cutting across the hairpin, sized for a mouse.
    const g = this.group;
    const a = this.point(this.shortcut.from, ROAD_W / 2 + 1.5, 0);
    const b = this.point(this.shortcut.to, ROAD_W / 2 + 1.5, 0);
    for (const p of [a, b]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.5, 8, 16, Math.PI), rockMat);
      ring.position.copy(p).add(V(0, -0.1, 0));
      ring.lookAt(a.clone().lerp(b, 0.5).setY(ring.position.y));
      ring.castShadow = true;
      g.add(ring);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(1.0, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x050403 }));
      hole.position.copy(ring.position).add(V(0, 0.02, 0));
      hole.quaternion.copy(ring.quaternion);
      g.add(hole);
    }
  }

  update(t, dt) { for (const a of this.animated) a(t, dt); }
}
