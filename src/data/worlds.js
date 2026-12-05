// Worlds. Every 3 pickaxes opens a new world, and each world doubles your luck:
// world 1 ×1, world 2 ×2, world 3 ×4, world 4 ×8 (and so on).
import { PICKAXES } from './pickaxes.js';

export const WORLDS = [
  { name: 'Ember Depths', rock: 0xffffff, fog: 0x030304, hemi: 0x50607e },
  { name: 'Frost Hollow', rock: 0xb8d4ff, fog: 0x02060c, hemi: 0x6a9cff },
  { name: 'Verdant Grotto', rock: 0xb6f0c0, fog: 0x020a05, hemi: 0x5ad08a },
  { name: 'Void Rift', rock: 0xd6b0ff, fog: 0x07030c, hemi: 0xa070ff },
];

/** World index (0-based) from the best pickaxe you own. */
export function worldIndex(state) {
  let best = 0;
  for (const id of state.ownedPickaxes) { const p = PICKAXES.find((x) => x.id === id); if (p) best = Math.max(best, p.index); }
  return Math.floor(best / 3);
}
export const worldMult = (i) => Math.pow(2, i);
export const worldOf = (i) => ({ ...WORLDS[Math.min(i, WORLDS.length - 1)], index: i, mult: worldMult(i), number: i + 1 });
