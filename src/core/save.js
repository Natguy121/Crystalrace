// Game state and autosave to localStorage.
import { bus } from './events.js';
import { PICKAXES } from '../data/pickaxes.js';
import { PETS } from '../data/pets.js';

const KEY = 'crystal-mine-save-v1';

// Phones and small screens start on Low so they load and run quickly.
const smallDevice = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || Math.min(window.screen?.width || 9999, window.screen?.height || 9999) < 700);
export const DEFAULT_SETTINGS = {
  quality: smallDevice ? 'low' : 'medium',
  reduceFlashing: false,
  fastRoll: false,
  sensitivity: 1,
  volume: 0.8,
  music: 0.5,
  autoSellBelow: -1, // tier index; ores of lower tiers are auto-sold (never Shiny/Rainbow)
  fov: 75,
};

function freshState() {
  return {
    version: 1,
    coins: 0,
    lifetimeCoins: 0,
    ownedPickaxes: ['rusty'],
    pickaxe: 'rusty',
    ownedPets: [],
    pet: null,
    inventory: {}, // key `${oreId}:${variant}` -> count
    discovered: {}, // oreId -> { count, firstAt, bestVariant }
    tiersSeen: {}, // tier name -> true (first-time full reveal)
    bestFind: null, // { oreId, variant }
    recentFinds: [], // { oreId, variant, luck, at }
    totalMined: 0,
    racesWon: 0,
    gems: 0,
    boosts: {},
    quests: null,
    chests: {}, // chest index -> time opened
    relics: {}, // relic index -> true
    rebirths: 0,
    purgedNewOres: true,
    purged50: true,
    purgedGear: true,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export const state = freshState();

export function loadGame() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    const fresh = freshState();
    Object.assign(state, fresh, { purgedNewOres: false, purged50: false, purgedGear: false }, data, { settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) } });
    purgeNewOres();
    return true;
  } catch (e) {
    console.warn('Save could not be loaded', e);
    return false;
  }
}

let dirty = false;
export function markDirty() { dirty = true; }

export function saveGame(quiet = false) {
  try {
    if (!quiet) state.savedAt = Math.max(Date.now(), (state.savedAt || 0) + 1); // never go backwards (a restored save can be stamped in the future)
    localStorage.setItem(KEY, JSON.stringify(state));
    dirty = false;
    if (!quiet) bus.emit('saved');
    return true;
  } catch (e) {
    return false;
  }
}

export function resetGame() {
  try { localStorage.removeItem(KEY); } catch (e) { /* storage unavailable */ }
  const keepSettings = { ...state.settings };
  Object.assign(state, freshState(), { settings: keepSettings });
  saveGame();
  bus.emit('state:reset');
}

export function startAutosave() {
  setInterval(() => { if (dirty) saveGame(); }, 4000);
  window.addEventListener('beforeunload', () => saveGame());
}

/** Rebirths multiply every coin you earn by ×5 each. */
export const rebirthCoinMult = () => Math.pow(5, state.rebirths || 0);
export function addCoins(n) {
  if (n > 0) n *= rebirthCoinMult() * (1 + 0.25 * ((state.upgrades || {}).coins || 0));
  state.coins += n;
  if (n > 0) state.lifetimeCoins += n;
  markDirty();
  bus.emit('coins', state.coins);
}

export function spendCoins(n) {
  if (state.coins < n) return false;
  state.coins -= n;
  markDirty();
  bus.emit('coins', state.coins);
  return true;
}

/** The 100 ores added later (ids 79+) were made rarer than every old ore, so
 *  anything found before that change is taken away once. */
export function purgeNewOres() {
  purge50();
  purgeGear();
  if (state.purgedNewOres) return;
  const isNew = (id) => Number(id) >= 79;
  for (const id of Object.keys(state.discovered || {})) if (isNew(id)) delete state.discovered[id];
  for (const k of Object.keys(state.inventory || {})) if (isNew(k.split(':')[0])) delete state.inventory[k];
  state.recentFinds = (state.recentFinds || []).filter((f) => !isNew(f.oreId));
  if (state.bestFind && isNew(state.bestFind.oreId)) state.bestFind = null;
  state.purgedNewOres = true;
}


export const COIN_CAP = 1e39; // 1DDc
/** One-time reset: take away every ore from #50 up and cap coins at 1DDc. */
export function purge50() {
  if (state.purged50) return;
  const isHigh = (id) => Number(id) >= 50;
  for (const id of Object.keys(state.discovered || {})) if (isHigh(id)) delete state.discovered[id];
  for (const k of Object.keys(state.inventory || {})) if (isHigh(k.split(':')[0])) delete state.inventory[k];
  state.recentFinds = (state.recentFinds || []).filter((f) => !isHigh(f.oreId));
  if (state.bestFind && isHigh(state.bestFind.oreId)) state.bestFind = null;
  state.coins = Math.min(state.coins || 0, COIN_CAP);
  state.lifetimeCoins = Math.min(state.lifetimeCoins || 0, COIN_CAP);
  state.purged50 = true;
}

/** One-time reset: keep only pickaxes and pets that cost 1DDc or less (gem pets stay). */
export function purgeGear() {
  if (state.purgedGear) return;
  const okPick = (id) => { const p = PICKAXES.find((x) => x.id === id); return p && p.price <= COIN_CAP; };
  const okPet = (id) => { const p = PETS.find((x) => x.id === id); return p && (p.gems > 0 || p.price <= COIN_CAP); };
  state.ownedPickaxes = (state.ownedPickaxes || []).filter(okPick);
  if (!state.ownedPickaxes.includes('rusty')) state.ownedPickaxes.unshift('rusty');
  if (!state.ownedPickaxes.includes(state.pickaxe)) {
    // Equip the best one still owned.
    state.pickaxe = state.ownedPickaxes.map((id) => PICKAXES.find((x) => x.id === id)).sort((a, b) => b.index - a.index)[0].id;
  }
  state.ownedPets = (state.ownedPets || []).filter(okPet);
  if (state.pet && !state.ownedPets.includes(state.pet)) {
    const best = state.ownedPets.map((id) => PETS.find((x) => x.id === id)).sort((a, b) => b.luck - a.luck)[0];
    state.pet = best ? best.id : null;
  }
  state.purgedGear = true;
}
