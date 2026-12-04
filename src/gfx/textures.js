// Procedural PBR textures. Every map is generated at load time from noise, so
// the game ships no image files. Each generator returns tileable maps.
import * as THREE from 'three';
import { makeNoise } from './noise.js';
import { seeded } from '../core/rng.js';

const cache = new Map();

// Texture resolution scale, set from the graphics preset before anything is built.
let TEX_SCALE = 1;
export function setTextureScale(k) { TEX_SCALE = k; }
const scaled = (size) => Math.max(32, Math.round(size * TEX_SCALE));

function dataTex(data, size, srgb, repeat = true) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Height field → tangent-space normal map (wrapping Sobel). */
function heightToNormal(h, size, strength) {
  const out = new Uint8Array(size * size * 4);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength, ny = -dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * size + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (nz * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

/** Cheap cavity AO: compare height with a box-blurred copy. */
function cavityAO(h, size, radius = 6, strength = 3) {
  const tmp = new Float32Array(size * size), blur = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    let s = 0;
    for (let k = -radius; k <= radius; k++) s += h[y * size + ((k + size) % size)];
    for (let x = 0; x < size; x++) {
      tmp[y * size + x] = s / (2 * radius + 1);
      s += h[y * size + ((x + radius + 1) % size)] - h[y * size + ((x - radius + size) % size)];
    }
  }
  for (let x = 0; x < size; x++) {
    let s = 0;
    for (let k = -radius; k <= radius; k++) s += tmp[((k + size) % size) * size + x];
    for (let y = 0; y < size; y++) {
      blur[y * size + x] = s / (2 * radius + 1);
      s += tmp[((y + radius + 1) % size) * size + x] - tmp[((y - radius + size) % size) * size + x];
    }
  }
  const ao = new Float32Array(size * size);
  for (let i = 0; i < ao.length; i++) ao[i] = Math.max(0, Math.min(1, 1 - (blur[i] - h[i]) * strength));
  return ao;
}

/**
 * Wet layered rock. Returns { map, normalMap, ormMap } where ormMap packs
 * R = ambient occlusion, G = roughness, B = wetness mask.
 */
export function rockMaps(size = 512, seed = 11, palette = 'cave') {
  size = scaled(size);
  const key = `rock${size}${seed}${palette}`;
  if (cache.has(key)) return cache.get(key);
  const n = makeNoise(seed);
  const h = new Float32Array(size * size);
  const strata = new Float32Array(size * size);
  const wet = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const base = n.tile2(u, v, 6, 5);
      const ridged = 1 - Math.abs(n.tile2(u + 0.31, v + 0.77, 10, 4));
      const layer = Math.sin((v * 14 + base * 1.6) * Math.PI * 2) * 0.5 + 0.5;
      const crack = Math.pow(1 - Math.abs(n.tile2(u + 0.5, v, 4, 3)), 18);
      const fine = n.tile2(u, v, 48, 2);
      const i = y * size + x;
      h[i] = 0.45 * base + 0.3 * ridged * ridged + 0.22 * layer - 0.5 * crack + 0.08 * fine;
      strata[i] = layer;
      wet[i] = Math.max(0, Math.min(1, n.tile2(u + 0.13, v + 0.4, 3, 3) * 1.6 + 0.35 + crack * 0.6));
    }
  }
  let min = Infinity, max = -Infinity;
  for (const v of h) { if (v < min) min = v; if (v > max) max = v; }
  for (let i = 0; i < h.length; i++) h[i] = (h[i] - min) / (max - min);
  const ao = cavityAO(h, size, 5, 3.2);
  const albedo = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  const rnd = seeded(seed * 7);
  const pals = {
    cave: [[0.27, 0.24, 0.22], [0.36, 0.32, 0.28], [0.21, 0.2, 0.21], [0.42, 0.36, 0.29]],
    track: [[0.33, 0.25, 0.19], [0.4, 0.31, 0.22], [0.27, 0.22, 0.18], [0.46, 0.36, 0.26]],
    obsidian: [[0.06, 0.05, 0.07], [0.1, 0.08, 0.11], [0.04, 0.04, 0.05], [0.14, 0.1, 0.12]],
  };
  const pal = pals[palette] || pals.cave;
  for (let i = 0; i < size * size; i++) {
    const s = strata[i];
    const band = Math.floor(s * 3.99);
    const c0 = pal[band], c1 = pal[(band + 1) % 4];
    const f = s * 4 - band;
    let r = c0[0] + (c1[0] - c0[0]) * f, g = c0[1] + (c1[1] - c0[1]) * f, b = c0[2] + (c1[2] - c0[2]) * f;
    const shade = 0.6 + h[i] * 0.65;
    const speck = rnd() < 0.012 ? 1.6 : 1;
    const mineral = rnd() < 0.004 ? [1.2, 1.4, 1.7] : [1, 1, 1];
    const w = wet[i];
    const wetDark = 1 - w * 0.35;
    r *= shade * speck * mineral[0] * wetDark; g *= shade * speck * mineral[1] * wetDark; b *= shade * speck * mineral[2] * wetDark;
    albedo[i * 4] = Math.min(255, r * 255);
    albedo[i * 4 + 1] = Math.min(255, g * 255);
    albedo[i * 4 + 2] = Math.min(255, b * 255);
    albedo[i * 4 + 3] = 255;
    const rough = 0.92 - w * 0.62 + (1 - h[i]) * 0.05;
    orm[i * 4] = ao[i] * 255;
    orm[i * 4 + 1] = Math.max(0.08, Math.min(1, rough)) * 255;
    orm[i * 4 + 2] = w * 255;
    orm[i * 4 + 3] = 255;
  }
  const res = {
    map: dataTex(albedo, size, true),
    normalMap: dataTex(heightToNormal(h, size, 2.2), size, false),
    ormMap: dataTex(orm, size, false),
  };
  cache.set(key, res);
  return res;
}

/** Weathered wood planks for beams, sleepers, crates and handles. */
export function woodMaps(size = 256, seed = 3, tone = [0.36, 0.23, 0.13]) {
  size = scaled(size);
  const key = `wood${size}${seed}${tone.join()}`;
  if (cache.has(key)) return cache.get(key);
  const n = makeNoise(seed);
  const h = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const warp = n.tile2(u, v, 3, 3) * 0.6;
      const rings = Math.sin((u * 26 + warp * 6) * Math.PI) * 0.5 + 0.5;
      const grain = n.tile2(u * 1, v, 64, 2) * 0.5 + 0.5;
      const knot = Math.max(0, 1 - Math.hypot(((u * 3) % 1) - 0.5, ((v * 2) % 1) - 0.5) * 6) * (n.tile2(u, v, 2, 1) > 0.2 ? 1 : 0);
      const i = y * size + x;
      h[i] = rings * 0.4 + grain * 0.5 - knot * 0.3;
      const k = 0.6 + rings * 0.35 + grain * 0.25 - knot * 0.4;
      albedo[i * 4] = Math.min(255, tone[0] * k * 255);
      albedo[i * 4 + 1] = Math.min(255, tone[1] * k * 255);
      albedo[i * 4 + 2] = Math.min(255, tone[2] * k * 255);
      albedo[i * 4 + 3] = 255;
      orm[i * 4] = 255 - (1 - rings) * 50;
      orm[i * 4 + 1] = (0.75 + grain * 0.2) * 255;
      orm[i * 4 + 2] = 0;
      orm[i * 4 + 3] = 255;
    }
  }
  const res = { map: dataTex(albedo, size, true), normalMap: dataTex(heightToNormal(h, size, 1.2), size, false), ormMap: dataTex(orm, size, false) };
  cache.set(key, res);
  return res;
}

/** Brushed / pitted metal. `rust` 0..1 adds orange corrosion. */
export function metalMaps(size = 256, seed = 5, rust = 0) {
  size = scaled(size);
  const key = `metal${size}${seed}${rust}`;
  if (cache.has(key)) return cache.get(key);
  const n = makeNoise(seed);
  const h = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const brush = n.tile2(u * 0.1, v, 120, 2) * 0.5 + 0.5;
      const pit = n.tile2(u, v, 20, 3);
      const rustMask = Math.max(0, Math.min(1, (n.tile2(u + 0.2, v, 5, 4) + rust * 1.2 - 0.6) * 3));
      const i = y * size + x;
      h[i] = brush * 0.2 + pit * 0.3 + rustMask * 0.4;
      const base = 0.75 + brush * 0.2;
      const rr = base * (1 - rustMask) + 0.45 * rustMask, gg = base * (1 - rustMask) + 0.2 * rustMask, bb = base * (1 - rustMask) + 0.08 * rustMask;
      albedo[i * 4] = rr * 255; albedo[i * 4 + 1] = gg * 255; albedo[i * 4 + 2] = bb * 255; albedo[i * 4 + 3] = 255;
      orm[i * 4] = 255;
      orm[i * 4 + 1] = Math.min(1, 0.25 + brush * 0.15 + rustMask * 0.6) * 255;
      orm[i * 4 + 2] = (1 - rustMask) * 255; // metalness
      orm[i * 4 + 3] = 255;
    }
  }
  const res = { map: dataTex(albedo, size, true), normalMap: dataTex(heightToNormal(h, size, 1.5), size, false), ormMap: dataTex(orm, size, false) };
  cache.set(key, res);
  return res;
}

/** Fine fur strands as a normal map + slight albedo variation. */
export function furMaps(size = 256, seed = 9) {
  size = scaled(size);
  const key = `fur${size}${seed}`;
  if (cache.has(key)) return cache.get(key);
  const n = makeNoise(seed);
  const h = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const strands = n.tile2(u * 0.05 + n.tile2(u, v, 4, 2) * 0.02, v, 140, 2) * 0.5 + 0.5;
      const clump = n.tile2(u, v, 12, 3) * 0.5 + 0.5;
      const i = y * size + x;
      h[i] = strands * 0.7 + clump * 0.3;
      const k = 0.75 + strands * 0.35;
      albedo[i * 4] = albedo[i * 4 + 1] = albedo[i * 4 + 2] = Math.min(255, k * 230);
      albedo[i * 4 + 3] = 255;
    }
  }
  const res = { map: dataTex(albedo, size, true), normalMap: dataTex(heightToNormal(h, size, 3.5), size, false) };
  cache.set(key, res);
  return res;
}

/** Overlapping scales (Voronoi-ish) for reptiles, dragons and scaled pickaxes. */
export function scaleMaps(size = 256, seed = 21) {
  size = scaled(size);
  const key = `scale${size}${seed}`;
  if (cache.has(key)) return cache.get(key);
  const h = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const cells = 10;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells, v = (y / size) * cells;
      const row = Math.floor(v);
      const off = row % 2 ? 0.5 : 0;
      const cu = (u + off) % 1, cv = v % 1;
      const d = Math.hypot(cu - 0.5, (cv - 0.15) * 0.9);
      const scale = Math.max(0, 1 - d * 1.6);
      const i = y * size + x;
      h[i] = Math.sqrt(scale);
      const k = 0.55 + scale * 0.5;
      albedo[i * 4] = albedo[i * 4 + 1] = albedo[i * 4 + 2] = Math.min(255, k * 235);
      albedo[i * 4 + 3] = 255;
    }
  }
  const res = { map: dataTex(albedo, size, true), normalMap: dataTex(heightToNormal(h, size, 4), size, false) };
  cache.set(key, res);
  return res;
}

/** Tileable star field / nebula for galaxy items and the night sky. */
export function starfieldTexture(size = 512, seed = 31, nebula = true) {
  size = scaled(size);
  const key = `stars${size}${seed}${nebula}`;
  if (cache.has(key)) return cache.get(key);
  const n = makeNoise(seed);
  const rnd = seeded(seed);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const i = (y * size + x) * 4;
      let r = 0.01, g = 0.01, b = 0.03;
      if (nebula) {
        const a = Math.max(0, n.tile2(u, v, 3, 5) + 0.15);
        const c = Math.max(0, n.tile2(u + 0.5, v + 0.2, 4, 5));
        r += a * 0.35 + c * 0.1; g += a * 0.05 + c * 0.25; b += a * 0.45 + c * 0.4;
      }
      data[i] = Math.min(255, r * 255); data[i + 1] = Math.min(255, g * 255); data[i + 2] = Math.min(255, b * 255); data[i + 3] = 255;
    }
  }
  for (let s = 0; s < size * 3; s++) {
    const x = Math.floor(rnd() * size), y = Math.floor(rnd() * size);
    const br = Math.pow(rnd(), 3);
    const i = (y * size + x) * 4;
    const tint = rnd();
    data[i] = Math.min(255, data[i] + br * 255 * (tint > 0.7 ? 0.8 : 1));
    data[i + 1] = Math.min(255, data[i + 1] + br * 255 * 0.95);
    data[i + 2] = Math.min(255, data[i + 2] + br * 255 * (tint < 0.3 ? 0.8 : 1));
  }
  const t = dataTex(data, size, true);
  cache.set(key, t);
  return t;
}

/** Soft round sprite used by most particles. */
export function softSprite(size = 64, hardness = 0) {
  const key = `sprite${size}${hardness}`;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(Math.min(0.95, 0.2 + hardness * 0.6), 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  cache.set(key, t);
  return t;
}

/** Four-pointed sparkle sprite. */
export function sparkleSprite(size = 64) {
  if (cache.has('sparkle')) return cache.get('sparkle');
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const m = size / 2;
  const grd = g.createRadialGradient(m, m, 0, m, m, m * 0.5);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath();
  g.moveTo(m, 0); g.quadraticCurveTo(m, m, size, m); g.quadraticCurveTo(m, m, m, size); g.quadraticCurveTo(m, m, 0, m); g.quadraticCurveTo(m, m, m, 0);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  cache.set('sparkle', t);
  return t;
}

/** Feather sprite for Divine reveals. */
export function featherSprite(size = 64) {
  if (cache.has('feather')) return cache.get('feather');
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  g.rotate(-0.6);
  const grd = g.createLinearGradient(0, -size / 2, 0, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,0.0)');
  grd.addColorStop(0.3, 'rgba(255,250,230,1)');
  grd.addColorStop(1, 'rgba(255,230,160,0.2)');
  g.fillStyle = grd;
  g.beginPath();
  g.ellipse(0, 0, size * 0.14, size * 0.44, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(0, -size * 0.44); g.lineTo(0, size * 0.48); g.stroke();
  const t = new THREE.CanvasTexture(c);
  cache.set('feather', t);
  return t;
}

/** Canvas texture with text, used for signs, runes and labels. */
export function textTexture(text, opts = {}) {
  const { w = 512, h = 128, font = 'bold 72px Georgia, serif', color = '#ffd88a', bg = null, stroke = null, glow = null } = opts;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (glow) { g.shadowColor = glow; g.shadowBlur = 18; }
  if (stroke) { g.lineWidth = 6; g.strokeStyle = stroke; g.strokeText(text, w / 2, h / 2); }
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A strip of glowing rune glyphs (procedural strokes, not a font). */
export function runeTexture(seed = 1, count = 12, color = '#ff6a6a') {
  const key = `rune${seed}${count}${color}`;
  if (cache.has(key)) return cache.get(key);
  const rnd = seeded(seed);
  const cell = 96;
  const c = document.createElement('canvas');
  c.width = cell * count; c.height = cell;
  const g = c.getContext('2d');
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.shadowColor = color;
  g.shadowBlur = 14;
  for (let k = 0; k < count; k++) {
    const ox = k * cell + cell / 2, oy = cell / 2;
    g.beginPath();
    const strokes = 3 + Math.floor(rnd() * 3);
    for (let s = 0; s < strokes; s++) {
      const a = [ox + (rnd() - 0.5) * cell * 0.6, oy + (rnd() - 0.5) * cell * 0.7];
      const b = [ox + (rnd() - 0.5) * cell * 0.6, oy + (rnd() - 0.5) * cell * 0.7];
      if (rnd() < 0.3) { g.moveTo(ox + cell * 0.18, oy); g.arc(ox, oy, cell * 0.18, 0, Math.PI * (1 + rnd())); }
      else { g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  cache.set(key, t);
  return t;
}

/** Matrix-style code rain column texture. */
export function codeTexture(seed = 4, color = '#33ff88') {
  const key = `code${seed}${color}`;
  if (cache.has(key)) return cache.get(key);
  const rnd = seeded(seed);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0)';
  g.fillRect(0, 0, 512, 512);
  g.font = 'bold 22px monospace';
  const glyphs = '01{}[]<>/=+*;:$#ABCDEFabcdef0123456789';
  for (let col = 0; col < 24; col++) {
    for (let row = 0; row < 24; row++) {
      const a = rnd();
      if (a < 0.35) continue;
      g.fillStyle = `rgba(80,255,140,${0.25 + rnd() * 0.75})`;
      g.fillText(glyphs[Math.floor(rnd() * glyphs.length)], col * 21 + 3, row * 21 + 20);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

/** Hand-drawn style die face with pips, used on the 3D dice. */
export function dieFaceTexture(value, base = '#f4efe6', pip = '#1d1a19') {
  const key = `die${value}${base}${pip}`;
  if (cache.has(key)) return cache.get(key);
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, s, s);
  const grd = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s * 0.75);
  grd.addColorStop(0, 'rgba(255,255,255,0.08)');
  grd.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  const P = { 1: [[0.5, 0.5]], 2: [[0.27, 0.27], [0.73, 0.73]], 3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]], 4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]], 5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]], 6: [[0.27, 0.22], [0.73, 0.22], [0.27, 0.5], [0.73, 0.5], [0.27, 0.78], [0.73, 0.78]] };
  for (const [x, y] of P[value]) {
    g.fillStyle = value === 1 ? '#b3121f' : pip;
    g.beginPath();
    g.arc(x * s, y * s, value === 1 ? s * 0.12 : s * 0.085, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.beginPath();
    g.arc(x * s - 2, y * s - 2, s * 0.03, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}
