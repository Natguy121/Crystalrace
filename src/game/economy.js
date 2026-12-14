// Gems (the second currency), timed boosts bought with gems, and daily quests.
import { state, markDirty, addCoins } from '../core/save.js';
import { bus } from '../core/events.js';
import { PICKAXES } from '../data/pickaxes.js';
import { TIERS, TIER_INDEX } from '../data/tiers.js';
import { seeded } from '../core/rng.js';

// ------------------------------------------------------------------ gems
export function addGems(n) {
  if (!n) return;
  state.gems = Math.max(0, (state.gems || 0) + n);
  markDirty();
  bus.emit('gems', state.gems);
}
export function spendGems(n) {
  if ((state.gems || 0) < n) return false;
  addGems(-n);
  return true;
}
/** Gems for finding an ore of tier index `i` (Epic and up). */
export function gemsForTier(i) {
  if (i < TIER_INDEX.Epic) return 0;
  return Math.round(Math.pow(1.7, Math.min(i, 20) - TIER_INDEX.Epic) * (1 + Math.max(0, i - 20) * 0.5)) * boostMult('gems') * upgradeMult('gems');
}

/** Each relic found in the cave adds +10% luck for good. */
/** Rebirths: luck ×10 each, coins ×5 each (see addCoins), forever. */
export const rebirthLuck = () => Math.pow(10, state.rebirths || 0);
export const rebirthNeed = () => PICKAXES[Math.min(PICKAXES.length - 1, 8 + 3 * (state.rebirths || 0))];
export function canRebirth() {
  const need = rebirthNeed();
  return state.ownedPickaxes.some((id) => { const p = PICKAXES.find((x) => x.id === id); return p && p.index >= need.index; });
}
export function doRebirth() {
  if (!canRebirth()) return false;
  state.rebirths = (state.rebirths || 0) + 1;
  state.coins = 0;
  state.ownedPickaxes = ['rusty'];
  state.pickaxe = 'rusty';
  state.inventory = {};
  state.world = null;
  state.gems = (state.gems || 0) + 500 * state.rebirths;
  return true;
}
// ---------------------------------------------------------------- upgrades
// Permanent, stacking upgrades bought with gems. Price grows each level.
export const UPGRADES = [
  { id: 'luck', name: 'Lucky Charm', icon: '🍀', max: 25, base: 50, grow: 1.6, per: 0.25, text: (l) => `+25% luck per level (now ×${(1 + 0.25 * l).toFixed(2)})` },
  { id: 'coins', name: 'Golden Purse', icon: '👛', max: 25, base: 40, grow: 1.6, per: 0.25, text: (l) => `+25% coins per level (now ×${(1 + 0.25 * l).toFixed(2)})` },
  { id: 'gems', name: 'Gem Lens', icon: '🔍', max: 15, base: 80, grow: 1.7, per: 0.2, text: (l) => `+20% gems from finds per level (now ×${(1 + 0.2 * l).toFixed(1)})` },
  { id: 'speed', name: 'Miner Boots', icon: '🥾', max: 10, base: 30, grow: 1.5, per: 0.06, text: (l) => `+6% walking speed per level (now +${6 * l}%)` },
  { id: 'crystals', name: 'Crystal Fertiliser', icon: '🌱', max: 10, base: 60, grow: 1.6, per: 4, text: (l) => `+4 crystals growing in the mine per level (now +${4 * l})` },
  { id: 'chests', name: 'Treasure Sense', icon: '🎁', max: 10, base: 50, grow: 1.6, per: 0.5, text: (l) => `+50% coins from chests and treasure per level (now ×${(1 + 0.5 * l).toFixed(1)})` },
  { id: 'night', name: 'Moon Blessing', icon: '🌙', max: 5, base: 150, grow: 2, per: 1, text: (l) => `Night luck ×${2 + l} instead of ×2` },
];
export const upgradeLevel = (id) => (state.upgrades || {})[id] || 0;
export const upgradeMult = (id) => { const u = UPGRADES.find((x) => x.id === id); return 1 + u.per * upgradeLevel(id); };
export const upgradePrice = (u) => Math.round(u.base * Math.pow(u.grow, upgradeLevel(u.id)));
export function buyUpgrade(id) {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u || upgradeLevel(id) >= u.max || !spendGems(upgradePrice(u))) return false;
  state.upgrades = state.upgrades || {};
  state.upgrades[id] = upgradeLevel(id) + 1;
  markDirty();
  bus.emit('upgrades', id);
  return true;
}

// Instant items: handled in main.js (they need the world).
export const ITEMS = [
  { id: 'coinbag', name: 'Coin Bag', icon: '💰', gems: 25, text: 'A bag of coins worth a good chunk of your next pickaxe' },
  { id: 'coinchest', name: 'Coin Chest', icon: '🪙', gems: 120, text: 'A huge pile of coins (6 bags)' },
  { id: 'map', name: 'Treasure Map', icon: '📜', gems: 60, text: 'Marks buried treasure on your map (M)' },
  { id: 'bloom', name: 'Crystal Bloom', icon: '🌸', gems: 40, text: 'Instantly grows 15 extra crystals around the mine' },
  { id: 'refill', name: 'Chest Key Ring', icon: '🗝️', gems: 80, text: 'Refills every treasure chest right now' },
  { id: 'golem', name: 'Golem Horn', icon: '📯', gems: 200, text: 'Summons the Crystal Golem boss now' },
  { id: 'rush', name: 'Weather Charm', icon: '⛈️', gems: 100, text: 'Starts a Gold Rush (×3 luck) right now' },
  { id: 'mystery', name: 'Mystery Box', icon: '🎲', gems: 75, text: 'A random surprise: coins, gems, a potion... or the jackpot' },
];
export const COSMETICS = [
  { id: 'cyan', name: 'Cyan footprints', color: [0.4, 1.6, 2], gems: 0 },
  { id: 'gold', name: 'Golden footprints', color: [2.4, 1.7, 0.4], gems: 40 },
  { id: 'pink', name: 'Pink footprints', color: [2.4, 0.6, 1.6], gems: 40 },
  { id: 'green', name: 'Toxic footprints', color: [0.6, 2.4, 0.4], gems: 40 },
  { id: 'fire', name: 'Fire footprints', color: [3, 0.8, 0.15], gems: 80 },
  { id: 'void', name: 'Void footprints', color: [1.2, 0.3, 2.6], gems: 80 },
  { id: 'white', name: 'Angel footprints', color: [2.5, 2.5, 2.5], gems: 150 },
  { id: 'rainbow', name: 'Rainbow footprints', color: null, gems: 300 },
];
export function buyCosmetic(id) {
  const c = COSMETICS.find((x) => x.id === id); if (!c) return false;
  state.cosmetics = state.cosmetics || ['cyan'];
  if (!state.cosmetics.includes(id)) { if (!spendGems(c.gems)) return false; state.cosmetics.push(id); }
  state.footprint = id;
  markDirty();
  return true;
}

export const relicMult = () => 1 + 0.1 * Object.keys(state.relics || {}).length;

// ---------------------------------------------------------------- boosts
export const BOOSTS = [
  { id: 'luck2', name: 'Luck Potion', icon: '🍀', kind: 'luck', mult: 2, mins: 10, gems: 15, text: '×2 luck for 10 minutes' },
  { id: 'coins2', name: 'Coin Potion', icon: '💰', kind: 'coins', mult: 2, mins: 10, gems: 15, text: '×2 coins from selling for 10 minutes' },
  { id: 'gems2', name: 'Gem Magnet', icon: '🧲', kind: 'gems', mult: 2, mins: 15, gems: 40, text: '×2 gems from finds for 15 minutes' },
  { id: 'luck5', name: 'Mega Luck Potion', icon: '🌟', kind: 'luck', mult: 5, mins: 5, gems: 60, text: '×5 luck for 5 minutes' },
  { id: 'luck25', name: 'Ultra Luck Elixir', icon: '🔮', kind: 'luck', mult: 25, mins: 3, gems: 250, text: '×25 luck for 3 minutes' },
  { id: 'luck3h', name: 'Lucky Hour', icon: '🕐', kind: 'luck', mult: 3, mins: 60, gems: 300, text: '×3 luck for a whole hour' },
  { id: 'luck10', name: 'Rainbow Potion', icon: '🌈', kind: 'luck', mult: 10, mins: 10, gems: 400, text: '×10 luck for 10 minutes' },
  { id: 'luck100', name: 'Cosmic Brew', icon: '🌌', kind: 'luck', mult: 100, mins: 3, gems: 1500, text: '×100 luck for 3 minutes' },
  { id: 'luck1000', name: 'Godly Elixir', icon: '👑', kind: 'luck', mult: 1000, mins: 2, gems: 8000, text: '×1000 luck for 2 minutes' },
  { id: 'coins5', name: 'Gold Fever', icon: '🤑', kind: 'coins', mult: 5, mins: 10, gems: 120, text: '×5 coins from selling for 10 minutes' },
  { id: 'coins25', name: 'Midas Touch', icon: '🏆', kind: 'coins', mult: 25, mins: 5, gems: 600, text: '×25 coins from selling for 5 minutes' },
  { id: 'gems5', name: 'Gem Storm', icon: '💠', kind: 'gems', mult: 5, mins: 10, gems: 200, text: '×5 gems from finds for 10 minutes' },
  { id: 'speed2', name: 'Swift Boots Potion', icon: '👟', kind: 'speed', mult: 1.6, mins: 10, gems: 30, text: 'Run 60% faster for 10 minutes' },
];
const boosts = () => state.boosts || (state.boosts = {});
export function boostMult(kind) {
  const b = boosts()[kind];
  return b && b.until > Date.now() ? b.mult : 1;
}
export function boostLeft(kind) {
  const b = boosts()[kind];
  return b && b.until > Date.now() ? b.until - Date.now() : 0;
}
export function activeBoosts() {
  return Object.entries(boosts()).filter(([, b]) => b.until > Date.now()).map(([kind, b]) => ({ kind, ...b, left: b.until - Date.now() }));
}
export function buyBoost(id) {
  const def = BOOSTS.find((b) => b.id === id);
  if (!def || !spendGems(def.gems)) return false;
  const cur = boosts()[def.kind];
  const now = Date.now();
  if (cur && cur.until > now && cur.mult === def.mult) cur.until += def.mins * 60000;
  else if (cur && cur.until > now && cur.mult > def.mult) cur.until += (def.mins * 60000 * def.mult) / cur.mult;
  else boosts()[def.kind] = { mult: def.mult, until: now + def.mins * 60000, icon: def.icon, name: def.name };
  markDirty();
  bus.emit('boosts');
  return true;
}

// ---------------------------------------------------------------- quests
const today = () => new Date().toISOString().slice(0, 10);
function bestPickIndex() {
  let best = 0;
  for (const id of state.ownedPickaxes) { const p = PICKAXES.find((x) => x.id === id); if (p) best = Math.max(best, p.index); }
  return best;
}
function coinScale() {
  const next = PICKAXES[Math.min(PICKAXES.length - 1, bestPickIndex() + 1)];
  return Math.max(500, next.price);
}
function highestTierSeen() {
  let hi = 0;
  for (const t of Object.keys(state.tiersSeen || {})) hi = Math.max(hi, TIER_INDEX[t] ?? 0);
  return hi;
}

function makeQuests() {
  const day = today();
  const rnd = seeded([...day].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0);
  const tierIdx = Math.max(TIER_INDEX.Rare, highestTierSeen() - 2);
  const scale = coinScale();
  const pool = [
    { type: 'mine', target: [20, 35, 50][Math.floor(rnd() * 3)], text: (n) => `Mine ${n} crystals` },
    { type: 'tier', target: [1, 2, 3][Math.floor(rnd() * 3)], tier: tierIdx, text: (n) => `Find ${n} ${TIERS[tierIdx].name}+ ore${n > 1 ? 's' : ''}` },
    { type: 'earn', target: Math.round(scale * 0.5), text: (n) => `Earn ${fmt(n)} coins` },
    { type: 'trait', target: [1, 2][Math.floor(rnd() * 2)], text: (n) => `Find ${n} ore${n > 1 ? 's' : ''} with a trait` },
    { type: 'gamble', target: 5, text: (n) => `Spin the Gamble Machine ${n} times` },
    { type: 'sell', target: [10, 25][Math.floor(rnd() * 2)], text: (n) => `Sell ${n} ores` },
  ];
  if (state.pet) pool.push({ type: 'race', target: 1, text: () => 'Win a race' });
  const picks = [];
  while (picks.length < 3) { const q = pool.splice(Math.floor(rnd() * pool.length), 1)[0]; picks.push(q); }
  return {
    day,
    startLifetime: state.lifetimeCoins,
    list: picks.map((q, i) => ({ id: `${day}-${i}`, type: q.type, tier: q.tier, target: q.target, text: q.text(q.target), progress: 0, claimed: false, gems: [8, 12, 20][i], coins: Math.round(scale * [0.08, 0.15, 0.25][i]) })),
  };
}
let fmt = (n) => String(n);
export function setQuestFormatter(f) { fmt = f; }

export function quests() {
  if (!state.quests || state.quests.day !== today()) state.quests = makeQuests();
  const q = state.quests;
  for (const it of q.list) if (it.type === 'earn') it.progress = Math.min(it.target, Math.max(0, state.lifetimeCoins - q.startLifetime));
  return q;
}

export function questProgress(type, amount = 1, meta = {}) {
  const q = quests();
  let changed = false;
  for (const it of q.list) {
    if (it.type !== type || it.progress >= it.target) continue;
    if (type === 'tier' && (meta.tierIdx ?? -1) < it.tier) continue;
    it.progress = Math.min(it.target, it.progress + amount);
    changed = true;
    if (it.progress >= it.target) bus.emit('quest:done', it);
  }
  if (changed) { markDirty(); bus.emit('quests'); }
}

export function claimQuest(id) {
  const it = quests().list.find((x) => x.id === id);
  if (!it || it.claimed || it.progress < it.target) return false;
  it.claimed = true;
  addGems(it.gems);
  addCoins(it.coins);
  markDirty();
  bus.emit('quests');
  return it;
}
export const questsReady = () => quests().list.filter((it) => !it.claimed && it.progress >= it.target).length;
