// HTML interface: HUD, prompts, the dice equation, reveal card, banners,
// recent finds, and the panels (inventory, collection book, shops, race
// leagues, settings, developer tools).
import * as THREE from 'three';
import { state, resetGame, markDirty, saveGame, addCoins, spendCoins } from '../core/save.js';
import { account, authMessage } from '../net/account.js';
import { rooms } from '../net/rooms.js';
import { UPGRADES, upgradeLevel, upgradeMult, upgradePrice, buyUpgrade, ITEMS, COSMETICS, buyCosmetic, rebirthLuck, rebirthNeed, canRebirth, BOOSTS, buyBoost, boostMult, activeBoosts, quests, claimQuest, questsReady, questProgress, spendGems, relicMult } from '../game/economy.js';
import { worldIndex, worldMult, worldOf, unlockedWorld, WORLDS } from '../data/worlds.js';
import { bus } from '../core/events.js';
import { formatBig, formatMult, parseBig } from '../core/bignum.js';
import { ORES, oreById } from '../data/ores.js';
import { TIERS, TIER_INDEX, tierOf } from '../data/tiers.js';
import { PICKAXES, pickaxeById } from '../data/pickaxes.js';
import { PETS, petById } from '../data/pets.js';
import { LEAGUES } from '../data/leagues.js';
import { QUALITY, QUALITY_ORDER } from '../gfx/quality.js';
import { audio } from '../audio/audio.js';
import { Preview } from './preview.js';
import { buildOreModel } from '../models/ores.js';
import { buildPickaxe } from '../models/pickaxes.js';
import { buildPet } from '../models/pets.js';
import { simulateRolls } from '../game/drops.js';
import { installApp, isInstalled } from './install.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

// A plain black material for undiscovered silhouettes in the book.
class THREE_BLACK extends THREE.MeshBasicMaterial { constructor() { super({ color: 0x0b0b0e }); } }

/** Animate a number from 0 to `target` on a log scale so it rolls through K, M, B, … */
function countUp(el, target, dur = 1) {
  if (!el) return;
  const t0 = performance.now();
  const lt = Math.log10(target + 1);
  const step = (now) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (now - t0) / (dur * 1000));
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = formatBig(k >= 1 ? target : Math.pow(10, lt * e) - 1);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export const avgLuck = (dice, power, pet) => Math.pow(3.5, dice) * power * pet * worldMult(worldIndex(state)) * boostMult('luck') * relicMult() * rebirthLuck() * upgradeMult('luck');

export class UI {
  constructor(root) {
    this.root = root;
    this.displayCoins = state.coins;
    this.panel = null;
    this.preview = null;
    this.thumbs = {};
    root.innerHTML = `
      <button class="menu-btn" id="menu-btn" aria-label="Menu and settings">☰</button>
      <div class="hud" id="hud">
        <div class="hud-coins"><div class="coin-icon"></div><div class="val" id="coins">0</div></div>
        <div class="hud-gems"><span>💎</span><b id="gems">0</b><span id="hud-boosts"></span><span id="hud-quests"></span></div>
        <div class="hud-rows">
          <div class="hud-row"><span>Pickaxe</span><b id="h-pick"></b></div>
          <div class="hud-row"><span>Pet</span><b id="h-pet"></b></div>
          <div class="hud-row"><span>World</span><b id="h-world"></b></div>
          <div class="hud-row"><span>Average luck</span><b id="h-luck"></b></div>
          <div class="hud-row" id="h-rb-row" style="display:none"><span>Rebirths</span><b id="h-rb"></b></div>
          <div class="hud-row"><span>Best find</span><b id="h-best"></b></div>
        </div>
      </div>
      <div class="crosshair" id="cross"><div class="ring"></div></div>
      <div class="hit-pips" id="pips"></div>
      <div class="prompt" id="prompt"></div>
      <div class="hint" id="hint">Hold <kbd>LMB</kbd> mine · <kbd>E</kbd> interact · <kbd>I</kbd> inventory · <kbd>B</kbd> book · <kbd>J</kbd> quests · <kbd>G</kbd> gems · <kbd>M</kbd> map · <kbd>Esc</kbd> menu</div>
      <div class="finds" id="finds"></div>
      <div class="toast-wrap" id="toasts"></div>
      <div id="banner-slot"></div>
      <div id="roll-slot"></div>
      <div id="card-slot"></div>
      <div id="race-slot"></div>
      <div id="fx-slot"></div>
      <div class="chat" id="chat" style="display:none;position:absolute;left:16px;bottom:70px;width:min(340px,70vw);font-size:13px;pointer-events:auto">
        <div id="chat-head" style="color:#ffd060;font-weight:bold;margin-bottom:4px;text-shadow:0 1px 2px #000"></div>
        <div id="chat-log" style="max-height:160px;overflow-y:auto;background:rgba(0,0,0,.45);border-radius:8px;padding:6px 8px;color:#fff;text-shadow:0 1px 2px #000"></div>
        <form id="chat-form" style="display:flex;gap:4px;margin-top:4px"><input id="chat-in" maxlength="140" placeholder="Press T to chat" autocomplete="off" style="flex:1;background:rgba(0,0,0,.55);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:6px;padding:5px 8px"><button class="btn" style="padding:4px 10px">Send</button></form>
      </div>
      <div id="panel-slot"></div>`;
    this.$ = (id) => root.querySelector('#' + id);
    this.coinsEl = this.$('coins');
    this.renderFinds();
    this.updateHUD();
    this.setupChat();
    const tickEco = () => {
      this.$('gems').textContent = formatBig(state.gems || 0);
      const fmtT = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
      this.$('hud-boosts').innerHTML = activeBoosts().map((b) => `<span class="boost-chip">${b.icon} ×${b.mult} ${fmtT(b.left)}</span>`).join('');
      const r = questsReady();
      this.$('hud-quests').innerHTML = r ? `<span class="boost-chip" style="background:#2a6a2a">📜 ${r} quest${r > 1 ? 's' : ''} ready</span>` : '';
    };
    tickEco();
    setInterval(tickEco, 1000);
    bus.on('gems', tickEco); bus.on('boosts', () => { tickEco(); this.updateHUD(); }); bus.on('quests', tickEco);
    bus.on('coins', () => {});
    bus.on('state:reset', () => { this.displayCoins = 0; this.thumbs = {}; this.updateHUD(); this.renderFinds(); });
  }

  // ------------------------------------------------------------ HUD
  updateHUD() {
    const pick = pickaxeById(state.pickaxe);
    const pet = state.pet ? petById(state.pet) : null;
    this.$('h-pick').textContent = `${pick.name} · ${pick.dice}d6 ${formatMult(pick.power)}`;
    this.$('h-pet').textContent = pet ? `${pet.name} ${formatMult(pet.luck)}` : 'None';
    const w = worldOf(worldIndex(state));
    this.$('h-world').textContent = `${w.number} · ${w.name} ${formatMult(w.mult)}`;
    this.$('h-luck').textContent = formatMult(avgLuck(pick.dice, pick.power, pet ? pet.luck : 1));
    const rb = state.rebirths || 0; this.$('h-rb-row').style.display = rb ? '' : 'none'; this.$('h-rb').textContent = `♻️ ${rb} (luck ×${formatBig(rebirthLuck())})`;
    if (state.bestFind) {
      const o = oreById(state.bestFind.oreId);
      const t = tierOf(o.tier);
      const v = state.bestFind.variant !== 'normal' ? state.bestFind.variant[0].toUpperCase() + state.bestFind.variant.slice(1) + ' ' : '';
      this.$('h-best').innerHTML = `<span style="color:${t.color === '#3a1458' ? t.accent : t.color}">${esc(v + o.name)}</span>`;
    } else this.$('h-best').textContent = '—';
  }

  tick(dt) {
    const target = state.coins;
    if (Math.abs(this.displayCoins - target) > Math.max(0.5, target * 1e-4)) {
      const a = Math.log10(this.displayCoins + 1), b = Math.log10(target + 1);
      const k = Math.min(1, dt * 5);
      this.displayCoins = Math.pow(10, a + (b - a) * k) - 1;
      if (Math.abs(b - a) < 0.0005) this.displayCoins = target;
    } else this.displayCoins = target;
    this.coinsEl.textContent = formatBig(Math.round(this.displayCoins));
    if (this.preview && this.preview.running) this.preview.update(dt);
  }

  bumpCoins() {
    this.coinsEl.classList.remove('bump');
    void this.coinsEl.offsetWidth;
    this.coinsEl.classList.add('bump');
  }

  setHudVisible(v) {
    for (const id of ['hud', 'cross', 'pips', 'hint', 'finds', 'menu-btn']) this.$(id).style.display = v ? '' : 'none';
    if (!v) this.setPrompt(null);
  }

  setPrompt(text) {
    const p = this.$('prompt');
    if (text) { p.innerHTML = text; p.classList.add('show'); } else p.classList.remove('show');
  }

  setCrosshair(target, hits = 0, maxHits = 4) {
    this.$('cross').classList.toggle('target', !!target);
    const pips = this.$('pips');
    if (!target) { pips.innerHTML = ''; return; }
    pips.innerHTML = Array.from({ length: maxHits }, (_, i) => `<i class="${i < hits ? 'on' : ''}"></i>`).join('');
  }

  toast(msg) {
    const t = h(`<div class="toast">${msg}</div>`);
    this.$('toasts').appendChild(t);
    setTimeout(() => t.remove(), 2700);
  }

  banner(ore, variant, luck) {
    const t = tierOf(ore.tier);
    const c = t.color === '#3a1458' ? t.accent : t.color;
    const v = variant !== 'normal' ? variant[0].toUpperCase() + variant.slice(1) + ' ' : '';
    const b = h(`<div class="banner" style="--c:${c}"><span class="srv">[SERVER]</span> You found <b>${esc(v + ore.name)}</b> · ${esc(ore.tier)} · 1 in ${formatBig(ore.rarity)} · luck ${formatMult(luck)}</div>`);
    const slot = this.$('banner-slot');
    slot.innerHTML = '';
    slot.appendChild(b);
    setTimeout(() => b.remove(), 6100);
  }

  renderFinds() {
    const el = this.$('finds');
    if (!state.recentFinds.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<h4>Recent finds</h4>' + state.recentFinds.slice(0, 5).map((f) => {
      const o = oreById(f.oreId);
      const t = tierOf(o.tier);
      const c = t.color === '#3a1458' ? t.accent : t.color;
      const v = f.variant !== 'normal' ? f.variant[0].toUpperCase() + f.variant.slice(1) + ' ' : '';
      return `<div class="find" style="--c:${c}"><b>${esc(v + o.name)}</b> <small>${esc(o.tier)} · 1 in ${formatBig(o.rarity)} · luck ${formatMult(f.luck)}</small></div>`;
    }).join('');
  }

  // ------------------------------------------------------ dice equation
  rollStart() {
    this.rollParts = [];
    this.$('roll-slot').innerHTML = '<div class="roll"><div class="eq" id="roll-eq"></div><div class="total" id="roll-total"></div><div id="roll-extra"></div><div class="skip">Click to skip</div></div>';
  }

  rollEvent(type, d) {
    const eq = this.$('roll-eq');
    if (!eq) return;
    const sep = () => (eq.children.length ? '<span> × </span>' : '');
    if (type === 'die') {
      eq.insertAdjacentHTML('beforeend', `${sep()}<span class="slam">${d.value}</span>`);
      this.$('roll-total').innerHTML = `<span class="slam">= ${formatMult(d.product)}</span>`;
    } else if (type === 'pick') {
      eq.insertAdjacentHTML('beforeend', `${sep()}<span class="slam pick">${formatMult(d.power).slice(1)}</span>`);
      this.$('roll-total').innerHTML = `<span class="slam">= ${formatMult(d.product)}</span>`;
    } else if (type === 'pet') {
      eq.insertAdjacentHTML('beforeend', `${sep()}<span class="slam pet" style="font-size:1.25em">${formatMult(d.mult).slice(1)}</span>`);
      this.$('roll-total').innerHTML = `<span class="slam">= ${formatMult(d.product)}</span>`;
    } else if (type === 'total') {
      this.$('roll-total').innerHTML = `<span class="slam">Luck ${formatMult(d.luck)}</span>`;
    } else if (type === 'perfect') {
      this.$('roll-extra').innerHTML = '<div class="perfect">PERFECT ROLL</div>';
    }
  }

  rollEnd() { this.$('roll-slot').innerHTML = ''; }

  // ------------------------------------------------------- reveal card
  revealCard({ ore, variant, trait, luck, value, firstTier, skippable }) {
    const t = tierOf(ore.tier);
    const c = t.color === '#3a1458' ? t.accent : t.prismatic || t.shifting ? '#ffffff' : t.color;
    const vb = (variant.id !== 'normal' ? `<div class="variant ${variant.id}">${variant.name} ×${variant.mult}</div> ` : '')
      + (trait && trait.mult > 1 ? `<div class="variant" style="background:${trait.bg};color:#111">${trait.name} ×${trait.mult}</div>` : '');
    this.$('card-slot').innerHTML = `
      <div class="reveal-card" style="--c:${c}">
        <div class="tier">${esc(ore.tier)}${firstTier ? ' · first find of this tier' : ''}</div>
        <div class="name">${trait && trait.mult > 1 ? esc(trait.name) + ' ' : ''}${esc(ore.name)}</div>
        ${vb}
        <div class="stats">
          <div><small>Rarity</small><b>1 in ${formatBig(ore.rarity)}</b></div>
          <div><small>Your luck</small><b>${formatMult(luck)}</b></div>
          <div class="coins"><small>Value</small><b id="rc-val">0</b></div>
        </div>
        <div class="cont">${skippable ? 'Click to continue' : ''}</div>
      </div>`;
    // The coin value counts up through the suffixes.
    countUp(this.$('rc-val'), value, 1.1);
  }

  hideRevealCard() { this.$('card-slot').innerHTML = ''; }

  skipNote(text) {
    let el = this.$('skipnote');
    if (!text) { if (el) el.remove(); return; }
    if (!el) { el = h('<div class="skipnote" id="skipnote"></div>'); this.$('fx-slot').appendChild(el); }
    el.textContent = text;
  }

  letterbox(on) { this.$('fx-slot').classList.toggle('letterbox', on); }

  // ------------------------------------------------------------ panels
  openPanel(name, opts = {}) {
    this.closePanel(true);
    audio.ui('open');
    this.panelName = name;
    const slot = this.$('panel-slot');
    const ov = h(`<div class="overlay"><div class="panel" role="dialog" aria-label="${esc(opts.title || name)}"><header><h2>${esc(opts.title || name)}</h2><span class="coins-mini" id="p-coins">${formatBig(state.coins)}</span><button class="close" id="p-close" aria-label="Close">✕</button></header><div class="body" id="p-body"></div></div></div>`);
    slot.appendChild(ov);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) this.closePanel(); });
    ov.querySelector('#p-close').addEventListener('click', () => this.closePanel());
    this.panel = ov;
    this.body = ov.querySelector('#p-body');
    const fn = {
      inventory: () => this.renderInventory(),
      book: () => this.renderBook(),
      pickaxes: () => this.renderPickShop(),
      pets: () => this.renderPetShop(),
      race: () => this.renderRace(),
      gamble: () => this.renderGamble(),
      leaderboard: () => this.renderLeaderboard(),
      gemshop: () => this.renderGemShop(),
      quests: () => this.renderQuests(),
      worlds: () => this.renderWorlds(),
      map: () => this.renderMap(),
      rebirth: () => this.renderRebirth(),
      rooms: () => this.renderRooms(),
      settings: () => this.renderSettings(),
      dev: () => this.renderDev(),
      results: () => this.renderResults(opts.results),
    }[name];
    fn();
    bus.emit('panel', name);
  }

  setupChat() {
    const box = this.$('chat'), log = this.$('chat-log'), form = this.$('chat-form'), inp = this.$('chat-in'), head = this.$('chat-head');
    const draw = () => {
      box.style.display = rooms.room ? 'block' : 'none';
      if (!rooms.room) return;
      head.textContent = rooms.isPublic ? `🌐 Public server · ${rooms.players.size + 1} online` : `🔒 ${rooms.room.name} · code ${rooms.room.id} · ${rooms.players.size + 1} online`;
      log.innerHTML = rooms.chat.map((m) => m.system ? `<div style="color:#9fd8ff"><i>${esc(m.system && !m.text.startsWith(m.name) ? m.name + ' ' + m.text : m.text)}</i></div>` : `<div><b style="color:#ffd060">${esc(m.name)}:</b> ${esc(m.text)}</div>`).join('');
      log.scrollTop = log.scrollHeight;
    };
    bus.on('rooms:chat', draw); bus.on('rooms:players', draw); bus.on('rooms:changed', draw);
    form.addEventListener('submit', (e) => { e.preventDefault(); const t = inp.value; inp.value = ''; inp.blur(); rooms.say(t).catch(() => this.toast('Message failed to send.')); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') inp.blur(); });
    // Phones: the chat is a small strip; tap it to open the full chat.
    const toggle = (e) => { if (!document.body.classList.contains('touch')) return; e.stopPropagation(); box.classList.toggle('open'); if (box.classList.contains('open')) log.scrollTop = log.scrollHeight; };
    head.addEventListener('click', toggle);
    log.addEventListener('click', (e) => { if (!box.classList.contains('open')) toggle(e); });
    // Phones: tap the coins box to show or hide the stats.
    this.$('hud').addEventListener('click', (e) => { if (document.body.classList.contains('touch')) { e.stopPropagation(); this.$('hud').classList.toggle('expanded'); } });
  }

  focusChat() { const i = this.$('chat-in'); if (i) setTimeout(() => i.focus(), 0); }

  renderRooms() {
    const b = this.body;
    if (!account.user) {
      b.innerHTML = `<p>Sign in to go online. You'll join the public server automatically and can make private servers for your friends.</p><div class="acct" id="acct-rooms"></div>`;
      this.renderAccount(b.querySelector('#acct-rooms'));
      return;
    }
    if (!this.roomsHook) this.roomsHook = bus.on('rooms:players', () => { if (this.panelName === 'rooms') this.renderRooms(); });
    if (!this.roomsHook2) this.roomsHook2 = bus.on('rooms:changed', () => { if (this.panelName === 'rooms') this.renderRooms(); });
    const r = rooms.room;
    const list = [...rooms.players.values()];
    const who = `<div style="text-align:left;margin:8px 0 12px;max-height:150px;overflow-y:auto"><b>Online here (${r ? list.length + 1 : 0})</b><div>• ${esc(account.user.name)} (you)</div>${list.map((p) => `<div>• ${esc(p.name)} <span style="color:var(--muted)">· World ${(p.world ?? 0) + 1}</span></div>`).join('')}</div>`;
    const msg = '<div id="r-msg" style="color:#ff8080;margin-top:8px"></div>';
    if (!r) {
      b.innerHTML = `<p style="color:var(--muted)">Connecting to the public server…</p>${msg}`;
      return;
    }
    const go = async (fn) => { const m = b.querySelector('#r-msg'); if (m) m.textContent = ''; try { await fn(); } catch (e) { console.warn(e); const m2 = this.body.querySelector('#r-msg'); if (m2) m2.textContent = e.message && e.message.length < 80 ? e.message : 'Couldn\u2019t connect. Check the Firestore rules.'; } };
    if (rooms.isPublic) {
      b.innerHTML = `<div>
        <div style="display:flex;align-items:center;gap:8px"><span style="width:10px;height:10px;border-radius:50%;background:#40ff80;box-shadow:0 0 8px #40ff80"></span><b>You're on the Public server</b></div>
        <div style="color:var(--muted);font-size:13px;margin-top:4px">Everyone who's signed in plays here together. Players in the same world see each other. Press <kbd>T</kbd> to chat.</div>
        ${who}
        <div style="display:grid;gap:12px;border-top:1px solid rgba(255,255,255,.1);padding-top:12px">
          <div><b>🔒 Make a private server</b><div style="color:var(--muted);font-size:12px">Only people with the code can join.</div><div style="display:flex;gap:6px;margin-top:6px"><input id="r-name" maxlength="30" placeholder="Server name"><button class="btn" id="r-create">Create</button></div></div>
          <div><b>Join a private server</b><div style="display:flex;gap:6px;margin-top:6px"><input id="r-code" maxlength="6" placeholder="CODE" style="text-transform:uppercase;width:120px"><button class="btn" id="r-join">Join</button></div></div>
        </div>${msg}</div>`;
      b.querySelector('#r-create').addEventListener('click', () => go(() => rooms.create(b.querySelector('#r-name').value)));
      b.querySelector('#r-join').addEventListener('click', () => go(() => rooms.join(b.querySelector('#r-code').value).catch(async (e) => { if (!rooms.room) await rooms.joinPublic(); throw e; })));
      return;
    }
    b.innerHTML = `<div style="text-align:center">
      <div style="color:var(--muted)">🔒 Private server</div><h3 style="margin:4px 0">${esc(r.name)}</h3>
      <div style="font-size:30px;letter-spacing:6px;font-weight:bold;color:#ffd060;margin:6px 0">${r.id}</div>
      <div style="color:var(--muted);margin-bottom:6px">Share this code with friends so they can join.</div>
      ${who}
      <button class="btn-ghost" id="r-copy">Copy code</button> <button class="btn" id="r-public">Back to Public server</button>${msg}</div>`;
    b.querySelector('#r-copy').addEventListener('click', () => { navigator.clipboard?.writeText(r.id); this.toast('Code copied'); });
    b.querySelector('#r-public').addEventListener('click', () => go(() => rooms.backToPublic()));
  }

  renderMap() {
    const d = this.mapProvider?.();
    if (!d) return;
    const { image, player } = d;
    const W = image.canvas.width, H = image.canvas.height;
    this.body.innerHTML = `<p style="margin:0 0 8px;color:var(--muted)">Treasure chests 🎁 refill every 15 minutes. Relics ✦ give +10% luck each, forever (${d.relicCount} / ${d.relics.length} found).</p>
      <div style="position:relative;width:100%;max-width:${W * 3}px;margin:auto"><canvas id="map-cv" width="${W * 3}" height="${H * 3}" style="display:block;margin:auto;max-width:100%;max-height:58vh;border-radius:10px;image-rendering:pixelated"></canvas></div>`;
    const cv = this.body.querySelector('#map-cv');
    const draw = () => {
      if (!cv.isConnected) return;
      const c = cv.getContext('2d');
      c.imageSmoothingEnabled = false;
      c.drawImage(image.canvas, 0, 0, W * 3, H * 3);
      const P = (x, z) => [((x - image.x0) / image.step) * 3, ((z - image.z0) / image.step) * 3];
      c.font = 'bold 15px sans-serif'; c.textAlign = 'center';
      for (const a of d.areas) { const [x, y] = P(a.x, a.z); c.fillStyle = 'rgba(255,240,200,0.9)'; c.fillText(a.name, x, y); }
      for (const s of d.stations) { const [x, y] = P(s.x, s.z); c.fillStyle = '#ffc860'; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); }
      c.font = '18px sans-serif';
      for (const ch of d.chests) { const [x, y] = P(ch.x, ch.z); c.globalAlpha = ch.open ? 0.35 : 1; c.fillText('🎁', x, y + 6); }
      c.globalAlpha = 1;
      for (const m of d.marks || []) { const [x, y] = P(m.x, m.z); c.fillText(m.icon, x, y + 6); }
      for (const r of d.relics) { if (r.taken) continue; const [x, y] = P(r.x, r.z); c.fillStyle = '#d0a0ff'; c.fillText('✦', x, y + 6); }
      const [px, py] = P(player.x, player.z);
      c.save(); c.translate(px, py); c.rotate(-d.yaw); c.fillStyle = '#40ff90'; c.beginPath(); c.moveTo(0, -10); c.lineTo(7, 8); c.lineTo(-7, 8); c.closePath(); c.fill(); c.restore();
    };
    draw();
  }

  renderRebirth() {
    const n = state.rebirths || 0, need = rebirthNeed(), ok = canRebirth();
    this.body.innerHTML = `<div style="text-align:center">
      <div style="font-size:54px">♻️</div>
      <h3 style="margin:4px 0">Rebirth ${n + 1}</h3>
      <p style="color:var(--muted);margin:0 0 12px">You have rebirthed <b>${n}</b> time${n === 1 ? '' : 's'}. Right now: luck <b>×${formatBig(rebirthLuck())}</b>, coins <b>×${formatBig(Math.pow(5, n))}</b>.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:left;margin-bottom:12px">
        <div class="card" style="padding:10px"><b style="color:#7dffa8">You get, forever</b><br>🍀 Luck <b>×${formatBig(rebirthLuck() * 10)}</b> (×10 more)<br>🪙 Coins <b>×${formatBig(Math.pow(5, n + 1))}</b> (×5 more)<br>💎 <b>+${500 * (n + 1)}</b> gems now</div>
        <div class="card" style="padding:10px"><b style="color:#ff8a8a">You lose</b><br>Your coins<br>Your pickaxes (back to Rusty)<br>Unsold ores in your bag<br><small style="color:var(--muted)">Pets, gems, relics, the Collection Book and races are kept.</small></div>
      </div>
      <p>Needs the <b>${esc(need.name)}</b> pickaxe (or better).</p>
      <button class="btn" id="do-rebirth" ${ok ? '' : 'disabled'} style="font-size:18px;padding:12px 28px">${ok ? '♻️ REBIRTH!' : '🔒 Not yet'}</button>
    </div>`;
    this.body.querySelector('#do-rebirth')?.addEventListener('click', (e) => {
      if (!ok) return;
      if (e.currentTarget.dataset.sure !== '1') { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = 'Click again to confirm'; return; }
      bus.emit('rebirth');
    });
  }

  renderWorlds() {
    const un = unlockedWorld(state);
    const cur = worldIndex(state);
    const hex = (n) => '#' + n.toString(16).padStart(6, '0');
    this.body.innerHTML = `<p style="color:var(--muted);margin:0 0 10px">Every 3 pickaxes unlocks a new world. Higher worlds give more luck, and you can go back to any world you've unlocked.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">${WORLDS.map((w, i) => {
        const locked = i > un;
        const need = PICKAXES[i * 3];
        return `<button class="item ${i === cur ? 'sel' : ''} ${locked ? 'locked' : ''}" data-w="${i}" ${locked ? 'disabled' : ''} style="display:flex;flex-direction:column;align-items:flex-start;gap:3px;text-align:left;padding:12px;background:linear-gradient(160deg, ${hex(w.hemi)}55, ${hex(w.fog)});border:2px solid ${i === cur ? '#ffd060' : hex(w.lantern) + '88'}">
          <div style="font-size:30px">${locked ? '🔒' : w.icon}</div>
          <div style="font-weight:bold;color:#fff">World ${i + 1}: ${esc(w.name)}</div>
          <div style="color:#ffd060">Luck ${formatMult(worldMult(i))}</div>
          <div style="color:var(--muted);font-size:12px">${i === cur ? 'You are here' : locked ? `Needs ${esc(need ? need.name : '?')} pickaxe` : 'Click to travel'}</div></button>`;
      }).join('')}</div>`;
    this.body.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.w;
      if (i > un || i === cur) return;
      bus.emit('world:set', i);
      this.renderWorlds();
    }));
  }

  renderGemShop(tab = this.gemTab || 'boosts') {
    this.gemTab = tab;
    const b = this.body, gems = state.gems || 0;
    const card = (inner) => `<div class="item" style="display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:10px">${inner}</div>`;
    const buy = (attr, id, price, extra = '') => `<button class="btn" ${attr}="${id}" ${gems >= price ? '' : 'disabled'} style="margin-top:4px" ${extra}>💎 ${formatBig(price)}</button>`;
    const TABS = [['boosts', '🧪 Potions'], ['upgrades', '⬆️ Upgrades'], ['items', '🎁 Items'], ['pets', '🐾 Pets'], ['style', '✨ Style']];
    let body = '';
    if (tab === 'boosts') body = BOOSTS.map((x) => card(`<div style="font-size:26px">${x.icon}</div><b style="color:#fff">${esc(x.name)}</b><span style="color:var(--muted);font-size:12px">${esc(x.text)}</span>${buy('data-boost', x.id, x.gems)}`)).join('');
    else if (tab === 'upgrades') body = UPGRADES.map((u) => { const l = upgradeLevel(u.id), maxed = l >= u.max; return card(`<div style="font-size:26px">${u.icon}</div><b style="color:#fff">${esc(u.name)} <small style="color:#ffd76a">Lv ${l}/${u.max}</small></b><span style="color:var(--muted);font-size:12px">${esc(u.text(l))}</span><div class="progress" style="width:100%;margin:2px 0"><span style="width:${(l / u.max) * 100}%"></span></div>${maxed ? '<span style="color:#7fe08a">MAXED</span>' : buy('data-up', u.id, upgradePrice(u))}`); }).join('');
    else if (tab === 'items') body = ITEMS.map((x) => card(`<div style="font-size:26px">${x.icon}</div><b style="color:#fff">${esc(x.name)}</b><span style="color:var(--muted);font-size:12px">${esc(x.text)}</span>${buy('data-item', x.id, x.gems)}`)).join('');
    else if (tab === 'pets') body = PETS.filter((p) => p.gems).map((p) => { const own = state.ownedPets.includes(p.id); return card(`<b style="color:#fff">${esc(p.name)}</b><span style="color:var(--muted);font-size:12px">${formatMult(p.luck)} luck · ${p.speed} km/h · ${esc(p.abilityText)}</span>${own ? '<span style="color:#7fe08a">Owned</span>' : buy('data-pet', p.id, p.gems)}`); }).join('');
    else body = COSMETICS.map((c) => { const own = (state.cosmetics || ['cyan']).includes(c.id), on = (state.footprint || 'cyan') === c.id; const col = c.color ? `rgb(${c.color.map((v) => Math.min(255, v * 100)).join(',')})` : 'linear-gradient(90deg,red,orange,yellow,lime,cyan,blue,violet)'; return card(`<div style="width:34px;height:34px;border-radius:50%;background:${col}"></div><b style="color:#fff">${esc(c.name)}</b>${on ? '<span style="color:#7fe08a">Wearing</span>' : own ? `<button class="btn-ghost" data-cos="${c.id}">Wear</button>` : buy('data-cos', c.id, c.gems)}`); }).join('');
    b.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><span style="color:var(--muted)">Earn gems from Epic+ finds, chests, races, quests and rebirths.</span><b style="font-size:20px;color:#6fe8ff">💎 ${formatBig(gems)}</b></div>
      <div class="btn-row" style="justify-content:center;margin-bottom:10px;flex-wrap:wrap">${TABS.map(([k, l]) => `<button class="${k === tab ? 'btn' : 'btn-ghost'}" data-tab="${k}">${l}</button>`).join('')}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px">${body}</div>`;
    const re = () => this.renderGemShop(tab);
    b.querySelectorAll('[data-tab]').forEach((x) => x.addEventListener('click', () => { audio.ui('click'); this.renderGemShop(x.dataset.tab); }));
    b.querySelectorAll('[data-boost]').forEach((x) => x.addEventListener('click', () => {
      if (buyBoost(x.dataset.boost)) { audio.ui('buy'); const d = BOOSTS.find((y) => y.id === x.dataset.boost); this.toast(`${d.icon} <b>${d.name}</b> active!`); } else audio.ui('deny');
      re();
    }));
    b.querySelectorAll('[data-up]').forEach((x) => x.addEventListener('click', () => {
      if (buyUpgrade(x.dataset.up)) { audio.ui('buy'); const u = UPGRADES.find((y) => y.id === x.dataset.up); this.toast(`${u.icon} <b>${u.name}</b> is now level ${upgradeLevel(u.id)}!`); this.updateHUD(); } else audio.ui('deny');
      re();
    }));
    b.querySelectorAll('[data-item]').forEach((x) => x.addEventListener('click', () => { bus.emit('gemshop:item', x.dataset.item); re(); }));
    b.querySelectorAll('[data-cos]').forEach((x) => x.addEventListener('click', () => { if (buyCosmetic(x.dataset.cos)) audio.ui('buy'); else audio.ui('deny'); re(); }));
    b.querySelectorAll('[data-pet]').forEach((x) => x.addEventListener('click', () => { bus.emit('buy:pet', x.dataset.pet); re(); }));
  }

  renderQuests() {
    const b = this.body;
    const q = quests();
    const msLeft = new Date(new Date().toDateString()).getTime() + 86400000 - Date.now();
    b.innerHTML = `<p style="color:var(--muted);margin:0 0 10px">Three new quests every day. New quests in ${Math.floor(msLeft / 3600000)}h ${Math.floor((msLeft % 3600000) / 60000)}m.</p>
      <div style="display:grid;gap:10px">${q.list.map((it) => { const done = it.progress >= it.target; const pct = Math.round((it.progress / it.target) * 100); return `<div class="item" style="display:block;padding:12px;${it.claimed ? 'opacity:.55' : ''}">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="color:#fff">${esc(it.text)}</b>
        ${it.claimed ? '<span style="color:#7fe08a">Claimed ✓</span>' : done ? `<button class="btn" data-claim="${it.id}">Claim</button>` : `<span style="color:var(--muted)">${formatBig(it.progress)} / ${formatBig(it.target)}</span>`}</div>
        <div class="progress" style="margin:8px 0 6px"><span style="width:${pct}%"></span></div>
        <small style="color:var(--muted)">Reward: <b style="color:#6fe8ff">💎 ${it.gems}</b> + <b class="gold">${formatBig(it.coins)}</b> coins</small></div>`; }).join('')}</div>`;
    b.querySelectorAll('[data-claim]').forEach((x) => x.addEventListener('click', () => {
      const it = claimQuest(x.dataset.claim);
      if (it) { audio.coins(10); this.toast(`Quest reward: <b style="color:#6fe8ff">+${it.gems} 💎</b> and <b class="gold">+${formatBig(it.coins)}</b>`); }
      this.renderQuests();
    }));
    if (!this.questHook) this.questHook = bus.on('quests', () => { if (this.panelName === 'quests') this.renderQuests(); });
  }

  renderLeaderboard(field = 'lifetimeCoins') {
    const TABS = [['lifetimeCoins', 'Total earned'], ['coins', 'Coins now'], ['racesWon', 'Races won']];
    this.body.innerHTML = `<div class="btn-row" style="justify-content:center;margin-bottom:10px">${TABS.map(([f, l]) => `<button class="${f === field ? 'btn' : 'btn-ghost'}" data-f="${f}">${l}</button>`).join('')}</div><div id="lb-list" style="color:var(--muted);text-align:center">Loading…</div>`;
    this.body.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => this.renderLeaderboard(b.dataset.f)));
    const list = this.body.querySelector('#lb-list');
    const body = this.body;
    account.leaderboard(field).then((rows) => {
      if (this.body !== body) return;
      if (!rows.length) { list.textContent = 'No players yet.'; return; }
      const me = account.user?.uid;
      list.innerHTML = `<table style="width:100%;border-collapse:collapse;text-align:left">${rows.map((r, i) => `<tr style="${r.uid === me ? 'background:rgba(255,200,80,.18);' : ''}border-bottom:1px solid rgba(255,255,255,.08)"><td style="padding:6px;width:40px">${['🥇', '🥈', '🥉'][i] || i + 1}</td><td style="padding:6px;color:#fff">${esc(r.name || '?')}</td><td style="padding:6px;text-align:right;color:#ffd060">${field === 'racesWon' ? (r.racesWon || 0) : formatBig(r[field] || 0)}</td></tr>`).join('')}</table>${me ? '' : '<p style="margin-top:10px">Sign in from the Menu to appear here.</p>'}`;
    }).catch((e) => { console.warn(e); if (this.body === body) list.textContent = 'Couldn\u2019t load the leaderboard. Check your connection (and the Firestore rules).'; });
  }

  renderGamble() {
    const SYM = ['🍒', '🍋', '🔔', '💎', '7️⃣'];
    const W = [34, 28, 20, 12, 6];
    const pick = () => { let r = Math.random() * 100; for (let i = 0; i < 5; i++) { if ((r -= W[i]) < 0) return i; } return 0; };
    this.body.innerHTML = `<div style="text-align:center">
      <div id="g-reels" style="font-size:56px;letter-spacing:18px;margin:12px 0;padding:12px;background:#120a0a;border:3px solid #ffc040;border-radius:12px">🍒🔔💎</div>
      <div id="g-msg" style="min-height:24px;margin-bottom:10px;color:var(--muted)">Pay: two match ×1.5 · three match ×5 · three 💎 ×10 · three 7️⃣ ×25</div>
      <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;margin-bottom:10px">
        ${[['10%', 0.1], ['25%', 0.25], ['50%', 0.5], ['All', 1]].map(([l, f]) => `<button class="btn" data-f="${f}">${l}</button>`).join('')}
      </div>
      <div style="display:flex;gap:6px;justify-content:center"><input id="g-bet" style="width:160px" placeholder="Bet amount"><button class="btn" id="g-spin">🎰 Spin</button></div></div>`;
    const bet = this.body.querySelector('#g-bet');
    const msg = this.body.querySelector('#g-msg');
    const reels = this.body.querySelector('#g-reels');
    const spinBtn = this.body.querySelector('#g-spin');
    bet.value = formatBig(Math.floor(state.coins * 0.1));
    this.body.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { bet.value = formatBig(Math.floor(state.coins * +b.dataset.f)); }));
    spinBtn.addEventListener('click', () => {
      if (!this.spinning) questProgress('gamble', 1);
      if (this.spinning) return;
      let amt = Math.floor(parseBig(bet.value) || 0);
      if (!(amt > 0)) { msg.textContent = 'Enter a bet.'; return; }
      if (!spendCoins(amt)) { msg.textContent = 'Not enough coins.'; return; }
      this.spinning = true; spinBtn.disabled = true;
      this.panel.querySelector('#p-coins').textContent = formatBig(state.coins);
      const res = [pick(), pick(), pick()];
      let n = 0;
      const iv = setInterval(() => {
        n++;
        const stop = Math.floor(n / 8);
        reels.textContent = res.map((r, i) => (i < stop ? SYM[r] : SYM[(Math.random() * 5) | 0])).join('');
        audio.ui('open');
        if (n >= 24) {
          clearInterval(iv);
          reels.textContent = res.map((r) => SYM[r]).join('');
          let mult = 0;
          if (res[0] === res[1] && res[1] === res[2]) mult = res[0] === 4 ? 25 : res[0] === 3 ? 10 : 5;
          else if (res[0] === res[1] || res[1] === res[2] || res[0] === res[2]) mult = 1.5;
          if (mult) { const win = Math.floor(amt * mult); addCoins(win); msg.innerHTML = `<b style="color:#ffd060">You win ${formatBig(win)}! (×${mult})</b>`; }
          else msg.textContent = `You lost ${formatBig(amt)}.`;
          this.panel && (this.panel.querySelector('#p-coins').textContent = formatBig(state.coins));
          this.spinning = false; spinBtn.disabled = false;
        }
      }, 70);
    });
  }

  refreshPanel() {
    if (!this.panel) return;
    this.panel.querySelector('#p-coins').textContent = formatBig(state.coins);
    const name = this.panelName;
    const keep = this.selected;
    if (name === 'inventory') this.renderInventory();
    else if (name === 'pickaxes') this.renderPickShop(keep);
    else if (name === 'pets') this.renderPetShop(keep);
    else if (name === 'race') this.renderRace();
  }

  closePanel(silent = false) {
    if (!this.panel) return;
    if (this.preview) this.preview.stop();
    this.panel.remove();
    this.panel = null;
    const name = this.panelName;
    this.panelName = null;
    if (!silent) { audio.ui('close'); bus.emit('panel:closed', name); }
  }

  get isOpen() { return !!this.panel; }

  ensurePreview() {
    if (!this.preview) this.preview = new Preview();
    return this.preview;
  }

  // --------------------------------------------------------- inventory
  renderInventory() {
    const rows = Object.entries(state.inventory).filter(([, n]) => n > 0).map(([k, n]) => {
      const [id, variant] = k.split(':');
      const ore = oreById(+id);
      const mult = variant === 'rainbow' ? 15 : variant === 'shiny' ? 3 : 1;
      return { key: k, ore, variant, n, each: ore.sell * mult };
    }).sort((a, b) => b.each - a.each);
    const total = rows.reduce((s, r) => s + r.each * r.n, 0);
    const normalTotal = rows.filter((r) => r.variant === 'normal').reduce((s, r) => s + r.each * r.n, 0);
    const tierOpts = ['<option value="-1">Off</option>', ...TIERS.map((t, i) => `<option value="${i}" ${state.settings.autoSellBelow === i ? 'selected' : ''}>Below ${esc(t.name)}</option>`)].join('');
    this.body.innerHTML = `
      <div class="inv-tools">
        <button class="btn" id="sell-all" ${normalTotal ? '' : 'disabled'}>Sell all for ${formatBig(normalTotal)}</button>
        <label>Auto-sell <select id="auto">${tierOpts}</select></label>
        <span style="color:var(--muted);font-size:13px">Shiny and Rainbow ores are never auto-sold; Sell all keeps them too.</span>
      </div>
      ${rows.length ? `<div class="scroll"><table class="stack">
        <thead><tr><th>Ore</th><th class="num">Count</th><th class="num">Each</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${rows.map((r) => {
          const t = tierOf(r.ore.tier);
          const c = t.color === '#3a1458' ? t.accent : t.color;
          const vb = r.variant !== 'normal' ? ` <span class="variant-chip" style="font:700 12px var(--num);padding:2px 7px;border-radius:999px;background:${r.variant === 'rainbow' ? 'linear-gradient(90deg,#ff5c5c,#ffd84a,#5cff8a,#5cc8ff,#c45cff)' : '#ffd34d'};color:#1a1000">${r.variant === 'rainbow' ? 'Rainbow' : 'Shiny'}</span>` : '';
          return `<tr><td><span class="tierdot" style="--c:${c}"></span>${esc(r.ore.name)}${vb}<br><small style="color:var(--muted)">${esc(r.ore.tier)}</small></td>
            <td class="num">${formatBig(r.n)}</td><td class="num">${formatBig(r.each)}</td><td class="num">${formatBig(r.each * r.n)}</td>
            <td style="text-align:right;white-space:nowrap"><button class="btn-ghost" data-one="${r.key}">Sell one</button> <button class="btn-ghost" data-all="${r.key}">Sell ${formatBig(r.n)}</button></td></tr>`;
        }).join('')}</tbody></table></div>
        <p style="color:var(--muted);text-align:right">Inventory value: <b style="color:var(--brass)">${formatBig(total)}</b></p>` : '<div class="empty">Your bag is empty. Mine a crystal to find ore.</div>'}`;
    this.body.querySelector('#sell-all')?.addEventListener('click', () => bus.emit('sell:all'));
    this.body.querySelector('#auto').addEventListener('change', (e) => { state.settings.autoSellBelow = +e.target.value; markDirty(); bus.emit('autosell:changed'); this.renderInventory(); });
    this.body.querySelectorAll('[data-one]').forEach((b) => b.addEventListener('click', () => bus.emit('sell', { key: b.dataset.one, n: 1 })));
    this.body.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => bus.emit('sell', { key: b.dataset.all, n: Infinity })));
  }

  // -------------------------------------------------------------- book
  renderBook(selId) {
    const found = Object.keys(state.discovered).length;
    this.body.innerHTML = `
      <div class="book">
        <div>
          <div style="display:flex;justify-content:space-between;margin-bottom:6px"><b>Discovered ${found} / ${ORES.length}</b><span style="color:var(--muted)">${TIERS.filter((t) => state.tiersSeen[t.name]).length} / ${TIERS.length} tiers</span></div>
          <div class="progress" style="margin-bottom:12px"><span style="width:${(found / ORES.length) * 100}%"></span></div>
          <div class="book-grid" id="bgrid"></div>
        </div>
        <div class="preview" id="bdetail"></div>
      </div>`;
    const grid = this.body.querySelector('#bgrid');
    const prev = this.ensurePreview();
    grid.innerHTML = [...ORES].sort((a, b) => TIER_INDEX[a.tier] - TIER_INDEX[b.tier] || a.rarity - b.rarity).map((o) => {
      const d = state.discovered[o.id];
      const t = tierOf(o.tier);
      const c = t.color === '#3a1458' ? t.accent : t.color;
      return `<button class="cell ${d ? 'found' : ''}" data-id="${o.id}" style="--c:${c}" aria-label="${d ? esc(o.name) : 'Undiscovered ore ' + o.bookNo}"><span class="no">${o.bookNo}</span></button>`;
    }).join('');
    // Thumbnails are rendered lazily, a few per frame.
    const cells = [...grid.querySelectorAll('.cell')];
    let i = 0;
    const step = () => {
      if (!this.panel || this.panelName !== 'book') return;
      for (let k = 0; k < 4 && i < cells.length; k++, i++) {
        const id = +cells[i].dataset.id;
        const d = !!state.discovered[id];
        const key = id + (d ? 'f' : 's');
        if (!this.thumbs[key]) {
          try { this.thumbs[key] = prev.snapshot({ ...buildOreModel(oreById(id), 'normal', { transmission: false }) }, 112, !d); } catch (e) { this.thumbs[key] = ''; }
        }
        if (this.thumbs[key]) cells[i].insertAdjacentHTML('afterbegin', `<img alt="" src="${this.thumbs[key]}">`);
      }
      if (i < cells.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    cells.forEach((c) => c.addEventListener('click', () => this.bookDetail(+c.dataset.id)));
    this.bookDetail(selId || +(Object.keys(state.discovered).sort((a, b) => b - a)[0] || 1));
  }

  bookDetail(id) {
    this.body.querySelectorAll('.cell').forEach((c) => c.classList.toggle('sel', +c.dataset.id === id));
    const o = oreById(id);
    const d = state.discovered[id];
    const t = tierOf(o.tier);
    const c = t.color === '#3a1458' ? t.accent : t.color;
    const el = this.body.querySelector('#bdetail');
    el.innerHTML = `<div class="stage" id="bstage"></div>
      <h3 style="color:${d ? c : 'var(--muted)'}">${d ? esc(o.name) : 'Undiscovered'}</h3>
      <p class="look">#${o.bookNo} · ${esc(o.tier)}</p>
      <div class="statgrid">
        <div><small>Rarity</small><b>1 in ${formatBig(o.rarity)}</b></div>
        <div><small>Sell value</small><b>${d ? formatBig(o.sell) : '?'}</b></div>
        <div><small>Found</small><b>${d ? formatBig(d.count) : 0}</b></div>
      </div>
      ${d && d.bestVariant && d.bestVariant !== 'normal' ? `<p class="look">Best variant: ${d.bestVariant === 'rainbow' ? 'Rainbow' : 'Shiny'}</p>` : ''}`;
    const prev = this.ensurePreview();
    prev.mount(el.querySelector('#bstage'));
    if (d) {
      const m = buildOreModel(o, d.bestVariant || 'normal', { transmission: true });
      prev.show({ group: m.group, update: (tt) => m.update(tt), dispose: () => m.dispose(), fit: 1.1 });
    } else {
      const m = buildOreModel(o, 'normal', { transmission: false });
      m.group.traverse((x) => { if (x.isMesh) x.material = new THREE_BLACK(); if (x.isSprite) x.visible = false; });
      prev.show({ group: m.group, update: () => {}, dispose: () => {}, fit: 1.1 });
    }
  }

  // ----------------------------------------------------- pickaxe shop
  renderPickShop(sel) {
    this.selected = sel || this.selected && pickaxeById(this.selected) ? (sel || this.selected) : state.pickaxe;
    if (!pickaxeById(this.selected)) this.selected = state.pickaxe;
    const pet = state.pet ? petById(state.pet) : null;
    const pm = pet ? pet.luck : 1;
    this.body.innerHTML = `<div class="shop"><div class="shop-list" id="slist"></div><div class="preview" id="sdetail"></div></div>`;
    const list = this.body.querySelector('#slist');
    list.innerHTML = PICKAXES.map((p) => {
      const owned = state.ownedPickaxes.includes(p.id);
      const eq = state.pickaxe === p.id;
      const pr = eq ? '<span class="pr eq">Equipped</span>' : owned ? '<span class="pr own">Owned</span>' : `<span class="pr">${formatBig(p.price)}</span>`;
      return `<button class="item ${this.selected === p.id ? 'sel' : ''} ${!owned && state.coins < p.price ? 'locked' : ''}" data-id="${p.id}"><span class="nm">${esc(p.name)}</span><span class="sub">${p.dice} dice · ${formatMult(p.power)} power</span>${pr}</button>`;
    }).join('');
    list.querySelectorAll('.item').forEach((b) => b.addEventListener('click', () => { audio.ui('click'); this.renderPickShop(b.dataset.id); }));
    const p = pickaxeById(this.selected);
    const cur = pickaxeById(state.pickaxe);
    const owned = state.ownedPickaxes.includes(p.id);
    const newAvg = avgLuck(p.dice, p.power, pm), curAvg = avgLuck(cur.dice, cur.power, pm);
    const ratio = newAvg / curAvg;
    const d = this.body.querySelector('#sdetail');
    d.innerHTML = `<div class="stage" id="sstage"></div>
      <h3>${esc(p.name)}</h3><p class="look">${esc(p.look)}</p>
      <div class="statgrid">
        <div><small>Dice</small><b>${p.dice}d6</b></div>
        <div><small>Power</small><b>${formatMult(p.power)}</b></div>
        <div><small>Average luck</small><b>${formatMult(newAvg)}</b></div>
      </div>
      <p class="look">${p.id === cur.id ? 'This is your current pickaxe.' : `Luck vs your ${esc(cur.name)}: <b class="${ratio >= 1 ? 'better' : 'worse'}">${ratio >= 1 ? '×' + formatBig(ratio) + ' better' : '×' + formatBig(1 / ratio) + ' worse'}</b>. Max roll ${formatMult(Math.pow(6, p.dice) * p.power * pm)}.`}</p>
      <div class="btn-row" style="justify-content:flex-start">${owned
        ? (state.pickaxe === p.id ? '<button class="btn" disabled>Equipped</button>' : '<button class="btn" id="equip">Equip</button>')
        : `<button class="btn" id="buy" ${state.coins >= p.price ? '' : 'disabled'}>Buy for ${formatBig(p.price)}</button>${state.coins < p.price ? `<span style="color:var(--muted);align-self:center">Need ${formatBig(p.price - state.coins)} more</span>` : ''}`}</div>`;
    d.querySelector('#buy')?.addEventListener('click', () => bus.emit('buy:pickaxe', p.id));
    d.querySelector('#equip')?.addEventListener('click', () => bus.emit('equip:pickaxe', p.id));
    const prev = this.ensurePreview();
    prev.mount(d.querySelector('#sstage'));
    const model = buildPickaxe(p.id, { transmission: true });
    model.group.rotation.z = 0.5;
    prev.show({ group: model.group, update: (t, dt) => model.update(t, dt), fit: 0.9 });
  }

  // --------------------------------------------------------- pet shop
  renderPetShop(sel) {
    this.selected = sel && petById(sel) ? sel : this.selected && petById(this.selected) ? this.selected : state.pet || PETS[0].id;
    const pick = pickaxeById(state.pickaxe);
    this.body.innerHTML = `<div class="shop"><div class="shop-list" id="slist"></div><div class="preview" id="sdetail"></div></div>`;
    const list = this.body.querySelector('#slist');
    list.innerHTML = PETS.map((p) => {
      const owned = state.ownedPets.includes(p.id);
      const eq = state.pet === p.id;
      const pr = eq ? '<span class="pr eq">Equipped</span>' : owned ? '<span class="pr own">Owned</span>' : `<span class="pr">${p.gems ? '💎 ' + p.gems : formatBig(p.price)}</span>`;
      const afford = p.gems ? (state.gems || 0) >= p.gems : state.coins >= p.price;
      return `<button class="item ${this.selected === p.id ? 'sel' : ''} ${!owned && !afford ? 'locked' : ''}" data-id="${p.id}"><span class="nm">${esc(p.name)}</span><span class="sub">${formatMult(p.luck)} luck · ${p.speed} km/h</span>${pr}</button>`;
    }).join('');
    list.querySelectorAll('.item').forEach((b) => b.addEventListener('click', () => { audio.ui('click'); this.renderPetShop(b.dataset.id); }));
    const p = petById(this.selected);
    const cur = state.pet ? petById(state.pet) : null;
    const owned = state.ownedPets.includes(p.id);
    const ratio = p.luck / (cur ? cur.luck : 1);
    const d = this.body.querySelector('#sdetail');
    d.innerHTML = `<div class="stage" id="sstage"></div>
      <h3>${esc(p.name)}</h3><p class="look">Race ability: ${esc(p.abilityText)}</p>
      <div class="statgrid">
        <div><small>Luck</small><b>${formatMult(p.luck)}</b></div>
        <div><small>Top speed</small><b>${p.speed} km/h</b></div>
        <div><small>Average luck</small><b>${formatMult(avgLuck(pick.dice, pick.power, p.luck))}</b></div>
      </div>
      <p class="look">${cur && cur.id === p.id ? 'This pet is following you.' : `Luck vs ${cur ? esc(cur.name) : 'no pet'}: <b class="${ratio >= 1 ? 'better' : 'worse'}">${ratio >= 1 ? '×' + formatBig(ratio) + ' better' : '×' + formatBig(1 / ratio) + ' worse'}</b>.`}</p>
      <div class="btn-row" style="justify-content:flex-start">${owned
        ? (state.pet === p.id ? '<button class="btn-ghost" id="unequip">Unequip</button>' : '<button class="btn" id="equip">Equip</button>')
        : p.gems ? `<button class="btn" id="buy" ${(state.gems || 0) >= p.gems ? '' : 'disabled'}>Buy for 💎 ${p.gems}</button>${(state.gems || 0) < p.gems ? `<span style="color:var(--muted);align-self:center">Need ${p.gems - (state.gems || 0)} more gems</span>` : ''}`
        : `<button class="btn" id="buy" ${state.coins >= p.price ? '' : 'disabled'}>Buy for ${formatBig(p.price)}</button>${state.coins < p.price ? `<span style="color:var(--muted);align-self:center">Need ${formatBig(p.price - state.coins)} more</span>` : ''}`}</div>`;
    d.querySelector('#buy')?.addEventListener('click', () => bus.emit('buy:pet', p.id));
    d.querySelector('#equip')?.addEventListener('click', () => bus.emit('equip:pet', p.id));
    d.querySelector('#unequip')?.addEventListener('click', () => bus.emit('equip:pet', null));
    const prev = this.ensurePreview();
    prev.mount(d.querySelector('#sstage'));
    const pet = buildPet(p.id);
    prev.show({ group: pet.group, update: (t, dt) => pet.update(dt, { moving: false, t }), fit: 1.0 });
  }

  // ------------------------------------------------------------- race
  renderRace() {
    const pet = state.pet ? petById(state.pet) : null;
    this.body.innerHTML = `
      <p style="margin-top:0;color:var(--muted)">${pet ? `You will ride your <b style="color:var(--ink)">${esc(pet.name)}</b> (${pet.speed} km/h, ability: ${esc(pet.abilityText)}).` : 'You need a pet to race. Buy one at the Pet Shop.'} Six racers, three laps. Prizes are in coins only.</p>
      ${LEAGUES.map((l) => `<div class="league">
        <div class="ln">${esc(l.name)}<small>Rivals around ${l.rivalSpeed} km/h</small></div>
        <div class="v"><small>Entry</small>${formatBig(l.entry)}</div>
        <div class="v"><small>1st</small>${formatBig(l.prizes[0])}</div>
        <div class="v"><small>2nd</small>${formatBig(l.prizes[1])}</div>
        <div class="v"><small>3rd</small>${formatBig(l.prizes[2])}</div>
        <button class="btn" data-league="${l.id}" ${pet && state.coins >= l.entry ? '' : 'disabled'}>Enter</button>
      </div>`).join('')}
      <p style="color:var(--muted);font-size:14px">4th to 6th win nothing. Controls: <kbd>A</kbd>/<kbd>D</kbd> steer, <kbd>W</kbd> accelerate, <kbd>S</kbd> brake, <kbd>Space</kbd> jump, <kbd>Shift</kbd> boost, <kbd>Q</kbd> ability.</p>`;
    this.body.querySelectorAll('[data-league]').forEach((b) => b.addEventListener('click', () => bus.emit('race:enter', b.dataset.league)));
  }

  renderResults(r) {
    this.body.innerHTML = `<div class="results">${r.order.map((x, i) => `<div class="${x.me ? 'me' : ''}"><span class="p">${i + 1}</span><span>${esc(x.name)}${x.me ? ' (you)' : ''}</span><span style="color:var(--muted)">${x.time}</span><b style="font-family:var(--num);color:var(--brass)">${x.prize ? '+' + formatBig(x.prize) : ''}</b></div>`).join('')}</div>
      <div class="btn-row" style="margin-top:16px"><button class="btn" id="again" ${state.coins >= r.league.entry ? '' : 'disabled'}>Race again (${formatBig(r.league.entry)})</button><button class="btn-ghost" id="back">Back to the mine</button></div>`;
    this.body.querySelector('#again').addEventListener('click', () => bus.emit('race:enter', r.league.id));
    this.body.querySelector('#back').addEventListener('click', () => bus.emit('race:leave'));
  }

  // ---------------------------------------------------------- settings
  renderSettings() {
    const s = state.settings;
    const tierOpts = ['<option value="-1">Off</option>', ...TIERS.map((t, i) => `<option value="${i}" ${s.autoSellBelow === i ? 'selected' : ''}>Below ${esc(t.name)}</option>`)].join('');
    this.body.innerHTML = `<div class="settings">
      <div class="setrow"><span>Reduce flashing and shake<small>Tones down strobing, glitches and camera shake</small></span><input type="checkbox" class="switch" id="rf" ${s.reduceFlashing ? 'checked' : ''}></div>
      <div class="setrow"><span>Fast Roll<small>Shorter dice animation</small></span><input type="checkbox" class="switch" id="fr" ${s.fastRoll ? 'checked' : ''}></div>
      <div class="setrow"><span>Auto-sell<small>Never sells Shiny or Rainbow ores</small></span><select id="as">${tierOpts}</select></div>
      <div class="setrow"><span>Mouse sensitivity</span><input type="range" id="sens" min="0.2" max="3" step="0.05" value="${s.sensitivity}"></div>
      <div class="setrow"><span>Field of view</span><input type="range" id="fov" min="60" max="100" step="1" value="${s.fov}"></div>
      <div class="setrow"><span>Volume</span><input type="range" id="vol" min="0" max="1" step="0.01" value="${s.volume}"></div>
      <div class="setrow"><span>Music</span><input type="range" id="mus" min="0" max="1" step="0.01" value="${s.music}"></div>
      <div class="acct" id="acct-set"></div>
      <div class="btn-row" style="justify-content:space-between">
        <button class="btn-ghost danger" id="reset">Reset save</button>
        <button class="btn-ghost" id="open-quests">📜 Quests</button>
        <button class="btn-ghost" id="open-gems">💎 Gem Shop</button>
        <button class="btn-ghost" id="open-rooms">🌐 Servers</button>
        <button class="btn-ghost" id="open-worlds">🌍 Worlds</button>
        <button class="btn-ghost" id="open-map">🗺️ Map</button>
        <button class="btn-ghost" id="open-rebirth">♻️ Rebirth</button>
        <button class="btn-ghost" id="install-app">📲 Download</button>
        <button class="btn-ghost" id="open-lb">🏆 Leaderboard</button>
        <button class="btn" id="resume">Resume</button>
      </div>
      <p style="color:var(--muted);font-size:13px;margin:0">Progress saves automatically in this browser${account.enabled ? ', and to your account when you are signed in' : ''}. Press <kbd>F2</kbd> for developer tools.</p>
    </div>`;
    const b = this.body;
    this.renderAccount(b.querySelector('#acct-set'));
    b.querySelector('#open-quests')?.addEventListener('click', () => this.openPanel('quests', { title: 'Daily Quests' }));
    b.querySelector('#open-gems')?.addEventListener('click', () => this.openPanel('gemshop', { title: 'Gem Shop' }));
    b.querySelector('#open-rooms')?.addEventListener('click', () => this.openPanel('rooms', { title: 'Servers' }));
    b.querySelector('#open-worlds')?.addEventListener('click', () => this.openPanel('worlds', { title: 'Worlds' }));
    b.querySelector('#install-app')?.addEventListener('click', async () => { const m = await installApp(); if (m) this.toast(m); });
    b.querySelector('#open-rebirth')?.addEventListener('click', () => this.openPanel('rebirth', { title: 'Rebirth' }));
    b.querySelector('#open-map')?.addEventListener('click', () => this.openPanel('map', { title: 'Map' }));
    b.querySelector('#open-lb')?.addEventListener('click', () => this.openPanel('leaderboard', { title: 'Leaderboard' }));
    if (!this.acctHook) this.acctHook = bus.on('account', () => { const a = this.panel && this.body.querySelector('#acct-set'); if (a) this.renderAccount(a); });
    const set = (k, v) => { s[k] = v; markDirty(); bus.emit('settings', k); };
    b.querySelector('#rf').addEventListener('change', (e) => set('reduceFlashing', e.target.checked));
    b.querySelector('#fr').addEventListener('change', (e) => set('fastRoll', e.target.checked));
    b.querySelector('#as').addEventListener('change', (e) => { set('autoSellBelow', +e.target.value); bus.emit('autosell:changed'); });
    b.querySelector('#sens').addEventListener('input', (e) => set('sensitivity', +e.target.value));
    b.querySelector('#fov').addEventListener('input', (e) => set('fov', +e.target.value));
    b.querySelector('#vol').addEventListener('input', (e) => set('volume', +e.target.value));
    b.querySelector('#mus').addEventListener('input', (e) => set('music', +e.target.value));
    b.querySelector('#resume').addEventListener('click', () => this.closePanel());
    const reset = b.querySelector('#reset');
    reset.addEventListener('click', () => {
      if (reset.dataset.armed) { resetGame(); this.toast('Save reset'); this.closePanel(); return; }
      reset.dataset.armed = '1';
      reset.textContent = 'Click again to erase everything';
      setTimeout(() => { if (reset.isConnected) { delete reset.dataset.armed; reset.textContent = 'Reset save'; } }, 3500);
    });
  }

  // --------------------------------------------------------------- dev
  renderDev() {
    const pick = pickaxeById(state.pickaxe);
    const pet = state.pet ? petById(state.pet) : null;
    this.body.innerHTML = `<div class="dev">
      <div class="row"><input type="text" id="dc" value="1T" aria-label="Coins to give" style="width:140px"><button class="btn-ghost" id="give">Give coins</button><button class="btn-ghost" id="unlock">Unlock all pickaxes and pets</button></div>
      <div class="row"><select id="ft">${TIERS.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select>
        <select id="fv"><option value="normal">Normal</option><option value="shiny">Shiny</option><option value="rainbow">Rainbow</option></select>
        <select id="ftr"><option value="random">Random trait</option><option value="none">No trait</option><option value="big">Big</option><option value="huge">Huge</option><option value="fire">Fire</option><option value="glitch">Glitch</option></select>
        <button class="btn-ghost" id="force">Force this tier's reveal</button> <button class="btn-ghost" id="givegems">+1000 💎</button></div>
      <div class="row"><button class="btn-ghost" id="sim">Simulate 100,000 rolls</button><span style="color:var(--muted)">with ${esc(pick.name)} (${pick.dice}d6 ${formatMult(pick.power)}) and ${pet ? esc(pet.name) + ' ' + formatMult(pet.luck) : 'no pet'}</span></div>
      <pre id="simout">Run a simulation to compare observed drops with the exact expected odds.</pre>
    </div>`;
    const b = this.body;
    b.querySelector('#givegems')?.addEventListener('click', () => bus.emit('dev:gems', 1000));
    b.querySelector('#give').addEventListener('click', () => { const v = parseBig(b.querySelector('#dc').value); if (Number.isFinite(v)) bus.emit('dev:coins', v); });
    b.querySelector('#unlock').addEventListener('click', () => bus.emit('dev:unlock'));
    b.querySelector('#force').addEventListener('click', () => bus.emit('dev:force', { tier: +b.querySelector('#ft').value, variant: b.querySelector('#fv').value, trait: b.querySelector('#ftr').value }));
    b.querySelector('#sim').addEventListener('click', () => {
      const out = b.querySelector('#simout');
      out.textContent = 'Simulating…';
      setTimeout(() => {
        const t0 = performance.now();
        const r = simulateRolls(100000, { diceCount: pick.dice, power: pick.power, petMult: (pet ? pet.luck : 1) * worldMult(worldIndex(state)) });
        const ms = performance.now() - t0;
        const lines = [`${r.n.toLocaleString()} rolls in ${ms.toFixed(0)} ms · perfect rolls ${r.perfect} · shiny ${r.variants.shiny} (exp ${(r.n / 25).toFixed(0)}) · rainbow ${r.variants.rainbow} (exp ${(r.n / 500).toFixed(0)})`, '', '#   Ore                           Tier              Observed     Expected   Diff'];
        ORES.forEach((o, i) => {
          if (r.counts[i] === 0 && r.expected[i] < 0.5) return;
          const diff = r.expected[i] > 0 ? ((r.counts[i] - r.expected[i]) / r.expected[i]) * 100 : 0;
          lines.push(`${String(o.id).padEnd(4)}${o.name.slice(0, 29).padEnd(30)}${o.tier.padEnd(18)}${String(r.counts[i]).padStart(8)}  ${r.expected[i].toFixed(1).padStart(11)}  ${(diff >= 0 ? '+' : '') + diff.toFixed(1)}%`);
        });
        out.textContent = lines.join('\n');
      }, 30);
    });
  }

  // -------------------------------------------------------- start menu
  showStart(onPlay, firstTime) {
    const el = h(`<div class="start" id="start"><div class="start-card">
      <h1>Crystal Mine</h1>
      <p class="tag">Mine crystals, roll your dice, reveal what's inside. Then race your pet for more.</p>
      <div class="keys touch-keys"><div><b>Left stick</b> move</div><div><b>Drag</b> look</div><div><b>⛏ hold</b> mine</div><div><b>✋</b> use stations</div><div><b>Tap</b> skip and continue</div><div><b>☰</b> menu</div></div>
      <div class="keys desk-keys">
        <div><kbd>WASD</kbd> <b>move</b></div><div><kbd>Mouse</kbd> <b>look</b></div>
        <div><kbd>Hold LMB</kbd> <b>mine</b></div><div><kbd>E</kbd> <b>interact</b></div>
        <div><kbd>Space</kbd> <b>jump</b> · <kbd>Shift</kbd> <b>sprint</b></div><div><kbd>I</kbd> <b>inventory</b> · <kbd>B</kbd> <b>book</b></div>
      </div>
      <div class="btn-row"><button class="btn" id="play">${firstTime ? 'Enter the mine' : 'Continue'}</button>${isInstalled() ? '' : '<button class="btn-ghost" id="install">📲 Download</button>'}</div>
      <div class="acct" id="acct"></div>
    </div></div>`);
    this.root.appendChild(el);
    const paint = () => { const a = el.querySelector('#acct'); if (a && !a.contains(document.activeElement)) this.renderAccount(a); };
    const off = bus.on('account', paint);
    el.querySelector('#play').addEventListener('click', () => { el.remove(); off(); onPlay(); });
    el.querySelector('#install')?.addEventListener('click', async () => { const m = await installApp(); if (!m) return; let n = el.querySelector('#install-msg'); if (!n) { n = document.createElement('p'); n.id = 'install-msg'; n.style.cssText = 'margin:10px 0 0;color:#ffe2a0;font-size:14px'; el.querySelector('#install').parentElement.after(n); } n.innerHTML = m; });
    paint();
  }

  // ---------------------------------------------------------- account
  /** Sign-in / sign-up form, or the signed-in player, drawn into el. */
  renderAccount(el, mode = 'in') {
    if (!el) return;
    if (!account.enabled) { el.innerHTML = ''; return; }
    if (!account.ready) { el.innerHTML = '<p class="acct-note">Connecting to your account…</p>'; return; }
    if (account.error) { el.innerHTML = `<p class="acct-note">${esc(account.error)}</p>`; return; }
    if (account.user) {
      el.innerHTML = `<div class="acct-row"><span>Signed in as <b>${esc(account.user.name)}</b><small>Progress saves to your account</small></span><button class="btn-ghost" id="ac-out">Sign out</button></div>`;
      el.querySelector('#ac-out').addEventListener('click', async () => { await account.signOut(); this.toast('Signed out'); });
      return;
    }
    const up = mode === 'up';
    el.innerHTML = `<form class="acct-form" autocomplete="on">
      <b class="acct-title">${up ? 'Create a player' : 'Sign in to save your progress'}</b>
      <input id="ac-name" placeholder="Username" maxlength="16" autocomplete="username" autocapitalize="off" spellcheck="false">
      <input id="ac-pass" type="password" placeholder="Password (6+ characters)" autocomplete="${up ? 'new-password' : 'current-password'}">
      <p class="acct-err" id="ac-err"></p>
      <div class="acct-btns"><button class="btn" type="submit">${up ? 'Create player' : 'Sign in'}</button>
        <button class="btn-ghost" type="button" id="ac-switch">${up ? 'I have a player' : 'New player'}</button></div>
    </form>`;
    const err = el.querySelector('#ac-err');
    const val = (id) => (el.querySelector(id)?.value || '').trim();
    el.querySelector('#ac-switch').addEventListener('click', () => this.renderAccount(el, up ? 'in' : 'up'));
    el.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = up ? 'Creating your player…' : 'Signing in…';
      try {
        if (up) await account.signUp(val('#ac-name'), el.querySelector('#ac-pass').value);
        else await account.signIn(val('#ac-name'), el.querySelector('#ac-pass').value);
        this.toast(up ? 'Player created. Your progress now saves online.' : 'Signed in');
      } catch (x) { err.textContent = authMessage(x); }
    });
    // Typing in the form must not move the player.
    el.addEventListener('keydown', (e) => e.stopPropagation());
  }

  // ---------------------------------------------------------- race HUD
  raceHUD(on) {
    const slot = this.$('race-slot');
    if (!on) { slot.innerHTML = ''; return; }
    slot.innerHTML = `<div class="race-hud">
      <div class="pos" id="r-pos">1<small>/6</small></div><div class="lap" id="r-lap">Lap 1/3</div>
      <div class="board" id="r-board"></div>
      <div class="bars"><div class="lbl"><span>Boost</span><span><kbd>Shift</kbd></span></div><div class="bar boost"><span id="r-boost"></span></div>
        <div class="lbl"><span id="r-ab">Ability</span><span><kbd>Q</kbd></span></div><div class="bar ability"><span id="r-abil"></span></div></div>
      <div class="speed"><span id="r-spd">0</span> <small>km/h</small></div>
      <div class="count" id="r-count"></div></div>`;
  }

  raceUpdate(d) {
    const $ = (id) => this.$(id);
    if (!$('r-pos')) return;
    $('r-pos').innerHTML = `${d.pos}<small>/6</small>`;
    $('r-lap').textContent = d.finished ? 'Finished' : `Lap ${d.lap}/3`;
    $('r-spd').textContent = Math.round(d.speed);
    $('r-boost').style.width = `${d.boost * 100}%`;
    $('r-abil').style.width = `${d.ability * 100}%`;
    $('r-ab').textContent = d.abilityName;
    $('r-board').innerHTML = d.board.map((b, i) => `<div class="${b.me ? 'me' : ''}"><b>${i + 1}</b> ${esc(b.name)}</div>`).join('');
  }

  raceCount(text, go = false) {
    const el = this.$('r-count');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('go', go);
    el.classList.toggle('msg', !!text && text.length > 3);
  }
}

