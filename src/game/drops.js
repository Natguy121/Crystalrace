import { rollTrait } from '../data/traits.js';
// Drop rule. Luck = die1 × die2 × … × pickaxe power × pet multiplier.
// Ores are checked from 70 down to 2; each succeeds with min(1, Luck / R) and
// the first success wins. If none succeeds the player gets Stone. High luck
// therefore stops the weakest ores from dropping, by design.
import { ORES, ORES_BY_RARITY } from '../data/ores.js';

export const VARIANTS = {
  normal: { id: 'normal', name: '', mult: 1 },
  shiny: { id: 'shiny', name: 'Shiny', mult: 3, chance: 1 / 25 },
  rainbow: { id: 'rainbow', name: 'Rainbow', mult: 15, chance: 1 / 500 },
};

export function rollDice(count, rng = Math.random) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(1 + Math.floor(rng() * 6));
  return out;
}

export function computeLuck(dice, pickaxePower, petMult = 1) {
  let l = 1;
  for (const d of dice) l *= d;
  return l * pickaxePower * petMult;
}

export function chooseOre(luck, rng = Math.random) {
  for (let i = ORES_BY_RARITY.length - 1; i >= 1; i--) {
    const ore = ORES_BY_RARITY[i];
    const p = Math.min(1, luck / ore.rarity);
    if (rng() < p) return ore;
  }
  return ORES_BY_RARITY[0];
}

export function rollVariant(rng = Math.random) {
  // Luck does not affect variants. Rainbow is checked first so the two never overlap.
  const r = rng();
  if (r < VARIANTS.rainbow.chance) return VARIANTS.rainbow;
  if (r < VARIANTS.rainbow.chance + VARIANTS.shiny.chance) return VARIANTS.shiny;
  return VARIANTS.normal;
}

/** One full mining outcome, decided before any animation runs. */
export function rollOutcome({ diceCount, power, petMult }, rng = Math.random) {
  const dice = rollDice(diceCount, rng);
  const luck = computeLuck(dice, power, petMult);
  const ore = chooseOre(luck, rng);
  const variant = rollVariant(rng);
  const trait = rollTrait(rng);
  return { dice, luck, ore, variant, trait, value: ore.sell * variant.mult * trait.mult, perfect: dice.every((d) => d === 6) };
}

/** Exact drop probabilities for a given luck value (used by the odds checker). */
export function exactOreOdds(luck) {
  const probs = new Array(ORES.length).fill(0);
  let remaining = 1;
  for (let i = ORES_BY_RARITY.length - 1; i >= 1; i--) {
    const o = ORES_BY_RARITY[i];
    const p = Math.min(1, luck / o.rarity);
    probs[o.id - 1] = remaining * p;
    remaining *= 1 - p;
    if (remaining <= 0) break;
  }
  probs[ORES_BY_RARITY[0].id - 1] += remaining;
  return probs;
}

/** Simulate n rolls and compare the observed ore counts with the exact expectation. */
export function simulateRolls(n, setup, rng = Math.random) {
  const counts = new Array(ORES.length).fill(0);
  const expected = new Array(ORES.length).fill(0);
  const variants = { normal: 0, shiny: 0, rainbow: 0 };
  let perfect = 0;
  // Expected counts: average exact odds over every dice combination is costly
  // for 12 dice, so expectation is accumulated per simulated roll instead.
  for (let k = 0; k < n; k++) {
    const o = rollOutcome(setup, rng);
    counts[o.ore.id - 1]++;
    variants[o.variant.id]++;
    if (o.perfect) perfect++;
    const odds = exactOreOdds(o.luck);
    for (let i = 0; i < odds.length; i++) expected[i] += odds[i];
  }
  return { n, counts, expected, variants, perfect };
}
