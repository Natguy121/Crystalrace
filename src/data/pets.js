import { parseBig } from '../core/bignum.js';

// One pet is equipped at a time. `luck` multiplies mining luck; `speed` is the
// race top speed in km/h; `ability` is used with Q while racing.
const RAW = [
  ['mouse', 'Cave Mouse', '50K', '2', 40, 'shortcut', 'Squeezes through shortcuts'],
  ['bat', 'Lantern Bat', '2.4M', '5', 50, 'glide', 'Short glide over gaps'],
  ['mole', 'Rock Mole', '230M', '25', 58, 'dig', 'Digs under obstacles'],
  ['fox', 'Crystal Fox', '61B', '200', 70, 'dash', 'Quick dash'],
  ['salamander', 'Ember Salamander', '62T', '2K', 82, 'firetrail', 'Fire trail that slows rivals'],
  ['golem', 'Stone Golem Pup', '44Qi', '50K', 90, 'smash', 'Smashes through barriers'],
  ['panther', 'Void Panther', '460Sx', '2M', 110, 'teleport', 'Short teleport'],
  ['dragon', 'Celestial Dragon', '5.1No', '100M', 135, 'fly', 'Flying boost'],
  ['phoenix', 'Phoenix', '900Dc', '5B', 150, 'fly', 'Soars over everything in flames'],
  ['kraken', 'Abyss Kraken', '60UDc', '300B', 160, 'smash', 'Tentacles smash through barriers'],
  ['unicorn', 'Rainbow Unicorn', '9DDc', '20T', 178, 'teleport', 'Rainbow-warps ahead'],
  // Later pets reuse an older model (`base`) recoloured and given an aura.
  ['frostwolf', 'Frost Wolf', '3.6e+42', '1.6e+14', 184, 'dash', 'Quick dash', 'fox', '#ff793f'],
  ['thunderhawk', 'Thunder Hawk', '1.44e+44', '1.28e+15', 188, 'glide', 'Short glide over gaps', 'bat', '#beff3f'],
  ['shadowcat', 'Shadow Cat', '5.76e+45', '1.02e+16', 192, 'teleport', 'Short teleport', 'panther', '#3fff87'],
  ['magmagolem', 'Magma Golem', '2.3e+47', '8.19e+16', 196, 'smash', 'Smashes through barriers', 'golem', '#3fafff'],
  ['jadeserpent', 'Jade Serpent', '9.22e+48', '6.55e+17', 200, 'firetrail', 'Fire trail that slows rivals', 'salamander', '#963fff'],
  ['stormdragon', 'Storm Dragon', '3.69e+50', '5.24e+18', 204, 'fly', 'Flying boost', 'dragon', '#ff3fa1'],
  ['sunphoenix', 'Sun Phoenix', '1.47e+52', '4.19e+19', 208, 'fly', 'Soars over everything', 'phoenix', '#ffa43f'],
  ['deepkraken', 'Deep Kraken', '5.9e+53', '3.36e+20', 212, 'smash', 'Tentacles smash through barriers', 'kraken', '#92ff3f'],
  ['starunicorn', 'Star Unicorn', '2.36e+55', '2.68e+21', 216, 'teleport', 'Warps ahead', 'unicorn', '#3fffb3'],
  ['nebulafox', 'Nebula Fox', '9.44e+56', '2.15e+22', 220, 'dash', 'Quick dash', 'fox', '#3f84ff'],
  ['voidbat', 'Void Bat', '3.77e+58', '1.72e+23', 224, 'glide', 'Short glide over gaps', 'bat', '#c13fff'],
  ['crystalmole', 'Crystal Mole', '1.51e+60', '1.37e+24', 228, 'dig', 'Digs under obstacles', 'mole', '#ff3f75'],
  ['rubymouse', 'Ruby Mouse', '6.04e+61', '1.1e+25', 232, 'shortcut', 'Squeezes through shortcuts', 'mouse', '#ffd03f'],
  ['auroradragon', 'Aurora Dragon', '2.42e+63', '8.8e+25', 236, 'fly', 'Flying boost', 'dragon', '#67ff3f'],
  ['ghostpanther', 'Ghost Panther', '9.66e+64', '7.04e+26', 240, 'teleport', 'Short teleport', 'panther', '#3fffde'],
  ['titangolem', 'Titan Golem', '3.87e+66', '5.63e+27', 244, 'smash', 'Smashes through barriers', 'golem', '#3f58ff'],
  ['infernosalamander', 'Inferno Salamander', '1.55e+68', '4.5e+28', 248, 'firetrail', 'Fire trail that slows rivals', 'salamander', '#ed3fff'],
  ['cosmickraken', 'Cosmic Kraken', '6.18e+69', '3.6e+29', 252, 'smash', 'Tentacles smash through barriers', 'kraken', '#ff3f4a'],
  ['icephoenix', 'Ice Phoenix', '2.47e+71', '2.88e+30', 256, 'fly', 'Soars over everything', 'phoenix', '#fffb3f'],
  ['shadowunicorn', 'Shadow Unicorn', '9.9e+72', '2.31e+31', 260, 'teleport', 'Warps ahead', 'unicorn', '#3fff43'],
  ['galaxycat', 'Galaxy Cat', '3.96e+74', '1.84e+32', 264, 'teleport', 'Blinks through space', 'cosmocat', '#3ff3ff'],
  ['prismsprite', 'Prism Sprite', '1.58e+76', '1.48e+33', 268, 'dash', 'Zips forward', 'gemsprite', '#523fff'],
  ['timedragon', 'Time Dragon', '6.33e+77', '1.18e+34', 272, 'fly', 'Flying boost', 'dragon', '#ff3fe4'],
  ['glitchfox', 'Glitch Fox', '2.53e+79', '9.44e+34', 276, 'dash', 'Quick dash', 'fox', '#ff613f'],
  ['angelunicorn', 'Angel Unicorn', '1.01e+81', '7.56e+35', 280, 'teleport', 'Warps ahead', 'unicorn', '#d6ff3f'],
  ['demonphoenix', 'Demon Phoenix', '4.05e+82', '6.04e+36', 284, 'fly', 'Soars over everything', 'phoenix', '#3fff6f'],
  ['etherealwisp', 'Ethereal Wisp', '1.62e+84', '4.84e+37', 288, 'dash', 'Zips forward', 'gemsprite', '#3fc7ff'],
  ['supremelion', 'Supreme Lion', '6.49e+85', '3.87e+38', 292, 'teleport', 'Short teleport', 'panther', '#7e3fff'],
  ['paradoxkraken', 'Paradox Kraken', '2.59e+87', '3.09e+39', 296, 'smash', 'Tentacles smash through barriers', 'kraken', '#ff3fb9'],
  ['beyonddragon', 'Beyond Dragon', '1.04e+89', '2.48e+40', 300, 'fly', 'Flying boost', 'dragon', '#ff8c3f'],
  // Bought with gems in the Gem Shop.
  ['gemsprite', 'Gem Sprite', 'gems:300', '50K', 75, 'dash', 'Zips forward in a sparkle'],
  ['cosmocat', 'Cosmo Cat', 'gems:3000', '1B', 145, 'teleport', 'Blinks through space'],
];

export const PETS = RAW.map(([id, name, price, luck, speed, ability, abilityText, base, tint], index) => ({
  id, name, price: String(price).startsWith('gems:') ? Infinity : parseBig(price), gems: String(price).startsWith('gems:') ? +String(price).slice(5) : 0, luck: parseBig(luck), speed, ability, abilityText, index, base, tint,
}));
export const petById = (id) => PETS.find((p) => p.id === id);
