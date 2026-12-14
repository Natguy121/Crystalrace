// Crystal Mine: entry point. Builds the renderer, the mine, the player and
// every game system, then runs the main loop and the game flow:
// mine a crystal → roll the dice → reveal the ore → keep or sell it.
import * as THREE from 'three';
import { buildCaveGeometry, bakedCaveGeometry, makeRockMaterial, SPAWN, caveField, caveNormal, groundBelow } from './world/cave.js';
import { CrystalField, setCrystalEnv, tickCrystalMaterials } from './world/crystals.js';
import { buildProps, DustField, Drips, Pebbles } from './world/props.js';
import { buildHub, STATIONS } from './world/hub.js';
import { FPSController } from './player/fps.js';
import { Viewmodel } from './player/viewmodel.js';
import { PetFollower } from './player/pet.js';
import { PostFX } from './gfx/post.js';
import { Particles, Debris } from './gfx/particles.js';
import { featherSprite } from './gfx/textures.js';
import { CAVE } from './world/caveBaked.js';
import { setTextureScale } from './gfx/textures.js';
import { setupTouch, isTouchDevice } from './ui/touch.js';
import { account } from './net/account.js';
import { worldIndex, worldMult, worldOf, unlockedWorld } from './data/worlds.js';
import { buildWorldDecor, applySurface } from './world/themes.js';
import { buildSpectacle } from './world/spectacle.js';
import { buildLandmarks, CHEST_REFILL_MS, RELIC_COUNT } from './world/landmarks.js';
import { buildFeatures } from './world/features.js';
import { buildSignature } from './world/signature.js';
import { BOUNDS, caveField as caveFieldAt, findFloor, LAKE, GREAT, SPIRE } from './world/cave.js';
import { rooms } from './net/rooms.js';
import { upgradeMult, upgradeLevel, ITEMS, COSMETICS, BOOSTS as BOOST_LIST, rebirthLuck, doRebirth, addGems, spendGems, gemsForTier, boostMult, relicMult, questProgress, setQuestFormatter, questsReady } from './game/economy.js';
import { TRAITS, NO_TRAIT, rollTrait } from './data/traits.js';
import { Avatars } from './world/avatars.js';
import { QUALITY } from './gfx/quality.js';
import { input } from './core/input.js';
import { bus } from './core/events.js';
import { state, loadGame, saveGame, startAutosave, markDirty, addCoins, spendCoins } from './core/save.js';
import { formatBig } from './core/bignum.js';
import { ORES } from './data/ores.js';
import { TIERS, TIER_INDEX, BANNER_FROM } from './data/tiers.js';
import { PICKAXES, pickaxeById } from './data/pickaxes.js';
import { PETS, petById } from './data/pets.js';
import { LEAGUES } from './data/leagues.js';
import { rollOutcome, VARIANTS } from './game/drops.js';
import { DiceRoller } from './game/dice.js';
import { Mining, makeShardGeometry, makeShardMaterial } from './game/mining.js';
import { RevealDirector } from './game/reveal.js';
import { ForgeScene } from './game/forge.js';
import { UI } from './ui/ui.js';
import { audio } from './audio/audio.js';

const fill = document.getElementById('load-fill');
const note = document.getElementById('load-note');
const progress = (p, text) => { fill.style.width = `${Math.round(p * 100)}%`; if (text) note.textContent = text; };
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const VARIANT_RANK = { normal: 0, shiny: 1, rainbow: 2 };
const STATION_INFO = {
  forge: { panel: 'pickaxes', title: 'Pickaxe Forge', label: 'Pickaxe Forge' },
  pets: { panel: 'pets', title: 'Pet Shop', label: 'Pet Shop' },
  book: { panel: 'book', title: 'Collection Book', label: 'Collection Book' },
  gemshop: { panel: 'gemshop', title: 'Gem Shop', label: 'Gem Shop' },
  quests: { panel: 'quests', title: 'Daily Quests', label: 'Quest Board' },
  portal: { panel: 'worlds', title: 'Worlds', label: 'World Portal' },
  gamble: { panel: 'gamble', title: 'Gamble Machine', label: 'Gamble Machine' },
  gate: { panel: 'race', title: 'Race Track', label: 'Race Track' },
};
const PANEL_TITLES = { rebirth: 'Rebirth', map: 'Map', inventory: 'Inventory', book: 'Collection Book', pickaxes: 'Pickaxe Forge', pets: 'Pet Shop', race: 'Race Track', gemshop: 'Gem Shop', quests: 'Daily Quests', gamble: 'Gamble Machine', rooms: 'Servers', worlds: 'Worlds', leaderboard: 'Leaderboard', settings: 'Menu', dev: 'Developer tools', results: 'Race results' };

async function boot() {
  const hadSave = loadGame();
  // Always load on the lightest settings so the game starts fast; it steps up
  // to Medium once you enter the mine.
  let q = QUALITY.low;
  setTextureScale(q.texScale);
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.7;
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  input.init(canvas);
  const touch = isTouchDevice();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020203);
  scene.fog = new THREE.FogExp2(0x0a0b0e, 0.016);
  const camera = new THREE.PerspectiveCamera(state.settings.fov, window.innerWidth / window.innerHeight, 0.03, 300);
  const overlay = new THREE.Scene();

  progress(0.02, 'Carving tunnels');
  // The cave mesh is baked at build time; fall back to building it if that fails.
  let geo;
  try { geo = bakedCaveGeometry(CAVE); } catch (e) { console.warn(e); geo = await buildCaveGeometry(q.caveStep, (p) => progress(0.05 + p * 0.6)); }
  progress(0.4);
  const rockMat = makeRockMaterial();
  const cave = new THREE.Mesh(geo, rockMat);
  cave.receiveShadow = true;
  cave.castShadow = true;
  scene.add(cave);

  progress(0.68, 'Hanging lanterns');
  await nextFrame();
  const props = buildProps(scene, q);
  const hub = buildHub(scene, props);
  const landmarks = buildLandmarks(scene, { quality: q.particles });
  landmarks.sync(state);
  const hemi = new THREE.HemisphereLight(0x8090b0, 0x3a2c20, 1.6);
  scene.add(hemi);

  // Each world has its own rock, fog, light, lantern and dust colours.
  let worldNow = -1;
  let worldDecor = null;
  let spectacle = null;
  let signature = null;
  let lastChestSync = -1;
  let lastBangCheck = -1;
  let worldVisible = true;
  let worldExposure = 1.7;
  let revealing = false;
  // Reveal animations were made for a darker scene: tone it down while they play.
  const onReveal = (on) => { revealing = on; renderer.toneMappingExposure = on ? 1.0 : worldExposure; };
  let unlockedNow = unlockedWorld(state);
  let worldFog = 0.016;
  const applyWorld = (announce) => {
    // Unlocking a new world takes you there.
    const un = unlockedWorld(state);
    if (un > unlockedNow) {
      state.world = un;
      const w = worldOf(un);
      if (announce) ui.toast(`You unlocked <b>World ${w.number}: ${w.name}</b>. All luck is now ×${w.mult}! Switch worlds at the portal or in the Menu.`);
    }
    unlockedNow = un;
    const i = worldIndex(state);
    if (i === worldNow) return;
    const w = worldOf(i);
    rockMat.color.setHex(w.rock);
    applySurface(rockMat, w.style ?? Math.min(i, 5), w.surface);
    worldDecor?.dispose();
    worldDecor = buildWorldDecor(scene, w.style ?? Math.min(i, 5), { seed: i, avoid: Object.values(STATIONS).map((st) => ({ x: st.x, z: st.z, r: 4 })).concat([{ x: 0, z: -3, r: 3 }]), density: q.particles >= 0.7 ? 1 : 0.7 });
    worldDecor.group.visible = worldVisible;
    spectacle?.dispose();
    spectacle = buildSpectacle(scene, w.style ?? Math.min(i, 5), w, { seed: i, quality: q.particles });
    spectacle.group.visible = worldVisible;
    signature?.dispose();
    post.u.uWarp.value = 0;
    signature = buildSignature(scene, w, { seed: i, player, camera, density: q.particles >= 0.7 ? 1 : 0.6, avoid: Object.values(STATIONS).map((st) => ({ x: st.x, z: st.z, r: 5 })).concat([{ x: 0, z: -3, r: 4 }]) });
    signature.group.visible = worldVisible;
    player.colliderSets.set('signature', signature.colliders);
    features?.setWorld(w);
    player.colliderSets.set('world', worldDecor.colliders || []);
    player.colliderSets.set('spectacle', spectacle.colliders || []);
    scene.fog.color.setHex(w.fog);
    scene.background.setHex(w.fog);
    worldFog = w.fogDensity;
    if (scene.fog.density > 0) scene.fog.density = worldFog;
    hemi.color.setHex(w.hemi);
    hemi.groundColor.setHex(w.ground);
    worldExposure = w.exposure;
    if (!revealing) renderer.toneMappingExposure = w.exposure;
    for (const l of props.lanterns) {
      if (l.light) l.light.color.setHex(w.lantern);
      l.shaft?.material?.uniforms?.uColor?.value.setHex(w.lantern);
      if (l.halo) l.halo.material.color.setHex(w.lantern).multiplyScalar(1.5);
      if (l.flame) l.flame.material.color.setHex(w.lantern).multiplyScalar(5);
    }
    headlamp.color.setHex(w.headlamp);
    dust?.mat.uniforms.uColor.value.setRGB(...w.dust);
    worldNow = i;
    ui.updateHUD?.();
    bus.emit('rooms:players');
  };
  bus.on('world:set', (i) => { state.world = i; markDirty(); applyWorld(false); ui.toast(`Welcome to <b>${worldOf(worldIndex(state)).name}</b>`); });
  progress(0.75, 'Growing crystals');
  await nextFrame();
  const avoid = Object.values(STATIONS).map((s) => ({ x: s.x, z: s.z, r: 5 }));
  const crystals = new CrystalField(scene, { avoid, min: 38, max: 52 });
  crystals.initLights(q.crystalLights);
  crystals.populate();

  // Environment map from the hub for reflections and crystal refraction.
  progress(0.82, 'Lighting the cavern');
  await nextFrame();
  const cubeRT = new THREE.WebGLCubeRenderTarget(q.envSize, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.1, 100, cubeRT);
  cubeCam.position.set(0, 3, -2);
  scene.add(cubeCam);
  cubeCam.update(renderer, scene);
  setCrystalEnv(cubeRT.texture);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromCubemap(cubeRT.texture).texture;
  scene.environmentIntensity = 0.6;
  overlay.environment = scene.environment;
  overlay.environmentIntensity = 0.4;

  const player = new FPSController(camera);
  player.colliderSets.set('landmarks', landmarks.colliders);
  player.colliders.push(...props.colliders, ...hub.colliders);
  player.place(SPAWN, 0);
  player.sensitivity = state.settings.sensitivity;
  player.onStep = (pos, k) => { audio.footstep(pos, k); features?.step(pos); };
  let features = null;

  const headlamp = new THREE.SpotLight(0xffe2b8, 18, 26, 0.62, 0.7, 1.6);
  headlamp.castShadow = false;
  headlamp.visible = false; // the flashlight was removed
  headlamp.shadow.mapSize.set(q.shadowSize, q.shadowSize);
  headlamp.shadow.bias = -0.0015;
  headlamp.shadow.normalBias = 0.03;
  headlamp.shadow.camera.near = 0.2;
  headlamp.shadow.camera.far = 26;
  scene.add(headlamp, headlamp.target);

  const viewmodel = new Viewmodel(camera, overlay);
  viewmodel.setPickaxe(state.pickaxe, { transmission: q.transmission });

  // Particles and debris.
  const sparks = new Particles({ max: 5000, additive: true });
  const smoke = new Particles({ max: 2500, additive: false });
  const feathers = new Particles({ max: 400, additive: true, texture: featherSprite() });
  for (const p of [sparks, smoke, feathers]) { p.budget = q.particles; scene.add(p.points); }
  const rockDebris = new Debris(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x5c544e, roughness: 0.9, flatShading: true }), 300, caveField, caveNormal);
  scene.add(rockDebris.mesh);
  const shardDebris = new Debris(makeShardGeometry(), makeShardMaterial(), 400, caveField, caveNormal);
  shardDebris.onImpact = (p, v) => { if (v > 2) audio.clack(p, Math.min(1, v / 8) * 0.5); };
  scene.add(shardDebris.mesh);
  rockDebris.onImpact = (p, v) => audio.pebble(p, Math.min(1, v / 6));
  const dust = new DustField(q.dust);
  scene.add(dust.points);
  const drips = new Drips(scene, props.puddles, sparks, (p) => audio.drip(p));
  const pebbles = new Pebbles(rockDebris, smoke, (p) => audio.pebble(p, 0.6));

  const post = new PostFX(renderer, scene, camera, overlay);
  post.applyQuality(q);

  const ui = new UI(document.getElementById('ui'));
  applyWorld(false);
  document.getElementById('menu-btn')?.addEventListener('click', (e) => { e.stopPropagation(); if (ui.isOpen) ui.closePanel(); else openPanel('settings'); });
  const dice = new DiceRoller(scene, sparks);
  const pet = new PetFollower(scene, smoke, sparks);
  if (state.pet) pet.set(state.pet, player.pos, player.yaw);
  features = buildFeatures({
    scene, camera, player, props, landmarks, sparks, smoke, rockDebris, audio, ui, state, quality: q, crystals,
    addCoins, addGems, markDirty, formatBig, chestCoins: () => chestCoins(),
    worldStyle: () => worldOf(worldIndex(state)).style,
    nightLuck: () => 2 + upgradeLevel('night'),
    printColor: () => { const c = COSMETICS.find((x) => x.id === (state.footprint || 'cyan')) || COSMETICS[0]; return c.color ? new THREE.Color(...c.color) : new THREE.Color().setHSL((performance.now() / 4000) % 1, 1, 0.5).multiplyScalar(2.5); },
  });
  player.colliderSets.set('features', features.colliders);
  player.speedMult = () => upgradeMult('speed') * boostMult('speed');
  const baseMax = crystals.max;
  const syncCrystalMax = () => { crystals.max = baseMax + 4 * upgradeLevel('crystals'); };
  syncCrystalMax();
  bus.on('upgrades', syncCrystalMax);
  bus.on('gemshop:item', (id) => {
    const it = ITEMS.find((x) => x.id === id);
    if (!it || !spendGems(it.gems)) { audio.ui('deny'); return; }
    audio.ui('buy');
    const coinsGift = (k, why) => { const c = chestCoins() * k; addCoins(c); audio.coins(10); ui.toast(`${why} <b class="gold">+${formatBig(c)}</b> coins`); };
    if (id === 'coinbag') coinsGift(1.5, '💰 Coin Bag:');
    else if (id === 'coinchest') coinsGift(9, '🪙 Coin Chest:');
    else if (id === 'map') { if (!features.giveMap('📜 You bought a <b>Treasure Map</b>!')) { addGems(it.gems); ui.toast('You already have a treasure map: dig it up first! (gems refunded)'); } }
    else if (id === 'bloom') { let n = 0; for (let i = 0; i < 60 && n < 15; i++) if (crystals.trySpawn(true)) n++; audio.sparkle(20, 0.3); ui.toast(`🌸 <b>${n} crystals</b> bloomed around the mine!`); }
    else if (id === 'refill') { state.chests = {}; landmarks.sync(state); ui.toast('🗝️ Every treasure chest is full again!'); }
    else if (id === 'golem') { features.summonGolem(); }
    else if (id === 'rush') { features.startWeather(worldOf(worldIndex(state)).style === 1 ? 'lava' : 'rush'); }
    else if (id === 'mystery') {
      const r = Math.random();
      if (r < 0.03) { addGems(1000); ui.toast('🎲 <b>JACKPOT!</b> +1000 💎'); audio.choir(60, 3, 0.3); }
      else if (r < 0.25) { const g = 40 + Math.floor(Math.random() * 120); addGems(g); ui.toast(`🎲 Mystery Box: <b>+${g} 💎</b>`); }
      else if (r < 0.5) { const b = BOOST_LIST.find((x) => x.id === 'luck10'); state.boosts = state.boosts || {}; state.boosts.luck = { mult: 10, until: Date.now() + 5 * 60000, icon: b.icon, name: b.name }; bus.emit('boosts'); ui.toast('🎲 Mystery Box: <b>×10 luck for 5 minutes!</b>'); }
      else coinsGift(2 + Math.random() * 6, '🎲 Mystery Box:');
    }
    markDirty(); ui.updateHUD?.();
    if (ui.panelName === 'gemshop') ui.refreshPanel?.();
  });
  features.setWorld(worldOf(worldIndex(state)));
  player.platforms.push(...features.platforms);

  // Everything that belongs to the mine, so reveals can hide it.
  const fxObjects = new Set([sparks.points, smoke.points, feathers.points, dice.group]);
  const worldObjects = scene.children.filter((o) => !fxObjects.has(o) && o !== headlamp && o !== headlamp.target);
  const setWorldVisible = (v) => {
    worldVisible = v;
    for (const o of worldObjects) o.visible = v;
    if (worldDecor) worldDecor.group.visible = v;
    if (spectacle) spectacle.group.visible = v;
    if (signature) signature.group.visible = v;

    crystals.crystals.forEach((c) => { c.group.visible = v; });
    dust.points.visible = v;
    pet.setVisible(v);
    dice.group.visible = v;
    scene.fog.density = v ? worldFog : 0;
    headlamp.visible = false; // flashlight removed
  };
  const setPropsVisible = (v) => {
    for (const o of worldObjects) if (o !== cave && !o.isLight) o.visible = v;
    crystals.crystals.forEach((c) => { c.group.visible = v; });
    pet.setVisible(v);
  };
  let lanternDim = 1;
  const setLanternDim = (k) => {
    lanternDim = k;
    for (const l of props.lanterns) l.dim = k;
    hub.anchors.dim = k;
    hemi.intensity = 1.6 * k;
  };
  const settings = () => state.settings;

  const avatars = new Avatars(scene);
  const syncAvatars = () => { if (rooms.room) avatars.sync(rooms.players, worldIndex(state)); else avatars.clear(); };
  bus.on('rooms:players', syncAvatars);
  bus.on('rooms:changed', syncAvatars);
  const reveal = new RevealDirector({ scene, camera, post, sparks, smoke, feathers, debris: rockDebris, rockMat, ui, settings, quality: q, setWorldVisible, setLanternDim, setPropsVisible, onReveal });
  const forge = new ForgeScene({ scene, camera, anchors: hub.anchors, sparks, smoke, quality: q, settings, post });

  // ------------------------------------------------------------ flow
  let mode = 'start'; // start | play | roll | reveal | forge | race
  let pitchReturn = null;
  let forcedNext = null;
  const mining = new Mining({
    camera, crystals, viewmodel, player, sparks, smoke, rockDebris, shardDebris, ui, scene,
    onShatter: (c, center) => findOre(center),
    onSwing: (eye, dir) => features.swingHit(eye, dir),
  });

  // The race code downloads the first time you race.
  let race = null;
  const loadRace = async () => {
    if (!race) {
      const { RaceMode } = await import('./race/race.js');
      race = new RaceMode({ renderer, scene, camera, post, ui, sparks, smoke, quality: q, settings, player, pet, setWorldVisible, petId: () => state.pet });
      race.resize?.(window.innerWidth, window.innerHeight);
    }
    return race;
  };

  function setPlayable(on) {
    player.active = on;
    mining.enabled = on && mode === 'play' && !ui.isOpen;
    input.enabled = on && !ui.isOpen;
  }

  async function findOre(origin, forced = null) {
    if (mode !== 'play') return;
    mode = 'roll';
    setPlayable(false);
    ui.setPrompt(null);
    const pick = pickaxeById(state.pickaxe);
    const petData = state.pet ? petById(state.pet) : null;
    const petMult = (petData ? petData.luck : 1) * worldMult(worldIndex(state)) * boostMult('luck') * relicMult() * rebirthLuck() * upgradeMult('luck') * features.luckMult(origin);
    features.onFind();
    const outcome = forced || forcedNext || rollOutcome({ diceCount: pick.dice, power: pick.power, petMult });
    forcedNext = null;
    // Throw the dice onto the floor just ahead.
    const eye = camera.position.clone();
    const fwd = V(0, 0, -1).applyQuaternion(camera.quaternion);
    fwd.y = 0; fwd.normalize();
    const side = V().crossVectors(fwd, V(0, 1, 0));
    let dist = 1.25;
    let target = eye.clone().addScaledVector(fwd, dist);
    while (dist > 0.5 && caveField(target.x, target.y - 0.8, target.z) < 0.4) { dist -= 0.1; target = eye.clone().addScaledVector(fwd, dist); }
    let floorY = -Infinity;
    for (const [dx, dz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) {
      const g = groundBelow(target.x + dx, eye.y, target.z + dz, 4);
      if (Number.isFinite(g)) floorY = Math.max(floorY, g);
    }
    if (!Number.isFinite(floorY)) floorY = player.pos.y;
    target.y = floorY;
    const origin2 = eye.clone().addScaledVector(fwd, 0.35).addScaledVector(side, 0.18).add(V(0, -0.2, 0));
    const savedPitch = player.pitch;
    const lookPitch = Math.atan2(target.y + 0.1 - eye.y, dist);
    pitchReturn = null;
    rollLook = { pitch: Math.max(lookPitch, -1.0) };
    ui.rollStart();
    audio.whoosh(0.2);
    await dice.roll({
      values: outcome.dice, origin: origin2, target, floorY,
      fast: state.settings.fastRoll, pickPower: pick.power, petMult,
      onEvent: (type, d) => ui.rollEvent(type, d),
    });
    rollLook = null;
    ui.rollEnd();
    // Reveal.
    mode = 'reveal';
    viewmodel.visible = false;
    ui.setHudVisible(false);
    const firstTier = !state.tiersSeen[outcome.ore.tier];
    const tierIdx = TIER_INDEX[outcome.ore.tier];
    if (tierIdx >= TIER_INDEX.Rare) pet.react(tierIdx >= TIER_INDEX.Legendary ? 2 : 1);
    if (rooms.room && tierIdx >= TIER_INDEX.Legendary) rooms.say(`found ${outcome.trait?.name ? outcome.trait.name + ' ' : ''}${outcome.variant.id !== 'normal' ? outcome.variant.name + ' ' : ''}${outcome.ore.name} (${outcome.ore.tier})!`, true).catch(() => {});
    await reveal.play({ ore: outcome.ore, variant: outcome.variant, trait: outcome.trait || NO_TRAIT, luck: outcome.luck, value: outcome.value, origin: origin.clone(), firstTier, skippable: !firstTier || outcome.forced });
    dice.clear();
    grant(outcome);
    viewmodel.visible = true;
    ui.setHudVisible(true);
    mode = 'play';
    pitchReturn = savedPitch;
    setPlayable(true);
  }
  let rollLook = null;

  function grant({ ore, variant, value, luck, trait }) {
    const tierIdx = TIER_INDEX[ore.tier];
    state.totalMined++;
    questProgress('mine', 1);
    questProgress('tier', 1, { tierIdx });
    if (trait && trait.mult > 1) questProgress('trait', 1);
    const gems = gemsForTier(tierIdx) * (variant.id === 'rainbow' ? 3 : variant.id === 'shiny' ? 2 : 1);
    if (gems > 0) { addGems(gems); ui.toast(`<b style="color:#6fe8ff">+${formatBig(gems)} 💎</b> for a ${ore.tier} find`); }
    const cm = boostMult('coins');
    const d = state.discovered[ore.id] || (state.discovered[ore.id] = { count: 0, firstAt: Date.now(), bestVariant: 'normal' });
    const isNew = d.count === 0;
    d.count++;
    if (VARIANT_RANK[variant.id] > VARIANT_RANK[d.bestVariant || 'normal']) d.bestVariant = variant.id;
    state.tiersSeen[ore.tier] = true;
    const bestValue = state.bestFind ? ORES[state.bestFind.oreId - 1].sell * VARIANTS[state.bestFind.variant].mult : -1;
    if (value > bestValue) state.bestFind = { oreId: ore.id, variant: variant.id };
    if (tierIdx >= BANNER_FROM || variant.id === 'rainbow') {
      state.recentFinds.unshift({ oreId: ore.id, variant: variant.id, luck, at: Date.now() });
      state.recentFinds.length = Math.min(state.recentFinds.length, 20);
      ui.banner(ore, variant.id, luck);
      ui.renderFinds();
    }
    const auto = state.settings.autoSellBelow;
    if (variant.id === 'normal' && auto >= 0 && tierIdx < auto) {
      addCoins(value * cm);
      ui.toast(`Auto-sold <b>${ore.name}</b> for <b class="gold">${formatBig(value * cm)}</b>`);
      audio.coins(3);
    } else {
      const key = `${ore.id}:${variant.id}`;
      state.inventory[key] = (state.inventory[key] || 0) + 1;
      ui.toast(`${isNew ? 'New! ' : ''}<b>${variant.id !== 'normal' ? variant.name + ' ' : ''}${ore.name}</b> added to your bag`);
      // A trait pays its extra value straight away; the ore in the bag sells at its normal price.
      if (trait && trait.mult > 1) {
        const bonus = (value - ore.sell * variant.mult) * cm;
        addCoins(bonus);
        ui.toast(`<b style="color:${trait.color}">${trait.name}</b> trait bonus: <b class="gold">+${formatBig(bonus)}</b>`);
        audio.coins(6);
      }
    }
    markDirty();
    if (tierIdx >= TIER_INDEX.Epic || variant.id !== 'normal') saveGame();
    ui.updateHUD();
  }

  function sell(key, n) {
    const have = state.inventory[key] || 0;
    const k = Math.min(have, n);
    if (k <= 0) return;
    const [id, variant] = key.split(':');
    const each = ORES[+id - 1].sell * VARIANTS[variant].mult;
    state.inventory[key] = have - k;
    if (state.inventory[key] <= 0) delete state.inventory[key];
    addCoins(each * k * boostMult('coins'));
    questProgress('sell', k);
    audio.coins(Math.min(12, 3 + k));
    ui.refreshPanel();
  }

  // ------------------------------------------------------------- events
  bus.on('coins', () => { ui.bumpCoins(); if (ui.isOpen) ui.refreshPanel(); });
  bus.on('sell', ({ key, n }) => sell(key, n));
  bus.on('sell:all', () => {
    let total = 0;
    for (const [key, n] of Object.entries(state.inventory)) {
      const [id, variant] = key.split(':');
      if (variant !== 'normal' || n <= 0) continue;
      total += ORES[+id - 1].sell * n;
      delete state.inventory[key];
    }
    if (total > 0) { addCoins(total); audio.coins(12); ui.toast(`Sold everything for <b class="gold">${formatBig(total)}</b>`); }
    ui.refreshPanel();
  });
  bus.on('autosell:changed', () => {
    // Apply the new rule to what is already in the bag.
    const auto = state.settings.autoSellBelow;
    if (auto < 0) return;
    let total = 0;
    for (const [key, n] of Object.entries(state.inventory)) {
      const [id, variant] = key.split(':');
      const ore = ORES[+id - 1];
      if (variant !== 'normal' || TIER_INDEX[ore.tier] >= auto) continue;
      total += ore.sell * n;
      delete state.inventory[key];
    }
    if (total > 0) { addCoins(total); audio.coins(8); ui.toast(`Auto-sold bag items for <b class="gold">${formatBig(total)}</b>`); ui.refreshPanel(); }
  });
  bus.on('buy:pickaxe', async (id) => {
    const p = pickaxeById(id);
    if (state.ownedPickaxes.includes(id) || !spendCoins(p.price)) { audio.ui('deny'); return; }
    audio.ui('buy');
    state.ownedPickaxes.push(id);
    markDirty();
    ui.closePanel(true);
    await forgeCutscene(id);
    applyWorld(true);
    ui.updateHUD();
  });
  bus.on('equip:pickaxe', (id) => {
    if (!state.ownedPickaxes.includes(id)) return;
    state.pickaxe = id;
    markDirty();
    viewmodel.setPickaxe(id, { transmission: q.transmission });
    audio.ui('click');
    ui.updateHUD();
    ui.refreshPanel();
  });
  bus.on('buy:pet', (id) => {
    const p = petById(id);
    if (state.ownedPets.includes(id) || !(p.gems ? spendGems(p.gems) : spendCoins(p.price))) { audio.ui('deny'); return; }
    audio.ui('buy');
    state.ownedPets.push(id);
    equipPet(id, true);
    ui.toast(`<b>${p.name}</b> joined you. Luck ×${formatBig(p.luck)}`);
  });
  bus.on('equip:pet', (id) => equipPet(id, false));
  bus.on('race:enter', async (id) => {
    const league = LEAGUES.find((l) => l.id === id);
    if (!league || !state.pet) return;
    if (!spendCoins(league.entry)) { audio.ui('deny'); return; }
    ui.closePanel(true);
    await startRace(league);
  });
  bus.on('race:leave', () => { ui.closePanel(true); afterPanelClosed(); });
  bus.on('settings', (k) => applySetting(k));
  bus.on('dev:coins', (v) => { addCoins(v); ui.toast(`+${formatBig(v)} coins`); });
  bus.on('dev:gems', (v) => { addGems(v); ui.toast(`+${v} 💎`); });
  setQuestFormatter(formatBig);
  bus.on('rebirth', () => {
    if (!doRebirth()) { audio.ui('deny'); return; }
    ui.closePanel();
    viewmodel.setPickaxe('rusty', { transmission: q.transmission });
    unlockedNow = 0;
    applyWorld(false);
    markDirty(); saveGame(true);
    audio.choir(60, 4, 0.3); audio.shockwave(); audio.sparkle(30, 0.4);
    player.addShake(1);
    sparks.burst(camera.position.clone().add(new THREE.Vector3(0, 0, -3).applyQuaternion(camera.quaternion)), 400, { speed: 8, size: 0.09, life: 2, drag: 1.2, color: () => [3, 1.2 + Math.random() * 2, 3] });
    ui.toast(`♻️ <b>REBIRTH ${state.rebirths}!</b> Luck is now ×${formatBig(rebirthLuck())} and coins ×${formatBig(Math.pow(5, state.rebirths))} forever. +${500 * state.rebirths} 💎`);
    ui.updateHUD?.();
  });
  bus.on('quest:done', (it) => { audio.chime(10, 0.3); ui.toast(`✅ Quest done: <b>${it.text}</b>. Claim it at the Quest Board!`); });
  bus.on('dev:unlock', () => { setTimeout(() => { applyWorld(true); ui.updateHUD(); }, 0);
    state.ownedPickaxes = PICKAXES.map((p) => p.id);
    state.ownedPets = PETS.map((p) => p.id);
    markDirty();
    ui.toast('Unlocked every pickaxe and pet');
    ui.refreshPanel();
  });
  bus.on('dev:force', ({ tier, variant, trait }) => {
    const t = TIERS[tier];
    const pool = ORES.filter((o) => o.tier === t.name);
    const ore = pool[Math.floor(Math.random() * pool.length)];
    const pick = pickaxeById(state.pickaxe);
    const petData = state.pet ? petById(state.pet) : null;
    const dv = Array.from({ length: pick.dice }, () => 1 + Math.floor(Math.random() * 6));
    const luck = dv.reduce((a, b) => a * b, 1) * pick.power * (petData ? petData.luck : 1);
    const v = VARIANTS[variant] || VARIANTS.normal;
    ui.closePanel(true);
    afterPanelClosed();
    const tr = trait === 'random' || trait == null ? rollTrait() : TRAITS[trait] || NO_TRAIT;
    const o = { dice: dv, luck, ore, variant: v, trait: tr, value: ore.sell * v.mult * tr.mult, perfect: false, forced: true };
    // Reveal from a point just ahead, as if a crystal had shattered there.
    const ahead = camera.position.clone().add(V(0, -0.2, -1.6).applyQuaternion(camera.quaternion));
    setTimeout(() => findOre(ahead, o), 60);
  });
  bus.on('state:reset', () => { applyWorld(false);
    viewmodel.setPickaxe(state.pickaxe, { transmission: q.transmission });
    pet.set(null);
    ui.updateHUD();
  });
  bus.on('panel:closed', () => afterPanelClosed());
  bus.on('lock', (locked) => {
    if (!locked && mode === 'play' && !ui.isOpen && !input.fallback) openPanel('settings');
  });
  bus.on('lockfail', () => !input.touch && ui.toast('Pointer lock is unavailable here: drag with the mouse to look around, or use the arrow keys.'));
  bus.on('click', (button) => {
    if (button !== 0) return;
    if (mode === 'roll') dice.skip();
    else if (mode === 'reveal') reveal.click();
    else if (mode === 'forge') forge.click();
    else if (mode === 'race') race.click();
    if (!input.locked && !ui.isOpen && mode !== 'start' && mode !== 'race') input.lock();
  });
  bus.on('key', (code) => {
    if (mode === 'start') return;
    if (code === 'Escape') {
      if (ui.isOpen) ui.closePanel();
      else if (mode === 'play' && input.fallback) openPanel('settings');
      return;
    }
    if (code === 'F2') { toggle('dev'); return; }
    if (mode === 'race') { race.key(code); return; }
    if (mode !== 'play') return;
    if (code === 'KeyI' || code === 'Tab') toggle('inventory');
    else if (code === 'KeyB') toggle('book');
    else if (code === 'KeyL') toggle('leaderboard');
    else if (code === 'KeyO') toggle('worlds');
    else if (code === 'KeyG') toggle('gemshop');
    else if (code === 'KeyJ') toggle('quests');
    else if (code === 'KeyR') toggle('rooms');
    else if ((code === 'KeyT' || code === 'Enter') && rooms.room && !ui.isOpen) { input.unlock?.(); ui.focusChat(); }
    else if (code === 'KeyM') toggle('map');
    else if (code === 'KeyU') toggle('rebirth');
    else if (code === 'KeyE' && !ui.isOpen) {
      const s = nearStation();
      if (s) openPanel(STATION_INFO[s].panel);
      else if (features.interact()) { /* handled */ }
      else { const c = landmarks.nearChest(player.pos); if (c) openChest(c); }
    }
  });

  function toggle(name) {
    if (ui.isOpen && ui.panelName === name) ui.closePanel();
    else if (mode === 'play' || (name === 'dev' && !ui.isOpen && mode === 'play')) openPanel(name);
  }

  function openPanel(name) {
    if (mode !== 'play') return;
    ui.openPanel(name, { title: PANEL_TITLES[name] });
    input.unlock();
    input.mouseDown = false;
    setPlayable(true);
    ui.setPrompt(null);
  }

  function afterPanelClosed() {
    setPlayable(mode === 'play');
    if (mode === 'play') input.lock();
  }

  function equipPet(id, fresh) {
    if (id && !state.ownedPets.includes(id)) return;
    state.pet = id;
    markDirty();
    if (id) {
      // A new pet bounds out of the pen; an equipped one appears beside you.
      const from = fresh ? hub.anchors.petPen.clone() : player.pos.clone();
      pet.set(id, from, player.yaw);
      if (fresh) { pet.pos.copy(from); pet.react(2); }
      smoke.burst(pet.pos.clone().add(V(0, 0.2, 0)), 14, { speed: 1, size: 0.3, life: 0.9, grow: 2, drag: 2, color: [0.5, 0.45, 0.4], alpha: 0.35 });
    } else pet.set(null);
    audio.ui('click');
    ui.updateHUD();
    ui.refreshPanel();
  }

  async function forgeCutscene(id) {
    mode = 'forge';
    setPlayable(false);
    viewmodel.visible = false;
    ui.setHudVisible(false);
    ui.letterbox(true);
    ui.skipNote('Click to skip');
    post.setDOF(1, 2.6);
    await forge.play(id);
    post.setDOF(0);
    ui.letterbox(false);
    ui.skipNote(null);
    state.pickaxe = id;
    markDirty();
    saveGame();
    viewmodel.setPickaxe(id, { transmission: q.transmission });
    viewmodel.visible = true;
    ui.setHudVisible(true);
    ui.updateHUD();
    ui.toast(`Forged the <b>${pickaxeById(id).name}</b>`);
    audio.chime(7, 0.3);
    mode = 'play';
    setPlayable(true);
    input.lock();
  }

  async function startRace(league) {
    if (!race) { ui.toast('Loading the race track…'); await loadRace(); }
    mode = 'race';
    setPlayable(false);
    viewmodel.visible = false;
    ui.setHudVisible(false);
    input.enabled = true;
    const result = await race.start(league);
    // Back in the mine.
    setWorldVisible(true);
    viewmodel.visible = true;
    ui.setHudVisible(true);
    mode = 'play';
    player.applyToCamera();
    audio.setMusic('mine');
    if (result) {
      if (result.prize > 0) addCoins(result.prize);
      if (result.place === 1) { state.racesWon++; questProgress('race', 1); }
      const rg = [10, 5, 2][result.place - 1] || 0;
      if (rg) { addGems(rg); ui.toast(`<b style="color:#6fe8ff">+${rg} 💎</b> race reward`); }
      markDirty();
      saveGame();
      ui.openPanel('results', { title: `${league.name}: you finished ${['1st', '2nd', '3rd', '4th', '5th', '6th'][result.place - 1]}`, results: { order: result.order, league } });
      input.unlock();
      setPlayable(true);
    } else {
      setPlayable(true);
    }
  }

  // ------------------------------------------------ chests, relics, map
  function chestCoins() {
    let best = 0;
    for (const id of state.ownedPickaxes) { const p = pickaxeById(id); if (p) best = Math.max(best, p.index); }
    const next = PICKAXES[Math.min(PICKAXES.length - 1, best + 1)];
    return Math.max(2000, next.price * (0.03 + Math.random() * 0.05)) * upgradeMult('chests');
  }
  function openChest(c) {
    state.chests = state.chests || {};
    state.chests[c.i] = Date.now();
    landmarks.sync(state);
    const coins = chestCoins();
    const gems = 5 + Math.floor(Math.random() * 16);
    addCoins(coins);
    addGems(gems);
    markDirty();
    audio.coins(10); audio.chime(7, 0.3); audio.sparkle(14, 0.3);
    sparks.burst(c.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 70, { speed: 2.6, up: 2, size: 0.07, life: 1.3, gravity: 3, drag: 1.2, color: () => [3, 2.2, 0.6] });
    ui.toast(`<b>Treasure!</b> +${formatBig(coins)} coins, +${gems} 💎 <small>(refills in 15 min)</small>`);
  }
  function collectRelic(r) {
    state.relics = state.relics || {};
    state.relics[r.i] = true;
    landmarks.sync(state);
    const n = Object.keys(state.relics).length;
    addGems(50);
    if (n >= RELIC_COUNT) addGems(1000);
    markDirty();
    audio.chime(12, 0.35); audio.sparkle(20, 0.35);
    sparks.burst(r.pos, 120, { speed: 3, size: 0.07, life: 1.4, drag: 1.4, color: () => [r.color.r * 3, r.color.g * 3, r.color.b * 3] });
    ui.toast(n >= RELIC_COUNT ? `<b>All ${RELIC_COUNT} relics found!</b> +1000 💎 and ×${relicMult().toFixed(1)} luck forever` : `<b>Relic ${n} / ${RELIC_COUNT} found!</b> +50 💎, +10% luck forever`);
    ui.updateHUD?.();
  }
  let mapImage = null;
  ui.mapProvider = () => {
    if (!mapImage) {
      // Top-down sketch of the cave, sampled once.
      const [x0, , z0] = BOUNDS.min, [x1, , z1] = BOUNDS.max, step = 1.5;
      const w = Math.ceil((x1 - x0) / step), hgt = Math.ceil((z1 - z0) / step);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = hgt;
      const cx = cv.getContext('2d'); const img = cx.createImageData(w, hgt);
      for (let j = 0; j < hgt; j++) for (let i = 0; i < w; i++) {
        const x = x0 + i * step, z = z0 + j * step;
        const gy = findFloor(x, z);
        const open = Number.isFinite(gy) && caveFieldAt(x, gy + 1.2, z) > 0.3;
        const k = (j * w + i) * 4;
        const lake = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.15) < LAKE.r;
        img.data[k] = open ? (lake ? 40 : 120) : 18; img.data[k + 1] = open ? (lake ? 170 : 100) : 16; img.data[k + 2] = open ? (lake ? 220 : 80) : 22; img.data[k + 3] = 255;
      }
      cx.putImageData(img, 0, 0);
      mapImage = { canvas: cv, x0, z0, step };
    }
    return {
      image: mapImage, player: player.pos, yaw: player.yaw,
      stations: Object.entries(STATIONS).map(([k, st]) => ({ x: st.x, z: st.z, label: STATION_INFO[k]?.label || k })),
      chests: landmarks.chests.map((c) => ({ x: c.pos.x, z: c.pos.z, open: c.target > 0 })),
      relics: landmarks.relics.map((r) => ({ x: r.pos.x, z: r.pos.z, taken: r.taken })),
      areas: [{ x: GREAT.x, z: GREAT.z, name: 'Great Cavern' }, { x: LAKE.x, z: LAKE.z, name: 'Crystal Lake' }, { x: SPIRE.x, z: SPIRE.z, name: 'Spire Hall' }, { x: 0, z: -3, name: 'Hub' }, ...features.areas],
      marks: features.mapMarks(),
      relicCount: Object.keys(state.relics || {}).length,
    };
  };

  function nearStation() {
    let best = null, bd = 3.4;
    for (const [k, s] of Object.entries(STATIONS)) {
      const d = Math.hypot(player.pos.x - s.x, player.pos.z - s.z);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  function applySetting(k) {
    const s = state.settings;
    if (k === 'sensitivity') player.sensitivity = s.sensitivity;
    if (k === 'fov') { camera.fov = s.fov; camera.updateProjectionMatrix(); }
    if (k === 'volume') audio.setVolume(s.volume);
    if (k === 'music') audio.setMusicVolume(s.music);
  }

  /** Step up from the loading preset to Medium: sharper image, bloom, depth of field, more particles. */
  function upgradeGraphics() {
    const m = QUALITY.medium;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, m.pixelRatio));
    post.applyQuality(m);
    for (const p of [sparks, smoke, feathers]) p.budget = m.particles;
    Object.assign(q, { pixelRatio: m.pixelRatio, dof: m.dof, bloom: m.bloom, particles: m.particles, grain: m.grain });
    resize();
  }

  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.setSize(w, h);
    for (const p of [sparks, smoke, feathers]) p.setViewportHeight(h * renderer.getPixelRatio());
    dust.mat.uniforms.uScale.value = h * 0.5 * renderer.getPixelRatio();
    race?.resize?.(w, h);
  };
  window.addEventListener('resize', resize);
  resize();

  // Compile every shader now (in parallel where the browser allows) instead of
  // stalling on the first frame.
  progress(0.9, 'Preparing shaders');
  await nextFrame();
  try { await renderer.compileAsync(scene, camera); await renderer.compileAsync(overlay, camera); } catch (e) { console.warn(e); }
  if (touch) setupTouch(() => mode);
  progress(1, 'Ready');
  document.getElementById('loading').classList.add('done');
  startAutosave();
  account.init();
  player.active = false;
  input.enabled = false;
  ui.setHudVisible(false);
  ui.showStart(() => {
    audio.init();
    audio.setVolume(state.settings.volume);
    audio.setMusicVolume(state.settings.music);
    audio.startAmbience();
    audio.setMusic('mine');
    mode = 'play';
    upgradeGraphics();
    ui.setHudVisible(true);
    setPlayable(true);
    input.lock();
    if (!hadSave) setTimeout(() => ui.toast(input.touch ? 'Drag to look, use the left stick to walk, aim at a glowing crystal and hold ⛏ to mine it.' : 'Aim at a glowing crystal and hold the left mouse button to mine it.'), 800);
  }, !hadSave);

  // ---------------------------------------------------------- main loop
  const clock = new THREE.Timer();
  clock.connect(document);
  let time = 0;
  const tmp = new THREE.Vector3();
  let fpsAcc = 0, fpsFrames = 0, slowSeconds = 0, warned = false;
  window.__game = { get features() { return features; }, mining, landmarks, rooms, account, scene, camera, player, renderer, crystals, post, viewmodel, reveal, dice, forge, get race() { return race; }, pet, ui, state, findOre, bus, get mode() { return mode; } };

  renderer.setAnimationLoop(() => {
    clock.update();
    const realDt = clock.getDelta();
    const rawDt = Math.min(window.__dtCap || 0.05, realDt);
    const ts = mode === 'reveal' ? reveal.timeScale : 1;
    const dt = rawDt * ts;
    time += rawDt;

    if (mode === 'race') {
      race.update(rawDt, time);
      sparks.update(rawDt); smoke.update(rawDt);
      ui.tick(rawDt);
      audio.updateListener(camera);
      fpsAcc += realDt; fpsFrames++;
      if (fpsAcc >= 1) { window.__fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; }
      return; // the race renders itself
    }

    // Player and camera.
    if (mode === 'roll' && rollLook) player.pitch += (rollLook.pitch - player.pitch) * Math.min(1, rawDt * 5);
    if (mode === 'play' && pitchReturn !== null) {
      player.pitch += (pitchReturn - player.pitch) * Math.min(1, rawDt * 4);
      if (Math.abs(pitchReturn - player.pitch) < 0.01 || input.dx || input.dy) pitchReturn = null;
    }
    if (mode === 'play' || mode === 'roll' || mode === 'start') {
      if (!features.riding) player.update(rawDt, state.settings.reduceFlashing);
      player.applyToCamera();
    }
    camera.updateMatrixWorld();
    headlamp.position.copy(camera.position).add(tmp.set(0.25, -0.15, 0).applyQuaternion(camera.quaternion));
    headlamp.target.position.copy(camera.position).add(tmp.set(0, 0, -6).applyQuaternion(camera.quaternion));
    headlamp.intensity = 18 * (0.12 + 0.88 * lanternDim);

    // Interaction prompt.
    if (mode === 'play' && !ui.isOpen) {
      const s = nearStation();
      const fp = s ? null : features.prompt();
      const ch = s || fp ? null : landmarks.nearChest(player.pos);
      ui.setPrompt(s ? `<kbd>E</kbd> ${STATION_INFO[s].label}` : fp || (ch ? '<kbd>E</kbd> Open treasure chest' : null));
      const rel = landmarks.touchedRelic(player.pos);
      if (rel) collectRelic(rel);
    }

    // World.
    for (const l of props.lanterns) l.update(time);
    worldDecor?.update(time);
    spectacle?.update(time);
    signature?.update(time, dt, { active: mode === 'play' && !ui.isOpen, post, audio });
    landmarks.update(time, dt);
    features.update(dt, time, { active: mode === 'play' && !ui.isOpen, post, hemi, hemiBase: 1.6 * lanternDim, scene });
    if (Math.floor(time / 10) !== lastChestSync) { lastChestSync = Math.floor(time / 10); landmarks.sync(state); }
    if (hub.anchors.questBang && Math.floor(time) !== lastBangCheck) { lastBangCheck = Math.floor(time); hub.anchors.questBang.visible = questsReady() > 0; }
    if (rooms.room) {
      if (mode === 'play' || mode === 'roll' || mode === 'reveal') rooms.tick({ x: +player.pos.x.toFixed(2), y: +player.pos.y.toFixed(2), z: +player.pos.z.toFixed(2), yaw: +player.yaw.toFixed(2), world: worldIndex(state), mining: !!input.mouseDown && mode === 'play' });
      avatars.update(dt, time);
    }
    for (const a of hub.animated) a(time);
    crystals.update(dt, player.pos, (c) => { audio.chime(-12 + Math.random() * 6, 0.08); smoke.burst(c.center, 6, { speed: 0.4, size: 0.25, life: 1, grow: 1.5, color: [0.5, 0.48, 0.46], alpha: 0.25 }); });
    tickCrystalMaterials(time);
    rockMat.userData.uniforms.uTime.value = time;
    mining.update(rawDt);
    sparks.update(dt); smoke.update(dt); feathers.update(dt); rockDebris.update(dt); shardDebris.update(dt);
    if (worldVisible) dust.update(time, camera.position);
    drips.update(dt, player.pos);
    pebbles.update(dt, player.pos);
    pet.update(dt, player);
    dice.update(rawDt, camera);
    if (mode === 'reveal') reveal.update(rawDt);
    if (mode === 'forge') forge.update(rawDt);
    viewmodel.update(rawDt, time, { speed: player.speedFactor, mining: mining.mining, bob: player.bob, glowColor: mining.target ? mining.target.crystal.color : null, glow: mining.target ? 0.6 + mining.target.crystal.crackShown * 2 : 0 });
    audio.updateListener(camera);
    ui.tick(rawDt);
    post.render(rawDt, time);

    // Gentle performance watchdog: suggest a lower preset if frames stay slow.
    fpsAcc += realDt; fpsFrames++;
    if (fpsAcc >= 1) {
      const fps = fpsFrames / fpsAcc;
      window.__fps = fps;
      slowSeconds = fps < 28 && mode === 'play' ? slowSeconds + 1 : 0;
      if (slowSeconds >= 6 && !warned && false) {
        warned = true;
        ui.toast('Running slowly? Lower the graphics preset in the menu (Esc).');
      }
      fpsAcc = 0; fpsFrames = 0;
    }
  });
}

boot().catch((e) => {
  console.error(e);
  note.textContent = 'Something went wrong while loading: ' + e.message;
});
