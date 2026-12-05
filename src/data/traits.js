// Ore traits. Each find can roll one trait that multiplies its value and
// plays its own flourish at the end of the reveal. Luck does not affect traits.
export const TRAITS = {
  big: { id: 'big', name: 'Big', mult: 2, chance: 1 / 8, color: '#7fd0ff', bg: 'linear-gradient(90deg,#bfe6ff,#5cb8ff)' },
  fire: { id: 'fire', name: 'Fire', mult: 3, chance: 1 / 20, color: '#ff7a2a', bg: 'linear-gradient(90deg,#ffd84a,#ff4a1a)' },
  huge: { id: 'huge', name: 'Huge', mult: 5, chance: 1 / 40, color: '#b07bff', bg: 'linear-gradient(90deg,#e0c8ff,#8a4aff)' },
  glitch: { id: 'glitch', name: 'Glitch', mult: 10, chance: 1 / 100, color: '#40ff90', bg: 'linear-gradient(90deg,#ff2a6a,#2affd0,#2a6aff)' },
};
export const NO_TRAIT = { id: 'none', name: '', mult: 1, chance: 0 };

export function rollTrait(rng = Math.random) {
  let r = rng();
  for (const id of ['glitch', 'huge', 'fire', 'big']) { if (r < TRAITS[id].chance) return TRAITS[id]; r -= TRAITS[id].chance; }
  return NO_TRAIT;
}
