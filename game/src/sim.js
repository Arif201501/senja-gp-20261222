// SENJA GP — deterministic race simulation (no DOM, no Date, no Math.random).
// Fixed-step friendly: call step(1/60, input) and the same seed + inputs
// always produce the same race, which the node test in test/ verifies.
// A kart's state is (s, lat): metres of progress along the circuit spline
// and lateral offset from the centreline. Rendering projects that spline
// in perspective; the sim never needs screen coordinates.

import { RACERS, ITEMS, CUP_POINTS } from './data.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Closed Catmull-Rom spline through the circuit control points, resampled
// evenly by arc length. Elevation is a sum of sines so hills are smooth
// and identical every run.
export function buildTrack(circuit) {
  const pts = circuit.points;
  const raw = [];
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[(i - 1 + pts.length) % pts.length];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const p3 = pts[(i + 2) % pts.length];
    for (let j = 0; j < 60; j++) {
      const t = j / 60, t2 = t * t, t3 = t2 * t;
      raw.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[cum.length - 1];
  const N = 900, ds = length / N, samples = [];
  let seg = 0;
  for (let i = 0; i < N; i++) {
    const target = i * ds;
    while (seg < raw.length - 1 && cum[seg + 1] < target) seg++;
    const a = raw[seg % raw.length], b = raw[(seg + 1) % raw.length];
    const f = (target - cum[seg]) / Math.max(0.0001, cum[seg + 1] - cum[seg]);
    samples.push({ x: lerp(a[0], b[0], f), z: lerp(a[1], b[1], f) });
  }
  const [h1, h2, h3] = circuit.hills;
  for (let i = 0; i < N; i++) {
    const p = samples[i], q = samples[(i + 1) % N], r = samples[(i - 1 + N) % N];
    let tx = q.x - r.x, tz = q.z - r.z;
    const m = Math.hypot(tx, tz) || 1; tx /= m; tz /= m;
    p.tx = tx; p.tz = tz; p.nx = -tz; p.nz = tx; // normal points left
    const u = (i / N) * Math.PI * 2;
    p.y = h1 * Math.sin(u * 2 + 0.7) + h2 * Math.sin(u * 5 + 2.1) + h3 * Math.sin(u * 9);
  }
  for (let i = 0; i < N; i++) {
    const a = samples[(i - 4 + N) % N], b = samples[(i + 4) % N];
    const cross = a.tx * b.tz - a.tz * b.tx;
    const dot = a.tx * b.tx + a.tz * b.tz;
    samples[i].curve = Math.atan2(cross, dot) / (8 * ds); // signed, + = left
  }
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of samples) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const track = {
    circuit, samples, length, ds, halfWidth: 7,
    bounds: { minX, maxX, minZ, maxZ },
    at(s) {
      const wrapped = ((s % length) + length) % length;
      const pos = wrapped / ds;
      const i = Math.floor(pos) % N, j = (i + 1) % N, f = pos - Math.floor(pos);
      const a = samples[i], b = samples[j];
      let tx = lerp(a.tx, b.tx, f), tz = lerp(a.tz, b.tz, f);
      const m = Math.hypot(tx, tz) || 1; tx /= m; tz /= m;
      return {
        x: lerp(a.x, b.x, f), z: lerp(a.z, b.z, f), y: lerp(a.y, b.y, f),
        tx, tz, nx: -tz, nz: tx, curve: lerp(a.curve, b.curve, f),
      };
    },
    world(s, lat) {
      const c = track.at(s);
      return { x: c.x + c.nx * lat, z: c.z + c.nz * lat, y: c.y, tx: c.tx, tz: c.tz, nx: c.nx, nz: c.nz, curve: c.curve };
    },
  };
  return track;
}

// Position-weighted item roll with anti-sandbagging: the strongest items
// only appear for a racer who is actually racing (moving fast and well
// behind the leader), so parking at the back cannot farm them.
export function rollItem(rng, position, speedRatio, gapToLeader) {
  const pool = ITEMS.filter((it) => {
    if (position < it.band[0] || position > it.band[1]) return false;
    if ((it.id === 'star' || it.id === 'rain' || it.id === 'wings') &&
        (speedRatio < 0.4 || gapToLeader < 45)) return false;
    return true;
  });
  const weights = pool.map((it) => {
    if (position <= 3) return it.id === 'shield' || it.id === 'banana' ? 3 : 1.4;
    if (position >= 9) return it.id === 'star' || it.id === 'turbo2' ? 2.4 : 1.2;
    return 1.6;
  });
  let total = weights.reduce((a, b) => a + b, 0), roll = rng() * total;
  for (let i = 0; i < pool.length; i++) { roll -= weights[i]; if (roll <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

const BASE_TOP = 39; // m/s before racer stat scaling (~140 km/h)

export class Race {
  constructor({ circuit, mode = 'quick', difficulty = 0.97, playerIndex = 0, seed = 1, ghost = null }) {
    this.circuit = circuit;
    this.track = buildTrack(circuit);
    this.mode = mode;
    this.difficulty = difficulty;
    this.rng = mulberry32(seed);
    this.phase = 'countdown';
    this.countdown = 3.4;
    this.time = 0;
    this.events = [];
    this.lapsTotal = circuit.laps;
    this.raceDistance = this.track.length * this.lapsTotal;
    this.ghost = ghost; // {samples:[{t,s,lat}], time} from a previous TT run
    this.ghostRecord = [];
    this._ghostClock = 0;
    this._gasHeldSince = null;
    this._rocketJudged = false;

    const order = RACERS.map((_, i) => i);
    // Player starts mid-grid; AI grid order is seeded but stable.
    const aiOrder = order.filter((i) => i !== playerIndex);
    for (let i = aiOrder.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [aiOrder[i], aiOrder[j]] = [aiOrder[j], aiOrder[i]];
    }
    const grid = mode === 'trial' ? [playerIndex] : [...aiOrder.slice(0, 5), playerIndex, ...aiOrder.slice(5)];
    this.racers = grid.map((racerIdx, gridPos) => ({
      idx: racerIdx, data: RACERS[racerIdx], isPlayer: racerIdx === playerIndex,
      s: -6 - Math.floor(gridPos / 2) * 9, lat: gridPos % 2 === 0 ? -2.6 : 2.6,
      latVel: 0, speed: 0, item: null, itemRoulette: 0, boostT: 0, starT: 0,
      shield: false, spinT: 0, rainT: 0, magnetT: 0, wingsT: 0, airT: 0,
      drift: { active: false, dir: 0, charge: 0, tier: 0 },
      slipT: 0, slipping: false, coins: 0, finished: false, finishTime: null,
      lap: 1, lapStart: 0, lastLap: null, bestLap: null, position: gridPos + 1,
      ai: {
        lane: (this.rng() - 0.5) * 3.4,
        skill: 0.94 + this.rng() * 0.09,
        itemDelay: 2 + this.rng() * 5,
        mistakeT: 6 + this.rng() * 14,
        wobble: this.rng() * Math.PI * 2,
      },
    }));
    this.player = this.racers.find((r) => r.isPlayer);

    // Item box rows, coin arcs, boost pads and ramps at fixed fractions.
    this.boxes = [];
    for (const frac of [0.12, 0.34, 0.56, 0.78]) {
      for (const lat of [-4.6, -2.3, 0, 2.3, 4.6]) {
        this.boxes.push({ s: frac * this.track.length, lat, respawnT: 0 });
      }
    }
    this.coins = [];
    for (const [frac, lat] of [[0.05, 0], [0.22, -3], [0.45, 3], [0.67, 0], [0.88, -3]]) {
      for (let k = 0; k < 6; k++) {
        this.coins.push({ s: (frac + k * 0.006) * this.track.length, lat: lat + Math.sin(k) * 0.8, taken: false, respawnT: 0 });
      }
    }
    this.pads = [0.28, 0.62, 0.94].flatMap((frac) => [-3.4, 3.4].map((lat) => ({ s: frac * this.track.length, lat })));
    this.ramps = [0.18, 0.5, 0.84].map((frac) => ({ s: frac * this.track.length }));
    this.hazards = [];
    this.projectiles = [];
    this._updatePositions();
  }

  topSpeed(r) {
    let top = BASE_TOP * (0.82 + r.data.speed * 0.30);
    if (!r.isPlayer) top *= this.difficulty * r.ai.skill;
    if (r.boostT > 0) top *= 1.32;
    if (r.starT > 0) top *= 1.18;
    if (r.wingsT > 0) top *= 1.22;
    if (r.rainT > 0) top *= 0.72;
    if (Math.abs(r.lat) > this.track.halfWidth && r.wingsT <= 0) top *= 0.55; // off-road
    return top;
  }

  _updatePositions() {
    const sorted = [...this.racers].sort((a, b) => b.s - a.s);
    sorted.forEach((r, i) => { r.position = i + 1; });
    this.standings = sorted;
  }

  gapTo(r, other) { return other.s - r.s; }

  ghostAt(t) {
    if (!this.ghost || !this.ghost.samples.length) return null;
    const sm = this.ghost.samples;
    if (t <= sm[0].t) return sm[0];
    if (t >= sm[sm.length - 1].t) return sm[sm.length - 1];
    let lo = 0, hi = sm.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; (sm[mid].t <= t ? lo = mid : hi = mid); }
    const f = (t - sm[lo].t) / Math.max(0.001, sm[hi].t - sm[lo].t);
    return { s: lerp(sm[lo].s, sm[hi].s, f), lat: lerp(sm[lo].lat, sm[hi].lat, f) };
  }

  useItem(r) {
    if (!r.item || r.spinT > 0 || this.phase !== 'race') return;
    const item = r.item; r.item = null;
    const ev = (type) => { if (r.isPlayer) this.events.push({ type, item: item.id }); };
    switch (item.id) {
      case 'turbo': r.boostT = Math.max(r.boostT, 1.6); ev('boost'); break;
      case 'turbo2': r.boostT = Math.max(r.boostT, 3.2); ev('boost'); break;
      case 'star': r.starT = 6; ev('star'); break;
      case 'shield': r.shield = true; ev('shield'); break;
      case 'banana': this.hazards.push({ s: r.s - 4, lat: r.lat, type: 'banana', owner: r, ttl: 40 }); ev('drop'); break;
      case 'oil': this.hazards.push({ s: r.s - 4, lat: r.lat, type: 'oil', owner: r, ttl: 40 }); ev('drop'); break;
      case 'rocket': this.projectiles.push({ s: r.s + 4, lat: r.lat, speed: r.speed + 26, owner: r, ttl: 4 }); ev('rocket'); break;
      case 'rain':
        for (const o of this.racers) if (o !== r && o.s > r.s && o.s - r.s < 70) o.rainT = 3.5;
        ev('rain'); break;
      case 'magnet': r.magnetT = 7; ev('magnet'); break;
      case 'wings': r.wingsT = 4.5; r.airT = Math.max(r.airT, 1.2); ev('wings'); break;
    }
  }

  _hit(r, kind) {
    if (r.starT > 0 || r.wingsT > 0 || r.spinT > 0) return;
    if (r.shield) {
      r.shield = false;
      if (r.isPlayer) this.events.push({ type: 'shieldBlock' });
      return;
    }
    r.spinT = 1.5;
    r.drift.active = false; r.drift.charge = 0; r.drift.tier = 0;
    if (r.isPlayer) this.events.push({ type: 'hit', kind });
  }

  _aiInput(r, dt) {
    const ahead = this.track.at(r.s + 26 + r.speed * 0.9);
    const racingLine = clamp(-ahead.curve * 150, -4.6, 4.6);
    let targetLat = racingLine + r.ai.lane + Math.sin(this.time * 0.35 + r.ai.wobble) * 0.7;
    // Avoid hazards and slower karts directly ahead.
    for (const h of this.hazards) {
      const ds = h.s - r.s;
      if (ds > 0 && ds < 22 && Math.abs(h.lat - r.lat) < 2.2) targetLat = h.lat + (r.lat >= h.lat ? 3.4 : -3.4);
    }
    for (const o of this.racers) {
      if (o === r) continue;
      const ds = o.s - r.s;
      if (ds > 0 && ds < 14 && Math.abs(o.lat - r.lat) < 2.0 && o.speed < r.speed) {
        targetLat = o.lat + (r.lat >= o.lat ? 3.2 : -3.2);
      }
    }
    targetLat = clamp(targetLat, -5.8, 5.8);
    const steer = clamp((targetLat - r.lat) * 0.45, -1, 1);
    // Corner speed from curvature ahead; rubber-banding is capped at ±4%
    // and only nudges AI toward the player, never past their own skill.
    const curveLoad = Math.abs(ahead.curve) * r.speed * r.speed;
    let target = this.topSpeed(r) * clamp(1.12 - curveLoad * 0.010, 0.52, 1);
    const gap = r.s - this.player.s;
    if (this.mode !== 'trial') target *= clamp(1 - gap * 0.00035, 0.96, 1.04);
    r.ai.mistakeT -= dt;
    if (r.ai.mistakeT < 0) { r.ai.mistakeT = 9 + this.rng() * 16; r.ai.lane = (this.rng() - 0.5) * 4.4; }
    const drift = Math.abs(ahead.curve) > 0.011 && r.speed > 24 && Math.abs(steer) > 0.35;
    if (r.item) {
      r.ai.itemDelay -= dt;
      if (r.ai.itemDelay <= 0) { this.useItem(r); r.ai.itemDelay = 2.5 + this.rng() * 5; }
    }
    return { gas: r.speed < target, brake: r.speed > target + 6, steer, drift, target };
  }

  step(dt, input = {}) {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (input.gas && this._gasHeldSince === null) this._gasHeldSince = this.countdown;
      if (!input.gas) this._gasHeldSince = null;
      if (this.countdown <= 0) {
        this.phase = 'race';
        // Rocket start: throttle pressed inside the final 0.45s window.
        // Holding gas from the first light overheats and bogs the kart.
        if (this._gasHeldSince !== null && this._gasHeldSince <= 0.45) {
          this.player.boostT = this.player.data.name === 'CITRA' ? 2.1 : 1.5;
          this.events.push({ type: 'rocketStart' });
        } else if (this._gasHeldSince !== null && this._gasHeldSince > 1.6) {
          this.player.spinT = 0.9;
          this.events.push({ type: 'bogged' });
        }
        this.events.push({ type: 'go' });
      }
      return;
    }
    if (this.phase !== 'race') return;
    this.time += dt;
    const grip = this.circuit.grip;

    for (const r of this.racers) {
      const ctrl = r.isPlayer
        ? { gas: !!input.gas, brake: !!input.brake, steer: (input.left ? 1 : 0) + (input.right ? -1 : 0), drift: !!input.drift }
        : this._aiInput(r, dt);
      if (r.isPlayer && input.item) this.useItem(r);
      if (r.isPlayer && input.trick && r.airT > 0.25) {
        r.boostT = Math.max(r.boostT, 1.1); r.airT = 0.25;
        this.events.push({ type: 'trick' });
      }

      for (const k of ['boostT', 'starT', 'rainT', 'magnetT', 'wingsT', 'airT']) r[k] = Math.max(0, r[k] - dt);
      if (r.itemRoulette > 0) {
        r.itemRoulette -= dt;
        if (r.itemRoulette <= 0) {
          const leader = this.standings[0];
          r.item = rollItem(this.rng, r.position, r.speed / Math.max(1, this.topSpeed(r)), leader.s - r.s);
          if (r.isPlayer) this.events.push({ type: 'itemGet', item: r.item.id });
        }
      }

      const top = this.topSpeed(r);
      if (r.spinT > 0) {
        r.spinT -= dt;
        r.speed = Math.max(4, r.speed - 26 * dt);
      } else if (ctrl.gas) {
        const accel = (7.5 + r.data.accel * 6.5) * (r.boostT > 0 ? 1.7 : 1);
        r.speed += accel * dt * clamp(1 - r.speed / (top * 1.25), 0.12, 1);
        if (r.speed > top) r.speed = Math.max(top, r.speed - 9 * dt);
      } else if (ctrl.brake) {
        r.speed -= (r.speed > 1 ? 24 : 7) * dt;
        r.speed = Math.max(-8, r.speed);
      } else {
        r.speed = Math.max(0, r.speed - 3.2 * dt);
        if (r.speed > top) r.speed = Math.max(top, r.speed - 9 * dt);
      }

      // Steering and the 3-stage drift turbo: hold drift while steering at
      // speed to charge blue -> orange -> purple sparks, release to boost.
      const speedRatio = clamp(Math.abs(r.speed) / 30, 0, 1);
      const here = this.track.at(r.s);
      const wantDrift = ctrl.drift && Math.abs(ctrl.steer) > 0.2 && r.speed > 17 && r.spinT <= 0;
      if (wantDrift && !r.drift.active) { r.drift.active = true; r.drift.dir = Math.sign(ctrl.steer); r.drift.charge = 0; }
      if (r.drift.active) {
        if (!ctrl.drift || r.speed < 12) {
          if (r.drift.tier > 0) {
            r.boostT = Math.max(r.boostT, [0, 0.9, 1.7, 2.8][r.drift.tier]);
            if (r.isPlayer) this.events.push({ type: 'driftBoost', tier: r.drift.tier });
          }
          r.drift.active = false; r.drift.charge = 0; r.drift.tier = 0;
        } else if (Math.sign(ctrl.steer) === r.drift.dir && Math.abs(ctrl.steer) > 0.2) {
          const cornerFactor = clamp(Math.abs(here.curve) / 0.006, 0.3, 1);
          r.drift.charge += dt * grip * (0.62 + r.data.drift * 0.43) * cornerFactor;
          r.drift.tier = r.drift.charge >= 2.6 ? 3 : r.drift.charge >= 1.5 ? 2 : r.drift.charge >= 0.65 ? 1 : 0;
          r.speed = Math.max(14, r.speed - 1.1 * dt);
        } else {
          // Steering released or counter-steering: charge decays, no farming.
          r.drift.charge = Math.max(0, r.drift.charge - dt * 1.4);
          r.drift.tier = r.drift.charge >= 2.6 ? 3 : r.drift.charge >= 1.5 ? 2 : r.drift.charge >= 0.65 ? 1 : 0;
        }
      }
      const traitGrip = r.data.name === 'LARAS' && this.circuit.weather === 'rain' ? 1.14 : 1;
      const steerPower = (5.2 + r.data.handling * 5.4) * grip * traitGrip * speedRatio;
      let latVel = ctrl.steer * steerPower;
      if (r.drift.active) latVel = r.drift.dir * steerPower * 0.82 + ctrl.steer * steerPower * 0.35;
      latVel += -here.curve * r.speed * r.speed * 0.0016; // centrifugal push
      r.latVel = lerp(r.latVel, latVel, clamp(dt * 7, 0, 1));
      r.lat += r.latVel * dt;
      if (Math.abs(r.lat) > 10.6) { // soft wall at the scenery line
        r.lat = Math.sign(r.lat) * 10.6;
        r.latVel *= -0.25;
        r.speed *= 0.985;
      }
      r.s += r.speed * dt;

      // Slipstream: sit in another kart's wake to earn a speed burst.
      r.slipping = false;
      if (r.spinT <= 0 && r.speed > 20) {
        for (const o of this.racers) {
          if (o === r) continue;
          const ds = o.s - r.s;
          if (ds > 5 && ds < 19 && Math.abs(o.lat - r.lat) < 1.7) {
            r.slipT += dt; r.slipping = true;
            if (r.slipT > (r.data.name === 'KIRANA' ? 0.55 : 0.85)) {
              r.boostT = Math.max(r.boostT, 1.3); r.slipT = 0;
              if (r.isPlayer) this.events.push({ type: 'slipstream' });
            }
            break;
          }
        }
      }
      if (!r.slipping) r.slipT = Math.max(0, r.slipT - dt * 2);

      this._pickups(r, dt);
      this._lapCheck(r);
    }

    this._collisions(dt);
    this._projectiles(dt);
    for (const h of this.hazards) h.ttl -= dt;
    this.hazards = this.hazards.filter((h) => h.ttl > 0);
    for (const b of this.boxes) b.respawnT = Math.max(0, b.respawnT - dt);
    for (const c of this.coins) {
      c.respawnT = Math.max(0, c.respawnT - dt);
      if (c.respawnT <= 0) c.taken = false;
    }
    this._updatePositions();

    if (this.mode === 'trial') {
      this._ghostClock += dt;
      if (this._ghostClock >= 0.1) {
        this._ghostClock = 0;
        this.ghostRecord.push({ t: this.time, s: this.player.s, lat: this.player.lat });
      }
    }
    if (this.player.finished) {
      this.phase = 'finished';
      this.events.push({ type: 'finish' });
    }
  }

  _near(r, sMod, lat, dsMax, latMax) {
    const len = this.track.length;
    const here = ((r.s % len) + len) % len;
    let ds = Math.abs(here - sMod);
    ds = Math.min(ds, len - ds);
    return ds < dsMax && Math.abs(r.lat - lat) < latMax;
  }

  _pickups(r, dt) {
    if (r.spinT > 0) return;
    if (!r.item && r.itemRoulette <= 0 && this.mode !== 'trial') {
      for (const b of this.boxes) {
        if (b.respawnT <= 0 && this._near(r, b.s, b.lat, 2.6, 1.9)) {
          b.respawnT = 6; r.itemRoulette = 0.85;
          if (r.isPlayer) this.events.push({ type: 'itemBox' });
          break;
        }
      }
    }
    for (const c of this.coins) {
      if (c.taken) continue;
      const magnetPull = r.magnetT > 0 && this._near(r, c.s, c.lat, 16, 7);
      if (magnetPull) c.lat = lerp(c.lat, r.lat, clamp(dt * 3, 0, 1));
      if (this._near(r, c.s, c.lat, 2.4, 1.8)) {
        c.taken = true; c.respawnT = 18; r.coins++;
        r.speed = Math.min(this.topSpeed(r) * 1.04, r.speed + 0.55);
        if (r.isPlayer) this.events.push({ type: 'coin', coins: r.coins });
      }
    }
    for (const p of this.pads) {
      if (this._near(r, p.s, p.lat, 3.2, 2.0) && r.boostT < 0.7) {
        r.boostT = r.data.name === 'JAYA' ? 1.7 : 1.15;
        if (r.isPlayer) this.events.push({ type: 'pad' });
      }
    }
    for (const ramp of this.ramps) {
      if (this._near(r, ramp.s, r.lat, 2.2, 99) && r.speed > 24 && r.airT <= 0) {
        r.airT = 0.85;
        if (r.isPlayer) this.events.push({ type: 'air' });
      }
    }
    if (r.wingsT <= 0 && r.airT <= 0) {
      for (const h of this.hazards) {
        if (h.owner === r && this.time < 1) continue;
        const ds = Math.abs(h.s - r.s);
        const width = h.type === 'oil' ? 2.5 : 1.5;
        if (ds < 2.4 && Math.abs(h.lat - r.lat) < width) {
          h.ttl = 0;
          this._hit(r, h.type);
          break;
        }
      }
    }
  }

  _lapCheck(r) {
    const lapNow = clamp(Math.floor(r.s / this.track.length) + 1, 1, this.lapsTotal);
    if (r.s >= 0 && lapNow > r.lap) {
      const lapTime = this.time - r.lapStart;
      r.lastLap = lapTime;
      if (!r.bestLap || lapTime < r.bestLap) r.bestLap = lapTime;
      r.lapStart = this.time;
      r.lap = lapNow;
      if (r.isPlayer) this.events.push({ type: lapNow === this.lapsTotal ? 'finalLap' : 'lap', lap: lapNow, lapTime });
    }
    if (!r.finished && r.s >= this.raceDistance) {
      r.finished = true;
      r.finishTime = this.time;
      const lapTime = this.time - r.lapStart;
      r.lastLap = lapTime;
      if (!r.bestLap || lapTime < r.bestLap) r.bestLap = lapTime;
    }
  }

  _collisions() {
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i], b = this.racers[j];
        const ds = b.s - a.s, dlat = b.lat - a.lat;
        if (Math.abs(ds) < 3.4 && Math.abs(dlat) < 1.8 && a.airT <= 0 && b.airT <= 0) {
          if (a.starT > 0 && b.starT <= 0) { this._hit(b, 'star'); continue; }
          if (b.starT > 0 && a.starT <= 0) { this._hit(a, 'star'); continue; }
          const push = (1.8 - Math.abs(dlat)) * 0.5 * Math.sign(dlat || 1);
          const wa = 0.5 + a.data.weight, wb = 0.5 + b.data.weight;
          a.lat -= push * (wb / (wa + wb)) * 2;
          b.lat += push * (wa / (wa + wb)) * 2;
          const avg = (a.speed * wa + b.speed * wb) / (wa + wb);
          a.speed = lerp(a.speed, avg, 0.35);
          b.speed = lerp(b.speed, avg, 0.35);
        }
      }
    }
  }

  _projectiles(dt) {
    for (const p of this.projectiles) {
      p.s += p.speed * dt;
      p.ttl -= dt;
      // Chilli rockets fly straight down their lane — dodgeable, and they
      // never home in on the leader.
      for (const r of this.racers) {
        if (r === p.owner || r.airT > 0) continue;
        if (Math.abs(r.s - p.s) < 2.6 && Math.abs(r.lat - p.lat) < 1.7) {
          this._hit(r, 'rocket');
          p.ttl = 0;
          break;
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.ttl > 0);
  }

  results() {
    return this.standings.map((r, i) => ({
      position: i + 1, name: r.data.name, isPlayer: r.isPlayer,
      time: r.finishTime, bestLap: r.bestLap, coins: r.coins,
      points: CUP_POINTS[i] || 0, gap: this.standings[0].s - r.s,
    }));
  }
}

export { CUP_POINTS };
