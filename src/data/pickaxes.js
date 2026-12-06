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
  // Later pickaxes reuse an older model (`base`) recoloured and given an aura.
  ['frost', 'Frostbite Pickaxe', 18, '2.5e+34', '8e+43', 'Glowing frostbite head', 'reality', '#ff3232'],
  ['storm', 'Thunderstrike Pickaxe', 18, '6.25e+35', '3.2e+45', 'Glowing thunderstrike head', 'developer', '#ffda32'],
  ['venom', 'Venom Fang Pickaxe', 18, '1.56e+37', '1.28e+47', 'Glowing venom fang head', 'infinity', '#7bff32'],
  ['blood', 'Bloodmoon Pickaxe', 18, '3.91e+38', '5.12e+48', 'Glowing bloodmoon head', 'prism', '#32ff92'],
  ['aurora', 'Aurora Pickaxe', 19, '9.77e+39', '2.05e+50', 'Glowing aurora head', 'solar', '#32c4ff'],
  ['nebula', 'Nebula Pickaxe', 19, '2.44e+41', '8.19e+51', 'Glowing nebula head', 'eternal', '#4932ff'],
  ['quasar', 'Quasar Pickaxe', 19, '6.1e+42', '3.28e+53', 'Glowing quasar head', 'skyforged', '#f132ff'],
  ['pulsar', 'Pulsar Pickaxe', 19, '1.53e+44', '1.31e+55', 'Glowing pulsar head', 'chrono', '#ff3265'],
  ['nova', 'Supernova Pickaxe', 19, '3.81e+45', '5.24e+56', 'Glowing supernova head', 'omniverse', '#ffa832'],
  ['blackhole', 'Black Hole Pickaxe', 20, '9.54e+46', '2.1e+58', 'Glowing black hole head', 'diamond', '#adff32'],
  ['wormhole', 'Wormhole Pickaxe', 20, '2.38e+48', '8.39e+59', 'Glowing wormhole head', 'mythril', '#32ff5f'],
  ['darkmatter', 'Dark Matter Pickaxe', 20, '5.96e+49', '3.36e+61', 'Glowing dark matter head', 'dragonfire', '#32f6ff'],
  ['antimatter', 'Antimatter Pickaxe', 20, '1.49e+51', '1.34e+63', 'Glowing antimatter head', 'galaxy', '#324eff'],
  ['seraph', 'Seraph Pickaxe', 20, '3.73e+52', '5.37e+64', 'Glowing seraph head', 'omega', '#be32ff'],
  ['demon', 'Demon Lord Pickaxe', 21, '9.31e+53', '2.15e+66', 'Glowing demon lord head', 'celestial', '#ff3297'],
  ['titan', 'Titanforge Pickaxe', 21, '2.33e+55', '8.59e+67', 'Glowing titanforge head', 'reality', '#ff7632'],
  ['leviathan', 'Leviathan Pickaxe', 21, '5.82e+56', '3.44e+69', 'Glowing leviathan head', 'developer', '#dfff32'],
  ['phoenixf', 'Phoenix Feather Pickaxe', 21, '1.46e+58', '1.37e+71', 'Glowing phoenix feather head', 'infinity', '#38ff32'],
  ['dragonking', 'Dragon King Pickaxe', 21, '3.64e+59', '5.5e+72', 'Glowing dragon king head', 'prism', '#32ffd5'],
  ['starbreaker', 'Starbreaker Pickaxe', 22, '9.09e+60', '2.2e+74', 'Glowing starbreaker head', 'solar', '#3280ff'],
  ['galaxyeater', 'Galaxy Eater Pickaxe', 22, '2.27e+62', '8.8e+75', 'Glowing galaxy eater head', 'eternal', '#8c32ff'],
  ['timeweaver', 'Timeweaver Pickaxe', 22, '5.68e+63', '3.52e+77', 'Glowing timeweaver head', 'skyforged', '#ff32c9'],
  ['dream', 'Dreamshard Pickaxe', 22, '1.42e+65', '1.41e+79', 'Glowing dreamshard head', 'chrono', '#ff4432'],
  ['glitchcore', 'Glitchcore Pickaxe', 22, '3.55e+66', '5.63e+80', 'Glowing glitchcore head', 'omniverse', '#ffeb32'],
  ['godslayer', 'Godslayer Pickaxe', 23, '8.88e+67', '2.25e+82', 'Glowing godslayer head', 'diamond', '#6aff32'],
  ['etherealp', 'Ethereal Pickaxe', 23, '2.22e+69', '9.01e+83', 'Glowing ethereal head', 'mythril', '#32ffa3'],
  ['supremep', 'Supreme Pickaxe', 23, '5.55e+70', '3.6e+85', 'Glowing supreme head', 'dragonfire', '#32b3ff'],
  ['paradoxp', 'Paradox Pickaxe', 23, '1.39e+72', '1.44e+87', 'Glowing paradox head', 'galaxy', '#5a32ff'],
  ['singularityp', 'Singularity Pickaxe', 23, '3.47e+73', '5.76e+88', 'Glowing singularity head', 'omega', '#ff32fb'],
  ['beyondp', 'Beyond Pickaxe', 24, '8.67e+74', '2.31e+90', 'Glowing beyond head', 'celestial', '#ff3254'],
];

export const PICKAXES = RAW.map(([id, name, dice, power, price, look, base, tint], index) => ({
  // Prices of the first 12 were cut to an eighth.
  id, name, dice, power: parseBig(power), price: (index > 0 && index < 12 ? parseBig(price) / 8 : parseBig(price)) * Math.pow(1.5, Math.max(0, index - 5)) / 4, look, index, base, tint, // from Galaxy up: x1.5 per step; everything a quarter of the old base price
}));
export const pickaxeById = (id) => PICKAXES.find((p) => p.id === id);
