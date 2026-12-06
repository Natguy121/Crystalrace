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
  // Bought with gems in the Gem Shop.
  ['gemsprite', 'Gem Sprite', 'gems:300', '50K', 75, 'dash', 'Zips forward in a sparkle'],
  ['cosmocat', 'Cosmo Cat', 'gems:3000', '1B', 145, 'teleport', 'Blinks through space'],
];

export const PETS = RAW.map(([id, name, price, luck, speed, ability, abilityText], index) => ({
  id, name, price: String(price).startsWith('gems:') ? Infinity : parseBig(price), gems: String(price).startsWith('gems:') ? +String(price).slice(5) : 0, luck: parseBig(luck), speed, ability, abilityText, index,
}));
export const petById = (id) => PETS.find((p) => p.id === id);
