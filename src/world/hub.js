// The surface-style hub in the main cavern: the forge (pickaxe shop), the pet
// shop pen, the collection book lectern and the race track gate.
import * as THREE from 'three';
import { groundBelow, traceRay } from './cave.js';
import { woodMaterial, metalMaterial, rustMaterial } from './props.js';
import { textTexture, rockMaps, softSprite } from '../gfx/textures.js';
import { makeCrystalMaterial } from './crystals.js';
import { seeded } from '../core/rng.js';

export const STATIONS = {
  forge: { name: 'Pickaxe Shop', x: -12.5, z: -7, face: 0.75 },
  pets: { name: 'Pet Shop', x: 12.5, z: -7, face: -0.75 },
  book: { name: 'Collection Book', x: 0, z: -14, face: 0 },
  gate: { name: 'Race Track', x: 0, z: 17.2, face: Math.PI },
  gamble: { name: 'Gamble Machine', x: 9, z: 8, face: -2.3 },
  portal: { name: 'World Portal', x: -9, z: 8, face: 2.3 },
  gemshop: { name: 'Gem Shop', x: -15, z: 1.5, face: Math.PI / 2 },
  quests: { name: 'Quest Board', x: 15, z: 1.5, face: -Math.PI / 2 },
};

function sign(text, w = 2.2) {
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, 0.08), woodMaterial());
  board.castShadow = true;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, 0.46), new THREE.MeshStandardMaterial({
    map: textTexture(text, { w: 512, h: 112, font: 'bold 64px Georgia, serif', color: '#ffd9a0', stroke: '#2a160a' }),
    transparent: true, roughness: 0.7, emissive: 0x3a2008, emissiveIntensity: 0.4,
  }));
  label.position.z = 0.045;
  g.add(board, label);
  return g;
}

function placeOnFloor(obj, x, z, yOff = 0) {
  obj.position.set(x, groundBelow(x, 4, z, 8) + yOff, z);
  return obj;
}

function stoneMaterial(tint = 0x8d8580) {
  const m = rockMaps(512, 11, 'cave');
  return new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughness: 0.92, color: tint });
}

export function buildHub(scene, { addLantern }) {
  const colliders = [];
  const animated = [];
  const anchors = {};
  const rnd = seeded(99);
  const wood = woodMaterial();
  const stone = stoneMaterial();

  // ------------------------------------------------------------ the forge
  {
    const s = STATIONS.forge;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    g.rotation.y = s.face;
    scene.add(g);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, 0.9), wood);
    counter.position.set(0, 0.5, 1.3);
    const forge = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 1.3), stone);
    forge.position.set(-1.2, 0.55, -0.9);
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.85, 1.6, 4, 1, true), rustMaterial());
    hood.position.set(-1.2, 2.2, -0.9);
    hood.rotation.y = Math.PI / 4;
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 4, 8), rustMaterial());
    chimney.position.set(-1.2, 5, -0.9);
    const coalMat = new THREE.MeshStandardMaterial({ color: 0x1a0d08, emissive: 0xff4a10, emissiveIntensity: 2.5, roughness: 0.9 });
    const coals = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.9), coalMat);
    coals.position.set(-1.2, 1.12, -0.9);
    const anvil = buildAnvil();
    anvil.position.set(0.9, 0, -0.6);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.2), wood);
    rack.position.set(0.6, 1.9, -1.55);
    g.add(counter, forge, hood, chimney, coals, anvil, rack);
    for (const m of [counter, forge, hood, anvil]) m.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    const fl = new THREE.PointLight(0xff6a20, 8, 9, 1.8);
    fl.position.set(-1.2, 1.5, -0.4);
    g.add(fl);
    const sg = sign('PICKAXES', 2.4);
    sg.position.set(0, 2.9, 1.5);
    g.add(sg);
    animated.push((t) => {
      const f = 0.8 + 0.2 * Math.sin(t * 9) * Math.sin(t * 5.3);
      coalMat.emissiveIntensity = 2.2 + f;
      fl.intensity = 7 + f * 3;
    });
    g.updateMatrixWorld(true);
    anchors.anvil = new THREE.Vector3(0.9, 0.95, -0.6).applyMatrix4(g.matrixWorld);
    anchors.forge = new THREE.Vector3(-1.2, 1.2, -0.9).applyMatrix4(g.matrixWorld);
    anchors.forgeCam = new THREE.Vector3(0.4, 1.9, 2.6).applyMatrix4(g.matrixWorld);
    anchors.forgeGroup = g;
    colliders.push({ x: s.x, z: s.z, r: 2.2 });
  }

  // ------------------------------------------------------------- pet pen
  {
    const s = STATIONS.pets;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    g.rotation.y = s.face;
    scene.add(g);
    const straw = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24), new THREE.MeshStandardMaterial({ color: 0xb08a3c, roughness: 1 }));
    straw.rotation.x = -Math.PI / 2;
    straw.position.y = 0.03;
    straw.receiveShadow = true;
    g.add(straw);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      if (i === 2) continue; // opening toward the hub
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.1, 6), wood);
      post.position.set(Math.cos(a) * 2.5, 0.55, Math.sin(a) * 2.5);
      post.castShadow = true;
      g.add(post);
      const a2 = ((i + 1) / 10) * Math.PI * 2;
      if (i + 1 === 2) continue;
      for (const y of [0.45, 0.9]) {
        const railLen = 2 * 2.5 * Math.sin(Math.PI / 10);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.07, 0.05), wood);
        rail.position.set((Math.cos(a) + Math.cos(a2)) * 1.25, y, (Math.sin(a) + Math.sin(a2)) * 1.25);
        rail.rotation.y = Math.atan2(-(Math.sin(a2) - Math.sin(a)), Math.cos(a2) - Math.cos(a));
        rail.castShadow = true;
        g.add(rail);
      }
    }
    for (let i = 0; i < 3; i++) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), wood);
      crate.position.set(-1.0 + i * 0.75, 0.35 + (i === 1 ? 0.7 : 0), -3.2 + (i === 1 ? 0.05 : 0));
      crate.rotation.y = rnd() * 0.3;
      crate.castShadow = crate.receiveShadow = true;
      g.add(crate);
    }
    const sg = sign('PETS', 1.6);
    sg.position.set(0, 2.5, 2.9);
    g.add(sg);
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.5, 6), wood);
    sp.position.set(0.9, 1.25, 2.9);
    const sp2 = sp.clone();
    sp2.position.x = -0.9;
    g.add(sp, sp2);
    g.updateMatrixWorld(true);
    anchors.petPen = new THREE.Vector3(0, 0.05, 0).applyMatrix4(g.matrixWorld);
    anchors.petGroup = g;
    colliders.push({ x: s.x, z: s.z, r: 2.6 });
  }

  // --------------------------------------------------------- the lectern
  {
    const s = STATIONS.book;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    scene.add(g);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.35, 8), stone);
    plinth.position.y = 0.17;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.1, 8), wood);
    stem.position.y = 0.85;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.06, 0.72), wood);
    top.position.set(0, 1.45, 0);
    top.rotation.x = 0.35;
    const pageMat = new THREE.MeshStandardMaterial({ color: 0xf3e2b8, emissive: 0xffc870, emissiveIntensity: 0.35, roughness: 0.9, side: THREE.DoubleSide });
    const coverMat = new THREE.MeshStandardMaterial({ color: 0x5a1a14, roughness: 0.6 });
    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.03, 0.62), coverMat);
    cover.position.set(0, 1.5, 0.02);
    cover.rotation.x = 0.35;
    const pageL = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.42, 16, 1, true, 0, 0.75), pageMat);
    pageL.rotation.set(0.35, 0, Math.PI / 2);
    pageL.position.set(-0.2, 1.0, 0.18);
    pageL.scale.set(1, 1, 0.12);
    const book = new THREE.Group();
    const leftPage = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.58, 8, 1), pageMat);
    const rightPage = leftPage.clone();
    for (const [pg, sgn] of [[leftPage, -1], [rightPage, 1]]) {
      const p = pg.geometry.attributes.position;
      const geo = pg.geometry.clone();
      const pp = geo.attributes.position;
      for (let i = 0; i < pp.count; i++) { const x = pp.getX(i); pp.setZ(i, Math.sin((x + 0.21) / 0.42 * Math.PI) * 0.03); }
      geo.computeVertexNormals();
      pg.geometry = geo;
      pg.position.set(sgn * 0.22, 0, 0);
      pg.rotation.y = sgn * -0.12;
      book.add(pg);
      void p;
    }
    book.position.set(0, 1.53, 0.02);
    book.rotation.x = -Math.PI / 2 + 0.35;
    g.add(plinth, stem, top, cover, book);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(), color: new THREE.Color(1.4, 1.1, 0.6), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.set(0, 1.7, 0);
    glow.scale.setScalar(1.6);
    g.add(glow);
    const bl = new THREE.PointLight(0xffd08a, 3, 5, 2);
    bl.position.set(0, 2.0, 0.3);
    g.add(bl);
    g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    animated.push((t) => { glow.material.opacity = 0.45 + 0.15 * Math.sin(t * 1.6); });
    colliders.push({ x: s.x, z: s.z, r: 1.0 });
  }

  // ---------------------------------------------------------- the gem shop
  {
    const s = STATIONS.gemshop;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    g.rotation.y = s.face;
    scene.add(g);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1, 0.8), wood);
    counter.position.y = 0.5;
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 0.9), new THREE.MeshStandardMaterial({ color: 0x2a6a8a, metalness: 0.6, roughness: 0.2 }));
    top.position.y = 1.04;
    const gemMat = new THREE.MeshStandardMaterial({ color: 0x40e0ff, emissive: 0x1a80ff, emissiveIntensity: 1.1, roughness: 0.05, metalness: 0.2, flatShading: true });
    const big = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), gemMat);
    big.scale.y = 1.4; big.position.y = 1.9;
    const small = [-0.7, 0.7].map((x) => { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), gemMat); m.position.set(x, 1.2, 0.1); return m; });
    const lbl = sign('GEM SHOP', 1.8);
    lbl.position.set(0, 2.75, 0);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 6), wood);
    pole.position.set(0, 1.9, -0.3);
    g.add(counter, top, big, ...small, lbl, pole);
    const gl = new THREE.PointLight(0x40c0ff, 5, 7, 2);
    gl.position.set(0, 2, 0.8);
    g.add(gl);
    g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    animated.push((t) => { big.rotation.y = t * 0.8; big.position.y = 1.9 + Math.sin(t * 1.6) * 0.08; small.forEach((m, i) => { m.rotation.y = -t * 1.5; m.position.y = 1.2 + Math.sin(t * 2 + i * 2) * 0.05; }); });
    colliders.push({ x: s.x, z: s.z, r: 1.3 });
  }

  // -------------------------------------------------------- the quest board
  {
    const s = STATIONS.quests;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    g.rotation.y = s.face;
    scene.add(g);
    for (const x of [-0.9, 0.9]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.4, 8), wood); p.position.set(x, 1.2, 0); g.add(p); }
    const board = new THREE.Mesh(new THREE.BoxGeometry(2, 1.3, 0.08), wood);
    board.position.y = 1.55;
    g.add(board);
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xf3e2b8, roughness: 0.9, emissive: 0x302010, emissiveIntensity: 0.3 });
    const r = seeded(31);
    for (let i = 0; i < 5; i++) { const pp = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.5), paperMat); pp.position.set(-0.7 + i * 0.35, 1.5 + (r() - 0.5) * 0.4, 0.05); pp.rotation.z = (r() - 0.5) * 0.3; g.add(pp); }
    const lbl = sign('QUESTS', 1.6);
    lbl.position.set(0, 2.45, 0.02);
    g.add(lbl);
    const pl = new THREE.PointLight(0xffd080, 3, 6, 2);
    pl.position.set(0, 2.2, 0.8);
    g.add(pl);
    const bang = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture('!', { w: 128, h: 128, font: 'bold 110px sans-serif', color: '#ffd84a', stroke: '#402000' }), transparent: true, depthWrite: false }));
    bang.scale.setScalar(0.6); bang.position.set(0, 3.05, 0);
    g.add(bang);
    anchors.questBang = bang;
    g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    animated.push((t) => { bang.position.y = 3.05 + Math.sin(t * 3) * 0.08; });
    colliders.push({ x: s.x, z: s.z, r: 1.2 });
  }

  // ------------------------------------------------------ the world portal
  {
    const s = STATIONS.portal;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    g.rotation.y = s.face;
    scene.add(g);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.3, 12), stone);
    base.position.y = 0.15;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.16, 10, 32), stone);
    ring.position.y = 1.75;
    const swirlMat = new THREE.MeshBasicMaterial({ color: 0x8a5cff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const swirl = new THREE.Mesh(new THREE.CircleGeometry(1.18, 32), swirlMat);
    swirl.position.y = 1.75;
    const swirl2 = new THREE.Mesh(new THREE.RingGeometry(0.3, 1.1, 32, 1, 0, Math.PI * 1.4), new THREE.MeshBasicMaterial({ color: 0x60e0ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    swirl2.position.set(0, 1.75, 0.02);
    const lbl = sign('WORLDS', 1.6);
    lbl.position.set(0, 3.45, 0);
    g.add(base, ring, swirl, swirl2, lbl);
    const pl = new THREE.PointLight(0x9a70ff, 5, 8, 2);
    pl.position.set(0, 1.8, 1.0);
    g.add(pl);
    base.castShadow = ring.castShadow = true;
    animated.push((t) => { swirl2.rotation.z = -t * 1.5; swirlMat.opacity = 0.6 + 0.15 * Math.sin(t * 2); });
    colliders.push({ x: s.x, z: s.z, r: 1.4 });
  }

  // ---------------------------------------------------- the gamble machine
  {
    const s = STATIONS.gamble;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    g.rotation.y = s.face;
    scene.add(g);
    const red = new THREE.MeshStandardMaterial({ color: 0xb01828, roughness: 0.35, metalness: 0.4 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc040, roughness: 0.3, metalness: 0.9, emissive: 0x402000, emissiveIntensity: 0.4 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.0, 0.9), red);
    body.position.y = 1.0;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.9, 16, 1, false, 0, Math.PI), gold);
    top.rotation.set(0, Math.PI / 2, Math.PI / 2);
    top.position.y = 2.0;
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff0c0, emissiveIntensity: 0.9 });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.5), screenMat);
    scr.position.set(0, 1.35, 0.46);
    const reelMat = new THREE.MeshStandardMaterial({ map: textTexture('7  💎  7', { w: 512, h: 160, font: 'bold 96px sans-serif', color: '#d01020', stroke: '#300' }), transparent: true, emissive: 0x401010, emissiveIntensity: 0.3 });
    const reels = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.42), reelMat);
    reels.position.set(0, 1.35, 0.465);
    const tray = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.15, 0.4), gold);
    tray.position.set(0, 0.55, 0.55);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8), gold);
    arm.position.set(0.8, 1.55, 0);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), red);
    knob.position.set(0.8, 2.0, 0);
    const lbl = sign('GAMBLE', 1.6);
    lbl.position.set(0, 2.75, 0);
    g.add(body, top, scr, reels, tray, arm, knob, lbl);
    const bulbs = [];
    for (let i = 0; i < 8; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffee88 }));
      b.position.set(-0.6 + i * 0.17, 1.75, 0.46);
      g.add(b); bulbs.push(b);
    }
    const gl = new THREE.PointLight(0xff5080, 4, 7, 2);
    gl.position.set(0, 2.2, 1.0);
    g.add(gl);
    g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    animated.push((t) => { bulbs.forEach((b, i) => b.material.color.setHex(((t * 6 | 0) + i) % 2 ? 0xffee88 : 0xff3060)); });
    colliders.push({ x: s.x, z: s.z, r: 1.0 });
  }

  // ------------------------------------------------------- the race gate
  {
    const s = STATIONS.gate;
    const g = placeOnFloor(new THREE.Group(), s.x, s.z);
    g.rotation.y = s.face;
    scene.add(g);
    const block = new THREE.BoxGeometry(1, 1, 1);
    const addBlock = (x, y, z, sx, sy, sz, rz = 0) => {
      const m = new THREE.Mesh(block, stone);
      m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.z = rz;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    };
    addBlock(-2.6, 2.4, 0, 1.2, 4.8, 1.4);
    addBlock(2.6, 2.4, 0, 1.2, 4.8, 1.4);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (i / 6);
      addBlock(Math.cos(a) * 2.6, 4.8 + Math.sin(a) * 1.4, 0, 1.25, 0.8, 1.5, a - Math.PI / 2);
    }
    // Portal behind the bars.
    const portalMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        void main(){ vec2 c = vUv - vec2(0.5, 0.42); float r = length(c * vec2(1.0, 0.8)); float a = atan(c.y, c.x);
          float sw = sin(a * 5.0 + r * 18.0 - uTime * 3.0) * 0.5 + 0.5;
          vec3 col = mix(vec3(1.0, 0.45, 0.1), vec3(0.2, 0.8, 1.6), sw) * (1.6 - r * 2.2);
          float m = smoothstep(0.62, 0.5, r);
          gl_FragColor = vec4(col * m, 1.0); }`,
    });
    const portal = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 5.6), portalMat);
    portal.position.set(0, 2.8, -0.35);
    g.add(portal);
    for (let i = -4; i <= 4; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 4.6, 6), metalMaterial());
      bar.position.set(i * 0.45, 3.1, 0.25);
      bar.castShadow = true;
      g.add(bar);
    }
    const crystalMat = makeCrystalMaterial({ color: '#ff8a2a', color2: '#fff0c0', glow: 1.3 });
    for (const x of [-2.6, 2.6]) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), crystalMat);
      c.position.set(x, 5.3, 0);
      c.scale.y = 1.6;
      g.add(c);
      animated.push((t) => { c.rotation.y = t * 0.6; });
    }
    const sg = sign('RACE TRACK', 3.0);
    sg.position.set(0, 6.9, 0.6);
    g.add(sg);
    const pl = new THREE.PointLight(0xff9a40, 10, 10, 1.8);
    pl.position.set(0, 3, 1.5);
    g.add(pl);
    animated.push((t) => { portalMat.uniforms.uTime.value = t; });
    colliders.push({ x: s.x - 2.6, z: s.z, r: 0.9 }, { x: s.x + 2.6, z: s.z, r: 0.9 }, { x: s.x, z: s.z + 0.5, r: 1.4 });
  }

  // Central brazier: the warm heart of the hub.
  {
    const gy = groundBelow(0, 4, -3, 8);
    const g = new THREE.Group();
    g.position.set(0, gy, -3);
    scene.add(g);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.45, 0.45, 16, 1, true), rustMaterial());
    bowl.position.y = 0.85;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 0.65, 8), rustMaterial());
    stand.position.y = 0.32;
    const embersMat = new THREE.MeshStandardMaterial({ color: 0x1a0a05, emissive: 0xff5a14, emissiveIntensity: 3, roughness: 1 });
    const embers = new THREE.Mesh(new THREE.CircleGeometry(0.68, 20), embersMat);
    embers.rotation.x = -Math.PI / 2;
    embers.position.y = 1.0;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 0.25, 18), stone);
    ring.position.y = 0.12;
    g.add(bowl, stand, embers, ring);
    g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    const flames = [];
    const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.2, 0.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.16 + rnd() * 0.1, 0.7 + rnd() * 0.5, 8, 1, true), flameMat);
      const a = (i / 7) * Math.PI * 2;
      f.position.set(Math.cos(a) * 0.3 * (i ? 1 : 0), 1.35, Math.sin(a) * 0.3 * (i ? 1 : 0));
      f.userData.p = rnd() * 10;
      g.add(f);
      flames.push(f);
    }
    const fire = new THREE.PointLight(0xff8a3a, 60, 40, 1.5);
    fire.position.set(0, 2.0, 0);
    fire.castShadow = true;
    fire.shadow.mapSize.set(1024, 1024);
    fire.shadow.bias = -0.002;
    fire.shadow.normalBias = 0.05;
    fire.shadow.camera.near = 0.5;
    fire.shadow.camera.far = 40;
    g.add(fire);
    anchors.brazier = g.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    animated.push((t) => {
      const k = 0.85 + 0.1 * Math.sin(t * 11) * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 23);
      fire.intensity = 60 * k * (anchors.dim ?? 1);
      embersMat.emissiveIntensity = 2.6 + k;
      flames.forEach((f) => { const s = 0.8 + 0.3 * Math.sin(t * 9 + f.userData.p); f.scale.set(1, s, 1); f.rotation.y = t * 2 + f.userData.p; f.visible = (anchors.dim ?? 1) > 0.2; });
    });
    colliders.push({ x: 0, z: -3, r: 1.6 });
  }

  // Lantern posts around the hub.
  for (const [x, z] of [[-7, 3], [7, 3], [-8, -12], [8, -12]]) {
    const gy = groundBelow(x, 4, z, 8);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 3.2, 8), wood);
    post.position.set(x, gy + 1.6, z);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.09, 0.09), wood);
    arm.position.set(x + 0.4, gy + 3.1, z);
    post.castShadow = arm.castShadow = true;
    scene.add(post, arm);
    addLantern(new THREE.Vector3(x + 0.75, gy + 2.55, z), true);
    colliders.push({ x, z, r: 0.2 });
  }
  // Wall sconces around the main cavern.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const o = new THREE.Vector3(0, groundBelow(0, 4, -3, 8) + 3.2, -3);
    const d = traceRay(o, dir, 40);
    if (d < 0) continue;
    const p = o.clone().addScaledVector(dir, d - 0.45);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.6), metalMaterial());
    bracket.position.copy(p).addScaledVector(dir, 0.3).add(new THREE.Vector3(0, 0.25, 0));
    bracket.lookAt(p.clone().add(new THREE.Vector3(0, 0.25, 0)));
    scene.add(bracket);
    addLantern(p, false, false);
  }

  // Barrels and crates for life.
  for (const [x, z] of [[-15, 1], [-16, 2.2], [15.5, 0.5], [6, -17], [-5, -17.5]]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.33, 0.95, 14), woodMaterial());
    placeOnFloor(barrel, x, z, 0.47);
    barrel.castShadow = barrel.receiveShadow = true;
    scene.add(barrel);
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.385, 0.02, 6, 20), rustMaterial());
    hoop.rotation.x = Math.PI / 2;
    hoop.position.copy(barrel.position).add(new THREE.Vector3(0, 0.25, 0));
    const hoop2 = hoop.clone();
    hoop2.position.y -= 0.5;
    scene.add(hoop, hoop2);
    colliders.push({ x, z, r: 0.4 });
  }

  return { colliders, animated, anchors };
}

export function buildAnvil() {
  const g = new THREE.Group();
  const m = metalMaterial();
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, metalness: 0.9, roughness: 0.35 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.5, 8), woodMaterial());
  base.position.y = 0.25;
  const waist = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.25, 0.35), dark);
  waist.position.y = 0.62;
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.6), m);
  top.position.y = 0.82;
  const horn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.42, 10), m);
  horn.rotation.x = Math.PI / 2;
  horn.position.set(0, 0.84, 0.5);
  g.add(base, waist, top, horn);
  g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return g;
}
