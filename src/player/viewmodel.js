// The pickaxe in your hands: gloved hands, a weighty swing, idle sway, an
// equip animation and an aurora trail for pickaxes that have one. Rendered in
// its own overlay scene so it never clips into rock.
import * as THREE from 'three';
import { buildPickaxe } from '../models/pickaxes.js';
import { furMaps } from '../gfx/textures.js';

const ease = {
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inQuad: (t) => t * t,
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
};

export class Viewmodel {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.rig = new THREE.Group();
    this.rig.position.set(0.4, -0.5, -0.62);
    this.root.add(this.rig);
    this.holder = new THREE.Group();
    this.rig.add(this.holder);
    this.pick = null;
    this.swingT = -1;
    this.pose = { rx: -0.25, ry: -1.15, rz: 0.35 };
    this.swingDur = 0.56;
    this.impactFired = false;
    this.onImpact = null;
    this.equipT = 1;
    this.visible = true;
    this.trailPts = [];
    this.trail = null;
    this.tipWorld = new THREE.Vector3();
    this.buildHands();
    // Lights for the overlay scene.
    const hemi = new THREE.HemisphereLight(0x8a9ab8, 0x2a1a10, 0.6);
    const key = new THREE.PointLight(0xffc89a, 2.2, 4, 1.5);
    key.position.set(-0.4, 0.3, 0.2);
    this.root.add(key);
    this.keyLight = key;
    this.glowLight = new THREE.PointLight(0x66ccff, 0, 3, 1.5);
    this.glowLight.position.set(0.1, 0.2, -1.2);
    this.root.add(this.glowLight);
    scene.add(hemi);
  }

  buildHands() {
    const fur = furMaps(256, 9);
    const glove = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.72, normalMap: fur.normalMap, normalScale: new THREE.Vector2(0.25, 0.25) });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x2b2824, roughness: 0.95, normalMap: fur.normalMap, normalScale: new THREE.Vector2(0.8, 0.8) });
    const cuffMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.8 });
    const up = new THREE.Vector3(0, 1, 0);
    const makeArm = (dir) => {
      const g = new THREE.Group();
      const fist = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.045, 4, 10), glove);
      fist.rotation.x = Math.PI / 2;
      fist.scale.set(1.15, 1, 1);
      const knuckles = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.05, 3, 6), glove);
      knuckles.rotation.x = Math.PI / 2;
      knuckles.position.set(0.03, 0.012, 0);
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.035, 3, 6), glove);
      thumb.position.set(-0.02, 0.035, -0.012);
      thumb.rotation.z = 0.9;
      const d = dir.clone().normalize();
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.06, 0.55, 12), sleeve);
      arm.quaternion.setFromUnitVectors(up, d);
      arm.position.copy(d).multiplyScalar(0.33);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 12), cuffMat);
      cuff.quaternion.copy(arm.quaternion);
      cuff.position.copy(d).multiplyScalar(0.07);
      g.add(fist, knuckles, thumb, arm, cuff);
      g.traverse((o) => { o.castShadow = false; });
      return g;
    };
    this.rightHand = makeArm(new THREE.Vector3(0.25, -0.55, 0.8));
    this.rightHand.position.set(0, 0.05, 0);
    this.leftHand = makeArm(new THREE.Vector3(-0.55, -0.45, 0.7));
    this.leftHand.position.set(0, 0.3, 0);
    this.holder.add(this.rightHand, this.leftHand);
  }

  setPickaxe(id, opts) {
    if (this.pick) this.holder.remove(this.pick.group);
    this.pick = buildPickaxe(id, opts);
    this.pick.group.traverse((o) => { o.castShadow = false; });
    this.holder.add(this.pick.group);
    if (this.trail) { this.root.remove(this.trail); this.trail.geometry.dispose(); this.trail = null; }
    if (this.pick.group.userData.trail) this.makeTrail(this.pick.group.userData.trail);
    this.equipT = 0;
  }

  makeTrail(color) {
    const N = 24;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    const alpha = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { alpha[i * 2] = alpha[i * 2 + 1] = 1 - i / N; }
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    const idx = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color }, uTime: { value: 0 } },
      vertexShader: 'attribute float aAlpha; varying float vA; varying float vS; void main(){ vA = aAlpha; vS = float(gl_VertexID % 2); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uTime; varying float vA; varying float vS; void main(){ vec3 c = mix(uColor, uColor.bgr, 0.5 + 0.5*sin(vA*6.0 + uTime*3.0)); gl_FragColor = vec4(c * vA * vA, vA * vA * (1.0 - vS*0.6)); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.trail = new THREE.Mesh(geo, mat);
    this.trail.frustumCulled = false;
    this.root.add(this.trail);
    this.trailN = N;
    this.trailPts = [];
  }

  /** Start a swing; returns false if one is already running. */
  swing() {
    if (this.swingT >= 0 || this.equipT < 1) return false;
    this.swingT = 0;
    this.impactFired = false;
    return true;
  }

  get swinging() { return this.swingT >= 0; }

  update(dt, t, { speed = 0, mining = false, bob = 0, glowColor = null, glow = 0 } = {}) {
    this.root.visible = this.visible;
    this.root.position.copy(this.camera.position);
    this.root.quaternion.copy(this.camera.quaternion);
    if (this.pick) this.pick.update(t, dt);
    // Base pose plus sway.
    let rx = this.pose.rx, ry = this.pose.ry, rz = this.pose.rz, px = 0, py = 0, pz = 0;
    px += Math.cos(bob) * 0.012 * speed;
    py += Math.abs(Math.sin(bob)) * 0.016 * speed + Math.sin(t * 1.3) * 0.004;
    if (this.swingT >= 0) {
      this.swingT += dt / this.swingDur;
      const s = this.swingT;
      if (s < 0.45) {
        const k = ease.inOutSine(s / 0.45);
        rx += 1.05 * k; pz += 0.06 * k; py += 0.08 * k; rz -= 0.15 * k;
      } else if (s < 0.62) {
        const k = ease.inQuad((s - 0.45) / 0.17);
        rx += 1.05 - 2.35 * k; pz += 0.06 - 0.16 * k; py += 0.08 - 0.12 * k; rz -= 0.15 - 0.1 * k;
        if (k >= 1 && !this.impactFired) { this.impactFired = true; if (this.onImpact) this.onImpact(); }
      } else {
        const k = ease.outCubic((s - 0.62) / 0.38);
        if (!this.impactFired) { this.impactFired = true; if (this.onImpact) this.onImpact(); }
        rx += -1.3 * (1 - k); pz += -0.1 * (1 - k); py += -0.04 * (1 - k); rz -= 0.05 * (1 - k);
      }
      if (this.swingT >= 1) this.swingT = mining ? 0 : -1, this.impactFired = false;
    }
    if (this.equipT < 1) {
      this.equipT = Math.min(1, this.equipT + dt * 1.6);
      const k = ease.outBack(this.equipT);
      py -= (1 - k) * 0.6;
      rx -= (1 - k) * 0.8;
    }
    this.holder.rotation.set(rx, ry, rz);
    this.holder.position.set(px, py, pz);
    this.glowLight.intensity = glow;
    if (glowColor) this.glowLight.color.copy(glowColor);
    // Trail in camera space.
    if (this.trail && this.pick) {
      this.trail.material.uniforms.uTime.value = t;
      const tipL = new THREE.Vector3();
      const baseL = new THREE.Vector3();
      this.pick.tip.updateWorldMatrix(true, false);
      this.pick.tip.getWorldPosition(tipL);
      this.pick.head.getWorldPosition(baseL);
      this.root.worldToLocal(tipL);
      this.root.worldToLocal(baseL);
      this.trailPts.unshift([tipL, baseL]);
      if (this.trailPts.length > this.trailN) this.trailPts.pop();
      const pos = this.trail.geometry.attributes.position;
      for (let i = 0; i < this.trailN; i++) {
        const p = this.trailPts[Math.min(i, this.trailPts.length - 1)];
        pos.setXYZ(i * 2, p[0].x, p[0].y, p[0].z);
        pos.setXYZ(i * 2 + 1, p[1].x, p[1].y, p[1].z);
      }
      pos.needsUpdate = true;
    }
    if (this.pick) this.pick.tip.getWorldPosition(this.tipWorld);
  }
}
