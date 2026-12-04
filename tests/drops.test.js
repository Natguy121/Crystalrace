import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBig, formatBig } from '../src/core/bignum.js';
import { ORES } from '../src/data/ores.js';
import { PICKAXES } from '../src/data/pickaxes.js';
import { PETS } from '../src/data/pets.js';
import { TIERS } from '../src/data/tiers.js';
import { computeLuck, chooseOre, exactOreOdds, rollOutcome, simulateRolls } from '../src/game/drops.js';
import { seeded } from '../src/core/rng.js';

test('parseBig reads every suffix', () => {
  assert.equal(parseBig('4.8K'), 4800);
  assert.equal(parseBig('1UDc'), 1e36);
  assert.equal(parseBig('2.3K'), 2300);
  assert.equal(parseBig('110Qa'), 1.1e17);
  assert.equal(parseBig('14Oc'), 1.4e28);
});

test('formatBig keeps up to 3 digits and a suffix', () => {
  assert.equal(formatBig(5), '5');
  assert.equal(formatBig(999), '999');
  assert.equal(formatBig(1234), '1.23K');
  assert.equal(formatBig(12345), '12.3K');
  assert.equal(formatBig(999999), '1M');
  assert.equal(formatBig(2.3e37), '23UDc');
  assert.equal(formatBig(1e39), '1DDc');
});

test('data tables match the sheet', () => {
  assert.equal(ORES.length, 70);
  assert.equal(PICKAXES.length, 12);
  assert.equal(PETS.length, 8);
  assert.equal(TIERS.length, 17);
  for (const t of TIERS) for (let i = t.from; i <= t.to; i++) assert.equal(ORES[i - 1].tier, t.name);
  for (let i = 1; i < ORES.length; i++) assert.ok(ORES[i].rarity > ORES[i - 1].rarity);
});

test('luck multiplies dice, power and pet', () => {
  assert.equal(computeLuck([2, 6], 1, 1), 12);
  assert.equal(computeLuck([2, 6], 3, 2), 72);
});

test('drop rule: high luck stops weak ores; exact odds sum to 1', () => {
  const rng = seeded(1);
  for (let i = 0; i < 2000; i++) assert.ok(chooseOre(1e6, rng).rarity > 37);
  for (const L of [1, 12, 1e5, 1e20, 1e36]) {
    const s = exactOreOdds(L).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(s - 1) < 1e-9, `sum ${s} at luck ${L}`);
  }
});

test('simulation agrees with exact odds', () => {
  const r = simulateRolls(20000, { diceCount: 2, power: 3, petMult: 2 }, seeded(7));
  for (let i = 0; i < 6; i++) {
    const exp = r.expected[i];
    if (exp < 200) continue;
    assert.ok(Math.abs(r.counts[i] - exp) / exp < 0.1, `ore ${i + 1}: ${r.counts[i]} vs ${exp}`);
  }
});

test('outcome value applies the variant multiplier', () => {
  const o = rollOutcome({ diceCount: 3, power: 20, petMult: 1 }, seeded(3));
  assert.equal(o.value, o.ore.sell * o.variant.mult);
});
