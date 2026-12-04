import { parseBig } from '../core/bignum.js';

// Every pickaxe rolls `dice` six-sided dice and multiplies by `power`.
// `style` drives the procedural model in models/pickaxes.js.
const RAW = [
  ['rusty', 'Rusty Pickaxe', 1, '1', '0', 'Worn iron, cracked wood handle'],
  ['iron', 'Iron Pickaxe', 2, '3', '4.8K', 'Clean forged steel, leather grip'],
  ['golden', 'Golden Pickaxe', 3, '20', '100K', 'Polished gold, engraved head'],
  ['diamond', 'Diamond Pickaxe', 4, '200', '6.2M', 'Cut-diamond head with light refraction'],
  ['mythril', 'Mythril Pickaxe', 5, '3K', '1.2B', 'Silver-blue metal, glowing runes'],
  ['dragonfire', 'Dragonfire Pickaxe', 6, '100K', '500B', 'Black scales, molten cracks, embers'],
  ['galaxy', 'Galaxy Pickaxe', 7, '5M', '640T', 'A moving starfield inside the head'],
  ['omega', 'Omega Pickaxe', 8, '500M', '110Qa', 'Floating fragments, reality distortion'],
  ['celestial', 'Celestial Pickaxe', 9, '50B', '1.2Sx', 'White-gold, orbiting stars, aurora trail'],
  ['reality', 'Reality Breaker', 10, '10T', '19Sp', 'Cracked mirror head that bends the view'],
  ['developer', 'Developer Pickaxe', 11, '1Qa', '14Oc', 'Wireframe and green code streaming off it'],
  ['infinity', 'Infinity Pickaxe', 12, '100Qa', '280No', 'A whole universe folding around the head'],
];

export const PICKAXES = RAW.map(([id, name, dice, power, price, look], index) => ({
  id, name, dice, power: parseBig(power), price: parseBig(price), look, index,
}));
export const pickaxeById = (id) => PICKAXES.find((p) => p.id === id);
