// SENJA GP simulation tests — run: node test/sim.test.mjs
// Verifies determinism (same seed + inputs = same race), that a full
// 12-kart race finishes with sane lap times, item bands, drift tiers,
// and that every circuit spline is a sane length with finite curvature.
import { CIRCUITS, ITEMS, RACERS } from '../game/src/data.js';
import { Race, buildTrack, rollItem, mulberry32 } from '../game/src/sim.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  ok ? pass++ : fail++;
};

check('12 racers', RACERS.length === 12);
check('4 circuits', CIRCUITS.length === 4);
check('10 items', ITEMS.length === 10);

for (const c of CIRCUITS) {
  const t = buildTrack(c);
  const finite = t.samples.every((p) => Number.isFinite(p.x + p.z + p.y + p.curve));
  check(`track ${c.id}`, finite && t.length > 900 && t.length < 2600, `${Math.round(t.length)}m`);
}

// Item bands: leaders never roll the star; parked racers cannot farm it.
{
  const rng = mulberry32(42);
  let leaderStar = 0, parkedStar = 0, backStar = 0;
  for (let i = 0; i < 4000; i++) {
    if (rollItem(rng, 1, 1, 0).id === 'star') leaderStar++;
    if (rollItem(rng, 12, 0.1, 300).id === 'star') parkedStar++;
    if (rollItem(rng, 12, 1, 300).id === 'star') backStar++;
  }
  check('leader cannot roll star', leaderStar === 0);
  check('parked racer cannot farm star', parkedStar === 0);
  check('racing backmarker can roll star', backStar > 0, `${backStar}/4000`);
}

// Full race with a simple autopilot for the player kart.
function runRace(seed) {
  const race = new Race({ circuit: CIRCUITS[0], mode: 'quick', difficulty: 0.97, playerIndex: 0, seed });
  let steps = 0;
  while (race.phase !== 'finished' && steps < 60 * 420) {
    const p = race.player;
    const ahead = race.track.at(p.s + 30);
    const targetLat = Math.max(-4.5, Math.min(4.5, -ahead.curve * 150));
    race.step(1 / 60, {
      gas: true,
      left: p.lat < targetLat - 0.4,
      right: p.lat > targetLat + 0.4,
      drift: Math.abs(ahead.curve) > 0.013 && p.speed > 24,
      item: !!p.item,
    });
    steps++;
  }
  return race;
}
const a = runRace(7);
const b = runRace(7);
check('race finishes', a.phase === 'finished', `${a.time.toFixed(1)}s`);
check('deterministic', a.time === b.time && a.player.s === b.player.s &&
  a.standings.map((r) => r.data.name).join() === b.standings.map((r) => r.data.name).join());
check('player best lap sane', a.player.bestLap > 25 && a.player.bestLap < 110, `${a.player.bestLap?.toFixed(1)}s`);
check('all 12 classified', a.results().length === 12);
check('positions unique', new Set(a.racers.map((r) => r.position)).size === 12);

// Drift tiers charge blue -> orange -> purple and release into a boost.
{
  const race = new Race({ circuit: CIRCUITS[0], mode: 'trial', playerIndex: 0, seed: 3 });
  race.phase = 'race';
  race.player.speed = 34;
  // Hold the kart at the sharpest corner so charge rate is corner-fed.
  let cornerS = 0, maxCurve = 0;
  race.track.samples.forEach((pt, i) => { if (Math.abs(pt.curve) > maxCurve) { maxCurve = Math.abs(pt.curve); cornerS = i * race.track.ds; } });
  const tiers = [];
  for (let i = 0; i < 60 * 5; i++) {
    race.player.s = cornerS;
    race.step(1 / 60, { gas: true, left: true, drift: true });
    if (race.player.drift.tier && tiers[tiers.length - 1] !== race.player.drift.tier) tiers.push(race.player.drift.tier);
    race.player.lat = 0; race.player.speed = Math.max(race.player.speed, 30);
  }
  // Releasing the steering decays charge (no straight-line farming).
  const chargeBefore = race.player.drift.charge;
  for (let i = 0; i < 60; i++) { race.player.s = cornerS; race.step(1 / 60, { gas: true, drift: true }); race.player.lat = 0; }
  check('drift charge decays without steering', race.player.drift.charge < chargeBefore);
  race.step(1 / 60, { gas: true });
  check('drift tiers 1-2-3', tiers.join() === '1,2,3', tiers.join());
  check('drift release boosts', race.player.boostT > 1.5, `${race.player.boostT.toFixed(1)}s`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
