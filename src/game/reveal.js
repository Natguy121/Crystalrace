// Ore reveals. The rarer the ore, the longer and wilder the reveal. Every
// tier has its own colour, camera move, particles and sound. Secret and above
// open with a fake-out glow of a lower tier before breaking into the true
// colour. The first find of a tier always plays in full; later finds can be
// skipped with a click.
import * as THREE from 'three';
import { TIERS, TIER_INDEX, FAKEOUT_FROM, tierOf } from '../data/tiers.js';
import { buildOreModel } from '../models/ores.js';
import { makeText3D } from '../gfx/text3d.js';
import { softSprite, sparkleSprite, featherSprite, runeTexture, starfieldTexture, codeTexture, rockMaps } from '../gfx/textures.js';
import { caveField, groundBelow } from '../world/cave.js';
import { audio } from '../audio/audio.js';
import { formatBig } from '../core/bignum.js';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ease = {
  out: (t) => 1 - Math.pow(1 - t, 3),
  in: (t) => t * t * t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2),
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const linear = (c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; };

/** Additive shader for light pillars and beams: vertical fade + scrolling streaks. */
function beamMaterial(color, opacity = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uOpacity: { value: opacity } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){
        float edge = pow(abs(dot(vN, vV)), 1.6);
        float streak = 0.65 + 0.35 * sin(vUv.x * 40.0 + vUv.y * 6.0 - uTime * 6.0);
        float fade = smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
        float a = edge * streak * fade * uOpacity;
        gl_FragColor = vec4(uColor * a * 0.9, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

function skyMaterial(kind) {
  return new THREE.ShaderMaterial({
    uniforms: { tStars: { value: starfieldTexture(1024, kind === 'space' ? 41 : 31, true) }, uTime: { value: 0 }, uOpacity: { value: 0 }, uAurora: { value: kind === 'night' ? 1 : 0 } },
    vertexShader: 'varying vec3 vDir; varying vec2 vUv; void main(){ vDir = normalize(position); vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tStars; uniform float uTime; uniform float uOpacity; uniform float uAurora; varying vec3 vDir; varying vec2 vUv;
      void main(){
        vec3 s = texture2D(tStars, vUv * vec2(4.0, 2.0)).rgb * 1.6;
        vec3 col = s + vec3(0.01, 0.015, 0.04);
        if (uAurora > 0.0) {
          float h = vDir.y;
          float band = sin(vDir.x * 6.0 + uTime * 0.4 + sin(vDir.z * 4.0 + uTime * 0.3) * 2.0);
          float a = smoothstep(0.15, 0.5, h) * smoothstep(0.95, 0.5, h) * (0.5 + 0.5 * band);
          col += mix(vec3(0.1, 1.2, 0.6), vec3(0.6, 0.2, 1.2), 0.5 + 0.5 * sin(vDir.x * 3.0 + uTime * 0.2)) * a * 0.9;
          col += vec3(0.02, 0.03, 0.08) * (1.0 - h);
        }
        gl_FragColor = vec4(col, uOpacity);
      }`,
    side: THREE.BackSide, transparent: true, depthWrite: false,
  });
}

export class RevealDirector {
  constructor(ctx) {
    this.ctx = ctx;
    this.worldShown = true;
    const setWorld = ctx.setWorldVisible;
    ctx.setWorldVisible = (v) => { this.worldShown = v; setWorld(v); };
    this.active = false;
    this.timeScale = 1;
    this.fx = new THREE.Group();
    ctx.scene.add(this.fx);
    this.camPos = V();
    this.camLook = V();
    this.lookCur = V();
    this.fov = 75;
  }

  // ---------------------------------------------------------- toolkit
  at(t, fn) { this.events.push({ t, fn, done: false }); }
  during(t0, t1, fn) { this.spans.push({ t0, t1, fn }); }
  add(o) { this.fx.add(o); return o; }
  addCleanup(fn) { this.cleanups.push(fn); }

  shake(a) { this.shakeAmt = Math.max(this.shakeAmt, a * (this.reduce ? 0.2 : 1)); }
  flash(color = '#ffffff', amount = 0.8) {
    const c = new THREE.Color(color);
    this.flashCol = c;
    this.flashAmt = Math.max(this.flashAmt, Math.min(0.45, amount) * (this.reduce ? 0.15 : 1));
  }
  glitch(a) { this.glitchAmt = Math.max(this.glitchAmt, a * (this.reduce ? 0.1 : 1)); }

  light(color, intensity = 10, distance = 14, pos = this.P) {
    const l = new THREE.PointLight(color, intensity, distance, 1.6);
    l.position.copy(pos);
    this.add(l);
    return l;
  }

  ring({ pos = this.P, color = '#ffffff', from = 0.2, to = 4, dur = 0.8, thickness = 0.05, axis = 'y', opacity = 1 }) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, thickness, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    if (axis === 'y') m.rotation.x = Math.PI / 2;
    else if (axis === 'view') m.lookAt(this.ctx.camera.position);
    m.position.copy(pos);
    this.add(m);
    const start = this.t;
    this.during(start, start + dur, (k) => { const e = ease.out(k); m.scale.setScalar(from + (to - from) * e); m.material.opacity = opacity * (1 - k); m.visible = k < 1; });
    return m;
  }

  /** Particles converging on or bursting from a point, with colour as linear rgb. */
  burst(pos, n, o) { this.ctx.sparks.burst(pos, n, o); }

  // --------------------------------------------------------- public API
  /**
   * Play a reveal. Resolves when the player dismisses the card.
   * info = { ore, variant, luck, value, origin, firstTier, skippable }
   */
  play(info) {
    this.ctx.onReveal?.(true);
    const { ctx } = this;
    this.info = info;
    this.reduce = ctx.settings().reduceFlashing;
    this.active = true;
    this.t = 0;
    this.events = [];
    this.spans = [];
    this.cleanups = [];
    this.shakeAmt = 0;
    this.flashAmt = 0;
    this.flashCol = new THREE.Color(1, 1, 1);
    this.glitchAmt = 0;
    this.timeScale = 1;
    this.phase = 'play';
    this.skipped = false;
    this.cardShown = false;
    this.noDOF = false;
    this.traitStarted = false;
    const tierIdx = TIER_INDEX[info.ore.tier];
    this.tierIdx = tierIdx;
    this.tier = TIERS[tierIdx];
    const cam = ctx.camera;
    this.fov = ctx.settings().fov;
    this.startPos = cam.position.clone();
    this.startQuat = cam.quaternion.clone();
    // Presentation point in front of the player, kept inside the air.
    const eye = cam.position.clone();
    const fwd = V(0, 0, -1).applyQuaternion(cam.quaternion);
    fwd.y = 0; fwd.normalize();
    let dist = 2.1;
    let P = eye.clone().addScaledVector(fwd, dist);
    while (dist > 0.9 && caveField(P.x, P.y, P.z) < 0.55) { dist -= 0.2; P = eye.clone().addScaledVector(fwd, dist); }
    P.y = Math.max(P.y - 0.12, groundBelow(P.x, P.y, P.z, 4) + 0.75);
    this.P = P;
    this.fwd = fwd;
    this.side = V().crossVectors(fwd, V(0, 1, 0)).normalize();
    this.floorY = groundBelow(P.x, P.y, P.z, 4);
    this.origin = info.origin.clone();
    this.camPos.copy(eye);
    this.camLook.copy(info.origin);
    this.lookCur.copy(eye).add(V(0, 0, -1).applyQuaternion(cam.quaternion).multiplyScalar(2));
    this.camLerp = 6;
    // The ore itself, hidden until its tier's script brings it in.
    this.model = buildOreModel(info.ore, info.variant.id, { transmission: ctx.quality.transmission });
    this.model.group.position.copy(this.origin);
    this.model.group.scale.setScalar(0.001);
    this.add(this.model.group);
    this.oreScale = 1;
    // Tier colour light.
    this.tierLight = this.light(this.tier.color, 0, 16);
    this.colorNow = new THREE.Color(this.tier.color);
    const duration = this.script(tierIdx);
    this.duration = duration;
    this.at(duration, () => this.finale());
    ctx.post.setDOF(1, dist);
    if (tierIdx >= TIER_INDEX.Legendary) audio.setMusic('reveal');
    return new Promise((res) => { this.resolve = res; });
  }

  /** Click: skip if allowed, or dismiss the card. */
  click() {
    if (!this.active) return;
    if (this.phase === 'card') { if (this.t - this.cardAt > 0.35) this.dismiss(); return; }
    if (this.info.skippable && !this.skipped) {
      this.skipped = true;
      // Run every pending event in order, then the finale.
      this.t = this.duration;
      this.runEvents(true);
    }
  }

  dismiss() {
    this.phase = 'out';
    this.outT = 0;
    this.ctx.ui.hideRevealCard();
    audio.coins(5);
  }

  finale() {
    if (this.cardShown || this.traitStarted) return;
    this.model.group.position.copy(this.P);
    this.model.group.scale.setScalar(this.oreScale);
    this.model.group.visible = true;
    const trait = this.info.trait;
    if (trait && trait.mult > 1) {
      this.traitStarted = true;
      this.phase = 'trait';
      const dur = this.traitFlourish(trait.id);
      this.at(this.t + dur, () => this.showCard());
    } else this.showCard();
  }

  /** The end-of-reveal flourish for an ore trait. Returns its length in seconds. */
  traitFlourish(id) {
    const g = this.model.group;
    const t0 = this.t;
    const base = this.oreScale;
    const col = new THREE.Color(this.info.trait.color);
    const banner = (text) => this.ctx.ui.toast(`<b style="color:${this.info.trait.color};font-size:18px">${text}</b>`);
    this.camLook.copy(this.P);
    if (id === 'big') {
      // Wobble, squash, then pop up to double size with a shockwave.
      audio.riser(0.8, 0.3, 300, 1400);
      this.during(t0, t0 + 0.8, (k, dt, t) => { const w = Math.sin(t * 40) * 0.08 * k; g.scale.set(base * (1 + w), base * (1 - w), base * (1 + w)); });
      this.at(t0 + 0.8, () => { audio.boom(0.7, 50); this.shake(0.5); this.flash(this.info.trait.color, 0.3); this.ring({ color: this.info.trait.color, to: 3, dur: 0.6 }); this.burst(this.P, 80, { speed: 3, size: 0.07, life: 1.1, drag: 1.6, color: () => [col.r * 3, col.g * 3, col.b * 3] }); banner('BIG!'); });
      this.during(t0 + 0.8, t0 + 1.5, (k) => { this.oreScale = base * (1 + 0.6 * ease.back(k)); g.scale.setScalar(this.oreScale); });
      return 1.6;
    }
    if (id === 'huge') {
      // Rumble, camera pulls way back, the ore grows in steps and slams down.
      audio.rumble(2.2, 0.5);
      const back = this.camPos.clone();
      this.during(t0, t0 + 0.6, (k) => { this.camPos.copy(back).addScaledVector(this.fwd, -1.8 * ease.inOut(k)).add(V(0, 0.6 * k, 0)); this.shakeAmt = Math.max(this.shakeAmt, 0.25); });
      for (let i = 0; i < 3; i++) {
        this.at(t0 + 0.6 + i * 0.45, () => { audio.boom(0.6 + i * 0.15, 40 - i * 6); this.shake(0.5 + i * 0.25); this.ring({ pos: V(this.P.x, this.floorY + 0.05, this.P.z), color: this.info.trait.color, to: 2 + i * 1.5, dur: 0.6 }); });
        this.during(t0 + 0.6 + i * 0.45, t0 + 0.95 + i * 0.45, (k) => { this.oreScale = base * (1 + (i + ease.back(k)) * 0.55); g.scale.setScalar(this.oreScale); });
      }
      this.at(t0 + 2.1, () => { this.flash(this.info.trait.color, 0.4); audio.shockwave(); this.burst(this.P, 160, { speed: 4.5, size: 0.09, life: 1.4, drag: 1.3, color: () => [col.r * 3, col.g * 3, col.b * 3] }); this.burst(V(this.P.x, this.floorY + 0.1, this.P.z), 80, { speed: 2, up: 2, size: 0.12, life: 1.5, gravity: 5, color: () => [0.5, 0.45, 0.4] }); banner('HUGE!!'); });
      this.during(t0 + 2.1, t0 + 2.6, (k, dt, t) => { g.rotation.y += dt * 6 * (1 - k); });
      return 2.8;
    }
    if (id === 'fire') {
      // The ore ignites: flames swirl up around it, then it bursts into a fireball.
      const fl = this.light('#ff6a20', 0, 10);
      audio.roar?.('fire');
      this.during(t0, t0 + 2.0, (k, dt, t) => {
        fl.intensity = 10 + Math.sin(t * 30) * 3 + k * 10;
        const n = Math.ceil(dt * 120);
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, r = 0.25 + Math.random() * 0.25 * this.oreScale;
          const p = V(this.P.x + Math.cos(a) * r, this.P.y - 0.3 + Math.random() * 0.2, this.P.z + Math.sin(a) * r);
          this.ctx.sparks.emit?.(p.x, p.y, p.z, -Math.sin(a) * 0.8, 1.6 + Math.random() * 1.4, Math.cos(a) * 0.8, { size: 0.09 + Math.random() * 0.08, life: 0.7, color: Math.random() < 0.5 ? [4, 1.4, 0.2] : [4, 2.6, 0.5], drag: 1, gravity: -1.5 });
        }
        g.rotation.y += dt * (2 + k * 8);
      });
      this.at(t0 + 2.0, () => { audio.boom(0.9, 55); this.shake(0.7); this.flash('#ff7a2a', 0.4); this.ring({ color: '#ff8a30', to: 3.5, dur: 0.7, axis: 'view' }); this.burst(this.P, 200, { speed: 4, size: 0.1, life: 1.2, drag: 1.4, color: () => (Math.random() < 0.5 ? [4, 1.2, 0.2] : [4, 2.8, 0.6]) }); fl.intensity = 30; banner('🔥 FIRE! 🔥'); });
      this.during(t0 + 2.0, t0 + 2.6, (k) => { fl.intensity = 30 * (1 - k) + 4; });
      return 2.7;
    }
    if (id === 'glitch') {
      // Reality stutters: the ore teleports around, the screen tears, then it snaps back.
      audio.glitch(2.2);
      const home = this.P.clone();
      let next = 0;
      this.during(t0, t0 + 2.2, (k, dt, t) => {
        this.glitchAmt = Math.max(this.glitchAmt, 0.5 + 0.5 * Math.abs(Math.sin(t * 13)));
        if (t > next) {
          next = t + 0.06 + Math.random() * 0.12;
          g.position.copy(home).add(V((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6));
          const s = this.oreScale * (0.5 + Math.random() * 1.2);
          g.scale.set(s * (0.6 + Math.random() * 0.8), s, s * (0.6 + Math.random() * 0.8));
          g.rotation.set(Math.random() * 6, Math.random() * 6, 0);
          if (Math.random() < 0.3) { this.flash(Math.random() < 0.5 ? '#ff2a6a' : '#2affd0', 0.25); audio.typeBlips?.(2); }
        }
      });
      this.at(t0 + 2.2, () => { g.position.copy(home); g.scale.setScalar(this.oreScale); g.rotation.set(0, 0, 0); this.glitchAmt = 1; this.flash('#40ff90', 0.35); this.shake(0.6); audio.boom(0.6, 70); this.burst(this.P, 120, { speed: 3.5, size: 0.06, life: 1, drag: 1.5, color: () => [[3, 0.3, 1], [0.3, 3, 2], [0.4, 1, 3]][Math.floor(Math.random() * 3)] }); banner('G̷L̸I̶T̵C̷H̸'); });
      return 2.5;
    }
    return 0;
  }

  showCard() {
    if (this.cardShown) return;
    this.cardShown = true;
    const { ore, variant, trait, luck, value, firstTier } = this.info;
    // Ore at the presentation point, full size, with the name in 3D letters.
    this.model.group.position.copy(this.P);
    this.model.group.scale.setScalar(this.oreScale);
    this.model.group.visible = true;
    const t = this.tier;
    const col = t.prismatic || t.shifting ? '#ffffff' : t.name === 'Secret' ? t.accent : t.color;
    const shown = trait && trait.mult > 1 ? `${trait.name} ${ore.name}` : ore.name;
    this.nameText = makeText3D(shown, { color: col, edge: new THREE.Color(col).multiplyScalar(0.25).getStyle(), height: shown.length > 18 ? 0.17 : 0.22 });
    this.nameLift = 0.52 + (this.oreScale - 1) * 0.45;
    this.nameText.group.position.copy(this.P).add(V(0, this.nameLift, 0));
    this.nameText.group.lookAt(this.ctx.camera.position.clone().setY(this.nameText.group.position.y));
    this.nameText.group.scale.setScalar(0.001);
    this.add(this.nameText.group);
    this.nameIn = 0;
    this.ctx.ui.revealCard({ ore, variant, trait, luck, value, firstTier, skippable: true });
    this.phase = 'card';
    this.cardAt = this.t;
    this.tierLight.intensity = Math.max(this.tierLight.intensity, 6);
    // Variant flourish.
    if (variant.id === 'shiny') {
      this.burst(this.P, 90, { speed: 2.4, size: 0.07, life: 1.4, color: () => [3, 2.5, 1.2], drag: 1.5, texture: sparkleSprite() });
      audio.sparkle(14, 0.35);
    } else if (variant.id === 'rainbow') {
      this.burst(this.P, 220, { speed: 3.2, size: 0.08, life: 1.8, drag: 1.3, color: () => { const c = new THREE.Color().setHSL(Math.random(), 1, 0.6); return [c.r * 3, c.g * 3, c.b * 3]; } });
      audio.sparkle(24, 0.4); audio.chime(12, 0.3);
    }
    // Low tiers move on by themselves so mining stays quick.
    this.autoDismiss = this.tierIdx <= TIER_INDEX.Rare ? 1.9 : null;
  }

  runEvents(all = false) {
    // Callbacks may schedule more events, so keep picking the earliest due one.
    for (let guard = 0; guard < 2000; guard++) {
      let next = null;
      for (const e of this.events) if (!e.done && (all || this.t >= e.t) && (!next || e.t < next.t)) next = e;
      if (!next) break;
      next.done = true;
      next.fn();
    }
    if (this.events.length > 64) this.events = this.events.filter((e) => !e.done);
  }

  update(dt) {
    if (!this.active) return;
    const { ctx } = this;
    this.t += dt;
    this.runEvents();
    for (const s of this.spans) {
      if (this.skipped && this.t >= s.t1) { s.fn(1, dt, this.t); continue; }
      if (this.t >= s.t0 && this.t <= s.t1 + dt) s.fn(clamp01((this.t - s.t0) / Math.max(1e-4, s.t1 - s.t0)), dt, this.t);
    }
    this.spans = this.spans.filter((s) => this.t <= s.t1 + 0.05);
    this.model.update(this.t);
    if (this.nameText) {
      this.nameIn = Math.min(1, this.nameIn + dt * 2.5);
      this.nameText.group.scale.setScalar(ease.back(this.nameIn));
      this.nameText.group.position.y = this.P.y + this.nameLift + Math.sin(this.t * 1.5) * 0.02;
    }
    if (this.phase === 'card') {
      this.model.group.position.y = this.P.y + Math.sin(this.t * 1.8) * 0.04;
      if (this.autoDismiss !== null && this.t - this.cardAt > this.autoDismiss) this.dismiss();
    }
    if (this.phase === 'out') {
      this.outT += dt;
      const k = clamp01(this.outT / 0.45);
      const bag = ctx.camera.position.clone().add(V(0.25, -0.5, -0.4).applyQuaternion(this.startQuat));
      this.model.group.position.lerp(bag, ease.in(k));
      this.model.group.scale.setScalar(this.oreScale * (1 - ease.in(k)));
      if (this.nameText) this.nameText.group.scale.setScalar(1 - k);
      this.camPos.copy(this.startPos);
      this.camLook.copy(this.startPos).add(V(0, 0, -3).applyQuaternion(this.startQuat));
      this.camLerp = 10;
      if (k >= 1) { this.end(); return; }
    }
    // Camera.
    const cam = ctx.camera;
    const a = 1 - Math.exp(-dt * this.camLerp);
    cam.position.lerp(this.camPos, a);
    if (this.worldShown) {
      // Pull the camera toward the ore until it is in open air.
      for (let i = 0; i < 8 && caveField(cam.position.x, cam.position.y, cam.position.z) < 0.3; i++) cam.position.lerp(this.P, 0.18);
    }
    this.lookCur.lerp(this.camLook, a);
    cam.lookAt(this.lookCur);
    if (this.shakeAmt > 0) {
      cam.position.add(V((Math.random() - 0.5) * this.shakeAmt * 0.12, (Math.random() - 0.5) * this.shakeAmt * 0.12, 0).applyQuaternion(cam.quaternion));
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.8);
    }
    cam.fov += (this.fov - cam.fov) * Math.min(1, dt * 4);
    cam.updateProjectionMatrix();
    // Screen effects.
    const u = ctx.post.u;
    this.flashAmt = Math.max(0, this.flashAmt - dt * 2.2);
    u.uFlash.value.set(this.flashCol.r, this.flashCol.g, this.flashCol.b, this.flashAmt);
    this.glitchAmt = Math.max(0, this.glitchAmt - dt * 1.5);
    u.uGlitch.value = this.glitchAmt;
    ctx.post.setDOF(this.phase === 'out' || this.noDOF ? 0 : 1, cam.position.distanceTo(this.model.group.position));
  }

  end() {
    const { ctx } = this;
    for (const c of this.cleanups) { try { c(); } catch (e) { console.warn(e); } }
    this.cleanups = [];
    while (this.fx.children.length) {
      const o = this.fx.children.pop();
      o.traverse((x) => { if (x.geometry) x.geometry.dispose(); if (x.material && !x.material.isShared) { const ms = Array.isArray(x.material) ? x.material : [x.material]; ms.forEach((m) => m.dispose && m.dispose()); } });
    }
    this.model.dispose();
    if (this.nameText) { this.nameText.dispose(); this.nameText = null; }
    const u = ctx.post.u;
    u.uFlash.value.w = 0; u.uGlitch.value = 0; u.uCrack.value = 0; u.uMirror.value = 0; u.uFade.value = 0; u.uTint.value.w = 0; u.uDesat.value = 0; u.uWarp.value = 0;
    ctx.post.setDOF(0);
    ctx.setWorldVisible(true);
    ctx.onReveal?.(false);
    ctx.setLanternDim(1);
    ctx.rockMat.userData.uniforms.uWire.value = 0;
    ctx.rockMat.userData.uniforms.uUnmake.value = 0;
    ctx.camera.fov = ctx.settings().fov;
    ctx.camera.updateProjectionMatrix();
    ctx.camera.position.copy(this.startPos);
    ctx.camera.quaternion.copy(this.startQuat);
    audio.setMusic('mine');
    audio.setWind(1);
    this.timeScale = 1;
    this.active = false;
    this.resolve();
  }

  // ---------------------------------------------------- shared moves
  /** Bring the ore from the crystal to the presentation point. */
  oreTo(t0, t1, { spin = 0, arc = 0.4, from = this.origin, scaleFrom = 0.3 } = {}) {
    const g = this.model.group;
    this.during(t0, t1, (k) => {
      const e = ease.inOut(k);
      g.position.lerpVectors(from, this.P, e);
      g.position.y += Math.sin(e * Math.PI) * arc;
      g.scale.setScalar(this.oreScale * (scaleFrom + (1 - scaleFrom) * ease.out(k)));
      g.rotation.y = spin * e * Math.PI * 2;
    });
  }

  orbit(t0, t1, { radius = 2.2, height = 0.4, turns = 0.5, start = 0, center = this.P }) {
    this.during(t0, t1, (k) => {
      const a = start + ease.inOut(k) * turns * Math.PI * 2;
      const back = this.fwd.clone().negate();
      const dir = back.clone().applyAxisAngle(V(0, 1, 0), a);
      this.camPos.copy(center).addScaledVector(dir, radius).add(V(0, height, 0));
      this.camLook.copy(center);
    });
  }

  lookAtOre(t0, t1 = t0 + 0.01, { dist = 2.0, height = 0.25 } = {}) {
    this.during(t0, t1, () => {
      this.camPos.copy(this.P).addScaledVector(this.fwd, -dist).add(V(0, height, 0));
      this.camLook.copy(this.model.group.position);
    });
  }

  tierGlow(t0, t1, intensity, color = this.tier.color) {
    const c = new THREE.Color(color);
    this.during(t0, t1, (k) => { this.tierLight.color.lerp(c, 0.2); this.tierLight.intensity += (intensity - this.tierLight.intensity) * 0.15; });
  }

  /** Secret+ fake-out: glow like a lower tier, then break upward. */
  fakeout(dur = 1.3) {
    const fake = tierOf(this.tier.fakeout || 'Rare');
    const fc = new THREE.Color(fake.color);
    this.tierLight.color.copy(fc);
    this.tierLight.position.copy(this.origin);
    this.during(0, dur, (k) => {
      this.tierLight.intensity = 4 + Math.sin(k * 12) * 1.5;
      if (Math.random() < 0.4) this.burst(this.origin, 2, { speed: 0.8, size: 0.05, life: 0.6, color: linear(fake.color).map((v) => v * 2.5) });
    });
    this.at(0.05, () => { this.ring({ pos: this.origin, color: fake.color, to: 1.6, dur: 0.7, axis: 'view' }); audio.chime(-3, 0.2); });
    this.at(dur * 0.75, () => { this.shake(0.3); this.glitch(0.4); audio.riser(dur * 0.25 + 0.2, 0.35, 300, 3000); });
    this.at(dur, () => {
      this.tierLight.color.set(this.tier.color);
      this.tierLight.position.copy(this.P);
      this.flash(this.tier.accent, 0.7);
      this.shake(0.6);
      audio.boom(0.7, 45);
      this.burst(this.origin, 120, { speed: 6, size: 0.08, life: 1, drag: 2, color: () => linear(this.tier.accent).map((v) => v * 3) });
    });
    return dur;
  }

  // ------------------------------------------------------------ scripts
  script(i) {
    if (this.tier.cataclysm !== undefined) return this.cataclysm(this.tier.cataclysm);
    const s = [this.common, this.uncommon, this.rare, this.epic, this.legendary, this.mythic, this.divine, this.secret, this.impossible, this.illuminati, this.celestial, this.cosmic, this.ancient, this.forbidden, this.realityBreaking, this.developer, this.unknown, this.transcendent, this.omniversal, this.eternal, this.infinite, this.primordial, this.abyssal, this.astral, this.chaotic, this.sovereign, this.paradox, this.singularity, this.absolute, this.astral, this.sovereign, this.absolute][i];
    return s.call(this);
  }

  common() {
    const g = this.model.group;
    this.at(0, () => {
      this.ctx.smoke.burst(this.origin, 24, { speed: 1.2, size: 0.35, life: 1.0, grow: 2, drag: 2.5, color: [0.5, 0.48, 0.45], alpha: 0.5 });
      audio.noise(audio.out(this.origin, 0.6, 0.3), { dur: 0.3, gain: 0.5, type: 'lowpass', freq: 900 });
      audio.tone(audio.out(null, 0.3, 0.1), { type: 'triangle', freq: 600, freqEnd: 900, dur: 0.12, gain: 0.3 });
    });
    this.oreTo(0, 0.45, { arc: 0.15, spin: 0.5 });
    this.lookAtOre(0.05, 0.5, { dist: 1.7 });
    this.tierGlow(0, 0.5, 2);
    return 0.5;
  }

  uncommon() {
    this.at(0, () => { this.ring({ pos: this.origin, color: this.tier.color, to: 2.2, dur: 0.7, axis: 'view', thickness: 0.03 }); audio.chime(0, 0.3); });
    this.at(0.25, () => this.ring({ pos: this.P, color: this.tier.accent, to: 1.2, dur: 0.6 }));
    this.oreTo(0.05, 0.75, { arc: 0.3, spin: 1 });
    this.lookAtOre(0.1, 0.8, { dist: 1.8 });
    this.tierGlow(0, 0.8, 5);
    this.during(0, 0.8, () => { if (Math.random() < 0.5) this.burst(this.model.group.position, 2, { speed: 0.5, size: 0.05, life: 0.6, color: [0.6, 2.4, 0.9] }); });
    return 0.8;
  }

  rare() {
    const g = this.model.group;
    this.at(0, () => { audio.sparkle(12, 0.3); audio.chime(4, 0.25); });
    // Spin upward out of the crystal, then settle.
    this.during(0, 1.1, (k) => {
      const e = ease.out(k);
      g.position.lerpVectors(this.origin, this.P, e);
      g.position.y += Math.sin(e * Math.PI) * 0.9;
      g.rotation.y = e * Math.PI * 8;
      g.scale.setScalar(this.oreScale * (0.2 + 0.8 * e));
      const a = this.t * 18;
      this.burst(g.position.clone().add(V(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3)), 3, { speed: 0.4, size: 0.06, life: 0.7, color: [0.8, 1.6, 3.2] });
    });
    this.at(1.1, () => { this.burst(this.P, 140, { speed: 3.5, size: 0.07, life: 1.1, drag: 1.8, color: () => [0.8 + Math.random(), 1.6, 3.4] }); audio.sparkle(16, 0.35); this.ring({ color: this.tier.color, to: 1.6, dur: 0.5, axis: 'view' }); });
    this.during(0, 1.5, () => { this.camLook.copy(g.position); this.camPos.copy(this.P).addScaledVector(this.fwd, -2.2).add(V(0, 0.1, 0)); });
    this.tierGlow(0, 1.5, 8);
    return 1.5;
  }

  epic() {
    const g = this.model.group;
    this.at(0, () => {
      this.timeScale = 0.18;
      audio.whoosh(0.4);
      audio.riser(1.0, 0.3, 200, 1400);
      // Shatter fragments hanging in slow motion.
      for (let i = 0; i < 30; i++) this.ctx.debris.spawn(this.origin.clone(), V((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6), { scale: 0.03 + Math.random() * 0.05, life: 4 });
      this.burst(this.origin, 80, { speed: 4, size: 0.06, life: 3, color: () => [1.8, 0.6, 3.2] });
    });
    this.oreTo(0.1, 1.2, { arc: 0.2, spin: 0.5 });
    this.during(0, 1.2, (k) => { this.fov = this.ctx.settings().fov - 22 * ease.inOut(k); this.camLook.copy(g.position); });
    this.at(1.2, () => {
      this.timeScale = 1;
      this.ring({ pos: V(this.P.x, this.floorY + 0.05, this.P.z), color: this.tier.color, from: 0.3, to: 9, dur: 1.0, thickness: 0.08 });
      this.ring({ color: this.tier.accent, to: 3, dur: 0.6, axis: 'view' });
      this.ctx.post.u.uWarp.value = 0.6;
      this.shake(0.7);
      this.flash(this.tier.accent, 0.35);
      audio.shockwave();
    });
    this.during(1.2, 1.8, (k) => { this.ctx.post.u.uWarp.value = 0.6 * (1 - k); });
    this.during(1.2, 2.0, (k) => { this.fov = this.ctx.settings().fov - 22 + 12 * k; });
    this.lookAtOre(1.2, 2.0, { dist: 1.9 });
    this.tierGlow(0, 2, 10);
    return 2;
  }

  legendary() {
    const g = this.model.group;
    const pillar = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 14, 32, 1, true), beamMaterial(this.tier.color, 0)));
    pillar.position.set(this.P.x, this.floorY + 7, this.P.z);
    this.at(0, () => { audio.boom(0.8, 55); audio.choir(62, 3, 0.18); this.shake(0.5); });
    this.during(0, 0.6, (k) => { pillar.material.uniforms.uOpacity.value = ease.out(k) * 1.2; pillar.scale.set(0.2 + 0.8 * ease.out(k), 1, 0.2 + 0.8 * ease.out(k)); });
    this.during(0, 3, (k, dt, t) => {
      pillar.material.uniforms.uTime.value = t;
      if (Math.random() < 0.9) {
        const p = this.P.clone().add(V((Math.random() - 0.5) * 6, 4 + Math.random() * 2, (Math.random() - 0.5) * 6));
        this.ctx.sparks.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 0.3, -1.2 - Math.random(), (Math.random() - 0.5) * 0.3, { size: 0.05 + Math.random() * 0.05, life: 3.5, color: [3, 1.8, 0.4], gravity: 0.3, drag: 0.3 });
      }
      if (k > 0.2 && k < 0.7) this.shake(0.12);
    });
    this.oreTo(0.4, 2.2, { arc: 1.2, spin: 1.5 });
    this.at(2.2, () => { this.flash('#fff1b0', 0.5); this.burst(this.P, 160, { speed: 4, size: 0.08, life: 1.3, drag: 1.6, color: () => [3.5, 2.2, 0.5] }); audio.chime(7, 0.35); this.shake(0.6); });
    this.during(2.4, 3.0, (k) => { pillar.material.uniforms.uOpacity.value = 1.2 * (1 - k * 0.7); });
    this.during(0, 3, () => {
      this.camPos.copy(this.P).addScaledVector(this.fwd, -2.6).add(V(0, -0.2 + this.t * 0.12, 0));
      this.camLook.copy(g.position.clone().lerp(V(this.P.x, this.P.y + 2.5, this.P.z), this.t < 0.8 ? 0.6 : 0));
    });
    this.tierGlow(0, 3, 16);
    return 3;
  }

  mythic() {
    const g = this.model.group;
    const fy = this.floorY;
    // Glowing split in the floor.
    const crackMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.tier.color).multiplyScalar(3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const crack = this.add(new THREE.Mesh(new THREE.PlaneGeometry(0.15, 7), crackMat));
    crack.rotation.x = -Math.PI / 2;
    crack.rotation.z = Math.atan2(this.fwd.x, this.fwd.z);
    crack.position.set(this.P.x, fy + 0.03, this.P.z);
    const rock = rockMaps(512, 11, 'cave');
    const slabMat = new THREE.MeshStandardMaterial({ map: rock.map, normalMap: rock.normalMap, color: 0x7a706a, roughness: 0.9 });
    const slabs = [-1, 1].map((s) => {
      const m = this.add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 6.5), slabMat));
      m.position.set(this.P.x, fy - 0.12, this.P.z);
      m.rotation.y = Math.atan2(this.fwd.x, this.fwd.z);
      m.userData.s = s;
      m.castShadow = m.receiveShadow = true;
      return m;
    });
    const glowPlane = this.add(new THREE.Mesh(new THREE.PlaneGeometry(2.2, 6.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(this.tier.color).multiplyScalar(2.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })));
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.rotation.z = crack.rotation.z;
    glowPlane.position.set(this.P.x, fy - 0.4, this.P.z);
    // Rune ring.
    const runeTex = runeTexture(13, 16, '#ff5a6a');
    const runes = this.add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.3, 64, 1, true), new THREE.MeshBasicMaterial({ map: runeTex, transparent: true, color: new THREE.Color(2.5, 0.8, 0.9), blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 })));
    runeTex.repeat.set(3, 1);
    runes.position.copy(this.P);
    this.at(0, () => { audio.rumble(2.5, 0.8); this.shake(0.4); });
    this.during(0, 1.2, (k) => { crackMat.opacity = ease.out(k); crack.scale.y = 0.2 + 0.8 * ease.out(k); this.shake(0.15); });
    this.at(1.2, () => { audio.boom(0.9, 40); this.flash(this.tier.color, 0.3); this.shake(0.8); this.burst(V(this.P.x, fy, this.P.z), 120, { speed: 3, up: 3, size: 0.07, life: 1.4, gravity: 4, color: () => [3, 0.4, 0.5] }); });
    this.during(1.2, 2.2, (k) => {
      const e = ease.out(k);
      slabs.forEach((m) => { m.position.copy(V(this.P.x, fy - 0.12 - e * 0.25, this.P.z).addScaledVector(this.side, m.userData.s * (0.72 + e * 0.6))); m.rotation.z = m.userData.s * e * 0.12; });
      glowPlane.material.opacity = e;
      crackMat.opacity = 1 - e;
    });
    this.during(1.5, 4, (k, dt, t) => {
      g.position.copy(V(this.P.x, fy - 0.6 + ease.out(clamp01(k * 1.4)) * (this.P.y - fy + 0.6), this.P.z));
      g.scale.setScalar(this.oreScale * clamp01(k * 2));
      g.rotation.y = t * 2;
      runes.material.opacity = clamp01(k * 2);
      runes.rotation.y = t * 1.4;
      runes.position.y = g.position.y + Math.sin(t * 2) * 0.1;
      if (Math.random() < 0.6) this.burst(g.position, 2, { speed: 0.6, up: 0.8, size: 0.05, life: 0.9, color: [2.8, 0.4, 0.5] });
    });
    this.at(1.6, () => audio.choir(57, 2.4, 0.15));
    this.orbit(0.6, 4, { radius: 2.6, height: 0.6, turns: 0.4, start: -0.6 });
    this.tierGlow(1.2, 4, 18);
    return 4;
  }

  divine() {
    const g = this.model.group;
    const beams = [];
    for (let i = 0; i < 7; i++) {
      const b = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25 + Math.random() * 0.3, 0.8 + Math.random() * 0.6, 16, 24, 1, true), beamMaterial('#fff0c8', 0)));
      b.position.set(this.P.x + (Math.random() - 0.5) * 4, this.floorY + 8, this.P.z + (Math.random() - 0.5) * 4);
      b.rotation.set((Math.random() - 0.5) * 0.25, 0, (Math.random() - 0.5) * 0.25);
      beams.push(b);
    }
    const sun = this.light('#fff2d0', 0, 30, V(this.P.x, this.P.y + 6, this.P.z));
    this.at(0, () => { audio.choir(60, 5, 0.3); audio.rumble(1.2, 0.4); this.shake(0.25); });
    this.during(0, 1.5, (k) => { beams.forEach((b, i) => { b.material.uniforms.uOpacity.value = ease.out(clamp01(k * 1.5 - i * 0.08)) * 0.4; }); sun.intensity = 18 * k; this.ctx.setLanternDim(1 - 0.4 * k); });
    this.during(0, 5, (k, dt, t) => {
      beams.forEach((b) => { b.material.uniforms.uTime.value = t; });
      if (Math.random() < 0.6) {
        const p = this.P.clone().add(V((Math.random() - 0.5) * 5, 3.5 + Math.random() * 2, (Math.random() - 0.5) * 5));
        const i = this.ctx.feathers.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 0.3, -0.5, (Math.random() - 0.5) * 0.3, { size: 0.18, life: 5, color: [1.4, 1.3, 1.0], spin: (Math.random() - 0.5) * 2, drag: 0.4 });
        void i;
      }
    });
    // Look up at the opening ceiling, then follow the ore down.
    this.during(0, 1.6, () => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.4).add(V(0, -0.1, 0)); this.camLook.copy(this.P).add(V(0, 4, 0)); });
    this.at(1.4, () => { g.position.copy(this.P).add(V(0, 3.5, 0)); g.scale.setScalar(this.oreScale); audio.chime(12, 0.3); });
    this.during(1.4, 4.2, (k, dt, t) => { g.position.copy(this.P).add(V(0, 3.5 * (1 - ease.inOut(k)), 0)); g.rotation.y = t; this.camLook.copy(g.position); });
    this.at(4.2, () => { this.flash('#fff6d8', 0.45); this.ring({ color: '#ffe8a0', to: 3.5, dur: 0.9, thickness: 0.04 }); this.burst(this.P, 120, { speed: 3, size: 0.08, life: 1.6, drag: 1.4, color: () => [3, 2.6, 1.6] }); });
    this.during(4.2, 5, (k) => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.0).add(V(0, 0.2, 0)); });
    this.tierGlow(1, 5, 6, '#ffe6a0');
    return 5;
  }

  secret() {
    const fo = this.fakeout(1.3);
    const g = this.model.group;
    const eyes = [];
    this.at(fo, () => {
      this.ctx.setLanternDim(0);
      audio.setMusic('silent');
      audio.setWind(0);
      this.tierLight.intensity = 0;
      this.ctx.post.u.uFade.value = 0.35;
    });
    this.during(fo, fo + 0.6, (k) => { this.ctx.post.u.uFade.value = 0.35 + 0.45 * k; this.tierLight.intensity = 0; });
    this.at(fo + 1.0, () => {
      audio.heartbeat(2, 0.8);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
        const d = 3 + Math.random() * 3;
        const pos = this.P.clone().add(V(Math.cos(a) * d, (Math.random() - 0.3) * 2, Math.sin(a) * d));
        const pair = new THREE.Group();
        for (const s of [-1, 1]) {
          const e = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSprite(64, 0.6), color: new THREE.Color(2.6, 1.4, 4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
          e.scale.set(0.1, 0.001, 1);
          e.position.x = s * 0.09;
          pair.add(e);
        }
        pair.position.copy(pos);
        pair.userData.delay = Math.random() * 1.2;
        this.add(pair);
        eyes.push(pair);
      }
    });
    this.during(fo + 1.0, 5, (k, dt, t) => {
      for (const p of eyes) {
        const local = t - (fo + 1.0) - p.userData.delay;
        const open = clamp01(local * 3) * (Math.sin(t * 3 + p.userData.delay * 9) > -0.95 ? 1 : 0.05);
        p.children.forEach((e) => { e.scale.y = 0.06 * open + 0.001; });
        p.lookAt(this.ctx.camera.position);
      }
      this.ctx.post.u.uFade.value = 0.8 * (1 - clamp01((t - 3.5) / 1.3));
    });
    // The ore forms from smoke.
    this.at(fo + 1.6, () => {
      audio.noise(audio.out(this.P, 0.5, 0.8), { buffer: 'pink', dur: 2.2, gain: 0.5, freq: 600, freqEnd: 2600, q: 0.6, attack: 1.8 });
      for (let i = 0; i < 160; i++) {
        const p = this.P.clone().add(V((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 2.5, (Math.random() - 0.5) * 4));
        this.ctx.smoke.emit(p.x, p.y, p.z, 0, 0, 0, { size: 0.5 + Math.random() * 0.4, life: 2.2, color: [0.16, 0.05, 0.25], alpha: 0.5, attract: [this.P.x, this.P.y, this.P.z, 1.8], drag: 1.4, fadeIn: 0.4 });
      }
    });
    this.during(fo + 2.6, 5, (k, dt, t) => { g.position.copy(this.P); g.scale.setScalar(this.oreScale * ease.out(k)); g.rotation.y = t; this.tierLight.color.set(this.tier.accent); this.tierLight.intensity = 6 * k; });
    this.at(fo + 3.4, () => { this.burst(this.P, 90, { speed: 2.5, size: 0.07, life: 1.4, drag: 1.5, color: () => [1.6, 0.6, 3] }); audio.chime(-5, 0.35); audio.boom(0.5, 40); });
    this.lookAtOre(fo, 5, { dist: 1.9, height: 0.1 });
    this.at(4.9, () => { this.ctx.setLanternDim(1); this.ctx.post.u.uFade.value = 0; audio.setWind(1); });
    return 5;
  }

  impossible() {
    const fo = this.fakeout(1.2);
    const g = this.model.group;
    const rocks = [];
    this.at(fo, () => {
      audio.glitch(1.5, 0.35);
      audio.riser(3, 0.35, 100, 1800);
      this.ctx.post.u.uTint.value.set(1.4, 0.6, 1.3, 0.25);
      for (let i = 0; i < 40; i++) {
        const p = this.P.clone().add(V((Math.random() - 0.5) * 8, 0, (Math.random() - 0.5) * 8));
        p.y = this.floorY + 0.1;
        const it = this.ctx.debris.spawn(p, V((Math.random() - 0.5) * 0.4, 0.6 + Math.random() * 1.2, (Math.random() - 0.5) * 0.4), { scale: 0.06 + Math.random() * 0.18, life: 6, gravity: -0.6 });
        rocks.push(it);
      }
    });
    this.during(fo, 6, (k, dt, t) => {
      for (const r of rocks) { r.w.set(0.6, 0.8, 0.3); if (r.v.y > 1.2) r.v.y = 1.2; }
      this.ctx.post.u.uWarp.value = (this.reduce ? 0.2 : 0.7) * Math.sin(k * Math.PI);
      if (Math.random() < 0.08) this.glitch(0.6 + Math.random() * 0.4);
      g.position.copy(this.P).add(V(0, Math.sin(t * 2) * 0.1, 0));
      g.scale.setScalar(this.oreScale * ease.out(clamp01(k * 1.6)));
      g.rotation.set(Math.sin(t) * 0.5, t * 1.5, Math.cos(t * 0.7) * 0.5);
      if (Math.random() < 0.5) this.burst(g.position, 2, { speed: 1.5, size: 0.05, life: 0.8, color: [3, 0.6, 2.6] });
    });
    this.at(5.2, () => { this.flash('#ffa6f1', 0.5); audio.boom(0.9, 40); this.ring({ color: this.tier.color, to: 4, dur: 0.8, axis: 'view' }); this.shake(0.8); });
    this.during(5.2, 6, (k) => { this.ctx.post.u.uTint.value.w = 0.25 * (1 - k); });
    this.orbit(fo, 6, { radius: 2.4, height: -0.2, turns: -0.35 });
    this.tierGlow(fo, 6, 16);
    return 6;
  }

  illuminati() {
    const fo = this.fakeout(1.3);
    const g = this.model.group;
    const fy = this.floorY;
    const rock = rockMaps(512, 17, 'track');
    const stone = new THREE.MeshStandardMaterial({ map: rock.map, normalMap: rock.normalMap, color: 0xc9b48a, roughness: 0.85, flatShading: true });
    const pyr = this.add(new THREE.Mesh(new THREE.ConeGeometry(2.2, 3.0, 4, 1), stone));
    pyr.rotation.y = Math.PI / 4 + Math.atan2(this.fwd.x, this.fwd.z);
    pyr.castShadow = pyr.receiveShadow = true;
    const base = this.P.clone().addScaledVector(this.fwd, 2.6);
    base.y = fy - 3.2;
    pyr.position.copy(base);
    // Glowing seams.
    const seams = this.add(new THREE.Mesh(new THREE.ConeGeometry(2.21, 3.01, 4, 6, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.6, 0.6), wireframe: true, transparent: true, opacity: 0 })));
    seams.rotation.copy(pyr.rotation);
    // The eye.
    const eyeTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const x = c.getContext('2d');
      const grd = x.createRadialGradient(128, 128, 10, 128, 128, 120);
      grd.addColorStop(0, '#000'); grd.addColorStop(0.18, '#000'); grd.addColorStop(0.22, '#d8ff7a'); grd.addColorStop(0.5, '#4a8a1a'); grd.addColorStop(0.62, '#fff8d0'); grd.addColorStop(1, 'rgba(255,240,180,0)');
      x.fillStyle = grd; x.fillRect(0, 0, 256, 256);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const eye = this.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: eyeTex, color: new THREE.Color(2.2, 2.2, 1.6), transparent: true, depthWrite: false })));
    eye.scale.set(1.1, 0.001, 1);
    const beam = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.4, 1, 24, 1, true), beamMaterial('#e8ff9a', 0)));
    this.at(fo, () => { audio.rumble(2.6, 0.9); this.shake(0.3); this.ctx.setLanternDim(0.5); });
    this.during(fo, fo + 2.4, (k) => {
      pyr.position.y = fy - 3.2 + ease.out(k) * 4.7;
      seams.position.copy(pyr.position);
      seams.material.opacity = k * 0.7;
      this.shake(0.12);
      if (Math.random() < 0.5) this.ctx.smoke.burst(V(base.x, fy + 0.1, base.z), 2, { radius: 3, speed: 0.6, size: 0.6, life: 1.6, grow: 2, color: [0.45, 0.4, 0.33], alpha: 0.4 });
    });
    const apex = () => pyr.position.clone().add(V(0, 1.15, 0)).addScaledVector(this.fwd, -0.35);
    this.at(fo + 2.5, () => { audio.choir(57, 3.5, 0.22); audio.chime(-7, 0.25); });
    this.during(fo + 2.5, fo + 3.3, (k) => { eye.position.copy(apex()); eye.scale.y = 1.1 * ease.back(k); });
    this.at(fo + 3.4, () => { audio.riser(0.6, 0.4, 800, 4000); this.flash('#e8ff9a', 0.3); });
    this.during(fo + 3.4, 7, (k, dt, t) => {
      const a = apex();
      const mid = a.clone().lerp(this.P, 0.5);
      beam.position.copy(mid);
      beam.scale.set(1, a.distanceTo(this.P), 1);
      beam.quaternion.setFromUnitVectors(V(0, 1, 0), a.clone().sub(this.P).normalize());
      beam.material.uniforms.uOpacity.value = clamp01(k * 4) * (1 - clamp01((k - 0.85) * 6));
      beam.material.uniforms.uTime.value = t;
      g.position.lerpVectors(a, this.P, ease.inOut(clamp01(k * 1.4)));
      g.scale.setScalar(this.oreScale * clamp01(k * 3));
      g.rotation.y = t * 1.2;
      eye.position.copy(a);
    });
    this.during(fo, 7, () => {
      this.camPos.copy(this.P).addScaledVector(this.fwd, -2.6).add(V(0, 0.15, 0));
      this.camLook.copy(this.t < fo + 3.6 ? pyr.position.clone().add(V(0, 0.8, 0)) : g.position);
    });
    this.at(6.9, () => { this.ctx.setLanternDim(1); this.burst(this.P, 100, { speed: 3, size: 0.07, life: 1.2, drag: 1.6, color: () => [2.4, 3, 0.8] }); });
    this.tierGlow(fo, 7, 14);
    return 7;
  }

  celestial() {
    const fo = this.fakeout(1.2);
    const g = this.model.group;
    const sky = this.add(new THREE.Mesh(new THREE.SphereGeometry(60, 48, 24), skyMaterial('night')));
    sky.position.copy(this.P);
    sky.renderOrder = -10;
    const comets = [];
    this.at(fo, () => { audio.riser(0.8, 0.3, 400, 3000); });
    this.during(fo, fo + 0.8, (k) => { this.ctx.post.u.uFade.value = k; });
    this.at(fo + 0.8, () => { this.ctx.setWorldVisible(false); sky.material.uniforms.uOpacity.value = 1; audio.choir(64, 4, 0.18); audio.setWind(0.3); });
    this.during(fo + 0.8, fo + 1.6, (k) => { this.ctx.post.u.uFade.value = 1 - k; });
    this.during(fo + 0.8, 7, (k, dt, t) => {
      sky.material.uniforms.uTime.value = t;
      if (Math.random() < 0.06) {
        const start = this.P.clone().add(V(-8 + Math.random() * 16, 5 + Math.random() * 3, -6 - Math.random() * 4).applyAxisAngle(V(0, 1, 0), Math.atan2(this.fwd.x, this.fwd.z) + Math.PI));
        comets.push({ p: start, v: this.P.clone().sub(start).normalize().multiplyScalar(6).add(V((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)), life: 2.5 });
      }
      for (const c of comets) {
        c.life -= dt; c.p.addScaledVector(c.v, dt);
        this.ctx.sparks.emit(c.p.x, c.p.y, c.p.z, 0, 0, 0, { size: 0.12, life: 0.8, color: [1.6, 2.8, 3.4], grow: -0.6 });
      }
      for (let i = comets.length - 1; i >= 0; i--) if (comets[i].life <= 0) comets.splice(i, 1);
    });
    // The great comet that delivers the ore.
    const deliver = this.P.clone().add(V(0, 6, 0)).addScaledVector(this.fwd, 6).addScaledVector(this.side, -5);
    this.during(fo + 2.2, 6, (k, dt, t) => {
      const e = ease.inOut(k);
      g.position.lerpVectors(deliver, this.P, e);
      g.scale.setScalar(this.oreScale * clamp01(k * 3));
      g.rotation.y = t * 2;
      for (let i = 0; i < 3; i++) this.ctx.sparks.emit(g.position.x, g.position.y, g.position.z, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, { size: 0.15, life: 1.2, color: [1.4, 3, 3.6], grow: -0.7 });
    });
    this.at(6, () => { this.flash('#c9f7ff', 0.4); this.ring({ color: '#4fe3ff', to: 4, dur: 1, axis: 'view' }); audio.chime(14, 0.35); audio.sparkle(18, 0.35); });
    this.during(fo + 0.8, 7, () => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.6).add(V(0, -0.3, 0)); this.camLook.copy(this.t < fo + 2.4 ? this.P.clone().add(V(0, 3, 0)).addScaledVector(this.fwd, 4) : g.position); });
    this.tierGlow(fo, 7, 12, '#9ff0ff');
    this.addCleanup(() => { this.ctx.setWorldVisible(true); });
    return 7;
  }

  cosmic() {
    const fo = this.fakeout(1.2);
    const g = this.model.group;
    const sky = this.add(new THREE.Mesh(new THREE.SphereGeometry(80, 48, 24), skyMaterial('space')));
    sky.position.copy(this.P);
    sky.renderOrder = -10;
    const starMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.2, 3.2) });
    const star = this.add(new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 16), starMat));
    const shellMat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uColor: { value: new THREE.Color('#9c8cff') } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vN = normalize(normalMatrix*normal); vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'uniform float uT; uniform vec3 uColor; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.0); float n = 0.6 + 0.4*sin(vP.x*9.0+uT*3.0)*sin(vP.y*7.0-uT*2.0); vec3 c = mix(vec3(3.0,1.6,0.6), uColor*3.0, f); float a = f * n * (1.0 - uT); gl_FragColor = vec4(c*a, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const shell = this.add(new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), shellMat));
    shell.visible = false;
    const starPos = this.P.clone().addScaledVector(this.fwd, 9);
    star.position.copy(starPos); shell.position.copy(starPos);
    star.scale.setScalar(0.001);
    this.at(fo, () => { audio.riser(2.4, 0.4, 150, 3500); });
    this.during(fo, fo + 0.5, (k) => { this.ctx.post.u.uFade.value = k; });
    this.at(fo + 0.5, () => { this.ctx.setWorldVisible(false); sky.material.uniforms.uOpacity.value = 1; audio.setWind(0); });
    this.during(fo + 0.5, fo + 1.0, (k) => { this.ctx.post.u.uFade.value = 1 - k; });
    // Fly through streaking stars toward a swelling star.
    this.during(fo + 0.5, fo + 3.2, (k, dt) => {
      const e = ease.inOut(k);
      this.camPos.copy(this.P).addScaledVector(this.fwd, -12 + e * 9);
      this.camLook.copy(starPos);
      this.fov = this.ctx.settings().fov + 25 * Math.sin(k * Math.PI);
      for (let i = 0; i < 8; i++) {
        const p = this.camPos.clone().addScaledVector(this.fwd, 10 + Math.random() * 10).add(V((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 8, 0).applyAxisAngle(V(0, 1, 0), Math.atan2(this.fwd.x, this.fwd.z)));
        const vel = this.fwd.clone().multiplyScalar(-30);
        this.ctx.sparks.emit(p.x, p.y, p.z, vel.x, vel.y, vel.z, { size: 0.08, life: 0.6, color: [2, 2, 2.6] });
      }
      star.scale.setScalar(0.2 + e * 1.8);
    });
    this.at(fo + 3.3, () => {
      audio.boom(1, 32); audio.shockwave();
      this.flash('#ffffff', 0.9);
      this.shake(1);
      shell.visible = true;
      starMat.color.setRGB(8, 6, 4);
      this.burst(starPos, 300, { speed: 9, size: 0.14, life: 2, drag: 0.8, color: () => (Math.random() < 0.5 ? [3, 1.6, 0.6] : [1.4, 1.0, 3.4]) });
      this.ring({ pos: starPos, color: '#9c8cff', to: 14, dur: 1.4, axis: 'view', thickness: 0.03 });
    });
    this.during(fo + 3.3, fo + 4.6, (k) => { shell.scale.setScalar(1 + ease.out(k) * 9); shellMat.uniforms.uT.value = k * 0.6; star.scale.setScalar(2 * (1 - k * 0.5)); this.fov = this.ctx.settings().fov + 10 * (1 - k); });
    // Collapse into the ore.
    this.at(fo + 4.6, () => { audio.riser(1.4, 0.35, 3000, 200); });
    this.during(fo + 4.6, fo + 6.2, (k, dt, t) => {
      const e = ease.in(k);
      shell.scale.setScalar(10 * (1 - e) + 0.01);
      shellMat.uniforms.uT.value = 0.6 + 0.4 * e;
      star.scale.setScalar(Math.max(0.001, 1 - e));
      this.camPos.copy(this.P).addScaledVector(this.fwd, -3 + e * 0.8);
      g.position.lerpVectors(starPos, this.P, ease.inOut(k));
      g.scale.setScalar(this.oreScale * e);
      g.rotation.y = t * 3;
    });
    this.at(fo + 6.2, () => { this.flash('#9c8cff', 0.4); this.burst(this.P, 120, { speed: 3, size: 0.07, life: 1.3, drag: 1.5, color: () => [1.4, 1, 3.4] }); audio.chime(-2, 0.4); });
    this.during(fo + 6.2, 8, () => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.1).add(V(0, 0.15, 0)); this.camLook.copy(this.P); });
    this.tierGlow(fo + 3.3, 8, 14);
    this.addCleanup(() => { this.ctx.setWorldVisible(true); });
    return 8;
  }

  ancient() {
    const fo = this.fakeout(1.2);
    const g = this.model.group;
    const fy = this.floorY;
    const rock = rockMaps(512, 17, 'track');
    const stone = new THREE.MeshStandardMaterial({ map: rock.map, normalMap: rock.normalMap, color: 0xd0b08a, roughness: 0.88 });
    const runeMat = new THREE.MeshBasicMaterial({ map: runeTexture(21, 8, '#ffb347'), transparent: true, color: new THREE.Color(2.4, 1.4, 0.4), blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    const cols = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const c = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 3.4, 10), stone));
      c.position.set(this.P.x + Math.cos(a) * 3.2, fy - 3.4, this.P.z + Math.sin(a) * 3.2);
      c.castShadow = c.receiveShadow = true;
      c.userData.delay = i * 0.08;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.25, 10, 1, true), runeMat);
      band.position.y = 0.6;
      c.add(band);
      cols.push(c);
    }
    const altar = this.add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.8, 1.0), stone));
    altar.position.set(this.P.x, fy - 0.8, this.P.z);
    altar.castShadow = true;
    // Stone giants.
    const giants = [-1, 1].map((s) => {
      const giant = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.0, 0.9), stone); body.position.y = 2.1;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), stone); head.position.y = 3.6;
      const eyeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0) });
      for (const ex of [-0.18, 0.18]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.02), eyeM); e.position.set(ex, 3.65, 0.41); giant.add(e); }
      const legs = [-0.35, 0.35].map((lx) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 0.6), stone); l.position.set(lx, 0.6, 0); return l; });
      const arms = [-1, 1].map((as) => {
        const pivot = new THREE.Group(); pivot.position.set(as * 0.95, 2.9, 0);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.8, 0.5), stone); arm.position.y = -0.85;
        pivot.add(arm);
        return pivot;
      });
      giant.add(body, head, ...legs, ...arms);
      giant.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      giant.position.copy(this.P).addScaledVector(this.side, s * 2.6).addScaledVector(this.fwd, 1.2);
      giant.position.y = fy - 4.6;
      giant.lookAt(V(this.P.x, giant.position.y, this.P.z));
      giant.userData = { arms, eyeM };
      this.add(giant);
      return giant;
    });
    this.at(fo, () => { audio.rumble(4, 1); this.shake(0.5); this.ctx.setLanternDim(0.55); });
    this.during(fo, fo + 2.4, (k, dt) => {
      cols.forEach((c) => { const kk = clamp01((k - c.userData.delay) * 1.3); c.position.y = fy - 3.4 + ease.out(kk) * 5.1; });
      altar.position.y = fy - 0.8 + ease.out(k) * 1.1;
      this.shake(0.2);
      if (Math.random() < 0.7) this.ctx.smoke.burst(V(this.P.x, fy + 0.1, this.P.z), 2, { radius: 6, speed: 0.8, size: 0.7, life: 1.8, grow: 2, color: [0.5, 0.42, 0.33], alpha: 0.45 });
      if (Math.random() < 0.3) this.ctx.debris.spawn(V(this.P.x + (Math.random() - 0.5) * 6, fy + 0.2, this.P.z + (Math.random() - 0.5) * 6), V((Math.random() - 0.5) * 3, 3 + Math.random() * 3, (Math.random() - 0.5) * 3), { scale: 0.05 + Math.random() * 0.1, life: 3 });
    });
    this.during(fo + 0.8, fo + 2.4, (k) => { runeMat.opacity = k; });
    this.at(fo + 2.0, () => { audio.boom(0.9, 38); this.shake(0.7); });
    this.during(fo + 2.0, fo + 4.0, (k) => { giants.forEach((gi) => { gi.position.y = fy - 4.6 + ease.out(k) * 4.6; }); this.shake(0.15); });
    this.at(fo + 4.1, () => { audio.roar('golem', null, 0.7); giants.forEach((gi) => gi.userData.eyeM.color.setRGB(5, 2.8, 0.6)); });
    this.during(fo + 4.3, fo + 5.6, (k) => { giants.forEach((gi) => gi.userData.arms.forEach((a) => { a.rotation.x = -ease.inOut(k) * 1.6; })); });
    this.during(fo + 4.8, 8, (k, dt, t) => {
      g.position.copy(V(this.P.x, altar.position.y + 0.45 + ease.out(clamp01(k * 1.5)) * (this.P.y - altar.position.y - 0.45 + 0.1), this.P.z));
      g.scale.setScalar(this.oreScale * clamp01(k * 2.5));
      g.rotation.y = t;
      if (Math.random() < 0.5) this.burst(g.position, 2, { speed: 0.8, up: 0.6, size: 0.05, life: 1, color: [3, 1.8, 0.5] });
    });
    this.at(fo + 5.0, () => { audio.choir(55, 3, 0.22); this.flash('#ffe0a8', 0.3); });
    this.during(fo, 8, (k) => {
      this.camPos.copy(this.P).addScaledVector(this.fwd, -4.0 + k * 1.6).add(V(0, 1.4 - k * 1.1, 0));
      this.camLook.copy(this.t < fo + 4.6 ? this.P.clone().add(V(0, 1.4, 0)) : g.position);
    });
    this.at(7.9, () => this.ctx.setLanternDim(1));
    this.tierGlow(fo, 8, 14);
    return 8;
  }

  forbidden() {
    const fo = this.fakeout(1.3);
    const g = this.model.group;
    const fy = this.floorY;
    // Lava abyss opening below.
    const lavaMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; uniform float uOpen; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){ vec2 c = vUv - 0.5; float r = length(c);
          float m = smoothstep(uOpen*0.5, uOpen*0.5 - 0.06, r + n(vUv*12.0)*0.05);
          float f = n(vUv*8.0 + uTime*0.3) * 0.6 + n(vUv*20.0 - uTime*0.5) * 0.4;
          vec3 hot = mix(vec3(0.7,0.04,0.0), vec3(2.6,0.9,0.1), pow(f, 2.5));
          float crust = smoothstep(0.42, 0.6, n(vUv*14.0 + vec2(uTime*0.04, 0.0)));
          vec3 col = mix(hot, vec3(0.04,0.012,0.008), crust * 0.85);
          float rim = smoothstep(0.05, 0.0, abs(r - uOpen*0.47)) * step(0.01, uOpen);
          gl_FragColor = vec4(col * m + vec3(1.8,0.35,0.05) * rim, max(m, rim)); }`,
      transparent: true, depthWrite: false,
    });
    const lava = this.add(new THREE.Mesh(new THREE.PlaneGeometry(10, 10), lavaMat));
    lava.rotation.x = -Math.PI / 2;
    lava.position.set(this.P.x, fy + 0.04, this.P.z);
    const lavaLight = this.light('#ff4a10', 0, 18, V(this.P.x, fy + 0.6, this.P.z));
    // Seal orb and chains.
    const seal = this.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 2), new THREE.MeshPhysicalMaterial({ color: 0x1a0204, roughness: 0.2, metalness: 0.4, emissive: 0x600000, emissiveIntensity: 0.6, clearcoat: 1, flatShading: true })));
    seal.position.copy(this.P);
    seal.scale.setScalar(0.001);
    const linkGeo = new THREE.TorusGeometry(0.07, 0.022, 6, 14);
    const linkMat = new THREE.MeshStandardMaterial({ color: 0x2e2a2a, metalness: 1, roughness: 0.35 });
    const chains = [];
    for (let c = 0; c < 6; c++) {
      const a = (c / 6) * Math.PI * 2 + 0.3;
      const from = this.P.clone().add(V(Math.cos(a) * 7, (Math.random() - 0.2) * 3, Math.sin(a) * 7));
      const links = [];
      for (let i = 0; i < 40; i++) { const l = new THREE.Mesh(linkGeo, linkMat); l.visible = false; l.castShadow = true; this.add(l); links.push(l); }
      chains.push({ from, links, snapV: V((Math.random() - 0.5) * 6, 3 + Math.random() * 3, (Math.random() - 0.5) * 6) });
    }
    const placeChain = (ch, k) => {
      const dir = this.P.clone().sub(ch.from);
      const len = dir.length();
      dir.normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir);
      ch.links.forEach((l, i) => {
        const d = (i / ch.links.length) * len;
        l.visible = d <= len * k;
        l.position.copy(ch.from).addScaledVector(dir, d);
        l.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), i % 2 ? Math.PI / 2 : 0));
      });
    };
    this.at(fo, () => { audio.chains(); this.shake(0.6); this.ctx.setLanternDim(0.35); this.ctx.post.u.uTint.value.set(1.3, 0.55, 0.5, 0.22); });
    this.during(fo, fo + 0.8, (k) => { seal.scale.setScalar(ease.back(k)); chains.forEach((c) => placeChain(c, ease.out(k))); });
    this.at(fo + 0.4, () => audio.chains());
    this.at(fo + 1.1, () => { audio.rumble(3, 1); });
    this.during(fo + 1.1, fo + 3.6, (k, dt, t) => {
      lavaMat.uniforms.uOpen.value = ease.out(k) * 0.9;
      lavaMat.uniforms.uTime.value = t;
      lavaLight.intensity = 9 * k;
      this.shake(0.15);
      if (Math.random() < 0.7) { const p = V(this.P.x + (Math.random() - 0.5) * 6 * k, fy + 0.1, this.P.z + (Math.random() - 0.5) * 6 * k); this.ctx.sparks.emit(p.x, p.y, p.z, 0, 1 + Math.random() * 2, 0, { size: 0.06, life: 1.6, color: [4, 1.2, 0.2], gravity: -0.2 }); }
      seal.rotation.y = t * 0.6;
      seal.position.y = this.P.y + Math.sin(t * 8) * 0.02 * k;
    });
    this.during(fo + 3.6, 9, (k, dt, t) => { lavaMat.uniforms.uTime.value = t; if (Math.random() < 0.6) { const p = V(this.P.x + (Math.random() - 0.5) * 6, fy + 0.1, this.P.z + (Math.random() - 0.5) * 6); this.ctx.sparks.emit(p.x, p.y, p.z, 0, 1 + Math.random() * 2, 0, { size: 0.06, life: 1.6, color: [4, 1.2, 0.2], gravity: -0.2 }); } });
    // Break the seal.
    this.at(fo + 3.8, () => { this.glitch(0.5); this.shake(0.5); audio.riser(1.2, 0.4, 200, 2000); });
    this.at(fo + 5.0, () => {
      audio.glassBreak(); audio.boom(1, 35); audio.chains();
      this.flash('#ff3a2a', 0.6); this.shake(1);
      seal.visible = false;
      g.position.copy(this.P); g.scale.setScalar(this.oreScale);
      this.burst(this.P, 220, { speed: 6, size: 0.09, life: 1.4, drag: 1.4, color: () => [4, 0.6 + Math.random() * 0.6, 0.2] });
      for (let i = 0; i < 24; i++) this.ctx.debris.spawn(this.P.clone(), V((Math.random() - 0.5) * 8, Math.random() * 6, (Math.random() - 0.5) * 8), { scale: 0.05 + Math.random() * 0.06, life: 3 });
    });
    this.during(fo + 5.0, 9, (k, dt, t) => {
      chains.forEach((c) => c.links.forEach((l, i) => { l.position.addScaledVector(c.snapV, dt * (1 - k) * (i / 40)); l.position.y -= dt * 4 * k; l.rotation.x += dt * 5; }));
      g.rotation.y = t * 1.5;
    });
    this.during(fo, 9, (k) => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.8 + k * 0.6).add(V(0, 0.9 - k * 0.6, 0)); this.camLook.copy(this.P); });
    this.at(8.9, () => { this.ctx.setLanternDim(1); this.ctx.post.u.uTint.value.w = 0; });
    this.tierGlow(fo + 5, 9, 16);
    return 9;
  }

  realityBreaking() {
    const fo = this.fakeout(1.3);
    const g = this.model.group;
    const u = this.ctx.post.u;
    const prisms = [];
    const mirrorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.03, envMapIntensity: 3 });
    for (let i = 0; i < 60; i++) {
      const m = this.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.2 + Math.random() * 0.6, 0), mirrorMat));
      m.visible = false;
      m.userData = { a: Math.random() * 6.28, r: 2.5 + Math.random() * 4, y: (Math.random() - 0.5) * 20, s: 0.3 + Math.random() };
      prisms.push(m);
    }
    const sky = this.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), skyMaterial('space')));
    sky.position.copy(this.P);
    this.at(fo, () => { audio.glassBreak(); this.shake(0.6); });
    this.during(fo, fo + 0.6, (k) => { u.uCrack.value = ease.out(k) * (this.reduce ? 0.5 : 1); });
    this.at(fo + 1.2, () => { audio.glassBreak(); this.flash('#ffffff', 0.5); this.shake(0.8); audio.riser(3, 0.35, 2500, 200); });
    this.at(fo + 1.5, () => { this.ctx.setWorldVisible(false); sky.material.uniforms.uOpacity.value = 1; prisms.forEach((p) => { p.visible = true; }); audio.setWind(0); });
    // Fall through mirrored dimensions.
    this.during(fo + 1.5, fo + 6.5, (k, dt, t) => {
      u.uCrack.value = Math.max(0, 1 - k * 3);
      u.uMirror.value = (this.reduce ? 0.35 : 0.8) * Math.sin(Math.min(1, k * 1.2) * Math.PI);
      const fall = (1 - ease.out(k)) * 18;
      this.camPos.copy(this.P).addScaledVector(this.fwd, -2.2).add(V(0, fall, 0));
      this.camLook.copy(this.P).add(V(0, fall - 4 + k * 4, 0));
      prisms.forEach((p) => {
        p.userData.a += dt * p.userData.s;
        p.position.copy(this.P).add(V(Math.cos(p.userData.a) * p.userData.r, p.userData.y + fall * 0.6, Math.sin(p.userData.a) * p.userData.r));
        p.rotation.set(t * p.userData.s, t * 0.7, 0);
      });
      this.tierLight.color.setHSL((t * 0.3) % 1, 1, 0.6);
      this.tierLight.intensity = 12;
      if (Math.random() < 0.6) { const c = new THREE.Color().setHSL(Math.random(), 1, 0.6); this.burst(this.camPos.clone().add(V((Math.random() - 0.5) * 4, -2, (Math.random() - 0.5) * 4)), 3, { speed: 1, up: 6, size: 0.06, life: 0.8, color: [c.r * 3, c.g * 3, c.b * 3] }); }
    });
    this.at(fo + 4.5, () => audio.choir(66, 4, 0.2));
    this.during(fo + 5.0, 10, (k, dt, t) => { g.position.copy(this.P); g.scale.setScalar(this.oreScale * ease.back(clamp01(k * 2.5))); g.rotation.set(t * 0.4, t, 0); });
    this.at(fo + 6.5, () => { this.flash('#ff8af0', 0.4); this.burst(this.P, 200, { speed: 4, size: 0.08, life: 1.5, drag: 1.3, color: () => { const c = new THREE.Color().setHSL(Math.random(), 1, 0.6); return [c.r * 3, c.g * 3, c.b * 3]; } }); audio.boom(0.8, 45); });
    this.during(fo + 6.5, 10, () => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.1).add(V(0, 0.15, 0)); this.camLook.copy(this.P); u.uMirror.value *= 0.9; });
    this.addCleanup(() => { this.ctx.setWorldVisible(true); });
    return 10;
  }

  developer() {
    const fo = this.fakeout(1.2);
    const g = this.model.group;
    const u = this.ctx.post.u;
    const rockU = this.ctx.rockMat.userData.uniforms;
    // Code rain columns around the player.
    const codeMat = new THREE.MeshBasicMaterial({ map: codeTexture(12), transparent: true, color: new THREE.Color(0.6, 2.6, 1.0), blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    codeMat.map.repeat.set(1, 2);
    const columns = [];
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, d = 1.5 + Math.random() * 6;
      const c = this.add(new THREE.Mesh(new THREE.PlaneGeometry(0.5, 8), codeMat));
      c.position.set(this.P.x + Math.cos(a) * d, this.floorY + 4, this.P.z + Math.sin(a) * d);
      c.lookAt(this.ctx.camera.position.x, c.position.y, this.ctx.camera.position.z);
      columns.push(c);
    }
    // Voxels that compile into the ore.
    const vox = [];
    const voxMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 3, 1.2), wireframe: false, transparent: true, opacity: 0.85 });
    const voxGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
    for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) for (let z = -3; z <= 3; z++) {
      if (x * x + y * y + z * z > 10) continue;
      const m = this.add(new THREE.Mesh(voxGeo, voxMat));
      m.userData.target = this.P.clone().add(V(x * 0.075, y * 0.075, z * 0.075));
      m.userData.start = this.P.clone().add(V((Math.random() - 0.5) * 8, 3 + Math.random() * 4, (Math.random() - 0.5) * 8));
      m.userData.delay = (y + 3) / 7 * 0.6 + Math.random() * 0.3;
      m.position.copy(m.userData.start);
      m.visible = false;
      vox.push(m);
    }
    this.at(fo, () => { audio.glitch(1.2, 0.4); this.glitch(0.9); });
    this.during(fo, fo + 1.0, (k) => { rockU.uWire.value = k; u.uTint.value.set(0.5, 1.6, 0.7, 0.35 * k); u.uDesat.value = 0.6 * k; this.ctx.setLanternDim(1 - 0.7 * k); });
    this.during(fo + 0.6, 10, (k, dt, t) => { codeMat.opacity = clamp01(k * 4) * (1 - clamp01((k - 0.9) * 10)); codeMat.map.offset.y = t * 0.8; });
    this.at(fo + 1.6, () => audio.typeBlips(40, 4));
    this.during(fo + 1.6, fo + 5.8, (k) => {
      vox.forEach((m) => {
        const kk = clamp01((k * 1.6) - m.userData.delay);
        m.visible = kk > 0;
        m.position.lerpVectors(m.userData.start, m.userData.target, ease.inOut(kk));
        m.rotation.set(kk * 6, kk * 4, 0);
      });
    });
    this.at(fo + 6.0, () => {
      audio.chime(0, 0.3); audio.tone(audio.out(null, 0.3, 0.1), { type: 'square', freq: 880, dur: 0.4, gain: 0.2 });
      this.flash('#00ff66', 0.35);
      vox.forEach((m) => { m.visible = false; });
      g.position.copy(this.P); g.scale.setScalar(this.oreScale);
      this.burst(this.P, 140, { speed: 3, size: 0.06, life: 1.2, drag: 1.6, color: () => [0.3, 3.2, 1.2] });
    });
    this.during(fo + 6.0, 10, (k, dt, t) => { g.rotation.y = t; });
    this.during(fo + 7.4, 10, (k) => { rockU.uWire.value = 1 - k; u.uTint.value.w = 0.35 * (1 - k); u.uDesat.value = 0.6 * (1 - k); this.ctx.setLanternDim(0.3 + 0.7 * k); });
    this.orbit(fo, 10, { radius: 2.4, height: 0.3, turns: 0.3, start: -0.3 });
    this.tierGlow(fo, 10, 12);
    return 10;
  }

  // Transcendent: the cave dissolves into a golden heaven. Halo rings descend,
  // a pillar of light lifts the ore, wings of light unfold and it ascends.
  transcendent() {
    const fo = this.fakeout(1.4);
    const g = this.model.group;
    const u = this.ctx.post.u;
    const heaven = this.add(new THREE.Mesh(new THREE.SphereGeometry(60, 48, 24), new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uO: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform float uT; uniform float uO; varying vec3 vD; void main(){ float h = vD.y*0.5+0.5; vec3 c = mix(vec3(0.55,0.4,0.18), vec3(1.0,0.92,0.7), h); float rays = pow(max(0.0, sin(atan(vD.x, vD.z)*14.0 + uT*0.3)), 6.0) * smoothstep(0.4, 1.0, h); c += vec3(0.5,0.4,0.15)*rays; float clouds = smoothstep(0.45,0.55, sin(vD.x*9.0+uT*0.2)*sin(vD.z*7.0-uT*0.15)*0.5+0.5) * smoothstep(0.55,0.35,h) * smoothstep(0.1,0.3,h); c = mix(c, vec3(1.0), clouds*0.6); gl_FragColor = vec4(c*0.26, uO); }',
      side: THREE.BackSide, transparent: true, depthWrite: false,
    })));
    heaven.position.copy(this.P);
    heaven.renderOrder = -10;
    const pillar = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 30, 32, 1, true), beamMaterial('#ffe6a0', 0)));
    pillar.position.set(this.P.x, this.floorY + 15, this.P.z);
    const halos = [];
    for (let i = 0; i < 5; i++) {
      const h = this.add(new THREE.Mesh(new THREE.TorusGeometry(0.6 + i * 0.35, 0.025, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 0.85, 0.3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })));
      h.rotation.x = Math.PI / 2;
      h.position.copy(this.P).add(V(0, 10 + i * 2, 0));
      halos.push(h);
    }
    const wings = [-1, 1].map((s) => {
      const w = new THREE.Group();
      for (let i = 0; i < 9; i++) {
        const f = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.9 - i * 0.06), new THREE.MeshBasicMaterial({ map: featherSprite(), color: new THREE.Color(1.1, 1.0, 0.7), transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
        f.geometry.translate(0, 0.4, 0);
        f.rotation.z = -s * (0.25 + i * 0.17);
        f.position.x = s * 0.05 * i;
        w.add(f);
      }
      w.position.copy(this.P);
      w.scale.setScalar(0.001);
      this.add(w);
      return { w, s };
    });
    this.at(fo, () => { audio.riser(1.6, 0.35, 300, 2400); audio.choir(62, 9, 0.24); });
    this.during(fo, fo + 0.9, (k) => { u.uFade.value = k * 0.9; });
    this.at(fo + 0.9, () => { this.ctx.setWorldVisible(false); heaven.material.uniforms.uO.value = 1; audio.setWind(0.2); });
    this.during(fo + 0.9, fo + 1.8, (k) => { u.uFade.value = 0.9 * (1 - k); });
    this.during(fo + 0.9, fo + 12, (k, dt, t) => {
      heaven.material.uniforms.uT.value = t;
      if (Math.random() < 0.5) { const p = this.P.clone().add(V((Math.random() - 0.5) * 8, 5 + Math.random() * 2, (Math.random() - 0.5) * 8)); this.ctx.feathers.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 0.3, -0.4, (Math.random() - 0.5) * 0.3, { size: 0.16, life: 6, color: [0.9, 0.8, 0.55], spin: (Math.random() - 0.5) * 2, drag: 0.4 }); }
    });
    // Camera looks up as the halos descend one by one.
    this.during(fo + 0.9, fo + 4.5, (k) => { this.camPos.copy(this.P).addScaledVector(this.fwd, -3.2).add(V(0, -0.4, 0)); this.camLook.copy(this.P).add(V(0, 5 * (1 - ease.inOut(k)) + 0.4, 0)); });
    halos.forEach((h, i) => {
      const t0 = fo + 1.4 + i * 0.5;
      this.at(t0, () => audio.chime(7 + i * 2, 0.25));
      this.during(t0, t0 + 1.6, (k) => { const e = ease.out(k); h.position.y = this.P.y + (10 + i * 2) * (1 - e) + 0.6 + i * 0.25; h.material.opacity = Math.min(1, k * 2) * 0.9; });
    });
    this.during(fo + 1.4, 13, (k, dt, t) => { halos.forEach((h, i) => { h.rotation.z = t * (0.3 + i * 0.15) * (i % 2 ? -1 : 1); }); });
    // Pillar of light lifts the ore.
    this.at(fo + 4.2, () => { audio.boom(0.7, 48); this.shake(0.4); g.position.copy(this.P).add(V(0, -1, 0)); g.scale.setScalar(this.oreScale * 0.3); });
    this.during(fo + 4.2, fo + 5.2, (k) => { pillar.material.uniforms.uOpacity.value = 0.15 * k; });
    this.during(fo + 4.2, fo + 7.2, (k, dt, t) => { const e = ease.inOut(k); g.position.copy(this.P).add(V(0, -1 + e * 1.0, 0)); g.scale.setScalar(this.oreScale * (0.3 + 0.7 * e)); g.rotation.y = t * 1.5; this.camLook.copy(g.position); });
    this.during(fo + 4.5, fo + 9.5, (k, dt, t) => { const a = t * 0.25; this.camPos.copy(this.P).add(V(Math.sin(a) * 3, 0.2 + k * 0.6, Math.cos(a) * 3).applyAxisAngle(V(0, 1, 0), Math.atan2(-this.fwd.x, -this.fwd.z))); this.camLook.copy(g.position); });
    // Wings unfold.
    this.at(fo + 7.2, () => { audio.sparkle(24, 0.35); audio.chime(14, 0.35); this.flash('#fff2c0', 0.35); this.ring({ color: '#ffd84a', to: 4, dur: 1.2 }); this.burst(this.P, 150, { speed: 2.5, size: 0.08, life: 1.8, drag: 1.4, color: () => [2.4, 1.9, 0.8] }); });
    this.during(fo + 7.2, fo + 8.4, (k) => { const e = ease.back(k); wings.forEach(({ w }) => { w.position.copy(g.position).add(V(0, -0.05, 0)); w.scale.setScalar(Math.max(0.001, e)); }); });
    this.during(fo + 8.4, 14, (k, dt, t) => { wings.forEach(({ w, s }) => { w.position.copy(g.position).add(V(0, -0.05, 0)); w.rotation.y = s * Math.sin(t * 2.5) * 0.25; w.lookAt(this.ctx.camera.position.clone().setY(w.position.y)); }); });
    // Ascension blast.
    this.at(fo + 10.2, () => { audio.shockwave(); audio.boom(0.9, 40); this.shake(0.7); this.flash('#ffe8a0', 0.45); for (let i = 0; i < 3; i++) this.at(this.t + i * 0.18, () => this.ring({ color: '#ffd84a', to: 5 + i * 2, dur: 1, thickness: 0.03 })); this.burst(this.P, 260, { speed: 5, size: 0.09, life: 2, drag: 1.2, color: () => (Math.random() < 0.5 ? [2.6, 2, 0.6] : [2.2, 2.2, 2.2]) }); });
    this.during(fo + 10.2, fo + 11.2, (k) => { pillar.material.uniforms.uOpacity.value = 0.15 * (1 - k); });
    this.during(fo + 9.5, 14, () => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.4).add(V(0, 0.2, 0)); this.camLook.copy(this.P); g.position.copy(this.P); });
    this.tierGlow(fo, 14, 4, '#ffe6a0');
    this.addCleanup(() => { this.ctx.setWorldVisible(true); });
    return 14;
  }

  // Omniversal: everything goes black, then you fly through a chain of whole
  // universes, each a different colour, that pop as you pass. They all collapse
  // into one point and the ore is born in a prismatic big bang.
  omniversal() {
    const fo = this.fakeout(1.8);
    const g = this.model.group;
    const u = this.ctx.post.u;
    const space = this.add(new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), skyMaterial('space')));
    space.position.copy(this.P);
    space.renderOrder = -10;
    const bubbleMat = (c) => new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(c) }, uT: { value: 0 }, uO: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vN = normalize(normalMatrix*normal); vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'uniform vec3 uC; uniform float uT; uniform float uO; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0-abs(dot(vN,vV)), 2.5); float swirl = 0.5+0.5*sin(vP.x*6.0+uT*2.0+sin(vP.y*5.0-uT)*2.0)*sin(vP.z*5.0-uT*1.5); vec3 c = uC*(0.4+swirl*1.4)*(0.3+f*2.0); gl_FragColor = vec4(c*uO, uO*(0.35+f*0.65)); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const cols = ['#ff4a4a', '#ffb02a', '#40ff80', '#30c8ff', '#b050ff', '#ff4df0'];
    const path = [];
    const bubbles = cols.map((c, i) => {
      const b = this.add(new THREE.Mesh(new THREE.SphereGeometry(1.6, 48, 24), bubbleMat(c)));
      const p = this.P.clone().addScaledVector(this.fwd, 6 + i * 7).addScaledVector(this.side, Math.sin(i * 1.7) * 3).add(V(0, Math.cos(i * 1.3) * 1.5, 0));
      b.position.copy(p);
      path.push(p);
      return b;
    });
    this.at(fo, () => { audio.setMusic('silent'); audio.riser(1.2, 0.3, 120, 800); this.glitch(0.6); });
    this.during(fo, fo + 1.0, (k) => { u.uFade.value = k; });
    this.at(fo + 1.0, () => { this.ctx.setWorldVisible(false); space.material.uniforms.uOpacity.value = 1; audio.heartbeat?.(3); });
    this.during(fo + 1.0, fo + 2.2, (k) => { u.uFade.value = 1 - k; bubbles.forEach((b) => { b.material.uniforms.uO.value = k; }); });
    // Fly through the universes.
    const flyStart = fo + 2.2, per = 1.05;
    const startCam = this.P.clone().addScaledVector(this.fwd, -1);
    this.during(fo + 1.0, flyStart, () => { this.camPos.copy(startCam); this.camLook.copy(path[0]); });
    bubbles.forEach((b, i) => {
      const t0 = flyStart + i * per;
      this.during(t0, t0 + per, (k) => {
        const from = i === 0 ? startCam : path[i - 1];
        this.camPos.lerpVectors(from, path[i], ease.inOut(k));
        this.camLook.copy(path[Math.min(path.length - 1, i + 1)]);
        this.fov = this.ctx.settings().fov + 20 * Math.sin(k * Math.PI);
      });
      this.at(t0 + per * 0.85, () => {
        audio.chime(2 + i * 3, 0.3); audio.boom(0.4, 60 + i * 8);
        this.flash(cols[i], 0.25);
        this.burst(b.position, 90, { speed: 4, size: 0.1, life: 1.2, drag: 1.2, color: () => { const c = new THREE.Color(cols[i]); return [c.r * 3, c.g * 3, c.b * 3]; } });
        b.visible = false;
        u.uWarp.value = 0.6;
      });
      this.during(t0 + per * 0.85, t0 + per * 1.4, (k) => { u.uWarp.value = 0.6 * (1 - k); });
    });
    // Everything collapses to one point back where we started.
    const end = flyStart + cols.length * per;
    const shardsAll = [];
    this.at(end, () => {
      audio.riser(1.6, 0.4, 4000, 100);
      for (let i = 0; i < 120; i++) {
        const c = new THREE.Color().setHSL(i / 120, 1, 0.6).multiplyScalar(3);
        const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), r = 8 + Math.random() * 6;
        shardsAll.push({ from: this.P.clone().add(V(Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r, Math.sin(b) * Math.sin(a) * r)), c: [c.r, c.g, c.b] });
      }
    });
    this.during(end, end + 1.8, (k, dt) => {
      this.camPos.copy(this.P).addScaledVector(this.fwd, -3.2).add(V(0, 0.3, 0));
      this.camLook.copy(this.P);
      this.fov = this.ctx.settings().fov - 10 * k;
      const e = ease.in(k);
      for (const s of shardsAll) { if (Math.random() < 0.5) { const p = s.from.clone().lerp(this.P, e); this.ctx.sparks.emit(p.x, p.y, p.z, 0, 0, 0, { size: 0.12, life: 0.35, color: s.c }); } }
      this.shakeAmt = Math.max(this.shakeAmt, k * 0.4);
      this.glitch(k * 0.4);
    });
    // Big bang.
    this.at(end + 1.8, () => {
      audio.boom(1, 28); audio.shockwave(); audio.choir(60, 6, 0.26); audio.sparkle(30, 0.4);
      this.flash('#ffffff', 0.45);
      this.shake(1);
      g.position.copy(this.P); g.scale.setScalar(this.oreScale);
      this.fov = this.ctx.settings().fov + 30;
      for (let i = 0; i < 6; i++) this.at(this.t + i * 0.12, () => this.ring({ color: cols[i], to: 4 + i * 1.5, dur: 1.2, thickness: 0.04, axis: i % 2 ? 'view' : 'y' }));
      this.burst(this.P, 400, { speed: 6, size: 0.1, life: 2.2, drag: 1.1, color: () => { const c = new THREE.Color().setHSL(Math.random(), 1, 0.6); return [c.r * 3, c.g * 3, c.b * 3]; } });
    });
    this.during(end + 1.8, 16, (k, dt, t) => {
      g.rotation.y = t * 1.2;
      this.fov += (this.ctx.settings().fov - this.fov) * Math.min(1, dt * 2);
      const a = t * 0.3;
      this.camPos.copy(this.P).add(V(Math.sin(a) * 2.6, 0.3, Math.cos(a) * 2.6).applyAxisAngle(V(0, 1, 0), Math.atan2(-this.fwd.x, -this.fwd.z)));
      this.camLook.copy(this.P);
      if (Math.random() < 0.4) { const c = new THREE.Color().setHSL((t * 0.3) % 1, 1, 0.6); const ang = Math.random() * 6.28; this.ctx.sparks.emit(this.P.x + Math.cos(ang) * 0.5, this.P.y, this.P.z + Math.sin(ang) * 0.5, Math.cos(ang) * 0.6, 0.4, Math.sin(ang) * 0.6, { size: 0.07, life: 1.2, color: [c.r * 3, c.g * 3, c.b * 3] }); }
    });
    this.during(end + 1.8, 16, (k, dt, t) => { this.tierLight.color.setHSL((t * 0.2) % 1, 1, 0.6); this.tierLight.intensity = 8; });
    this.addCleanup(() => { this.ctx.setWorldVisible(true); u.uWarp.value = 0; });
    return 16;
  }

  unknown() {
    const fo = this.fakeout(1.6);
    const g = this.model.group;
    const u = this.ctx.post.u;
    const rockU = this.ctx.rockMat.userData.uniforms;
    // Everything stops and goes black.
    this.at(fo, () => {
      this.timeScale = 0;
      audio.setMusic('silent');
      audio.setWind(0);
      this.ctx.setLanternDim(0);
      this.tierLight.intensity = 0;
      u.uFade.value = 1;
    });
    this.at(fo + 0.8, () => audio.heartbeat(4, 1.0));
    this.at(fo + 4.8, () => { this.timeScale = 1; audio.rumble(4, 1); audio.riser(4.5, 0.4, 60, 1200); });
    // The mine is unmade...
    this.during(fo + 4.8, fo + 8.4, (k) => {
      u.uFade.value = 1 - clamp01(k * 3) * 0.7;
      rockU.uUnmake.value = ease.inOut(k) * 1.0;
      this.ctx.setLanternDim(0.25 * k);
      this.ctx.setPropsVisible(k < 0.5);
      if (Math.random() < 0.5) this.glitch(0.3);
      this.shake(0.2);
    });
    this.at(fo + 8.4, () => {
      audio.boom(1, 28); audio.choir(48, 6, 0.3);
      this.flash('#ffffff', 0.9);
      g.position.copy(this.P); g.scale.setScalar(this.oreScale * 1.2);
      this.burst(this.P, 400, { speed: 8, size: 0.1, life: 2.2, drag: 0.9, color: () => { const c = new THREE.Color().setHSL(Math.random(), 1, 0.65); return [c.r * 4, c.g * 4, c.b * 4]; } });
      this.ring({ color: '#ffffff', to: 12, dur: 1.6, thickness: 0.04 });
      this.ring({ color: '#ff8af0', to: 9, dur: 1.4, axis: 'view', thickness: 0.03 });
    });
    // ...and rebuilt around the ore.
    this.during(fo + 8.6, fo + 12.4, (k, dt, t) => {
      rockU.uUnmake.value = 1 - ease.inOut(k);
      u.uFade.value = 0.3 * (1 - k);
      this.ctx.setLanternDim(0.25 + 0.75 * k);
      if (k > 0.5) this.ctx.setPropsVisible(true);
      if (Math.random() < 0.8) { const c = new THREE.Color().setHSL((t * 0.2 + Math.random() * 0.2) % 1, 1, 0.6); const a = Math.random() * 6.28; this.ctx.sparks.emit(this.P.x + Math.cos(a) * 4, this.P.y + (Math.random() - 0.5) * 3, this.P.z + Math.sin(a) * 4, 0, 0, 0, { size: 0.08, life: 1.5, color: [c.r * 3, c.g * 3, c.b * 3], attract: [this.P.x, this.P.y, this.P.z, 2.5], drag: 1 }); }
    });
    this.during(fo + 8.4, 15, (k, dt, t) => {
      g.rotation.set(Math.sin(t * 0.5) * 0.4, t * 0.8, 0);
      this.tierLight.color.setHSL((t * 0.15) % 1, 0.9, 0.6);
      this.tierLight.intensity = 18;
    });
    this.during(fo, 15, (k) => {
      const tt = this.t - fo;
      const r = tt < 8.4 ? 3.4 : 3.4 - Math.min(1, (tt - 8.4) / 4) * 1.4;
      this.camPos.copy(this.P).addScaledVector(this.fwd.clone().applyAxisAngle(V(0, 1, 0), (tt > 8.4 ? (tt - 8.4) * 0.12 : 0)), -r).add(V(0, 0.4, 0));
      this.camLook.copy(this.P);
    });
    this.addCleanup(() => { this.ctx.setPropsVisible(true); });
    return 15;
  }

  // ---------------------------------------------------- realms (tiers 20-29)
  /** A big sphere around the presentation point drawn by a custom shader body.
   *  The shader gets vD (direction), uT (time), uO (opacity) and must set vec3 c. */
  realm(body, radius = 70) {
    const m = this.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uO: { value: 0 }, uK: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float uT; uniform float uO; uniform float uK; varying vec3 vD;
        float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){ vec3 c = vec3(0.0); ${body} gl_FragColor = vec4(c, uO); }`,
      side: THREE.BackSide, transparent: true, depthWrite: false,
    })));
    m.position.copy(this.P);
    m.renderOrder = -10;
    this.during(0, 60, (k, dt, t) => { m.material.uniforms.uT.value = t; });
    return m;
  }

  /** Fade to black at t, swap the cave for a realm, fade back in. */
  enterRealm(t, realm, fade = 0.8) {
    const u = this.ctx.post.u;
    this.during(t, t + fade, (k) => { u.uFade.value = k; });
    this.at(t + fade, () => { this.ctx.setWorldVisible(false); realm.material.uniforms.uO.value = 1; });
    this.during(t + fade, t + fade * 2, (k) => { u.uFade.value = 1 - k; });
    this.addCleanup(() => { this.ctx.setWorldVisible(true); u.uFade.value = 0; u.uWarp.value = 0; u.uTint.value.w = 0; u.uDesat.value = 0; u.uMirror.value = 0; });
    return t + fade * 2;
  }

  spin(t0, t1, speed = 1.2) { this.during(t0, t1, (k, dt, t) => { this.model.group.rotation.y = t * speed; }); }

  showOre(scale = 1) { const g = this.model.group; g.position.copy(this.P); g.scale.setScalar(this.oreScale * scale); g.visible = true; }

  colBurst(pos, n, col, o = {}) { const c = new THREE.Color(col); this.burst(pos, n, { speed: 4, size: 0.09, life: 1.4, drag: 1.3, color: () => [c.r * 3, c.g * 3, c.b * 3], ...o }); }

  /** The common ending: shockwave, rings, slow orbit. */
  climax(t, end, cols) {
    this.at(t, () => {
      audio.boom(1, 30); audio.shockwave(); audio.choir(60, 5, 0.22); audio.sparkle(24, 0.35);
      this.flash(cols[0], 0.45); this.shake(0.9); this.showOre();
      cols.forEach((c, i) => this.at(this.t + i * 0.12, () => this.ring({ color: c, to: 4 + i * 1.6, dur: 1.2, thickness: 0.035, axis: i % 2 ? 'view' : 'y' })));
      cols.forEach((c) => this.colBurst(this.P, 120, c, { speed: 5 }));
    });
    this.orbit(t, end, { radius: 2.6, height: 0.35, turns: 0.35 });
    this.spin(t, end);
  }

  // Eternal: time stops. Giant clock rings tick around you, sand pours up out
  // of the floor into an hourglass and the ore forms from the falling sand.
  eternal() {
    const fo = this.fakeout(1.4);
    const realm = this.realm(`float h = vD.y*0.5+0.5; c = mix(vec3(0.12,0.06,0.02), vec3(0.45,0.25,0.08), h); float r = length(vD.xz); float ticks = step(0.97, fract(atan(vD.x,vD.z)/6.2832*60.0)) * smoothstep(0.3,0.0,abs(vD.y)); c += vec3(1.0,0.7,0.3)*ticks*0.6; c *= 0.6;`);
    const s0 = this.enterRealm(fo, realm);
    const rings = [];
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Group();
      const torus = new THREE.Mesh(new THREE.TorusGeometry(1.4 + i * 0.9, 0.03, 8, 120), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.4, 0.5), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      r.add(torus);
      for (let j = 0; j < 12; j++) { const tk = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.25, 0.05), torus.material); const a = (j / 12) * Math.PI * 2; tk.position.set(Math.cos(a) * (1.4 + i * 0.9), Math.sin(a) * (1.4 + i * 0.9), 0); tk.rotation.z = a + Math.PI / 2; r.add(tk); }
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.4 + i * 0.9, 0.04), torus.material); hand.geometry.translate(0, (1.4 + i * 0.9) / 2, 0); r.add(hand); r.userData.hand = hand;
      r.position.copy(this.P); r.lookAt(this.P.clone().addScaledVector(this.fwd, -5)); r.scale.setScalar(0.001);
      this.add(r); rings.push(r);
    }
    this.at(fo, () => { audio.setMusic('silent'); this.timeScale = 0.2; });
    this.during(s0, s0 + 1.5, (k) => { rings.forEach((r, i) => r.scale.setScalar(Math.max(0.001, ease.back(clamp01(k * 1.5 - i * 0.15))))); });
    let tick = 0;
    this.during(s0, s0 + 8, (k, dt, t) => {
      if (t > tick) { tick = t + 0.5; audio.tone(audio.out(null, 0.4, 0.4), { type: 'square', freq: tick % 1 < 0.5 ? 1800 : 1500, dur: 0.03, gain: 0.25 }); rings.forEach((r, i) => { r.userData.hand.rotation.z -= Math.PI / (6 + i * 3); }); }
      rings.forEach((r, i) => { r.rotation.z += dt * 0.1 * (i % 2 ? -1 : 1) * (1 + k * 6); });
      // sand rises then falls into the hourglass shape
      for (let n = 0; n < 6; n++) { const a = Math.random() * 6.28, rr = 2 + Math.random() * 2; this.ctx.sparks.emit(this.P.x + Math.cos(a) * rr, this.floorY + 0.1, this.P.z + Math.sin(a) * rr, 0, 0.5, 0, { size: 0.05, life: 2.5, color: [2.4, 1.6, 0.6], attract: [this.P.x, this.P.y + 0.1, this.P.z, 1.8 + k * 3], drag: 1.2 }); }
      this.camPos.copy(this.P).addScaledVector(this.fwd.clone().applyAxisAngle(V(0, 1, 0), k * 0.6), -4.2 + k * 1.4).add(V(0, 0.5 - k * 0.3, 0));
      this.camLook.copy(this.P);
    });
    this.during(s0 + 2, s0 + 8, (k) => { const g = this.model.group; g.position.copy(this.P); g.scale.setScalar(this.oreScale * Math.max(0.001, ease.in(k)) * 0.8); });
    this.at(s0 + 7.2, () => { this.timeScale = 1; audio.riser(0.8, 0.4, 200, 3000); });
    this.during(s0 + 7.2, s0 + 8, (k) => { rings.forEach((r) => r.scale.setScalar(1 + k * 4)); rings.forEach((r) => r.children.forEach((c) => { c.material.opacity = 0.85 * (1 - k); })); });
    this.climax(s0 + 8, 16, ['#ff9f1c', '#ffe2a8', '#ffcf5a']);
    this.addCleanup(() => { this.timeScale = 1; });
    this.tierGlow(fo, 16, 10);
    return 16;
  }

  // Infinite: you fall down an endless tunnel of glowing rings that never ends,
  // then an infinity sign is drawn in light and the ore drops out of its centre.
  infinite() {
    const fo = this.fakeout(1.2);
    const u = this.ctx.post.u;
    const realm = this.realm(`c = vec3(0.0,0.03,0.025) + vec3(0.1,0.5,0.4)*pow(max(0.0, dot(vD, vec3(0.0,-1.0,0.0))),8.0);`);
    const s0 = this.enterRealm(fo, realm, 0.6);
    const N = 40, rings = [];
    const down = V(0, -1, 0);
    for (let i = 0; i < N; i++) {
      const c = new THREE.Color().setHSL(0.42 + (i % 8) * 0.02, 1, 0.55).multiplyScalar(2.2);
      const r = this.add(new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.04, 6, 64), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })));
      r.rotation.x = Math.PI / 2; rings.push(r);
    }
    let depth = 0;
    this.during(s0, s0 + 7, (k, dt, t) => {
      depth += dt * (4 + k * 18);
      rings.forEach((r, i) => { const y = ((i * 1.2 - depth) % (N * 1.2) + N * 1.2) % (N * 1.2); r.position.set(this.P.x + Math.sin(i * 0.4 + t) * 0.3, this.P.y - y, this.P.z + Math.cos(i * 0.4 + t) * 0.3); r.rotation.z = t * 0.5 + i * 0.2; r.material.opacity = 0.8 * clamp01(1 - y / (N * 1.2)); });
      this.camPos.copy(this.P).add(V(0, 1.2, 0)); this.camLook.copy(this.P).addScaledVector(down, 10).addScaledVector(this.fwd, 0.01);
      this.fov = this.ctx.settings().fov + 25 * k; u.uWarp.value = 0.3 * k;
      if (Math.random() < 0.3) audio.chime(Math.floor(Math.random() * 12), 0.08);
    });
    this.at(s0, () => { audio.riser(7, 0.3, 100, 1600); audio.setWind(0.6); });
    // infinity sign
    const fig = s0 + 7;
    this.at(fig, () => { rings.forEach((r) => { r.visible = false; }); u.uWarp.value = 0; this.flash('#7cffcb', 0.35); audio.boom(0.7, 50); audio.setWind(0.1); });
    this.during(fig, fig + 3, (k) => {
      this.fov = this.ctx.settings().fov;
      this.camPos.copy(this.P).addScaledVector(this.fwd, -4).add(V(0, 0.2, 0)); this.camLook.copy(this.P);
      for (let n = 0; n < 8; n++) {
        const a = (k * 2 + n * 0.01) * Math.PI * 2; const d = 1 + Math.sin(a) ** 2;
        const x = 1.6 * Math.cos(a) / d, y = 1.6 * Math.sin(a) * Math.cos(a) / d;
        const p = this.P.clone().addScaledVector(this.side, x).add(V(0, y, 0));
        this.ctx.sparks.emit(p.x, p.y, p.z, 0, 0, 0, { size: 0.09, life: 2.5, color: [0.6, 3, 2.2] });
      }
    });
    this.during(fig + 2, fig + 3.5, (k) => { const g = this.model.group; g.position.copy(this.P).add(V(0, 2 * (1 - ease.out(k)), 0)); g.scale.setScalar(this.oreScale * Math.max(0.001, k)); });
    this.climax(fig + 3.5, 16, ['#7cffcb', '#e0fff4', '#3affb0', '#a0fff0']);
    this.tierGlow(fo, 16, 10);
    return 16;
  }

  // Primordial: the sky burns red, meteors rain down and crater the ground, the
  // floor cracks open into lava and a molten ore rises out of the planet's core.
  primordial() {
    const fo = this.fakeout(1.3);
    const u = this.ctx.post.u;
    const realm = this.realm(`float h = vD.y*0.5+0.5; c = mix(vec3(0.5,0.05,0.0), vec3(0.08,0.0,0.02), h); float n = h3(floor(vD*40.0+vec3(0.0,uT*0.5,0.0))); c += vec3(1.0,0.3,0.0)*step(0.995,n)*smoothstep(0.4,0.9,h); c += vec3(0.8,0.2,0.0)*pow(1.0-h,6.0)*(0.6+0.4*sin(uT*3.0+vD.x*10.0));`);
    const s0 = this.enterRealm(fo, realm);
    const lava = this.add(new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uK: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'uniform float uT; uniform float uK; varying vec2 vU; void main(){ float r = length(vU); float cr = abs(sin(atan(vU.y,vU.x)*7.0 + r*2.0)) ; float crack = smoothstep(0.08,0.0, cr*0.3) * step(r, uK*6.0); vec3 rock = vec3(0.08,0.03,0.02); vec3 lv = mix(vec3(1.4,0.25,0.0), vec3(2.2,1.2,0.2), 0.5+0.5*sin(uT*4.0+r*3.0)); float pool = smoothstep(1.4*uK, 0.6*uK, r); gl_FragColor = vec4(mix(rock, lv, max(crack, pool)), 1.0); }' })));
    lava.rotation.x = -Math.PI / 2; lava.position.set(this.P.x, this.floorY + 0.02, this.P.z); lava.visible = false;
    this.at(s0 - 0.8, () => { lava.visible = true; });
    this.during(s0, 16, (k, dt, t) => { lava.material.uniforms.uT.value = t; });
    this.at(fo, () => { audio.rumble(6, 0.7); });
    // meteors
    for (let i = 0; i < 9; i++) {
      const t0 = s0 + 0.3 + i * 0.55;
      const a = Math.random() * 6.28, rr = 1.5 + Math.random() * 3.5;
      const hit = V(this.P.x + Math.cos(a) * rr, this.floorY, this.P.z + Math.sin(a) * rr);
      const from = hit.clone().add(V(-6 + Math.random() * 3, 14, -4));
      this.during(t0, t0 + 0.6, (k) => { const p = from.clone().lerp(hit, k); for (let n = 0; n < 4; n++) this.ctx.sparks.emit(p.x, p.y, p.z, (Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5), { size: 0.25 - n * 0.04, life: 0.5, color: [4, 1.2 + n * 0.3, 0.2] }); });
      this.at(t0 + 0.6, () => { audio.boom(0.6, 40 + i * 3); this.shake(0.6); this.burst(hit, 60, { speed: 4, up: 3, size: 0.1, life: 1.2, gravity: 6, color: () => [4, 1.2, 0.2] }); this.ring({ pos: hit.clone().add(V(0, 0.05, 0)), color: '#ff6a20', to: 2.2, dur: 0.6 }); });
    }
    this.during(s0, s0 + 6, (k) => { this.camPos.copy(this.P).addScaledVector(this.fwd, -5 + k).add(V(0, 2.4 - k, 0)); this.camLook.copy(this.P).add(V(0, -0.4, 0)); });
    // ground cracks, lava pool, ore rises
    const cr = s0 + 5.6;
    this.during(cr, cr + 2.5, (k) => { lava.material.uniforms.uK.value = ease.inOut(k); this.shakeAmt = Math.max(this.shakeAmt, 0.3); });
    this.at(cr, () => { audio.rumble(3, 1); u.uTint.value.set(1, 0.5, 0.3, 0.2); });
    this.during(cr + 2, cr + 5, (k, dt, t) => {
      const g = this.model.group; g.position.set(this.P.x, this.floorY - 0.6 + (this.P.y - this.floorY + 0.6) * ease.out(k), this.P.z); g.scale.setScalar(this.oreScale); g.rotation.y = t;
      this.camPos.copy(this.P).addScaledVector(this.fwd, -3).add(V(0, 0.2, 0)); this.camLook.copy(g.position);
      if (Math.random() < 0.8) this.ctx.sparks.emit(this.P.x + (Math.random() - 0.5), this.floorY + 0.1, this.P.z + (Math.random() - 0.5), 0, 2 + Math.random() * 2, 0, { size: 0.1, life: 0.9, gravity: 3, color: [4, 1.5, 0.2] });
    });
    this.climax(cr + 5, 16, ['#ff4a12', '#ffc27a', '#ff8a00']);
    this.tierGlow(fo, 16, 14);
    return 16;
  }

  // Abyssal: the cave floods. You sink through dark water past light rays and
  // bubbles, something enormous glows in the deep, and the ore rises from it.
  abyssal() {
    const fo = this.fakeout(1.3);
    const u = this.ctx.post.u;
    const realm = this.realm(`float h = vD.y*0.5+0.5; c = mix(vec3(0.0,0.01,0.04), vec3(0.02,0.18,0.35), pow(h,2.0)); float ca = sin(vD.x*30.0+uT*1.3+sin(vD.z*20.0+uT))*sin(vD.z*25.0-uT*1.1); c += vec3(0.1,0.4,0.6)*smoothstep(0.6,1.0,ca)*smoothstep(0.6,1.0,h); float ray = pow(max(0.0,sin(atan(vD.x,vD.z)*9.0+uT*0.2)),12.0)*smoothstep(0.3,1.0,h); c += vec3(0.1,0.35,0.5)*ray*0.6; c += vec3(0.1,0.5,1.0)*uK*pow(max(0.0,-vD.y),5.0);`);
    this.at(fo, () => { audio.setWind(0.4); audio.noise(audio.out(null, 0.6, 0.6), { buffer: 'brown', dur: 3, gain: 0.5, type: 'lowpass', freq: 400 }); });
    this.during(fo, fo + 1.6, (k) => { u.uTint.value.set(0.2, 0.6, 1, 0.5 * k); u.uBlur && (u.uBlur.value = 0.5 * k); });
    const s0 = this.enterRealm(fo + 0.6, realm, 0.6);
    this.during(s0, s0 + 7, (k, dt) => {
      this.camPos.copy(this.P).addScaledVector(this.fwd, -3.5).add(V(0, 3 - k * 3, 0));
      this.camLook.copy(this.P).add(V(0, -2 + k * 2, 0));
      for (let n = 0; n < 3; n++) this.ctx.sparks.emit(this.P.x + (Math.random() - 0.5) * 6, this.P.y - 3, this.P.z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 0.2, 1 + Math.random(), (Math.random() - 0.5) * 0.2, { size: 0.05 + Math.random() * 0.06, life: 4, color: [0.6, 1.4, 2.2] });
      realm.material.uniforms.uK.value = k;
      u.uWarp.value = 0.08 + Math.sin(this.t * 2) * 0.04;
    });
    this.at(s0 + 2, () => audio.roar('big', null, 0.6));
    // The giant eye in the deep.
    const eye = this.add(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({ uniforms: { uO: { value: 0 }, uT: { value: 0 } }, vertexShader: 'varying vec3 vN; void main(){ vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'uniform float uO; uniform float uT; varying vec3 vN; void main(){ float d = length(vN.xy); float pupil = smoothstep(0.18,0.12, abs(vN.x)*(1.0+0.5*sin(uT))) * step(0.0, vN.z); vec3 c = mix(vec3(0.0,0.6,1.4), vec3(1.2,1.6,2.0), smoothstep(0.9,0.2,d)); c *= 1.0 - pupil; gl_FragColor = vec4(c*uO, uO); }', transparent: true, depthWrite: false })));
    eye.position.copy(this.P).add(V(0, -6, 0)).addScaledVector(this.fwd, 4); eye.scale.setScalar(2.5); eye.visible = false;
    this.during(s0 + 3, s0 + 7, (k, dt, t) => { eye.visible = true; eye.lookAt(this.ctx.camera.position); eye.material.uniforms.uO.value = Math.sin(k * Math.PI); eye.material.uniforms.uT.value = t * 3; });
    this.during(s0 + 6, s0 + 9, (k, dt, t) => { const g = this.model.group; g.position.copy(this.P).add(V(0, -3 * (1 - ease.out(k)), 0)); g.scale.setScalar(this.oreScale * Math.max(0.001, k)); g.rotation.y = t; this.camLook.copy(g.position); });
    this.during(s0 + 7, s0 + 9, () => { this.camPos.copy(this.P).addScaledVector(this.fwd, -3).add(V(0, 0.2, 0)); });
    this.during(s0 + 9, s0 + 10, (k) => { u.uTint.value.w = 0.5 * (1 - k); if (u.uBlur) u.uBlur.value = 0.5 * (1 - k); });
    this.climax(s0 + 9, 16, ['#1f8fff', '#7fe8ff', '#2affe0']);
    this.tierGlow(fo, 16, 10);
    return 16;
  }

  // Astral: you float into a night sky. Stars light up one by one and are drawn
  // together with lines into a giant constellation that becomes the ore.
  astral() {
    const fo = this.fakeout(1.4);
    const realm = this.add(new THREE.Mesh(new THREE.SphereGeometry(80, 48, 24), skyMaterial('night')));
    realm.position.copy(this.P); realm.renderOrder = -10;
    realm.material.uniforms.uOpacity = realm.material.uniforms.uOpacity; realm.material.uniforms.uO = realm.material.uniforms.uOpacity;
    this.during(0, 30, (k, dt, t) => { realm.material.uniforms.uTime.value = t; });
    const s0 = this.enterRealm(fo, realm);
    const pts = [];
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; const r = 1.3 + (i % 2) * 0.9; pts.push(this.P.clone().add(V(0, 0.4, 0)).addScaledVector(this.side, Math.cos(a) * r).add(V(0, Math.sin(a) * r, 0)).addScaledVector(this.fwd, 2)); }
    const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(1.6, 1.2, 2.4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
    const geo = new THREE.BufferGeometry().setFromPoints([...pts, pts[0]]);
    const line = this.add(new THREE.Line(geo, lineMat)); geo.setDrawRange(0, 0);
    const stars = pts.map((p) => { const s = this.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkleSprite(), color: new THREE.Color(2, 1.7, 2.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))); s.position.copy(p); s.scale.setScalar(0.001); return s; });
    this.at(fo, () => { audio.choir(64, 10, 0.18); audio.setWind(0.15); });
    stars.forEach((s, i) => { const t0 = s0 + 0.4 + i * 0.3; this.at(t0, () => audio.chime(i % 12, 0.2)); this.during(t0, t0 + 0.4, (k) => s.scale.setScalar(0.5 * ease.back(k))); });
    this.during(s0 + 0.4, s0 + 5, (k, dt, t) => { geo.setDrawRange(0, Math.floor(k * (pts.length + 1))); stars.forEach((s, i) => { s.material.rotation = t + i; }); });
    this.during(s0, s0 + 6, (k) => { this.camPos.copy(this.P).addScaledVector(this.fwd, -2.5 - k).add(V(0, -0.4 + k * 0.6, 0)); this.camLook.copy(this.P).addScaledVector(this.fwd, 2).add(V(0, 0.4, 0)); });
    // the constellation collapses into the ore
    const cc = s0 + 6;
    this.at(cc, () => { audio.riser(1.5, 0.35, 400, 3000); });
    this.during(cc, cc + 1.6, (k) => { const c = this.P.clone(); const e = ease.in(k); stars.forEach((s, i) => s.position.copy(pts[i]).lerp(c, e)); const arr = geo.attributes.position; pts.forEach((p, i) => { const q = p.clone().lerp(c, e); arr.setXYZ(i, q.x, q.y, q.z); }); arr.setXYZ(pts.length, ...pts[0].clone().lerp(c, e).toArray()); arr.needsUpdate = true; lineMat.opacity = 0.9 * (1 - k); this.camLook.copy(c); });
    this.at(cc + 1.6, () => { stars.forEach((s) => { s.visible = false; }); line.visible = false; });
    this.climax(cc + 1.6, 16, ['#b98cff', '#f0e2ff', '#7a8cff', '#ff9cf0']);
    this.tierGlow(fo, 16, 10);
    return 16;
  }

  // Chaotic: the world breaks apart. The screen tears, the camera spins, a storm
  // of coloured fragments whirls around the ore in every direction then slams in.
  chaotic() {
    const fo = this.fakeout(1.0);
    const u = this.ctx.post.u;
    const realm = this.realm(`vec3 q = floor(vD*6.0 + vec3(floor(uT*4.0))); float n = h3(q); c = 0.5 + 0.5*cos(6.2832*(n + vec3(0.0,0.33,0.67)) + uT); c *= 0.25 * step(0.4, n);`);
    const s0 = this.enterRealm(fo, realm, 0.4);
    const frags = [];
    for (let i = 0; i < 60; i++) {
      const c = new THREE.Color().setHSL(Math.random(), 1, 0.55).multiplyScalar(1.8);
      const m = this.add(new THREE.Mesh(new THREE.TetrahedronGeometry(0.1 + Math.random() * 0.25), new THREE.MeshBasicMaterial({ color: c })));
      m.userData = { a: Math.random() * 6.28, b: Math.random() * 6.28, r: 1.5 + Math.random() * 3, s: (Math.random() - 0.5) * 6 };
      frags.push(m);
    }
    this.at(fo, () => { audio.glitch(8, 0.35); audio.rumble(8, 0.5); });
    let nextCut = 0;
    this.during(s0, s0 + 7.5, (k, dt, t) => {
      this.glitchAmt = Math.max(this.glitchAmt, 0.3 + 0.4 * Math.abs(Math.sin(t * 7)));
      frags.forEach((m) => { const d = m.userData; d.a += dt * d.s * (1 + k * 2); d.b += dt * d.s * 0.7; const r = d.r * (1 - ease.in(k) * 0.85); m.position.copy(this.P).add(V(Math.sin(d.b) * Math.cos(d.a) * r, Math.cos(d.b) * r, Math.sin(d.b) * Math.sin(d.a) * r)); m.rotation.x += dt * 5; m.rotation.y += dt * 4; });
      if (t > nextCut) { nextCut = t + 0.35 + Math.random() * 0.4; const a = Math.random() * 6.28; this.camPos.copy(this.P).add(V(Math.cos(a) * 3.5, (Math.random() - 0.3) * 2.5, Math.sin(a) * 3.5)); this.camLerp = 50; this.flash(new THREE.Color().setHSL(Math.random(), 1, 0.6).getStyle(), 0.18); audio.boom(0.3, 80 + Math.random() * 60); u.uMirror.value = Math.random() < 0.3 ? 1 : 0; }
      this.camLook.copy(this.P);
      this.fov = this.ctx.settings().fov + Math.sin(t * 9) * 12;
    });
    this.at(s0 + 7.5, () => { frags.forEach((m) => { m.visible = false; }); u.uMirror.value = 0; this.camLerp = 6; this.fov = this.ctx.settings().fov; });
    this.climax(s0 + 7.5, 16, ['#ff1f6b', '#ffe14d', '#2affd0', '#7a5cff', '#ff8a00']);
    this.tierGlow(fo, 16, 12);
    return 16;
  }

  // Sovereign: a golden throne room. Banners unfurl, trumpets sound, a crown of
  // light descends and the ore is crowned on a rising pedestal.
  sovereign() {
    const fo = this.fakeout(1.4);
    const realm = this.realm(`float h = vD.y*0.5+0.5; float col = step(0.85, fract(atan(vD.x,vD.z)/6.2832*16.0)); c = mix(vec3(0.15,0.06,0.02), vec3(0.4,0.25,0.06), h) + vec3(0.6,0.45,0.1)*col*smoothstep(0.85,0.4,h)*0.5; c += vec3(1.0,0.8,0.3)*pow(h,12.0);`);
    const s0 = this.enterRealm(fo, realm);
    const ped = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1, 24), new THREE.MeshStandardMaterial({ color: '#d4a017', metalness: 1, roughness: 0.25, emissive: '#3a2400' })));
    ped.position.set(this.P.x, this.floorY - 0.5, this.P.z);
    const crown = new THREE.Group();
    const gold = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2, 0.6), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    crown.add(new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.04, 8, 48), gold)); crown.children[0].rotation.x = Math.PI / 2;
    for (let i = 0; i < 8; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 6), gold); const a = (i / 8) * Math.PI * 2; sp.position.set(Math.cos(a) * 0.45, 0.15, Math.sin(a) * 0.45); crown.add(sp); }
    this.add(crown); crown.position.copy(this.P).add(V(0, 8, 0));
    const banners = [-1, 1].flatMap((s) => [0, 1, 2].map((j) => { const b = this.add(new THREE.Mesh(new THREE.PlaneGeometry(0.9, 3, 1, 8), new THREE.MeshStandardMaterial({ color: '#8a0018', emissive: '#300008', side: THREE.DoubleSide }))); b.geometry.translate(0, -1.5, 0); b.position.copy(this.P).addScaledVector(this.side, s * (2.5 + j * 0.3)).addScaledVector(this.fwd, -1 + j * 2).add(V(0, 3.5, 0)); b.lookAt(this.P.clone().setY(b.position.y)); b.scale.y = 0.001; return b; }));
    const fanfare = (i) => { [0, 4, 7, 12].forEach((n, j) => audio.tone(audio.out(null, 0.35, 0.4), { type: 'sawtooth', freq: 262 * Math.pow(2, (n + i) / 12), start: j * 0.12, dur: 0.5, gain: 0.12 })); };
    this.at(s0, () => fanfare(0)); this.at(s0 + 1.2, () => fanfare(5)); this.at(s0 + 2.4, () => fanfare(7));
    banners.forEach((b, i) => this.during(s0 + 0.2 + i * 0.25, s0 + 1.2 + i * 0.25, (k) => { b.scale.y = Math.max(0.001, ease.back(k)); }));
    this.during(s0, s0 + 4, (k) => { this.camPos.copy(this.P).addScaledVector(this.fwd, -6 + k * 2).add(V(0, 1.5 - k, 0)); this.camLook.copy(this.P); });
    this.during(s0 + 3, s0 + 6, (k, dt, t) => { ped.position.y = this.floorY - 0.5 + ease.out(k) * (this.P.y - this.floorY - 0.4); const g = this.model.group; g.position.copy(ped.position).add(V(0, 0.75, 0)); g.scale.setScalar(this.oreScale * Math.max(0.001, k)); g.rotation.y = t; });
    this.at(s0 + 3, () => audio.rumble(3, 0.4));
    this.during(s0 + 6, s0 + 9, (k, dt, t) => { crown.position.copy(this.model.group.position).add(V(0, 0.55 + 7 * (1 - ease.out(k)), 0)); crown.rotation.y = t; this.camPos.copy(this.P).addScaledVector(this.fwd, -3).add(V(0, 0.6, 0)); this.camLook.copy(crown.position).lerp(this.model.group.position, k); });
    this.at(s0 + 9, () => { audio.choir(67, 6, 0.25); fanfare(12); });
    this.during(s0 + 9, 17, (k, dt, t) => { crown.position.copy(this.model.group.position).add(V(0, 0.55 + Math.sin(t * 2) * 0.05, 0)); crown.rotation.y = t; });
    this.at(s0 + 9, () => { this.oreScale *= 1; });
    this.climax(s0 + 9, 17, ['#ffd700', '#fff8d0', '#ff3a3a']);
    this.during(s0 + 9, 17, () => { this.model.group.position.copy(ped.position).add(V(0, 0.75, 0)); });
    this.tierGlow(fo, 17, 12);
    return 17;
  }

  // Paradox: the world flips upside down and turns negative. The ore appears as
  // a reflection first, copies of it fly in from mirrored worlds and fuse.
  paradox() {
    const fo = this.fakeout(1.4);
    const u = this.ctx.post.u;
    const realm = this.realm(`vec3 d = vD; float ch = mod(floor(d.x*8.0+uT*0.3)+floor(d.y*8.0)+floor(d.z*8.0),2.0); c = mix(vec3(0.0,0.08,0.05), vec3(0.12,0.0,0.08), ch); c += vec3(0.0,0.6,0.35)*pow(max(0.0,abs(d.y)),20.0);`);
    this.at(fo, () => { audio.glitch(1.2, 0.3); audio.riser(1.5, 0.3, 2000, 200); });
    this.during(fo, fo + 1.5, (k) => { u.uMirror.value = k > 0.5 ? 1 : 0; u.uDesat.value = k; });
    const s0 = this.enterRealm(fo + 1, realm, 0.5);
    const clones = [];
    for (let i = 0; i < 6; i++) { const m = buildOreModel(this.info.ore, this.info.variant.id, { transmission: false }); this.add(m.group); m.group.scale.setScalar(this.oreScale * 0.7); clones.push(m.group); }
    this.during(s0, s0 + 6, (k, dt, t) => {
      // camera turns upside down
      const roll = Math.PI * ease.inOut(clamp01(k * 1.4));
      this.camPos.copy(this.P).addScaledVector(this.fwd, -4).add(V(0, 0.4, 0));
      this.camLook.copy(this.P).add(V(Math.sin(roll) * 0.001, 0, 0));
      this.ctx.camera.up.set(Math.sin(roll) * this.side.x, Math.cos(roll), Math.sin(roll) * this.side.z);
      clones.forEach((c, i) => { const a = (i / 6) * Math.PI * 2 + t * (i % 2 ? 0.8 : -0.8); const r = 3 * (1 - ease.in(clamp01((k - 0.4) / 0.6))) + 0.001; c.position.copy(this.P).add(V(Math.cos(a) * r, Math.sin(a * 2) * r * 0.4, Math.sin(a) * r)); c.rotation.set(t * (i + 1) * 0.3, -t, 0); });
      if (Math.random() < 0.15) { u.uMirror.value = 1 - u.uMirror.value; audio.typeBlips?.(2); }
    });
    this.at(s0 + 6, () => { clones.forEach((c) => { c.visible = false; }); u.uMirror.value = 0; u.uDesat.value = 0; this.ctx.camera.up.set(0, 1, 0); this.glitch(1); });
    this.addCleanup(() => { this.ctx.camera.up.set(0, 1, 0); });
    this.climax(s0 + 6, 17, ['#00ffa0', '#ff3fb4', '#ffffff', '#00ffa0']);
    this.tierGlow(fo, 17, 10);
    return 17;
  }

  // Singularity: a black hole opens. Light bends around it, everything is pulled
  // into its spinning disk, then it explodes outward in twin jets and the ore is left.
  singularity() {
    const fo = this.fakeout(1.6);
    const u = this.ctx.post.u;
    const space = this.add(new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), skyMaterial('space')));
    space.position.copy(this.P); space.renderOrder = -10; space.material.uniforms.uO = space.material.uniforms.uOpacity;
    const s0 = this.enterRealm(fo, space);
    const C = this.P.clone().addScaledVector(this.fwd, 1.5).add(V(0, 0.4, 0));
    const hole = this.add(new THREE.Mesh(new THREE.SphereGeometry(0.7, 32, 16), new THREE.MeshBasicMaterial({ color: '#000000' })));
    hole.position.copy(C); hole.scale.setScalar(0.001);
    const disk = this.add(new THREE.Mesh(new THREE.RingGeometry(0.85, 3, 96, 1), new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uO: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }', fragmentShader: 'uniform float uT; uniform float uO; varying vec2 vU; void main(){ float r = length(vU); float a = atan(vU.y,vU.x); float sw = 0.5+0.5*sin(a*6.0 - uT*6.0 + r*8.0); vec3 c = mix(vec3(2.4,1.2,3.0), vec3(3.0,0.6,1.6), sw) * smoothstep(3.0,1.0,r) * (0.5+sw); gl_FragColor = vec4(c*uO, uO*smoothstep(3.0,0.9,r)); }', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
    disk.position.copy(C); disk.rotation.x = -Math.PI / 2 + 0.35;
    this.at(s0, () => { audio.rumble(8, 0.8); audio.riser(7, 0.35, 60, 600); });
    this.during(s0, s0 + 2, (k) => { hole.scale.setScalar(Math.max(0.001, ease.out(k))); disk.material.uniforms.uO.value = k; });
    this.during(s0, s0 + 8, (k, dt, t) => {
      disk.material.uniforms.uT.value = t;
      u.uWarp.value = 0.15 + 0.35 * k;
      for (let n = 0; n < 6; n++) { const a = Math.random() * 6.28, b = Math.random() * 3.14, r = 6 + Math.random() * 3; const c = new THREE.Color().setHSL(0.75 + Math.random() * 0.15, 1, 0.6); this.ctx.sparks.emit(C.x + Math.sin(b) * Math.cos(a) * r, C.y + Math.cos(b) * r * 0.5, C.z + Math.sin(b) * Math.sin(a) * r, 0, 0, 0, { size: 0.07, life: 1.6, color: [c.r * 3, c.g * 3, c.b * 3], attract: [C.x, C.y, C.z, 6 + k * 10], drag: 0.6 }); }
      this.camPos.copy(C).addScaledVector(this.fwd, -4.5 + k * 1.5).add(V(Math.sin(t * 0.3) * 0.6, 0.8, 0));
      this.camLook.copy(C);
      this.fov = this.ctx.settings().fov + 18 * k;
      this.shakeAmt = Math.max(this.shakeAmt, k * 0.35);
    });
    const ex = s0 + 8;
    const jets = [1, -1].map((s) => { const j = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.35, 12, 24, 1, true), beamMaterial('#c98aff', 0))); j.position.copy(C).add(V(0, s * 6, 0)); if (s < 0) j.rotation.z = Math.PI; return j; });
    this.at(ex, () => { audio.boom(1, 25); audio.shockwave(); this.flash('#ff8af7', 0.45); this.shake(1.2); hole.visible = false; u.uWarp.value = 0; this.fov = this.ctx.settings().fov + 30; this.burst(C, 400, { speed: 7, size: 0.1, life: 2, drag: 1, color: () => { const c = new THREE.Color().setHSL(0.72 + Math.random() * 0.2, 1, 0.6); return [c.r * 3, c.g * 3, c.b * 3]; } }); });
    this.during(ex, ex + 2.5, (k) => { jets.forEach((j) => { j.material.uniforms.uOpacity.value = 0.6 * Math.sin(k * Math.PI); }); disk.material.uniforms.uO.value = 1 - k; disk.scale.setScalar(1 + k * 3); });
    this.during(ex, 18, (k, dt) => { this.fov += (this.ctx.settings().fov - this.fov) * Math.min(1, dt * 2); });
    this.climax(ex + 0.4, 18, ['#7a2bff', '#ff8af7', '#ffffff', '#3a1bff']);
    this.tierGlow(fo, 18, 12);
    return 18;
  }

  // Absolute: the end of everything. Every tier's colour flashes past in order,
  // the world turns pure white, then a great prismatic tree of light grows out
  // of nothing, blooms, and the ore is born at its heart in a final explosion.
  absolute() {
    const fo = this.fakeout(2.0);
    const u = this.ctx.post.u;
    const g = this.model.group;
    const realm = this.realm(`float h = vD.y*0.5+0.5; c = vec3(0.9,0.9,0.95)*(0.25+0.1*h)*(1.0-uK) + (0.5+0.5*cos(6.2832*(h*0.6+uT*0.05+vec3(0.0,0.33,0.67))))*0.18*uK;`);
    // Every tier flashes past.
    const prev = TIERS.slice(0, -1);
    const per = 0.16;
    prev.forEach((t, i) => this.at(fo + i * per, () => { this.tierLight.color.set(t.color); this.tierLight.intensity = 12; this.flash(t.color, 0.2); audio.chime(i % 24 - 6, 0.12); this.ring({ pos: this.origin, color: t.color, to: 1 + i * 0.12, dur: 0.5, axis: 'view', thickness: 0.02 }); }));
    const whiteAt = fo + prev.length * per;
    this.at(whiteAt, () => { audio.setMusic('silent'); audio.riser(1.4, 0.4, 100, 4000); });
    const s0 = this.enterRealm(whiteAt, realm, 1.0);
    this.at(s0, () => { audio.heartbeat(3, 1.1); });
    // Tree of light grows from the floor.
    const branches = [];
    const grow = (start, dir, len, depth, t0) => {
      const end = start.clone().addScaledVector(dir, len);
      branches.push({ start, end, t0, depth });
      if (depth < 5) for (let i = 0; i < 2; i++) { const nd = dir.clone().applyAxisAngle(V(0, 1, 0), (i ? 1 : -1) * (1.2 + Math.random())).applyAxisAngle(this.side, (Math.random() - 0.3) * 0.9).normalize(); nd.y = Math.abs(nd.y) * 0.8 + 0.3; nd.normalize(); grow(end, nd, len * 0.72, depth + 1, t0 + 0.55); }
    };
    grow(V(this.P.x, this.floorY, this.P.z), V(0, 1, 0), 1.6, 0, s0 + 1);
    this.during(s0 + 1, s0 + 6, (k, dt, t) => {
      for (const b of branches) {
        const kk = clamp01((t - b.t0) / 0.55); if (kk <= 0) continue;
        for (let n = 0; n < 2; n++) { const p = b.start.clone().lerp(b.end, Math.random() * kk); const c = new THREE.Color().setHSL((b.depth / 6 + t * 0.1) % 1, 1, 0.65); this.ctx.sparks.emit(p.x, p.y, p.z, 0, 0.05, 0, { size: 0.06 + (5 - b.depth) * 0.012, life: 0.6, color: [c.r * 3, c.g * 3, c.b * 3] }); }
      }
      this.camPos.copy(this.P).addScaledVector(this.fwd.clone().applyAxisAngle(V(0, 1, 0), k * 1.2), -5).add(V(0, 1.2 + k, 0)); this.camLook.copy(this.P).add(V(0, 1 + k, 0));
      realm.material.uniforms.uK.value = k;
    });
    branches.filter((b) => b.depth === 5).forEach((b, i) => this.at(b.t0 + 0.55, () => { if (i % 4 === 0) audio.chime(i % 12, 0.12); this.colBurst(b.end, 12, new THREE.Color().setHSL(Math.random(), 1, 0.6).getStyle(), { speed: 1, life: 1.5 }); }));
    // Everything is pulled into the heart.
    const pull = s0 + 6.2;
    this.at(pull, () => { audio.riser(2, 0.45, 3000, 80); });
    this.during(pull, pull + 2, (k) => { this.camPos.copy(this.P).addScaledVector(this.fwd, -3.5).add(V(0, 0.4, 0)); this.camLook.copy(this.P); this.fov = this.ctx.settings().fov - 15 * k; u.uWarp.value = 0.5 * k; for (let n = 0; n < 10; n++) { const b = branches[Math.floor(Math.random() * branches.length)]; const p = b.end.clone().lerp(this.P, ease.in(k)); const c = new THREE.Color().setHSL(Math.random(), 1, 0.65); this.ctx.sparks.emit(p.x, p.y, p.z, 0, 0, 0, { size: 0.1, life: 0.3, color: [c.r * 3, c.g * 3, c.b * 3] }); } this.shakeAmt = Math.max(this.shakeAmt, k * 0.6); });
    const bang = pull + 2;
    this.at(bang, () => {
      u.uWarp.value = 0; this.fov = this.ctx.settings().fov + 35;
      for (let i = 0; i < 10; i++) this.at(this.t + i * 0.1, () => this.ring({ color: TIERS[19 + i].color, to: 5 + i * 1.4, dur: 1.4, thickness: 0.04, axis: i % 2 ? 'view' : 'y' }));
      this.burst(this.P, 600, { speed: 8, size: 0.11, life: 2.6, drag: 1, color: () => { const c = new THREE.Color().setHSL(Math.random(), 1, 0.65); return [c.r * 3, c.g * 3, c.b * 3]; } });
      audio.choir(55, 8, 0.3);
    });
    this.climax(bang, 20, ['#ffffff', '#ff4df0', '#00e5ff', '#ffd84a']);
    this.during(bang, 20, (k, dt, t) => { this.fov += (this.ctx.settings().fov - this.fov) * Math.min(1, dt * 1.5); this.tierLight.color.setHSL((t * 0.25) % 1, 1, 0.6); this.tierLight.intensity = 12; g.scale.setScalar(this.oreScale * (1 + 0.05 * Math.sin(t * 4))); });
    return 20;
  }

  // Cataclysm (the 50 tiers past Beyond): something HUGE happened. Alarms
  // blare, a warning fills the screen, reality cracks and shatters, and you
  // fall into a cosmos in the tier's colours where whole planets are pierced
  // by giant crystals and explode. The higher the tier, the more it piles on:
  // galaxies collapsing, beams from every direction, a total blackout and a
  // final heartbeat. Then the tier's name slams onto the screen.
  cataclysm(r) {
    const u = this.ctx.post.u;
    const g = this.model.group;
    const col = new THREE.Color(this.tier.color), acc = new THREE.Color(this.tier.accent);
    const lv = (c, k = 3) => [c.r * k, c.g * k, c.b * k];
    const glsl = (c) => `vec3(${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)})`;
    const end = 24 + Math.min(10, Math.floor(r / 5));
    this.noDOF = true;
    // --- on-screen text
    const slot = this.ctx.ui.$('fx-slot');
    const box = document.createElement('div');
    box.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;z-index:30;text-align:center;font-family:Cinzel,serif;text-shadow:0 0 18px #000,0 0 40px currentColor';
    slot.appendChild(box);
    this.addCleanup(() => box.remove());
    const say = (html, color, size, ms = 1600) => {
      const el = document.createElement('div');
      el.innerHTML = html;
      el.style.cssText = `color:${color};font-size:${size}px;font-weight:900;letter-spacing:4px;opacity:0;transform:scale(2.2);transition:transform .35s cubic-bezier(.2,1.6,.4,1),opacity .25s;margin:6px 12px`;
      box.appendChild(el);
      requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'scale(1)'; });
      if (ms) setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }, ms);
      return el;
    };
    // --- 1. ALERT
    const fo = this.fakeout(1.4);
    this.at(fo, () => { audio.setMusic('silent'); say('⚠ WARNING ⚠', '#ff3030', 64, 2600); });
    this.at(fo + 0.9, () => say('SOMETHING HUGE IS HAPPENING', '#ffffff', 30, 2200));
    for (let i = 0; i < 5; i++) this.at(fo + i * 0.6, () => { audio.tone(audio.out(null, 0.5, 0.2), { type: 'sawtooth', freq: 520, freqEnd: 1250, dur: 0.55, gain: 0.13 }); this.flash('#ff0000', 0.3); });
    this.during(fo, fo + 3, (k, dt, t) => {
      u.uTint.value.set(1.6, 0.35, 0.35, 0.5 * (0.5 + 0.5 * Math.sin(t * 10.5)));
      u.uCrack.value = ease.in(k) * (this.reduce ? 0.5 : 1);
      this.shakeAmt = Math.max(this.shakeAmt, 0.15 + k * 0.6);
      if (Math.random() < 0.15) this.glitch(0.5);
      this.camLook.copy(this.origin);
    });
    this.at(fo + 1.2, () => audio.rumble(3, 0.7));
    // --- 2. reality shatters
    const sh = fo + 3;
    this.at(sh, () => { u.uTint.value.w = 0; audio.glassBreak(); audio.boom(1, 30); this.flash('#ffffff', 0.45); this.shake(1.2); for (let i = 0; i < 40; i++) this.ctx.debris.spawn(this.ctx.camera.position.clone().addScaledVector(this.fwd, 1.5).add(V((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2)), V((Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6), { scale: 0.05 + Math.random() * 0.08, life: 3 }); });
    const realm = this.realm(`
      float a = atan(vD.z, vD.x), y = vD.y;
      float neb = 0.5 + 0.5 * sin(a * 3.0 + y * 5.0 + uT * 0.15) * sin(a * 5.0 - y * 3.0 - uT * 0.1);
      c = mix(vec3(0.0), ${glsl(col)} * 0.5, neb * neb) + ${glsl(acc)} * pow(neb, 6.0) * 0.4;
      vec3 g = floor(vD * 240.0); c += vec3(step(0.995, h3(g))) * 1.4;
      c *= (1.0 - uK);`);
    this.during(sh, sh + 0.5, (k) => { u.uCrack.value = 1 - k; });
    const s0 = this.enterRealm(sh, realm, 0.5);
    this.at(s0, () => { audio.choir(48, 6, 0.22); audio.riser(5, 0.25, 80, 900); });
    // --- 3. planets pierced by giant crystals, exploding
    const planets = 1 + Math.min(4, Math.floor(r / 10));
    const pStart = s0 + 0.4, pEach = 2.6;
    for (let i = 0; i < planets; i++) {
      const t0 = pStart + i * pEach * (planets > 2 ? 0.7 : 1);
      const ang = (i - (planets - 1) / 2) * 0.55;
      const C = this.P.clone().addScaledVector(this.fwd.clone().applyAxisAngle(V(0, 1, 0), ang), 16).add(V(0, 2 + (i % 2) * 2, 0));
      const pc = new THREE.Color().setHSL((col.getHSL({}).h + i * 0.15) % 1, 0.6, 0.35);
      const planet = this.add(new THREE.Mesh(new THREE.SphereGeometry(3, 40, 24), new THREE.MeshStandardMaterial({ color: pc, roughness: 0.8, emissive: pc.clone().multiplyScalar(0.25) })));
      planet.position.copy(C); planet.scale.setScalar(0.001);
      const atmo = this.add(new THREE.Mesh(new THREE.SphereGeometry(3.4, 32, 16), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.5), transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide })));
      atmo.position.copy(C); atmo.scale.setScalar(0.001);
      const spike = this.add(new THREE.Mesh(new THREE.ConeGeometry(0.9, 9, 6), new THREE.MeshBasicMaterial({ color: acc.clone().multiplyScalar(2.5) })));
      spike.position.copy(C); spike.scale.setScalar(0.001);
      const pl = this.light(col, 0, 40, C);
      this.during(t0, t0 + 0.8, (k) => { planet.scale.setScalar(Math.max(0.001, ease.back(k))); atmo.scale.setScalar(Math.max(0.001, ease.out(k))); });
      this.during(t0, t0 + pEach * 1.5, (k, dt, t) => { planet.rotation.y = t * 0.3; });
      this.at(t0 + 0.9, () => { audio.rumble(1.2, 0.6); });
      this.during(t0 + 0.9, t0 + 1.7, (k) => { spike.scale.set(Math.max(0.001, k), Math.max(0.001, ease.out(k)), Math.max(0.001, k)); spike.position.copy(C).add(V(0, -1 + ease.out(k) * 4, 0)); pl.intensity = 30 * k; for (let n = 0; n < 4; n++) this.ctx.sparks.emit(C.x + (Math.random() - 0.5) * 6, C.y + (Math.random() - 0.5) * 6, C.z + (Math.random() - 0.5) * 6, 0, 0, 0, { size: 0.12, life: 0.6, color: lv(acc), attract: [C.x, C.y, C.z, 4] }); });
      this.at(t0 + 1.7, () => {
        planet.visible = atmo.visible = spike.visible = false; pl.intensity = 80;
        audio.boom(1, 28); audio.shockwave(); this.flash(this.tier.accent, 0.4); this.shake(0.9);
        this.burst(C, 500, { speed: 10, size: 0.16, life: 2.5, drag: 0.6, color: (n) => (n % 3 ? lv(col) : lv(acc)) });
        this.ring({ pos: C, color: this.tier.color, to: 16, dur: 1.6, thickness: 0.03, axis: 'view' });
        this.ring({ pos: C, color: this.tier.accent, to: 11, dur: 1.2, thickness: 0.05, axis: 'y' });
      });
      this.during(t0 + 1.7, t0 + 2.6, (k) => { pl.intensity = 80 * (1 - k); });
    }
    let t = pStart + (planets - 1) * pEach * (planets > 2 ? 0.7 : 1) + 2.4;
    this.during(s0, t, (k, dt, tt) => {
      this.camPos.copy(this.P).addScaledVector(this.fwd, -6 - k * 3).add(V(Math.sin(tt * 0.4) * 1.5, 1.5 + k * 1.5, 0));
      this.camLook.copy(this.P).addScaledVector(this.fwd, 10).add(V(0, 3, 0));
    });
    // --- 4. galaxy collapse (tier 11+)
    if (r >= 10) {
      const t0 = t, D = 3;
      this.at(t0, () => { audio.riser(D, 0.4, 60, 2500); say('THE GALAXY IS COLLAPSING', this.tier.accent, 28, 2400); });
      this.during(t0, t0 + D, (k, dt, tt) => {
        for (let n = 0; n < 14; n++) { const a = Math.random() * 6.28 + tt, rr = 3 + Math.random() * 10 * (1 - k * 0.6); this.ctx.sparks.emit(this.P.x + Math.cos(a) * rr, this.P.y + (Math.random() - 0.5) * 0.6, this.P.z + Math.sin(a) * rr, -Math.sin(a) * 6, 0, Math.cos(a) * 6, { size: 0.08, life: 1.4, color: n % 2 ? lv(col) : lv(acc), attract: [this.P.x, this.P.y, this.P.z, 3 + k * 12], drag: 0.4 }); }
        this.camPos.copy(this.P).add(V(Math.cos(tt * 0.5) * 7, 6 - k * 3, Math.sin(tt * 0.5) * 7)); this.camLook.copy(this.P);
        u.uWarp.value = 0.4 * k; this.shakeAmt = Math.max(this.shakeAmt, k * 0.5);
      });
      this.at(t0 + D, () => { u.uWarp.value = 0; });
      t += D;
    }
    // --- 5. beams from every direction (tier 26+)
    if (r >= 25) {
      const t0 = t, n = 8 + Math.floor((r - 25) / 3);
      this.at(t0, () => { audio.choir(55, 4, 0.3); say('THE UNIVERSE IS ANSWERING', '#ffffff', 28, 2200); });
      for (let i = 0; i < n; i++) {
        const dir = V(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize();
        const beam = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.4, 40, 16, 1, true), beamMaterial(i % 2 ? this.tier.color : this.tier.accent, 0)));
        beam.position.copy(this.P).addScaledVector(dir, 20);
        beam.quaternion.setFromUnitVectors(V(0, 1, 0), dir);
        this.at(t0 + i * 0.15, () => audio.chime(i % 12, 0.15));
        this.during(t0 + i * 0.15, t0 + 3, (k) => { beam.material.uniforms.uOpacity.value = Math.sin(Math.min(1, k * 2) * Math.PI / 2) * 0.9; });
        this.during(t0 + 3, t0 + 3.4, (k) => { beam.material.uniforms.uOpacity.value = 0.9 * (1 - k); });
      }
      this.during(t0, t0 + 3, (k, dt, tt) => { this.camPos.copy(this.P).addScaledVector(this.fwd.clone().applyAxisAngle(V(0, 1, 0), k * 2), -5).add(V(0, 1, 0)); this.camLook.copy(this.P); });
      t += 3;
    }
    // --- 6. blackout and heartbeat (tier 41+)
    if (r >= 40) {
      const t0 = t;
      this.at(t0, () => { audio.heartbeat(3, 0.8); say(r === 49 ? 'THIS IS THE END' : 'EVERYTHING STOPS', '#ff2a2a', 34, 2200); });
      this.during(t0, t0 + 0.4, (k) => { realm.material.uniforms.uK.value = k; });
      this.during(t0, t0 + 2.4, () => { this.camPos.copy(this.P).addScaledVector(this.fwd, -3); this.camLook.copy(this.P); });
      t += 2.4;
    }
    // --- 7. the birth of the ore
    const bang = t + 0.3;
    this.at(t, () => { audio.riser(0.4, 0.5, 300, 5000); });
    this.at(bang, () => {
      realm.material.uniforms.uK.value = 0; u.uWarp.value = 0;
      this.fov = this.ctx.settings().fov + 35;
      for (let i = 0; i < 8; i++) this.at(this.t + i * 0.08, () => this.ring({ color: i % 2 ? this.tier.accent : this.tier.color, to: 6 + i * 2, dur: 1.5, thickness: 0.04, axis: i % 2 ? 'view' : 'y' }));
      this.burst(this.P, 700, { speed: 9, size: 0.12, life: 2.8, drag: 0.9, color: (n) => (n % 2 ? lv(col) : lv(acc)) });
      audio.choir(60, 6, 0.3);
      say(`${esc(this.tier.name).toUpperCase()}`, this.tier.color, 72, 0).style.textShadow = `0 0 30px ${this.tier.color},0 0 60px ${this.tier.accent},0 0 8px #000`;
      setTimeout(() => say(`1 in ${formatBig(this.info.ore.rarity)}`, '#ffffff', 22, 0), 500);
    });
    this.climax(bang, end, [this.tier.color, this.tier.accent, '#ffffff', this.tier.color]);
    this.at(end - 0.6, () => { box.style.transition = 'opacity .5s'; box.style.opacity = '0'; });
    this.during(bang, end, (k, dt, tt) => { this.fov += (this.ctx.settings().fov - this.fov) * Math.min(1, dt * 1.5); this.tierLight.color.copy(col).lerp(acc, 0.5 + 0.5 * Math.sin(tt * 3)); this.tierLight.intensity = 14; g.scale.setScalar(this.oreScale * (1 + 0.06 * Math.sin(tt * 5))); });
    this.tierGlow(fo, end, 14);
    return end;
  }
}
