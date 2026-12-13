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
  return Math.round(Math.pow(1.7, Math.min(i, 20) - TIER_INDEX.Epic) * (1 + Math.max(0, i - 20) * 0.5)) * boostMult('gems');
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
export const relicMult = () => 1 + 0.1 * Object.keys(state.relics || {}).length;

// ---------------------------------------------------------------- boosts
export const BOOSTS = [
  { id: 'luck2', name: 'Luck Potion', icon: '🍀', kind: 'luck', mult: 2, mins: 10, gems: 15, text: '×2 luck for 10 minutes' },
  { id: 'coins2', name: 'Coin Potion', icon: '💰', kind: 'coins', mult: 2, mins: 10, gems: 15, text: '×2 coins from selling for 10 minutes' },
  { id: 'gems2', name: 'Gem Magnet', icon: '🧲', kind: 'gems', mult: 2, mins: 15, gems: 40, text: '×2 gems from finds for 15 minutes' },
  { id: 'luck5', name: 'Mega Luck Potion', icon: '🌟', kind: 'luck', mult: 5, mins: 5, gems: 60, text: '×5 luck for 5 minutes' },
  { id: 'luck25', name: 'Ultra Luck Elixir', icon: '🔮', kind: 'luck', mult: 25, mins: 3, gems: 250, text: '×25 luck for 3 minutes' },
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
