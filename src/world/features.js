// Live things to do around the mine: the day/night clock, weather events,
// creatures, the mine-cart ride, the crystal golem, the Spire Hall climb,
// fishing, treasure maps, the sunken temple, the Sky Rift, the Deep, secret
// rooms, lake reflections, glowing footprints, lantern light beams and
// collapsing rock.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { caveField, groundBelow, findFloor, traceRay, BOUNDS, LAKE, GREAT, SPIRE, RIFT, DEEP, SECRET_WALLS, SPAWN } from './cave.js';
import { buildMineCart } from './props.js';
import { makeCrystalMaterial } from './crystals.js';
import { input } from '../core/input.js';
import { seeded } from '../core/rng.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DAY_MS = 8 * 60 * 1000; // one full day and night
const GOLEM_EVERY = 20 * 60 * 1000;
const GOLEM_STAY = 4 * 60 * 1000;
const GOLEM_HP = 60;
const DAY_REFILL = 24 * 60 * 60 * 1000;
const PARKOUR_REFILL = 15 * 60 * 1000;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function label(text, color = '#ffe8b0', scale = 1) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = 'rgba(10,8,14,0.72)';
  c.beginPath(); c.roundRect(4, 14, 504, 100, 22); c.fill();
  c.strokeStyle = color; c.lineWidth = 4; c.stroke();
  c.fillStyle = color; c.font = 'bold 44px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(4 * scale, 1 * scale, 1);
  return s;
}

const FISH = [
  { name: 'Glowfin Minnow', w: 40, coins: 0.2, gems: 1 },
  { name: 'Cave Perch', w: 28, coins: 0.5, gems: 2 },
  { name: 'Crystal Carp', w: 16, coins: 1, gems: 5 },
  { name: 'Lantern Eel', w: 9, coins: 2, gems: 10 },
  { name: 'Prism Trout', w: 4.5, coins: 4, gems: 25 },
  { name: 'Golden Koi', w: 1.6, coins: 10, gems: 80 },
  { name: 'Abyssal Leviathan Fry', w: 0.4, coins: 30, gems: 250 },
  { name: 'Old Treasure Map', w: 0.5, map: true },
];

export function buildFeatures(ctx) {
  const { scene, camera, player, props, landmarks, sparks, smoke, rockDebris, audio, ui, state, quality: q } = ctx;
  const rnd = seeded(4242);
  const root = new THREE.Group();
  scene.add(root);
  const animated = [];
  const colliders = [];
  const platforms = [];
  const wallTargets = []; // meshes you can hit with the pickaxe
  const save = () => ctx.markDirty();
  const reward = (coins, gems, why) => {
    if (coins > 0) ctx.addCoins(coins);
    if (gems > 0) ctx.addGems(gems);
    save();
    ui.toast(`${why} ${coins > 0 ? `+<b class="gold">${ctx.formatBig(coins)}</b> coins` : ''}${coins > 0 && gems > 0 ? ', ' : ''}${gems > 0 ? `+${gems} 💎` : ''}`);
    audio.coins(8); audio.sparkle(12, 0.3);
  };
  const burstAt = (p, col = [3, 2.2, 0.6], n = 60) => sparks.burst(p, n, { speed: 2.6, up: 1.5, size: 0.07, life: 1.2, gravity: 3, drag: 1.2, color: () => col });
  const ground = (x, z, y) => { const g = y !== undefined ? groundBelow(x, y, z, 40) : findFloor(x, z); return Number.isFinite(g) ? g : 0; };

  // ------------------------------------------------------------ HUD
  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);font:600 13px system-ui,sans-serif;color:#fff;background:rgba(10,8,16,.55);padding:5px 12px;border-radius:14px;pointer-events:none;z-index:5;text-align:center;white-space:nowrap;text-shadow:0 1px 2px #000';
  document.getElementById('ui')?.appendChild(hud) || document.body.appendChild(hud);
  let hudText = '';
  const setHud = (t) => { if (t !== hudText) { hudText = t; hud.innerHTML = t; } };

  // ------------------------------------------------------------ 1. day and night
  const clock = { phase: 0, night: false, light: 1 };
  const updateClock = () => {
    clock.phase = (Date.now() % DAY_MS) / DAY_MS;
    clock.night = clock.phase >= 0.5;
    // 0..0.5 day, 0.5..1 night, with short dusk and dawn fades.
    const p = clock.phase;
    const dayness = p < 0.5 ? smooth(0, 0.04, p) * (1 - smooth(0.46, 0.5, p)) : 0;
    clock.day = Math.max(dayness, p > 0.96 ? smooth(0.96, 1, p) : 0);
    clock.light = 0.62 + 0.38 * clock.day;
  };
  updateClock();

  // ------------------------------------------------------------ 7. the Sky Rift
  const riftFloor = ground(RIFT.x, RIFT.z);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 16), new THREE.ShaderMaterial({
    uniforms: { uDay: { value: 1 }, uT: { value: 0 }, uTop: { value: new THREE.Color(0.18, 0.42, 0.95) }, uHor: { value: new THREE.Color(0.75, 0.85, 1.0) }, uNight: { value: new THREE.Color(0.05, 0.04, 0.14) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform float uDay, uT; uniform vec3 uTop, uHor, uNight; varying vec3 vD;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
      void main(){
        float y = max(vD.y, 0.0);
        vec3 day = mix(uHor, uTop, pow(y, 0.6));
        vec3 night = mix(uNight, uNight * 0.15, y);
        vec3 col = mix(night, day, uDay);
        vec3 g = floor(vD * 220.0);
        float s = step(0.996, h(g)) * (0.6 + 0.4 * sin(uT * 2.0 + h(g + 1.0) * 40.0));
        col += vec3(s) * (1.0 - uDay) * 1.6;
        // sun / moon
        vec3 sd = normalize(vec3(0.3, 0.9, 0.2));
        float d = max(dot(vD, sd), 0.0);
        col += mix(vec3(0.7,0.75,1.0) * pow(d, 900.0) * 2.0, vec3(1.6,1.3,0.8) * (pow(d, 400.0) * 6.0 + pow(d, 8.0) * 0.4), uDay);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  }));
  sky.position.set(RIFT.x, 40, RIFT.z);
  sky.renderOrder = -10;
  root.add(sky);
  const sun = new THREE.SpotLight(0xfff0d0, 0, 80, 0.55, 0.6, 0.6);
  sun.position.set(RIFT.x + 4, 44, RIFT.z + 2);
  sun.target.position.set(RIFT.x, riftFloor, RIFT.z);
  root.add(sun, sun.target);
  // Floating islands.
  const islandMat = new THREE.MeshStandardMaterial({ color: 0x5a5048, roughness: 0.95, flatShading: true });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x4f8a3a, roughness: 0.9, flatShading: true });
  const islands = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const r = 1.6 + rnd() * 2.2;
    const rock = new THREE.Mesh(new THREE.ConeGeometry(r, r * 1.8, 7), islandMat);
    rock.rotation.x = Math.PI; rock.position.y = -r * 0.9;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r, 0.35, 7), grassMat);
    g.add(rock, top);
    const cm = makeCrystalMaterial({ color: ['#7af0ff', '#ff8af0', '#ffe070'][i % 3], color2: '#ffffff', glow: 1.2 });
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.25 + rnd() * 0.3, 0), cm);
      c.scale.y = 2.2; c.position.set((rnd() - 0.5) * r, 0.5, (rnd() - 0.5) * r);
      g.add(c);
    }
    const a = (i / 6) * Math.PI * 2, d = 7 + rnd() * 7;
    g.position.set(RIFT.x + Math.cos(a) * d, riftFloor + 12 + rnd() * 14, RIFT.z + Math.sin(a) * d);
    islands.push({ g, y: g.position.y, ph: rnd() * 6 });
    root.add(g);
  }
  animated.push((t) => { for (const s of islands) { s.g.position.y = s.y + Math.sin(t * 0.4 + s.ph) * 0.6; s.g.rotation.y = t * 0.03 + s.ph; } });
  // The little volcano.
  const vx = RIFT.x - 9, vz = RIFT.z + 6, vy = ground(vx, vz);
  {
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 5.5, 6, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0x2e2622, roughness: 0.9, flatShading: true, side: THREE.DoubleSide }));
    cone.position.set(vx, vy + 3, vz);
    const lava = new THREE.Mesh(new THREE.CircleGeometry(1.35, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.1, 0.25) }));
    lava.rotation.x = -Math.PI / 2; lava.position.set(vx, vy + 5.6, vz);
    const glow = new THREE.PointLight(0xff6020, 10, 18, 1.5);
    glow.position.set(vx, vy + 7, vz);
    root.add(cone, lava, glow);
    colliders.push({ x: vx, z: vz, r: 4.2 });
    let acc = 0;
    animated.push((t, dt) => {
      glow.intensity = 9 + Math.sin(t * 3) * 2 + Math.sin(t * 7.3) * 1.2;
      acc += dt;
      if (acc > 0.12 && camera.position.distanceTo(glow.position) < 60) {
        acc = 0;
        sparks.emit(vx + (Math.random() - 0.5), vy + 5.8, vz + (Math.random() - 0.5), (Math.random() - 0.5) * 1.5, 3 + Math.random() * 3, (Math.random() - 0.5) * 1.5, { color: [3, 1.0, 0.2], size: 0.08, life: 2, gravity: 2.5 });
      }
    });
  }
  const riftSign = label('☀ Sky Rift', '#9fe0ff');
  riftSign.position.set(RIFT.x, riftFloor + 4, RIFT.z + 12);
  root.add(riftSign);

  // ------------------------------------------------------------ 8. The Deep
  const deepSigns = [];
  for (const d of DEEP) {
    const gy = ground(d.x, d.z);
    const s = label(`The Deep ${d.level}: luck ×${2 ** d.level}`, ['#80ffb0', '#60c0ff', '#ff70ff'][d.level - 1]);
    s.position.set(d.x, gy + 3.6, d.z);
    root.add(s);
    const l = new THREE.PointLight([0x40ff90, 0x40a0ff, 0xff40ff][d.level - 1], 8, 20, 1.4);
    l.position.set(d.x, gy + 2.5, d.z);
    root.add(l);
    deepSigns.push(s);
  }
  const depthMult = (o) => {
    if (!o || o.x < 12 || o.z < 15) return 1;
    return o.y < -26 ? 8 : o.y < -16 ? 4 : o.y < -6 ? 2 : 1;
  };

  // ------------------------------------------------------------ 5. secret rooms
  const crackTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const c = cv.getContext('2d');
    c.fillStyle = '#000'; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#fff'; c.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      c.beginPath(); let x = Math.random() * 256, y = Math.random() * 256; c.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; c.lineTo(x, y); }
      c.stroke();
    }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  })();
  const secrets = SECRET_WALLS.map((w, i) => {
    const gy = ground(w.x, w.z);
    const mat = new THREE.MeshStandardMaterial({ color: 0x5a524c, roughness: 0.95, flatShading: true, emissive: new THREE.Color(1, 0.55, 0.2), emissiveMap: crackTex, emissiveIntensity: 0.7 });
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6, 1), mat);
    m.position.set(w.x, gy + 1.6, w.z);
    m.scale.set(1, 1.05, 1);
    root.add(m);
    const col = { x: w.x, z: w.z, r: 2.55 };
    colliders.push(col);
    const [rx, rz] = w.room;
    const ry = ground(rx, rz);
    const chest = buildChest(0x6a3cff);
    chest.position.set(rx, ry, rz);
    root.add(chest);
    const light = new THREE.PointLight(0x9a70ff, 7, 12, 1.5);
    light.position.set(rx, ry + 2.5, rz);
    root.add(light);
    colliders.push({ x: rx, z: rz, r: 0.7 });
    const s = { i, m, mat, col, hits: 0, broken: false, chest, chestPos: V(rx, ry, rz), lid: chest.userData.lid };
    m.userData.secret = s;
    wallTargets.push(m);
    return s;
  });
  const breakWall = (s, quiet = false) => {
    s.broken = true;
    s.m.visible = false;
    s.col.r = 0;
    const k = wallTargets.indexOf(s.m); if (k >= 0) wallTargets.splice(k, 1);
    if (quiet) return;
    state.secrets = state.secrets || {}; state.secrets[s.i] = true; save();
    const p = s.m.position;
    for (let i = 0; i < 26; i++) rockDebris.spawn(p.clone().add(V((Math.random() - 0.5) * 3, (Math.random() - 0.3) * 3, (Math.random() - 0.5) * 3)), V((Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6), { scale: 0.08 + Math.random() * 0.14, life: 5 });
    smoke.burst(p, 40, { speed: 2, size: 1.2, life: 2.5, grow: 2, drag: 1.5, color: [0.5, 0.47, 0.44], alpha: 0.5 });
    audio.boom(0.8, 45); audio.rumble(1.5, 0.5);
    player.addShake(0.9);
    ui.toast(`<b>You broke through to a secret room!</b> (${Object.keys(state.secrets).length} / ${secrets.length} found)`);
  };

  function buildChest(color = 0x8a5a2a) {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc040, roughness: 0.3, metalness: 1, emissive: 0x402800 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.6, 0.75), wood); base.position.y = 0.3;
    const lid = new THREE.Group(); lid.position.set(0, 0.6, -0.375);
    const lidM = new THREE.Mesh(new THREE.CylinderGeometry(0.375, 0.375, 1.1, 12, 1, false, 0, Math.PI), wood);
    lidM.rotation.z = Math.PI / 2; lidM.position.z = 0.375;
    lid.add(lidM);
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.08, 0.79), gold); band.position.y = 0.58;
    g.add(base, lid, band);
    g.userData.lid = lid;
    return g;
  }

  // ------------------------------------------------------------ 6. sunken temple + water
  const lakeBottom = ground(LAKE.x, LAKE.z, LAKE.y);
  player.waterAt = (x, z) => (Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.15) < LAKE.r - 0.2 ? LAKE.y : NaN);
  const temple = { chestPos: V(LAKE.x, lakeBottom, LAKE.z) };
  {
    const stone = new THREE.MeshStandardMaterial({ color: 0x6f7c80, roughness: 0.8, emissive: 0x062030 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, x = LAKE.x + Math.cos(a) * 4.5, z = LAKE.z + Math.sin(a) * 4.5;
      const gy = ground(x, z, LAKE.y);
      const h = i % 3 === 1 ? 1.4 : 3.2 + rnd();
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, h, 10), stone);
      c.position.set(x, gy + h / 2 - 0.1, z);
      if (i % 3 === 1) c.rotation.z = 0.3;
      root.add(c);
      colliders.push({ x, z, r: 0.45, y0: gy - 1, y1: gy + h });
    }
    const altar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.9, 0.5, 8), stone);
    altar.position.set(LAKE.x, lakeBottom + 0.25, LAKE.z);
    root.add(altar);
    const ch = buildChest(0x206080);
    ch.position.set(LAKE.x, lakeBottom + 0.5, LAKE.z);
    root.add(ch);
    temple.chestPos.y = lakeBottom + 0.5;
    temple.lid = ch.userData.lid;
    platforms.push({ x: LAKE.x, y: lakeBottom + 0.5, z: LAKE.z, r: 1.7 });
    const l = new THREE.PointLight(0x40c0ff, 10, 14, 1.4);
    l.position.set(LAKE.x, lakeBottom + 2.5, LAKE.z);
    root.add(l);
  }
  // 13. Reflections on the lake (needs a strong graphics preset).
  let reflector = null;
  if (q.transmission && landmarks.lakeWater) {
    reflector = new Reflector(new THREE.CircleGeometry(LAKE.r, 48), { textureWidth: 512, textureHeight: 512, color: 0x88aabb, clipBias: 0.01 });
    reflector.rotation.x = -Math.PI / 2;
    reflector.scale.y = 1 / 1.15;
    reflector.position.set(LAKE.x, LAKE.y - 0.03, LAKE.z);
    root.add(reflector);
    landmarks.lakeWater.material.uniforms.uAlpha.value = 0.55;
  }

  // ------------------------------------------------------------ 3. creatures: bats
  const batGeo = new THREE.BufferGeometry();
  batGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.12, 0, 0, 0.12, -0.45, 0.05, 0, 0, 0, -0.12, 0.45, 0.05, 0, 0, 0, 0.12], 3));
  batGeo.computeVertexNormals();
  const flocks = [
    { c: V(GREAT.x, 0, GREAT.z), n: 16 }, { c: V(SPIRE.x, 0, SPIRE.z), n: 12 }, { c: V(RIFT.x, 0, RIFT.z), n: 14 }, { c: V(0, 0, -3), n: 8 },
  ];
  const batCount = flocks.reduce((a, f) => a + f.n, 0);
  const bats = new THREE.InstancedMesh(batGeo, new THREE.MeshBasicMaterial({ color: 0x141018, side: THREE.DoubleSide }), batCount);
  bats.frustumCulled = false;
  root.add(bats);
  const batList = [];
  for (const f of flocks) {
    f.c.y = ground(f.c.x, f.c.z) + 6;
    f.scare = 0;
    for (let i = 0; i < f.n; i++) batList.push({ f, a: rnd() * 6.28, r: 2 + rnd() * 5, h: rnd() * 3, sp: 0.6 + rnd() * 0.6, ph: rnd() * 10 });
  }
  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = V(), ps = V(), eul = new THREE.Euler();
  animated.push((t, dt) => {
    for (const f of flocks) {
      const near = player.pos.distanceTo(f.c) < 11;
      if (near && f.scare < 0.2) audio.chime(26 + Math.random() * 6, 0.03);
      f.scare = Math.max(0, Math.min(1, f.scare + (near ? dt * 2 : -dt * 0.3)));
    }
    batList.forEach((b, i) => {
      const k = b.f.scare;
      b.a += dt * b.sp * (1 + k * 2.5);
      const r = b.r * (1 + k * 1.6);
      ps.set(b.f.c.x + Math.cos(b.a) * r, b.f.c.y + b.h + Math.sin(t * 2 + b.ph) * 0.6 + k * 4, b.f.c.z + Math.sin(b.a) * r);
      eul.set(0, -b.a, Math.sin(t * 3 + b.ph) * 0.3);
      qt.setFromEuler(eul);
      const flap = 0.35 + Math.abs(Math.sin(t * (14 + k * 10) + b.ph)) * 0.9;
      sc.set(flap, 1, 1);
      bats.setMatrixAt(i, m4.compose(ps, qt, sc));
    });
    bats.instanceMatrix.needsUpdate = true;
  });

  // Lake fish.
  const fishN = 18;
  const fish = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6).scale(1, 0.6, 2.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.2, 2.4) }), fishN);
  fish.frustumCulled = false;
  root.add(fish);
  const fishList = Array.from({ length: fishN }, () => ({ a: rnd() * 6.28, r: 2 + rnd() * (LAKE.r - 4), d: 1.2 + rnd() * 4.5, sp: (rnd() < 0.5 ? -1 : 1) * (0.2 + rnd() * 0.3) }));
  animated.push((t, dt) => {
    fishList.forEach((f, i) => {
      const fx = LAKE.x + Math.cos(f.a) * f.r, fz = LAKE.z + Math.sin(f.a) * f.r / 1.15;
      const scared = player.inWater && Math.hypot(player.pos.x - fx, player.pos.z - fz) < 3;
      f.a += dt * f.sp * (scared ? 5 : 1);
      ps.set(fx, Math.max(lakeBottom + 0.4, LAKE.y - f.d + Math.sin(t + i) * 0.3), fz);
      eul.set(0, -f.a + (f.sp > 0 ? Math.PI : 0), 0);
      qt.setFromEuler(eul);
      fish.setMatrixAt(i, m4.compose(ps, qt, sc.set(1, 1, 1)));
    });
    fish.instanceMatrix.needsUpdate = true;
  });

  // The cave worm: surfaces in the Great Cavern every few minutes.
  const wormMat = new THREE.MeshStandardMaterial({ color: 0x8a5a6a, roughness: 0.5, emissive: 0x401020 });
  const wormSegs = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.9 - i * 0.035, 12, 10), wormMat);
    m.visible = false;
    root.add(m);
    wormSegs.push(m);
  }
  const worm = { next: 60 + rnd() * 120, t: -1, x: 0, z: 0, dir: 0, touched: false, y: 0 };
  const wormHead = V();
  animated.push((t, dt) => {
    if (worm.t < 0) {
      worm.next -= dt;
      if (worm.next <= 0) {
        worm.t = 0; worm.touched = false;
        worm.x = GREAT.x + (Math.random() - 0.5) * 30; worm.z = GREAT.z + (Math.random() - 0.5) * 18;
        worm.dir = Math.random() * 6.28; worm.y = ground(worm.x, worm.z);
        if (player.pos.distanceTo(V(worm.x, worm.y, worm.z)) < 40) { audio.rumble(2, 0.5); ui.toast('🪱 <b>A Crystal Worm surfaced in the Great Cavern!</b> Touch it for a reward.'); }
      }
      return;
    }
    worm.t += dt;
    const T = 14;
    wormSegs.forEach((m, i) => {
      const s = worm.t * 2.2 - i * 0.55; // distance along its arc
      const u = s / 14;
      const vis = u > 0 && u < 1;
      m.visible = vis;
      if (!vis) return;
      const along = (u - 0.5) * 14;
      m.position.set(worm.x + Math.cos(worm.dir) * along, worm.y - 1 + Math.sin(u * Math.PI) * 5.5, worm.z + Math.sin(worm.dir) * along);
      if (i === 0) wormHead.copy(m.position);
    });
    if (wormSegs[0].visible && !worm.touched && player.pos.distanceTo(wormHead) < 2.2 + 0.9) {
      worm.touched = true;
      burstAt(wormHead, [3, 1, 2], 90);
      reward(ctx.chestCoins() * 1.5, 25, '🪱 <b>You caught the Crystal Worm!</b>');
    }
    if (worm.t > T) { worm.t = -1; worm.next = 180 + Math.random() * 120; wormSegs.forEach((m) => { m.visible = false; }); }
  });

  // ------------------------------------------------------------ 4. mine-cart ride
  const railCurve = props.railCurve;
  const railSamples = [];
  if (railCurve) {
    for (let i = 0; i <= 300; i++) {
      const p = railCurve.getPointAt(i / 300);
      p.y = ground(p.x, p.z, p.y + 1.5);
      railSamples.push(p);
    }
  }
  const rideCart = buildMineCart(rnd);
  root.add(rideCart);
  const ride = { active: false, u: 0, dir: 1, at: 0, look: 0, len: railCurve ? railCurve.getLength() : 1 };
  const railAt = (u, out = V()) => {
    const f = Math.min(1, Math.max(0, u)) * 300, i = Math.min(299, Math.floor(f));
    return out.copy(railSamples[i]).lerp(railSamples[i + 1], f - i);
  };
  const placeCart = (u) => {
    if (!railSamples.length) return;
    railAt(u, rideCart.position);
    const a = railAt(Math.max(0, u - 0.004)), b = railAt(Math.min(1, u + 0.004));
    rideCart.rotation.set(0, Math.atan2(b.x - a.x, b.z - a.z), 0);
  };
  const cartEnds = [0.1, 0.9];
  placeCart(cartEnds[0]);
  const cartCol = { x: rideCart.position.x, z: rideCart.position.z, r: 0.9 };
  colliders.push(cartCol);
  const startRide = () => {
    ride.active = true;
    ride.u = ride.at === 0 ? cartEnds[0] : cartEnds[1];
    ride.dir = ride.at === 0 ? 1 : -1;
    ride.look = 0; ride.speed = 0;
    cartCol.r = 0;
    audio.whoosh(0.25);
    ui.toast('🛒 <b>Hold on!</b> Move the mouse to look around.');
  };
  const updateRide = (dt) => {
    if (!ride.active) return;
    ride.speed = Math.min(11, ride.speed + dt * 6);
    ride.u += ride.dir * ride.speed * dt / ride.len;
    const end = ride.dir > 0 ? cartEnds[1] : cartEnds[0];
    const done = ride.dir > 0 ? ride.u >= end : ride.u <= end;
    if (done) ride.u = end;
    placeCart(ride.u);
    const [mx, my] = input.consumeMouse();
    ride.look -= mx * 0.0022 * player.sensitivity;
    player.pitch = Math.max(-1.2, Math.min(1.2, player.pitch - my * 0.0022 * player.sensitivity));
    player.pos.copy(rideCart.position).y += 0.45;
    player.yaw = rideCart.rotation.y + (ride.dir > 0 ? Math.PI : 0) + ride.look;
    player.vel.set(0, 0, 0);
    player.addShake(0.012 * ride.speed / 11);
    if (Math.random() < dt * 8) sparks.emit(rideCart.position.x, rideCart.position.y + 0.15, rideCart.position.z, (Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2, { color: [3, 1.8, 0.6], size: 0.04, life: 0.4, gravity: 8 });
    if (done) {
      ride.active = false;
      ride.at = ride.dir > 0 ? 1 : 0;
      cartCol.x = rideCart.position.x; cartCol.z = rideCart.position.z; cartCol.r = 0.9;
      const side = V(Math.cos(rideCart.rotation.y), 0, -Math.sin(rideCart.rotation.y)).multiplyScalar(1.6);
      const p = rideCart.position.clone().add(side);
      player.pos.set(p.x, groundBelow(p.x, p.y + 1.5, p.z, 5), p.z);
      if (!Number.isFinite(player.pos.y)) player.pos.copy(rideCart.position);
      audio.clack(rideCart.position, 1);
    }
  };

  // ------------------------------------------------------------ 9. crystal golem
  const golem = { forceUntil: 0, g: new THREE.Group(), alive: false, hp: GOLEM_HP, slot: -1, pos: V(GREAT.x, 0, GREAT.z), heading: 0, stomp: 0, parts: [] };
  {
    const gm = makeCrystalMaterial({ color: '#57e0ff', color2: '#e8f8ff', glow: 1.0 });
    const rock = new THREE.MeshStandardMaterial({ color: 0x3c3a44, roughness: 0.8, flatShading: true });
    const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); golem.g.add(m); golem.parts.push(m); return m; };
    add(new THREE.DodecahedronGeometry(1.6, 0), rock, 0, 3.6, 0, 1.1, 1.2, 0.9);
    add(new THREE.DodecahedronGeometry(0.8, 0), rock, 0, 5.6, 0.1);
    golem.eyes = add(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.6, 0.3) }), 0, 5.7, 0.7, 3, 1, 1);
    golem.armL = add(new THREE.BoxGeometry(0.8, 2.6, 0.8), rock, -2.1, 3.6, 0);
    golem.armR = add(new THREE.BoxGeometry(0.8, 2.6, 0.8), rock, 2.1, 3.6, 0);
    golem.legL = add(new THREE.BoxGeometry(0.9, 2.2, 0.9), rock, -0.8, 1.1, 0);
    golem.legR = add(new THREE.BoxGeometry(0.9, 2.2, 0.9), rock, 0.8, 1.1, 0);
    for (let i = 0; i < 7; i++) {
      const c = add(new THREE.OctahedronGeometry(0.4 + rnd() * 0.3, 0), gm, (rnd() - 0.5) * 2.4, 4 + rnd() * 1.6, -0.6 - rnd() * 0.5, 1, 2.4, 1);
      c.rotation.set(rnd() - 0.5, 0, rnd() - 0.5);
    }
    golem.light = new THREE.PointLight(0x57e0ff, 0, 16, 1.4);
    golem.light.position.y = 4;
    golem.g.add(golem.light);
    golem.g.visible = false;
    root.add(golem.g);
    golem.bar = label('', '#57e0ff', 1.2);
    golem.bar.position.y = 7.4;
    golem.g.add(golem.bar);
  }
  const golemCol = { x: 0, z: 0, r: 0 };
  colliders.push(golemCol);
  const drawBar = () => {
    const cv = golem.bar.material.map.image, c = cv.getContext('2d');
    c.clearRect(0, 0, 512, 128);
    c.fillStyle = 'rgba(10,8,14,0.75)'; c.beginPath(); c.roundRect(4, 14, 504, 100, 22); c.fill();
    c.fillStyle = '#57e0ff'; c.fillRect(24, 78, 464 * (golem.hp / GOLEM_HP), 20);
    c.fillStyle = '#fff'; c.font = 'bold 38px system-ui'; c.textAlign = 'center'; c.fillText(`Crystal Golem ${golem.hp}/${GOLEM_HP}`, 256, 56);
    golem.bar.material.map.needsUpdate = true;
  };
  const updateGolem = (t, dt) => {
    const now = Date.now();
    const slot = Math.floor(now / GOLEM_EVERY), into = now - slot * GOLEM_EVERY;
    const forced = golem.forceUntil > now;
    const due = forced || (into < GOLEM_STAY && !(state.golemBeat === slot));
    if (due && !golem.alive && (golem.slot !== slot || forced)) {
      golem.alive = true; golem.slot = slot; golem.hp = GOLEM_HP;
      golem.pos.set(GREAT.x, 0, GREAT.z + 4); golem.pos.y = ground(golem.pos.x, golem.pos.z);
      golem.g.visible = true; drawBar();
      ui.toast('🗿 <b>The Crystal Golem has awoken in the Great Cavern!</b> Mine it with everyone before it leaves.');
      audio.roar('big', golem.pos, 0.7);
    }
    if (golem.alive && !due) { golem.alive = false; golem.g.visible = false; golemCol.r = 0; }
    if (!golem.alive) return;
    // Wander slowly around the cavern.
    golem.heading += Math.sin(t * 0.13) * dt * 0.4;
    const nx = golem.pos.x + Math.sin(golem.heading) * dt * 0.8, nz = golem.pos.z + Math.cos(golem.heading) * dt * 0.8;
    if (Math.hypot(nx - GREAT.x, (nz - GREAT.z) * 1.3) < 18) { golem.pos.x = nx; golem.pos.z = nz; } else golem.heading += dt * 2;
    const gy = ground(golem.pos.x, golem.pos.z, golem.pos.y + 3);
    golem.pos.y += (gy - golem.pos.y) * Math.min(1, dt * 4);
    golem.g.position.copy(golem.pos);
    golem.g.rotation.y = golem.heading;
    const w = Math.sin(t * 2.2);
    golem.legL.rotation.x = w * 0.35; golem.legR.rotation.x = -w * 0.35;
    golem.armL.rotation.x = -w * 0.4; golem.armR.rotation.x = w * 0.4;
    golem.light.intensity = 6 + Math.sin(t * 4) * 2;
    golemCol.x = golem.pos.x; golemCol.z = golem.pos.z; golemCol.r = 1.8;
    golem.bar.lookAt?.(camera.position);
    if (Math.abs(w) > 0.98 && t - golem.stomp > 0.5) {
      golem.stomp = t;
      const d = player.pos.distanceTo(golem.pos);
      if (d < 25) player.addShake(0.25 * (1 - d / 25));
      smoke.burst(golem.pos, 6, { speed: 1, size: 0.8, life: 1.2, grow: 1.6, drag: 2, color: [0.5, 0.48, 0.46], alpha: 0.3 });
    }
  };
  const hitGolem = (p) => {
    golem.hp--;
    drawBar();
    sparks.burst(p, 40, { speed: 4, size: 0.06, life: 0.6, gravity: 6, color: () => [0.6, 2.5, 3] });
    audio.pickHit(p, 2);
    player.addShake(0.12);
    if (golem.hp <= 0) {
      golem.alive = false; golem.g.visible = false; golemCol.r = 0;
      state.golemBeat = golem.slot; golem.forceUntil = 0; save();
      burstAt(golem.pos.clone().setY(golem.pos.y + 3), [0.6, 2.5, 3], 260);
      for (let i = 0; i < 30; i++) rockDebris.spawn(golem.pos.clone().add(V((Math.random() - 0.5) * 3, 1 + Math.random() * 4, (Math.random() - 0.5) * 3)), V((Math.random() - 0.5) * 8, 3 + Math.random() * 5, (Math.random() - 0.5) * 8), { scale: 0.1 + Math.random() * 0.2, life: 6 });
      audio.boom(1, 40); audio.choir(60, 3, 0.25);
      reward(ctx.chestCoins() * 8, 150, '🗿 <b>You defeated the Crystal Golem!</b>');
    }
  };

  // ------------------------------------------------------------ 10. Spire Hall climb
  const spireFloor = ground(SPIRE.x, SPIRE.z);
  const climb = { pads: [], running: false, start: 0, best: state.parkourBest || 0 };
  {
    const padMat = makeCrystalMaterial({ color: '#ffb04a', color2: '#fff1c0', glow: 0.7 });
    const topMat = makeCrystalMaterial({ color: '#ffe070', color2: '#ffffff', glow: 1.4 });
    const N = 22;
    for (let i = 0; i <= N; i++) {
      const a = i * 0.58 + 0.6, r = i === N ? 0 : 4.3;
      const y = spireFloor + 0.7 + i * 0.75;
      const x = SPIRE.x + Math.cos(a) * r, z = SPIRE.z + Math.sin(a) * r;
      const big = i === 0 || i === N;
      const rad = i === N ? 2.6 : big ? 1.4 : 0.8;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 0.7, 0.3, 6), i === N ? topMat : padMat);
      m.position.set(x, y - 0.15, z);
      root.add(m);
      platforms.push({ x, y, z, r: rad });
      climb.pads.push({ x, y, z, r: rad });
    }
    const top = climb.pads[N];
    // The summit sits on top of the column.
    climb.summit = V(top.x, top.y, top.z);
    const sChest = buildChest(0xc08020);
    sChest.position.set(top.x + 1, top.y, top.z);
    root.add(sChest);
    climb.chestPos = V(top.x + 1, top.y, top.z);
    climb.lid = sChest.userData.lid;
    const sign = label('🧗 Climb the Spire! Jump the glowing steps', '#ffc060');
    sign.position.set(climb.pads[0].x, spireFloor + 3.6, climb.pads[0].z);
    root.add(sign);
  }
  const onPad = (p) => player.onGround && Math.abs(player.pos.y - p.y) < 0.1 && Math.hypot(player.pos.x - p.x, player.pos.z - p.z) < p.r + 0.2;
  const updateClimb = () => {
    const first = climb.pads[0];
    if (onPad(first)) { climb.running = false; climb.armed = true; }
    else if (climb.armed && !climb.running && player.pos.y > first.y + 0.3) { climb.running = true; climb.armed = false; climb.start = performance.now(); }
    if (climb.running) {
      if (player.onGround && player.pos.y < first.y - 0.3) { climb.running = false; }
      else if (onPad(climb.pads[climb.pads.length - 1])) {
        climb.running = false;
        const secs = (performance.now() - climb.start) / 1000;
        const pb = !state.parkourBest || secs < state.parkourBest;
        if (pb) { state.parkourBest = secs; save(); }
        audio.chime(12, 0.35); audio.sparkle(18, 0.3);
        burstAt(climb.summit.clone().setY(climb.summit.y + 1), [3, 2.4, 0.8], 120);
        ui.toast(`🧗 <b>Summit reached in ${secs.toFixed(1)} s!</b> ${pb ? 'New best!' : `Best: ${state.parkourBest.toFixed(1)} s`}`);
      }
    }
  };

  // ------------------------------------------------------------ 11. fishing
  const pierA = Math.atan2(-14 - LAKE.z, -76 - LAKE.x); // towards the lake tunnel
  const pier = { x: LAKE.x + Math.cos(pierA) * (LAKE.r - 3), z: LAKE.z + Math.sin(pierA) * (LAKE.r - 3) / 1.15 };
  const fishing = { state: 'idle', t: 0, bobber: null, line: null };
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.85 });
    const shore = V(LAKE.x + Math.cos(pierA) * (LAKE.r + 2), 0, LAKE.z + Math.sin(pierA) * (LAKE.r + 2) / 1.15);
    shore.y = ground(shore.x, shore.z);
    const deckY = Math.max(shore.y, LAKE.y) + 0.35;
    const len = Math.hypot(shore.x - pier.x, shore.z - pier.z);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2, 0.15, len + 1), wood);
    deck.position.set((shore.x + pier.x) / 2, deckY, (shore.z + pier.z) / 2);
    deck.rotation.y = Math.atan2(shore.x - pier.x, shore.z - pier.z);
    root.add(deck);
    for (let i = 0; i <= 4; i++) {
      const k = i / 4, x = pier.x + (shore.x - pier.x) * k, z = pier.z + (shore.z - pier.z) * k;
      for (const s of [-0.85, 0.85]) {
        const ox = Math.cos(deck.rotation.y) * s, oz = -Math.sin(deck.rotation.y) * s;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 6), wood);
        post.position.set(x + ox, deckY - 3, z + oz);
        root.add(post);
      }
      platforms.push({ x, y: deckY + 0.08, z, r: 1.05 });
    }
    pier.y = deckY + 0.08;
    const sign = label('🎣 Fishing pier', '#80e0ff', 0.8);
    sign.position.set(shore.x, deckY + 2.4, shore.z);
    root.add(sign);
    fishing.bobber = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0x601010 }));
    fishing.bobber.visible = false;
    root.add(fishing.bobber);
    fishing.lineGeo = new THREE.BufferGeometry().setFromPoints([V(), V()]);
    fishing.line = new THREE.Line(fishing.lineGeo, new THREE.LineBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.6 }));
    fishing.line.visible = false; fishing.line.frustumCulled = false;
    root.add(fishing.line);
  }
  const nearPier = () => Math.hypot(player.pos.x - pier.x, player.pos.z - pier.z) < 2.4 && Math.abs(player.pos.y - pier.y) < 2.5;
  const castLine = () => {
    const f = player.forward(V()); f.y = 0; f.normalize();
    let p = V(player.pos.x + f.x * 6, LAKE.y, player.pos.z + f.z * 6);
    if (!Number.isFinite(player.waterAt(p.x, p.z))) p = V(LAKE.x + (pier.x - LAKE.x) * 0.4, LAKE.y, LAKE.z + (pier.z - LAKE.z) * 0.4);
    fishing.bobber.position.copy(p);
    fishing.bobber.visible = fishing.line.visible = true;
    fishing.state = 'wait'; fishing.t = 3 + Math.random() * 7;
    fishing.from = player.pos.clone();
    audio.whoosh(0.15);
    smoke.burst(p, 6, { speed: 0.8, size: 0.2, life: 0.6, color: [0.7, 0.9, 1], alpha: 0.4 });
  };
  const reelIn = () => {
    const tot = FISH.reduce((a, f) => a + f.w, 0);
    let r = Math.random() * tot, got = FISH[0];
    for (const f of FISH) { r -= f.w; if (r <= 0) { got = f; break; } }
    burstAt(fishing.bobber.position, [0.6, 2.2, 3], 50);
    if (got.map) { giveTreasureMap('🎣 You fished up an <b>Old Treasure Map</b>!'); }
    else reward(ctx.chestCoins() * got.coins * 0.25, got.gems, `🎣 Caught a <b>${got.name}</b>!`);
    state.fishCaught = (state.fishCaught || 0) + 1;
    stopFishing();
  };
  const stopFishing = () => { fishing.state = 'idle'; fishing.bobber.visible = fishing.line.visible = false; };
  const updateFishing = (t, dt) => {
    if (fishing.state === 'idle') return;
    if (fishing.from && player.pos.distanceTo(fishing.from) > 1.5) { stopFishing(); return; }
    const b = fishing.bobber.position;
    fishing.t -= dt;
    if (fishing.state === 'wait') {
      b.y = LAKE.y + Math.sin(t * 2) * 0.03;
      if (fishing.t <= 0) { fishing.state = 'bite'; fishing.t = 1.3; audio.chime(14, 0.3); smoke.burst(b, 10, { speed: 1.2, size: 0.2, life: 0.5, color: [0.7, 0.9, 1], alpha: 0.5 }); }
    } else if (fishing.state === 'bite') {
      b.y = LAKE.y - 0.12 + Math.sin(t * 30) * 0.06;
      if (fishing.t <= 0) { ui.toast('🎣 It got away… press E faster when the bobber dips!'); stopFishing(); return; }
    }
    const hand = camera.position.clone().add(V(0.3, -0.2, -0.5).applyQuaternion(camera.quaternion));
    fishing.lineGeo.setFromPoints([hand, b]);
  };

  // ------------------------------------------------------------ 12. treasure maps
  const xMark = new THREE.Group();
  {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 0.3) });
    const a = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.25), m), b = a.clone();
    a.rotation.y = Math.PI / 4; b.rotation.y = -Math.PI / 4;
    xMark.add(a, b);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 30, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.4, 0.2), transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.y = 15;
    xMark.add(beam);
    xMark.visible = false;
    root.add(xMark);
  }
  const syncTreasure = () => {
    const tr = state.treasure;
    xMark.visible = !!tr;
    if (tr) xMark.position.set(tr.x, tr.y + 0.04, tr.z);
  };
  function giveTreasureMap(msg) {
    if (state.treasure) return false;
    const [x0, , z0] = BOUNDS.min, [x1, , z1] = BOUNDS.max;
    for (let i = 0; i < 300; i++) {
      const x = x0 + Math.random() * (x1 - x0), z = z0 + Math.random() * (z1 - z0);
      const y = findFloor(x, z);
      if (!Number.isFinite(y) || caveField(x, y + 1.2, z) < 1.2) continue;
      if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 25) continue;
      if (Number.isFinite(player.waterAt(x, z))) continue;
      state.treasure = { x: +x.toFixed(1), y: +y.toFixed(2), z: +z.toFixed(1) };
      save(); syncTreasure();
      ui.toast(`${msg} Open the map (M) to find the ❌, then press E there to dig.`);
      audio.chime(5, 0.3);
      return true;
    }
    return false;
  }
  const nearTreasure = () => state.treasure && Math.hypot(player.pos.x - state.treasure.x, player.pos.z - state.treasure.z) < 2.5 && Math.abs(player.pos.y - state.treasure.y) < 3;
  const dig = () => {
    const p = xMark.position.clone();
    state.treasure = null; syncTreasure();
    for (let i = 0; i < 12; i++) rockDebris.spawn(p.clone().add(V(0, 0.2, 0)), V((Math.random() - 0.5) * 3, 3 + Math.random() * 2, (Math.random() - 0.5) * 3), { scale: 0.04 + Math.random() * 0.05, life: 3 });
    smoke.burst(p, 14, { speed: 1.2, size: 0.5, life: 1.2, grow: 1.6, color: [0.5, 0.45, 0.4], alpha: 0.4 });
    burstAt(p.add(V(0, 0.5, 0)), [3, 2.2, 0.6], 120);
    reward(ctx.chestCoins() * 4, 40, '❌ <b>You dug up buried treasure!</b>');
  };
  syncTreasure();

  // ------------------------------------------------------------ 14. glowing footprints
  const prints = [];
  {
    const cv = document.createElement('canvas'); cv.width = 32; cv.height = 64;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(16, 24, 2, 16, 28, 18);
    g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(16, 24, 10, 18, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(16, 52, 7, 8, 0, 0, 7); c.fill();
    const tex = new THREE.CanvasTexture(cv);
    const geo = new THREE.PlaneGeometry(0.22, 0.42).rotateX(-Math.PI / 2);
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.4, 1.6, 2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false;
      root.add(m);
      prints.push({ m, age: 99 });
    }
  }
  let printIdx = 0, printSide = 1;
  const step = (pos) => {
    if (player.inWater) return;
    const p = prints[printIdx]; printIdx = (printIdx + 1) % prints.length;
    printSide = -printSide;
    const sx = Math.cos(player.yaw) * 0.14 * printSide, sz = -Math.sin(player.yaw) * 0.14 * printSide;
    p.m.position.set(pos.x + sx, pos.y + 0.03, pos.z + sz);
    p.m.rotation.y = player.yaw;
    p.m.visible = true; p.age = 0;
    if (ctx.printColor) p.m.material.color.copy(ctx.printColor());
  };
  animated.push((t, dt) => {
    for (const p of prints) {
      if (!p.m.visible) continue;
      p.age += dt;
      p.m.material.opacity = Math.max(0, 0.8 * (1 - p.age / 18));
      if (p.age > 18) p.m.visible = false;
    }
  });

  // ------------------------------------------------------------ 15. light beams
  {
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 1 } },
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 w = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-w.xyz); gl_Position = projectionMatrix*w; }',
      fragmentShader: 'uniform float uK; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 1.5); float a = vY * vY * f * 0.11 * uK; gl_FragColor = vec4(vec3(1.0, 0.75, 0.42) * a, 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const geo = new THREE.CylinderGeometry(0.12, 1.5, 3.6, 16, 1, true).translate(0, -1.8, 0);
    const list = (props.lanterns || []).slice(0, q.particles < 0.5 ? 20 : 60);
    for (const l of list) {
      const p = l.group?.position;
      if (!p) continue;
      const m = new THREE.Mesh(geo, beamMat);
      m.position.set(p.x, p.y - 0.1, p.z);
      root.add(m);
    }
    ctx.beamMat = beamMat;
  }

  // ------------------------------------------------------------ 16. collapsing rock
  const fall = { next: 15 + Math.random() * 20, warn: null };
  const updateRockfall = (dt, active) => {
    fall.next -= dt * (weather.kind === 'quake' ? 6 : 1);
    if (fall.warn) {
      fall.warn.t -= dt;
      const w = fall.warn;
      if (Math.random() < dt * 20) smoke.emit(w.top.x + (Math.random() - 0.5) * 1.5, w.top.y - 0.2, w.top.z + (Math.random() - 0.5) * 1.5, 0, -1.5, 0, { color: [0.5, 0.47, 0.44], size: 0.15, life: 1.2, alpha: 0.4, grow: 1.4 });
      if (w.t <= 0) {
        for (let i = 0; i < 9; i++) rockDebris.spawn(w.top.clone().add(V((Math.random() - 0.5) * 2, -0.4, (Math.random() - 0.5) * 2)), V((Math.random() - 0.5) * 1.5, -2 - Math.random() * 2, (Math.random() - 0.5) * 1.5), { scale: 0.08 + Math.random() * 0.16, life: 6 });
        smoke.burst(w.ground, 14, { speed: 1.5, size: 0.7, life: 2, grow: 2, drag: 2, color: [0.5, 0.47, 0.44], alpha: 0.4 });
        audio.rumble(1.2, 0.35); audio.pebble(w.ground, 1);
        const d = player.pos.distanceTo(w.ground);
        player.addShake(Math.max(0, 0.6 * (1 - d / 18)));
        fall.warn = null;
      }
      return;
    }
    if (fall.next > 0 || !active) return;
    fall.next = 15 + Math.random() * 20;
    const f = player.forward(V()); f.y = 0; f.normalize();
    const a = Math.random() * 1.6 - 0.8, d = 5 + Math.random() * 8;
    const x = player.pos.x + (f.x * Math.cos(a) - f.z * Math.sin(a)) * d, z = player.pos.z + (f.z * Math.cos(a) + f.x * Math.sin(a)) * d;
    const gy = groundBelow(x, player.pos.y + 1.5, z, 6);
    if (!Number.isFinite(gy) || caveField(x, gy + 1, z) < 0.5) return;
    const up = traceRay(V(x, gy + 1, z), V(0, 1, 0), 25);
    if (up <= 0) return;
    fall.warn = { t: 1.3, top: V(x, gy + 1 + up, z), ground: V(x, gy, z) };
    audio.pebble(fall.warn.top, 0.5);
  };

  // ------------------------------------------------------------ 2. weather
  const weather = { kind: null, t: 0, next: 120 + Math.random() * 120, shards: [] };
  const shardMat = makeCrystalMaterial({ color: '#c070ff', color2: '#ffffff', glow: 1.6 });
  const shardGeo = new THREE.OctahedronGeometry(0.22, 0).scale(1, 2, 1);
  const WEATHER = {
    storm: { name: '💠 Crystal Storm', text: 'Crystal shards are raining down! Grab them. Luck ×1.5', luck: 1.5, tint: [0.9, 0.8, 1.2, 0.18] },
    quake: { name: '🌋 Earthquake', text: 'The mine is shaking: new crystals are pushing up and rocks are falling!', luck: 1, tint: [1.05, 0.95, 0.85, 0.12] },
    rush: { name: '✨ Gold Rush', text: 'Every crystal is luckier for a while. Luck ×3', luck: 3, tint: [1.2, 1.05, 0.7, 0.2] },
    lava: { name: '🔥 Lava Surge', text: 'The magma is rising and the crystals glow hot. Luck ×3', luck: 3, tint: [1.3, 0.85, 0.6, 0.25] },
  };
  const startWeather = (kind) => {
    weather.kind = kind; weather.t = kind === 'quake' ? 25 : 50;
    const w = WEATHER[kind];
    ui.toast(`<b>${w.name}!</b> ${w.text}`);
    audio.riser(1.5, 0.2);
    if (kind === 'quake') {
      audio.rumble(4, 0.7);
      let n = 0;
      for (let i = 0; i < 40 && n < 10; i++) if (ctx.crystals.crystals.length < ctx.crystals.max + 14 && ctx.crystals.trySpawn(true)) n++;
    }
  };
  const updateWeather = (t, dt, active) => {
    if (!weather.kind) {
      weather.next -= dt;
      if (weather.next <= 0 && active) {
        weather.next = 240 + Math.random() * 120;
        const opts = ['storm', 'quake', ctx.worldStyle?.() === 1 ? 'lava' : 'rush'];
        startWeather(opts[Math.floor(Math.random() * opts.length)]);
      }
    } else {
      weather.t -= dt;
      if (weather.kind === 'quake') player.addShake(dt * 0.9);
      if (weather.kind === 'storm') {
        if (Math.random() < dt * 25) sparks.emit(player.pos.x + (Math.random() - 0.5) * 24, player.pos.y + 8, player.pos.z + (Math.random() - 0.5) * 24, 0, -9, 0, { color: [1.6, 0.8, 2.6], size: 0.06, life: 1.2 });
        if (weather.shards.length < 8 && Math.random() < dt * 0.8) {
          const x = player.pos.x + (Math.random() - 0.5) * 16, z = player.pos.z + (Math.random() - 0.5) * 16;
          const gy = groundBelow(x, player.pos.y + 2, z, 8);
          if (Number.isFinite(gy) && caveField(x, gy + 1, z) > 0.6) {
            const m = new THREE.Mesh(shardGeo, shardMat);
            m.position.set(x, gy + 7, z);
            root.add(m);
            weather.shards.push({ m, gy, life: 25 });
          }
        }
      }
      if (weather.t <= 0) { ui.toast(`${WEATHER[weather.kind].name} is over.`); weather.kind = null; }
    }
    for (let i = weather.shards.length - 1; i >= 0; i--) {
      const s = weather.shards[i];
      s.life -= dt;
      s.m.position.y = Math.max(s.gy + 0.5, s.m.position.y - dt * 6);
      s.m.rotation.y += dt * 2;
      const got = player.pos.distanceTo(s.m.position) < 1.6;
      if (got || s.life <= 0) {
        if (got) { burstAt(s.m.position, [1.6, 0.8, 2.6], 40); reward(0, 2 + Math.floor(Math.random() * 4), '💠'); }
        root.remove(s.m); weather.shards.splice(i, 1);
      }
    }
  };

  // ------------------------------------------------------------ sync and API
  const syncState = () => {
    for (const s of secrets) if (state.secrets?.[s.i] && !s.broken) breakWall(s, true);
    syncTreasure();
  };
  syncState();
  const refilled = (key, ms) => Date.now() - (state[key] || 0) >= ms;
  const secretChestKey = (i) => 'secretChest' + i;
  const lidOpen = (lid, open) => { if (lid) lid.rotation.x = open ? -1.9 : 0; };

  let tintOn = false, fogSaved = null, wasUnder = false, bubbleAcc = 0;
  const api = {
    root, colliders, platforms, clock, golem, pier, fishing, startWeather, weather,
    get riding() { return ride.active; },
    luckMult(origin) {
      let m = clock.night ? (ctx.nightLuck ? ctx.nightLuck() : 2) : 1;
      if (weather.kind) m *= WEATHER[weather.kind].luck;
      return m * depthMult(origin);
    },
    step,
    /** Match the Sky Rift's sky to the world. */
    setWorld(w) {
      const u = sky.material.uniforms, hemi = new THREE.Color(w.hemi), lan = new THREE.Color(w.lantern), fog = new THREE.Color(w.fog);
      if (w.index === 0) { u.uTop.value.setRGB(0.18, 0.42, 0.95); u.uHor.value.setRGB(0.75, 0.85, 1); u.uNight.value.setRGB(0.05, 0.04, 0.14); return; }
      u.uTop.value.copy(hemi).multiplyScalar(0.55).lerp(lan, 0.25);
      u.uHor.value.copy(hemi).lerp(new THREE.Color(1, 1, 1), 0.35);
      u.uNight.value.copy(fog).multiplyScalar(1.5).lerp(lan, 0.06);
    },
    /** Pickaxe swing that missed every crystal: walls and the golem. */
    swingHit(eye, dir) {
      const ray = new THREE.Raycaster(eye, dir, 0, 3.4);
      if (golem.alive) {
        const h = ray.intersectObjects(golem.parts, false)[0];
        if (h || player.pos.distanceTo(golem.pos) < 3.2) { hitGolem(h ? h.point : golem.pos.clone().setY(golem.pos.y + 3)); return true; }
      }
      const w = ray.intersectObjects(wallTargets, false)[0];
      if (w) {
        const s = w.object.userData.secret;
        s.hits++;
        s.mat.emissiveIntensity = 0.7 + s.hits * 0.3;
        sparks.burst(w.point, 30, { speed: 4, size: 0.05, life: 0.5, gravity: 8, color: () => [3, 1.6, 0.5] });
        for (let i = 0; i < 3; i++) rockDebris.spawn(w.point.clone(), V((Math.random() - 0.5) * 3, 2, (Math.random() - 0.5) * 3), { scale: 0.03 + Math.random() * 0.03, life: 2.5 });
        audio.pickMissWall(w.point);
        player.addShake(0.15);
        if (s.hits >= 8) breakWall(s);
        return true;
      }
      return false;
    },
    prompt() {
      if (ride.active) return null;
      if (fishing.state === 'bite') return '<kbd>E</kbd> <b>Reel it in!</b>';
      if (fishing.state === 'wait') return 'Waiting for a bite… (walk away to stop)';
      if (nearTreasure()) return '<kbd>E</kbd> Dig for treasure';
      if (rideCart.position.distanceTo(player.pos) < 2.4) return '<kbd>E</kbd> Ride the mine cart';
      if (nearPier()) return '<kbd>E</kbd> Cast your fishing line';
      for (const s of secrets) if (s.broken && s.chestPos.distanceTo(player.pos) < 2.2) return refilled(secretChestKey(s.i), DAY_REFILL) ? '<kbd>E</kbd> Open the secret chest' : 'Secret chest (refills daily)';
      if (temple.chestPos.distanceTo(player.pos) < 2.6) return refilled('templeChest', DAY_REFILL) ? '<kbd>E</kbd> Open the sunken chest' : 'Sunken chest (refills daily)';
      if (climb.chestPos.distanceTo(player.pos) < 2.2) return refilled('summitChest', PARKOUR_REFILL) ? '<kbd>E</kbd> Open the summit chest' : 'Summit chest (refills every 15 min)';
      return null;
    },
    interact() {
      if (ride.active) return true;
      if (fishing.state === 'bite') { reelIn(); return true; }
      if (fishing.state === 'wait') return true;
      if (nearTreasure()) { dig(); return true; }
      if (rideCart.position.distanceTo(player.pos) < 2.4) { startRide(); return true; }
      if (nearPier()) { castLine(); return true; }
      for (const s of secrets) {
        if (s.broken && s.chestPos.distanceTo(player.pos) < 2.2 && refilled(secretChestKey(s.i), DAY_REFILL)) {
          state[secretChestKey(s.i)] = Date.now(); lidOpen(s.lid, true);
          burstAt(s.chestPos.clone().setY(s.chestPos.y + 0.8), [2, 1, 3], 120);
          reward(ctx.chestCoins() * 6, 120, '🔮 <b>Secret chest!</b>');
          return true;
        }
      }
      if (temple.chestPos.distanceTo(player.pos) < 2.6 && refilled('templeChest', DAY_REFILL)) {
        state.templeChest = Date.now(); lidOpen(temple.lid, true);
        burstAt(temple.chestPos.clone().setY(temple.chestPos.y + 0.8), [0.6, 2.2, 3], 120);
        reward(ctx.chestCoins() * 5, 80, '🔱 <b>Sunken temple treasure!</b>');
        return true;
      }
      if (climb.chestPos.distanceTo(player.pos) < 2.2 && refilled('summitChest', PARKOUR_REFILL)) {
        state.summitChest = Date.now(); lidOpen(climb.lid, true);
        burstAt(climb.chestPos.clone().setY(climb.chestPos.y + 0.8), [3, 2.2, 0.6], 120);
        reward(ctx.chestCoins() * 2, 30, '🧗 <b>Summit chest!</b>');
        return true;
      }
      return false;
    },
    /** Called after every crystal find. */
    giveMap: (msg) => giveTreasureMap(msg),
    summonGolem() { golem.forceUntil = Date.now() + GOLEM_STAY; golem.slot = -1; },
    onFind() { if (!state.treasure && Math.random() < 1 / 25) giveTreasureMap('📜 You found a <b>Treasure Map</b> inside the crystal!'); },
    mapMarks() {
      const m = [];
      if (state.treasure) m.push({ x: state.treasure.x, z: state.treasure.z, icon: '❌' });
      if (golem.alive) m.push({ x: golem.pos.x, z: golem.pos.z, icon: '🗿' });
      m.push({ x: rideCart.position.x, z: rideCart.position.z, icon: '🛒' });
      m.push({ x: pier.x, z: pier.z, icon: '🎣' });
      for (const s of secrets) if (s.broken) m.push({ x: s.chestPos.x, z: s.chestPos.z, icon: '🔮' });
      return m;
    },
    areas: [
      { x: RIFT.x, z: RIFT.z, name: 'Sky Rift' }, { x: DEEP[0].x, z: DEEP[0].z, name: 'The Deep 1' }, { x: DEEP[1].x, z: DEEP[1].z, name: 'Deep 2' }, { x: DEEP[2].x, z: DEEP[2].z, name: 'Deep 3' },
    ],
    update(dt, t, { active, post, hemi, hemiBase, scene: sc }) {
      updateClock();
      for (const a of animated) a(t, dt);
      sky.material.uniforms.uDay.value = clock.day;
      sky.material.uniforms.uT.value = t;
      sun.intensity = 30 * clock.day + 2;
      sun.color.setRGB(1, 0.92 + 0.08 * clock.day, 0.75 + 0.25 * clock.day).lerp(new THREE.Color(0.5, 0.6, 1), 1 - clock.day);
      if (hemi && hemiBase !== undefined) hemi.intensity = hemiBase * clock.light;
      for (const s of secrets) lidOpen(s.lid, !refilled(secretChestKey(s.i), DAY_REFILL));
      lidOpen(temple.lid, !refilled('templeChest', DAY_REFILL));
      lidOpen(climb.lid, !refilled('summitChest', PARKOUR_REFILL));
      updateRide(dt);
      updateGolem(t, dt);
      updateClimb();
      updateFishing(t, dt);
      updateWeather(t, dt, active);
      updateRockfall(dt, active);
      if (reflector) reflector.visible = player.pos.distanceTo(V(LAKE.x, LAKE.y, LAKE.z)) < 55 && !player.headUnder;
      // Underwater look.
      const under = player.headUnder;
      if (under !== wasUnder) {
        wasUnder = under;
        if (under) { fogSaved = sc.fog.density; sc.fog.density = Math.max(fogSaved, 0.06); audio.whoosh(0.2); }
        else { if (fogSaved !== null) sc.fog.density = fogSaved; fogSaved = null; smoke.burst(V(player.pos.x, LAKE.y, player.pos.z), 14, { speed: 1.5, up: 1, size: 0.25, life: 0.8, color: [0.7, 0.9, 1], alpha: 0.5 }); }
      }
      if (under) {
        bubbleAcc += dt;
        if (bubbleAcc > 0.15) { bubbleAcc = 0; sparks.emit(camera.position.x + (Math.random() - 0.5) * 0.6, camera.position.y - 0.3, camera.position.z + (Math.random() - 0.5) * 0.6, 0, 1.2, 0, { color: [0.6, 1.2, 1.6], size: 0.05, life: 1.5 }); }
      }
      // Screen tint for weather and water (only while playing).
      if (active && post) {
        const w = under ? [0.45, 0.85, 1.25, 0.55] : weather.kind ? WEATHER[weather.kind].tint : clock.night ? [0.75, 0.82, 1.15, 0.22] : null;
        if (w) { post.u.uTint.value.set(...w); tintOn = true; }
        else if (tintOn) { post.u.uTint.value.set(1, 1, 1, 0); tintOn = false; }
      }
      // HUD line.
      const mins = Math.floor(((clock.night ? 1 : 0.5) - clock.phase) * DAY_MS / 60000), secs = Math.floor(((((clock.night ? 1 : 0.5) - clock.phase) * DAY_MS) / 1000) % 60);
      const parts = [clock.night ? `🌙 Night · luck ×2 · day in ${mins}:${String(secs).padStart(2, '0')}` : `☀️ Day · night in ${mins}:${String(secs).padStart(2, '0')}`];
      if (weather.kind) parts.push(`${WEATHER[weather.kind].name} ${Math.ceil(weather.t)}s`);
      const dm = depthMult(player.pos);
      if (dm > 1) parts.push(`⛏ Depth luck ×${dm}`);
      if (climb.running) parts.push(`🧗 ${((performance.now() - climb.start) / 1000).toFixed(1)} s`);
      if (golem.alive) parts.push(`🗿 Golem ${golem.hp}/${GOLEM_HP}`);
      setHud(parts.join(' &nbsp;|&nbsp; '));
      hud.style.display = active ? '' : 'none';
    },
  };
  return api;
}
