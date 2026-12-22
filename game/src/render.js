// SENJA GP — canvas renderer. The circuit spline is projected in real
// perspective from a chase camera behind the player kart: road strips,
// rumble edges, scenery billboards and the other 11 karts are all placed
// from their (s, lat) sim coordinates, so what you see is the race state,
// not a backdrop. HUD is drawn on the same canvas for a consistent frame
// at any window size (logical 1280x720, CSS-scaled).

const W = 1280, H = 720;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

const rgbCache = new Map();
function rgb(hex) {
  if (!rgbCache.has(hex)) {
    const n = parseInt(hex.slice(1), 16);
    rgbCache.set(hex, [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  }
  return rgbCache.get(hex);
}
function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
}
function shade(hex, f) {
  const [r, g, b] = rgb(hex);
  return `rgb(${clamp(Math.round(r * f), 0, 255)},${clamp(Math.round(g * f), 0, 255)},${clamp(Math.round(b * f), 0, 255)})`;
}
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
export function fmtTime(t) {
  if (t == null || !Number.isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

const SLOGANS = ['SENJA GP', 'KOPI SENJA', 'TURBO DAUN', 'PASAR MALAM', 'ARUNA RACING', 'BINTANG SENJA', 'ROKET CABAI', 'PANTAI SENJA'];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;
    this.particles = [];
    this.quality = 'high';
    this.frame = 0;
  }

  // Continuous particle spawning from live race state (drift smoke and
  // sparks in tier colours, boost flames, weather).
  tick(race, dt) {
    this.frame++;
    const p = race.player;
    const density = this.quality === 'low' ? 0.4 : 1;
    if (race.phase === 'race' && p.drift.active && Math.random() < density) {
      const tierColours = ['#cfd8e6', '#3ca9ff', '#ff9f1c', '#c44dff'];
      this.particles.push({
        kind: 'spark', s: p.s - 2, lat: p.lat + (Math.random() - 0.5) * 1.6,
        vx: (Math.random() - 0.5) * 3, vy: 1 + Math.random() * 2.4, life: 0.45,
        colour: tierColours[p.drift.tier], size: 0.20 + p.drift.tier * 0.07,
      });
      if (Math.random() < 0.32) this.particles.push({
        kind: 'smoke', s: p.s - 2.2, lat: p.lat + (Math.random() - 0.5) * 1.8,
        vx: (Math.random() - 0.5) * 1.4, vy: 0.8 + Math.random(), life: 0.8,
        colour: 'rgba(235,230,240,0.26)', size: 0.30,
      });
    }
    if (race.phase === 'race' && p.boostT > 0 && Math.random() < density) {
      this.particles.push({
        kind: 'flame', s: p.s - 2.4, lat: p.lat + (Math.random() - 0.5) * 0.9,
        vx: 0, vy: 0.4, life: 0.3, colour: Math.random() < 0.5 ? '#ffb020' : '#ff5a3c', size: 0.42,
      });
    }
    for (const pt of this.particles) {
      pt.life -= dt; pt.lat += pt.vx * dt; pt.rise = (pt.rise || 0) + pt.vy * dt;
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
  }

  burst(s, lat, colour, n = 26) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        kind: 'spark', s, lat, vx: (Math.random() - 0.5) * 9, vy: Math.random() * 6,
        life: 0.5 + Math.random() * 0.5, colour, size: 0.18,
      });
    }
  }

  draw(race, opts = {}) {
    const ctx = this.ctx;
    const circuit = race.circuit;
    const p = race.player;
    const camS = p.s - 10.2;
    const camCentre = race.track.at(camS);
    const camLat = p.lat * 0.55;
    const cam = {
      x: camCentre.x + camCentre.nx * camLat,
      z: camCentre.z + camCentre.nz * camLat,
      y: camCentre.y + 4.35 + (p.airT > 0 ? 0.5 : 0),
    };
    const ahead = race.track.at(p.s + 6);
    let fx = ahead.tx, fz = ahead.tz;
    const fm = Math.hypot(fx, fz) || 1; fx /= fm; fz /= fm;
    const rx = fz, rz = -fx; // camera right
    const focal = H * 0.92;
    const horizon = H * 0.415;
    const project = (x, y, z) => {
      const dx = x - cam.x, dz = z - cam.z;
      const cz = dx * fx + dz * fz;
      if (cz < 1.2) return null;
      const cx = dx * rx + dz * rz;
      return { x: W / 2 + (cx / cz) * focal, y: horizon - ((y - cam.y) / cz) * focal, z: cz, scale: focal / cz };
    };
    const atSL = (s, lat, lift = 0) => {
      const w = race.track.world(s, lat);
      return project(w.x, w.y + lift, w.z);
    };

    this._sky(ctx, race, Math.atan2(fx, fz));
    this._road(ctx, race, atSL, project);
    this._objects(ctx, race, atSL);
    this._karts(ctx, race, atSL, opts);
    this._weather(ctx, race);
    // Sunset grade + vignette.
    if (!this._vignette) {
      this._vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
      this._vignette.addColorStop(0, 'rgba(0,0,0,0)');
      this._vignette.addColorStop(1, 'rgba(10,4,24,0.38)');
    }
    const vg = this._vignette;
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    if (p.boostT > 0 && race.phase === 'race') this._speedLines(ctx);
    if (!opts.noHud) this._hud(ctx, race, opts);
    if (opts.banner) this._banner(ctx, opts.banner, opts.subBanner);
    if (race.phase === 'countdown') this._countdown(ctx, race);
  }

  _sky(ctx, race, heading) {
    const c = race.circuit;
    if (!this._skyGrad || this._skyGradId !== c.id) {
      this._skyGradId = c.id;
      this._skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
      this._skyGrad.addColorStop(0, c.sky[0]); this._skyGrad.addColorStop(0.45, c.sky[1]);
      this._skyGrad.addColorStop(0.78, c.sky[2]); this._skyGrad.addColorStop(1, c.sky[3]);
    }
    ctx.fillStyle = this._skyGrad; ctx.fillRect(0, 0, W, H);
    // Sun / moon disc drifts against heading.
    const sunX = W / 2 + Math.sin(heading * 0.9 + 0.6) * W * 0.34;
    const sunY = H * 0.30;
    if (!this._sunGlow || this._sunGlowId !== c.id) {
      this._sunGlowId = c.id;
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 400;
      const g = sprite.getContext('2d');
      const glow = g.createRadialGradient(200, 200, 8, 200, 200, 190);
      glow.addColorStop(0, c.sun); glow.addColorStop(0.25, 'rgba(255,190,90,0.45)');
      glow.addColorStop(1, 'rgba(255,150,60,0)');
      g.fillStyle = glow; g.fillRect(0, 0, 400, 400);
      this._sunGlow = sprite;
    }
    ctx.drawImage(this._sunGlow, sunX - 200, sunY - 200);
    ctx.fillStyle = c.sun;
    ctx.beginPath(); ctx.arc(sunX, sunY, c.id === 'neon' ? 30 : 44, 0, Math.PI * 2); ctx.fill();
    // Stars for night biomes.
    if (c.id === 'neon' || c.id === 'pasar') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 90; i++) {
        const x = hash(i * 3.1) * W, y = hash(i * 7.7) * H * 0.34;
        ctx.globalAlpha = 0.3 + hash(i) * 0.7;
        ctx.fillRect(x, y, 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    // Clouds.
    ctx.fillStyle = 'rgba(255,220,200,0.20)';
    for (let i = 0; i < 7; i++) {
      const cx = ((hash(i * 13.7) * W * 1.4 - heading * 120 - this.frame * 0.08) % (W + 320) + W + 320) % (W + 320) - 160;
      const cy = 46 + hash(i * 5.3) * 130;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.ellipse(cx + k * 42 - 60, cy + Math.sin(k * 2.1) * 7, 58 - k * 7, 15, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Two parallax silhouette layers (mountains / skyline / rooftops).
    for (let layer = 0; layer < 2; layer++) {
      const base = H * (0.415 - layer * 0.012);
      const amp = layer === 0 ? 118 : 72;
      ctx.fillStyle = layer === 0 ? shade(c.sky[0], 1.25) : shade(c.sky[1], 0.72);
      ctx.beginPath(); ctx.moveTo(0, base);
      for (let x = 0; x <= W; x += 32) {
        const u = (x / W) * 9 + heading * (layer === 0 ? 1.6 : 3.1) + layer * 40;
        let y;
        if (c.id === 'neon') {
          const b = Math.floor(u * 2.2);
          y = base - (hash(b * 1.7 + layer) * amp + 22);
          ctx.lineTo(x, y); ctx.lineTo(x + 32, y);
        } else {
          y = base - (Math.abs(Math.sin(u * 1.7)) * amp * 0.72 + Math.sin(u * 4.3) * 16 + 14);
          ctx.lineTo(x, y);
        }
      }
      ctx.lineTo(W, base); ctx.closePath(); ctx.fill();
      if (c.id === 'neon' && layer === 1) {
        ctx.fillStyle = 'rgba(255,214,120,0.9)';
        for (let i = 0; i < 130; i++) {
          const x = hash(i * 9.1) * W, y = base - hash(i * 4.7) * 86 - 6;
          if (hash(i * 2.9) > 0.45) ctx.fillRect(x, y, 3, 4);
        }
      }
    }
    // Sea sparkle for the beach circuit.
    if (c.id === 'pantai') {
      ctx.fillStyle = 'rgba(255,150,80,0.30)';
      ctx.fillRect(0, H * 0.40, W, H * 0.025);
      ctx.fillStyle = 'rgba(255,240,190,0.8)';
      for (let i = 0; i < 46; i++) {
        const x = hash(i * 6.3 + Math.floor(this.frame / 14)) * W;
        ctx.fillRect(x, H * 0.402 + hash(i * 3.3) * H * 0.02, 9, 2);
      }
    }
  }

  _road(ctx, race, atSL) {
    const c = race.circuit;
    const p = race.player;
    const segLen = 6.5;
    const count = this.quality === 'low' ? 36 : 48;
    const startSeg = Math.floor((p.s - 14) / segLen);
    const fogColour = c.id === 'kabut' ? '#b8b4ac' : c.sky[2];
    const fogAmt = c.id === 'kabut' ? 0.85 : 0.42;
    const quad = (a, b, cc, d, fill) => {
      if (!a || !b || !cc || !d) return;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(cc.x, cc.y); ctx.lineTo(d.x, d.y);
      ctx.closePath(); ctx.fill();
    };
    for (let i = count; i >= 0; i--) {
      const seg = startSeg + i;
      const s0 = seg * segLen, s1 = s0 + segLen;
      const band = Math.abs(seg % 2);
      const fog = clamp((i * segLen - 90) / 260, 0, 1) * fogAmt;
      const gL0 = atSL(s0, -42), gR0 = atSL(s0, 42), gL1 = atSL(s1, -42), gR1 = atSL(s1, 42);
      quad(gL1, gR1, gR0, gL0, mix(c.ground[band], fogColour, fog));
      const hw = race.track.halfWidth;
      const rL0 = atSL(s0, -hw - 1.0), rR0 = atSL(s0, hw + 1.0), rL1 = atSL(s1, -hw - 1.0), rR1 = atSL(s1, hw + 1.0);
      quad(rL1, rR1, rR0, rL0, mix(c.edge[band], fogColour, fog));
      const aL0 = atSL(s0, -hw), aR0 = atSL(s0, hw), aL1 = atSL(s1, -hw), aR1 = atSL(s1, hw);
      quad(aL1, aR1, aR0, aL0, mix(c.road[band], fogColour, fog));
      // Lane dashes at ±2.3m and centre.
      if (band === 0) {
        for (const lat of [-2.35, 2.35]) {
          quad(atSL(s1, lat - 0.14), atSL(s1, lat + 0.14), atSL(s0, lat + 0.14), atSL(s0, lat - 0.14),
            mix('#f4ead2', fogColour, fog));
        }
      }
      // Start/finish checker where the segment crosses a lap boundary.
      const len = race.track.length;
      const lapFrac0 = ((s0 % len) + len) % len, lapFrac1 = ((s1 % len) + len) % len;
      if (lapFrac1 < lapFrac0 || lapFrac0 < segLen) {
        for (let k = 0; k < 8; k++) {
          const lat0 = -hw + (k * hw * 2) / 8, lat1 = -hw + ((k + 1) * hw * 2) / 8;
          quad(atSL(s0 + segLen * 0.55, lat0), atSL(s0 + segLen * 0.55, lat1),
            atSL(s0, lat1), atSL(s0, lat0), k % 2 ? '#14141c' : '#f6f2e8');
        }
      }
    }
    // Boost pads glow on the tarmac.
    for (const pad of race.pads) {
      for (const lapBase of [0, race.track.length, race.track.length * 2]) {
        const s = pad.s + lapBase;
        if (s < p.s - 16 || s > p.s + 330) continue;
        const pulse = 0.65 + Math.sin(this.frame * 0.18) * 0.3;
        quad(atSL(s + 7, pad.lat - 1.7, 0.03), atSL(s + 7, pad.lat + 1.7, 0.03),
          atSL(s, pad.lat + 1.7, 0.03), atSL(s, pad.lat - 1.7, 0.03),
          `rgba(60,220,255,${pulse})`);
        const tip = atSL(s + 5.4, pad.lat, 0.05), bl = atSL(s + 1.6, pad.lat - 1.1, 0.05), br = atSL(s + 1.6, pad.lat + 1.1, 0.05);
        if (tip && bl && br) {
          ctx.fillStyle = 'rgba(255,255,255,0.9)';
          ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.lineTo(bl.x, bl.y); ctx.lineTo(br.x, br.y); ctx.closePath(); ctx.fill();
        }
      }
    }
    // Ramps.
    for (const ramp of race.ramps) {
      for (const lapBase of [0, race.track.length, race.track.length * 2]) {
        const s = ramp.s + lapBase;
        if (s < p.s - 16 || s > p.s + 330) continue;
        quad(atSL(s + 4, -3.4, 0.9), atSL(s + 4, 3.4, 0.9), atSL(s, 3.4, 0.02), atSL(s, -3.4, 0.02), '#ff9f1c');
        quad(atSL(s + 4, -3.4, 0.9), atSL(s + 4, 3.4, 0.9), atSL(s + 4, 3.4, 0.02), atSL(s + 4, -3.4, 0.02), '#c96a12');
      }
    }
  }

  _objects(ctx, race, atSL) {
    const c = race.circuit;
    const p = race.player;
    const items = [];
    const step = 17;
    const startIdx = Math.floor((p.s - 16) / step);
    for (let i = 0; i < 22; i++) {
      const idx = startIdx + i;
      const s = idx * step + hash(idx * 1.3) * 7;
      for (const side of [-1, 1]) {
        if (hash(idx * 7.9 + side * 3) < 0.22) continue;
        const lat = side * (11.5 + hash(idx * 3.7 + side) * 9);
        items.push({ s, lat, kind: c.object, seed: idx * 10 + side });
      }
      if (idx % 8 === 0) {
        items.push({ s, lat: (idx % 16 === 0 ? -13.5 : 13.5), kind: 'billboard', seed: idx });
      }
      if (idx % 5 === 0) items.push({ s, lat: -9.6, kind: 'lamp', seed: idx });
      if (idx % 5 === 2) items.push({ s, lat: 9.6, kind: 'lamp', seed: idx });
    }
    // Grandstand + gantry near the start line each lap.
    for (const lapBase of [0, race.track.length, race.track.length * 2]) {
      if (lapBase > p.s - 60 && lapBase < p.s + 340) {
        items.push({ s: lapBase + 16, lat: -19, kind: 'grandstand', seed: 99 });
        items.push({ s: lapBase + 16, lat: 19, kind: 'grandstand', seed: 98 });
        items.push({ s: lapBase, lat: 0, kind: 'gantry', seed: 97 });
      }
    }
    for (const b of race.boxes) {
      for (const lapBase of [0, race.track.length, race.track.length * 2]) {
        const s = b.s + lapBase;
        if (b.respawnT <= 0 && s > p.s - 14 && s < p.s + 320) items.push({ s, lat: b.lat, kind: 'box', seed: s });
      }
    }
    for (const coin of race.coins) {
      for (const lapBase of [0, race.track.length, race.track.length * 2]) {
        const s = coin.s + lapBase;
        if (!coin.taken && s > p.s - 14 && s < p.s + 320) items.push({ s, lat: coin.lat, kind: 'coin', seed: s });
      }
    }
    for (const h of race.hazards) items.push({ s: h.s, lat: h.lat, kind: h.type, seed: h.s });
    for (const pr of race.projectiles) items.push({ s: pr.s, lat: pr.lat, kind: 'rocket', seed: pr.s });
    for (const pt of this.particles) items.push({ s: pt.s, lat: pt.lat, kind: 'particle', seed: 0, pt });

    items.sort((a, b) => b.s - a.s);
    for (const it of items) {
      const base = atSL(it.s, it.lat, 0);
      if (!base || base.z > 360) continue;
      if (base.z < 22 && ['billboard','grandstand'].includes(it.kind)) continue;
      if (base.z < 13 && ['palm','sign','pine','stall','lamp'].includes(it.kind)) continue;
      const u = base.scale; // pixels per metre
      ctx.save();
      ctx.translate(base.x, base.y);
      switch (it.kind) {
        case 'palm': this._palm(ctx, u, it.seed); break;
        case 'sign': this._neonSign(ctx, u, it.seed); break;
        case 'pine': this._pine(ctx, u, it.seed); break;
        case 'stall': this._stall(ctx, u, it.seed); break;
        case 'billboard': this._billboard(ctx, u, it.seed, c); break;
        case 'lamp': this._lamp(ctx, u, c); break;
        case 'grandstand': this._grandstand(ctx, u, it.seed); break;
        case 'gantry': this._gantry(ctx, u, race, atSL, it.s); break;
        case 'box': this._itemBox(ctx, u); break;
        case 'coin': this._coin(ctx, u); break;
        case 'banana': this._banana(ctx, u); break;
        case 'oil': this._oil(ctx, u); break;
        case 'rocket': this._rocket(ctx, u); break;
        case 'particle': {
          const pt = it.pt;
          ctx.globalAlpha = clamp(pt.life * 2, 0, 1);
          ctx.fillStyle = pt.colour;
          ctx.beginPath();
          ctx.arc(0, -(pt.rise || 0) * u, Math.max(1.5, pt.size * u), 0, Math.PI * 2);
          ctx.fill();
          break;
        }
      }
      ctx.restore();
    }
  }

  _palm(ctx, u, seed) {
    const hgt = (8.0 + hash(seed) * 3.2) * u;
    ctx.strokeStyle = '#6b4632'; ctx.lineWidth = Math.max(1.5, 0.32 * u);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(hgt * 0.10, -hgt * 0.55, hgt * 0.22, -hgt);
    ctx.stroke();
    ctx.strokeStyle = '#1f7a4d'; ctx.lineWidth = Math.max(1.5, 0.20 * u);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + hash(seed + i);
      ctx.beginPath();
      ctx.moveTo(hgt * 0.22, -hgt);
      ctx.quadraticCurveTo(hgt * 0.22 + Math.cos(a) * hgt * 0.34, -hgt - Math.abs(Math.sin(a)) * hgt * 0.16,
        hgt * 0.22 + Math.cos(a) * hgt * 0.52, -hgt + hgt * 0.16);
      ctx.stroke();
    }
    ctx.fillStyle = '#8a5a2e';
    ctx.beginPath(); ctx.arc(hgt * 0.22, -hgt + 0.3 * u, 0.34 * u, 0, Math.PI * 2); ctx.fill();
  }

  _neonSign(ctx, u, seed) {
    const colours = ['#ff3c78', '#00e5ff', '#ffd23c', '#7b4dff', '#2eff8a'];
    const col = colours[Math.floor(hash(seed * 3) * colours.length)];
    const w = 4.6 * u, h = (5 + hash(seed) * 4) * u;
    ctx.fillStyle = '#10101e'; ctx.fillRect(-w / 2, -h, w, h);
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, 0.14 * u);
    ctx.strokeRect(-w / 2 + 0.3 * u, -h + 0.3 * u, w - 0.6 * u, h - 0.6 * u);
    ctx.fillStyle = col;
    ctx.font = `900 ${Math.max(6, 1.05 * u)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const words = ['SENJA', 'NEON', 'KOPI', 'GP', 'RAMEN', 'HOTEL', '24H'];
    ctx.fillText(words[Math.floor(hash(seed * 7) * words.length)], 0, -h + 1.7 * u);
    ctx.fillStyle = 'rgba(255,214,120,0.85)';
    for (let r = 0; r < 4; r++) for (let cc = 0; cc < 3; cc++) {
      if (hash(seed + r * 10 + cc) > 0.45) ctx.fillRect(-w / 2 + (0.7 + cc * 1.3) * u, -h + (2.6 + r * 1.5) * u, 0.7 * u, 0.9 * u);
    }
  }

  _pine(ctx, u, seed) {
    const h = (7 + hash(seed) * 4) * u;
    ctx.fillStyle = '#4a3423'; ctx.fillRect(-0.22 * u, -1.4 * u, 0.44 * u, 1.4 * u);
    for (let i = 0; i < 4; i++) {
      const w = (3.6 - i * 0.72) * u, y = -1.1 * u - i * h * 0.20;
      ctx.fillStyle = shade('#1f4d33', 0.85 + i * 0.14);
      ctx.beginPath();
      ctx.moveTo(-w / 2, y); ctx.lineTo(w / 2, y); ctx.lineTo(0, y - h * 0.34);
      ctx.closePath(); ctx.fill();
    }
  }

  _stall(ctx, u, seed) {
    const w = 5.2 * u, h = 3.4 * u;
    const cols = ['#ff5a3c', '#ffb020', '#ff3c78', '#2e9e5b'];
    const col = cols[Math.floor(hash(seed * 5) * cols.length)];
    ctx.fillStyle = '#3a2440'; ctx.fillRect(-w / 2, -h, w, h);
    // Striped awning.
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#fff2dc' : col;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + (i * w) / 6, -h);
      ctx.lineTo(-w / 2 + ((i + 1) * w) / 6, -h);
      ctx.lineTo(-w / 2 + ((i + 1) * w) / 6 + 0.4 * u, -h - 1.1 * u);
      ctx.lineTo(-w / 2 + (i * w) / 6 + 0.4 * u, -h - 1.1 * u);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,196,86,0.95)';
    ctx.fillRect(-w / 2 + 0.5 * u, -h + 0.8 * u, w - 1.0 * u, 1.5 * u);
    // Hanging lanterns.
    for (let i = 0; i < 4; i++) {
      const x = -w / 2 + (0.8 + i * 1.25) * u;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = Math.max(1, 0.06 * u);
      ctx.beginPath(); ctx.moveTo(x, -h); ctx.lineTo(x, -h + 0.55 * u); ctx.stroke();
      ctx.fillStyle = cols[(i + Math.floor(hash(seed) * 4)) % 4];
      ctx.beginPath(); ctx.ellipse(x, -h + 1.0 * u, 0.42 * u, 0.52 * u, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  _billboard(ctx, u, seed, circuit) {
    const w = 7.5 * u, h = 3.1 * u, top = -6.4 * u;
    ctx.fillStyle = '#2a2438';
    ctx.fillRect(-0.3 * u, top + h, 0.6 * u, 6.4 * u - h);
    const grad = ctx.createLinearGradient(-w / 2, top, w / 2, top + h);
    grad.addColorStop(0, circuit.accent); grad.addColorStop(1, circuit.sky[1]);
    ctx.fillStyle = grad; ctx.fillRect(-w / 2, top, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1.5, 0.12 * u);
    ctx.strokeRect(-w / 2, top, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(7, 1.35 * u)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(SLOGANS[Math.abs(Math.floor(seed / 8)) % SLOGANS.length], 0, top + h * 0.62);
  }

  _lamp(ctx, u, circuit) {
    ctx.strokeStyle = '#22222e'; ctx.lineWidth = Math.max(1.5, 0.16 * u);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -6.2 * u); ctx.stroke();
    ctx.fillStyle = circuit.accent;
    ctx.beginPath(); ctx.arc(0, -6.4 * u, 0.42 * u, 0, Math.PI * 2); ctx.fill();
  }

  _grandstand(ctx, u, seed) {
    const w = 17 * u, h = 7.5 * u;
    ctx.fillStyle = '#33294d'; ctx.fillRect(-w / 2, -h, w, h);
    ctx.fillStyle = '#ff5a3c'; ctx.fillRect(-w / 2, -h - 0.8 * u, w, 0.8 * u);
    const crowd = ['#ffd23c', '#ff8ac2', '#7ad0ff', '#ffffff', '#2eff8a', '#ff9f1c'];
    for (let r = 0; r < 6; r++) {
      for (let i = 0; i < 34; i++) {
        ctx.fillStyle = crowd[Math.floor(hash(seed + r * 40 + i) * crowd.length)];
        const bob = Math.sin(this.frame * 0.25 + i * 1.7 + r) * 0.07 * u;
        ctx.beginPath();
        ctx.arc(-w / 2 + (0.6 + i * 0.48) * u, -h + (1.1 + r * 1.05) * u + bob, 0.21 * u, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _gantry(ctx, u, race, atSL, s) {
    // The gantry spans the road; draw it from its own projection anchors.
    const left = atSL(s, -8.6, 0), right = atSL(s, 8.6, 0);
    const leftTop = atSL(s, -8.6, 7.6), rightTop = atSL(s, 8.6, 7.6);
    if (!left || !right || !leftTop || !rightTop) return;
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = '#1d1d2b'; ctx.lineWidth = Math.max(2, 0.5 * u);
    ctx.beginPath(); ctx.moveTo(left.x, left.y); ctx.lineTo(leftTop.x, leftTop.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(right.x, right.y); ctx.lineTo(rightTop.x, rightTop.y); ctx.stroke();
    const grad = ctx.createLinearGradient(leftTop.x, 0, rightTop.x, 0);
    grad.addColorStop(0, '#ff5a3c'); grad.addColorStop(0.5, '#ffd23c'); grad.addColorStop(1, '#ff3c78');
    ctx.fillStyle = grad;
    const bannerH = Math.max(10, 1.9 * u);
    ctx.fillRect(leftTop.x, leftTop.y - bannerH * 0.4, rightTop.x - leftTop.x, bannerH);
    // Checker strip under the banner.
    const sq = (rightTop.x - leftTop.x) / 16;
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 ? '#14141c' : '#f6f2e8';
      ctx.fillRect(leftTop.x + i * sq, leftTop.y + bannerH * 0.6, sq, bannerH * 0.32);
    }
    ctx.fillStyle = '#241033';
    ctx.font = `900 ${Math.max(9, 1.25 * u)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`${race.circuit.name} · SENJA GP`, (leftTop.x + rightTop.x) / 2, leftTop.y + bannerH * 0.32);
    ctx.restore();
    ctx.save(); // paired with the caller's restore
  }

  _itemBox(ctx, u) {
    const bob = Math.sin(this.frame * 0.12) * 0.22 * u;
    const size = 1.55 * u;
    ctx.translate(0, -1.5 * u + bob);
    ctx.rotate(Math.sin(this.frame * 0.07) * 0.16);
    const grad = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
    grad.addColorStop(0, '#ff3c78'); grad.addColorStop(0.5, '#ffd23c'); grad.addColorStop(1, '#00c4ff');
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.strokeStyle = grad; ctx.lineWidth = Math.max(2, 0.20 * u);
    const r = size * 0.22;
    ctx.beginPath(); ctx.roundRect(-size / 2, -size / 2, size, size, r); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.max(8, 1.15 * u)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('?', 0, 0.42 * u);
  }

  _coin(ctx, u) {
    const squash = Math.abs(Math.cos(this.frame * 0.14));
    ctx.translate(0, -0.85 * u);
    ctx.fillStyle = '#ffd23c';
    ctx.strokeStyle = '#c98a12'; ctx.lineWidth = Math.max(1.5, 0.10 * u);
    ctx.beginPath(); ctx.ellipse(0, 0, 0.55 * u * (0.25 + squash * 0.75), 0.55 * u, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#c98a12';
    ctx.font = `900 ${Math.max(6, 0.62 * u)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    if (squash > 0.4) ctx.fillText('S', 0, 0.22 * u);
  }

  _banana(ctx, u) {
    ctx.strokeStyle = '#ffd23c'; ctx.lineWidth = Math.max(2, 0.34 * u); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, -0.75 * u, 0.62 * u, Math.PI * 0.15, Math.PI * 0.95); ctx.stroke();
    ctx.strokeStyle = '#e8a812';
    ctx.beginPath(); ctx.arc(0, -0.75 * u, 0.62 * u, Math.PI * 0.3, Math.PI * 0.8); ctx.stroke();
  }

  _oil(ctx, u) {
    ctx.fillStyle = 'rgba(18,14,34,0.88)';
    ctx.beginPath(); ctx.ellipse(0, -0.06 * u, 1.7 * u, 0.42 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(120,200,255,0.65)'; ctx.lineWidth = Math.max(1, 0.09 * u);
    ctx.beginPath(); ctx.ellipse(-0.4 * u, -0.10 * u, 0.8 * u, 0.20 * u, -0.2, 0, Math.PI * 2); ctx.stroke();
  }

  _rocket(ctx, u) {
    ctx.translate(0, -0.8 * u);
    ctx.fillStyle = '#e51f2e';
    ctx.beginPath(); ctx.ellipse(0, 0, 0.42 * u, 0.85 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2e9e5b';
    ctx.beginPath(); ctx.moveTo(-0.2 * u, -0.8 * u); ctx.lineTo(0.25 * u, -1.25 * u); ctx.lineTo(0.35 * u, -0.7 * u); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffb020';
    ctx.beginPath();
    ctx.moveTo(-0.34 * u, 0.75 * u); ctx.lineTo(0, 1.55 * u + Math.sin(this.frame * 0.9) * 0.2 * u); ctx.lineTo(0.34 * u, 0.75 * u);
    ctx.closePath(); ctx.fill();
  }

  _karts(ctx, race, atSL, opts) {
    const drawList = race.racers.map((r) => ({ r, ghost: false }));
    if (opts.ghostPos) drawList.push({
      r: { ...race.player, s: opts.ghostPos.s, lat: opts.ghostPos.lat, wingsT: 0, starT: 0, shield: false, boostT: 0, rainT: 0, spinT: 0, airT: 0, drift: { active: false, dir: 0, charge: 0, tier: 0 } },
      ghost: true,
    });
    drawList.sort((a, b) => b.r.s - a.r.s);
    const plateRects = [];
    for (const { r, ghost } of drawList) {
      const airLift = r.airT > 0 ? Math.sin(clamp(1 - r.airT / 0.85, 0, 1) * Math.PI) * 1.5 : 0;
      const base = atSL(r.s, r.lat, 0);
      if (!base || base.z > 340 || base.z < 6) continue;
      const u = base.scale;
      const w = 2.15 * u;
      // Shadow stays on the tarmac while the kart hops.
      ctx.fillStyle = 'rgba(8,4,18,0.42)';
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, w * 0.52 * (1 - airLift * 0.14), w * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(base.x, base.y - airLift * u);
      if (ghost) ctx.globalAlpha = 0.42;
      this._kart(ctx, w, r, race);
      ctx.restore();
      // Name plate for nearby rivals.
      if (!r.isPlayer && !ghost && base.z > 12 && base.z < 95 && race.phase === 'race') {
        ctx.font = `800 ${clamp(0.42 * u, 9, 17)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        const label = `${r.position} ${r.data.name}`;
        const tw = ctx.measureText(label).width + 12;
        const rect = { x: base.x - tw / 2, y: base.y - w * 1.28, w: tw, h: 22 };
        if (plateRects.some((q) => Math.abs(q.x - rect.x) < (q.w + rect.w) / 2 && Math.abs(q.y - rect.y) < 24)) continue;
        plateRects.push(rect);
        ctx.fillStyle = 'rgba(16,8,32,0.62)';
        ctx.beginPath(); ctx.roundRect(base.x - tw / 2, base.y - w * 1.28, tw, clamp(0.55 * u, 13, 22), 6); ctx.fill();
        ctx.fillStyle = '#fff6e8';
        ctx.fillText(label, base.x, base.y - w * 1.28 + clamp(0.42 * u, 10, 16));
      }
    }
  }

  _kart(ctx, w, r, race) {
    const d = r.data;
    const h = w * 0.82;
    const spin = r.spinT > 0 ? Math.sin((1.5 - r.spinT) * 14) * 0.9 : 0;
    const driftTilt = r.drift.active ? r.drift.dir * 0.20 : 0;
    ctx.rotate(spin + driftTilt);
    if (r.starT > 0) {
      const hues = ['#ffd23c', '#ff3c78', '#00e5ff', '#2eff8a'];
      ctx.fillStyle = hues[Math.floor(this.frame / 4) % 4];
      ctx.globalAlpha *= 0.30;
      ctx.beginPath(); ctx.arc(0, -h * 0.45, w * 0.72, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha /= 0.30;
    }
    if (r.wingsT > 0) {
      ctx.fillStyle = 'rgba(255,214,120,0.92)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * w * 0.18, -h * 0.62);
        ctx.quadraticCurveTo(side * w * 0.95, -h * 1.05, side * w * 1.05, -h * 0.55);
        ctx.quadraticCurveTo(side * w * 0.6, -h * 0.62, side * w * 0.3, -h * 0.38);
        ctx.closePath(); ctx.fill();
      }
    }
    // Rear wheels with rotating spokes.
    for (const side of [-1, 1]) {
      const wx = side * w * 0.44, wy = -h * 0.20, ww = w * 0.27, wh = h * 0.46;
      ctx.fillStyle = '#14141c';
      ctx.beginPath(); ctx.roundRect(wx - ww / 2, wy - wh / 2, ww, wh, ww * 0.32); ctx.fill();
      ctx.fillStyle = '#3a3a48';
      ctx.beginPath(); ctx.ellipse(wx, wy, ww * 0.30, wh * 0.30, 0, 0, Math.PI * 2); ctx.fill();
      if (w < 30) continue;
      ctx.strokeStyle = '#c8c8d8'; ctx.lineWidth = Math.max(1, w * 0.022);
      const ang = (r.s * 2.2) % (Math.PI * 2);
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + Math.cos(ang + k * 2.1) * ww * 0.28, wy + Math.sin(ang + k * 2.1) * wh * 0.28);
        ctx.stroke();
      }
    }
    // Body: nose cone, side pods, seat.
    const bodyGrad = ctx.createLinearGradient(0, -h, 0, 0);
    bodyGrad.addColorStop(0, shade(d.kart, 1.18));
    bodyGrad.addColorStop(1, shade(d.kart, 0.72));
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.46, -h * 0.06);
    ctx.lineTo(-w * 0.38, -h * 0.44);
    ctx.quadraticCurveTo(0, -h * 0.56, w * 0.38, -h * 0.44);
    ctx.lineTo(w * 0.46, -h * 0.06);
    ctx.quadraticCurveTo(0, h * 0.05, -w * 0.46, -h * 0.06);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(d.kart, 0.55);
    ctx.beginPath(); ctx.roundRect(-w * 0.30, -h * 0.34, w * 0.60, h * 0.20, w * 0.06); ctx.fill();
    // Racing stripe + number roundel.
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(-w * 0.07, -h * 0.52, w * 0.14, h * 0.42);
    ctx.beginPath(); ctx.arc(0, -h * 0.24, w * 0.13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#241033';
    ctx.font = `900 ${Math.max(7, w * 0.17)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(String(r.position || r.idx + 1), 0, -h * 0.24 + w * 0.06);
    // Spoiler on struts.
    ctx.fillStyle = '#1d1d2b';
    ctx.fillRect(-w * 0.30, -h * 0.62, w * 0.07, h * 0.24);
    ctx.fillRect(w * 0.23, -h * 0.62, w * 0.07, h * 0.24);
    const wingGrad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    wingGrad.addColorStop(0, shade(d.kart, 0.8));
    wingGrad.addColorStop(0.5, shade(d.kart, 1.25));
    wingGrad.addColorStop(1, shade(d.kart, 0.8));
    ctx.fillStyle = wingGrad;
    ctx.beginPath(); ctx.roundRect(-w * 0.54, -h * 0.74, w * 1.08, h * 0.16, w * 0.05); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.font = `900 ${Math.max(6, w * 0.115)}px system-ui, sans-serif`;
    ctx.fillText(d.name, 0, -h * 0.74 + h * 0.12);
    // Driver: suit, arms to the wheel, helmet with visor stripe.
    ctx.fillStyle = shade(d.kart, 0.62);
    ctx.beginPath(); ctx.roundRect(-w * 0.20, -h * 0.78, w * 0.40, h * 0.40, w * 0.10); ctx.fill();
    ctx.strokeStyle = shade(d.kart, 0.62); ctx.lineWidth = w * 0.11; ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * w * 0.18, -h * 0.66);
      ctx.lineTo(side * w * 0.30, -h * 0.48);
      ctx.stroke();
    }
    const helmGrad = ctx.createRadialGradient(-w * 0.07, -h * 1.02, w * 0.04, 0, -h * 0.94, w * 0.26);
    helmGrad.addColorStop(0, shade(d.helmet, 1.25));
    helmGrad.addColorStop(1, shade(d.helmet, 0.7));
    ctx.fillStyle = helmGrad;
    ctx.beginPath(); ctx.arc(0, -h * 0.94, w * 0.225, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = d.kart;
    ctx.fillRect(-w * 0.05, -h * 1.165, w * 0.10, h * 0.30);
    ctx.fillStyle = 'rgba(20,24,44,0.92)';
    ctx.beginPath(); ctx.roundRect(-w * 0.19, -h * 1.00, w * 0.38, h * 0.11, w * 0.05); ctx.fill();
    // Exhausts + boost flame.
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#55556a';
      ctx.beginPath(); ctx.ellipse(side * w * 0.20, -h * 0.05, w * 0.055, h * 0.045, 0, 0, Math.PI * 2); ctx.fill();
      if (r.boostT > 0) {
        const fl = h * (0.34 + Math.sin(this.frame * 1.3 + side) * 0.10);
        const fg = ctx.createLinearGradient(0, 0, 0, fl);
        fg.addColorStop(0, '#fff3b0'); fg.addColorStop(0.45, '#ffb020'); fg.addColorStop(1, 'rgba(255,60,40,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(side * w * 0.20 - w * 0.06, 0);
        ctx.lineTo(side * w * 0.20, fl);
        ctx.lineTo(side * w * 0.20 + w * 0.06, 0);
        ctx.closePath(); ctx.fill();
      }
    }
    if (r.shield) {
      ctx.strokeStyle = 'rgba(120,230,255,0.9)'; ctx.lineWidth = Math.max(2, w * 0.03);
      ctx.fillStyle = 'rgba(120,230,255,0.14)';
      ctx.beginPath(); ctx.arc(0, -h * 0.52, w * 0.66, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    if (r.rainT > 0) {
      ctx.strokeStyle = 'rgba(140,200,255,0.85)'; ctx.lineWidth = Math.max(1.5, w * 0.02);
      for (let i = 0; i < 7; i++) {
        const x = -w * 0.5 + hash(i * 3 + Math.floor(this.frame / 3)) * w;
        ctx.beginPath(); ctx.moveTo(x, -h * 1.35); ctx.lineTo(x - w * 0.05, -h * 1.05); ctx.stroke();
      }
    }
    void race;
  }

  _weather(ctx, race) {
    const kind = race.circuit.weather;
    if (kind === 'rain') {
      ctx.strokeStyle = 'rgba(170,215,255,0.55)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 130; i++) {
        const x = (hash(i * 3.7) * W + this.frame * 7) % W;
        const y = (hash(i * 9.3) * H + this.frame * 26) % H;
        ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 17);
      }
      ctx.stroke();
    } else if (kind === 'fog') {
      const g = ctx.createLinearGradient(0, H * 0.18, 0, H * 0.72);
      g.addColorStop(0, 'rgba(205,200,195,0.72)');
      g.addColorStop(0.55, 'rgba(205,200,195,0.34)');
      g.addColorStop(1, 'rgba(205,200,195,0)');
      ctx.fillStyle = g; ctx.fillRect(0, H * 0.18, W, H * 0.54);
    } else if (kind === 'petals') {
      ctx.fillStyle = 'rgba(255,183,197,0.85)';
      for (let i = 0; i < 34; i++) {
        const x = (hash(i * 5.1) * W + this.frame * (1.1 + hash(i))) % W;
        const y = (hash(i * 8.9) * H + Math.sin(this.frame * 0.05 + i) * 24 + this.frame * 0.55) % H;
        ctx.save(); ctx.translate(x, y); ctx.rotate(this.frame * 0.04 + i);
        ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    } else if (kind === 'lanterns') {
      for (let i = 0; i < 22; i++) {
        const x = hash(i * 6.7) * W;
        const y = (hash(i * 4.3) * H * 0.7 + Math.sin(this.frame * 0.03 + i * 2) * 10);
        ctx.fillStyle = 'rgba(255,176,32,0.16)';
        ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,190,70,0.85)';
        ctx.beginPath(); ctx.ellipse(x, y, 4.5, 6, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  _speedLines(ctx) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const a = hash(i * 7 + Math.floor(this.frame / 2)) * Math.PI * 2;
      const r0 = 330 + hash(i * 3) * 180;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.62);
      ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 90), H / 2 + Math.sin(a) * (r0 + 90) * 0.62);
      ctx.stroke();
    }
  }

  _panel(ctx, x, y, w, h, r = 12) {
    ctx.fillStyle = 'rgba(18,9,36,0.68)';
    ctx.strokeStyle = 'rgba(255,210,60,0.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); ctx.stroke();
  }

  _hud(ctx, race, opts) {
    const p = race.player;
    ctx.textAlign = 'left';
    // Position + gaps, top left.
    this._panel(ctx, 16, 14, 196, 104);
    ctx.fillStyle = '#ffd23c';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillText(race.mode === 'trial' ? 'TT' : `${p.position}`, 30, 72);
    ctx.fillStyle = '#fff6e8';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.fillText(race.mode === 'trial' ? 'GHOST' : `/ ${race.racers.length}`, 108, 72);
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillStyle = '#cdbfe8';
    if (race.mode !== 'trial') {
      const aheadR = race.standings[p.position - 2];
      const behindR = race.standings[p.position];
      const gapTxt = (label, r) => r ? `${label} ${r.data.name} ${Math.abs(r.s - p.s).toFixed(0)}m` : `${label} —`;
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.fillText(gapTxt('▲', aheadR), 30, 90);
      ctx.fillText(gapTxt('▼', behindR), 30, 106);
    } else {
      const g = race.ghostAt(race.time);
      ctx.fillText(g ? `Ghost ${g.s >= p.s ? '+' : ''}${(p.s - g.s).toFixed(0)}m` : 'No ghost yet', 30, 94);
    }
    // Standings tower.
    if (race.mode !== 'trial') {
      this._panel(ctx, 16, 122, 196, race.racers.length * 23 + 12);
      race.standings.forEach((r, i) => {
        const y = 122 + 10 + i * 23;
        if (r.isPlayer) { ctx.fillStyle = 'rgba(255,210,60,0.22)'; ctx.fillRect(20, y - 3, 188, 21); }
        ctx.fillStyle = r.data.kart;
        ctx.fillRect(28, y + 1, 14, 12);
        ctx.fillStyle = r.isPlayer ? '#ffd23c' : '#f2ecff';
        ctx.font = `${r.isPlayer ? 900 : 700} 14px system-ui, sans-serif`;
        ctx.fillText(`${i + 1}  ${r.data.name}`, 50, y + 13);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#b7a8d8';
        ctx.font = '700 12px system-ui, sans-serif';
        ctx.fillText(i === 0 ? 'LEADER' : `-${Math.round(race.standings[0].s - r.s)}m`, 202, y + 13);
        ctx.textAlign = 'left';
      });
    }
    // Lap / time, top centre.
    this._panel(ctx, W / 2 - 190, 14, 380, 74);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff6e8';
    ctx.font = '900 27px system-ui, sans-serif';
    ctx.fillText(`LAP ${Math.min(p.lap, race.lapsTotal)}/${race.lapsTotal}   ${fmtTime(race.time)}`, W / 2, 50);
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = '#cdbfe8';
    ctx.fillText(`Best ${fmtTime(p.bestLap)}   Last ${fmtTime(p.lastLap)}   ${race.circuit.name}`, W / 2, 74);
    ctx.textAlign = 'left';
    // Minimap, top right.
    this._minimap(ctx, race, W - 216, 14, 200, 158, opts);
    // Item slot + coins, bottom left.
    this._panel(ctx, 16, H - 128, 112, 112);
    ctx.textAlign = 'center';
    if (p.itemRoulette > 0) {
      const ids = ['turbo', 'star', 'banana', 'rocket', 'shield', 'wings'];
      drawItemIcon(ctx, ids[Math.floor(this.frame / 4) % ids.length], 72, H - 82, 54);
      ctx.fillStyle = '#cdbfe8'; ctx.font = '800 13px system-ui, sans-serif';
      ctx.fillText('ROLLING…', 72, H - 34);
    } else if (p.item) {
      drawItemIcon(ctx, p.item.id, 72, H - 84, 56);
      ctx.fillStyle = '#ffd23c';
      let nameSize = 14;
      ctx.font = `900 ${nameSize}px system-ui, sans-serif`;
      while (ctx.measureText(p.item.name.toUpperCase()).width > 102 && nameSize > 9) {
        nameSize--; ctx.font = `900 ${nameSize}px system-ui, sans-serif`;
      }
      ctx.fillText(p.item.name.toUpperCase(), 72, H - 36);
    } else {
      ctx.strokeStyle = 'rgba(255,246,232,0.35)'; ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.roundRect(44, H - 112, 56, 56, 10); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#cdbfe8'; ctx.font = '800 13px system-ui, sans-serif';
      ctx.fillText(race.mode === 'trial' ? 'TIME TRIAL' : 'ITEM', 72, H - 36);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd23c';
    ctx.font = '900 21px system-ui, sans-serif';
    ctx.fillText(`● ${p.coins}`, 142, H - 96);
    ctx.fillStyle = '#cdbfe8'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(p.shield ? 'SHIELD UP' : p.starT > 0 ? `STAR ${p.starT.toFixed(0)}s` : p.magnetT > 0 ? 'MAGNET ON' : p.wingsT > 0 ? 'GLIDING' : '', 142, H - 72);
    if (p.slipping) {
      ctx.fillStyle = '#7ad0ff'; ctx.font = '900 16px system-ui, sans-serif';
      ctx.fillText('SLIPSTREAM…', 142, H - 46);
    }
    // Speed + drift charge, bottom right.
    this._panel(ctx, W - 252, H - 128, 236, 112);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff6e8';
    ctx.font = '900 42px system-ui, sans-serif';
    ctx.fillText(`${Math.round(Math.abs(p.speed) * 3.6)}`, W - 92, H - 30);
    ctx.font = '800 18px system-ui, sans-serif';
    ctx.fillStyle = '#cdbfe8';
    ctx.fillText('km/h', W - 34, H - 30);
    ctx.textAlign = 'left';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText('DRIFT TURBO', W - 236, H - 108);
    const tierColours = ['#3a3350', '#3ca9ff', '#ff9f1c', '#c44dff'];
    for (let i = 0; i < 3; i++) {
      const fill = p.drift.active
        ? clamp((p.drift.charge - [0, 0.65, 1.5][i]) / ([0.65, 1.5, 2.6][i] - [0, 0.65, 1.5][i] || 1), 0, 1)
        : 0;
      ctx.fillStyle = '#241b3d';
      ctx.beginPath(); ctx.roundRect(W - 236 + i * 74, H - 100, 66, 13, 6); ctx.fill();
      if (fill > 0) {
        ctx.fillStyle = tierColours[i + 1];
        ctx.beginPath(); ctx.roundRect(W - 236 + i * 74, H - 100, 66 * fill, 13, 6); ctx.fill();
      }
    }
    ctx.fillStyle = p.boostT > 0 ? '#ffb020' : '#8d7fb8';
    ctx.font = '900 14px system-ui, sans-serif';
    ctx.fillText(p.boostT > 0 ? 'BOOST!' : p.drift.active ? ['DRIFT…', 'BLUE SPARKS', 'ORANGE SPARKS', 'PURPLE SPARKS!'][p.drift.tier] : '', W - 236, H - 68);
    if (opts.paused) {
      ctx.fillStyle = 'rgba(10,5,26,0.55)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff6e8'; ctx.textAlign = 'center';
      ctx.font = '900 54px system-ui, sans-serif';
      ctx.fillText('PAUSED', W / 2, H / 2 - 8);
      ctx.font = '700 19px system-ui, sans-serif';
      ctx.fillText('P / Esc resume · R restart · M mute', W / 2, H / 2 + 34);
      ctx.textAlign = 'left';
    }
  }

  _minimap(ctx, race, x, y, w, h, opts) {
    this._panel(ctx, x, y, w, h);
    const b = race.track.bounds;
    const sx = (w - 26) / (b.maxX - b.minX), sz = (h - 40) / (b.maxZ - b.minZ);
    const sc = Math.min(sx, sz);
    const ox = x + w / 2 - ((b.minX + b.maxX) / 2) * sc;
    const oy = y + h / 2 + 8 - ((b.minZ + b.maxZ) / 2) * sc;
    ctx.strokeStyle = 'rgba(255,246,232,0.9)'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < race.track.samples.length; i += 6) {
      const pt = race.track.samples[i];
      const px = ox + pt.x * sc, py = oy + pt.z * sc;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = race.circuit.accent; ctx.lineWidth = 2;
    ctx.stroke();
    const dot = (s, lat, colour, radius) => {
      const wp = race.track.world(s, lat);
      ctx.fillStyle = colour;
      ctx.beginPath(); ctx.arc(ox + wp.x * sc, oy + wp.z * sc, radius, 0, Math.PI * 2); ctx.fill();
    };
    if (opts.ghostPos) dot(opts.ghostPos.s, opts.ghostPos.lat, 'rgba(200,230,255,0.9)', 4);
    for (const r of race.racers) if (!r.isPlayer) dot(r.s, r.lat, r.data.kart, 3.6);
    dot(race.player.s, race.player.lat, '#ffffff', 5.5);
    dot(race.player.s, race.player.lat, '#ff5a3c', 3.6);
    ctx.font = '800 12px system-ui, sans-serif';
    const labelW = ctx.measureText(race.circuit.name).width + 14;
    ctx.fillStyle = 'rgba(18,9,36,0.88)';
    ctx.beginPath(); ctx.roundRect(x + w / 2 - labelW / 2, y + h - 21, labelW, 16, 5); ctx.fill();
    ctx.fillStyle = '#cdbfe8';
    ctx.textAlign = 'center';
    ctx.fillText(race.circuit.name, x + w / 2, y + h - 9);
    ctx.textAlign = 'left';
  }

  _banner(ctx, text, sub) {
    ctx.textAlign = 'center';
    ctx.font = '900 62px system-ui, sans-serif';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(24,8,44,0.85)';
    ctx.strokeText(text, W / 2, H * 0.30);
    const grad = ctx.createLinearGradient(0, H * 0.30 - 58, 0, H * 0.30);
    grad.addColorStop(0, '#fff3b0'); grad.addColorStop(1, '#ff7a3c');
    ctx.fillStyle = grad;
    ctx.fillText(text, W / 2, H * 0.30);
    if (sub) {
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeText(sub, W / 2, H * 0.30 + 38);
      ctx.fillStyle = '#fff6e8';
      ctx.fillText(sub, W / 2, H * 0.30 + 38);
    }
    ctx.textAlign = 'left';
  }

  _countdown(ctx, race) {
    const n = Math.ceil(race.countdown);
    ctx.textAlign = 'center';
    // Start lights.
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = race.countdown <= 3 - i ? '#ff3c3c' : 'rgba(60,40,60,0.8)';
      ctx.beginPath(); ctx.arc(W / 2 + (i - 1) * 76, H * 0.24, 27, 0, Math.PI * 2); ctx.fill();
    }
    ctx.font = '900 92px system-ui, sans-serif';
    ctx.lineWidth = 12; ctx.strokeStyle = 'rgba(24,8,44,0.85)';
    const label = n >= 1 ? String(n) : 'GO!';
    ctx.strokeText(label, W / 2, H * 0.44);
    ctx.fillStyle = '#ffd23c';
    ctx.fillText(label, W / 2, H * 0.44);
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillStyle = '#fff6e8';
    ctx.fillText('Hold GAS in the last blink for a rocket start — too early bogs you down', W / 2, H * 0.44 + 42);
    ctx.textAlign = 'left';
  }
}

// Vector item icons (no emoji font dependency, identical everywhere).
export function drawItemIcon(ctx, id, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const u = size / 2;
  switch (id) {
    case 'turbo': case 'turbo2': {
      ctx.fillStyle = id === 'turbo' ? '#2eff8a' : '#00c46b';
      for (const off of id === 'turbo' ? [0] : [-0.35, 0.35]) {
        ctx.save(); ctx.translate(off * u, 0); ctx.rotate(0.6);
        ctx.beginPath(); ctx.ellipse(0, 0, u * 0.42, u * 0.85, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(10,60,30,0.7)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(0, -u * 0.8); ctx.lineTo(0, u * 0.85); ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'star': {
      ctx.fillStyle = '#ffd23c'; ctx.strokeStyle = '#c98a12'; ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? u * 0.45 : u * 0.95;
        const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#241033';
      ctx.beginPath(); ctx.arc(-u * 0.22, -u * 0.08, u * 0.09, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(u * 0.22, -u * 0.08, u * 0.09, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'shield': {
      ctx.strokeStyle = '#7ad0ff'; ctx.lineWidth = u * 0.16;
      ctx.beginPath(); ctx.arc(0, 0, u * 0.78, Math.PI * 0.2, Math.PI * 1.9); ctx.stroke();
      ctx.strokeStyle = '#ffd9ec'; ctx.lineWidth = u * 0.13;
      ctx.beginPath(); ctx.arc(0, 0, u * 0.5, Math.PI * 0.4, Math.PI * 2.1); ctx.stroke();
      ctx.strokeStyle = '#ff8ac2';
      ctx.beginPath(); ctx.arc(0, 0, u * 0.26, Math.PI * 0.1, Math.PI * 1.8); ctx.stroke();
      break;
    }
    case 'banana': {
      ctx.strokeStyle = '#ffd23c'; ctx.lineWidth = u * 0.42; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, -u * 0.35, u * 0.72, Math.PI * 0.12, Math.PI * 0.92); ctx.stroke();
      ctx.strokeStyle = '#e8a812'; ctx.lineWidth = u * 0.18;
      ctx.beginPath(); ctx.arc(0, -u * 0.35, u * 0.72, Math.PI * 0.3, Math.PI * 0.75); ctx.stroke();
      break;
    }
    case 'oil': {
      ctx.fillStyle = '#8a5a2e';
      ctx.beginPath(); ctx.ellipse(0, u * 0.1, u * 0.62, u * 0.8, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5e3c1c';
      for (const [dx, dy] of [[-0.25, -0.3], [0.2, 0.05], [-0.1, 0.45]]) {
        ctx.beginPath(); ctx.arc(dx * u, dy * u, u * 0.13, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'rocket': {
      ctx.rotate(0.7);
      ctx.fillStyle = '#e51f2e';
      ctx.beginPath(); ctx.ellipse(0, 0, u * 0.45, u * 0.9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2e9e5b';
      ctx.beginPath(); ctx.moveTo(-u * 0.2, -u * 0.85); ctx.lineTo(u * 0.3, -u * 1.2); ctx.lineTo(u * 0.38, -u * 0.7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffb020';
      ctx.beginPath(); ctx.moveTo(-u * 0.36, u * 0.8); ctx.lineTo(0, u * 1.35); ctx.lineTo(u * 0.36, u * 0.8); ctx.closePath(); ctx.fill();
      break;
    }
    case 'rain': {
      ctx.fillStyle = '#cfe4ff';
      ctx.beginPath();
      ctx.ellipse(-u * 0.35, -u * 0.25, u * 0.5, u * 0.38, 0, 0, Math.PI * 2);
      ctx.ellipse(u * 0.3, -u * 0.38, u * 0.58, u * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3ca9ff'; ctx.lineWidth = u * 0.13; ctx.lineCap = 'round';
      for (const dx of [-0.55, -0.15, 0.25, 0.62]) {
        ctx.beginPath(); ctx.moveTo(dx * u, u * 0.25); ctx.lineTo(dx * u - u * 0.14, u * 0.78); ctx.stroke();
      }
      break;
    }
    case 'magnet': {
      ctx.strokeStyle = '#e51f2e'; ctx.lineWidth = u * 0.42;
      ctx.beginPath(); ctx.arc(0, -u * 0.1, u * 0.58, Math.PI, 0); ctx.stroke();
      ctx.strokeStyle = '#e51f2e';
      ctx.beginPath(); ctx.moveTo(-u * 0.58, -u * 0.1); ctx.lineTo(-u * 0.58, u * 0.55); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(u * 0.58, -u * 0.1); ctx.lineTo(u * 0.58, u * 0.55); ctx.stroke();
      ctx.strokeStyle = '#f2f2f8';
      ctx.beginPath(); ctx.moveTo(-u * 0.58, u * 0.55); ctx.lineTo(-u * 0.58, u * 0.92); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(u * 0.58, u * 0.55); ctx.lineTo(u * 0.58, u * 0.92); ctx.stroke();
      break;
    }
    case 'wings': {
      ctx.fillStyle = '#ffd66e';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, u * 0.3);
        ctx.quadraticCurveTo(side * u * 0.9, -u * 0.85, side * u * 1.0, -u * 0.1);
        ctx.quadraticCurveTo(side * u * 0.55, -u * 0.05, side * u * 0.45, u * 0.45);
        ctx.quadraticCurveTo(side * u * 0.2, u * 0.25, 0, u * 0.3);
        ctx.closePath(); ctx.fill();
      }
      break;
    }
    default: {
      ctx.fillStyle = '#ffd23c';
      ctx.font = `900 ${size * 0.8}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('?', 0, u * 0.7);
    }
  }
  ctx.restore();
}
