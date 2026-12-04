// A miner character for the race: helmet with headlamp, padded jacket,
// backpack, scarf, gloves and boots. Jointed so it can ride, stand, cheer
// and leap onto its pet.
import * as THREE from 'three';
import { furMaps, metalMaps } from '../gfx/textures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let clothTex = null;

function capsule(r, len, mat, seg = 10) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, seg), mat);
  m.castShadow = true;
  return m;
}

/** A limb segment hanging down from its joint (joint at the top). */
function limb(r, len, mat) {
  const j = new THREE.Group();
  const m = capsule(r, len, mat);
  m.position.y = -len / 2;
  j.add(m);
  j.userData.len = len;
  return j;
}

const POSES = {
  // [spine x, head x, upperArm L (x, z), foreArm L x, upperArm R (x, z), foreArm R x, thigh L (x, z), shin L x, thigh R (x, z), shin R x]
  ride: { spine: 0.5, head: -0.45, uaL: [-1.2, 0.25], faL: -0.6, uaR: [-1.2, -0.25], faR: -0.6, thL: [-1.25, 0.55], shL: 1.5, thR: [-1.25, -0.55], shR: 1.5 },
  tuck: { spine: 0.85, head: -0.8, uaL: [-1.5, 0.2], faL: -0.9, uaR: [-1.5, -0.2], faR: -0.9, thL: [-1.4, 0.55], shL: 1.8, thR: [-1.4, -0.55], shR: 1.8 },
  stand: { spine: 0, head: 0, uaL: [0.05, 0.12], faL: -0.15, uaR: [0.05, -0.12], faR: -0.15, thL: [0, 0.05], shL: 0, thR: [0, -0.05], shR: 0 },
  cheer: { spine: -0.1, head: -0.25, uaL: [-0.3, 2.7], faL: -0.3, uaR: [-0.3, -2.7], faR: -0.3, thL: [0, 0.08], shL: 0, thR: [0, -0.08], shR: 0 },
  leap: { spine: 0.3, head: -0.2, uaL: [-2.6, 0.4], faL: -0.2, uaR: [-2.6, -0.4], faR: -0.2, thL: [-1.4, 0.2], shL: 1.6, thR: [-0.6, -0.2], shR: 0.9 },
  wave: { spine: 0, head: -0.1, uaL: [0.05, 0.15], faL: -0.15, uaR: [-0.2, -2.6], faR: -0.5, thL: [0, 0.05], shL: 0, thR: [0, -0.05], shR: 0 },
};

export function buildRider({ jacket = 0xc8502a, trim = 0x2a2420, helmet = 0xe8b020, skin = 0xd9a07a, scarf = 0x2a7bd8 } = {}) {
  if (!clothTex) clothTex = furMaps(256, 77);
  const cloth = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, normalMap: clothTex.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) });
  const jacketM = cloth(jacket);
  const trimM = cloth(trim);
  const pantsM = cloth(0x3a3f4a);
  const skinM = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.6 });
  const bootM = new THREE.MeshStandardMaterial({ color: 0x2b1d14, roughness: 0.55 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.7 });
  const mm = metalMaps(128, 9, 0.1);
  const helmetM = new THREE.MeshPhysicalMaterial({ color: helmet, roughness: 0.35, clearcoat: 0.8, metalnessMap: mm.ormMap, metalness: 0.1 });
  const scarfM = cloth(scarf);
  scarfM.side = THREE.DoubleSide;

  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);
  const pelvis = capsule(0.15, 0.1, pantsM);
  pelvis.rotation.z = Math.PI / 2;
  hips.add(pelvis);
  const spine = new THREE.Group();
  spine.position.y = 0.06;
  hips.add(spine);
  const torso = capsule(0.17, 0.34, jacketM, 12);
  torso.position.y = 0.27;
  torso.scale.set(1.1, 1, 0.82);
  spine.add(torso);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.025, 6, 20), trimM);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.1, 0.82, 1);
  belt.position.y = 0.06;
  spine.add(belt);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.04, 8, 18), trimM);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.54;
  spine.add(collar);
  // Backpack.
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.14), cloth(0x5a4a2e));
  pack.position.set(0, 0.3, -0.2);
  pack.castShadow = true;
  spine.add(pack);
  const roll = capsule(0.06, 0.24, cloth(0x7a2a22));
  roll.rotation.z = Math.PI / 2;
  roll.position.set(0, 0.52, -0.2);
  spine.add(roll);
  // Head and helmet.
  const neck = new THREE.Group();
  neck.position.y = 0.58;
  spine.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), skinM);
  head.position.y = 0.13;
  head.scale.set(0.95, 1.05, 1);
  head.castShadow = true;
  neck.add(head);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.3 }));
    eye.position.set(s * 0.04, 0.14, 0.1);
    neck.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), skinM);
  nose.position.set(0, 0.11, 0.115);
  neck.add(nose);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), helmetM);
  helm.position.y = 0.17;
  helm.castShadow = true;
  neck.add(helm);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.015, 24), helmetM);
  brim.position.set(0, 0.17, 0.02);
  neck.add(brim);
  const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.05, 12), new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.8, roughness: 0.3 }));
  lampBody.rotation.x = Math.PI / 2;
  lampBody.position.set(0, 0.23, 0.12);
  neck.add(lampBody);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.026, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.4, 3.2) }));
  lens.position.set(0, 0.23, 0.146);
  neck.add(lens);
  // Scarf tail that flutters.
  const scarfSegs = [];
  let parent = new THREE.Group();
  parent.position.set(0.06, 0.52, -0.1);
  spine.add(parent);
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Group();
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.1), scarfM);
    p.position.y = -0.05;
    seg.add(p);
    seg.position.y = i === 0 ? 0 : -0.1;
    parent.add(seg);
    scarfSegs.push(seg);
    parent = seg;
  }
  // Arms.
  const arms = [-1, 1].map((s) => {
    const sh = new THREE.Group();
    sh.position.set(s * 0.23, 0.48, 0);
    spine.add(sh);
    const ua = limb(0.06, 0.24, jacketM);
    sh.add(ua);
    const el = new THREE.Group();
    el.position.y = -0.3;
    ua.add(el);
    const fa = limb(0.05, 0.22, jacketM);
    el.add(fa);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), glove);
    hand.position.y = -0.3;
    hand.castShadow = true;
    fa.add(hand);
    return { sh, ua, el, fa };
  });
  // Legs.
  const legs = [-1, 1].map((s) => {
    const hip = new THREE.Group();
    hip.position.set(s * 0.1, -0.02, 0);
    hips.add(hip);
    const th = limb(0.075, 0.32, pantsM);
    hip.add(th);
    const kn = new THREE.Group();
    kn.position.y = -0.4;
    th.add(kn);
    const sh = limb(0.065, 0.3, pantsM);
    kn.add(sh);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.22), bootM);
    boot.position.set(0, -0.4, 0.04);
    boot.castShadow = true;
    sh.add(boot);
    return { hip, th, kn, sh };
  });

  const cur = { ...POSES.stand };
  let target = POSES.stand;
  const lerpPose = (k) => {
    const lp = (a, b) => a + (b - a) * k;
    cur.spine = lp(cur.spine, target.spine);
    cur.head = lp(cur.head, target.head);
    for (const key of ['uaL', 'uaR', 'thL', 'thR']) cur[key] = [lp(cur[key][0], target[key][0]), lp(cur[key][1], target[key][1])];
    for (const key of ['faL', 'faR', 'shL', 'shR']) cur[key] = lp(cur[key], target[key]);
  };
  const apply = (t, bounce) => {
    spine.rotation.x = cur.spine;
    neck.rotation.x = cur.head;
    arms[0].sh.rotation.set(cur.uaL[0], 0, -cur.uaL[1] * 0.5 - 0.1);
    arms[1].sh.rotation.set(cur.uaR[0], 0, -cur.uaR[1] * 0.5 + 0.1);
    arms[0].el.rotation.x = cur.faL;
    arms[1].el.rotation.x = cur.faR;
    legs[0].hip.rotation.set(cur.thL[0], 0, -cur.thL[1]);
    legs[1].hip.rotation.set(cur.thR[0], 0, -cur.thR[1]);
    legs[0].kn.rotation.x = cur.shL;
    legs[1].kn.rotation.x = cur.shR;
    hips.position.y = 0.92 + bounce;
  };
  return {
    group: root,
    hips,
    setPose(name, instant = false) { target = POSES[name] || POSES.stand; if (instant) { lerpPose(1); apply(0, 0); } },
    /** wind: 0..1 flutter strength; bounce: vertical bob in metres. */
    update(dt, t, { wind = 0.3, bounce = 0, wave = false } = {}) {
      lerpPose(Math.min(1, dt * 8));
      apply(t, bounce);
      if (wave) arms[1].el.rotation.x = -0.4 + Math.sin(t * 9) * 0.5;
      scarfSegs.forEach((s, i) => { s.rotation.x = -wind * (1.1 + i * 0.1) + Math.sin(t * 14 - i * 1.2) * 0.25 * (0.3 + wind); s.rotation.z = Math.sin(t * 9 - i) * 0.15 * wind; });
    },
  };
}
