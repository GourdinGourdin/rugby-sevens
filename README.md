# SEVENS — rugby sevens in the browser

A fast, realistic rugby sevens game in plain HTML5 + three.js, with no build step. You get motion-captured athletes, the 2026-27 Top 14, the
world's top 10 nations, 33 legends to collect in packs, a Sevens Cup, training drills and a pint duel at the club bar (*3ème mi-temps*).

- **Play:** serve the folder (`python3 -m http.server 8765`) and open http://localhost:8765/. You can also open `index.html` directly,
  but then the offline mode is unavailable.
- **Website:** `site/index.html`.
- **Install:** on a phone, use "Add to home screen". The service worker makes the game playable offline.

## Controls
Move with arrows / WASD (ZQSD works on AZERTY) · Sprint: Shift · Smart pass: Space · Pass up / down: J / K · Sidestep: E · Hand-off: F ·
Kick (hold) / dive tackle: L · Pause: P or Esc. Gamepads and touch screens are supported.

## Project layout
| Path | What |
|---|---|
| `src/engine.js` | Rules, physics and AI. It has no DOM access and runs headless in Node. |
| `src/render3d.js` | three.js match renderer: stadium, crowd, players, broadcast HUD. `render.js` is the 2D fallback. |
| `src/athlete3d.js` + `src/data/athlete.js` | The realistic athlete: mesh, skeleton, mocap clips, kit and skin shader. |
| `src/portraits.js` | Card portraits and hero renders, made from the athlete or taken from real photos. |
| `src/cards.js`, `src/packs.js` | Cards, the pack store and the pack opening with walkouts. |
| `src/ui.js`, `src/theme.css`, `src/brand.js` | Menus, design layer and brand. |
| `src/pint.js`, `src/pint3d.js` | The pub mini-game. |
| `src/cup.js`, `src/practice.js`, `src/daily.js` | Sevens Cup, training, welcome pack and daily streak. |
| `tools/athlete/` | Builds `src/data/athlete.js` from MakeHuman and the Quaternius animation library. |
| `tools/photos/` | Fetches free-licence player photos from Wikimedia Commons for the cards. |
| `tools/site/` | Captures the website images and renders the app icons. |
| `tests/` | Headless simulations: `node tests/sim.js`, `node tests/human.js 4 normal`, `node tests/pint.js`. |

## Credits
- Athlete body and face: [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh and targets (CC0).
- Motion capture: [Quaternius Universal Animation Library](https://quaternius.com) (CC0), via the
  [glTF mirror](https://github.com/J-Ponzo/gltf-universal-animation-library).
- three.js (MIT). Fonts: Unbounded, Inter and Bebas Neue (SIL Open Font License), served by Google Fonts.
- Player photos, when present, are listed in `CREDITS-PHOTOS.md`.

SEVENS is an independent fan project. It is not affiliated with the LNR, World Rugby, any union or any club. Player names follow the
public squads, and all ratings are our own.
