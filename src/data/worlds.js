// Worlds. Every 3 pickaxes opens a new world, and each world doubles your luck:
// world 1 ×1, world 2 ×2, world 3 ×4, world 4 ×8 (and so on).
import { PICKAXES } from './pickaxes.js';

// Each world has its own rock colour, fog, sky/ground light, lantern colour,
// floating dust colour and brightness so they all look clearly different.
export const WORLDS = [
  { name: 'Ember Depths', icon: '🔥', rock: 0xffffff, fog: 0x0a0b0e, fogDensity: 0.016, hemi: 0x8090b0, ground: 0x3a2c20, lantern: 0xffa860, headlamp: 0xffe2b8, dust: [1, 0.82, 0.6], exposure: 1.7 },
  { name: 'Frost Hollow', icon: '❄️', rock: 0xffffff, fog: 0x10243c, fogDensity: 0.024, hemi: 0xa8d4ff, ground: 0x24425e, lantern: 0x8fd8ff, headlamp: 0xd8ecff, dust: [0.85, 0.95, 1.2], exposure: 1.8 },
  { name: 'Verdant Grotto', icon: '🌿', rock: 0xd8e8c8, fog: 0x082410, fogDensity: 0.022, hemi: 0x80f0a0, ground: 0x30480e, lantern: 0xc8ff70, headlamp: 0xe8ffd0, dust: [0.6, 1.2, 0.5], exposure: 1.7 },
  { name: 'Void Rift', icon: '🌌', rock: 0xffffff, fog: 0x1c0834, fogDensity: 0.02, hemi: 0xc080ff, ground: 0x48145a, lantern: 0xff60e0, headlamp: 0xf0d0ff, dust: [1.1, 0.5, 1.3], exposure: 1.6 },
  { name: 'Crystal Abyss', icon: '💠', rock: 0xffffff, fog: 0x06141c, fogDensity: 0.018, hemi: 0x90f0ff, ground: 0x203a48, lantern: 0x80fff0, headlamp: 0xe0ffff, dust: [0.7, 1.2, 1.3], exposure: 1.7 },
  { name: 'Sky Sanctum', icon: '☁️', rock: 0xffffff, fog: 0x2a2416, fogDensity: 0.014, hemi: 0xfff0c8, ground: 0x6a5a30, lantern: 0xffe080, headlamp: 0xfff6e0, dust: [1.3, 1.2, 0.8], exposure: 1.6 },
];

/** Highest world (0-based) unlocked by the best pickaxe you own. */
export function unlockedWorld(state) {
  let best = 0;
  for (const id of state.ownedPickaxes) { const p = PICKAXES.find((x) => x.id === id); if (p) best = Math.max(best, p.index); }
  return Math.min(Math.floor(best / 3), WORLDS.length - 1);
}
/** The world you are in now: your chosen one, if it is unlocked. */
export function worldIndex(state) {
  const max = unlockedWorld(state);
  return state.world == null ? max : Math.max(0, Math.min(state.world, max));
}
export const worldMult = (i) => Math.pow(2, i);
export const worldOf = (i) => ({ ...WORLDS[Math.min(i, WORLDS.length - 1)], index: i, mult: worldMult(i), number: i + 1 });
