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
  ['lembersprint0', 'Ember Sprint', '1e+35', [], 143],
  ['lfrostcircuit1', 'Frost Circuit', '1e+37', [], 148],
  ['ljungledash2', 'Jungle Dash', '1e+39', [], 153],
  ['lshadowrun3', 'Shadow Run', '1e+41', [], 158],
  ['lsapphirecup4', 'Sapphire Cup', '1e+43', [], 163],
  ['lskyderby5', 'Sky Derby', '1e+45', [], 168],
  ['llavarally6', 'Lava Rally', '1e+47', [], 173],
  ['lauroracup7', 'Aurora Cup', '1e+49', [], 178],
  ['lruinsrush8', 'Ruins Rush', '1e+51', [], 183],
  ['lnightmareloop9', 'Nightmare Loop', '1e+53', [], 188],
  ['lamethysttrophy10', 'Amethyst Trophy', '1e+55', [], 193],
  ['lcloudclassic11', 'Cloud Classic', '1e+57', [], 198],
  ['lforgefrenzy12', 'Forge Frenzy', '1e+59', [], 203],
  ['labyssgrandprix13', 'Abyss Grand Prix', '1e+61', [], 208],
  ['lfairyfling14', 'Fairy Fling', '1e+63', [], 213],
  ['leclipsecup15', 'Eclipse Cup', '1e+65', [], 218],
  ['lemeraldopen16', 'Emerald Open', '1e+67', [], 223],
  ['lgardengala17', 'Garden Gala', '1e+69', [], 228],
  ['linferno50018', 'Inferno 500', '1e+71', [], 233],
  ['ltundratrophy19', 'Tundra Trophy', '1e+73', [], 238],
  ['lswampscramble20', 'Swamp Scramble', '1e+75', [], 243],
  ['lstarlessshowdo21', 'Starless Showdown', '1e+77', [], 248],
  ['lprismprix22', 'Prism Prix', '1e+79', [], 253],
  ['langelcup23', 'Angel Cup', '1e+81', [], 258],
  ['lsolarspeedway24', 'Solar Speedway', '1e+83', [], 263],
  ['lpolarprix25', 'Polar Prix', '1e+85', [], 268],
  ['lrainforestrun26', 'Rainforest Run', '1e+87', [], 273],
  ['lchaoscup27', 'Chaos Cup', '1e+89', [], 278],
  ['ldiamondderby28', 'Diamond Derby', '1e+91', [], 283],
  ['lfinalheavencha29', 'Final Heaven Championship', '1e+93', [], 288],
];

export const LEAGUES = RAW.map(([id, name, entry, prizes, rivalSpeed], index) => ({
  // Prizes by place: 1st ×25 the entry, 2nd ×10, 3rd ×4, 4th–6th get the entry back.
  id, name, entry: parseBig(entry), prizes: [25, 10, 4, 1, 1, 1].map((k) => parseBig(entry) * k), rivalSpeed, index,
}));
