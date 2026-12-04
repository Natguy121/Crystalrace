// CPU-simulated particle pools rendered as point sprites, plus physically
// simulated debris (rock fragments, crystal shards, coins) as instanced meshes
// that bounce off the cave field.
import * as THREE from 'three';
import { softSprite } from './textures.js';

const PVERT = /* glsl */ `
attribute float aSize; attribute vec4 aColor; attribute float aRot;
varying vec4 vColor; varying float vRot;
uniform float uScale;
void main(){
  vColor = aColor; vRot = aRot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.05, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const PFRAG = /* glsl */ `
uniform sampler2D tSprite; varying vec4 vColor; varying float vRot;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float s = sin(vRot), co = cos(vRot);
  c = vec2(c.x * co - c.y * s, c.x * s + c.y * co) + 0.5;
  vec4 t = texture2D(tSprite, c);
  gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
  if (gl_FragColor.a < 0.003) discard;
}`;

export class Particles {
  constructor({ max = 3000, additive = true, texture = softSprite(), depthTest = true } = {}) {
    this.max = max;
    this.count = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 4);
    this.base = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.fadeIn = new Float32Array(max);
    this.attract = new Float32Array(max * 4); // target xyz + strength
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aRot = new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aColor', this.aCol);
    g.setAttribute('aSize', this.aSize);
    g.setAttribute('aRot', this.aRot);
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tSprite: { value: texture }, uScale: { value: 300 } },
      vertexShader: PVERT,
      fragmentShader: PFRAG,
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 10 : 9;
    this.budget = 1;
  }

  setViewportHeight(h) { this.mat.uniforms.uScale.value = h * 0.5; }

  /** Emit one particle. Colours are linear RGB; values above 1 bloom. */
  emit(x, y, z, vx, vy, vz, o = {}) {
    if (this.count >= this.max) return -1;
    const i = this.count++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    const col = o.color || [1, 1, 1];
    this.base[i * 4] = col[0]; this.base[i * 4 + 1] = col[1]; this.base[i * 4 + 2] = col[2]; this.base[i * 4 + 3] = o.alpha ?? 1;
    this.size0[i] = o.size ?? 0.1;
    this.life[i] = 0;
    this.maxLife[i] = o.life ?? 1;
    this.grav[i] = o.gravity ?? 0;
    this.drag[i] = o.drag ?? 0;
    this.grow[i] = o.grow ?? 0;
    this.rot[i] = o.rot ?? Math.random() * 6.28;
    this.spin[i] = o.spin ?? 0;
    this.fadeIn[i] = o.fadeIn ?? 0;
    if (o.attract) { this.attract[i * 4] = o.attract[0]; this.attract[i * 4 + 1] = o.attract[1]; this.attract[i * 4 + 2] = o.attract[2]; this.attract[i * 4 + 3] = o.attract[3]; }
    else this.attract[i * 4 + 3] = 0;
    return i;
  }

  /** Emit `n` particles around a point. */
  burst(pos, n, o = {}) {
    n = Math.round(n * this.budget);
    const sp = o.speed ?? 3, spread = o.spread ?? 1;
    for (let k = 0; k < n; k++) {
      let dx = Math.random() * 2 - 1, dy = Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      if (o.dir) { dx = dx * spread + o.dir.x; dy = dy * spread + o.dir.y; dz = dz * spread + o.dir.z; }
      const s = sp * (0.4 + Math.random() * 0.6);
      const r = o.radius ?? 0;
      const col = typeof o.color === 'function' ? o.color(k) : o.color;
      this.emit(pos.x + (Math.random() - 0.5) * r, pos.y + (Math.random() - 0.5) * r, pos.z + (Math.random() - 0.5) * r, dx * s, dy * s + (o.up ?? 0), dz * s, {
        ...o, color: col, size: (o.size ?? 0.1) * (0.6 + Math.random() * 0.8), life: (o.life ?? 1) * (0.6 + Math.random() * 0.6),
      });
    }
  }

  update(dt) {
    let i = 0;
    while (i < this.count) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) { this.kill(i); continue; }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      const i3 = i * 3;
      this.v[i3] *= d; this.v[i3 + 1] = this.v[i3 + 1] * d - this.grav[i] * dt; this.v[i3 + 2] *= d;
      const s = this.attract[i * 4 + 3];
      if (s > 0) {
        this.v[i3] += (this.attract[i * 4] - this.p[i3]) * s * dt;
        this.v[i3 + 1] += (this.attract[i * 4 + 1] - this.p[i3 + 1]) * s * dt;
        this.v[i3 + 2] += (this.attract[i * 4 + 2] - this.p[i3 + 2]) * s * dt;
      }
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      const fin = this.fadeIn[i] > 0 ? Math.min(1, this.life[i] / this.fadeIn[i]) : 1;
      const a = (1 - t * t) * fin;
      this.c[i * 4] = this.base[i * 4]; this.c[i * 4 + 1] = this.base[i * 4 + 1]; this.c[i * 4 + 2] = this.base[i * 4 + 2];
      this.c[i * 4 + 3] = this.base[i * 4 + 3] * a;
      this.size[i] = this.size0[i] * (1 + this.grow[i] * t);
      this.rot[i] += this.spin[i] * dt;
      i++;
    }
    this.points.geometry.setDrawRange(0, this.count);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aRot.needsUpdate = true;
  }

  kill(i) {
    const j = --this.count;
    if (i === j) return;
    for (let k = 0; k < 3; k++) { this.p[i * 3 + k] = this.p[j * 3 + k]; this.v[i * 3 + k] = this.v[j * 3 + k]; }
    for (let k = 0; k < 4; k++) { this.c[i * 4 + k] = this.c[j * 4 + k]; this.base[i * 4 + k] = this.base[j * 4 + k]; this.attract[i * 4 + k] = this.attract[j * 4 + k]; }
    this.size[i] = this.size[j]; this.size0[i] = this.size0[j]; this.rot[i] = this.rot[j]; this.spin[i] = this.spin[j];
    this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.grav[i] = this.grav[j]; this.drag[i] = this.drag[j];
    this.grow[i] = this.grow[j]; this.fadeIn[i] = this.fadeIn[j];
  }

  clear() { this.count = 0; this.points.geometry.setDrawRange(0, 0); }
}

/**
 * Instanced debris with simple rigid-ish physics: gravity, bounces off the
 * provided field (or a flat floor), spin, friction and fade-out by shrinking.
 */
export class Debris {
  constructor(geometry, material, max = 300, field = null, normalFn = null) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.max = max;
    this.items = [];
    this.field = field;
    this.normalFn = normalFn;
    this.floorY = null;
    this.dummy = new THREE.Object3D();
    this.n = new THREE.Vector3();
    this.hasColor = false;
    this.onImpact = null;
  }

  spawn(pos, vel, o = {}) {
    if (this.items.length >= this.max) this.items.shift();
    const it = {
      p: pos.clone(), v: vel.clone(),
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)),
      w: new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18),
      s: o.scale ?? 0.08, life: 0, maxLife: o.life ?? 4, color: o.color, rest: o.restitution ?? 0.35, gravity: o.gravity ?? 9.8,
      impacts: 0,
    };
    this.items.push(it);
    if (o.color) {
      this.hasColor = true;
    }
    return it;
  }

  update(dt) {
    const q = new THREE.Quaternion();
    for (let k = this.items.length - 1; k >= 0; k--) {
      const it = this.items[k];
      it.life += dt;
      if (it.life > it.maxLife) { this.items.splice(k, 1); continue; }
      it.v.y -= it.gravity * dt;
      it.p.addScaledVector(it.v, dt);
      let hit = false;
      if (this.field) {
        const d = this.field(it.p.x, it.p.y, it.p.z);
        if (d < it.s * 0.6) {
          this.normalFn(it.p.x, it.p.y, it.p.z, this.n);
          it.p.addScaledVector(this.n, it.s * 0.6 - d);
          const vn = it.v.dot(this.n);
          if (vn < 0) { it.v.addScaledVector(this.n, -(1 + it.rest) * vn); hit = -vn; }
        }
      } else if (this.floorY !== null && it.p.y < this.floorY + it.s * 0.5) {
        it.p.y = this.floorY + it.s * 0.5;
        if (it.v.y < 0) { hit = -it.v.y; it.v.y *= -it.rest; }
      }
      if (hit) {
        it.v.multiplyScalar(0.7);
        it.w.multiplyScalar(0.6);
        if (hit > 1.2 && this.onImpact && it.impacts++ < 3) this.onImpact(it.p, hit);
      }
      const wl = it.w.length();
      if (wl > 1e-3) { q.setFromAxisAngle(this.n.copy(it.w).divideScalar(wl), wl * dt); it.q.premultiply(q); }
      const fade = Math.min(1, (it.maxLife - it.life) / 0.6);
      this.dummy.position.copy(it.p);
      this.dummy.quaternion.copy(it.q);
      this.dummy.scale.setScalar(it.s * fade);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(k, this.dummy.matrix);
      if (this.hasColor && it.color) this.mesh.setColorAt(k, it.color);
    }
    this.mesh.count = this.items.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { this.items.length = 0; this.mesh.count = 0; }
}
