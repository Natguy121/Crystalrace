// Other players in your online room, drawn as little miners with name tags.
import * as THREE from 'three';
import { textTexture } from '../gfx/textures.js';
import { groundBelow } from './cave.js';

function hue(uid) { let h = 0; for (const c of uid) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 360) / 360; }

function makeAvatar(p) {
  const g = new THREE.Group();
  const col = new THREE.Color().setHSL(hue(p.uid), 0.65, 0.5);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.8, 6, 12), new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 }));
  body.position.y = 0.75;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), new THREE.MeshStandardMaterial({ color: 0xf0c8a0, roughness: 0.7 }));
  head.position.y = 1.5;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.29, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffc030, roughness: 0.4, metalness: 0.3 }));
  helmet.position.y = 1.55;
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.5, 2) }));
  lamp.position.set(0, 1.68, -0.26);
  const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  eyes.position.set(0, 1.5, -0.25);
  const pick = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.8, 6), new THREE.MeshStandardMaterial({ color: 0x6a4a2a }));
  const headM = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0xb0b8c0, metalness: 0.8, roughness: 0.3 }));
  headM.position.y = 0.4;
  pick.add(handle, headM);
  pick.position.set(0.42, 0.9, -0.1);
  pick.rotation.x = -0.5;
  const tex = textTexture(p.name || '?', { w: 512, h: 112, font: 'bold 64px sans-serif', color: '#ffffff', stroke: '#000000' });
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  tag.scale.set(1.6, 0.35, 1);
  tag.position.y = 2.15;
  g.add(body, head, helmet, lamp, eyes, pick, tag);
  g.userData = { pick, body, target: new THREE.Vector3(p.x, p.y, p.z), yaw: p.yaw || 0, name: p.name };
  g.position.set(p.x, p.y, p.z);
  return g;
}

export class Avatars {
  constructor(scene) { this.scene = scene; this.map = new Map(); }
  sync(players, myWorld) {
    const seen = new Set();
    for (const p of players.values()) {
      if ((p.world ?? 0) !== myWorld) continue;
      seen.add(p.uid);
      let a = this.map.get(p.uid);
      if (!a || a.userData.name !== p.name) { if (a) this.remove(p.uid); a = makeAvatar(p); this.scene.add(a); this.map.set(p.uid, a); }
      a.userData.target.set(p.x, p.y, p.z);
      a.userData.yaw = p.yaw || 0;
      a.userData.mining = !!p.mining;
    }
    for (const id of [...this.map.keys()]) if (!seen.has(id)) this.remove(id);
  }
  remove(id) {
    const a = this.map.get(id);
    if (!a) return;
    this.scene.remove(a);
    a.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    this.map.delete(id);
  }
  clear() { for (const id of [...this.map.keys()]) this.remove(id); }
  update(dt, t) {
    for (const a of this.map.values()) {
      const u = a.userData;
      const before = a.position.clone();
      a.position.lerp(u.target, Math.min(1, dt * 8));
      const gy = groundBelow(a.position.x, a.position.y + 1.5, a.position.z, 4);
      if (Number.isFinite(gy)) a.position.y = gy;
      let d = u.yaw - a.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      a.rotation.y += d * Math.min(1, dt * 10);
      const speed = before.distanceTo(a.position) / Math.max(dt, 1e-3);
      u.body.position.y = 0.75 + (speed > 0.3 ? Math.abs(Math.sin(t * 10)) * 0.08 : 0);
      u.pick.rotation.x = u.mining ? -0.5 - Math.abs(Math.sin(t * 9)) * 1.4 : -0.5;
    }
  }
}
