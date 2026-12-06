// Game state and autosave to localStorage.
import { bus } from './events.js';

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
    Object.assign(state, fresh, data, { settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) } });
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

export function addCoins(n) {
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
