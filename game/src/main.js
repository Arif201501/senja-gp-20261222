// SENJA GP — game shell: menu, modes (grand prix cup / quick race / ghost
// time trial), keyboard + gamepad + touch input, fixed-step loop, banners,
// results and cup standings. Simulation lives in sim.js, drawing in
// render.js, synth audio in audio.js. ?shot=cover|neon|fog|pasar stages a
// deterministic mid-race frame for screenshots.

import { RACERS, CIRCUITS, ITEMS, DIFFICULTIES, CUP_POINTS } from './data.js';
import { Race, buildTrack } from './sim.js';
import { Renderer, fmtTime } from './render.js';
import { GameAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const renderer = new Renderer(canvas);
const audio = new GameAudio();

const state = {
  screen: 'menu', // menu | race | results
  mode: 'quick',
  circuitIdx: 0,
  racerIdx: 0,
  difficulty: DIFFICULTIES[1],
  autoAccel: false,
  paused: false,
  race: null,
  banner: null, subBanner: null, bannerUntil: 0,
  cup: null, // {round, points: Map, wins: Map}
  finishShownAt: 0,
  lastCountBeep: 99,
};

const keys = {};
const touch = { gas: false, brake: false, left: false, right: false, drift: false, item: false };
let itemQueued = false;

// ---------- menu construction ----------
function buildMenu() {
  $('diffRow').innerHTML = DIFFICULTIES.map((d) =>
    `<button data-diff="${d.id}" class="${d === state.difficulty ? 'sel' : ''}">${d.name}</button>`).join('');
  $('itemList').innerHTML = ITEMS.map((it) =>
    `<div><b>${it.name}</b> — ${it.blurb} <span style="color:#8d7fb8">(P${it.band[0]}–${it.band[1]})</span></div>`).join('');
  $('circuitRow').innerHTML = CIRCUITS.map((c, i) => {
    const track = buildTrack(c);
    return `<button class="circuit ${i === state.circuitIdx ? 'sel' : ''}" data-circuit="${i}">
      <div class="art" style="background:linear-gradient(180deg, ${c.sky[0]}, ${c.sky[1]} 45%, ${c.sky[2]} 78%, ${c.sky[3]})"></div>
      <div class="meta"><b>${c.name}</b><span>${c.sub}<br>${(track.length / 1000).toFixed(2)} km · ${c.laps} laps · grip ${Math.round(c.grip * 100)}%</span></div>
    </button>`;
  }).join('');
  $('racerRow').innerHTML = RACERS.map((r, i) => `
    <button class="racer ${i === state.racerIdx ? 'sel' : ''}" data-racer="${i}" title="${r.trait}">
      <div class="helmet" style="background:${r.helmet}; box-shadow: inset 0 -8px 0 ${r.kart}"></div>
      <b>${r.name}</b><span>${r.trait}</span>
      <div class="bars">
        <i style="--v:${Math.round(r.speed * 100)}%"></i>
        <i style="--v:${Math.round(r.accel * 100)}%"></i>
        <i style="--v:${Math.round(r.handling * 100)}%"></i>
        <i style="--v:${Math.round(r.drift * 100)}%"></i>
      </div>
    </button>`).join('');
}

function refreshMenuSelection() {
  document.querySelectorAll('#modeRow button').forEach((b) => b.classList.toggle('sel', b.dataset.mode === state.mode));
  document.querySelectorAll('#diffRow button').forEach((b) => b.classList.toggle('sel', b.dataset.diff === state.difficulty.id));
  document.querySelectorAll('[data-circuit]').forEach((b) => b.classList.toggle('sel', Number(b.dataset.circuit) === state.circuitIdx));
  document.querySelectorAll('[data-racer]').forEach((b) => b.classList.toggle('sel', Number(b.dataset.racer) === state.racerIdx));
  $('startBtn').textContent = state.mode === 'cup' ? 'START CUP — RACE 1/4 →'
    : state.mode === 'trial' ? 'START TIME TRIAL →' : 'START RACE →';
}

$('modeRow').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.mode = b.dataset.mode; refreshMenuSelection();
});
$('diffRow').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.difficulty = DIFFICULTIES.find((d) => d.id === b.dataset.diff); refreshMenuSelection();
});
$('circuitRow').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.circuitIdx = Number(b.dataset.circuit); refreshMenuSelection(); startDemo();
});
$('racerRow').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.racerIdx = Number(b.dataset.racer); refreshMenuSelection(); startDemo();
});
$('autoAccel').addEventListener('change', (e) => { state.autoAccel = e.target.checked; });
$('qualityLow').addEventListener('change', (e) => { renderer.quality = e.target.checked ? 'low' : 'high'; });
$('startBtn').addEventListener('click', () => {
  audio.ensure();
  if (state.mode === 'cup') {
    state.cup = { round: 0, points: new Map(), wins: new Map() };
    state.circuitIdx = 0;
  }
  startRace();
});
function unscoreCupRound() {
  if (state.cup && state.cup.scoredRound === state.cup.round && state.cup.roundPoints) {
    for (const rp of state.cup.roundPoints) {
      state.cup.points.set(rp.idx, (state.cup.points.get(rp.idx) || 0) - rp.pts);
      if (rp.win) state.cup.wins.set(rp.idx, (state.cup.wins.get(rp.idx) || 0) - 1);
    }
    state.cup.scoredRound = -1;
    state.cup.roundPoints = null;
  }
}
$('againBtn').addEventListener('click', () => { audio.ensure(); unscoreCupRound(); startRace(); });
$('menuBtn').addEventListener('click', showMenu);
$('nextBtn').addEventListener('click', () => {
  audio.ensure();
  if (state.cup && state.cup.round < 3) {
    state.cup.round++;
    state.circuitIdx = state.cup.round;
    startRace();
  } else if (!state.cup && state.mode === 'quick') {
    state.circuitIdx = (state.circuitIdx + 1) % CIRCUITS.length;
    startRace();
  } else {
    showMenu();
  }
});

// ---------- race flow ----------
function ghostKey(circuit) { return `senja-gp-ghost-${circuit.id}`; }
function loadGhost(circuit) {
  try {
    const raw = localStorage.getItem(ghostKey(circuit));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function startRace() {
  const circuit = CIRCUITS[state.circuitIdx];
  const ghost = state.mode === 'trial' ? loadGhost(circuit) : null;
  state.ghostAtStart = ghost;
  state.race = new Race({
    circuit,
    mode: state.mode === 'trial' ? 'trial' : 'quick',
    difficulty: state.difficulty.ai,
    playerIndex: state.racerIdx,
    seed: (Date.now() % 100000) + state.circuitIdx * 131,
    ghost,
  });
  state.screen = 'race';
  state.paused = false;
  state.lastCountBeep = 99;
  state.banner = state.cup ? `CUP RACE ${state.cup.round + 1}/4` : circuit.name;
  state.subBanner = circuit.sub;
  state.bannerUntil = performance.now() + 2600;
  $('menu').classList.remove('show');
  $('results').classList.remove('show');
  $('touch').classList.add('on');
  audio.startMusic(circuit.id);
}

function startDemo() {
  // Attract mode behind the menu: the chosen racer autopilots the chosen
  // circuit against the full field.
  state.race = new Race({
    circuit: CIRCUITS[state.circuitIdx], mode: 'quick',
    difficulty: 0.97, playerIndex: state.racerIdx, seed: 20261222,
  });
  state.race.phase = 'race';
  for (let i = 0; i < 60 * 14; i++) stepRace(1 / 60, autopilot(state.race));
}

function showMenu() {
  state.screen = 'menu';
  state.cup = null;
  $('results').classList.remove('show');
  $('menu').classList.add('show');
  $('touch').classList.remove('on');
  audio.stopMusic();
  audio.engine(0, false, false);
  buildMenu(); refreshMenuSelection();
  startDemo();
}

function autopilot(race) {
  const p = race.player;
  const ahead = race.track.at(p.s + 30 + p.speed * 0.5);
  const targetLat = Math.max(-4.5, Math.min(4.5, -ahead.curve * 150));
  return {
    gas: true,
    left: p.lat < targetLat - 0.4,
    right: p.lat > targetLat + 0.4,
    drift: Math.abs(ahead.curve) > 0.013 && p.speed > 24,
    item: !!p.item,
  };
}

function readInput() {
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
  let steer = 0, gas = false, brake = false, drift = false;
  if (gp) {
    steer = Math.abs(gp.axes[0] || 0) > 0.18 ? gp.axes[0] : 0;
    gas = !!(gp.buttons[7]?.pressed || gp.buttons[0]?.pressed);
    brake = !!(gp.buttons[6]?.pressed || gp.buttons[1]?.pressed);
    drift = !!(gp.buttons[5]?.pressed || gp.buttons[4]?.pressed);
    if (gp.buttons[2]?.pressed || gp.buttons[3]?.pressed) itemQueued = true;
  }
  const input = {
    gas: gas || keys.ArrowUp || keys.KeyW || touch.gas || (state.autoAccel && state.race?.phase === 'race'),
    brake: brake || keys.ArrowDown || keys.KeyS || touch.brake,
    left: keys.ArrowLeft || keys.KeyA || touch.left || steer < -0.2,
    right: keys.ArrowRight || keys.KeyD || touch.right || steer > 0.2,
    drift: drift || keys.ShiftLeft || keys.ShiftRight || keys.KeyK || touch.drift,
    item: itemQueued || touch.item,
    trick: false,
  };
  input.trick = input.drift;
  itemQueued = false;
  return input;
}

function handleEvents(race) {
  for (const ev of race.events.splice(0)) {
    audio.event(ev.type);
    const p = race.player;
    const show = (banner, sub, ms = 1900) => {
      state.banner = banner; state.subBanner = sub;
      state.bannerUntil = performance.now() + ms;
    };
    switch (ev.type) {
      case 'go': show('GO!', null, 900); break;
      case 'rocketStart': show('ROCKET START!', 'Perfect launch', 1500); break;
      case 'bogged': show('BOGGED DOWN', 'Too early on the gas', 1700); break;
      case 'lap': show(`LAP ${ev.lap}`, `Last lap ${fmtTime(ev.lapTime)}`, 1700); break;
      case 'finalLap': show('FINAL LAP!', `Last lap ${fmtTime(ev.lapTime)}`, 2100); break;
      case 'itemGet': {
        const item = ITEMS.find((i) => i.id === ev.item);
        if (item) show(item.name.toUpperCase(), item.blurb, 1300);
        break;
      }
      case 'driftBoost': if (ev.tier === 3) show('PURPLE TURBO!', null, 1100); break;
      case 'slipstream': show('SLIPSTREAM!', null, 1000); break;
      case 'trick': show('TRICK BOOST!', null, 1100); break;
      case 'hit': renderer.burst(p.s, p.lat, '#ffd23c', 30); show('SPUN OUT!', null, 1200); break;
      case 'shieldBlock': show('SHIELD BLOCKED IT!', null, 1300); break;
      case 'coin': renderer.burst(p.s, p.lat, '#ffd23c', 7); break;
      case 'finish': onFinish(); break;
    }
  }
}

function stepRace(dt, input) {
  const race = state.race;
  if (!race) return;
  if (race.phase === 'countdown') {
    const n = Math.ceil(race.countdown);
    if (n !== state.lastCountBeep && n >= 1 && n <= 3) {
      state.lastCountBeep = n;
      audio.event('countBeep');
    }
  }
  race.step(dt, input);
  renderer.tick(race, dt);
  handleEvents(race);
}

function onFinish() {
  if (state.screen !== 'race') return; // menu demo finishing is not a result
  const race = state.race;
  const p = race.player;
  renderer.burst(p.s, p.lat, '#ffd23c', 60);
  renderer.burst(p.s + 4, p.lat, '#ff3c78', 40);
  state.banner = state.mode === 'trial' ? 'TIME TRIAL DONE' : `FINISH — P${p.position}`;
  state.subBanner = `Best lap ${fmtTime(p.bestLap)}`;
  state.bannerUntil = performance.now() + 2400;
  if (state.mode === 'trial') {
    const prev = loadGhost(race.circuit);
    if (race.ghostRecord.length > 50 && race.time > 20 && (!prev || race.time < prev.time)) {
      try {
        localStorage.setItem(ghostKey(race.circuit), JSON.stringify({
          time: race.time, samples: race.ghostRecord,
        }));
        state.subBanner += ' · New ghost saved!';
      } catch { /* storage full/blocked: race still counts */ }
    }
  }
  if (state.cup && state.cup.scoredRound !== state.cup.round) {
    state.cup.scoredRound = state.cup.round;
    state.cup.roundPoints = race.results().map((row, i) => ({ idx: race.standings[i].idx, pts: CUP_POINTS[i], win: i === 0 ? 1 : 0 }));
    for (const rp of state.cup.roundPoints) {
      state.cup.points.set(rp.idx, (state.cup.points.get(rp.idx) || 0) + rp.pts);
      if (rp.win) state.cup.wins.set(rp.idx, (state.cup.wins.get(rp.idx) || 0) + 1);
    }
  }
  state.finishShownAt = performance.now() + 2300;
  audio.stopMusic();
}

function showResults() {
  const race = state.race;
  state.screen = 'results';
  $('touch').classList.remove('on');
  const p = race.player;
  let title, sub, rows;
  if (state.mode === 'trial') {
    const ghost = state.ghostAtStart;
    title = 'TIME TRIAL';
    sub = `${race.circuit.name} · total ${fmtTime(race.time)} · best lap ${fmtTime(p.bestLap)}` +
      (ghost ? ` · ghost ${fmtTime(ghost.time)}` : '');
    rows = `<tr><th>RACER</th><th>TOTAL</th><th>BEST LAP</th><th>COINS</th></tr>
      <tr class="me"><td><span class="chip" style="background:${p.data.kart}"></span>${p.data.name} (you)</td>
      <td>${fmtTime(race.time)}</td><td>${fmtTime(p.bestLap)}</td><td>${p.coins}</td></tr>` +
      (ghost ? `<tr><td><span class="chip" style="background:#cfe8ff"></span>GHOST</td>
        <td>${fmtTime(ghost.time)}</td><td>—</td><td>—</td></tr>` : '');
    $('nextBtn').style.display = 'none';
  } else if (state.cup) {
    const final = state.cup.round === 3;
    title = final ? 'CUP CHAMPION' : `CUP — AFTER RACE ${state.cup.round + 1}/4`;
    sub = `${race.circuit.name} · you finished P${p.position} · best lap ${fmtTime(p.bestLap)}`;
    const table = [...state.cup.points.entries()]
      .map(([idx, pts]) => ({ idx, pts, wins: state.cup.wins.get(idx) || 0 }))
      .sort((a, b) => b.pts - a.pts || b.wins - a.wins);
    rows = `<tr><th>#</th><th>RACER</th><th>POINTS</th><th>WINS</th></tr>` + table.map((row, i) =>
      `<tr class="${row.idx === state.racerIdx ? 'me' : ''}"><td>${i + 1}</td>
       <td><span class="chip" style="background:${RACERS[row.idx].kart}"></span>${RACERS[row.idx].name}${row.idx === state.racerIdx ? ' (you)' : ''}</td>
       <td>${row.pts}</td><td>${row.wins}</td></tr>`).join('');
    $('nextBtn').style.display = final ? 'none' : '';
    $('nextBtn').textContent = final ? 'Menu' : `Next: ${CIRCUITS[state.cup.round + 1].name} →`;
  } else {
    title = p.position === 1 ? 'VICTORY!' : `FINISH — P${p.position}`;
    sub = `${race.circuit.name} · best lap ${fmtTime(p.bestLap)} · ${p.coins} coins`;
    rows = `<tr><th>#</th><th>RACER</th><th>GAP</th><th>BEST LAP</th><th>PTS</th></tr>` +
      race.results().map((row) =>
        `<tr class="${row.isPlayer ? 'me' : ''}"><td>${row.position}</td>
         <td><span class="chip" style="background:${RACERS.find((r) => r.name === row.name).kart}"></span>${row.name}${row.isPlayer ? ' (you)' : ''}</td>
         <td>${row.position === 1 ? '—' : `-${Math.round(row.gap)}m`}</td>
         <td>${fmtTime(row.bestLap)}</td><td>${row.points}</td></tr>`).join('');
    $('nextBtn').style.display = '';
    $('nextBtn').textContent = `Next circuit: ${CIRCUITS[(state.circuitIdx + 1) % 4].name} →`;
  }
  $('resultsTitle').textContent = title;
  $('resultsSub').textContent = sub;
  $('resultsTable').innerHTML = rows;
  $('results').classList.add('show');
}

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'KeyJ') itemQueued = true;
  if (e.code === 'KeyM') audio.setMuted(!audio.muted);
  if ((e.code === 'KeyP' || e.code === 'Escape') && state.screen === 'race') {
    state.paused = !state.paused;
    if (state.paused) {
      state.bannerRemaining = Math.max(0, state.bannerUntil - performance.now());
      audio.stopMusic(); audio.engine(0, false, false);
    } else {
      state.bannerUntil = performance.now() + (state.bannerRemaining || 0);
      if (state.race) audio.startMusic(state.race.circuit.id);
    }
  }
  if (e.code === 'KeyR' && state.screen === 'race') { unscoreCupRound(); startRace(); }
  if (e.code === 'Enter' && state.screen === 'menu') $('startBtn').click();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });
for (const [id, key] of [['tGas', 'gas'], ['tBrake', 'brake'], ['tLeft', 'left'], ['tRight', 'right'], ['tDrift', 'drift'], ['tItem', 'item']]) {
  const el = $(id);
  const on = (e) => { e.preventDefault(); touch[key] = true; audio.ensure(); };
  const off = (e) => { e.preventDefault(); touch[key] = false; };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}
canvas.addEventListener('pointerdown', () => audio.ensure());

// ---------- screenshot staging (?shot=...) ----------
// Deterministic mid-race frames: a real race state (positions, laps, gaps,
// minimap and standings all agree), staged in the pack with drift sparks.
function stageShot(kind) {
  const conf = {
    cover: { circuit: 0, mode: 'quick', pos: 4, lap: 2, item: 'rocket', driftTier: 3, banner: null, speed: 36.5, best: 38.412, last: 39.207, coins: 7 },
    neon: { circuit: 1, mode: 'quick', pos: 7, lap: 3, item: 'turbo2', driftTier: 2, banner: 'FINAL LAP!', speed: 31.9, best: 44.028, last: 45.611, coins: 4 },
    fog: { circuit: 2, mode: 'quick', pos: 2, lap: 2, item: 'shield', driftTier: 1, banner: null, speed: 34.7, best: 43.355, last: 44.902, coins: 9 },
    pasar: { circuit: 3, mode: 'trial', pos: 1, lap: 2, item: null, driftTier: 2, banner: null, speed: 33.8, best: 41.906, last: 42.517, coins: 11 },
  }[kind] || { circuit: 0, mode: 'quick', pos: 4, lap: 2, item: 'rocket', driftTier: 3, banner: null };
  state.mode = conf.mode;
  state.circuitIdx = conf.circuit;
  const circuit = CIRCUITS[conf.circuit];
  const ghost = conf.mode === 'trial'
    ? { time: 96.4, samples: [{ t: 0, s: 0, lat: 0 }, { t: 96.4, s: circuit.laps * 1700, lat: 0 }] }
    : null;
  const race = new Race({
    circuit, mode: conf.mode, difficulty: 0.97, playerIndex: 0, seed: 4242, ghost,
  });
  state.race = race;
  race.phase = 'race';
  const len = race.track.length;
  const p = race.player;
  p.s = len * (conf.lap - 1) + len * 0.42;
  p.lat = 1.4; p.speed = conf.speed || 36.5; p.lap = conf.lap;
  p.coins = conf.coins ?? 7; p.bestLap = conf.best || 38.412; p.lastLap = conf.last || 39.207;
  race.time = (conf.lap - 1) * (conf.last || 39.2) + 17.6;
  p.lapStart = race.time - 17.6;
  if (conf.item) p.item = ITEMS.find((i) => i.id === conf.item);
  if (conf.driftTier) {
    p.drift.active = true; p.drift.dir = 1;
    p.drift.charge = [0, 0.9, 1.9, 2.9][conf.driftTier];
    p.drift.tier = conf.driftTier;
  }
  if (kind === 'fog') { p.slipping = true; p.shield = true; }
  if (kind === 'pasar') { p.coins = 11; } // TT has no items: ghost + drift only
  // Place the field around the player so the shot is mid-pack action.
  const others = race.racers.filter((r) => !r.isPlayer);
  const aheadCount = conf.pos - 1;
  others.forEach((r, i) => {
    if (i < aheadCount) {
      r.s = p.s + 9 + i * 9.5 + (i % 3) * 2.5;
      r.lat = [-2.8, 2.4, -0.6, 3.6, -3.8, 0.8][i % 6];
    } else {
      r.s = p.s - 8 - (i - aheadCount) * 9 - (i % 2) * 4;
      r.lat = [3.1, -3.4, 0.4, -1.8, 4.2, -4.4, 1.9, -0.9][(i - aheadCount) % 8];
    }
    r.speed = 33 + (i % 5);
    r.lap = conf.lap;
    r.bestLap = 38 + (i % 7) * 0.7;
    if (i === aheadCount) { r.item = ITEMS[4]; }
  });
  if (conf.mode === 'trial') {
    // Ghost 14m ahead on the racing line.
    race.ghost = {
      time: 96.4,
      samples: [
        { t: race.time - 1, s: p.s + 2, lat: 0.4 },
        { t: race.time, s: p.s + 14, lat: -0.8 },
        { t: race.time + 30, s: p.s + 900, lat: 0 },
      ],
    };
  }
  race._updatePositions();
  // Warm the renderer so particles/weather are alive in the frame.
  for (let i = 0; i < 46; i++) renderer.tick(race, 1 / 60);
  state.screen = 'race';
  state.banner = conf.banner;
  state.subBanner = conf.banner ? `Last lap ${fmtTime(p.lastLap)}` : null;
  state.bannerUntil = performance.now() + 60000;
  $('menu').classList.remove('show');
  $('results').classList.remove('show');
  return race;
}

// ---------- main loop ----------
let last = performance.now();
let accumulator = 0;
const shotKind = new URLSearchParams(location.search).get('shot');
if (shotKind) {
  stageShot(shotKind);
} else {
  buildMenu();
  refreshMenuSelection();
  startDemo();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const race = state.race;
  if (!race) return;
  if (!shotKind && !state.paused) {
    accumulator += dt;
    const step = 1 / 60;
    let guard = 0;
    while (accumulator >= step && guard++ < 8) {
      accumulator -= step;
      if (state.screen === 'menu') { if (race.phase === 'finished') startDemo(); else stepRace(step, autopilot(race)); }
      else if (state.screen === 'race') stepRace(step, readInput());
      else if (state.screen === 'results') renderer.tick(race, step);
    }
  }
  if (state.screen === 'race' && race.phase === 'finished' && now >= state.finishShownAt && state.finishShownAt) {
    state.finishShownAt = 0;
    showResults();
  }
  const bannerOn = state.banner && now < state.bannerUntil && race.phase !== 'countdown';
  renderer.draw(race, {
    noHud: state.screen === 'menu',
    banner: bannerOn ? state.banner : null,
    subBanner: bannerOn ? state.subBanner : null,
    paused: state.paused,
    ghostPos: race.mode === 'trial' ? race.ghostAt(race.time) : null,
  });
  if (state.screen === 'race' && !state.paused) {
    audio.engine(Math.abs(race.player.speed) / 46, race.phase === 'race', race.player.drift.active);
  }
}
requestAnimationFrame(frame);

// Exposed for automated playtests/QC (read-only inspection of live state).
window.__senja = { state, renderer, Race, CIRCUITS, RACERS, startRace, stageShot };
