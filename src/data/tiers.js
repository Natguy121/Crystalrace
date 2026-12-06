// 32 rarity tiers. Colours, reveal lengths and the ore ranges they cover.
// `fakeout` names the tier whose glow a Secret+ reveal pretends to be first.
export const TIERS = [
  { name: 'Common', from: 1, to: 4, color: '#9aa0a6', accent: '#d7d9db', seconds: 0.5 },
  { name: 'Uncommon', from: 5, to: 8, color: '#43d36b', accent: '#b6ffc8', seconds: 0.8 },
  { name: 'Rare', from: 9, to: 12, color: '#3b8cff', accent: '#a9d0ff', seconds: 1.5 },
  { name: 'Epic', from: 13, to: 16, color: '#a64dff', accent: '#e0b8ff', seconds: 2 },
  { name: 'Legendary', from: 17, to: 20, color: '#ffb81c', accent: '#fff1b0', seconds: 3 },
  { name: 'Mythic', from: 21, to: 24, color: '#e0193a', accent: '#ff9aa9', seconds: 4 },
  { name: 'Divine', from: 25, to: 28, color: '#fff2c4', accent: '#ffd86b', seconds: 5 },
  { name: 'Secret', from: 29, to: 32, color: '#3a1458', accent: '#b26bff', seconds: 5, fakeout: 'Rare' },
  { name: 'Impossible', from: 33, to: 36, color: '#ff2bd6', accent: '#ffa6f1', seconds: 6, fakeout: 'Epic' },
  { name: 'Illuminati', from: 37, to: 40, color: '#8fd14f', accent: '#ffd75e', seconds: 7, fakeout: 'Uncommon' },
  { name: 'Celestial', from: 41, to: 45, color: '#4fe3ff', accent: '#c9f7ff', seconds: 7, fakeout: 'Rare' },
  { name: 'Cosmic', from: 46, to: 50, color: '#3b2bb8', accent: '#9c8cff', seconds: 8, fakeout: 'Epic' },
  { name: 'Ancient', from: 51, to: 55, color: '#ffa23a', accent: '#ffe0a8', seconds: 8, fakeout: 'Legendary' },
  { name: 'Forbidden', from: 56, to: 60, color: '#b3000f', accent: '#ff5a3a', seconds: 9, fakeout: 'Mythic' },
  { name: 'Reality-Breaking', from: 61, to: 64, color: '#ffffff', accent: '#ff8af0', seconds: 10, prismatic: true, fakeout: 'Divine' },
  { name: 'Developer', from: 65, to: 67, color: '#00ff66', accent: '#b8ffd1', seconds: 10, fakeout: 'Uncommon' },
  { name: '???', from: 68, to: 70, color: '#ffffff', accent: '#ffffff', seconds: 15, shifting: true, fakeout: 'Common' },
  { name: 'Transcendent', from: 71, to: 74, color: '#ffd84a', accent: '#fffbe0', seconds: 14, fakeout: 'Divine' },
  { name: 'Omniversal', from: 75, to: 78, color: '#00e5ff', accent: '#ff4df0', seconds: 16, prismatic: true, fakeout: 'Common' },
  { name: 'Eternal', from: 79, to: 88, color: '#ff9f1c', accent: '#ffe2a8', seconds: 16, fakeout: 'Legendary' },
  { name: 'Infinite', from: 89, to: 98, color: '#7cffcb', accent: '#e0fff4', seconds: 16, fakeout: 'Uncommon' },
  { name: 'Primordial', from: 99, to: 108, color: '#ff4a12', accent: '#ffc27a', seconds: 16, fakeout: 'Mythic' },
  { name: 'Abyssal', from: 109, to: 118, color: '#1f8fff', accent: '#7fe8ff', seconds: 16, fakeout: 'Rare' },
  { name: 'Astral', from: 119, to: 128, color: '#b98cff', accent: '#f0e2ff', seconds: 16, fakeout: 'Celestial' },
  { name: 'Chaotic', from: 129, to: 138, color: '#ff1f6b', accent: '#ffe14d', seconds: 16, fakeout: 'Common' },
  { name: 'Sovereign', from: 139, to: 148, color: '#ffd700', accent: '#fff8d0', seconds: 17, fakeout: 'Divine' },
  { name: 'Paradox', from: 149, to: 158, color: '#00ffa0', accent: '#ff3fb4', seconds: 17, fakeout: 'Secret' },
  { name: 'Singularity', from: 159, to: 168, color: '#7a2bff', accent: '#ff8af7', seconds: 18, fakeout: 'Cosmic' },
  { name: 'Absolute', from: 169, to: 178, color: '#ffffff', accent: '#ffffff', seconds: 20, prismatic: true, shifting: true, fakeout: 'Common' },
  { name: 'Ethereal', from: 179, to: 193, color: '#bfe9ff', accent: '#ffffff', seconds: 20, prismatic: true, fakeout: 'Uncommon' },
  { name: 'Supreme', from: 194, to: 208, color: '#ff2a2a', accent: '#ffd700', seconds: 20, fakeout: 'Rare' },
  { name: 'Beyond', from: 209, to: 228, color: '#ffffff', accent: '#000000', seconds: 22, prismatic: true, shifting: true, fakeout: 'Common' },
];

export const TIER_INDEX = Object.fromEntries(TIERS.map((t, i) => [t.name, i]));
export const tierOf = (name) => TIERS[TIER_INDEX[name]];
export const tierIndexOfOre = (ore) => TIER_INDEX[ore.tier];
// Tiers from Legendary up get a server banner and a Recent Finds entry.
export const BANNER_FROM = TIER_INDEX.Legendary;
// Tiers from Secret up start with a fake-out glow.
export const FAKEOUT_FROM = TIER_INDEX.Secret;
