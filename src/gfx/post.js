// Post-processing chain: scene → hands (viewmodel) → GTAO → depth of field →
// bloom → filmic tone mapping → film grain, vignette, chromatic aberration and
// the screen-space effects the reveals use (flash, fade, glitch, glass cracks,
// mirror kaleidoscope, wireframe tint).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';

/** Renders a second scene (the pickaxe in your hands) over the main one with its own depth. */
class OverlayScenePass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
  }
  render(renderer, writeBuffer, readBuffer) {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = auto;
  }
}

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrain: { value: 0.045 },
    uVignette: { value: 0.32 },
    uAberration: { value: 0.0012 },
    uFlash: { value: new THREE.Vector4(1, 1, 1, 0) }, // rgb + amount
    uFade: { value: 0 },
    uGlitch: { value: 0 },
    uCrack: { value: 0 },
    tCrack: { value: null },
    uMirror: { value: 0 },
    uTint: { value: new THREE.Vector4(1, 1, 1, 0) },
    uDesat: { value: 0 },
    uWarp: { value: 0 },
    uBlur: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse; uniform sampler2D tCrack;
uniform float uTime, uGrain, uVignette, uAberration, uFade, uGlitch, uCrack, uMirror, uDesat, uWarp, uBlur;
uniform vec4 uFlash; uniform vec4 uTint; uniform vec2 uRes;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
void main(){
  vec2 uv = vUv;
  // Kaleidoscope / mirrored dimensions.
  if (uMirror > 0.0) {
    vec2 c = uv - 0.5;
    float a = atan(c.y, c.x) + uTime * 0.2;
    float r = length(c);
    float seg = 6.2831853 / 6.0;
    a = mod(a, seg); a = abs(a - seg * 0.5);
    vec2 k = vec2(cos(a), sin(a)) * r + 0.5;
    uv = mix(uv, k, uMirror);
  }
  // Space bending around the centre.
  if (uWarp != 0.0) {
    vec2 c = uv - 0.5;
    float r = length(c);
    uv = 0.5 + c * (1.0 + uWarp * (0.35 - r) * sin(uTime * 3.0 + r * 18.0) * 0.4);
  }
  // Glitch: horizontal block displacement.
  if (uGlitch > 0.0) {
    float row = floor(uv.y * 24.0);
    float n = hash(vec2(row, floor(uTime * 14.0)));
    if (n < uGlitch * 0.6) uv.x += (hash(vec2(row, uTime)) - 0.5) * 0.12 * uGlitch;
  }
  // Glass cracks refract the image.
  vec4 crack = vec4(0.0);
  if (uCrack > 0.0) {
    crack = texture2D(tCrack, vUv);
    uv += (crack.rg - 0.5) * 0.04 * uCrack * crack.a;
  }
  float ab = uAberration + uGlitch * 0.012;
  vec2 dir = (uv - 0.5);
  vec3 col;
  col.r = texture2D(tDiffuse, uv + dir * ab).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - dir * ab).b;
  if (uGlitch > 0.0 && hash(vec2(floor(uv.y * 60.0), floor(uTime * 20.0))) < uGlitch * 0.15) col = col.gbr;
  // Radial motion blur for speed: the centre stays sharp, the edges streak.
  if (uBlur > 0.0) {
    vec3 acc = col; float wsum = 1.0;
    vec2 d = (uv - 0.5) * uBlur * 0.05;
    for (int i = 1; i < 8; i++) { float w = 1.0 - float(i) / 8.0; acc += texture2D(tDiffuse, uv - d * float(i)).rgb * w; wsum += w; }
    col = acc / wsum;
  }
  col += crack.a * uCrack * 0.45;
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(l), uDesat);
  col = mix(col, col * uTint.rgb, uTint.a);
  float vig = smoothstep(0.85, 0.2, length(vUv - 0.5) * (1.0 + uVignette));
  col *= mix(1.0, vig, min(1.0, uVignette * 2.2));
  col += (hash(vUv * uRes + fract(uTime) * 100.0) - 0.5) * uGrain;
  col = mix(col, uFlash.rgb, uFlash.a);
  col *= 1.0 - uFade;
  gl_FragColor = vec4(col, 1.0);
}`,
};

export class PostFX {
  constructor(renderer, scene, camera, overlayScene) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    const size = renderer.getSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.overlayPass = new OverlayScenePass(overlayScene, camera);
    this.composer.addPass(this.overlayPass);
    this.gtao = new GTAOPass(scene, camera, size.x, size.y);
    this.gtao.blendIntensity = 0.75;
    this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1 });
    this.composer.addPass(this.gtao);
    this.bokeh = new BokehPass(scene, camera, { focus: 3, aperture: 0, maxblur: 0.012 });
    this.bokeh.enabled = false;
    this.composer.addPass(this.bokeh);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.65, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.final = new ShaderPass(FinalShader);
    this.final.uniforms.tCrack.value = makeCrackTexture();
    this.composer.addPass(this.final);
    this.smaa = new SMAAPass(size.x, size.y);
    this.composer.addPass(this.smaa);
    this.u = this.final.uniforms;
    this.dofTarget = 0;
  }

  setScene(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.renderPass.scene = scene; this.renderPass.camera = camera;
    this.overlayPass.camera = camera;
    this.gtao.scene = scene; this.gtao.camera = camera;
    this.bokeh.scene = scene; this.bokeh.camera = camera;
  }

  applyQuality(q) {
    this.gtao.enabled = q.ao;
    this.smaa.enabled = q.smaa;
    this.bloom.strength = q.bloom;
    this.dofAllowed = q.dof;
    this.u.uGrain.value = q.grain;
  }

  setSize(w, h) {
    this.composer.setSize(w, h);
    this.u.uRes.value.set(w, h);
  }

  /** Depth of field during reveals: focus distance in metres, amount 0..1. */
  setDOF(amount, focus) {
    this.dofTarget = this.dofAllowed ? amount : 0;
    if (focus !== undefined) this.bokeh.uniforms.focus.value = focus;
  }

  render(dt, time) {
    this.u.uTime.value = time;
    const ap = this.bokeh.uniforms.aperture;
    ap.value += (this.dofTarget * 0.006 - ap.value) * Math.min(1, dt * 4);
    this.bokeh.enabled = ap.value > 0.0002;
    this.composer.render(dt);
  }
}

/** Shattered-glass overlay: RG = refraction offset, A = crack line strength. */
function makeCrackTexture() {
  const s = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(128,128,0,0)';
  g.fillRect(0, 0, s, s);
  const cx = s * 0.52, cy = s * 0.48;
  const rays = 22;
  const pts = [];
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + Math.random() * 0.2;
    let x = cx, y = cy;
    const line = [[x, y]];
    for (let k = 0; k < 9; k++) {
      x += Math.cos(a + (Math.random() - 0.5) * 0.5) * s * 0.07;
      y += Math.sin(a + (Math.random() - 0.5) * 0.5) * s * 0.07;
      line.push([x, y]);
    }
    pts.push(line);
  }
  // Fill each shard with its own refraction offset.
  for (let i = 0; i < rays; i++) {
    const a = pts[i], b = pts[(i + 1) % rays];
    g.fillStyle = `rgba(${100 + Math.random() * 56},${100 + Math.random() * 56},0,0.35)`;
    g.beginPath();
    g.moveTo(cx, cy);
    for (const p of a) g.lineTo(p[0], p[1]);
    for (let k = b.length - 1; k >= 0; k--) g.lineTo(b[k][0], b[k][1]);
    g.fill();
  }
  g.strokeStyle = 'rgba(128,128,0,1)';
  g.lineWidth = 2.5;
  for (const line of pts) {
    g.beginPath();
    g.moveTo(line[0][0], line[0][1]);
    for (const p of line) g.lineTo(p[0], p[1]);
    g.stroke();
  }
  for (let ring = 1; ring < 6; ring++) {
    g.beginPath();
    for (let i = 0; i <= rays; i++) {
      const p = pts[i % rays][Math.min(8, ring + (i % 2))];
      if (i === 0) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}
