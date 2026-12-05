import { parseBig } from '../core/bignum.js';

// Race leagues. `rivalSpeed` is the rivals' base top speed in km/h, scaled so
// that the pet bought around the time a league becomes affordable is
// competitive, a better pet clearly helps, and driving still decides close races.
const RAW = [
  ['rookie', 'Rookie Tunnel', '10K', ['40K', '20K', '10K'], 41],
  ['crystal', 'Crystal Cup', '100M', ['400M', '200M', '100M'], 55],
  ['magma', 'Magma Cup', '10T', ['40T', '20T', '10T'], 72],
  ['void', 'Void Grand Prix', '1Qi', ['4Qi', '2Qi', '1Qi'], 92],
  ['galaxy', 'Galaxy Masters', '100Sp', ['400Sp', '200Sp', '100Sp'], 114],
  ['omega', 'Omega Final', '10No', ['40No', '20No', '10No'], 138],
];

export const LEAGUES = RAW.map(([id, name, entry, prizes, rivalSpeed], index) => ({
  // Prizes by place: 1st ×25 the entry, 2nd ×10, 3rd ×4, 4th–6th get the entry back.
  id, name, entry: parseBig(entry), prizes: [25, 10, 4, 1, 1, 1].map((k) => parseBig(entry) * k), rivalSpeed, index,
}));
