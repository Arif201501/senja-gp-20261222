// SENJA GP: 12 racers, 4 sunset circuits, 10 position-weighted items,
// 3-stage drift turbo, slipstream, rocket start, cup + ghost time trial
//
// Entry program (Node 22, standard library only). The game is this
// repository's game/ folder: plain static files a desktop or phone browser
// loads offline (game/index.html plus its ES modules, no library, no
// network request, no assets — every kart, palm, neon sign, lantern and
// sound is drawn or synthesised in code). This program hands it in: it
// copies game/ and screenshots/ from beside this file to /output and
// writes /output/dossier.json, the summary the judge reads, with the
// vendored make.fun library in vendor/makefun-game.ts (the kit's copy,
// unchanged).
//
// The game: a kart racer across an Indonesian archipelago at sunset.
// 12 racers with distinct speed/accel/handling/weight/drift stats race
// 3 laps on 4 spline circuits with genuinely different grip — Pantai Senja
// (dry beach, 1.47 km), Kota Neon (rain-slick city, 1.64 km, 78% grip),
// Gunung Kabut (foggy switchbacks, 1.60 km, big elevation) and Pasar Malam
// (lantern night market, 1.73 km). Core skill is the 3-stage drift turbo
// (blue/orange/purple sparks, release to boost), layered with a rocket
// start window, slipstream bursts, trick boosts off ramps, boost pads,
// coin arcs, kart-to-kart weight collisions and off-road slowdown.
// 10 original items roll from position bands with anti-sandbagging (the
// strong items need real racing speed and a real gap to the leader, so
// parking at the back cannot farm them): leaf turbos, sunset star, shell
// shield, banana peel, coconut-oil slick, straight-flying chilli rocket
// (dodgeable, never homes on the leader), local rain, coin magnet and
// garuda wings. Modes: 4-race Grand Prix cup (15-12-10-9-8-7-6-5-4-3-2-1
// points), Quick Race, and Ghost Time Trial (your best run replays as a
// translucent ghost). 3 AI difficulties, racing-line AI with hazard
// avoidance and rubber-banding capped at +/-4%, keyboard/gamepad/touch,
// auto-accelerate option, synthesised engine/music/SFX with mute, and a
// deterministic fixed-step simulation (seeded RNG; test/sim.test.mjs
// verifies a full 12-kart race reproduces exactly).
//
// Screenshots (screenshots/, first by name is the cover) are real renders
// of staged mid-race states whose HUD, standings tower, minimap, gaps and
// lap agree: ?shot=cover (Pantai Senja pack, lap 2, P4, purple sparks),
// ?shot=neon (rain, final lap, P7), ?shot=fog (P2 slipstream, shield up)
// and ?shot=pasar (ghost time trial, wings + magnet). shots.json lists
// the exact queries; all four are 1280x720 JPEGs.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps, so a local run refuses exactly what the grader would.
const caps: DossierCaps = {
  text_max_bytes: DOSSIER_MAX_BYTES,
  screenshots: { max: DOSSIER_MAX_IMAGES, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: GAME_PATH_MAX_BYTES,
};
void INDEX_HTML_MAX_BYTES;
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('SENJA GP dossier written to', join(out, 'dossier.json'));
} catch (err) {
  if (err instanceof DossierError) {
    console.error('dossier refused:', err.message);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
