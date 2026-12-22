# senja-gp-20261222

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/Arif201501/senja-gp-20261222/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/Arif201501/senja-gp-20261222/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**SENJA GP** — a kart racer across an Indonesian archipelago at sunset: **12 racers, 4 circuits, 10 position-weighted items, 3-stage drift turbo, slipstream, rocket start, grand prix cup + ghost time trial.** Plain static files, no dependencies, no assets: every kart, palm, neon sign, lantern, crowd and sound is drawn or synthesised in code.

![Pantai Senja mid-pack, purple drift sparks](screenshots/1-cover.jpg)
![Kota Neon rain, final lap](screenshots/2-neon.jpg)
![Gunung Kabut fog, slipstreaming the leader](screenshots/3-fog.jpg)
![Pasar Malam ghost time trial](screenshots/4-pasar.jpg)

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

Or open `game/index.html` through any static server. Tests: `node test/sim.test.mjs` (17 checks: determinism, item bands, drift tiers, full-race finish).

## The racing

- **12 racers** with distinct speed / accel / handling / weight / drift stats and traits (drift artist, rocket starter, rain specialist…); pick yours from the grid with stat bars; traits are mechanical too (Citra's longer rocket start, Laras's rain grip, Kirana's faster slipstream, Jaya's longer boost pads).
- **4 spline circuits, 3 laps each, different grip**: Pantai Senja beach 1.47 km (dry, petals), Kota Neon 1.64 km (rain, 78% grip), Gunung Kabut 1.60 km (fog, switchbacks, big elevation), Pasar Malam 1.73 km (lantern night market).
- **3-stage drift turbo**: hold drift and keep steering through corners — blue sparks at about 0.65 s, orange at about 1.5 s, purple at about 2.6 s (drift stat and grip shift the timing) — release to boost. Charge decays if you stop steering, so it cannot be farmed on a straight. Low-grip circuits charge slower and slide wider.
- **Rocket start** (gas in the last blink of the countdown; too early bogs you down), **slipstream** bursts from sitting in a rival's wake, **trick boosts** off ramps, boost pads, coin arcs (+speed), weight-based kart collisions, off-road slowdown, soft walls.
- **10 original items, position-weighted with anti-sandbagging**: Turbo Daun, Turbo Ganda, Bintang Senja (invincible), Perisai Kerang (shield), Kulit Pisang, Minyak Kelapa (wide slick), Roket Cabai (straight-flying, dodgeable, never homes on the leader), Hujan Lokal (slows karts ahead), Magnet Koin, Sayap Garuda (glide over hazards). Leaders roll defence; the strongest items only appear for a backmarker who is actually racing fast and far behind — parking cannot farm them.
- **Modes**: Grand Prix cup (4 races, 15-12-10-9-8-7-6-5-4-3-2-1 points, champion table), Quick Race, Ghost Time Trial (best run saved and replayed as a translucent ghost with live gap).
- **AI**: racing-line following, corner-speed judgement, hazard and slower-kart avoidance, seeded mistakes, item use, rubber-banding capped at ±4%; 3 difficulties (Santai / Normal / Legenda).
- **HUD**: position + gaps, live 12-kart standings tower, lap/time/best/last, minimap with all 12 karts, item slot with roulette, coins, speedometer, 3-segment drift charge bar, banners.
- **Input & audio**: keyboard, gamepad, touch buttons, auto-accelerate option, pause/restart/mute, quality toggle; fully synthesised engine (pitch follows speed), drift/item/countdown SFX and a per-biome music loop — no audio files.
- **Deterministic**: fixed-step simulation with a seeded RNG and no DOM/Date/Math.random in the sim, so the same seed + inputs reproduce a race exactly (verified in `test/sim.test.mjs`).

## Controls

| Action | Keys |
| --- | --- |
| Gas / brake-reverse | W S or ↑ ↓ |
| Steer | A D or ← → |
| Drift (trick in the air) | Shift or K |
| Use item | Space or J |
| Pause / restart / mute | P / R / M |

## Layout

- `game/index.html` + `game/src/` — the game (`data.js` racers/circuits/items, `sim.js` deterministic simulation, `render.js` perspective spline renderer + HUD, `audio.js` synth, `main.js` shell/modes/input).
- `main.ts` — entry program: copies `game/` + `screenshots/` to `/output` and writes the judge dossier via the vendored make.fun library.
- `serve.ts` — zero-dependency local server. `shots.json` — screenshot staging queries. `test/sim.test.mjs` — simulation tests.

---

<sub>Entered on [make.fun](https://make.fun/?ref=3dhrshbb&utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
