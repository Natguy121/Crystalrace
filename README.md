# Crystal Mine

A 3D mining game for desktop browsers, built with Three.js and WebGL. Mine glowing
crystals, roll your dice, watch the ore inside reveal itself, then sell it, upgrade your
pickaxe, buy a pet and race it for coins.

Everything you see and hear is generated in code: the cave, textures, models, particles,
music and sound effects. There are no image, model or audio files.

## Running it

```bash
npm install
npm run dev      # local server with hot reload (opens game.html, the source page)
npm run build    # production build in dist/, also copied to index.html + assets/ for GitHub Pages
npm run preview  # serve the production build
npm test         # drop-rule and number-format tests (Node 20+)
```

Open the page in a desktop browser with WebGL 2 (current Chrome, Edge, Firefox or Safari).

## Controls

| In the mine | |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Look | Mouse (click the game to capture it). Where the mouse can't be captured, drag to look or use the arrow keys |
| Mine | Hold left mouse button on a crystal |
| Jump / sprint | `Space` / `Shift` |
| Use a station | `E` near the Pickaxe Forge, Pet Shop, Collection Book or Race Track gate |
| Inventory | `I` or `Tab` |
| Collection book | `B` |
| Menu and settings | `Esc` |
| Developer tools | `F2` |
| Skip a roll or a repeat reveal | Click |

| Racing | |
| --- | --- |
| Steer | `A` / `D` |
| Accelerate / brake | `W` / `S` |
| Jump | `Space` |
| Boost (refill it from blue crystals on the track) | `Shift` |
| Pet ability | `Q` |

## How it plays

1. Aim at a crystal and hold the mouse button. Each swing cracks it; the fourth shatters it.
2. Your dice are thrown onto the floor. **Luck = every die × pickaxe power × pet multiplier × world multiplier.**
   The result is decided before the dice land; the physics is then simulated so the dice
   genuinely come to rest showing those numbers.
3. **Drop rule.** Ores are checked from #70 down to #2. Each succeeds with chance
   `min(1, Luck ÷ R)` where `R` is its "1 in R" rarity; the first success wins, and if none
   does you get Stone. Very high luck therefore stops the weakest ores from dropping.
4. **Variants** are rolled separately and luck doesn't affect them: Shiny (1 in 25, ×3 value)
   and Rainbow (1 in 500, ×15 value).
5. The ore is revealed with a sequence for its tier (17 in all, from a dust puff for Common
   to the mine being unmade and rebuilt for ???). Secret and above open with a fake-out glow of
   a lower tier. The first find of each tier always plays in full; later ones can be skipped.
   Legendary and above also post a server-style banner and go into Recent Finds.
6. Sell from the inventory (Sell one, Sell all, or Auto-sell below a chosen tier). Shiny and
   Rainbow ores are never auto-sold, and Sell all keeps them too.
7. **Worlds.** Every 3 pickaxes opens a new world with doubled luck: World 1 (pickaxes 1–3) ×1,
   World 2 (4–6) ×2, World 3 (7–9) ×4, World 4 (10–12) ×8. Your world is set by the best
   pickaxe you own, and each world tints the cave.
8. Buy pickaxes at the forge (each purchase plays a short forging scene) and pets at the pet
   shop. Your pet follows you around and multiplies your luck.
8. Race your pet in six leagues. A short cutscene grows it to riding size, then six riders
   run three laps. Better pets are faster, but steering, jumps, boosts and abilities decide
   close races. The top three win coins; 4th to 6th win nothing.

Large numbers use suffixes with up to three digits: K, M, B, T, Qa, Qi, Sx, Sp, Oc, No, Dc,
UDc, DDc (each ×1,000; 1 UDc = 10^36). Values are ordinary JavaScript doubles.

## Settings

The game loads on its lightest graphics so it starts fast, then switches to Medium when you enter the mine. The menu (`Esc`) has **Reduce flashing and
shake**, Fast Roll, auto-sell, mouse sensitivity, field of view, volume, music, and a reset
button. Progress saves automatically to `localStorage` in your browser.

## Developer panel (`F2`)

- Give any amount of coins (accepts suffixes, for example `1T` or `5Qi`).
- Unlock every pickaxe and pet.
- Force any tier's reveal, with any variant.
- Simulate 100,000 rolls with your current pickaxe and pet, and compare the observed drop
  counts with the exact expected odds for every ore.

## Editing the game data

All game data lives in plain files under `src/data/`:

| File | Contents |
| --- | --- |
| `ores.js` | The 70 ores: name, tier, rarity and sell value (suffixed strings such as `"4.5K"` are fine) |
| `tiers.js` | The 17 tiers: colours, reveal lengths, ore ranges and fake-out tiers |
| `pickaxes.js` | The 12 pickaxes: dice count, power and price |
| `pets.js` | The 8 pets: price, luck multiplier, race speed and ability |
| `leagues.js` | The 6 race leagues: entry fee, prizes and rival speed |

## Code layout

| Folder | What it does |
| --- | --- |
| `src/world/` | Cave signed-distance field and mesh, crystals, props, hub stations |
| `src/player/` | First-person controller, pickaxe viewmodel, following pet |
| `src/game/` | Mining, dice, drop rule, reveal director, forging scene |
| `src/race/` | Race track and race mode (AI, abilities, growth cutscene, podium) |
| `src/models/` | Procedural pickaxes, pets, ores and the rider |
| `src/gfx/` | Procedural textures, noise, particles, post-processing, 3D text, quality presets |
| `src/audio/` | Web Audio engine: positional effects, ambience and music |
| `src/ui/` | HUD, panels, shop and book previews, styles |
| `src/core/` | Save, input, events, random numbers, big-number formatting |

## Assets and licences

**Art and sound:** none are loaded from files. Every texture (rock, wood, metal, fur, scales,
star fields, runes, dice faces, text), every model (cave, crystals, 70 ores, 12 pickaxes,
8 pets, rider, track, crowd, props), every particle sprite and every sound and music track
is generated at runtime by the code in this repository.

**Fonts** (loaded from Google Fonts, all under the SIL Open Font License 1.1):

- Cinzel, by Natanael Gama
- Barlow and Barlow Condensed, by Jeremy Tribby

If the fonts can't be reached the game falls back to Georgia and Arial.

**Libraries:**

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| [three.js](https://threejs.org) | 0.187.0 | MIT | Rendering, post-processing passes (GTAO, bokeh, bloom, SMAA), RoundedBoxGeometry, RoomEnvironment |
| [cannon-es](https://github.com/pmndrs/cannon-es) | 0.20.0 | MIT | Dice physics |
| [Vite](https://vitejs.dev) | 8.4.1 | MIT | Development server and build (not shipped) |

## Accounts and cloud saves (Firebase)

Accounts are off until you add a Firebase config. With it, players can create a player
(username and password), sign in from the start screen or the menu, and their progress saves
to Firestore and follows them between devices. Without it the game saves only in the browser.

1. In the [Firebase console](https://console.firebase.google.com) create a project and add a
   **Web app**. Copy its config object into `src/net/firebase-config.js`.
2. **Authentication → Sign-in method:** enable **Email/Password**.
3. **Authentication → Settings → Authorized domains:** add `natguy121.github.io` (or your domain).
4. **Firestore Database:** create a database, then set these rules so each player can only
   read and write their own save:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{db}/documents {
       match /players/{uid} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
       match /leaderboard/{uid} {
         allow read: if true;
         allow write: if request.auth != null && request.auth.uid == uid;
       }
       match /rooms/{room} {
         allow read: if request.auth != null;
         allow create: if request.auth != null && request.resource.data.host == request.auth.uid;
         allow update: if request.auth != null;
         match /players/{uid} {
           allow read: if request.auth != null;
           allow write: if request.auth != null && request.auth.uid == uid;
         }
         match /chat/{msg} {
           allow read: if request.auth != null;
           allow create: if request.auth != null && request.resource.data.uid == request.auth.uid
                         && request.resource.data.text is string && request.resource.data.text.size() <= 140;
         }
       }
     }
   }
   ```
5. Run `npm run build`, then commit and push.

Usernames are 3 to 16 letters, numbers or `_`. Firebase Auth needs an email, so each
username is stored as `username@players.crystalrace.game`, a placeholder that never receives
mail (so there is no password reset by email). Each player is one document, `players/{uid}`, with `name`, `coins`, `lifetimeCoins`,
`racesWon`, `savedAt` and `save` (the full game state as JSON). When a player signs in, the
newer of the cloud save and the browser save wins. Firebase is loaded from Google's CDN
(`www.gstatic.com/firebasejs`) only when a config is set.
