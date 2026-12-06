import { parseBig } from '../core/bignum.js';

// Every pickaxe rolls `dice` six-sided dice and multiplies by `power`.
// `style` drives the procedural model in models/pickaxes.js.
const RAW = [
  ['rusty', 'Rusty Pickaxe', 1, '1', '0', 'Worn iron, cracked wood handle'],
  ['iron', 'Iron Pickaxe', 2, '3', '2.5K', 'Clean forged steel, leather grip'],
  ['golden', 'Golden Pickaxe', 3, '20', '50K', 'Polished gold, engraved head'],
  ['diamond', 'Diamond Pickaxe', 4, '200', '3M', 'Cut-diamond head with light refraction'],
  ['mythril', 'Mythril Pickaxe', 5, '3K', '600M', 'Silver-blue metal, glowing runes'],
  ['dragonfire', 'Dragonfire Pickaxe', 6, '100K', '250B', 'Black scales, molten cracks, embers'],
  ['galaxy', 'Galaxy Pickaxe', 7, '5M', '320T', 'A moving starfield inside the head'],
  ['omega', 'Omega Pickaxe', 8, '500M', '55Qa', 'Floating fragments, reality distortion'],
  ['celestial', 'Celestial Pickaxe', 9, '50B', '600Qi', 'White-gold, orbiting stars, aurora trail'],
  ['reality', 'Reality Breaker', 10, '10T', '9.5Sp', 'Cracked mirror head that bends the view'],
  ['developer', 'Developer Pickaxe', 11, '1Qa', '7Oc', 'Wireframe and green code streaming off it'],
  ['infinity', 'Infinity Pickaxe', 12, '100Qa', '140No', 'A whole universe folding around the head'],
  ['prism', 'Prism Pickaxe', 13, '10Qi', '2Dc', 'Rainbow glass head splitting light into colours'],
  ['solar', 'Solar Flare Pickaxe', 14, '1Sx', '80Dc', 'A blazing sun core with flares licking off it'],
  ['eternal', 'Eternal Pickaxe', 15, '100Sp', '5UDc', 'Black-and-white yin head wrapped in time rings'],
  ['skyforged', 'Skyforged Pickaxe', 16, '10Oc', '300UDc', 'Marble and gold with feathered wings on the head'],
  ['chrono', 'Chrono Pickaxe', 17, '1No', '20DDc', 'A clock face head with spinning hands'],
  ['omniverse', 'Omniverse Pickaxe', 18, '1Dc', '2TDc', 'Every colour at once, with tiny worlds orbiting it'],
];

export const PICKAXES = RAW.map(([id, name, dice, power, price, look], index) => ({
  // Prices of the first 12 were cut to an eighth.
  id, name, dice, power: parseBig(power), price: index > 0 && index < 12 ? parseBig(price) / 8 : parseBig(price), look, index,
}));
export const pickaxeById = (id) => PICKAXES.find((p) => p.id === id);
