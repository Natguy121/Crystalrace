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
];

export const PETS = RAW.map(([id, name, price, luck, speed, ability, abilityText], index) => ({
  id, name, price: parseBig(price), luck: parseBig(luck), speed, ability, abilityText, index,
}));
export const petById = (id) => PETS.find((p) => p.id === id);
